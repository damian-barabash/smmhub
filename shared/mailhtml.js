// Mail HTML as blocks and slots. The document is never re-serialised: everything outside an edited
// slot stays byte for byte as it was, so MSO comments and inline styles survive any number of edits.
// Used by the panel and (copied by scripts/sync-shared.mjs) by the edge functions.

const VOID = new Set(['br', 'img', 'hr', 'meta', 'link', 'input', 'col', 'area', 'base', 'wbr'])
const TEXT_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'a', 'td', 'div', 'span'])
const INLINE = new Set(['strong', 'b', 'em', 'i', 'u', 'span', 'br', 'a', 'sup', 'sub', 'font'])
const RAW = new Set(['style', 'script', 'title', 'head'])

function tokenize(html) {
  const out = []
  const re = /<!--[\s\S]*?-->|<!\[[^>]*>|<![^>]*>|<\/?([a-zA-Z][\w:-]*)(?:"[^"]*"|'[^']*'|[^'">])*>/g
  let m
  while ((m = re.exec(html))) {
    if (!m[1]) continue
    const tag = m[1].toLowerCase()
    const close = m[0][1] === '/'
    out.push({ tag, close, self: !close && (VOID.has(tag) || m[0].endsWith('/>')), start: m.index, end: re.lastIndex, src: m[0] })
  }
  return out
}

/** Element tree with source offsets. Tolerates unclosed tags. */
function tree(html) {
  const root = { tag: '#root', start: 0, end: html.length, innerStart: 0, innerEnd: html.length, children: [] }
  const stack = [root]
  for (const t of tokenize(html)) {
    const top = stack[stack.length - 1]
    if (t.close) {
      let i = stack.length - 1
      while (i > 0 && stack[i].tag !== t.tag) i--
      if (i === 0) continue
      for (let k = stack.length - 1; k > i; k--) { stack[k].innerEnd = t.start; stack[k].end = t.start }
      stack[i].innerEnd = t.start; stack[i].end = t.end
      stack.length = i
    } else {
      const n = { tag: t.tag, open: t.src, start: t.start, innerStart: t.end, innerEnd: t.end, end: t.end, children: [] }
      top.children.push(n)
      if (!t.self) stack.push(n)
    }
  }
  while (stack.length > 1) { const n = stack.pop(); n.innerEnd = n.end = html.length }
  return root
}

const visible = (s) => s.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&zwnj;|&#8203;/g, ' ').replace(/\s+/g, ' ').trim()
export const plainText = (html) => visible(html.replace(/<(style|script|title)[\s\S]*?<\/\1>/gi, ''))
const attr = (open, name) => (open.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i')) || []).slice(1).find((x) => x !== undefined)
const onlyInline = (n) => n.children.every((c) => INLINE.has(c.tag) && onlyInline(c))
const each = (n, fn) => { for (const c of n.children) if (fn(c) !== false) each(c, fn) }

function rowsOf(table) {
  const rows = []
  for (const c of table.children) {
    if (c.tag === 'tr') rows.push(c)
    else if (['tbody', 'thead', 'tfoot'].includes(c.tag)) rows.push(...c.children.filter((x) => x.tag === 'tr'))
  }
  return rows
}

/**
 * @returns {{blocks: {id:string,start:number,end:number,label:string,kind:string,slots:object[]}[], preheader: object|null}}
 * Slot: {id, type:'text'|'link'|'image', start, end, value}. `start/end` always cover exactly `value` in the source.
 */
export function parseMail(html) {
  const root = tree(html)
  let main = null, preheader = null
  each(root, (n) => {
    if (RAW.has(n.tag)) return false
    if (n.tag === 'div' && !preheader && /display\s*:\s*none/i.test(n.open)) { preheader = slot('pre', 'text', html, n.innerStart, n.innerEnd); return false }
    if (n.tag === 'table') { const r = rowsOf(n); if (!main || r.length > main.length) main = r }
  })
  // a template without table rows: treat the whole body as one block
  if (!main || !main.length) {
    let body = null
    each(root, (n) => { if (n.tag === 'body') body = n })
    main = [body || root]
  }
  const blocks = main.map((row, i) => {
    const id = `b${i + 1}`
    const slots = []
    let k = 0
    const add = (type, s, e) => { if (e > s) slots.push(slot(`${id}.${++k}`, type, html, s, e)) }
    const attrSlot = (n, name, type) => {
      const v = attr(n.open, name)
      if (!v) return
      const at = n.open.search(new RegExp(`\\s${name}\\s*=\\s*["']`, 'i'))
      const q = n.start + at + n.open.slice(at).search(/["']/) + 1
      add(type, q, q + v.length)
      if (type === 'image') { const px = (k) => +(attr(n.open, k) || '').match(/^\d+$/)?.[0] || null; Object.assign(slots.at(-1), { width: px('width'), height: px('height'), alt: decode(attr(n.open, 'alt') ?? '') }) }
    }
    const visit = (n) => {
      if (RAW.has(n.tag)) return
      if (n.tag === 'img') { attrSlot(n, 'src', 'image'); return }
      if (n.tag === 'a') attrSlot(n, 'href', 'link')
      const own = html.slice(n.innerStart, n.innerEnd)
      if (TEXT_TAGS.has(n.tag) && onlyInline(n)) {
        if (visible(own)) {
          const lead = own.match(/^\s*/)[0].length, tail = own.match(/\s*$/)[0].length
          add('text', n.innerStart + lead, n.innerEnd - tail)
        }
        if (n.tag !== 'a') each(n, (c) => { if (c.tag === 'a') attrSlot(c, 'href', 'link') })
        return
      }
      n.children.forEach(visit)
    }
    visit(row)
    const text = visible(html.slice(row.start, row.end))
    const hasImg = slots.some((s) => s.type === 'image')
    return { id, start: row.start, end: row.end, slots, label: text.slice(0, 60) || (hasImg ? 'Obraz' : 'Odstęp / linia'), kind: text ? 'text' : hasImg ? 'image' : 'spacer' }
  })
  return { blocks, preheader }
}
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
/** Pictures of the mail: {id, value, src (decoded address), width, height, alt}. */
export const imagesOf = (html) => parseMail(html).blocks.flatMap((b) => b.slots).filter((s) => s.type === 'image').map((s) => ({ ...s, src: decode(s.value) }))
/** Changes the address and the description of one picture, nothing else in its tag. */
export function setImage(html, id, { src, alt }) {
  const s = imagesOf(html).find((x) => x.id === id), url = src === undefined ? s?.value : safeUrl(src)
  if (!s || !url) return html
  const from = html.lastIndexOf('<img', s.start), to = html.indexOf('>', s.end)
  let tail = html.slice(s.end, to), head = html.slice(from, s.start)
  if (alt !== undefined) {
    const put = (t) => t.replace(/(\salt\s*=\s*)("[^"]*"|'[^']*')/i, (_, a) => `${a}"${String(alt).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}"`)
    head = put(head); tail = put(tail)
  }
  return html.slice(0, from) + head + url + tail + html.slice(to)
}
const slot = (id, type, html, start, end) => ({ id, type, start, end, value: html.slice(start, end) })

const OK_STYLE = /^[\w\s:;#.,()%'!-]*$/
/** Keep inline markup only; anything a model or a person pastes beyond that becomes plain text. */
export function cleanInline(value) {
  const keep = []
  const s = String(value).replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/?([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g, (m, tag, rest) => {
      const t = tag.toLowerCase()
      if (!INLINE.has(t)) return ''
      let html
      if (t === 'br') html = '<br/>'
      else if (m[1] === '/') html = `</${t}>`
      else {
        const style = attr(' ' + rest, 'style'), href = attr(' ' + rest, 'href')
        html = `<${t}${style && OK_STYLE.test(style) && !/url\(|expression/i.test(style) ? ` style="${style}"` : ''}${t === 'a' && href && safeUrl(href) ? ` href="${safeUrl(href)}" target="_blank"` : ''}>`
      }
      keep.push(html)
      return `\u0000${keep.length - 1}\u0000`
    })
  return s.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/&(?!(#\d+|#x[\da-f]+|\w+);)/gi, '&amp;').replace(/\u0000(\d+)\u0000/g, (_, i) => keep[i])
}
export function safeUrl(u) {
  const s = String(u).trim().replace(/&amp;/g, '&')
  if (!/^(https?:\/\/|mailto:|tel:|#)/i.test(s) || /[<>"'\s]/.test(s)) return ''
  return s.replace(/&/g, '&amp;')
}

function splice(html, edits) {
  let out = html
  for (const e of [...edits].sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end)
  return out
}

/** Set slot values: {'b3.1': 'text', pre: '…'}. Unknown ids and unsafe addresses are skipped. */
export function applySlots(html, values, { remove = [], subject } = {}) {
  const { blocks, preheader } = parseMail(html)
  const edits = []
  const gone = new Set(remove)
  for (const b of blocks) {
    if (gone.has(b.id)) { edits.push({ start: b.start, end: b.end, text: '' }); continue }
    let last = null
    for (const s of b.slots) {
      if (!(s.id in values) || values[s.id] == null || values[s.id] === s.value) continue
      const text = s.type === 'text' ? cleanInline(values[s.id]) : safeUrl(values[s.id])
      if (!text && s.type !== 'text') continue
      // a link slot can sit inside a text slot that is being replaced as a whole
      if (last && s.start < last.end) continue
      last = { start: s.start, end: s.end, text }
      edits.push(last)
    }
  }
  if (preheader && values.pre != null) edits.push({ start: preheader.start, end: preheader.end, text: cleanInline(values.pre).replace(/<[^>]+>/g, '') })
  let out = splice(html, edits)
  if (subject) out = out.replace(/(<title>)[\s\S]*?(<\/title>)/i, (_, a, b) => a + cleanInline(subject).replace(/<[^>]+>/g, '') + b)
  return out
}

export const blockHtml = (html, id) => { const b = parseMail(html).blocks.find((x) => x.id === id); return b ? html.slice(b.start, b.end) : '' }

/** Replace one block. The replacement must be complete table rows, otherwise the mail layout would break. */
export function replaceBlock(html, id, next) {
  const b = parseMail(html).blocks.find((x) => x.id === id)
  if (!b) throw new Error('Nie ma takiego bloku')
  const clean = String(next).replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '').replace(/javascript:/gi, '').trim()
  if (b.kind !== undefined && html.slice(b.start, b.start + 3).toLowerCase() === '<tr') {
    const kids = tree(clean).children
    if (!kids.length || kids.some((k) => k.tag !== 'tr') || !balanced(clean)) throw new Error('Blok nie jest poprawnym wierszem tabeli')
  }
  return html.slice(0, b.start) + clean + html.slice(b.end)
}
export function balanced(html) {
  const st = []
  for (const t of tokenize(html)) {
    if (t.self) continue
    if (!t.close) st.push(t.tag)
    else if (st.pop() !== t.tag) return false
  }
  return st.length === 0
}
export function moveBlock(html, id, dir) {
  const { blocks } = parseMail(html)
  const i = blocks.findIndex((b) => b.id === id), j = i + dir
  if (i < 0 || j < 0 || j >= blocks.length) return html
  const [a, b] = i < j ? [blocks[i], blocks[j]] : [blocks[j], blocks[i]]
  return html.slice(0, a.start) + html.slice(b.start, b.end) + html.slice(a.end, b.start) + html.slice(a.start, a.end) + html.slice(b.end)
}
export const duplicateBlock = (html, id) => { const b = parseMail(html).blocks.find((x) => x.id === id); return b ? html.slice(0, b.end) + '\n' + html.slice(b.start, b.end) + html.slice(b.end) : html }
export const removeBlock = (html, id) => applySlots(html, {}, { remove: [id] })

/** For the preview only: mark block rows so that clicks can be mapped back to blocks. */
export function markBlocks(html) {
  const { blocks } = parseMail(html)
  return splice(html, blocks.map((b) => { const at = b.start + html.slice(b.start).match(/^<\w+/)[0].length; return { start: at, end: at, text: ` data-block="${b.id}"` } }))
}
