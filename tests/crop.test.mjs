import test from 'node:test'
import assert from 'node:assert/strict'
import { cropBox, okCrop } from '../shared/crop.js'

test('the frame keeps the ratio, stays inside and follows the subject', () => {
  for (const [w, h, ratio, f, z] of [[1920, 1280, 600 / 281, [0.9, 0.95], 1], [1080, 1920, 600 / 281, [0.2, 0.1], 1.7], [3000, 1000, 1, [0.99, 0.5], 1], [1200, 562, 2.135, null, 1]]) {
    const c = cropBox(w, h, ratio, f, z)
    assert.ok(okCrop(c), JSON.stringify(c)); assert.ok(Math.abs((c.w * w) / (c.h * h) - ratio) < 0.01)
  }
  assert.equal(cropBox(3000, 1000, 1, [0.99, 0.5]).x, 0.66667)
  assert.equal(okCrop({ x: 0.5, y: 0, w: 0.8, h: 1 }), false); assert.equal(okCrop({ x: NaN, y: 0, w: 1, h: 1 }), false)
})
