import { Component, lazy, Suspense } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { useApp } from './lib/app.jsx'
import { Shell } from './components/Shell.jsx'
import { Ready } from './components/Ready.jsx'
import { Skeleton, Btn, Empty } from './components/ui.jsx'
import Login from './pages/Login.jsx'

// after a deploy the old chunk names are gone: reload once instead of showing an error
const page = (load) => lazy(() => load().catch((e) => { if (!sessionStorage.getItem('smm_re')) { sessionStorage.setItem('smm_re', '1'); location.reload(); return new Promise(() => {}) } throw e }).then((m) => { sessionStorage.removeItem('smm_re'); return m }))
const Home = page(() => import('./pages/Home.jsx')), Calendar = page(() => import('./pages/Calendar.jsx')), Mailings = page(() => import('./pages/Mailings.jsx')), MailEdit = page(() => import('./pages/MailEdit.jsx'))
const Templates = page(() => import('./pages/Templates.jsx')), Media = page(() => import('./pages/Media.jsx')), Knowledge = page(() => import('./pages/Knowledge.jsx')), Settings = page(() => import('./pages/Settings.jsx'))

class Guard extends Component {
  state = { e: null }
  static getDerivedStateFromError(e) { return { e } }
  componentDidUpdate(p) { if (p.at !== this.props.at && this.state.e) this.setState({ e: null }) }
  render() { return this.state.e ? <Empty icon="danger" title="Ta strona się zatrzymała"><Ready />{String(this.state.e.message)} <Btn icon="refresh" onClick={() => location.reload()}>Odśwież</Btn></Empty> : this.props.children }
}

export default function App() {
  const { session, me } = useApp(), loc = useLocation()
  const top = '/' + (loc.pathname.split('/')[1] ?? ''), key = loc.pathname.startsWith('/mailingi/') || loc.pathname.startsWith('/szablony/') ? loc.pathname : top
  if (session === undefined) return null
  return <LayoutGroup><AnimatePresence mode="wait">
    {!session || !me ? <motion.div key="login" exit={{ opacity: 0 }} transition={{ duration: 0.2 }}><Login /><Ready /></motion.div>
      : <Shell key="shell"><AnimatePresence mode="wait" onExitComplete={() => window.scrollTo(0, 0)}>
        <motion.main key={key} id="main" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
          <Guard at={key}><Suspense fallback={<Skeleton h={120} n={4} />}><Routes location={loc}>
            <Route path="/" element={<Home />} /><Route path="/kalendarz" element={<Calendar />} />
            <Route path="/mailingi" element={<Mailings />} /><Route path="/mailingi/:id" element={<MailEdit kind="item" />} />
            <Route path="/szablony" element={<Templates />} /><Route path="/szablony/:id" element={<MailEdit kind="template" />} />
            <Route path="/media" element={<Media />} /><Route path="/wiedza" element={<Knowledge />} /><Route path="/ustawienia" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes><Ready /></Suspense></Guard></motion.main></AnimatePresence></Shell>}
  </AnimatePresence></LayoutGroup>
}
