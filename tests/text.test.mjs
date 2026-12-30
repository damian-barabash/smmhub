import test from 'node:test'
import assert from 'node:assert/strict'
import { draftMark, noDash } from '../shared/text.js'
test('long dashes never survive', () => {
  const cases = { '11:00–16:00': '11:00-16:00', '15.02 – 15.03.2027': '15.02-15.03.2027', '15 lutego – 15 marca': '15 lutego do 15 marca', 'Tor Łódź — szybki tor': 'Tor Łódź, szybki tor', '— punkt\n– drugi': '- punkt\n- drugi', '<b>A</b> &ndash; b': '<b>A</b>, b', 'Lap&mdash;time': 'Lap-time', 'zwykły tekst - z dywizem': 'zwykły tekst - z dywizem' }
  for (const [a, b] of Object.entries(cases)) assert.equal(noDash(a), b)
})
test('working notes in a caption are found, normal text is not', () => {
  for (const x of ['Tekst\n\nUWAGA: zgoda uczestnika', 'Slajd 1: Start', 'Miejsca: [LICZBA DO POTWIERDZENIA].', 'Hook (0 do 3 s): x']) assert.ok(draftMark(x), x)
  for (const x of ['Uwaga, startujemy w sobotę!', 'Zapraszamy do Łodzi [link w bio]', 'Trzy fazy hamowania']) assert.equal(draftMark(x), '')
})
