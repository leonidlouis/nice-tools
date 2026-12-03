import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const workspace = mkdtempSync(join(tmpdir(), 'nice-tools-pdf-editor-'))
after(() => rmSync(workspace, { recursive: true, force: true }))
// One bundle exposes the editor plus pdf-lib for fixtures; PDF.js reads the output back.
const outfile = join(workspace, 'editor.mjs')
await build({
  stdin: {
    contents: `
      export * from './src/lib/pdf/editor.ts'
      export * as pages from './src/lib/pdf/editor-pages.ts'
      export { PDFDocument, StandardFonts, degrees } from 'pdf-lib'
    `,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile,
  logLevel: 'error',
})
const lib = await import(pathToFileURL(outfile).href)
const { PDFDocument, StandardFonts, degrees, pages: P } = lib
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
const standardFontDataUrl = join(process.cwd(), 'node_modules/pdfjs-dist/standard_fonts/')
const open = (bytes) => pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, standardFontDataUrl }).promise

/** Three pages of different sizes; page 3 carries /Rotate 90. Each page prints its number. */
async function fixture({ form = false } = {}) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const sizes = [[612, 792], [842, 595], [300, 500]]
  sizes.forEach(([w, h], i) => {
    const page = doc.addPage([w, h])
    page.drawText(`Page ${i + 1}`, { x: 40, y: h - 60, size: 20, font })
  })
  doc.getPage(2).setRotation(degrees(90))
  if (form) {
    const f = doc.getForm()
    const name = f.createTextField('name')
    name.addToPage(doc.getPage(0), { x: 40, y: 600, width: 200, height: 24 })
    const agree = f.createCheckBox('agree')
    agree.addToPage(doc.getPage(0), { x: 40, y: 560, width: 16, height: 16 })
    const pick = f.createDropdown('pick')
    pick.setOptions(['Red', 'Blue'])
    pick.addToPage(doc.getPage(0), { x: 40, y: 520, width: 120, height: 24 })
  }
  return doc.save()
}

async function blank(size = [200, 200]) {
  const doc = await PDFDocument.create()
  doc.addPage(size)
  return doc.save()
}

const item = (source, index, rotation = 0) => ({ id: `${source}-${index}-${Math.random()}`, source, index, rotation })
const plan = (pages, extra = {}) => ({ pages, overlays: {}, stamps: [], images: {}, ...extra })

async function texts(bytes) {
  const doc = await open(bytes)
  const out = []
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n)
    const viewport = page.getViewport({ scale: 1 })
    const content = await page.getTextContent()
    out.push({
      width: viewport.width,
      height: viewport.height,
      rotate: page.rotate,
      items: content.items.filter((i) => i.str.trim()).map((i) => {
        const [x, y] = viewport.convertToViewportPoint(i.transform[4], i.transform[5])
        // Direction of the text baseline on screen; 0 means upright, left to right.
        const [dx, dy] = viewport.convertToViewportPoint(i.transform[4] + i.transform[0], i.transform[5] + i.transform[1])
        return { str: i.str, x, y, angle: Math.round((Math.atan2(dy - y, dx - x) * 180) / Math.PI) }
      }),
    })
  }
  return out
}

test('parses guarded page ranges and explicit orders', () => {
  assert.deepEqual(P.parseRange('1-3, 5, 8-', 9), { ok: true, pages: [0, 1, 2, 4, 7, 8] })
  assert.deepEqual(P.parseRange('3-1,last', 4), { ok: true, pages: [2, 1, 0, 3] })
  assert.deepEqual(P.parseRange('odd', 5), { ok: true, pages: [0, 2, 4] })
  assert.equal(P.parseRange('0-2', 5).ok, false)
  assert.equal(P.parseRange('7', 5).ok, false)
  assert.equal(P.parseRange('2x', 5).ok, false)
  assert.deepEqual(P.pageSet('', 3), { ok: true, pages: [0, 1, 2] })
  assert.deepEqual(P.applyOrder(['a', 'b', 'c'], '3,1,2'), { ok: true, items: ['c', 'a', 'b'] })
  assert.match(P.applyOrder(['a', 'b', 'c'], '3,1').error, /Missing: 2/)
  assert.deepEqual(P.interleave([1, 2, 3], ['a']), [1, 'a', 2, 3])
  assert.deepEqual(P.splitGroups(5, { every: 2 }), { ok: true, groups: [[0, 1], [2, 3], [4]] })
  assert.deepEqual(P.splitGroups(5, { ranges: '1-2; 4-5' }), { ok: true, groups: [[0, 1], [3, 4]] })
})

test('view and user coordinates round-trip for every rotation', () => {
  const box = { x: 10, y: 20, width: 300, height: 500 }
  for (const r of [0, 90, 180, 270]) {
    const [ux, uy] = P.viewToUser(box, r, 12, 34)
    assert.deepEqual(P.userToView(box, r, ux, uy), [12, 34])
  }
  // Top-left of a page rotated 90° clockwise is the user-space origin corner.
  assert.deepEqual(P.viewToUser(box, 90, 0, 0), [10, 20])
})

test('ink ratio treats white and transparent pixels as paper', () => {
  const px = (...rgba) => rgba
  const white = new Uint8ClampedArray([...px(255, 255, 255, 255), ...px(0, 0, 0, 0), ...px(250, 250, 248, 255), ...px(0, 0, 0, 255)])
  assert.equal(P.inkRatio(white), 0.25)
})

test('reorders, rotates, duplicates and drops pages while keeping mixed sizes', async () => {
  const src = await fixture()
  const out = await lib.buildPdf([src], plan([item(0, 2), item(0, 0, 90), item(0, 0), item(0, 1, 270)]))
  const doc = await PDFDocument.load(out)
  assert.equal(doc.getPageCount(), 4)
  assert.deepEqual(doc.getPages().map((p) => [p.getWidth(), p.getHeight(), p.getRotation().angle]), [
    [300, 500, 90], [612, 792, 90], [612, 792, 0], [842, 595, 270],
  ])
  const t = await texts(out)
  assert.deepEqual(t.map((p) => p.items.map((i) => i.str).join()), ['Page 3', 'Page 1', 'Page 1', 'Page 2'])
})

test('merges and interleaves pages from several files', async () => {
  const a = await fixture()
  const b = await blank([400, 400])
  const order = P.interleave([item(0, 0), item(0, 1), item(0, 2)], [item(1, 0)])
  const out = await lib.buildPdf([a, b], plan(order))
  const doc = await PDFDocument.load(out)
  assert.deepEqual(doc.getPages().map((p) => p.getWidth()), [612, 400, 842, 300])
})

test('starts from the first used file when the first file is left out', async () => {
  const a = await fixture()
  const b = await blank([400, 400])
  const out = await lib.buildPdf([a, b], plan([item(1, 0)]))
  const doc = await PDFDocument.load(out)
  assert.deepEqual(doc.getPages().map((p) => p.getWidth()), [400])
})

test('splits into separate documents', async () => {
  const src = await fixture()
  const items = [item(0, 0), item(0, 1), item(0, 2)]
  const parts = await lib.buildMany([src], plan(items), [[0], [1, 2]])
  assert.equal(parts.length, 2)
  assert.deepEqual(await Promise.all(parts.map(async (b) => (await PDFDocument.load(b)).getPageCount())), [1, 2])
})

test('places overlays and stamps upright in the view on rotated pages', async () => {
  const src = await fixture()
  const pages = [item(0, 0), item(0, 2), item(0, 1, 90)]
  const stamp = {
    id: 's', kind: 'page-number', text: 'Page {n} of {total}', position: 'bottom-right', size: 10,
    color: { r: 0, g: 0, b: 0 }, opacity: 1, angle: 0, pages: '', start: 1, margin: 24,
  }
  const overlays = {
    // Page item 3 is shown at 90 + 0; place text near its view top-left.
    [pages[2].id]: [{ id: 'o', kind: 'text', viewRotation: 90, x: 50, y: 40, text: 'NOTE', size: 14, color: { r: 1, g: 0, b: 0 }, opacity: 1 }],
    [pages[1].id]: [
      { id: 'h', kind: 'highlight', viewRotation: 90, x: 20, y: 20, width: 100, height: 20, fill: true, color: { r: 1, g: 1, b: 0 }, opacity: 0.4 },
      { id: 'n', kind: 'note', viewRotation: 90, x: 30, y: 30, text: 'Check this', color: { r: 1, g: 0.8, b: 0 }, opacity: 1 },
      { id: 'i', kind: 'ink', viewRotation: 90, points: [[10, 10], [60, 80], [90, 20]], thickness: 2, color: { r: 0, g: 0, b: 1 }, opacity: 1 },
    ],
  }
  const out = await lib.buildPdf([src], plan(pages, { overlays, stamps: [stamp] }))
  const t = await texts(out)

  const note = t[2].items.find((i) => i.str === 'NOTE')
  assert.ok(note, 'overlay text is extractable')
  assert.equal(t[2].rotate, 90)
  assert.ok(Math.abs(note.x - 50) < 2 && Math.abs(note.y - (40 + 14 * 0.78)) < 2, `overlay at ${note.x},${note.y}`)
  assert.equal(note.angle, 0, 'overlay text is upright on screen')

  t.forEach((p, i) => {
    const s = p.items.find((it) => it.str.startsWith('Page ') && it.str.includes('of'))
    assert.equal(s.str, `Page ${i + 1} of 3`)
    assert.equal(s.angle, 0, `stamp upright on page ${i + 1}`)
    assert.ok(s.x > p.width * 0.6 && s.y > p.height * 0.9, `stamp bottom-right on page ${i + 1}: ${s.x},${s.y} in ${p.width}x${p.height}`)
  })

  const doc = await PDFDocument.load(out)
  const annots = doc.getPage(1).node.Annots()
  assert.equal(annots.size(), 1, 'note is a real annotation')
})

test('fills AcroForm fields and can flatten them', async () => {
  const src = await fixture({ form: true })
  const fields = await lib.readFormFields(src)
  assert.deepEqual(fields.map((f) => [f.name, f.type]), [['name', 'text'], ['agree', 'checkbox'], ['pick', 'dropdown']])
  const values = { name: 'Ada Lovelace', agree: true, pick: 'Blue' }
  const filled = await lib.buildPdf([src], plan([item(0, 0)], { formValues: values }))
  const again = await lib.readFormFields(filled)
  assert.deepEqual(again.map((f) => f.value), ['Ada Lovelace', true, 'Blue'])

  const flat = await lib.buildPdf([src], plan([item(0, 0)], { formValues: values, flattenForms: true }))
  assert.equal((await lib.readFormFields(flat)).length, 0)
  assert.ok((await texts(flat))[0].items.some((i) => i.str === 'Ada Lovelace'), 'filled value is page content after flattening')
})

test('flattens annotation appearances into page content', async () => {
  const src = await fixture({ form: true })
  const filled = await lib.buildPdf([src], plan([item(0, 0)], { formValues: { name: 'Grace' } }))
  assert.ok(await lib.countAnnotations(filled) === 0)
  const flat = await lib.buildPdf([filled], plan([item(0, 0)], { flattenAnnotations: true }))
  const doc = await PDFDocument.load(flat)
  assert.equal(doc.getPage(0).node.Annots(), undefined)
  assert.ok((await texts(flat))[0].items.some((i) => i.str === 'Grace'))
})

test('embeds an imported signature image with its size', async () => {
  const src = await fixture()
  // 1x1 opaque PNG.
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'))
  assert.equal(lib.imageType(png), 'png')
  const pages = [item(0, 0)]
  const out = await lib.buildPdf([src], plan(pages, {
    images: { sig: { bytes: png, type: 'png' } },
    overlays: { [pages[0].id]: [{ id: 'x', kind: 'image', viewRotation: 0, x: 100, y: 100, width: 150, height: 50, image: 'sig', color: { r: 0, g: 0, b: 0 }, opacity: 1 }] },
  }))
  const doc = await open(out)
  const ops = await (await doc.getPage(1)).getOperatorList()
  const i = ops.fnArray.indexOf(pdfjs.OPS.paintImageXObject)
  assert.ok(i >= 0, 'image drawn')
  // Track the current transform up to the paint; it maps the unit square onto the image box.
  let m = [1, 0, 0, 1, 0, 0]
  const stack = []
  for (let k = 0; k < i; k++) {
    if (ops.fnArray[k] === pdfjs.OPS.save) stack.push(m)
    if (ops.fnArray[k] === pdfjs.OPS.restore) m = stack.pop()
    if (ops.fnArray[k] !== pdfjs.OPS.transform) continue
    const [a, b, c, d, e, f] = ops.argsArray[k]
    m = [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]]
  }
  assert.deepEqual(m.map((v) => Math.round(v) + 0), [150, 0, 0, 50, 100, 792 - 150])
})

test('rejects unreadable input with a helpful message', async () => {
  await assert.rejects(lib.buildPdf([new TextEncoder().encode('not a pdf')], plan([item(0, 0)])), /could not be read/)
})
