// Crop frames as fractions of the original, shared by the panel (preview) and the server (cutting).
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const r = (v) => Math.round(v * 1e5) / 1e5

/** The largest frame of the given ratio, `zoom` times smaller, centred on the subject and kept inside the picture. */
export function cropBox(width, height, ratio, focus, zoom = 1) {
  const pic = width / height, z = Math.max(1, zoom)
  const w = Math.min(1, ratio / pic) / z, h = Math.min(1, pic / ratio) / z
  const [fx, fy] = Array.isArray(focus) && focus.length === 2 && focus.every(Number.isFinite) ? focus : [0.5, 0.5]
  return { x: r(clamp(fx - w / 2, 0, 1 - w)), y: r(clamp(fy - h / 2, 0, 1 - h)), w: r(w), h: r(h) }
}
export const okCrop = (c) => !!c && ['x', 'y', 'w', 'h'].every((k) => Number.isFinite(c[k])) && c.w > 0.02 && c.h > 0.02 && c.x >= -0.001 && c.y >= -0.001 && c.x + c.w <= 1.002 && c.y + c.h <= 1.002
