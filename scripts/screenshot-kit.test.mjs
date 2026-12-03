// Run with node --test scripts/screenshot-kit.test.mjs.
// The browser test needs Chrome (set CHROME_PATH to override) and the built
// public/workers/compression.worker.js (npm run build:worker) for the JPEG export.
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

const directory = await mkdtemp(join(tmpdir(), 'nice-tools-screenshot-'))
after(() => rm(directory, { recursive: true, force: true }))

await build({
  entryPoints: { lib: 'src/lib/screenshot-kit.ts' },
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

// Monospace stand-in for canvas text measurement.
const measure = (text, size) => text.length * size * 0.6

test('captions wrap within the width and shrink, then truncate, to fit the height', () => {
  const lines = lib.wrapText('one two three four five six', 60, 10, measure)
  assert.deepEqual(lines, ['one two', 'three four', 'five six'])
  for (const line of lines) assert.ok(measure(line, 10) <= 60)
  // An unbroken word is split between characters.
  assert.deepEqual(lib.wrapText('abcdefghij', 30, 10, measure), ['abcde', 'fghij'])
  assert.deepEqual(lib.wrapText('a\nb', 100, 10, measure), ['a', 'b'])

  const fit = lib.fitCaption('word '.repeat(40), 300, 60, 20, measure)
  assert.ok(fit.fontSize < 20 && fit.fontSize >= 8, String(fit.fontSize))
  assert.ok(fit.height <= 60)
  for (const line of fit.lines) assert.ok(measure(line, fit.fontSize) <= 300)
  assert.ok(!fit.lines.some((line) => line.includes('…')), 'shrinking was enough')
  const cut = lib.fitCaption('word '.repeat(200), 300, 60, 20, measure)
  assert.equal(cut.fontSize < 9, true)
  assert.ok(cut.height <= 60)
  assert.match(cut.lines.at(-1), /…$/)
  for (const line of cut.lines) assert.ok(measure(line, cut.fontSize) <= 300)
  assert.deepEqual(lib.fitCaption('   ', 300, 60, 20, measure).lines, [])
  assert.deepEqual(lib.fitCaption('hello', 300, 5, 20, measure).lines, [])
})

test('frames wrap the screenshot without changing its pixels', () => {
  for (const kind of lib.FRAME_KINDS) {
    const g = lib.frameGeometry(kind, 1000, 600)
    assert.equal(g.screen.width, 1000, kind)
    assert.equal(g.screen.height, 600, kind)
    assert.ok(g.screen.x + g.screen.width <= g.width && g.screen.y + g.screen.height <= g.height, kind)
  }
  assert.deepEqual(lib.frameGeometry('browser', 1000, 600).screen, { x: 0, y: 65, width: 1000, height: 600 })
  assert.deepEqual([lib.frameGeometry('phone', 400, 800).width, lib.frameGeometry('phone', 400, 800).height], [432, 832])
  const laptop = lib.frameGeometry('laptop', 1000, 600)
  assert.ok(laptop.width > laptop.lid.width && laptop.height > laptop.lid.height)
})

test('targets get exactly their size with the caption and frame inside the padding', () => {
  const style = { ...lib.DEFAULT_STYLE, frame: 'phone', padding: 10, captionSize: 6 }
  for (const target of [{ width: 1290, height: 2796 }, { width: 1920, height: 1080 }, { width: 1080, height: 1080 }]) {
    const plan = lib.planLayout({ width: 390, height: 844 }, style, 'A caption that is long enough to wrap onto several lines here', target, measure)
    assert.deepEqual([plan.width, plan.height], [target.width, target.height])
    const p = plan.padding
    assert.ok(plan.frame.x >= p - 0.5 && plan.frame.x + plan.frame.width <= target.width - p + 0.5)
    assert.ok(plan.caption.y >= p - 0.5 && plan.frame.y + plan.frame.height <= target.height - p + 0.5)
    assert.ok(plan.caption.y + plan.caption.height <= plan.frame.y, 'caption sits above the frame')
    for (const line of plan.caption.lines) assert.ok(measure(line, plan.caption.fontSize) <= plan.caption.maxWidth)
  }
  // Natural size grows around the frame.
  const natural = lib.planLayout({ width: 1000, height: 600 }, { ...lib.DEFAULT_STYLE, frame: 'none', padding: 10 }, '', null, measure)
  assert.deepEqual([natural.width, natural.height], [1120, 720])
  const bottom = lib.planLayout({ width: 1000, height: 600 }, { ...lib.DEFAULT_STYLE, frame: 'none', captionPosition: 'bottom' }, 'Hi', null, measure)
  assert.ok(bottom.caption.y > bottom.frame.y + bottom.frame.height)
})

test('two sources × three targets plan six exports with stable names', () => {
  const settings = lib.defaultSettings('screenshot-studio')
  assert.equal(settings.targets.length, 3)
  const jobs = lib.planExports(
    [{ name: 'Home Screen', caption: 'Hi', width: 390, height: 844 }, { name: 'dashboard', caption: '', width: 1280, height: 800 }],
    settings,
    measure,
  )
  assert.deepEqual(jobs.map((j) => j.name), [
    '01-home-screen-1290x2796.png', '01-home-screen-1920x1080.png', '01-home-screen-1200x675.png',
    '02-dashboard-1290x2796.png', '02-dashboard-1920x1080.png', '02-dashboard-1200x675.png',
  ])
  const sizes = settings.targets.map((t) => [t.width, t.height])
  assert.deepEqual(jobs.map((j) => [j.plan.width, j.plan.height]), [...sizes, ...sizes])
  assert.equal(new Set(jobs.map((j) => j.name)).size, 6)
  // Frame-only tools export each source at its natural size.
  assert.equal(lib.planExports([{ name: 'a', caption: '', width: 10, height: 10 }], lib.defaultSettings('phone-mockup'), measure).length, 1)
})

test('settings round-trip as settings only, and damaged data falls back', () => {
  const settings = {
    ...lib.defaultSettings('screenshot-studio'),
    slots: [{ id: 'a', name: 'home', caption: 'First' }, { id: 'b', name: 'list', caption: 'Second' }],
  }
  settings.style.frame = 'laptop'
  settings.style.background = '#123456'
  const raw = lib.serializeSettings(settings)
  assert.deepEqual(lib.parseSettings(raw, 'screenshot-studio'), settings)
  assert.deepEqual(lib.parseSettings('{not json', 'phone-mockup'), lib.defaultSettings('phone-mockup'))
  const damaged = lib.parseSettings(JSON.stringify({
    version: 1,
    style: { frame: 'tv', padding: 999, background: 'red' },
    targets: [{ width: 100, height: 100 }, { width: 100, height: 100 }, { width: 5, height: 100 }, { width: 99999, height: 10 }],
    slots: [{ id: 'x', name: 'n', caption: 'c'.repeat(999) }, { id: 'x', name: 'dup' }],
    format: 'gif',
  }), 'phone-mockup')
  assert.equal(damaged.style.frame, 'phone')
  assert.equal(damaged.style.padding, 25)
  assert.equal(damaged.style.background, lib.DEFAULT_STYLE.background)
  assert.equal(damaged.targets.length, 1)
  assert.equal(damaged.slots.length, 1)
  assert.equal(damaged.slots[0].caption.length, lib.KIT_LIMITS.maxCaption)
  assert.equal(damaged.format, 'png')
})

test('slot order moves and edits keep captions', () => {
  const slots = [{ id: 'a', name: 'a', caption: '1' }, { id: 'b', name: 'b', caption: '2' }, { id: 'c', name: 'c', caption: '3' }]
  assert.deepEqual(lib.moveSlot(slots, 'c', -2).map((s) => s.id), ['c', 'a', 'b'])
  assert.equal(lib.moveSlot(slots, 'a', -1), slots)
  assert.deepEqual(lib.updateSlot(slots, 'b', { caption: 'new' })[1], { id: 'b', name: 'b', caption: 'new' })
  assert.equal(lib.slotName('My Shot (1).PNG'), 'My Shot (1)')
  assert.ok(lib.SCREENSHOT_SLUGS.length === 8 && lib.SCREENSHOT_SLUGS.every(lib.isScreenshotSlug))
  assert.equal(lib.isScreenshotSlug('toString'), false)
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

test('kit, frames and stitch export verified files in Chrome', { timeout: 120_000 }, async (t) => {
  await build({
    entryPoints: { fixture: 'scripts/screenshot-kit.fixture.ts' },
    outdir: join(directory, 'web'),
    bundle: true,
    format: 'esm',
    external: ['wasm-webp'],
    alias: { '@': './src' },
    logLevel: 'error',
  })
  const server = createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname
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
    const loaded = await chrome.send('Runtime.evaluate', { expression: 'Boolean(window.screenshotTest)', returnByValue: true }, sessionId).catch(() => null)
    if (loaded?.result?.value) break
    if (attempts === 100) assert.fail('Browser fixture did not load')
    await delay(50)
  }
  const { result, exceptionDetails } = await chrome.send('Runtime.evaluate', { expression: 'window.screenshotTest', awaitPromise: true, returnByValue: true }, sessionId)
  assert.equal(exceptionDetails, undefined, exceptionDetails?.exception?.description)
  const r = result.value
  assert.equal(r.error, undefined, r.error)

  // Two sources × three targets → six PNGs whose headers carry the exact target sizes.
  const expected = [
    ['01-home-1290x2796.png', 1290, 2796], ['01-home-1920x1080.png', 1920, 1080], ['01-home-1080x1080.png', 1080, 1080],
    ['02-dashboard-1290x2796.png', 1290, 2796], ['02-dashboard-1920x1080.png', 1920, 1080], ['02-dashboard-1080x1080.png', 1080, 1080],
  ]
  assert.deepEqual(r.kit.map((o) => [o.name, o.width, o.height]), expected)
  const zip = await JSZip.loadAsync(Buffer.from(r.kitZip, 'base64'))
  const names = Object.keys(zip.files)
  assert.deepEqual(names, expected.map(([name]) => name))
  const sizes = await Promise.all(names.map(async (name) => pngSize(await zip.file(name).async('nodebuffer'))))
  assert.deepEqual(sizes, expected.map(([, w, h]) => [w, h]))

  // The long caption wrapped onto several lines that stay inside the padding.
  assert.ok(r.wrap.lines >= 2, JSON.stringify(r.wrap))
  assert.ok(r.wrap.widest <= r.wrap.maxWidth, JSON.stringify(r.wrap))
  assert.ok(r.wrap.captionTop >= r.wrap.padding && r.wrap.captionBottom <= r.wrap.frameTop, JSON.stringify(r.wrap))
  assert.ok(r.wrap.frameBottom <= r.wrap.height - r.wrap.padding + 0.5, JSON.stringify(r.wrap))
  assert.equal(r.wrap.edgeInk, 0, 'no caption pixels inside the side padding')
  assert.ok(r.wrap.captionInk > 50, 'the caption was drawn')

  // Reload + replace + reorder keeps captions and style, and still gives six exact sizes.
  assert.equal(r.reload.storedHasPixels, false)
  assert.ok(r.reload.stored < 2000)
  assert.equal(r.reload.style.frame, 'phone')
  assert.equal(r.reload.style.background, '#ffffff')
  assert.deepEqual(r.reload.names, [
    '01-dashboard-1290x2796.png', '01-dashboard-1920x1080.png', '01-dashboard-1080x1080.png',
    '02-home-1290x2796.png', '02-home-1920x1080.png', '02-home-1080x1080.png',
  ])
  assert.deepEqual(r.reload.sizes, expected.map(([, w, h]) => [w, h]))

  for (const [frame, o] of Object.entries(r.frames)) {
    assert.deepEqual([o.width, o.height], o.expected, frame)
    assert.equal(o.name, `01-shot-${o.width}x${o.height}.png`)
  }
  assert.ok(r.frames.laptop.width > r.frames.none.width)
  assert.deepEqual([r.jpeg.format, r.jpeg.width, r.jpeg.height, r.jpeg.name], ['jpeg', 1920, 1080, '01-shot-1920x1080.jpg'])

  // Vertical: both scaled to 390 wide, 20 px gaps. Horizontal: natural sizes side by side.
  assert.deepEqual(r.stitch.vertical, [430, 20 + 844 + 20 + 244 + 20])
  assert.deepEqual(r.stitch.horizontal, [1670, 844])
  t.diagnostic(JSON.stringify({ kit: sizes, wrap: r.wrap, frames: r.frames, stitch: r.stitch }))
})
