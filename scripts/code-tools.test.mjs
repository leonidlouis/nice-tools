import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { build } from 'esbuild'
import QRCode from 'qrcode'
const folder = mkdtempSync(join(tmpdir(), 'nice-tools-code-tools-'))
const outfile = join(folder, 'entry.cjs')
after(() => rmSync(folder, { recursive: true, force: true }))
await build({ entryPoints: ['src/lib/code-tools.ts'], bundle: true, outfile, format: 'cjs', platform: 'node' })
const { decodeQrPixels, normalizeBarcode, vcardPayload, wifiPayload } = createRequire(import.meta.url)(outfile)

test('escapes Wi-Fi field separators, preserves the passphrase and omits it for open networks', () => {
  assert.equal(wifiPayload({ ssid: 'a;b', password: ' p:"q"\\ ', security: 'WPA', hidden: true }),
    'WIFI:T:WPA;S:a\\;b;P: p\\:\\"q\\"\\\\ ;H:true;;')
  assert.equal(wifiPayload({ ssid: 'Guest', password: 'ignored', security: 'nopass', hidden: false }), 'WIFI:T:nopass;S:Guest;;')
  assert.equal(wifiPayload({ ssid: 'CAFE', password: 'ab'.repeat(32), security: 'WPA', hidden: false }),
    `WIFI:T:WPA;S:"CAFE";P:${'ab'.repeat(32)};;`)
  assert.throws(() => wifiPayload({ ssid: '', password: '', security: 'nopass', hidden: false }), /network name/i)
})

test('emits a vCard with escaped names and folded UTF-8 contact fields', () => {
  const company = '🌻'.repeat(22)
  const payload = vcardPayload({ firstName: 'Jó,L', lastName: 'Smith;Jr.', company, title: 'Lead\nDesigner', phone: '+1 555 123 4567' })
  const lines = payload.split('\r\n')
  assert.ok(lines.every(line => Buffer.byteLength(line, 'utf8') <= 75))
  assert.equal(payload.replace(/\r\n /g, ''), [
    'BEGIN:VCARD', 'VERSION:3.0', 'N:Smith\\;Jr.;Jó\\,L;;;', 'FN:Jó\\,L Smith\\;Jr.',
    `ORG:${company}`, 'TITLE:Lead\\nDesigner', 'TEL:+1 555 123 4567', 'END:VCARD', '',
  ].join('\r\n'))
})

test('appends known GTIN check digits and rejects incorrect full values', () => {
  for (const [format, body, full] of [
    ['EAN13', '400638133393', '4006381333931'],
    ['EAN8', '9638507', '96385074'],
    ['UPC', '03600029145', '036000291452'],
  ]) {
    assert.deepEqual(normalizeBarcode(format, body), { value: full, checkDigit: full.at(-1) })
    assert.deepEqual(normalizeBarcode(format, full), { value: full, checkDigit: full.at(-1) })
    assert.throws(() => normalizeBarcode(format, full.slice(0, -1) + '9'), /check digit/i)
    assert.throws(() => normalizeBarcode(format, '12x'), /digits/i)
  }
})

test('validates Code 128, Code 39, and ITF using their own alphabets', () => {
  assert.deepEqual(normalizeBarcode('CODE128', 'Mixed-123'), { value: 'Mixed-123', checkDigit: null })
  assert.throws(() => normalizeBarcode('CODE128', '🌻'), /printable ASCII/i)
  assert.deepEqual(normalizeBarcode('ITF', '001122'), { value: '001122', checkDigit: null })
  assert.deepEqual(normalizeBarcode('CODE39', 'abc-123'), { value: 'ABC-123', checkDigit: null })
  assert.throws(() => normalizeBarcode('CODE39', 'straße'), /Code 39/i)
  assert.throws(() => normalizeBarcode('ITF', '123'), /even number/i)
})

test('independently decodes QR pixels into inert text', async () => {
  const payload = 'https://example.invalid/🔐?a=b&next=1'
  const code = QRCode.create(payload)
  const scale = 6
  const width = (code.modules.size + 8) * scale
  const data = new Uint8ClampedArray(width * width * 4).fill(255)
  for (let row = 0; row < code.modules.size; row++) {
    for (let col = 0; col < code.modules.size; col++) {
      if (!code.modules.get(row, col)) continue
      for (let y = (row + 4) * scale; y < (row + 5) * scale; y++) {
        for (let x = (col + 4) * scale; x < (col + 5) * scale; x++) {
          data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3)
        }
      }
    }
  }
  assert.equal(await decodeQrPixels({ data, width, height: width }), payload)
  assert.equal(await decodeQrPixels({ data: data.fill(255), width, height: width }), null)
})
