import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'

const src = new URL('../src/', import.meta.url).pathname

async function sourceFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true })
  const nested = await Promise.all(entries.map(entry => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? sourceFiles(path) : [path]
  }))
  return nested.flat().filter(path => /\.(tsx?|mjs|json)$/.test(path))
}

test('the site no longer links to Saweria anywhere', async () => {
  for (const file of await sourceFiles(src)) {
    assert.doesNotMatch(await readFile(file, 'utf8'), /saweria|louvre325/i, file)
  }
})

test('the footer keeps the Buy me a coffee link', async () => {
  const footer = await readFile(join(src, 'components/site-rail.tsx'), 'utf8')
  assert.match(footer, /https:\/\/www\.buymeacoffee\.com\/louvre_/)
})
