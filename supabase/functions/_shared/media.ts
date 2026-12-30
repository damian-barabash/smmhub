import { db, enqueue, must, patchSetting, pool, setting, UserError } from "./core.ts";
import { askJson, dataUrl, makeImage } from "./ai.ts";
import * as Drive from "./drive.ts";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
const LIMIT = 50 * 1024 * 1024;

async function put(path: string, bytes: Uint8Array | Blob, mime: string): Promise<string> {
  must(await db.storage.from("media").upload(path, bytes, { contentType: mime, upsert: true, cacheControl: "31536000" }));
  return db.storage.from("media").getPublicUrl(path).data.publicUrl;
}

/** Walk the configured Drive folders. One job handles a few pages and queues the rest. */
export async function driveSync(payload: Row) {
  const conf = await setting("media");
  const queue: { id: string; path: string; page?: string }[] = payload.queue ?? (conf.folders ?? []).map((f: Row) => ({ id: f.id, path: f.name }));
  const skipped: string[] = payload.skipped ?? [];
  let found = payload.found ?? 0;
  const stop = Date.now() + 60_000;
  while (queue.length && Date.now() < stop) {
    const cur = queue.shift()!;
    let res;
    try { res = await Drive.listFolder(cur.id, cur.page); } catch (e) {
      if (!(e instanceof UserError) || /klucz|podłączony/i.test(e.message)) throw e;
      skipped.push(`${cur.path}: ${e.message}`); continue;
    }
    if (res.nextPageToken) queue.push({ ...cur, page: res.nextPageToken });
    const files = [];
    for (const f of res.files) {
      if (f.mimeType === "application/vnd.google-apps.folder") { if (cur.path.split("/").length < 7) queue.push({ id: f.id, path: `${cur.path}/${f.name}` }); continue; }
      const dim = f.imageMediaMetadata ?? f.videoMediaMetadata ?? {};
      files.push({ source: "drive", drive_id: f.id, folder: cur.path, name: f.name, mime: f.mimeType, kind: f.mimeType.startsWith("video/") ? "video" : "image", bytes: Number(f.size ?? 0), width: dim.width ?? null, height: dim.height ?? null });
    }
    if (files.length) must(await db.from("media_assets").upsert(files, { onConflict: "drive_id" }).select("id"));
    found += files.length;
  }
  if (queue.length) { await enqueue("drive_sync", { queue, found, skipped }); await patchSetting("drive_status", { running: true, found }); }
  else {
    await patchSetting("drive_status", { running: false, found, skipped: skipped.slice(0, 10), at: new Date().toISOString(), error: null });
    await enqueue("describe_media");
  }
}

/** The model looks at new photos in small batches, within a daily limit. */
export async function describeMedia(p: Row = {}) {
  // photos were added in this run: refresh the proposals once everything is described
  const finish = async () => { if (p.fresh) await enqueue("suggest_media"); };
  const conf = await setting("media");
  const since = new Date(); since.setUTCHours(0, 0, 0, 0);
  const { count } = await db.from("ai_usage").select("id", { count: "exact", head: true }).eq("task", "vision").gte("created_at", since.toISOString());
  const left = (conf.describe_per_day ?? 300) - (count ?? 0);
  if (left <= 0) return finish();
  const list = must(await db.from("media_assets").select("*").is("quality", null).eq("hidden", false).order("kind").order("created_at", { ascending: false }).limit(Math.min(12, left))) as Row[];
  if (!list.length) return finish();
  let ok = 0;
  await pool(list, 4, async (m) => {
    try {
      let bytes: Uint8Array;
      if (m.drive_id) bytes = await Drive.jpeg(m.drive_id, 800);
      else {
        // uploaded video without a frame: nothing to look at
        if (!m.thumb_url) { await db.from("media_assets").update({ description: m.description || m.name, quality: 50 }).eq("id", m.id); return; }
        const r = await fetch(m.thumb_url, { signal: AbortSignal.timeout(30_000) }); if (!r.ok) throw new Error(`podgląd ${r.status}`);
        bytes = new Uint8Array(await r.arrayBuffer());
      }
      const thumb_url = m.drive_id ? await put(`thumbs/${m.id}.jpg`, bytes, "image/jpeg") : m.thumb_url;
      const d = await askJson("vision", "Opisujesz zdjęcia do biblioteki marketingowej akademii jazdy sportowej. Odpowiadasz wyłącznie obiektem JSON, po polsku.", [
        { type: "text", text: `Plik: ${m.name}, folder: ${m.folder}${m.kind === "video" ? " (kadr z wideo)" : ""}. Zwróć JSON {"description":"co widać: auto (marka i model tylko, gdy pewne), kolor, miejsce, ludzie, pora roku, kadr; 1 do 2 zdań","tags":["5 do 10 krótkich tagów małymi literami"],"quality":0-100}. quality: ostrość, światło, kompozycja, przydatność do publikacji marki premium. Dodaj też "focus":[x,y]: środek głównego obiektu (auta lub twarzy) jako ułamki szerokości i wysokości od lewego górnego rogu, np. [0.62,0.55].` },
        { type: "image", url: dataUrl(bytes, "image/jpeg") },
      ], { maxTokens: 2500, timeout: 60_000 });
      const tags = (Array.isArray(d.tags) ? d.tags : []).map((t: unknown) => String(t).toLowerCase().trim()).filter(Boolean).slice(0, 12);
      must(await db.from("media_assets").update({ thumb_url, description: String(d.description || m.name).slice(0, 600), tags, focus: Array.isArray(d.focus) && d.focus.length === 2 && d.focus.every((n: unknown) => Number(n) >= 0 && Number(n) <= 1) ? d.focus.map(Number) : null, quality: Math.max(0, Math.min(100, Math.round(Number(d.quality)) || 50)) }).eq("id", m.id).select("id"));
      ok++;
    } catch (e) {
      // a broken file is skipped for good, an account problem stops the job
      if (e instanceof UserError && !/podglądu|nie istnieje/.test(e.message)) throw e;
      if (e instanceof UserError) await db.from("media_assets").update({ description: `(bez podglądu) ${m.name}`, quality: 0 }).eq("id", m.id);
      else console.error("describe", m.id, e);
    }
  });
  if (ok) await enqueue("describe_media", { fresh: true }); else await finish();
}

/** Copy a Drive file to public storage: Meta downloads media by address. */
export async function ensurePublic(id: string): Promise<Row> {
  const m = must(await db.from("media_assets").select("*").eq("id", id).single()) as Row;
  if (m.public_url) return m;
  if (!m.drive_id) throw new UserError("Plik nie ma adresu publicznego.");
  let public_url: string;
  if (m.kind === "image") public_url = await put(`drive/${m.id}.jpg`, await Drive.jpeg(m.drive_id, 1920), "image/jpeg");
  else {
    if (Number(m.bytes) > LIMIT) throw new UserError(`Wideo „${m.name}” ma ponad 50 MB. Dodaj lżejszą wersję przez „Wgraj plik”.`);
    if (!["video/mp4", "video/quicktime"].includes(m.mime)) throw new UserError("Obsługiwane wideo to MP4 i MOV.");
    public_url = await put(`drive/${m.id}.${m.mime === "video/mp4" ? "mp4" : "mov"}`, await (await Drive.download(m.drive_id)).blob(), m.mime);
  }
  return must(await db.from("media_assets").update({ public_url }).eq("id", id).select("*").single()) as Row;
}

export async function generateImage(p: Row, by: string | null) {
  const refs = [];
  for (const id of (p.refs ?? []).slice(0, 4)) {
    const m = await ensurePublic(id);
    if (m.kind !== "image") continue;
    const r = await fetch(m.public_url); refs.push({ bytes: new Uint8Array(await r.arrayBuffer()), mime: r.headers.get("content-type") ?? "image/jpeg" });
  }
  const size = ({ portrait: "1024x1280", square: "1024x1024", landscape: "1536x1024", story: "1152x2048" } as Record<string, string>)[p.size] ?? "1024x1280";
  const bytes = await makeImage(p.prompt, size, refs);
  const id = crypto.randomUUID();
  const public_url = await put(`ai/${id}.jpg`, bytes, "image/jpeg");
  const [width, height] = size.split("x").map(Number);
  must(await db.from("media_assets").insert({ id, brand_id: p.brand_id ?? null, source: "ai", kind: "image", name: String(p.prompt).slice(0, 80), mime: "image/jpeg", bytes: bytes.length, width, height, thumb_url: public_url, public_url, description: String(p.prompt).slice(0, 500), tags: ["grafika ai"], quality: 70, parent_id: p.refs?.[0] ?? null, prompt: p.prompt }).select("id"));
  if (p.item_id) {
    const it = must(await db.from("items").select("media_options").eq("id", p.item_id).single()) as Row;
    await db.from("items").update({ media_options: [id, ...it.media_options].slice(0, 8) }).eq("id", p.item_id);
  }
  await db.from("activity").insert({ actor: by, kind: "image", text: "Nowa grafika gotowa", item_id: p.item_id ?? null });
}
