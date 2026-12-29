import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'esbuild'

const { outputFiles } = await build({
  stdin: {
    contents: `
      export { getActionFields, runToolAction } from './src/lib/tool-actions'
      export * from './src/lib/result-view'
      export { relatedTools } from './src/lib/related-tools'
      export { TOOLS, getTool } from './src/lib/catalog'
    `,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true, format: 'cjs', platform: 'node', write: false,
})
const bundled = { exports: {} }
new Function('module', 'exports', 'require', outputFiles[0].text)(bundled, bundled.exports, (await import('node:module')).createRequire(import.meta.url))
const { ANSWER_LABELS, RERUN_LABELS, TOOLS, getActionFields, getTool, relatedTools, resultView, runToolAction } = bundled.exports

const defaults = slug => Object.fromEntries(getActionFields(slug).map(field =>
  [field.name, field.initial ?? (field.kind === 'checkbox' ? 'false' : field.options?.[0].value ?? '')]))
const run = async (slug, values = {}) => (await runToolAction(slug, { values: { ...defaults(slug), ...values }, files: {} })).text
const calculators = TOOLS.filter(tool => tool.engine === 'action').map(tool => tool.slug)
  .filter(slug => getActionFields(slug).every(field => field.kind !== 'textarea' && field.kind !== 'file'))

test('proportion solves whichever box is empty', async () => {
  const complete = { a: '2', b: '3', c: '10', d: '15' }
  for (const [box, x] of Object.entries(complete)) {
    const text = await run('proportion-calculator', { ...complete, [box]: '' })
    assert.match(text, new RegExp(`^x = ${x}\n`))
    assert.match(text, /\nCompleted: 2\/3 = 10\/15$/)
  }
  assert.match(await run('proportion-calculator', { a: '-0.1', b: '.2', c: '0.3', d: '' }), /^x = -0\.6\n[^]*As a fraction: -3\/5\n/)
  assert.match(await run('proportion-calculator', { a: '', b: '5', c: '0', d: '2' }), /^x = 0\n/)
})

test('proportion compares four filled boxes exactly and explains unsolvable ones', async () => {
  assert.match(await run('proportion-calculator', { a: '0.1', b: '0.2', c: '0.3', d: '0.6' }), /^Equal ratios: Yes\n/)
  assert.match(await run('proportion-calculator', { d: '16' }), /^Equal ratios: No\n2 × 16: 32\n3 × 10: 30$/)
  await assert.rejects(run('proportion-calculator', { c: '' }), /three of the four/)
  await assert.rejects(run('proportion-calculator', { b: '0' }), /bottom number cannot be 0/)
  await assert.rejects(run('proportion-calculator', { a: '0' }), /No single number fits/)
})

test('ratio simplifies two or three numbers, scales them and shares an amount', async () => {
  assert.equal(await run('ratio-calculator'), 'Simplified: 2 : 3\nAs 1 to n: 1 : 1.5\nPercentages: 40% : 60%\nDecimal: 0.666667')
  assert.match(await run('ratio-calculator', { a: '1', b: '2', c: '2', scale: '10', split: '500' }), /^Simplified: 1 : 2 : 2\n[^]*Scaled: 10 : 20 : 20\n500 shared: 100 \+ 200 \+ 200$/)
  assert.match(await run('ratio-calculator', { a: '0.5', b: '0.75' }), /^Simplified: 2 : 3\n/)
  await assert.rejects(run('ratio-calculator', { a: '0' }), /more than 0/)
})

test('resolution names the everyday shape beside an unwieldy exact ratio', async () => {
  assert.equal(await run('resolution-calculator'), 'Pixel density: 91.79 PPI\nMegapixels: 2.07\nAspect ratio: 16:9\nTotal pixels: 2,073,600')
  assert.match(await run('resolution-calculator', { width: '3440', height: '1440' }), /about 21:9 \(exactly 43:18\)/)
  assert.match(await run('resolution-calculator', { width: '1179', height: '2556' }), /about 9:19\.5 \(exactly 131:284\)/)
  assert.match(await run('resolution-calculator', { width: '1000', height: '777', diagonal: '' }), /^Megapixels: 0\.78\nAspect ratio: 1000:777\n/)
})

test('calculator answers point at a line the tool prints', async () => {
  for (const [slug, label] of Object.entries(ANSWER_LABELS)) {
    if (slug === 'browser-info') continue // Needs a real browser.
    assert.ok(calculators.includes(slug), slug)
    const view = resultView(slug, await runToolAction(slug, { values: defaults(slug), files: {} }))
    assert.equal(view?.answer.label, label, slug)
  }
})

test('exactly the tools with changing output offer to run again', async () => {
  for (const slug of calculators) {
    let first
    try {
      first = await run(slug)
    } catch {
      continue // Needs a date or a browser first.
    }
    await new Promise(resolve => setTimeout(resolve, 2))
    assert.equal(first !== await run(slug), Object.hasOwn(RERUN_LABELS, slug), slug)
  }
})

test('results split into an answer, rows, notes and leftover text', () => {
  assert.deepEqual(resultView('modulo-calculator', { text: '-17 mod 5 = 3\nCheck: 1 = 1\n\nFormula: a = b' }), {
    answer: { label: '-17 mod 5', value: '3' }, rows: [{ label: 'Check', value: '1 = 1' }], notes: ['Formula: a = b'], rest: '',
  })
  assert.equal(resultView('loan-calculator', { text: 'Monthly payment: 5\n\nYear\tBalance\n1\t2' }).rest, 'Year\tBalance\n1\t2')
  assert.equal(resultView('mock-json', { text: '[]', extension: 'json' }), null)
  assert.equal(resultView('mime-lookup', { text: 'image/apng  .apng\nimage/png  .png' }), null)
  assert.equal(resultView('random-string', { text: 'one\ntwo\nthree\nfour\nfive\nsix\nseven' }), null)
})

test('related tools stay in the category and put close matches first', () => {
  assert.equal(relatedTools(getTool('proportion-calculator'))[0].slug, 'ratio-calculator')
  assert.deepEqual(relatedTools(getTool('pdf-booklet')).map(tool => tool.slug), ['pdf-preflight', 'pdf-n-up', 'pdf-margins'])
  for (const tool of TOOLS) {
    const related = relatedTools(tool)
    assert.ok(related.length > 0 && related.every(other => other.category === tool.category && other !== tool), tool.slug)
  }
})
