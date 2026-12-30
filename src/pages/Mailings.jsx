import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'motion/react'
import { useApp } from '../lib/app.jsx'
import { useData } from '../lib/data.js'
import { sb } from '../lib/supabase.js'
import { fDate, fTime, fWeek, today } from '../lib/format.js'
import { Btn, Empty, Failed, Skeleton, Status, Tabs } from '../components/ui.jsx'
import { NewItem } from '../components/ItemSheet.jsx'

export default function Mailings() {
  const { brandId, isAdmin } = useApp(), go = useNavigate(), [tab, setTab] = useState('next'), [add, setAdd] = useState(null)
  const q = useData(`mails-${brandId}`, () => sb.from('items').select('id,status,title,subject,preheader,segment,scheduled_at,confirm_notes').eq('brand_id', brandId).eq('kind', 'mailing').order('scheduled_at').limit(400), ['items'])
  const all = q.data ?? [], sent = (i) => i.status === 'published', list = tab === 'next' ? all.filter((i) => !sent(i)) : all.filter(sent).reverse()
  return <><div className="head"><h1>Mailingi</h1><Tabs label="Widok" value={tab} onChange={setTab} items={[['next', 'Do wysłania', all.filter((i) => i.status === 'review').length], ['sent', 'Wysłane']]} />{isAdmin && <div className="acts"><Btn kind="main" icon="add" onClick={() => setAdd(today())}>Nowy mailing</Btn></div>}</div>
    {q.error && !q.data ? <Failed text={q.error} retry={q.reload} /> : !q.data ? <Skeleton h={90} n={5} /> : !list.length ? <Empty icon="letter" title={tab === 'next' ? 'Nic nie czeka na wysyłkę' : 'Brak wysłanych'}>{tab === 'next' ? 'Mailingi powstają razem z planem miesiąca.' : 'Po wysyłce z Pipedrive oznacz mailing jako wysłany.'}</Empty>
      : <ul className="mails">{list.map((i, n) => <motion.li key={i.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(n, 10) * 0.035 }}><button onClick={() => go(`/mailingi/${i.id}`)}><span className="date"><b>{fDate(i.scheduled_at)}</b>{fWeek(i.scheduled_at)}, {fTime(i.scheduled_at)}</span><span className="what"><strong>{i.subject || i.title}</strong><span>{i.preheader || i.title}</span></span><span className="seg">{i.segment}</span><Status value={i.status} /></button></motion.li>)}</ul>}
    <NewItem date={add} kind="mailing" onClose={() => setAdd(null)} onMade={(i) => go(i.kind === 'mailing' ? `/mailingi/${i.id}` : `/kalendarz?id=${i.id}`)} /></>
}
