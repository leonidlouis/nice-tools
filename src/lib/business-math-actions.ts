import { choices, type ToolAction, type ToolField, type ToolOutput } from './tool-action-types'
import { decimal, plainNumber } from './unit-tool-actions'

type Values = Record<string, string>
const precision = new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const number = (name: string, label: string, initial: string): ToolField => ({ name, label, kind: 'number', initial })
const money = (value: number) => precision.format(value)
const pct = (value: number) => plainNumber(value) + '%'
const metric = (value: number) => plainNumber(value)
const get = (values: Values, field: ToolField, min = 0, max = 1e12) => decimal(values[field.name] ?? field.initial ?? '', field.label, min, max)
const lines = (entries: [string, string | number][], summary: string): ToolOutput => ({
  text: entries.map(([label, value]) => `${label}: ${value}`).join('\n'),
  summary,
})
const action = (fields: readonly ToolField[], run: (values: Values) => ToolOutput): ToolAction => ({ fields, run: ({ values }) => run(values) })

const price = number('price', 'Unit price', '50')
const unitCost = number('unitCost', 'Unit cost', '30')
const quantity = number('quantity', 'Units', '100')
const fixedCosts = number('fixedCosts', 'Fixed costs', '1000')
const revenue = number('revenue', 'Revenue', '5000')
const cost = number('cost', 'Total cost', '3000')
const spend = number('spend', 'Ad spend', '200')
const clicks = number('clicks', 'Clicks', '100')
const impressions = number('impressions', 'Impressions', '10000')
const conversions = number('conversions', 'Conversions', '20')
const visits = number('visits', 'Visits', '1000')
const rate = number('rate', 'Rate (%)', '10')
const amount = number('amount', 'Amount', '100')
const zero = 0.000000001

function rateAction(numerator: ToolField, denominator: ToolField, label: string, factor: number, display: (value: number) => string, formula: string) {
  return action([numerator, denominator], values => lines([
    [label, display(get(values, numerator) / get(values, denominator, zero) * factor)],
  ], formula))
}

const ones = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const scales = ['', ' thousand', ' million', ' billion']

function smallWords(number: number): string {
  const hundreds = Math.floor(number / 100)
  const rest = number % 100
  const prefix = hundreds ? ones[hundreds] + ' hundred' : ''
  const suffix = rest < 20 ? (rest ? ones[rest] : '') : tens[Math.floor(rest / 10)] + (rest % 10 ? '-' + ones[rest % 10] : '')
  return [prefix, suffix].filter(Boolean).join(' ')
}

function words(value: number) {
  if (value === 0) return 'zero'
  const groups = []
  for (let index = 0; value; index++, value = Math.floor(value / 1000)) {
    const group = value % 1000
    if (group) groups.unshift(smallWords(group) + scales[index])
  }
  return groups.join(' ')
}

type AmountUnit = { singular: string; plural: string; minor: string; minorPlural: string }
const currencyWords: Readonly<Record<string, AmountUnit>> = {
  'USD': { singular: 'dollar', plural: 'dollars', minor: 'cent', minorPlural: 'cents' },
  'EUR': { singular: 'euro', plural: 'euros', minor: 'cent', minorPlural: 'cents' },
  'GBP': { singular: 'pound', plural: 'pounds', minor: 'penny', minorPlural: 'pence' },
  'IDR': { singular: 'rupiah', plural: 'rupiah', minor: 'sen', minorPlural: 'sen' },
  'SGD': { singular: 'Singapore dollar', plural: 'Singapore dollars', minor: 'cent', minorPlural: 'cents' },
}

export const businessMathActions: Record<string, ToolAction> = {
  'vat-calculator': action([
    amount,
    number('rate', 'VAT rate (%)', '20'),
    choices('mode', 'Amount type', ['Before VAT', 'Includes VAT']),
  ], values => {
    const entered = get(values, amount)
    const multiplier = 1 + get(values, rate, 0, 1000) / 100
    const grossMode = values.mode === 'Includes VAT'
    const net = grossMode ? entered / multiplier : entered
    const gross = grossMode ? entered : entered * multiplier
    return lines([['Before VAT', money(net)], ['VAT', money(gross - net)], ['Including VAT', money(gross)]], 'Apply the entered VAT rate to the amount before tax.')
  }),
  'profit-margin': action([revenue, cost], values => {
    const income = get(values, revenue, zero)
    const profit = income - get(values, cost)
    return lines([['Profit', money(profit)], ['Margin', pct(profit / income * 100)]], 'Margin = profit ÷ revenue × 100.')
  }),
  'markup-calculator': action([unitCost, number('rate', 'Markup (%)', '25')], values => {
    const base = get(values, unitCost)
    const markup = get(values, rate, 0, 10000)
    const result = base * (1 + markup / 100)
    return lines([['Unit cost', money(base)], ['Selling price', money(result)], ['Profit per unit', money(result - base)]], 'Selling price = unit cost × (1 + markup rate).')
  }),
  'break-even-calculator': action([fixedCosts, price, unitCost], values => {
    const fixed = get(values, fixedCosts)
    const sale = get(values, price)
    const contribution = sale - get(values, unitCost)
    if (contribution <= 0) throw new Error('Unit price must exceed unit cost to break even.')
    const units = Math.ceil(fixed / contribution)
    return lines([['Contribution per unit', money(contribution)], ['Units to break even', units], ['Revenue at those units', money(units * sale)]], 'Round fixed costs ÷ contribution per unit up to the next whole unit.')
  }),
  'revenue-calculator': action([price, quantity, number('rate', 'Discount (%)', '0')], values => {
    const gross = get(values, price) * get(values, quantity)
    const discount = gross * get(values, rate, 0, 100) / 100
    return lines([['Gross revenue', money(gross)], ['Discount', money(discount)], ['Net revenue', money(gross - discount)]], 'Gross revenue = unit price × units.')
  }),
  'commission-calculator': action([revenue, number('rate', 'Commission (%)', '10'), number('base', 'Base payment', '0')], values => {
    const commission = get(values, revenue) * get(values, rate, 0, 100) / 100
    return lines([['Commission', money(commission)], ['Total payment', money(commission + decimal(values.base ?? '0', 'Base payment', 0, 1e12))]], 'Commission = revenue × commission rate.')
  }),
  'roi-calculator': action([number('revenue', 'Return value', '1500'), number('cost', 'Investment cost', '1000')], values => {
    const outlay = get(values, cost, zero)
    const net = get(values, revenue) - outlay
    return lines([['Net return', money(net)], ['ROI', pct(net / outlay * 100)]], 'ROI = (return value − investment cost) ÷ investment cost × 100.')
  }),
  'roas-calculator': rateAction(revenue, spend, 'ROAS', 1, value => metric(value) + '×', 'ROAS = revenue ÷ ad spend.'),
  'conversion-rate': rateAction(conversions, visits, 'Conversion rate', 100, pct, 'Conversion rate = conversions ÷ visits × 100.'),
  'ctr-calculator': rateAction(clicks, impressions, 'Click-through rate', 100, pct, 'CTR = clicks ÷ impressions × 100.'),
  'cpm-calculator': rateAction(spend, impressions, 'Cost per 1,000 impressions', 1000, money, 'CPM = ad spend ÷ impressions × 1,000.'),
  'cpc-calculator': rateAction(spend, clicks, 'Cost per click', 1, money, 'CPC = ad spend ÷ clicks.'),
  'freelance-rate-calculator': action([
    number('income', 'Annual income goal', '60000'),
    number('expenses', 'Annual business costs', '12000'),
    number('weeks', 'Working weeks per year', '46'),
    number('hours', 'Billable hours per working week', '22'),
  ], values => {
    const annual = decimal(values.income ?? '60000', 'Annual income goal', 0, 1e9) + decimal(values.expenses ?? '12000', 'Annual business costs', 0, 1e9)
    const billable = decimal(values.weeks ?? '46', 'Working weeks per year', 1, 53) * decimal(values.hours ?? '22', 'Billable hours per working week', 0.1, 168)
    return lines([['Annual revenue target', money(annual)], ['Annual billable hours', metric(billable)], ['Hourly rate', money(annual / billable)]], 'Hourly rate = income goal and costs divided by annual billable hours.')
  }),
  'amount-in-words': action([
    { name: 'amount', label: 'Amount (up to two decimal places)', kind: 'text', initial: '1250.25' },
    choices('currency', 'Currency', Object.keys(currencyWords)),
  ], values => {
    const match = /^(\d{1,12})(?:\.(\d{1,2}))?$/u.exec((values.amount ?? '1250.25').trim())
    if (!match) throw new Error('Enter a nonnegative amount below one trillion with up to two decimal places.')
    const major = Number(match[1])
    const minor = Number((match[2] ?? '').padEnd(2, '0'))
    const currency = values.currency ?? 'USD'
    const unit = Object.hasOwn(currencyWords, currency) ? currencyWords[currency] : currencyWords.USD
    const sentence = `${words(major)} ${major === 1 ? unit.singular : unit.plural} and ${words(minor)} ${minor === 1 ? unit.minor : unit.minorPlural}`
    return { text: sentence[0].toUpperCase() + sentence.slice(1), summary: 'English amount in words.', extension: 'txt' }
  }),
}
