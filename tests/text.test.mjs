import test from 'node:test'
import assert from 'node:assert/strict'
import { noDash } from '../shared/text.js'
test('long dashes never survive', () => {
  const cases = { '11:00–16:00': '11:00-16:00', '15.02 – 15.03.2027': '15.02-15.03.2027', '15 lutego – 15 marca': '15 lutego do 15 marca', 'Tor Łódź — szybki tor': 'Tor Łódź, szybki tor', '— punkt\n– drugi': '- punkt\n- drugi', '<b>A</b> &ndash; b': '<b>A</b>, b', 'Lap&mdash;time': 'Lap-time', 'zwykły tekst - z dywizem': 'zwykły tekst - z dywizem' }
  for (const [a, b] of Object.entries(cases)) assert.equal(noDash(a), b)
})
