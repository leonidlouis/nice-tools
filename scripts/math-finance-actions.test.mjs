import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const folder = mkdtempSync(join(tmpdir(), 'math-finance-actions-'))
const outfile = join(folder, 'actions.mjs')
after(() => rmSync(folder, { recursive: true, force: true }))
await build({
  entryPoints: ['src/lib/math-finance-actions.ts'],
  bundle: true,
  outfile,
  format: 'esm',
  platform: 'node',
})
const { mathFinanceActions } = await import(pathToFileURL(outfile).href)

async function run(slug, values) {
  const action = mathFinanceActions[slug]
  assert.ok(action, `Missing action for ${slug}`)
  const output = await action.run({ values, files: {} })
  return output.text
}

test('scientific expressions use math precedence, right-associative powers and factorials', async () => {
  const cases = [
    ['-2^2 + 2^3^2 / 2 + 3!', '258'],
    ['2^-3', '0.125'],
    ['sqrt(16) + ln(e) + log(100) + log2(8) + abs(-3) + 1e-2', '13.01'],
    ['(-2)^2 + (2 + 3) * 4', '24'],
  ]
  for (const [expression, expected] of cases) {
    assert.ok((await run('scientific-calculator', { expression, angle: 'Radians' })).startsWith(`Result: ${expected}\n`))
  }
})

test('scientific trigonometry handles degrees and radians', async () => {
  assert.match(await run('scientific-calculator', { expression: 'sin(90) + acos(0)', angle: 'Degrees' }), /^Result: 91\n/)
  assert.match(await run('scientific-calculator', { expression: 'sin(π / 2)', angle: 'Radians' }), /^Result: 1\n/)
})

test('scientific expressions reject unsupported syntax, invalid domains and oversized inputs', async () => {
  for (const expression of ['sin(1, 2)', 'Math.sin(1)', '2(3)', 'sin.constructor', '2 3', '1 +', '']) {
    await assert.rejects(run('scientific-calculator', { expression, angle: 'Radians' }), /expression|function|expected/i)
  }
  for (const expression of ['1/0', 'sqrt(-1)', '171!', '(-2)!', 'tan(pi/2)']) {
    await assert.rejects(run('scientific-calculator', { expression, angle: 'Radians' }), /zero|defined|factorial|real|range/i)
  }
  await assert.rejects(run('scientific-calculator', { expression: '('.repeat(70) + '2' + ')'.repeat(70) }), /nesting/i)
  await assert.rejects(run('scientific-calculator', { expression: '1+'.repeat(260) + '1' }), /512 characters/)
})

test('average reports count, sum and mean without losing a small summand', async () => {
  const result = await run('average-calculator', { numbers: '1e16, 1\n-1e16' })
  assert.match(result, /Count: 3\nSum: 1\nMean: 0\.333333333333\n/)
  await assert.rejects(run('average-calculator', { numbers: '' }), /enter/i)
  await assert.rejects(run('average-calculator', { numbers: '1, , 2' }), /enter/i)
})

test('weighted average accounts for unequal and zero weights and validates the lists', async () => {
  const values = { numbers: '10,20,900', weights: '1 3 0' }
  assert.match(await run('weighted-average', values), /^Weighted mean: 17\.5\n/)
  await assert.rejects(run('weighted-average', { ...values, weights: '0,0,0' }), /positive weight/)
  await assert.rejects(run('weighted-average', { ...values, weights: '1,2' }), /weight for each/)
  await assert.rejects(run('weighted-average', { ...values, weights: '-1,3,0' }), /supported range/)
})

test('GCD and LCM preserve large integers, signed inputs and zeros', async () => {
  assert.match(await run('gcd-lcm', { numbers: '9007199254740993, -6, 9' }), /GCD: 3\nLCM: 54043195528445958/)
  assert.match(await run('gcd-lcm', { numbers: '0, 0, -12' }), /GCD: 12\nLCM: 0/)
  assert.match(await run('gcd-lcm', { numbers: '0, 0' }), /GCD: 0\nLCM: 0/)
  await assert.rejects(run('gcd-lcm', { numbers: '4.2, 6' }), /integer/)
})

test('fraction operations reduce exactly and normalize signs', async () => {
  const cases = [
    ['Add', '1/3', '1/6', '1/2'],
    ['Subtract', '9007199254740993/2', '9007199254740991/2', '1'],
    ['Multiply', '2/-5', '15/4', '-3/2'],
    ['Divide', '3/4', '-2/5', '-15/8'],
    ['Add', '-1/3', '1/3', '0'],
  ]
  for (const [operation, first, second, expected] of cases) {
    assert.ok((await run('fraction-calculator', { first, second, operation })).startsWith(`Result: ${expected}\n`))
  }
  await assert.rejects(run('fraction-calculator', { first: '1/0', second: '2' }), /denominator.*zero/)
  await assert.rejects(run('fraction-calculator', { first: '3/4', second: '0/5', operation: 'Divide' }), /divide by zero/)
})

test('exponent calculates powers and real nth roots', async () => {
  assert.match(await run('exponent-calculator', { base: '2', exponent: '-3', operation: 'Power' }), /^Result: 0\.125\n/)
  assert.match(await run('exponent-calculator', { base: '-27', exponent: '3', operation: 'Root' }), /^Result: -3\n/)
  await assert.rejects(run('exponent-calculator', { base: '-4', exponent: '2', operation: 'Root' }), /odd/)
  await assert.rejects(run('exponent-calculator', { base: '4', exponent: '0', operation: 'Root' }), /positive integer/)
})

test('logarithm handles arbitrary and natural bases and rejects invalid domains', async () => {
  assert.match(await run('logarithm-calculator', { value: '81', base: '3' }), /^Result: 4\n/)
  assert.match(await run('logarithm-calculator', { value: '8', base: '2' }), /^Result: 3\n/)
  assert.match(await run('logarithm-calculator', { value: '1', base: 'e' }), /^Result: 0\n/)
  await assert.rejects(run('logarithm-calculator', { value: '10', base: '1' }), /differ from 1/)
  await assert.rejects(run('logarithm-calculator', { value: '0', base: '2' }), /range/)
})

test('modulo and truncated remainder distinguish opposite signs and exact integer quotients', async () => {
  const dividend = '-9007199254740995'
  assert.match(await run('modulo-calculator', { dividend, divisor: '3' }), /mod 3 = 1\nMath, Python and Excel: 1\nJavaScript, C and Java: -2\nQuotient, rounded down: -3002399751580332/)
  assert.match(await run('modulo-calculator', { dividend: '5', divisor: '-3' }), /^5 mod -3 = -1\n[^]*JavaScript, C and Java: 2\nQuotient, rounded down: -2\n/)
  assert.match(await run('modulo-calculator', { dividend: '0.3', divisor: '0.1' }), /^0\.3 mod 0\.1 = 0\nQuotient, rounded down: 3\n/)
  assert.match(await run('modulo-calculator', { dividend: '1e3', divisor: '7' }), /^1000 mod 7 = 6\n/)
  await assert.rejects(run('modulo-calculator', { dividend, divisor: '0' }), /nonzero divisor/)
})

test('quadratic solver handles distinct, repeated, complex and linear roots', async () => {
  const cases = [
    [['1', '-3', '2'], /Roots: 1, 2/],
    [['1', '2', '1'], /Repeated root: -1/],
    [['1', '2', '5'], /Roots: -1 \+ 2i, -1 - 2i/],
    [['0', '2', '-6'], /Linear root: 3/],
    [['0', '0', '0'], /Every real number is a solution/],
    [['0', '0', '4'], /No solution/],
    [['1', '100000000', '1'], /Roots: -100000000, -1e-8/],
    [['1e200', '-2e200', '1e200'], /Repeated root: 1/],
    [['1e-200', '-2e-200', '1e-200'], /Repeated root: 1/],
    [['1', '1e-200', '0'], /Roots: -1e-200, 0/],
  ]
  for (const [[a, b, c], expected] of cases) assert.match(await run('quadratic-solver', { a, b, c }), expected)
})

test('compound interest applies deposits at period end and reports yearly balances', async () => {
  const values = { principal: '1000', contribution: '100', rate: '10', years: '2', frequency: 'Annually' }
  const annual = await run('compound-interest', values)
  assert.match(annual, /Final balance: 1420\.00\nPrincipal and deposits: 1200\.00\nInterest earned: 220\.00/)
  assert.match(annual, /Year\tBalance\n1\t1200\.00\n2\t1420\.00/)
  const monthly = await run('compound-interest', { ...values, rate: '12', years: '0.25', frequency: 'Monthly' })
  assert.match(monthly, /Final balance: 1333\.31\nPrincipal and deposits: 1300\.00\nInterest earned: 33\.31/)
  assert.match(await run('compound-interest', { ...values, rate: '0' }), /Final balance: 1200\.00/)
  await assert.rejects(run('compound-interest', { ...values, years: '0.25' }), /whole number of compounding periods/)
  await assert.rejects(run('compound-interest', { ...values, frequency: 'Weekly' }), /valid compounding frequency/)
})

test('CAGR annualizes growth and handles a complete loss', async () => {
  const values = { start: '100', end: '121', years: '2' }
  assert.match(await run('cagr-calculator', values), /^CAGR: 10% per year/)
  assert.match(await run('cagr-calculator', { ...values, end: '81' }), /^CAGR: -10% per year/)
  assert.match(await run('cagr-calculator', { ...values, end: '0' }), /^CAGR: -100% per year/)
  await assert.rejects(run('cagr-calculator', { ...values, years: '0' }), /years/)
  await assert.rejects(run('cagr-calculator', { ...values, start: '' }), /starting value/)
})

test('simple interest supports time units, zero rates and half-cent rounding', async () => {
  const values = { principal: '1000', rate: '6', term: '6', unit: 'Months' }
  assert.match(await run('simple-interest', values), /Interest: 30\.00\nFinal balance: 1030\.00/)
  assert.match(await run('simple-interest', { ...values, term: '365', unit: 'Days' }), /Interest: 60\.00/)
  assert.match(await run('simple-interest', { ...values, rate: '0' }), /Interest: 0\.00/)
  assert.match(await run('simple-interest', { principal: '100', rate: '0.005', term: '1', unit: 'Years' }), /Interest: 0\.01\nFinal balance: 100\.01/)
})

test('loan schedule adjusts the final payment and accounts for interest and upfront fees', async () => {
  const values = { principal: '1200', rate: '12', months: '2', fee: '50' }
  const result = await run('loan-calculator', values)
  assert.match(result, /Financed principal: 1200\.00\nMonthly payment: 609\.01\nFinal payment: 609\.02/)
  assert.match(result, /Total interest: 18\.03\nTotal loan payments: 1218\.03\nUpfront fees: 50\.00\nTotal paid including fees: 1268\.03/)
  assert.match(result, /1\t609\.01\t597\.01\t12\.00\t602\.99/)
  assert.match(result, /2\t609\.02\t602\.99\t6\.03\t0\.00/)
  const zero = await run('loan-calculator', { principal: '100', rate: '0', months: '3' })
  assert.match(zero, /Monthly payment: 33\.33\nFinal payment: 33\.34\nTotal interest: 0\.00/)
  await assert.rejects(run('loan-calculator', { ...values, months: '1.5' }), /whole number of months/)
  await assert.rejects(run('loan-calculator', { ...values, rate: '' }), /annual interest rate/)
})

test('EMI uses the same fixed principal and interest payment with a stable tiny-rate limit', async () => {
  assert.match(await run('emi-calculator', { principal: '1200', rate: '0.00000000001', months: '3' }), /Monthly installment: 400\.00\nTotal interest: 0\.00/)
  assert.match(await run('emi-calculator', { principal: '1200', rate: '12', months: '2' }), /Monthly installment: 609\.01/)
})

test('mortgage matches the CFPB fixed-rate example and itemizes escrow and cash paid upfront', async () => {
  const cfpb = await run('mortgage-calculator', { price: '100000', downPayment: '0', rate: '4', months: '360' })
  assert.match(cfpb, /Monthly principal and interest: 477\.42/)
  assert.match(cfpb, /360\t[0-9.]+\t[0-9.]+\t[0-9.]+\t0\.00/)
  const values = { price: '120000', downPayment: '20000', rate: '0', months: '120', annualTaxes: '1200', annualInsurance: '600', monthlyMortgageInsurance: '25', fee: '2000' }
  const result = await run('mortgage-calculator', values)
  assert.match(result, /Financed principal: 100000\.00\nMonthly principal and interest: 833\.33/)
  assert.match(result, /Monthly property tax: 100\.00\nMonthly homeowners insurance: 50\.00\nMonthly mortgage insurance: 25\.00\nEstimated monthly payment: 1008\.33/)
  assert.match(result, /Down payment: 20000\.00\nUpfront fees: 2000\.00\nTotal upfront cash: 22000\.00/)
  await assert.rejects(run('mortgage-calculator', { ...values, downPayment: '125000' }), /down payment.*price/i)
})

test('SIP distinguishes beginning and end of month deposits and invested principal', async () => {
  const values = { contribution: '100', rate: '12', months: '2', timing: 'End of month' }
  assert.match(await run('sip-calculator', values), /Final balance: 201\.00\nTotal contributions: 200\.00\nGrowth: 1\.00/)
  assert.match(await run('sip-calculator', { ...values, timing: 'Start of month' }), /Final balance: 203\.01\nTotal contributions: 200\.00\nGrowth: 3\.01/)
  assert.match(await run('sip-calculator', { ...values, rate: '0' }), /Final balance: 200\.00/)
  assert.match(await run('sip-calculator', { ...values, rate: '-12' }), /Growth: -1\.00/)
})

test('reported earnings retain half-cent ties alongside a larger principal', async () => {
  const compound = await run('compound-interest', { principal: '1000', rate: '0.0005', years: '1' })
  assert.match(compound, /Final balance: 1000\.01\nPrincipal and deposits: 1000\.00\nInterest earned: 0\.01/)
  const sip = await run('sip-calculator', { contribution: '0.50', rate: '12', months: '2' })
  assert.match(sip, /Final balance: 1\.01\nTotal contributions: 1\.00\nGrowth: 0\.01/)
})

test('inflation shows both future prices and purchasing power at the entered rate', async () => {
  const values = { amount: '100', rate: '10', years: '2' }
  assert.match(await run('inflation-calculator', values), /Future cost: 121\.00\nPurchasing power in today’s money: 82\.64/)
  assert.match(await run('inflation-calculator', { ...values, rate: '0' }), /Future cost: 100\.00\nPurchasing power in today’s money: 100\.00/)
  assert.match(await run('inflation-calculator', { ...values, rate: '-10' }), /Future cost: 81\.00/)
  await assert.rejects(run('inflation-calculator', { ...values, rate: '-100' }), /greater than -100%/)
})

test('savings goal rounds up to a whole deposit month and handles unreachable or met goals', async () => {
  const values = { initial: '1000', target: '1333.31', contribution: '100', rate: '12' }
  assert.match(await run('savings-goal', values), /Time to goal: 3 months\nProjected balance: 1333\.31/)
  assert.match(await run('savings-goal', { ...values, target: '1333.32' }), /Time to goal: 4 months/)
  assert.match(await run('savings-goal', { ...values, initial: '0', contribution: '0.01', target: '0.07', rate: '0' }), /Time to goal: 7 months/)
  assert.match(await run('savings-goal', { ...values, target: '1010', contribution: '0' }), /Time to goal: 1 month\n/)
  assert.match(await run('savings-goal', { ...values, target: '1000' }), /Time to goal: 0 months/)
  assert.match(await run('savings-goal', { ...values, contribution: '0', rate: '0' }), /Goal is unreachable/)
  assert.match(await run('savings-goal', { initial: '100', target: '1000', contribution: '10', rate: '-12' }), /Goal is unreachable/)
})

test('Rule of 72 is an estimate and a nonpositive rate never doubles the principal', async () => {
  assert.match(await run('rule-of-72', { rate: '8' }), /Rule of 72 estimate: 9 years\nExact annually compounded time: 9\.006/)
  for (const rate of ['0', '-5']) assert.match(await run('rule-of-72', { rate }), /No doubling/)
})

test('fuel cost applies the chosen distance and fuel units', async () => {
  const values = { distance: '250', economy: '8', price: '1.50' }
  const metric = await run('fuel-cost-calculator', { ...values, unit: 'L/100 km' })
  assert.match(metric, /Trip distance: 250 km\nFuel used: 20 L\nTrip cost: 30\.00/)
  assert.match(await run('fuel-cost-calculator', { ...values, economy: '12.5', unit: 'km/L' }), /Fuel used: 20 L\nTrip cost: 30\.00/)
  const miles = { ...values, distance: '300', economy: '25', price: '3.50' }
  assert.match(await run('fuel-cost-calculator', { ...miles, unit: 'mi/US gal' }), /Trip distance: 300 mi\nFuel used: 12 US gal\nTrip cost: 42\.00/)
  assert.match(await run('fuel-cost-calculator', { ...miles, unit: 'mi/imp gal' }), /Fuel used: 12 imp gal/)
  await assert.rejects(run('fuel-cost-calculator', { ...values, economy: '0' }), /fuel economy/)
  await assert.rejects(run('fuel-cost-calculator', { ...values, unit: 'gal/mi' }), /fuel economy unit/)
})

test('electricity cost uses kWh and the stated day counts', async () => {
  const values = { watts: '1500', hours: '2', rate: '0.20' }
  const result = await run('electricity-cost-calculator', values)
  assert.match(result, /Daily: 3 kWh · 0\.60\nMonthly \(30 days\): 90 kWh · 18\.00\nYearly \(365 days\): 1095 kWh · 219\.00/)
  assert.match(await run('electricity-cost-calculator', { ...values, rate: '0' }), /Daily: 3 kWh · 0\.00/)
  await assert.rejects(run('electricity-cost-calculator', { ...values, hours: '25' }), /hours per day/)
  await assert.rejects(run('electricity-cost-calculator', { ...values, rate: '' }), /price per kWh/)
})

test('running pace computes pace, time, distance, speed and race predictions in the chosen unit', async () => {
  const metric = await run('pace-calculator', { mode: 'Find pace', unit: 'km', distance: '5', time: '25:00' })
  assert.match(metric, /Distance: 5 km\nTime: 25:00\nPace: 5:00 \/km\nSpeed: 12 km\/h/)
  assert.match(metric, /Half marathon \(21\.0975 km\): 1:45:29\nMarathon \(42\.195 km\): 3:30:59/)
  const miles = await run('pace-calculator', { mode: 'Find time', unit: 'mi', distance: '10', pace: '8:00' })
  assert.match(miles, /Distance: 10 mi\nTime: 1:20:00\nPace: 8:00 \/mi\nSpeed: 7\.5 mi\/h/)
  assert.match(miles, /5 km: 24:51/)
  const distance = await run('pace-calculator', { mode: 'Find distance', unit: 'km', time: '1:20:00', pace: '8:00' })
  assert.match(distance, /Distance: 10 km\nTime: 1:20:00\nPace: 8:00 \/km/)
  assert.match(await run('pace-calculator', { mode: 'Find time', unit: 'km', distance: '1', pace: '4:59.9' }), /Time: 5:00/)
  await assert.rejects(run('pace-calculator', { mode: 'Find pace', unit: 'km', distance: '1', time: '4:60' }), /M:SS/)
  await assert.rejects(run('pace-calculator', { mode: 'Find pace', unit: 'km', distance: '1', time: '0:00' }), /greater than zero/)
})

test('each action can run immediately using its workspace field defaults', async () => {
  for (const [slug, action] of Object.entries(mathFinanceActions)) {
    const values = Object.fromEntries(action.fields.map(field => [field.name, field.initial ?? '']))
    const output = await run(slug, values)
    assert.match(output, /\nFormula: .+/, slug)
  }
})
