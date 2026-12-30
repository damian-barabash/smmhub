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
