import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useApp, useBrands } from '../lib/app.jsx'
import { Icon } from './Icon.jsx'
import { spring } from './ui.jsx'

/** Which brand the whole panel works on. The button never moves; the list opens over the page. */
export function BrandMenu() {
  const { brandId, setBrandId } = useApp(), brands = useBrands(), [open, setOpen] = useState(false), box = useRef(null), list = useRef(null)
  const brand = brands.find((b) => b.id === brandId)
  const close = (focus) => { setOpen(false); if (focus) box.current?.querySelector('button').focus() }
  useEffect(() => {
    if (!open) return
    list.current?.querySelector('[aria-checked=true]')?.focus()
    const out = (e) => { if (!box.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('pointerdown', out); return () => document.removeEventListener('pointerdown', out)
  }, [open])
  const key = (e) => {
    if (!open) return
    if (e.key === 'Escape') { e.stopPropagation(); return close(true) }
    if (e.key === 'Tab') return setOpen(false)
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!step) return
    e.preventDefault(); const all = [...list.current.querySelectorAll('button')], i = all.indexOf(document.activeElement); all[(i + step + all.length) % all.length].focus()
  }
  return <div className="bm" ref={box} onKeyDown={key}>
    <button className="bm-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`Marka: ${brand?.name ?? ''}. Zmień`} onClick={() => setOpen(!open)}>
      <i style={{ background: brand?.color }} /><span className="bm-n"><AnimatePresence mode="wait" initial={false}><motion.span key={brandId} initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -10, opacity: 0 }} transition={{ duration: 0.15 }}>{brand?.name ?? ' '}</motion.span></AnimatePresence></span>
      <motion.span className="bm-a" animate={{ rotate: open ? 180 : 0 }} transition={spring}><Icon name="down" size={18} /></motion.span></button>
    <AnimatePresence>{open && <motion.div ref={list} role="menu" aria-label="Wybierz markę" className="bm-list" initial={{ opacity: 0, y: -8, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.98 }} transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}>
      <p>Wybierz markę</p>
      {brands.map((b) => <button key={b.id} role="menuitemradio" aria-checked={b.id === brandId} onClick={() => { setBrandId(b.id); close(true) }}><i style={{ background: b.color }} /><span>{b.name}</span>{b.id === brandId && <Icon name="done" size={19} />}</button>)}
    </motion.div>}</AnimatePresence></div>
}
