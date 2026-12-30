import { createClient } from "npm:@supabase/supabase-js@2.121.0";

export const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

/** An error whose text is meant for the person using the panel. */
export class UserError extends Error {}

export function must<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

/** Keys live in Supabase Vault, readable by the server role only. */
export async function secret(key: string): Promise<string> {
  const { data, error } = await db.rpc("secret_get", { p_key: key });
  if (error) throw new Error(error.message);
  return data ?? "";
}
export async function setSecret(key: string, value: string) {
  const { error } = await db.rpc("secret_set", { p_key: key, p_value: value });
  if (error) throw new Error(error.message);
}
// deno-lint-ignore no-explicit-any
export async function setting(key: string): Promise<any> {
  const { data } = await db.from("settings").select("value").eq("key", key).maybeSingle();
  return data?.value ?? {};
}
export async function patchSetting(key: string, patch: Record<string, unknown>) {
  must(await db.from("settings").upsert({ key, value: { ...(await setting(key)), ...patch } }).select("key"));
}

export async function enqueue(kind: string, payload: Record<string, unknown> = {}, opts: { by?: string | null; delay?: number } = {}) {
  must(await db.from("jobs").insert({ kind, payload, created_by: opts.by ?? null, run_after: new Date(Date.now() + (opts.delay ?? 0) * 1000).toISOString() }).select("id"));
}
/** Wake the worker now instead of waiting for the next cron minute. */
export async function kick() {
  const key = await secret("WORKER_KEY");
  await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/worker`, { method: "POST", headers: { "x-worker-key": key }, signal: AbortSignal.timeout(8000) }).catch(() => {});
}
// deno-lint-ignore no-explicit-any
export const later = (p: Promise<unknown>) => (globalThis as any).EdgeRuntime?.waitUntil?.(p.catch((e) => console.error(e)));

export async function log(actor: string | null, kind: string, text: string, item_id: string | null = null) {
  await db.from("activity").insert({ actor, kind, text, item_id });
}

export async function pool<T>(list: T[], n: number, fn: (x: T) => Promise<unknown>) {
  const q = [...list];
  await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { while (q.length) await fn(q.shift()!); }));
}
export const b64 = (buf: ArrayBuffer | Uint8Array) => {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
