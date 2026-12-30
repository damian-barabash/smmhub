import { motion } from 'motion/react'
import { HUB, RAYS, SMM } from './logoPaths.js'

// Where each ray flies in from, measured from the middle of the wordmark.
const FROM = RAYS.map((d) => { const [x, y] = d.match(/M(\d+) (\d+)/).slice(1).map(Number); return [(x - 654) * 0.55, (y - 636) * 0.8] })
const EASE = [0.16, 1, 0.3, 1]

/**
 * intro: letters are pressed in one after another, then the rays burst out of the word.
 * Idle: rays breathe outwards in turn, letters sway by a fraction of a degree (CSS, see .logo in base.css).
 */
export function Logo({ intro = false, className = '' }) {
  const letter = (d, i, dir) => <motion.g key={d.slice(0, 12)} initial={intro ? { opacity: 0, y: dir * 90, rotate: dir * -14, scale: 0.7 } : false} animate={{ opacity: 1, y: 0, rotate: 0, scale: 1 }}
    transition={{ duration: 0.95, delay: 0.12 + i * 0.085, ease: EASE }} style={{ transformBox: 'fill-box', transformOrigin: '50% 50%' }}>
    <path className="logo-letter" style={{ '--i': i }} fillRule="evenodd" d={d} /></motion.g>
  return <svg className={`logo ${className}`} viewBox="138 314 1032 644" role="img" aria-label="smmhub">
    {RAYS.map((d, i) => <motion.g key={i} initial={intro ? { opacity: 0, x: -FROM[i][0], y: -FROM[i][1], scale: 0.1 } : false} animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
      transition={{ duration: 1.1, delay: 0.72 + i * 0.05, ease: EASE }} style={{ transformBox: 'fill-box', transformOrigin: '50% 50%' }}>
      <path className="logo-ray" style={{ '--i': i, '--dx': `${(FROM[i][0] * 0.055).toFixed(1)}px`, '--dy': `${(FROM[i][1] * 0.055).toFixed(1)}px` }} d={d} /></motion.g>)}
    {SMM.map((d, i) => letter(d, i, -1))}
    {HUB.map((d, i) => letter(d, i + 3, 1))}
  </svg>
}
