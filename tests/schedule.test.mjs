import test from 'node:test'
import assert from 'node:assert/strict'
import * as S from '../shared/schedule.js'

const line = (name, wd, weight = 5, extra = {}) => ({ id: name, name, kind: 'post', weekday: wd, time_of_day: '18:00:00', every_weeks: 1, weight, channels: [], ...extra })
const eight = [line('a', 2, 9), line('b', 3), line('c', 5), line('d', 1), line('e', 6), line('f', 4, 5, { every_weeks: 2 }), line('g', 2), line('h', 4)]

test('Warsaw time in winter, summer and around the DST change', () => {
  assert.equal(S.warsawToUtc('2027-01-05', '18:00'), '2027-01-05T17:00:00.000Z')
  assert.equal(S.warsawToUtc('2027-07-05', '18:00:00'), '2027-07-05T16:00:00.000Z')
  assert.equal(S.warsawToUtc('2027-03-28', '10:00'), '2027-03-28T08:00:00.000Z')
  assert.deepEqual(S.warsawParts('2027-07-05T22:30:00Z'), { date: '2027-07-06', time: '00:30' })
})
test('holidays', () => {
  const by = Object.fromEntries(S.polishDays(2027).map((x) => [x.title, x.date]))
  assert.equal(by['Wielkanoc'], '2027-03-28'); assert.equal(by['Boże Ciało'], '2027-05-27'); assert.equal(by['Tłusty czwartek'], '2027-02-04'); assert.equal(by['Black Friday'], '2027-11-26')
})
test('weekly limit holds and every line gets its turn', () => {
  const slots = S.planSlots({ month: '2027-03-01', lines: eight, postsPerWeek: 3, mailingsPerWeek: 3 })
  const weeks = {}
  for (const s of slots) { assert.ok(s.date >= '2027-03-01' && s.date <= '2027-03-31'); const k = s.kind + S.monday(s.date); weeks[k] = (weeks[k] || 0) + 1 }
  assert.ok(Object.values(weeks).every((n) => n <= 3), JSON.stringify(weeks))
  assert.equal(weeks['post2027-03-01'], 3); assert.equal(weeks['mailing2027-03-08'], 3)
  assert.equal(new Set(slots.filter((s) => s.kind === 'post').map((s) => s.line.name)).size, 8)
  assert.deepEqual(slots.map((s) => s.n), slots.map((_, i) => i + 1))
})
test('two posts never land on one day while another day is free, past days are skipped', () => {
  const slots = S.planSlots({ month: '2027-01-01', lines: eight, postsPerWeek: 5, mailingsPerWeek: 0, from: '2027-01-15' })
  assert.ok(slots.every((s) => s.date >= '2027-01-15'))
  assert.equal(new Set(slots.map((s) => s.date)).size, slots.length)
})
const day1 = { id: 'e1', date: '2027-01-23', title: 'Sport Driving Experience', price: 2700, currency: 'PLN', match: '', prepared: [] }
const ice = { id: 'ice', date: '2027-02-20', date_to: '2027-03-10', title: 'Ice Driving Laponia', price: 3150, currency: 'EUR', match: 'lapon|ice driving', prepared: [] }
test('campaign length follows the price', () => {
  assert.equal(S.isPremium(day1), false); assert.equal(S.isPremium(ice), true)
  assert.deepEqual(S.eventTouches(day1).map((t) => t.kind + t.date), ['post2027-01-02', 'post2027-01-09', 'mailing2027-01-02', 'mailing2027-01-09'])
  assert.equal(S.eventTouches(ice).length, 11)
  assert.deepEqual(S.parseTripDates('5–12 CZERWCA 2027'), ['2027-06-05', '2027-06-12']); assert.equal(S.parseTripDates('wkrótce'), null)
  assert.equal(S.eventDates(ice), 'od 20 lutego do 10 marca')
})
test('due messages: once, two weeks ahead, not when already covered', () => {
  const a = S.dueTouches(day1, [], '2026-12-30')
  assert.equal(a.make.length, 4)
  assert.equal(S.dueTouches({ ...day1, prepared: a.done }, [], '2026-12-31').make.length, 0)
  assert.equal(S.dueTouches(day1, [{ kind: 'post', title: 'Terminy: 23 stycznia i 5 lutego', date: '2027-01-05' }], '2026-12-30').make.filter((t) => t.kind === 'post').length, 0)
  assert.equal(S.mentions({ ...day1, date: '2027-01-03' }, { title: 'Termin 23 stycznia' }), false)
  assert.deepEqual(S.dueTouches(day1, [], '2027-01-15').make.map((t) => t.kind + t.date), ['post2027-01-17', 'mailing2027-01-17'])
  assert.equal(S.dueTouches(day1, [], '2027-01-21').make.length, 0)
})
test('a month plan: campaigns get slots, but never more than half of a week', () => {
  const lines = [...eight, line('m1', 2, 6, { kind: 'mailing' }), line('m2', 4, 6, { kind: 'mailing' }), line('m3', 7, 6, { kind: 'mailing' })]
  const base = S.planSlots({ month: '2027-02-01', lines, postsPerWeek: 3, mailingsPerWeek: 3 })
  const events = [ice, { ...day1, id: 'h', date: '2027-03-21', price: null }, { ...day1, id: 'f', date: '2027-02-27' }, { ...day1, id: 'g', date: '2027-03-06' }]
  const out = S.campaignSlots(base, events)
  assert.equal(out.length, base.length)
  const weeks = {}; for (const s of out) { const w = (weeks[s.kind + S.monday(s.date)] ??= [0, 0]); w[0]++; if (s.event) w[1]++ }
  assert.ok(Object.values(weeks).every(([n, c]) => c <= Math.ceil(n / 2)), JSON.stringify(weeks))
  const lap = out.filter((s) => s.event?.id === 'ice').length
  assert.ok(lap >= 2 && lap <= out.length * 0.3, `Laponia ${lap}/${out.length}`)
  // a message prepared earlier takes a slot away instead of adding to the rhythm
  assert.equal(S.campaignSlots(base, events, [{ kind: 'post', event_id: 'ice', title: 'x', date: '2027-02-06' }]).length, base.length - 1)
})
