// Run with node --test scripts/photo-icon-browser.test.mjs. Requires Chrome; set CHROME_PATH to override.
// Renders photo edits and icon exports in headless Chrome, then checks the bytes here.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from 'esbuild'
import JSZip from 'jszip'

const chromePath = process.env.CHROME_PATH ?? (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : 'google-chrome')

/** Minimal DevTools-protocol client over Chrome's debugging pipe. */
function startChrome(directory) {
  const chrome = spawn(chromePath, [
    '--headless', '--remote-debugging-pipe', '--no-first-run', '--disable-background-networking',
    '--disable-component-update', '--log-level=3', `--user-data-dir=${join(directory, 'chrome')}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
  const pending = new Map()
  let nextId = 0
  let buffer = ''
  const closed = new Promise((resolve) => chrome.once('close', resolve))
  chrome.stdio[4].setEncoding('utf8').on('data', (chunk) => {
    const frames = (buffer + chunk).split('\0')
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
      chrome.kill('SIGKILL')
      await closed
    },
  }
}

function pngSize(bytes) {
  assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'PNG signature')
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

/** Independent ICO reader: checks the header and every directory entry against the file. */
function readIco(bytes) {
  assert.equal(bytes.readUInt16LE(0), 0)
  assert.equal(bytes.readUInt16LE(2), 1)
  const count = bytes.readUInt16LE(4)
  return Array.from({ length: count }, (_, i) => {
    const e = 6 + 16 * i
    const size = bytes.readUInt32LE(e + 8)
    const offset = bytes.readUInt32LE(e + 12)
    assert.ok(offset >= 6 + 16 * count && offset + size <= bytes.length)
    return { width: bytes[e] || 256, height: bytes[e + 1] || 256, planes: bytes.readUInt16LE(e + 4), bpp: bytes.readUInt16LE(e + 6), page: pngSize(bytes.subarray(offset, offset + size)) }
  })
}

let result
test('renders in headless Chrome', { timeout: 60_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'nice-tools-photo-icon-'))
  let chrome
  let server
  t.after(async () => {
    if (chrome) await chrome.close()
    if (server) await new Promise((resolve) => server.close(resolve))
    await rm(directory, { recursive: true, force: true })
  })
  await build({
    entryPoints: { fixture: 'scripts/photo-icon-browser.fixture.ts' },
    outdir: directory, bundle: true, format: 'esm', logLevel: 'error',
    alias: { '@': './src' },
  })
  const requests = []
  server = createServer((req, res) => {
    requests.push(req.url)
    if (req.url === '/') {
      res.setHeader('Content-Type', 'text/html')
      res.setHeader('Content-Security-Policy', "default-src 'self'; img-src blob: data:; connect-src blob:")
      return res.end('<!doctype html><meta charset="utf-8"><script src="/fixture.js" type="module"></script>')
    }
    if (req.url === '/fixture.js') {
      res.setHeader('Content-Type', 'text/javascript')
      return res.end(readFileSync(join(directory, 'fixture.js')))
    }
    res.writeHead(404).end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  chrome = startChrome(directory)
  const { targetId } = await chrome.send('Target.createTarget', { url: `http://127.0.0.1:${server.address().port}/` })
  const { sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true })
  for (let i = 0; ; i++) {
    const loaded = await chrome.send('Runtime.evaluate', { expression: 'Boolean(window.photoIconTest)', returnByValue: true }, sessionId).catch(() => null)
    if (loaded?.result?.value) break
    if (i === 100) assert.fail('Browser fixture did not load')
    await delay(50)
  }
  const { result: value, exceptionDetails } = await chrome.send('Runtime.evaluate', { expression: 'window.photoIconTest', awaitPromise: true, returnByValue: true }, sessionId)
  assert.equal(exceptionDetails, undefined, exceptionDetails?.exception?.description)
  assert.equal(value.value.error, undefined, value.value.error)
  assert.deepEqual([...new Set(requests)].sort(), ['/', '/fixture.js'], 'only the page itself is fetched')
  result = value.value
})

test('photo export keeps its size and alpha and writes the edited pixels', () => {
  const { photo } = result
  assert.deepEqual([photo.width, photo.height], [120, 80])
  for (const p of [photo.centerLeft, photo.centerRight]) assert.ok(p[0] === p[1] && p[1] === p[2] && p[3] === 255, `${p}`)
  assert.ok(photo.centerLeft[0] > photo.centerRight[0], 'red is lighter than blue in grayscale')
  assert.equal(photo.corner[3], 0, 'transparent corner stays transparent')
  assert.ok(photo.farCorner[0] < photo.centerRight[0], 'vignette darkens the far corner')
})

test('favicon ZIP holds exact-size PNGs, a valid ICO and favicon metadata', async () => {
  const zip = await JSZip.loadAsync(Buffer.from(result.icons.favicon.zip, 'base64'))
  assert.deepEqual(Object.keys(zip.files).sort(), [
    'android-chrome-192x192.png', 'android-chrome-512x512.png', 'apple-touch-icon.png', 'favicon-16x16.png',
    'favicon-32x32.png', 'favicon-48x48.png', 'favicon-head.html', 'favicon.ico', 'site.webmanifest',
  ])
  for (const [name, size] of [['favicon-16x16.png', 16], ['favicon-32x32.png', 32], ['favicon-48x48.png', 48],
    ['apple-touch-icon.png', 180], ['android-chrome-192x192.png', 192], ['android-chrome-512x512.png', 512]]) {
    assert.deepEqual(pngSize(await zip.file(name).async('nodebuffer')), { width: size, height: size }, name)
  }
  const ico = readIco(await zip.file('favicon.ico').async('nodebuffer'))
  assert.deepEqual(ico.map((e) => [e.width, e.page.width, e.page.height, e.planes, e.bpp]), [[16, 16, 16, 1, 32], [32, 32, 32, 1, 32], [48, 48, 48, 1, 32]])
  const manifest = JSON.parse(await zip.file('site.webmanifest').async('string'))
  assert.equal(manifest.name, 'Logo')
  assert.equal(manifest.theme_color, '#112233')
  assert.match(await zip.file('favicon-head.html').async('string'), /rel="icon" href="\/favicon\.ico"/)

  const px = result.icons.favicon.pixels
  assert.equal(px['favicon-32x32.png'].corner[3], 0, 'padding stays transparent')
  assert.ok(!px['favicon-32x32.png'].opaque)
  assert.equal(px['android-chrome-512x512.png'].center[3], 255)
  assert.ok(px['apple-touch-icon.png'].opaque, 'apple touch icon is flattened')
  assert.deepEqual(px['apple-touch-icon.png'].corner, [255, 255, 255, 255])
})

test('standalone ICO has signature and one PNG page per chosen size, 256 stored as 0', () => {
  const bytes = Buffer.from(result.icons.ico, 'base64')
  assert.equal(bytes[6 + 16 * 3], 0)
  assert.deepEqual(readIco(bytes).map((e) => [e.width, e.page.width]), [[16, 16], [32, 32], [48, 48], [256, 256]])
})

test('app icon ZIP has every iOS and Android size, opaque iOS icons and round launcher masks', async () => {
  const zip = await JSZip.loadAsync(Buffer.from(result.icons.app.zip, 'base64'))
  const contents = JSON.parse(await zip.file('ios/AppIcon.appiconset/Contents.json').async('string'))
  for (const img of contents.images) {
    const bytes = await zip.file(`ios/AppIcon.appiconset/${img.filename}`).async('nodebuffer')
    const expected = Math.round(parseFloat(img.size) * parseInt(img.scale))
    assert.deepEqual(pngSize(bytes), { width: expected, height: expected }, img.filename)
  }
  for (const [density, size] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
    for (const name of ['ic_launcher', 'ic_launcher_round']) {
      assert.deepEqual(pngSize(await zip.file(`android/mipmap-${density}/${name}.png`).async('nodebuffer')), { width: size, height: size })
    }
  }
  assert.deepEqual(pngSize(await zip.file('android/play-store-512.png').async('nodebuffer')), { width: 512, height: 512 })
  const px = result.icons.app.pixels
  assert.ok(px['ios/AppIcon.appiconset/icon-1024.png'].opaque, 'iOS marketing icon has no alpha')
  assert.ok(px['android/play-store-512.png'].opaque)
  assert.equal(px['android/mipmap-xxxhdpi/ic_launcher_round.png'].corner[3], 0)
})

test('text favicons draw the typed initials inside the padding', () => {
  const { AB, XY, I, empty, pixels } = result.icons.text
  assert.equal(empty.share, 0)
  for (const ink of [AB, XY, I]) {
    assert.ok(ink.share > 0.04, `ink share ${ink.share}`)
    const [minX, minY, maxX, maxY] = ink.box
    // 15 % padding of 64 px is 9.6 px; allow a pixel for anti-aliasing.
    assert.ok(minX >= 8 && minY >= 8 && maxX <= 55 && maxY <= 55, `${ink.box}`)
  }
  assert.notEqual(AB.mask, XY.mask)
  assert.ok(I.share < AB.share, 'a single I uses less ink than AB')
  const icon = pixels['favicon-32x32.png']
  assert.ok(icon.opaque === false || icon.corner[3] < 255, 'rounded corners are clipped')
  assert.deepEqual(pixels['android-chrome-192x192.png'].center.slice(3), [255])
})
