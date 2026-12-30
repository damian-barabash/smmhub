import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import { useApp } from '../lib/app.jsx'
import { useData } from '../lib/data.js'
import { api, run, sb } from '../lib/supabase.js'
import { noDash } from '../../shared/text.js'
import * as M from '../../shared/mailhtml.js'
import { Icon } from '../components/Icon.jsx'
import { Act, Area, Btn, Confirm, Empty, Failed, Field, Prompt, Skeleton, Status } from '../components/ui.jsx'
import { Comments, History, locked, Notes, When } from '../components/ItemSheet.jsx'
import { MailImage } from '../components/MailImage.jsx'

export default function MailEdit({ kind }) {
  const { id } = useParams(), table = kind === 'item' ? 'items' : 'templates'
  const q = useData(`${table}-${id}`, () => sb.from(table).select('*').eq('id', id).maybeSingle(), [table])
  if (q.error && !q.data) return <Failed text={q.error} retry={q.reload} />
  if (q.data === undefined) return <Skeleton h={400} />
  if (!q.data) return <Empty icon="letter" title="Nie ma takiego dokumentu">Mógł zostać usunięty.</Empty>
  return <Studio key={id} row={q.data} table={table} isItem={kind === 'item'} reload={q.reload} />
}
const toText = (h) => h.replace(/\s*\n\s*/g, ' ')

function Studio({ row, table, isItem, reload }) {
  const { isAdmin, attempt, brandId, toast } = useApp(), go = useNavigate(), ro = !isAdmin || (isItem && locked(row))
  const [html, setHtml] = useState(row.html), [undo, setUndo] = useState([]), [meta, setMeta] = useState({}), [sel, setSel] = useState(null), [phone, setPhone] = useState(false), [offer, setOffer] = useState(null)
  const base = useRef(row.html)
  // the row changed elsewhere (AI finished, a colleague saved): take it, unless there are unsaved edits here
  useEffect(() => { if (html === base.current) setHtml(row.html); base.current = row.html }, [row.html])
  const metaKeys = isItem ? ['title', 'subject', 'preheader', 'segment'] : ['name', 'description'], v = { ...row, ...meta }
  const dirtyMeta = metaKeys.filter((k) => k in meta && meta[k] !== row[k]), dirty = html !== row.html || dirtyMeta.length > 0
  useEffect(() => { if (!dirty) return; const f = (e) => e.preventDefault(); window.addEventListener('beforeunload', f); return () => window.removeEventListener('beforeunload', f) }, [dirty])
  const change = useCallback((next) => setHtml((cur) => { if (next === cur) return cur; setUndo((u) => [...u.slice(-39), cur]); return next }), [])
  const parsed = useMemo(() => M.parseMail(html), [html]), block = parsed.blocks.find((b) => b.id === sel)
  const save = async (patch, ok) => { const r = await attempt(async () => { const x = await run(sb.from(table).update(patch).eq('id', row.id).select('id')); if (!x.length) throw new Error('Nie zapisano: brak uprawnień.') }, ok); if (r) await reload(); return r }
  const saveAll = async () => {
    let h = html; if (isItem && ('preheader' in meta || 'subject' in meta)) h = M.applySlots(h, { pre: M.cleanInline(v.preheader) }, { subject: v.subject })
    let lost = []
    if (M.imagesOf(h).some((i) => !i.src.includes('/object/public/media/mail/'))) await attempt(async () => { const r = await api('mail.host', { html: h }); h = r.html; lost = r.failed }) // pictures from other servers get a copy here
    h = noDash(h) // the database does the same; without this the page would look unsaved
    if (await save({ ...Object.fromEntries(dirtyMeta.map((k) => [k, noDash(meta[k])])), html: h }, 'Zapisano.')) { setHtml(h); base.current = h; setMeta({}); setUndo([]) }
    if (lost.length) toast(`Nie udało się skopiować obrazu: ${lost[0]}`, 'error')
  }
  const panel = useRef(null) // on phones the fields sit above the preview
  useEffect(() => { if (sel && window.innerWidth <= 1000) panel.current.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, [sel])
  const set = (sid, val) => change(M.applySlots(html, { [sid]: val }))
  const shown = offer ? offer.html : html
  return <>
    <div className="head studio-h"><Btn icon="left" aria-label="Wróć" onClick={() => go(isItem ? '/mailingi' : '/szablony')} /><h1>{isItem ? v.subject || v.title : v.name}</h1>{isItem && <Status value={row.status} />}
      <div className="acts"><Btn icon={phone ? 'phone' : 'monitor'} aria-label={phone ? 'Widok telefonu, przełącz na komputer' : 'Widok komputera, przełącz na telefon'} onClick={() => setPhone(!phone)} />
        {!ro && <Btn icon="undo" aria-label="Cofnij zmianę" disabled={!undo.length} onClick={() => { setHtml(undo.at(-1)); setUndo(undo.slice(0, -1)) }} />}
        <Act icon="copy" disabled={!html} onClick={() => attempt(() => navigator.clipboard.writeText(html), 'Kod HTML skopiowany.')}>Kopiuj HTML</Act>
        <Btn icon="download" aria-label="Pobierz HTML" disabled={!html} onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' })); a.download = `${(v.subject || v.title || v.name).replace(/[^\p{L}\d]+/gu, '-').slice(0, 60)}.html`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000) }} /></div></div>
    <div className="studio">
      <div className={`stage ${phone ? 'phone' : ''}`}>{shown ? <Preview html={shown} sel={sel} onSel={(b) => { if (!offer) setSel(b) }} phone={phone} /> : row.status === 'writing' ? <Empty icon="magic" title="AI pisze ten mailing">Podgląd pojawi się tutaj sam.</Empty>
        : <Empty icon="letter" title="Jest treść, nie ma jeszcze HTML">{isAdmin ? <Act kind="main" icon="magic" onClick={() => attempt(() => api('item.write', { id: row.id, instruction: row.copy ? `Użyj tej treści przygotowanej przez zespół, nie zmieniaj jej sensu:\n${row.copy}`.slice(0, 2000) : '' }), 'AI składa mailing.')}>Złóż mailing z szablonu</Act> : 'Mailing czeka na złożenie.'}{row.copy && <span className="pre copy-prev">{row.copy}</span>}</Empty>}</div>
      <div className="panel" ref={panel}>
        {isItem && row.error && <p className="note bad"><Icon name="danger" />{row.error}</p>}
        <AnimatePresence mode="wait">
          {offer ? <motion.div key="o" className="stack" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.1 } }}><h2>Propozycja AI</h2><p className="mute">Podgląd pokazuje zmieniony blok. Zostawiasz?</p>{offer.notes.map((n) => <p key={n} className="note bad"><Icon name="danger" />{n}</p>)}<div className="acts"><Btn kind="main" icon="done" onClick={() => { change(offer.html); setOffer(null) }}>Zostaw</Btn><Btn icon="close" onClick={() => setOffer(null)}>Odrzuć</Btn></div></motion.div>
          : block ? <motion.div key={'b'} className="stack" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.1 } }}>
            <div className="card-h"><h2>Blok {parsed.blocks.indexOf(block) + 1} z {parsed.blocks.length}</h2><Btn icon="close" aria-label="Odznacz blok" onClick={() => setSel(null)} /></div>
            {!ro && <Prompt placeholder="Co zmienić w tym bloku?" ideas={['Skróć', 'Mocniejszy nagłówek', 'Inne kolory']} onSend={async (t) => { const r = await attempt(() => api('mail.block', { brand_id: row.brand_id ?? brandId, html, block: sel, instruction: t })); if (r) setOffer(r); return !!r }} />}
            {!ro && <div className="acts"><Btn icon="up" aria-label="Przesuń w górę" disabled={block === parsed.blocks[0]} onClick={() => { change(M.moveBlock(html, sel, -1)); setSel(`b${+sel.slice(1) - 1}`) }} /><Btn icon="down" aria-label="Przesuń w dół" disabled={block === parsed.blocks.at(-1)} onClick={() => { change(M.moveBlock(html, sel, 1)); setSel(`b${+sel.slice(1) + 1}`) }} /><Btn icon="copy" onClick={() => change(M.duplicateBlock(html, sel))}>Powiel</Btn><Btn icon="trash" onClick={() => { change(M.removeBlock(html, sel)); setSel(null) }}>Usuń</Btn></div>}
            {block.slots.map((s) => s.type === 'image' ? <MailImage key={`${sel}-${s.id}`} slot={{ ...s, src: s.value.replace(/&amp;/g, '&') }} ro={ro} onDone={(p) => change(M.setImage(html, s.id, p))} /> : <Field key={`${sel}-${s.id}`} label={{ text: 'Tekst', link: 'Link' }[s.type]}>{s.type === 'text' ? <SlotText value={toText(s.value)} ro={ro} onDone={(x) => set(s.id, x)} /> : <span className="with-btn"><SlotUrl value={s.value.replace(/&amp;/g, '&')} ro={ro} onDone={(x) => attempt(async () => { if (!M.safeUrl(x)) throw new Error('Adres musi zaczynać się od https://, mailto: lub tel:'); set(s.id, x) })} /></span>}</Field>)}
            {!block.slots.length && <p className="mute">Ten blok to odstęp lub linia.</p>}
          </motion.div>
          : <motion.div key="m" className="stack" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.1 } }}>
            {html && <p className="note"><Icon name="pen" />Kliknij fragment podglądu, żeby go zmienić ręcznie lub poleceniem.</p>}
            {isItem ? <><Field label="Temat maila" hint={`${v.subject.length} znaków, najlepiej do 60`}><Area min={1} value={v.subject} readOnly={ro} onChange={(subject) => setMeta({ ...meta, subject })} /></Field><Field label="Preheader"><Area min={1} value={v.preheader} readOnly={ro} onChange={(preheader) => setMeta({ ...meta, preheader })} /></Field><Field label="Odbiorcy"><input value={v.segment} readOnly={ro} onChange={(e) => setMeta({ ...meta, segment: e.target.value })} /></Field>
              <When item={row} ro={ro} save={save} /><Notes item={row} ro={ro} save={save} />
              {!ro && html && <Prompt placeholder="Przepisz cały mailing: co zmienić?" disabled={dirty} onSend={(t) => attempt(() => api('item.write', { id: row.id, instruction: t }), 'AI pisze nową wersję.')} />}
              <History item={row} ro={ro} onRestore={(s) => { if (s.html) change(s.html); setMeta({ subject: s.subject, preheader: s.preheader }) }} /><Comments id={row.id} /></>
              : <><Field label="Nazwa"><input value={v.name} readOnly={ro} onChange={(e) => setMeta({ ...meta, name: e.target.value })} /></Field><Field label="Opis"><Area value={v.description} readOnly={ro} onChange={(description) => setMeta({ ...meta, description })} /></Field></>}
          </motion.div>}
        </AnimatePresence>
        {isAdmin && <div className="item-foot"><div className="acts">
          {dirty && !offer && <><Act kind="main" icon="done" onClick={saveAll}>Zapisz zmiany</Act><Btn onClick={() => { setHtml(row.html); setMeta({}); setUndo([]) }}>Cofnij wszystko</Btn></>}
          {!dirty && isItem && ['draft', 'review'].includes(row.status) && <Act kind="main" icon="done" disabled={!html || !row.subject || row.confirm_notes.length > 0} onClick={() => save({ status: 'approved' }, 'Zaakceptowano. Mailing jest gotowy do wysyłki.')}>Akceptuję</Act>}
          {!dirty && isItem && row.status === 'approved' && <><Act kind="main" icon="plane" onClick={() => save({ status: 'published', published_at: new Date().toISOString() }, 'Oznaczono jako wysłany.')}>Wysłano z Pipedrive</Act><Act onClick={() => save({ status: 'review' })}>Cofnij akceptację</Act></>}
          {!dirty && (isItem ? !locked(row) : !row.is_default) && <Confirm icon="trash" ask="Usunąć?" onClick={async () => { if (await attempt(() => run(isItem ? sb.from('items').delete().eq('id', row.id) : sb.from('templates').update({ archived: true }).eq('id', row.id)), 'Usunięto.')) go(isItem ? '/mailingi' : '/szablony') }}>Usuń</Confirm>}</div>
          {isItem && !dirty && row.confirm_notes.length > 0 && ['draft', 'review'].includes(row.status) && <p className="hint">Odhacz punkty do sprawdzenia, żeby zaakceptować.</p>}</div>}
      </div></div>
  </>
}
/** Text of a slot with its bold and coloured parts, edited as people see it. Only what cleanInline allows gets back into the mail. */
function SlotText({ value, onDone, ro }) {
  const ref = useRef(null), safe = useMemo(() => M.cleanInline(value), [value])
  useEffect(() => { if (ref.current.innerHTML !== safe) ref.current.innerHTML = safe }, [safe])
  const done = () => { const t = document.createElement('i'); t.innerHTML = safe; if (ref.current.innerHTML !== t.innerHTML) onDone(M.cleanInline(ref.current.innerHTML)) }
  return <div ref={ref} className="rich" role="textbox" aria-multiline="true" aria-label="Tekst" contentEditable={!ro} suppressContentEditableWarning onBlur={done} onClick={(e) => e.preventDefault()}
    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); document.execCommand('insertLineBreak') } }} onPaste={(e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')) }} />
}
function SlotUrl({ value, onDone, ro }) { const [t, set] = useState(value); useEffect(() => set(value), [value]); return <input value={t} readOnly={ro} spellCheck="false" onChange={(e) => set(e.target.value)} onBlur={() => t !== value && onDone(t)} /> }

/** The mail runs in a sandbox without scripts; clicks are read from outside. */
function Preview({ html, sel, onSel, phone }) {
  const ref = useRef(null), pick = useRef(onSel); pick.current = onSel
  const [h, setH] = useState(900), [wide, setWide] = useState(0), doc = useMemo(() => M.markBlocks(html).replace(/<\/head>/i, '<style>[data-block]{cursor:pointer;outline:2px solid transparent;outline-offset:-2px;transition:outline-color .18s}[data-block]:hover{outline-color:#b894db}[data-block].smm-on{outline-color:#7E49B3;outline-width:3px;outline-offset:-3px}</style></head>'), [html])
  const mark = () => ref.current?.contentDocument?.querySelectorAll('[data-block]').forEach((e) => e.classList.toggle('smm-on', e.dataset.block === sel))
  const size = () => { const b = ref.current?.contentDocument?.body; if (!b) return; setH(Math.max(300, b.scrollHeight)); const t = b.querySelector('table[width="600"]'); setWide(t && t.offsetWidth > 602 ? t.offsetWidth : 0) }
  const ready = () => {
    const d = ref.current.contentDocument; if (!d) return
    d.addEventListener('click', (e) => { e.preventDefault(); const b = e.target.closest?.('[data-block]'); pick.current(b?.dataset.block ?? null) })
    d.querySelectorAll('img').forEach((i) => { if (!i.complete) { i.onload = size; i.onerror = size } })
    mark(); size()
  }
  useEffect(mark, [sel]); useEffect(() => { const t = setTimeout(size, 420); return () => clearTimeout(t) }, [phone])
  return <>{wide > 0 && <p className="note bad"><Icon name="danger" />Mail rozszerzył się do {wide} px zamiast 600. Zwykle winny jest zbyt długi wyraz lub nagłówek: skróć go w bloku.</p>}<iframe ref={ref} title="Podgląd mailingu" srcDoc={doc} sandbox="allow-same-origin" onLoad={ready} style={{ height: h }} /></>
}
