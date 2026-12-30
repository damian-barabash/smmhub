import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'motion/react'
import { useApp } from '../lib/app.jsx'
import { useData } from '../lib/data.js'
import { run, sb } from '../lib/supabase.js'
import { parseMail } from '../../shared/mailhtml.js'
import { Act, Area, Btn, Empty, Failed, Field, Sheet, Skeleton } from '../components/ui.jsx'

export default function Templates() {
  const { isAdmin, attempt } = useApp(), go = useNavigate(), [add, setAdd] = useState(false)
  const q = useData('templates', () => sb.from('templates').select('*').eq('archived', false).order('is_default', { ascending: false }).order('created_at'), ['templates'])
  return <><div className="head"><h1>Szablony mailingów</h1>{isAdmin && <div className="acts"><Btn kind="main" icon="add" onClick={() => setAdd(true)}>Dodaj szablon</Btn></div>}</div>
    {q.error && !q.data ? <Failed text={q.error} retry={q.reload} /> : !q.data ? <Skeleton h={300} n={1} /> : !q.data.length ? <Empty icon="layout" title="Brak szablonów">Wklej HTML dowolnego maila, a smmhub sam rozpozna w nim bloki.</Empty>
      : <div className="tpls">{q.data.map((t, i) => <motion.article key={t.id} className="tpl" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 6) * 0.03 }}><button className="tpl-v" onClick={() => go(`/szablony/${t.id}`)} aria-label={`Otwórz ${t.name}`}><iframe title={t.name} srcDoc={t.html} sandbox="" tabIndex={-1} loading="lazy" /></button>
        <h2>{t.name}</h2><p className="mute">{t.description || `${parseMail(t.html).blocks.length} bloków`}</p>{t.is_default ? <span className="tag">Domyślny dla AI</span> : isAdmin && <Act icon="star" onClick={() => attempt(async () => { await run(sb.from('templates').update({ is_default: false }).eq('is_default', true)); await run(sb.from('templates').update({ is_default: true }).eq('id', t.id)); q.reload() }, 'AI będzie używać tego szablonu.')}>Ustaw jako domyślny</Act>}</motion.article>)}</div>}
    <Sheet open={add} onClose={() => setAdd(false)} title="Nowy szablon">{add && <Add done={(id) => go(`/szablony/${id}`)} />}</Sheet></>
}
function Add({ done }) {
  const { attempt, brandId } = useApp(), [name, setName] = useState(''), [html, setHtml] = useState('')
  let info = ''; if (html.trim()) { const { blocks } = parseMail(html); const n = blocks.reduce((s, b) => s + b.slots.length, 0); info = n ? `Rozpoznano ${blocks.length} bloków i ${n} pól do edycji.` : 'Nie widzę tu treści maila. Wklej cały kod HTML.' }
  const ok = name.trim() && /<\w+/.test(html) && !info.startsWith('Nie')
  return <div className="stack"><Field label="Nazwa"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} /></Field>
    <Field label="Plik HTML"><input type="file" accept=".html,.htm,text/html" onChange={async (e) => { const f = e.target.files[0]; if (f) { setHtml(await f.text()); if (!name) setName(f.name.replace(/\.html?$/, '')) } }} /></Field>
    <Field label="albo wklej kod" hint={info}><textarea className="code" rows={9} value={html} onChange={(e) => setHtml(e.target.value)} spellCheck="false" /></Field>
    <Act kind="main" icon="done" className="big" disabled={!ok} onClick={() => attempt(async () => { const [t] = await run(sb.from('templates').insert({ name: name.trim(), html, brand_id: brandId }).select('id')); done(t.id) }, 'Szablon dodany.')}>Dodaj szablon</Act></div>
}
