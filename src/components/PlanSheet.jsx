import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp, useBrands, useLines, useSettings } from '../lib/app.jsx'
import { useData } from '../lib/data.js'
import { api, sb } from '../lib/supabase.js'
import { monthName, plural, polishDays, shiftMonth, today, warsawToUtc } from '../lib/format.js'
import { planSlots } from '../../shared/schedule.js'
import { Act, Area, Field, Sheet, Stepper } from './ui.jsx'

export function PlanSheet({ month, onClose }) {
  return <Sheet open={!!month} onClose={onClose} title="Plan miesiąca">{month && <Form start={month} onClose={onClose} />}</Sheet>
}
function Form({ start, onClose }) {
  const { brandId, attempt } = useApp(), brand = useBrands().find((b) => b.id === brandId), lines = useLines(brandId), { map } = useSettings(), go = useNavigate()
  const first = today().slice(0, 8) + '01'
  const [month, setMonth] = useState(start), [wishes, setWishes] = useState(''), [posts, setPosts] = useState(3), [mails, setMails] = useState(3), [replace, setReplace] = useState(false)
  useEffect(() => { if (map?.schedule) { setPosts(map.schedule.posts_per_week); setMails(map.schedule.mailings_per_week) } }, [!!map])
  const busy = useData(`count-${brandId}-${month}`, () => sb.from('items').select('status,plan_id').eq('brand_id', brandId).gte('scheduled_at', warsawToUtc(month, '00:00')).lt('scheduled_at', warsawToUtc(shiftMonth(month, 1), '00:00')), ['items']).data ?? []
  const own = useData(`ev-${month}`, () => sb.from('calendar_events').select('*').gte('date', month).lt('date', shiftMonth(month, 1)).order('date'), ['calendar_events']).data ?? []
  const slots = planSlots({ month, lines, postsPerWeek: posts, mailingsPerWeek: mails, from: today() > month ? today() : undefined })
  const p = slots.filter((s) => s.kind === 'post').length, m = slots.length - p
  const days = [...own, ...polishDays(+month.slice(0, 4)).filter((d) => d.date.startsWith(month.slice(0, 7)))].sort((a, b) => a.date.localeCompare(b.date))
  const loose = busy.filter((i) => i.plan_id && ['draft', 'review'].includes(i.status)).length
  return <div className="stack">
    <p className="mute">Marka: {brand?.name}</p>
    <Field label="Miesiąc"><select value={month} onChange={(e) => { setMonth(e.target.value); setReplace(false) }}>{Array.from({ length: 7 }, (_, i) => shiftMonth(first, i)).map((x) => <option key={x} value={x}>{monthName(x)}</option>)}</select></Field>
    <div className="two"><div className="field"><span className="field-l">Posty w tygodniu</span><Stepper label="Posty w tygodniu" value={posts} onChange={setPosts} /></div><div className="field"><span className="field-l">Mailingi w tygodniu</span><Stepper label="Mailingi w tygodniu" value={mails} max={7} onChange={setMails} /></div></div>
    <Field label="Życzenia na ten miesiąc" hint="Np. główny produkt, wydarzenie, czego unikać."><Area value={wishes} onChange={setWishes} maxLength={4000} placeholder="Mocniej pokazujemy Ice Driving Laponia, w połowie miesiąca seria o hamowaniu" /></Field>
    <div className="field"><span className="field-l">AI uwzględni</span><ul className="chips">{days.map((d) => <li key={d.date + d.title}>{+d.date.slice(8)}. {d.title}</li>)}{!days.length && <li>brak świąt i wydarzeń</li>}</ul></div>
    {busy.length > 0 && <div className="note"><p>W tym miesiącu jest już {busy.length} {plural(busy.length, 'pozycja', 'pozycje', 'pozycji')}.</p>{loose > 0 && <label className="check"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />Zastąp {loose} niezaakceptowanych z poprzedniego planu. Zaakceptowane i dodane ręcznie zostają.</label>}</div>}
    <Act kind="main" icon="magic" className="big" disabled={!slots.length} onClick={async () => { if (await attempt(() => api('plan.create', { brand_id: brandId, month, wishes, posts_per_week: posts, mailings_per_week: mails, replace }), 'AI układa plan. Pozycje pojawią się w kalendarzu.')) { onClose(); go(`/kalendarz?m=${month}`) } }}>Ułóż {p} {plural(p, 'post', 'posty', 'postów')} i {m} {plural(m, 'mailing', 'mailingi', 'mailingów')}</Act>
  </div>
}
