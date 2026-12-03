import {
  columnIndex, csvCellLimit, csvCharacterLimit, CsvValidationError, delimiterNames, exportCsv, headerIssues,
  isMissing, parseCsv, rowNumber, type CsvTable,
} from './csv-table'
import { choices, type ToolAction, type ToolField, type ToolInput, type ToolOutput } from './tool-action-types'

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

const jsonLimit = csvCharacterLimit
const depthLimit = 100
const tableOutputLimit = 5_000_000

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

// ---- CSV reshaping ----

type Values = ToolInput['values']

const csvInput: ToolField[] = [
  { name: 'input', label: 'CSV data', kind: 'textarea', placeholder: 'region,product,amount\nNorth,Olives,12\nSouth,Lemons,8' },
  { name: 'file', label: 'CSV or TSV file (optional)', kind: 'file', accept: '.csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain' },
  choices('delimiter', 'Input delimiter', ['Auto', ...delimiterNames]),
  { name: 'hasHeader', label: 'First row contains headers', kind: 'checkbox', initial: 'true' },
]
const safeExport: ToolField = { name: 'safeExport', label: 'Protect formula-like fields for spreadsheets', kind: 'checkbox', initial: 'true' }

async function readText(input: ToolInput, fileName: string, valueName: string) {
  const file = input.files[fileName]
  if (file && file.size > 4 * csvCharacterLimit) throw new CsvValidationError('Choose a file under 8 MB.')
  return file ? file.text() : input.values[valueName] ?? ''
}

function readTable(text: string, values: Values) {
  return parseCsv(text, { delimiterName: values.delimiter, hasHeader: values.hasHeader !== 'false' })
}

function csvAction(fields: readonly ToolField[], run: (table: CsvTable, values: Values) => ToolOutput): ToolAction {
  return {
    fields: [...csvInput, ...fields],
    run: async input => run(readTable(await readText(input, 'file', 'input'), input.values), input.values),
  }
}

function csvDownload(table: CsvTable, values: Values, summary: string[] = []) {
  if (table.headers.length * (table.rows.length + 1) > csvCellLimit) throw new Error('The result would have more than 250,000 fields.')
  let chars = 0
  for (const row of table.hasHeader ? [table.headers, ...table.rows] : table.rows) {
    for (const cell of row) chars += cell.length + 4
    if (chars > tableOutputLimit) throw new Error('The CSV result would be too large. Use fewer rows or columns.')
  }
  return exportCsv(table, { safeExport: values.safeExport !== 'false', summary })
}

// Like columnIndex, but a header that is itself a number (such as a year) matches by name first.
function pickColumn(table: CsvTable, selection: string | undefined, fallback?: number) {
  const key = selection?.trim() ?? ''
  const index = table.headers.indexOf(key)
  if (key && index !== -1 && table.headers.lastIndexOf(key) === index) return index
  return columnIndex(table, selection, fallback)
}

function columnList(table: CsvTable, selection: string | undefined) {
  const indexes = (selection ?? '').split(',').filter(part => part.trim()).map(part => pickColumn(table, part))
  if (new Set(indexes).size !== indexes.length) throw new Error('Each column can be listed only once.')
  return indexes
}

function uniqueName(name: string, used: Set<string>) {
  let candidate = name
  for (let suffix = 2; used.has(candidate); suffix++) candidate = `${name} ${suffix}`
  used.add(candidate)
  return candidate
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
const blankLabel = '(blank)'

// Exact decimal arithmetic so sums such as 0.1 + 0.2 come out as 0.3.
type Decimal = { units: bigint; scale: number }
// The project targets below ES2020, so BigInt literals (0n) are unavailable.
const [zero, one, two, ten] = [0, 1, 2, 10].map(BigInt)

function parseDecimal(text: string): Decimal | undefined {
  const match = /^([+-]?)(\d*)(?:\.(\d*))?$/u.exec(text.trim())
  if (!match || !(match[2] || match[3])) return undefined
  const fraction = match[3] ?? ''
  if (fraction.length > 20 || match[2].length > 30) return undefined
  const units = BigInt(`${match[2] || '0'}${fraction}`)
  return { units: match[1] === '-' ? -units : units, scale: fraction.length }
}

function formatDecimal(units: bigint, scale: number) {
  const negative = units < zero
  const digits = (negative ? -units : units).toString().padStart(scale + 1, '0')
  const whole = digits.slice(0, digits.length - scale)
  const fraction = digits.slice(digits.length - scale).replace(/0+$/u, '')
  const text = fraction ? `${whole}.${fraction}` : whole
  return negative && text !== '0' ? `-${text}` : text
}

function roundedQuotient(numerator: bigint, denominator: bigint) {
  const quotient = numerator / denominator
  const remainder = numerator % denominator
  const twice = two * (remainder < zero ? -remainder : remainder)
  if (twice < denominator) return quotient
  return numerator < zero ? quotient - one : quotient + one
}

const aggregates = ['Count rows', 'Sum', 'Average'] as const
type Aggregate = typeof aggregates[number]
type Bucket = { rows: number; values: number; sum: bigint }

function pivotTable(table: CsvTable, values: Values) {
  const aggregate = (values.aggregate ?? 'Count rows') as Aggregate
  if (!aggregates.includes(aggregate)) throw new Error('Choose Count rows, Sum or Average.')
  const rowColumn = pickColumn(table, values.rowColumn, 0)
  const pivotColumn = values.columnColumn?.trim() ? pickColumn(table, values.columnColumn) : undefined
  const valueColumn = aggregate === 'Count rows' ? undefined : pickColumn(table, values.valueColumn)

  const numbers = table.rows.map((row, index) => {
    if (valueColumn === undefined || isMissing(row[valueColumn])) return undefined
    const number = parseDecimal(row[valueColumn])
    if (!number) {
      throw new Error(`Row ${rowNumber(table, index)}: "${row[valueColumn]}" in ${table.headers[valueColumn]} is not a plain number. Use digits with an optional sign and decimal point.`)
    }
    return number
  })
  const scale = numbers.reduce((max, number) => Math.max(max, number?.scale ?? 0), 0)

  const label = (value: string) => value.trim() || blankLabel
  const rowKeys = new Set<string>()
  const columnKeys = new Set<string>()
  const buckets = new Map<string, Bucket>()
  const add = (key: string, number: Decimal | undefined) => {
    const bucket = buckets.get(key) ?? { rows: 0, values: 0, sum: zero }
    bucket.rows++
    if (number) {
      bucket.values++
      bucket.sum += number.units * ten ** BigInt(scale - number.scale)
    }
    buckets.set(key, bucket)
  }
  for (const [index, row] of table.rows.entries()) {
    const rowKey = label(row[rowColumn])
    const columnKey = pivotColumn === undefined ? '' : label(row[pivotColumn])
    rowKeys.add(rowKey)
    columnKeys.add(columnKey)
    if ((rowKeys.size + 2) * (columnKeys.size + 2) > csvCellLimit) throw new Error('The pivot table would have more than 250,000 fields.')
    // Cells, row totals, column totals and the grand total share one keyed map.
    for (const key of [`${rowKey}\0${columnKey}`, `${rowKey}\0\u0001`, `\u0001\0${columnKey}`, '\u0001\0\u0001']) add(key, numbers[index])
  }
  if (!rowKeys.size) throw new Error('Enter at least one data row to pivot.')

  const cell = (bucket: Bucket | undefined) => {
    if (aggregate === 'Count rows') return String(bucket?.rows ?? 0)
    if (!bucket?.values) return ''
    if (aggregate === 'Sum') return formatDecimal(bucket.sum, scale)
    const places = Math.max(scale, 6)
    return formatDecimal(roundedQuotient(bucket.sum * ten ** BigInt(places - scale), BigInt(bucket.values)), places)
  }
  const rowsSorted = [...rowKeys].sort(collator.compare)
  const columnsSorted = [...columnKeys].sort(collator.compare)
  const measure = aggregate === 'Count rows' ? 'Count' : `${aggregate} of ${table.headers[valueColumn!]}`
  const used = new Set([table.headers[rowColumn]])
  const headers = [
    table.headers[rowColumn],
    ...(pivotColumn === undefined ? [uniqueName(measure, used)] : [...columnsSorted.map(key => uniqueName(key, used)), uniqueName('Total', used)]),
  ]
  const line = (key: string) => [
    ...columnsSorted.map(column => cell(buckets.get(`${key}\0${column}`))),
    ...(pivotColumn === undefined ? [] : [cell(buckets.get(`${key}\0\u0001`))]),
  ]
  const rows = [...rowsSorted.map(key => [key, ...line(key)]), ['Total', ...line('\u0001')]]
  const skipped = valueColumn === undefined ? 0 : numbers.filter(number => !number).length
  return csvDownload({ headers, rows, delimiter: table.delimiter, hasHeader: true }, values, [
    `${measure} by ${table.headers[rowColumn]}${pivotColumn === undefined ? '' : ` and ${table.headers[pivotColumn]}`}`,
    ...(skipped ? [`${plural(skipped, 'blank value')} skipped`] : []),
  ])
}

function unpivotTable(table: CsvTable, values: Values) {
  const issues = headerIssues(table.headers)
  if (issues.length) throw new CsvValidationError(issues.join('\n'))
  const ids = columnList(table, values.idColumns)
  const listed = columnList(table, values.valueColumns)
  const melted = listed.length ? listed : table.headers.map((_, index) => index).filter(index => !ids.includes(index))
  if (melted.some(index => ids.includes(index))) throw new Error('A column cannot be both an identifier and a value column.')
  if (!melted.length) throw new Error('Leave at least one column to unpivot.')
  const variable = values.variableName?.trim() || 'attribute'
  const value = values.valueName?.trim() || 'value'
  const headers = [...ids.map(index => table.headers[index]), variable, value]
  if (new Set(headers).size !== headers.length) throw new Error('The attribute and value column names must differ from each other and the identifier columns.')
  if (headers.length * (table.rows.length * melted.length + 1) > csvCellLimit) throw new Error('The long table would have more than 250,000 fields.')
  const skipBlank = values.skipBlank === 'true'
  const rows = table.rows.flatMap(row => melted.flatMap(index => skipBlank && isMissing(row[index])
    ? []
    : [[...ids.map(id => row[id]), table.headers[index], row[index]]]))
  return csvDownload({ headers, rows, delimiter: table.delimiter, hasHeader: true }, values, [
    `${plural(table.rows.length, 'row')} × ${plural(melted.length, 'column')} unpivoted to ${plural(rows.length, 'row')}`,
  ])
}

async function joinTables(input: ToolInput): Promise<ToolOutput> {
  const { values } = input
  const read = async (side: 'left' | 'right') => {
    try {
      return readTable(await readText(input, `${side}File`, side), values)
    } catch (error) {
      throw new Error(`${side === 'left' ? 'Left' : 'Right'} CSV: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const left = await read('left')
  const right = await read('right')
  const leftKey = pickColumn(left, values.leftKey, 0)
  const rightKey = pickColumn(right, values.rightKey?.trim() ? values.rightKey : values.leftKey, 0)
  const outer = values.joinType === 'Left join'

  // Keys match after trimming surrounding spaces; blank keys never match, as with SQL NULL.
  const index = new Map<string, string[][]>()
  for (const row of right.rows) {
    const key = row[rightKey].trim()
    if (!key) continue
    const matches = index.get(key)
    if (matches) matches.push(row)
    else index.set(key, [row])
  }
  const repeated = [...index.entries()].filter(([, rows]) => rows.length > 1)
  if (repeated.length && values.duplicates === 'Stop with an error') {
    const examples = repeated.slice(0, 5).map(([key, rows]) => `"${key}" (${rows.length} rows)`).join(', ')
    throw new Error(`The right CSV repeats ${plural(repeated.length, 'key')}: ${examples}. Remove duplicates or keep every match.`)
  }

  const used = new Set(left.headers)
  const rightColumns = right.headers.map((_, column) => column).filter(column => column !== rightKey)
  const headers = [...left.headers, ...rightColumns.map(column => uniqueName(
    used.has(right.headers[column]) ? `${right.headers[column]} (right)` : right.headers[column], used,
  ))]
  const rows: string[][] = []
  let matched = 0
  for (const row of left.rows) {
    const matches = index.get(row[leftKey].trim()) ?? []
    if (matches.length) matched++
    else if (!outer) continue
    for (const other of matches.length ? matches : [undefined]) {
      rows.push([...row, ...rightColumns.map(column => other?.[column] ?? '')])
      if (rows.length * headers.length > csvCellLimit) throw new Error('The joined table would have more than 250,000 fields.')
    }
  }
  return csvDownload({ headers, rows, delimiter: left.delimiter, hasHeader: true }, values, [
    `${plural(matched, 'left row')} matched`,
    ...(left.rows.length > matched ? [`${plural(left.rows.length - matched, 'left row')} ${outer ? 'kept without a match' : 'dropped'}`] : []),
    ...(repeated.length ? [`${plural(repeated.length, 'right key')} matched more than one row`] : []),
  ])
}

// ---- Table formats ----

function lengthOf(text: string) {
  return Array.from(text).length
}

const alignments = ['Numbers right', 'Left', 'Center', 'Right', 'None'] as const

// GitHub Flavored Markdown tables: a pipe inside a cell must be written as \|, and a cell cannot span lines.
function markdownCell(value: string) {
  return value.trim().replace(/\r\n|\r|\n/gu, '<br>').replaceAll('|', '\\|')
}

function csvToMarkdown(table: CsvTable, values: Values): ToolOutput {
  const alignment = values.alignment ?? 'Numbers right'
  if (!(alignments as readonly string[]).includes(alignment)) throw new Error('Choose a supported alignment.')
  const headers = table.headers.map(markdownCell)
  const rows = table.rows.map(row => row.map(markdownCell))
  const pad = values.pad !== 'false'
  const widths = headers.map((header, column) => pad
    ? rows.reduce((width, row) => Math.max(width, lengthOf(row[column])), Math.max(3, lengthOf(header)))
    : 3)
  if (pad && widths.reduce((width, cell) => width + cell + 3, 3) * (rows.length + 2) > tableOutputLimit) {
    throw new Error('The padded table would be too large. Turn off column padding or use fewer rows.')
  }
  const numeric = table.headers.map((_, column) => table.rows.some(row => !isMissing(row[column]))
    && table.rows.every(row => isMissing(row[column]) || parseDecimal(row[column].replaceAll(',', '')) !== undefined))
  const align = (column: number) => alignment === 'Numbers right' ? (numeric[column] ? 'Right' : 'None') : alignment
  const rule = widths.map((width, column) => {
    const kind = align(column)
    if (kind === 'Left') return `:${'-'.repeat(width - 1)}`
    if (kind === 'Right') return `${'-'.repeat(width - 1)}:`
    if (kind === 'Center') return `:${'-'.repeat(width - 2)}:`
    return '-'.repeat(width)
  })
  const line = (cells: string[]) => `| ${cells.map((cell, column) => {
    if (!pad) return cell
    const space = ' '.repeat(widths[column] - lengthOf(cell))
    return align(column) === 'Right' ? space + cell : cell + space
  }).join(' | ')} |`
  return {
    text: [line(headers), line(rule), ...rows.map(line)].join('\n'),
    extension: 'md',
    summary: `${plural(table.rows.length, 'row')} × ${plural(table.headers.length, 'column')}`,
  }
}

function splitMarkdownRow(line: string) {
  let text = line.trim()
  if (text.startsWith('|')) text = text.slice(1)
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1)
  const cells = ['']
  for (let index = 0; index < text.length; index++) {
    if (text[index] === '\\' && text[index + 1] === '|') {
      cells[cells.length - 1] += '|'
      index++
    } else if (text[index] === '|') {
      cells.push('')
    } else {
      cells[cells.length - 1] += text[index]
    }
  }
  return cells.map(cell => cell.trim())
}

function isDelimiterRow(line: string, width: number) {
  const cells = splitMarkdownRow(line)
  return cells.length === width && cells.every(cell => /^:?-+:?$/u.test(cell))
}

function markdownTables(text: string) {
  const lines = text.replace(/^﻿/u, '').split(/\r\n|\r|\n/u)
  const tables: { headers: string[]; rows: string[][] }[] = []
  let fence = ''
  for (let index = 0; index < lines.length - 1; index++) {
    const line = lines[index]
    const marker = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1]
    if (marker && (!fence || (marker[0] === fence[0] && marker.length >= fence.length))) {
      fence = fence ? '' : marker
      continue
    }
    if (fence || /^ {4}|^\t/u.test(line) || !line.includes('|')) continue
    const headers = splitMarkdownRow(line)
    if (!isDelimiterRow(lines[index + 1], headers.length)) continue
    const rows: string[][] = []
    index += 2
    // The table ends at a blank line or the start of another block such as a heading, quote or fence.
    for (; index < lines.length && lines[index].trim() && !/^ {0,3}(?:#{1,6}(?:\s|$)|>|`{3}|~{3})/u.test(lines[index]); index++) {
      const cells = splitMarkdownRow(lines[index])
      rows.push(headers.map((_, column) => cells[column] ?? ''))
      if ((rows.length + 1) * headers.length > csvCellLimit) throw new Error('The table has more than 250,000 fields.')
    }
    tables.push({ headers, rows })
    index-- // Let the outer loop see the line that ended the table, which may open a fence.
  }
  return tables
}

function markdownToCsv(values: Values): ToolOutput {
  const text = values.input ?? ''
  if (text.length > csvCharacterLimit) throw new Error('Enter Markdown under 2 million characters.')
  const tables = markdownTables(text)
  if (!tables.length) throw new Error('No Markdown table found. A table needs a header row followed by a delimiter row such as | --- | --- |.')
  const number = boundedNumber(values.tableNumber, 1, tables.length)
  const breaks = values.breaks !== 'false'
  const clean = (cell: string) => breaks ? cell.replace(/<br\s*\/?>/giu, '\n') : cell
  const table = tables[number - 1]
  return csvDownload({ headers: table.headers.map(clean), rows: table.rows.map(row => row.map(clean)), delimiter: ',', hasHeader: true }, values, [
    `Table ${number} of ${tables.length}`,
  ])
}

function boundedNumber(input: string | undefined, fallback: number, max: number) {
  const value = input?.trim() ? Number(input) : fallback
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new Error(max === 1 ? 'The input has only one table. Enter 1.' : `Enter a table number from 1 to ${max}.`)
  }
  return value
}

const htmlEntities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/gu, char => htmlEntities[char])
}

function csvToHtml(table: CsvTable, values: Values): ToolOutput {
  const cell = (value: string) => escapeHtml(value).replace(/\r\n|\r|\n/gu, '<br>')
  const caption = values.caption?.trim()
  const lines = ['<table>']
  if (caption) lines.push(`  <caption>${cell(caption)}</caption>`)
  if (table.hasHeader) {
    lines.push('  <thead>', '    <tr>', ...table.headers.map(header => `      <th scope="col">${cell(header)}</th>`), '    </tr>', '  </thead>')
  }
  lines.push('  <tbody>')
  for (const row of table.rows) lines.push('    <tr>', ...row.map(value => `      <td>${cell(value)}</td>`), '    </tr>')
  lines.push('  </tbody>', '</table>')
  return { text: `${lines.join('\n')}\n`, extension: 'html', summary: `${plural(table.rows.length, 'row')} × ${plural(table.headers.length, 'column')}` }
}

const overflowModes = ['Stop with an error', 'Keep in last column', 'Drop extra characters'] as const

// Widths count Unicode code points, so an emoji or accented letter is one character, not two UTF-16 units.
async function fixedWidthToCsv(input: ToolInput): Promise<ToolOutput> {
  const { values } = input
  const text = await readText(input, 'file', 'input')
  if (text.length > csvCharacterLimit) throw new Error('Enter text under 2 million characters.')
  const widths = (values.widths ?? '').split(/[\s,]+/u).filter(Boolean).map(part => {
    const width = Number(part)
    if (!Number.isSafeInteger(width) || width < 1 || width > 10_000) throw new Error(`"${part}" is not a column width. Use whole numbers from 1 to 10,000, such as 10,6,8.`)
    return width
  })
  if (!widths.length) throw new Error('Enter the column widths in characters, such as 10,6,8.')
  if (widths.length > 1_000) throw new Error('Enter no more than 1,000 column widths.')
  const overflow = values.overflow ?? overflowModes[0]
  if (!(overflowModes as readonly string[]).includes(overflow)) throw new Error('Choose how to handle long lines.')
  const total = widths.reduce((sum, width) => sum + width, 0)
  const trim = values.trim !== 'false'
  const names = (values.names ?? '').split(',').map(name => name.trim())
  if (names.some(Boolean) && names.length !== widths.length) {
    throw new Error(`Enter ${plural(widths.length, 'column name')} to match the widths, or leave names empty.`)
  }

  const lines = text.replace(/^﻿/u, '').split(/\r\n|\r|\n/u)
  if (lines.at(-1) === '') lines.pop()
  const split = (line: string, number: number) => {
    const chars = Array.from(line)
    if (chars.length > total && overflow === 'Stop with an error') {
      throw new Error(`Line ${number} has ${chars.length} characters, more than the ${total} the widths cover. Add a column or choose another overflow option.`)
    }
    let offset = 0
    return widths.map((width, column) => {
      const end = column === widths.length - 1 && overflow === 'Keep in last column' ? chars.length : offset + width
      const cell = chars.slice(offset, end).join('')
      offset += width
      return trim ? cell.trim() : cell
    })
  }

  const records: string[][] = []
  let headers: string[] | undefined
  let blank = 0
  let long = 0
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) {
      blank++
      continue
    }
    const cells = split(line, index + 1)
    if (lengthOf(line) > total) long++
    if (!headers && values.firstLineHeader === 'true') headers = cells
    else records.push(cells)
    if ((records.length + 1) * widths.length > csvCellLimit) throw new Error('The result would have more than 250,000 fields.')
  }
  if (names.some(Boolean)) headers = names
  if (!records.length) throw new Error('Enter at least one non-blank data line.')
  return csvDownload({
    headers: headers ?? widths.map((_, column) => `Column ${column + 1}`),
    rows: records,
    delimiter: ',',
    hasHeader: true,
  }, values, [
    ...(blank ? [`${plural(blank, 'blank line')} skipped`] : []),
    ...(long ? [`${plural(long, 'line')} longer than ${total} characters ${overflow === 'Keep in last column' ? 'kept in the last column' : 'cut at the last column'}`] : []),
  ])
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
  'csv-transpose': csvAction([safeExport], (table, values) => {
    const grid = table.hasHeader ? [table.headers, ...table.rows] : table.rows
    const rows = table.headers.map((_, column) => grid.map(row => row[column]))
    return csvDownload({ headers: rows[0], rows, delimiter: table.delimiter, hasHeader: false }, values, [
      `${plural(grid.length, 'row')} became ${plural(grid.length, 'column')}`,
    ])
  }),
  'csv-pivot-table': csvAction([
    { name: 'rowColumn', label: 'Row groups: column name or number', kind: 'text', placeholder: 'region' },
    { name: 'columnColumn', label: 'Column groups: column name or number (optional)', kind: 'text', placeholder: 'product' },
    choices('aggregate', 'Summarize by', aggregates),
    { name: 'valueColumn', label: 'Value column for Sum or Average', kind: 'text', placeholder: 'amount' },
    safeExport,
  ], pivotTable),
  'csv-unpivot': csvAction([
    { name: 'idColumns', label: 'Identifier columns to keep, comma-separated', kind: 'text', placeholder: 'region' },
    { name: 'valueColumns', label: 'Columns to unpivot (optional, default all others)', kind: 'text', placeholder: '2025,2026' },
    { name: 'variableName', label: 'Name for the former header column', kind: 'text', initial: 'attribute' },
    { name: 'valueName', label: 'Name for the value column', kind: 'text', initial: 'value' },
    { name: 'skipBlank', label: 'Skip blank values', kind: 'checkbox' },
    safeExport,
  ], unpivotTable),
  'csv-join': {
    fields: [
      { name: 'left', label: 'Left CSV', kind: 'textarea', placeholder: 'id,name\n1,Olives\n2,Lemons' },
      { name: 'leftFile', label: 'Left CSV file (optional)', kind: 'file', accept: '.csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain' },
      { name: 'right', label: 'Right CSV', kind: 'textarea', placeholder: 'id,price\n1,4.50\n3,2.00' },
      { name: 'rightFile', label: 'Right CSV file (optional)', kind: 'file', accept: '.csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain' },
      choices('delimiter', 'Input delimiter', ['Auto', ...delimiterNames]),
      { name: 'hasHeader', label: 'First rows contain headers', kind: 'checkbox', initial: 'true' },
      { name: 'leftKey', label: 'Left key column name or number', kind: 'text', placeholder: 'id' },
      { name: 'rightKey', label: 'Right key column (optional, default same as left)', kind: 'text' },
      choices('joinType', 'Join type', ['Inner join', 'Left join']),
      choices('duplicates', 'When a right key repeats', ['Keep every match', 'Stop with an error']),
      safeExport,
    ],
    run: joinTables,
  },
  'csv-to-markdown-table': csvAction([
    choices('alignment', 'Column alignment', alignments),
    { name: 'pad', label: 'Pad columns to line up in plain text', kind: 'checkbox', initial: 'true' },
  ], csvToMarkdown),
  'markdown-table-to-csv': {
    fields: [
      { name: 'input', label: 'Markdown containing a table', kind: 'textarea', placeholder: '| name | amount |\n| --- | ---: |\n| Olives | 12 |' },
      { name: 'tableNumber', label: 'Table number', kind: 'number', initial: '1' },
      { name: 'breaks', label: 'Turn <br> tags into line breaks', kind: 'checkbox', initial: 'true' },
      safeExport,
    ],
    run: ({ values }) => markdownToCsv(values),
  },
  'csv-to-html-table': csvAction([
    { name: 'caption', label: 'Caption (optional)', kind: 'text' },
  ], csvToHtml),
  'fixed-width-to-csv': {
    fields: [
      { name: 'input', label: 'Fixed-width text', kind: 'textarea', placeholder: 'Olives    12  Lisbon\nLemons    8   Porto' },
      { name: 'file', label: 'Text file (optional)', kind: 'file', accept: '.txt,.dat,.prn,text/plain' },
      { name: 'widths', label: 'Column widths in characters, comma-separated', kind: 'text', placeholder: '10,4,6' },
      { name: 'names', label: 'Column names, comma-separated (optional)', kind: 'text', placeholder: 'product,amount,city' },
      { name: 'firstLineHeader', label: 'First line contains headers', kind: 'checkbox' },
      { name: 'trim', label: 'Trim padding spaces', kind: 'checkbox', initial: 'true' },
      choices('overflow', 'Lines longer than the widths', overflowModes),
      safeExport,
    ],
    run: fixedWidthToCsv,
  },
} satisfies Record<string, ToolAction>
