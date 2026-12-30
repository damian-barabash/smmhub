import { useLayoutEffect, useRef } from 'react'

/** The coloured shape behind the chosen link or tab. Measured inside its own container, so scrolling the page never moves it. */
export function Marker({ at, find = '[aria-current=page]', className }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current, box = el.parentElement
    const place = () => {
      const t = box.querySelector(find)
      if (!t) { el.style.opacity = 0; el.dataset.on = ''; return }
      const a = box.getBoundingClientRect(), b = t.getBoundingClientRect()
      if (!b.width) return
      // the first time it simply appears in place
      const first = el.dataset.on !== '1'; if (first) el.style.transition = 'none'
      Object.assign(el.style, { opacity: 1, width: `${b.width}px`, height: `${b.height}px`, transform: `translate(${b.left - a.left - box.clientLeft + box.scrollLeft}px,${b.top - a.top - box.clientTop + box.scrollTop}px)` })
      if (first) { el.offsetWidth; el.style.transition = ''; el.dataset.on = '1' }
    }
    place()
    const o = new ResizeObserver(place); o.observe(box); for (const c of box.querySelectorAll('a,button')) o.observe(c)
    return () => o.disconnect()
  }, [at, find])
  return <i ref={ref} aria-hidden="true" className={`marker ${className}`} style={{ opacity: 0 }} />
}
