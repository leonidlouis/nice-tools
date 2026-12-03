// Run with node --test scripts/social-browser.test.mjs. Requires Chrome; set CHROME_PATH to override.
// Renders social share images in headless Chrome, then checks the bytes here.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from 'esbuild'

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

let result
test('renders in headless Chrome', { timeout: 60_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'nice-tools-social-'))
  let chrome
  let server
  t.after(async () => {
    if (chrome) await chrome.close()
    if (server) await new Promise((resolve) => server.close(resolve))
    await rm(directory, { recursive: true, force: true })
  })
  await build({
    entryPoints: { fixture: 'scripts/social-browser.fixture.ts' },
    outdir: directory, bundle: true, format: 'esm', logLevel: 'error',
    alias: { '@': './src' },
  })
  const requests = []
  server = createServer((req, res) => {
    requests.push(req.url)
    if (req.url === '/') {
      res.setHeader('Content-Type', 'text/html')
      res.setHeader('Content-Security-Policy', "default-src 'self'; img-src blob: data:; connect-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:")
      return res.end('<!doctype html><meta charset="utf-8"><script src="/fixture.js" type="module"></script>')
    }
    if (req.url === '/fixture.js') {
      res.setHeader('Content-Type', 'text/javascript')
      return res.end(readFileSync(join(directory, 'fixture.js')))
    }
    // The JPEG/WebP encoders load the app's own worker and wasm, as on the site.
    const asset = /^\/(workers|wasm)\/[\w.-]+$/.exec(req.url ?? '')
    if (asset && existsSync(join('public', req.url))) {
      res.setHeader('Content-Type', req.url.endsWith('.wasm') ? 'application/wasm' : 'text/javascript')
      return res.end(readFileSync(join('public', req.url)))
    }
    res.writeHead(404).end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  chrome = startChrome(directory)
  const { targetId } = await chrome.send('Target.createTarget', { url: `http://127.0.0.1:${server.address().port}/` })
  const { sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true })
  for (let i = 0; ; i++) {
    const loaded = await chrome.send('Runtime.evaluate', { expression: 'Boolean(window.socialTest)', returnByValue: true }, sessionId).catch(() => null)
    if (loaded?.result?.value) break
    if (i === 100) assert.fail('Browser fixture did not load')
    await delay(50)
  }
  const { result: value, exceptionDetails } = await chrome.send('Runtime.evaluate', { expression: 'window.socialTest', awaitPromise: true, returnByValue: true }, sessionId)
  assert.equal(exceptionDetails, undefined, exceptionDetails?.exception?.description)
  assert.equal(value.value.error, undefined, value.value.error)
  for (const url of requests) assert.match(url, /^\/(fixture\.js|workers\/[\w.-]+|wasm\/[\w.-]+)?$/, 'only the page and its own encoder assets are fetched')
  result = value.value
})


const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const ihdr = (head) => {
  const b = Buffer.from(head)
  return [b.readUInt32BE(16), b.readUInt32BE(20)]
}

test('every preset exports a PNG whose header has exactly the preset size', () => {
  assert.equal(result.sizes.length, 13)
  for (const s of result.sizes) {
    assert.deepEqual(s.head.slice(0, 8), PNG, s.id)
    assert.deepEqual(ihdr(s.head), s.want, s.id)
    assert.deepEqual(s.got, s.want, s.id)
    assert.equal(s.name, `${s.id}-${s.want[0]}x${s.want[1]}.png`)
  }
})

test('focal point chooses which part of the source stays in a cropped frame', () => {
  assert.deepEqual(result.focal['0'], [255, 0, 0, 255])
  assert.deepEqual(result.focal['0.375'], [0, 255, 0, 255])
  assert.deepEqual(result.focal['1'], [255, 255, 0, 255])
})

test('fit whole image aligns to the focal edge and fills the rest with the background', () => {
  assert.equal(result.story.top[3], 255)
  assert.notDeepEqual(result.story.top.slice(0, 3), [0x12, 0x34, 0x56])
  assert.deepEqual(result.story.bottom, [0x12, 0x34, 0x56, 255])
})

test('profile circle is transparent outside the circle and opaque inside', () => {
  assert.equal(result.circle.corner[3], 0)
  assert.equal(result.circle.centre[3], 255)
  assert.equal(result.circle.edgeInside[3], 255)
})

test('Open Graph text renders inside its box with no guides baked into the file', () => {
  const { og } = result
  assert.deepEqual([og.width, og.height], [1200, 630])
  assert.deepEqual(og.head.slice(0, 3), [0xff, 0xd8, 0xff], 'JPEG signature')
  assert.equal(og.name, 'og-image-1200x630.jpg')
  assert.ok(og.ink > 2000, `ink ${og.ink}`)
  assert.equal(og.outside, 0)
  for (const [a, b] of og.corner.slice(0, 3).map((v, i) => [v, [0xf7, 0xf3, 0xea][i]])) assert.ok(Math.abs(a - b) <= 3)
})

test('4K YouTube thumbnail exports as WebP at 3840×2160', () => {
  const b = Buffer.from(result.thumb.head)
  assert.equal(b.toString('latin1', 0, 4), 'RIFF')
  assert.equal(b.toString('latin1', 8, 12), 'WEBP')
  assert.deepEqual([result.thumb.width, result.thumb.height], [3840, 2160])
})
