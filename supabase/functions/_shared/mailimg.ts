import { db, must, pool, secret, UserError } from "./core.ts";
import { ensurePublic } from "./media.ts";
import * as Mail from "./mailhtml.js";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
const OURS = `${Deno.env.get("SUPABASE_URL")}/storage/v1/object/public/media/mail/`;
const twice = (w?: number) => Math.min(1200, Math.max(32, Math.round((w || 600) * 2))); // sharp on phones, never heavier than needed

async function make(p: Row): Promise<Row> {
  const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/img`, { method: "POST", headers: { "content-type": "application/json", "x-worker-key": await secret("WORKER_KEY") }, body: JSON.stringify(p), signal: AbortSignal.timeout(60_000) }).catch(() => null);
  const out = await r?.json().catch(() => null);
  if (!out?.url) throw new UserError(out?.error ?? "Nie udało się przetworzyć obrazu. Spróbuj ponownie.");
  return out;
}
/** Our copy of a picture that is used whole. */
async function host(src: string, width?: number): Promise<Row> {
  const { data } = await db.from("mail_images").select("*").eq(src.startsWith(OURS) ? "url" : "source", src).is("crop", null).order("width", { ascending: false }).limit(1);
  if (data?.[0]) return data[0];
  if (src.startsWith(OURS)) { const { data: d } = await db.from("mail_images").select("*").eq("url", src).maybeSingle(); if (d) return d; }
  return await make({ source: src, width: twice(width) });
}

/** Every foreign picture gets a copy here, so a mail does not break when someone else's server changes. */
export async function hostHtml(html: string): Promise<{ html: string; failed: string[] }> {
  const list = (Mail.imagesOf(html) as Row[]).filter((i) => !i.value.startsWith(OURS)), failed: string[] = [], done = new Map<string, string>();
  const wide = new Map<string, number>();
  for (const i of list) wide.set(i.src, Math.max(wide.get(i.src) ?? 0, i.width ?? 600));
  await pool([...wide], 3, async ([src, w]) => { try { done.set(src, (await host(src, w)).url); } catch (e) { failed.push(`${src}: ${(e as Error).message}`); } });
  for (const i of list) if (done.has(i.src)) html = Mail.setImage(html, i.id, { src: done.get(i.src), alt: undefined });
  return { html, failed };
}

/** Puts another picture in a place of the mail: same proportions as the one that is there, subject in the middle. */
export async function fitImage(p: { current: string; width?: number; height?: number; media_id?: string; source?: string; crop?: Row | null }): Promise<Row> {
  let source = p.source ?? "", focus: number[] | null = null;
  if (p.media_id) {
    const m = await ensurePublic(p.media_id);
    if (m.kind !== "image") throw new UserError("W mailu może być tylko obraz.");
    source = m.public_url; focus = m.focus;
  }
  if (!source) throw new UserError("Wybierz obraz.");
  let ratio = p.width && p.height ? p.width / p.height : 0;
  if (!ratio) { const now = await host(p.current, p.width); ratio = now.width / now.height; }
  return await make({ source, width: twice(p.width), ratio: Math.round(ratio * 1e4) / 1e4, crop: p.crop ?? null, focus });
}
export const described = async (ids: string[]): Promise<Row[]> => ids.length ? must(await db.from("media_assets").select("id,description").in("id", ids)) as Row[] : [];
