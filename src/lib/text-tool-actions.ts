import { randomIndex, type ToolAction, type ToolField, type ToolOutput } from './tool-action-types'

const inputField = { name: 'input', label: 'Text', kind: 'textarea' } satisfies ToolField
const otherField = { name: 'comparison', label: 'Changed text', kind: 'textarea' } satisfies ToolField
const wordSegmenter = new Intl.Segmenter(undefined, { granularity: 'word' })
const characterSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const sentenceSegmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' })

function action(run: (text: string, values: Record<string, string>) => string | ToolOutput, fields: readonly ToolField[] = [inputField]): ToolAction {
  return {
    fields,
    run: ({ values }) => {
      const result = run(values.input ?? '', values)
      return typeof result === 'string' ? { text: result, extension: 'txt' } : result
    },
  }
}

function lines(text: string) {
  return text ? text.split(/\r\n|\r|\n/u) : []
}

function lineEnd(text: string) {
  return /\r\n|\r|\n/u.exec(text)?.[0] ?? '\n'
}

function editLines(text: string, edit: (items: string[]) => string[]) {
  return edit(lines(text)).join(lineEnd(text))
}

function words(text: string) {
  return Array.from(wordSegmenter.segment(text)).filter(item => item.isWordLike).map(item => item.segment)
}

function characters(text: string) {
  return Array.from(characterSegmenter.segment(text)).length
}

function sentences(text: string) {
  return Array.from(sentenceSegmenter.segment(text)).filter(item => item.segment.trim()).length
}

function paragraphs(text: string) {
  const trimmed = text.trim()
  return trimmed ? trimmed.split(/(?:\r\n|\r|\n)[\t ]*(?:\r\n|\r|\n)(?:\s*(?:\r\n|\r|\n))*/u).length : 0
}

function shuffle(items: string[]) {
  for (let index = items.length - 1; index > 0; index--) {
    const other = randomIndex(index + 1)
    const current = items[index]
    items[index] = items[other]
    items[other] = current
  }
  return items
}

function repetitions(items: string[]) {
  const counts = new Map<string, number>()
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1)
  const duplicates = [...counts].filter(([, count]) => count > 1)
  return duplicates.length
    ? duplicates.sort((a, b) => b[1] - a[1]).map(([item, count]) => `${count}\t${item}`).join('\n')
    : 'No repetitions found.'
}

export function lineDiff(original: string, changed: string) {
  const before = lines(original)
  const after = lines(changed)
  if (before.length + after.length > 20_000 || (before.length + 1) * (after.length + 1) > 4_000_000) {
    throw new Error('Compare smaller inputs for a line-by-line diff.')
  }

  const stride = after.length + 1
  const lengths = new Uint16Array((before.length + 1) * stride)
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      lengths[i * stride + j] = before[i] === after[j]
        ? 1 + lengths[(i + 1) * stride + j + 1]
        : Math.max(lengths[(i + 1) * stride + j], lengths[i * stride + j + 1])
    }
  }

  const output: string[] = []
  let i = 0
  let j = 0
  while (i < before.length && j < after.length) {
    if (before[i] === after[j]) {
      output.push(`  ${before[i]}`)
      i++
      j++
    } else if (lengths[(i + 1) * stride + j] >= lengths[i * stride + j + 1]) {
      output.push(`- ${before[i++]}`)
    } else {
      output.push(`+ ${after[j++]}`)
    }
  }
  output.push(...before.slice(i).map(line => `- ${line}`))
  output.push(...after.slice(j).map(line => `+ ${line}`))
  return output.join('\n')
}

const diff = action((text, values) => lineDiff(text, values.comparison ?? ''), [
  { ...inputField, label: 'Original text' },
  otherField,
])

const checks = [
  { name: 'trim', label: 'Trim each line', initial: 'true' },
  { name: 'spaces', label: 'Collapse extra spaces', initial: 'true' },
  { name: 'blank', label: 'Remove empty lines', initial: 'true' },
  { name: 'dedupe', label: 'Remove duplicate lines' },
  { name: 'sort', label: 'Sort lines' },
] satisfies { name: string; label: string; initial?: string }[]

const sort = (items: string[]) => items.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))

export const textActions: Record<string, ToolAction> = {
  'text-cleaner': action((text, values) => editLines(text, items => {
    if (values.trim !== 'false') items = items.map(line => line.trim())
    if (values.spaces !== 'false') items = items.map(line => line.replace(/[^\S\r\n]{2,}/gu, ' '))
    if (values.blank !== 'false') items = items.filter(line => line.trim().length > 0)
    if (values.dedupe === 'true') items = [...new Set(items)]
    if (values.sort === 'true') sort(items)
    return items
  }), [inputField, ...checks.map(field => ({ ...field, kind: 'checkbox' as const }))]),
  'text-analyzer': action(text => {
    const count = words(text).length
    return [
      `Words: ${count}`, `Characters: ${characters(text)}`, `Lines: ${lines(text).length}`,
      `Sentences: ${sentences(text)}`, `Paragraphs: ${paragraphs(text)}`,
      `Reading time: ${Math.ceil(count / 225)} min at 225 words/min`,
    ].join('\n')
  }),
  'word-counter': action(text => String(words(text).length)),
  'character-counter': action(text => String(characters(text))),
  'reading-time': action((text, values) => {
    const speed = Number(values.speed || '225')
    if (!Number.isInteger(speed) || speed < 1 || speed > 2000) throw new Error('Enter 1 to 2,000 words per minute.')
    const time = Math.ceil(words(text).length / speed * 60)
    return `${Math.floor(time / 60)} min ${time % 60} sec`
  }, [inputField, { name: 'speed', label: 'Words per minute', kind: 'number', initial: '225' }]),
  'remove-duplicate-lines': action(text => editLines(text, items => [...new Set(items)])),
  'sort-lines': action((text, values) => editLines(text, items => {
    const sorted = sort(items)
    return values.descending === 'true' ? sorted.reverse() : sorted
  }), [inputField, { name: 'descending', label: 'Descending', kind: 'checkbox' }]),
  'reverse-lines': action(text => editLines(text, items => items.reverse())),
  'remove-empty-lines': action(text => editLines(text, items => items.filter(line => line.trim().length > 0))),
  'text-diff': diff,
  'diff-checker': diff,
  'line-numbers': action(text => editLines(text, items => items.map((line, index) => `${index + 1}\t${line}`))),
  'whitespace-visualizer': action(text => text
    .replace(/ /gu, '·').replace(/\t/gu, '→').replace(/\r\n|\r|\n/gu, '↵\n').replace(/\u00a0/gu, '⍽')),
  'duplicate-word-finder': action(text => repetitions(words(text).map(word => word.toLocaleLowerCase()))),
  'repeated-phrase-finder': action((text, values) => {
    const size = Number(values.size || '3')
    if (!Number.isInteger(size) || size < 2 || size > 12) throw new Error('Enter a phrase length from 2 to 12 words.')
    const items = words(text).map(word => word.toLocaleLowerCase())
    return repetitions(items.slice(0, Math.max(0, items.length - size + 1)).map((_, index) => items.slice(index, index + size).join(' ')))
  }, [inputField, { name: 'size', label: 'Words per phrase', kind: 'number', initial: '3' }]),
  'shuffle-lines': action(text => editLines(text, shuffle)),
  'trim-whitespace': action(text => editLines(text, items => items.map(line => line.trim()))),
  'remove-extra-spaces': action(text => text.replace(/[^\S\r\n]{2,}/gu, ' ')),
  'strip-html-tags': action(text => {
    const template = document.createElement('template')
    template.innerHTML = text
    template.content.querySelectorAll('script,style,template').forEach(element => element.remove())
    return template.content.textContent ?? ''
  }),
  'smart-quotes': action(text => text
    .replace(/(\p{L})'(\p{L})/gu, '$1’$2')
    .replace(/(^|[\s([{])'/gu, '$1‘').replace(/'/gu, '’')
    .replace(/(^|[\s([{])"/gu, '$1“').replace(/"/gu, '”')),
  'sentence-counter': action(text => String(sentences(text))),
  'paragraph-counter': action(text => String(paragraphs(text))),
  'line-counter': action(text => String(lines(text).length)),
}
