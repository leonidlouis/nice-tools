// Wave 4 layout calculators that fit the generic ActionWorkspace (fields in,
// copyable text out). Visual CSS tools live in design-wave-4.ts.

import { choices, type ToolAction, type ToolField } from './tool-action-types'
import { decimal, plainNumber } from './unit-tool-actions'

type Values = Record<string, string>
const numberField = (name: string, label: string, initial: string): ToolField => ({ name, label, kind: 'number', initial })

function calculation(fields: readonly ToolField[], calculate: (values: Values) => string): ToolAction {
  return { fields, run: ({ values }) => ({ text: calculate(values), extension: 'txt' }) }
}

const fixed = (value: number, places = 4) => plainNumber(Number(value.toFixed(places)))

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b]
  return a
}

/** Simplest integer ratio for two positive numbers (up to 3 decimals each). */
export function simplifyRatio(width: number, height: number): [number, number] {
  const scale = 1000
  const a = Math.round(width * scale)
  const b = Math.round(height * scale)
  if (a <= 0 || b <= 0) throw new Error('Width and height must be greater than zero.')
  const d = gcd(a, b)
  return [a / d, b / d]
}

const NAMED_RATIOS: readonly [string, number][] = [
  ['1:1 square', 1], ['5:4', 5 / 4], ['4:3 classic screen', 4 / 3], ['3:2 photo', 3 / 2], ['16:10', 16 / 10],
  ['golden ratio', (1 + Math.sqrt(5)) / 2], ['16:9 widescreen', 16 / 9], ['1.85:1 cinema', 1.85], ['2:1', 2],
  ['21:9 ultrawide', 21 / 9], ['2.39:1 anamorphic', 2.39], ['4:5 portrait', 4 / 5], ['2:3 portrait', 2 / 3],
  ['9:16 vertical video', 9 / 16],
]

export function nearestNamedRatio(value: number) {
  return NAMED_RATIOS.reduce((best, entry) => (Math.abs(Math.log(entry[1] / value)) < Math.abs(Math.log(best[1] / value)) ? entry : best))
}

// Px to rem ------------------------------------------------------------------

export function pxToRemTable(input: string, from: 'px' | 'rem', root: number) {
  const parts = input.split(/[\s,;]+/u).filter(Boolean)
  if (!parts.length) throw new Error('Enter at least one value.')
  if (parts.length > 200) throw new Error('Enter at most 200 values.')
  return parts.map(part => {
    const value = decimal(part.replace(/(px|rem)$/iu, ''), 'each value', -1e6, 1e6)
    const px = from === 'px' ? value : value * root
    return `${plainNumber(px)}px = ${fixed(px / root)}rem = ${fixed(px * 0.75, 3)}pt = ${fixed((px / root) * 100, 2)}%`
  })
}

const pxToRem = calculation([
  { name: 'values', label: 'Values (separate with spaces or commas)', kind: 'text', initial: '12 14 16 18 24 32 48' },
  choices('from', 'Input unit', ['px', 'rem']),
  numberField('root', 'Root font size (px)', '16'),
], values => {
  const root = decimal(values.root ?? '16', 'Root font size', 1, 200)
  const from = values.from === 'rem' ? 'rem' : 'px'
  return [...pxToRemTable(values.values ?? '', from, root), '', `Root font size ${plainNumber(root)}px · pt assumes 96 CSS px per inch · % is relative to the root size.`].join('\n')
})

// DPI ------------------------------------------------------------------------

const DPI_MODES = ['Print size from pixels', 'Pixels needed for a print', 'DPI from pixels and print size'] as const
const CM_PER_INCH = 2.54

export function dpiReport(mode: (typeof DPI_MODES)[number], v: { width: number; height: number; dpi: number; printWidth: number; printHeight: number; unit: 'in' | 'cm' }) {
  const toInches = (n: number) => (v.unit === 'cm' ? n / CM_PER_INCH : n)
  const both = (inches: number) => `${fixed(inches, 3)} in (${fixed(inches * CM_PER_INCH, 2)} cm)`
  const quality = (dpi: number) => dpi >= 300 ? 'photo-quality print (300 DPI or more)' : dpi >= 150 ? 'acceptable for posters viewed from a distance' : 'likely to look soft in print (under 150 DPI)'
  if (mode === 'Print size from pixels') {
    return [
      `Print size at ${plainNumber(v.dpi)} DPI: ${both(v.width / v.dpi)} × ${both(v.height / v.dpi)}`,
      `Megapixels: ${fixed((v.width * v.height) / 1e6, 2)}`,
      `Quality: ${quality(v.dpi)}`,
    ]
  }
  if (mode === 'Pixels needed for a print') {
    const w = Math.ceil(toInches(v.printWidth) * v.dpi)
    const h = Math.ceil(toInches(v.printHeight) * v.dpi)
    return [`Pixels needed: ${w} × ${h} px`, `Megapixels: ${fixed((w * h) / 1e6, 2)}`, `Quality: ${quality(v.dpi)}`]
  }
  const dpiW = v.width / toInches(v.printWidth)
  const dpiH = v.height / toInches(v.printHeight)
  const effective = Math.min(dpiW, dpiH)
  return [
    `Horizontal: ${fixed(dpiW, 1)} DPI`,
    `Vertical: ${fixed(dpiH, 1)} DPI`,
    `Effective: ${fixed(effective, 1)} DPI — ${quality(effective)}`,
    ...(Math.abs(dpiW - dpiH) / effective > 0.02 ? ['The print has a different aspect ratio than the image, so it will be cropped or stretched.'] : []),
  ]
}

const dpiCalculator = calculation([
  { name: 'mode', label: 'Calculate', kind: 'select', initial: DPI_MODES[0], options: DPI_MODES.map(value => ({ value, label: value })) },
  numberField('width', 'Image width (px)', '3000'),
  numberField('height', 'Image height (px)', '2000'),
  numberField('dpi', 'DPI / PPI', '300'),
  numberField('printWidth', 'Print width', '10'),
  numberField('printHeight', 'Print height', '6.667'),
  choices('unit', 'Print unit', ['in', 'cm']),
], values => {
  const mode = DPI_MODES.find(m => m === values.mode) ?? DPI_MODES[0]
  const v = {
    width: decimal(values.width ?? '3000', 'Image width', 1, 1e6),
    height: decimal(values.height ?? '2000', 'Image height', 1, 1e6),
    dpi: decimal(values.dpi ?? '300', 'DPI', 1, 10000),
    printWidth: decimal(values.printWidth ?? '10', 'Print width', 0.01, 10000),
    printHeight: decimal(values.printHeight ?? '6.667', 'Print height', 0.01, 10000),
    unit: values.unit === 'cm' ? 'cm' as const : 'in' as const,
  }
  return dpiReport(mode, v).join('\n')
})

// Viewport units -------------------------------------------------------------

const VIEWPORT_UNITS = ['px', 'vw', 'vh', 'vmin', 'vmax'] as const

export function viewportReport(value: number, unit: (typeof VIEWPORT_UNITS)[number], width: number, height: number, root: number) {
  const per = { px: 1, vw: width / 100, vh: height / 100, vmin: Math.min(width, height) / 100, vmax: Math.max(width, height) / 100 }
  const px = value * per[unit]
  return [
    `${fixed(px, 2)}px`,
    `${fixed(px / per.vw)}vw`,
    `${fixed(px / per.vh)}vh`,
    `${fixed(px / per.vmin)}vmin`,
    `${fixed(px / per.vmax)}vmax`,
    `${fixed(px / root)}rem`,
    '',
    `Viewport ${plainNumber(width)} × ${plainNumber(height)} px. Mobile browsers change vh as toolbars show and hide; svh/lvh/dvh use the smallest, largest or current height.`,
  ]
}

const viewportCalculator = calculation([
  numberField('value', 'Value', '50'),
  choices('unit', 'Unit', VIEWPORT_UNITS, 'vw'),
  numberField('width', 'Viewport width (px)', '1440'),
  numberField('height', 'Viewport height (px)', '900'),
  numberField('root', 'Root font size (px)', '16'),
], values => {
  const unit = VIEWPORT_UNITS.find(u => u === values.unit) ?? 'vw'
  return viewportReport(
    decimal(values.value ?? '50', 'Value', -1e6, 1e6), unit,
    decimal(values.width ?? '1440', 'Viewport width', 1, 100000),
    decimal(values.height ?? '900', 'Viewport height', 1, 100000),
    decimal(values.root ?? '16', 'Root font size', 1, 200),
  ).join('\n')
})

// Aspect ratio ---------------------------------------------------------------

export function aspectReport(width: number, height: number, target: { width?: number; height?: number }) {
  const [a, b] = simplifyRatio(width, height)
  const ratio = width / height
  const [name, named] = nearestNamedRatio(ratio)
  const lines = [
    `Ratio: ${a}:${b}`,
    `Decimal: ${fixed(ratio, 4)}`,
    `Closest common ratio: ${name}${Math.abs(named - ratio) / ratio < 0.005 ? ' (match)' : ''}`,
    '',
    `CSS: aspect-ratio: ${a} / ${b};`,
    `Legacy padding hack: padding-top: ${fixed((height / width) * 100, 4)}%;`,
  ]
  if (target.width !== undefined) lines.push('', `At ${plainNumber(target.width)} wide: ${plainNumber(target.width)} × ${fixed(target.width / ratio, 2)}`)
  if (target.height !== undefined) lines.push(`At ${plainNumber(target.height)} tall: ${fixed(target.height * ratio, 2)} × ${plainNumber(target.height)}`)
  return lines
}

const aspectRatio = calculation([
  numberField('width', 'Width', '1920'),
  numberField('height', 'Height', '1080'),
  numberField('newWidth', 'Resize to width (optional)', '1280'),
  numberField('newHeight', 'Resize to height (optional)', ''),
], values => {
  const width = decimal(values.width ?? '1920', 'Width', 0.001, 1e7)
  const height = decimal(values.height ?? '1080', 'Height', 0.001, 1e7)
  const optional = (text: string | undefined, label: string) => (text?.trim() ? decimal(text, label, 0.001, 1e7) : undefined)
  return aspectReport(width, height, { width: optional(values.newWidth, 'New width'), height: optional(values.newHeight, 'New height') }).join('\n')
})

// Golden ratio ---------------------------------------------------------------

export const PHI = (1 + Math.sqrt(5)) / 2

export function goldenReport(value: number) {
  const larger = value / PHI
  return [
    `φ = ${fixed(PHI, 6)}`,
    '',
    `Split ${plainNumber(value)} into ${fixed(larger, 3)} + ${fixed(value - larger, 3)}`,
    `${plainNumber(value)} × φ = ${fixed(value * PHI, 3)}`,
    `${plainNumber(value)} ÷ φ = ${fixed(larger, 3)}`,
    `Golden rectangle: ${plainNumber(value)} × ${fixed(larger, 3)} (landscape) or ${plainNumber(value)} × ${fixed(value * PHI, 3)} (portrait)`,
    `Two-column layout: main ${fixed((1 / PHI) * 100, 3)}% · sidebar ${fixed((1 - 1 / PHI) * 100, 3)}%`,
    '',
    'Scale (value × φⁿ):',
    ...[-2, -1, 0, 1, 2, 3].map(n => `  φ^${n}: ${fixed(value * PHI ** n, 3)}`),
  ]
}

const goldenRatio = calculation([numberField('value', 'Value (px or any unit)', '960')], values =>
  goldenReport(decimal(values.value ?? '960', 'Value', 0.0001, 1e9)).join('\n'))

export const designWave4Actions: Record<string, ToolAction> = {
  'px-to-rem': pxToRem,
  'dpi-calculator': dpiCalculator,
  'viewport-calculator': viewportCalculator,
  'aspect-ratio': aspectRatio,
  'golden-ratio': goldenRatio,
}
