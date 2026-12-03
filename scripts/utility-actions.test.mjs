import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const folder = mkdtempSync(join(tmpdir(), 'nice-tools-utilities-'))
const outfile = join(folder, 'test-entry.mjs')
after(() => rmSync(folder, { recursive: true, force: true }))
await build({
  stdin: {
    contents: `export { unitActions } from './src/lib/unit-tool-actions'
export { calculatorActions } from './src/lib/calculator-tool-actions'
export { dateActions } from './src/lib/date-tool-actions'`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  outfile,
  format: 'esm',
  platform: 'node',
})

const { unitActions, calculatorActions, dateActions } = await import(pathToFileURL(outfile).href)
const actions = { ...unitActions, ...calculatorActions, ...dateActions }
const run = (slug, values) => actions[slug].run({ values, files: {} })

test('uses exact conversion factors, rejects incompatible units, and handles freezing point', async () => {
  assert.match((await run('length-converter', { amount: '1', from: 'mi', to: 'km' })).text, /1\.609344 km/)
  assert.match((await run('temperature-converter', { amount: '32', from: '°F', to: '°C' })).text, /0 °C/)
  assert.match((await run('bytes-converter', { amount: '1', from: 'MiB', to: 'kB' })).text, /1048\.576 kB/)
  await assert.rejects(async () => run('convert-units', { amount: '5', from: 'km', to: 'lb' }), /same family/)
})

test('calculates a stacked discount and assigns every cent in a split bill', async () => {
  assert.match((await run('discount-calculator', { price: '100', first: '50', second: '50' })).text, /25\.00/)
  const result = await run('split-bill', { bill: '10.00', tip: '0', people: '3' })
  assert.match(result.text, /1 × 3\.34/)
  assert.match(result.text, /2 × 3\.33/)
  assert.match((await run('number-base-converter', { value: '20000000000001', from: '16', to: '10' })).text, /^9007199254740993$/)
})

test('date arithmetic handles ISO week boundaries, leap days and local holidays', async () => {
  const leap = await run('add-days', { start: '2028-02-28', days: '1' })
  assert.match(leap.text, /2028-02-29/)
  const week = await run('week-number', { start: '2021-01-01' })
  assert.match(week.text, /2020-W53/)
  const work = await run('working-days', { start: '2026-12-03', end: '2026-12-08', holidays: '2026-12-07' })
  assert.match(work.text, /2 business days/)
})

test('timezone conversion distinguishes daylight-saving ambiguity and preserves the instant', async () => {
  const fields = { input: '2024-11-03T01:30', from: 'America/New_York', to: 'UTC' }
  await assert.rejects(async () => run('timezone-converter', fields), /ambiguous|daylight-saving|multiple instants/i)
  const early = await run('timezone-converter', { ...fields, disambiguation: 'earlier' })
  const late = await run('timezone-converter', { ...fields, disambiguation: 'later' })
  assert.match(early.text, /2024-11-03T05:30/)
  assert.match(late.text, /2024-11-03T06:30/)
})

test('mixes colon, ISO, and unit durations without discarding negatives', async () => {
  const elapsed = await run('duration-calculator', { first: '1h 30m', second: '2:20:00', operation: 'Add' })
  assert.match(elapsed.text, /03:50:00/)
  const negative = await run('time-calculator', { first: 'PT1H', second: '2h 5m', operation: 'Subtract' })
  assert.match(negative.text, /-01:05:00/)
})
