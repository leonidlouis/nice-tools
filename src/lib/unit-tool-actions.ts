import type { ToolAction, ToolField } from './tool-action-types'

type Unit = { symbol: string; label: string; factor: number; offset?: number }

const dimensions: Record<string, readonly Unit[]> = {
  length: [
    { symbol: 'mm', label: 'Millimeter', factor: 0.001 },
    { symbol: 'cm', label: 'Centimeter', factor: 0.01 },
    { symbol: 'm', label: 'Meter', factor: 1 },
    { symbol: 'km', label: 'Kilometer', factor: 1000 },
    { symbol: 'in', label: 'Inch', factor: 0.0254 },
    { symbol: 'ft', label: 'Foot', factor: 0.3048 },
    { symbol: 'yd', label: 'Yard', factor: 0.9144 },
    { symbol: 'mi', label: 'Mile', factor: 1609.344 },
    { symbol: 'nmi', label: 'Nautical mile', factor: 1852 },
  ],
  weight: [
    { symbol: 'mg', label: 'Milligram', factor: 0.000001 },
    { symbol: 'g', label: 'Gram', factor: 0.001 },
    { symbol: 'kg', label: 'Kilogram', factor: 1 },
    { symbol: 't', label: 'Metric ton', factor: 1000 },
    { symbol: 'oz', label: 'Ounce', factor: 0.028349523125 },
    { symbol: 'lb', label: 'Pound', factor: 0.45359237 },
    { symbol: 'st', label: 'Stone', factor: 6.35029318 },
    { symbol: 'short ton', label: 'US short ton', factor: 907.18474 },
  ],
  temperature: [
    { symbol: '°C', label: 'Celsius', factor: 1, offset: 273.15 },
    { symbol: '°F', label: 'Fahrenheit', factor: 5 / 9, offset: 273.15 - 32 * 5 / 9 },
    { symbol: 'K', label: 'Kelvin', factor: 1 },
  ],
  speed: [
    { symbol: 'm/s', label: 'Meters per second', factor: 1 },
    { symbol: 'km/h', label: 'Kilometers per hour', factor: 1 / 3.6 },
    { symbol: 'mph', label: 'Miles per hour', factor: 0.44704 },
    { symbol: 'ft/s', label: 'Feet per second', factor: 0.3048 },
    { symbol: 'kt', label: 'Knots', factor: 1852 / 3600 },
  ],
  area: [
    { symbol: 'cm²', label: 'Square centimeter', factor: 0.0001 },
    { symbol: 'm²', label: 'Square meter', factor: 1 },
    { symbol: 'ha', label: 'Hectare', factor: 10000 },
    { symbol: 'km²', label: 'Square kilometer', factor: 1000000 },
    { symbol: 'in²', label: 'Square inch', factor: 0.0254 ** 2 },
    { symbol: 'ft²', label: 'Square foot', factor: 0.3048 ** 2 },
    { symbol: 'mi²', label: 'Square mile', factor: 1609.344 ** 2 },
    { symbol: 'acre', label: 'Acre', factor: 4046.8564224 },
  ],
  volume: [
    { symbol: 'mL', label: 'Milliliter', factor: 0.001 },
    { symbol: 'L', label: 'Liter', factor: 1 },
    { symbol: 'm³', label: 'Cubic meter', factor: 1000 },
    { symbol: 'US fl oz', label: 'US fluid ounce', factor: 0.0295735295625 },
    { symbol: 'US cup', label: 'US cup', factor: 0.2365882365 },
    { symbol: 'US gal', label: 'US gallon', factor: 3.785411784 },
    { symbol: 'imp gal', label: 'Imperial gallon', factor: 4.54609 },
  ],
  bytes: [
    { symbol: 'b', label: 'Bit', factor: 1 / 8 },
    { symbol: 'B', label: 'Byte', factor: 1 },
    { symbol: 'kB', label: 'Kilobyte', factor: 1000 },
    { symbol: 'MB', label: 'Megabyte', factor: 1000 ** 2 },
    { symbol: 'GB', label: 'Gigabyte', factor: 1000 ** 3 },
    { symbol: 'TB', label: 'Terabyte', factor: 1000 ** 4 },
    { symbol: 'KiB', label: 'Kibibyte', factor: 1024 },
    { symbol: 'MiB', label: 'Mebibyte', factor: 1024 ** 2 },
    { symbol: 'GiB', label: 'Gibibyte', factor: 1024 ** 3 },
    { symbol: 'TiB', label: 'Tebibyte', factor: 1024 ** 4 },
  ],
}

export function decimal(text: string | undefined, label: string, min = -Infinity, max = Infinity) {
  const trimmed = text?.trim() ?? ''
  const value = Number(trimmed)
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(trimmed) || !Number.isFinite(value)) {
    throw new Error(`Enter a number for ${label}.`)
  }
  if (value < min || value > max) throw new Error(`${label} is outside the supported range.`)
  return value
}

/** A typed decimal as an exact whole number over a power of ten, for math that must not round. */
export function exactDecimal(text: string | undefined, label: string): { top: bigint; bottom: bigint } {
  decimal(text, label)
  const [, sign, whole, part = '', exponent = '0'] = /^([+-]?)(\d*)\.?(\d*)(?:e([+-]?\d+))?$/iu.exec(text!.trim())!
  const places = part.length - Number(exponent)
  if (Math.abs(places) > 400) throw new Error(`${label} is outside the supported range.`)
  const digits = BigInt(`${whole}${part}`) * BigInt(sign === '-' ? -1 : 1)
  const power = BigInt(`1${'0'.repeat(Math.abs(places))}`)
  return places > 0 ? { top: digits, bottom: power } : { top: digits * power, bottom: BigInt(1) }
}

export function plainNumber(value: number) {
  if (!Number.isFinite(value)) throw new Error('The result is outside the supported range.')
  return String(Number(value.toPrecision(12)))
}

const allUnits = Object.values(dimensions).flat()
const familyBySymbol = new Map(Object.entries(dimensions).flatMap(([family, units]) => units.map(unit => [unit.symbol, family])))

function selectUnit(name: string, label: string, units: readonly Unit[], initial: string): ToolField {
  return { name, label, kind: 'select', initial, options: units.map(unit => ({ value: unit.symbol, label: `${unit.label} (${unit.symbol})` })) }
}

function converter(units: readonly Unit[], from: string, to: string): ToolAction {
  return {
    fields: [
      { name: 'amount', label: 'Amount', kind: 'number', initial: '1' },
      selectUnit('from', 'Convert from', units, from),
      selectUnit('to', 'Convert to', units, to),
    ],
    run: ({ values }) => {
      const input = units.find(unit => unit.symbol === (values.from || from))
      const output = units.find(unit => unit.symbol === (values.to || to))
      if (!input || !output || familyBySymbol.get(input.symbol) !== familyBySymbol.get(output.symbol)) {
        throw new Error('Choose two units from the same family.')
      }
      const amount = decimal(values.amount ?? '1', 'Amount')
      const base = amount * input.factor + (input.offset ?? 0)
      if (familyBySymbol.get(input.symbol) === 'temperature' && base < -1e-10) {
        throw new Error('Temperature cannot be below absolute zero.')
      }
      const adjusted = Math.abs(base) < 1e-10 && familyBySymbol.get(input.symbol) === 'temperature' ? 0 : base
      const result = (adjusted - (output.offset ?? 0)) / output.factor
      return { text: `${plainNumber(Math.abs(result) < 1e-12 && familyBySymbol.get(input.symbol) === 'temperature' ? 0 : result)} ${output.symbol}`, extension: 'txt' }
    },
  }
}

export const unitActions: Record<string, ToolAction> = {
  'convert-units': converter(allUnits, 'm', 'ft'),
  'length-converter': converter(dimensions.length, 'm', 'ft'),
  'weight-converter': converter(dimensions.weight, 'kg', 'lb'),
  'temperature-converter': converter(dimensions.temperature, '°C', '°F'),
  'speed-converter': converter(dimensions.speed, 'km/h', 'mph'),
  'area-converter': converter(dimensions.area, 'm²', 'ft²'),
  'volume-converter': converter(dimensions.volume, 'L', 'US gal'),
  'bytes-converter': converter(dimensions.bytes, 'MB', 'MiB'),
}
