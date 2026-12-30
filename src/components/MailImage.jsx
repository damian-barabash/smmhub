import { useEffect, useRef, useState } from 'react'
import { useApp } from '../lib/app.jsx'
import { useData } from '../lib/data.js'
import { api, sb } from '../lib/supabase.js'
import { cropBox } from '../../shared/crop.js'
import { safeUrl } from '../../shared/mailhtml.js'
import { Icon } from './Icon.jsx'
import { Act, Btn, Field, Sheet } from './ui.jsx'
import { Library } from './Library.jsx'

/** A picture in the mail: replace, frame, describe. The server cuts it to the size of its place and keeps the file. */
export function MailImage({ slot, onDone, ro }) {
  const { attempt } = useApp(), [lib, setLib] = useState(false), [frame, setFrame] = useState(false), [alt, setAlt] = useState(slot.alt), [url, setUrl] = useState(''), src = slot.src
  useEffect(() => setAlt(slot.alt), [slot.alt])
  const put = (p, text) => attempt(async () => { const r = await api('mail.image', { current: src, width: slot.width, height: slot.height, ...p }); onDone({ src: r.url, ...(text ? { alt: text } : {}) }); return true })
  return <div className="mi"><img src={src} alt={slot.alt} />
    {!ro && <div className="acts"><Btn kind="main" icon="gallery" onClick={() => setLib(true)}>Zmień zdjęcie</Btn>{(slot.width ?? 600) >= 100 && <Btn icon="crop" onClick={() => setFrame(true)}>Kadruj</Btn>}</div>}
    <Field label="Opis obrazu" hint="Widać go, gdy poczta blokuje obrazy."><input value={alt} readOnly={ro} maxLength={160} onChange={(e) => setAlt(e.target.value)} onBlur={() => alt !== slot.alt && onDone({ alt })} /></Field>
    {!ro && <details className="fold"><summary><Icon name="link" />Wstaw z adresu<Icon name="down" size={16} /></summary><div className="with-btn"><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" aria-label="Adres obrazu" spellCheck="false" /><Act icon="done" disabled={!/^https:\/\/\S+$/.test(url.trim()) || !safeUrl(url)} onClick={async () => { if (await put({ source: url.trim() })) setUrl('') }}>Wstaw</Act></div></details>}
    <Sheet open={lib} onClose={() => setLib(false)} title="Zdjęcie do mailingu" wide>{lib && <><p className="mute">Wybierz zdjęcie, a smmhub sam je przytnie do tego miejsca.</p><Library onPick={async (m) => { if (await put({ media_id: m.id }, (m.description || slot.alt).slice(0, 120))) setLib(false) }} /></>}</Sheet>
    <Sheet open={frame} onClose={() => setFrame(false)} title="Kadr" wide>{frame && <Cropper url={src} onSave={async (source, crop) => { if (await put({ source, crop })) setFrame(false) }} />}</Sheet></div>
}

function Cropper({ url, onSave }) {
  const q = useData(`crop-${url}`, () => sb.from('mail_images').select('source,crop,width,height').eq('url', url).maybeSingle(), [])
  const [pic, setPic] = useState(null), [f, setF] = useState(null), [zoom, setZoom] = useState(1), box = useRef(null), drag = useRef(null)
  const source = q.data?.source ?? url, [ratio, setRatio] = useState(null)
  // the place in the mail has the proportions of the picture that is there now
  useEffect(() => { if (q.data === undefined) return; if (q.data) return setRatio(q.data.width / q.data.height); const i = new Image(); i.onload = () => setRatio(i.naturalWidth / i.naturalHeight); i.src = url }, [q.data])
  useEffect(() => {
    if (!pic || !ratio || f) return
    const c = q.data?.crop, full = cropBox(pic.w, pic.h, ratio)
    setF(c ?? full); if (c) setZoom(Math.min(4, full.w / c.w))
  }, [pic, ratio])
  const move = (x, y, z = zoom) => setF(cropBox(pic.w, pic.h, ratio, [x, y], z)), cx = f && f.x + f.w / 2, cy = f && f.y + f.h / 2
  const key = (e) => { const s = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[e.key]; if (s) { e.preventDefault(); move(cx + s[0], cy + s[1]) } }
  return <div className="stack"><p className="mute">Przesuń ramkę na to, co ma być widać w mailu.</p>
    <div className="crop" ref={box}><img src={source} alt="" draggable="false" onLoad={(e) => setPic({ w: e.target.naturalWidth, h: e.target.naturalHeight })} />
      {f && <div className="crop-f" tabIndex={0} role="slider" aria-label="Kadr, przesuwaj strzałkami" aria-valuetext={`${Math.round(cx * 100)}% od lewej, ${Math.round(cy * 100)}% od góry`} aria-valuenow={Math.round(cx * 100)} style={{ left: `${f.x * 100}%`, top: `${f.y * 100}%`, width: `${f.w * 100}%`, height: `${f.h * 100}%` }} onKeyDown={key}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = [e.clientX, e.clientY, cx, cy] }} onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
        onPointerMove={(e) => { if (!drag.current) return; const r = box.current.getBoundingClientRect(), [x, y, a, b] = drag.current; move(a + (e.clientX - x) / r.width, b + (e.clientY - y) / r.height) }} />}</div>
    <Field label="Przybliżenie"><input type="range" min="1" max="4" step="0.05" value={zoom} disabled={!f} onChange={(e) => { const z = +e.target.value; setZoom(z); move(cx, cy, z) }} /></Field>
    <Act kind="main" icon="done" className="big" disabled={!f} onClick={() => onSave(source, f)}>Użyj tego kadru</Act></div>
}
