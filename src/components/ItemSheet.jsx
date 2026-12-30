import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useApp, useBrands, useLines } from '../lib/app.jsx'
import { useData } from '../lib/data.js'
import { api, run, sb } from '../lib/supabase.js'
import { draftMark } from '../../shared/text.js'
import { ago, CHANNELS, fDate, FORMATS, fTime, warsawParts, warsawToUtc } from '../lib/format.js'
import { Icon } from './Icon.jsx'
import { Act, Area, Btn, Confirm, Failed, Field, Prompt, Sheet, Skeleton, Status } from './ui.jsx'
import { MediaChoice } from './MediaChoice.jsx'

export function ItemSheet({ id, onClose }) {
  return <Sheet open={!!id} onClose={onClose} title="Publikacja" side wide>{id && <Loader key={id} id={id} onClose={onClose} />}</Sheet>
}
function Loader({ id, onClose }) {
  const q = useData(`item-${id}`, () => sb.from('items').select('*').eq('id', id).maybeSingle(), ['items'])
  if (q.error && !q.data) return <Failed text={q.error} retry={q.reload} />
  if (q.data === undefined) return <Skeleton h={90} n={4} />
  if (!q.data) return <p className="mute">Ta pozycja została usunięta.</p>
  return <Post item={q.data} reload={q.reload} onClose={onClose} />
}
export const locked = (i) => ['writing', 'publishing', 'published'].includes(i.status)

/** Local edits over the live row: remote changes flow in, except for the fields being edited here. */
export function useDraft(item, fields) {
  const [d, set] = useState({})
  useEffect(() => { set({}) }, [item.id])
  const dirty = fields.filter((f) => f in d && d[f] !== item[f])
  return { v: { ...item, ...d }, set: (p) => set((x) => ({ ...x, ...p })), dirty, reset: () => set({}), patch: Object.fromEntries(dirty.map((f) => [f, d[f]])) }
}

function Post({ item, reload, onClose }) {
  const { isAdmin, attempt } = useApp(), brand = useBrands().find((b) => b.id === item.brand_id), lines = useLines(item.brand_id)
  const D = useDraft(item, ['title', 'copy', 'hashtags', 'cta', 'channels', 'format', 'line_id']), { v } = D
  const [offer, setOffer] = useState(null), ro = !isAdmin || locked(item)
  const save = async (patch, ok) => { const r = await attempt(async () => { const x = await run(sb.from('items').update(patch).eq('id', item.id).select('id')); if (!x.length) throw new Error('Nie zapisano: brak uprawnień.') }, ok); if (r) { await reload(); D.reset() } return r }
  const w = warsawParts(item.scheduled_at), notes = item.confirm_notes
  const auto = v.channels.some((c) => c === 'instagram' || c === 'facebook')
  const block = D.dirty.length ? 'Najpierw zapisz zmiany.' : !item.copy.trim() ? 'Brakuje tekstu.' : draftMark(item.copy) ? `Usuń z tekstu notatkę roboczą: „${draftMark(item.copy)}”` : v.channels.includes('instagram') && !item.media_ids.length ? 'Instagram wymaga zdjęcia lub wideo.' : ''
  return <div className="item">
    <div className="item-top"><Status value={item.status} /><span>{fDate(item.scheduled_at)}, {fTime(item.scheduled_at)}</span><span>{lines.find((l) => l.id === item.line_id)?.name}</span></div>
    {item.error && <p className="note bad"><Icon name="danger" />{item.error}</p>}
    {item.status === 'writing' && <p className="note"><span className="spin" />AI przygotowuje tekst. Pojawi się tutaj sam.</p>}
    <section className="grp"><Field label="Temat"><Area min={1} value={v.title} onChange={(title) => D.set({ title })} readOnly={ro} maxLength={200} /></Field>
    {item.brief && <p className="mute">{item.brief}</p>}</section>
    <section className="grp"><h3>Zdjęcie lub wideo</h3><MediaChoice item={item} readOnly={ro} reload={reload} /></section>
    <section className="grp"><h3>Treść</h3>
    <Field label="Tekst" hint={`${v.copy.length} znaków${v.channels.includes('instagram') && v.copy.length + v.hashtags.length > 2190 ? ', Instagram przyjmie najwyżej 2200' : ''}`}><Area min={6} value={v.copy} onChange={(copy) => D.set({ copy })} readOnly={ro} /></Field>
    <AnimatePresence>{offer && <motion.div className="offer" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}><div><h3>Propozycja AI</h3><p className="pre">{offer.copy}</p>{offer.notes.map((n) => <p key={n} className="note bad"><Icon name="danger" />{n}</p>)}
      <div className="acts"><Btn kind="main" icon="done" onClick={() => { D.set({ copy: offer.copy, hashtags: offer.hashtags || v.hashtags }); setOffer(null) }}>Użyj</Btn><Btn icon="close" onClick={() => setOffer(null)}>Odrzuć</Btn><Act icon="star" onClick={() => attempt(() => run(sb.from('lessons').insert({ brand_id: item.brand_id, scope: 'copy', rule: offer.ask })), 'AI będzie o tym pamiętać.')}>Zapamiętaj jako zasadę</Act></div></div></motion.div>}</AnimatePresence>
    {!ro && item.copy && <Prompt placeholder="Co zmienić w tekście?" ideas={['Skróć o połowę', 'Mocniejszy początek', 'Bardziej konkretnie', 'Cieplejszy ton']} disabled={D.dirty.includes('copy')} onSend={async (t) => { const r = await attempt(() => api('item.rewrite', { id: item.id, instruction: t })); if (r) setOffer({ ...r, ask: t }); return !!r }} />}
    {!ro && D.dirty.includes('copy') && <p className="hint">Zapisz zmiany, żeby AI pracowało na aktualnym tekście.</p>}
    <div className="two"><Field label="Hashtagi"><input value={v.hashtags} onChange={(e) => D.set({ hashtags: e.target.value })} readOnly={ro} /></Field><Field label="Wezwanie do działania"><input value={v.cta} onChange={(e) => D.set({ cta: e.target.value })} readOnly={ro} /></Field></div></section>
    <section className="grp"><h3>Termin i kanały</h3><div className="two"><When item={item} ro={ro} save={save} /><Field label="Format"><select value={v.format} disabled={ro} onChange={(e) => D.set({ format: e.target.value })}>{['post', 'carousel', 'reel', 'story'].map((f) => <option key={f} value={f}>{FORMATS[f]}</option>)}</select></Field></div>
    <div className="field"><span className="field-l">Kanały</span><div className="toggles">{['instagram', 'facebook', 'linkedin'].map((c) => <button key={c} type="button" disabled={ro} aria-pressed={v.channels.includes(c)} className={v.channels.includes(c) ? 'on' : ''} onClick={() => D.set({ channels: v.channels.includes(c) ? v.channels.filter((x) => x !== c) : [...v.channels, c] })}><Icon name={c} />{CHANNELS[c]}</button>)}</div>{v.channels.includes('linkedin') && <span className="hint">LinkedIn publikujesz ręcznie. Instagram i Facebook wychodzą same.</span>}</div></section>
    <Notes item={item} save={save} ro={ro} />
    <History item={item} ro={ro} onRestore={(s) => D.set({ copy: s.copy, hashtags: s.hashtags, cta: s.cta })} />
    <Comments id={item.id} />
    {isAdmin && <div className="item-foot"><AnimatePresence mode="popLayout" initial={false}>
      {D.dirty.length > 0 && <motion.div key="s" className="acts" layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }}><Act kind="main" icon="done" onClick={() => save(D.patch, 'Zapisano.')}>Zapisz zmiany</Act><Btn onClick={D.reset}>Cofnij</Btn></motion.div>}
      {!D.dirty.length && <motion.div key="a" className="acts" layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }}>
        {['draft', 'review'].includes(item.status) && <Act kind="main" icon="done" disabled={!!block || notes.length > 0} onClick={() => save({ status: 'approved' }, auto ? 'Zaakceptowano. Post wyjdzie o czasie.' : 'Zaakceptowano.')}>Akceptuję</Act>}
        {item.status === 'approved' && <><Confirm kind="main" icon="plane" ask="Opublikować teraz?" disabled={!auto} onClick={() => attempt(() => api('item.publish', { id: item.id }), 'Publikuję.')}>Opublikuj teraz</Confirm><Act onClick={() => save({ status: 'review' }, 'Akceptacja cofnięta.')}>Cofnij akceptację</Act></>}
        {item.status === 'failed' && <><Confirm kind="main" icon="refresh" ask="Ponowić publikację?" onClick={() => attempt(() => api('item.publish', { id: item.id }), 'Ponawiam.')}>Ponów</Confirm><Act onClick={() => save({ status: 'review', error: null })}>Wróć do edycji</Act></>}
        {['approved', 'failed'].includes(item.status) && <Act icon="cup" onClick={() => save({ status: 'published', published_at: new Date().toISOString(), error: null }, 'Oznaczono jako opublikowane.')}>Opublikowano ręcznie</Act>}
        {item.copy && <Act icon="copy" className="slim" onClick={() => attempt(() => navigator.clipboard.writeText([item.copy, item.hashtags].filter(Boolean).join('\n\n')), 'Tekst skopiowany.')}>Kopiuj</Act>}
        {['draft', 'review'].includes(item.status) && <Act icon="magic" className="slim" onClick={() => attempt(() => api('item.write', { id: item.id }), 'AI pisze od nowa.')}>{item.copy ? 'Napisz od nowa' : 'Napisz z AI'}</Act>}
        {!locked(item) && <Confirm icon="trash" className="end" aria-label="Usuń publikację" ask="Usunąć?" onClick={async () => { if (await attempt(() => run(sb.from('items').delete().eq('id', item.id)), 'Usunięto.')) onClose() }} />}
      </motion.div>}</AnimatePresence>
      {['draft', 'review'].includes(item.status) && !D.dirty.length && (block || notes.length > 0) && <p className="hint">{block || 'Odhacz punkty do sprawdzenia, żeby zaakceptować.'}</p>}</div>}
  </div>
}
export function When({ item, ro, save }) {
  const w = warsawParts(item.scheduled_at), [d, setD] = useState(w.date), [t, setT] = useState(w.time)
  useEffect(() => { setD(w.date); setT(w.time) }, [item.scheduled_at])
  const changed = d !== w.date || t !== w.time
  return <div className="field"><span className="field-l">Termin</span><div className="when-in"><input type="date" aria-label="Data" value={d} disabled={ro} onChange={(e) => setD(e.target.value)} /><input type="time" aria-label="Godzina" value={t} disabled={ro} onChange={(e) => setT(e.target.value)} />{changed && d && t && <Act kind="main" icon="done" aria-label="Zapisz termin" onClick={() => save({ scheduled_at: warsawToUtc(d, t) }, item.status === 'approved' ? 'Nowy termin wymaga ponownej akceptacji.' : 'Termin zmieniony.')} />}</div></div>
}
export function Notes({ item, save, ro }) {
  const n = item.confirm_notes
  return <AnimatePresence>{n.length > 0 && <motion.div className="notes" exit={{ opacity: 0, height: 0 }}><h3>Do sprawdzenia przed akceptacją</h3><ul><AnimatePresence>{n.map((x) => <motion.li key={x} layout exit={{ opacity: 0, x: 30 }}><label className="check"><input type="checkbox" disabled={ro} checked={false} onChange={() => save({ confirm_notes: n.filter((y) => y !== x) })} />{x}</label></motion.li>)}</AnimatePresence></ul></motion.div>}</AnimatePresence>
}
export function History({ item, onRestore, ro }) {
  const { data = [] } = useData(`ver-${item.id}`, () => sb.from('item_versions').select('*').eq('item_id', item.id).order('id', { ascending: false }).limit(12), ['items'])
  if (!data.length) return null
  return <details className="fold"><summary><Icon name="history" />Poprzednie wersje ({data.length})<Icon name="down" size={16} /></summary><ul className="vers">{data.map((v) => <li key={v.id}><div><b>{ago(v.created_at)}</b><small>{v.reason}</small><p>{(v.snapshot.subject || v.snapshot.copy || '').slice(0, 140)}</p></div>{!ro && <Btn icon="undo" onClick={() => onRestore(v.snapshot)}>Przywróć</Btn>}</li>)}</ul></details>
}
export function Comments({ id }) {
  const { isAdmin, attempt, me } = useApp(), [t, setT] = useState('')
  const q = useData(`com-${id}`, () => sb.from('item_comments').select('*, profiles(display_name)').eq('item_id', id).order('id'), ['item_comments'])
  const list = q.data ?? []
  if (!isAdmin && !list.length) return null
  return <div className="comments"><h3>Komentarze</h3><ul><AnimatePresence initial={false}>{list.map((c) => <motion.li key={c.id} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className={c.author === me.id ? 'mine' : ''}><small>{c.profiles?.display_name}, {ago(c.created_at)}</small><p>{c.body}</p></motion.li>)}</AnimatePresence></ul>
    {isAdmin && <form onSubmit={async (e) => { e.preventDefault(); if (t.trim() && await attempt(() => run(sb.from('item_comments').insert({ item_id: id, body: t.trim() })))) { setT(''); q.reload() } }}><input value={t} onChange={(e) => setT(e.target.value)} placeholder="Napisz do zespołu" aria-label="Komentarz" maxLength={4000} /><Btn type="submit" icon="chat" disabled={!t.trim()} aria-label="Dodaj komentarz" /></form>}</div>
}

export function NewItem({ date, kind = 'post', onClose, onMade }) {
  return <Sheet open={!!date} onClose={onClose} title="Nowa pozycja">{date && <NewForm {...{ date, kind, onMade }} />}</Sheet>
}
function NewForm({ date, kind: k0, onMade }) {
  const { brandId, attempt, me } = useApp(), lines = useLines(brandId)
  const [kind, setKind] = useState(k0), [title, setTitle] = useState(''), [brief, setBrief] = useState(''), [d, setD] = useState(date), [t, setT] = useState(k0 === 'post' ? '18:00' : '10:00'), [line, setLine] = useState('')
  const mine = lines.filter((l) => l.kind === kind)
  const make = (ai) => attempt(async () => {
    const l = mine.find((x) => x.id === line)
    const tpl = kind === 'mailing' ? (await run(sb.from('templates').select('id,is_default').eq('archived', false).order('is_default', { ascending: false }).limit(1)))[0]?.id : null
    const [i] = await run(sb.from('items').insert({ brand_id: brandId, kind, title: title.trim(), brief: brief.trim(), scheduled_at: warsawToUtc(d, t), line_id: l?.id ?? null, channels: kind === 'mailing' ? ['mailing'] : l?.channels ?? ['instagram', 'facebook'], format: kind === 'mailing' ? 'newsletter' : 'post', template_id: tpl, created_by: me.id }).select('id,kind'))
    if (ai) await api('item.write', { id: i.id })
    onMade(i)
  })
  return <div className="stack">
    <div className="toggles">{[['post', 'Post'], ['mailing', 'Mailing']].map(([x, n]) => <button key={x} type="button" aria-pressed={kind === x} className={kind === x ? 'on' : ''} onClick={() => { setKind(x); setLine(''); setT(x === 'post' ? '18:00' : '10:00') }}><Icon name={x === 'post' ? 'gallery' : 'letter'} />{n}</button>)}</div>
    <Field label="Temat"><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="O czym ma być?" /></Field>
    <Field label="Co przekazać" hint="AI napisze na tej podstawie."><Area value={brief} onChange={setBrief} maxLength={2000} /></Field>
    <div className="two"><Field label="Data"><input type="date" value={d} onChange={(e) => setD(e.target.value)} /></Field><Field label="Godzina"><input type="time" value={t} onChange={(e) => setT(e.target.value)} /></Field></div>
    {mine.length > 0 && <Field label="Linia"><select value={line} onChange={(e) => setLine(e.target.value)}><option value="">Bez linii</option>{mine.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>}
    <div className="acts"><Act kind="main" icon="magic" disabled={!title.trim() || !d || !t} onClick={() => make(true)}>Utwórz i napisz z AI</Act><Act disabled={!title.trim() || !d || !t} onClick={() => make(false)}>Tylko utwórz</Act></div></div>
}
