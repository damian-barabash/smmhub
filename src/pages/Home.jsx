import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'motion/react'
import { useApp, useSettings } from '../lib/app.jsx'
import { useData } from '../lib/data.js'
import { sb } from '../lib/supabase.js'
import { addDays, ago, fDate, fTime, monday, monthName, plural, shiftMonth, STATUS, today, warsawToUtc, warsawParts } from '../lib/format.js'
import { Icon } from '../components/Icon.jsx'
import { Btn, Failed, Skeleton, Status } from '../components/ui.jsx'
import { Feed } from '../components/Shell.jsx'
import { ItemSheet } from '../components/ItemSheet.jsx'
import { PlanSheet } from '../components/PlanSheet.jsx'

const rise = { hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0, transition: { duration: 0.3, ease: [0.22, 1, 0.36, 1] } } }
const Card = ({ className = '', ...p }) => <motion.section variants={rise} className={`card ${className}`} {...p} />

function Donut({ parts, total }) {
  const R = 62, C = 2 * Math.PI * R; let at = 0
  return <svg viewBox="0 0 160 160" className="donut" role="img" aria-label={parts.map((p) => `${p.t}: ${p.n}`).join(', ')}>
    <circle cx="80" cy="80" r={R} className="donut-0" />
    {parts.map((p) => { const len = (p.n / total) * C, off = at; at += len; return <motion.circle key={p.k} cx="80" cy="80" r={R} stroke={p.c} strokeDasharray={`${Math.max(0, len - (parts.length > 1 ? 3 : 0))} ${C}`} initial={{ strokeDashoffset: C }} animate={{ strokeDashoffset: -off }} transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }} /> })}
    <text x="80" y="80" className="donut-n">{total}</text><text x="80" y="101" className="donut-t">{plural(total, 'pozycja', 'pozycje', 'pozycji')}</text></svg>
}
function Rhythm({ label, n, goal }) {
  return <div className="rhythm"><div><span>{label}</span><b>{n}<small> / {goal}</small></b></div><div className="ticks">{Array.from({ length: Math.max(goal, n) }, (_, i) => <motion.i key={i} className={i < n ? 'on' : ''} initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ delay: 0.25 + i * 0.05 }} />)}</div></div>
}

export default function Home() {
  const { brandId, isAdmin, me } = useApp(), go = useNavigate(), { map } = useSettings()
  const [open, setOpen] = useState(null), [plan, setPlan] = useState(false)
  const now = today(), month = now.slice(0, 8) + '01', next = shiftMonth(month, 1), week = monday(now)
  const lo = week < month ? week : month
  const q = useData(`home-${brandId}-${month}`, () => sb.from('items').select('id,kind,status,title,scheduled_at,channels,confirm_notes,error').eq('brand_id', brandId).gte('scheduled_at', warsawToUtc(lo, '00:00')).lt('scheduled_at', warsawToUtc(shiftMonth(month, 4), '00:00')).order('scheduled_at').limit(500), ['items'])
  const feed = useData('activity', () => sb.from('activity').select('*, profiles(display_name)').order('id', { ascending: false }).limit(30), ['activity'])
  const team = useData('team', () => sb.from('profiles').select('id,display_name,role,active').eq('active', true).order('created_at'), ['profiles'])
  const jobs = useData('jobs-live', () => sb.from('jobs').select('id,kind,status,error,created_at').in('status', ['queued', 'running', 'failed']).gte('created_at', new Date(Date.now() - 864e5).toISOString()).order('id', { ascending: false }).limit(60), ['jobs'])
  if (q.error && !q.data) return <Failed text={q.error} retry={q.reload} />
  if (!q.data) return <Skeleton h={130} n={4} />
  const all = q.data.map((i) => ({ ...i, day: warsawParts(i.scheduled_at).date }))
  const inWeek = all.filter((i) => i.day >= week && i.day <= addDays(week, 6))
  const waiting = all.filter((i) => i.status === 'review'), alarms = all.filter((i) => i.status === 'failed' || (i.status === 'review' && i.day <= addDays(now, 2) && i.day >= now))
  // near the end of a month the next one is what matters
  const focus = all.filter((i) => i.day >= month && i.day < next).length ? month : next, set = all.filter((i) => i.day >= focus && i.day < shiftMonth(focus, 1))
  const parts = Object.entries(STATUS).map(([k, [t, c]]) => ({ k, t, c, n: set.filter((i) => i.status === k).length })).filter((p) => p.n)
  const soon = all.filter((i) => i.scheduled_at >= new Date().toISOString() && i.status !== 'published').slice(0, 7)
  const s = map?.schedule ?? {}, live = (jobs.data ?? []).filter((j) => j.status !== 'failed')
  const target = [1, 2, 3].map((n) => shiftMonth(month, n)).find((m) => !all.some((i) => i.day.startsWith(m.slice(0, 7)))) // first month nobody has planned yet
  return <>
    <h1>Dzień dobry, {me.display_name || me.username}</h1>
    <motion.div className="home" initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.03 } } }}>
      <div className="home-main">
        <div className="kpis">
          <Card><span>Do akceptacji</span><b className="num">{waiting.length}</b><small>{waiting.length ? `najbliższa ${fDate(waiting[0].scheduled_at)}` : 'wszystko sprawdzone'}</small></Card>
          <Card><span>Zaakceptowane i w kolejce</span><b className="num">{all.filter((i) => i.status === 'approved').length}</b><small>posty wyjdą same o czasie</small></Card>
          <Card className="kpi-r"><Rhythm label="Posty w tym tygodniu" n={inWeek.filter((i) => i.kind === 'post').length} goal={s.posts_per_week ?? 3} /><Rhythm label="Mailingi w tym tygodniu" n={inWeek.filter((i) => i.kind === 'mailing').length} goal={s.mailings_per_week ?? 3} /></Card>
        </div>
        <Card className="hi month"><h2>{monthName(focus)}</h2>{set.length ? <div className="month-b"><Donut parts={parts} total={set.length} /><ul className="legend">{parts.map((p) => <li key={p.k}><i style={{ background: p.c }} />{p.t}<b>{p.n}</b></li>)}</ul></div> : <p className="mute">Na ten miesiąc nie ma jeszcze żadnych pozycji.</p>}</Card>
        <Card className="lined"><div className="card-h"><h2>Najbliższe publikacje</h2><Btn icon="calendar" onClick={() => go('/kalendarz')}>Kalendarz</Btn></div>
          {soon.length ? <ul className="rows">{soon.map((i) => <motion.li layout="position" key={i.id}><button onClick={() => i.kind === 'mailing' ? go(`/mailingi/${i.id}`) : setOpen(i.id)}><span className="when"><b>{fDate(i.scheduled_at)}</b>{fTime(i.scheduled_at)}</span><span className="ch">{i.channels.map((c) => <Icon key={c} name={c} size={18} />)}</span><span className="t">{i.title}</span><Status value={i.status} /></button></motion.li>)}</ul> : <p className="mute">Brak zaplanowanych pozycji. Ułóż plan miesiąca, a pojawią się tutaj.</p>}</Card>
      </div>
      <div className="home-side">
        {isAdmin && target && <Card className="accent"><h2>{monthName(target)}</h2><p>AI rozpisze tematy, teksty i mailingi na cały miesiąc według strategii, oferty i świąt. Ty akceptujesz.</p><Btn kind="light" icon="magic" onClick={() => setPlan(target)}>Ułóż plan</Btn></Card>}
        {alarms.length > 0 && <Card className="lined"><h2>Wymaga uwagi</h2><ul className="alarms">{alarms.slice(0, 5).map((i) => <li key={i.id}><button onClick={() => i.kind === 'mailing' ? go(`/mailingi/${i.id}`) : setOpen(i.id)}><Icon name={i.status === 'failed' ? 'danger' : 'clock'} /><span>{i.title}<small>{i.status === 'failed' ? i.error || 'Publikacja nie wyszła' : `Czeka na akceptację, termin ${fDate(i.scheduled_at)}`}</small></span></button></li>)}</ul></Card>}
        {live.length > 0 && <Card className="lined"><h2>AI pracuje</h2><p className="live"><span className="spin" />{live.length} {plural(live.length, 'zadanie', 'zadania', 'zadań')} w toku</p></Card>}
        <Card className="lined"><h2>Ostatnio</h2><Feed rows={(feed.data ?? []).slice(0, 5)} /></Card>
        <Card className="lined"><h2>Zespół</h2><ul className="team">{(team.data ?? []).map((p) => <li key={p.id}><Icon name="user" /><span>{p.display_name}</span><small>{p.role === 'admin' ? 'Administrator' : 'Gość'}</small></li>)}</ul></Card>
      </div>
    </motion.div>
    <ItemSheet id={open} onClose={() => setOpen(null)} /><PlanSheet month={plan} onClose={() => setPlan(false)} />
  </>
}
