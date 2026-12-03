// Run with node --test scripts/quick-image.test.mjs.
// Pure parts of the quick image utilities; quick-image-browser.test.mjs covers canvas exports.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const directory = await mkdtemp(join(tmpdir(), 'nice-tools-quick-image-'))
after(() => rm(directory, { recursive: true, force: true }))
await build({
  entryPoints: { lib: 'src/lib/quick-image-tools.ts' },
  outdir: directory,
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  external: ['wasm-webp', 'jszip', 'heic2any'],
  alias: { '@': './src' },
  logLevel: 'error',
})
const lib = await import(pathToFileURL(join(directory, 'lib.mjs')).href)
const measure = (text, size) => text.length * size * 0.6

/** width×height RGBA buffer filled with one colour. */
function image(width, height, [r, g, b, a = 255]) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) data.set([r, g, b, a], i)
  return data
}
const px = (data, width, x, y) => Array.from(data.slice((y * width + x) * 4, (y * width + x) * 4 + 4))
const set = (data, width, x, y, rgba) => data.set(rgba, (y * width + x) * 4)

test('white background turns transparent while ink and anti-aliased edges keep their colour', () => {
  const data = image(5, 1, [255, 255, 255])
  set(data, 5, 1, 0, [250, 250, 250, 255]) // inside tolerance
  set(data, 5, 2, 0, [0, 0, 0, 255]) // ink
  // 50 % blend of pure blue ink with white, inside the soft band.
  set(data, 5, 3, 0, [128, 128, 255, 255])
  const stats = lib.removeBackground(data, 5, 1, { tolerance: 10, softness: 245, edgesOnly: false, color: '#ffffff' })
  assert.deepEqual(stats, { cleared: 3, softened: 1 })
  assert.equal(px(data, 5, 0, 0)[3], 0)
  assert.equal(px(data, 5, 1, 0)[3], 0)
  assert.deepEqual(px(data, 5, 2, 0), [0, 0, 0, 255])
  const [r, g, b, a] = px(data, 5, 3, 0)
  assert.ok(a > 100 && a < 140, `alpha ${a}`)
  assert.ok(r < 15 && g < 15 && b === 255, `unblended to blue: ${[r, g, b]}`)
})

test('edges-only keeps white enclosed by ink', () => {
  // 5×5 white with a black ring around the centre pixel.
  const data = image(5, 5, [255, 255, 255])
  for (let y = 1; y <= 3; y++) for (let x = 1; x <= 3; x++) if (x !== 2 || y !== 2) set(data, 5, x, y, [0, 0, 0, 255])
  const stats = lib.removeBackground(data, 5, 5, { tolerance: 20, softness: 0, edgesOnly: true, color: '#ffffff' })
  assert.equal(stats.cleared, 16)
  assert.equal(px(data, 5, 2, 2)[3], 255, 'enclosed white kept')
  assert.equal(px(data, 5, 0, 0)[3], 0)
  const global = image(5, 5, [255, 255, 255])
  for (let y = 1; y <= 3; y++) for (let x = 1; x <= 3; x++) if (x !== 2 || y !== 2) set(global, 5, x, y, [0, 0, 0, 255])
  assert.equal(lib.removeBackground(global, 5, 5, { tolerance: 20, softness: 0, edgesOnly: false, color: '#ffffff' }).cleared, 17)
})

test('text layout anchors, wraps and stays inside the margins', () => {
  const options = { ...lib.DEFAULT_TEXT, text: 'Hello world from the caption tool', size: 10, margin: 5 }
  for (const anchor of lib.TEXT_ANCHORS) {
    const layout = lib.textLayout(400, 300, { ...options, anchor }, measure)
    assert.equal(layout.fontSize, 30)
    const { box } = layout
    assert.ok(box.x >= 15 - 1e-9 && box.x + box.width <= 385 + 1e-9, `${anchor} x ${JSON.stringify(box)}`)
    assert.ok(box.y >= 15 - 1e-9 && box.y + box.height <= 285 + 1e-9, `${anchor} y ${JSON.stringify(box)}`)
    for (const line of layout.lines) assert.ok(measure(line.text, layout.fontSize) <= 370)
  }
  const bottom = lib.textLayout(400, 300, { ...options, anchor: 'bottom-right' }, measure)
  assert.ok(bottom.lines.length >= 2)
  assert.equal(bottom.align, 'right')
  assert.ok(Math.abs(bottom.box.y + bottom.box.height - 285) < 1e-9)
  const top = lib.textLayout(400, 300, { ...options, anchor: 'top-left', text: 'a\nb' }, measure)
  assert.deepEqual(top.lines.map((l) => [l.text, l.x, l.y]), [['a', 15, 15], ['b', 15, 15 + 36]])
})

test('sprite sheets keep frame order, pixel sizes and padding', () => {
  const sizes = [{ width: 10, height: 20 }, { width: 16, height: 16 }, { width: 8, height: 8 }]
  const grid = lib.spriteLayout(sizes, { columns: 2, padding: 2, uniform: true })
  assert.deepEqual([grid.width, grid.height, grid.columns, grid.rows, grid.cell], [2 + 2 * 18, 2 + 2 * 22, 2, 2, { width: 16, height: 20 }])
  assert.deepEqual(grid.frames, [
    { x: 5, y: 2, width: 10, height: 20 },
    { x: 20, y: 4, width: 16, height: 16 },
    { x: 6, y: 30, width: 8, height: 8 },
  ])
  const packed = lib.spriteLayout(sizes, { columns: 0, padding: 1, uniform: false })
  assert.equal(packed.columns, 2)
  assert.deepEqual(packed.frames, [
    { x: 1, y: 1, width: 10, height: 20 },
    { x: 12, y: 1, width: 16, height: 16 },
    { x: 1, y: 22, width: 8, height: 8 },
  ])
  assert.deepEqual([packed.width, packed.height], [29, 31])
  // Frames never overlap.
  for (const layout of [grid, packed]) {
    for (const [i, a] of layout.frames.entries()) {
      for (const b of layout.frames.slice(i + 1)) {
        assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y)
      }
    }
  }
  const strip = lib.spriteLayout(Array(64).fill({ width: 32, height: 32 }), { columns: 64, padding: 0, uniform: true })
  assert.deepEqual([strip.width, strip.height], [2048, 32])
  assert.throws(() => lib.spriteLayout([], lib.DEFAULT_SPRITE), /at least one/)

  const names = lib.frameNames(['walk.png', 'walk.PNG', 'run 1.webp'])
  assert.deepEqual(names, ['walk', 'walk-2', 'run 1'])
  const atlas = lib.spriteAtlas(names, grid, 'hero.png')
  assert.deepEqual(atlas.frames.map((f) => [f.index, f.filename, f.frame]), [
    [0, 'walk', { x: 5, y: 2, w: 10, h: 20 }],
    [1, 'walk-2', { x: 20, y: 4, w: 16, h: 16 }],
    [2, 'run 1', { x: 6, y: 30, w: 8, h: 8 }],
  ])
  assert.deepEqual(atlas.meta.size, { w: 38, h: 46 })
  assert.deepEqual(atlas.meta.cell, { w: 16, h: 20 })
})

test('placeholders label their size and escape custom text', () => {
  assert.equal(lib.placeholderLabel({ width: 300, height: 200, text: '  ' }), '300 × 200')
  const svg = lib.placeholderSvg({ ...lib.DEFAULT_PLACEHOLDER, width: 300, height: 200, text: '<b>&"hi"' })
  assert.match(svg, /width="300" height="200" viewBox="0 0 300 200"/)
  assert.ok(svg.includes('&#60;b&#62;&#38;&#34;hi&#34;') && !svg.includes('<b>'))
  assert.equal(lib.placeholderFontSize({ width: 1200, height: 630, text: '' }), 157) // a quarter of the height
  assert.equal(lib.placeholderFontSize({ width: 200, height: 630, text: '' }), 29) // 80% of the width
  assert.throws(() => lib.placeholderSvg({ ...lib.DEFAULT_PLACEHOLDER, width: 0 }), /1 to 8,000/)
  assert.throws(() => lib.placeholderSvg({ ...lib.DEFAULT_PLACEHOLDER, width: 8000, height: 8000 }), /megapixels/)
})

test('Base64 round-trips every byte and builds snippets', () => {
  const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 37) % 256)
  const b64 = lib.bytesToBase64(bytes)
  assert.equal(b64, Buffer.from(bytes).toString('base64'))
  assert.deepEqual(lib.base64ToBytes(b64), bytes)
  const snippets = lib.base64Snippets('data:image/png;base64,AAAA', 'a "logo" [1]')
  assert.equal(snippets.html, '<img src="data:image/png;base64,AAAA" alt="a &quot;logo&quot; [1]">')
  assert.equal(snippets.css, 'background-image: url("data:image/png;base64,AAAA");')
  assert.equal(snippets.markdown, '![a "logo" 1](data:image/png;base64,AAAA)')
  assert.ok(lib.QUICK_IMAGE_SLUGS.length === 5 && lib.QUICK_IMAGE_SLUGS.every(lib.isQuickImageSlug))
  assert.equal(lib.isQuickImageSlug('toString'), false)
})
