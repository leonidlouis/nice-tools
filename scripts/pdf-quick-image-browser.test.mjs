// Run with node --test scripts/pdf-quick-image-browser.test.mjs.
// Mounts the real PDF layout and quick image workspaces in headless Chrome (set CHROME_PATH to
// override), drives them like a user, then reopens every download here in Node: PDFs with PDF.js
// and pdf-lib, images by their PNG headers and the pixels the browser read back.
// Needs public/wasm/pdf (npm run copy-pdf-assets), which postinstall provides.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createReadStream, existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'
import { after, before, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from 'esbuild'
import { PDFDocument } from 'pdf-lib'

const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
const standardFontDataUrl = join(process.cwd(), 'node_modules/pdfjs-dist/standard_fonts/')
const open = (base64) => pdfjs.getDocument({ data: new Uint8Array(Buffer.from(base64, 'base64')), isEvalSupported: false, standardFontDataUrl }).promise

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

const directory = await mkdtemp(join(tmpdir(), 'nice-tools-wave5-'))
let chrome
let server
let r
const requests = new Set()

before(async () => {
  await build({
    entryPoints: { fixture: 'scripts/pdf-quick-image-browser.fixture.tsx' },
    outdir: join(directory, 'web'),
    bundle: true,
    format: 'esm',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    external: ['wasm-webp'],
    alias: { '@': './src' },
    logLevel: 'error',
  })
  server = createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    if (pathname !== '/favicon.ico') requests.add(pathname.replace(/^\/wasm\/pdf\/.*/, '/wasm/pdf/*'))
    if (pathname === '/') {
      res.setHeader('Content-Type', 'text/html')
      res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: data:; connect-src 'self' blob: data:; style-src 'unsafe-inline'; worker-src 'self' blob:")
      return res.end('<!doctype html><meta charset="utf-8"><script src="/fixture.js" type="module"></script>')
    }
    const safe = normalize(pathname).replace(/^(\.\.[/\\])+/, '')
    const local = join(directory, 'web', safe)
    const path = existsSync(local) ? local : join('public', safe)
    if (!existsSync(path)) return res.writeHead(404).end()
    res.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm' }[extname(path)] ?? 'application/octet-stream')
    createReadStream(path).pipe(res)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  chrome = startChrome(join(directory, 'chrome'))
  const { targetId } = await chrome.send('Target.createTarget', { url: `http://127.0.0.1:${server.address().port}/` })
  const { sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true })
  for (let attempts = 0; ; attempts++) {
    const loaded = await chrome.send('Runtime.evaluate', { expression: 'Boolean(window.wave5Test)', returnByValue: true }, sessionId).catch(() => null)
    if (loaded?.result?.value) break
    if (attempts === 200) assert.fail('Browser fixture did not load')
    await delay(50)
  }
  const { result, exceptionDetails } = await chrome.send('Runtime.evaluate', { expression: 'window.wave5Test', awaitPromise: true, returnByValue: true }, sessionId)
  assert.equal(exceptionDetails, undefined, exceptionDetails?.exception?.description)
  assert.equal(result.value.error, undefined, result.value.error)
  r = result.value
}, { timeout: 180_000 })

after(async () => {
  if (chrome) await chrome.close()
  if (server) await new Promise((resolve) => server.close(resolve))
  await rm(directory, { recursive: true, force: true })
})

async function pageSizes(pdf) {
  const out = []
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n)
    const { width, height } = page.getViewport({ scale: 1 })
    out.push([Math.round(width * 10) / 10, Math.round(height * 10) / 10, page.rotate])
  }
  return out
}

async function textOf(pdf, n) {
  const { items } = await (await pdf.getPage(n)).getTextContent()
  return items.map((i) => i.str).join('')
}

async function imageCount(pdf) {
  let count = 0
  for (let n = 1; n <= pdf.numPages; n++) {
    const { fnArray } = await (await pdf.getPage(n)).getOperatorList()
    count += fnArray.filter((fn) => fn === pdfjs.OPS.paintImageXObject).length
  }
  return count
}

const MM = 72 / 25.4
const pngSize = (base64OrBytes) => {
  const bytes = Buffer.from(base64OrBytes, 'base64')
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
}

test('everything ran locally: only the page, its bundle and the PDF.js assets were fetched', () => {
  assert.deepEqual([...requests].sort(), ['/', '/fixture.js', '/wasm/pdf/*'])
})

test('inspector shows real metadata, fonts, attachments and page sizes, and exports them', () => {
  const { tables, summary, report, name } = r.inspector
  assert.equal(name, 'sample-report.json')
  assert.match(summary, /PDF version1\.7/)
  assert.match(summary, /Pages2/)
  assert.deepEqual(tables['Document metadata'].filter(([k]) => k === 'Title' || k === 'Author'), [['Title', 'Browser layout fixture'], ['Author', 'Wave 5 test']])
  assert.deepEqual(tables.Fonts, [['Helvetica', 'Type1', 'No', '1–2']])
  assert.deepEqual(tables.Attachments, [['notes.txt', '14 B', 'Notes']])
  assert.deepEqual(tables['Page sizes'].map((row) => row[2]), ['A4 portrait', 'US Letter landscape'])
  assert.equal(report.pageCount, 2)
  assert.equal(report.size.reduce((sum, s) => sum + s.bytes, 0), report.fileSize)
})

test('size, count, dimension and version modes show their own answers', () => {
  const { small } = r
  assert.match(small['pdf-size-analyzer'], /Page content/)
  assert.match(small['pdf-page-counter'], /^2 pages$/)
  assert.match(small['pdf-page-dimensions'], /595\.3 × 841\.9.*210\.0 × 297\.0 mm.*A4 portrait/)
  assert.match(small['pdf-page-dimensions'], /792\.0 × 612\.0.*90°.*US Letter landscape/)
  assert.match(small['pdf-version'], /Effective version1\.7.*Header%PDF-1\.7.*Catalog overrideNone/)
  assert.deepEqual(small.csv.split('\n').map((line) => line.split(',')[0]), ['page', '1', '2'])
})

test('crop export reopens at the previewed size with its text and rotation', async () => {
  const { crop } = r
  assert.equal(crop.name, 'sample-cropped.pdf')
  assert.match(crop.geometry, /After205\.0 × 277\.0 mm/)
  assert.match(crop.summary, /2 of 2 pages changed .* reopened and checked/)
  const pdf = await open(crop.pdf)
  const sizes = await pageSizes(pdf)
  assert.deepEqual(sizes.map(([w, h, rot]) => [Math.round(w / MM), Math.round(h / MM), rot]), [[205, 277], [274, 196]].map((s, i) => [...s, i ? 90 : 0]))
  assert.equal(await textOf(pdf, 1), 'Alpha page one')
  assert.equal(await textOf(pdf, 2), 'Bravo rotated')
  assert.equal(await imageCount(pdf), 0)
  const doc = await PDFDocument.load(Buffer.from(crop.pdf, 'base64'))
  assert.equal(doc.getTitle(), 'Browser layout fixture')
  assert.equal(doc.getPages().length, 2)
  await pdf.loadingTask.destroy()
})

test('resize export fits A4 in each page orientation as vectors', async () => {
  const pdf = await open(r.resize.pdf)
  assert.equal(r.resize.name, 'sample-resized.pdf')
  assert.deepEqual(await pageSizes(pdf), [[595.3, 841.9, 0], [841.9, 595.3, 90]])
  assert.equal(await textOf(pdf, 2), 'Bravo rotated')
  assert.equal(await imageCount(pdf), 0, 'no page was rasterized')
  await pdf.loadingTask.destroy()
})

test('margins export grows only the chosen page by the margins', async () => {
  const pdf = await open(r.margins.pdf)
  const [first, second] = await pageSizes(pdf)
  assert.deepEqual(first, [595.3, 841.9, 0])
  assert.deepEqual([second[0], second[1], second[2]], [Math.round((792 + 30 * MM) * 10) / 10, Math.round((612 + 30 * MM) * 10) / 10, 90])
  assert.match(r.margins.summary, /1 of 2 pages changed/)
  assert.equal(await textOf(pdf, 2), 'Bravo rotated')
  await pdf.loadingTask.destroy()
})

test('white background removal clears the background, keeps ink and softens the edge', () => {
  const b = r.background
  assert.equal(b.name, 'signature-transparent.png')
  assert.deepEqual(b.size, [60, 40])
  assert.equal(b.corner[3], 0)
  assert.deepEqual(b.ink, [0, 0, 0, 255])
  assert.ok(b.edge[3] > 0 && b.edge[3] < 255, `edge alpha ${b.edge}`)
  // #e0e0e0 sits inside the soft band (distance 31, threshold 24 + softness 32): ~22% alpha,
  // with white taken back out so the colour darkens to about 113.
  assert.ok(Math.abs(b.edge[3] - 56) <= 2 && Math.abs(b.edge[0] - 113) <= 3, `edge pixel ${b.edge}`)
  assert.match(b.note, /% of pixels cleared/)
})

test('text overlay is drawn at the chosen anchor without changing the image size', () => {
  const t = r.text
  assert.equal(t.name, 'banner-text.png')
  assert.deepEqual(t.size, [400, 200])
  assert.ok(t.bottom > 200 && t.top === 0, JSON.stringify(t))
  assert.deepEqual(t.corner, [29, 78, 216, 255])
})

test('sprite sheet keeps the reordered frames where the atlas says', () => {
  const s = r.sprite
  assert.deepEqual(s.names, ['sprite-sheet.png', 'sprite-sheet.json'])
  assert.deepEqual(s.atlas.frames.map((f) => f.filename), ['frame-2', 'frame-1', 'frame-3'])
  assert.deepEqual(s.atlas.frames.map((f) => [f.frame.w, f.frame.h]), [[24, 16], [16, 16], [32, 16]])
  // 3 columns of 32 px cells with 2 px padding.
  assert.deepEqual(s.size, [2 + 3 * 34, 2 + 18])
  assert.deepEqual(s.atlas.meta.size, { w: s.size[0], h: s.size[1] })
  assert.deepEqual(s.centres, [[0, 255, 0, 255], [255, 0, 0, 255], [0, 0, 255, 255]])
  assert.equal(s.gap[3], 0, 'padding stays transparent')
})

test('placeholder exports the typed size with its label', () => {
  const p = r.placeholder
  assert.equal(p.name, 'placeholder-320x180.png')
  assert.deepEqual(p.size, [320, 180])
  assert.deepEqual(p.corner, [203, 213, 225, 255])
  assert.ok(p.ink > 100, 'label drawn')
})

test('Base64 holds the original bytes and decodes back to the image', () => {
  const b = r.base64
  assert.ok(b.dataUrl.startsWith('data:image/png;base64,'))
  assert.equal(b.dataUrl.slice('data:image/png;base64,'.length), b.original)
  assert.deepEqual(pngSize(b.original), [3, 2])
  assert.deepEqual(b.size, [3, 2])
  assert.deepEqual(b.pixel, [255, 136, 0, 255])
  assert.equal(b.html, `<img src="${b.dataUrl}" alt="dot">`)
  assert.ok(b.textMatches)
  assert.match(b.details, /Typeimage\/png.*Pixels3 × 2/)
})
