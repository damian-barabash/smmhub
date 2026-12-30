import { db, must, secret, setSecret, UserError } from "./core.ts";

const G = "https://graph.facebook.com/v25.0";
export const NEEDED = ["pages_show_list", "pages_read_engagement", "pages_manage_posts", "instagram_basic", "instagram_content_publish"];

// deno-lint-ignore no-explicit-any
async function call(method: "GET" | "POST", path: string, token: string, params: Record<string, string> = {}): Promise<any> {
  const body = new URLSearchParams(params);
  const r = await fetch(`${G}/${path}${method === "GET" && body.size ? `?${body}` : ""}`, {
    method, headers: { Authorization: `Bearer ${token}` }, body: method === "POST" ? body : undefined, signal: AbortSignal.timeout(60_000),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error) throw new UserError(`Meta: ${d.error?.error_user_msg ?? d.error?.message ?? r.status}`);
  return d;
}

/** Save the token and read which pages and Instagram accounts it opens. */
export async function connect(token: string) {
  const perms = await call("GET", "me/permissions", token).catch(() => ({ data: [] }));
  // deno-lint-ignore no-explicit-any
  const granted = (perms.data ?? []).filter((p: any) => p.status === "granted").map((p: any) => p.permission);
  const pages = await call("GET", "me/accounts", token, { fields: "id,name,access_token,picture{url},instagram_business_account{id,username,profile_picture_url}", limit: "100" });
  if (!pages.data?.length) throw new UserError("Token działa, ale nie widzi żadnej strony. Przypisz strony użytkownikowi systemowemu w Business Managerze.");
  await setSecret("META_TOKEN", token);
  for (const p of pages.data) {
    if (p.access_token) await setSecret(`META_PAGE_${p.id}`, p.access_token);
    const rows = [{ platform: "facebook", external_id: p.id, name: p.name, page_id: p.id, avatar_url: p.picture?.data?.url ?? null, status: "ok" }];
    const ig = p.instagram_business_account;
    if (ig) rows.push({ platform: "instagram", external_id: ig.id, name: "@" + ig.username, page_id: p.id, avatar_url: ig.profile_picture_url ?? null, status: "ok" });
    must(await db.from("channel_accounts").upsert(rows, { onConflict: "platform,external_id" }).select("id"));
  }
  return { pages: pages.data.length, missing: granted.length ? NEEDED.filter((x) => !granted.includes(x)) : [] };
}

type Media = { kind: string; public_url: string };
export async function publish(acc: { platform: string; external_id: string; page_id: string }, text: string, media: Media[], format: string): Promise<{ id: string }> {
  const token = await secret(`META_PAGE_${acc.page_id}`);
  if (!token) throw new UserError("Brak tokenu strony. Połącz Meta ponownie.");
  return acc.platform === "facebook" ? facebook(acc.external_id, token, text, media, format) : instagram(acc.external_id, token, text, media, format);
}

async function facebook(page: string, token: string, text: string, media: Media[], format: string) {
  if (format === "story") throw new UserError("Relacje na Facebooku trzeba dodać ręcznie.");
  const video = media.find((m) => m.kind === "video");
  if (video) return { id: (await call("POST", `${page}/videos`, token, { file_url: video.public_url, description: text })).id };
  if (!media.length) return { id: (await call("POST", `${page}/feed`, token, { message: text })).id };
  if (media.length === 1) { const d = await call("POST", `${page}/photos`, token, { url: media[0].public_url, message: text }); return { id: d.post_id ?? d.id }; }
  const params: Record<string, string> = { message: text };
  for (const [i, m] of media.entries()) params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: (await call("POST", `${page}/photos`, token, { url: m.public_url, published: "false" })).id });
  return { id: (await call("POST", `${page}/feed`, token, params)).id };
}

async function instagram(ig: string, token: string, text: string, media: Media[], format: string) {
  if (!media.length) throw new UserError("Instagram wymaga zdjęcia albo wideo.");
  if (text.length > 2200) throw new UserError("Opis na Instagram może mieć najwyżej 2200 znaków.");
  const ready = async (id: string) => {
    for (let i = 0; i < 40; i++) {
      const s = await call("GET", id, token, { fields: "status_code,status" });
      if (s.status_code === "FINISHED") return;
      if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new UserError(`Instagram odrzucił plik: ${s.status ?? s.status_code}`);
      await new Promise((r) => setTimeout(r, 2500));
    }
    throw new UserError("Instagram zbyt długo przetwarza plik.");
  };
  const src = (m: Media): Record<string, string> => m.kind === "video" ? { video_url: m.public_url } : { image_url: m.public_url };
  let box: string;
  if (media.length > 1 && format !== "story" && format !== "reel") {
    const kids: string[] = [];
    for (const m of media.slice(0, 10)) kids.push((await call("POST", `${ig}/media`, token, { ...src(m), is_carousel_item: "true", ...(m.kind === "video" ? { media_type: "VIDEO" } : {}) })).id);
    for (const k of kids) await ready(k);
    box = (await call("POST", `${ig}/media`, token, { media_type: "CAROUSEL", children: kids.join(","), caption: text })).id;
  } else {
    const m = media[0];
    box = (await call("POST", `${ig}/media`, token, { ...src(m), ...(format === "story" ? { media_type: "STORIES" } : { caption: text, ...(m.kind === "video" ? { media_type: "REELS" } : {}) }) })).id;
  }
  await ready(box);
  return { id: (await call("POST", `${ig}/media_publish`, token, { creation_id: box })).id };
}
