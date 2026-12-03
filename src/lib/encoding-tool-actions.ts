import { decodeHTMLStrict, escapeUTF8 } from 'entities'
import { choices, type ToolAction, type ToolField, type ToolOutput } from './tool-action-types'

const inputField = { name: 'input', label: 'Input', kind: 'textarea' } satisfies ToolField
const operation = choices('operation', 'Operation', ['Encode', 'Decode'])
const utf8Encoder = new TextEncoder()
const utf8Decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function textAction(
  label: string,
  transform: (input: string, values: Record<string, string>) => string | ToolOutput,
  fields: readonly ToolField[] = [],
): ToolAction {
  return {
    fields: [{ ...inputField, label }, ...fields],
    run: ({ values }) => {
      const output = transform(values.input ?? '', values)
      return typeof output === 'string' ? { text: output, extension: 'txt' } : output
    },
  }
}

function converter(encode: (input: string) => string, decode: (input: string) => string) {
  return textAction('Text or encoded values', (input, values) =>
    values.operation === 'Decode' ? decode(input) : encode(input), [operation])
}

function validUnicode(input: string) {
  if (/[\uD800-\uDFFF]/u.test(input)) throw new Error('Input contains an unpaired Unicode surrogate.')
  return input
}

function utf8(input: string) {
  return utf8Encoder.encode(validUnicode(input))
}

function fromUtf8(bytes: Uint8Array) {
  try {
    return utf8Decoder.decode(bytes)
  } catch {
    throw new Error('These bytes do not contain valid UTF-8 text.')
  }
}

export function base64(bytes: Uint8Array) {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 8192) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 8192))
  }
  return btoa(binary)
}

function decodeBase64(input: string) {
  const compact = input.replace(/[\t\n\f\r ]/gu, '')
  if (!/^[A-Za-z0-9+/]*={0,2}$/u.test(compact) && !/^[A-Za-z0-9_-]*={0,2}$/u.test(compact)) {
    throw new Error('Enter valid Base64 or Base64URL.')
  }
  const standard = compact.replaceAll('-', '+').replaceAll('_', '/')
  let bytes: Uint8Array
  try {
    bytes = Uint8Array.from(atob(standard), character => character.charCodeAt(0))
  } catch {
    throw new Error('Enter valid Base64 with complete groups and correct padding.')
  }
  const canonical = base64(bytes)
  if (standard !== canonical && standard !== canonical.replace(/=+$/u, '')) {
    throw new Error('Enter valid Base64 with canonical padding bits.')
  }
  return fromUtf8(bytes)
}

function tokens(input: string) {
  const trimmed = input.trim()
  return trimmed ? trimmed.split(/\s+/u) : []
}

function byteString(bytes: Uint8Array, radix: number, width: number) {
  return Array.from(bytes, byte => byte.toString(radix).padStart(width, '0')).join(' ')
}

function decodeHex(input: string) {
  const groups = tokens(input)
  if (groups.some(group => !/^(?:[\da-f]{2})+$/iu.test(group))) {
    throw new Error('Enter complete hexadecimal byte pairs such as 41 or F09F9982.')
  }
  const digits = groups.join('')
  const bytes = new Uint8Array(digits.length / 2)
  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = Number.parseInt(digits.slice(index * 2, index * 2 + 2), 16)
  }
  return fromUtf8(bytes)
}

function parseBytes(input: string, pattern: RegExp, radix: number, max: number, error: string) {
  return Uint8Array.from(tokens(input), token => {
    if (!pattern.test(token)) throw new Error(error)
    const byte = Number.parseInt(token, radix)
    if (byte > max) throw new Error(error)
    return byte
  })
}

function encodeAscii(input: string) {
  return Array.from(input, character => {
    const code = character.charCodeAt(0)
    if (code > 127) throw new Error('Enter ASCII characters with values from 0 to 127.')
    return code.toString()
  }).join(' ')
}

function hexCode(value: number) {
  return value.toString(16).toUpperCase().padStart(4, '0')
}

function scalar(value: number) {
  if (value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) {
    throw new Error('Enter a Unicode scalar code point from U+0000 to U+10FFFF.')
  }
  return String.fromCodePoint(value)
}

function encodeUnicode(input: string) {
  return validUnicode(input).split('').map(character => `\\u${hexCode(character.charCodeAt(0))}`).join('')
}

function decodeUnicode(input: string) {
  const decoded = input.replace(/\\(?:u(?:\{([\da-fA-F]{1,6})\}|([\da-fA-F]{4})))?/gu, (_match, point, unit) => {
    if (point !== undefined) return scalar(Number.parseInt(point, 16))
    if (unit !== undefined) return String.fromCharCode(Number.parseInt(unit, 16))
    throw new Error('Enter complete Unicode escapes such as \\u0041 or \\u{1F642}.')
  })
  return validUnicode(decoded)
}

function decodeCodePoints(input: string) {
  return tokens(input).map(token => {
    if (/^(?:U\+|0x)[\da-f]{1,6}$/iu.test(token)) return scalar(Number.parseInt(token.slice(2), 16))
    if (/^\d{1,7}$/u.test(token)) return scalar(Number(token))
    throw new Error('Enter code points such as U+0041, 0x41, or 65.')
  }).join('')
}

function encodeComponent(input: string) {
  return encodeURIComponent(validUnicode(input))
}

function decodeComponent(input: string) {
  try {
    return validUnicode(decodeURIComponent(input))
  } catch {
    throw new Error('Enter valid URL escapes with complete UTF-8 sequences.')
  }
}

type QueryEntry = { raw: string; name: string; value: string }

function readQuery(query: string): QueryEntry[] {
  return query.split('&').map(raw => {
    const separator = raw.indexOf('=')
    const key = separator === -1 ? raw : raw.slice(0, separator)
    const value = separator === -1 ? '' : raw.slice(separator + 1)
    return {
      raw,
      name: decodeComponent(key.replaceAll('+', ' ')),
      value: decodeComponent(value.replaceAll('+', ' ')),
    }
  })
}

function readUrl(input: string) {
  const source = validUnicode(input.trim())
  if (!/^https?:\/\/[^/?#]/iu.test(source) || /[\s\\]/u.test(source) ||
      Array.from(source).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) {
    throw new Error('Enter an absolute HTTP or HTTPS URL.')
  }
  if (/%(?![\da-f]{2})/iu.test(source)) throw new Error('Enter a URL with valid percent escapes.')
  const url = new URL(source)
  const fragmentStart = source.indexOf('#')
  const fragment = fragmentStart === -1 ? '' : source.slice(fragmentStart)
  const beforeFragment = fragmentStart === -1 ? source : source.slice(0, fragmentStart)
  const queryStart = beforeFragment.indexOf('?')
  const base = queryStart === -1 ? beforeFragment : beforeFragment.slice(0, queryStart)
  const query = queryStart === -1 ? '' : beforeFragment.slice(queryStart + 1)
  return { source, url, fragment, base, entries: readQuery(query) }
}

function editUrlQuery(input: string, discard: (name: string) => boolean, additions = new URLSearchParams()) {
  const { source, base, fragment, entries } = readUrl(input)
  const kept = entries.filter(entry => !discard(entry.name))
  if (!additions.size && entries.length === kept.length) return source
  const updated = [kept.map(entry => entry.raw).join('&'), additions.toString()].filter(Boolean).join('&')
  return `${base}${updated ? `?${updated}` : ''}${fragment}`
}

const campaignFields = [
  ['utm_source', 'Source'],
  ['utm_medium', 'Medium'],
  ['utm_campaign', 'Campaign'],
  ['utm_term', 'Term'],
  ['utm_content', 'Content'],
  ['utm_id', 'Campaign ID'],
] satisfies readonly (readonly [string, string])[]

const trackingKeys = new Set([
  'dclid', 'fbclid', 'gbraid', 'gclid', 'gclsrc', 'igshid', 'mc_cid', 'mc_eid',
  'msclkid', 'srsltid', 'ttclid', 'twclid', 'wbraid', 'yclid', '_ga', '_gl',
])

function isCampaignTag(name: string) {
  return name.toLowerCase().startsWith('utm_')
}

function queryValue(value: unknown): string {
  if (typeof value === 'string') return validUnicode(value)
  if (value === null) return ''
  if (typeof value === 'boolean') return String(value)
  if (typeof value === 'number' && Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value))) {
    return String(value)
  }
  throw new Error('Use a string value, a safe number, a boolean, or null.')
}

function buildQuery(input: string) {
  const data: unknown = JSON.parse(input)
  const params = new URLSearchParams()
  if (Array.isArray(data)) {
    for (const entry of data) {
      if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string') {
        throw new Error('Enter query entries as [name, value] pairs.')
      }
      params.append(validUnicode(entry[0]), queryValue(entry[1]))
    }
  } else if (data !== null && typeof data === 'object') {
    for (const [key, value] of Object.entries(data)) {
      for (const item of Array.isArray(value) ? value : [value]) {
        params.append(validUnicode(key), queryValue(item))
      }
    }
  } else {
    throw new Error('Enter a JSON object or an ordered array of [name, value] pairs.')
  }
  return params.toString()
}

function jsonResult(value: unknown): ToolOutput {
  return { text: JSON.stringify(value, null, 2), extension: 'json' }
}

function queryPairs(entries: readonly QueryEntry[]) {
  return entries.filter(entry => entry.raw !== '').map(({ name, value }) => [name, value])
}

export const encodingActions: Record<string, ToolAction> = {
  base64: textAction('Text', input => base64(utf8(input))),
  'base64-decode': textAction('Base64 or Base64URL', decodeBase64),
  'url-encoder': textAction('URL component', encodeComponent),
  'url-decoder': textAction('Percent-encoded URL component', decodeComponent),
  'html-entities': textAction('Text', input => escapeUTF8(validUnicode(input))),
  'html-decode': textAction('Text with HTML entities', input => decodeHTMLStrict(validUnicode(input))),
  'hex-encoder': textAction('Text', input => byteString(utf8(input), 16, 2)),
  'hex-decoder': textAction('Hexadecimal UTF-8 bytes', decodeHex),
  'binary-converter': converter(
    input => byteString(utf8(input), 2, 8),
    input => fromUtf8(parseBytes(input, /^[01]{8}$/u, 2, 255, 'Enter 8-bit binary bytes separated by spaces.')),
  ),
  'ascii-converter': converter(
    encodeAscii,
    input => fromUtf8(parseBytes(input, /^\d{1,3}$/u, 10, 127, 'Enter ASCII decimal values from 0 to 127.')),
  ),
  'octal-converter': converter(
    input => byteString(utf8(input), 8, 3),
    input => fromUtf8(parseBytes(input, /^[0-7]{1,3}$/u, 8, 255, 'Enter octal bytes from 000 to 377.')),
  ),
  'unicode-converter': converter(encodeUnicode, decodeUnicode),
  'code-point-converter': converter(
    input => Array.from(validUnicode(input), character => `U+${hexCode(character.codePointAt(0) ?? 0)}`).join(' '),
    decodeCodePoints,
  ),
  'unicode-inspector': textAction('Text', input => [
    'Code point\tCharacter\tUTF-8 bytes',
    ...Array.from(validUnicode(input), character =>
      `U+${hexCode(character.codePointAt(0) ?? 0)}\t${JSON.stringify(character)}\t${byteString(utf8(character), 16, 2)}`),
  ].join('\n')),
  'url-parser': textAction('URL', input => {
    const { url, entries } = readUrl(input)
    const { href, protocol, origin, hostname, port, pathname, hash } = url
    return jsonResult({ href, protocol, origin, hostname, port, pathname, hash, query: queryPairs(entries) })
  }),
  'url-cleaner': textAction('URL', input =>
    editUrlQuery(input, name => isCampaignTag(name) || trackingKeys.has(name.toLowerCase()))),
  'utm-cleaner': textAction('URL', input => editUrlQuery(input, isCampaignTag)),
  'query-string-builder': textAction('JSON object or [name, value] pairs', buildQuery),
  'query-string-parser': textAction('Query string or URL', input => {
    const source = input.trim()
    const entries = /^https?:\/\//iu.test(source)
      ? readUrl(source).entries
      : readQuery(source.startsWith('?') ? source.slice(1).split('#', 1)[0] : source)
    return jsonResult(queryPairs(entries))
  }),
  'utm-builder': textAction('URL', (input, values) => {
    const additions = new URLSearchParams()
    for (const [name] of campaignFields) {
      const value = values[name]?.trim()
      if (value) additions.append(name, validUnicode(value))
    }
    return editUrlQuery(input, name => additions.has(name.toLowerCase()), additions)
  }, campaignFields.map(([name, label]) => ({ name, label, kind: 'text' }))),
}
