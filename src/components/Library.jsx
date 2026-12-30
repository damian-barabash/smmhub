import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useApp } from '../lib/app.jsx'
import { useData } from '../lib/data.js'
import { api, run, sb } from '../lib/supabase.js'
import { ago, plural } from '../lib/format.js'
import { Icon } from './Icon.jsx'
import { Act, Area, Btn, Confirm, Empty, Failed, Field, Sheet, Skeleton, Tabs } from './ui.jsx'

export function Thumb({ m }) {
  const [bad, setBad] = useState(false), src = m.thumb_url || (m.kind === 'image' ? m.public_url : null)
  return <div className="thumb">{src && !bad ? <motion.img src={src} alt={m.description || m.name} loading="lazy" onError={() => setBad(true)} initial={{ opacity: 0, scale: 1.06 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }} transition={{ duration: 0.6 }} /> : <div className="noimg"><Icon name={m.kind === 'video' ? 'play' : 'gallery'} size={30} /><span>{m.name}</span>{m.source === 'drive' && <small>Podgląd po podłączeniu Dysku</small>}</div>}{m.kind === 'video' && <Icon name="play" className="vid" size={26} />}</div>
}
/** Shrinks photos in the browser and takes a frame from videos, so that Storage keeps only what Meta needs. */
async function prepare(file) {
  if (file.type.startsWith('video/')) {
    if (!['video/mp4', 'video/quicktime'].includes(file.type)) throw new Error(`${file.name}: wideo musi być w MP4 lub MOV.`)
    if (file.size > 50 * 1024 * 1024) throw new Error(`${file.name}: wideo może mieć najwyżej 50 MB.`)
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.src = URL.createObjectURL(file)
    const frame = await new Promise((res) => { const t = setTimeout(() => res(null), 8000); v.onloadeddata = () => { v.currentTime = Math.min(1, v.duration / 3) }; v.onseeked = () => { clearTimeout(t); res(draw(v, v.videoWidth, v.videoHeight, 800)) }; v.onerror = () => { clearTimeout(t); res(null) } })
    URL.revokeObjectURL(v.src)
    return { kind: 'video', body: file, mime: file.type, ext: file.type === 'video/mp4' ? 'mp4' : 'mov', thumb: await frame?.blob, width: frame?.w, height: frame?.h }
  }
  let bmp; try { bmp = await createImageBitmap(file) } catch { throw new Error(`${file.name}: przeglądarka nie otwiera tego formatu. Użyj JPG, PNG lub WebP.`) }
  const big = draw(bmp, bmp.width, bmp.height, 1920), small = draw(bmp, bmp.width, bmp.height, 800)
  return { kind: 'image', body: await big.blob, mime: 'image/jpeg', ext: 'jpg', thumb: await small.blob, width: big.w, height: big.h }
}
function draw(src, w, h, max) {
  const k = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k)
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(src, 0, 0, c.width, c.height)
  return { w: c.width, h: c.height, blob: new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88)) }
}
const PAGE = 48
export function Library({ onPick, item }) {
  const { isAdmin, attempt, toast, brandId } = useApp()
  const [src, setSrc] = useState('all'), [text, setText] = useState(''), [find, setFind] = useState(''), [n, setN] = useState(PAGE), [open, setOpen] = useState(null), [gen, setGen] = useState(false), [up, setUp] = useState(0), input = useRef(null)
  useEffect(() => { const t = setTimeout(() => { setFind(text.trim().replace(/[%,()*\\"]/g, ' ')); setN(PAGE) }, 300); return () => clearTimeout(t) }, [text])
  const q = useData(`lib-${src}-${find}-${n}`, () => { let x = sb.from('media_assets').select('*').eq('hidden', false).order('taste', { ascending: false }).order('created_at', { ascending: false }).limit(n + 1); if (src === 'video') x = x.eq('kind', 'video'); else if (src !== 'all') x = x.eq('source', src); if (find) x = x.or(`description.ilike.%${find}%,name.ilike.%${find}%,folder.ilike.%${find}%`); return x }, ['media_assets'])
  const list = (q.data ?? []).slice(0, n)
  const add = async (files) => {
    const all = [...files]; setUp(all.length); let ok = 0
    for (const f of all) {
      await attempt(async () => {
        const p = await prepare(f), id = crypto.randomUUID(), st = sb.storage.from('media'), url = (x) => st.getPublicUrl(x).data.publicUrl
        const a = `upload/${id}.${p.ext}`, b = `thumbs/${id}.jpg`
        for (const [path, body, contentType] of [[a, p.body, p.mime], ...(p.thumb ? [[b, p.thumb, 'image/jpeg']] : [])]) { const { error } = await st.upload(path, body, { contentType, cacheControl: '31536000' }); if (error) throw new Error(`${f.name}: ${error.message}`) }
        await run(sb.from('media_assets').insert({ id, brand_id: brandId, source: 'upload', kind: p.kind, name: f.name, mime: p.mime, bytes: p.body.size, width: p.width, height: p.height, public_url: url(a), thumb_url: p.thumb ? url(b) : null })); ok++
      }); setUp((x) => x - 1)
    }
    if (ok) { toast(`Dodano ${ok} ${plural(ok, 'plik', 'pliki', 'plików')}. AI zaraz je opisze.`); q.reload(); api('media.describe').catch(() => {}) }
  }
  return <div className="lib" onDragOver={(e) => { if (isAdmin && e.dataTransfer.types.includes('Files')) e.preventDefault() }} onDrop={(e) => { if (isAdmin && e.dataTransfer.files.length) { e.preventDefault(); add(e.dataTransfer.files) } }}>
    <div className="head"><Tabs label="Źródło" value={src} onChange={(x) => { setSrc(x); setN(PAGE) }} items={[['all', 'Wszystko'], ['drive', 'Dysk'], ['upload', 'Wgrane'], ['ai', 'Grafiki AI'], ['video', 'Wideo']]} />
      <span className="find"><Icon name="search" /><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Szukaj: Alpine, zima, tor" aria-label="Szukaj w bibliotece" /></span>
      {isAdmin && <div className="acts"><input ref={input} type="file" multiple hidden accept="image/*,video/mp4,video/quicktime" onChange={(e) => { add(e.target.files); e.target.value = '' }} /><Btn icon="upload" busy={up > 0} onClick={() => input.current.click()}>{up > 0 ? `Zostało ${up}` : 'Wgraj plik'}</Btn><Btn kind="main" icon="magic" onClick={() => setGen(true)}>Grafika AI</Btn></div>}</div>
    {q.error && !q.data ? <Failed text={q.error} retry={q.reload} /> : !q.data ? <Skeleton h={180} n={3} /> : !list.length ? <Empty icon="gallery" title={find ? 'Nic nie pasuje' : 'Pusto'}>{find ? 'Spróbuj innego słowa.' : 'Wgraj zdjęcia albo podłącz Dysk Google w Ustawieniach.'}</Empty>
      : <motion.div className="grid" layout>{list.map((m) => <motion.button layout key={m.id} className="tile" onClick={() => onPick ? onPick(m) : setOpen(m)} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}><Thumb m={m} /><span>{m.description || m.name}</span>{(m.likes > 0 || m.dislikes > 0) && <small>{m.likes > 0 && <><Icon name="like" size={15} />{m.likes}</>}{m.dislikes > 0 && <><Icon name="dislike" size={15} />{m.dislikes}</>}</small>}</motion.button>)}</motion.div>}
    {(q.data?.length ?? 0) > n && <Btn className="more" onClick={() => setN(n + PAGE)}>Pokaż więcej</Btn>}
    <Sheet open={!!open} onClose={() => setOpen(null)} title="Plik">{open && <Detail m={open} close={() => setOpen(null)} />}</Sheet>
    <Sheet open={gen} onClose={() => setGen(false)} title="Nowa grafika AI">{gen && <Generate item={item} close={() => setGen(false)} />}</Sheet></div>
}
function Detail({ m, close }) {
  const { isAdmin, attempt } = useApp(), [desc, setDesc] = useState(m.description), [edit, setEdit] = useState(false)
  const vote = (verdict) => attempt(() => run(sb.from('media_feedback').insert({ media_id: m.id, verdict })), verdict > 0 ? 'Będzie częściej proponowane.' : 'Będzie rzadziej proponowane.')
  if (edit) return <Generate base={m} close={close} />
  return <div className="stack"><div className="big-thumb">{m.kind === 'video' && m.public_url ? <video src={m.public_url} poster={m.thumb_url ?? undefined} controls playsInline /> : <Thumb m={m} />}</div>
    {isAdmin ? <Field label="Opis" hint="Na jego podstawie AI dobiera zdjęcia."><Area value={desc} onChange={setDesc} maxLength={600} /></Field> : <p>{m.description}</p>}
    {m.tags.length > 0 && <ul className="chips">{m.tags.map((t) => <li key={t}>{t}</li>)}</ul>}
    <p className="hint">{m.name}{m.folder && `, ${m.folder}`}{m.width && `, ${m.width} × ${m.height}`}, {ago(m.created_at)}</p>
    {isAdmin && <div className="acts">{desc !== m.description && <Act kind="main" icon="done" onClick={async () => { if (await attempt(() => run(sb.from('media_assets').update({ description: desc }).eq('id', m.id).select('id')), 'Zapisano.')) close() }}>Zapisz opis</Act>}<Act icon="like" onClick={() => vote(1)}>Lubimy</Act><Act icon="dislike" onClick={() => vote(-1)}>Nie nasze</Act>{m.kind === 'image' && <Btn icon="wand" onClick={() => setEdit(true)}>Przerób z AI</Btn>}
      {m.drive_id && <a className="btn ghost" href={`https://drive.google.com/file/d/${m.drive_id}/view`} target="_blank" rel="noreferrer"><Icon name="drive" />Dysk</a>}<Confirm icon="eyeOff" ask="Ukryć plik?" onClick={async () => { if (await attempt(() => run(sb.from('media_assets').update({ hidden: true }).eq('id', m.id).select('id')), 'Ukryto.')) close() }}>Ukryj</Confirm></div>}</div>
}
function Generate({ base, item, close }) {
  const { attempt, brandId } = useApp(), [p, setP] = useState(''), [size, setSize] = useState('portrait')
  return <div className="stack">{base && <div className="big-thumb"><Thumb m={base} /></div>}
    <Field label={base ? 'Co zmienić na zdjęciu?' : 'Opisz grafikę'} hint="Powstanie nowy plik, oryginał zostaje bez zmian."><Area min={4} value={p} onChange={setP} maxLength={3000} placeholder={base ? 'Ciemniejsze tło, miejsce na tekst po lewej' : 'Grafika terminu szkolenia: czarne tło, czerwony akcent, napis „9 stycznia, Tor Łódź”'} /></Field>
    <div className="toggles">{[['portrait', 'Pion 4:5'], ['square', 'Kwadrat'], ['landscape', 'Poziom'], ['story', 'Relacja 9:16']].map(([k, t]) => <button key={k} type="button" aria-pressed={size === k} className={size === k ? 'on' : ''} onClick={() => setSize(k)}>{t}</button>)}</div>
    <p className="note">Strategia marki: w publikacjach pokazujemy prawdziwe auta i ludzi. AI służy do grafik, teł i formatów.</p>
    <Act kind="main" icon="magic" className="big" disabled={!p.trim()} onClick={async () => { if (await attempt(() => api('media.generate', { prompt: p, size, refs: base ? [base.id] : [], item_id: item?.id, brand_id: brandId }), 'Grafika powstaje, to potrwa około minuty.')) close() }}>Utwórz</Act></div>
}
