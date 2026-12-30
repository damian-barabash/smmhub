import { db, enqueue, kick, later, log, must, patchSetting, secret, setSecret, setting, UserError } from "../_shared/core.ts";
import { aiConfig, askJson } from "../_shared/ai.ts";
import { rewriteBlock, rewriteText, suggestMedia } from "../_shared/content.ts";
import { fitImage, hostHtml } from "../_shared/mailimg.ts";
import { syncOffer } from "../_shared/events.ts";
import { ensurePublic } from "../_shared/media.ts";
import * as Drive from "../_shared/drive.ts";
import * as Meta from "../_shared/meta.ts";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
type Ctx = { me: Row; p: Row };

const ORIGINS = ["https://smmhub.fastline.pl", "http://localhost:5173", "http://localhost:4173"];
const cors = (req: Request) => ({
  "Access-Control-Allow-Origin": ORIGINS.includes(req.headers.get("origin") ?? "") ? req.headers.get("origin")! : ORIGINS[0],
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Max-Age": "86400", Vary: "Origin",
});
const mail = (username: string) => `${username.toLowerCase()}@users.smmhub.local`;
const text = (v: unknown, max: number, name: string) => { const s = String(v ?? "").trim(); if (!s) throw new UserError(`Uzupełnij pole: ${name}.`); if (s.length > max) throw new UserError(`${name}: najwyżej ${max} znaków.`); return s; };
const int = (v: unknown, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const SECRETS = { deepseek: "DEEPSEEK_KEY", openai: "OPENAI_KEY", drive: "GOOGLE_DRIVE" } as const;
const item = async (id: string) => must(await db.from("items").select("*").eq("id", id).single()) as Row;
const editable = (i: Row) => { if (["publishing", "published"].includes(i.status)) throw new UserError("Ta publikacja już wyszła, nie można jej zmienić."); return i; };
async function lastAdmin(id: string) {
  const { count } = await db.from("profiles").select("id", { count: "exact", head: true }).eq("role", "admin").eq("active", true).neq("id", id);
  if (!count) throw new UserError("Musi zostać co najmniej jeden aktywny administrator.");
}

const actions: Record<string, (c: Ctx) => Promise<unknown>> = {
  async "plan.create"({ me, p }) {
    const month = String(p.month);
    if (!/^20\d\d-(0[1-9]|1[0-2])-01$/.test(month)) throw new UserError("Nieprawidłowy miesiąc.");
    const { data: busy } = await db.from("plans").select("id").eq("brand_id", p.brand_id).eq("month", month).in("status", ["queued", "planning", "writing"]).limit(1);
    if (busy?.length) throw new UserError("Plan na ten miesiąc właśnie powstaje.");
    // replacing never touches what a person approved, published or added by hand
    if (p.replace) {
      const { data: old } = await db.from("plans").select("id").eq("brand_id", p.brand_id).eq("month", month);
      if (old?.length) must(await db.from("items").delete().in("plan_id", old.map((x) => x.id)).in("status", ["draft", "review", "writing"]).select("id"));
    }
    const plan = must(await db.from("plans").insert({ brand_id: p.brand_id, month, wishes: String(p.wishes ?? "").slice(0, 4000), posts_per_week: int(p.posts_per_week, 0, 14), mailings_per_week: int(p.mailings_per_week, 0, 7), created_by: me.id }).select("*").single()) as Row;
    await enqueue("build_plan", { plan_id: plan.id }, { by: me.id });
    await log(me.id, "plan", `Plan na ${month.slice(0, 7)} w przygotowaniu`);
    later(kick());
    return plan;
  },
  async "item.write"({ me, p }) {
    const i = editable(await item(p.id));
    if (i.status === "writing") throw new UserError("Ta pozycja jest już pisana.");
    must(await db.from("items").update({ status: "writing", error: null }).eq("id", i.id).select("id"));
    await enqueue("write_item", { item_id: i.id, instruction: String(p.instruction ?? "").slice(0, 2000) }, { by: me.id });
    later(kick());
  },
  async "item.rewrite"({ p }) { return rewriteText(editable(await item(p.id)), text(p.instruction, 2000, "Polecenie")); },
  async "item.publish"({ me, p }) {
    const i = await item(p.id);
    if (!["approved", "failed"].includes(i.status) || !i.approved_at) throw new UserError("Najpierw zaakceptuj publikację.");
    if (i.kind !== "post") throw new UserError("Mailing wysyła się z Pipedrive.");
    must(await db.from("items").update({ status: "approved", scheduled_at: new Date().toISOString(), approved_by: i.approved_by }).eq("id", i.id).select("id"));
    // moving the date cancels approval by design, so restore it: the person has just confirmed publishing now
    must(await db.from("items").update({ status: "approved", approved_by: me.id }).eq("id", i.id).select("id"));
    await log(me.id, "publish", `Publikacja na żądanie: ${i.title}`, i.id);
    later(kick());
  },
  async "mail.block"({ p }) { return rewriteBlock(String(p.brand_id), text(p.html, 400_000, "HTML"), String(p.block), text(p.instruction, 2000, "Polecenie")); },

  async "mail.host"({ p }) { return await hostHtml(text(p.html, 400_000, "HTML")); },
  async "mail.image"({ p }) {
    return await fitImage({ current: String(p.current ?? ""), width: Number(p.width) || undefined, height: Number(p.height) || undefined, media_id: p.media_id, source: p.source, crop: p.crop });
  },

  async "media.public"({ p }) { return ensurePublic(p.id); },
  async "media.suggest"({ p }) {
    const i = editable(await item(p.id));
    const ids = await suggestMedia(i, p.hint ? `Dodatkowa wskazówka: ${String(p.hint).slice(0, 500)}` : "");
    must(await db.from("items").update({ media_options: ids }).eq("id", i.id).select("id"));
    return { ids };
  },
  async "media.generate"({ me, p }) {
    if (!(await secret("OPENAI_KEY"))) throw new UserError("Grafiki wymagają klucza OpenAI. Dodaj go w Ustawieniach, zakładka AI.");
    await enqueue("image", { prompt: text(p.prompt, 3000, "Opis grafiki"), size: p.size, refs: p.refs ?? [], item_id: p.item_id ?? null, brand_id: p.brand_id ?? null }, { by: me.id });
    later(kick());
  },

  async "secrets.status"() {
    const data = must(await db.rpc("secret_dates")) as Row[];
    const has = (k: string) => data.find((x) => x.key === k)?.updated_at ?? null;
    return { deepseek: has("DEEPSEEK_KEY"), openai: has("OPENAI_KEY"), drive: has("GOOGLE_DRIVE"), meta: has("META_TOKEN"), ai: await aiConfig() };
  },
  async "secrets.set"({ me, p }) {
    const key = SECRETS[p.name as keyof typeof SECRETS];
    if (!key) throw new UserError("Nieznany klucz.");
    const before = await secret(key), value = String(p.value ?? "").trim();
    if (value && p.name !== "drive") {
      const r = await fetch(p.name === "openai" ? "https://api.openai.com/v1/models" : "https://api.deepseek.com/models", { headers: { Authorization: `Bearer ${value}` } });
      if (!r.ok) throw new UserError(`Klucz odrzucony przez dostawcę (${r.status}).`);
    }
    await setSecret(key, value);
    if (value && p.name === "drive") {
      try { await Drive.listFolder("root"); } catch (e) { await setSecret(key, before); throw e; }
    }
    await log(me.id, "settings", `${value ? "Zapisano" : "Usunięto"} klucz: ${p.name}`);
  },
  async "ai.test"() {
    const t = Date.now(); const cfg = await aiConfig();
    await askJson("edit", "Odpowiadasz JSON.", 'Zwróć {"ok":true}', { maxTokens: 500, timeout: 40_000 });
    return { provider: cfg.provider, model: cfg.models.edit, ms: Date.now() - t };
  },
  async "drive.sync"({ me }) {
    if (!(await secret("GOOGLE_DRIVE"))) throw new UserError("Najpierw dodaj klucz do Dysku Google.");
    const { data } = await db.from("jobs").select("id").eq("kind", "drive_sync").in("status", ["queued", "running"]).limit(1);
    if (data?.length) throw new UserError("Synchronizacja już trwa.");
    await patchSetting("drive_status", { running: true, found: 0, error: null });
    await enqueue("drive_sync", {}, { by: me.id }); later(kick());
  },
  /** Which account reads the Drive and which folders it can open. No secret leaves the server. */
  async "drive.check"() {
    const raw = await secret("GOOGLE_DRIVE"); if (!raw) return { email: null, folders: [] };
    let email = null; try { email = JSON.parse(raw).client_email ?? null; } catch { /* reported by the folder checks */ }
    const folders = await Promise.all((((await setting("media")).folders ?? []) as Row[]).map(async (f) => {
      try { await Drive.fileMeta(f.id); return { id: f.id, ok: true }; } catch (e) { return { id: f.id, ok: false, error: (e as Error).message }; }
    }));
    return { email, folders };
  },
  async "drive.folder"({ p }) { const f = await Drive.fileMeta(String(p.id)); return { id: f.id, name: f.name }; },
  async "media.describe"() { await enqueue("describe_media"); later(kick()); },
  async "offer.sync"() { const r = await syncOffer(); if (r.prepared) later(kick()); return r; },

  async "meta.connect"({ me, p }) { const r = await Meta.connect(text(p.token, 1000, "Token")); await log(me.id, "settings", "Połączono konta Meta"); return r; },
  async "meta.account"({ p }) {
    const patch: Row = {}; if ("enabled" in p) patch.enabled = !!p.enabled; if ("brand_id" in p) patch.brand_id = p.brand_id || null;
    const row = must(await db.from("channel_accounts").select("*").eq("id", p.id).single()) as Row;
    const next = { ...row, ...patch };
    if (next.enabled && !next.brand_id) throw new UserError("Najpierw przypisz markę.");
    if (next.enabled) await db.from("channel_accounts").update({ enabled: false }).eq("platform", row.platform).eq("brand_id", next.brand_id).neq("id", row.id);
    must(await db.from("channel_accounts").update(patch).eq("id", p.id).select("id"));
  },

  async "users.create"({ me, p }) {
    const username = text(p.username, 40, "Login");
    if (!/^[A-Za-z0-9._-]{2,40}$/.test(username)) throw new UserError("Login: litery, cyfry, kropka, myślnik (2 do 40 znaków).");
    if (String(p.password ?? "").length < 8) throw new UserError("Hasło musi mieć co najmniej 8 znaków.");
    const { data, error } = await db.auth.admin.createUser({ email: mail(username), password: String(p.password), email_confirm: true });
    if (error) throw new UserError(/already/i.test(error.message) ? "Taki login już istnieje." : error.message);
    const { error: e2 } = await db.from("profiles").insert({ id: data.user.id, username, display_name: String(p.display_name || username).slice(0, 80), role: p.role === "admin" ? "admin" : "guest" });
    if (e2) { await db.auth.admin.deleteUser(data.user.id); throw new Error(e2.message); }
    await log(me.id, "user", `Nowe konto: ${username}`);
  },
  async "users.update"({ me, p }) {
    const u = must(await db.from("profiles").select("*").eq("id", p.id).single()) as Row;
    const patch: Row = {};
    if ("role" in p) patch.role = p.role === "admin" ? "admin" : "guest";
    if ("active" in p) patch.active = !!p.active;
    if ("display_name" in p) patch.display_name = text(p.display_name, 80, "Nazwa");
    if (u.role === "admin" && u.active && (patch.role === "guest" || patch.active === false)) await lastAdmin(u.id);
    if (p.password) {
      if (String(p.password).length < 8) throw new UserError("Hasło musi mieć co najmniej 8 znaków.");
      const { error } = await db.auth.admin.updateUserById(u.id, { password: String(p.password) }); if (error) throw new UserError(error.message);
    }
    if (Object.keys(patch).length) must(await db.from("profiles").update(patch).eq("id", u.id).select("id"));
    await log(me.id, "user", `Zmieniono konto: ${u.username}`);
  },
  async "users.delete"({ me, p }) {
    if (p.id === me.id) throw new UserError("Nie możesz usunąć własnego konta.");
    const u = must(await db.from("profiles").select("*").eq("id", p.id).single()) as Row;
    if (u.role === "admin" && u.active) await lastAdmin(u.id);
    const { error } = await db.auth.admin.deleteUser(u.id); if (error) throw new Error(error.message);
    await log(me.id, "user", `Usunięto konto: ${u.username}`);
  },
};

Deno.serve(async (req) => {
  const headers = cors(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  // refusals a person can act on come back as 200 + error, so they are never mistaken for a network failure
  const reply = (b: unknown, status = 200) => Response.json(b, { status, headers });
  try {
    const { data } = await db.auth.getUser((req.headers.get("authorization") ?? "").replace(/^Bearer /i, ""));
    if (!data.user) return reply({ error: "Sesja wygasła. Zaloguj się ponownie." }, 401);
    const { data: me } = await db.from("profiles").select("*").eq("id", data.user.id).maybeSingle();
    if (!me?.active) return reply({ error: "Konto jest wyłączone." }, 403);
    const { action, ...p } = await req.json();
    if (me.role !== "admin") return reply({ error: "Konto gościa może tylko oglądać." }, 403);
    const fn = Object.hasOwn(actions, action) ? actions[action] : null;
    if (!fn) return reply({ error: "Nieznana akcja." }, 400);
    return reply({ data: (await fn({ me, p })) ?? null });
  } catch (e) {
    if (e instanceof UserError) return reply({ error: e.message });
    console.error(e);
    return reply({ error: "Coś poszło nie tak po stronie serwera. Spróbuj ponownie." }, 500);
  }
});
