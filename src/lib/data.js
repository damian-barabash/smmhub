import { useCallback, useEffect, useRef, useState } from 'react'
import { sb } from './supabase.js'

const cache = new Map()
const watchers = new Map() // table -> Set<fn>
let channel
const LIVE = ['items', 'plans', 'jobs', 'media_assets', 'activity', 'item_comments']

export function invalidate(...tables) { for (const t of tables) watchers.get(t)?.forEach((f) => f()) }
export function startLive() {
  if (channel) return
  channel = sb.channel('live')
  for (const t of LIVE) channel.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => invalidate(t))
  let dropped = false
  channel.subscribe((s) => { if (s === 'SUBSCRIBED') { if (dropped) invalidate(...LIVE); dropped = false } else dropped = true })
}
export function stopLive() { if (channel) sb.removeChannel(channel); channel = null; cache.clear() }

/** Cached read that refreshes when one of `tables` changes. */
export function useData(key, fn, tables = []) {
  const [state, set] = useState(() => ({ key, data: cache.get(key), error: null }))
  const ref = useRef(fn); ref.current = fn
  const seq = useRef(0)
  const load = useCallback(async () => {
    const n = ++seq.current
    try {
      const { data, error } = await ref.current()
      if (n !== seq.current) return
      if (error) throw new Error(error.message)
      cache.set(key, data); set({ key, data, error: null })
    } catch (e) { if (n === seq.current) set((s) => ({ key, data: s.key === key ? s.data : cache.get(key), error: e.message })) }
  }, [key])
  useEffect(() => {
    load()
    let t
    const soon = () => { clearTimeout(t); t = setTimeout(load, 250) }
    for (const x of tables) { if (!watchers.has(x)) watchers.set(x, new Set()); watchers.get(x).add(soon) }
    window.addEventListener('focus', soon)
    return () => { clearTimeout(t); seq.current++; tables.forEach((x) => watchers.get(x)?.delete(soon)); window.removeEventListener('focus', soon) }
  }, [load, tables.join()])
  const data = state.key === key ? state.data : cache.get(key)
  return { data, error: state.key === key ? state.error : null, loading: data === undefined && !(state.key === key && state.error), reload: load }
}
