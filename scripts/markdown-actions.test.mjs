import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

// Markdown rendering and sanitizing need a real browser DOM; everything else here runs in Node.
const workspace = mkdtempSync(join(tmpdir(), 'nice-tools-markdown-'))
after(() => rmSync(workspace, { recursive: true, force: true }))

async function load(entry, name) {
  const outfile = join(workspace, `${name}.mjs`)
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'warning' })
  return import(pathToFileURL(outfile).href)
}

const { markdownActions } = await load('src/lib/markdown-tool-actions.ts', 'markdown')
const { textExtractionActions } = await load('src/lib/text-extraction-actions.ts', 'extraction')
const actions = { ...markdownActions, ...textExtractionActions }
const run = (slug, values) => actions[slug].run({ values, files: {} })

const slugs = [
  'markdown-editor', 'markdown-preview', 'markdown-to-html', 'html-to-markdown', 'markdown-toc', 'markdown-link-extractor',
  'markdown-formatter', 'markdown-diff', 'extract-urls', 'extract-emails', 'extract-hashtags', 'extract-mentions',
  'case-converter', 'camel-case', 'pascal-case', 'snake-case', 'kebab-case', 'slug-generator', 'lorem-ipsum',
  'extract-numbers', 'extract-phone-numbers', 'constant-case', 'dot-case', 'path-case', 'lowercase', 'uppercase',
  'title-case', 'sentence-case',
]

test('registers exactly the 28 Wave 2 Markdown, case and extraction slugs', () => {
  assert.deepEqual(Object.keys(actions).sort(), [...slugs].sort())
  for (const slug of slugs) assert.ok(actions[slug].fields.length > 0, slug)
})

test('builds a nested TOC with GitHub anchors, skipping code fences and numbering repeats', async () => {
  const markdown = '# Intro **bold**\n\n```\n# not a heading\n```\n\n## Café & Crème\n\n## Intro bold\n\n### `code` [link](./a.md)\n'
  assert.equal((await run('markdown-toc', { input: markdown })).text, [
    '- [Intro bold](#intro-bold)',
    '  - [Café & Crème](#café--crème)',
    '  - [Intro bold](#intro-bold-1)',
    '    - [code link](#code-link)',
  ].join('\n'))
  await assert.rejects(async () => run('markdown-toc', { input: markdown, min: '3', max: '2' }), /level/)
})

test('extracts inline, auto, reference and image links with duplicates handled', async () => {
  const markdown = 'See [docs](https://ex.com/d) and <https://auto.link>.\n\n![logo](https://img.cdn/x.png)\n\n[ref]: https://ref.example\n\nUse [the ref][ref] and [again](https://ex.com/d).'
  const links = await run('markdown-link-extractor', { input: markdown })
  assert.equal(links.text, 'https://ex.com/d\nhttps://auto.link\nhttps://ref.example')
  assert.equal(links.summary, '4 found, 3 unique.')
  const all = await run('markdown-link-extractor', { input: markdown, images: 'true', unique: 'false', format: 'tsv' })
  assert.equal(all.text.split('\n').length, 5)
  assert.match(all.text, /^logo\thttps:\/\/img\.cdn\/x\.png$/mu)
})

test('converts HTML to Markdown without scripts or styles, keeping tables and task lists', async () => {
  const html = '<h1>T</h1><script>alert(1)</script><style>p{}</style><p>Hi <del>x</del> <a href="https://a.b">l</a></p>' +
    '<table><thead><tr><th>A</th><th>B|c</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>' +
    '<ul><li><input type="checkbox" checked> done</li><li>two<ul><li>nested</li></ul></li></ul><ol start="3"><li>c</li></ol>'
  assert.equal((await run('html-to-markdown', { input: html })).text, [
    '# T', '', 'Hi ~~x~~ [l](https://a.b)', '', '| A | B\\|c |', '| --- | --- |', '| 1 | 2 |', '',
    '- [x] done', '- two', '  - nested', '', '3. c',
  ].join('\n'))
})

test('formats Markdown and can ignore formatting-only differences in a diff', async () => {
  const formatted = await run('markdown-formatter', { input: '#  Title\n*  a\n*  b\n', wrap: 'preserve' })
  assert.equal(formatted.text, '# Title\n\n- a\n- b\n')
  const raw = await run('markdown-diff', { input: '# A\n* x', comparison: '# A\n- x' })
  assert.equal(raw.text, '  # A\n- * x\n+ - x')
  const normalized = await run('markdown-diff', { input: '# A\n* x', comparison: '# A\n- x', normalize: 'true' })
  assert.equal(normalized.summary, 'No differences.')
})

test('converts identifiers and phrases between case styles, keeping accents and dropping emoji', async () => {
  const input = 'XMLHttpRequest fooBar_baz-qux Ünïcode 👋\nsecond line v2Api'
  const expected = {
    'camel-case': 'xmlHttpRequestFooBarBazQuxÜnïcode\nsecondLineV2Api',
    'pascal-case': 'XmlHttpRequestFooBarBazQuxÜnïcode\nSecondLineV2Api',
    'snake-case': 'xml_http_request_foo_bar_baz_qux_ünïcode\nsecond_line_v2_api',
    'kebab-case': 'xml-http-request-foo-bar-baz-qux-ünïcode\nsecond-line-v2-api',
    'constant-case': 'XML_HTTP_REQUEST_FOO_BAR_BAZ_QUX_ÜNÏCODE\nSECOND_LINE_V2_API',
    'dot-case': 'xml.http.request.foo.bar.baz.qux.ünïcode\nsecond.line.v2.api',
    'path-case': 'xml/http/request/foo/bar/baz/qux/ünïcode\nsecond/line/v2/api',
  }
  for (const [slug, text] of Object.entries(expected)) assert.equal((await run(slug, { input })).text, text, slug)
  assert.equal((await run('uppercase', { input: 'straße é 👋' })).text, 'STRASSE É 👋')
  assert.equal((await run('lowercase', { input: 'ÉCOLE 👋' })).text, 'école 👋')
  assert.equal((await run('title-case', { input: "the lord of the rings: don't stop éLAN" })).text, "The Lord of the Rings: Don't Stop Élan")
  assert.equal((await run('sentence-case', { input: 'HELLO THERE. i think SO!\nnew line' })).text, 'Hello there. I think so!\nNew line')
  assert.equal((await run('case-converter', { input: 'hello world', style: 'snake-case' })).text, 'hello_world')
  assert.equal((await run('camel-case', { input: '' })).text, '')
})

test('generates transliterated slugs and lorem ipsum of the requested size', async () => {
  assert.equal((await run('slug-generator', { input: "Crème Brûlée & Straße — Ærø's 中文!\n  Hello   World  " })).text, 'creme-brulee-and-strasse-aeros\nhello-world')
  assert.equal((await run('slug-generator', { input: 'Crème 中文', ascii: 'false', separator: 'underscore' })).text, 'creme_中文')
  const words = await run('lorem-ipsum', { count: '12', unit: 'words' })
  assert.match(words.text, /^Lorem ipsum dolor sit amet\b/u)
  assert.equal(words.text.split(' ').length, 12)
  const paragraphs = await run('lorem-ipsum', { count: '3', unit: 'paragraphs' })
  assert.equal(paragraphs.text.split('\n\n').length, 3)
  await assert.rejects(async () => run('lorem-ipsum', { count: '0' }), /whole number/)
})

test('extracts URLs, emails, hashtags and mentions with accents, emoji and duplicates', async () => {
  const text = 'See https://example.com/a_(b)). and www.café.fr/x, mail Zoë@exämple.co.uk or zoë@EXÄMPLE.co.uk. ' +
    '#Café #café #123 url#frag 🎉#party @jöhn_doe me@site.com @Jöhn_Doe 👋'
  assert.equal((await run('extract-urls', { input: text })).text, 'https://example.com/a_(b)\nwww.café.fr/x')
  assert.equal((await run('extract-emails', { input: text })).text, 'Zoë@exämple.co.uk\nme@site.com')
  const tags = await run('extract-hashtags', { input: text })
  assert.equal(tags.text, '#Café\n#party')
  assert.equal(tags.summary, '3 hashtags found, 2 unique.')
  assert.equal((await run('extract-hashtags', { input: text, unique: 'false' })).text, '#Café\n#café\n#party')
  assert.equal((await run('extract-mentions', { input: text })).text, '@jöhn_doe')
  const empty = await run('extract-emails', { input: 'nothing here' })
  assert.deepEqual([empty.text, empty.summary], ['', 'No email addresses found.'])
})

test('extracts numbers and phone numbers without treating dates or identifiers as phones', async () => {
  const numbers = await run('extract-numbers', { input: 'Pay -3.5, 1,234.56 or 1e10 for v2 and 4 4' })
  assert.equal(numbers.text, '-3.5\n1,234.56\n1e10\n4\n4')
  const phones = await run('extract-phone-numbers', { input: 'Call +1 (555) 123-4567 or 555.123.4567, +442071234567, not 2024-01-15 or order 12345. Again +1 555 123 4567' })
  assert.equal(phones.text, '+1 (555) 123-4567\n555.123.4567\n+442071234567')
})
