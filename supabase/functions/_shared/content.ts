import { noDash } from "./text.js";
import { db, enqueue, must, setting, UserError, pool } from "./core.ts";
import { askJson } from "./ai.ts";
import { described, fitImage, hostHtml } from "./mailimg.ts";
import * as Mail from "./mailhtml.js";
import { addDays, campaignSlots, eventDates, iso, planSlots, polishDays, warsawParts, warsawToUtc, weekday } from "./schedule.js";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
const DAYS = ["", "poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota", "niedziela"];

const RULES = `Jesteś redaktorem social media i mailingów marki. Piszesz po polsku, naturalnie, bez kalek językowych.
Zasady bezwzględne:
- Cudzysłów w tekście zapisujesz jako „…”, nigdy znakiem " w środku wartości JSON.
- Nigdy nie używasz długiego myślnika (ani „—”, ani „–”). Zamiast niego przecinek, dwukropek albo nowe zdanie; w zakresach dywiz: 11:00-16:00, a w datach „od 15 lutego do 15 marca”.
- Fakty, ceny, terminy, nazwy i liczby bierzesz wyłącznie z dokumentów poniżej. Czego w nich nie ma, tego nie wymyślasz: wpisujesz pytanie do confirm_notes.
- Gdy dokumenty się różnią, wygrywa ten o niższym numerze priorytetu. Ceny i terminy zawsze według dokumentu oferty. Sprzeczność zgłaszasz w confirm_notes.
- Nie używasz znaku długiej pauzy. Zamiast niego przecinek, dwukropek, nawias albo osobne zdanie.
- Jedno wezwanie do działania. Najmocniejszy element na początku, logistyka potem.
- Nie obiecujesz liczby wolnych miejsc ani rabatów, których nie ma w dokumentach.
- Odpowiadasz wyłącznie obiektem JSON.`;

/** Stable prefix for all prompts of a brand: identical text between calls keeps the provider's prompt cache warm. */
export async function brandContext(brand_id: string, scopes: string[]): Promise<{ system: string; facts: string; brand: Row }> {
  const brand = must(await db.from("brands").select("*").eq("id", brand_id).single()) as Row;
  const docs = must(await db.from("knowledge_docs").select("title,kind,priority,content").eq("use_in_ai", true).eq("always_include", true)
    .or(`brand_id.eq.${brand_id},brand_id.is.null`).order("priority").order("title")) as Row[];
  const lessons = must(await db.from("lessons").select("rule,scope").eq("active", true).or(`brand_id.eq.${brand_id},brand_id.is.null`).order("id")) as Row[];
  const facts = docs.map((d) => d.content).join("\n");
  const mine = lessons.filter((l) => scopes.includes(l.scope));
  const system = `${RULES}\n\nMARKA: ${brand.name}${brand.tagline ? ` (linia przy logo: ${brand.tagline})` : ""}. Strona: ${brand.site_url}\n\n` +
    docs.map((d) => `=== DOKUMENT (priorytet ${d.priority}): ${d.title} ===\n${d.content}`).join("\n\n") +
    (mine.length ? `\n\n=== WYUCZONE ZASADY ZESPOŁU (stosuj zawsze) ===\n${mine.map((l) => "- " + l.rule).join("\n")}` : "");
  return { system, facts, brand };
}

/** Paragraphs from the remaining documents that mention the topic. */
async function excerpts(brand_id: string, topic: string): Promise<string> {
  const words = [...new Set((topic.toLowerCase().match(/[\p{L}\d]{5,}/gu) ?? []).map((w) => w.slice(0, 7)))].slice(0, 14);
  if (!words.length) return "";
  const docs = must(await db.from("knowledge_docs").select("title,content").eq("use_in_ai", true).eq("always_include", false).neq("kind", "archive")
    .or(`brand_id.eq.${brand_id},brand_id.is.null`)) as Row[];
  const hits: { s: number; t: string }[] = [];
  for (const d of docs) {
    const paras = d.content.split(/\n+/);
    for (let i = 0; i < paras.length; i += 6) {
      const chunk = paras.slice(i, i + 6).join("\n"), low = chunk.toLowerCase();
      const s = words.filter((w) => low.includes(w)).length;
      if (s >= 2) hits.push({ s, t: `[${d.title}] ${chunk.slice(0, 900)}` });
    }
  }
  const top = hits.sort((a, b) => b.s - a.s).slice(0, 5);
  return top.length ? `\n\nFragmenty innych materiałów (pomocniczo, ceny i terminy mogą być nieaktualne):\n${top.map((h) => h.t).join("\n---\n")}` : "";
}

const tidy = (s: unknown) => noDash(s).trim();
const list = (x: unknown): string[] => Array.isArray(x) ? x.map((v) => tidy(v)).filter(Boolean).slice(0, 12) : [];

/** Checks that do not depend on the model's honesty. */
export async function audit(text: string, facts: string): Promise<string[]> {
  const notes: string[] = [];
  const digits = (s: string) => s.replace(/(\d)[\s.\u00a0](?=\d{3})/g, "$1").replace(/&nbsp;/g, "");
  const known = digits(facts.replace(/(\d)&nbsp;(\d)/g, "$1$2"));
  const plain = digits(text.replace(/(\d)&nbsp;(\d)/g, "$1$2").replace(/<[^>]+>/g, " "));
  for (const m of new Set([...plain.matchAll(/(\d+(?:,\d+)?)\s*(zł|PLN|EUR|€)/gi)].map((x) => `${x[1]} ${x[2]}`))) {
    if (!new RegExp(`(^|\\D)${m.split(" ")[0]}(\\D|$)`).test(known)) notes.push(`Kwoty ${m} nie ma w bazie wiedzy. Sprawdź cenę.`);
  }
  const banned = ((await setting("rules")).banned ?? []) as string[];
  for (const b of banned) if (b && plain.toLowerCase().includes(b.toLowerCase())) notes.push(`Tekst zawiera zakazane sformułowanie: „${b}”.`);
  return notes;
}

export async function buildPlan(plan_id: string) {
  const plan = must(await db.from("plans").select("*").eq("id", plan_id).single()) as Row;
  await db.from("plans").update({ status: "planning", error: null }).eq("id", plan_id);
  const today = warsawParts(new Date().toISOString()).date;
  const lines = must(await db.from("content_lines").select("*").eq("brand_id", plan.brand_id).eq("active", true).order("position")) as Row[];
  let slots = planSlots({ month: plan.month, lines, postsPerWeek: plan.posts_per_week, mailingsPerWeek: plan.mailings_per_week, from: today > plan.month ? addDays(today, 1) : undefined }) as Row[];
  if (!slots.length) throw new UserError("W tym miesiącu nie ma już wolnych terminów.");
  const end = iso(new Date(Date.UTC(+plan.month.slice(0, 4), +plan.month.slice(5, 7), 0)));
  const far = addDays(end, 45);
  const own = must(await db.from("calendar_events").select("*").eq("use_in_ai", true).lte("date", far).or(`date.gte.${plan.month},date_to.gte.${plan.month}`).order("date")) as Row[];
  // the price of a product decides how many slots it gets; the model only writes them
  const near = must(await db.from("items").select("kind,title,brief,subject,scheduled_at,event_id,plan_id").eq("brand_id", plan.brand_id).gte("scheduled_at", addDays(plan.month, -5)).lte("scheduled_at", addDays(end, 5))) as Row[];
  const { data: sold } = await db.from("calendar_events").select("*").eq("brand_id", plan.brand_id).eq("kind", "offer").eq("use_in_ai", true).gte("date", addDays(plan.month, -20)).lte("date", addDays(end, 75));
  slots = campaignSlots(slots, sold ?? [], near.filter((i) => i.plan_id !== plan_id)) as Row[];
  const y = +plan.month.slice(0, 4);
  const events: Row[] = [...own.filter((e) => !e.brand_id || e.brand_id === plan.brand_id), ...[...polishDays(y), ...polishDays(y + 1)].filter((e) => e.date >= plan.month && e.date <= addDays(end, 14))]
    .sort((a, b) => a.date.localeCompare(b.date));
  const { data: before } = await db.from("items").select("title").eq("brand_id", plan.brand_id).lt("scheduled_at", plan.month).order("scheduled_at", { ascending: false }).limit(30);
  const { system } = await brandContext(plan.brand_id, ["plan", "copy"]);
  const out = await askJson("plan", system, `Ułóż plan komunikacji na ${plan.month.slice(0, 7)}. Terminy i linie są już ustalone, Ty dobierasz tematy.

Wydarzenia i święta:
${events.map((e) => `${e.date}${e.date_to ? " do " + e.date_to : ""}: ${e.title}${e.note ? ` (${e.note})` : ""}`).join("\n")}

Życzenia zespołu na ten miesiąc: ${plan.wishes || "brak"}

Ostatnie tematy, których nie powtarzasz: ${(before ?? []).map((b) => b.title).join("; ") || "brak"}

Sloty:
${slots.map((s) => `${s.n}. ${s.date} ${DAYS[weekday(s.date)]} | ${s.kind === "post" ? "POST" : "MAILING"} | ${s.line.name || "temat dowolny"}${s.line.description ? `: ${s.line.description}` : ""}${s.line.channels?.length ? ` | kanały: ${s.line.channels.join(", ")}` : ""}${s.event ? ` | KAMPANIA: ${s.event.title}, ${eventDates(s.event)}. ${s.touch.angle}` : ""}`).join("\n")}

Uwaga odbiorcy: slot z oznaczeniem KAMPANIA promuje dokładnie wskazany produkt i termin, ujęty przez linię tego slotu. Liczbę takich slotów ustalono według ceny produktu, więc w pozostałych slotach te produkty nie są tematem. Poza kampaniami pozostałe płatne produkty (Driver 2 Racer, vouchery, race taxi, oferta dla firm) dostają łącznie najwyżej co trzeci slot, droższe częściej niż tańsze, każdy najwyżej raz na dwa tygodnie. Reszta to wiedza, ludzie, auta i kulisy bez sprzedaży.

Zasady planu: tematy różne, konkretne i oparte na faktach. Promocja terminu wychodzi przed terminem, nie po nim. Święto wykorzystujesz tylko wtedy, gdy naturalnie łączy się z marką. Mailing i posty jednego tygodnia grają do jednego tematu.
Zwróć JSON: {"theme":"myśl przewodnia miesiąca, jedno zdanie","items":[{"n":1,"title":"temat, do 80 znaków","brief":"przekaz: co i po co, 1 do 3 zdań","format":"post|carousel|reel|story dla postów, newsletter dla mailingów","cta":"wezwanie do działania","visual_brief":"co ma być na zdjęciu lub wideo","segment":"dla mailingu: do kogo, inaczej pusty"}]}. Dokładnie ${slots.length} pozycji.`, { maxTokens: 16000, timeout: 135_000 });
  const byN = new Map((out.items ?? []).map((i: Row) => [Number(i.n), i]));
  const { data: tpl } = await db.from("templates").select("id,brand_id").eq("is_default", true).eq("archived", false);
  const template_id = (tpl ?? []).find((t) => t.brand_id === plan.brand_id)?.id ?? null;
  const rows = slots.map((s) => {
    const i = (byN.get(s.n) ?? {}) as Row;
    const format = ["post", "carousel", "reel", "story"].includes(i.format) ? i.format : "post";
    return {
      brand_id: plan.brand_id, plan_id, event_id: s.event?.id ?? null, line_id: s.line.id, kind: s.kind, status: "writing", scheduled_at: warsawToUtc(s.date, s.time),
      channels: s.kind === "mailing" ? ["mailing"] : s.line.channels?.length ? s.line.channels : ["instagram", "facebook"],
      format: s.kind === "mailing" ? "newsletter" : format, title: tidy(i.title).slice(0, 160) || s.line.name || "Temat do ustalenia", brief: tidy(i.brief), cta: tidy(i.cta),
      visual_brief: tidy(i.visual_brief), segment: s.kind === "mailing" ? tidy(i.segment) : "", template_id: s.kind === "mailing" ? template_id : null, created_by: plan.created_by,
    };
  });
  // a retried job must not leave a second copy of the plan
  must(await db.from("items").delete().eq("plan_id", plan_id).select("id"));
  const items = must(await db.from("items").insert(rows).select("id")) as Row[];
  await db.from("plans").update({ status: "writing", theme: tidy(out.theme) }).eq("id", plan_id);
  for (const it of items) await enqueue("write_item", { item_id: it.id }, { by: plan.created_by });
}

export async function closePlan(plan_id: string | null) {
  if (!plan_id) return;
  const { count } = await db.from("items").select("id", { count: "exact", head: true }).eq("plan_id", plan_id).eq("status", "writing");
  if (!count) await db.from("plans").update({ status: "ready" }).eq("id", plan_id).eq("status", "writing");
}

async function candidates(item: Row): Promise<Row[]> {
  const words = [...new Set((`${item.title} ${item.visual_brief} ${item.brief}`.toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? []).map((w) => w.slice(0, 6)))];
  const { data } = await db.from("media_assets").select("id,kind,description,tags,quality,taste,uses,likes,dislikes").eq("hidden", false).neq("description", "")
    .or(`brand_id.eq.${item.brand_id},brand_id.is.null`).gte("taste", -0.3).order("created_at", { ascending: false }).limit(1000);
  const { data: tt } = await db.from("tag_taste").select("tag,score");
  const taste = new Map((tt ?? []).map((t) => [t.tag, Number(t.score)]));
  return (data ?? []).map((m) => {
    const low = `${m.description} ${m.tags.join(" ")}`.toLowerCase();
    const tagScore = m.tags.reduce((s: number, t: string) => s + (taste.get(t) ?? 0), 0) / Math.max(1, m.tags.length);
    return { ...m, s: words.filter((w) => low.includes(w)).length + Number(m.taste) * 3 + tagScore * 2 + (m.quality ?? 50) / 50 - m.uses * 0.7 };
  }).sort((a, b) => b.s - a.s).slice(0, 24);
}

/** For a mail (strict): only pictures the model has seen, and none at all when nothing fits. */
export async function suggestMedia(item: Row, extra = "", strict = false): Promise<string[]> {
  const { data: no } = await db.from("media_feedback").select("media_id").eq("item_id", item.id).eq("verdict", -1);
  const refused = new Set((no ?? []).map((x) => x.media_id));
  const c = (await candidates(item)).filter((m) => !refused.has(m.id) && (!strict || (m.kind === "image" && m.quality)));
  if (!c.length) return [];
  if (c.length <= 3 && !strict) return c.map((x) => x.id);
  const { data: fb } = await db.from("media_feedback").select("verdict,reason,media_assets(description)").neq("reason", "").order("id", { ascending: false }).limit(30);
  const { data: rules } = await db.from("lessons").select("rule").eq("scope", "photo").eq("active", true);
  const out = await askJson("edit", "Dobierasz zdjęcia i wideo do publikacji marki motoryzacyjnej. Odpowiadasz wyłącznie obiektem JSON.",
    `Publikacja: ${item.title}\nPrzekaz: ${item.brief}\nOpis kadru: ${item.visual_brief}\nFormat: ${item.format}\n${extra}
Zasady zespołu: ${(rules ?? []).map((r) => r.rule).join("; ") || "brak"}
Wcześniejsze oceny: ${(fb ?? []).map((f: Row) => `${f.verdict > 0 ? "dobre" : "złe"}: ${f.media_assets?.description?.slice(0, 80)} (${f.reason})`).join("; ") || "brak"}
Kandydaci:\n${c.map((m, i) => `${i + 1}. [${m.kind}] ${m.description.slice(0, 220)} (jakość ${m.quality ?? "?"})`).join("\n")}
Wybierz 4 różniące się od siebie propozycje, od najlepszej.${strict ? " Gdy żadne nie pokazuje tego, o co chodzi, zwróć pustą listę." : ""} JSON: {"pick":[numery]}`, { maxTokens: 2000, timeout: 60_000 });
  const ids = (out.pick ?? []).map((n: number) => c[Number(n) - 1]?.id).filter(Boolean);
  return [...new Set<string>(ids.length || strict ? ids : c.map((x) => x.id))].slice(0, 4);
}

/** New photos in the library: propose again for posts of the next 60 days that nobody has illustrated yet. */
export async function suggestAll() {
  const now = new Date(), end = new Date(now.getTime() + 60 * 864e5);
  const items = must(await db.from("items").select("*").eq("kind", "post").in("status", ["draft", "review"]).eq("media_ids", "{}").gte("scheduled_at", now.toISOString()).lt("scheduled_at", end.toISOString()).order("scheduled_at").limit(60)) as Row[];
  const stop = Date.now() + 100_000;
  await pool(items, 5, async (it) => {
    if (Date.now() > stop) return;
    const ids = await suggestMedia(it).catch((e) => { console.error("suggest", it.id, e); return []; });
    if (ids.length) await db.from("items").update({ media_options: ids }).eq("id", it.id).eq("media_ids", "{}");
  });
}

async function snapshot(item: Row, reason: string, by: string | null) {
  if (!item.copy && !item.html) return;
  const { title, copy, hashtags, cta, subject, preheader, html, media_ids } = item;
  await db.from("item_versions").insert({ item_id: item.id, snapshot: { title, copy, hashtags, cta, subject, preheader, html, media_ids }, reason, created_by: by });
}

const head = (item: Row, line?: Row | null) => {
  const w = warsawParts(item.scheduled_at);
  return `Data publikacji: ${w.date} (${DAYS[weekday(w.date)]}), godz. ${w.time}\nLinia: ${line?.name ?? "brak"}${line?.description ? ` (${line.description})` : ""}\nTemat: ${item.title}\nPrzekaz: ${item.brief}\nWezwanie do działania: ${item.cta}`;
};

/** People stop reading long checklists, so only real doubts get in. The approval itself is a separate button. */
const NOTES = "confirm_notes: najwyżej 4 krótkie punkty, tylko prawdziwe wątpliwości co do faktów w tym tekście (sprzeczne dokumenty, brak danych, termin lub cena do potwierdzenia). Bez przypomnień o akceptacji, zdjęciach, prawach do wizerunku i bez opisu tego, co zrobiłeś. Nie ma wątpliwości: pusta lista.";
/** Phone and WhatsApp links are written in many ways; compare the number itself. */
const phoneKnown = (url: string, facts: string) => {
  if (!/^tel:|whatsapp\.com|wa\.me/i.test(url)) return false;
  const n = decodeURIComponent(url.replace(/&amp;/g, "&").split(/[&]text=/)[0]).replace(/\D/g, "").slice(-9);
  return n.length === 9 && facts.replace(/[\s\u00a0-]/g, "").includes(n);
};

export async function writeItem(item_id: string, instruction = "", by: string | null = null) {
  const item = must(await db.from("items").select("*, content_lines(name,description)").eq("id", item_id).single()) as Row;
  if (["approved", "publishing", "published"].includes(item.status)) return;
  const note = instruction ? `\n\nUwagi osoby prowadzącej (najważniejsze): ${instruction}` : "";
  const more = await excerpts(item.brand_id, `${item.title} ${item.brief}`);
  if (item.kind === "mailing") await writeMailing(item, note + more, by);
  else {
    const { system, facts } = await brandContext(item.brand_id, ["copy"]);
    const out = await askJson("write", system, `Napisz gotową publikację.
${head(item, item.content_lines)}
Format: ${item.format}. Kanały: ${item.channels.join(", ")}
${item.copy && instruction ? `Obecny tekst do poprawy:\n${item.copy}` : ""}${note}${more}

Wymagania: copy to wyłącznie opis, który zobaczy odbiorca pod postem. Zostanie opublikowany automatycznie słowo w słowo, więc nie ma w nim scenariusza, numerów slajdów, nagłówków typu „Hook” ani uwag do zespołu. Do 1500 znaków, akapity oddzielone pustą linią, bez hashtagów.
visual_brief to materiał dla osoby przygotowującej grafikę lub wideo: dla posta opis kadru, dla karuzeli „Slajd 1: …” z tekstem na każdy slajd, dla reel hook (0 do 3 s), ujęcia z czasem i napisy na ekranie. Każdy slajd i ujęcie w nowym wierszu.
${NOTES}
JSON: {"copy":"…","hashtags":"3 do 6 hashtagów oddzielonych spacją","cta":"…","visual_brief":"…","confirm_notes":["co człowiek musi sprawdzić przed akceptacją"]}`);
    const copy = tidy(out.copy);
    if (!copy) throw new Error("Model zwrócił pusty tekst");
    await snapshot(item, instruction || "Nowa wersja AI", by);
    must(await db.from("items").update({
      copy, hashtags: tidy(out.hashtags), cta: tidy(out.cta) || item.cta, visual_brief: tidy(out.visual_brief) || item.visual_brief,
      confirm_notes: [...list(out.confirm_notes).slice(0, 4), ...await audit(copy, facts)], status: "review", error: null,
    }).eq("id", item.id).select("id"));
  }
  if (!item.media_ids.length && item.kind === "post") {
    // photos are a bonus: a failure here must not lose the text
    const media_options = await suggestMedia(item).catch((e) => { console.error("suggest", e); return []; });
    if (media_options.length) await db.from("items").update({ media_options }).eq("id", item.id);
  }
  await closePlan(item.plan_id);
}

async function writeMailing(item: Row, note: string, by: string | null) {
  let tpl = "";
  if (item.template_id) tpl = (await db.from("templates").select("html").eq("id", item.template_id).maybeSingle()).data?.html ?? "";
  if (!tpl) tpl = (await db.from("templates").select("html").eq("archived", false).order("is_default", { ascending: false }).limit(1).maybeSingle()).data?.html ?? "";
  if (!tpl) throw new UserError("Brak szablonu mailingu. Dodaj go w zakładce Szablony.");
  const { system, facts } = await brandContext(item.brand_id, ["mailing", "copy"]);
  const { blocks } = Mail.parseMail(tpl) as { blocks: Row[] };
  const spec = blocks.filter((b) => b.slots.length).map((b) => `[${b.id}]\n` + b.slots.map((s: Row) => `  ${s.id} (${s.type}${s.type === "image" ? `, szerokość ${s.width ?? "?"} px, przedstawia: ${s.alt || "bez opisu"}` : ""}): ${s.value.replace(/\s+/g, " ")}`).join("\n")).join("\n");
  const out = await askJson("write", system, `Napisz mailing, wypełniając szablon HTML. Szablon ma bloki [bN], a w nich pola. Poniżej treść z poprzedniej kampanii: zastąp ją nową, zachowując rolę każdego pola i podobną długość.
${head(item, item.content_lines)}
Odbiorcy: ${item.segment || "cała baza"}${note}

SZABLON:
${spec}

Zasady: zwracasz tylko pola, które zmieniasz. W polach text wolno używać <strong>, <br/>, <span style>, tak jak w oryginale. Pola link: tylko adresy, które występują w szablonie albo w dokumencie oferty. Adresów w polach image nie zmieniasz. Gdy zdjęcie szersze niż 150 px nie pasuje do nowego tematu, a jego blok zostaje, wpisz do images opis zdjęcia, które powinno tam być. Logo i ikony zostają. Bloki, które nie pasują do tematu (np. data, miejsce, cena, gdy mail nie dotyczy terminu), wpisujesz do remove. Żaden tekst z poprzedniej kampanii, który nie dotyczy nowego tematu, nie może zostać. Nie zostawiasz też dawnych dat.
Tekst na przycisku ma najwyżej 28 znaków, bo się nie zawija i rozpycha maila.
${NOTES}
JSON: {"subject":"temat do 60 znaków","preheader":"do 100 znaków","segment":"do kogo wysłać","slots":{"b2.1":"…"},"remove":["b20"],"images":{"b1.1":"co ma być na zdjęciu"},"confirm_notes":["co człowiek musi sprawdzić"]}`, { maxTokens: 18000, timeout: 135_000 });
  const subject = tidy(out.subject), preheader = tidy(out.preheader);
  const slots: Record<string, string> = {};
  const urls = new Set(blocks.flatMap((b) => b.slots.filter((s: Row) => s.type === "link").map((s: Row) => s.value)));
  const notes = list(out.confirm_notes).slice(0, 4);
  for (const [k, v] of Object.entries(out.slots ?? {})) {
    const s = blocks.flatMap((b) => b.slots).find((x: Row) => x.id === k) as Row | undefined;
    if (!s || s.type === "image" || typeof v !== "string") continue;
    if (s.type === "link" && !urls.has(v) && !facts.includes(v.split("?")[0]) && !phoneKnown(v, facts)) { notes.push(`Pominięto nieznany adres: ${v}`); continue; }
    slots[k] = s.type === "text" ? tidy(v) : v;
  }
  const gone = new Set<string>((out.remove ?? []).map(String));
  const used = new Set<string>();
  for (const [id, want] of Object.entries(out.images ?? {}).slice(0, 3)) {
    const place = (Mail.imagesOf(tpl) as Row[]).find((x) => x.id === id), wish = tidy(want).slice(0, 300);
    if (!place || (place.width ?? 600) < 150 || !wish || gone.has(id.split(".")[0])) continue;
    try {
      const best = (await suggestMedia({ ...item, visual_brief: wish }, "To zdjęcie do mailingu, w poziomym kadrze.", true)).find((x) => !used.has(x));
      if (!best) throw new Error("brak");
      used.add(best);
      const [m] = await described([best]), pic = await fitImage({ current: place.src, width: place.width, height: place.height, media_id: best });
      tpl = Mail.setImage(tpl, id, { src: pic.url, alt: tidy(m.description).slice(0, 120) });
    } catch (e) { console.error("mail image", (e as Error).message); notes.push(`Zdjęcie w bloku ${id.slice(1).split(".")[0]} jest z szablonu i nie pasuje do tematu. Wybierz inne, propozycja: ${wish}`); }
  }
  if (!subject || !Object.keys(slots).length) throw new Error("Model nie wypełnił szablonu");
  const hosted = await hostHtml(Mail.applySlots(tpl, { ...slots, pre: preheader }, { remove: [...gone] as never[], subject } as never)), html = hosted.html;
  notes.push(...hosted.failed.map((f) => `Obraz spoza smmhub, nie udało się go skopiować: ${f}`));
  await snapshot(item, note ? "Nowa wersja AI z uwagami" : "Nowa wersja AI", by);
  must(await db.from("items").update({
    subject, preheader, segment: tidy(out.segment) || item.segment, html, confirm_notes: [...notes, ...await audit(Mail.plainText(html), facts)], status: "review", error: null,
  }).eq("id", item.id).select("id"));
}

/** A proposal only: nothing is saved until the person accepts it in the panel. */
export async function rewriteText(item: Row, instruction: string) {
  const { system, facts } = await brandContext(item.brand_id, ["copy"]);
  const out = await askJson("edit", system, `Popraw tekst publikacji według polecenia. Zmieniasz tylko to, o co chodzi w poleceniu, resztę zostawiasz.
${head(item)}\n\nTEKST:\n${item.copy}\n\nHASHTAGI: ${item.hashtags}\n\nPOLECENIE: ${instruction}\n\nJSON: {"copy":"…","hashtags":"…"}`, { timeout: 90_000 });
  const copy = tidy(out.copy);
  return { copy, hashtags: tidy(out.hashtags), notes: await audit(copy, facts) };
}

export async function rewriteBlock(brand_id: string, html: string, block: string, instruction: string) {
  const current = Mail.blockHtml(html, block);
  if (!current) throw new UserError("Nie ma takiego bloku.");
  const { system, facts } = await brandContext(brand_id, ["mailing"]);
  let problem = "";
  for (let i = 0; i < 2; i++) {
    const out = await askJson("edit", system, `Zmień jeden blok mailingu według polecenia. Blok to wiersz tabeli <tr> w mailu o szerokości 600 px. Zachowaj styl inline, tabele i zgodność z Outlookiem. Bez <script>, bez klas, bez <style>.
Treść całego maila dla kontekstu: ${Mail.plainText(html).slice(0, 3000)}

BLOK:\n${current}\n\nPOLECENIE: ${instruction}${problem}\n\nJSON: {"html":"<tr>…</tr>"}`, { timeout: 65_000, maxTokens: 10000 });
    try {
      const next = Mail.replaceBlock(html, block, noDash(out.html));
      return { html: next, notes: await audit(String(out.html), facts) };
    } catch (e) { problem = `\n\nPoprzednia odpowiedź była błędna: ${(e as Error).message}. Zwróć kompletny wiersz <tr>…</tr> z domkniętymi znacznikami.`; }
  }
  throw new UserError("Model nie zwrócił poprawnego bloku. Sformułuj polecenie inaczej.");
}

/** Live offer: prices, fleet and dates from the public site. */
