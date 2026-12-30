// One picture per request: decoding is heavy, so it gets a process of its own. Called only by our other functions.
import { ImageMagick, initializeImageMagick, MagickColor, MagickFormat, MagickGeometry } from "npm:@imagemagick/magick-wasm@0.0.30";
import { db, must, secret, UserError } from "../_shared/core.ts";
import { cropBox, okCrop } from "../_shared/crop.js";

const wasm = await Deno.readFile(new URL("magick.wasm", import.meta.resolve("npm:@imagemagick/magick-wasm@0.0.30")));
await initializeImageMagick(wasm);
const MAX = 20 * 1024 * 1024;
const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");

async function make({ source, width, ratio, crop, focus }: { source: string; width: number; ratio?: number; crop?: Record<string, number> | null; focus?: number[] | null }) {
  const u = new URL(source);
  if (u.protocol !== "https:" || /^[\d.:[\]]+$/.test(u.hostname) || !u.hostname.includes(".")) throw new UserError("Obraz musi mieć publiczny adres https.");
  const params = JSON.stringify([source, width, ratio ?? null, crop ?? null, focus ?? null]);
  const { data: had } = await db.from("mail_images").select("*").eq("params", params).maybeSingle();
  if (had) return had;
  const r = await fetch(source, { signal: AbortSignal.timeout(20_000), headers: { "user-agent": "Mozilla/5.0 (compatible; mail image copy)" } }).catch(() => null);
  if (!r?.ok) throw new UserError(`Nie można pobrać obrazu (${r?.status ?? "brak odpowiedzi"}).`);
  const type = r.headers.get("content-type")?.split(";")[0] ?? "";
  if (!type.startsWith("image/") && type !== "application/octet-stream") throw new UserError("Pod tym adresem nie ma obrazu.");
  if (type === "image/svg+xml") throw new UserError("SVG nie działa w programach pocztowych. Użyj PNG lub JPG.");
  if (Number(r.headers.get("content-length") ?? 0) > MAX) throw new UserError("Obraz ma ponad 20 MB.");
  const input = new Uint8Array(await r.arrayBuffer());
  if (input.length > MAX) throw new UserError("Obraz ma ponad 20 MB.");
  const name = await sha(params);
  let out: Uint8Array, ext = "gif", w = 0, h = 0, box = null;
  if (type === "image/gif") { // an animation is copied as it is
    out = input; ImageMagick.read(input, (i) => { w = i.width; h = i.height; });
  } else {
    // JPG and PNG only: Outlook does not show WebP
    out = ImageMagick.read(input, (i) => {
      i.autoOrient();
      if (ratio) {
        box = okCrop(crop) ? crop : cropBox(i.width, i.height, ratio, focus);
        i.crop(new MagickGeometry(Math.round(box!.x * i.width), Math.round(box!.y * i.height), Math.round(box!.w * i.width), Math.round(box!.h * i.height)));
        i.resetPage();
      }
      w = Math.min(width, i.width); h = Math.round(ratio ? w / ratio : (i.height * w) / i.width);
      const g = new MagickGeometry(w, h); g.ignoreAspectRatio = true; i.resize(g);
      i.strip();
      ext = i.hasAlpha ? "png" : "jpg";
      if (ext === "jpg") { i.backgroundColor = new MagickColor(255, 255, 255); i.quality = 84; }
      return i.write(ext === "png" ? MagickFormat.Png : MagickFormat.Jpeg, (d) => new Uint8Array(d));
    });
  }
  const path = `mail/${name}-${w}x${h}.${ext}`;
  must(await db.storage.from("media").upload(path, out, { contentType: ext === "jpg" ? "image/jpeg" : `image/${ext}`, upsert: true, cacheControl: "31536000" }));
  const row = { url: db.storage.from("media").getPublicUrl(path).data.publicUrl, source, params, crop: box, width: w, height: h };
  must(await db.from("mail_images").upsert(row, { onConflict: "url" }).select("url"));
  return row;
}

Deno.serve(async (req) => {
  const key = await secret("WORKER_KEY");
  if (!key || req.headers.get("x-worker-key") !== key) return new Response("forbidden", { status: 403 });
  try { return Response.json(await make(await req.json())); } catch (e) {
    if (!(e instanceof UserError)) console.error(e);
    return Response.json({ error: e instanceof UserError ? e.message : "Nie udało się przetworzyć obrazu." });
  }
});
