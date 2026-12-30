import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useApp } from '../lib/app.jsx'
import { useData } from '../lib/data.js'
import { api, run, sb } from '../lib/supabase.js'
import { Icon } from './Icon.jsx'
import { Act, Btn, Sheet } from './ui.jsx'
import { Library, Thumb } from './Library.jsx'

const WHY = ['Zły kadr', 'Nieaktualne auto', 'Słaba jakość', 'Nie ten klimat', 'Było niedawno']
/** AI proposes photos, a person picks. Every choice is stored and changes later proposals. */
export function MediaChoice({ item, readOnly, reload }) {
  const { attempt } = useApp(), [lib, setLib] = useState(false), [why, setWhy] = useState(null)
  const ids = [...new Set([...item.media_ids, ...item.media_options])]
  const { data = [] } = useData(`mi-${ids.join()}`, () => ids.length ? sb.from('media_assets').select('*').in('id', ids) : Promise.resolve({ data: [] }), ['media_assets'])
  const get = (l) => l.map((id) => data.find((m) => m.id === id)).filter(Boolean)
  const chosen = get(item.media_ids), options = get(item.media_options.filter((x) => !item.media_ids.includes(x)))
  const upd = (p) => run(sb.from('items').update(p).eq('id', item.id).select('id'))
  const judge = (media_id, verdict, reason = '') => run(sb.from('media_feedback').insert({ media_id, item_id: item.id, verdict, reason }))
  const take = (m) => attempt(async () => { await api('media.public', { id: m.id }); await upd({ media_ids: [...item.media_ids, m.id], media_options: item.media_options.filter((x) => x !== m.id) }); await judge(m.id, 1); await reload() })
  const drop = (m, reason) => attempt(async () => { await judge(m.id, -1, reason); await upd({ media_options: item.media_options.filter((x) => x !== m.id) }); setWhy(null); await reload() }, 'Zapamiętane. Podobne będą rzadziej proponowane.')
  return <div className="mc">
    {chosen.length > 0 && <div className="mc-on"><AnimatePresence>{chosen.map((m) => <motion.figure layout="position" key={m.id} initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }}><Thumb m={m} />{!readOnly && <Btn icon="close" aria-label="Usuń z publikacji" onClick={() => attempt(async () => { await upd({ media_ids: item.media_ids.filter((x) => x !== m.id) }); await reload() })} />}</motion.figure>)}</AnimatePresence></div>}
    {options.length > 0 && !readOnly && <><h3>{chosen.length ? 'Dodać jeszcze któreś?' : 'Które zdjęcie pasuje?'}</h3><div className="mc-opt"><AnimatePresence mode="popLayout">{options.map((m) => <motion.figure layout="position" key={m.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98 }}><Thumb m={m} /><figcaption>{m.description}</figcaption>
      {why === m.id ? <div className="why"><span>Dlaczego nie?</span>{WHY.map((r) => <button key={r} onClick={() => drop(m, r)}>{r}</button>)}<button onClick={() => drop(m, '')}>Bez powodu</button></div>
        : <div className="acts"><Act kind="main" icon="like" onClick={() => take(m)}>To</Act><Btn icon="dislike" aria-label="Nie pasuje" onClick={() => setWhy(m.id)} /></div>}</motion.figure>)}</AnimatePresence></div></>}
    {!readOnly && <div className="acts"><Btn icon="gallery" onClick={() => setLib(true)}>Wybierz z biblioteki</Btn><Act icon="refresh" onClick={() => attempt(async () => { const r = await api('media.suggest', { id: item.id }); if (!r.ids.length) throw new Error('Biblioteka nie ma jeszcze opisanych zdjęć. Podłącz Dysk Google lub wgraj pliki.'); await reload() })}>Inne propozycje</Act></div>}
    {item.visual_brief && <details className="fold"><summary><Icon name="play" />Scenariusz i kadr<Icon name="down" size={16} /></summary><p className="pre">{item.visual_brief}</p></details>}
    <Sheet open={lib} onClose={() => setLib(false)} title="Biblioteka" wide><Library item={item} onPick={async (m) => { await take(m); setLib(false) }} /></Sheet></div>
}
