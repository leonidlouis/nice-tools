import { Marked } from 'marked'
import { headings } from './markdown-tool-actions'
import { boundedInteger, choices, type ToolAction, type ToolField, type ToolOutput } from './tool-action-types'

const maxInput = 100_000
const maxOutput = 500_000
const textField = { name: 'input', label: 'Text', kind: 'textarea' } satisfies ToolField
const markdownField = { ...textField, label: 'Markdown' }
const widthField = { name: 'width', label: 'Maximum line length', kind: 'number', initial: '80' } satisfies ToolField
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

function action(run: (text: string, values: Record<string, string>) => string | ToolOutput, fields: readonly ToolField[] = [textField]): ToolAction {
  return {
    fields,
    run: ({ values }) => {
      const input = values.input ?? ''
      if (input.length > maxInput) throw new Error('Enter input with at most 100,000 characters.')
      const result = run(input, values)
      const output = typeof result === 'string' ? { text: result } : result
      checkOutputSize(output.text.length)
      return { extension: 'txt', ...output }
    },
  }
}

function markdownAction(run: (text: string) => ToolOutput) {
  return action(text => {
    try {
      return run(text)
    } catch (error) {
      if (error instanceof RangeError) throw new Error('The Markdown is too deeply nested to analyze.', { cause: error })
      throw error
    }
  }, [markdownField])
}

function checkOutputSize(size: number) {
  if (size > maxOutput) throw new Error('The output would exceed 500,000 characters. Use a smaller input.')
}

function editLines(text: string, edit: (line: string, ending: string) => string) {
  const parts = text.split(/(\r\n|\r|\n)/u)
  const firstEnding = parts[1] ?? '\n'
  for (let index = 0; index < parts.length; index += 2) {
    const ending = parts[index + 1]
    if (parts[index] || ending) parts[index] = edit(parts[index], ending ?? firstEnding)
  }
  return parts.join('')
}

function characterCount(text: string) {
  return /^[\x00-\x7f]*$/u.test(text) ? text.length : Array.from(graphemes.segment(text)).length
}

function wrapLine(line: string, width: number, ending: string) {
  const items = line.match(/\S+/gu)
  if (!items) return line

  const wrapped: string[] = []
  let length = 0
  for (const word of items) {
    const wordLength = characterCount(word)
    if (length && length + wordLength + 1 > width) {
      wrapped.push(ending)
      length = 0
    }
    if (length) {
      wrapped.push(' ')
      length++
    }
    wrapped.push(word)
    length += wordLength
  }
  return wrapped.join('')
}

function unwrapParagraphs(text: string) {
  const parts = text.split(/(\r\n|\r|\n)/u)
  for (let index = 1; index < parts.length; index += 2) {
    if (!parts[index - 1].trim() || !parts[index + 1].trim()) continue
    parts[index - 1] = parts[index - 1].trimEnd()
    parts[index] = ' '
    parts[index + 1] = parts[index + 1].trimStart()
  }
  return parts.join('')
}

function dedent(text: string) {
  let indent: string | undefined
  for (const line of text.split(/\r\n|\r|\n/u)) {
    if (!line.trim()) continue
    const leading = /^[\t ]*/u.exec(line)?.[0] ?? ''
    if (indent === undefined) {
      indent = leading
    } else {
      let index = 0
      while (index < indent.length && indent[index] === leading[index]) index++
      indent = indent.slice(0, index)
    }
    if (!indent) return text
  }
  const sharedIndent = indent ?? ''
  return sharedIndent ? editLines(text, line => line.trim() ? line.slice(sharedIndent.length) : '') : text
}

function prefixSuffix(text: string, prefix: string, suffix: string) {
  let size = text.length
  return editLines(text, line => {
    size += prefix.length + suffix.length
    checkOutputSize(size)
    return `${prefix}${line}${suffix}`
  })
}

function lineLengthAudit(text: string, width: number): ToolOutput {
  const rows: string[] = []
  for (const [index, line] of text.split(/\r\n|\r|\n/u).entries()) {
    const length = characterCount(line)
    if (length > width) rows.push(`Line ${index + 1}: ${length} characters`)
  }
  const summary = rows.length === 1 ? `1 line exceeds ${width} characters.`
    : rows.length ? `${rows.length} lines exceed ${width} characters.` : `No lines exceed ${width} characters.`
  return { text: rows.join('\n'), summary }
}

function findLines(text: string, query: string, context: number, matchCase: boolean): ToolOutput {
  if (!query || /[\r\n]/u.test(query)) throw new Error('Enter text to find on a single line.')
  const normalize = (line: string) => matchCase ? line.normalize('NFC') : line.normalize('NFC').toLowerCase()
  const needle = normalize(query)
  const lines = text.split(/\r\n|\r|\n/u)
  const matches = lines.map(line => normalize(line).includes(needle))
  const rows: string[] = []
  let count = 0
  let previous = -1
  for (const [index, match] of matches.entries()) {
    if (!match) continue
    count++
    const start = Math.max(0, index - context, previous + 1)
    if (previous >= 0 && start > previous + 1) rows.push('…')
    const last = Math.min(lines.length - 1, index + context)
    for (let row = start; row <= last; row++) {
      rows.push(`${row + 1}${matches[row] ? ':' : '-'} ${lines[row]}`)
    }
    previous = Math.max(previous, last)
  }
  return { text: rows.join('\n'), summary: count === 1 ? '1 line matched.' : `${count} lines matched.` }
}

function extractBetween(text: string, start: string, end: string): ToolOutput {
  if (!start || !end) throw new Error('Enter both delimiters.')
  const matches: string[] = []
  let offset = 0
  while (offset < text.length) {
    const opening = text.indexOf(start, offset)
    if (opening < 0) break
    const content = opening + start.length
    const closing = text.indexOf(end, content)
    if (closing < 0) break
    matches.push(text.slice(content, closing))
    offset = closing + end.length
  }
  const summary = matches.length === 1 ? '1 match found.' : `${matches.length} matches found.`
  return { text: matches.join('\n'), summary }
}

const markdown = new Marked({ gfm: true })
const footnotes = new Marked({
  gfm: true,
  extensions: [
    {
      name: 'footnote-definition',
      level: 'block',
      start: source => source.search(/(?:^|\n) {0,3}\[\^[^\s[\]\\]+\]:/u),
      tokenizer(source) {
        const definition = /^ {0,3}\[\^([^\s[\]\\]+)\]:([^\n]*)(?:\n|$)/u.exec(source)
        if (!definition) return

        const [firstLine, label, firstText] = definition
        const rest = source.slice(firstLine.length)
        const continuation = /^(?:(?:[ \t]*\n)*(?: {4}|\t)[^\n]*(?:\n|$))*/u.exec(rest)?.[0] ?? ''
        const body = `${firstText.trimStart()}\n${continuation.replace(/^(?: {4}|\t)/gmu, '')}`
        const top = this.lexer.state.top
        this.lexer.state.top = true
        const tokens = this.lexer.blockTokens(body)
        this.lexer.state.top = top
        return { type: 'footnote-definition', raw: firstLine + continuation, label, tokens }
      },
    },
    {
      name: 'footnote-reference',
      level: 'inline',
      start: source => source.indexOf('[^'),
      tokenizer(source) {
        const reference = /^\[\^([^\s[\]\\]+)\](?!\()/u.exec(source)
        if (reference) return { type: 'footnote-reference', raw: reference[0], label: reference[1] }
      },
    },
  ],
})

function footnoteCheck(text: string): ToolOutput {
  const definitions = new Map<string, { label: string; count: number }>()
  const references = new Map<string, string>()
  footnotes.walkTokens(footnotes.lexer(text), token => {
    if (!('label' in token) || typeof token.label !== 'string') return
    const label = token.label
    const key = label.toLowerCase()
    if (token.type === 'footnote-definition') {
      const entry = definitions.get(key)
      if (entry) entry.count++
      else definitions.set(key, { label, count: 1 })
    } else if (token.type === 'footnote-reference' && !references.has(key)) {
      references.set(key, label)
    }
  })

  const missing: string[] = []
  const duplicate: string[] = []
  const unused: string[] = []
  for (const [key, label] of references) {
    if (!definitions.has(key)) missing.push(`[^${label}]`)
  }
  for (const [key, { label, count }] of definitions) {
    if (count > 1) duplicate.push(`[^${label}] (${count})`)
    if (!references.has(key)) unused.push(`[^${label}]`)
  }

  const rows = []
  if (missing.length) rows.push(`Missing definitions: ${missing.join(', ')}`)
  if (duplicate.length) rows.push(`Duplicate definitions: ${duplicate.join(', ')}`)
  if (unused.length) rows.push(`Unused definitions: ${unused.join(', ')}`)
  return {
    text: rows.join('\n') || 'No footnote issues found.',
    summary: `${missing.length} missing, ${duplicate.length} duplicate, ${unused.length} unused.`,
  }
}

function headingCheck(text: string): ToolOutput {
  const items = headings(text)
  let previousDepth = 0
  let skipped = 0
  const rows = items.map(({ depth, text: title }) => {
    const levels = Array.from({ length: depth - previousDepth - 1 }, (_, index) => `H${previousDepth + index + 1}`)
    previousDepth = depth
    skipped += levels.length
    return `${'  '.repeat(depth - 1)}H${depth} ${title || '(empty heading)'}${levels.length ? ` (skips ${levels.join(', ')})` : ''}`
  })
  return {
    text: rows.join('\n') || 'No headings found.',
    summary: `${items.length} ${items.length === 1 ? 'heading' : 'headings'}, ${skipped} skipped ${skipped === 1 ? 'level' : 'levels'}.`,
  }
}

function taskSummary(text: string): ToolOutput {
  let checked = 0
  const open: string[] = []
  markdown.walkTokens(markdown.lexer(text), token => {
    if (token.type !== 'list_item' || !token.task) return
    if (token.checked) checked++
    else open.push(`- ${token.text.split('\n', 1)[0].trim() || '(empty task)'}`)
  })

  const rows = [`Checked: ${checked}`, `Unchecked: ${open.length}`]
  if (open.length) rows.push('', 'Open tasks', ...open)
  return { text: rows.join('\n'), summary: `${checked + open.length} tasks total.` }
}

function nameInitials(line: string) {
  const initials: string[] = []
  for (const [name] of line.matchAll(/\p{L}[\p{L}\p{M}]*(?:['’]\p{L}[\p{L}\p{M}]*)*/gu)) {
    const first = graphemes.segment(name).containing(0)?.segment ?? ''
    initials.push(first.toUpperCase())
  }
  return initials.join('')
}

const morse = new Map([
  ['A', '.-'], ['B', '-...'], ['C', '-.-.'], ['D', '-..'], ['E', '.'], ['É', '..-..'],
  ['F', '..-.'], ['G', '--.'], ['H', '....'], ['I', '..'], ['J', '.---'], ['K', '-.-'],
  ['L', '.-..'], ['M', '--'], ['N', '-.'], ['O', '---'], ['P', '.--.'], ['Q', '--.-'],
  ['R', '.-.'], ['S', '...'], ['T', '-'], ['U', '..-'], ['V', '...-'], ['W', '.--'],
  ['X', '-..-'], ['Y', '-.--'], ['Z', '--..'],
  ['0', '-----'], ['1', '.----'], ['2', '..---'], ['3', '...--'], ['4', '....-'],
  ['5', '.....'], ['6', '-....'], ['7', '--...'], ['8', '---..'], ['9', '----.'],
  ['.', '.-.-.-'], [',', '--..--'], [':', '---...'], ['?', '..--..'], ["'", '.----.'],
  ['-', '-....-'], ['/', '-..-.'], ['(', '-.--.'], [')', '-.--.-'], ['"', '.-..-.'],
  ['=', '-...-'], ['+', '.-.-.'], ['@', '.--.-.'],
])
const morseLetters = new Map(Array.from(morse, ([letter, code]) => [code, letter]))

function encodeMorse(line: string) {
  const normalized = line.normalize('NFC').replace(/’/gu, "'").replace(/[“”]/gu, '"')
    .replace(/[−–—]/gu, '-').replace(/×/gu, 'X')
  const items = normalized.match(/\S+/gu) ?? []
  return items.map(word => Array.from(word, letter => {
    const code = morse.get(letter.toUpperCase())
    if (!code) throw new Error(`Unsupported character ${JSON.stringify(letter)}.`)
    return code
  }).join(' ')).join(' / ')
}

function decodeMorse(line: string) {
  const normalized = line.replace(/[·•]/gu, '.').replace(/[−–—]/gu, '-')
  return normalized.split(/\/|[ \t]{3,}/u).map(word => word.trim()).filter(Boolean).map(word =>
    word.split(/[ \t]+/u).map(code => {
      const letter = morseLetters.get(code)
      if (!letter) throw new Error(`Unknown Morse code ${JSON.stringify(code.length > 20 ? `${code.slice(0, 20)}…` : code)}.`)
      return letter
    }).join(''),
  ).join(' ')
}

export const extraWritingActions = {
  'wrap-text': action((text, values) => {
    const width = boundedInteger(values.width, 80, 1, 1_000)
    return editLines(text, (line, ending) => wrapLine(line, width, ending))
  }, [textField, widthField]),
  'unwrap-paragraphs': action(unwrapParagraphs),
  'dedent-text': action(dedent),
  'prefix-suffix-lines': action((text, values) => prefixSuffix(text, values.prefix ?? '', values.suffix ?? ''), [
    textField, { name: 'prefix', label: 'Prefix', kind: 'text' }, { name: 'suffix', label: 'Suffix', kind: 'text' },
  ]),
  'line-length-audit': action((text, values) => lineLengthAudit(text, boundedInteger(values.width, 80, 1, 1_000)), [textField, widthField]),
  'find-lines-with-context': action((text, values) => findLines(
    text, values.query ?? '', boundedInteger(values.context, 1, 0, 10), values.matchCase === 'true',
  ), [textField, { name: 'query', label: 'Text to find', kind: 'text' },
    { name: 'context', label: 'Context lines before and after', kind: 'number', initial: '1' },
    { name: 'matchCase', label: 'Match case', kind: 'checkbox' }]),
  'extract-between-delimiters': action((text, values) => extractBetween(text, values.start ?? '', values.end ?? ''), [
    textField, { name: 'start', label: 'Start delimiter', kind: 'text' }, { name: 'end', label: 'End delimiter', kind: 'text' },
  ]),
  'markdown-footnote-checker': markdownAction(footnoteCheck),
  'markdown-heading-checker': markdownAction(headingCheck),
  'markdown-task-summary': markdownAction(taskSummary),
  'name-initials': action(text => editLines(text, nameInitials), [{ ...textField, label: 'Names, one per line' }]),
  'morse-code': action((text, values) => editLines(text, values.mode === 'Decode' ? decodeMorse : encodeMorse), [
    textField, choices('mode', 'Mode', ['Encode', 'Decode']),
  ]),
} satisfies Record<string, ToolAction>
