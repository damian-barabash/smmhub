import { warsawParts } from '../../shared/schedule.js'
export { warsawParts, warsawToUtc, polishDays, addDays, weekday, monday, iso, pad } from '../../shared/schedule.js'
const f = (o) => new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', ...o })
const D = f({ day: 'numeric', month: 'long' }), W = f({ weekday: 'long' }), T = f({ hour: '2-digit', minute: '2-digit' }), S = f({ day: 'numeric', month: 'short' })
export const fDate = (x) => D.format(new Date(x)), fWeek = (x) => W.format(new Date(x)), fTime = (x) => T.format(new Date(x)), fShort = (x) => S.format(new Date(x))
export const monthName = (m, year = true) => { const s = new Intl.DateTimeFormat('pl-PL', { timeZone: 'UTC', month: 'long', ...(year ? { year: 'numeric' } : {}) }).format(new Date(m + 'T00:00:00Z')); return s[0].toUpperCase() + s.slice(1) }
export const today = () => warsawParts(new Date().toISOString()).date
export const shiftMonth = (m, n) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 10)
export function ago(x) {
  const s = (Date.now() - new Date(x)) / 1000
  if (s < 60) return 'przed chwilą'; if (s < 3600) return `${Math.floor(s / 60)} min temu`; if (s < 86400) return `${Math.floor(s / 3600)} godz. temu`
  return s < 172800 ? 'wczoraj' : fShort(x)
}
/** plural(5, 'post', 'posty', 'postów') */
export const plural = (n, one, few, many) => n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? few : many
export const STATUS = {
  draft: ['Szkic', '#8b8893'], writing: ['AI pisze', '#b894db'], review: ['Do akceptacji', '#e2b04a'], approved: ['Zaakceptowane', '#7E49B3'],
  publishing: ['Publikuje się', '#b894db'], published: ['Opublikowane', '#6fbf8f'], failed: ['Wymaga uwagi', '#e5645c'],
}
export const CHANNELS = { instagram: 'Instagram', facebook: 'Facebook', linkedin: 'LinkedIn', tiktok: 'TikTok', mailing: 'Mailing' }
export const FORMATS = { post: 'Post', carousel: 'Karuzela', reel: 'Reel', story: 'Relacja', newsletter: 'Mailing' }
export const errText = (e) => e?.message ?? String(e)
