import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const workspace = mkdtempSync(join(tmpdir(), 'nice-tools-extra-data-'))
after(() => rmSync(workspace, { recursive: true, force: true }))
const outfile = join(workspace, 'extra-data-actions.cjs')
await build({
  entryPoints: ['src/lib/extra-data-actions.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile,
})
const { extraDataActions } = await import(pathToFileURL(outfile).href)
const run = async (slug, input, values = {}, files = {}) => extraDataActions[slug].run({ values: { input, ...values }, files })

test('turns a JSON array into one compact record per line and back', async () => {
  const array = '[{"id":1,"name":"Olives","tags":["green","salty"]},{"id":2,"name":"Lemons\\nfresh"},"note"]'
  const jsonl = await run('json-to-jsonl', array)
  assert.equal(jsonl.extension, 'jsonl')
  assert.equal(jsonl.text, '{"id":1,"name":"Olives","tags":["green","salty"]}\n{"id":2,"name":"Lemons\\nfresh"}\n"note"\n')
  assert.equal(jsonl.summary, '3 records · 1 item not an object')
  const back = await run('jsonl-to-json', `﻿${jsonl.text.replaceAll('\n', '\r\n')}\r\n`)
  assert.deepEqual(JSON.parse(back.text), JSON.parse(array))
  assert.equal(back.summary, '3 records · 1 blank line skipped')
})

test('rejects non-arrays, bad lines and numbers that would lose digits', async () => {
  await assert.rejects(run('json-to-jsonl', '{"id":1}'), /JSON array/)
  await assert.rejects(run('json-to-jsonl', '[]'), /empty/)
  await assert.rejects(run('json-to-jsonl', '[{"id":12345678901234567890}]'), /precision/)
  await assert.rejects(run('jsonl-to-json', '{"ok":true}\n{"broken":\n'), /^Error: Line 2: JSON is not valid/)
  await assert.rejects(run('jsonl-to-json', '{"ok":true}\n{"id":9007199254740993}'), /Line 2: .*precision/)
  await assert.rejects(run('jsonl-to-json', '\n  \n'), /at least one/)
  const deep = `${'['.repeat(102)}${']'.repeat(102)}`
  await assert.rejects(run('json-to-jsonl', `[${deep}]`), /deeper than 100/)
})

test('resolves RFC 6901 pointers including the specification examples', async () => {
  // RFC 6901 section 5 example document.
  const doc = '{"foo":["bar","baz"],"":0,"a/b":1,"c%d":2,"e^f":3,"g|h":4,"i\\\\j":5,"k\\"l":6," ":7,"m~n":8}'
  const pointer = async value => JSON.parse((await run('json-pointer', doc, { pointer: value })).text)
  assert.deepEqual(await pointer(''), JSON.parse(doc))
  assert.deepEqual(await pointer('/foo'), ['bar', 'baz'])
  assert.equal(await pointer('/foo/0'), 'bar')
  assert.equal(await pointer('/'), 0)
  assert.equal(await pointer('/a~1b'), 1)
  assert.equal(await pointer('/c%d'), 2)
  assert.equal(await pointer('/g|h'), 4)
  assert.equal(await pointer('/i\\j'), 5)
  assert.equal(await pointer('/k"l'), 6)
  assert.equal(await pointer('/ '), 7)
  assert.equal(await pointer('/m~0n'), 8)
  // Section 6 URI fragment form.
  assert.equal(await pointer('#/c%25d'), 2)
  assert.equal(await pointer('#/a~1b'), 1)
  assert.equal((await run('json-pointer', doc, { pointer: '/foo' })).summary, 'Array with 2 items')
})

test('decodes ~01 as the literal key "~1" and explains failed lookups', async () => {
  const doc = '{"~1":"tilde-one","/":"slash","list":[10,20],"__proto__":{"polluted":true},"n":null}'
  const value = async pointer => JSON.parse((await run('json-pointer', doc, { pointer })).text)
  assert.equal(await value('/~01'), 'tilde-one')
  assert.equal(await value('/~1'), 'slash')
  assert.deepEqual(await value('/__proto__'), { polluted: true })
  await assert.rejects(run('json-pointer', doc, { pointer: 'list' }), /starts with "\/"/)
  await assert.rejects(run('json-pointer', doc, { pointer: '/~2' }), /invalid escape/)
  await assert.rejects(run('json-pointer', doc, { pointer: '/list/-' }), /after the last item/)
  await assert.rejects(run('json-pointer', doc, { pointer: '/list/01' }), /leading zeros/)
  await assert.rejects(run('json-pointer', doc, { pointer: '/list/2' }), /Index 2 is out of range at \/list, which has 2 items/)
  await assert.rejects(run('json-pointer', doc, { pointer: '/missing' }), /No member "missing" at the document root/)
  await assert.rejects(run('json-pointer', doc, { pointer: '/toString' }), /No member "toString"/)
  await assert.rejects(run('json-pointer', doc, { pointer: '/n/x' }), /\/n is null/)
  await assert.rejects(run('json-pointer', doc, { pointer: '#/%E0%A4%A' }), /percent-encoding/)
})

test('applies RFC 7396 merge patches, including every appendix A case', async () => {
  // RFC 7396 appendix A: [original, patch, result]
  const cases = [
    ['{"a":"b"}', '{"a":"c"}', { a: 'c' }],
    ['{"a":"b"}', '{"b":"c"}', { a: 'b', b: 'c' }],
    ['{"a":"b"}', '{"a":null}', {}],
    ['{"a":"b","b":"c"}', '{"a":null}', { b: 'c' }],
    ['{"a":["b"]}', '{"a":"c"}', { a: 'c' }],
    ['{"a":"c"}', '{"a":["b"]}', { a: ['b'] }],
    ['{"a":{"b":"c"}}', '{"a":{"b":"d","c":null}}', { a: { b: 'd' } }],
    ['{"a":[{"b":"c"}]}', '{"a":[1]}', { a: [1] }],
    ['["a","b"]', '["c","d"]', ['c', 'd']],
    ['{"a":"b"}', '["c"]', ['c']],
    ['{"a":"foo"}', 'null', null],
    ['{"a":"foo"}', '"bar"', 'bar'],
    ['{"e":null}', '{"a":1}', { e: null, a: 1 }],
    ['[1,2]', '{"a":"b","c":null}', { a: 'b' }],
    ['{}', '{"a":{"bb":{"ccc":null}}}', { a: { bb: {} } }],
  ]
  for (const [target, patch, expected] of cases) {
    assert.deepEqual(JSON.parse((await run('json-merge-patch', target, { patch })).text), expected, `${target} + ${patch}`)
  }
  const result = await run('json-merge-patch',
    '{"title":"Goodbye!","author":{"givenName":"John","familyName":"Doe"},"tags":["example","sample"],"content":"text"}',
    { patch: '{"title":"Hello!","phoneNumber":"+01-123-456-7890","author":{"familyName":null},"tags":["example"]}' })
  assert.equal(result.text, JSON.stringify({
    title: 'Hello!', author: { givenName: 'John' }, tags: ['example'], content: 'text', phoneNumber: '+01-123-456-7890',
  }, null, 2))
  assert.equal(result.summary, '3 values set · 1 member removed')
})

test('keeps __proto__ as an ordinary member when patching', async () => {
  const result = await run('json-merge-patch', '{"safe":1}', { patch: '{"__proto__":{"admin":true}}' })
  assert.equal(result.text, '{\n  "safe": 1,\n  "__proto__": {\n    "admin": true\n  }\n}')
  assert.equal({}.admin, undefined)
  await assert.rejects(run('json-merge-patch', '{"a":1}', { patch: '{"a":' }), /Merge patch is not valid/)
  await assert.rejects(run('json-merge-patch', '', { patch: '{}' }), /Enter Target JSON/)
})
