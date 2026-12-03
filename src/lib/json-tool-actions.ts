import { query } from 'jsonpath-rfc9535'
import { boundedInteger, choices, type ToolAction, type ToolField, type ToolOutput } from './tool-action-types'
import { lineDiff } from './text-tool-actions'

type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }

const inputField = { name: 'input', label: 'JSON', kind: 'textarea' } satisfies ToolField
const indentation = { name: 'indent', label: 'Indent spaces', kind: 'number', initial: '2' } satisfies ToolField

function parse(text: string): JsonValue {
  if (text.length > 2_000_000) throw new Error('Enter JSON under 2 million characters.')
  const result: JsonValue = JSON.parse(text, (_key, value: unknown) => {
    if (typeof value === 'number' && (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))) {
      throw new Error('A JSON number exceeds exact number precision. Quote it to retain every digit.')
    }
    return value
  })
  // JSON.parse produces only JSON values. Enforce a depth that recursive transformations can handle.
  const pending = [{ value: result, depth: 0 }]
  while (pending.length > 0) {
    const current = pending.pop()
    if (!current) break
    if (current.depth > 100) throw new Error('JSON is nested deeper than 100 levels.')
    if (current.value && typeof current.value === 'object') {
      for (const value of Object.values(current.value)) pending.push({ value, depth: current.depth + 1 })
    }
  }
  return result
}

function json(value: JsonValue, indent = 2): ToolOutput {
  return { text: JSON.stringify(value, null, indent), extension: 'json' }
}

function edit(run: (value: JsonValue, values: Record<string, string>) => ToolOutput, fields: readonly ToolField[] = [inputField]): ToolAction {
  return { fields, run: ({ values }) => run(parse(values.input ?? ''), values) }
}

function isObject(value: JsonValue): value is Record<string, JsonValue> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function sortKeys(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (!isObject(value)) return value
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, sortKeys(value[key])]))
}

function flatten(value: JsonValue): ToolOutput {
  if (!isObject(value) && !Array.isArray(value)) {
    throw new Error('Enter a JSON object or array to flatten.')
  }

  const output: [string, JsonValue][] = []
  function visit(child: JsonValue, path: string) {
    if (Array.isArray(child) && child.length > 0) {
      child.forEach((item, index) => visit(item, `${path}[${index}]`))
    } else if (isObject(child) && Object.keys(child).length > 0) {
      for (const [key, item] of Object.entries(child)) {
        const escaped = key.replace(/[.\\[\]]/gu, '\\$&')
        const next = key === '' ? `${path}[""]` : path ? `${path}.${escaped}` : escaped
        visit(item, next)
      }
    } else {
      output.push([path, child])
    }
  }

  visit(value, '')
  return json(Object.fromEntries(output))
}

function pathParts(path: string): (string | number)[] {
  const pattern = /(?:^|\.)((?:\\[.\\[\]]|[^.\\[\]])+)|\[(?:(0|[1-9]\d*)|"")\]/gyu
  const parts: (string | number)[] = []
  let offset = 0
  while (offset < path.length) {
    const match = pattern.exec(path)
    if (!match || parts.length >= 100) throw new Error('Expected dot paths with optional array indices.')
    const [, key, index] = match
    if (index !== undefined) {
      const numeric = Number(index)
      if (!Number.isInteger(numeric) || numeric > 100_000) throw new Error('Array indices must be between 0 and 100,000.')
      parts.push(numeric)
    } else if (key !== undefined) {
      parts.push(key.replace(/\\([.\\[\]])/gu, '$1'))
    } else {
      parts.push('')
    }
    offset = pattern.lastIndex
  }
  return parts
}

function unflatten(value: JsonValue) {
  if (!isObject(value)) throw new Error('Enter a JSON object with dot-path keys.')
  const entries = Object.entries(value)
  if (entries.length === 1 && entries[0][0] === '') return json(entries[0][1])
  type Branch = { leaf?: JsonValue; children: Map<string | number, Branch> }
  const root: Branch = { children: new Map() }
  for (const [path, item] of entries) {
    let branch = root
    for (const part of pathParts(path)) {
      if (branch.leaf !== undefined) throw new Error('A key conflicts with a nested path.')
      let next = branch.children.get(part)
      if (!next) {
        next = { children: new Map() }
        branch.children.set(part, next)
      }
      branch = next
    }
    if (branch.children.size || branch.leaf !== undefined) throw new Error('A key conflicts with another path.')
    branch.leaf = item
  }

  function read(branch: Branch): JsonValue {
    if (branch.leaf !== undefined) return branch.leaf
    const values: [string, JsonValue][] = []
    const indexes: [number, JsonValue][] = []
    for (const [key, child] of branch.children) {
      if (typeof key === 'number') indexes.push([key, read(child)])
      else values.push([key, read(child)])
    }
    if (!indexes.length) return Object.fromEntries(values)
    if (values.length) throw new Error('A path cannot mix array indices with object keys.')
    const array: JsonValue[] = Array.from({ length: Math.max(...indexes.map(([key]) => key)) + 1 }, () => null)
    for (const [key, item] of indexes) array[key] = item
    return array
  }

  return json(read(root))
}

function scalarType(value: null | string | number | boolean) {
  if (value === null) return 'null'
  return typeof value
}

function inferSchema(value: JsonValue): Record<string, JsonValue> {
  if (isObject(value)) {
    return {
      type: 'object',
      properties: Object.fromEntries(Object.entries(value).map(([key, item]) => [key, inferSchema(item)])),
      required: Object.keys(value),
    }
  }
  if (Array.isArray(value)) {
    const distinct = [...new Set(value.map(item => JSON.stringify(inferSchema(item))))]
    const types = distinct.map(type => parse(type))
    return { type: 'array', ...(types.length > 0 && { items: types.length === 1 ? types[0] : { anyOf: types } }) }
  }
  return { type: typeof value === 'number' && Number.isInteger(value) ? 'integer' : scalarType(value) }
}

function typeScriptType(value: JsonValue, depth = 0): string {
  if (Array.isArray(value)) {
    const options = [...new Set(value.map(item => typeScriptType(item, depth)))]
    return options.length ? `Array<${options.join(' | ')}>` : 'unknown[]'
  }
  if (!isObject(value)) return scalarType(value)
  const fields = Object.entries(value).map(([key, item]) => `${'  '.repeat(depth + 1)}${JSON.stringify(key)}: ${typeScriptType(item, depth + 1)}`)
  return fields.length ? `{\n${fields.join('\n')}\n${'  '.repeat(depth)}}` : 'Record<string, never>'
}

const format = edit((value, values) => json(value, boundedInteger(values.indent, 2, 0, 8)), [inputField, indentation])

export const jsonActions: Record<string, ToolAction> = {
  'json-studio': edit((value, values) => {
    if (values.operation === 'Minify') return json(value, 0)
    if (values.operation === 'Sort keys') return json(sortKeys(value))
    const result = json(value, boundedInteger(values.indent, 2, 0, 8))
    return { ...result, summary: 'Valid JSON.' }
  }, [inputField, choices('operation', 'Operation', ['Format', 'Minify', 'Sort keys']), indentation]),
  'json-formatter': format,
  'json-viewer': edit(value => {
    const summary = Array.isArray(value) ? `${value.length} items` : isObject(value) ? `${Object.keys(value).length} top-level keys` : 'JSON value'
    return { ...json(value), summary }
  }),
  'json-validator': edit(() => ({ text: 'Valid JSON.', extension: 'txt' })),
  'json-schema': edit(value => json({ $schema: 'https://json-schema.org/draft/2020-12/schema', ...inferSchema(value) })),
  'json-diff': edit((value, values) => ({
    text: lineDiff(json(sortKeys(value)).text, json(sortKeys(parse(values.comparison ?? ''))).text),
    extension: 'diff',
  }), [inputField, { name: 'comparison', label: 'Changed JSON', kind: 'textarea' }]),
  'json-minifier': edit(value => json(value, 0)),
  'json-sort-keys': edit(value => json(sortKeys(value))),
  'json-flatten': edit(flatten),
  'json-unflatten': edit(unflatten),
  'json-escape': {
    fields: [{ ...inputField, label: 'Plain text' }],
    run: ({ values }) => json(values.input ?? ''),
  },
  'json-unescape': edit(value => {
    if (typeof value !== 'string') throw new Error('Enter a quoted JSON string literal.')
    return { text: value, extension: 'txt' }
  }, [{ ...inputField, label: 'JSON string literal' }]),
  'json-path': edit((value, values) => json(query(value, values.path || '$')), [
    inputField,
    { name: 'path', label: 'JSONPath query', kind: 'text', initial: '$' },
  ]),
  'json-to-typescript': edit((value, values) => {
    const name = values.name?.trim() || 'Root'
    if (!/^[A-Z][A-Za-z0-9_]*$/u.test(name)) throw new Error('Use a type name such as Root or CustomerRecord.')
    return { text: `export type ${name} = ${typeScriptType(value)}\n`, extension: 'ts' }
  }, [inputField, { name: 'name', label: 'Type name', kind: 'text', initial: 'Root' }]),
}
