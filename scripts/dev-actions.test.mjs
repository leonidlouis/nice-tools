import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const workspace = mkdtempSync(join(tmpdir(), 'nice-tools-dev-actions-'))
after(() => rmSync(workspace, { recursive: true, force: true }))
await build({
  entryPoints: ['src/lib/encoding-tool-actions.ts', 'src/lib/format-tool-actions.ts'],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  outExtension: { '.js': '.mjs' },
  outdir: workspace,
})

const { encodingActions } = await import(pathToFileURL(join(workspace, 'encoding-tool-actions.mjs')).href)
const { formatActions } = await import(pathToFileURL(join(workspace, 'format-tool-actions.mjs')).href)
const actions = { ...encodingActions, ...formatActions }
const run = async (slug, input, fields = {}) => (await actions[slug].run({ values: { input, ...fields }, files: {} })).text

test('round-trips UTF-8 bytes without dropping a leading BOM', async () => {
  const source = '\uFEFFé🙂'
  assert.equal(await run('base64', source), '77u/w6nwn5mC')
  assert.equal(await run('base64-decode', '77u_w6nwn5mC'), source)
  assert.equal(await run('hex-encoder', source), 'ef bb bf c3 a9 f0 9f 99 82')
  assert.equal(await run('hex-decoder', 'EFBBBF c3a9 f09f9982'), source)
  const binary = await run('binary-converter', 'é')
  assert.equal(binary, '11000011 10101001')
  assert.equal(await run('binary-converter', binary, { operation: 'Decode' }), 'é')
  const octal = await run('octal-converter', 'é')
  assert.equal(octal, '303 251')
  assert.equal(await run('octal-converter', octal, { operation: 'Decode' }), 'é')
})

test('rejects partial bytes, malformed Base64 padding and invalid UTF-8', async () => {
  for (const input of ['YR==', 'YQ=', 'a', '/w==', '/_-A']) {
    await assert.rejects(run('base64-decode', input), /Base64|UTF-8/)
  }
  for (const input of ['F F', '41zz', 'ff', 'c0af']) {
    await assert.rejects(run('hex-decoder', input), /hexadecimal|UTF-8/)
  }
  await assert.rejects(run('binary-converter', '1 1000001', { operation: 'Decode' }), /8-bit/)
  await assert.rejects(run('octal-converter', '400', { operation: 'Decode' }), /octal/)
  await assert.rejects(run('hex-encoder', '\uD800'), /surrogate/)
})

test('converts strict ASCII, Unicode escapes, and scalar code points', async () => {
  assert.equal(await run('ascii-converter', 'A\u007F'), '65 127')
  assert.equal(await run('ascii-converter', '0 127', { operation: 'Decode' }), '\u0000\u007F')
  await assert.rejects(run('ascii-converter', 'é'), /ASCII/)
  await assert.rejects(run('ascii-converter', '+65 128', { operation: 'Decode' }), /ASCII/)
  assert.equal(await run('unicode-converter', 'A🙂'), '\\u0041\\uD83D\\uDE42')
  assert.equal(await run('unicode-converter', 'A: \\u{1F642} \\uD83D\\uDE42', { operation: 'Decode' }), 'A: 🙂 🙂')
  for (const input of ['\\uXYZW', '\\uD800', '\\u{110000}', '\\u{D800}', '\\u{}']) {
    await assert.rejects(run('unicode-converter', input, { operation: 'Decode' }), /Unicode|surrogate/)
  }
  assert.equal(await run('code-point-converter', 'A🙂'), 'U+0041 U+1F642')
  assert.equal(await run('code-point-converter', '65 U+1F642', { operation: 'Decode' }), 'A🙂')
  await assert.rejects(run('code-point-converter', 'U+D800', { operation: 'Decode' }), /code point/)
  await assert.rejects(run('code-point-converter', 'U+110000', { operation: 'Decode' }), /code point/)
  assert.match(await run('unicode-inspector', '🙂'), /U\+1F642\s+.*f0 9f 99 82/)
})

test('handles HTML entities and URL components as text', async () => {
  assert.equal(await run('html-entities', '<"é&\'>'), '&lt;&quot;é&amp;&apos;&gt;')
  assert.equal(await run('html-decode', '&lt;img&gt; &copy; &NotEqualTilde; &#x1F642; &bogus;'), '<img> © ≂̸ 🙂 &bogus;')
  assert.equal(await run('url-encoder', 'a + é🙂/?'), 'a%20%2B%20%C3%A9%F0%9F%99%82%2F%3F')
  assert.equal(await run('url-decoder', 'a+b%2B%20%C3%A9'), 'a+b+ é')
  for (const input of ['%gg', '%E2%82', '%ED%A0%80']) {
    await assert.rejects(run('url-decoder', input), /escape/)
  }
})

test('builds and parses ordered query parameters with repeats, empty values and literal plus signs', async () => {
  const entries = [['k', 'a b'], ['x', ''], ['k', '+'], ['__proto__', 'v']]
  const query = await run('query-string-builder', JSON.stringify(entries))
  assert.equal(query, 'k=a+b&x=&k=%2B&__proto__=v')
  assert.deepEqual(JSON.parse(await run('query-string-parser', `https://example.com/?${query}#fragment`)), entries)
  assert.deepEqual(JSON.parse(await run('query-string-parser', '?a=1&flag&a=2')), [['a', '1'], ['flag', ''], ['a', '2']])
  assert.equal(await run('query-string-builder', '{"k":["a","b"],"enabled":true}'), 'k=a&k=b&enabled=true')
  await assert.rejects(run('query-string-builder', '{"x":{"nested":1}}'), /value/)
  await assert.rejects(run('query-string-parser', '?x=%FF'), /escape/)
})

test('cleans campaign or tracking keys without changing other URL bytes or query order', async () => {
  const url = 'https://example.com/a%2Fb?x=%20&UTM_Source=mail&x=%2b&fbclid=x&flag&%75tm_medium=y#x?utm_source=z'
  assert.equal(await run('utm-cleaner', url), 'https://example.com/a%2Fb?x=%20&x=%2b&fbclid=x&flag#x?utm_source=z')
  assert.equal(await run('url-cleaner', url), 'https://example.com/a%2Fb?x=%20&x=%2b&flag#x?utm_source=z')
  assert.equal(await run('url-cleaner', 'https://example.com/?gclid=1#section'), 'https://example.com/#section')
  assert.equal(await run('url-cleaner', 'https://example.com/?x=%20#'), 'https://example.com/?x=%20#')
  assert.equal(await run('url-cleaner', 'https://example.com/?x=%20&&utm_medium=ads&x=2'), 'https://example.com/?x=%20&&x=2')
  assert.equal(await run('utm-builder', 'https://example.com/?x=%20&UTM_SOURCE=old&utm_source=old2#end', {
    utm_source: 'newsletter', utm_campaign: 'July + August',
  }), 'https://example.com/?x=%20&utm_source=newsletter&utm_campaign=July+%2B+August#end')
  const parsed = JSON.parse(await run('url-parser', 'https://example.com:8080/a?x=1&x=2#end'))
  assert.equal(parsed.port, '8080')
  assert.equal(parsed.pathname, '/a')
  assert.equal(parsed.hash, '#end')
  assert.deepEqual(parsed.query, [['x', '1'], ['x', '2']])
  for (const input of ['/relative', 'javascript:alert(1)', 'https:///example.com', 'https://a/?x=%XX', 'https://a/p\u0000ath']) {
    await assert.rejects(run('url-parser', input), /HTTP|URL|escape/)
  }
})

test('formats SQL and minifies without changing quoted strings, identifiers or comment boundaries', async () => {
  const sql = 'select   "long  name",  \'a  b\'  from\n example  -- keep  this\nwhere  name = \'c\'\'d\';'
  assert.match(await run('sql-formatter', sql), /"long  name",\s+'a  b'/)
  assert.equal(await run('sql-minifier', sql), 'select "long  name", \'a  b\' from example -- keep  this\nwhere name = \'c\'\'d\';')
  assert.equal(await run('sql-minifier', "SELECT 'a'\n 'b';"), "SELECT 'a'\n'b';")
  assert.match(await run('sql-formatter', "SELECT 'a'\n 'b';"), /'a'\n\s*'b'/)
  assert.match(await run('sql-formatter', "SELECT $$a  b$$, 'a'\n 'b';", { dialect: 'postgresql' }),
    /\$\$a  b\$\$,\s*'a'\n\s*'b'/)
  assert.match(await run('sql-formatter', "SELECT some$valid$, 'a'\n 'b';", { dialect: 'postgresql' }),
    /some\$valid\$,\s*'a'\n\s*'b'/)
  await assert.rejects(run('sql-minifier', "SELECT 'unterminated"), /line 1/)
})

test('formats YAML without changing quoted values or block scalar content and reports positions', async () => {
  const yaml = await run('yaml-formatter', 'quoted: "a  b"\nitems: [1,2]\ncontent: |\n    one  two\n    three\n')
  assert.match(yaml, /quoted: "a  b"/)
  assert.match(yaml, /items: \[1, 2\]/)
  assert.match(yaml, /one  two/)
  await assert.rejects(run('yaml-formatter', 'bad: [1,2'), /line 1|1:|1, column/i)
  await assert.rejects(run('yaml-formatter', 'name: one\nname: two'), /line 2|2:|2, column/i)
})

test('formats well-formed XML structures and keeps mixed content and xml:space intact', async () => {
  assert.equal(await run('xml-formatter', '<root><item a=" > " /><item/></root>'),
    '<root>\n  <item a=" > " />\n  <item/>\n</root>\n')
  const mixed = '<root>part <b>x</b> <i>y</i> <![CDATA[<raw>  text]]></root>'
  assert.equal(await run('xml-formatter', mixed), mixed + '\n')
  const preserved = '<root xml:space="preserve"><a/><b/></root>'
  assert.equal(await run('xml-formatter', preserved), preserved + '\n')
  assert.match(await run('xml-validator', '<root xmlns:p="urn:test"><p:item/></root>'), /well-formed/i)
  await assert.rejects(run('xml-validator', '<r>\n<x></r>'), /2:\d+/)
  await assert.rejects(run('xml-validator', '<p:unbound/>'), /unbound/i)
})

test('formats and conservatively minifies HTML without touching text, raw bodies or attribute values', async () => {
  const source = '<span  title = "a  > b"  data-x = "a  b"  >a   b</span  ><pre>  keep\n  spaces</pre><script>let data = "<div   >";</script>'
  assert.equal(await run('html-minifier', source),
    '<span title="a  > b" data-x="a  b">a   b</span><pre>  keep\n  spaces</pre><script>let data = "<div   >";</script>')
  const formatted = await run('html-formatter', source)
  assert.match(formatted, /<span[\r\n]/)
  assert.match(formatted, /title="a  > b"[\r\n]/)
  assert.match(formatted, />a   b<\/span>/)
  assert.match(formatted, /<pre>  keep\n  spaces<\/pre>/)
  assert.match(formatted, /<script>let data = "<div   >";<\/script>/)
  assert.equal(await run('html-minifier', '<input  value=x/><input  value=y  />'),
    '<input value=x/><input value=y />')
  await assert.rejects(run('html-formatter', '<main>\n<div x="unfinished'), /2:\d+/)
})

test('formats and minifies CSS while preserving value, selector, and custom property whitespace', async () => {
  const source = 'a[href="x  y"]  b {\n  content : "a  b";\n  width: calc(1px + 2px);\n  --label:  x  y ;\n}'
  const formatted = await run('css-formatter', source)
  assert.match(formatted, /\n  content: ["']a  b["'];/)
  assert.match(formatted, /calc\(1px \+ 2px\)/)
  assert.match(formatted, /--label:  x  y ;/)
  assert.match(await run('css-formatter', 'a { --json: {"a":"b","c":"d"}; }'),
    /--json: {"a":"b","c":"d"};/)
  assert.equal(await run('css-minifier', source), 'a[href="x  y"]  b{content:"a  b";width:calc(1px + 2px);--label:  x  y ;}')
  await assert.rejects(run('css-minifier', 'a {\n color red\n}'), /2:\d+/)
})
