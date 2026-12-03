import { boundedInteger, randomIndex, type ToolAction, type ToolField, type ToolOutput } from './tool-action-types'

const inputField = { name: 'input', label: 'Text', kind: 'textarea' } satisfies ToolField
const wordSegmenter = new Intl.Segmenter(undefined, { granularity: 'word' })

function action(run: (text: string, values: Record<string, string>) => string | ToolOutput, fields: readonly ToolField[] = [inputField]): ToolAction {
  return {
    fields,
    run: ({ values }) => {
      const result = run(values.input ?? '', values)
      return typeof result === 'string' ? { text: result, extension: 'txt' } : result
    },
  }
}

/** Applies a conversion to every line separately, keeping the input's line ending. */
function perLine(text: string, convert: (line: string) => string) {
  const end = /\r\n|\r|\n/u.exec(text)?.[0] ?? '\n'
  return text.split(/\r\n|\r|\n/u).map(convert).join(end)
}

// ---------------------------------------------------------------------------
// Case styles

/**
 * Splits an identifier or phrase into words: on anything that is not a letter,
 * mark or digit, and on camelCase boundaries (`fooBar`, `XMLHttp`). Accented
 * letters stay inside their word; emoji and punctuation act as separators.
 */
export function caseWords(text: string): string[] {
  return text
    .replace(/(\p{Ll}|\p{N})(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean)
}

const lower = (word: string) => word.toLowerCase()
const capitalize = (word: string) => {
  const [first = '', ...rest] = Array.from(word)
  return first.toUpperCase() + rest.join('').toLowerCase()
}

const joined = (separator: string, convert: (word: string, index: number) => string) =>
  (line: string) => caseWords(line).map(convert).join(separator)

const minorWords = new Set('a an and as at but by for in nor of on or per the to vs via'.split(' '))

function titleCase(text: string) {
  return perLine(text, line => {
    const segments = Array.from(wordSegmenter.segment(line))
    const wordIndexes = segments.flatMap((segment, index) => segment.isWordLike ? [index] : [])
    const first = wordIndexes[0]
    const last = wordIndexes.at(-1)
    return segments.map((segment, index) => {
      if (!segment.isWordLike) return segment.segment
      const word = segment.segment.toLowerCase()
      return index !== first && index !== last && minorWords.has(word) ? word : capitalize(word)
    }).join('')
  })
}

function sentenceCase(text: string) {
  return text
    .toLowerCase()
    .replace(/(^|[.!?…]\s+|[\r\n]\s*)([^\p{L}\p{N}\s]*)(\p{L})/gu, (_, start: string, lead: string, letter: string) => start + lead + letter.toUpperCase())
    .replace(/(?<![\p{L}\p{N}'’])i(?=$|[\s'’.,!?;:)])/gu, 'I')
}

export const caseStyles = {
  'camel-case': { label: 'camelCase', convert: (text: string) => perLine(text, joined('', (word, i) => i ? capitalize(word) : lower(word))) },
  'pascal-case': { label: 'PascalCase', convert: (text: string) => perLine(text, joined('', capitalize)) },
  'snake-case': { label: 'snake_case', convert: (text: string) => perLine(text, joined('_', lower)) },
  'kebab-case': { label: 'kebab-case', convert: (text: string) => perLine(text, joined('-', lower)) },
  'constant-case': { label: 'CONSTANT_CASE', convert: (text: string) => perLine(text, joined('_', word => word.toUpperCase())) },
  'dot-case': { label: 'dot.case', convert: (text: string) => perLine(text, joined('.', lower)) },
  'path-case': { label: 'path/case', convert: (text: string) => perLine(text, joined('/', lower)) },
  lowercase: { label: 'lowercase', convert: (text: string) => text.toLowerCase() },
  uppercase: { label: 'UPPERCASE', convert: (text: string) => text.toUpperCase() },
  'title-case': { label: 'Title Case', convert: titleCase },
  'sentence-case': { label: 'Sentence case', convert: sentenceCase },
} as const

type CaseStyle = keyof typeof caseStyles

const caseActions = Object.fromEntries(
  Object.entries(caseStyles).map(([slug, style]) => [slug, action(text => style.convert(text))]),
) as Record<CaseStyle, ToolAction>

const caseConverter = action((text, values) => {
  const style = caseStyles[values.style as CaseStyle]
  if (!style || !Object.hasOwn(caseStyles, values.style)) throw new Error('Choose a case style.')
  return style.convert(text)
}, [
  inputField,
  {
    name: 'style', label: 'Case style', kind: 'select', initial: 'title-case',
    options: Object.entries(caseStyles).map(([value, style]) => ({ value, label: style.label })),
  },
])

// ---------------------------------------------------------------------------
// Slugs

const foldedLetters: Record<string, string> = {
  ß: 'ss', æ: 'ae', Æ: 'ae', œ: 'oe', Œ: 'oe', ø: 'o', Ø: 'o', đ: 'd', Đ: 'd', ð: 'd', Ð: 'd',
  ł: 'l', Ł: 'l', þ: 'th', Þ: 'th', ı: 'i', ħ: 'h', Ħ: 'h', '&': ' and ',
}

export function slugify(text: string, separator = '-', asciiOnly = true) {
  const folded = text
    .replace(/[ßæÆœŒøØđĐðÐłŁþÞıħĦ&]/gu, letter => foldedLetters[letter])
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’]/gu, '')
  const kept = asciiOnly ? /[^a-z0-9]+/gu : /[^\p{L}\p{N}]+/gu
  return folded.replace(kept, ' ').trim().split(' ').filter(Boolean).join(separator)
}

const slugGenerator = action((text, values) =>
  perLine(text, line => slugify(line, values.separator === 'underscore' ? '_' : '-', values.ascii !== 'false')), [
  { ...inputField, label: 'Titles (one per line)' },
  { name: 'separator', label: 'Separator', kind: 'select', initial: 'hyphen', options: [{ value: 'hyphen', label: 'Hyphen (-)' }, { value: 'underscore', label: 'Underscore (_)' }] },
  { name: 'ascii', label: 'ASCII only (transliterate accents)', kind: 'checkbox', initial: 'true' },
])

// ---------------------------------------------------------------------------
// Lorem ipsum

const loremWords = (
  'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua ' +
  'enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in ' +
  'reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa ' +
  'qui officia deserunt mollit anim id est laborum porta vitae mauris curabitur pretium tincidunt lacus nunc pulvinar sapien'
).split(' ')

const randomBetween = (min: number, max: number) => min + randomIndex(max - min + 1)
const loremRun = (count: number) => Array.from({ length: count }, () => loremWords[randomIndex(loremWords.length)])

function loremSentence() {
  const words = loremRun(randomBetween(6, 14))
  if (words.length > 8) words[randomBetween(2, words.length - 4)] += ','
  return capitalize(words.join(' ')) + '.'
}

const loremParagraph = () => Array.from({ length: randomBetween(4, 7) }, loremSentence).join(' ')
const classicOpening = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.'

const loremIpsum: ToolAction = {
  fields: [
    { name: 'count', label: 'Amount', kind: 'number', initial: '3' },
    { name: 'unit', label: 'Unit', kind: 'select', initial: 'paragraphs', options: ['paragraphs', 'sentences', 'words'].map(value => ({ value, label: capitalize(value) })) },
    { name: 'classic', label: 'Start with “Lorem ipsum dolor sit amet”', kind: 'checkbox', initial: 'true' },
  ],
  run: ({ values }) => {
    const unit = values.unit || 'paragraphs'
    const count = boundedInteger(values.count, 3, 1, unit === 'words' ? 10_000 : unit === 'sentences' ? 1_000 : 100)
    const classic = values.classic !== 'false'
    let text: string
    if (unit === 'words') {
      const words = loremRun(count)
      if (classic) words.splice(0, Math.min(count, 5), ...'lorem ipsum dolor sit amet'.split(' ').slice(0, count))
      text = capitalize(words.join(' ')) + '.'
    } else if (unit === 'sentences') {
      const sentences = Array.from({ length: count }, loremSentence)
      if (classic) sentences[0] = classicOpening
      text = sentences.join(' ')
    } else {
      const paragraphs = Array.from({ length: count }, loremParagraph)
      if (classic) paragraphs[0] = `${classicOpening} ${paragraphs[0]}`
      text = paragraphs.join('\n\n')
    }
    return { text, extension: 'txt' }
  },
}

// ---------------------------------------------------------------------------
// Extractors

type Extractor = {
  noun: string
  plural?: string
  find: (text: string) => string[]
  /** Key used to decide whether two matches are the same item. */
  key?: (match: string) => string
  unique?: boolean
}

function extractor({ noun, plural = `${noun}s`, find, key = match => match, unique = true }: Extractor): ToolAction {
  return action((text, values) => {
    const found = find(text)
    const seen = new Set<string>()
    const dedupe = values.unique ? values.unique === 'true' : unique
    const items = !dedupe ? found : found.filter(match => {
      const id = key(match)
      if (seen.has(id)) return false
      seen.add(id)
      return true
    })
    const distinct = new Set(found.map(key)).size
    const summary = found.length
      ? `${found.length.toLocaleString()} ${found.length === 1 ? noun : plural} found, ${distinct.toLocaleString()} unique.`
      : `No ${plural} found.`
    return { text: items.join('\n'), summary, extension: 'txt' }
  }, [inputField, { name: 'unique', label: 'Remove duplicates', kind: 'checkbox', initial: unique ? 'true' : 'false' }])
}

/** Drops trailing sentence punctuation and closing brackets that the URL never opened. */
function trimUrl(url: string) {
  let end = url.length
  for (;;) {
    const last = url[end - 1]
    if (/[.,;:!?'"*_~]/u.test(last)) {
      end--
      continue
    }
    const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' }
    if (pairs[last]) {
      const body = url.slice(0, end)
      const opened = body.split(pairs[last]).length - 1
      const closed = body.split(last).length - 1
      if (closed > opened) {
        end--
        continue
      }
    }
    return url.slice(0, end)
  }
}

const matches = (text: string, pattern: RegExp) => Array.from(text.matchAll(pattern), match => match[0])

export const urlPattern = /\b(?:https?:\/\/|www\.)[^\s<>"'` 　]+/giu
const emailPattern = /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}](?:[\p{L}\p{M}\p{N}._%+-]*[\p{L}\p{M}\p{N}_%+-])?@(?:[\p{L}\p{M}\p{N}](?:[\p{L}\p{M}\p{N}-]*[\p{L}\p{M}\p{N}])?\.)+\p{L}[\p{L}\p{M}]+(?![\p{L}\p{N}-])/gu
const hashtagPattern = /(?<![\p{L}\p{M}\p{N}_&#/])#([\p{L}\p{M}\p{N}_]+)/gu
const mentionPattern = /(?<![\p{L}\p{M}\p{N}_.@/])@([\p{L}\p{N}_](?:[\p{L}\p{M}\p{N}_.]*[\p{L}\p{M}\p{N}_])?)/gu
const numberPattern = /(?<![\p{L}\p{N}_.,])(?:[-+−](?=\.?\d))?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?(?<=\d)(?:[eE][-+]?\d+)?(?![\p{L}\p{N}_])/gu
const phonePattern = /(?<![\p{L}\p{N}+])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,5}\)[\s.-]?)?\d{1,5}(?:[\s.-]?\d{1,5}){1,5}(?![\p{L}\p{N}])/gu
const datePattern = /^(?:\d{4}[-./]\d{1,2}[-./]\d{1,2}|\d{1,2}[-./]\d{1,2}[-./]\d{4})$/u

function isPhoneMatch(phone: string) {
  const digits = phone.replace(/\D/gu, '').length
  return (digits >= 7 && digits <= 15 && !datePattern.test(phone) && /[\s.()+-]/u.test(phone)) || /^\+\d{7,15}$/u.test(phone)
}

const extractorActions: Record<string, ToolAction> = {
  'extract-urls': extractor({ noun: 'URL', find: text => matches(text, urlPattern).map(trimUrl) }),
  'extract-emails': extractor({ noun: 'email address', plural: 'email addresses', find: text => matches(text, emailPattern), key: email => email.toLowerCase() }),
  'extract-hashtags': extractor({
    noun: 'hashtag',
    find: text => matches(text, hashtagPattern).filter(tag => /\p{L}/u.test(tag)),
    key: tag => tag.toLowerCase(),
  }),
  'extract-mentions': extractor({ noun: 'mention', find: text => matches(text, mentionPattern), key: mention => mention.toLowerCase() }),
  'extract-numbers': extractor({ noun: 'number', find: text => matches(text, numberPattern), unique: false }),
  'extract-phone-numbers': extractor({
    noun: 'phone number',
    find: text => matches(text, phonePattern).filter(isPhoneMatch),
    key: phone => (phone.startsWith('+') ? '+' : '') + phone.replace(/\D/gu, ''),
  }),
}

export const textRedactorAction = action((text, values) => {
  let count = 0
  const mask = (label: string) => {
    count++
    return `[${label} removed]`
  }
  let output = text
  if (values.urls === 'true') output = output.replace(urlPattern, url => mask('link') + url.slice(trimUrl(url).length))
  if (values.emails !== 'false') output = output.replace(emailPattern, () => mask('email'))
  if (values.phones !== 'false') output = output.replace(phonePattern, phone => isPhoneMatch(phone) ? mask('phone') : phone)
  for (const literal of (values.literals ?? '').split(/\r\n|\n|\r/u).map(line => line.trim()).filter(Boolean)) {
    const parts = output.split(literal)
    if (parts.length <= 1) continue
    count += parts.length - 1
    output = parts.join('[removed]')
  }
  return { text: output, extension: 'txt', summary: `${count} ${count === 1 ? 'match' : 'matches'} removed. Review the result before sharing.` }
}, [
  inputField,
  { name: 'emails', label: 'Email addresses', kind: 'checkbox', initial: 'true' },
  { name: 'phones', label: 'Phone numbers', kind: 'checkbox', initial: 'true' },
  { name: 'urls', label: 'Links', kind: 'checkbox', initial: 'false' },
  { name: 'literals', label: 'Additional phrases to remove', kind: 'textarea', placeholder: 'One phrase per line' },
])

export const textExtractionActions: Record<string, ToolAction> = {
  ...extractorActions,
  'case-converter': caseConverter,
  ...caseActions,
  'slug-generator': slugGenerator,
  'lorem-ipsum': loremIpsum,
}
