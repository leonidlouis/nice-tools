import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const folder = mkdtempSync(join(tmpdir(), 'nice-tools-social-text-'))
after(() => rmSync(folder, { recursive: true, force: true }))
const outfile = join(folder, 'entry.mjs')
await build({
  stdin: { contents: `export * from './src/lib/social-text.ts'`, resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'error', alias: { '@': './src' },
})
const S = await import(pathToFileURL(outfile).href)
const run = (slug, values) => S.socialTextActions[slug].run({ values, files: {} })
const x = S.platform('x')

test('X weighting: Latin 1, CJK 2, emoji sequences 2, links 23, CRLF as one break', () => {
  assert.equal(S.measure('hello', x), 5)
  assert.equal(S.measure('日本語', x), 6)
  assert.equal(S.measure('café', x), 4)
  assert.equal(S.measure('café', x), 4, 'NFC folds the combining accent')
  assert.equal(S.measure('👩‍👩‍👧‍👦', x), 2, 'ZWJ family is one emoji')
  assert.equal(S.measure('🇫🇷', x), 2)
  assert.equal(S.measure('“quote” — ok', x), 12)
  assert.equal(S.measure('see https://example.com/a/very/long/path?with=query', x), 4 + 23)
  assert.equal(S.measure('a\r\nb', x), 3)
})

test('other platforms: graphemes for Bluesky, code points elsewhere, Mastodon links 23', () => {
  assert.equal(S.measure('👩‍👩‍👧‍👦', S.platform('bluesky')), 1)
  assert.equal(S.measure('👩‍👩‍👧‍👦', S.platform('instagram')), 7)
  assert.equal(S.measure('go https://example.com/xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx', S.platform('mastodon')), 3 + 23)
  const stats = S.textStats('Hi 👋🏽\n#one #One https://x.com/#frag')
  assert.deepEqual([stats.graphemes, stats.lines, stats.hashtags, stats.links], [34, 2, 1, 1])
})

test('character counter reports used, left and over, with optional custom limits', async () => {
  const out = await run('social-character-counter', { input: 'x'.repeat(290), platform: 'x' })
  assert.match(out.text, /X post: 290 \/ 280 · 10 over/)
  assert.match(out.summary, /Over the limit for X post/)
  const custom = await run('social-character-counter', { input: 'x'.repeat(290), platform: 'x', limit: '4000' })
  assert.match(custom.text, /290 \/ 4,000 · 3,710 left/)
  const all = await run('social-character-counter', { input: 'hello', platform: 'all' })
  assert.equal(all.text.split('\n').filter(l => / \/ /.test(l)).length, S.PLATFORMS.length)
  await assert.rejects(async () => run('social-character-counter', { input: 'a', platform: 'x', limit: '0' }), /limit/)
})

test('hashtag extraction dedupes case-insensitively and skips URL fragments, numbers and HTML entities', () => {
  assert.deepEqual(S.extractHashtags('Love #Café and #café, #2026, #ＪＰ #jp &#39; https://a.com/#top #日本 #trip!'), ['#Café', '#ＪＰ', '#日本', '#trip'])
})

test('hashtag formatter builds tags from phrases, cases them, dedupes and caps', async () => {
  const out = await run('hashtag-formatter', { input: 'summer sale 2026\nSummer Sale 2026, coffee time\n\n', casing: 'pascal', source: 'auto', separator: 'space' })
  assert.equal(out.text, '#SummerSale2026 #CoffeeTime')
  assert.match(out.summary, /2 hashtags · 1 duplicate/)
  const tags = await run('hashtag-formatter', { input: 'Great day #Beach #beach #SUN', casing: 'lower', separator: 'newline', max: '1' })
  assert.equal(tags.text, '#beach')
})

test('caption formatter keeps spacing with a filler and moves hashtags to the end once', async () => {
  const input = 'First line  \r\n\r\n\r\n\r\nSecond #fun\n#Fun #travel\n'
  const out = await run('caption-formatter', { input, platform: 'instagram', spacing: 'keep-spacing', hashtags: 'end' })
  assert.equal(out.text, `First line\n${S.BLANK_LINE_FILLER}\nSecond\n${S.BLANK_LINE_FILLER}\n#fun #travel`)
  assert.match(out.summary, /Instagram caption: \d+ \/ 2,200/)
})

test('line break formatter: tidy, unwrap, remove blank and single line', async () => {
  const input = '  One\nwrapped line\n\n\n\nTwo  \n\n'
  assert.equal((await run('line-break-formatter', { input, mode: 'tidy' })).text, '  One\nwrapped line\n\nTwo')
  assert.equal((await run('line-break-formatter', { input, mode: 'unwrap' })).text, 'One wrapped line\n\nTwo')
  assert.equal((await run('line-break-formatter', { input, mode: 'remove-blank', trim: 'true' })).text, 'One\nwrapped line\nTwo')
  assert.equal((await run('line-break-formatter', { input, mode: 'single-line' })).text, 'One wrapped line Two')
})

const essay = [
  'Shipping small changes is a habit. 🚀 Each one is easy to review, easy to revert and easy to explain to someone new.',
  'Big changes hide bugs.\nThey also hide good ideas, because nobody reads past the first screen of a diff.',
  'Read more at https://example.com/a/really/long/link/that/should/never/be/split/across/two/posts/at/all',
  '日本語の文章も正しく数えます。'.repeat(8),
  'Supercalifragilisticexpialidocious'.repeat(12),
].join('\n\n')

test('thread splitter: every post fits with its number, links stay whole, text survives', () => {
  for (const [id, limit] of [['x', 280], ['bluesky', 300], ['x', 60]]) {
    const p = S.platform(id)
    const posts = S.splitThread(essay, { limit, platform: p, numbering: 'slash' })
    assert.ok(posts.length > 1)
    posts.forEach((post, i) => {
      assert.ok(S.measure(post, p) <= limit, `${id} ${limit} post ${i + 1}: ${S.measure(post, p)}`)
      assert.ok(post.endsWith(` ${i + 1}/${posts.length}`))
    })
    assert.ok(posts.some(post => post.includes('https://example.com/a/really/long/link/that/should/never/be/split/across/two/posts/at/all')))
    const joined = posts.map(post => post.replace(/ \d+\/\d+$/, '')).join('').replace(/\s+/g, '')
    assert.equal(joined, essay.replace(/\s+/g, ''))
  }
})

test('thread splitter prefers paragraph breaks, keeps inner line breaks and numbers ten-plus posts', () => {
  const posts = S.splitThread(essay, { limit: 280, platform: x, numbering: 'none' })
  assert.equal(posts[0], essay.split('\n\n').slice(0, 3).join('\n\n'), 'whole paragraphs, inner line break kept')
  const many = S.splitThread('word '.repeat(400), { limit: 30, platform: x, numbering: 'paren' })
  assert.ok(many.length >= 100)
  for (const post of many) assert.ok(S.measure(post, x) <= 30)
  assert.ok(many.at(-1).endsWith(`(${many.length}/${many.length})`))
  assert.deepEqual(S.splitThread('short', { limit: 280, platform: x, numbering: 'slash' }), ['short'])
  assert.deepEqual(S.splitThread('  \n ', { limit: 280, platform: x, numbering: 'slash' }), [])
})

test('thread splitter action summarises and rejects tiny limits', async () => {
  const out = await run('thread-splitter', { input: essay, platform: 'x', numbering: 'slash' })
  assert.match(out.summary, /^\d+ posts · longest \d+ \/ 280/)
  await assert.rejects(async () => run('thread-splitter', { input: essay, platform: 'x', limit: '5' }), /at least 20/)
})
