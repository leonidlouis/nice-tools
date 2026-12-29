import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { build } from 'esbuild'
import JSZip from 'jszip'
const folder = mkdtempSync(join(tmpdir(), 'nice-tools-file-tools-'))
const outfile = join(folder, 'entry.cjs')
after(() => rmSync(folder, { recursive: true, force: true }))
await build({ stdin: { contents: "export * from './src/lib/file-tools'; export * from './src/lib/line-diff'", resolveDir: '.' }, bundle: true, outfile, format: 'cjs', platform: 'node' })
const { compareFiles, compareText, createZip, diffLines, findBytes, findDuplicates, foldDiff, inspectFile, inspectFolder, openZip, parseHexBytes, planRename, planZip, readText, summarizeDiff, summarizeFiles } = createRequire(import.meta.url)(outfile)

const file = (name, contents) => new File([contents], name, { lastModified: 1760000000000 })

test('identifies file content independently of the name', async () => {
  const info = await inspectFile(file('incorrect.png', '%PDF-1.7\n' + ' '.repeat(5000)))
  assert.equal(info.extension, 'png')
  assert.deepEqual(info.detectedType, { label: 'PDF', mime: 'application/pdf' })
})

test('finds bytes in both directions, including across a chunk boundary', async () => {
  const edge = 1024 * 1024
  const bytes = new Uint8Array(edge * 2 + 10)
  const needle = parseHexBytes('0xFFD8 ff')
  assert.deepEqual([...needle], [0xff, 0xd8, 0xff])
  bytes.set(needle, 5)
  bytes.set(needle, edge - 1)
  bytes.set(needle, bytes.length - 3)
  const input = new Blob([bytes])
  assert.equal(await findBytes(input, needle, 0), 5)
  assert.equal(await findBytes(input, needle, 6), edge - 1)
  assert.equal(await findBytes(input, needle, edge), bytes.length - 3)
  assert.equal(await findBytes(input, needle, bytes.length, { backwards: true }), bytes.length - 3)
  assert.equal(await findBytes(input, needle, bytes.length - 4, { backwards: true }), edge - 1)
  assert.equal(await findBytes(input, needle, 4, { backwards: true }), null)
  await assert.rejects(findBytes(input, needle, 0, { signal: AbortSignal.abort() }), { name: 'AbortError' })
  assert.equal(parseHexBytes('FFD'), null)
  assert.equal(parseHexBytes('hello!'), null)
})

test('diffs only clean UTF-8 text', async () => {
  assert.equal(await readText(file('a', 'héllo')), 'héllo')
  assert.equal(await readText(file('a', '')), '')
  assert.equal(await readText(file('a', 'a\0b')), null)
  assert.equal(await readText(file('a', new Uint8Array([0xff, 0xd8]))), null)
  assert.deepEqual(await compareText(file('a', 'text'), file('b', 'a\0b')), { lines: null, note: null })
  assert.match((await compareText(file('a', 'x\n'.repeat(3e6)), file('b', 'x'))).note, /up to 5 MB/)
})

test('numbers, summarizes and folds a line diff, and stays quick on long files', () => {
  assert.deepEqual(diffLines('a\nb\nc', 'a\nx\ny\nc'), [
    { kind: 'same', text: 'a', before: 1, after: 1 }, { kind: 'removed', text: 'b', before: 2 },
    { kind: 'added', text: 'x', after: 2 }, { kind: 'added', text: 'y', after: 3 }, { kind: 'same', text: 'c', before: 3, after: 4 },
  ])
  const long = Array.from({ length: 50_000 }, (_, index) => `line ${index}`)
  const lines = diffLines(['old', ...long, 'end'].join('\n'), ['new', ...long, 'end', 'more'].join('\n'))
  assert.equal(summarizeDiff(lines), '2 lines added, 1 removed')
  assert.deepEqual(foldDiff(lines), [
    { start: 0, end: 5, folded: false }, { start: 5, end: 50_000, folded: true }, { start: 50_000, end: 50_004, folded: false },
  ])
  // Every diff must rebuild both sides, whichever way the lengths lean.
  for (const [before, after] of [['', 'a\nb'], ['a\nb', ''], ['a\nb\na\nb\nc', 'b\nc\na'], ['q', long.slice(0, 9000).join('\n')], ['c\na\nb', 'a\nb\na\nb\nc\nc']]) {
    const result = diffLines(before, after)
    assert.equal(result.filter(line => line.kind !== 'added').map(line => line.text).join('\n'), before)
    assert.equal(result.filter(line => line.kind !== 'removed').map(line => line.text).join('\n'), after)
  }
})

test('reports the first differing byte, including across chunk boundaries and at EOF', async () => {
  const prefix = new Uint8Array(2 * 1024 * 1024)
  const first = new File([prefix, 'x'], 'first')
  assert.deepEqual(await compareFiles(first, new File([prefix, 'y!'], 'second')), { equal: false, firstDifference: prefix.length })
  assert.deepEqual(await compareFiles(first, new File([prefix, 'x!'], 'second')), { equal: false, firstDifference: prefix.length + 1 })
  assert.deepEqual(await compareFiles(first, new File([prefix, 'x'], 'different name')), { equal: true, firstDifference: null })
})

test('groups equal contents and accounts for reclaimable bytes', async () => {
  const files = [file('a', 'aa'), file('b', 'bb'), file('c', 'aa'), file('d', 'aa'), file('e', '')]
  const [group, ...otherGroups] = await findDuplicates(files)
  assert.deepEqual(group.files.map(entry => entry.name), ['a', 'c', 'd'])
  assert.equal(group.digest, '961b6dd3ede3cb8ecbaacbd68de040cd78eb2ed5889130cceb4c49268ea4d506')
  assert.equal(group.reclaimableBytes, 4)
  assert.equal(otherGroups.length, 0)
})

test('accounts for nested sizes and groups extensions without case differences', () => {
  const files = [file('a.TXT', 'abc'), file('b.txt', 'abcde'), file('.env', '')]
  Object.defineProperty(files[0], 'webkitRelativePath', { value: 'root/a.TXT' })
  Object.defineProperty(files[1], 'webkitRelativePath', { value: 'root/sub/b.txt' })
  Object.defineProperty(files[2], 'webkitRelativePath', { value: 'root/sub/.env' })
  const summary = summarizeFiles(files)
  assert.equal(summary.totalBytes, 8)
  assert.deepEqual(summary.files.map(entry => entry.name), ['b.txt', 'a.TXT', '.env'])
  assert.deepEqual(summary.types, [{ extension: 'txt', count: 2, bytes: 8 }, { extension: '', count: 1, bytes: 0 }])
  const folder = inspectFolder(files)
  assert.deepEqual(folder.entries.filter(entry => entry.kind === 'folder').map(({ path, bytes, depth }) => [path, bytes, depth]), [['root', 8, 0], ['root/sub', 5, 1]])
  assert.equal(folder.fileCount, 3)
  assert.equal(folder.folderCount, 2)
})

test('previews case-insensitive rename collisions and preserves extensions and starting numbers', async () => {
  const files = [file('one.jpg', 'first'), file('ONE.JPG', 'second')]
  const collisions = planRename(files, { pattern: '{name}.jpeg', start: 1 })
  assert.ok(collisions.every(entry => entry.issue?.includes('collision')))
  await assert.rejects(createZip(collisions), /collision/i)
  const renamed = planRename(files, { pattern: 'photo-{n:03}{ext}', start: 8 })
  assert.deepEqual(renamed.map(entry => entry.path), ['photo-008.jpg', 'photo-009.JPG'])
  const archive = await openZip(await createZip(renamed))
  assert.equal(await (await archive.extract(['photo-009.JPG'])).blob.text(), 'second')
})

test('lists archive entries first and extracts only chosen files with their nested paths', async () => {
  const zip = new JSZip()
  zip.file('folder/a.txt', 'first', { createFolders: true })
  zip.file('folder/b.txt', 'second', { createFolders: true })
  zip.file('skip.txt', 'skip me')
  const archive = await openZip(await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }))
  assert.deepEqual(archive.entries.map(({ path, directory, size }) => [path, directory, size]), [
    ['folder/', true, 0], ['folder/a.txt', false, 5], ['folder/b.txt', false, 6], ['skip.txt', false, 7],
  ])
  const output = await archive.extract(['folder/a.txt', 'folder/b.txt'])
  const selected = await JSZip.loadAsync(await output.blob.arrayBuffer())
  assert.deepEqual(Object.keys(selected.files), ['folder/a.txt', 'folder/b.txt'])
  assert.equal(await selected.file('folder/b.txt').async('string'), 'second')
})

test('refuses unsafe archive paths and an oversized selection before copying data', async () => {
  const zip = new JSZip()
  zip.file('unsafe\\test.txt', 'unsafe')
  zip.file('good.txt', 'safe')
  const archive = await openZip(await zip.generateAsync({ type: 'blob' }))
  const unsafe = archive.entries.find(entry => entry.path.startsWith('unsafe'))
  assert.ok(unsafe.issue)
  await assert.rejects(archive.extract([unsafe.id]), /path/i)
  const output = await archive.extract(['good.txt'])
  assert.equal(output.filename, 'good.txt')
  assert.equal(await output.blob.text(), 'safe')
  await assert.rejects(createZip([{ path: 'too-big.txt', file: { size: 201 * 1024 * 1024 } }]), /100 MiB/)
})

test('keeps directory paths in file bundles and blocks a file that shadows a directory', async () => {
  const nested = file('b.txt', 'second')
  Object.defineProperty(nested, 'webkitRelativePath', { value: 'root/b.txt' })
  const archive = await openZip(await createZip(planZip([nested])))
  assert.deepEqual(archive.entries.map(entry => entry.path), ['root/b.txt'])
  await assert.rejects(createZip([{ path: 'ROOT', file: file('ROOT', 'first') }, { path: 'root/b.txt', file: nested }]), /collision/i)
})

test('extracts an empty file and rejects a member whose bytes fail the ZIP integrity check', async () => {
  const zip = await createZip(planZip([file('empty.txt', ''), file('data.txt', 'unique-data')]))
  const bytes = Buffer.from(await zip.arrayBuffer())
  const start = bytes.indexOf('unique-data')
  assert.ok(start >= 0)
  bytes[start] = 0
  const archive = await openZip(new Blob([bytes]))
  assert.equal((await archive.extract(['empty.txt'])).blob.size, 0)
  await assert.rejects(archive.extract(['data.txt']), /integrity check/i)
})
