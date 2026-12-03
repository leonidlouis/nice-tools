import { boundedInteger, choices, type ToolAction, type ToolField, type ToolOutput } from './tool-action-types'
import { decimal, plainNumber } from './unit-tool-actions'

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

const ratioFields = [
  numberField('a', 'First value (a)', '2'), numberField('b', 'Second value (b)', '3'),
  numberField('c', 'Third value (c)', '10'),
]

const ratioText = (a: number, b: number) => {
  const scaledA = Math.round(a * 1e6)
  const scaledB = Math.round(b * 1e6)
  if (!scaledB) throw new Error('The second value must be at least 0.000001.')
  const divisor = greatestDivisor(scaledA, scaledB)
  return `${scaledA / divisor} : ${scaledB / divisor}`
}

function ratio(values: Values) {
  const a = decimal(values.a ?? '2', 'First value', 0.000001, 1e8)
  const b = decimal(values.b ?? '3', 'Second value', 0.000001, 1e8)
  const c = decimal(values.c ?? '10', 'Third value', 0, 1e8)
  return `Simplified: ${ratioText(a, b)}\n${plainNumber(a)} : ${plainNumber(b)} = ${plainNumber(c)} : ${plainNumber(b * c / a)}`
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
  const shares = extra ? `${extra} × ${money(share + 1)}\n${people - extra} × ${money(share)}` : `${people} × ${money(share)}`
  return `Tip: ${money(tip)}\nTotal: ${money(total)}\nShares:\n${shares}`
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
    : u1 < u2 ? 'First package is better value' : 'Second package is better value'
  return `First: ${plainNumber(u1)} per ${unit}\nSecond: ${plainNumber(u2)} per ${unit}\n${best}`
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
  'ratio-calculator': calculation(ratioFields, ratio),
  'proportion-calculator': calculation(ratioFields, ratio),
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
    numberField('width', 'Width in pixels', '1920'),
    numberField('height', 'Height in pixels', '1080'),
    numberField('diagonal', 'Diagonal in inches (optional)', ''),
  ], values => {
    const width = boundedInteger(values.width, 1920, 1, 1e6)
    const height = boundedInteger(values.height, 1080, 1, 1e6)
    const divisor = greatestDivisor(width, height)
    const pixelDensity = values.diagonal?.trim()
      ? `\nPixel density: ${plainNumber(Math.hypot(width, height) / decimal(values.diagonal, 'Diagonal', Number.MIN_VALUE))} PPI`
      : ''
    return `Pixels: ${width * height}\nMegapixels: ${plainNumber(width * height / 1e6)}\nAspect ratio: ${width / divisor}:${height / divisor}${pixelDensity}`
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
