import { boundedInteger, choices, type ToolAction, type ToolField } from './tool-action-types'
import { decimal, plainNumber } from './unit-tool-actions'

const dataSets = ['People', 'Products', 'Orders', 'Events'] as const
const first = ['Ari', 'Casey', 'Drew', 'Jules', 'Kai', 'Lee', 'Mika', 'Noa', 'Reese', 'Sam']
const last = ['Adler', 'Baker', 'Chen', 'Diaz', 'Ford', 'Khan', 'Lim', 'Reed', 'Tan', 'Wu']
const product = ['Desk lamp', 'Travel mug', 'Pen set', 'Canvas tote', 'Cable organizer', 'Notebook', 'Coffee scoop', 'Wood tray']
const category = ['Home', 'Office', 'Travel']
const status = ['Pending', 'Shipped', 'Delivered', 'Cancelled']
const events = ['opened', 'saved', 'completed', 'downloaded']

function seededRandom(seed: string) {
  let state = 2166136261
  for (const byte of new TextEncoder().encode(seed)) state = Math.imul(state ^ byte, 16777619)
  return (max: number) => {
    state = (state + 0x6d2b79f5) | 0
    let next = Math.imul(state ^ (state >>> 15), state | 1)
    next ^= next + Math.imul(next ^ (next >>> 7), next | 61)
    return Math.floor(((next ^ (next >>> 14)) >>> 0) / 4294967296 * max)
  }
}

function syntheticRows(count: number, seed: string, kind: string): Record<string, string | number>[] {
  const random = seededRandom(seed)
  const date = () => new Date(Date.UTC(2025, 0, 1 + random(365), random(24), random(60))).toISOString()
  return Array.from({ length: count }, (_, index): Record<string, string | number> => {
    const id = index + 1
    switch (kind) {
      case 'Products':
        return { id, product: product[random(product.length)], category: category[random(category.length)], price: (599 + random(10_000)) / 100, stock: random(400) }
      case 'Orders':
        return { id, customerId: random(50) + 1, quantity: random(10) + 1, total: (699 + random(25_000)) / 100, status: status[random(status.length)], orderedAt: date() }
      case 'Events':
        return { id, userId: random(100) + 1, event: events[random(events.length)], timestamp: date(), durationMs: 50 + random(8000) }
      default: {
        const given = first[random(first.length)]
        const family = last[random(last.length)]
        return { id, name: given + ' ' + family, email: `${given.toLowerCase()}.${family.toLowerCase()}.${id}@example.com`, joinedAt: date() }
      }
    }
  })
}

function makeMockOutput(format?: 'JSON' | 'CSV'): ToolAction {
  const fields: ToolField[] = [
    choices('dataset', 'Dataset', dataSets),
    { name: 'count', label: 'Rows', kind: 'number', initial: '10' },
    { name: 'seed', label: 'Seed', kind: 'text', initial: 'sample-42' },
  ]
  if (!format) fields.push(choices('format', 'Output format', ['JSON', 'CSV']))
  return {
    fields,
    run: async ({ values }) => {
      const count = boundedInteger(values.count, 10, 1, 5000)
      const selected = values.dataset || 'People'
      const rows = syntheticRows(count, (values.seed || 'sample-42').slice(0, 200), selected)
      const output = format ?? values.format ?? 'JSON'
      const summary = `${count.toLocaleString()} synthetic ${count === 1 ? 'row' : 'rows'}.`
      if (output === 'CSV') {
        const { unparse } = (await import('papaparse')).default
        return { text: unparse(rows, { escapeFormulae: true }), summary, extension: 'csv' }
      }
      return { text: JSON.stringify(rows, null, 2), summary, extension: 'json' }
    },
  }
}

const numbers = { name: 'numbers', label: 'Values', kind: 'textarea', placeholder: '2, 4, 4, 4, 5, 5, 7, 9' } satisfies ToolField
const variance = choices('variance', 'Convention', ['Sample', 'Population'], 'Sample')

function samples(input: string) {
  if (!input.trim()) throw new Error('Enter comma- or space-separated numbers.')
  const tokens = input.trim().split(/[\s,;]+/u)
  if (tokens.length > 100_000) throw new Error('Enter up to 100,000 values.')
  return tokens.map((token, index) => decimal(token, `Value ${index + 1}`, -1e100, 1e100))
}

function percent(sorted: number[], percentile: number, method: string) {
  if (method === 'Nearest rank') return sorted[Math.max(0, Math.ceil(sorted.length * percentile / 100) - 1)]
  const rank = (sorted.length - 1) * percentile / 100
  const lower = Math.floor(rank)
  return sorted[lower] + (sorted[Math.ceil(rank)] - sorted[lower]) * (rank - lower)
}

function statistics(values: number[]) {
  let mean = 0
  let squares = 0
  let index = 0
  for (const value of values) {
    const difference = value - mean
    mean += difference / ++index
    squares += difference * (value - mean)
  }
  return { mean, squares: Math.max(0, squares) }
}

const fmt = plainNumber

export const sampleDataActions: Record<string, ToolAction> = {
  'mock-data-generator': makeMockOutput(),
  'mock-json': makeMockOutput('JSON'),
  'mock-csv': makeMockOutput('CSV'),
  'statistics-calculator': {
    fields: [numbers, variance],
    run: ({ values }) => {
      const data = samples(values.numbers ?? '').sort((a, b) => a - b)
      const { mean, squares } = statistics(data)
      const isPopulation = values.variance === 'Population'
      const divisor = data.length - (isPopulation ? 0 : 1)
      const deviation = divisor ? fmt(Math.sqrt(squares / divisor)) : 'Requires two values'
      const lines = [
        ['Count', data.length],
        ['Mean', fmt(mean)],
        ['Median', fmt(percent(data, 50, 'Linear interpolation'))],
        ['Minimum', fmt(data[0])],
        ['Maximum', fmt(data[data.length - 1])],
        ['First quartile', fmt(percent(data, 25, 'Linear interpolation'))],
        ['Third quartile', fmt(percent(data, 75, 'Linear interpolation'))],
        ['Standard deviation', deviation],
      ]
      return { text: lines.map(([label, value]) => `${label}: ${value}`).join('\n'), summary: `${isPopulation ? 'Population' : 'Sample'} standard deviation · interpolated quartiles.` }
    },
  },
  'standard-deviation': {
    fields: [numbers, variance],
    run: ({ values }) => {
      const data = samples(values.numbers ?? '')
      const isPopulation = values.variance === 'Population'
      const divisor = data.length - (isPopulation ? 0 : 1)
      if (!divisor) throw new Error('Sample standard deviation needs at least two values.')
      const { mean, squares } = statistics(data)
      return { text: `Standard deviation: ${fmt(Math.sqrt(squares / divisor))}\nVariance: ${fmt(squares / divisor)}\nMean: ${fmt(mean)}`, summary: `${isPopulation ? 'Population (n)' : 'Sample (n − 1)'} denominator.` }
    },
  },
  'percentile-calculator': {
    fields: [
      numbers,
      { name: 'percentile', label: 'Percentile', kind: 'number', initial: '90' },
      choices('method', 'Method', ['Linear interpolation', 'Nearest rank']),
    ],
    run: ({ values }) => {
      const p = decimal(values.percentile ?? '90', 'Percentile', 0, 100)
      const data = samples(values.numbers ?? '').sort((a, b) => a - b)
      const method = values.method === 'Nearest rank' ? 'Nearest rank' : 'Linear interpolation'
      return { text: fmt(percent(data, p, method)), summary: `P${fmt(p)} · ${method} · ${data.length.toLocaleString()} values.` }
    },
  },
}
