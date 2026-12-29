// Run with node --test scripts/image-composition.test.mjs.
// The browser test needs Chrome (set CHROME_PATH to override) and the built
// public/workers/compression.worker.js (npm run build:worker).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createReadStream, existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import JSZip from 'jszip'

const directory = await mkdtemp(join(tmpdir(), 'nice-tools-composition-'))
after(() => rm(directory, { recursive: true, force: true }))

await build({
  entryPoints: { lib: 'src/lib/image-composition.ts' },
  outdir: directory,
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  external: ['wasm-webp', 'jszip', 'heic2any'],
  logLevel: 'error',
})
const lib = await import(pathToFileURL(join(directory, 'lib.mjs')).href)

test('split grid covers the image exactly, row-major', () => {
  const tiles = lib.splitGrid(301, 200, 3, 4)
  assert.equal(tiles.length, 12)
  assert.deepEqual(tiles.map((t) => t.width).slice(0, 4), [75, 76, 75, 75])
  assert.equal(tiles.reduce((sum, t) => sum + t.width * t.height, 0), 301 * 200)
  assert.deepEqual(tiles[4], { x: 0, y: 67, width: 75, height: 66 })
  // More columns than pixels is clamped so no tile is empty.
  assert.equal(lib.splitGrid(3, 3, 50, 50).length, 9)
  assert.equal(lib.tileName('photo', 2, 10, 3, 12, 'png'), 'photo-r2-c10.png')
})

test('combine layouts match sizes and stay inside the output limits', () => {
  const row = lib.combineLayout([{ width: 300, height: 200 }, { width: 100, height: 100 }], { direction: 'horizontal', columns: 1, gap: 10, match: true })
  assert.deepEqual(row.places, [{ x: 10, y: 10, width: 150, height: 100 }, { x: 170, y: 10, width: 100, height: 100 }])
  assert.deepEqual([row.width, row.height], [280, 120])
  const column = lib.combineLayout([{ width: 300, height: 200 }, { width: 100, height: 100 }], { direction: 'vertical', columns: 1, gap: 0, match: false })
  assert.deepEqual([column.width, column.height], [300, 300])
  assert.equal(column.places[1].x, 100)
  const grid = lib.combineLayout(Array(5).fill({ width: 40, height: 30 }), { direction: 'grid', columns: 2, gap: 2, match: true })
  assert.deepEqual([grid.width, grid.height], [86, 98])
  const huge = lib.combineLayout(Array(4).fill({ width: 10000, height: 8000 }), { direction: 'horizontal', columns: 1, gap: 100, match: false })
  assert.ok(huge.width <= lib.LIMITS.maxSide && huge.width * huge.height <= lib.LIMITS.maxOutputPixels)
  assert.throws(() => lib.combineLayout([], { direction: 'grid', columns: 2, gap: 0, match: false }))
})

test('contact sheet pages are printable sizes and paginate', () => {
  const a4 = lib.sheetLayout(50, { paper: 'a4', landscape: false, dpi: 300, columns: 4, captions: true })
  assert.deepEqual([a4.pageWidth, a4.pageHeight], [2481, 3507])
  assert.equal(a4.pages, Math.ceil(50 / a4.perPage))
  const last = a4.place(a4.perPage - 1)
  assert.equal(last.page, 0)
  assert.ok(last.y + a4.frame.height <= a4.pageHeight - 150)
  assert.equal(a4.place(a4.perPage).page, 1)
  const letter = lib.sheetLayout(1, { paper: 'letter', landscape: true, dpi: 150, columns: 1, captions: false })
  assert.deepEqual([letter.pageWidth, letter.pageHeight], [1650, 1275])
  assert.ok(letter.frame.height <= letter.pageHeight - 150)
})

test('watermark anchors and corner radius', () => {
  assert.deepEqual(lib.watermarkAnchor(1000, 500, 'bottom-right'), { x: 980, y: 480, align: 'right', baseline: 'bottom' })
  assert.deepEqual(lib.watermarkAnchor(1000, 500, 'center'), { x: 500, y: 250, align: 'center', baseline: 'middle' })
  assert.equal(lib.cornerRadius(50, 300, 200), 100)
  assert.equal(lib.cornerRadius(500, 300, 200), 100)
  assert.deepEqual(lib.effectSize({ mode: 'image-border', width: 10, color: '#000' }, 30, 20), { width: 50, height: 40 })
  assert.deepEqual(lib.effectSize({ mode: 'circle-crop' }, 30, 20), { width: 20, height: 20 })
  assert.deepEqual(lib.effectFormats('circle-crop'), ['png'])
})

test('circle crop turns a position and size into a square inside the image', () => {
  assert.deepEqual(lib.circleSquare(undefined, 301, 200), { x: 50, y: 0, width: 200, height: 200 })
  assert.deepEqual(lib.circleSquare({ cx: 60, cy: 90, size: 50 }, 301, 200), { x: 35, y: 65, width: 50, height: 50 })
  assert.deepEqual(lib.circleSquare({ cx: -40, cy: 999, size: 80 }, 301, 200), { x: 0, y: 120, width: 80, height: 80 })
  assert.deepEqual(lib.circleSquare({ cx: 290, cy: 10, size: 900 }, 301, 200), { x: 101, y: 0, width: 200, height: 200 })
  assert.deepEqual(lib.effectSize({ mode: 'circle-crop', circle: { cx: 60, cy: 90, size: 50 } }, 301, 200), { width: 50, height: 50 })
})

test('pixelate averages alpha-weighted blocks inside the rectangle only', () => {
  const width = 4
  const height = 2
  const data = new Uint8ClampedArray(width * height * 4)
  const set = (x, y, rgba) => data.set(rgba, (y * width + x) * 4)
  set(0, 0, [255, 0, 0, 255])
  set(1, 0, [0, 0, 255, 0]) // transparent blue must not tint the block
  set(0, 1, [255, 0, 0, 255])
  set(1, 1, [255, 0, 0, 255])
  set(3, 1, [9, 9, 9, 255])
  lib.pixelateRegion(data, width, height, { x: 0, y: 0, width: 2, height: 2 }, 2)
  for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    assert.deepEqual([...data.slice((y * width + x) * 4, (y * width + x) * 4 + 4)], [255, 0, 0, 191])
  }
  assert.deepEqual([...data.slice((1 * width + 3) * 4, (1 * width + 3) * 4 + 4)], [9, 9, 9, 255])
})

test('size bounds reject oversized inputs and outputs', () => {
  assert.throws(() => lib.checkInputSize(10000, 6000), /megapixels/)
  assert.throws(() => lib.checkOutputSize(20000, 10), /16,384/)
  assert.doesNotThrow(() => lib.checkOutputSize(16384, 2000))
  assert.equal(lib.normalizeRegions(Array(30).fill({ x: -5, y: 0, width: 999, height: 1 }), 50, 50).length, lib.LIMITS.maxRegions)
  assert.deepEqual(lib.normalizeRegions([{ x: -5, y: 0, width: 999, height: 1 }], 50, 50)[0], { x: 0, y: 0, width: 50, height: 1 })
})

// ------------------------------------------------------------------ browser

const chromePath = process.env.CHROME_PATH ?? (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : 'google-chrome')

function startChrome(profile) {
  const chrome = spawn(chromePath, [
    '--headless', '--disable-background-networking', '--remote-debugging-pipe', '--log-level=3', '--test-type',
    '--disable-component-update', '--disable-breakpad', '--no-first-run', `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
  let nextId = 0
  let buffer = ''
  const pending = new Map()
  const closed = new Promise((resolve) => chrome.once('close', resolve))
  const failPending = (error) => {
    for (const { reject } of pending.values()) reject(error)
    pending.clear()
  }
  chrome.once('error', failPending)
  chrome.once('close', () => failPending(new Error('Chrome closed')))
  chrome.stdio[4].setEncoding('utf8').on('data', (chunk) => {
    buffer += chunk
    const frames = buffer.split('\0')
    buffer = frames.pop()
    for (const frame of frames) {
      const { id, result, error } = JSON.parse(frame)
      const request = pending.get(id)
      if (!request) continue
      pending.delete(id)
      if (error) request.reject(new Error(error.message))
      else request.resolve(result)
    }
  })
  return {
    send(method, params = {}, sessionId) {
      const id = ++nextId
      const result = new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
      chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0')
      return result
    },
    async close() {
      chrome.stdio[3].destroy()
      chrome.stdio[4].destroy()
      chrome.kill('SIGKILL')
      await closed
    },
  }
}

const pngSize = (bytes) => [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]

test('every mode exports verified files in Chrome', { timeout: 120_000 }, async (t) => {
  await build({
    entryPoints: { fixture: 'scripts/image-composition.fixture.ts' },
    outdir: join(directory, 'web'),
    bundle: true,
    format: 'esm',
    external: ['wasm-webp'],
    alias: { '@': './src' },
    logLevel: 'error',
  })
  const requests = []
  const server = createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname
    requests.push(pathname)
    if (pathname === '/') {
      res.setHeader('Content-Type', 'text/html')
      res.end('<!doctype html><meta charset="utf-8"><script src="/fixture.js" type="module"></script>')
      return
    }
    const local = join(directory, 'web', pathname)
    const path = existsSync(local) ? local : join('public', pathname)
    if (!existsSync(path)) return res.writeHead(404).end()
    res.setHeader('Content-Type', { '.js': 'text/javascript', '.wasm': 'application/wasm' }[extname(path)] ?? 'application/octet-stream')
    createReadStream(path).pipe(res)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const chrome = startChrome(join(directory, 'chrome'))
  t.after(async () => {
    await chrome.close()
    await new Promise((resolve) => server.close(resolve))
  })

  const { targetId } = await chrome.send('Target.createTarget', { url: `http://127.0.0.1:${server.address().port}` })
  const { sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true })
  for (let attempts = 0; ; attempts++) {
    const loaded = await chrome.send('Runtime.evaluate', { expression: 'Boolean(window.compositionTest)', returnByValue: true }, sessionId).catch(() => null)
    if (loaded?.result?.value) break
    if (attempts === 100) assert.fail('Browser fixture did not load')
    await delay(50)
  }
  const { result, exceptionDetails } = await chrome.send('Runtime.evaluate', { expression: 'window.compositionTest', awaitPromise: true, returnByValue: true }, sessionId)
  assert.equal(exceptionDetails, undefined, exceptionDetails?.exception?.description)
  const r = result.value
  assert.equal(r.error, undefined, r.error)

  // Split: ordered ZIP whose PNG headers carry the real tile sizes.
  assert.equal(r.split.length, 12)
  const zip = await JSZip.loadAsync(Buffer.from(r.splitZip, 'base64'))
  const names = Object.keys(zip.files)
  assert.deepEqual(names, r.split.map((tile) => tile.name))
  assert.equal(names[0], 'photo-r1-c1.png')
  assert.equal(names[11], 'photo-r3-c4.png')
  const sizes = await Promise.all(names.map(async (name) => pngSize(await zip.file(name).async('nodebuffer'))))
  assert.deepEqual(sizes.slice(0, 4), [[75, 67], [76, 67], [75, 67], [75, 67]])
  assert.equal(sizes.reduce((sum, [w, h]) => sum + w * h, 0), 301 * 200)
  assert.deepEqual(r.splitPixels.first, [255, 0, 0, 255])
  assert.deepEqual(r.splitPixels.last, [255, 255, 0, 255])

  assert.deepEqual([r.combine.kind, r.combine.width, r.combine.height], ['png', 10 + 120 + 10 + 120 + 10, 100])
  assert.deepEqual([r.combineGrid.kind, r.combineGrid.width, r.combineGrid.height], ['jpeg', 4 + 2 * (301 + 4), 4 + 2 * (200 + 4)])
  assert.ok(r.combineHuge.width <= 16384 && r.combineHuge.width * r.combineHuge.height <= 40_000_000, JSON.stringify(r.combineHuge))

  assert.deepEqual([r.sheet.kind, r.sheet.width, r.sheet.height], ['png', 1241, 1754])
  assert.deepEqual(r.sheet.corner, [255, 255, 255, 255])
  assert.ok(r.sheet.pages >= 1)

  assert.deepEqual([r.watermark.kind, r.watermark.width, r.watermark.height], ['webp', 301, 200])
  assert.deepEqual([r.watermarkTile.kind, r.watermarkTile.width], ['png', 301])
  assert.match(r.watermarkEmpty, /Enter watermark text/)

  assert.deepEqual([r.border.width, r.border.height], [144, 104])
  assert.deepEqual(r.border.edge, [0x12, 0x34, 0x56, 255])
  assert.deepEqual(r.border.inner, [255, 0, 0, 255])
  assert.equal(r.border.transparentBand[3], 0, 'the image keeps its transparency inside the border')
  assert.deepEqual([r.borderJpeg.kind, r.borderJpeg.width], ['jpeg', 130])

  // Shapes are forced to PNG so the corners can be transparent.
  assert.equal(r.rounded.kind, 'png')
  assert.equal(r.rounded.corner[3], 0)
  assert.equal(r.rounded.edgeMid[3], 255)
  assert.equal(r.rounded.center[3], 255)
  assert.deepEqual([r.circle.width, r.circle.height, r.circle.corner[3], r.circle.center[3]], [200, 200, 0, 255])
  assert.ok(r.circle.rim[3] > 0)
  assert.deepEqual([r.circleMoved.width, r.circleMoved.corner[3], r.circleMoved.center], [60, 0, [255, 255, 0, 255]], 'a moved circle exports the pixels under it')

  assert.deepEqual(r.redact.inTransparent, [0, 0, 0, 255], 'redaction covers transparent pixels too')
  assert.deepEqual(r.redact.clamped, [0, 0, 0, 255])
  assert.equal(r.redact.outside[3], 0)

  assert.ok(r.pixelate.changed > 0)
  assert.deepEqual(r.pixelate.block[0], r.pixelate.block[1])
  assert.deepEqual(r.pixelate.outside[0], r.pixelate.outside[1])

  assert.ok(requests.includes('/workers/compression.worker.js'), 'JPEG and WebP use the local worker')
  t.diagnostic(JSON.stringify({ split: sizes.length, combine: r.combine, huge: r.combineHuge, sheet: r.sheet, border: r.border.width, circle: r.circle.width }))
})
