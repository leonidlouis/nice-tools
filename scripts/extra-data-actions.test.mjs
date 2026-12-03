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

test('transposes rows and columns, keeping quoted cells and formula protection', async () => {
  const result = await run('csv-transpose', 'metric,Jan,Feb\nvisits,"1,200",980\nnote,"two\nlines",=SUM(A1)')
  assert.equal(result.text, 'metric,visits,note\r\nJan,"1,200","two\nlines"\r\nFeb,980,\'=SUM(A1)')
  assert.match(result.summary, /3 rows became 3 columns/)
  assert.match(result.summary, /1 field escaped/)
  const headerless = await run('csv-transpose', 'a;b;c', { hasHeader: 'false', delimiter: 'Semicolon' })
  assert.equal(headerless.text, '"a"\r\n"b"\r\n"c"')
  assert.equal(headerless.extension, 'csv')
})

const sales = 'region,product,amount\nNorth,Olives,0.1\nNorth,Olives,0.2\nNorth,Lemons,5\nSouth,Lemons,-1.5\nsouth ,Olives,\n,Lemons,2\nEast,Figs,10'

test('pivots categorical rows and columns into counts with totals', async () => {
  const counts = await run('csv-pivot-table', sales, { rowColumn: 'region', columnColumn: 'product' })
  assert.equal(counts.text, [
    'region,Figs,Lemons,Olives,Total',
    '(blank),0,1,0,1',
    'East,1,0,0,1',
    'North,0,1,2,3',
    'South,0,1,0,1',
    'south,0,0,1,1',
    'Total,1,3,3,7',
  ].join('\r\n'))
  assert.match(counts.summary, /Count by region and product/)
  const single = await run('csv-pivot-table', sales, { rowColumn: '2' })
  assert.equal(single.text, 'product,Count\r\nFigs,1\r\nLemons,3\r\nOlives,3\r\nTotal,7')
})

test('sums and averages exact decimals and skips blank values', async () => {
  const sum = await run('csv-pivot-table', sales, { rowColumn: 'region', columnColumn: 'product', aggregate: 'Sum', valueColumn: 'amount' })
  assert.equal(sum.text, [
    'region,Figs,Lemons,Olives,Total',
    '(blank),,2,,2',
    'East,10,,,10',
    'North,,5,0.3,5.3',
    "South,,'-1.5,,'-1.5",
    'south,,,,',
    'Total,10,5.5,0.3,15.8',
  ].join('\r\n'))
  assert.match(sum.summary, /Sum of amount by region and product · 1 blank value skipped · 2 fields escaped/)
  const plain = await run('csv-pivot-table', sales, { rowColumn: 'region', aggregate: 'Sum', valueColumn: 'amount', safeExport: 'false' })
  assert.match(plain.text, /\r\nSouth,-1.5\r\n/)
  const average = await run('csv-pivot-table', sales, { rowColumn: 'product', aggregate: 'Average', valueColumn: 'amount' })
  assert.equal(average.text, 'product,Average of amount\r\nFigs,10\r\nLemons,1.833333\r\nOlives,0.15\r\nTotal,2.633333')
  await assert.rejects(run('csv-pivot-table', 'k,v\na,1\nb,1e3', { aggregate: 'Sum', valueColumn: 'v' }), /Row 3: "1e3" in v is not a plain number/)
  await assert.rejects(run('csv-pivot-table', 'k,v\na,1', { aggregate: 'Sum' }), /column name/)
  await assert.rejects(run('csv-pivot-table', 'k,v\na,1', { rowColumn: 'missing' }), /existing column/)
})

test('never lets a category named Total collide with the totals column', async () => {
  const result = await run('csv-pivot-table', 'k,c\na,Total\na,x', { rowColumn: 'k', columnColumn: 'c' })
  assert.equal(result.text, 'k,Total,x,Total 2\r\na,1,1,2\r\nTotal,1,1,2')
})

test('unpivots wide columns into attribute and value rows', async () => {
  const wide = 'region,manager,2025,2026\nNorth,Ada,10,12\nSouth,Lin,,7'
  const long = await run('csv-unpivot', wide, { idColumns: 'region, manager' })
  assert.equal(long.text, 'region,manager,attribute,value\r\nNorth,Ada,2025,10\r\nNorth,Ada,2026,12\r\nSouth,Lin,2025,\r\nSouth,Lin,2026,7')
  assert.match(long.summary, /2 rows × 2 columns unpivoted to 4 rows/)
  const picked = await run('csv-unpivot', wide, { idColumns: '1', valueColumns: '2026', variableName: 'year', valueName: 'sales', skipBlank: 'true' })
  assert.equal(picked.text, 'region,year,sales\r\nNorth,2026,12\r\nSouth,2026,7')
  await assert.rejects(run('csv-unpivot', wide, { idColumns: '1', valueColumns: '1,3' }), /both an identifier/)
  await assert.rejects(run('csv-unpivot', wide, { idColumns: '1,2,3,4' }), /at least one column/)
  await assert.rejects(run('csv-unpivot', wide, { idColumns: '1', variableName: 'region' }), /must differ/)
  await assert.rejects(run('csv-unpivot', 'a,a\n1,2'), /repeats the header/)
})

const products = 'sku,name,price\nA1,Olives,4.50\nB2,Lemons,2\nC3,Figs,7\n,Unknown,1'
const stock = 'code;warehouse;price\nA1 ;Lisbon;4.25\nA1;Porto;4.40\nC3;Lisbon;6.90\n;Nowhere;0'

test('inner and left joins keep every duplicate match and suffix clashing headers', async () => {
  const inner = await run('csv-join', undefined, { left: products, right: stock, leftKey: 'sku', rightKey: 'code' })
  assert.equal(inner.text, [
    'sku,name,price,warehouse,price (right)',
    'A1,Olives,4.50,Lisbon,4.25',
    'A1,Olives,4.50,Porto,4.40',
    'C3,Figs,7,Lisbon,6.90',
  ].join('\r\n'))
  assert.equal(inner.summary, '3 rows × 5 columns · 2 left rows matched · 2 left rows dropped · 1 right key matched more than one row')
  const left = await run('csv-join', undefined, { left: products, right: stock, leftKey: '1', rightKey: '1', joinType: 'Left join' })
  assert.equal(left.text, [
    'sku,name,price,warehouse,price (right)',
    'A1,Olives,4.50,Lisbon,4.25',
    'A1,Olives,4.50,Porto,4.40',
    'B2,Lemons,2,,',
    'C3,Figs,7,Lisbon,6.90',
    ',Unknown,1,,',
  ].join('\r\n'))
  assert.match(left.summary, /2 left rows kept without a match/)
})

test('join can reject duplicate right keys and reads either side from a file', async () => {
  await assert.rejects(run('csv-join', undefined, { left: products, right: stock, leftKey: 'sku', rightKey: 'code', duplicates: 'Stop with an error' }),
    /repeats 1 key: "A1" \(2 rows\)/)
  const file = new File(['sku,qty\nB2,=1+1'], 'right.csv', { type: 'text/csv' })
  const joined = await run('csv-join', undefined, { left: products, leftKey: 'sku' }, { rightFile: file })
  assert.equal(joined.text, "sku,name,price,qty\r\nB2,Lemons,2,'=1+1")
  await assert.rejects(run('csv-join', undefined, { left: products, right: 'a,b\n"open' }), /^Error: Right CSV: .*closing quote/)
  await assert.rejects(run('csv-join', undefined, { left: products, right: stock, leftKey: 'sku' }), /existing column/)
})

test('writes aligned GitHub Markdown tables with escaped pipes and line breaks', async () => {
  const csv = 'item,amount,note\nOlives,"1,200",green | salty\nLemons,-8.5,"two\nlines"\nFigs,,'
  const result = await run('csv-to-markdown-table', csv)
  assert.equal(result.extension, 'md')
  assert.equal(result.text, [
    '| item   | amount | note           |',
    '| ------ | -----: | -------------- |',
    '| Olives |  1,200 | green \\| salty |',
    '| Lemons |   -8.5 | two<br>lines   |',
    '| Figs   |        |                |',
  ].join('\n'))
  const compact = await run('csv-to-markdown-table', 'a,b\n1,2', { alignment: 'Center', pad: 'false' })
  assert.equal(compact.text, '| a | b |\n| :-: | :-: |\n| 1 | 2 |')
  const unicode = await run('csv-to-markdown-table', 'name,city\nZoë,Kraków\n😀,Oslo', { alignment: 'Left' })
  assert.equal(unicode.text, '| name | city   |\n| :--- | :----- |\n| Zoë  | Kraków |\n| 😀    | Oslo   |')
})

test('reads Markdown tables back to CSV, round-tripping pipes and breaks', async () => {
  const csv = 'item,amount,note\nOlives,"1,200",green | salty\nLemons,-8.5,"two\nlines"\nFigs,,'
  const markdown = (await run('csv-to-markdown-table', csv)).text
  const back = await run('markdown-table-to-csv', `# Stock\n\n${markdown}\n\nAfter the table.`, { safeExport: 'false' })
  assert.equal(back.text, 'item,amount,note\r\nOlives,"1,200",green | salty\r\nLemons,-8.5,"two\nlines"\r\nFigs,,')
  assert.equal(back.summary, '3 rows × 3 columns · Table 1 of 1')
})

test('bounds padded tables and duplicated CSV joins before serializing them', async () => {
  const wide = 'x'.repeat(50_000)
  const csv = ['id,payload', `1,${wide}`, ...Array(150).fill('2,short')].join('\n')
  await assert.rejects(run('csv-to-markdown-table', csv), /Turn off column padding/)
  assert.ok((await run('csv-to-markdown-table', csv, { pad: 'false' })).text.length < 60_000)
  const left = ['id,name', ...Array(150).fill('1,record')].join('\n')
  await assert.rejects(run('csv-join', '', { left, right: `id,payload\n1,${wide}` }), /CSV result would be too large/)
})

test('follows GFM table rules for pipes, widths, fences and table selection', async () => {
  const markdown = [
    '```',
    '| in | code |',
    '| -- | ---- |',
    '```',
    'a | b',
    '--|:-:',
    'x | y | extra',
    'short',
    '`c\\|d` | =1+1',
    '## Next',
    '',
    '| one |',
    '| --- |',
    '| two |',
  ].join('\n')
  const first = await run('markdown-table-to-csv', markdown)
  assert.equal(first.text, "a,b\r\nx,y\r\nshort,\r\n`c|d`,'=1+1")
  assert.match(first.summary, /Table 1 of 2/)
  const second = await run('markdown-table-to-csv', markdown, { tableNumber: '2' })
  assert.equal(second.text, '"one"\r\n"two"')
  await assert.rejects(run('markdown-table-to-csv', markdown, { tableNumber: '3' }), /from 1 to 2/)
  await assert.rejects(run('markdown-table-to-csv', '| a | b |\n| --- |\n| 1 | 2 |'), /No Markdown table found/)
  const raw = await run('markdown-table-to-csv', '| a |\n|---|\n| x<br/>y |', { breaks: 'false' })
  assert.equal(raw.text, '"a"\r\n"x<br/>y"')
})

test('builds an escaped HTML table with optional header and caption', async () => {
  const result = await run('csv-to-html-table', 'name,"<b>note</b>"\n"Tom & ""Jerry""","it\'s <script>alert(1)</script>\nnext"', { caption: 'Q1 <draft>' })
  assert.equal(result.extension, 'html')
  assert.equal(result.text, [
    '<table>',
    '  <caption>Q1 &lt;draft&gt;</caption>',
    '  <thead>',
    '    <tr>',
    '      <th scope="col">name</th>',
    '      <th scope="col">&lt;b&gt;note&lt;/b&gt;</th>',
    '    </tr>',
    '  </thead>',
    '  <tbody>',
    '    <tr>',
    '      <td>Tom &amp; &quot;Jerry&quot;</td>',
    '      <td>it&#39;s &lt;script&gt;alert(1)&lt;/script&gt;<br>next</td>',
    '    </tr>',
    '  </tbody>',
    '</table>',
    '',
  ].join('\n'))
  const headerless = await run('csv-to-html-table', '1,2', { hasHeader: 'false' })
  assert.equal(headerless.text, '<table>\n  <tbody>\n    <tr>\n      <td>1</td>\n      <td>2</td>\n    </tr>\n  </tbody>\n</table>\n')
})

test('splits fixed-width text by Unicode characters with named columns', async () => {
  const text = 'Name      Qty City\r\nZoë       12  Kraków\r\n\r\n😀 Smile   -3  Oslo\r\nShort\r\n'
  const result = await run('fixed-width-to-csv', text, { widths: '10, 4, 6', firstLineHeader: 'true' })
  assert.equal(result.text, "Name,Qty,City\r\nZoë,12,Kraków\r\n😀 Smile,'-3,Oslo\r\nShort,,")
  assert.match(result.summary, /3 rows × 3 columns · 1 blank line skipped/)
  const named = await run('fixed-width-to-csv', 'AB12\nCD34', { widths: '2 2', names: 'code, n', trim: 'false', safeExport: 'false' })
  assert.equal(named.text, 'code,n\r\nAB,12\r\nCD,34')
  const file = new File(['  x  y\n'], 'data.txt')
  const untrimmed = await run('fixed-width-to-csv', '', { widths: '3,3', trim: 'false' }, { file })
  assert.equal(untrimmed.text, 'Column 1,Column 2\r\n"  x","  y"')
})

test('reports or handles lines longer than the fixed widths', async () => {
  const text = 'AAABBB\nCCCDDDEEE'
  await assert.rejects(run('fixed-width-to-csv', text, { widths: '3,3' }), /Line 2 has 9 characters, more than the 6/)
  const kept = await run('fixed-width-to-csv', text, { widths: '3,3', overflow: 'Keep in last column' })
  assert.equal(kept.text, 'Column 1,Column 2\r\nAAA,BBB\r\nCCC,DDDEEE')
  assert.match(kept.summary, /1 line longer than 6 characters kept in the last column/)
  const dropped = await run('fixed-width-to-csv', text, { widths: '3,3', overflow: 'Drop extra characters' })
  assert.equal(dropped.text, 'Column 1,Column 2\r\nAAA,BBB\r\nCCC,DDD')
  await assert.rejects(run('fixed-width-to-csv', text, { widths: '3,0' }), /"0" is not a column width/)
  await assert.rejects(run('fixed-width-to-csv', text, { widths: '' }), /Enter the column widths/)
  await assert.rejects(run('fixed-width-to-csv', text, { widths: '3,3', names: 'a' }), /Enter 2 column names/)
  await assert.rejects(run('fixed-width-to-csv', '\n \n', { widths: '3' }), /non-blank data line/)
})
