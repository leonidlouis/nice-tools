import { choices, type ToolAction, type ToolField, type ToolInput } from './tool-action-types'
import { decimal, exactDecimal, plainNumber } from './unit-tool-actions'

type Values = ToolInput['values']
const number = (name: string, label: string, initial: string): ToolField => ({ name, label, kind: 'number', initial })
const text = (name: string, label: string, initial: string): ToolField => ({ name, label, kind: 'text', initial })
const list = (name: string, label: string, initial: string): ToolField => ({ name, label, kind: 'textarea', initial })

function calculation(fields: readonly ToolField[], formula: string, calculate: (values: Values) => string[]): ToolAction {
  return {
    fields,
    run: ({ values }) => ({
      text: [...calculate(values), '', `Formula: ${formula}`].join('\n'),
      extension: 'txt',
    }),
  }
}

function selected<T extends string>(value: string | undefined, options: readonly T[], label: string): T {
  const option = value === undefined ? options[0] : options.find(option => option === value)
  if (option === undefined) throw new Error(`Choose a valid ${label}.`)
  return option
}

function entries(value: string | undefined, label: string) {
  const input = value?.trim()
  if (!input) throw new Error(`Enter ${label}.`)
  if (input.length > 16000) throw new Error(`Enter at most 16,000 characters for ${label}.`)
  const items = input.split(',').flatMap(group => group.trim().split(/\s+/u))
  if (items.length > 500) throw new Error(`Enter at most 500 entries for ${label}.`)
  return items
}

function sum(items: readonly number[]) {
  let total = 0
  let correction = 0
  for (const item of items) {
    const next = total + item
    correction += Math.abs(total) >= Math.abs(item) ? (total - next) + item : (item - next) + total
    total = next
  }
  return total + correction
}

const zero = BigInt(0)
const one = BigInt(1)
const absolute = (n: bigint) => n < zero ? -n : n

function integer(value: string | undefined, label: string) {
  const input = value?.trim() ?? ''
  if (!/^[+-]?\d{1,256}$/u.test(input)) throw new Error(`Enter an integer of up to 256 digits for ${label}.`)
  return BigInt(input)
}

/** Writes a whole count of tenths, hundredths and so on as a decimal, without rounding. */
function decimalText(scaled: bigint, places: bigint) {
  const digits = String(places).length - 1
  const text = String(absolute(scaled)).padStart(digits + 1, '0')
  const part = digits ? text.slice(-digits).replace(/0+$/u, '') : ''
  return `${scaled < zero ? '-' : ''}${text.slice(0, text.length - digits)}${part && `.${part}`}`
}

function gcd(a: bigint, b: bigint) {
  while (b !== zero) [a, b] = [b, a % b]
  return absolute(a)
}

function fraction(value: string | undefined, label: string) {
  const input = value?.trim() ?? ''
  if (input.length > 520) throw new Error(`Enter a fraction of two integers with up to 256 digits each for ${label}.`)
  const [top, bottom, ...extra] = input.split('/')
  if (extra.length) throw new Error(`Enter ${label} as an integer or as numerator/denominator.`)
  const numerator = integer(top, `${label} numerator`)
  const denominator = bottom === undefined ? one : integer(bottom, `${label} denominator`)
  if (denominator === zero) throw new Error('A denominator cannot be zero.')
  return { numerator, denominator }
}

function twoRoots(first: number, second: number) {
  const roots = [first, second].sort((a, b) => a - b)
  return [`Roots: ${roots.map(plainNumber).join(', ')}`]
}

function solveQuadratic(values: Values) {
  let a = decimal(values.a, 'a')
  let b = decimal(values.b, 'b')
  let c = decimal(values.c, 'c')
  if (a === 0) {
    if (b !== 0) return [`Linear root: ${plainNumber(-c / b)}`]
    return [c === 0 ? 'Every real number is a solution.' : 'No solution.']
  }
  if (c === 0) return b === 0 ? ['Repeated root: 0'] : twoRoots(0, -b / a)

  // Binary scaling avoids overflow and preserves the usual rounding of the discriminant.
  const scale = 2 ** Math.min(1023, Math.floor(Math.log2(Math.max(Math.abs(a), Math.abs(b), Math.abs(c)))))
  if ([a, b, c].some(value => value !== 0 && value / scale === 0)) {
    throw new Error('The coefficient magnitudes are too far apart.')
  }
  a /= scale
  b /= scale
  c /= scale
  const discriminant = b * b - 4 * a * c
  const center = -b / (2 * a)
  if (discriminant === 0) return [`Repeated root: ${plainNumber(center)}`]
  if (discriminant < 0) {
    const real = plainNumber(center)
    const imaginary = plainNumber(Math.sqrt(-discriminant) / (2 * Math.abs(a)))
    return [`Roots: ${real} + ${imaginary}i, ${real} - ${imaginary}i`]
  }
  // The larger-magnitude numerator avoids cancellation. Vieta's relation gives the other root.
  const q = -(b + (b < 0 ? -1 : 1) * Math.sqrt(discriminant)) / 2
  return twoRoots(q / a, c / q)
}

function realResult(value: number) {
  if (!Number.isFinite(value)) throw new Error('The result must be a finite real number.')
  return value
}

function factorial(value: number) {
  if (!Number.isInteger(value) || value < 0 || value > 170) {
    throw new Error('Factorial requires a whole number from 0 to 170.')
  }
  let result = 1
  for (let i = 2; i <= value; i++) result *= i
  return result
}

const angleUnits = ['Radians', 'Degrees'] as const
const fractionOperations = ['Add', 'Subtract', 'Multiply', 'Divide'] as const
const powerOperations = ['Power', 'Root'] as const
const scientificPrecedence = new Map([['+', 1], ['-', 1], ['*', 2], ['/', 2], ['^', 4]])

function evaluateExpression(source: string | undefined, degrees: boolean) {
  const raw = source ?? ''
  if (raw.length > 512) throw new Error('Use an expression of up to 512 characters.')
  const input = raw.trim()
  if (!input) throw new Error('Enter an expression.')
  const toRadians = (value: number) => degrees ? value * (Math.PI / 180) : value
  const fromRadians = (value: number) => degrees ? value * (180 / Math.PI) : value
  const tan = (value: number) => {
    const straightAngle = degrees ? 180 : Math.PI
    if (Math.abs(value % straightAngle) === straightAngle / 2) throw new Error('Tangent is undefined at this angle.')
    return Math.tan(toRadians(value))
  }
  const functions = new Map<string, (value: number) => number>([
    ['sin', value => Math.sin(toRadians(value))], ['cos', value => Math.cos(toRadians(value))], ['tan', tan],
    ['asin', value => fromRadians(Math.asin(value))], ['acos', value => fromRadians(Math.acos(value))],
    ['atan', value => fromRadians(Math.atan(value))], ['sqrt', Math.sqrt], ['abs', Math.abs],
    ['ln', Math.log], ['log', Math.log10], ['log10', Math.log10], ['log2', Math.log2],
    ['exp', Math.exp], ['floor', Math.floor], ['ceil', Math.ceil], ['round', Math.round],
  ])
  const pattern = /\s*(?:(\d+(?:\.\d*)?|\.\d+)(e[+-]?\d+)?|([a-z][a-z0-9]*|π)|([+\-*/^!()]))/iyu
  let token = ''
  let numericToken: number | undefined

  function advance() {
    if (pattern.lastIndex === input.length) {
      token = ''
      numericToken = undefined
      return
    }
    const match = pattern.exec(input)
    if (!match) throw new Error('The expression contains unsupported syntax.')
    token = (match[3] ?? match[4] ?? (match[1] + (match[2] ?? ''))).toLowerCase()
    numericToken = match[1] === undefined ? undefined : realResult(Number(token))
  }

  function take(expected: string) {
    if (token !== expected) throw new Error(`Expected “${expected}” in the expression.`)
    advance()
  }

  function atom(depth: number): number {
    if (numericToken !== undefined) {
      const value = numericToken
      advance()
      return value
    }
    if (token === '(') {
      advance()
      const value = expression(1, depth + 1)
      take(')')
      return value
    }
    const name = token
    if (name === 'pi' || name === 'π' || name === 'e') {
      advance()
      return name === 'e' ? Math.E : Math.PI
    }
    const fn = functions.get(name)
    if (!fn) throw new Error('Expected a number, constant, parenthesis, or supported function in the expression.')
    advance()
    take('(')
    const value = expression(1, depth + 1)
    take(')')
    return realResult(fn(value))
  }

  function expression(minPrecedence: number, depth: number): number {
    if (depth > 64) throw new Error('The expression exceeds the supported nesting depth.')
    let result: number
    if (token === '+' || token === '-') {
      const sign = token === '-' ? -1 : 1
      advance()
      result = sign * expression(3, depth + 1)
    } else {
      result = atom(depth)
      while (token === '!') {
        advance()
        result = factorial(result)
      }
    }
    while (token) {
      const op = token
      const precedence = scientificPrecedence.get(op)
      if (precedence === undefined || precedence < minPrecedence) break
      advance()
      const right = expression(precedence + (op === '^' ? 0 : 1), depth + 1)
      switch (op) {
        case '+': result += right; break
        case '-': result -= right; break
        case '*': result *= right; break
        case '/':
          if (right === 0) throw new Error('Cannot divide by zero.')
          result /= right
          break
        case '^': result **= right; break
      }
      realResult(result)
    }
    return result
  }

  advance()
  const result = expression(1, 0)
  if (token) throw new Error('Expected an operator or the end of the expression.')
  return result
}

const moneyLimit = 1e13

function cents(value: number) {
  if (!Number.isFinite(value) || Math.abs(value) > moneyLimit) throw new Error('The amount is outside the supported range.')
  const scaled = Math.abs(value) * 100
  // Correct for binary arithmetic landing just below a half-cent tie.
  return Math.sign(value) * Math.round(scaled + Math.min(0.001, scaled * Number.EPSILON * 2))
}

const moneyFromCents = (value: number) => (value / 100).toFixed(2)
const money = (value: number) => moneyFromCents(cents(value))

function moneyCalculation(fields: readonly ToolField[], formula: string, calculate: (values: Values) => string[]) {
  return calculation(fields, formula, values => [
    ...calculate(values),
    'Amounts are in the input currency, shown to two decimal places.',
  ])
}

function amount(value: string | undefined, label: string, optional = false) {
  return optional && !value?.trim() ? 0 : decimal(value, label, 0, 1e12)
}

function growthRate(value: string | undefined, label: string) {
  const percent = decimal(value, label, -100, 100)
  if (percent === -100) throw new Error(`The ${label} must be greater than -100%.`)
  return percent / 100
}

function monthCount(value: string | undefined, max = 1200) {
  const months = decimal(value, 'months', 1, max)
  if (!Number.isInteger(months)) throw new Error('Enter a whole number of months.')
  return months
}

// Ordinary annuity (period-end deposits): https://openstax.org/books/principles-finance-2e/pages/8-2-annuities
const annuity = (rate: number, periods: number) => rate === 0 ? periods : Math.expm1(periods * Math.log1p(rate)) / rate
const futureBalance = (principal: number, deposit: number, rate: number, periods: number) =>
  principal * Math.exp(periods * Math.log1p(rate)) + deposit * annuity(rate, periods)

function depositGrowth(deposit: number, rate: number, periods: number, first = 0) {
  if (deposit === 0 || rate === 0) return 0
  // Accumulate earned interest separately so rounding it never depends on subtracting larger balances.
  let earned = 0
  for (let i = 0; i < periods; i++) earned += ((i + first) * deposit + earned) * rate
  return earned
}

const compounding = {
  Annually: 1,
  Semiannually: 2,
  Quarterly: 4,
  Monthly: 12,
  Daily: 365,
}
const frequencies = ['Annually', 'Semiannually', 'Quarterly', 'Monthly', 'Daily'] as const
const timeUnits = ['Years', 'Months', 'Days'] as const
const termsPerYear = { Years: 1, Months: 12, Days: 365 }
const depositTimings = ['End of month', 'Start of month'] as const

function compoundInterest(values: Values) {
  const principal = amount(values.principal, 'initial principal')
  const deposit = amount(values.contribution, 'deposit per compounding period', true)
  const annualRate = growthRate(values.rate, 'annual interest rate')
  const years = decimal(values.years, 'years', 0, 100)
  const frequency = selected(values.frequency, frequencies, 'compounding frequency')
  const perYear = compounding[frequency]
  const periods = Math.round(years * perYear)
  if (Math.abs(years * perYear - periods) > 1e-8) throw new Error('Enter a term that gives a whole number of compounding periods.')
  const rate = annualRate / perYear
  const final = futureBalance(principal, deposit, rate, periods)
  const paid = principal + deposit * periods
  const earned = principal * Math.expm1(periods * Math.log1p(rate)) + depositGrowth(deposit, rate, periods)
  const lines = [
    `Final balance: ${money(final)}`,
    `Principal and deposits: ${money(paid)}`,
    `Interest earned: ${money(earned)}`,
    `Compounding periods: ${periods} (${frequency.toLowerCase()}). Deposits occur at the end of each period.`,
  ]
  if (periods >= perYear) {
    lines.push('', 'Year\tBalance')
    for (let year = 1; year * perYear <= periods; year++) {
      lines.push(`${year}\t${money(futureBalance(principal, deposit, rate, year * perYear))}`)
    }
  }
  return lines
}

const loanRateField = number('rate', 'Fixed annual interest rate (%)', '6')
const loanMonthsField = number('months', 'Term (whole months)', '60')
const loanFeeField = number('fee', 'Upfront fees (optional)', '')
const loanFields = [number('principal', 'Financed principal', '20000'), loanRateField, loanMonthsField, loanFeeField]
const loanFormula = 'Monthly principal and interest = P × r ÷ [1 − (1 + r)^(-n)], or P ÷ n at 0%. P is financed principal, r is the annual rate ÷ 12, and n is the term in months.'
const loanRounding = 'Monthly interest is rounded to cents. The final payment clears the remaining balance.'

function fixedLoanTerms(values: Values) {
  return {
    rate: decimal(values.rate, 'annual interest rate', 0, 100) / 1200,
    months: monthCount(values.months, 600),
    fee: cents(amount(values.fee, 'upfront fees', true)),
  }
}

type Installment = { payment: number; principal: number; interest: number; balance: number }

// Fixed monthly P&I: https://www.consumerfinance.gov/ask-cfpb/how-do-mortgage-lenders-calculate-monthly-payments-en-1965/
function amortize(principal: number, rate: number, months: number) {
  const regular = cents((principal / 100) * (rate === 0 ? 1 / months : rate / -Math.expm1(-months * Math.log1p(rate))))
  const installments: Installment[] = []
  let balance = principal
  let interestPaid = 0
  for (let month = 1; month <= months && balance > 0; month++) {
    const interest = cents((balance / 100) * rate)
    const due = balance + interest
    const payment = month === months ? due : Math.min(regular, due)
    const repaid = payment - interest
    balance -= repaid
    interestPaid += interest
    installments.push({ payment, principal: repaid, interest, balance })
  }
  const final = installments.at(-1)?.payment ?? 0
  return { regular, final, interestPaid, totalPaid: principal + interestPaid, installments }
}

function schedule(rows: readonly Installment[]) {
  if (!rows.length) return []
  return [
    '',
    'Amortization schedule',
    'Month\tPayment\tPrincipal\tInterest\tBalance',
    ...rows.map(({ payment, principal, interest, balance }, index) =>
      [index + 1, ...[payment, principal, interest, balance].map(moneyFromCents)].join('\t')),
  ]
}

function loanAction(paymentLabel: string, showSchedule: boolean) {
  return moneyCalculation(loanFields, loanFormula, values => {
    const principal = cents(amount(values.principal, 'financed principal'))
    if (principal === 0) throw new Error('Financed principal must be at least 0.01.')
    const { rate, months, fee } = fixedLoanTerms(values)
    const { regular, final, interestPaid, totalPaid, installments } = amortize(principal, rate, months)
    return [
      `Financed principal: ${moneyFromCents(principal)}`,
      `${paymentLabel}: ${moneyFromCents(regular)}`,
      ...(final === regular ? [] : [`Final payment: ${moneyFromCents(final)}`]),
      `Total interest: ${moneyFromCents(interestPaid)}`,
      `Total loan payments: ${moneyFromCents(totalPaid)}`,
      `Upfront fees: ${moneyFromCents(fee)}`,
      `Total paid including fees: ${moneyFromCents(totalPaid + fee)}`,
      loanRounding,
      ...(showSchedule ? schedule(installments) : []),
    ]
  })
}

function savingsGoal(values: Values) {
  const initial = amount(values.initial, 'current savings')
  const target = amount(values.target, 'target balance')
  const deposit = amount(values.contribution, 'monthly deposit')
  const rate = growthRate(values.rate, 'annual interest rate') / 12
  const gap = target - initial
  if (gap <= 0) return ['Time to goal: 0 months', `Projected balance: ${money(initial)}`]

  const firstMonthGain = initial * rate + deposit
  if (firstMonthGain <= 0) return ['Goal is unreachable at this rate and contribution.']
  const ratio = gap / firstMonthGain
  if (ratio * rate <= -1) return ['Goal is unreachable at this rate and contribution.']
  const exactMonths = rate === 0 ? ratio : Math.log1p(ratio * rate) / Math.log1p(rate)
  const tolerance = Number.EPSILON * Math.max(1, exactMonths) * 8
  const months = Math.max(1, Math.ceil(exactMonths - tolerance))
  if (!Number.isFinite(months) || months > 1200) return ['Time to goal: more than 1,200 months (100 years).']
  const balance = futureBalance(initial, deposit, rate, months)
  return [
    `Time to goal: ${months} ${months === 1 ? 'month' : 'months'}`,
    `Projected balance: ${money(balance)}`,
    'Deposits are made at month-end. The fixed annual rate is divided by 12.',
  ]
}

const fuelUnits = ['L/100 km', 'km/L', 'mi/US gal', 'mi/imp gal'] as const
const fuelMeasures = {
  'L/100 km': { distance: 'km', volume: 'L' },
  'km/L': { distance: 'km', volume: 'L' },
  'mi/US gal': { distance: 'mi', volume: 'US gal' },
  'mi/imp gal': { distance: 'mi', volume: 'imp gal' },
}

const paceModes = ['Find pace', 'Find time', 'Find distance'] as const
const distanceUnits = ['km', 'mi'] as const
const raceDistances = [
  { label: '5 km', km: 5 },
  { label: '10 km', km: 10 },
  { label: 'Half marathon (21.0975 km)', km: 21.0975 },
  { label: 'Marathon (42.195 km)', km: 42.195 },
]

function clockSeconds(value: string | undefined, label: string) {
  const parts = /^(?:(\d{1,7}):([0-5]\d)|(\d{1,7})):([0-5]\d(?:\.\d{1,3})?)$/u.exec(value?.trim() ?? '')
  if (!parts) throw new Error(`Enter ${label} as M:SS or H:MM:SS.`)
  const seconds = Number(parts[1] ?? 0) * 3600 + Number(parts[2] ?? parts[3]) * 60 + Number(parts[4])
  if (seconds === 0) throw new Error(`Enter ${label} greater than zero.`)
  return seconds
}

function clockText(seconds: number) {
  if (seconds < 0.5) return `${plainNumber(seconds)} s`
  const rounded = Math.round(seconds + seconds * Number.EPSILON)
  if (!Number.isSafeInteger(rounded)) throw new Error('The time is outside the supported range.')
  const hours = Math.floor(rounded / 3600)
  const minutes = Math.floor(rounded / 60) % 60
  const tail = String(rounded % 60).padStart(2, '0')
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${tail}` : `${minutes}:${tail}`
}

function runningPace(values: Values) {
  const mode = selected(values.mode, paceModes, 'pace mode')
  const unit = selected(values.unit, distanceUnits, 'distance unit')
  let distance: number
  let time: number
  if (mode === 'Find distance') {
    time = clockSeconds(values.time, 'elapsed time')
    distance = time / clockSeconds(values.pace, 'pace')
  } else {
    distance = decimal(values.distance, 'distance', 1e-6, 1e6)
    time = mode === 'Find time' ? distance * clockSeconds(values.pace, 'pace') : clockSeconds(values.time, 'elapsed time')
  }
  const pace = time / distance
  const kilometersPerUnit = unit === 'km' ? 1 : 1.609344
  return [
    `Distance: ${plainNumber(distance)} ${unit}`,
    `Time: ${clockText(time)}`,
    `Pace: ${clockText(pace)} /${unit}`,
    `Speed: ${plainNumber(3600 / pace)} ${unit}/h`,
    '',
    'Race times at this pace',
    ...raceDistances.map(({ label, km }) => `${label}: ${clockText(pace * km / kilometersPerUnit)}`),
  ]
}

export const mathFinanceActions: Record<string, ToolAction> = {
  'scientific-calculator': calculation([
    text('expression', 'Expression', 'sin(pi / 2) + 2^3'),
    choices('angle', 'Angle unit', angleUnits),
  ], 'Parentheses and functions, then factorial (!), powers (^), unary signs, multiplication/division, and addition/subtraction.', values => {
    const angle = selected(values.angle, angleUnits, 'angle unit')
    return [
      `Result: ${plainNumber(evaluateExpression(values.expression, angle === 'Degrees'))}`,
      `Angles: ${angle.toLowerCase()}`,
      'Constants: pi, e. Functions: sin, cos, tan, asin, acos, atan, sqrt, abs, ln, log, log10, log2, exp, floor, ceil, round.',
    ]
  }),
  'average-calculator': calculation([
    list('numbers', 'Numbers (comma- or space-separated)', '10, 20, 30'),
  ], 'mean = sum ÷ count', values => {
    const numbers = entries(values.numbers, 'numbers').map(input => decimal(input, 'each number'))
    const total = sum(numbers)
    return [`Count: ${numbers.length}`, `Sum: ${plainNumber(total)}`, `Mean: ${plainNumber(total / numbers.length)}`]
  }),
  'weighted-average': calculation([
    list('numbers', 'Numbers (comma- or space-separated)', '10, 20, 30'),
    list('weights', 'Weights in matching order', '1, 2, 3'),
  ], 'weighted mean = Σ(value × weight) ÷ Σ(weight)', values => {
    const numbers = entries(values.numbers, 'numbers').map(input => decimal(input, 'each number'))
    const weights = entries(values.weights, 'weights').map(input => decimal(input, 'each weight', 0))
    if (numbers.length !== weights.length) throw new Error('Enter one weight for each number.')
    const largest = Math.max(...weights)
    if (largest === 0) throw new Error('Enter at least one positive weight.')
    const scaled = weights.map(weight => weight / largest)
    const total = sum(scaled)
    return [`Weighted mean: ${plainNumber(sum(numbers.map((value, index) => value * (scaled[index] / total))))}`]
  }),
  'gcd-lcm': calculation([
    list('numbers', 'Integers (comma- or space-separated)', '12, 18, 24'),
  ], 'GCD uses Euclidean division. LCM(a,b) = |a ÷ GCD(a,b) × b|, or 0 if either input is 0.', values => {
    const numbers = entries(values.numbers, 'integers').map(input => integer(input, 'each entry'))
    const common = numbers.reduce(gcd, zero)
    const multiple = numbers.includes(zero) ? zero : numbers.reduce((a, b) => absolute(a / gcd(a, b) * b), one)
    return [`GCD: ${common}`, `LCM: ${multiple}`]
  }),
  'exponent-calculator': calculation([
    number('base', 'Base or radicand', '2'),
    number('exponent', 'Exponent or root degree', '3'),
    choices('operation', 'Calculate', powerOperations),
  ], 'power = x^n. For positive integer n, nth root = x^(1/n) for x ≥ 0, with the negative real root for negative x and odd n.', values => {
    const base = decimal(values.base, 'base or radicand')
    const exponent = decimal(values.exponent, 'exponent or root degree')
    const operation = selected(values.operation, powerOperations, 'operation')
    if (operation === 'Power') return [`Result: ${plainNumber(realResult(base ** exponent))}`]
    if (!Number.isSafeInteger(exponent) || exponent < 1) throw new Error('The root degree must be a positive integer.')
    if (base < 0 && exponent % 2 === 0) throw new Error('A negative radicand requires an odd root degree.')
    const result = Math.sign(base) * Math.abs(base) ** (1 / exponent)
    return [`Result: ${plainNumber(result)}`]
  }),
  'logarithm-calculator': calculation([
    number('value', 'Positive value', '1000'),
    text('base', 'Positive base (or e for natural log)', '10'),
  ], 'log_b(x) = ln(x) ÷ ln(b)', values => {
    const value = decimal(values.value, 'value', Number.MIN_VALUE)
    const base = values.base?.trim().toLowerCase() === 'e' ? Math.E : decimal(values.base, 'base', Number.MIN_VALUE)
    if (base === 1) throw new Error('The base must differ from 1.')
    return [`Result: ${plainNumber(Math.log(value) / Math.log(base))}`]
  }),
  'modulo-calculator': calculation([
    number('dividend', 'Number (a)', '-17'),
    number('divisor', 'Divide by (n)', '5'),
  ], 'a mod n = a − n × floor(a ÷ n). In JavaScript, C and Java, a % n = a − n × trunc(a ÷ n), so the sign follows a.', values => {
    const a = exactDecimal(values.dividend, 'the number')
    const n = exactDecimal(values.divisor, 'the divisor')
    if (n.top === zero) throw new Error('Enter a nonzero divisor.')
    // Both numbers as whole counts of the smaller decimal place, so decimals stay exact.
    const places = a.bottom > n.bottom ? a.bottom : n.bottom
    const [dividend, divisor] = [a.top * (places / a.bottom), n.top * (places / n.bottom)]
    const remainder = dividend % divisor
    const modulo = (remainder + divisor) % divisor
    const text = (scaled: bigint) => decimalText(scaled, places)
    return [
      `${text(dividend)} mod ${text(divisor)} = ${text(modulo)}`,
      ...(modulo === remainder ? [] : [`Math, Python and Excel: ${text(modulo)}`, `JavaScript, C and Java: ${text(remainder)}`]),
      `Quotient, rounded down: ${(dividend - modulo) / divisor}`,
      `Check: ${text(divisor)} × ${(dividend - modulo) / divisor} + ${text(modulo)} = ${text(dividend)}`,
    ]
  }),
  'quadratic-solver': calculation([
    number('a', 'a (quadratic coefficient)', '1'),
    number('b', 'b (linear coefficient)', '-3'),
    number('c', 'c (constant coefficient)', '2'),
  ], 'For a ≠ 0, x = (−b ± √(b² − 4ac)) ÷ (2a). For a = 0 and b ≠ 0, x = −c ÷ b.', solveQuadratic),
  'fraction-calculator': calculation([
    text('first', 'First fraction or integer', '1/3'),
    text('second', 'Second fraction or integer', '1/6'),
    choices('operation', 'Calculate', fractionOperations),
  ], 'a/b ± c/d = (ad ± bc)/bd. Multiplication gives ac/bd, and division gives ad/bc. Reduce by the GCD.', values => {
    const first = fraction(values.first, 'first fraction')
    const second = fraction(values.second, 'second fraction')
    const operation = selected(values.operation, fractionOperations, 'operation')
    const a = first.numerator
    const b = first.denominator
    const c = second.numerator
    const d = second.denominator
    let numerator: bigint
    let denominator: bigint
    switch (operation) {
      case 'Add':
        numerator = a * d + b * c
        denominator = b * d
        break
      case 'Subtract':
        numerator = a * d - b * c
        denominator = b * d
        break
      case 'Multiply':
        numerator = a * c
        denominator = b * d
        break
      case 'Divide':
        if (c === zero) throw new Error('Cannot divide by zero.')
        numerator = a * d
        denominator = b * c
        break
    }
    const factor = denominator < zero ? -gcd(numerator, denominator) : gcd(numerator, denominator)
    const top = numerator / factor
    const bottom = denominator / factor
    return [`Result: ${bottom === one ? top : `${top}/${bottom}`}`]
  }),
  'compound-interest': moneyCalculation([
    number('principal', 'Initial principal', '1000'),
    number('contribution', 'Deposit per compounding period (optional)', '0'),
    number('rate', 'Nominal annual interest rate (%)', '5'),
    number('years', 'Term (years, in whole compounding periods)', '5'),
    choices('frequency', 'Compounding frequency', frequencies),
  ], 'balance = P × (1+r)^n + deposit × A, with A = [(1+r)^n − 1] ÷ r (or n at 0%). r is the annual rate divided by periods per year.', compoundInterest),
  'cagr-calculator': calculation([
    number('start', 'Starting value', '100'),
    number('end', 'Ending value', '150'),
    number('years', 'Elapsed years', '5'),
  ], 'CAGR = [(ending value ÷ starting value)^(1 ÷ years) − 1] × 100%.', values => {
    const start = decimal(values.start, 'starting value', Number.MIN_VALUE)
    const end = decimal(values.end, 'ending value', 0)
    const years = decimal(values.years, 'years', Number.MIN_VALUE)
    if (end === 0) return ['CAGR: -100% per year']
    const relativeChange = (end - start) / start
    const logRatio = Math.abs(relativeChange) < 0.5 ? Math.log1p(relativeChange) : Math.log(end) - Math.log(start)
    return [`CAGR: ${plainNumber(Math.expm1(logRatio / years) * 100)}% per year`]
  }),
  'loan-calculator': loanAction('Monthly payment', true),
  'emi-calculator': loanAction('Monthly installment', false),
  'simple-interest': moneyCalculation([
    number('principal', 'Principal', '1000'),
    number('rate', 'Annual interest rate (%)', '5'),
    number('term', 'Term', '3'),
    choices('unit', 'Term unit', timeUnits),
  ], 'interest = principal × annual rate × term in years. Months use 12 per year and days use 365 per year.', values => {
    const principal = amount(values.principal, 'principal')
    const rate = decimal(values.rate, 'annual interest rate', 0, 100) / 100
    const unit = selected(values.unit, timeUnits, 'term unit')
    const divisor = termsPerYear[unit]
    const years = decimal(values.term, 'term', 0, divisor * 100) / divisor
    const interest = principal * rate * years
    return [`Interest: ${money(interest)}`, `Final balance: ${money(principal + interest)}`]
  }),
  'sip-calculator': moneyCalculation([
    number('contribution', 'Monthly contribution', '100'),
    number('rate', 'Assumed nominal annual return (%)', '6'),
    number('months', 'Term (whole months)', '60'),
    choices('timing', 'Contribution timing', depositTimings),
  ], 'balance = deposit × [(1+r)^n − 1] ÷ r, or deposit × n at 0%. Start-of-month deposits multiply that balance by (1+r). r is the annual rate ÷ 12.', values => {
    const deposit = amount(values.contribution, 'monthly contribution')
    const rate = growthRate(values.rate, 'annual return') / 12
    const months = monthCount(values.months)
    const timing = selected(values.timing, depositTimings, 'contribution timing')
    const paid = deposit * months
    const growth = depositGrowth(deposit, rate, months, timing === 'Start of month' ? 1 : 0)
    return [
      `Final balance: ${money(paid + growth)}`,
      `Total contributions: ${money(paid)}`,
      `Growth: ${money(growth)}`,
      `Fixed-rate projection with deposits at the ${timing.toLowerCase()}.`,
    ]
  }),
  // Price ratios and purchasing power: https://www.bls.gov/cpi/factsheets/purchasing-power-constant-dollars.htm
  'inflation-calculator': moneyCalculation([
    number('amount', 'Amount in today’s money', '100'),
    number('rate', 'Assumed annual inflation rate (%)', '3'),
    number('years', 'Elapsed years', '10'),
  ], 'future cost = amount × (1 + annual inflation)^years. Future purchasing power of the same nominal amount = amount ÷ (1 + annual inflation)^years.', values => {
    const starting = amount(values.amount, 'amount')
    const rate = growthRate(values.rate, 'annual inflation rate')
    const years = decimal(values.years, 'years', 0, 100)
    const change = years * Math.log1p(rate)
    const futureCost = starting === 0 ? 0 : starting * Math.exp(change)
    const purchasingPower = starting === 0 ? 0 : starting * Math.exp(-change)
    return [`Future cost: ${money(futureCost)}`, `Purchasing power in today’s money: ${money(purchasingPower)}`]
  }),
  'savings-goal': moneyCalculation([
    number('initial', 'Current savings', '1000'),
    number('target', 'Target balance', '5000'),
    number('contribution', 'Monthly deposit', '200'),
    number('rate', 'Nominal annual interest rate (%)', '0'),
  ], 'months = round up [ln(1 + r × gap ÷ g) ÷ ln(1 + r)], with gap = target − current savings, g = monthly deposit + r × current savings, and r = annual rate ÷ 12. At 0%, use gap ÷ monthly deposit.', savingsGoal),
  // Doubling approximation: https://www.investor.gov/additional-resources/information/youth/teachers-classroom-resources/what-compound-interest
  'rule-of-72': calculation([
    number('rate', 'Annual growth rate (%)', '8'),
  ], 'estimated years = 72 ÷ rate in percent. Exact doubling time at a fixed annually compounded rate = ln(2) ÷ ln(1 + rate as a decimal).', values => {
    const rate = growthRate(values.rate, 'annual growth rate')
    if (rate <= 0) return ['No doubling at this rate.']
    return [
      `Rule of 72 estimate: ${plainNumber(0.72 / rate)} years`,
      `Exact annually compounded time: ${plainNumber(Math.LN2 / Math.log1p(rate))} years`,
    ]
  }),
  'mortgage-calculator': moneyCalculation([
    number('price', 'Home price', '300000'),
    number('downPayment', 'Down payment', '60000'),
    loanRateField,
    number('months', 'Term (whole months)', '360'),
    number('annualTaxes', 'Annual property tax (optional)', ''),
    number('annualInsurance', 'Annual homeowners insurance (optional)', ''),
    number('monthlyMortgageInsurance', 'Monthly mortgage insurance (optional)', ''),
    loanFeeField,
  ], `${loanFormula} Estimated monthly payment adds monthly property tax, homeowners insurance, and mortgage insurance.`, values => {
    const price = cents(amount(values.price, 'home price'))
    const down = cents(amount(values.downPayment, 'down payment'))
    if (price === 0 || down > price) throw new Error('Enter a positive home price and a down payment no greater than the home price.')
    const principal = price - down
    const { rate, months, fee } = fixedLoanTerms(values)
    const tax = cents(amount(values.annualTaxes, 'annual property tax', true) / 12)
    const insurance = cents(amount(values.annualInsurance, 'annual homeowners insurance', true) / 12)
    const mortgageInsurance = cents(amount(values.monthlyMortgageInsurance, 'monthly mortgage insurance', true))
    const { regular, final, interestPaid, totalPaid, installments } = amortize(principal, rate, months)
    return [
      `Financed principal: ${moneyFromCents(principal)}`,
      `Monthly principal and interest: ${moneyFromCents(regular)}`,
      ...(final === regular ? [] : [`Final principal and interest: ${moneyFromCents(final)}`]),
      `Monthly property tax: ${moneyFromCents(tax)}`,
      `Monthly homeowners insurance: ${moneyFromCents(insurance)}`,
      `Monthly mortgage insurance: ${moneyFromCents(mortgageInsurance)}`,
      `Estimated monthly payment: ${moneyFromCents(regular + tax + insurance + mortgageInsurance)}`,
      `Total interest: ${moneyFromCents(interestPaid)}`,
      `Total principal and interest: ${moneyFromCents(totalPaid)}`,
      `Down payment: ${moneyFromCents(down)}`,
      `Upfront fees: ${moneyFromCents(fee)}`,
      `Total upfront cash: ${moneyFromCents(down + fee)}`,
      loanRounding,
      ...schedule(installments),
    ]
  }),
  'fuel-cost-calculator': moneyCalculation([
    choices('unit', 'Fuel economy unit (sets distance and fuel units)', fuelUnits),
    number('distance', 'Trip distance (km for liters, mi for gallons)', '250'),
    number('economy', 'Fuel economy in the selected unit', '8'),
    number('price', 'Fuel price per liter or selected gallon', '1.50'),
  ], 'fuel used = distance × economy ÷ 100 for L/100 km, or distance ÷ economy for distance per liter or gallon. Trip cost = fuel used × price per fuel unit.', values => {
    const unit = selected(values.unit, fuelUnits, 'fuel economy unit')
    const measure = fuelMeasures[unit]
    const distance = decimal(values.distance, 'trip distance', 0, 1e9)
    const economy = decimal(values.economy, 'fuel economy', 1e-6, 1e6)
    const price = amount(values.price, `price per ${measure.volume}`)
    const volume = unit === 'L/100 km' ? distance * economy / 100 : distance / economy
    return [
      `Trip distance: ${plainNumber(distance)} ${measure.distance}`,
      `Fuel used: ${plainNumber(volume)} ${measure.volume}`,
      `Trip cost: ${money(volume * price)}`,
    ]
  }),
  'electricity-cost-calculator': moneyCalculation([
    number('watts', 'Power (W)', '1500'),
    number('hours', 'Hours of use per day', '2'),
    number('rate', 'Electricity price per kWh', '0.20'),
  ], 'energy (kWh) = watts ÷ 1000 × hours per day × days. Cost = energy × price per kWh.', values => {
    const watts = decimal(values.watts, 'power in watts', 0, 1e9)
    const hours = decimal(values.hours, 'hours per day', 0, 24)
    const rate = amount(values.rate, 'price per kWh')
    const daily = watts * hours / 1000
    const usage = (days: number) => `${plainNumber(daily * days)} kWh · ${money(daily * days * rate)}`
    return [
      `Daily: ${usage(1)}`,
      `Monthly (30 days): ${usage(30)}`,
      `Yearly (365 days): ${usage(365)}`,
      'Costs use the entered price for every kWh of estimated use.',
    ]
  }),
  'pace-calculator': calculation([
    choices('mode', 'Calculate', paceModes),
    choices('unit', 'Distance unit', distanceUnits),
    number('distance', 'Distance (for pace or time)', '5'),
    text('time', 'Elapsed time (for pace or distance, M:SS or H:MM:SS)', '25:00'),
    text('pace', 'Pace per unit (for time or distance, M:SS or H:MM:SS)', '5:00'),
  ], 'pace = time ÷ distance. Time = pace × distance. Distance = time ÷ pace. Speed = distance ÷ time in hours.', runningPace),
}
