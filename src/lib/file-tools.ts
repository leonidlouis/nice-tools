import type JSZip from 'jszip'
import { diffLines, type DiffLine } from './line-diff'

const MiB = 1024 * 1024
export const ZIP_INPUT_LIMIT = 100 * MiB
export const ZIP_OUTPUT_LIMIT = 200 * MiB
const TEXT_DIFF_LIMIT = 5 * MiB
const ZIP_ENTRY_LIMIT = 5000
const encoder = new TextEncoder()

const IMAGE_TYPES = {
  PNG: 'image/png', JPEG: 'image/jpeg', GIF: 'image/gif', WebP: 'image/webp', BMP: 'image/bmp',
  AVIF: 'image/avif', HEIC: 'image/heic', SVG: 'image/svg+xml', TIFF: 'image/tiff', ICO: 'image/x-icon',
}

function imageType(label: keyof typeof IMAGE_TYPES) {
  return { label, mime: IMAGE_TYPES[label] }
}

function findFileType(bytes: Uint8Array, truncated: boolean) {
  if (!bytes.length) return null
  const at = (offset: number, pattern: string) => Array.from(pattern).every((char, i) => bytes[offset + i] === char.charCodeAt(0))
  if (at(0, '\x89PNG\r\n\x1a\n')) return imageType('PNG')
  if (at(0, '\xff\xd8\xff')) return imageType('JPEG')
  if (at(0, 'GIF87a') || at(0, 'GIF89a')) return imageType('GIF')
  if (at(0, 'BM') && bytes.length >= 14) return imageType('BMP')
  if (at(0, 'II\x2a\x00') || at(0, 'MM\x00\x2a')) return imageType('TIFF')
  if (at(0, '\x00\x00\x01\x00')) return imageType('ICO')
  if (at(0, 'RIFF')) {
    if (at(8, 'WEBP')) return imageType('WebP')
    if (at(8, 'WAVE')) return { label: 'WAV audio', mime: 'audio/wav' }
    if (at(8, 'AVI ')) return { label: 'AVI video', mime: 'video/x-msvideo' }
  }
  if (at(4, 'ftyp') && bytes.length >= 12) {
    const brand = String.fromCharCode(...bytes.slice(8, 12))
    if (/^(avif|avis)$/.test(brand)) return imageType('AVIF')
    if (/^(heic|heix|hevc|heim|heis|mif1|msf1)$/.test(brand)) return imageType('HEIC')
    if (brand === 'qt  ') return { label: 'QuickTime', mime: 'video/quicktime' }
    if (/^(isom|iso[2-9]|mp4[12]|avc1|dash|M4V |MSNV)$/.test(brand)) return { label: 'MP4', mime: 'video/mp4' }
    if (brand === 'M4A ') return { label: 'MPEG-4 audio', mime: 'audio/mp4' }
  }
  if (at(0, '%PDF-')) return { label: 'PDF', mime: 'application/pdf' }
  if (['PK\x03\x04', 'PK\x05\x06', 'PK\x07\x08'].some(signature => at(0, signature))) return { label: 'ZIP archive', mime: 'application/zip' }
  if (at(0, '\x1f\x8b\x08')) return { label: 'GZIP archive', mime: 'application/gzip' }
  if (at(0, '7z\xbc\xaf\x27\x1c')) return { label: '7-Zip archive', mime: 'application/x-7z-compressed' }
  if (at(0, 'Rar!\x1a\x07')) return { label: 'RAR archive', mime: 'application/vnd.rar' }
  if (at(257, 'ustar')) return { label: 'Tar archive', mime: 'application/x-tar' }
  if (at(0, 'fLaC')) return { label: 'FLAC audio', mime: 'audio/flac' }
  if (at(0, 'ID3')) return { label: 'MP3 audio', mime: 'audio/mpeg' }
  if (at(0, 'OggS')) return { label: 'Ogg media', mime: 'application/ogg' }
  if (at(0, 'SQLite format 3\x00')) return { label: 'SQLite database', mime: 'application/vnd.sqlite3' }
  if (at(0, '\x7fELF')) return { label: 'ELF binary', mime: 'application/x-elf' }
  if (at(0, 'wOFF')) return { label: 'WOFF font', mime: 'font/woff' }
  if (at(0, 'wOF2')) return { label: 'WOFF2 font', mime: 'font/woff2' }
  try {
    // Allow a partial UTF-8 sequence only at the boundary of a truncated sample.
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: truncated })
    if (Array.from(text).some(char => {
      const point = char.charCodeAt(0)
      return (point < 32 && !'\t\n\r\f'.includes(char)) || (point >= 127 && point <= 159)
    })) return null
    const root = text.replace(/^\s*(?:<\?xml[^]*?\?>\s*|<!--[^]*?-->\s*|<!doctype svg[^>]*>\s*)*/i, '')
    if (/^<svg(?:\s|\/?>)/i.test(root)) return imageType('SVG')
    return { label: 'UTF-8 text', mime: 'text/plain' }
  } catch {
    return null
  }
}

export async function detectFileType(file: Blob) {
  const sample = await file.slice(0, 4096).arrayBuffer()
  return findFileType(new Uint8Array(sample), sample.byteLength < file.size)
}

function splitFileName(name: string) {
  const dot = name.lastIndexOf('.')
  return dot > 0 && dot < name.length - 1
    ? { stem: name.slice(0, dot), suffix: name.slice(dot) }
    : { stem: name, suffix: '' }
}

export async function inspectFile(file: File) {
  return {
    name: file.name,
    size: file.size,
    lastModified: file.lastModified,
    declaredType: file.type,
    extension: splitFileName(file.name).suffix.slice(1).toLowerCase(),
    detectedType: await detectFileType(file),
  }
}

export function parseHexBytes(text: string) {
  const digits = text.replace(/0x|[\s,]/gi, '')
  if (!digits || digits.length % 2 || /[^0-9a-f]/i.test(digits)) return null
  return Uint8Array.from(digits.match(/../g)!, pair => parseInt(pair, 16))
}

/** Finds the nearest match starting at or after `from`, or at or before it when searching backwards. */
export async function findBytes(file: Blob, needle: Uint8Array, from: number, { backwards = false, signal }: { backwards?: boolean; signal?: AbortSignal } = {}) {
  const last = file.size - needle.length
  if (!needle.length || last < 0) return null
  let position = backwards ? Math.min(from, last) : from
  while (position >= 0 && position <= last) {
    signal?.throwIfAborted()
    const start = backwards ? Math.max(0, position - MiB + 1) : position
    const count = backwards ? position - start + 1 : MiB
    // Read past the edge so a match that crosses into the next chunk is still whole here.
    const bytes = new Uint8Array(await file.slice(start, start + count + needle.length - 1).arrayBuffer())
    signal?.throwIfAborted()
    const next = (index: number) => backwards ? (index < 0 ? -1 : bytes.lastIndexOf(needle[0], index)) : bytes.indexOf(needle[0], index)
    for (let index = next(backwards ? count - 1 : 0); index >= 0; index = next(backwards ? index - 1 : index + 1)) {
      if (needle.every((byte, offset) => bytes[index + offset] === byte)) return start + index
    }
    position = backwards ? start - 1 : start + count
  }
  return null
}

/** The file as text, or null when it is not clean UTF-8. */
export async function readText(file: Blob) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.includes(0)) return null
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/** Line diff for two text files. Both fields are null when either file is not text. */
export async function compareText(first: Blob, second: Blob): Promise<{ lines: DiffLine[] | null; note: string | null }> {
  if (Math.max(first.size, second.size) > TEXT_DIFF_LIMIT) {
    const types = await Promise.all([detectFileType(first), detectFileType(second)])
    const isText = types.every(type => type?.mime === 'text/plain' || type?.mime === IMAGE_TYPES.SVG)
    return { lines: null, note: isText ? 'Line-by-line comparison works for text files up to 5 MB, so these are compared as bytes.' : null }
  }
  const [before, after] = await Promise.all([readText(first), readText(second)])
  if (before === null || after === null) return { lines: null, note: null }
  try {
    return { lines: diffLines(before, after), note: null }
  } catch {
    return { lines: null, note: 'These files have too many changed lines to compare line by line, so they are compared as bytes.' }
  }
}

export async function compareFiles(first: Blob, second: Blob) {
  const overlap = Math.min(first.size, second.size)
  if (overlap > 1024 * MiB) throw new Error('File comparison supports up to 1 GiB of shared bytes.')
  for (let offset = 0; offset < overlap; offset += MiB) {
    const end = Math.min(offset + MiB, overlap)
    const [left, right] = await Promise.all([first.slice(offset, end).arrayBuffer(), second.slice(offset, end).arrayBuffer()])
    const a = new Uint8Array(left)
    const b = new Uint8Array(right)
    const mismatch = a.findIndex((byte, index) => byte !== b[index])
    if (mismatch >= 0) return { equal: false, firstDifference: offset + mismatch }
  }
  return first.size === second.size ? { equal: true, firstDifference: null } : { equal: false, firstDifference: overlap }
}

export async function findDuplicates(files: readonly File[]) {
  const bySize = new Map<number, File[]>()
  for (const file of files) {
    const group = bySize.get(file.size) ?? []
    group.push(file)
    bySize.set(file.size, group)
  }
  const candidates = Array.from(bySize.values()).filter(group => group.length > 1).flat()
  if (candidates.some(file => file.size > 64 * MiB)) throw new Error('Choose duplicate candidates no larger than 64 MiB each.')
  if (candidates.reduce((total, file) => total + file.size, 0) > 512 * MiB) throw new Error('Choose duplicate candidates totaling 512 MiB or less.')
  const byHash = new Map<string, File[]>()
  for (const file of candidates) {
    const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
    const digest = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
    const group = byHash.get(digest) ?? []
    group.push(file)
    byHash.set(digest, group)
  }
  return Array.from(byHash, ([digest, group]) => ({ files: group, digest, reclaimableBytes: group[0].size * (group.length - 1) }))
    .filter(group => group.files.length > 1)
    .sort((a, b) => b.reclaimableBytes - a.reclaimableBytes)
}

export function summarizeFiles(files: readonly File[]) {
  const byExtension = new Map<string, { extension: string; count: number; bytes: number }>()
  let totalBytes = 0
  for (const file of files) {
    totalBytes += file.size
    const extension = splitFileName(file.name).suffix.slice(1).toLowerCase()
    const group = byExtension.get(extension) ?? { extension, count: 0, bytes: 0 }
    group.count++
    group.bytes += file.size
    byExtension.set(extension, group)
  }
  return {
    totalBytes,
    files: [...files].sort((a, b) => b.size - a.size),
    types: Array.from(byExtension.values()).sort((a, b) => b.bytes - a.bytes),
  }
}

type FolderEntry = { path: string; kind: 'folder' | 'file'; bytes: number; depth: number }

export function inspectFolder(files: readonly File[]) {
  const folders = new Map<string, FolderEntry>()
  const entries: FolderEntry[] = []
  let totalBytes = 0
  for (const file of files) {
    const path = file.webkitRelativePath || file.name
    const parts = path.split('/')
    totalBytes += file.size
    let parent = ''
    for (const [depth, part] of parts.slice(0, -1).entries()) {
      parent = parent ? `${parent}/${part}` : part
      const folder = folders.get(parent) ?? { path: parent, kind: 'folder', bytes: 0, depth }
      folder.bytes += file.size
      folders.set(parent, folder)
    }
    entries.push({ path, kind: 'file', bytes: file.size, depth: parts.length - 1 })
  }
  return {
    totalBytes,
    fileCount: files.length,
    folderCount: folders.size,
    entries: [...folders.values(), ...entries].sort((a, b) => a.path.localeCompare(b.path)),
  }
}

type ZipSource = { path: string; file: Blob }
type PlannedFile = { path: string; file: File; issue: string | null }
type NamedEntry = { path: string; directory?: boolean }

function pathIsSafe(path: string) {
  return encoder.encode(path).length <= 0xffff && path.split('/').every(part => {
    const disallowed = Array.from(part).some(char => char.charCodeAt(0) < 32 || '\\:*?"<>|'.includes(char))
    return part.length > 0 && part.length <= 255 && !disallowed && !/[. ]$/.test(part)
      && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part)
  })
}

function pathIssues(entries: readonly NamedEntry[]) {
  const seen = new Map<string, { index: number; directory: boolean }>()
  const issues: (string | null)[] = entries.map(() => null)
  const keys = entries.map(({ path, directory }, index) => {
    const stripped = directory ? path.replace(/\/$/, '') : path
    if (!pathIsSafe(stripped)) {
      issues[index] = 'Unsafe or unsupported file path.'
      return null
    }
    const key = stripped.normalize('NFC').toLowerCase()
    const earlier = seen.get(key)
    if (earlier) {
      issues[index] = 'File path collision.'
      issues[earlier.index] = 'File path collision.'
    }
    // Keep a file at this key when both a directory and a file claim it.
    if (!earlier || !directory) seen.set(key, { index, directory: Boolean(directory) })
    return key
  })
  for (const [index, key] of keys.entries()) {
    if (!key) continue
    for (let slash = key.indexOf('/'); slash !== -1; slash = key.indexOf('/', slash + 1)) {
      const ancestor = seen.get(key.slice(0, slash))
      if (ancestor && !ancestor.directory) {
        issues[index] = 'File path collision with a parent folder.'
        issues[ancestor.index] = 'File path collision with a parent folder.'
      }
    }
  }
  return issues
}

function planPaths(entries: { path: string; file: File }[]): PlannedFile[] {
  const issues = pathIssues(entries)
  return entries.map((entry, index) => ({ ...entry, issue: issues[index] }))
}

export function planZip(files: readonly File[]) {
  return planPaths(files.map(file => ({ file, path: file.webkitRelativePath || file.name })))
}

export function planRename(files: readonly File[], { pattern, start }: { pattern: string; start: number }): PlannedFile[] {
  const tokens = /\{name\}|\{ext\}|\{n(?::(0?[1-9]))?\}/g
  const validNumber = Number.isSafeInteger(start) && start >= 0 && start <= Number.MAX_SAFE_INTEGER - files.length
  if (!pattern.trim() || /[{}]/.test(pattern.replace(tokens, '')) || !validNumber) {
    return files.map(file => ({ file, path: '', issue: 'Use a valid rename pattern and a non-negative starting number.' }))
  }
  const entries = files.map((file, index) => {
    const { stem, suffix } = splitFileName(file.name)
    const path = pattern.replace(tokens, (token, width: string | undefined) => {
      if (token === '{name}') return stem
      if (token === '{ext}') return suffix
      return String(start + index).padStart(Number(width ?? 1), '0')
    })
    return { file, path }
  })
  return planPaths(entries).map(entry => entry.path.includes('/') ? { ...entry, issue: 'A renamed file must have a single file name.' } : entry)
}

async function writeZip(entries: readonly ZipSource[]) {
  const { default: Zip } = await import('jszip')
  const zip = new Zip()
  for (const { path, file } of entries) {
    const date = file instanceof File ? new Date(file.lastModified) : undefined
    zip.file(path, await file.arrayBuffer(), { createFolders: false, date })
  }
  return zip.generateAsync({ type: 'blob', compression: 'STORE' })
}

export async function createZip(entries: readonly (ZipSource & { issue?: string | null })[]) {
  if (!entries.length) throw new Error('Choose at least one file.')
  if (entries.length > ZIP_ENTRY_LIMIT) throw new Error('Choose at most 5,000 files per ZIP.')
  if (entries.reduce((sum, { file }) => sum + file.size, 0) > ZIP_INPUT_LIMIT) throw new Error('Choose files totaling 100 MiB or less.')
  const issue = entries.find(entry => entry.issue)?.issue ?? pathIssues(entries).find(Boolean)
  if (issue) throw new Error(issue)
  return writeZip(entries)
}

function countZipEntries(bytes: ArrayBuffer) {
  const data = new DataView(bytes)
  // The directory is bounded before handing the file to JSZip, which creates an object per entry.
  const earliest = Math.max(0, data.byteLength - 22 - 0xffff)
  for (let end = data.byteLength - 22; end >= earliest; end--) {
    if (data.getUint32(end, true) !== 0x06054b50) continue
    if (end + 22 + data.getUint16(end + 20, true) !== data.byteLength) break
    const onDisk = data.getUint16(end + 8, true)
    const count = data.getUint16(end + 10, true)
    const size = data.getUint32(end + 12, true)
    const offset = data.getUint32(end + 16, true)
    if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) throw new Error('ZIP64 archives are unsupported.')
    if (data.getUint32(end + 4, true) !== 0 || onDisk !== count) throw new Error('Multi-part ZIP archives are unsupported.')
    if (count > ZIP_ENTRY_LIMIT) throw new Error('Choose a ZIP with at most 5,000 entries.')
    let position = end - size
    if (position < offset) break
    for (let index = 0; index < count; index++) {
      if (position + 46 > end || data.getUint32(position, true) !== 0x02014b50) throw new Error('The ZIP directory is incomplete.')
      position += 46 + data.getUint16(position + 28, true) + data.getUint16(position + 30, true) + data.getUint16(position + 32, true)
    }
    if (position === end) return count
    break
  }
  throw new Error('The ZIP directory is missing or invalid.')
}

function entryMetadata(entry: JSZip.JSZipObject) {
  // JSZip replaces an empty loaded member with a zero-byte STORE object.
  if (entry.dir || entry.options.compression === 'STORE') return { size: 0, compressedSize: 0, crc: 0 }
  // JSZip exposes these central-directory fields on the loaded compressed object.
  const data = '_data' in entry ? entry._data : null
  if (data && typeof data === 'object' && 'uncompressedSize' in data && 'compressedSize' in data && 'crc32' in data &&
    typeof data.uncompressedSize === 'number' && data.uncompressedSize >= 0 &&
    typeof data.compressedSize === 'number' && data.compressedSize >= 0 && typeof data.crc32 === 'number') {
    return { size: data.uncompressedSize, compressedSize: data.compressedSize, crc: data.crc32 }
  }
  throw new Error('The ZIP entry sizes could not be read.')
}

const crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  return value
})

function readZipEntry(entry: JSZip.JSZipObject, size: number, expectedCrc: number) {
  return new Promise<Blob>((resolve, reject) => {
    if (!('internalStream' in entry) || typeof entry.internalStream !== 'function') throw new Error('ZIP extraction is unavailable.')
    const stream: JSZip.JSZipStreamHelper<Uint8Array<ArrayBuffer>> = entry.internalStream('uint8array')
    const chunks: Uint8Array<ArrayBuffer>[] = []
    let bytes = 0
    let crc = -1
    stream.on('data', chunk => {
      bytes += chunk.length
      if (bytes > size) {
        stream.pause()
        chunks.length = 0
        reject(new Error('The ZIP entry expands beyond its listed size.'))
        return
      }
      for (const byte of chunk) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff]
      chunks.push(chunk)
    }).on('error', reject).on('end', () => {
      if (bytes !== size || (crc ^ -1) !== expectedCrc) reject(new Error('The ZIP entry failed its integrity check.'))
      else resolve(new Blob(chunks))
    }).resume()
  })
}

export async function openZip(file: Blob) {
  if (file.size > ZIP_INPUT_LIMIT) throw new Error('Choose a ZIP no larger than 100 MiB.')
  const bytes = await file.arrayBuffer()
  const count = countZipEntries(bytes)
  const { default: Zip } = await import('jszip')
  const archive = await Zip.loadAsync(bytes)
  const objects = Object.values(archive.files)
  if (objects.length !== count) throw new Error('The ZIP contains duplicate or conflicting paths.')
  const paths = objects.map(entry => ({ path: entry.unsafeOriginalName ?? entry.name, directory: entry.dir }))
  const issues = pathIssues(paths)
  const entries = objects.map((entry, index) => {
    const { size, compressedSize } = entryMetadata(entry)
    const mode = typeof entry.unixPermissions === 'number' ? entry.unixPermissions & 0o170000 : 0
    return {
      ...paths[index],
      id: entry.name,
      size,
      compressedSize,
      lastModified: entry.date.getTime(),
      issue: issues[index] ?? (mode === 0o120000 ? 'Symbolic links are unsupported.' : null),
    }
  })
  const byId = new Map(entries.map(entry => [entry.id, entry]))

  async function extract(ids: readonly string[]) {
    if (!ids.length) throw new Error('Select at least one file to extract.')
    const selected = Array.from(new Set(ids), id => {
      const entry = byId.get(id)
      if (!entry || entry.directory) throw new Error('Select files from this ZIP preview.')
      if (entry.issue) throw new Error(entry.issue)
      return entry
    })
    if (selected.reduce((sum, entry) => sum + entry.size, 0) > ZIP_OUTPUT_LIMIT) {
      throw new Error('Select files totaling 200 MiB or less after extraction.')
    }
    const extracted = []
    for (const entry of selected) {
      const object = archive.files[entry.id]
      const blob = await readZipEntry(object, entry.size, entryMetadata(object).crc)
      extracted.push({ path: entry.path, file: blob })
    }
    if (extracted.length === 1) {
      const [{ path, file }] = extracted
      return { blob: file, filename: path.slice(path.lastIndexOf('/') + 1) }
    }
    return { blob: await writeZip(extracted), filename: 'extracted-files.zip' }
  }

  return { entries, extract }
}
