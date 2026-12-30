// Dates for a month plan. The model never decides how many posts there are or when: this code does.

export const pad = (n) => String(n).padStart(2, '0')
export const iso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
export const day = (s) => new Date(s + 'T00:00:00Z')
export const addDays = (s, n) => { const d = day(s); d.setUTCDate(d.getUTCDate() + n); return iso(d) }
export const weekday = (s) => day(s).getUTCDay() || 7
export const monday = (s) => addDays(s, 1 - weekday(s))

/** Wall clock in Warsaw -> UTC instant, correct on both sides of a DST change. */
export function warsawToUtc(date, time) {
  const wall = new Date(`${date}T${time.slice(0, 5)}:00Z`).getTime()
  const offset = (t) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Warsaw', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(t)).map((x) => [x.type, x.value]))
    return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`) - t
  }
  const first = wall - offset(wall)
  return new Date(wall - offset(first)).toISOString()
}
export function warsawParts(isoString) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Warsaw', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(isoString)).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }
}

const DEFAULT_DAYS = { post: [2, 4, 6, 1, 5, 3, 7], mailing: [2, 4, 7, 5, 1, 3, 6] }

/**
 * @param month 'YYYY-MM-01'
 * @param lines content lines {id,name,kind,weekday,time_of_day,every_weeks,weight,channels,active}
 * Every line collects credit each week in proportion to its weight and rhythm; the lines with the
 * most credit get the week's slots. With a small weekly limit all lines still take turns.
 */
export function planSlots({ month, lines, postsPerWeek, mailingsPerWeek, from }) {
  const end = iso(new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)))
  const out = []
  for (const kind of ['post', 'mailing']) {
    const limit = kind === 'post' ? postsPerWeek : mailingsPerWeek
    if (!limit) continue
    let pool = lines.filter((l) => l.kind === kind && l.active !== false)
    if (!pool.length) pool = DEFAULT_DAYS[kind].slice(0, limit).map((weekdayNo) => ({ id: null, name: '', kind, weekday: weekdayNo, time_of_day: kind === 'post' ? '18:00' : '10:00', every_weeks: 1, weight: 5, channels: [] }))
    const credit = new Map(pool.map((l) => [l, 0]))
    for (let w = monday(month); w <= end; w = addDays(w, 7)) {
      const dates = Array.from({ length: 7 }, (_, i) => addDays(w, i)).filter((d) => d >= month && d <= end && (!from || d >= from))
      if (!dates.length) continue
      // a week cut by the edge of the month gets a proportional share
      const quota = Math.min(limit, Math.ceil((limit * dates.length) / 7))
      for (const l of pool) credit.set(l, credit.get(l) + l.weight / (l.every_weeks || 1))
      const used = new Set()
      let left = quota
      while (left > 0) {
        const free = dates.filter((d) => !used.has(d))
        const days = free.length ? free : dates
        const fits = (l) => !l.weekday || days.some((d) => weekday(d) === l.weekday)
        const order = [...pool].sort((a, b) => fits(b) - fits(a) || credit.get(b) - credit.get(a))
        const l = order[0]
        const date = days.find((d) => weekday(d) === l.weekday) || days[Math.floor(days.length / 2)]
        credit.set(l, credit.get(l) - pool.reduce((s, x) => s + x.weight / (x.every_weeks || 1), 0) / quota)
        used.add(date)
        out.push({ kind, date, time: String(l.time_of_day).slice(0, 5), line: l })
        left--
      }
    }
  }
  return out.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).map((s, i) => ({ n: i + 1, ...s }))
}

function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114
  return `${y}-${pad(Math.floor(n / 31))}-${pad((n % 31) + 1)}`
}
const nth = (y, m, wd, n) => { let d = `${y}-${pad(m)}-01`; while (weekday(d) !== wd) d = addDays(d, 1); return addDays(d, 7 * (n - 1)) }

/** Polish public holidays and the occasions a driving academy can use. */
export function polishDays(y) {
  const e = easter(y)
  const fixed = [['01-01', 'Nowy Rok', 1], ['01-06', 'Trzech Króli', 1], ['01-21', 'Dzień Babci'], ['01-22', 'Dzień Dziadka'], ['02-14', 'Walentynki'], ['03-08', 'Dzień Kobiet'],
    ['03-10', 'Dzień Mężczyzn'], ['05-01', 'Święto Pracy', 1], ['05-03', 'Święto Konstytucji 3 Maja', 1], ['05-26', 'Dzień Matki'], ['06-01', 'Dzień Dziecka'], ['06-23', 'Dzień Ojca'],
    ['07-25', 'Św. Krzysztofa, patrona kierowców'], ['08-15', 'Wniebowzięcie NMP', 1], ['09-30', 'Dzień Chłopaka'], ['11-01', 'Wszystkich Świętych', 1], ['11-11', 'Święto Niepodległości', 1],
    ['12-06', 'Mikołajki'], ['12-24', 'Wigilia', 1], ['12-25', 'Boże Narodzenie', 1], ['12-26', 'Drugi dzień Świąt', 1], ['12-31', 'Sylwester']]
  const black = addDays(nth(y, 11, 4, 4), 1)
  return [
    ...fixed.map(([d, title, h]) => ({ date: `${y}-${d}`, title, kind: h ? 'holiday' : 'occasion' })),
    { date: addDays(e, -52), title: 'Tłusty czwartek', kind: 'occasion' },
    { date: e, title: 'Wielkanoc', kind: 'holiday' }, { date: addDays(e, 1), title: 'Poniedziałek Wielkanocny', kind: 'holiday' },
    { date: addDays(e, 49), title: 'Zielone Świątki', kind: 'holiday' }, { date: addDays(e, 60), title: 'Boże Ciało', kind: 'holiday' },
    { date: black, title: 'Black Friday', kind: 'occasion' }, { date: addDays(black, 3), title: 'Cyber Monday', kind: 'occasion' },
  ].sort((a, b) => a.date.localeCompare(b.date))
}
