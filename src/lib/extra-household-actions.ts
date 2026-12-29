import { type ToolAction, type ToolField } from './tool-action-types'
import { decimal, plainNumber } from './unit-tool-actions'

const field = (name: string, label: string, initial: string): ToolField => ({ name, label, initial, kind: 'number' })
const lines = (label: string, initial: string): ToolField => ({ name: 'items', label, initial, kind: 'textarea' })
const text = (...result: string[]) => ({ text: result.join('\n') })
const value = plainNumber
/** A measurement with metric and US units, each with its own starting value. */
const roomField = (name: string, label: string, metric: [string, string], us: [string, string]): ToolField => ({
  ...field(name, label, metric[1]), unit: metric[0],
  variants: { by: 'units', options: { metric: { unit: metric[0], initial: metric[1] }, us: { unit: us[0], initial: us[1] } } },
})

function positive(raw: string | undefined, label: string) {
  return decimal(raw, label, 0.000001, 1_000_000)
}

function whole(raw: string | undefined, label: string, max = 1_000_000) {
  const n = decimal(raw, label, 1, max)
  if (!Number.isInteger(n)) throw new Error(`Enter a whole number for ${label}.`)
  return n
}

function count(raw: string | undefined, label: string) {
  const n = decimal(raw?.trim() || '0', label, 0, 1000)
  if (!Number.isInteger(n)) throw new Error(`Enter a whole number for ${label}.`)
  return n
}

function rows(input: string | undefined) {
  if (!input?.trim()) throw new Error('Enter at least one line.')
  if (input.length > 20_000) throw new Error('Enter up to 20,000 characters.')
  return input.trim().split(/\r?\n/u)
}

const fractions: Record<string, string> = {
  '¼': '1/4', '½': '1/2', '¾': '3/4', '⅓': '1/3', '⅔': '2/3', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8',
}

function scaleIngredient(line: string, ratio: number) {
  if (!line.trim()) return line
  const normalized = line.trim().replace(/[¼½¾⅓⅔⅛⅜⅝⅞]/gu, char => ' ' + fractions[char]).trimStart()
  const match = /^(?:(\d+)\s+)?(\d+)\/(\d+)(\s.*)?$|^(\d+(?:\.\d+)?|\.\d+)(\s.*)?$/u.exec(normalized)
  if (!match) throw new Error('Begin each ingredient with one quantity, such as “1 1/2 cups flour”.')
  const [, wholePart, numerator, denominator, fractionRest, amount, decimalRest] = match
  if (denominator === '0' || Number(denominator) === 0) throw new Error('An ingredient fraction cannot have a zero denominator.')
  const quantity = amount === undefined ? Number(wholePart ?? 0) + Number(numerator) / Number(denominator) : Number(amount)
  const scaled = quantity * ratio
  if (!Number.isFinite(scaled) || scaled > 1_000_000_000) throw new Error('Enter a smaller ingredient quantity.')
  return `${value(scaled)}${fractionRest ?? decimalRest ?? ''}`
}

// Close-to-integer input ratios commonly acquire one rounding digit during conversion.
function ceilCount(n: number) {
  const count = Math.ceil(n - Math.abs(n) * Number.EPSILON * 4)
  if (!Number.isSafeInteger(count)) throw new Error('The quantity is outside the supported range.')
  return count
}

export const extraHouseholdActions = {
  'recipe-scaler': {
    fields: [field('from', 'Original servings', '4'), field('to', 'Target servings', '6'),
      lines('Ingredients with quantities, one per line', '1 1/2 cups flour\n2 eggs\n¼ tsp salt')],
    run: ({ values }) => {
      const ratio = positive(values.to, 'target servings') / positive(values.from, 'original servings')
      return { text: rows(values.items).map(line => scaleIngredient(line, ratio)).join('\n'), summary: `Scale by ${value(ratio)}×.` }
    },
  },
  'paint-coverage': {
    fields: [
      { name: 'units', label: 'Units', kind: 'select', initial: 'metric', options: [{ value: 'metric', label: 'Metric' }, { value: 'us', label: 'US' }] },
      roomField('length', 'Room length', ['m', '5'], ['ft', '16']),
      roomField('width', 'Room width', ['m', '4'], ['ft', '13']),
      roomField('height', 'Wall height', ['m', '2.5'], ['ft', '8']),
      field('coats', 'Coats', '2'), field('doors', 'Doors', '1'), field('windows', 'Windows', '2'),
      { name: 'ceiling', label: 'Paint the ceiling too', kind: 'checkbox' },
      { ...roomField('coverage', 'Paint covers', ['m²/L', '10'], ['ft²/gal', '350']), advanced: true },
      { ...roomField('can', 'Can size', ['L', '5'], ['gal', '1']), advanced: true },
      { ...field('waste', 'Spare paint', '10'), unit: '%', advanced: true },
      { ...roomField('skip', 'Other area to leave out', ['m²', '0'], ['ft²', '0']), advanced: true },
    ],
    run: ({ values }) => {
      const us = values.units === 'us'
      const [areaUnit, volumeUnit, door, window] = us ? ['ft²', 'gal', 21, 15] as const : ['m²', 'L', 2, 1.5] as const
      const length = positive(values.length, 'room length')
      const width = positive(values.width, 'room width')
      const walls = 2 * (length + width) * positive(values.height, 'wall height')
      const openings = count(values.doors, 'doors') * door + count(values.windows, 'windows') * window
        + decimal(values.skip, 'area to leave out', 0, 1_000_000)
      if (openings > walls) throw new Error('The doors, windows and other areas are larger than the walls.')
      const area = walls - openings + (values.ceiling === 'true' ? length * width : 0)
      const coats = whole(values.coats, 'coats', 20)
      const extra = decimal(values.waste, 'spare paint', 0, 100)
      const needed = area * coats / positive(values.coverage, 'what the paint covers') * (1 + extra / 100)
      const can = positive(values.can, 'can size')
      const cans = ceilCount(needed / can)
      return text(`Buy: ${cans} × ${value(can)} ${volumeUnit} ${cans === 1 ? 'can' : 'cans'}`,
        `Paint needed: ${value(Number(needed.toFixed(2)))} ${volumeUnit}`,
        `Area to paint: ${value(Number(area.toFixed(2)))} ${areaUnit}`,
        `Left out for doors and windows: ${value(openings)} ${areaUnit}`,
        `Allows ${door} ${areaUnit} for each door and ${window} ${areaUnit} for each window. Check the coverage printed on your can.`)
    },
  },
  'wallpaper-rolls': {
    fields: [lines('Wall widths in m, one per line', '3\n4\n3\n4'), field('height', 'Wall height (m)', '2.5'),
      field('width', 'Roll width (cm)', '53'), field('length', 'Roll length (m)', '10'),
      field('repeat', 'Straight pattern repeat (cm)', '26'), field('trim', 'Combined top and bottom trim (cm)', '10')],
    run: ({ values }) => {
      const width = positive(values.width, 'roll width') / 100
      const length = positive(values.length, 'roll length')
      const repeat = decimal(values.repeat, 'pattern repeat', 0, 10_000) / 100
      const height = positive(values.height, 'wall height') + decimal(values.trim, 'trim allowance', 0, 10_000) / 100
      const cut = repeat ? ceilCount(height / repeat) * repeat : height
      const cutsPerRoll = Math.floor((length + 1e-10) / cut)
      if (cutsPerRoll < 1) throw new Error('The roll is too short for one full-height strip.')
      const widths = rows(values.items).filter(line => line.trim())
      const strips = widths.reduce((total, wall) => total + ceilCount(positive(wall, 'wall width') / width), 0)
      return text(`Rolls: ${ceilCount(strips / cutsPerRoll)}`, `Full-height strips: ${strips}`, `Cut length: ${value(cut)} m`,
        `Strips per roll: ${cutsPerRoll}`, 'Estimate uses straight pattern matching and full-width strips on each wall.')
    },
  },
  'tile-layout': {
    fields: [field('length', 'Surface length (m)', '3'), field('width', 'Surface width (m)', '2'),
      field('tileLength', 'Tile length (cm)', '60'), field('tileWidth', 'Tile width (cm)', '30'),
      field('gap', 'Grout gap (mm)', '3'), field('waste', 'Extra tiles (%)', '10'), field('box', 'Tiles per box', '8')],
    run: ({ values }) => {
      const length = positive(values.length, 'surface length')
      const width = positive(values.width, 'surface width')
      const tileLength = positive(values.tileLength, 'tile length') / 100
      const tileWidth = positive(values.tileWidth, 'tile width') / 100
      const gap = decimal(values.gap, 'grout gap', 0, 1000) / 1000
      const extra = decimal(values.waste, 'extra tiles', 0, 100)
      const perBox = whole(values.box, 'tiles per box')
      const along = ceilCount((length + gap) / (tileLength + gap))
      const across = ceilCount((width + gap) / (tileWidth + gap))
      const tiles = ceilCount(along * across * (1 + extra / 100))
      const boxes = ceilCount(tiles / perBox)
      if (!Number.isSafeInteger(boxes * perBox)) throw new Error('Use a smaller surface or larger tiles.')
      return text(`Grid: ${along} along the length × ${across} across`, `Tiles including extra: ${tiles}`, `Purchase: ${boxes} boxes (${boxes * perBox} tiles)`,
        'Estimate uses a straight grid with cut tiles counted as whole tiles.')
    },
  },
  'soil-volume': {
    fields: [field('length', 'Inside length (cm)', '120'), field('width', 'Inside width (cm)', '60'),
      field('depth', 'Fill depth (cm)', '30'), field('count', 'Beds or planters', '2'), field('bag', 'Volume per bag (L)', '40')],
    run: ({ values }) => {
      const each = positive(values.length, 'length') * positive(values.width, 'width') * positive(values.depth, 'fill depth') / 1000
      const total = each * whole(values.count, 'planters', 10_000)
      const bag = positive(values.bag, 'bag volume')
      const bags = ceilCount(total / bag)
      return text(`Soil per planter: ${value(each)} L`, `Total soil: ${value(total)} L`, `Purchase: ${bags} × ${value(bag)} L bags`)
    },
  },
  'moving-box-volume': {
    fields: [lines('Count, length, width, height (cm), one box size per line', '4, 60, 40, 40\n2, 45, 35, 30'),
      field('capacity', 'Available space (m³; 0 to omit)', '2')],
    run: ({ values }) => {
      let boxes = 0
      let volume = 0
      for (const [index, row] of rows(values.items).entries()) {
        if (!row.trim()) continue
        const parts = row.split(',')
        if (parts.length !== 4) throw new Error(`Line ${index + 1}: enter count, length, width, and height.`)
        const [count, length, width, height] = parts
        const units = whole(count, 'box count')
        boxes += units
        volume += units * positive(length, 'box length') * positive(width, 'box width') * positive(height, 'box height') / 1_000_000
      }
      const capacity = decimal(values.capacity, 'available space', 0, 1_000_000)
      const compared = capacity > 0 ? [`Share of available volume: ${value(volume / capacity * 100)}%`] : []
      return text(`Boxes: ${boxes}`, `Combined volume: ${value(volume)} m³ (${value(volume * 1000)} L)`,
        ...compared, 'Volume comparison assumes perfect packing.')
    },
  },
} satisfies Record<string, ToolAction>
