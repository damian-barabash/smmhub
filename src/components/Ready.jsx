import { useEffect } from 'react'

/** Rendered next to the first real screen: lets the logo finish its entrance, then takes the preloader away. */
export function Ready() {
  useEffect(() => {
    const el = document.getElementById('splash')
    if (!el || el.dataset.off) return
    el.dataset.off = '1'
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 520) }, Math.max(0, 1250 - performance.now()))
  }, [])
  return null
}
