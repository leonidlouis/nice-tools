import Papa from 'papaparse'
import type { ToolOutput } from './tool-action-types'

const delimiters = new Map([
  ['Comma', ','],
  ['Semicolon', ';'],
  ['Tab', '\t'],
  ['Pipe', '|'],
])
export const delimiterNames = [...delimiters.keys()]

export const csvCharacterLimit = 2_000_000
export const csvCellLimit = 250_000

export type CsvTable = {
  headers: string[]
  rows: string[][]
  delimiter: string
  hasHeader: boolean
}

export class CsvValidationError extends Error {}

export function namedDelimiter(name: string) {
  const delimiter = delimiters.get(name)
  if (delimiter === undefined) throw new Error('Choose a supported delimiter.')
  return delimiter
}

function parseRows(source: string, delimiter: string, firstOnly = false): string[][] {
  const separator = new RegExp(`[${delimiter}"\\r\\n]`, 'g')
  const records: string[][] = []
  let row: string[] = []
  let offset = 0
  let cells = 0

  while (offset < source.length) {
    if (source[offset] === '"') {
      const chunks: string[] = []
      let start = ++offset
      while (true) {
        const quote = source.indexOf('"', start)
        if (quote === -1) {
          throw new CsvValidationError(`Row ${records.length + 1}, field ${row.length + 1} is missing a closing quote.`)
        }
        if (source[quote + 1] !== '"') {
          chunks.push(source.slice(start, quote))
          offset = quote + 1
          break
        }
        chunks.push(source.slice(start, quote + 1))
        start = quote + 2
      }
      row.push(chunks.join(''))
      if (offset < source.length && ![delimiter, '\r', '\n'].includes(source[offset])) {
        throw new CsvValidationError(`Row ${records.length + 1}, field ${row.length} has text after a closing quote.`)
      }
    } else {
      separator.lastIndex = offset
      const end = separator.exec(source)?.index ?? source.length
      if (source[end] === '"') {
        throw new CsvValidationError(`Row ${records.length + 1}, field ${row.length + 1} has a quote in an unquoted field.`)
      }
      row.push(source.slice(offset, end))
      offset = end
    }

    cells++
    if (cells > csvCellLimit) throw new CsvValidationError('Enter CSV with no more than 250,000 fields.')
    if (source[offset] === delimiter) {
      offset++
      if (offset === source.length) {
        row.push('')
        cells++
      }
    } else if (offset < source.length) {
      if (firstOnly) return [row]
      offset += source[offset] === '\r' && source[offset + 1] === '\n' ? 2 : 1
      records.push(row)
      row = []
    }
  }

  if (row.length) records.push(row)
  return records
}

function detectDelimiter(source: string) {
  const options = [...delimiters.values()]
  const guess = Papa.parse(source, { preview: 20, skipEmptyLines: true, delimitersToGuess: options })
  if (!guess.errors.some(error => error.code === 'UndetectableDelimiter')) return guess.meta.delimiter

  // Short records can make every candidate fall below Papa Parse's detection threshold.
  let delimiter = ','
  let width = 1
  for (const candidate of options) {
    try {
      const fields = parseRows(source, candidate, true)[0].length
      if (fields > width) {
        delimiter = candidate
        width = fields
      }
    } catch (error) {
      if (!(error instanceof CsvValidationError)) throw error
    }
  }
  return delimiter
}

export function parseCsv(
  input: string,
  { delimiterName = 'Auto', hasHeader = true, allowShortRows = false } = {},
): CsvTable {
  if (input.length > csvCharacterLimit) throw new CsvValidationError('Enter CSV under 2 million characters.')
  const source = input.replace(/^\uFEFF/u, '')
  if (!source.trim()) throw new CsvValidationError('Enter CSV data.')

  const delimiter = delimiterName === 'Auto' ? detectDelimiter(source) : namedDelimiter(delimiterName)
  const records = parseRows(source, delimiter)
  const width = records[0].length
  const widthIssues: string[] = []
  let badRows = 0
  for (const [index, row] of records.entries()) {
    if (row.length === width || (allowShortRows && row.length < width)) continue
    badRows++
    if (widthIssues.length < 8) {
      widthIssues.push(`Row ${index + 1} has ${row.length} ${row.length === 1 ? 'field' : 'fields'}; expected ${width}.`)
    }
  }
  if (badRows > widthIssues.length) widthIssues.push(`And ${badRows - widthIssues.length} more rows with a different width.`)
  if (widthIssues.length) throw new CsvValidationError(widthIssues.join('\n'))
  if (width * records.length > csvCellLimit) throw new CsvValidationError('Enter CSV with no more than 250,000 fields, including missing fields.')

  return {
    headers: hasHeader ? records[0] : Array.from({ length: width }, (_, index) => `Column ${index + 1}`),
    rows: hasHeader ? records.slice(1) : records,
    delimiter,
    hasHeader,
  }
}

export function headerIssues(headers: string[], foldCase = false) {
  const seen = new Map<string, number>()
  const issues: string[] = []
  let badHeaders = 0
  for (const [index, header] of headers.entries()) {
    const trimmed = header.trim()
    const key = foldCase ? trimmed.replace(/[A-Z]/g, char => char.toLowerCase()) : trimmed
    const previous = seen.get(key)
    if (key && previous === undefined) {
      seen.set(key, index + 1)
      continue
    }
    badHeaders++
    if (issues.length < 8) {
      issues.push(key
        ? `Column ${index + 1} repeats the header in column ${previous}.`
        : `Column ${index + 1} has an empty header.`)
    }
  }
  if (badHeaders > issues.length) issues.push(`And ${badHeaders - issues.length} more header issues.`)
  return issues
}

export function rowNumber(table: CsvTable, index: number) {
  return index + (table.hasHeader ? 2 : 1)
}

export function columnIndex(table: CsvTable, selection: string | undefined, fallback?: number) {
  const key = selection?.trim() ?? ''
  if (!key && fallback !== undefined) return fallback
  if (/^[1-9]\d*$/u.test(key)) {
    const index = Number(key) - 1
    if (index < table.headers.length) return index
    throw new Error(`Choose a column number from 1 to ${table.headers.length}.`)
  }
  const first = table.headers.indexOf(key)
  if (!key || first === -1) throw new Error('Enter an existing column name or its 1-based position.')
  if (table.headers.lastIndexOf(key) !== first) throw new Error('That header is repeated. Use its 1-based position.')
  return first
}

export function isMissing(value: string | undefined) {
  return !value?.trim()
}

export function tableSize(table: CsvTable) {
  return `${table.rows.length} rows × ${table.headers.length} columns`
}

export function exportCsv(
  table: CsvTable,
  { safeExport = true, quotes = false, summary = [] }: { safeExport?: boolean; quotes?: boolean; summary?: string[] } = {},
): ToolOutput {
  const rows = table.hasHeader ? [table.headers, ...table.rows] : table.rows
  let escaped = 0
  // Sheets may strip leading spaces and invisible characters before interpreting a formula.
  const formula = /^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]|^[\t\r\n]/u
  const data = safeExport ? rows.map(row => row.map(value => {
    if (!formula.test(value)) return value
    escaped++
    return `'${value}`
  })) : rows

  return {
    text: Papa.unparse(data, { delimiter: table.delimiter, quotes: quotes || table.headers.length === 1 }),
    extension: table.delimiter === '\t' ? 'tsv' : 'csv',
    summary: [tableSize(table), ...summary, ...(escaped ? [`${escaped} ${escaped === 1 ? 'field' : 'fields'} escaped for spreadsheets`] : [])].join(' · '),
  }
}

export function cleanCsv(
  table: CsvTable,
  { trim = true, removeEmpty = true, deduplicate = true, fill = '' } = {},
) {
  const originalHeaders = new Set(table.headers.map(header => header.trim()).filter(Boolean))
  const used = new Set<string>()
  const headers = table.headers.map((header, index) => {
    const name = header.trim()
    if (name && !used.has(name)) {
      used.add(name)
      return name
    }
    const base = name || `Column ${index + 1}`
    let candidate = base
    for (let suffix = 2; used.has(candidate) || originalHeaders.has(candidate); suffix++) candidate = `${base} ${suffix}`
    used.add(candidate)
    return candidate
  })

  const rows: string[][] = []
  const seen = new Set<string>()
  for (const row of table.rows) {
    if (removeEmpty && row.every(isMissing)) continue
    const values = headers.map((_, index) => {
      const value = row[index] ?? ''
      if (fill && isMissing(value)) return fill
      return trim ? value.trim() : value
    })
    if (deduplicate) {
      const signature = JSON.stringify(values)
      if (seen.has(signature)) continue
      seen.add(signature)
    }
    rows.push(values)
  }

  return {
    table: { ...table, headers, rows },
    summary: [`${table.rows.length - rows.length} rows removed`],
  }
}

function decimal(value: string | undefined) {
  const text = value?.trim() ?? ''
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return undefined
  const number = Number(text)
  return Number.isFinite(number) && (!Number.isInteger(number) || Number.isSafeInteger(number)) ? number : undefined
}

export function sortFilterCsv(
  table: CsvTable,
  { column, descending, filterColumn, filter }: { column: number; descending: boolean; filterColumn: number; filter: string },
) {
  const term = filter.toLowerCase()
  const filtered = term ? table.rows.filter(row => row[filterColumn].toLowerCase().includes(term)) : table.rows
  const entries = filtered.map(row => ({ row, text: row[column], number: decimal(row[column]) }))
  const numeric = entries.every(item => isMissing(item.text) || item.number !== undefined)
  const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
  entries.sort((left, right) => {
    const leftMissing = isMissing(left.text)
    const rightMissing = isMissing(right.text)
    if (leftMissing || rightMissing) return Number(leftMissing) - Number(rightMissing)
    const order = numeric && left.number !== undefined && right.number !== undefined
      ? left.number - right.number
      : collator.compare(left.text, right.text)
    return descending ? -order : order
  })
  return { ...table, rows: entries.map(entry => entry.row) }
}

export function studioCsv(table: CsvTable, values: Record<string, string>) {
  if (values.operation === 'Clean') {
    return cleanCsv(table, {
      trim: values.trim !== 'false',
      removeEmpty: values.removeEmpty !== 'false',
      deduplicate: values.deduplicate !== 'false',
      fill: values.fill,
    })
  }
  if (values.operation === 'Sort & filter') {
    const column = columnIndex(table, values.column, 0)
    const filtered = sortFilterCsv(table, {
      column,
      descending: values.direction === 'Descending',
      filterColumn: values.filter?.trim() ? columnIndex(table, values.filterColumn, column) : column,
      filter: values.filter?.trim() ?? '',
    })
    return { table: filtered, summary: [`${table.rows.length - filtered.rows.length} rows filtered out`] }
  }
  return { table, summary: [] }
}

export function chartCsv(table: CsvTable, labelSelection?: string, valueSelection?: string) {
  const label = columnIndex(table, labelSelection, 0)
  // Prefer a column other than the labels, with at least one parseable value.
  const candidates = new Set<number>()
  if (!valueSelection?.trim()) {
    for (const row of table.rows) {
      for (const [index, value] of row.entries()) {
        if (!candidates.has(index) && decimal(value) !== undefined) candidates.add(index)
      }
    }
  }
  const other = table.headers.findIndex((_, index) => index !== label && candidates.has(index))
  const value = columnIndex(table, valueSelection, other === -1 ? label : other)
  const points = table.rows.flatMap((row, index) => {
    const number = decimal(row[value])
    const line = rowNumber(table, index)
    return number === undefined ? [] : [{ row: line, label: isMissing(row[label]) ? `Row ${line}` : row[label], value: number }]
  })
  if (!points.length) throw new Error('Choose a value column containing numbers.')
  return { labelColumn: table.headers[label], valueColumn: table.headers[value], points, skipped: table.rows.length - points.length }
}

export function profileCsv(table: CsvTable) {
  const columns = table.headers.map((name, index) => {
    const distinct = new Set<string>()
    let missing = 0
    let numeric = 0
    for (const row of table.rows) {
      const value = row[index]
      if (isMissing(value)) {
        missing++
      } else {
        distinct.add(value)
        if (decimal(value) !== undefined) numeric++
      }
    }
    return { index: index + 1, name, missing, distinct: distinct.size, numeric }
  })
  return { rows: table.rows.length, columns }
}
