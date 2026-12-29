import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { beforeEach, test } from 'node:test'
import { build } from 'esbuild'

const { outputFiles } = await build({
  stdin: {
    contents: `
      export * from './src/lib/tool-library'
      export { TOOLS, currentPath, getTool } from './src/lib/catalog'
      export { analyticsPath } from './src/lib/analytics-events'
      export { TOOL_GUIDES } from './src/lib/tool-guides'
      export { toolMetadata } from './src/lib/seo'
      export { default as nextConfig } from './next.config'
    `,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true, format: 'cjs', platform: 'node', write: false,
})
const bundled = { exports: {} }
new Function('module', 'exports', 'require', outputFiles[0].text)(bundled, bundled.exports, createRequire(import.meta.url))
const { TOOLS, TOOL_GUIDES, analyticsPath, currentPath, getTool, librarySnapshot, nextConfig, togglePinnedTool, toolMetadata } = bundled.exports

const saved = new Map()
globalThis.localStorage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value), removeItem: key => saved.delete(key) }
beforeEach(() => saved.clear())

test('tools sit at the root and never share an address with another page', () => {
  const pages = readdirSync('src/app/(app)', { withFileTypes: true }).filter(entry => entry.isDirectory() && !entry.name.startsWith('[')).map(entry => entry.name)
  for (const tool of TOOLS) {
    if (tool.engine === 'recipe') continue
    assert.equal(tool.href, `/${tool.slug}`)
    assert.equal(pages.includes(tool.slug), tool.engine === 'route', tool.slug)
    assert.notEqual(tool.slug, 'api')
  }
})

test('old /tools/ addresses redirect permanently', async () => {
  assert.deepEqual(await nextConfig.redirects(), [
    { source: '/tools', destination: '/', permanent: true },
    { source: '/tools/:slug', destination: '/:slug', permanent: true },
  ])
})

test('pins and recent tools saved before the move still work', () => {
  saved.set('nice-tools.library.v1', JSON.stringify({ pinned: ['/tools/json-formatter', '/image-compressor', '/tools/gone'], recent: ['/tools/hex-viewer', '/hex-viewer'] }))
  assert.deepEqual(librarySnapshot(), { pinned: ['/json-formatter', '/image-compressor'], recent: ['/hex-viewer'] })
  assert.ok(togglePinnedTool('/json-formatter'))
  assert.deepEqual(JSON.parse(saved.get('nice-tools.library.v1')).pinned, ['/image-compressor'])
})

test('analytics from tabs opened before the move count towards the new address', () => {
  assert.equal(analyticsPath('/tools/json-formatter'), '/json-formatter')
  assert.equal(analyticsPath('/tools/private-file.pdf'), '/404')
  assert.equal(currentPath('/toolset'), '/toolset')
})

test('guides belong to real tools and fit in search results', () => {
  for (const [slug, guide] of Object.entries(TOOL_GUIDES)) {
    assert.ok(getTool(slug), slug)
    assert.equal(toolMetadata(slug).title, guide.title)
    assert.ok(guide.title.length <= 48 && guide.description.length <= 165, slug)
  }
})
