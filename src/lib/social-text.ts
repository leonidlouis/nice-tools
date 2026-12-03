// Caption prep for social posts: platform-aware lengths, line breaks, hashtags and
// thread splitting. Pure string functions; nothing is uploaded and links are never fetched.

import type { ToolAction, ToolField, ToolOutput } from './tool-action-types'

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const sentences = new Intl.Segmenter(undefined, { granularity: 'sentence' })

/** How a platform measures a post. */
export type CountMethod = 'x-weighted' | 'graphemes' | 'code-points'

export type Platform = {
  id: string
  label: string
  limit: number
  method: CountMethod
  /** Links count as this many characters regardless of their length. */
  urlLength?: number
  note: string
}

/**
 * Published per-post limits. Where a platform does not document how it counts,
 * code points are used: they never undercount an emoji sequence.
 */
export const PLATFORMS: readonly Platform[] = [
  { id: 'x', label: 'X post', limit: 280, method: 'x-weighted', urlLength: 23, note: 'Most CJK characters and emoji count as 2; each link counts as 23. Premium accounts allow longer posts.' },
  { id: 'threads', label: 'Threads post', limit: 500, method: 'code-points', note: '500 characters per post.' },
  { id: 'bluesky', label: 'Bluesky post', limit: 300, method: 'graphemes', note: '300 user-perceived characters.' },
  { id: 'mastodon', label: 'Mastodon post', limit: 500, method: 'code-points', urlLength: 23, note: 'Default server limit; each link counts as 23. Servers can change it.' },
  { id: 'instagram', label: 'Instagram caption', limit: 2200, method: 'code-points', note: '2,200 characters.' },
  { id: 'linkedin', label: 'LinkedIn post', limit: 3000, method: 'code-points', note: '3,000 characters.' },
  { id: 'youtube-title', label: 'YouTube title', limit: 100, method: 'code-points', note: '100 characters.' },
  { id: 'youtube-description', label: 'YouTube description', limit: 5000, method: 'code-points', note: '5,000 characters.' },
]

export function platform(id: string): Platform {
  const found = PLATFORMS.find(p => p.id === id)
  if (!found) throw new Error(`Unknown platform ${id}.`)
  return found
}

const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"]+[^\s<>".,;:!?)\]'’”]/giu
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u

/** Platforms store line breaks as a single LF. */
export function normalizeBreaks(text: string) {
  return text.replace(/\r\n?/g, '\n')
}

/** X's weighted length (twitter-text v3): Latin and common punctuation weigh 1, everything else 2, an emoji sequence 2. */
function xWeight(segment: string) {
  if (EMOJI.test(segment)) return 2
  let weight = 0
  for (const char of segment) {
    const cp = char.codePointAt(0)!
    const light = cp <= 0x10ff || (cp >= 0x2000 && cp <= 0x200d) || (cp >= 0x2010 && cp <= 0x201f) || (cp >= 0x2032 && cp <= 0x2037)
    weight += light ? 1 : 2
  }
  return weight
}

function measurePlain(text: string, method: CountMethod) {
  if (method === 'code-points') return [...text].length
  let total = 0
  for (const { segment } of graphemes.segment(text)) total += method === 'x-weighted' ? xWeight(segment) : 1
  return total
}

/** Length of `text` as the platform counts it. */
export function measure(text: string, p: Pick<Platform, 'method' | 'urlLength'>) {
  const clean = normalizeBreaks(text).normalize('NFC')
  if (!p.urlLength) return measurePlain(clean, p.method)
  let total = 0
  let last = 0
  for (const match of clean.matchAll(URL_PATTERN)) {
    total += measurePlain(clean.slice(last, match.index), p.method) + p.urlLength
    last = match.index + match[0].length
  }
  return total + measurePlain(clean.slice(last), p.method)
}

export type TextStats = { graphemes: number; codePoints: number; utf16: number; utf8: number; words: number; lines: number; hashtags: number; links: number }

export function textStats(text: string): TextStats {
  const clean = normalizeBreaks(text)
  return {
    graphemes: measurePlain(clean, 'graphemes'),
    codePoints: [...clean].length,
    utf16: clean.length,
    utf8: new TextEncoder().encode(clean).length,
    words: [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(clean)].filter(s => s.isWordLike).length,
    lines: clean ? clean.split('\n').length : 0,
    hashtags: extractHashtags(clean).length,
    links: [...clean.matchAll(URL_PATTERN)].length,
  }
}

// ------------------------------------------------------------------ line breaks

/** Braille blank: survives apps that drop empty lines, yet shows as nothing. */
export const BLANK_LINE_FILLER = '⠀'

export type BreakOptions = {
  trimLines?: boolean
  /** Longest run of blank lines kept; 0 removes blank lines. */
  maxBlankLines?: number
  /** Put a filler on blank lines so apps that collapse them keep the spacing. */
  fillBlankLines?: boolean
  /** Join hard-wrapped lines inside each paragraph. */
  unwrap?: boolean
  /** Replace every break with a space. */
  singleLine?: boolean
}

export function formatBreaks(text: string, options: BreakOptions): string {
  let lines = normalizeBreaks(text).split('\n')
  const blank = (line: string) => line.replace(new RegExp(BLANK_LINE_FILLER, 'g'), '').trim() === ''
  if (options.trimLines) lines = lines.map(line => line.trim())
  else lines = lines.map(line => line.replace(/[ \t]+$/u, ''))
  while (lines.length && blank(lines[0])) lines.shift()
  while (lines.length && blank(lines[lines.length - 1])) lines.pop()
  if (options.singleLine) return lines.filter(line => !blank(line)).map(line => line.trim()).join(' ')

  if (options.unwrap) {
    const paragraphs: string[] = []
    let current: string[] = []
    for (const line of lines) {
      if (blank(line)) {
        if (current.length) paragraphs.push(current.map(l => l.trim()).join(' '))
        current = []
        paragraphs.push('')
      } else current.push(line)
    }
    if (current.length) paragraphs.push(current.map(l => l.trim()).join(' '))
    lines = paragraphs
  }

  const max = options.maxBlankLines ?? Infinity
  const out: string[] = []
  let run = 0
  for (const line of lines) {
    if (blank(line)) {
      run++
      if (run <= max) out.push(options.fillBlankLines ? BLANK_LINE_FILLER : '')
    } else {
      run = 0
      out.push(line)
    }
  }
  return out.join('\n')
}

// ------------------------------------------------------------------ hashtags

const TAG_PATTERN = /(^|[^\p{L}\p{M}\p{N}_&/#])[#＃]([\p{L}\p{M}\p{N}_]+)/gu

/** Hashtags in order of first use, without duplicates (case-insensitive), skipping URL fragments and number-only tags. */
export function extractHashtags(text: string): string[] {
  const withoutLinks = text.replace(URL_PATTERN, ' ')
  const seen = new Set<string>()
  const tags: string[] = []
  for (const match of withoutLinks.matchAll(TAG_PATTERN)) {
    const body = match[2]
    if (!/[\p{L}\p{M}]/u.test(body)) continue
    const key = tagKey(body)
    if (seen.has(key)) continue
    seen.add(key)
    tags.push(`#${body}`)
  }
  return tags
}

function tagKey(body: string) {
  return body.normalize('NFKC').toLowerCase()
}

export type TagCase = 'keep' | 'pascal' | 'lower'

/** Turn a word or phrase into one hashtag: "summer sale 2026" → #SummerSale2026. Returns null when nothing usable is left. */
export function toHashtag(phrase: string, casing: TagCase): string | null {
  const words = phrase.normalize('NFC').replace(/^[#＃]+/u, '').split(/[^\p{L}\p{M}\p{N}_]+/u).filter(Boolean)
  if (!words.length) return null
  const joined = words
    .map(word => (casing === 'lower' ? word.toLowerCase() : casing === 'pascal' ? capitalize(word) : word))
    .join('')
  if (!/[\p{L}\p{M}]/u.test(joined)) return null
  return `#${joined}`
}

function capitalize(word: string) {
  const [first, ...rest] = word
  return first.toUpperCase() + rest.join('')
}

export function dedupeHashtags(tags: string[]): string[] {
  const seen = new Set<string>()
  return tags.filter(tag => {
    const key = tagKey(tag.slice(1))
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** Remove hashtags from the text, keeping a hashtag that sits inside a sentence as a plain word. */
export function moveHashtagsToEnd(text: string): { body: string; tags: string[] } {
  const tags = extractHashtags(text)
  const lines = normalizeBreaks(text).split('\n').map(line => {
    const onlyTags = line.trim() !== '' && line.replace(TAG_PATTERN, '$1').trim() === ''
    if (onlyTags) return null
    return line.replace(/([^\s])[ \t]+(?:[#＃][\p{L}\p{M}\p{N}_]+[ \t]*)+$/u, '$1')
  })
  return { body: lines.filter((line): line is string => line !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim(), tags }
}

// ------------------------------------------------------------------ threads

export type Numbering = 'none' | 'slash' | 'paren'

function numberLabel(i: number, total: number, numbering: Numbering) {
  if (numbering === 'none') return ''
  return numbering === 'slash' ? `${i}/${total}` : `(${i}/${total})`
}

function segmentsAt(text: string, level: number): string[] {
  switch (level) {
    case 0: return text.split(/(?<=\n[ \t]*\n)(?=[^\n])/u)
    case 1: return text.split(/(?<=\n)/u)
    case 2: return [...sentences.segment(text)].map(s => s.segment)
    case 3: return text.split(/(?<=\s)(?=\S)/u)
    default: return [...graphemes.segment(text)].map(s => s.segment)
  }
}

const clean = (s: string) => s.replace(/^\s+|\s+$/gu, '')

/** Greedy packing: paragraphs first, then lines, sentences, words and finally single characters. */
function pack(text: string, fits: (s: string) => boolean, level = 0): string[] {
  const out: string[] = []
  let current = ''
  for (const segment of segmentsAt(text, level)) {
    if (fits(clean(current + segment))) {
      current += segment
      continue
    }
    if (clean(current)) out.push(current)
    current = ''
    if (fits(clean(segment)) || level >= 4) current = segment
    else {
      const parts = pack(segment, fits, level + 1)
      out.push(...parts.slice(0, -1))
      current = parts[parts.length - 1] ?? ''
    }
  }
  if (clean(current)) out.push(current)
  return out
}

export type ThreadOptions = { limit: number; platform: Pick<Platform, 'method' | 'urlLength'>; numbering: Numbering }

/**
 * Split text into posts that each fit `limit` as the platform counts it, numbering
 * included. Line breaks inside a post are kept and links are never broken.
 */
export function splitThread(text: string, options: ThreadOptions): string[] {
  const { limit, numbering } = options
  const body = clean(normalizeBreaks(text))
  if (!body) return []
  const size = (s: string) => measure(s, options.platform)
  if (size(body) <= limit) return [body]

  // Links stay whole: each becomes one private-use stand-in while packing.
  const links: string[] = []
  const guarded = body.replace(URL_PATTERN, url => String.fromCodePoint(0xf0000 + links.push(url) - 1))
  const restore = (s: string) => s.replace(/[\u{f0000}-\u{fffff}]/gu, c => links[c.codePointAt(0)! - 0xf0000] ?? c)

  let total = 2
  for (;;) {
    const reserve = numbering === 'none' ? 0 : size(` ${numberLabel(total, total, numbering)}`)
    if (limit - reserve < 1) throw new Error(`A limit of ${limit} leaves no room for the numbering.`)
    const posts = pack(guarded, s => size(restore(s)) + reserve <= limit).map(p => clean(restore(p)))
    // The reserve assumed `total` digits; more posts than that need a wider label.
    if (String(posts.length).length > String(total).length) {
      total = posts.length
      continue
    }
    return numbering === 'none' ? posts : posts.map((p, i) => `${p} ${numberLabel(i + 1, posts.length, numbering)}`)
  }
}

// ------------------------------------------------------------------ tool actions

const inputField: ToolField = { name: 'input', label: 'Text', kind: 'textarea', placeholder: 'Paste a caption or post' }
const platformOptions = PLATFORMS.map(p => ({ value: p.id, label: `${p.label} · ${p.limit.toLocaleString('en-US')}` }))
const limitField: ToolField = { name: 'limit', label: 'Custom limit (optional)', kind: 'number', placeholder: 'Use the platform limit' }

function customLimit(value: string | undefined, fallback: number) {
  if (!value?.trim()) return fallback
  const n = Number(value)
  if (!Number.isSafeInteger(n) || n < 1 || n > 100_000) throw new Error('Enter a limit from 1 to 100000.')
  return n
}

function fitLine(text: string, p: Platform, limit: number) {
  const used = measure(text, p)
  const left = limit - used
  return `${p.label}: ${used.toLocaleString('en-US')} / ${limit.toLocaleString('en-US')} · ${left >= 0 ? `${left.toLocaleString('en-US')} left` : `${(-left).toLocaleString('en-US')} over`}`
}

const lineBreakModes = [
  { value: 'tidy', label: 'Tidy: trim line ends, keep one blank line between paragraphs' },
  { value: 'keep-spacing', label: 'Keep blank lines visible (adds an invisible filler)' },
  { value: 'unwrap', label: 'Join hard-wrapped lines into paragraphs' },
  { value: 'remove-blank', label: 'Remove blank lines' },
  { value: 'single-line', label: 'Put everything on one line' },
] as const

const breakPresets: Record<string, BreakOptions> = {
  tidy: { maxBlankLines: 1 },
  'keep-spacing': { maxBlankLines: 1, fillBlankLines: true },
  unwrap: { maxBlankLines: 1, unwrap: true },
  'remove-blank': { maxBlankLines: 0 },
  'single-line': { singleLine: true },
}

function run(fn: (values: Record<string, string>) => ToolOutput): ToolAction['run'] {
  return ({ values }) => fn(values)
}

export const socialTextActions: Record<string, ToolAction> = {
  'social-character-counter': {
    fields: [
      inputField,
      { name: 'platform', label: 'Platform', kind: 'select', initial: 'all', options: [{ value: 'all', label: 'All platforms' }, ...platformOptions] },
      limitField,
    ],
    run: run(values => {
      const text = values.input ?? ''
      const chosen = values.platform && values.platform !== 'all' ? [platform(values.platform)] : PLATFORMS
      const stats = textStats(text)
      const rows = chosen.map(p => fitLine(text, p, customLimit(values.limit, p.limit)))
      const notes = chosen.length === 1 ? [`How it counts: ${chosen[0].note}`] : []
      const detail = [
        `Characters you see: ${stats.graphemes}`,
        `Unicode code points: ${stats.codePoints}`,
        `UTF-16 units: ${stats.utf16} · UTF-8 bytes: ${stats.utf8}`,
        `Words: ${stats.words} · Lines: ${stats.lines} · Hashtags: ${stats.hashtags} · Links: ${stats.links}`,
      ]
      const over = chosen.filter(p => measure(text, p) > customLimit(values.limit, p.limit))
      return {
        text: [...rows, '', ...notes, ...detail].join('\n'),
        summary: over.length ? `Over the limit for ${over.map(p => p.label).join(', ')}` : 'Fits every selected limit',
        extension: 'txt',
      }
    }),
  },

  'caption-formatter': {
    fields: [
      inputField,
      { name: 'platform', label: 'Check against', kind: 'select', initial: 'instagram', options: platformOptions },
      { name: 'spacing', label: 'Blank lines', kind: 'select', initial: 'keep-spacing', options: lineBreakModes.filter(m => m.value !== 'single-line') },
      { name: 'hashtags', label: 'Hashtags', kind: 'select', initial: 'end', options: [
        { value: 'keep', label: 'Leave where they are' },
        { value: 'end', label: 'Collect at the end, without duplicates' },
        { value: 'remove', label: 'Remove trailing hashtags' },
      ] },
      limitField,
    ],
    run: run(values => {
      const p = platform(values.platform || 'instagram')
      const options = breakPresets[values.spacing || 'keep-spacing'] ?? breakPresets.tidy
      let text = normalizeBreaks(values.input ?? '')
      if (values.hashtags === 'end' || values.hashtags === 'remove') {
        const { body, tags } = moveHashtagsToEnd(text)
        text = values.hashtags === 'end' && tags.length ? `${body}\n\n${tags.join(' ')}` : body
      }
      const out = formatBreaks(text, options)
      const limit = customLimit(values.limit, p.limit)
      return { text: out, summary: fitLine(out, p, limit), extension: 'txt' }
    }),
  },

  'line-break-formatter': {
    fields: [
      inputField,
      { name: 'mode', label: 'Line breaks', kind: 'select', initial: 'tidy', options: lineBreakModes },
      { name: 'trim', label: 'Trim spaces at the start of lines', kind: 'checkbox', initial: 'false' },
    ],
    run: run(values => {
      const options = { ...(breakPresets[values.mode || 'tidy'] ?? breakPresets.tidy), trimLines: values.trim === 'true' }
      const out = formatBreaks(values.input ?? '', options)
      const lines = out ? out.split('\n').length : 0
      return { text: out, summary: `${lines} line${lines === 1 ? '' : 's'}`, extension: 'txt' }
    }),
  },

  'hashtag-formatter': {
    fields: [
      { ...inputField, label: 'Text or keywords', placeholder: 'Paste a caption, or one keyword or phrase per line' },
      { name: 'source', label: 'Take hashtags from', kind: 'select', initial: 'auto', options: [
        { value: 'auto', label: 'Existing #tags, or each line when there are none' },
        { value: 'tags', label: 'Existing #tags only' },
        { value: 'lines', label: 'Each line or comma-separated phrase' },
      ] },
      { name: 'casing', label: 'Case', kind: 'select', initial: 'keep', options: [
        { value: 'keep', label: 'Keep as typed' },
        { value: 'pascal', label: 'CapitalizeEachWord (easier to read)' },
        { value: 'lower', label: 'lowercase' },
      ] },
      { name: 'separator', label: 'Separate with', kind: 'select', initial: 'space', options: [
        { value: 'space', label: 'Spaces' },
        { value: 'newline', label: 'New lines' },
      ] },
      { name: 'max', label: 'Keep at most (optional)', kind: 'number', placeholder: 'All' },
    ],
    run: run(values => {
      const text = normalizeBreaks(values.input ?? '')
      const casing = (values.casing || 'keep') as TagCase
      const existing = extractHashtags(text)
      const fromLines = values.source === 'lines' || (values.source !== 'tags' && existing.length === 0)
      const raw = fromLines ? text.split(/[\n,]+/u) : existing
      let tags = dedupeHashtags(raw.map(phrase => toHashtag(phrase, casing)).filter((t): t is string => t !== null))
      const found = tags.length
      if (values.max?.trim()) tags = tags.slice(0, customLimit(values.max, found))
      const dropped = raw.filter(r => r.trim()).length - found
      return {
        text: tags.join(values.separator === 'newline' ? '\n' : ' '),
        summary: `${tags.length} hashtag${tags.length === 1 ? '' : 's'}${dropped > 0 ? ` · ${dropped} duplicate or empty skipped` : ''}${tags.length < found ? ` · ${found - tags.length} over the maximum left out` : ''}`,
        extension: 'txt',
      }
    }),
  },

  'thread-splitter': {
    fields: [
      inputField,
      { name: 'platform', label: 'Platform', kind: 'select', initial: 'x', options: platformOptions.filter(o => ['x', 'threads', 'bluesky', 'mastodon', 'linkedin'].includes(o.value)) },
      { name: 'numbering', label: 'Numbering', kind: 'select', initial: 'slash', options: [
        { value: 'slash', label: 'At the end: 1/5' },
        { value: 'paren', label: 'At the end: (1/5)' },
        { value: 'none', label: 'None' },
      ] },
      limitField,
    ],
    run: run(values => {
      const p = platform(values.platform || 'x')
      const limit = customLimit(values.limit, p.limit)
      if (limit < 20) throw new Error('Use a limit of at least 20 so each post has room for words.')
      const posts = splitThread(values.input ?? '', { limit, platform: p, numbering: (values.numbering || 'slash') as Numbering })
      const longest = Math.max(0, ...posts.map(post => measure(post, p)))
      return {
        text: posts.join('\n\n———\n\n'),
        summary: `${posts.length} post${posts.length === 1 ? '' : 's'} · longest ${longest} / ${limit} (${p.label})`,
        extension: 'txt',
      }
    }),
  },
}
