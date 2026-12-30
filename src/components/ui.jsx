import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { Icon } from './Icon.jsx'
import { Marker } from './Marker.jsx'
import { STATUS } from '../lib/format.js'

// One motion language: things arrive in about a quarter of a second, leave faster, never overshoot.
export const ease = [0.22, 1, 0.36, 1]
export const calm = { duration: 0.26, ease }
export const spring = { type: 'spring', duration: 0.36, bounce: 0 } // things that travel: menu marker, tabs, switches
export const pop = { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0 }, transition: calm }

export function Btn({ kind = 'ghost', icon, busy, children, className = '', type = 'button', ...p }) {
  return <button type={type} className={`btn ${kind} ${children ? '' : 'only'} ${className}`} disabled={busy || p.disabled} {...p}>
    {(icon || busy) && <span className="btn-ic"><AnimatePresence initial={false}>
      {busy ? <motion.span key="b" className="spin" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} />
        : <motion.span key={icon} initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}><Icon name={icon} size={19} /></motion.span>}
    </AnimatePresence></span>}
    {children && <span>{children}</span>}
  </button>
}
/** Button that shows progress while its async handler runs. */
export function Act({ onClick, ...p }) {
  const [busy, set] = useState(false), [slow, setSlow] = useState(false), live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  // a quick action finishes before the spinner would only flicker
  useEffect(() => { if (!busy) return setSlow(false); const t = setTimeout(() => setSlow(true), 160); return () => clearTimeout(t) }, [busy])
  return <Btn {...p} busy={slow || p.busy} onClick={async (e) => { if (busy) return; set(true); try { await onClick(e) } finally { if (live.current) set(false) } }} />
}
/** Asks in place: the first press arms the button, the second one runs it. */
export function Confirm({ children, ask = 'Na pewno?', onClick, ...p }) {
  const [armed, set] = useState(false)
  useEffect(() => { if (armed) { const t = setTimeout(() => set(false), 3500); return () => clearTimeout(t) } }, [armed])
  return <Act {...p} kind={armed ? 'danger' : p.kind} aria-label={armed ? ask : p['aria-label']} onClick={async () => { if (!armed) return set(true); set(false); await onClick() }}>{armed ? ask : children}</Act>
}
export function Field({ label, hint, children, className = '' }) {
  return <label className={`field ${className}`}><span className="field-l">{label}</span>{children}{hint && <span className="hint">{hint}</span>}</label>
}
export function Area({ value, onChange, min = 3, ...p }) {
  const ref = useRef(null)
  useEffect(() => { const e = ref.current; e.style.height = 'auto'; e.style.height = e.scrollHeight + 2 + 'px' }, [value])
  return <textarea ref={ref} rows={min} value={value} onChange={(e) => onChange(e.target.value)} {...p} />
}
export function Tabs({ value, onChange, items, label }) {
  return <div className="tabs" role="tablist" aria-label={label}><Marker at={value} find="[aria-selected=true]" className="tab-bg" />{items.map(([k, t, n]) => <button key={k} role="tab" aria-selected={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>
    <span>{t}</span>{n > 0 && <b>{n}</b>}</button>)}</div>
}
export function Switch({ checked, onChange, label, disabled }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className={`switch ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}><i /></button>
}
export function Stepper({ value, onChange, min = 0, max = 14, label, disabled }) {
  return <div className="stepper" role="group" aria-label={label}>
    <button type="button" aria-label="Mniej" disabled={disabled || value <= min} onClick={() => onChange(value - 1)}>−</button>
    <span><AnimatePresence mode="popLayout" initial={false}><motion.b key={value} initial={{ y: 8, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -8, opacity: 0 }} transition={{ duration: 0.16 }}>{value}</motion.b></AnimatePresence></span>
    <button type="button" aria-label="Więcej" disabled={disabled || value >= max} onClick={() => onChange(value + 1)}>+</button></div>
}
export function Status({ value }) {
  const [t, c] = STATUS[value] ?? STATUS.draft
  return <motion.span key={value} className={`status ${value}`} style={{ '--c': c }} initial={{ opacity: 0 }} animate={{ opacity: 1 }}><i />{t}</motion.span>
}
export const Skeleton = ({ h = 80, n = 1 }) => Array.from({ length: n }, (_, i) => <div key={i} className="skel" style={{ height: h }} />)
export function Empty({ icon = 'star', title, children }) {
  return <motion.div className="empty" {...pop}><Icon name={icon} size={40} /><h3>{title}</h3><p>{children}</p></motion.div>
}
export function Failed({ text, retry }) {
  return <div className="empty"><Icon name="danger" size={36} /><h3>Nie udało się wczytać danych</h3><p>{text}</p><Btn icon="refresh" onClick={retry}>Spróbuj ponownie</Btn></div>
}

const FOCUS = 'a[href],button:not(:disabled),textarea,input,select,iframe,[tabindex]:not([tabindex="-1"])'
/** Modal (centre) or drawer (right edge, bottom sheet on phones). Traps focus, closes on Escape. */
export function Sheet({ open, onClose, title, children, side = false, wide = false, foot }) {
  return createPortal(<AnimatePresence>{open && <Panel key="p" {...{ onClose, title, children, side, wide, foot }} />}</AnimatePresence>, document.body)
}
function Panel({ onClose, title, children, side, wide, foot }) {
  const ref = useRef(null), id = useId(), close = useRef(onClose); close.current = onClose
  useEffect(() => {
    const back = document.activeElement
    ref.current.focus()
    const key = (e) => {
      const all = document.querySelectorAll('.sheet'); if (all[all.length - 1] !== ref.current) return
      if (e.key === 'Escape') { e.stopPropagation(); close.current() }
      if (e.key === 'Tab') {
        const f = [...ref.current.querySelectorAll(FOCUS)]; if (!f.length) return
        if (e.shiftKey && (document.activeElement === f[0] || document.activeElement === ref.current)) { e.preventDefault(); f[f.length - 1].focus() }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus() }
      }
    }
    document.addEventListener('keydown', key); document.body.classList.add('locked')
    return () => { document.removeEventListener('keydown', key); if (document.querySelectorAll('.sheet').length <= 1) document.body.classList.remove('locked'); back?.focus?.() }
  }, [])
  const phone = window.innerWidth < 760
  const from = phone ? { y: '100%' } : side ? { x: '100%' } : { opacity: 0, scale: 0.98, y: 10 }
  return <motion.div className={`veil ${side ? 'side' : ''}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.22 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
    <motion.section ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={id} className={`sheet ${side ? 'side' : ''} ${wide ? 'wide' : ''}`} initial={from} animate={{ x: 0, y: 0, opacity: 1, scale: 1 }} exit={{ ...from, transition: { duration: 0.2, ease: [0.4, 0, 1, 1] } }} transition={{ duration: phone || side ? 0.36 : 0.24, ease: [0.32, 0.72, 0, 1] }}>
      <header><h2 id={id}>{title}</h2><Btn icon="close" aria-label="Zamknij" onClick={onClose} /></header>
      <div className="sheet-b">{children}</div>{foot && <footer>{foot}</footer>}
    </motion.section></motion.div>
}
/** AI prompt line used by posts, mail blocks and graphics. */
export function Prompt({ placeholder, onSend, ideas = [], disabled }) {
  const [v, set] = useState(''), [busy, setBusy] = useState(false), live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const send = async (text) => { if (!text.trim() || busy) return; setBusy(true); const ok = await onSend(text.trim()); if (live.current) { setBusy(false); if (ok) set('') } }
  return <div className={`prompt ${busy ? 'busy' : ''}`}>
    <form onSubmit={(e) => { e.preventDefault(); send(v) }}><Icon name="magic" /><input value={v} onChange={(e) => set(e.target.value)} placeholder={busy ? 'AI pracuje…' : placeholder} aria-label={placeholder} disabled={disabled || busy} maxLength={2000} /><Btn kind="main" type="submit" icon="plane" busy={busy} disabled={!v.trim() || disabled} aria-label="Wyślij polecenie" /></form>
    {ideas.length > 0 && <div className="ideas">{ideas.map((i) => <button key={i} type="button" disabled={busy || disabled} onClick={() => send(i)}>{i}</button>)}</div>}</div>
}
