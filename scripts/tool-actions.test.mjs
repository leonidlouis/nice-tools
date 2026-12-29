import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { build } from 'esbuild'

const workspace = mkdtempSync(join(tmpdir(), 'nice-tools-actions-'))
const outfile = join(workspace, 'tool-actions.cjs')
after(() => rmSync(workspace, { recursive: true, force: true }))
await build({
  stdin: {
    contents: "export * from './src/lib/tool-actions'; export { loadToolAction } from './src/lib/tool-action-modules'; export { TOOLS } from './src/lib/catalog'",
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile,
})

const { TOOLS, getActionFields, getActionModule, loadToolAction, runToolAction } = createRequire(import.meta.url)(outfile)

const run = (slug, values, files = {}) => runToolAction(slug, { values, files })

test('counts user-visible Unicode characters and handles CRLF lines', async () => {
  assert.equal((await run('character-counter', { input: 'e\u0301👩🏽‍💻中' })).text, '3')
  assert.equal((await run('remove-duplicate-lines', { input: 'one\r\ntwo\r\none' })).text, 'one\r\ntwo')
})

test('formats ordered JSON without silently rounding unsafe integers', async () => {
  const sorted = await run('json-sort-keys', { input: '{"b":1,"a":{"d":2,"c":3}}' })
  assert.equal(sorted.text, '{\n  "a": {\n    "c": 3,\n    "d": 2\n  },\n  "b": 1\n}')
  await assert.rejects(run('json-formatter', { input: '{"id":9007199254740993}' }), /precision/)
})

test('flattens and reconstructs nested JSON with dot-containing keys and arrays', async () => {
  const input = '{"a.b":{"c":1},"items":[true,false]}'
  const flattened = await run('json-flatten', { input })
  const restored = await run('json-unflatten', { input: flattened.text })
  assert.deepEqual(JSON.parse(restored.text), JSON.parse(input))
})

test('infers schema from example records and evaluates a local JSONPath filter', async () => {
  const example = '{"books":[{"title":"First","price":4},{"title":"Second","price":12}]}'
  const schema = await run('json-schema', { input: example })
  assert.equal(JSON.parse(schema.text).properties.books.items.properties.price.type, 'integer')
  const selected = await run('json-path', { input: example, path: '$.books[?(@.price < 10)].title' })
  assert.deepEqual(JSON.parse(selected.text), ['First'])
})

test('reports insertions and removals while preserving unchanged lines in a text diff', async () => {
  const result = await run('text-diff', { input: 'top\nold\nbottom', comparison: 'top\nnew\nbottom' })
  assert.equal(result.text, '  top\n- old\n+ new\n  bottom')
})

test('converted timestamps distinguish milliseconds, seconds, and the selected timezone', async () => {
  const result = await run('timestamp-converter', { input: '946684800000', timezone: 'Asia/Jakarta' })
  assert.match(result.text, /2000-01-01T00:00:00\.000Z/)
  assert.match(result.text, /07:00:00/)
  assert.match(result.text, /946684800 seconds/)
})

test('produces standard checksums and checks a supplied expected digest', async () => {
  const result = await run('file-hash', {
    algorithm: 'SHA-256',
    expected: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  }, { file: new File(['abc'], 'fixture.txt') })
  assert.match(result.text, /^ba7816bf8f01cfea/)
  assert.equal(result.summary, 'Checksum matches.')
})

test('distinguishes a decoded JWT, a verified signature, and time claims', async () => {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const toSign = `${encode({ alg: 'HS256' })}.${encode({ sub: 'fixture', exp: 946684800 })}`
  const signature = createHmac('sha256', 'fixture-key').update(toSign).digest('base64url')
  const token = `${toSign}.${signature}`
  const verified = JSON.parse((await run('jwt-decoder', {
    input: token, algorithm: 'HS256', key: 'fixture-key',
  })).text)
  assert.equal(verified.signature, 'verified')
  assert.equal(verified.expired, true)
  const wrongKey = JSON.parse((await run('jwt-decoder', {
    input: token, algorithm: 'HS256', key: 'wrong-key',
  })).text)
  assert.equal(wrongKey.signature, 'invalid')
  const inspected = JSON.parse((await run('jwt-inspect', { input: token })).text)
  assert.equal(inspected.signature, 'not verified')
})

test('uses WCAG contrast threshold and cryptographic generator output formats', async () => {
  const contrast = await run('contrast-checker', { foreground: '#000', background: '#fff' })
  assert.match(contrast.text, /21\.00:1/)
  const pin = await run('pin-generator', { length: '8' })
  assert.match(pin.text, /^\d{8}$/)
})

test('applies text edits with whitespace, newline, and replacement literals intact', async () => {
  const cases = [
    ['text-cleaner', { input: '  Alpha   Beta \r\n\r\n Foo ' }, 'Alpha Beta\r\nFoo'],
    ['sort-lines', { input: 'item 10\nitem 2\nitem 1' }, 'item 1\nitem 2\nitem 10'],
    ['reverse-lines', { input: 'top\nbottom' }, 'bottom\ntop'],
    ['remove-empty-lines', { input: 'one\n \n\ntwo' }, 'one\ntwo'],
    ['find-replace', { input: 'a.a and aXa', find: 'a.a', replacement: '$&' }, '$& and aXa'],
    ['line-numbers', { input: 'a\nb' }, '1\ta\n2\tb'],
    ['whitespace-visualizer', { input: 'a \t\r\nb' }, 'a·→↵\nb'],
    ['trim-whitespace', { input: '  Hello  world  \n   next\t' }, 'Hello  world\nnext'],
    ['remove-extra-spaces', { input: '  A   B\n\nC' }, ' A B\n\nC'],
    ['smart-quotes', { input: `"It's useful," she said.` }, '“It’s useful,” she said.'],
    ['regex-escape', { input: 'a.(b)?' }, 'a\\.\\(b\\)\\?'],
  ]
  for (const [slug, values, expected] of cases) {
    assert.equal((await run(slug, values)).text, expected, slug)
  }
})

test('extracts text statistics and repeated content from independent examples', async () => {
  const cases = [
    ['word-counter', { input: 'Jalan cepat, lalu pulang.' }, '4'],
    ['reading-time', { input: 'one two three four', speed: '60' }, '0 min 4 sec'],
    ['sentence-counter', { input: 'First. Second?' }, '2'],
    ['paragraph-counter', { input: 'First.\r\n\t\r\nSecond.' }, '2'],
    ['line-counter', { input: 'One\rTwo\r\nThree' }, '3'],
    ['duplicate-word-finder', { input: 'Apple apple lime' }, '2\tapple'],
    ['repeated-phrase-finder', { input: 'One two one two', size: '2' }, '2\tone two'],
  ]
  for (const [slug, values, expected] of cases) {
    assert.equal((await run(slug, values)).text, expected, slug)
  }
  assert.match((await run('text-analyzer', { input: 'Hello there.' })).text, /Words: 2[\s\S]*Sentences: 1/)
  const shuffled = await run('shuffle-lines', { input: 'a\nb\nc' })
  assert.deepEqual(shuffled.text.split('\n').sort(), ['a', 'b', 'c'])
})

test('converts JSON between syntax, literal, diff and TypeScript views', async () => {
  assert.equal((await run('json-studio', { input: ' { "test" : true } ', operation: 'Minify' })).text, '{"test":true}')
  assert.equal((await run('json-minifier', { input: '{\n "x": null\n}' })).text, '{"x":null}')
  assert.equal((await run('json-viewer', { input: '["a", "b"]' })).summary, '2 items')
  assert.equal((await run('json-validator', { input: 'null' })).text, 'Valid JSON.')
  await assert.rejects(run('json-validator', { input: '{"bad":}' }), SyntaxError)
  assert.match((await run('json-diff', { input: '{"x":1}', comparison: '{"x":2}' })).text, /-\s+"x": 1\n\+\s+"x": 2/)
  const escaped = await run('json-escape', { input: 'Line "one"\nLine two' })
  assert.equal(escaped.text, '"Line \\"one\\"\\nLine two"')
  assert.equal((await run('json-unescape', { input: escaped.text })).text, 'Line "one"\nLine two')
  assert.equal((await run('json-to-typescript', { input: '{"okay":true,"counts":[1,2]}' })).text,
    'export type Root = {\n  "okay": boolean\n  "counts": Array<number>\n}\n')
})

test('keeps a flattened JSON key named __proto__ as JSON data', async () => {
  const value = await run('json-unflatten', { input: '{"__proto__.fixture":true}' })
  assert.equal(value.text, '{\n  "__proto__": {\n    "fixture": true\n  }\n}')
  assert.equal(Object.prototype.fixture, undefined)
})

test('renders generated formats, verifies HMAC and converts CSS colors', async () => {
  const { text: passphrase } = await run('passphrase-generator', { length: '4', separator: '-' })
  assert.match(passphrase, /^[a-z]+(?:-[a-z]+){3}$/)
  assert.match((await run('nanoid-generator', { length: '9', count: '2' })).text, /^[\w-]{9}\n[\w-]{9}$/)
  assert.match((await run('random-string', { alphabet: 'ab', length: '10' })).text, /^[ab]{10}$/)
  assert.match((await run('random-hex', { length: '8' })).text, /^[0-9a-f]{16}$/)
  assert.match((await run('random-base64', { length: '6', format: 'Base64URL' })).text, /^[\w-]{8}$/)
  assert.match((await run('secret-generator', { format: 'Hex' })).text, /^[0-9a-f]{64}$/)
  assert.match((await run('unix-timestamp', { input: '0', timezone: 'UTC' })).text, /1970-01-01T00:00:00\.000Z/)
  const digest = await run('hash-generator', { algorithm: 'SHA-256', input: 'The quick brown fox jumps over the lazy dog', key: 'key' })
  assert.equal(digest.text, 'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8')
  const colors = await run('color-tools', { input: 'hsv(0 100% 100%)' })
  assert.match(colors.text, /HEX: #ff0000/)
  assert.match(colors.text, /OKLCH: oklch\(/)
})

test('an early epoch date can round-trip with the converter’s milliseconds label', async () => {
  const start = await run('timestamp-converter', { input: '1970-01-02T00:00:00Z', timezone: 'UTC' })
  const labeled = start.text.split('\n').find(line => line.endsWith(' milliseconds'))
  assert.equal(labeled, '86400000 milliseconds')
  const converted = await run('timestamp-converter', { input: labeled, timezone: 'UTC' })
  assert.match(converted.text, /^1970-01-02T00:00:00\.000Z/)
})

test('every catalog action tool loads lazily from its own module with the same fields and output', async () => {
  const slugs = TOOLS.filter(tool => tool.engine === 'action').map(tool => tool.slug)
  assert.ok(slugs.length > 250)
  for (const slug of slugs) {
    const moduleName = getActionModule(slug)
    assert.ok(moduleName, `${slug} has no action module`)
    const action = await loadToolAction(moduleName, slug)
    assert.equal(action.fields, getActionFields(slug), slug)
  }
  const input = { values: { input: 'e\u0301👩🏽‍💻中' }, files: {} }
  const action = await loadToolAction(getActionModule('character-counter'), 'character-counter')
  assert.deepEqual(await action.run(input), await runToolAction('character-counter', input))
  await assert.rejects(loadToolAction('text', 'json-formatter'), /unavailable/)
})
