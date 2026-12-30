import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import { useApp, useLines } from '../lib/app.jsx'
import { useData } from '../lib/data.js'
import { run, sb } from '../lib/supabase.js'
import { addDays, fTime, fWeek, monday, monthName, polishDays, shiftMonth, STATUS, today, warsawParts, warsawToUtc } from '../lib/format.js'
import { Icon } from '../components/Icon.jsx'
import { Btn, Empty, Failed, Skeleton, spring, Status, Tabs } from '../components/ui.jsx'
import { ItemSheet, NewItem } from '../components/ItemSheet.jsx'
import { PlanSheet } from '../components/PlanSheet.jsx'

const WD = ['Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob', 'Nd']
export default function Calendar() {
  const { brandId, isAdmin, attempt } = useApp(), lines = useLines(brandId), go = useNavigate(), [sp, setSp] = useSearchParams()
  const now = today(), asked = sp.get('m')
  const month = /^20\d\d-(0[1-9]|1[0-2])-01$/.test(asked ?? '') ? asked : now.slice(0, 8) + '01'
  const [dir, setDir] = useState(1), [kind, setKind] = useState('all'), [plan, setPlan] = useState(null), [add, setAdd] = useState(null), [over, setOver] = useState(null)
  const open = sp.get('id')
  const patch = (o) => setSp((p) => { const n = new URLSearchParams(p); for (const [k, v] of Object.entries(o)) v ? n.set(k, v) : n.delete(k); return n }, { replace: true })
  const move = (n) => { setDir(n); patch({ m: shiftMonth(month, n) }) }
  const end = addDays(shiftMonth(month, 1), -1), first = monday(month), weeks = []
  for (let d = first; d <= end; d = addDays(d, 7)) weeks.push(Array.from({ length: 7 }, (_, i) => addDays(d, i)))
  const last = weeks.at(-1)[6]
  const q = useData(`cal-${brandId}-${month}`, () => sb.from('items').select('id,kind,status,title,scheduled_at,channels,format,line_id,confirm_notes').eq('brand_id', brandId).gte('scheduled_at', warsawToUtc(first, '00:00')).lt('scheduled_at', warsawToUtc(addDays(last, 1), '00:00')).order('scheduled_at').limit(500), ['items'])
  const ev = useData(`calev-${month}`, () => sb.from('calendar_events').select('*').lte('date', last).or(`date.gte.${first},date_to.gte.${first}`), ['calendar_events']).data ?? []
  const plans = useData(`plans-${brandId}-${month}`, () => sb.from('plans').select('*').eq('brand_id', brandId).eq('month', month).order('created_at', { ascending: false }).limit(1), ['plans']).data?.[0]
  const years = [...new Set([first, last].map((d) => +d.slice(0, 4)))].flatMap(polishDays)
  const eventsOn = (d) => [...ev.filter((e) => d >= e.date && d <= (e.date_to ?? e.date) && (!e.brand_id || e.brand_id === brandId)), ...years.filter((e) => e.date === d)]
  const items = (q.data ?? []).filter((i) => kind === 'all' || i.kind === kind).map((i) => ({ ...i, day: warsawParts(i.scheduled_at).date }))
  const color = (i) => lines.find((l) => l.id === i.line_id)?.color ?? '#CFCFCF'
  const show = (i) => i.kind === 'mailing' ? go(`/mailingi/${i.id}`) : patch({ id: i.id })
  const drop = async (e, day) => {
    e.preventDefault(); setOver(null)
    const i = items.find((x) => x.id === e.dataTransfer.getData('text/plain')); if (!i || i.day === day) return
    await attempt(() => run(sb.from('items').update({ scheduled_at: warsawToUtc(day, warsawParts(i.scheduled_at).time) }).eq('id', i.id).select('id')), i.status === 'approved' ? 'Przeniesiono. Nowy termin wymaga ponownej akceptacji.' : 'Przeniesiono.'); q.reload()
  }
  const writing = items.filter((i) => i.status === 'writing').length, inMonth = items.filter((i) => i.day >= month && i.day <= end)
  const chip = (i) => <motion.button layoutId={`i-${i.id}`} key={i.id} className={`chip ${i.kind} ${i.status}`} style={{ '--c': color(i), '--s': STATUS[i.status][1] }} onClick={() => show(i)} layout="position" transition={spring} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.12 } }} title={`${i.title} (${STATUS[i.status][0]})`}
    draggable={isAdmin && !['published', 'publishing', 'writing'].includes(i.status)} onDragStartCapture={(e) => { e.dataTransfer.setData('text/plain', i.id); e.dataTransfer.effectAllowed = 'move' }}>
    <span className="chip-m"><i />{fTime(i.scheduled_at)}{i.channels.slice(0, 3).map((c) => <Icon key={c} name={c} size={14} />)}</span><span className="chip-t">{i.title}</span></motion.button>
  return <>
    <div className="head"><div className="mnav"><Btn icon="left" aria-label="Poprzedni miesiąc" onClick={() => move(-1)} /><h1><AnimatePresence mode="popLayout" initial={false} custom={dir}><motion.span key={month} initial={{ x: dir * 14, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: dir * -14, opacity: 0 }}>{monthName(month)}</motion.span></AnimatePresence></h1><Btn icon="right" aria-label="Następny miesiąc" onClick={() => move(1)} /></div>
      <Tabs label="Rodzaj" value={kind} onChange={setKind} items={[['all', 'Wszystko'], ['post', 'Posty'], ['mailing', 'Mailingi']]} />
      {isAdmin && <div className="acts"><Btn icon="add" onClick={() => setAdd(now > month ? now : month)}>Dodaj</Btn><Btn kind="main" icon="magic" onClick={() => setPlan(month < now.slice(0, 8) + '01' ? now.slice(0, 8) + '01' : month)}>Ułóż plan</Btn></div>}</div>
    <AnimatePresence>{plans && (['queued', 'planning', 'writing', 'failed'].includes(plans.status)) && <motion.div className={`strip ${plans.status}`} initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}><div>{plans.status === 'failed' ? <><Icon name="danger" />Plan nie powstał: {plans.error}</> : <><span className="spin" />{plans.status === 'writing' ? `AI pisze teksty, zostało ${writing}` : 'AI dobiera tematy do strategii, oferty i świąt'}</>}</div></motion.div>}</AnimatePresence>
    {plans?.theme && <p className="theme">{plans.theme}</p>}
    {q.error && !q.data ? <Failed text={q.error} retry={q.reload} /> : !q.data ? <Skeleton h={120} n={5} /> : <>
      <motion.div key={month} className="cal" initial={{ opacity: 0, x: dir * 14 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
        {WD.map((d) => <div key={d} className="cal-h">{d}</div>)}
        {weeks.flat().map((d) => <div key={d} className={`day ${d < month || d > end ? 'off' : ''} ${d === now ? 'now' : ''} ${over === d ? 'over' : ''}`} onDragOver={(e) => { if (isAdmin) { e.preventDefault(); setOver(d) } }} onDragLeave={() => setOver((o) => o === d ? null : o)} onDrop={(e) => drop(e, d)}>
          <div className="day-h"><b>{+d.slice(8)}</b>{isAdmin && <button className="day-add" aria-label={`Dodaj ${d}`} onClick={() => setAdd(d)}><Icon name="add" size={18} /></button>}</div>
          {eventsOn(d).map((e) => <span key={e.title} className={`ev ${e.kind}`} title={e.note || e.title}>{e.title}</span>)}
          <AnimatePresence initial={false}>{items.filter((i) => i.day === d).map(chip)}</AnimatePresence></div>)}
      </motion.div>
      <div className="agenda">{Array.from({ length: +end.slice(8) }, (_, i) => addDays(month, i)).map((d) => { const its = items.filter((i) => i.day === d), evs = eventsOn(d); if (!its.length && !evs.length) return null
        return <section key={d} className={d === now ? 'now' : ''}><h2><b>{+d.slice(8)}</b>{fWeek(d + 'T12:00:00Z')}</h2><div>{evs.map((e) => <span key={e.title} className={`ev ${e.kind}`}>{e.title}</span>)}{its.map((i) => <button key={i.id} className="ag" style={{ '--c': color(i) }} onClick={() => show(i)}><span>{fTime(i.scheduled_at)}{i.channels.map((c) => <Icon key={c} name={c} size={16} />)}</span><strong>{i.title}</strong><Status value={i.status} /></button>)}</div></section> })}
        {!inMonth.length && <Empty icon="calendar" title="Pusty miesiąc">{isAdmin ? 'Ułóż plan przyciskiem u góry albo dodaj pojedynczą pozycję.' : 'Nic tu jeszcze nie zaplanowano.'}</Empty>}</div></>}
    <ItemSheet id={open} onClose={() => patch({ id: null })} /><PlanSheet month={plan} onClose={() => setPlan(null)} /><NewItem date={add} onClose={() => setAdd(null)} onMade={(i) => { setAdd(null); show(i) }} />
  </>
}
