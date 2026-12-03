import { compactVerify, decodeJwt, decodeProtectedHeader, importSPKI } from 'jose'
import { boundedInteger, choices, randomIndex, type ToolAction, type ToolField } from './tool-action-types'

const textField = { name: 'input', label: 'Text', kind: 'textarea' } satisfies ToolField
const tokenField = { ...textField, label: 'Encoded JWT' }
const algorithmField = choices('algorithm', 'Hash algorithm', ['SHA-256', 'SHA-384', 'SHA-512', 'SHA-1'])
const fileField = { name: 'file', label: 'File', kind: 'file' } satisfies ToolField
const keyField = { name: 'key', label: 'HMAC secret (optional)', kind: 'password' } satisfies ToolField
const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
const encoder = new TextEncoder()
const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz-'

function lengthField(label: string, size: number): ToolField {
  return { name: 'length', label, kind: 'number', initial: String(size) }
}

function randomString(characters: string, size: number) {
  const unique = [...new Set(characters)]
  if (unique.length < 2) throw new Error('Enter at least two distinct characters.')
  return Array.from({ length: size }, () => unique[randomIndex(unique.length)]).join('')
}

function encodedRandom(format: string, size: number) {
  const bytes = crypto.getRandomValues(new Uint8Array(size))
  if (format === 'Hex') return hex(bytes)
  const base64 = btoa(String.fromCharCode(...bytes))
  return format === 'Base64URL' ? base64.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '') : base64
}

function dates(input: string, timezone: string) {
  const trimmed = input.trim()
  const epoch = /^(-?\d+(?:\.\d+)?)(?:\s*(ms|milliseconds?|s|seconds?))?$/iu.exec(trimmed)
  let date = new Date()
  if (epoch) {
    const value = Number(epoch[1])
    const unit = epoch[2]?.toLowerCase()
    const milliseconds = unit ? unit.startsWith('m') : Math.abs(value) >= 100_000_000_000
    date = new Date(milliseconds ? value : value * 1000)
  } else if (trimmed) {
    date = new Date(trimmed)
  }
  if (!Number.isFinite(date.getTime())) throw new Error('Enter a Unix timestamp or an ISO 8601 date.')

  const local = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium', timeStyle: 'long', timeZone: timezone, hourCycle: 'h23',
  }).format(date)
  return [
    date.toISOString(),
    `${date.getTime() / 1000} seconds`,
    `${date.getTime()} milliseconds`,
    `${local} (${timezone})`,
  ].join('\n')
}

const timestamp: ToolAction = {
  fields: [
    { name: 'input', label: 'Unix timestamp or ISO 8601 date', kind: 'text', placeholder: 'Enter 86400000 ms or leave empty for now' },
    { name: 'timezone', label: 'IANA timezone', kind: 'text', initial: 'UTC', placeholder: 'Asia/Jakarta' },
  ],
  run: ({ values }) => ({ text: dates(values.input ?? '', values.timezone || 'UTC'), extension: 'txt' }),
}

const hmacAlgorithms = ['HS256', 'HS384', 'HS512']
const publicAlgorithms = ['RS256', 'RS384', 'RS512', 'ES256', 'ES384', 'ES512']
const jwtAlgorithms = [...hmacAlgorithms, ...publicAlgorithms]

async function jwtResult(token: string, options?: { algorithm: string; secret: string; publicKey: string }) {
  const input = token.trim()
  const header = decodeProtectedHeader(input)
  const claims = decodeJwt(input)
  const now = Date.now() / 1000
  let signature = 'not verified'
  if (options && (options.secret || options.publicKey)) {
    const { algorithm, secret, publicKey } = options
    if (!jwtAlgorithms.includes(algorithm)) throw new Error('Select a supported signature algorithm.')
    if (header.alg !== algorithm) throw new Error('The selected algorithm does not match the token header.')
    const key = hmacAlgorithms.includes(algorithm)
      ? encoder.encode(secret || '')
      : await importSPKI(publicKey.trim(), algorithm)
    if (key instanceof Uint8Array && !key.length) throw new Error('Enter an HMAC secret for this token.')
    try {
      await compactVerify(input, key, { algorithms: [algorithm] })
      signature = 'verified'
    } catch {
      signature = 'invalid'
    }
  }

  return {
    text: JSON.stringify({
      signature,
      expired: typeof claims.exp === 'number' ? now >= claims.exp : null,
      notYetValid: typeof claims.nbf === 'number' ? now < claims.nbf : null,
      header,
      claims,
    }, null, 2),
    extension: 'json',
    summary: `Signature ${signature}.`,
  }
}

function hashAlgorithm(value?: string) {
  const algorithm = value || 'SHA-256'
  if (!['SHA-1', 'SHA-256', 'SHA-384', 'SHA-512'].includes(algorithm)) throw new Error('Select a supported hash algorithm.')
  return algorithm
}

const randomOptions = ['Hex', 'Base64', 'Base64URL']
const maxFileSize = 100 * 1024 * 1024

export const securityActions: Record<string, ToolAction> = {
  'timestamp-converter': timestamp,
  'unix-timestamp': timestamp,
  'nanoid-generator': {
    fields: [
      lengthField('Length', 21),
      { name: 'alphabet', label: 'Alphabet', kind: 'text', initial: alphabet },
      { name: 'count', label: 'Quantity', kind: 'number', initial: '1' },
    ],
    run: ({ values }) => {
      const length = boundedInteger(values.length, 21, 1, 256)
      const count = boundedInteger(values.count, 1, 1, 100)
      return { text: Array.from({ length: count }, () => randomString(values.alphabet ?? alphabet, length)).join('\n'), extension: 'txt' }
    },
  },
  'passphrase-generator': {
    fields: [
      lengthField('Number of words', 6),
      { name: 'separator', label: 'Separator', kind: 'text', initial: '-' },
    ],
    run: async ({ values }) => {
      const count = boundedInteger(values.length, 6, 3, 12)
      const { wordlist } = await import('@scure/bip39/wordlists/english.js')
      return {
        text: Array.from({ length: count }, () => wordlist[randomIndex(wordlist.length)]).join(values.separator ?? '-'),
        summary: `${count * Math.log2(wordlist.length)} bits from independent word choices.`,
        extension: 'txt',
      }
    },
  },
  'random-string': {
    fields: [lengthField('Length', 32), { name: 'alphabet', label: 'Alphabet', kind: 'text', initial: alphabet }],
    run: ({ values }) => ({ text: randomString(values.alphabet ?? alphabet, boundedInteger(values.length, 32, 1, 1024)), extension: 'txt' }),
  },
  'pin-generator': {
    fields: [lengthField('Digits', 6)],
    run: ({ values }) => ({ text: randomString('0123456789', boundedInteger(values.length, 6, 4, 32)), extension: 'txt' }),
  },
  'random-hex': {
    fields: [lengthField('Bytes', 32)],
    run: ({ values }) => ({ text: encodedRandom('Hex', boundedInteger(values.length, 32, 1, 1024)), extension: 'txt' }),
  },
  'random-base64': {
    fields: [lengthField('Bytes', 32), choices('format', 'Output format', randomOptions, 'Base64')],
    run: ({ values }) => ({ text: encodedRandom(values.format || 'Base64', boundedInteger(values.length, 32, 1, 1024)), extension: 'txt' }),
  },
  'secret-generator': {
    fields: [choices('format', 'Output format', randomOptions)],
    run: ({ values }) => ({ text: encodedRandom(values.format || 'Hex', 32), summary: '256 bits of random data.', extension: 'txt' }),
  },
  'hash-generator': {
    fields: [textField, algorithmField, keyField],
    run: async ({ values }) => {
      const algorithm = hashAlgorithm(values.algorithm)
      const data = encoder.encode(values.input ?? '')
      if (!values.key) {
        return { text: hex(new Uint8Array(await crypto.subtle.digest(algorithm, data))), extension: 'txt' }
      }
      const key = await crypto.subtle.importKey('raw', encoder.encode(values.key), { name: 'HMAC', hash: algorithm }, false, ['sign'])
      const digest = await crypto.subtle.sign('HMAC', key, data)
      return { text: hex(new Uint8Array(digest)), extension: 'txt', summary: `HMAC ${algorithm}` }
    },
  },
  'file-hash': {
    fields: [fileField, algorithmField, { name: 'expected', label: 'Expected hex checksum (optional)', kind: 'text' }],
    run: async ({ files, values }) => {
      if (!files.file) throw new Error('Choose a file.')
      if (files.file.size > maxFileSize) throw new Error('Choose a file no larger than 100 MiB.')
      const digest = await crypto.subtle.digest(hashAlgorithm(values.algorithm), await files.file.arrayBuffer())
      const text = hex(new Uint8Array(digest))
      const expected = values.expected?.trim().toLowerCase()
      if (expected && (!/^[\da-f]+$/u.test(expected) || expected.length !== text.length)) {
        throw new Error('The expected checksum has the wrong format for this algorithm.')
      }
      return { text, extension: 'txt', ...(expected ? { summary: text === expected ? 'Checksum matches.' : 'Checksum does not match.' } : {}) }
    },
  },
  'jwt-inspect': {
    fields: [tokenField],
    run: ({ values }) => jwtResult(values.input ?? ''),
  },
  'jwt-decoder': {
    fields: [
      tokenField,
      choices('algorithm', 'Verification algorithm', jwtAlgorithms),
      keyField,
      { name: 'publicKey', label: 'PEM public key for RSA or ECDSA (optional)', kind: 'textarea' },
    ],
    run: ({ values }) => jwtResult(values.input ?? '', {
      algorithm: values.algorithm || 'HS256',
      secret: values.key || '',
      publicKey: values.publicKey || '',
    }),
  },
}
