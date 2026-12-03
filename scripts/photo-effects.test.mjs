import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const folder = mkdtempSync(join(tmpdir(), 'nice-tools-photo-effects-'))
after(() => rmSync(folder, { recursive: true, force: true }))
const outfile = join(folder, 'entry.mjs')
await build({
  stdin: {
    contents: `export * from './src/lib/photo-effects.ts'`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'error',
  alias: { '@': './src' },
})
const P = await import(pathToFileURL(outfile).href)

function image(width, height, fill) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) data.set(fill(x, y), i)
  return { data, width, height }
}
const at = (p, x, y) => Array.from(p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4))
const adjust = (src, patch, opts) => P.applyAdjustments(src, { ...P.NEUTRAL, ...patch }, opts)
const ramp = image(16, 4, (x, y) => [x * 16, (y * 60 + x * 5) % 256, 255 - x * 16, 255])

test('neutral settings return the source pixels unchanged and never mutate the input', () => {
  const before = new Uint8ClampedArray(ramp.data)
  assert.deepEqual(P.applyAdjustments(ramp, P.NEUTRAL).data, before)
  adjust(ramp, { grayscale: 100, blur: 3, sharpen: 100, grain: 50 })
  assert.deepEqual(ramp.data, before)
  assert.ok(P.isNeutral(P.NEUTRAL))
  assert.ok(!P.isNeutral(P.initialAdjustments('sepia-filter')))
})

test('grayscale, sepia, invert and threshold produce their defined colors', () => {
  const red = image(1, 1, () => [200, 40, 10, 255])
  const [r, g, b] = at(adjust(red, { grayscale: 100 }), 0, 0)
  assert.ok(Math.abs(r - g) <= 1 && Math.abs(g - b) <= 1)
  assert.ok(Math.abs(r - (0.213 * 200 + 0.715 * 40 + 0.072 * 10)) <= 1)

  assert.deepEqual(at(adjust(red, { sepia: 100 }), 0, 0).slice(0, 3),
    [0.393 * 200 + 0.769 * 40 + 0.189 * 10, 0.349 * 200 + 0.686 * 40 + 0.168 * 10, 0.272 * 200 + 0.534 * 40 + 0.131 * 10].map(Math.round))
  assert.deepEqual(at(adjust(red, { invert: 100 }), 0, 0), [55, 215, 245, 255])
  assert.deepEqual(at(adjust(red, { invert: 50 }), 0, 0).slice(0, 3), [128, 128, 128])

  const pair = image(2, 1, (x) => (x ? [140, 140, 140, 255] : [100, 100, 100, 255]))
  const cut = adjust(pair, { threshold: 128 })
  assert.deepEqual([at(cut, 0, 0), at(cut, 1, 0)], [[0, 0, 0, 255], [255, 255, 255, 255]])
})

test('duotone maps black to the shadow color and white to the highlight', () => {
  const bw = image(2, 1, (x) => (x ? [255, 255, 255, 255] : [0, 0, 0, 255]))
  const out = adjust(bw, { duotone: { shadow: '#102030', highlight: '#f0e0d0' } })
  assert.deepEqual(at(out, 0, 0), [0x10, 0x20, 0x30, 255])
  assert.deepEqual(at(out, 1, 0), [0xf0, 0xe0, 0xd0, 255])
})

test('tone controls follow their curves and keep alpha', () => {
  const mid = image(1, 1, () => [64, 128, 192, 77])
  assert.deepEqual(at(adjust(mid, { gamma: 2 }), 0, 0), [128, 181, 221, 77])
  assert.deepEqual(at(adjust(mid, { exposure: 1 }), 0, 0), [128, 255, 255, 77])
  const [lo, , hi] = at(adjust(mid, { contrast: 50 }), 0, 0)
  assert.ok(lo < 64 && hi > 192)
  assert.ok(at(adjust(mid, { brightness: 20 }), 0, 0)[0] > 64)
})

test('a 120° hue shift turns pure red into green; saturation -100 removes color', () => {
  const red = image(1, 1, () => [255, 0, 0, 255])
  const [r, g, b] = at(adjust(red, { hue: 120 }), 0, 0)
  assert.ok(g > 100 && r < 30 && b < 30, `${r},${g},${b}`)
  const [a, c, d] = at(adjust(red, { saturation: -100 }), 0, 0)
  assert.ok(a === c && c === d)
  const warm = at(adjust(image(1, 1, () => [128, 128, 128, 255]), { temperature: 100 }), 0, 0)
  assert.ok(warm[0] > 128 && warm[2] < 128)
})

test('blur spreads a bright pixel and preserves overall light; sharpen raises edge contrast', () => {
  const dot = image(21, 21, (x, y) => (x === 10 && y === 10 ? [255, 255, 255, 255] : [0, 0, 0, 255]))
  const blurred = adjust(dot, { blur: 4 })
  assert.ok(at(blurred, 10, 10)[0] < 255 && at(blurred, 12, 10)[0] > 0)
  const sum = (p) => p.data.reduce((n, v, i) => (i % 4 === 0 ? n + v : n), 0)
  assert.ok(Math.abs(sum(blurred) - 255) < 40, `sum ${sum(blurred)}`)

  const edge = image(8, 3, (x) => (x < 4 ? [80, 80, 80, 255] : [170, 170, 170, 255]))
  const sharp = adjust(edge, { sharpen: 150 })
  assert.ok(at(sharp, 3, 1)[0] < 80 && at(sharp, 4, 1)[0] > 170)
  assert.deepEqual(at(sharp, 0, 1), [80, 80, 80, 255])
})

test('blurring transparent pixels does not darken the visible color', () => {
  const half = image(10, 1, (x) => (x < 5 ? [255, 0, 0, 255] : [0, 0, 0, 0]))
  const out = adjust(half, { blur: 3 })
  const [r, g, b, a] = at(out, 5, 0)
  assert.ok(a > 0 && a < 255 && r > 250 && g === 0 && b === 0, `${r},${g},${b},${a}`)
})

test('vignette darkens corners but not the centre; grain is seeded and mean-preserving', () => {
  const gray = image(41, 41, () => [160, 160, 160, 255])
  const v = adjust(gray, { vignette: 100 })
  assert.equal(at(v, 20, 20)[0], 160)
  assert.ok(at(v, 0, 0)[0] < 40)

  const a = adjust(gray, { grain: 60 }, { seed: 7 })
  const b = adjust(gray, { grain: 60 }, { seed: 7 })
  const c = adjust(gray, { grain: 60 }, { seed: 8 })
  assert.deepEqual(a.data, b.data)
  assert.notDeepEqual(a.data, c.data)
  let total = 0, spread = 0
  for (let i = 0; i < a.data.length; i += 4) { total += a.data[i]; spread += Math.abs(a.data[i] - 160) }
  const n = a.data.length / 4
  assert.ok(Math.abs(total / n - 160) < 3 && spread / n > 10)
})

test('every slug starts on its own effect and named filters blend by strength', () => {
  const slugs = ['photo-editor', 'image-filters', 'grayscale-image', 'sepia-filter', 'invert-image', 'duotone-generator',
    'threshold-image', 'vignette-effect', 'film-grain', 'blur-image', 'sharpen-image', 'gamma-correction', 'hue-shift']
  assert.deepEqual(Object.keys(P.PHOTO_MODES).sort(), [...slugs].sort())
  for (const slug of slugs.slice(1)) assert.ok(!P.isNeutral(P.initialAdjustments(slug)), slug)
  const noir = P.FILTERS.find((f) => f.name === 'Noir')
  assert.deepEqual(P.filterAdjustments(noir, 0.5), { ...P.NEUTRAL, grayscale: 50, contrast: 27.5, vignette: 22.5, brightness: -3 })
  assert.ok(P.isNeutral(P.filterAdjustments(noir, 0)))
})
