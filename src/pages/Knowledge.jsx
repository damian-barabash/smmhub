import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useApp, useBrands } from '../lib/app.jsx'
import { useData } from '../lib/data.js'
import { api, run, sb } from '../lib/supabase.js'
import { ago } from '../lib/format.js'
import { Icon } from '../components/Icon.jsx'
import { Act, Area, Btn, Confirm, Empty, Failed, Field, Sheet, Skeleton, Switch, Tabs } from '../components/ui.jsx'

const KIND = { rules: 'Zasady', strategy: 'Strategia', offer: 'Oferta', plan: 'Plany', reference: 'Materiały pomocnicze', archive: 'Archiwum' }
const SCOPE = { copy: 'Teksty', photo: 'Zdjęcia', mailing: 'Mailingi', plan: 'Plan' }
export default function Knowledge() {
  const { isAdmin, attempt, brandId } = useApp(), brands = useBrands(), [tab, setTab] = useState('docs'), [open, setOpen] = useState(null), [find, setFind] = useState('')
  const q = useData(`docs-${brandId}`, () => sb.from('knowledge_docs').select('id,title,kind,priority,use_in_ai,always_include,chars,updated_at,brand_id').or(`brand_id.eq.${brandId},brand_id.is.null`).order('priority').order('title'), ['knowledge_docs'])
  const list = (q.data ?? []).filter((d) => d.title.toLowerCase().includes(find.toLowerCase()))
  const flip = (d, patch) => attempt(async () => { await run(sb.from('knowledge_docs').update(patch).eq('id', d.id).select('id')); await q.reload() })
  return <><div className="head"><h1>Baza wiedzy</h1><Tabs label="Widok" value={tab} onChange={setTab} items={[['docs', 'Dokumenty'], ['lessons', 'Czego AI się nauczyło']]} />{isAdmin && tab === 'docs' && <div className="acts"><Act icon="refresh" onClick={() => attempt(async () => { await api('offer.sync'); q.reload() }, 'Oferta ze strony odświeżona.')}>Odśwież ofertę</Act><Btn kind="main" icon="add" onClick={() => setOpen('new')}>Dodaj dokument</Btn></div>}</div>
    {tab === 'lessons' ? <Lessons /> : <>
      <p className="mute">Z tych materiałów AI pisze posty i mailingi marki {brands.find((b) => b.id === brandId)?.name}. „Zawsze” znaczy, że dokument trafia do każdego polecenia; pozostałe są przeszukiwane pod temat. Przy sprzeczności wygrywa niższy numer.</p>
      <span className="find"><Icon name="search" /><input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Szukaj dokumentu" aria-label="Szukaj dokumentu" /></span>
      {q.error && !q.data ? <Failed text={q.error} retry={q.reload} /> : !q.data ? <Skeleton h={64} n={6} /> : !list.length ? <Empty icon="book" title="Brak dokumentów">{find ? 'Nic nie pasuje do wyszukiwania.' : 'Dodaj strategię lub zasady tej marki.'}</Empty>
        : Object.entries(KIND).map(([k, t]) => { const l = list.filter((d) => d.kind === k); return l.length > 0 && <section key={k} className="docs"><h2>{t}</h2><ul>{l.map((d) => <motion.li layout="position" key={d.id} className={d.use_in_ai ? '' : 'off'}><button onClick={() => setOpen(d.id)}><b>{d.priority}</b><span>{d.title}<small>{Math.max(1, Math.round(d.chars / 1800))} str., {ago(d.updated_at)}</small></span></button>
          <label>Zawsze<Switch label={`Zawsze: ${d.title}`} disabled={!isAdmin || !d.use_in_ai} checked={d.always_include} onChange={(x) => flip(d, { always_include: x })} /></label><label>Dla AI<Switch label={`Dla AI: ${d.title}`} disabled={!isAdmin} checked={d.use_in_ai} onChange={(x) => flip(d, { use_in_ai: x, ...(x ? {} : { always_include: false }) })} /></label></motion.li>)}</ul></section> })}</>}
    <Sheet open={!!open} onClose={() => setOpen(null)} title={open === 'new' ? 'Nowy dokument' : 'Dokument'} side wide>{open && <Doc key={open} id={open} close={() => { setOpen(null); q.reload() }} />}</Sheet></>
}
function Doc({ id, close }) {
  const { data, error, reload } = useData(`doc-${id}`, () => id === 'new' ? Promise.resolve({ data: { title: '', kind: 'reference', priority: 50, content: '' } }) : sb.from('knowledge_docs').select('*').eq('id', id).single())
  if (error && !data) return <Failed text={error} retry={reload} />
  return data ? <DocForm row={data} close={close} /> : <Skeleton h={300} />
}
function DocForm({ row, close }) {
  const { isAdmin, attempt, brandId } = useApp(), [d, setD] = useState(row), auto = row.kind === 'offer' && row.source, ro = !isAdmin || auto
  const save = () => attempt(async () => { const p = { title: d.title.trim(), kind: d.kind, priority: Math.max(1, Math.min(99, +d.priority || 50)), content: d.content }; await run(row.id ? sb.from('knowledge_docs').update(p).eq('id', row.id).select('id') : sb.from('knowledge_docs').insert({ ...p, brand_id: brandId }).select('id')); close() }, 'Zapisano.')
  return <div className="stack">{auto && <p className="note">Pobierane codziennie ze strony: {row.source}</p>}
    <Field label="Tytuł"><input value={d.title} readOnly={ro} onChange={(e) => setD({ ...d, title: e.target.value })} maxLength={200} /></Field>
    <div className="two"><Field label="Rodzaj"><select value={d.kind} disabled={ro} onChange={(e) => setD({ ...d, kind: e.target.value })}>{Object.entries(KIND).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Field><Field label="Priorytet" hint="1 jest najważniejszy"><input type="number" min="1" max="99" value={d.priority} readOnly={ro} onChange={(e) => setD({ ...d, priority: e.target.value })} /></Field></div>
    {!row.id && <Field label="Plik tekstowy"><input type="file" accept=".txt,.md,.csv" onChange={async (e) => { const f = e.target.files[0]; if (f) { const t = await f.text(); setD((x) => ({ ...x, content: t, title: x.title || f.name.replace(/\.\w+$/, '') })) } }} /></Field>}
    <Field label="Treść"><textarea className="doc" rows={22} value={d.content} readOnly={ro} onChange={(e) => setD({ ...d, content: e.target.value })} /></Field>
    {!ro && <div className="acts"><Act kind="main" icon="done" disabled={!d.title.trim() || !d.content.trim()} onClick={save}>Zapisz</Act>{row.id && <Confirm icon="trash" ask="Usunąć dokument?" onClick={async () => { if (await attempt(() => run(sb.from('knowledge_docs').delete().eq('id', row.id)), 'Usunięto.')) close() }}>Usuń</Confirm>}</div>}</div>
}
function Lessons() {
  const { isAdmin, attempt, brandId } = useApp(), [t, setT] = useState(''), [scope, setScope] = useState('copy')
  const q = useData(`lessons-${brandId}`, () => sb.from('lessons').select('*').or(`brand_id.eq.${brandId},brand_id.is.null`).order('id', { ascending: false }), ['lessons'])
  const taste = useData('taste', () => sb.from('tag_taste').select('*').order('score', { ascending: false }), ['media_assets']).data ?? []
  const good = taste.filter((x) => x.score > 0).slice(0, 14), bad = taste.filter((x) => x.score < 0).slice(-14).reverse()
  return <div className="stack narrow">
    {isAdmin && <form className="line-form" onSubmit={async (e) => { e.preventDefault(); if (t.trim() && await attempt(() => run(sb.from('lessons').insert({ brand_id: brandId, scope, rule: t.trim() })), 'Zapamiętane.')) { setT(''); q.reload() } }}><select value={scope} onChange={(e) => setScope(e.target.value)} aria-label="Dotyczy">{Object.entries(SCOPE).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select><input value={t} onChange={(e) => setT(e.target.value)} placeholder="Nowa zasada, np. nie zaczynamy od pytania" aria-label="Zasada" maxLength={500} /><Btn kind="main" type="submit" icon="add" disabled={!t.trim()} aria-label="Dodaj zasadę" /></form>}
    <ul className="lessons"><AnimatePresence initial={false}>{(q.data ?? []).map((l) => <motion.li layout="position" key={l.id} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}><span><small>{SCOPE[l.scope]}</small>{l.rule}</span>{isAdmin && <Confirm icon="trash" aria-label="Usuń zasadę" ask="Usunąć?" onClick={async () => { await attempt(() => run(sb.from('lessons').delete().eq('id', l.id))); q.reload() }} />}</motion.li>)}</AnimatePresence></ul>
    {q.data?.length === 0 && <p className="mute">Jeszcze nic. Zasady dodasz tutaj albo przyciskiem „Zapamiętaj jako zasadę” przy propozycji AI.</p>}
    <h2>Gust zdjęciowy</h2>{taste.length ? <div className="two"><div><h3>Częściej</h3><ul className="chips">{good.map((x) => <li key={x.tag}>{x.tag}</li>)}</ul></div><div><h3>Rzadziej</h3><ul className="chips">{bad.map((x) => <li key={x.tag}>{x.tag}</li>)}</ul></div></div> : <p className="mute">Powstanie z Waszych wyborów „To” i „Nie pasuje” przy postach.</p>}</div>
}
