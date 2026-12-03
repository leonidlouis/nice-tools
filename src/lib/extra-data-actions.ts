import { csvCharacterLimit } from './csv-table'
import { type ToolAction, type ToolField, type ToolOutput } from './tool-action-types'

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

const jsonLimit = csvCharacterLimit
const depthLimit = 100

function isObject(value: Json): value is { [key: string]: Json } {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function checkDepth(value: Json) {
  const pending: { value: Json; depth: number }[] = [{ value, depth: 0 }]
  for (let current = pending.pop(); current; current = pending.pop()) {
    if (current.depth > depthLimit) throw new Error(`JSON is nested deeper than ${depthLimit} levels.`)
    if (current.value && typeof current.value === 'object') {
      for (const child of Object.values(current.value)) pending.push({ value: child, depth: current.depth + 1 })
    }
  }
}

// Same rule as the other JSON tools: refuse numbers JavaScript would silently round instead of rewriting them.
function parseJson(text: string, label = 'JSON'): Json {
  if (text.length > jsonLimit) throw new Error(`Enter ${label} under 2 million characters.`)
  if (!text.trim()) throw new Error(`Enter ${label}.`)
  let value: Json
  try {
    value = JSON.parse(text.replace(/^﻿/u, ''), (_key, child: unknown) => {
      if (typeof child === 'number' && (!Number.isFinite(child) || (Number.isInteger(child) && !Number.isSafeInteger(child)))) {
        throw new RangeError('A JSON number exceeds exact number precision. Quote it to retain every digit.')
      }
      return child
    })
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error(`${label} is not valid: ${error.message}`)
    throw error
  }
  checkDepth(value)
  return value
}

function jsonOutput(value: Json, summary?: string): ToolOutput {
  return { text: JSON.stringify(value, null, 2), extension: 'json', summary }
}

function plural(count: number, word: string, many = `${word}s`) {
  return `${count.toLocaleString('en')} ${count === 1 ? word : many}`
}

function describe(value: Json) {
  if (Array.isArray(value)) return `Array with ${plural(value.length, 'item')}`
  if (isObject(value)) return `Object with ${plural(Object.keys(value).length, 'member')}`
  return value === null ? 'null' : typeof value
}

const jsonInput = { name: 'input', label: 'JSON', kind: 'textarea' } satisfies ToolField

function jsonToJsonl(text: string): ToolOutput {
  const value = parseJson(text)
  if (!Array.isArray(value)) throw new Error('Enter a JSON array. Each item becomes one JSON Lines record.')
  if (!value.length) throw new Error('The array is empty, so there are no records to write.')
  const others = value.filter(item => !isObject(item)).length
  return {
    text: `${value.map(item => JSON.stringify(item)).join('\n')}\n`,
    extension: 'jsonl',
    summary: [plural(value.length, 'record'), ...(others ? [`${plural(others, 'item')} not an object`] : [])].join(' · '),
  }
}

function jsonlToJson(text: string): ToolOutput {
  if (text.length > jsonLimit) throw new Error('Enter JSON Lines under 2 million characters.')
  const lines = text.replace(/^﻿/u, '').split(/\r?\n/u)
  const records: Json[] = []
  let blank = 0
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) {
      blank++
      continue
    }
    try {
      records.push(parseJson(line))
    } catch (error) {
      throw new Error(`Line ${index + 1}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  if (!records.length) throw new Error('Enter at least one JSON value per line.')
  // A trailing newline ends the last record; it is not a skipped line.
  const skipped = blank - (lines.at(-1) === '' ? 1 : 0)
  return jsonOutput(records, [plural(records.length, 'record'), ...(skipped ? [`${plural(skipped, 'blank line')} skipped`] : [])].join(' · '))
}

// RFC 6901: "" is the whole document; each token follows "/" and decodes ~1 to "/" before ~0 to "~".
function pointerTokens(input: string) {
  let pointer = input
  if (pointer.startsWith('#')) {
    try {
      pointer = decodeURIComponent(pointer.slice(1))
    } catch {
      throw new Error('The URI fragment pointer has invalid percent-encoding.')
    }
  }
  if (pointer === '') return []
  if (!pointer.startsWith('/')) throw new Error('A JSON Pointer is empty or starts with "/", for example /items/0/name.')
  return pointer.slice(1).split('/').map(token => {
    if (/~(?![01])/u.test(token)) throw new Error(`"${token}" has an invalid escape. Use ~0 for "~" and ~1 for "/".`)
    return token.replaceAll('~1', '/').replaceAll('~0', '~')
  })
}

function encodeToken(token: string) {
  return token.replaceAll('~', '~0').replaceAll('/', '~1')
}

function resolvePointer(document: Json, pointer: string): Json {
  let value = document
  let path = ''
  for (const token of pointerTokens(pointer)) {
    const at = path || 'the document root'
    if (Array.isArray(value)) {
      if (token === '-') throw new Error(`"-" at ${at} names the position after the last item, which has no value.`)
      if (!/^(?:0|[1-9]\d*)$/u.test(token)) throw new Error(`"${token}" is not an array index at ${at}. Use 0, 1, 2… without leading zeros.`)
      const index = Number(token)
      if (index >= value.length) throw new Error(`Index ${token} is out of range at ${at}, which has ${plural(value.length, 'item')}.`)
      value = value[index]
    } else if (isObject(value)) {
      if (!Object.hasOwn(value, token)) throw new Error(`No member "${token}" at ${at}.`)
      value = value[token]
    } else {
      throw new Error(`${at} is ${value === null ? 'null' : `a ${typeof value}`}, so "${token}" cannot be looked up in it.`)
    }
    path += `/${encodeToken(token)}`
  }
  return value
}

// RFC 7396 section 2: objects merge member by member, null removes a member, anything else replaces the target.
function mergePatch(target: Json, patch: Json, counts: { set: number; removed: number }): Json {
  if (!isObject(patch)) {
    counts.set++
    return patch
  }
  // Build through a Map and Object.fromEntries so keys such as "__proto__" stay ordinary members.
  const result = new Map<string, Json>(isObject(target) ? Object.entries(target) : [])
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) {
      if (result.delete(key)) counts.removed++
    } else {
      result.set(key, mergePatch(result.get(key) ?? null, value, counts))
    }
  }
  return Object.fromEntries(result)
}

export const extraDataActions = {
  'json-to-jsonl': {
    fields: [{ ...jsonInput, label: 'JSON array', placeholder: '[{"id":1,"name":"Olives"},{"id":2,"name":"Lemons"}]' }],
    run: ({ values }) => jsonToJsonl(values.input ?? ''),
  },
  'jsonl-to-json': {
    fields: [{ name: 'input', label: 'JSON Lines', kind: 'textarea', placeholder: '{"id":1,"name":"Olives"}\n{"id":2,"name":"Lemons"}' }],
    run: ({ values }) => jsonlToJson(values.input ?? ''),
  },
  'json-pointer': {
    fields: [
      { ...jsonInput, placeholder: '{"items":[{"name":"Olives"}]}' },
      { name: 'pointer', label: 'JSON Pointer (RFC 6901)', kind: 'text', initial: '', placeholder: '/items/0/name' },
    ],
    run: ({ values }) => {
      const value = resolvePointer(parseJson(values.input ?? ''), values.pointer ?? '')
      return jsonOutput(value, describe(value))
    },
  },
  'json-merge-patch': {
    fields: [
      { ...jsonInput, label: 'Target JSON', placeholder: '{"title":"Hello","author":{"name":"Ada","email":"ada@example.com"}}' },
      { name: 'patch', label: 'Merge patch (RFC 7396)', kind: 'textarea', placeholder: '{"title":"Hi","author":{"email":null}}' },
    ],
    run: ({ values }) => {
      const target = parseJson(values.input ?? '', 'Target JSON')
      const patch = parseJson(values.patch ?? '', 'Merge patch')
      const counts = { set: 0, removed: 0 }
      const result = mergePatch(target, patch, counts)
      if (JSON.stringify(result).length > jsonLimit) throw new Error('The merged JSON would exceed 2 million characters.')
      return jsonOutput(result, `${plural(counts.set, 'value')} set · ${plural(counts.removed, 'member')} removed`)
    },
  },
} satisfies Record<string, ToolAction>
