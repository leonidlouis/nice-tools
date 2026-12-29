import { boundedInteger, choices, type ToolAction, type ToolField, type ToolOutput } from './tool-action-types'
import { decimal, exactDecimal, plainNumber } from './unit-tool-actions'

type Values = Record<string, string>
const numberField = (name: string, label: string, initial: string): ToolField => ({ name, label, kind: 'number', initial })
const textField = (name: string, label: string, initial: string): ToolField => ({ name, label, kind: 'text', initial })

function calculation(fields: readonly ToolField[], calculate: (values: Values) => string): ToolAction {
  return { fields, run: ({ values }): ToolOutput => ({ text: calculate(values), extension: 'txt' }) }
}

const baseline = [numberField('first', 'Original value', '100'), numberField('second', 'New value', '125')]

function percentChange(a: number, b: number) {
  if (a === 0) throw new Error('Percentage change requires a nonzero original value.')
  return (b - a) / Math.abs(a) * 100
}

function greatestDivisor(a: number, b: number): number {
  while (b !== 0) {
    const remainder = a % b
    a = b
    b = remainder
  }
  return a
}

const optionalNumber = (name: string, label: string, placeholder?: string): ToolField => ({ name, label, kind: 'number', placeholder })
const grouped = (value: number, digits = 2) => value.toLocaleString('en-US', { maximumFractionDigits: digits })

/** Whole-number terms with no common factor. */
function simplify(terms: readonly number[]) {
  const scaled = terms.map(term => Math.round(term * 1e6))
  const divisor = scaled.reduce(greatestDivisor)
  return scaled.map(term => term / divisor)
}

function ratio(values: Values) {
  const names = ['First number', 'Second number', 'Third number']
  const terms = [values.a, values.b, ...(values.c?.trim() ? [values.c] : [])]
    .map((term, index) => decimal(term, names[index], -Infinity, 1e8))
  if (terms.some(term => term < 0.000001)) throw new Error('Each number must be more than 0.')
  const total = terms.reduce((sum, term) => sum + term, 0)
  const join = (parts: readonly number[], digits: number) => parts.map(part => grouped(part, digits)).join(' : ')
  const lines = [
    `Simplified: ${simplify(terms).join(' : ')}`,
    `As 1 to n: ${join(terms.map(term => term / terms[0]), 6)}`,
    `Percentages: ${terms.map(term => `${grouped(term / total * 100)}%`).join(' : ')}`,
  ]
  if (terms.length === 2) lines.push(`Decimal: ${plainNumber(Number((terms[0] / terms[1]).toFixed(6)))}`)
  if (values.scale?.trim()) {
    const first = decimal(values.scale, 'New first number', 0, 1e8)
    lines.push(`Scaled: ${join(terms.map(term => term * first / terms[0]), 6)}`)
  }
  if (values.split?.trim()) {
    const amount = decimal(values.split, 'Amount to share', 0, 1e12)
    lines.push(`${grouped(amount)} shared: ${terms.map(term => grouped(amount * term / total)).join(' + ')}`)
  }
  return lines.join('\n')
}

type Exact = ReturnType<typeof exactDecimal>
const multiply = (one: Exact, two: Exact): Exact => ({ top: one.top * two.top, bottom: one.bottom * two.bottom })

/** Divides exactly and reduces, keeping any minus sign on top. */
function divide(one: Exact, two: Exact): Exact {
  const zero = BigInt(0)
  const top = one.top * two.bottom
  const bottom = one.bottom * two.top
  let [divisor, rest] = [top, bottom]
  while (rest !== zero) [divisor, rest] = [rest, divisor % rest]
  if ((divisor < zero) !== (bottom < zero)) divisor = -divisor
  return { top: top / divisor, bottom: bottom / divisor }
}

const proportionNames = { a: 'First top number', b: 'First bottom number', c: 'Second top number', d: 'Second bottom number' }
type Box = keyof typeof proportionNames

/** Solves a/b = c/d for whichever box is empty, or compares the two sides when all four are filled. */
function proportion(values: Values) {
  const boxes: readonly Box[] = ['a', 'b', 'c', 'd']
  const empty = boxes.filter(box => !values[box]?.trim())
  if (empty.length > 1) throw new Error('Fill in three of the four boxes. The empty one is x.')
  const missing = empty[0]
  const number = (box: Box) => decimal(values[box], proportionNames[box], -1e12, 1e12)
  const exact = (box: Box) => exactDecimal(values[box], proportionNames[box])
  const show = (box: Box) => box === missing ? 'x' : plainNumber(number(box))
  const product = (one: Box, two: Box) => plainNumber(number(one) * number(two))
  if ((['b', 'd'] as const).some(box => box !== missing && number(box) === 0)) throw new Error('A bottom number cannot be 0.')

  if (!missing) {
    const [left, right] = [multiply(exact('a'), exact('d')), multiply(exact('b'), exact('c'))]
    const equal = left.top * right.bottom === right.top * left.bottom
    return `Equal ratios: ${equal ? 'Yes' : 'No'}\n${show('a')} × ${show('d')}: ${product('a', 'd')}\n${show('b')} × ${show('c')}: ${product('b', 'c')}`
  }

  // a × d = b × c: one side is x times a known number, the other side is two known numbers.
  const [one, two]: readonly Box[] = missing === 'a' || missing === 'd' ? ['b', 'c'] : ['a', 'd']
  const beside = ({ a: 'd', b: 'c', c: 'b', d: 'a' } as const)[missing]
  if (number(beside) === 0 || ((missing === 'b' || missing === 'd') && number(one) * number(two) === 0)) {
    throw new Error('No single number fits, because a top number is 0.')
  }
  const answer = divide(multiply(exact(one), exact(two)), exact(beside))
  const x = plainNumber(number(one) * number(two) / number(beside))
  const [a, b, c, d] = boxes.map(box => box === missing ? x : show(box))
  return [
    `x = ${x}`,
    `Cross-multiply: ${show(beside)} × x = ${show(one)} × ${show(two)}`,
    `Divide by ${show(beside)}: x = ${product(one, two)} ÷ ${show(beside)}`,
    ...(answer.bottom === BigInt(1) ? [] : [`As a fraction: ${answer.top}/${answer.bottom}`]),
    `Completed: ${a}/${b} = ${c}/${d}`,
  ].join('\n')
}

const SCREEN_SHAPES = [[1, 1], [5, 4], [4, 3], [3, 2], [16, 10], [16, 9], [18, 9], [19.5, 9], [20, 9], [21, 9], [32, 9]]

/** Adds the everyday name when the exact ratio is unwieldy: 3440 × 1440 is 43:18, sold as 21:9. */
function screenShape(width: number, height: number) {
  const [across, down] = simplify([width, height])
  const [long, short] = [Math.max(width, height), Math.min(width, height)]
  const [a, b] = SCREEN_SHAPES.reduce((best, shape) => Math.abs(shape[0] / shape[1] - long / short) < Math.abs(best[0] / best[1] - long / short) ? shape : best)
  const difference = Math.abs(a / b / (long / short) - 1)
  const name = width >= height ? `${a}:${b}` : `${b}:${a}`
  return Math.max(across, down) > 21 && difference < 0.025 ? `about ${name} (exactly ${across}:${down})` : `${across}:${down}`
}

const billFields = [
  numberField('bill', 'Bill amount', '50'),
  numberField('tip', 'Tip percent', '15'),
  numberField('people', 'People', '2'),
]

function splitBill(values: Values) {
  const bill = decimal(values.bill ?? '50', 'Bill amount', 0, 1e8)
  const tipPercent = decimal(values.tip ?? '15', 'Tip percent', 0, 1000)
  const people = boundedInteger(values.people, 2, 1, 10000)
  const cents = Math.round(bill * 100)
  const tip = Math.round(cents * tipPercent / 100)
  const total = cents + tip
  const share = Math.floor(total / people)
  const extra = total % people
  const money = (value: number) => (value / 100).toFixed(2)
  const shares = extra ? `${extra} × ${money(share + 1)}, ${people - extra} × ${money(share)}` : money(share)
  return `Tip: ${money(tip)}\nTotal: ${money(total)}\nEach person pays: ${shares}`
}

function compareUnitPrice(values: Values) {
  const a = decimal(values.a ?? '4', 'First price', 0)
  const b = decimal(values.b ?? '6', 'Second price', 0)
  const qa = decimal(values.qa ?? '250', 'First package quantity', Number.MIN_VALUE)
  const qb = decimal(values.qb ?? '500', 'Second package quantity', Number.MIN_VALUE)
  const unit = values.unit || 'g'
  const u1 = a / qa
  const u2 = b / qb
  const best = Math.abs(u1 - u2) <= Math.max(u1, u2) * 1e-10
    ? 'Same price per unit'
    : u1 < u2 ? 'First package' : 'Second package'
  return `Better value: ${best}\nFirst: ${plainNumber(u1)} per ${unit}\nSecond: ${plainNumber(u2)} per ${unit}`
}

function baseConversion(values: Values) {
  const from = boundedInteger(values.from, 16, 2, 36)
  const to = boundedInteger(values.to, 10, 2, 36)
  const source = (values.value ?? 'ff').trim().toLowerCase()
  const negative = source.startsWith('-')
  let digits = /^[+-]/u.test(source) ? source.slice(1) : source
  const prefix = from === 16 ? /^0x/u : from === 8 ? /^0o/u : from === 2 ? /^0b/u : null
  if (prefix) digits = digits.replace(prefix, '')
  if (!digits || digits.length > 4096) throw new Error('Enter between 1 and 4,096 digits.')
  const alphabet = '0123456789abcdefghijklmnopqrstuvwxyz'
  const base = BigInt(from)
  let value = BigInt(0)
  for (const char of digits) {
    const digit = alphabet.indexOf(char)
    if (digit < 0 || digit >= from) throw new Error(`“${char}” is not a base-${from} digit.`)
    value = value * base + BigInt(digit)
  }
  return (negative ? -value : value).toString(to)
}

export const calculatorActions: Record<string, ToolAction> = {
  'percentage-calculator': calculation([
    ...baseline,
    choices('operation', 'Calculate', ['Percent of value', 'What percent', 'Percent change', 'Percent difference']),
  ], values => {
    const a = decimal(values.first ?? '100', 'First value')
    const b = decimal(values.second ?? '125', 'Second value')
    if (values.operation === 'What percent') {
      if (!b) throw new Error('The total must be nonzero.')
      return `${plainNumber(a / b * 100)}%`
    }
    if (values.operation === 'Percent change') return `${plainNumber(percentChange(a, b))}%`
    if (values.operation === 'Percent difference') {
      const mean = (Math.abs(a) + Math.abs(b)) / 2
      return `${plainNumber(mean === 0 ? 0 : Math.abs(a - b) / mean * 100)}%`
    }
    return plainNumber(a * b / 100)
  }),
  'percentage-change': calculation(baseline, values => {
    const a = decimal(values.first ?? '100', 'Original value')
    const b = decimal(values.second ?? '125', 'New value')
    return `${plainNumber(percentChange(a, b))}%`
  }),
  'ratio-calculator': calculation([
    numberField('a', 'First number', '12'), numberField('b', 'Second number', '18'),
    optionalNumber('c', 'Third number (optional)'), optionalNumber('scale', 'Scale so the first is (optional)', 'e.g. 10'),
    optionalNumber('split', 'Share an amount (optional)', 'e.g. 500'),
  ], ratio),
  'proportion-calculator': calculation([
    numberField('a', 'First top number', '2'), numberField('b', 'First bottom number', '3'),
    numberField('c', 'Second top number', '10'), numberField('d', 'Second bottom number', ''),
  ], proportion),
  'discount-calculator': calculation([
    numberField('price', 'Original price', '100'),
    numberField('first', 'First discount percent', '20'),
    numberField('second', 'Second discount percent', '0'),
  ], values => {
    const price = decimal(values.price ?? '100', 'Original price', 0, 1e12)
    const first = decimal(values.first ?? '20', 'First discount', 0, 100)
    const second = decimal(values.second ?? '0', 'Second discount', 0, 100)
    const remaining = Math.round(price * 100 * (1 - first / 100) * (1 - second / 100)) / 100
    return `Sale price: ${remaining.toFixed(2)}\nSavings: ${(price - remaining).toFixed(2)}\nEffective discount: ${plainNumber((1 - (1 - first / 100) * (1 - second / 100)) * 100)}%`
  }),
  'tip-calculator': calculation(billFields, splitBill),
  'split-bill': calculation(billFields, splitBill),
  'resolution-calculator': calculation([
    {
      name: 'screens', label: 'Common screens', kind: 'presets', presets: [
        { label: 'Full HD 24″', values: { width: '1920', height: '1080', diagonal: '24' } },
        { label: 'QHD 27″', values: { width: '2560', height: '1440', diagonal: '27' } },
        { label: '4K 32″', values: { width: '3840', height: '2160', diagonal: '32' } },
        { label: 'Ultrawide 34″', values: { width: '3440', height: '1440', diagonal: '34' } },
        { label: 'Phone 6.1″', values: { width: '1179', height: '2556', diagonal: '6.1' } },
      ],
    },
    { ...numberField('width', 'Width', '1920'), unit: 'px' },
    { ...numberField('height', 'Height', '1080'), unit: 'px' },
    { ...numberField('diagonal', 'Screen size (optional)', '24'), unit: 'in' },
  ], values => {
    const width = boundedInteger(values.width, 1920, 1, 1e6)
    const height = boundedInteger(values.height, 1080, 1, 1e6)
    const megapixels = width * height / 1e6
    return [
      ...(values.diagonal?.trim()
        ? [`Pixel density: ${grouped(Math.hypot(width, height) / decimal(values.diagonal, 'Screen size', 0.01, 1e6))} PPI`]
        : []),
      `Megapixels: ${megapixels < 0.01 ? plainNumber(megapixels) : grouped(megapixels)}`,
      `Aspect ratio: ${screenShape(width, height)}`,
      `Total pixels: ${grouped(width * height)}`,
    ].join('\n')
  }),
  'unit-price': calculation([
    numberField('a', 'First price', '4'), numberField('qa', 'First quantity', '250'),
    numberField('b', 'Second price', '6'), numberField('qb', 'Second quantity', '500'),
    choices('unit', 'Quantity unit', ['g', 'kg', 'mL', 'L', 'piece']),
  ], compareUnitPrice),
  'number-base-converter': calculation([
    textField('value', 'Number', 'ff'),
    numberField('from', 'Input base (2–36)', '16'),
    numberField('to', 'Output base (2–36)', '10'),
  ], baseConversion),
}
