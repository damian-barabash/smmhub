import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as M from '../shared/mailhtml.js'

const src = readFileSync(new URL('../supabase/seed/template-sde.html', import.meta.url), 'utf8')
const all = (h) => M.parseMail(h).blocks.flatMap((b) => b.slots)

test('finds the blocks and slots of the company template', () => {
  const { blocks, preheader } = M.parseMail(src)
  assert.ok(blocks.length > 30, `blocks: ${blocks.length}`)
  assert.match(preheader.value, /Poczuj, co potrafi/)
  assert.equal(blocks[0].kind, 'image')
  assert.ok(all(src).some((s) => s.type === 'link' && s.value === 'https://fastlineracingacademy.pl/kalendarz'))
  assert.ok(all(src).some((s) => s.type === 'text' && s.value.includes('Zarezerwuj miejsce')))
  for (const s of all(src)) assert.equal(src.slice(s.start, s.end), s.value)
})
test('writing every slot back unchanged keeps the document identical', () => {
  const same = Object.fromEntries(all(src).filter((s) => s.type !== 'text').map((s) => [s.id, s.value]))
  assert.equal(M.applySlots(src, same), src)
})
test('edits only the requested slot', () => {
  const s = all(src).find((x) => x.value.includes('Zarezerwuj miejsce'))
  const out = M.applySlots(src, { [s.id]: 'Kup teraz', pre: 'Nowy <b>wstęp</b>' }, { subject: 'Temat & co' })
  assert.match(out, /Kup teraz/); assert.match(out, /Nowy wstęp/); assert.match(out, /<title>Temat &amp; co<\/title>/)
  assert.equal(M.parseMail(out).blocks.length, M.parseMail(src).blocks.length)
  assert.ok(M.balanced(out.slice(out.indexOf('<body'), out.indexOf('</html>'))))
})
test('strips dangerous markup', () => {
  assert.equal(M.cleanInline('<script>x</script>a<img src=x onerror=1> <strong onclick="x" style="color:red">b</strong>'), 'a <strong style="color:red">b</strong>')
  assert.equal(M.safeUrl('javascript:alert(1)'), '')
  assert.equal(M.cleanInline('1 < 2 & 3'), '1 &lt; 2 &amp; 3')
  assert.ok(!/href/.test(M.cleanInline('<a href="javascript:x">k</a>')))
})
test('block operations', () => {
  const n = M.parseMail(src).blocks.length
  assert.equal(M.parseMail(M.removeBlock(src, 'b5')).blocks.length, n - 1)
  assert.equal(M.parseMail(M.duplicateBlock(src, 'b5')).blocks.length, n + 1)
  assert.equal(M.moveBlock(M.moveBlock(src, 'b5', 1), 'b6', -1), src)
  assert.equal(M.blockHtml(M.moveBlock(src, 'b5', 1), 'b6'), M.blockHtml(src, 'b5'))
  assert.throws(() => M.replaceBlock(src, 'b5', '<div>x</div>'))
  assert.throws(() => M.replaceBlock(src, 'b5', '<tr><td>x</tr>'))
  assert.match(M.replaceBlock(src, 'b5', '<tr><td>NOWY</td></tr>'), /NOWY/)
  assert.equal((M.markBlocks(src).match(/data-block=/g) || []).length, n)
})
test('pictures: size and description are read, one tag is changed', () => {
  const imgs = M.imagesOf(src), hero = imgs[0]
  assert.equal(hero.id, 'b1.1'); assert.equal(hero.width, 600); assert.match(hero.alt, /Sport Driving/)
  const out = M.setImage(src, 'b1.1', { src: 'https://x.pl/a.jpg?a=1&b=2', alt: 'Auto "na" lodzie' })
  assert.match(out, /src="https:\/\/x\.pl\/a\.jpg\?a=1&amp;b=2"/); assert.match(out, /alt="Auto &quot;na&quot; lodzie"/)
  assert.equal(M.imagesOf(out).length, imgs.length); assert.equal(M.setImage(out, 'b1.1', { src: hero.value, alt: hero.alt }), src)
})
