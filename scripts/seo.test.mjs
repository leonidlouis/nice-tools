import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { build } from 'esbuild'

const workspace = mkdtempSync(join(tmpdir(), 'nice-tools-seo-'))
const outfile = join(workspace, 'seo.cjs')
after(() => rmSync(workspace, { recursive: true, force: true }))
await build({
  stdin: {
    contents: `export * from './src/lib/seo'; export { TOOLS } from './src/lib/catalog'; export { default as sitemap } from './src/app/sitemap'`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile,
  alias: { '@': './src' },
  logLevel: 'error',
})

const { TOOLS, sitemap, toolMetadata, toolJsonLd, pageMetadata, jsonLdHtml, SITE_URL } = createRequire(import.meta.url)(outfile)

test('every tool page gets its own canonical, Open Graph and Twitter tags', () => {
  for (const tool of TOOLS) {
    const m = toolMetadata(tool.slug)
    assert.equal(m.alternates.canonical, tool.href)
    assert.equal(m.openGraph.url, tool.href)
    assert.equal(m.openGraph.title, m.title)
    assert.equal(m.twitter.title, m.title)
    assert.equal(m.openGraph.description, m.description)
    assert.ok(m.openGraph.images.length > 0, tool.slug)
    assert.equal(m.robots, undefined, `${tool.slug} must stay indexable`)
  }
})

test('tool titles and descriptions are unique across the catalog', () => {
  const seen = { title: new Map(), description: new Map() }
  for (const tool of TOOLS) {
    const m = toolMetadata(tool.slug)
    for (const key of ['title', 'description']) {
      const other = seen[key].get(m[key].toLowerCase())
      assert.ok(!other, `${tool.slug} repeats the ${key} of ${other}: ${m[key]}`)
      seen[key].set(m[key].toLowerCase(), tool.slug)
    }
  }
})

test('noindex pages keep following links', () => {
  assert.deepEqual(pageMetadata({ title: 'S', description: 'd', path: '/s', index: false }).robots, { index: false, follow: true })
})

test('sitemap lists each canonical URL once with no invented dates', () => {
  const entries = sitemap()
  const urls = entries.map((e) => e.url)
  assert.equal(new Set(urls).size, urls.length)
  assert.equal(urls[0], SITE_URL)
  assert.deepEqual(new Set(urls.slice(1)), new Set(TOOLS.map((t) => `${SITE_URL}${t.href}`)))
  for (const e of entries) assert.deepEqual(Object.keys(e), ['url'])
})

test('JSON-LD describes a free web app without ratings and cannot close its script tag', () => {
  const data = toolJsonLd('json-formatter')
  assert.equal(data['@type'], 'WebApplication')
  assert.equal(data.url, `${SITE_URL}/tools/json-formatter`)
  assert.equal(data.offers.price, '0')
  assert.equal(data.aggregateRating, undefined)
  assert.equal(data.review, undefined)
  assert.ok(!jsonLdHtml({ x: '</script><script>' }).includes('<'))
})
