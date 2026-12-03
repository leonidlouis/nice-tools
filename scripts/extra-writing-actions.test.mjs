import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const workspace = mkdtempSync(join(tmpdir(), 'nice-tools-extra-writing-'))
const outfile = join(workspace, 'actions.mjs')
after(() => rmSync(workspace, { recursive: true, force: true }))
await build({
  entryPoints: ['src/lib/extra-writing-actions.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile,
})
const { extraWritingActions } = await import(pathToFileURL(outfile).href)
const run = async (slug, input, values = {}) => {
  const action = extraWritingActions[slug]
  assert.ok(action, `Missing action for ${slug}`)
  return action.run({ values: { input, ...values }, files: {} })
}

test('word wrap counts graphemes and preserves blank lines and line endings', async () => {
  const input = '👩‍💻 café noir\r\n\r\nabcdefgh i\r\n'
  assert.equal((await run('wrap-text', input, { width: '6' })).text, '👩‍💻 café\r\nnoir\r\n\r\nabcdefgh\r\ni\r\n')
  await assert.rejects(run('wrap-text', 'two words', { width: '2.5' }), /whole number/)
})

test('unwrap joins hard-wrapped lines and keeps exact paragraph breaks', async () => {
  const input = '  First line  \r\n  second line\r\n \r\nThird line\rfourth line\n'
  assert.equal((await run('unwrap-paragraphs', input)).text, '  First line second line\r\n \r\nThird line fourth line\n')
})

test('dedent removes only shared whitespace and preserves deeper indentation', async () => {
  const input = '\t  first\r\n\t    second\n\t\r\t  third\n'
  assert.equal((await run('dedent-text', input)).text, 'first\r\n  second\n\rthird\n')
  assert.equal((await run('dedent-text', '  first\n\tsecond')).text, '  first\n\tsecond')
})

test('prefix and suffix apply to actual lines, including interior blank lines', async () => {
  const input = 'one\r\n\ntwo\r'
  assert.equal((await run('prefix-suffix-lines', input, { prefix: '[', suffix: ']' })).text, '[one]\r\n[]\n[two]\r')
  assert.equal((await run('prefix-suffix-lines', '', { prefix: '[' })).text, '')
})

test('line audit reports one-based line numbers and counts whole graphemes', async () => {
  const result = await run('line-length-audit', '👩‍💻ab\r\n12345\r\n\rtoo long\n', { width: '4' })
  assert.equal(result.text, 'Line 2: 5 characters\nLine 4: 8 characters')
  assert.equal(result.summary, '2 lines exceed 4 characters.')
  assert.match((await run('line-length-audit', 'short', { width: '5' })).summary, /no lines/i)
})

test('line search preserves source text and deduplicates overlapping context', async () => {
  const input = 'Before\r\nCafé\r\nBetween\r\nCAFE\u0301\r\nAfter\r\nSkip\r\nSkip\r\nOther\r\nCafé'
  const result = await run('find-lines-with-context', input, { query: 'café', context: '1' })
  assert.equal(result.text, '1- Before\n2: Café\n3- Between\n4: CAFE\u0301\n5- After\n…\n8- Other\n9: Café')
  assert.equal(result.summary, '3 lines matched.')
  assert.equal((await run('find-lines-with-context', input, { query: 'café', matchCase: 'true' })).text, '')
})

test('delimiter extraction matches literal pairs, keeps empty matches and ignores an unmatched tail', async () => {
  const input = 'before [.*]one\r\ntwo($) [.*]($) [.*]three($) [.*]lost'
  const result = await run('extract-between-delimiters', input, { start: '[.*]', end: '($)' })
  assert.equal(result.text, 'one\r\ntwo\n\nthree')
  assert.equal(result.summary, '3 matches found.')
  await assert.rejects(run('extract-between-delimiters', input, { start: '[.*]', end: '' }), /both delimiters/i)
})

test('footnote checker reports missing, duplicate and unused labels while ignoring Markdown examples', async () => {
  const input = [
    'Good **[^NOTE]**, missing [^gone], and missing [^gone] again.',
    'Literal `[^inline]` and escaped \\[^escaped].',
    '[^note]: A footnote with a continuation.',
    '    A mention of [^other].',
    '    ~~~md',
    '    [^footnote-code]',
    '    ~~~',
    '[^Note]: A duplicate.',
    '[^other]: In use.',
    '[^unused]:',
    '',
    '~~~md',
    '[^code]: [^fake]',
    '~~~',
    '',
    '    [^indented]: another code example',
    '<!-- [^hidden] -->',
  ].join('\r\n')
  const result = await run('markdown-footnote-checker', input)
  assert.equal(result.text, 'Missing definitions: [^gone]\nDuplicate definitions: [^note] (2)\nUnused definitions: [^unused]')
  assert.equal((await run('markdown-footnote-checker', 'See [^a].\n\n[^a]: Found.')).text, 'No footnote issues found.')
})

test('heading checker includes ATX and setext headings and identifies real level skips', async () => {
  const input = '# **Title**\r\n\r\n~~~md\r\n## Fake\r\n~~~\r\n\r\n### Detail\r\n\r\nBack\r\n----\r\n#### Jump'
  const result = await run('markdown-heading-checker', input)
  assert.equal(result.text, 'H1 Title\n    H3 Detail (skips H2)\n  H2 Back\n      H4 Jump (skips H3)')
  assert.equal(result.summary, '4 headings, 2 skipped levels.')
  assert.match((await run('markdown-heading-checker', '## Opening')).text, /skips H1/)
})

test('task summary counts nested and ordered tasks and lists only open tasks', async () => {
  const input = [
    '- [ ] **Plan** the work', '  - [x] Draft it', '  - [ ] Review it', '1. [X] Submit', '',
    '> - [ ] Verify', '', '```md', '- [ ] Fake', '```', '`- [x] Fake`', '- [ ]not a marker',
  ].join('\r')
  const result = await run('markdown-task-summary', input)
  assert.equal(result.text, 'Checked: 2\nUnchecked: 3\n\nOpen tasks\n- **Plan** the work\n- Review it\n- Verify')
})

test('reports excessive Markdown nesting without exposing a parser stack error', async () => {
  await assert.rejects(run('markdown-heading-checker', `${'> '.repeat(25_000)}# Heading`), /too deeply nested/i)
})

test('name initials preserve combining marks and handle multiple Unicode names', async () => {
  const input = 'e\u0301lodie Jean-Luc O’Neill\r\n\r\n李 小龍\nόλγα Παππά\n'
  assert.equal((await run('name-initials', input)).text, 'E\u0301JLO\r\n\r\n李小\nΌΠ\n')
})

test('Morse encodes and decodes International Morse with accented e and punctuation', async () => {
  const encoded = await run('morse-code', 'SOS 2?\r\nÉ / @')
  assert.equal(encoded.text, '... --- ... / ..--- ..--..\r\n..-.. / -..-. / .--.-.')
  assert.equal((await run('morse-code', encoded.text, { mode: 'Decode' })).text, 'SOS 2?\r\nÉ / @')
  assert.equal((await run('morse-code', '··· −−− ···   .−', { mode: 'Decode' })).text, 'SOS A')
  await assert.rejects(run('morse-code', 'a🙂'), /unsupported character/i)
  await assert.rejects(run('morse-code', '... .-.-.-.-', { mode: 'Decode' }), /unknown Morse/i)
})

test('input and expanding output are bounded', async () => {
  await assert.rejects(run('unwrap-paragraphs', 'x'.repeat(100_001)), /input.*100,000/i)
  await assert.rejects(run('prefix-suffix-lines', 'x\n'.repeat(20_000), { prefix: 'a'.repeat(100) }), /output.*500,000/i)
})
