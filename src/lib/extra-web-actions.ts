import chroma, { type Color } from 'chroma-js'
import { escapeUTF8 } from 'entities'
import { choices, type ToolAction, type ToolField } from './tool-action-types'
import { decimal, plainNumber } from './unit-tool-actions'

const field = (name: string, label: string, initial = '', kind: ToolField['kind'] = 'text'): ToolField =>
  ({ name, label, initial, kind })

function lines(value = '') {
  return value.split(/\r\n?|\n/u).map(line => line.trim()).filter(Boolean)
}

function httpUrl(value: string | undefined, label: string) {
  const input = value?.trim() ?? ''
  const error = `Enter an absolute HTTP or HTTPS URL for ${label}, without credentials.`
  if (!/^https?:\/\/[^/?#]/i.test(input) || !validUrlText(input)) throw new Error(error)
  let url: URL
  try {
    url = new URL(input)
  } catch {
    throw new Error(error)
  }
  if (url.username || url.password) throw new Error(error)
  return url
}

function validUrlText(value: string) {
  return !/[\\\s\p{Cc}\p{Cs}]|%(?![\da-f]{2})/iu.test(value)
}

function choose<T extends string>(value: string | undefined, options: readonly T[], label: string) {
  const selected = options.find(option => option === value)
  if (!selected) throw new Error(`Choose a supported ${label}.`)
  return selected
}

const GRAPH_TYPES = ['website', 'article'] as const

const openGraphTags: ToolAction = {
  fields: [
    field('title', 'Page title', 'Example Studio'),
    field('description', 'Description (optional)', 'Independent design and development.'),
    field('url', 'Canonical page URL', 'https://example.com/'),
    field('image', 'Social image URL', 'https://example.com/social.png'),
    field('imageAlt', 'Social image description (optional)', 'Example Studio wordmark'),
    choices('type', 'Open Graph type', GRAPH_TYPES),
  ],
  run: ({ values }) => {
    const title = values.title?.trim()
    if (!title) throw new Error('Enter a page title.')
    const url = httpUrl(values.url, 'the page URL').href
    if (url.includes('#')) throw new Error('The canonical page URL must omit the fragment.')
    const image = httpUrl(values.image, 'the image URL').href
    const type = choose(values.type, GRAPH_TYPES, 'Open Graph type')
    const description = values.description?.trim()
    const imageAlt = values.imageAlt?.trim()
    const meta = (attribute: 'name' | 'property', key: string, content: string) =>
      `<meta ${attribute}="${key}" content="${escapeUTF8(content)}">`
    return {
      text: [
        `<title>${escapeUTF8(title)}</title>`,
        ...(description ? [meta('name', 'description', description)] : []),
        `<link rel="canonical" href="${escapeUTF8(url)}">`,
        meta('property', 'og:type', type),
        meta('property', 'og:title', title),
        ...(description ? [meta('property', 'og:description', description)] : []),
        meta('property', 'og:url', url),
        meta('property', 'og:image', image),
        ...(imageAlt ? [meta('property', 'og:image:alt', imageAlt)] : []),
        meta('name', 'twitter:card', 'summary_large_image'),
        meta('name', 'twitter:title', title),
        ...(description ? [meta('name', 'twitter:description', description)] : []),
        meta('name', 'twitter:image', image),
        ...(imageAlt ? [meta('name', 'twitter:image:alt', imageAlt)] : []),
      ].join('\n'),
      extension: 'html',
    }
  },
}

const breadcrumbs: ToolAction = {
  fields: [field('entries', 'Breadcrumb trail (one label | URL per line)', 'Home | https://example.com/\nArticles | https://example.com/articles', 'textarea')],
  run: ({ values }) => {
    const entries = lines(values.entries)
    if (entries.length < 2) throw new Error('Enter at least two breadcrumbs in navigation order.')
    const itemListElement = entries.map((entry, index) => {
      const separator = entry.lastIndexOf('|')
      const label = entry.slice(0, separator).trim()
      if (separator < 0 || !label || /[\p{Cc}\p{Cs}]/u.test(label)) {
        throw new Error(`Breadcrumb ${index + 1} needs a label and URL separated by |.`)
      }
      return {
        '@type': 'ListItem',
        position: index + 1,
        name: label,
        item: httpUrl(entry.slice(separator + 1), `breadcrumb ${index + 1}`).href,
      }
    })
    const document = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement }
    return {
      text: JSON.stringify(document, null, 2).replace(/</gu, '\\u003c'),
      summary: `${entries.length} ordered breadcrumbs`,
      extension: 'json',
    }
  },
}

const robots: ToolAction = {
  fields: [
    field('agents', 'User agents (comma-separated, or *)', '*'),
    field('allow', 'Allowed paths (one per line, optional)', '', 'textarea'),
    field('disallow', 'Disallowed paths (one per line, optional)', '/private/', 'textarea'),
    field('sitemap', 'Sitemap URL (optional)', 'https://example.com/sitemap.xml'),
  ],
  run: ({ values }) => {
    const agents = (values.agents ?? '').split(',').map(agent => agent.trim())
    if (agents.some(agent => !/^(?:\*|[a-z_-]+)$/i.test(agent))) {
      throw new Error('Enter user agent names using letters, hyphens or underscores, or enter *.')
    }
    const rules = (directive: 'Allow' | 'Disallow', value: string | undefined) => lines(value).map(path => {
      if (!path.startsWith('/') || !validUrlText(path) || path.includes('#')) {
        throw new Error(`Each ${directive} path must start with / and use percent encoding for spaces or #.`)
      }
      return `${directive}: ${path}`
    })
    const directives = [...rules('Allow', values.allow), ...rules('Disallow', values.disallow)]
    const output = [
      ...new Set(agents.map(agent => `User-agent: ${agent}`)),
      ...(directives.length ? directives : ['Disallow:']),
    ]
    if (values.sitemap?.trim()) {
      const sitemap = httpUrl(values.sitemap, 'the sitemap')
      if (sitemap.href.includes('#')) throw new Error('The sitemap URL must omit the fragment.')
      output.push('', `Sitemap: ${sitemap.href}`)
    }
    return { text: output.join('\n') + '\n', extension: 'txt' }
  },
}

function sitemapDate(value: string, row: number) {
  const date = new Date(value)
  if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/u.test(value)
    || !Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error(`URL ${row} needs a real lastmod date in YYYY-MM-DD format.`)
  }
  return value
}

const sitemap: ToolAction = {
  fields: [field('entries', 'Absolute URLs (one per line, optional | YYYY-MM-DD)', 'https://example.com/\nhttps://example.com/articles | 2025-01-15', 'textarea')],
  run: ({ values }) => {
    const entries = lines(values.entries)
    if (!entries.length || entries.length > 50_000) throw new Error('Enter 1 to 50,000 sitemap URLs.')
    const urls = new Set<string>()
    let origin: string | undefined
    const documents = entries.map((entry, index) => {
      const [address, lastmod, extra] = entry.split('|')
      const row = index + 1
      const url = httpUrl(address, `sitemap entry ${row}`)
      if (url.href.includes('#')) throw new Error(`Remove the fragment from URL ${row}.`)
      if (url.href.length >= 2048) throw new Error(`URL ${row} must be shorter than 2,048 characters.`)
      origin ??= url.origin
      if (url.origin !== origin) throw new Error(`URL ${row} must have the same origin as the first URL.`)
      if (urls.has(url.href)) throw new Error(`Remove the duplicate URL at entry ${row}.`)
      urls.add(url.href)
      if (extra !== undefined) throw new Error(`Use only one | before the lastmod date for URL ${row}.`)
      return [
        '  <url>',
        `    <loc>${escapeUTF8(url.href)}</loc>`,
        ...(lastmod === undefined ? [] : [`    <lastmod>${sitemapDate(lastmod.trim(), row)}</lastmod>`]),
        '  </url>',
      ].join('\n')
    })
    const text = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...documents,
      '</urlset>\n',
    ].join('\n')
    if (text.length > 52_428_800) throw new Error('The sitemap must fit within the 50 MB uncompressed limit.')
    return { text, extension: 'xml', summary: `${urls.size} ${urls.size === 1 ? 'URL' : 'URLs'}` }
  },
}

const CSS_LENGTH = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(px|em|rem|ex|ch|lh|rlh|vw|vh|vmin|vmax|dvw|dvh|svw|svh|lvw|lvh|vi|vb|cm|mm|q|in|pt|pc|%)?$/i

function isLength(value: string, { percent = false, negative = false } = {}) {
  const match = CSS_LENGTH.exec(value)
  if (!match) return false
  const amount = Number(match[1])
  const unit = match[2]
  return Number.isFinite(amount) && (negative || amount >= 0) && (unit ? percent || unit !== '%' : amount === 0)
}

function sizesAttribute(input: string | undefined) {
  const sizes = input?.trim() || '100vw'
  const entries = sizes.split(',').map(entry => entry.trim())
  const fallback = entries.pop()
  const validCondition = (entry: string) => {
    const media = /^\((?:min|max)-width:\s*([^\s)]+)\)\s+(\S+)$/iu.exec(entry)
    return media && isLength(media[1]) && isLength(media[2])
  }
  if (!fallback || !isLength(fallback) || !entries.every(validCondition)) {
    throw new Error('Enter sizes as optional (min-width: length) or (max-width: length) entries, followed by a fallback length such as 100vw.')
  }
  return entries.concat(fallback).join(', ')
}

function imageUrl(value: string, row: number) {
  const errorLabel = `candidate ${row}`
  if (!validUrlText(value) || /(^,|,$|^\/\/)/u.test(value)) {
    throw new Error(`Enter a valid image URL for ${errorLabel}.`)
  }
  if (/^[^/?#]*:/u.test(value)) return httpUrl(value, errorLabel).href
  return value
}

const srcset: ToolAction = {
  fields: [
    field('candidates', 'Image candidates (one URL and width per line)', '/hero-640.jpg 640\n/hero-1280.jpg 1280', 'textarea'),
    field('sizes', 'Sizes (min/max-width breakpoints and a final length)', '(max-width: 640px) 100vw, 640px'),
    field('alt', 'Alternative text (empty for decorative images)', 'An example hero image'),
  ],
  run: ({ values }) => {
    const entries = lines(values.candidates)
    if (!entries.length) throw new Error('Enter at least one image URL with its width.')
    const widths = new Set<number>()
    const candidates = entries.map((entry, index) => {
      const candidate = /^(\S+)\s+(\d+)w?$/u.exec(entry)
      const width = Number(candidate?.[2])
      if (!candidate || !Number.isSafeInteger(width) || width <= 0) {
        throw new Error(`Candidate ${index + 1} needs an image URL and a positive whole-number width.`)
      }
      if (widths.has(width)) throw new Error(`Each image needs a different width. The width ${width} is repeated.`)
      widths.add(width)
      return { url: imageUrl(candidate[1], index + 1), width }
    }).sort((a, b) => a.width - b.width)
    const sourceSet = candidates.map(({ url, width }) => `${url} ${width}w`).join(', ')
    const sizes = sizesAttribute(values.sizes)
    return {
      text: `<img src="${escapeUTF8(candidates[0].url)}" srcset="${escapeUTF8(sourceSet)}" sizes="${escapeUTF8(sizes)}" alt="${escapeUTF8(values.alt ?? '')}">`,
      extension: 'html',
    }
  },
}

function uriComponent(value: string) {
  return encodeURIComponent(value).replace(/[!'()*]/gu, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
}

function recipient(value: string, index: number) {
  const address = value.trim()
  const [local, domain, extra] = address.split('@')
  const validAtom = /^[a-z0-9!#$%&'*+\/=?^_`{|}~-]+$/i
  const validDomainLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i
  if (extra !== undefined || !domain || address.length > 254 || local.length > 64
    || !local.split('.').every(atom => validAtom.test(atom)) || !domain.split('.').every(label => validDomainLabel.test(label))) {
    throw new Error(`Recipient ${index + 1} needs a plain email address such as name@example.com.`)
  }
  return `${uriComponent(local)}@${domain}`
}

const mailto: ToolAction = {
  fields: [
    field('recipients', 'Recipients (one address per line or comma-separated)', 'hello@example.com', 'textarea'),
    field('subject', 'Subject (optional)', 'Project inquiry'),
    field('body', 'Message body (optional)', 'Hello,\n\nI would like to learn more.', 'textarea'),
  ],
  run: ({ values }) => {
    const to = (values.recipients ?? '').trim().split(/,|\r\n?|\n/u).map(recipient).join(',')
    const subject = values.subject ?? ''
    const body = values.body ?? ''
    if (/[\p{Cc}\p{Cs}]/u.test(subject)) throw new Error('Enter a single-line subject.')
    if (/[\p{Cc}\p{Cs}]/u.test(body.replace(/[\t\r\n]/gu, ''))) throw new Error('Enter valid text for the message body.')
    const fields = []
    if (subject) fields.push(`subject=${uriComponent(subject)}`)
    if (body) fields.push(`body=${uriComponent(body.replace(/\r\n?|\n/gu, '\r\n'))}`)
    return { text: `mailto:${to}${fields.length ? '?' + fields.join('&') : ''}`, extension: 'txt' }
  },
}

const SVG_FITS = ['meet', 'slice', 'none'] as const
const OBJECT_FITS = ['contain', 'cover'] as const
const SOURCE_DIMENSIONS = [
  field('sourceWidth', 'Source width', '1920', 'number'),
  field('sourceHeight', 'Source height', '1080', 'number'),
]

function dimension(value: string | undefined, label: string) {
  return decimal(value, label, 0.000001, 1e9)
}

function reportNumber(value: number) {
  return plainNumber(Number(value.toFixed(6)))
}

const svgViewbox: ToolAction = {
  fields: [
    field('minX', 'ViewBox min X', '0', 'number'),
    field('minY', 'ViewBox min Y', '0', 'number'),
    ...SOURCE_DIMENSIONS,
    field('displayWidth', 'Display width (px)', '640', 'number'),
    field('displayHeight', 'Display height (px)', '480', 'number'),
    choices('fit', 'Aspect ratio scaling', SVG_FITS),
  ],
  run: ({ values }) => {
    const minX = decimal(values.minX, 'min X', -1e9, 1e9)
    const minY = decimal(values.minY, 'min Y', -1e9, 1e9)
    const sourceWidth = dimension(values.sourceWidth, 'source width')
    const sourceHeight = dimension(values.sourceHeight, 'source height')
    const displayWidth = dimension(values.displayWidth, 'display width')
    const displayHeight = dimension(values.displayHeight, 'display height')
    const fit = choose(values.fit, SVG_FITS, 'aspect ratio scaling mode')
    const widthRatio = displayWidth / sourceWidth
    const heightRatio = displayHeight / sourceHeight
    const uniformScale = fit === 'slice' ? Math.max(widthRatio, heightRatio) : Math.min(widthRatio, heightRatio)
    const scaleX = fit === 'none' ? widthRatio : uniformScale
    const scaleY = fit === 'none' ? heightRatio : uniformScale
    const x = (displayWidth - sourceWidth * scaleX) / 2 - minX * scaleX
    const y = (displayHeight - sourceHeight * scaleY) / 2 - minY * scaleY
    const viewBox = [minX, minY, sourceWidth, sourceHeight].map(plainNumber).join(' ')
    const preserve = fit === 'none' ? 'none' : `xMidYMid ${fit}`
    return {
      text: `<svg xmlns="http://www.w3.org/2000/svg" width="${plainNumber(displayWidth)}" height="${plainNumber(displayHeight)}" viewBox="${viewBox}" preserveAspectRatio="${preserve}">\n</svg>`,
      summary: `Scale ${plainNumber(scaleX)}× horizontally and ${plainNumber(scaleY)}× vertically. SVG coordinate (0, 0) maps to (${reportNumber(x)}, ${reportNumber(y)}) px.`,
      extension: 'svg',
    }
  },
}

function color(input: string | undefined, label: string) {
  const value = input?.trim() ?? ''
  if (!chroma.valid(value)) throw new Error(`Enter a valid ${label}, such as #0d9488 or rgb(13 148 136).`)
  const parsed = chroma(value)
  if (!parsed.rgba(false).every(Number.isFinite)) throw new Error(`Enter a valid ${label}.`)
  return parsed
}

function opaqueColor(input: string | undefined, label: string) {
  const parsed = color(input, label)
  if (parsed.alpha() !== 1) throw new Error(`The ${label} must be opaque.`)
  return parsed
}

function colorResult(result: Color) {
  return { text: `HEX: ${result.hex()}\nRGB: ${result.css('rgb')}`, extension: 'txt' }
}

const composite: ToolAction = {
  fields: [
    field('foreground', 'Foreground color (alpha allowed)', 'rgb(255 0 0 / 50%)'),
    field('background', 'Opaque background color', '#ffffff'),
  ],
  run: ({ values }) => {
    const foreground = color(values.foreground, 'foreground color')
    const background = opaqueColor(values.background, 'background color')
    const alpha = foreground.alpha()
    const backdrop = background.rgb(false)
    const [r, g, b] = foreground.rgb(false).map((channel, index) => channel * alpha + backdrop[index] * (1 - alpha))
    return colorResult(chroma.rgb(r, g, b))
  },
}

const COLOR_SPACES = ['sRGB', 'Linear sRGB', 'OKLab'] as const

function toLinear(channel: number) {
  const value = channel / 255
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

function fromLinear(value: number) {
  return 255 * (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055)
}

function colorCoordinates(value: Color, space: (typeof COLOR_SPACES)[number]) {
  if (space === 'OKLab') return value.oklab()
  if (space === 'Linear sRGB') return value.rgb(false).map(toLinear)
  return value.rgb(false)
}

const mix: ToolAction = {
  fields: [
    field('first', 'First color', '#2f5eff'),
    field('second', 'Second color', '#f68542'),
    field('weight', 'Second color weight (%)', '50', 'number'),
    choices('space', 'Color space', COLOR_SPACES, 'OKLab'),
  ],
  run: ({ values }) => {
    const first = color(values.first, 'first color')
    const second = color(values.second, 'second color')
    const weight = decimal(values.weight, 'second color weight', 0, 100) / 100
    const space = choose(values.space, COLOR_SPACES, 'color space')
    const firstAlpha = first.alpha() * (1 - weight)
    const secondAlpha = second.alpha() * weight
    const alpha = firstAlpha + secondAlpha
    if (alpha === 0) return colorResult(chroma('transparent'))
    const firstComponents = colorCoordinates(first, space)
    const secondComponents = colorCoordinates(second, space)
    const [c1, c2, c3] = firstComponents.map((channel, index) =>
      (channel * firstAlpha + secondComponents[index] * secondAlpha) / alpha)
    if (space === 'OKLab') return colorResult(chroma.oklab(c1, c2, c3).alpha(alpha))
    const rgb = space === 'Linear sRGB' ? chroma.rgb(fromLinear(c1), fromLinear(c2), fromLinear(c3)) : chroma.rgb(c1, c2, c3)
    return colorResult(rgb.alpha(alpha))
  },
}

const focusRing: ToolAction = {
  fields: [
    field('color', 'Ring color', '#1d4ed8'),
    field('background', 'Adjacent background color', '#ffffff'),
    field('width', 'Outline width (px, at least 2)', '2', 'number'),
    field('offset', 'Outline offset (px)', '3', 'number'),
  ],
  run: ({ values }) => {
    const ring = opaqueColor(values.color, 'ring color')
    const background = opaqueColor(values.background, 'background color')
    const width = decimal(values.width, 'outline width', 2, 1e6)
    const offset = decimal(values.offset, 'outline offset', 0, 1e6)
    const contrast = chroma.contrast(chroma(ring.hex()), background)
    return {
      text: [
        ':focus-visible {',
        `  outline: ${plainNumber(width)}px solid ${ring.hex()};`,
        `  outline-offset: ${plainNumber(offset)}px;`,
        '}',
        '',
        '@media (forced-colors: active) {',
        '  :focus-visible {',
        '    outline-color: Highlight;',
        '  }',
        '}',
      ].join('\n'),
      summary: `${contrast.toFixed(2)}:1 contrast against the supplied background${contrast < 3 ? ' (below 3:1).' : '.'}`,
      extension: 'css',
    }
  },
}

const LOGICAL_PROPERTIES = ['margin', 'padding', 'inset'] as const
const LOGICAL_SIDES = [
  ['blockStart', 'block-start', 'Block start', '1rem'],
  ['blockEnd', 'block-end', 'Block end', '1rem'],
  ['inlineStart', 'inline-start', 'Inline start', '2rem'],
  ['inlineEnd', 'inline-end', 'Inline end', '2rem'],
] as const

const logicalProperties: ToolAction = {
  fields: [
    choices('property', 'Property', LOGICAL_PROPERTIES),
    ...LOGICAL_SIDES.map(([name, , label, initial]) => field(name, label, initial)),
  ],
  run: ({ values }) => {
    const property = choose(values.property, LOGICAL_PROPERTIES, 'property')
    const declarations = LOGICAL_SIDES.flatMap(([name, suffix, label]) => {
      const value = values[name]?.trim()
      if (!value) return []
      const allowsAuto = property !== 'padding'
      if (!isLength(value, { percent: true, negative: allowsAuto }) && !(allowsAuto && /^auto$/iu.test(value))) {
        throw new Error(`${label} needs a ${allowsAuto ? 'length, percentage, or auto' : 'non-negative length or percentage'} for ${property}.`)
      }
      return `${property}-${suffix}: ${value};`
    })
    if (!declarations.length) throw new Error('Enter at least one logical side value.')
    return { text: declarations.join('\n'), extension: 'css' }
  },
}

const objectFit: ToolAction = {
  fields: [
    ...SOURCE_DIMENSIONS,
    field('boxWidth', 'Box width (px)', '640', 'number'),
    field('boxHeight', 'Box height (px)', '480', 'number'),
    choices('fit', 'Object fit', OBJECT_FITS, 'cover'),
    field('alignX', 'Horizontal alignment (% from left)', '50', 'number'),
    field('alignY', 'Vertical alignment (% from top)', '50', 'number'),
  ],
  run: ({ values }) => {
    const sourceWidth = dimension(values.sourceWidth, 'source width')
    const sourceHeight = dimension(values.sourceHeight, 'source height')
    const boxWidth = dimension(values.boxWidth, 'box width')
    const boxHeight = dimension(values.boxHeight, 'box height')
    const fit = choose(values.fit, OBJECT_FITS, 'object fit')
    const alignX = decimal(values.alignX, 'horizontal alignment', 0, 100)
    const alignY = decimal(values.alignY, 'vertical alignment', 0, 100)
    const widthRatio = boxWidth / sourceWidth
    const heightRatio = boxHeight / sourceHeight
    const scale = fit === 'cover' ? Math.max(widthRatio, heightRatio) : Math.min(widthRatio, heightRatio)
    const width = scale === widthRatio ? boxWidth : sourceWidth * scale
    const height = scale === heightRatio ? boxHeight : sourceHeight * scale
    const x = (boxWidth - width) * (alignX / 100)
    const y = (boxHeight - height) * (alignY / 100)
    const cropX = Math.max(0, -x) / scale
    const cropY = Math.max(0, -y) / scale
    const visibleWidth = Math.min(sourceWidth, boxWidth / scale)
    const visibleHeight = Math.min(sourceHeight, boxHeight / scale)
    const size = (w: number, h: number) => `${reportNumber(w)} × ${reportNumber(h)} px`
    const point = (x: number, y: number) => `(${reportNumber(x)}, ${reportNumber(y)})`
    return {
      text: [
        `Rendered size: ${size(width, height)}`,
        `Position in box: ${point(x, y)} px`,
        `Visible source rectangle: ${size(visibleWidth, visibleHeight)} at ${point(cropX, cropY)}`,
        '',
        `object-fit: ${fit};`,
        `object-position: ${plainNumber(alignX)}% ${plainNumber(alignY)}%;`,
      ].join('\n'),
      extension: 'txt',
    }
  },
}

export const extraWebActions = {
  'open-graph-tags': openGraphTags,
  'json-ld-breadcrumbs': breadcrumbs,
  'robots-txt-generator': robots,
  'sitemap-builder': sitemap,
  'srcset-builder': srcset,
  'email-mailto-builder': mailto,
  'svg-viewbox-calculator': svgViewbox,
  'color-composite': composite,
  'color-mix': mix,
  'css-focus-ring': focusRing,
  'css-logical-properties': logicalProperties,
  'object-fit-calculator': objectFit,
} satisfies Record<string, ToolAction>
