import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const workspace = mkdtempSync(join(tmpdir(), 'nice-tools-csv-'))
after(() => rmSync(workspace, { recursive: true, force: true }))
const outfile = join(workspace, 'csv-actions.cjs')
await build({
  entryPoints: ['src/lib/csv-tool-actions.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile,
})
const { csvActions } = await import(pathToFileURL(outfile).href)
const run = (slug, input, values = {}) => csvActions[slug].run({ values: { input, ...values }, files: {} })

test('round-trips quoted delimiters, escaped quotes, and multiline cells into JSON', async () => {
  const input = '\uFEFFname;note\r\n"Bean; roasted";"First line\r\nSecond ""quoted"" line"\r\n'
  const csv = await run('csv-delimiter-converter', input, { outputDelimiter: 'Comma' })
  assert.equal(csv.text, 'name,note\r\nBean; roasted,"First line\r\nSecond ""quoted"" line"')
  const json = await run('csv-to-json', csv.text)
  assert.deepEqual(JSON.parse(json.text), [{ name: 'Bean; roasted', note: 'First line\r\nSecond "quoted" line' }])
  const mixed = await run('csv-to-json', 'name,amount\r\n"Lemon\rjuice",8\rOlives,12\n')
  assert.deepEqual(JSON.parse(mixed.text), [{ name: 'Lemon\rjuice', amount: '8' }, { name: 'Olives', amount: '12' }])
})

test('protects formula-like cells and headers in spreadsheet exports by default', async () => {
  const input = '=header,amount\r\n" \t=1+1",-42\r\nplain,12'
  const result = await run('csv-formatter', input)
  assert.deepEqual(JSON.parse((await run('csv-to-json', result.text)).text), [
    { "'=header": "' \t=1+1", amount: "'-42" },
    { "'=header": 'plain', amount: '12' },
  ])
  assert.match(result.summary, /3 fields escaped/)
  const literal = await run('csv-formatter', input, { safeExport: 'false' })
  assert.equal(literal.text, input)
})

test('trims, fills, and deduplicates before sorting numerically and filtering', async () => {
  const input = 'item,score,note\n plum ,10,\napple,2,fruit\nplum,10, \n,,\npear,3,fruit\nother,99,archived'
  const cleaned = await run('csv-cleaner', input, { fill: 'fruit' })
  assert.match(cleaned.summary, /2 rows removed/)
  const sorted = await run('csv-sort-filter', cleaned.text, { column: 'score', filterColumn: 'note', filter: 'FRUIT' })
  assert.equal(sorted.text, 'item,score,note\r\napple,2,fruit\r\npear,3,fruit\r\nplum,10,fruit')
})

test('reports logical row widths, bad quoting, duplicate headers and empty headers', async () => {
  assert.match((await run('csv-validator', 'a,b\n"line\nline",2\n3')).text, /Row 3 has 1 field; expected 2/)
  assert.match((await run('csv-validator', 'a,b\n"unclosed,2')).text, /Row 2.*closing quote/)
  assert.match((await run('csv-validator', 'a,b\nstray"quote,2')).text, /Row 2.*quote/)
  const headers = (await run('csv-validator', 'a,a,\n1,2,3')).text
  assert.match(headers, /Column 2 repeats the header in column 1/)
  assert.match(headers, /Column 3 has an empty header/)
  assert.equal((await run('csv-validator', 'a,b\n1,2')).summary, 'Valid CSV.')
})

test('finds repeated rows and whitespace-only or missing cells', async () => {
  const input = 'item,count\nbean,3\nbean,3\nplum, \npear'
  const duplicates = JSON.parse((await run('csv-duplicates', input)).text)
  assert.deepEqual(duplicates, [{ rows: [2, 3], values: ['bean', '3'] }])
  const missing = JSON.parse((await run('csv-missing', input)).text)
  assert.deepEqual(missing, [
    { row: 4, columns: [{ index: 2, name: 'count' }] },
    { row: 5, columns: [{ index: 2, name: 'count' }] },
  ])
  const profile = JSON.parse((await run('csv-analyzer', input)).text)
  assert.deepEqual(profile.columns[1], { index: 2, name: 'count', missing: 2, distinct: 1, numeric: 2 })
})

test('builds chart labels and signed amounts from the selected columns', async () => {
  const input = 'region,city,volume\nWest,Lisbon,19\nNorth,"Paris, FR",-4.5\nSouth,Rome,n/a\nEast,Oslo,0'
  const result = await run('csv-chart', input, { labelColumn: 'city', valueColumn: 'volume' })
  assert.deepEqual(JSON.parse(result.text), {
    labelColumn: 'city',
    valueColumn: 'volume',
    points: [
      { row: 2, label: 'Lisbon', value: 19 },
      { row: 3, label: 'Paris, FR', value: -4.5 },
      { row: 5, label: 'Oslo', value: 0 },
    ],
    skipped: 1,
  })
})

test('splits and merges columns without losing padded cells or quoted tabs', async () => {
  const split = await run('csv-split-column', 'name,city\nAda Lovelace,London\nPrince,Minneapolis', { column: 'name', separator: ' ' })
  assert.equal(split.text, 'name 1,name 2,city\r\nAda,Lovelace,London\r\nPrince,,Minneapolis')
  const merged = await run('csv-merge-columns', split.text, { columns: '1,2', separator: ' ', headerName: 'full name' })
  assert.equal(merged.text, 'full name,city\r\nAda Lovelace,London\r\n"Prince ",Minneapolis')

  const tsv = await run('csv-to-tsv', 'a,b\n"x\ty","z\nw"')
  assert.equal(tsv.text, 'a\tb\r\n"x\ty"\t"z\nw"')
  assert.equal((await run('tsv-to-csv', tsv.text)).text, 'a,b\r\nx\ty,"z\nw"')
})

test('preserves nested JSON as encoded cells and reports missing fields', async () => {
  const result = await run('json-to-csv', '[{"id":"001","payload":{"valid":true}},{"id":"002","extra":null}]')
  assert.match(result.summary, /1 nested value encoded as JSON/)
  assert.match(result.summary, /3 null or missing values written as empty fields/)
  assert.deepEqual(JSON.parse((await run('csv-to-json', result.text)).text), [
    { id: '001', payload: '{"valid":true}', extra: '' },
    { id: '002', payload: '', extra: '' },
  ])
})

test('reports unsupported YAML values and converts JSON-compatible documents both ways', async () => {
  const json = await run('yaml-json', 'product: olives\nquantity: 3\nitems: [true, null]')
  assert.deepEqual(JSON.parse(json.text), { product: 'olives', quantity: 3, items: [true, null] })
  const yaml = await run('yaml-json', json.text, { direction: 'JSON to YAML' })
  assert.equal(yaml.extension, 'yaml')
  assert.deepEqual(JSON.parse((await run('yaml-json', yaml.text)).text), JSON.parse(json.text))
  await assert.rejects(async () => run('yaml-json', '9007199254740993: value'), /string keys/)
  await assert.rejects(async () => run('yaml-json', 'quantity: 9007199254740993'), /precision/)
})

test('generates quoted SQLite identifiers and coerces only JSON scalar types', async () => {
  const csv = await run('csv-to-sql', 'id,name\n007,O\'Brien', { table: 'order"list' })
  assert.equal(csv.text, 'INSERT INTO "order""list" ("id", "name") VALUES (\'007\', \'O\'\'Brien\');')
  const json = await run('json-to-sql', '[{"id":1,"active":true},{"id":2}]', { table: 'items' })
  assert.equal(json.text, 'INSERT INTO "items" ("id", "active") VALUES (1, 1);\nINSERT INTO "items" ("id", "active") VALUES (2, NULL);')
  await assert.rejects(async () => run('json-to-sql', '[{"data":[1]}]'), /Row 1, column 1.*nested JSON/)
  await assert.rejects(async () => run('csv-to-sql', 'id,ID\n1,2'), /repeats the header/)
})

test('studio exports its cleaned table and preserves a quoted empty record', async () => {
  const cleaned = await run('csv-studio', ' city ,score\n Oslo ,3\nOslo,3', { operation: 'Clean' })
  assert.equal(cleaned.text, 'city,score\r\nOslo,3')
  const valid = await run('csv-to-json', 'score\r\n""\r\n0\r\n')
  assert.deepEqual(JSON.parse(valid.text), [{ score: '' }, { score: '0' }])
})
