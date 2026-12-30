import { b64, db, secret, setting, UserError } from "./core.ts";

type Part = { type: "text"; text: string } | { type: "image"; url: string };
type Task = "plan" | "write" | "edit" | "vision";
const DEFAULTS = {
  deepseek: { plan: "deepseek-flash", write: "deepseek-flash", edit: "deepseek-flash", vision: "deepseek-flash" },
  openai: { plan: "gpt-6.3-astra", write: "gpt-6.2-sol", edit: "gpt-6.2-sol", vision: "gpt-6-luna" },
  image: "gpt-image-2.6-sunburst",
} as const;

export async function aiConfig() {
  const s = await setting("ai");
  const provider: "deepseek" | "openai" = s.provider === "openai" ? "openai" : "deepseek";
  return { provider, models: { ...DEFAULTS[provider], ...(s.models?.[provider] ?? {}) } as Record<Task, string>, image: (s.image_model || DEFAULTS.image) as string };
}

function parseJson(text: string) {
  const t = text.replace(/^\s*```(?:json)?/i, "").replace(/```\s*$/, "").trim();
  try { return JSON.parse(t); } catch { /* the model sometimes adds a sentence around the object */ }
  const a = t.indexOf("{"), z = t.lastIndexOf("}");
  if (a >= 0 && z > a) return JSON.parse(t.slice(a, z + 1));
  throw new Error("Model nie zwrócił poprawnego JSON");
}
/** Models like to close a Polish quote with a plain one, which ends the JSON string too early. */
const readJson = (text: string) => { try { return parseJson(text); } catch { return parseJson(text.replace(/„([^"„”\n]{1,200}?)(?<!\\)"/g, "„$1”")); } };

/** One JSON answer from the configured provider. Retries once on a broken answer or a temporary error. */
// deno-lint-ignore no-explicit-any
export async function askJson(task: Task, system: string, user: string | Part[], opts: { maxTokens?: number; effort?: "low" | "high"; timeout?: number } = {}): Promise<any> {
  const cfg = await aiConfig();
  const key = await secret(cfg.provider === "openai" ? "OPENAI_KEY" : "DEEPSEEK_KEY");
  if (!key) throw new UserError(`Brak klucza API: ${cfg.provider === "openai" ? "OpenAI" : "DeepSeek"}. Dodaj go w Ustawieniach.`);
  const model = cfg.models[task];
  const parts: Part[] = typeof user === "string" ? [{ type: "text", text: user }] : user;
  const effort = opts.effort ?? "low";
  let last: unknown;
  const started = Date.now(), budget = opts.timeout ?? 110_000; // the edge runtime stops a run after 150 s
  for (let attempt = 0; attempt < 2; attempt++) {
    const left = budget - (Date.now() - started);
    if (attempt && left < 25_000) break;
    const t0 = Date.now();
    try {
      const openai = cfg.provider === "openai";
      const r = await fetch(openai ? "https://api.openai.com/v1/responses" : "https://api.deepseek.com/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(left),
        body: JSON.stringify(openai
          ? {
            model, instructions: system, max_output_tokens: opts.maxTokens ?? 8000, text: { format: { type: "json_object" } },
            input: [{ role: "user", content: parts.map((p) => p.type === "text" ? { type: "input_text", text: p.text } : { type: "input_image", image_url: p.url }) }],
          }
          : {
            model, max_tokens: opts.maxTokens ?? 8000, reasoning_effort: effort, response_format: { type: "json_object" },
            messages: [{ role: "system", content: system }, {
              role: "user",
              content: parts.every((p) => p.type === "text") ? parts.map((p) => (p as { text: string }).text).join("\n\n")
                : parts.map((p) => p.type === "text" ? p : { type: "image_url", image_url: { url: p.url } }),
            }],
          }),
      });
      if (!r.ok) {
        const body = (await r.text()).slice(0, 400);
        if (r.status === 401) throw new UserError("Klucz API modelu jest nieprawidłowy albo wygasł.");
        if (r.status === 402) throw new UserError("Brak środków na koncie dostawcy AI.");
        throw new Error(`AI ${r.status}: ${body}`);
      }
      const d = await r.json();
      // deno-lint-ignore no-explicit-any
      const text = openai ? (d.output ?? []).flatMap((o: any) => o.content ?? []).filter((c: any) => c.type === "output_text").map((c: any) => c.text).join("") : d.choices?.[0]?.message?.content ?? "";
      const u = d.usage ?? {};
      await db.from("ai_usage").insert({ provider: cfg.provider, model, task, tokens_in: u.input_tokens ?? u.prompt_tokens ?? 0, tokens_out: u.output_tokens ?? u.completion_tokens ?? 0, ms: Date.now() - t0 });
      return readJson(text);
    } catch (e) {
      if (e instanceof UserError) throw e;
      last = e;
    }
  }
  throw last;
}

/** Image generation or editing (OpenAI only). Returns JPEG bytes. */
export async function makeImage(prompt: string, size: string, refs: { bytes: Uint8Array; mime: string }[] = []): Promise<Uint8Array> {
  const key = await secret("OPENAI_KEY");
  if (!key) throw new UserError("Grafiki wymagają klucza OpenAI. Dodaj go w Ustawieniach, zakładka AI.");
  const { image: model } = await aiConfig();
  let r: Response;
  if (refs.length) {
    const f = new FormData();
    f.set("model", model); f.set("prompt", prompt); f.set("size", size); f.set("quality", "high"); f.set("output_format", "jpeg");
    refs.forEach((x, i) => f.append("image[]", new Blob([x.bytes as BlobPart], { type: x.mime }), `ref${i}.${x.mime.includes("png") ? "png" : "jpg"}`));
    r = await fetch("https://api.openai.com/v1/images/edits", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: f, signal: AbortSignal.timeout(130_000) });
  } else {
    r = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(130_000),
      body: JSON.stringify({ model, prompt, size, quality: "high", output_format: "jpeg" }),
    });
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new UserError(`OpenAI: ${d.error?.message ?? r.status}`);
  const s = d.data?.[0]?.b64_json;
  if (!s) throw new Error("OpenAI nie zwróciło obrazu");
  await db.from("ai_usage").insert({ provider: "openai", model, task: "image", tokens_in: d.usage?.input_tokens ?? 0, tokens_out: d.usage?.output_tokens ?? 0 });
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
export const dataUrl = (bytes: Uint8Array, mime: string) => `data:${mime};base64,${b64(bytes)}`;
