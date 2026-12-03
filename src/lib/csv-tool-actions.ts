import { parseAllDocuments, stringify as stringifyYaml } from 'yaml'
import {
  chartCsv, columnIndex, csvCellLimit, csvCharacterLimit, CsvValidationError,
  delimiterNames, exportCsv, headerIssues, isMissing, namedDelimiter, parseCsv, profileCsv,
  rowNumber, studioCsv, tableSize, type CsvTable,
} from './csv-table'
import { choices, type ToolAction, type ToolField, type ToolInput, type ToolOutput } from './tool-action-types'

type Values = ToolInput['values']
type JsonScalar = null | boolean | number | string
type Json = JsonScalar | Json[] | { [key: string]: Json }

const csvFields: ToolField[] = [
  { name: 'input', label: 'CSV data', kind: 'textarea', placeholder: 'name,amount\nOlives,12\nLemons,8' },
  { name: 'file', label: 'CSV or TSV file (optional)', kind: 'file', accept: '.csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain' },
  choices('delimiter', 'Input delimiter', ['Auto', ...delimiterNames]),
  { name: 'hasHeader', label: 'First row contains headers', kind: 'checkbox', initial: 'true' },
]
const jsonInput: ToolField = { name: 'input', label: 'JSON', kind: 'textarea', placeholder: '[{"name":"Olives","amount":12}]' }
const safeExport: ToolField = { name: 'safeExport', label: 'Protect formula-like fields for spreadsheets', kind: 'checkbox', initial: 'true' }
const column: ToolField = { name: 'column', label: 'Column name or number', kind: 'text', placeholder: '1' }
const separator: ToolField = { name: 'separator', label: 'Separator (literal text)', kind: 'text', initial: ' ' }
const tableName: ToolField = { name: 'table', label: 'SQLite table name', kind: 'text', initial: 'data' }

const cleaningFields: ToolField[] = [
  { name: 'trim', label: 'Trim surrounding whitespace', kind: 'checkbox', initial: 'true' },
  { name: 'removeEmpty', label: 'Remove empty rows', kind: 'checkbox', initial: 'true' },
  { name: 'deduplicate', label: 'Remove duplicate rows', kind: 'checkbox', initial: 'true' },
  { name: 'fill', label: 'Replace missing values with (optional)', kind: 'text' },
]

const sortingFields: ToolField[] = [
  { ...column, label: 'Sort column name or number' },
  choices('direction', 'Sort direction', ['Ascending', 'Descending']),
  { name: 'filterColumn', label: 'Filter column name or number (optional)', kind: 'text' },
  { name: 'filter', label: 'Keep rows containing (optional)', kind: 'text' },
]

function jsonOutput(value: unknown, summary?: string): ToolOutput {
  return { text: JSON.stringify(value, null, 2), extension: 'json', summary }
}

async function readCsv(input: ToolInput) {
  const file = input.files.file
  if (file && file.size > 4 * csvCharacterLimit) throw new CsvValidationError('Choose a CSV file under 8 MB.')
  return file ? file.text() : input.values.input ?? ''
}

function csvAction(
  fields: readonly ToolField[],
  run: (table: CsvTable, values: Values) => ToolOutput,
  options: { allowShortRows?: boolean; inputDelimiter?: string } = {},
): ToolAction {
  const inputFields = options.inputDelimiter
    ? csvFields.filter(field => field.name !== 'delimiter').map(field => field.name === 'input'
      ? { ...field, label: 'TSV data', placeholder: 'name\tamount\nOlives\t12\nLemons\t8' }
      : field)
    : csvFields
  return {
    fields: [...inputFields, ...fields],
    async run(input) {
      const { values } = input
      return run(parseCsv(await readCsv(input), {
        delimiterName: options.inputDelimiter ?? values.delimiter,
        hasHeader: values.hasHeader !== 'false',
        allowShortRows: options.allowShortRows || values.operation === 'Clean',
      }), values)
    },
  }
}

function csvDownload(table: CsvTable, values: Values, summary: string[] = []) {
  return exportCsv(table, { safeExport: values.safeExport !== 'false', quotes: values.quotes === 'true', summary })
}

function exportStudioCsv(table: CsvTable, values: Values) {
  const result = studioCsv(table, values)
  return csvDownload(result.table, values, result.summary)
}

function checkedHeaders(table: CsvTable, foldCase = false) {
  const issues = headerIssues(table.headers, foldCase)
  if (issues.length) throw new CsvValidationError(issues.join('\n'))
}

function parseJson(text: string): unknown {
  if (text.length > csvCharacterLimit) throw new Error('Enter JSON under 2 million characters.')
  const value: unknown = JSON.parse(text, (_key, child: unknown) => {
    if (typeof child === 'number' && (!Number.isFinite(child) || (Number.isInteger(child) && !Number.isSafeInteger(child)))) {
      throw new Error('A JSON number exceeds exact number precision. Quote it to retain every digit.')
    }
    return child
  })
  return value
}

function jsonRecords(text: string) {
  const value = parseJson(text)
  const records: Record<string, unknown>[] = []
  const input: unknown[] = Array.isArray(value) ? value : [value]
  const keys = new Set<string>()
  for (const [index, row] of input.entries()) {
    if (!isRecord(row)) throw new Error(`Row ${index + 1} must be a JSON object.`)
    records.push(row)
    for (const key of Object.keys(row)) keys.add(key)
    if (keys.size * records.length > csvCellLimit) throw new Error('The resulting table would have more than 250,000 fields.')
  }
  if (!keys.size) throw new Error('Enter a JSON object or an array of objects with at least one field.')
  return { headers: [...keys], records }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function jsonCsv(text: string, values: Values) {
  const { headers, records } = jsonRecords(text)
  let nested = 0
  let empty = 0
  const rows = records.map(row => headers.map(header => {
    const value = Object.hasOwn(row, header) ? row[header] : undefined
    if (value == null) {
      empty++
      return ''
    }
    if (typeof value === 'object') {
      nested++
      return JSON.stringify(value)
    }
    return String(value)
  }))
  return csvDownload({ headers, rows, delimiter: ',', hasHeader: true }, values, [
    ...(nested ? [`${nested} nested ${nested === 1 ? 'value' : 'values'} encoded as JSON text`] : []),
    ...(empty ? [`${empty} null or missing ${empty === 1 ? 'value' : 'values'} written as empty fields`] : []),
  ])
}

function sqliteIdentifier(value: string) {
  if (value.includes('\0')) throw new Error('SQLite names cannot contain a null character.')
  return `"${value.replaceAll('"', '""')}"`
}

function sqliteValue(value: unknown, row: number, column: number) {
  if (value == null) return 'NULL'
  if (typeof value === 'boolean') return value ? '1' : '0'
  if (typeof value === 'number') return String(value)
  if (typeof value !== 'string') throw new Error(`Row ${row}, column ${column} contains nested JSON. Encode it as a string first.`)
  if (value.includes('\0')) throw new Error(`Row ${row}, column ${column} contains a null character, which SQLite string literals cannot represent.`)
  return `'${value.replaceAll("'", "''")}'`
}

function sqliteInserts(table: string | undefined, headers: string[], rows: unknown[][], startRow = 1): ToolOutput {
  const issues = headerIssues(headers, true)
  if (issues.length) throw new CsvValidationError(issues.join('\n'))
  if (!rows.length) throw new Error('Enter at least one data row.')
  const prefix = `INSERT INTO ${sqliteIdentifier(table?.trim() || 'data')} (${headers.map(sqliteIdentifier).join(', ')}) VALUES (`
  const statements = rows.map((row, index) => {
    const values = row.map((value, column) => sqliteValue(value, index + startRow, column + 1))
    return `${prefix}${values.join(', ')});`
  })
  return { text: statements.join('\n'), extension: 'sql', summary: `${rows.length} SQLite INSERT statements · ${headers.length} columns` }
}

function yamlToJson(text: string): ToolOutput {
  if (text.length > csvCharacterLimit) throw new Error('Enter YAML under 2 million characters.')
  const documents = parseAllDocuments(text, { intAsBigInt: true, prettyErrors: false })
  if (documents.length !== 1) throw new Error('Enter one YAML document.')
  const document = documents[0]
  const issue = document.errors[0] ?? document.warnings[0]
  if (issue) throw new Error(issue.message)

  let nodes = 0
  function convert(value: unknown, depth: number): Json {
    if (++nodes > csvCellLimit || depth > 100) throw new Error('The YAML document expands beyond the supported size or depth.')
    if (typeof value === 'bigint') {
      const number = Number(value)
      if (!Number.isSafeInteger(number)) throw new Error('A YAML number exceeds exact number precision. Quote it to retain every digit.')
      return number
    }
    if (value === null || typeof value === 'boolean' || typeof value === 'string') return value
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new Error('JSON cannot represent infinite or NaN values.')
      return value
    }
    if (Array.isArray(value)) return value.map(child => convert(child, depth + 1))
    if (value instanceof Map) {
      const entries: [string, Json][] = []
      for (const [key, child] of value) {
        if (typeof key !== 'string') throw new Error('JSON objects require string keys. Quote non-string YAML keys first.')
        entries.push([key, convert(child, depth + 1)])
      }
      return Object.fromEntries(entries)
    }
    throw new Error('The YAML document contains a value that JSON cannot represent.')
  }

  return jsonOutput(convert(document.toJS({ mapAsMap: true, maxAliasCount: 25 }), 0))
}

export const csvActions: Record<string, ToolAction> = {
  'csv-studio': csvAction([
    choices('operation', 'Operation', ['Preview', 'Clean', 'Sort & filter']), ...cleaningFields, ...sortingFields, safeExport,
  ], exportStudioCsv),
  'csv-analyzer': csvAction([], table => jsonOutput(profileCsv(table), tableSize(table)), { allowShortRows: true }),
  'csv-cleaner': csvAction([...cleaningFields, safeExport], (table, values) => exportStudioCsv(table, {
    ...values, operation: 'Clean',
  }), { allowShortRows: true }),
  'csv-chart': csvAction([
    { name: 'labelColumn', label: 'Label column name or number', kind: 'text', placeholder: '1' },
    { name: 'valueColumn', label: 'Value column name or number (optional)', kind: 'text' },
  ], (table, values) => {
    const chart = chartCsv(table, values.labelColumn, values.valueColumn)
    return jsonOutput(chart, `${chart.points.length} points · ${chart.skipped} rows skipped`)
  }),
  'csv-duplicates': csvAction([], table => {
    const groups = new Map<string, { rows: number[]; values: string[] }>()
    for (const [index, row] of table.rows.entries()) {
      const key = JSON.stringify(row)
      const number = rowNumber(table, index)
      const group = groups.get(key)
      if (group) group.rows.push(number)
      else groups.set(key, { rows: [number], values: row })
    }
    const duplicates = [...groups.values()].filter(group => group.rows.length > 1)
    const repeated = duplicates.reduce((count, group) => count + group.rows.length - 1, 0)
    return jsonOutput(duplicates, `${repeated} duplicate rows across ${duplicates.length} groups`)
  }, { allowShortRows: true }),
  'csv-missing': csvAction([], table => {
    let missing = 0
    const rows = table.rows.flatMap((row, index) => {
      const columns = table.headers.flatMap((name, index) => isMissing(row[index]) ? [{ index: index + 1, name }] : [])
      missing += columns.length
      return columns.length ? [{ row: rowNumber(table, index), columns }] : []
    })
    return jsonOutput(rows, `${missing} missing values across ${rows.length} rows`)
  }, { allowShortRows: true }),
  'csv-split-column': csvAction([column, separator, safeExport], (table, values) => {
    const index = columnIndex(table, values.column, 0)
    const separator = values.separator ?? ' '
    if (!separator) throw new Error('Enter a separator to split the column.')
    if (!table.rows.length) throw new Error('Enter at least one data row to split a column.')
    let width = 1
    const cells = table.rows.map(row => {
      const parts = row[index].split(separator)
      width = Math.max(width, parts.length)
      if ((width + table.headers.length - 1) * (table.rows.length + 1) > csvCellLimit) {
        throw new Error('The split table would have more than 250,000 fields.')
      }
      return parts
    })
    const replace = (row: string[], parts: string[]) => [...row.slice(0, index), ...parts, ...row.slice(index + 1)]
    const headers = replace(table.headers, Array.from({ length: width }, (_, offset) => `${table.headers[index]} ${offset + 1}`))
    const rows = table.rows.map((row, index) => replace(row, Array.from({ length: width }, (_, part) => cells[index][part] ?? '')))
    return csvDownload({ ...table, headers, rows }, values)
  }),
  'csv-merge-columns': csvAction([
    { name: 'columns', label: 'Column names or numbers, comma-separated', kind: 'text', placeholder: '1,2' },
    separator,
    { name: 'headerName', label: 'Merged column name', kind: 'text', initial: 'Merged' },
    safeExport,
  ], (table, values) => {
    const positions = (values.columns?.trim() || '1,2').split(',').map(value => columnIndex(table, value))
    const merged = new Set(positions)
    if (positions.length < 2 || merged.size !== positions.length) throw new Error('Choose at least two distinct columns.')
    const first = Math.min(...positions)
    const combine = (row: string[], value: string) => row.flatMap((cell, index) => index === first ? [value] : merged.has(index) ? [] : [cell])
    const headers = combine(table.headers, values.headerName?.trim() || 'Merged')
    const rows = table.rows.map(row => combine(row, positions.map(index => row[index]).join(values.separator ?? ' ')))
    return csvDownload({ ...table, headers, rows }, values)
  }),
  'csv-sort-filter': csvAction([...sortingFields, safeExport], (table, values) => exportStudioCsv(table, {
    ...values, operation: 'Sort & filter',
  })),
  'tsv-to-csv': csvAction([safeExport], (table, values) => csvDownload({ ...table, delimiter: ',' }, values), { inputDelimiter: 'Tab' }),
  'csv-to-tsv': csvAction([safeExport], (table, values) => csvDownload({ ...table, delimiter: '\t' }, values)),
  'csv-delimiter-converter': csvAction([choices('outputDelimiter', 'Output delimiter', delimiterNames, 'Semicolon'), safeExport],
    (table, values) => csvDownload({ ...table, delimiter: namedDelimiter(values.outputDelimiter ?? 'Semicolon') }, values)),
  'csv-validator': {
    fields: csvFields,
    async run(input) {
      try {
        const table = parseCsv(await readCsv(input), { delimiterName: input.values.delimiter, hasHeader: input.values.hasHeader !== 'false' })
        checkedHeaders(table)
        return { text: `Valid CSV.\n${tableSize(table)}`, summary: 'Valid CSV.' }
      } catch (error) {
        if (!(error instanceof CsvValidationError)) throw error
        return { text: error.message, summary: 'CSV validation found issues.' }
      }
    },
  },
  'csv-formatter': csvAction([
    { name: 'quotes', label: 'Quote every field', kind: 'checkbox' }, safeExport,
  ], csvDownload),
  'csv-to-json': csvAction([], table => {
    checkedHeaders(table)
    const records = table.rows.map(row => Object.fromEntries(table.headers.map((header, index) => [header, row[index]])))
    return jsonOutput(records, `${tableSize(table)} · Values retained as text`)
  }),
  'json-to-csv': {
    fields: [jsonInput, safeExport],
    run: ({ values }) => jsonCsv(values.input ?? '', values),
  },
  'yaml-json': {
    fields: [
      choices('direction', 'Direction', ['YAML to JSON', 'JSON to YAML']),
      { name: 'input', label: 'YAML or JSON', kind: 'textarea' },
    ],
    run: ({ values }) => values.direction === 'JSON to YAML'
      ? { text: stringifyYaml(parseJson(values.input ?? '')), extension: 'yaml' }
      : yamlToJson(values.input ?? ''),
  },
  'csv-to-sql': csvAction([tableName], (table, values) => sqliteInserts(values.table, table.headers, table.rows, rowNumber(table, 0))),
  'json-to-sql': {
    fields: [jsonInput, tableName],
    run: ({ values }) => {
      const { headers, records } = jsonRecords(values.input ?? '')
      return sqliteInserts(values.table, headers, records.map(record => headers.map(header => Object.hasOwn(record, header) ? record[header] : null)))
    },
  },
}
