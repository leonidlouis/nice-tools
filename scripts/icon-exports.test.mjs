import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const folder = mkdtempSync(join(tmpdir(), 'nice-tools-icon-exports-'))
after(() => rmSync(folder, { recursive: true, force: true }))
const outfile = join(folder, 'entry.mjs')
await build({
  stdin: {
    contents: `export * from './src/lib/icon-exports.ts'`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'error',
  alias: { '@': './src' },
})
const I = await import(pathToFileURL(outfile).href)

const fakePng = (n, w = n) => {
  const b = new Uint8Array(24 + n)
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  new DataView(b.buffer).setUint32(16, w)
  new DataView(b.buffer).setUint32(20, w)
  return b
}

test('ICO files carry the signature, sorted sizes, 256 as zero and in-bounds image pages', () => {
  const bytes = I.encodeIco([256, 16, 48].map((s) => ({ width: s, height: s, png: fakePng(s) })))
  const view = new DataView(bytes.buffer)
  assert.deepEqual([view.getUint16(0, true), view.getUint16(2, true), view.getUint16(4, true)], [0, 1, 3])
  assert.equal(bytes[6 + 32], 0)
  const entries = I.parseIco(bytes)
  assert.deepEqual(entries.map((e) => [e.width, e.height, e.bitCount, e.png]), [[16, 16, 32, true], [48, 48, 32, true], [256, 256, 32, true]])
  assert.equal(entries[0].offset, 6 + 16 * 3)
  for (const e of entries) {
    assert.deepEqual(I.pngSize(bytes.subarray(e.offset, e.offset + e.size)), { width: e.width, height: e.height })
  }
  assert.equal(entries.at(-1).offset + entries.at(-1).size, bytes.length)
  assert.throws(() => I.encodeIco([{ width: 300, height: 300, png: fakePng(1) }]), /256/)
  assert.throws(() => I.encodeIco([{ width: 16, height: 16, png: fakePng(1) }, { width: 16, height: 16, png: fakePng(2) }]), /Duplicate/)
  assert.throws(() => I.parseIco(bytes.slice(0, 40)), /outside|incomplete/)
  assert.throws(() => I.parseIco(new Uint8Array([0, 0, 2, 0, 1, 0])), /signature/)
})

test('favicon metadata, Xcode contents and app icon plans name exact sizes', () => {
  const manifest = JSON.parse(I.webManifest({ name: 'Nice', themeColor: '#123456', backgroundColor: '#ffffff' }))
  assert.deepEqual(manifest.icons.map((i) => i.sizes), ['192x192', '512x512'])
  assert.match(I.faviconHtml('#123456'), /apple-touch-icon[\s\S]*site\.webmanifest[\s\S]*#123456/)
  assert.deepEqual(I.FAVICON_FILES.map((f) => f.size), [16, 32, 48, 180, 192, 512])

  const ios = I.appIconFiles(['ios'])
  const contents = JSON.parse(I.iosContentsJson())
  const names = new Set(ios.map((f) => f.path.split('/').at(-1)))
  for (const img of contents.images) {
    assert.ok(names.has(img.filename), img.filename)
    const file = ios.find((f) => f.path.endsWith(img.filename))
    assert.equal(file.size, Math.round(parseFloat(img.size) * parseInt(img.scale)))
  }
  assert.ok(ios.every((f) => f.opaque) && ios.some((f) => f.size === 1024))
  const android = I.appIconFiles(['android'])
  assert.deepEqual(android.filter((f) => f.path.endsWith('/ic_launcher.png')).map((f) => f.size), [48, 72, 96, 144, 192])
  assert.ok(android.some((f) => f.path === 'android/play-store-512.png' && f.size === 512))
})

test('text icons keep up to three whole graphemes', () => {
  assert.equal(I.iconText('  ab  '), 'ab')
  assert.equal(I.iconText('Nice Tools'), 'Nic')
  assert.equal(I.iconText('é👍🏽x!'), 'é👍🏽x')
})
