import DOMPurify, { type Config, type DOMPurify as Purifier } from 'dompurify'
import { Marked, type Token, type Tokens } from 'marked'
import TurndownService from 'turndown'
import { lineDiff } from './text-tool-actions'
import { boundedInteger, type ToolAction, type ToolField, type ToolOutput } from './tool-action-types'

const markdownField = { name: 'input', label: 'Markdown', kind: 'textarea' } satisfies ToolField
const marked = new Marked({ gfm: true, breaks: false })

// ---------------------------------------------------------------------------
// Rendering and sanitizing
//
// The preview must stay inert: no scripts, no remote images, frames, styles or
// fonts. marked never parses HTML, and DOMPurify parses into an inert document,
// so nothing loads until the cleaned string reaches the page. The allowlist
// below keeps only elements and attributes that cannot fetch anything, and the
// hook drops every image whose source is not an embedded data: image.

const ALLOWED_TAGS = [
  'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'cite', 'code', 'dd', 'del', 'details', 'dfn', 'div', 'dl', 'dt',
  'em', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'input', 'ins', 'kbd', 'li',
  'mark', 'ol', 'p', 'pre', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody',
  'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul', 'var', 'wbr',
]
const ALLOWED_ATTR = ['href', 'title', 'alt', 'src', 'align', 'start', 'type', 'checked', 'disabled', 'colspan', 'rowspan', 'class', 'open', 'lang', 'dir']
const PURIFY_CONFIG: Config = { ALLOWED_TAGS, ALLOWED_ATTR, ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false }

const embeddedImage = /^data:image\/(?:png|gif|jpe?g|webp|avif|bmp);base64,[a-z0-9+/=\s]+$/iu
const safeLinkScheme = new Set(['http', 'https', 'mailto'])

let purifier: Purifier | undefined
let blocked = 0

function getPurifier() {
  if (purifier) return purifier
  if (typeof window === 'undefined') throw new Error('Markdown rendering runs in the browser.')
  const instance = DOMPurify(window)
  if (!instance.isSupported) throw new Error('This browser cannot render a safe preview.')
  instance.addHook('uponSanitizeAttribute', (node, data) => {
    if (data.attrName === 'src' && node.nodeName !== 'IMG') data.keepAttr = false
    if (data.attrName === 'type' && (node.nodeName !== 'INPUT' || data.attrValue.toLowerCase() !== 'checkbox')) data.keepAttr = false
  })
  instance.addHook('afterSanitizeAttributes', node => {
    if (node.nodeName === 'IMG') {
      const src = node.getAttribute('src')
      if (src !== null && !embeddedImage.test(src)) {
        node.removeAttribute('src')
        node.setAttribute('title', 'Remote image blocked')
        blocked++
      }
    } else if (node.nodeName === 'A') {
      const href = node.getAttribute('href')
      const scheme = href && /^\s*([a-z][a-z0-9+.-]*):/iu.exec(href)?.[1]?.toLowerCase()
      if (scheme && !safeLinkScheme.has(scheme)) {
        node.removeAttribute('href')
        blocked++
      } else if (href && !href.startsWith('#')) {
        node.setAttribute('target', '_blank')
        node.setAttribute('rel', 'noopener noreferrer nofollow')
      }
    } else if (node.nodeName === 'INPUT') {
      node.setAttribute('disabled', '')
    }
  })
  purifier = instance
  return instance
}

export type RenderedMarkdown = { html: string; removed: number }

/** Cleans untrusted HTML so it can be inserted into the page without loading or running anything. */
export function sanitizeHtml(html: string): RenderedMarkdown {
  const instance = getPurifier()
  blocked = 0
  const clean = instance.sanitize(html, PURIFY_CONFIG)
  return { html: clean, removed: instance.removed.length + blocked }
}

export function renderMarkdown(markdown: string): RenderedMarkdown {
  return sanitizeHtml(marked.parse(markdown, { async: false }))
}

const removedNote = (removed: number) =>
  removed ? `${removed.toLocaleString()} unsafe or remote item${removed === 1 ? '' : 's'} removed.` : undefined

function htmlDocument(body: string, title: string) {
  const escaped = title.replace(/[&<>"]/gu, char => `&#${char.charCodeAt(0)};`)
  return [
    '<!doctype html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">`,
    `<title>${escaped}</title>`,
    '</head>',
    '<body>',
    body.trim(),
    '</body>',
    '</html>',
    '',
  ].join('\n')
}

const toHtml: ToolAction = {
  fields: [markdownField, { name: 'document', label: 'Complete HTML document', kind: 'checkbox' }],
  run: ({ values }) => {
    const markdown = values.input ?? ''
    const { html, removed } = renderMarkdown(markdown)
    const title = headings(markdown)[0]?.text || 'Document'
    return { text: values.document === 'true' ? htmlDocument(html, title) : html, summary: removedNote(removed), extension: 'html' }
  },
}

// ---------------------------------------------------------------------------
// Outline and links

/** Visible text of inline tokens, without Markdown syntax or raw HTML. */
function plainText(tokens: readonly Token[] | undefined): string {
  return (tokens ?? []).map(token => {
    if (token.type === 'html') return ''
    if ('tokens' in token && token.tokens) return plainText(token.tokens)
    return 'text' in token ? token.text : ''
  }).join('')
}

type Heading = { depth: number; text: string; slug: string }

/** GitHub-style anchor: lowercase, punctuation removed, spaces to hyphens, numbered repeats. */
function anchor(text: string, used: Map<string, number>) {
  const base = text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replace(/ /gu, '-')
  const count = used.get(base) ?? 0
  used.set(base, count + 1)
  return count ? `${base}-${count}` : base
}

export function headings(markdown: string): Heading[] {
  const used = new Map<string, number>()
  return marked.lexer(markdown)
    .filter((token): token is Tokens.Heading => token.type === 'heading')
    .map(token => {
      const text = plainText(token.tokens).replace(/\s+/gu, ' ').trim()
      return { depth: token.depth, text, slug: anchor(text, used) }
    })
}

const levelOptions = [1, 2, 3, 4, 5, 6].map(level => ({ value: String(level), label: `H${level}` }))

const toc: ToolAction = {
  fields: [
    markdownField,
    { name: 'min', label: 'From heading level', kind: 'select', initial: '1', options: levelOptions },
    { name: 'max', label: 'To heading level', kind: 'select', initial: '3', options: levelOptions },
    { name: 'ordered', label: 'Numbered list', kind: 'checkbox' },
  ],
  run: ({ values }) => {
    const min = boundedInteger(values.min, 1, 1, 6)
    const max = boundedInteger(values.max, 3, 1, 6)
    if (min > max) throw new Error('Choose a starting level at or above the ending level.')
    const items = headings(values.input ?? '').filter(heading => heading.depth >= min && heading.depth <= max && heading.text)
    if (!items.length) return { text: '', summary: 'No headings found in that range.', extension: 'md' }
    const top = Math.min(...items.map(item => item.depth))
    const ordered = values.ordered === 'true'
    const text = items.map(item => {
      const indent = ' '.repeat((item.depth - top) * (ordered ? 3 : 2))
      const label = item.text.replace(/[[\]\\]/gu, '\\$&')
      return `${indent}${ordered ? '1.' : '-'} [${label}](#${item.slug})`
    }).join('\n')
    return { text, summary: `${items.length} heading${items.length === 1 ? '' : 's'}.`, extension: 'md' }
  },
}

type FoundLink = { kind: 'link' | 'image'; text: string; url: string }

export function markdownLinks(markdown: string): FoundLink[] {
  const found: FoundLink[] = []
  const tokens = marked.lexer(markdown)
  marked.walkTokens(tokens, token => {
    if (token.type === 'link') found.push({ kind: 'link', text: plainText(token.tokens), url: token.href })
    else if (token.type === 'image') found.push({ kind: 'image', text: token.text, url: token.href })
  })
  return found
}

const linkExtractor: ToolAction = {
  fields: [
    markdownField,
    {
      name: 'format', label: 'Output', kind: 'select', initial: 'url',
      options: [{ value: 'url', label: 'URLs only' }, { value: 'tsv', label: 'Text and URL (tab-separated)' }, { value: 'markdown', label: 'Markdown list' }],
    },
    { name: 'images', label: 'Include images', kind: 'checkbox' },
    { name: 'unique', label: 'Remove duplicates', kind: 'checkbox', initial: 'true' },
  ],
  run: ({ values }) => {
    const links = markdownLinks(values.input ?? '').filter(link => values.images === 'true' || link.kind === 'link')
    const seen = new Set<string>()
    const items = values.unique === 'false' ? links : links.filter(link => {
      if (seen.has(link.url)) return false
      seen.add(link.url)
      return true
    })
    const text = items.map(link => {
      if (values.format === 'tsv') return `${link.text}\t${link.url}`
      if (values.format === 'markdown') return `- ${link.kind === 'image' ? '!' : ''}[${link.text.replace(/[[\]\\]/gu, '\\$&')}](<${link.url}>)`
      return link.url
    }).join('\n')
    const summary = links.length ? `${links.length} found, ${new Set(links.map(link => link.url)).size} unique.` : 'No links found.'
    return { text, summary, extension: values.format === 'markdown' ? 'md' : values.format === 'tsv' ? 'tsv' : 'txt' }
  },
}

// ---------------------------------------------------------------------------
// HTML to Markdown

let turndown: TurndownService | undefined

function getTurndown() {
  if (turndown) return turndown
  const service = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '_', hr: '---' })
  service.remove(node => /^(?:script|style|noscript|template|iframe|frame|object|embed|head|meta|link|form|button|select|textarea|svg|math|canvas|caption)$/iu.test(node.nodeName))
  service.addRule('strikethrough', { filter: ['del', 's'], replacement: content => `~~${content}~~` })
  service.addRule('taskCheckbox', {
    filter: node => node.nodeName === 'INPUT' && node.getAttribute('type') === 'checkbox',
    replacement: (_, node) => ((node as HTMLInputElement).hasAttribute('checked') ? '[x]' : '[ ]'),
  })
  // Single space after list markers instead of Turndown's default padding.
  service.addRule('listItem', {
    filter: 'li',
    replacement: (content, node, options) => {
      const parent = node.parentNode as Element | null
      let prefix = `${options.bulletListMarker} `
      if (parent?.nodeName === 'OL') {
        const start = Number(parent.getAttribute('start') || '1')
        prefix = `${(Number.isSafeInteger(start) ? start : 1) + Array.prototype.indexOf.call(parent.children, node)}. `
      }
      const body = content.replace(/^\n+/u, '').replace(/\n+$/u, '\n').replace(/\n/gu, `\n${' '.repeat(prefix.length)}`)
      return prefix + body + (node.nextSibling && !body.endsWith('\n') ? '\n' : '')
    },
  })
  service.addRule('tableSection', { filter: ['thead', 'tbody', 'tfoot'], replacement: content => content })
  service.addRule('tableCell', {
    filter: ['th', 'td'],
    replacement: (content, node) => {
      const cell = content.trim().replace(/\s*\n+\s*/gu, ' ').replace(/\|/gu, '\\|')
      return `${hasPreviousCell(node) ? '' : '|'} ${cell} |`
    },
  })
  service.addRule('tableRow', {
    filter: 'tr',
    replacement: (content, node) => {
      const table = closestTable(node)
      const first = table?.getElementsByTagName('tr')[0] === node
      const columns = Array.from(node.childNodes).filter(child => child.nodeName === 'TH' || child.nodeName === 'TD').length
      return `\n${content}${first ? `\n|${' --- |'.repeat(columns)}` : ''}`
    },
  })
  service.addRule('table', { filter: 'table', replacement: content => `\n\n${content.trim()}\n\n` })
  turndown = service
  return service
}

function hasPreviousCell(node: Node) {
  for (let sibling = node.previousSibling; sibling; sibling = sibling.previousSibling) {
    if (sibling.nodeName === 'TH' || sibling.nodeName === 'TD') return true
  }
  return false
}

function closestTable(node: Node): Element | undefined {
  for (let parent = node.parentNode; parent; parent = parent.parentNode) {
    if (parent.nodeName === 'TABLE') return parent as Element
  }
}

const fromHtml: ToolAction = {
  fields: [{ name: 'input', label: 'HTML', kind: 'textarea' }],
  run: ({ values }) => ({ text: getTurndown().turndown(values.input ?? ''), extension: 'md' }),
}

// ---------------------------------------------------------------------------
// Formatting and diff

export async function formatMarkdown(markdown: string, options: { proseWrap?: 'preserve' | 'always' | 'never'; printWidth?: number } = {}) {
  const [{ format }, markdownPlugin] = await Promise.all([import('prettier/standalone'), import('prettier/plugins/markdown')])
  return format(markdown, { parser: 'markdown', plugins: [markdownPlugin], proseWrap: options.proseWrap ?? 'preserve', printWidth: options.printWidth ?? 80 })
}

const proseWrapOptions = [
  { value: 'preserve', label: 'Keep line breaks' },
  { value: 'always', label: 'Wrap at line width' },
  { value: 'never', label: 'One line per paragraph' },
] as const

const formatter: ToolAction = {
  fields: [
    markdownField,
    { name: 'wrap', label: 'Prose wrapping', kind: 'select', initial: 'preserve', options: proseWrapOptions },
    { name: 'width', label: 'Line width', kind: 'number', initial: '80' },
  ],
  run: async ({ values }) => {
    const wrap = proseWrapOptions.find(option => option.value === values.wrap)?.value ?? 'preserve'
    const width = boundedInteger(values.width, 80, 20, 400)
    return { text: await formatMarkdown(values.input ?? '', { proseWrap: wrap, printWidth: width }), extension: 'md' }
  },
}

const markdownDiff: ToolAction = {
  fields: [
    { ...markdownField, label: 'Original Markdown' },
    { name: 'comparison', label: 'Changed Markdown', kind: 'textarea' },
    { name: 'normalize', label: 'Ignore formatting-only changes', kind: 'checkbox' },
  ],
  run: async ({ values }): Promise<ToolOutput> => {
    let before = values.input ?? ''
    let after = values.comparison ?? ''
    if (values.normalize === 'true') {
      [before, after] = (await Promise.all([formatMarkdown(before), formatMarkdown(after)])).map(text => text.replace(/\n$/u, ''))
    }
    const text = lineDiff(before, after)
    const added = text.split('\n').filter(line => line.startsWith('+ ')).length
    const removed = text.split('\n').filter(line => line.startsWith('- ')).length
    return { text, summary: added || removed ? `${added} added, ${removed} removed.` : 'No differences.', extension: 'diff' }
  },
}

export const markdownActions: Record<string, ToolAction> = {
  'markdown-editor': toHtml,
  'markdown-preview': toHtml,
  'markdown-to-html': toHtml,
  'html-to-markdown': fromHtml,
  'markdown-toc': toc,
  'markdown-link-extractor': linkExtractor,
  'markdown-formatter': formatter,
  'markdown-diff': markdownDiff,
}
