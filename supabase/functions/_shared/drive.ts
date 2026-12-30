import { secret, UserError } from "./core.ts";

let cache: { token: string; until: number; src: string } | null = null;
const enc = (o: unknown) => btoa(typeof o === "string" ? o : JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

/** Accepts a service account key or OAuth {client_id, client_secret, refresh_token}, both as JSON. */
async function token(): Promise<string> {
  const raw = await secret("GOOGLE_DRIVE");
  if (!raw) throw new UserError("Dysk Google nie jest podłączony. Dodaj klucz w Ustawieniach, zakładka Integracje.");
  if (cache && cache.src === raw && cache.until > Date.now()) return cache.token;
  // deno-lint-ignore no-explicit-any
  let k: any; try { k = JSON.parse(raw); } catch { throw new UserError("Klucz Google nie jest poprawnym plikiem JSON."); }
  let body: URLSearchParams;
  if (k.refresh_token) body = new URLSearchParams({ grant_type: "refresh_token", client_id: k.client_id, client_secret: k.client_secret, refresh_token: k.refresh_token });
  else if (k.private_key && k.client_email) {
    const now = Math.floor(Date.now() / 1000);
    const head = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({ iss: k.client_email, scope: "https://www.googleapis.com/auth/drive.readonly", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })}`;
    const der = Uint8Array.from(atob(k.private_key.replace(/-----[^-]+-----|\s/g, "")), (c) => c.charCodeAt(0));
    const pk = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
    const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pk, new TextEncoder().encode(head)));
    body = new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${enc(String.fromCharCode(...sig))}` });
  } else throw new UserError("W pliku brakuje private_key i client_email (konto serwisowe) albo refresh_token (OAuth).");
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", body });
  const d = await r.json();
  if (!r.ok) throw new UserError(`Google odrzuciło klucz: ${d.error_description ?? d.error}`);
  cache = { token: d.access_token, until: Date.now() + (d.expires_in - 120) * 1000, src: raw };
  return cache.token;
}
async function get(path: string) {
  const r = await fetch(`https://www.googleapis.com/drive/v3/${path}`, { headers: { Authorization: `Bearer ${await token()}` }, signal: AbortSignal.timeout(40_000) });
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    if (r.status === 404) throw new UserError("Folder lub plik nie istnieje albo nie jest udostępniony temu kontu.");
    throw new Error(`Drive ${r.status}: ${d.error?.message ?? ""}`);
  }
  return r;
}
export type DriveFile = { id: string; name: string; mimeType: string; size?: string; thumbnailLink?: string; imageMediaMetadata?: { width?: number; height?: number }; videoMediaMetadata?: { width?: number; height?: number } };

export async function listFolder(id: string, pageToken?: string): Promise<{ files: DriveFile[]; nextPageToken?: string }> {
  if (!/^[\w-]{10,}$/.test(id)) throw new UserError("Nieprawidłowy identyfikator folderu.");
  const q = new URLSearchParams({
    q: `'${id}' in parents and trashed = false and (mimeType contains 'image/' or mimeType contains 'video/' or mimeType = 'application/vnd.google-apps.folder')`,
    fields: "nextPageToken,files(id,name,mimeType,size,thumbnailLink,imageMediaMetadata(width,height),videoMediaMetadata(width,height))",
    pageSize: "500", supportsAllDrives: "true", includeItemsFromAllDrives: "true", ...(pageToken ? { pageToken } : {}),
  });
  return (await get(`files?${q}`)).json();
}
export const fileMeta = async (id: string): Promise<DriveFile> => (await get(`files/${encodeURIComponent(id)}?supportsAllDrives=true&fields=id,name,mimeType,size,thumbnailLink`)).json();

/** JPEG rendered by Google at the given longest side. Handles HEIC and RAW, and gives a frame for videos. */
export async function jpeg(id: string, side: number): Promise<Uint8Array> {
  const { thumbnailLink } = await fileMeta(id);
  if (!thumbnailLink) throw new UserError("Google nie ma podglądu tego pliku.");
  const r = await fetch(thumbnailLink.replace(/=s\d+$/, `=s${side}`), { headers: { Authorization: `Bearer ${await token()}` }, signal: AbortSignal.timeout(40_000) });
  if (!r.ok) throw new Error(`Podgląd z Drive: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
export const download = (id: string) => get(`files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`);
