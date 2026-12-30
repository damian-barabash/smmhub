import { useEffect, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import { useApp, useBrands } from '../lib/app.jsx'
import { useData } from '../lib/data.js'
import { sb } from '../lib/supabase.js'
import { ago } from '../lib/format.js'
import { BrandMenu } from './BrandMenu.jsx'
import { Logo } from './Logo.jsx'
import { Icon } from './Icon.jsx'
import { Marker } from './Marker.jsx'
import { Btn, Sheet } from './ui.jsx'

const NAV = [['Praca', [['/', 'home', 'Pulpit'], ['/kalendarz', 'calendar', 'Kalendarz'], ['/mailingi', 'letter', 'Mailingi']]],
  ['Zasoby', [['/szablony', 'layout', 'Szablony'], ['/media', 'gallery', 'Zdjęcia i wideo'], ['/wiedza', 'book', 'Baza wiedzy'], ['/ustawienia', 'settings', 'Ustawienia']]]]
const FLAT = NAV.flatMap((g) => g[1])

export function Shell({ children }) {
  const { me, isAdmin, brandId } = useApp(), brands = useBrands(), loc = useLocation()
  const [menu, setMenu] = useState(false), [news, setNews] = useState(false)
  const [seen, setSeen] = useState(() => +localStorage.getItem('smm_seen') || 0)
  const brand = brands.find((b) => b.id === brandId)
  const here = FLAT.find(([p]) => p === '/' + (loc.pathname.split('/')[1] ?? ''))
  const act = useData('activity', () => sb.from('activity').select('*, profiles(display_name)').order('id', { ascending: false }).limit(30), ['activity'])
  const review = useData(`review-${brandId}`, async () => { const { count, error } = await sb.from('items').select('id', { count: 'exact', head: true }).eq('brand_id', brandId).eq('status', 'review'); return { data: count ?? 0, error } }, ['items']).data
  const latest = act.data?.[0]?.id ?? 0
  useEffect(() => { setMenu(false); document.title = `${here?.[2] ?? 'Pulpit'} | smmhub` }, [loc.pathname])
  const openNews = () => { setNews(true); setSeen(latest); localStorage.setItem('smm_seen', latest) }
  const nav = () => NAV.map(([g, items]) => <div key={g} className="nav-g"><h2>{g}</h2>{items.map(([to, ic, t]) => <NavLink key={to} to={to} end={to === '/'}><Icon name={ic} size={21} /><span>{t}</span>{to === '/kalendarz' && review > 0 && <b title="Do akceptacji">{review}</b>}</NavLink>)}</div>)
  const user = <div className="me"><Icon name="user" size={24} /><div><strong>{me.display_name || me.username}</strong><small>{isAdmin ? 'Administrator' : 'Gość, tylko podgląd'}</small></div><Btn icon="logout" aria-label="Wyloguj" onClick={() => sb.auth.signOut()} /></div>

  return <motion.div className="app" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>
    <a className="skip" href="#main">Przejdź do treści</a>
    <aside className="side-l"><div className="side-logo"><Logo /></div><BrandMenu /><nav aria-label="Główne"><Marker at={loc.pathname} className="nav-on" />{nav()}</nav>{user}</aside>
    <header className="bar"><div className="bar-logo"><Logo /></div><strong className="bar-t"><AnimatePresence mode="wait"><motion.span key={here?.[2]} initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -12, opacity: 0 }} transition={{ duration: 0.16 }}>{here?.[2]}</motion.span></AnimatePresence></strong>
      <span className="bar-b">{brand?.name}</span><div className="bar-m"><BrandMenu /></div>
      <Btn icon="bell" className={`bell ${latest > seen && seen ? 'new' : ''}`} aria-label="Powiadomienia" onClick={openNews} /></header>
    <div className="body">{children}</div>
    <nav className="tabbar" aria-label="Skróty"><Marker at={loc.pathname} className="nav-on" />{FLAT.filter(([p]) => ['/', '/kalendarz', '/mailingi', '/media'].includes(p)).map(([to, ic, t]) => <NavLink key={to} to={to} end={to === '/'}><Icon name={ic} size={23} /><span>{t.split(' ')[0]}</span></NavLink>)}
      <button onClick={() => setMenu(true)}><Icon name="menu" size={23} /><span>Więcej</span></button></nav>
    <Sheet open={menu} onClose={() => setMenu(false)} title="Menu"><nav className="menu-nav"><Marker at={loc.pathname} className="nav-on" />{nav()}</nav>{user}</Sheet>
    <Sheet open={news} onClose={() => setNews(false)} title="Powiadomienia" side><Feed rows={act.data ?? []} /></Sheet>
  </motion.div>
}
const KIND = { approved: ['done', 'Zaakceptowano'], published: ['plane', 'Opublikowano'], failed: ['danger', 'Nie udało się opublikować'], plan: ['calendar', ''], image: ['gallery', ''], settings: ['settings', ''], user: ['users', ''], offer: ['calendar', ''], publish: ['plane', ''] }
export function Feed({ rows }) {
  if (!rows.length) return <p className="mute">Tu pojawią się akceptacje, publikacje i zmiany zespołu.</p>
  return <ul className="feed"><AnimatePresence initial={false}>{rows.map((r) => <motion.li key={r.id} layout="position" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
    <Icon name={(KIND[r.kind] ?? ['star'])[0]} /><div>{KIND[r.kind]?.[1] && <>{KIND[r.kind][1]}: </>}{r.text}<small>{r.profiles?.display_name ? `${r.profiles.display_name}, ` : ''}{ago(r.created_at)}</small></div></motion.li>)}</AnimatePresence></ul>
}
