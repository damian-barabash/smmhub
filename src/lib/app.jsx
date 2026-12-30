import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { sb } from './supabase.js'
import { startLive, stopLive, useData } from './data.js'
import { Icon } from '../components/Icon.jsx'

const Ctx = createContext(null)
export const useApp = () => useContext(Ctx)

export function AppProvider({ children }) {
  const [session, setSession] = useState(undefined)
  const [me, setMe] = useState(null)
  const [problem, setProblem] = useState('')
  const [toasts, setToasts] = useState([])
  const [brandId, setBrandId] = useState(() => localStorage.getItem('smm_brand') || 'fra')

  const toast = useCallback((text, kind = 'ok') => {
    const id = Math.random()
    setToasts((t) => [...t.slice(-2), { id, text, kind }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3500)
  }, [])
  useEffect(() => {
    sb.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = sb.auth.onAuthStateChange((_, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  const uid = session?.user?.id
  useEffect(() => {
    if (!uid) { setMe(null); stopLive(); return }
    let on = true
    sb.from('profiles').select('*').eq('id', uid).maybeSingle().then(({ data, error }) => {
      if (!on) return
      if (error) return setProblem('Nie udało się pobrać konta. Odśwież stronę.')
      if (!data?.active) { setProblem('To konto jest wyłączone.'); sb.auth.signOut(); return }
      setProblem(''); setMe(data); startLive()
    })
    return () => { on = false }
  }, [uid])

  const value = useMemo(() => ({
    session, me, problem, isAdmin: me?.role === 'admin', toast, brandId,
    setBrandId: (id) => { localStorage.setItem('smm_brand', id); setBrandId(id) },
    /** Run an async action and show its error. Resolves to undefined on failure. */
    attempt: async (fn, ok) => { try { const r = await fn(); if (ok) toast(ok); return r ?? true } catch (e) { toast(e.message, 'error') } },
  }), [session, me, problem, toast, brandId])

  return <Ctx.Provider value={value}>
    {children}
    <div className="toasts" role="status" aria-live="polite">
      <AnimatePresence>{toasts.map((t) => <motion.div key={t.id} layout className={`toast ${t.kind}`} initial={{ opacity: 0, y: 24, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, x: 40 }} transition={{ type: 'spring', stiffness: 420, damping: 32 }}>
        <Icon name={t.kind === 'error' ? 'danger' : 'done'} />{t.text}</motion.div>)}</AnimatePresence>
    </div>
  </Ctx.Provider>
}
export const useBrands = () => useData('brands', () => sb.from('brands').select('*').eq('active', true).order('position')).data ?? []
export const useLines = (brand) => useData(`lines-${brand}`, () => sb.from('content_lines').select('*').eq('brand_id', brand).order('position'), ['content_lines']).data ?? []
export const useSettings = () => { const r = useData('settings', () => sb.from('settings').select('key,value'), ['settings']); return { ...r, map: r.data ? Object.fromEntries(r.data.map((x) => [x.key, x.value])) : null } }
