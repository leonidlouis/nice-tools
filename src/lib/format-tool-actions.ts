import { type ToolAction, type ToolField } from './tool-action-types'

const inputField = { name: 'input', label: 'Code', kind: 'textarea' } satisfies ToolField

function sourceAction(
  language: string,
  extension: string,
  transform: (source: string, values: Record<string, string>) => string | Promise<string>,
  fields: readonly ToolField[] = [],
): ToolAction {
  return {
    fields: [{ ...inputField, label: language }, ...fields],
    run: async ({ values }) => {
      const source = values.input ?? ''
      if (!source.trim()) throw new Error(`Enter ${language} to process.`)
      return { text: await transform(source, values), extension }
    },
  }
}

const sqlDialects = {
  sql: 'Standard SQL',
  postgresql: 'PostgreSQL',
  mysql: 'MySQL',
  sqlite: 'SQLite',
  transactsql: 'SQL Server',
} satisfies Partial<Record<import('sql-formatter').SqlLanguage, string>>

function isSqlDialect(value: string): value is keyof typeof sqlDialects {
  return Object.hasOwn(sqlDialects, value)
}

const dialectField = {
  name: 'dialect',
  label: 'Dialect',
  kind: 'select',
  initial: 'sql',
  options: Object.entries(sqlDialects).map(([value, label]) => ({ value, label })),
} satisfies ToolField

async function formatSql(source: string, values: Record<string, string>) {
  const { format } = await import('sql-formatter')
  const dialect = values.dialect ?? 'sql'
  if (!isSqlDialect(dialect)) throw new Error('Choose a supported SQL dialect.')
  let formatted: string
  try {
    formatted = format(source, { language: dialect })
  } catch (error) {
    if (!(error instanceof Error)) throw error
    throw new Error(error.message.split('\n', 1)[0])
  }
  if ((dialect !== 'sql' && dialect !== 'postgresql') || !/[\r\n]/u.test(source)) return formatted

  const original = sqlStrings(source, dialect === 'postgresql')
  if (!original.some(string => string.continues)) return formatted
  const result = sqlStrings(formatted, dialect === 'postgresql')
  if (original.length !== result.length || original.some((string, index) => string.text !== result[index].text)) {
    return source
  }
  const edits: Edit[] = []
  original.forEach((string, index) => {
    const next = result[index]
    if (string.continues && !next.continues) {
      edits.push({ start: result[index - 1].end, end: next.start, replacement: '\n  ' })
    }
  })
  return applyEdits(formatted, edits)
}

function sqlError(source: string, offset: number, message: string) {
  const lines = source.slice(0, offset).split(/\r\n|[\r\n]/u)
  return new Error(`${message} at line ${lines.length}, column ${lines[lines.length - 1].length + 1}.`)
}

function sqlCommentEnd(source: string, start: number) {
  const markers = /\/\*|\*\//gu
  markers.lastIndex = start + 2
  let level = 1
  for (let marker = markers.exec(source); marker; marker = markers.exec(source)) {
    level += marker[0] === '/*' ? 1 : -1
    if (level === 0) return markers.lastIndex
  }
  throw sqlError(source, start, 'Unclosed SQL block comment')
}

type SqlToken = {
  kind: 'space' | 'string' | 'line-comment' | 'block-comment' | 'code'
  start: number
  end: number
  text: string
}

function* sqlTokens(source: string, postgres = false): Generator<SqlToken> {
  const token = /[\t\r\n\f ]+|--[^\r\n]*|\/\*|'(?:[^']|'')*'|"(?:[^"]|"")*"|[\p{ID_Continue}]+|[\s\S]/yu
  const pgQuote = /\$(?:[\p{ID_Start}_][\p{ID_Continue}]*)?\$|E'(?:[^'\\]|\\[\s\S]|'')*'/iyu
  const pgIdentifier = /[\p{ID_Start}_][\p{ID_Continue}$]*/yu
  let offset = 0
  while (offset < source.length) {
    const start = offset
    token.lastIndex = pgQuote.lastIndex = pgIdentifier.lastIndex = start
    const specialQuote = postgres ? pgQuote.exec(source)?.[0] : undefined
    if (specialQuote?.startsWith('$')) {
      const close = source.indexOf(specialQuote, start + specialQuote.length)
      if (close === -1) throw sqlError(source, start, 'Unclosed SQL dollar quote')
      offset = close + specialQuote.length
      yield { kind: 'string', start, end: offset, text: source.slice(start, offset) }
      continue
    }
    const identifier = postgres && !specialQuote ? pgIdentifier.exec(source)?.[0] : undefined
    let value = specialQuote ?? identifier ?? token.exec(source)?.[0] ?? ''
    if (value === "'" || value === '"') throw sqlError(source, start, 'Unclosed SQL quote')
    if (value === '/*') value = source.slice(start, sqlCommentEnd(source, start))
    offset += value.length
    const kind = /^[\t\r\n\f ]/u.test(value) ? 'space' : specialQuote || value.startsWith("'") ? 'string' :
      value.startsWith('--') ? 'line-comment' : value.startsWith('/*') ? 'block-comment' : 'code'
    yield { kind, start, end: offset, text: value }
  }
}

function sqlStrings(source: string, postgres: boolean) {
  const strings: (SqlToken & { continues: boolean })[] = []
  let previous: SqlToken | undefined
  for (const token of sqlTokens(source, postgres)) {
    if (token.kind === 'space') continue
    if (token.kind === 'string') {
      const continues = previous?.kind === 'string' && /[\r\n]/u.test(source.slice(previous.end, token.start))
      strings.push({ ...token, continues })
    }
    previous = token
  }
  return strings
}

function minifySql(source: string) {
  const output: string[] = []
  const parentheses: number[] = []
  let gap = ''
  let previous: SqlToken | undefined
  for (const token of sqlTokens(source)) {
    if (token.kind === 'space') {
      gap = token.text
      continue
    }
    if (token.text === '(') parentheses.push(token.start)
    if (token.text === ')' && parentheses.pop() === undefined) {
      throw sqlError(source, token.start, 'Unexpected closing SQL parenthesis')
    }
    if (gap && previous) {
      const stringOrComment = (part: SqlToken) => part.kind === 'string' || part.kind === 'block-comment'
      const newline = previous.kind === 'line-comment' ||
        (/[\r\n]/u.test(gap) && stringOrComment(previous) && stringOrComment(token))
      output.push(newline ? '\n' : ' ')
    }
    output.push(token.text)
    previous = token
    gap = ''
  }
  const unclosed = parentheses.pop()
  if (unclosed !== undefined) throw sqlError(source, unclosed, 'Unclosed SQL parenthesis')
  return output.join('')
}

async function formatYaml(source: string) {
  const [{ parseAllDocuments }, { format }, plugin] = await Promise.all([
    import('yaml'),
    import('prettier/standalone'),
    import('prettier/plugins/yaml'),
  ])
  for (const document of parseAllDocuments(source)) {
    if (document.errors.length) throw document.errors[0]
  }
  return format(source, { parser: 'yaml', plugins: [plugin] })
}

type Edit = { start: number; end: number; replacement: string }

function applyEdits(source: string, edits: Edit[]) {
  let offset = 0
  const pieces: string[] = []
  for (const { start, end, replacement } of edits.sort((a, b) => a.start - b.start)) {
    pieces.push(source.slice(offset, start), replacement)
    offset = end
  }
  pieces.push(source.slice(offset))
  return pieces.join('')
}

type Range = { start: number; end: number }
type XmlElement = {
  opening: Range
  children: Range[]
  preserve: boolean
}

async function processXml(source: string, format: boolean) {
  const { SaxesParser } = await import('saxes')
  const parser = new SaxesParser({ xmlns: true })
  const stack: XmlElement[] = []
  const edits: Edit[] = []
  parser.on('error', error => { throw error })

  if (format) {
    parser.on('opentag', tag => {
      const end = parser.position
      const parent = stack[stack.length - 1]
      const space = tag.attributes['xml:space']?.value
      stack.push({
        opening: { start: source.lastIndexOf('<', end - 1), end },
        children: [],
        preserve: space === 'preserve' || (space !== 'default' && (parent?.preserve ?? false)),
      })
    })
    parser.on('closetag', tag => {
      const element = stack.pop()
      if (!element) return
      const end = parser.position
      stack[stack.length - 1]?.children.push({ start: element.opening.start, end })
      if (tag.isSelfClosing || element.preserve || !element.children.length) return

      const { opening, children } = element
      const closingStart = source.lastIndexOf('<', end - 1)
      const gaps = children.map((child, index) => ({ start: children[index - 1]?.end ?? opening.end, end: child.start }))
      gaps.push({ start: children[children.length - 1].end, end: closingStart })
      if (gaps.some(gap => /[^\t\n\r ]/u.test(source.slice(gap.start, gap.end)))) return

      gaps.forEach((gap, index) => {
        const depth = stack.length + Number(index < children.length)
        edits.push({ ...gap, replacement: '\n' + '  '.repeat(depth) })
      })
    })
  }
  parser.write(source).close()
  if (!format) return 'Well-formed XML.'
  const output = applyEdits(source, edits)
  return output.endsWith('\n') ? output : output + '\n'
}

async function processHtml(source: string, format: boolean) {
  const { parse, parseFragment } = await import('parse5')
  const firstTag = source.replace(/^(?:[\t\n\f\r ]|<!--[\s\S]*?-->)+/u, '')
  const isDocument = /^(?:<!doctype|<(?:html|head|body))(?=[\t\n\f\r >])/iu.test(firstTag)
  const parser = isDocument ? parse : parseFragment
  const root = parser(source, {
    sourceCodeLocationInfo: true,
    onParseError(error) {
      if (error.code !== 'missing-doctype') {
        throw new Error(`${error.startLine}:${error.startCol}: ${error.code.replaceAll('-', ' ')}.`)
      }
    },
  })
  const pending: { node: import('parse5').DefaultTreeAdapterTypes.Node; depth: number }[] = [{ node: root, depth: 0 }]
  const edits = new Map<number, Edit>()
  while (pending.length) {
    const item = pending.pop()
    if (!item) break
    const { node, depth } = item
    const location = 'tagName' in node ? node.sourceCodeLocation : undefined
    const childDepth = depth + Number(Boolean(location?.startTag))
    if ('childNodes' in node) {
      for (const child of node.childNodes) pending.push({ node: child, depth: childDepth })
    }
    if ('content' in node) pending.push({ node: node.content, depth: childDepth })
    const opening = location?.startTag
    if (!opening) continue

    // Only rewrite syntax inside tags. Text nodes, comments and raw element bodies keep their original bytes.
    const { startOffset: start, endOffset: end } = opening
    const name = /^<[^\t\n\f\r />]+/u.exec(source.slice(start, end))?.[0]
    if (!name) continue
    const attributes = Object.values(location.attrs ?? {}).sort((a, b) => a.startOffset - b.startOffset)
    const wrap = format && attributes.length > 1
    const separator = wrap ? '\n' + '  '.repeat(depth + 1) : ' '
    const pieces = [name]
    let cursor = start + name.length
    for (const attribute of attributes) {
      if (!/^[\t\n\f\r ]*$/u.test(source.slice(cursor, attribute.startOffset))) break
      const original = source.slice(attribute.startOffset, attribute.endOffset)
      pieces.push(separator, original.replace(/^([^\t\n\f\r =]+)[\t\n\f\r ]*=[\t\n\f\r ]*/u, '$1='))
      cursor = attribute.endOffset
    }
    const suffix = source.slice(cursor, end)
    if (/^[\t\n\f\r ]*\/?>$/u.test(suffix)) {
      const lastAttribute = pieces[pieces.length - 1]
      const close = suffix.trim()
      if (wrap) pieces.push('\n' + '  '.repeat(depth))
      else if (close === '/>' && attributes.length && /^[^=]+=[^"']/u.test(lastAttribute)) {
        pieces.push(' ')
      }
      pieces.push(close)
      edits.set(start, { start, end, replacement: pieces.join('') })
    }

    const closing = location.endTag
    if (closing && closing.startOffset >= end) {
      const { startOffset: start, endOffset: end } = closing
      const replacement = source.slice(start, end).replace(/[\t\n\f\r ]+>$/u, '>')
      edits.set(start, { start, end, replacement })
    }
  }
  return applyEdits(source, [...edits.values()])
}

async function processCss(source: string, format: boolean) {
  const { parse } = await import('postcss')
  const root = parse(source)
  root.raws.after = format ? '\n' : ''
  root.walk(node => {
    let depth = 0
    let parent: typeof node.parent | import('postcss').Document = node.parent
    while (parent && parent.type !== 'root') {
      depth++
      parent = parent.parent
    }
    const indent = format ? '  '.repeat(depth) : ''
    if (/^\s*$/u.test(node.raws.before ?? '')) {
      node.raws.before = format && node !== root.first ? '\n' + indent : ''
    }
    if (node.type === 'decl' && !node.prop.startsWith('--') && !node.prop.includes('\\') &&
        /^\s*:\s*$/u.test(node.raws.between ?? '')) {
      node.raws.between = format ? ': ' : ':'
    }
    if (node.type === 'rule' || node.type === 'atrule') {
      const prelude = node.type === 'rule' ? node.selector : node.params
      // A prelude ending in an escape can consume a whitespace terminator.
      if (node.nodes && !prelude.includes('\\') && /^\s*$/u.test(node.raws.between ?? '')) {
        node.raws.between = format ? ' ' : ''
      }
      if (node.nodes && /^\s*$/u.test(node.raws.after ?? '')) {
        node.raws.after = format && node.nodes.length ? '\n' + indent : ''
      }
    }
  })
  return (source.startsWith('\uFEFF') ? '\uFEFF' : '') + root.toString()
}

export const formatActions: Record<string, ToolAction> = {
  'sql-formatter': sourceAction('SQL', 'sql', formatSql, [dialectField]),
  'sql-minifier': sourceAction('Standard SQL', 'sql', minifySql),
  'yaml-formatter': sourceAction('YAML', 'yaml', formatYaml),
  'xml-formatter': sourceAction('XML', 'xml', source => processXml(source, true)),
  'xml-validator': sourceAction('XML', 'txt', source => processXml(source, false)),
  'html-formatter': sourceAction('HTML', 'html', source => processHtml(source, true)),
  'html-minifier': sourceAction('HTML', 'html', source => processHtml(source, false)),
  'css-formatter': sourceAction('CSS', 'css', source => processCss(source, true)),
  'css-minifier': sourceAction('CSS', 'css', source => processCss(source, false)),
}
