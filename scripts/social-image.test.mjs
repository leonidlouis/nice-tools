import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const folder = mkdtempSync(join(tmpdir(), 'nice-tools-social-image-'))
after(() => rmSync(folder, { recursive: true, force: true }))
const outfile = join(folder, 'entry.mjs')
await build({
  stdin: { contents: `export * from './src/lib/social-image.ts'`, resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'error', alias: { '@': './src' },
})
const S = await import(pathToFileURL(outfile).href)

test('named presets carry the documented sizes and every zone sits inside the frame', () => {
  const size = (id) => { const p = S.socialPreset(id); return [p.width, p.height] }
  assert.deepEqual(size('instagram-portrait'), [1080, 1350])
  assert.deepEqual(size('instagram-story'), [1080, 1920])
  assert.deepEqual(size('x-header'), [1500, 500])
  assert.deepEqual(size('x-avatar'), [400, 400])
  assert.deepEqual(size('linkedin-post'), [1200, 627])
  assert.deepEqual(size('linkedin-banner'), [1584, 396])
  assert.deepEqual(size('youtube-thumbnail'), [3840, 2160])
  assert.deepEqual(size('youtube-banner'), [2560, 1440])
  assert.deepEqual(size('og-image'), [1200, 630])
  assert.equal(new Set(S.SOCIAL_PRESETS.map((p) => p.id)).size, S.SOCIAL_PRESETS.length)
  for (const p of S.SOCIAL_PRESETS) {
    assert.ok(p.source, p.id)
    for (const z of p.zones) assert.ok(z.x >= 0 && z.y >= 0 && z.x + z.width <= p.width && z.y + z.height <= p.height, `${p.id} ${z.label}`)
  }
  const banner = S.socialPreset('youtube-banner').zones[0]
  assert.equal(banner.x * 2 + banner.width, 2560, 'YouTube safe area is centred')
  assert.deepEqual([banner.width, banner.height], [Math.round(1235 * 2560 / 2048), Math.round(338 * 2560 / 2048)])
})

test('cover crops around the focal point and never leaves the source', () => {
  const src = { width: 4000, height: 1000 }
  const out = { width: 1000, height: 1000 }
  const centre = S.placeSource(src, out, 'cover', { x: 0.5, y: 0.5 })
  assert.deepEqual(centre, { sx: 1500, sy: 0, sw: 1000, sh: 1000, dx: 0, dy: 0, dw: 1000, dh: 1000 })
  assert.equal(S.placeSource(src, out, 'cover', { x: 0, y: 0.5 }).sx, 0)
  assert.equal(S.placeSource(src, out, 'cover', { x: 1, y: 0.5 }).sx, 3000)
  assert.equal(S.placeSource(src, out, 'cover', { x: 0.9, y: 0.5 }).sx, 3000, 'clamped at the right edge')
  const zoomed = S.placeSource(src, out, 'cover', { x: 0.25, y: 0.25 }, 2)
  assert.deepEqual([zoomed.sw, zoomed.sh, zoomed.sx, zoomed.sy], [500, 500, 750, 0])
})

test('contain shows the whole image and aligns it toward the focal point', () => {
  const p = S.placeSource({ width: 1000, height: 500 }, { width: 1080, height: 1920 }, 'contain', { x: 0.5, y: 1 })
  assert.deepEqual([p.sx, p.sy, p.sw, p.sh, p.dw], [0, 0, 1000, 500, 1080])
  assert.equal(p.dh, 540)
  assert.equal(p.dy, 1920 - 540)
  assert.equal(S.placeSource({ width: 1000, height: 500 }, { width: 1080, height: 1920 }, 'contain', { x: 0.5, y: 0 }).dy, 0)
})

test('text box stays inside the keep zone and clear of covered bands', () => {
  const story = S.textBox(S.socialPreset('instagram-story'))
  assert.ok(story.y >= 250 && story.y + story.height <= 1920 - 250, JSON.stringify(story))
  const banner = S.textBox(S.socialPreset('youtube-banner'))
  const safe = S.socialPreset('youtube-banner').zones[0]
  assert.ok(banner.x >= safe.x && banner.x + banner.width <= safe.x + safe.width && banner.y >= safe.y && banner.y + banner.height <= safe.y + safe.height)
  const header = S.textBox(S.socialPreset('x-header'))
  assert.ok(header.y >= 60 && header.y + header.height <= 440)
})

const mono = (s) => [...s].length * 10

test('wrapping keeps typed line breaks, splits long words and unspaced scripts', () => {
  assert.deepEqual(S.wrapText('one two three\nfour', 80, mono), ['one two', 'three', 'four'])
  assert.deepEqual(S.wrapText('abcdefghijkl', 50, mono), ['abcde', 'fghij', 'kl'])
  assert.deepEqual(S.wrapText('日本語の文章です', 30, mono), ['日本語', 'の文章', 'です'])
  assert.deepEqual(S.wrapText('a\n\nb', 100, mono), ['a', '', 'b'])
})

test('text layout shrinks until headline and body fit the box', () => {
  const box = { x: 0, y: 0, width: 600, height: 300 }
  const measure = (s, px) => [...s].length * px * 0.55
  const layout = S.layoutText('A fairly long headline that needs a few lines to fit', 'And a supporting line of body copy underneath it.', box, measure)
  assert.ok(layout.height <= box.height)
  for (const line of layout.headline.lines) assert.ok(measure(line, layout.headline.size) <= box.width)
  for (const line of layout.body.lines) assert.ok(measure(line, layout.body.size) <= box.width)
  assert.ok(layout.body.size < layout.headline.size)
  const empty = S.layoutText('', '', box, measure)
  assert.deepEqual([empty.headline.lines, empty.body.lines, empty.height], [[], [], 0])
})
