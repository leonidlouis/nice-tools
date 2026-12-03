// Run with node --test scripts/pdf-layout.test.mjs.
// pdf-lib builds the fixtures and does the layout; PDF.js reopens every output independently.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const workspace = mkdtempSync(join(tmpdir(), 'nice-tools-pdf-layout-'))
after(() => rmSync(workspace, { recursive: true, force: true }))
const outfile = join(workspace, 'layout.mjs')
await build({
  stdin: {
    contents: `
      export * from './src/lib/pdf/layout-tools.ts'
      export * from './src/lib/pdf/imposition.ts'
      export * from './src/lib/pdf/preflight.ts'
      export { PDFDocument, PDFName, PDFString, StandardFonts, degrees } from 'pdf-lib'
    `,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile,
  external: ['pdfjs-dist'],
  logLevel: 'error',
})
const lib = await import(pathToFileURL(outfile).href)
const { PDFDocument, PDFName, PDFString, StandardFonts, degrees } = lib
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
const standardFontDataUrl = join(process.cwd(), 'node_modules/pdfjs-dist/standard_fonts/')
const open = (bytes) => pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, standardFontDataUrl }).promise

const A4 = [595.28, 841.89]

/**
 * Page 1: A4 portrait with Helvetica text and a link. Page 2: US Letter shown landscape via
 * /Rotate 90, text near the shown top. Page 3: 400×300 with a smaller crop box.
 * Title/author metadata and one attachment.
 */
async function fixture() {
  const doc = await PDFDocument.create()
  doc.setTitle('Layout fixture')
  doc.setAuthor('Tools test')
  doc.setCreator('pdf-layout.test')
  const helvetica = await doc.embedFont(StandardFonts.Helvetica)
  const courier = await doc.embedFont(StandardFonts.Courier)
  const one = doc.addPage(A4)
  one.drawText('Alpha page one', { x: 72, y: 760, size: 18, font: helvetica })
  one.drawRectangle({ x: 72, y: 600, width: 200, height: 100, borderColor: undefined })
  const two = doc.addPage([612, 792])
  // Shown clockwise 90°: user-space left edge becomes the shown top.
  two.drawText('Bravo rotated', { x: 40, y: 400, size: 14, font: courier, rotate: degrees(-90) })
  two.setRotation(degrees(90))
  const three = doc.addPage([400, 300])
  three.drawText('Charlie cropped', { x: 60, y: 140, size: 12, font: helvetica })
  three.setCropBox(50, 50, 300, 200)
  await doc.attach(new TextEncoder().encode('hello attachment'), 'notes.txt', { mimeType: 'text/plain', description: 'Test notes' })
  return doc.save()
}

const source = await fixture()

test('print preflight reads PDF boxes, rotation and referenced font programs', async () => {
  const doc = await PDFDocument.create()
  const first = doc.addPage([220, 320])
  first.setTrimBox(10, 10, 200, 300)
  first.setBleedBox(5, 7, 210, 306)
  first.setRotation(degrees(90))
  first.drawText('Unembedded font', { font: await doc.embedFont(StandardFonts.Helvetica) })
  const second = doc.addPage([400, 300])
  second.setCropBox(-10, 0, 415, 300)
  const facts = await lib.readPrintFacts(new File([await doc.save()], 'draft.pdf'))
  assert.ok(Math.abs(facts.pages[0].trimWidthMm - 300 / 72 * 25.4) < 0.001)
  assert.ok(Math.abs(facts.pages[0].bleedMm.top - 5 / 72 * 25.4) < 0.001, 'shown top is the original left')
  assert.ok(Math.abs(facts.pages[0].bleedMm.right - 3 / 72 * 25.4) < 0.001)
  assert.deepEqual(facts.fonts.map(({ name, embedded, pages }) => ({ name, embedded, pages })), [
    { name: 'Helvetica', embedded: false, pages: [1] },
  ])
  const result = lib.checkPrintFacts(facts, { requiredBleedMm: 3, requireOutputIntent: true })
  const byCode = Object.fromEntries(result.map(finding => [finding.code, finding]))
  assert.deepEqual(byCode['insufficient-bleed'].pages, [1])
  assert.deepEqual(byCode['missing-bleed-box'].pages, [2])
  assert.deepEqual(byCode['page-box-geometry'].pages, [2])
  assert.deepEqual(byCode['mixed-trim-sizes'].pages, [2])
  assert.equal(byCode['missing-output-intent'].severity, 'error')
})

test('preflight accepts balanced bleed and reads a declared embedded output profile', async () => {
  const doc = await PDFDocument.create()
  const page = doc.addPage([220, 320])
  page.setTrimBox(10, 10, 200, 300)
  page.setBleedBox(0, 0, 220, 320)
  const profile = doc.context.register(doc.context.flateStream(Uint8Array.of(1, 2, 3), { N: 3 }))
  const intent = doc.context.obj({ S: PDFName.of('GTS_PDFX'), OutputConditionIdentifier: PDFString.of('Test press'), DestOutputProfile: profile })
  doc.catalog.set(PDFName.of('OutputIntents'), doc.context.obj([intent]))
  const facts = await lib.readPrintFacts(new File([await doc.save()], 'press.pdf'))
  assert.deepEqual(facts.outputIntents, [{ subtype: 'GTS_PDFX', name: 'Test press', embeddedProfile: true }])
  assert.deepEqual(lib.checkPrintFacts(facts, { requiredBleedMm: 3, requireOutputIntent: true }), [])
})

test('booklet pads to four and places the front and back pages in fold order', () => {
  const options = { kind: 'booklet', paper: 'letter', marginMm: 10, gapMm: 5 }
  const plan = lib.planImposition(5, options)
  assert.deepEqual(plan.sides, [[null, 1], [2, null], [null, 3], [4, 5]])
  assert.deepEqual([plan.width, plan.height, plan.columns, plan.rows], [792, 612, 2, 1])
  assert.throws(() => lib.planImposition(5, { ...options, gapMm: 400 }), /Reduce the margins/)
})

test('N-up preserves vector text, crop, rotation and row-major sheet order', async () => {
  const options = { kind: 'n-up', grid: '2', orientation: 'landscape', paper: 'letter', marginMm: 10, gapMm: 5 }
  const { bytes, plan } = await lib.imposePages(source, options)
  assert.deepEqual(plan.sides, [[1, 2], [3, null]])
  const pdf = await open(bytes)
  try {
    assert.deepEqual(await sizes(pdf), [[792, 612], [792, 612]])
    const first = await textTop(pdf, 1, 'Alpha page one')
    const rotated = await textTop(pdf, 1, 'Bravo rotated')
    const cropped = await textTop(pdf, 2, 'Charlie cropped')
    assert.ok(first[0] < 396 && rotated[0] > 396 && cropped[0] < 396)
    const page = await pdf.getPage(1)
    const { items } = await page.getTextContent()
    const bravo = items.find(item => item.str.includes('Bravo'))
    assert.ok(Math.abs(bravo.transform[1]) < 0.001, 'rotated text reads horizontally')
    assert.equal((await page.getAnnotations()).length, 0)
    assert.ok(!await pdf.getAttachments())
  } finally {
    await pdf.loadingTask.destroy()
  }
})

test('booklet exports blank faces even when the source has a genuinely empty page', async () => {
  const doc = await PDFDocument.create()
  doc.addPage([612, 792])
  const { bytes } = await lib.imposePages(await doc.save(), { kind: 'booklet', paper: 'a4', marginMm: 5, gapMm: 0 })
  const pdf = await open(bytes)
  try {
    assert.equal(pdf.numPages, 2)
    for (const number of [1, 2]) {
      const page = await pdf.getPage(number)
      assert.deepEqual((await page.getTextContent()).items, [])
    }
  } finally {
    await pdf.loadingTask.destroy()
  }
})

async function sizes(pdf) {
  const out = []
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n)
    const { width, height } = page.getViewport({ scale: 1 })
    out.push([Math.round(width * 100) / 100, Math.round(height * 100) / 100])
  }
  return out
}

async function textTop(pdf, number, needle) {
  const page = await pdf.getPage(number)
  const viewport = page.getViewport({ scale: 1 })
  const { items } = await page.getTextContent()
  const item = items.find((i) => i.str?.includes(needle))
  assert.ok(item, `"${needle}" on page ${number}`)
  return viewport.convertToViewportPoint(item.transform[4], item.transform[5])
}

async function imageOps(pdf, number) {
  const page = await pdf.getPage(number)
  const { fnArray } = await page.getOperatorList()
  return fnArray.filter((fn) => fn === pdfjs.OPS.paintImageXObject).length
}

test('inspector reports version, pages, paper names, metadata, fonts, attachments and sizes', async () => {
  const pdf = await open(source)
  const report = await lib.inspectPdf(source, pdf)
  assert.equal(report.headerVersion, '1.7')
  assert.equal(report.version, '1.7')
  assert.equal(report.pageCount, 3)
  assert.equal(report.fileSize, source.byteLength)
  assert.deepEqual(report.pages.map((p) => [Math.round(p.width), Math.round(p.height), p.rotation, p.paper]), [
    [595, 842, 0, 'A4 portrait'],
    [792, 612, 90, 'US Letter landscape'],
    [300, 200, 0, null],
  ])
  const meta = Object.fromEntries(report.metadata.map((m) => [m.key, m.value]))
  assert.equal(meta.Title, 'Layout fixture')
  assert.equal(meta.Author, 'Tools test')
  assert.match(meta.CreationDate, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/)
  assert.deepEqual(report.attachments, [{ name: 'notes.txt', size: 16, description: 'Test notes' }])
  assert.deepEqual(report.fonts.map((f) => [f.name, f.type, f.embedded, f.pages]), [
    ['Courier', 'Type1', false, [2]],
    ['Helvetica', 'Type1', false, [1, 3]],
  ])
  assert.equal(report.encrypted, false)
  assert.equal(report.incrementalUpdates, 0)
  const total = report.size.reduce((sum, s) => sum + s.bytes, 0)
  assert.equal(total, source.byteLength, 'size categories add up to the file')
  assert.ok(report.size.some((s) => s.category === 'page-content'))
  assert.ok(report.size.some((s) => s.category === 'attachments' && s.bytes > 0))
  assert.deepEqual(lib.sizeGroups(report.pages).map((g) => g.pages), [[1], [2], [3]])
  await pdf.loadingTask.destroy()
})

test('version reads the catalog override and counts incremental updates', async () => {
  const doc = await PDFDocument.load(source)
  const { PDFName } = await import('pdf-lib')
  doc.catalog.set(PDFName.of('Version'), PDFName.of('2.0'))
  const bytes = await doc.save()
  const appended = new Uint8Array([...bytes, ...new TextEncoder().encode('\n%%EOF\n')])
  const pdf = await open(appended)
  const report = await lib.inspectPdf(appended, pdf)
  assert.equal(report.headerVersion, '1.7')
  assert.equal(report.catalogVersion, '2.0')
  assert.equal(report.version, '2.0')
  assert.equal(report.incrementalUpdates, 1)
  assert.equal(lib.formatPdfDate("D:20240131120000+01'00'"), '2024-01-31 12:00:00 +01:00')
  await pdf.loadingTask.destroy()
})

test('plans keep the content inside the paper, margins and crop', () => {
  const m = { top: 10, right: 20, bottom: 30, left: 40 }
  const crop = lib.planPage({ width: 600, height: 800 }, { kind: 'crop', margins: m })
  assert.deepEqual([crop.width, crop.height, crop.clip], [540, 760, { x: 40, y: 10, width: 540, height: 760 }])
  const grow = lib.planPage({ width: 600, height: 800 }, { kind: 'margins', margins: m, keepSize: false })
  assert.deepEqual([grow.width, grow.height, grow.content], [660, 840, { x: 40, y: 10, width: 600, height: 800 }])
  const keep = lib.planPage({ width: 600, height: 800 }, { kind: 'margins', margins: m, keepSize: true })
  assert.deepEqual([keep.width, keep.height], [600, 800])
  assert.ok(keep.scale < 1 && keep.content.x >= 40 && keep.content.x + keep.content.width <= 580 + 1e-9)
  assert.ok(keep.content.y >= 10 && keep.content.y + keep.content.height <= 770 + 1e-9)
  const landscape = lib.planPage({ width: 800, height: 600 }, { kind: 'resize', width: A4[0], height: A4[1], matchOrientation: true })
  assert.deepEqual([landscape.width, landscape.height], [A4[1], A4[0]])
  const portrait = lib.planPage({ width: 800, height: 600 }, { kind: 'resize', width: A4[0], height: A4[1], matchOrientation: false })
  assert.equal(portrait.width, A4[0])
  assert.ok(Math.abs(portrait.content.width - A4[0]) < 1e-9, 'fits the width')
  assert.throws(() => lib.planPage({ width: 100, height: 100 }, { kind: 'crop', margins: { top: 50, right: 0, bottom: 40, left: 0 } }), /crop leaves/)
  assert.throws(() => lib.planPage({ width: 100, height: 100 }, { kind: 'crop', margins: { ...m, top: -1 } }), /zero or more/)
})

test('crop follows the shown orientation and keeps the page content', async () => {
  const options = { kind: 'crop', margins: { top: 20, right: 0, bottom: 0, left: 50 } }
  const result = await lib.layoutPdf(source, options, '2-3')
  const [before, out] = [await open(source), await open(result.bytes)]
  await lib.verifyLayout(before, out, result)
  assert.deepEqual(await sizes(out), [[595.28, 841.89], [742, 592], [250, 180]])
  // Text near the shown top moved up by the top crop and left by the left crop on the rotated page.
  const [bx, by] = await textTop(before, 2, 'Bravo')
  const [ax, ay] = await textTop(out, 2, 'Bravo')
  assert.ok(Math.abs(ay - (by - 20)) < 0.01 && Math.abs(ax - (bx - 50)) < 0.01, JSON.stringify({ bx, by, ax, ay }))
  assert.equal((await (await out.getPage(2)).getViewport({ scale: 1 })).rotation, 90)
  assert.equal(result.droppedAnnotations, 0)
  await Promise.all([before.loadingTask.destroy(), out.loadingTask.destroy()])
})

test('resize fits every page to A4 as vectors, matching orientation', async () => {
  const options = { kind: 'resize', width: A4[0], height: A4[1], matchOrientation: true }
  const result = await lib.layoutPdf(source, options, '')
  const [before, out] = [await open(source), await open(result.bytes)]
  await lib.verifyLayout(before, out, result)
  assert.deepEqual(await sizes(out), [[595.28, 841.89], [841.89, 595.28], [841.89, 595.28]])
  for (let n = 1; n <= 3; n++) assert.equal(await imageOps(out, n), 0, `page ${n} has no raster images`)
  assert.deepEqual(result.rasterized, [])
  // The rotated page keeps /Rotate 90 and its text stays near the shown top, scaled.
  assert.equal((await out.getPage(2)).rotate, 90)
  const [, top] = await textTop(out, 2, 'Bravo')
  const [, sourceTop] = await textTop(before, 2, 'Bravo')
  const plan = result.plans.get(1)
  assert.ok(Math.abs(top - (plan.content.y + sourceTop * plan.scale)) < 0.5, JSON.stringify({ top, sourceTop, plan }))
  // Metadata survives.
  const { info } = await out.getMetadata()
  assert.equal(info.Title, 'Layout fixture')
  await Promise.all([before.loadingTask.destroy(), out.loadingTask.destroy()])
})

test('margins grow or shrink the selected pages only', async () => {
  const margins = { top: 36, right: 36, bottom: 36, left: 36 }
  const grow = await lib.layoutPdf(source, { kind: 'margins', margins, keepSize: false }, '1')
  const keep = await lib.layoutPdf(source, { kind: 'margins', margins, keepSize: true }, '1,3')
  const before = await open(source)
  const [g, k] = [await open(grow.bytes), await open(keep.bytes)]
  await lib.verifyLayout(before, g, grow)
  await lib.verifyLayout(before, k, keep)
  assert.deepEqual(await sizes(g), [[667.28, 913.89], [792, 612], [300, 200]])
  assert.deepEqual(await sizes(k), [[595.28, 841.89], [792, 612], [300, 200]])
  const [x] = await textTop(k, 1, 'Alpha')
  assert.ok(x > 72, 'content moved inwards')
  await Promise.all([before.loadingTask.destroy(), g.loadingTask.destroy(), k.loadingTask.destroy()])
})

test('verification catches a page at the wrong size', async () => {
  const result = await lib.layoutPdf(source, { kind: 'resize', width: 612, height: 792, matchOrientation: false }, '1')
  const [before, out] = [await open(source), await open(result.bytes)]
  const wrong = new Map(result.plans)
  wrong.set(0, { ...wrong.get(0), width: 500 })
  await assert.rejects(lib.verifyLayout(before, out, { plans: wrong, redrawn: [] }), /Page 1 exported at 612.0 × 792.0 pt instead of 500.0/)
  await assert.rejects(lib.layoutPdf(source, { kind: 'crop', margins: { top: 0, right: 0, bottom: 0, left: 0 } }, '9'), /outside 1–3/)
  await Promise.all([before.loadingTask.destroy(), out.loadingTask.destroy()])
})

test('margins preserve the text of a page with content crossing the page edge', async () => {
  const doc = await PDFDocument.create()
  doc.addPage([200, 300]).drawText('Verified PDF layout', { x: 0, y: 30, size: 24 })
  const source = await doc.save()
  const margins = { top: 15, right: 15, bottom: 15, left: 11.125 }
  const result = await lib.layoutPdf(source, { kind: 'margins', margins, keepSize: false }, '')
  const [before, output] = [await open(source), await open(result.bytes)]
  try {
    const page = await output.getPage(1)
    const { items } = await page.getTextContent()
    assert.match(items.map(item => item.str ?? '').join(''), /Verified PDF layout/)
    assert.equal(await imageOps(output, 1), 0)
    await lib.verifyLayout(before, output, result)
  } finally {
    await Promise.all([before.loadingTask.destroy(), output.loadingTask.destroy()])
  }
})

test('a page whose content pdf-lib cannot decode falls back to the rasterizer', async () => {
  const { PDFName } = await import('pdf-lib')
  const doc = await PDFDocument.load(source)
  // Mark page 1's content with a filter pdf-lib does not decode.
  const [ref] = doc.getPage(0).node.Contents().asArray()
  const stream = doc.context.lookup(ref)
  stream.dict.set(PDFName.of('Filter'), PDFName.of('JBIG2Decode'))
  const damaged = await doc.save()
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'))
  const calls = []
  const result = await lib.layoutPdf(damaged, { kind: 'resize', width: A4[0], height: A4[1], matchOrientation: true }, '1', async (index, clip, scale) => {
    calls.push([index, clip, scale])
    return png
  })
  assert.deepEqual(result.rasterized, [0])
  assert.equal(calls.length, 1)
  const out = await open(result.bytes)
  assert.equal(await imageOps(out, 1), 1)
  await assert.rejects(lib.layoutPdf(damaged, { kind: 'resize', width: A4[0], height: A4[1], matchOrientation: true }, '1'))
  await out.loadingTask.destroy()
})
