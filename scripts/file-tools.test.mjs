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
await build({ entryPoints: ['src/lib/file-tools.ts'], bundle: true, outfile, format: 'cjs', platform: 'node' })
const { compareFiles, createZip, findDuplicates, inspectFile, inspectFolder, openZip, planRename, planZip, readHex, summarizeFiles } = createRequire(import.meta.url)(outfile)

const file = (name, contents) => new File([contents], name, { lastModified: 1760000000000 })

test('identifies file content independently of the name and reads a bounded hex page', async () => {
  const input = file('incorrect.png', '%PDF-1.7\n' + ' '.repeat(5000))
  const info = await inspectFile(input)
  assert.equal(info.extension, 'png')
  assert.deepEqual(info.detectedType, { label: 'PDF', mime: 'application/pdf' })
  const preview = await readHex(input, 0)
  assert.equal(preview.rows[0].ascii, '%PDF-1.7.       ')
  assert.equal(preview.rows[0].hex, '25 50 44 46 2D 31 2E 37 0A 20 20 20 20 20 20 20')
  assert.equal(preview.nextOffset, 512)
  assert.equal((await readHex(file('empty', ''), 0)).nextOffset, null)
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
