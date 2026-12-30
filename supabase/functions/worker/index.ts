import { db, enqueue, kick, later, must, patchSetting, pool, secret, UserError } from "../_shared/core.ts";
import { buildPlan, closePlan, suggestAll, writeItem } from "../_shared/content.ts";
import { syncOffer } from "../_shared/events.ts";
import { describeMedia, driveSync, ensurePublic, generateImage } from "../_shared/media.ts";
import { draftMark } from "../_shared/text.js";
import * as Meta from "../_shared/meta.ts";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

export async function publishItem(item: Row) {
  const result = { ...item.publish_result };
  const errors: string[] = [];
  try {
    const mark = draftMark(item.copy);
    if (mark) throw new UserError(`W tekście została notatka robocza: „${mark}”. Usuń ją i zaakceptuj ponownie.`);
    const accounts = must(await db.from("channel_accounts").select("*").eq("brand_id", item.brand_id).eq("enabled", true)) as Row[];
    const media = [];
    for (const id of item.media_ids) media.push(await ensurePublic(id));
    const text = [item.copy, item.hashtags].filter(Boolean).join("\n\n");
    for (const ch of ["facebook", "instagram"].filter((c) => item.channels.includes(c))) {
      if (result[ch]?.id) continue; // already out: a retry must not post twice
      const acc = accounts.find((a) => a.platform === ch);
      try {
        if (!acc) throw new UserError(`Brak podłączonego konta ${ch === "facebook" ? "Facebook" : "Instagram"} dla tej marki.`);
        result[ch] = { ...(await Meta.publish(acc as never, text, media as never, item.format)), at: new Date().toISOString() };
      } catch (e) { errors.push((e as Error).message); }
      await db.from("items").update({ publish_result: result }).eq("id", item.id);
    }
  } catch (e) { errors.push((e as Error).message); }
  await db.from("items").update(errors.length
    ? { status: "failed", error: errors.join(" ") }
    : { status: "published", published_at: new Date().toISOString(), error: null }).eq("id", item.id);
  if (!errors.length) for (const id of item.media_ids) {
    const { data } = await db.from("media_assets").select("uses").eq("id", id).single();
    await db.from("media_assets").update({ uses: (data?.uses ?? 0) + 1 }).eq("id", id);
  }
}

async function run(job: Row) {
  const p = job.payload;
  switch (job.kind) {
    case "build_plan": return buildPlan(p.plan_id);
    case "write_item": return writeItem(p.item_id, p.instruction ?? "", job.created_by);
    case "drive_sync": return driveSync(p);
    case "describe_media": return describeMedia(p);
    case "suggest_media": return suggestAll();
    case "image": return generateImage(p, job.created_by);
    case "offer_sync": return syncOffer();
    default: throw new Error(`Nieznane zadanie: ${job.kind}`);
  }
}

async function handle(job: Row) {
  try {
    await run(job);
    await db.from("jobs").update({ status: "done", finished_at: new Date().toISOString(), error: null }).eq("id", job.id);
  } catch (e) {
    const msg = e instanceof UserError ? e.message : `Błąd: ${(e as Error).message}`.slice(0, 500);
    console.error(job.kind, job.id, msg);
    if (!(e instanceof UserError) && job.attempts < 3) {
      await db.from("jobs").update({ status: "queued", run_after: new Date(Date.now() + 20_000 * job.attempts).toISOString(), error: msg }).eq("id", job.id);
      return;
    }
    await giveUp(job, msg);
  }
}

async function giveUp(job: Row, msg: string) {
  await db.from("jobs").update({ status: "failed", finished_at: new Date().toISOString(), error: msg }).eq("id", job.id);
  if (job.kind === "build_plan") await db.from("plans").update({ status: "failed", error: msg }).eq("id", job.payload.plan_id);
  if (job.kind === "write_item") {
    const { data } = await db.from("items").update({ status: "draft", error: msg }).eq("id", job.payload.item_id).eq("status", "writing").select("plan_id").maybeSingle();
    await closePlan(data?.plan_id ?? null);
  }
  if (job.kind === "drive_sync") await patchSetting("drive_status", { running: false, error: msg });
}

async function tick() {
  // a run killed in the middle of publishing: a person has to look, an automatic retry could post twice
  await db.from("items").update({ status: "failed", error: "Publikacja została przerwana. Sprawdź na profilu, czy post się ukazał, zanim ponowisz." })
    .eq("status", "publishing").lt("updated_at", new Date(Date.now() - 10 * 60_000).toISOString());
  const { data: due, error } = await db.rpc("claim_due_items");
  if (error) console.error(error);
  await pool((due ?? []) as Row[], 2, publishItem);
  // killed by the runtime three times: nobody else will report it
  const { data: dead } = await db.from("jobs").select("*").eq("status", "running").gte("attempts", 3).lt("started_at", new Date(Date.now() - 5 * 60_000).toISOString());
  for (const j of (dead ?? []) as Row[]) await giveUp(j, "Zadanie przekroczyło czas. Spróbuj ponownie.");
  const { data: jobs, error: e2 } = await db.rpc("claim_jobs", { p_limit: 5 });
  if (e2) throw new Error(e2.message);
  await pool((jobs ?? []) as Row[], 5, handle);
  if (jobs?.length) {
    const { count } = await db.from("jobs").select("id", { count: "exact", head: true }).eq("status", "queued").lte("run_after", new Date().toISOString());
    if (count) await kick();
  }
}

Deno.serve(async (req) => {
  const key = await secret("WORKER_KEY");
  if (!key || req.headers.get("x-worker-key") !== key) return new Response("forbidden", { status: 403 });
  const body = await req.json().catch(() => ({}));
  if (body.job) await enqueue(String(body.job));
  later(tick());
  return Response.json({ ok: true });
});
