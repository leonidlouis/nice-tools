import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { parse } from 'parse5'
import { SaxesParser } from 'saxes'

const folder = mkdtempSync(join(tmpdir(), 'extra-web-actions-'))
const outfile = join(folder, 'actions.mjs')
after(() => rmSync(folder, { recursive: true, force: true }))
await build({
  entryPoints: ['src/lib/extra-web-actions.ts'],
  bundle: true,
  outfile,
  format: 'esm',
  platform: 'node',
})
const { extraWebActions } = await import(pathToFileURL(outfile).href)

const slugs = [
  'open-graph-tags', 'json-ld-breadcrumbs', 'robots-txt-generator', 'sitemap-builder',
  'srcset-builder', 'email-mailto-builder', 'svg-viewbox-calculator', 'color-composite',
  'color-mix', 'css-focus-ring', 'css-logical-properties', 'object-fit-calculator',
]

async function run(slug, overrides = {}) {
  const action = extraWebActions[slug]
  const values = Object.fromEntries(action.fields.map(field => [field.name, field.initial ?? '']))
  return action.run({ values: { ...values, ...overrides }, files: {} })
}

test('all 12 actions produce downloadable results using their workspace defaults', async () => {
  assert.deepEqual(Object.keys(extraWebActions).sort(), [...slugs].sort())
  for (const slug of slugs) {
    const { text, extension } = await run(slug)
    assert.ok(text.trim(), slug)
    assert.ok(extension, slug)
  }
})

test('Open Graph emits SEO, Open Graph and Twitter tags with escaped text and attributes', async () => {
  const title = 'Studio "A" & </title><script>hi</script>'
  const description = 'Work" onload="test()'
  const url = 'https://example.com/?a=1&b=2'
  const image = 'https://example.com/social.png'
  const { text, extension } = await run('open-graph-tags', { title, description, url, image, imageAlt: 'A & B' })
  const head = parse(text).childNodes.find(node => node.tagName === 'html').childNodes.find(node => node.tagName === 'head')
  const meta = Object.fromEntries(head.childNodes.filter(node => node.tagName === 'meta').map(node => {
    const attributes = Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]))
    return [attributes.name ?? attributes.property, attributes.content]
  }))
  assert.equal(extension, 'html')
  assert.equal(head.childNodes.find(node => node.tagName === 'title').childNodes[0].value, title)
  assert.equal(head.childNodes.find(node => node.tagName === 'link').attrs.find(attr => attr.name === 'href').value, url)
  assert.equal(meta.description, description)
  assert.equal(meta['og:description'], description)
  assert.equal(meta['og:type'], 'website')
  assert.equal(meta['og:title'], title)
  assert.equal(meta['og:url'], url)
  assert.equal(meta['og:image'], image)
  assert.equal(meta['og:image:alt'], 'A & B')
  assert.equal(meta['twitter:card'], 'summary_large_image')
  assert.equal(meta['twitter:image'], image)
  assert.doesNotMatch(text, /<script>| onload="/)
  await assert.rejects(run('open-graph-tags', { image: '/preview.png' }), /image URL/i)
  await assert.rejects(run('open-graph-tags', { url: 'https://user:pass@example.com/' }), /page URL/i)
  await assert.rejects(run('open-graph-tags', { url: 'javascript:alert(1)' }), /page URL/i)
  await assert.rejects(run('open-graph-tags', { url: 'https://example.com/#section' }), /fragment/i)
  await assert.rejects(run('open-graph-tags', { title: ' ' }), /title/i)
})

test('breadcrumbs preserve the supplied order and labels in standalone JSON-LD', async () => {
  const { text, extension } = await run('json-ld-breadcrumbs', {
    entries: 'Home | https://example.com/\r\n\r\n</script> Café | https://example.com/café',
  })
  assert.equal(extension, 'json')
  assert.doesNotMatch(text, /<\/script>/i)
  assert.deepEqual(JSON.parse(text), {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://example.com/' },
      { '@type': 'ListItem', position: 2, name: '</script> Café', item: 'https://example.com/caf%C3%A9' },
    ],
  })
  await assert.rejects(run('json-ld-breadcrumbs', { entries: 'Home | https://example.com/' }), /at least two/i)
  await assert.rejects(run('json-ld-breadcrumbs', { entries: 'Home | https://example.com/\n | https://example.com/two' }), /label/i)
  await assert.rejects(run('json-ld-breadcrumbs', { entries: 'Home | https://example.com/\nShop | /shop' }), /URL/i)
})

test('robots.txt supports grouped agents, path patterns, an open group and a sitemap', async () => {
  const { text, extension } = await run('robots-txt-generator', {
    agents: 'Googlebot, Bingbot', allow: '/docs/public$', disallow: '/docs/\n/*.zip$',
    sitemap: 'https://example.com/sitemap.xml',
  })
  assert.equal(extension, 'txt')
  assert.equal(text, 'User-agent: Googlebot\nUser-agent: Bingbot\nAllow: /docs/public$\nDisallow: /docs/\nDisallow: /*.zip$\n\nSitemap: https://example.com/sitemap.xml\n')
  assert.equal((await run('robots-txt-generator', { agents: '*', allow: '', disallow: '', sitemap: '' })).text,
    'User-agent: *\nDisallow:\n')
  await assert.rejects(run('robots-txt-generator', { agents: '*\nDisallow: /' }), /agent/i)
  await assert.rejects(run('robots-txt-generator', { disallow: '/hidden#comment' }), /path/i)
  await assert.rejects(run('robots-txt-generator', { allow: 'https://example.com/' }), /path/i)
  await assert.rejects(run('robots-txt-generator', { sitemap: '/sitemap.xml' }), /sitemap/i)
})

test('sitemap is valid XML with canonical URLs, escaped queries and optional real dates', async () => {
  const { text, extension } = await run('sitemap-builder', {
    entries: 'HTTPS://Example.com:443/?x=1&y=2 | 2024-02-29\nhttps://example.com/café',
  })
  const tags = []
  const values = []
  const xml = new SaxesParser({ xmlns: true })
  xml.on('opentag', ({ local, uri }) => tags.push([local, uri]))
  xml.on('text', value => { if (value.trim()) values.push(value) })
  xml.write(text).close()
  assert.equal(extension, 'xml')
  assert.deepEqual(tags.map(([local]) => local), ['urlset', 'url', 'loc', 'lastmod', 'url', 'loc'])
  assert.ok(tags.every(([, uri]) => uri === 'http://www.sitemaps.org/schemas/sitemap/0.9'))
  assert.deepEqual(values, ['https://example.com/?x=1&y=2', '2024-02-29', 'https://example.com/caf%C3%A9'])
  for (const second of ['http://example.com/other', 'https://example.com:444/other', 'https://other.example/']) {
    await assert.rejects(run('sitemap-builder', { entries: 'https://example.com/\n' + second }), /same origin/i)
  }
  await assert.rejects(run('sitemap-builder', { entries: 'https://example.com/ | 2025-02-29' }), /lastmod/i)
  await assert.rejects(run('sitemap-builder', { entries: 'https://example.com/#' }), /fragment/i)
  await assert.rejects(run('sitemap-builder', { entries: 'https://example.com\nhttps://example.com/' }), /duplicate/i)
  await assert.rejects(run('sitemap-builder', { entries: '/relative' }), /URL/i)
})

test('srcset emits ordered width descriptors, a fallback and escaped HTML', async () => {
  const { text, extension } = await run('srcset-builder', {
    candidates: '/large.jpg 1280w\n/images/small.jpg?x=1&y=2 640',
    sizes: '(max-width: 600px) 100vw, 600px',
    alt: 'An "image" & <friends>',
  })
  const img = parse(text).childNodes.find(node => node.tagName === 'html').childNodes.find(node => node.tagName === 'body').childNodes[0]
  assert.equal(extension, 'html')
  assert.equal(img.tagName, 'img')
  assert.deepEqual(Object.fromEntries(img.attrs.map(({ name, value }) => [name, value])), {
    src: '/images/small.jpg?x=1&y=2',
    srcset: '/images/small.jpg?x=1&y=2 640w, /large.jpg 1280w',
    sizes: '(max-width: 600px) 100vw, 600px',
    alt: 'An "image" & <friends>',
  })
  assert.match((await run('srcset-builder', { sizes: '', alt: '' })).text, /sizes="100vw" alt=""/)
  for (const candidates of ['a.jpg 0', 'a.jpg 12.5', 'a.jpg 640\nb.jpg 640', 'javascript:alert(1) 640', 'img.jpg, 640', '//example.com/img.jpg 640']) {
    await assert.rejects(run('srcset-builder', { candidates }), /width|URL/i)
  }
  for (const sizes of ['50%', '100vw" onclick="evil()', '(max-width: 600px) 100vw', '100vw,']) {
    await assert.rejects(run('srcset-builder', { sizes }), /sizes/i)
  }
})

test('mailto builds a URI with encoded recipients, headers and CRLF body lines', async () => {
  const { text, extension } = await run('email-mailto-builder', {
    recipients: 'team+site@example.com, a?b@example.org\nother@example.net',
    subject: 'Café & tea? 100%',
    body: 'First line\nSecond line\r\nThird & last',
  })
  assert.equal(extension, 'txt')
  assert.equal(text, 'mailto:team%2Bsite@example.com,a%3Fb@example.org,other@example.net?subject=Caf%C3%A9%20%26%20tea%3F%20100%25&body=First%20line%0D%0ASecond%20line%0D%0AThird%20%26%20last')
  assert.equal((await run('email-mailto-builder', { recipients: 'a@example.org', subject: '', body: '' })).text, 'mailto:a@example.org')
  for (const recipients of ['Jane <a@example.org>', 'a..b@example.org', 'a@example..org', 'a@-example.org', 'a@K.example', 'a@example.org,']) {
    await assert.rejects(run('email-mailto-builder', { recipients }), /recipient/i)
  }
  await assert.rejects(run('email-mailto-builder', { subject: 'Hello\r\nBcc: other@example.org' }), /subject/i)
})

test('SVG output uses source coordinates and reports how they map into the display', async () => {
  const inputs = { minX: '-10', minY: '5', sourceWidth: '100', sourceHeight: '100', displayWidth: '400', displayHeight: '200' }
  const { text, summary, extension } = await run('svg-viewbox-calculator', { ...inputs, fit: 'meet' })
  assert.equal(extension, 'svg')
  assert.match(text, /width="400" height="200" viewBox="-10 5 100 100" preserveAspectRatio="xMidYMid meet"/)
  assert.match(summary, /\(120, -10\)/)
  assert.match((await run('svg-viewbox-calculator', { ...inputs, fit: 'slice' })).summary, /\(40, -120\)/)
  assert.match((await run('svg-viewbox-calculator', { ...inputs, fit: 'none' })).text, /preserveAspectRatio="none"/)
  await assert.rejects(run('svg-viewbox-calculator', { sourceWidth: '0' }), /source width/i)
  await assert.rejects(run('svg-viewbox-calculator', { minY: 'Infinity' }), /min y/i)
  await assert.rejects(run('svg-viewbox-calculator', { fit: 'bad' }), /scaling/i)
})

test('source-over color compositing accounts for foreground alpha and requires an opaque backdrop', async () => {
  assert.match((await run('color-composite', { foreground: 'rgba(255, 0, 0, 0.5)', background: '#00f' })).text, /^HEX: #800080\b/)
  assert.match((await run('color-composite', { foreground: 'transparent', background: '#123456' })).text, /^HEX: #123456\b/)
  assert.match((await run('color-composite', { foreground: '#abc', background: '#123456' })).text, /^HEX: #aabbcc\b/)
  await assert.rejects(run('color-composite', { background: '#fff8' }), /opaque/i)
  await assert.rejects(run('color-composite', { foreground: 'no such color' }), /foreground/i)
})

test('color mixing distinguishes sRGB, linear-light sRGB and OKLab and premultiplies alpha', async () => {
  const input = { first: '#000', second: '#fff', weight: '50' }
  assert.match((await run('color-mix', { ...input, space: 'sRGB' })).text, /#808080\b/)
  assert.match((await run('color-mix', { ...input, space: 'Linear sRGB' })).text, /#bcbcbc\b/)
  assert.match((await run('color-mix', { ...input, space: 'OKLab' })).text, /#636363\b/)
  assert.match((await run('color-mix', { ...input, first: 'transparent', second: '#f00', space: 'sRGB' })).text, /#ff000080\b/)
  assert.match((await run('color-mix', { ...input, weight: '0', space: 'OKLab' })).text, /#000000\b/)
  assert.match((await run('color-mix', { ...input, weight: '100', space: 'OKLab' })).text, /#ffffff\b/)
  await assert.rejects(run('color-mix', { weight: '101' }), /weight/i)
  await assert.rejects(run('color-mix', { space: 'unknown' }), /color space/i)
  await assert.rejects(run('color-mix', { second: '' }), /second color/i)
})

test('focus-visible uses the selected ring, reports contrast and supports forced colors', async () => {
  const out = await run('css-focus-ring', { color: 'navy', background: '#fff', width: '3', offset: '1.5' })
  assert.equal(out.extension, 'css')
  assert.match(out.text, /:focus-visible \{\n  outline: 3px solid #000080;\n  outline-offset: 1.5px;/)
  assert.match(out.text, /@media \(forced-colors: active\) \{\n  :focus-visible \{\n    outline-color: Highlight;/)
  assert.match(out.summary, /contrast/i)
  assert.match((await run('css-focus-ring', { color: '#777', background: '#777' })).summary, /below 3:1/i)
  await assert.rejects(run('css-focus-ring', { color: 'transparent' }), /opaque/i)
  await assert.rejects(run('css-focus-ring', { color: 'red; color: blue' }), /ring color/i)
  await assert.rejects(run('css-focus-ring', { width: '1' }), /width/i)
  await assert.rejects(run('css-focus-ring', { offset: '0; color: red' }), /offset/i)
})

test('logical CSS emits only supplied properties and applies property-specific value rules', async () => {
  const input = { blockStart: '1rem', blockEnd: '', inlineStart: '-2px', inlineEnd: 'auto' }
  const margin = await run('css-logical-properties', { ...input, property: 'margin' })
  assert.equal(margin.extension, 'css')
  assert.equal(margin.text, 'margin-block-start: 1rem;\nmargin-inline-start: -2px;\nmargin-inline-end: auto;')
  assert.equal((await run('css-logical-properties', { ...input, property: 'inset' })).text.split('\n')[2], 'inset-inline-end: auto;')
  assert.equal((await run('css-logical-properties', { ...input, property: 'padding', inlineStart: '0', inlineEnd: '10%' })).text.split('\n')[2], 'padding-inline-end: 10%;')
  await assert.rejects(run('css-logical-properties', { ...input, property: 'padding' }), /padding|inline start/i)
  await assert.rejects(run('css-logical-properties', { ...input, blockStart: '0; color: red' }), /block start/i)
  await assert.rejects(run('css-logical-properties', { ...input, blockStart: '20' }), /block start/i)
  await assert.rejects(run('css-logical-properties', { ...input, blockStart: '', inlineStart: '', inlineEnd: '' }), /at least one/i)
})

test('object-fit calculates cover crop and contain spacing with independent axis alignment', async () => {
  const input = { sourceWidth: '200', sourceHeight: '100', boxWidth: '100', boxHeight: '100', alignX: '75', alignY: '25' }
  const cover = await run('object-fit-calculator', { ...input, fit: 'cover' })
  assert.match(cover.text, /Rendered size: 200 × 100 px/)
  assert.match(cover.text, /Position in box: \(-75, 0\) px/)
  assert.match(cover.text, /Visible source rectangle: 100 × 100 px at \(75, 0\)/)
  assert.match(cover.text, /object-position: 75% 25%;/)
  const contain = await run('object-fit-calculator', { ...input, fit: 'contain' })
  assert.match(contain.text, /Rendered size: 100 × 50 px/)
  assert.match(contain.text, /Position in box: \(0, 12\.5\) px/)
  assert.match(contain.text, /Visible source rectangle: 200 × 100 px at \(0, 0\)/)
  assert.match((await run('object-fit-calculator', { ...input, sourceHeight: '400', fit: 'cover' })).text,
    /Visible source rectangle: 200 × 200 px at \(0, 50\)/)
  await assert.rejects(run('object-fit-calculator', { boxHeight: '-1' }), /box height/i)
  await assert.rejects(run('object-fit-calculator', { alignX: '-1' }), /horizontal alignment/i)
  await assert.rejects(run('object-fit-calculator', { fit: 'fill' }), /fit/i)
})
