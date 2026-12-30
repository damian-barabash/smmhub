import { noDash } from "./text.js";
import { db, enqueue, log, must } from "./core.ts";
import { addDays, dueTouches, eventDates, freeDay, isPremium, mentions, parseTripDates, plDate, warsawParts, warsawToUtc } from "./schedule.js";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
const today = () => warsawParts(new Date().toISOString()).date;
const get = async (url: string, headers: Record<string, string> = {}) => {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`${new URL(url).pathname}: ${r.status}`);
  return r;
};
/** "SPORT DRIVING EXPERIENCE" -> "Sport Driving Experience" */
const nice = (s: string) => s === s.toUpperCase() ? s.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : s;
const cheapest = (rows: Row[], key = "price") => { const n = rows.map((r) => Number(r[key])).filter((x) => x > 0); return n.length ? Math.min(...n) : null; };

/**
 * The calendar page renders rows from the site's own database, with the public key shipped in the page.
 * Reading the same rows gives dates the moment they are saved; llms.txt changes only when the site is rebuilt.
 */
async function siteEvents(origin: string): Promise<Row[] | null> {
  const html = await (await get(`${origin}/kalendarz`)).text();
  const src = html.match(/src="(\/assets\/index-[\w-]+\.js)"/)?.[1];
  if (!src) return null;
  const js = await (await get(origin + src)).text();
  const url = js.match(/https:\/\/[a-z0-9]{20}\.supabase\.co/)?.[0], key = js.match(/sb_publishable_[\w-]+|eyJhbGciOi[\w-]+\.[\w-]+\.[\w-]+/)?.[0];
  if (!url || !key) return null;
  const table = async (t: string) => await (await get(`${url}/rest/v1/${t}?select=*&visible=eq.true`, { apikey: key, authorization: `Bearer ${key}` })).json() as Row[];
  const [terms, windows, ice, trips, products, cars] = await Promise.all(["terms", "ice_windows", "ice_packages", "trip_packages", "products", "cars"].map(table));
  // an empty answer means a broken read, not a cancelled season
  if (!terms.length) throw new Error("Kalendarz na stronie jest pusty");
  const TRACK: Row = { lodz: "Tor Łódź", poznan: "Tor Poznań" };
  return [
    ...terms.map((t) => ({
      source_id: `term:${t.id}`, date: t.date, date_to: null, title: nice(String(t.title_pl || "Szkolenie").trim()),
      note: [t.time, TRACK[t.track] ?? t.location_pl, t.address].filter(Boolean).join(", "),
      price: t.type === "sport" ? cheapest(cars, t.track === "poznan" ? "price_3_poznan" : "price_3") : null, currency: "PLN", match: "",
    })),
    ...windows.map((w) => ({
      source_id: `ice:${w.id}`, date: w.date_from, date_to: w.date_to, title: "Ice Driving Laponia",
      note: [String(w.label_pl ?? "").replace(/\s*·\s*/g, ", "), w.sold_out?.length ? `zajęte dni: ${w.sold_out.filter((d: string) => d >= today()).map(plDate).join(", ")}` : ""].filter(Boolean).join(", "),
      price: cheapest(ice), currency: "EUR", match: "lapon|laponi|ice driving|kuusamo",
    })),
    ...products.flatMap((p) => {
      const d = p.date_from ? [p.date_from, p.date_to ?? p.date_from] : parseTripDates(p.trip_dates_pl);
      if (!d) return [];
      const title = nice(String(p.title_pl).trim());
      return [{ source_id: `trip:${p.id}`, date: d[0], date_to: d[1], title, note: "", price: cheapest(trips.filter((x) => x.product_slug === p.slug)) ?? (Number(p.price) || null), currency: "EUR", match: title.split(/\s/)[0].slice(0, 6) }];
    }),
  ];
}

const fromText = (text: string): Row[] => [...text.matchAll(/^- (20\d\d-\d\d-\d\d)\s+([\d:–-]+)?\s*—\s*(.+)$/gm)].map((m) => {
  const [title, ...rest] = m[3].split(/,\s/);
  return { source_id: `text:${m[1]}:${title.trim().slice(0, 80)}`, date: m[1], date_to: null, title: nice(title.trim().slice(0, 120)), note: [m[2], rest.join(", ").trim()].filter(Boolean).join(", "), price: null, currency: "PLN", match: "" };
});

export async function syncOffer() {
  const brands = must(await db.from("brands").select("*").neq("offer_url", "")) as Row[];
  let events = 0, prepared = 0;
  for (const b of brands) {
    const text = await (await get(b.offer_url)).text();
    if (text.length < 500 || /^\s*</.test(text)) throw new Error("Strona oferty zwróciła nieoczekiwaną treść");
    must(await db.from("knowledge_docs").upsert({ brand_id: b.id, title: `Aktualna oferta ze strony ${b.name}`, kind: "offer", priority: 5, always_include: true, content: text, source: b.offer_url }, { onConflict: "source" }).select("id"));
    const origin = new URL(b.offer_url).origin, now = today();
    const rows = (await siteEvents(origin) ?? fromText(text)).filter((r) => (r.date_to ?? r.date) >= now).map((r): Row => ({ ...r, brand_id: b.id, kind: "offer", note: noDash(r.note), title: noDash(r.title) }))
      .sort((x, y) => x.date.localeCompare(y.date));
    await saveEvents(b, rows, now);
    must(await db.from("knowledge_docs").upsert({
      brand_id: b.id, title: "Kalendarz na żywo: terminy ze strony", kind: "offer", priority: 4, always_include: true, source: `${origin}/kalendarz`,
      content: `Stan kalendarza na stronie. Przy różnicach w terminach ten dokument jest ważniejszy niż opis oferty.\n` +
        (rows.map((r) => `- ${eventDates(r)} ${r.date.slice(0, 4)}: ${r.title}${r.note ? `, ${r.note}` : ""}${r.price ? `, od ${r.price} ${r.currency} netto` : ""}`).join("\n") || "Brak nadchodzących terminów."),
    }, { onConflict: "source" }).select("id"));
    events += rows.length;
    prepared += await prepareEvents(b.id, now);
  }
  return { events, prepared };
}

async function saveEvents(b: Row, rows: Row[], now: string) {
  const old = must(await db.from("calendar_events").select("*").eq("brand_id", b.id).eq("kind", "offer").or(`date.gte.${now},date_to.gte.${now}`)) as Row[];
  const left = new Set(old.map((o) => o.id));
  for (const r of rows) {
    const o = old.find((x) => x.source_id === r.source_id) ?? old.find((x) => !x.source_id && x.date === r.date && x.title.toLowerCase() === r.title.toLowerCase());
    if (!o) {
      must(await db.from("calendar_events").insert(r).select("id"));
      await log(null, "offer", `Nowy termin na stronie: ${r.title}, ${eventDates(r)}`);
      continue;
    }
    left.delete(o.id);
    const moved = o.date !== r.date || (o.date_to ?? null) !== (r.date_to ?? null);
    must(await db.from("calendar_events").update({ ...r, ...(moved ? { prepared: [] } : {}) }).eq("id", o.id).select("id"));
    if (moved) await warn(b.id, o, `Termin na stronie zmienił się: było ${eventDates(o)}, jest ${eventDates(r)}. Popraw tekst i datę publikacji.`);
  }
  for (const o of old.filter((x) => left.has(x.id))) {
    await warn(b.id, o, `Termin ${eventDates(o)} (${o.title}) zniknął ze strony. Sprawdź, czy ta publikacja ma sens.`);
    must(await db.from("calendar_events").delete().eq("id", o.id).select("id"));
  }
}

/** The date changed under texts that are waiting: nothing about it may go out until a person looks. */
async function warn(brand_id: string, e: Row, note: string) {
  const items = must(await db.from("items").select("id,title,brief,subject,copy,event_id,confirm_notes").eq("brand_id", brand_id).in("status", ["draft", "review", "approved"]).gte("scheduled_at", new Date().toISOString())) as Row[];
  const hit = items.filter((i) => i.event_id === e.id || mentions(e, { ...i, brief: `${i.brief} ${i.copy}` }));
  for (const i of hit) must(await db.from("items").update({ status: "review", confirm_notes: [...new Set([note, ...i.confirm_notes])] }).eq("id", i.id).select("id"));
  await log(null, "offer", `${note}${hit.length ? ` Pozycji do sprawdzenia: ${hit.length}.` : ""}`);
}

/** Writes the messages whose date is at most two weeks away, so the team has time to approve them. */
async function prepareEvents(brand_id: string, now: string) {
  const events = must(await db.from("calendar_events").select("*").eq("brand_id", brand_id).eq("kind", "offer").eq("use_in_ai", true).gte("date", addDays(now, -20)).order("date")) as Row[];
  const items = must(await db.from("items").select("kind,title,brief,subject,scheduled_at,event_id").eq("brand_id", brand_id).gte("scheduled_at", addDays(now, -90))) as Row[];
  const lines = must(await db.from("content_lines").select("id,name,kind,channels").eq("brand_id", brand_id).eq("active", true).order("position")) as Row[];
  const { data: tpl } = await db.from("templates").select("id").eq("brand_id", brand_id).eq("is_default", true).eq("archived", false).limit(1);
  let n = 0;
  for (const e of events) {
    const { done, make } = dueTouches(e, items, now);
    if (!done.length) continue;
    const rows = make.map((t: Row) => {
      const mail = t.kind === "mailing", line = lines.find((l) => l.kind === t.kind && (mail ? (isPremium(e) ? /wyjazd/i : /kalendarz/i) : /organizacja/i).test(l.name));
      const row = {
        brand_id, event_id: e.id, line_id: line?.id ?? null, kind: t.kind, status: "writing",
        scheduled_at: warsawToUtc(freeDay(t.kind, t.date, items, addDays(now, 1), t.date > e.date ? e.date_to : e.date), mail ? "10:00" : "18:00"),
        channels: mail ? ["mailing"] : line?.channels?.length ? line.channels : ["instagram", "facebook"], format: mail ? "newsletter" : "post",
        title: `${e.title}, ${eventDates(e)}: ${t.short}`.slice(0, 160), brief: `${t.angle} Termin: ${eventDates(e)}${e.note ? `, ${e.note}` : ""}.`,
        template_id: mail ? tpl?.[0]?.id ?? null : null,
      };
      items.push(row);
      return row;
    });
    // marked first: a crash in between loses one message instead of writing it every three hours
    must(await db.from("calendar_events").update({ prepared: [...e.prepared, ...done] }).eq("id", e.id).select("id"));
    if (!rows.length) continue;
    const made = must(await db.from("items").insert(rows).select("id")) as Row[];
    for (const i of made) await enqueue("write_item", { item_id: i.id });
    await log(null, "offer", `Kampania przed terminem: ${e.title}, ${eventDates(e)}. Nowych pozycji: ${made.length}`);
    n += made.length;
  }
  return n;
}
