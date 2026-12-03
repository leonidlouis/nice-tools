import { Temporal } from '@js-temporal/polyfill'
import { boundedInteger, choices, type ToolAction, type ToolField } from './tool-action-types'

const text = (name: string, label: string, initial?: string): ToolField => ({ name, label, kind: 'text', initial })
const number = (name: string, label: string, initial: string): ToolField => ({ name, label, kind: 'number', initial })
const fields = [text('start', 'Start date (YYYY-MM-DD)'), text('end', 'End date (YYYY-MM-DD)')]
const isoDate = /^\d{4}-\d{2}-\d{2}$/u

function action(fieldList: readonly ToolField[], calculate: (values: Record<string, string>) => string): ToolAction {
  return { fields: fieldList, run: ({ values }) => ({ text: calculate(values), extension: 'txt' }) }
}

function plainDate(value: string | undefined, label: string): Temporal.PlainDate {
  const clean = value?.trim() ?? ''
  if (!isoDate.test(clean)) throw new Error(`Enter ${label.toLowerCase()} using YYYY-MM-DD.`)
  try {
    return Temporal.PlainDate.from(clean)
  } catch {
    throw new Error(`${label} is not a calendar date.`)
  }
}

function weekdays(start: Temporal.PlainDate, end: Temporal.PlainDate, includeEnd: boolean, holidays: Set<string>) {
  const days = start.until(end, { largestUnit: 'day' }).days + (includeEnd ? 1 : 0)
  if (days < 0 || Temporal.PlainDate.compare(start, end) > 0) throw new Error('The end date must be on or after the start date.')
  const weeks = Math.floor(days / 7)
  let result = weeks * 5
  for (let offset = 0; offset < days % 7; offset++) {
    if ((start.dayOfWeek - 1 + offset) % 7 < 5) result++
  }
  const exclusiveEnd = start.add({ days })
  for (const holiday of holidays) {
    const day = plainDate(holiday, 'Holiday')
    if (day.dayOfWeek <= 5 && Temporal.PlainDate.compare(day, start) >= 0 && Temporal.PlainDate.compare(day, exclusiveEnd) < 0) {
      result--
    }
  }
  return result
}

const parseExactMoment = (input: string, zone: string, mode?: string) => {
  const value = input.trim()
  if (!value) throw new Error('Enter an ISO date and time.')
  if (/(?:[zZ]|[+-]\d{2}:?\d{2})$/u.test(value) && value.includes('T')) return Temporal.Instant.from(value)
  const local = isoDate.test(value) ? Temporal.PlainDate.from(value).toPlainDateTime() : Temporal.PlainDateTime.from(value)
  const disambiguation = mode === 'earlier' || mode === 'later' ? mode : 'reject'
  try {
    return local.toZonedDateTime(zone, { disambiguation }).toInstant()
  } catch {
    const supported = new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone
    throw new Error(`Time is ambiguous or missing during a daylight-saving transition in ${supported}. Choose earlier or later, or add an ISO offset.`)
  }
}

const durationFields = [
  text('first', 'First duration', '1h 30m'),
  text('second', 'Second duration', '2:20:00'),
  choices('operation', 'Operation', ['Add', 'Subtract']),
]
const secondFactors = { d: 86400, h: 3600, m: 60, s: 1 }

export function durationSeconds(value: string) {
  const input = value.trim()
  if (!input) return 0
  if (/^[+-]?P/iu.test(input)) {
    const duration = Temporal.Duration.from(input.toUpperCase())
    if (duration.years || duration.months || duration.weeks) {
      throw new Error('Use days, hours, minutes, or seconds in the duration.')
    }
    return duration.total('seconds')
  }
  const sign = input.startsWith('-') ? -1 : 1
  const unsigned = input.replace(/^[+-]/u, '')
  if (/^\d+(?:\.\d+)?$/u.test(unsigned)) return sign * Number(unsigned)

  const clock = /^(\d+):([0-5]?\d)(?::([0-5]?\d(?:\.\d+)?))?$/u.exec(unsigned)
  if (clock) return sign * (Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3] ?? 0))

  const parts = [...unsigned.matchAll(/(\d+(?:\.\d+)?)\s*([dhms])/giu)]
  if (parts.length && unsigned.replace(/(\d+(?:\.\d+)?)\s*([dhms])/giu, '').trim() === '') {
    const factors: Readonly<Record<string, number>> = secondFactors
    return sign * parts.reduce((total, [, count, unit]) => total + Number(count) * factors[unit.toLowerCase()], 0)
  }
  throw new Error('Use a duration such as 1h 30m, 2:20:00, or PT45M.')
}

export function formatDurationClock(milliseconds: number) {
  if (!Number.isSafeInteger(milliseconds)) throw new Error('The duration is outside the supported range.')
  const absolute = Math.abs(milliseconds)
  const hours = Math.floor(absolute / 3600000)
  const minutes = Math.floor((absolute % 3600000) / 60000)
  const seconds = Math.floor((absolute % 60000) / 1000)
  const fraction = absolute % 1000
  const clock = [hours, minutes, seconds].map(piece => String(piece).padStart(2, '0')).join(':')
  return `${milliseconds < 0 ? '-' : ''}${clock}${fraction ? `.${String(fraction).padStart(3, '0')}` : ''}`
}

function durations(values: Record<string, string>) {
  const first = durationSeconds(values.first ?? '1h 30m')
  const second = durationSeconds(values.second ?? '2:20:00')
  const milliseconds = Math.round(1000 * (values.operation === 'Subtract' ? first - second : first + second))
  const clock = formatDurationClock(milliseconds)
  const duration = Temporal.Duration.from({ milliseconds }).round({ largestUnit: 'hour', smallestUnit: 'millisecond' })
  return `${clock}\n${milliseconds / 1000} seconds\n${duration.toString()}`
}

export const dateActions: Record<string, ToolAction> = {
  'date-difference': action(fields, values => {
    const start = plainDate(values.start, 'Start date')
    const end = plainDate(values.end, 'End date')
    const days = start.until(end, { largestUnit: 'day' }).days
    const business = days < 0 ? -weekdays(end, start, false, new Set()) : weekdays(start, end, false, new Set())
    const absolute = Math.abs(days)
    return `${days} calendar days\n${days < 0 ? '-' : ''}${Math.floor(absolute / 7)} weeks, ${absolute % 7} days\n${business} business days (Monday–Friday)`
  }),
  'timezone-converter': action([
    text('input', 'Local date and time (YYYY-MM-DDTHH:mm)'),
    text('from', 'Source IANA timezone', 'UTC'),
    text('to', 'Target IANA timezone', 'Asia/Jakarta'),
    choices('disambiguation', 'Daylight-saving transitions', ['reject', 'earlier', 'later']),
  ], values => {
    const instant = parseExactMoment(values.input ?? '', values.from || 'UTC', values.disambiguation)
    return `${instant.toZonedDateTimeISO(values.from || 'UTC')}\n${instant.toZonedDateTimeISO(values.to || 'Asia/Jakarta')}\nUTC: ${instant}`
  }),
  'world-clock': action([
    { name: 'zones', label: 'IANA timezones (comma or newline separated)', kind: 'textarea', initial: 'UTC\nAsia/Jakarta\nEurope/London\nAmerica/New_York' },
  ], values => {
    const zones = [...new Set((values.zones ?? 'UTC').split(/[,\n]/u).map(zone => zone.trim()).filter(Boolean))]
    if (!zones.length || zones.length > 12) throw new Error('Enter 1 to 12 timezones.')
    const instant = Temporal.Now.instant()
    return zones.map(zone => instant.toZonedDateTimeISO(zone).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' }) + ` · ${zone}`).join('\n')
  }),
  'week-number': action([text('start', 'Date (YYYY-MM-DD)')], values => {
    const date = values.start ? plainDate(values.start, 'Date') : Temporal.Now.plainDateISO()
    const monday = date.subtract({ days: date.dayOfWeek - 1 })
    return `${date.yearOfWeek}-W${String(date.weekOfYear).padStart(2, '0')}\nDay of year: ${date.dayOfYear}\n${monday} to ${monday.add({ days: 6 })}`
  }),
  'iso-8601-formatter': action([
    text('input', 'ISO date and time or Unix timestamp with ms or s suffix'),
    text('zone', 'Timezone for a date without offset', 'UTC'),
  ], values => {
    const raw = values.input?.trim() ?? ''
    const epoch = /^(-?\d+)(?:\s*(ms|s))$/iu.exec(raw)
    const point = epoch
      ? Temporal.Instant.fromEpochMilliseconds(Number(epoch[1]) * (epoch[2].toLowerCase() === 's' ? 1000 : 1))
      : parseExactMoment(raw, values.zone || 'UTC')
    const date = new Date(point.epochMilliseconds)
    return `ISO 8601: ${point.toString()}\nRFC 2822: ${date.toUTCString().replace('GMT', '+0000')}\nUnix seconds: ${point.epochMilliseconds / 1000}\nUnix milliseconds: ${point.epochMilliseconds}`
  }),
  'relative-time': action([
    text('input', 'ISO date and time'),
    text('reference', 'Reference time (optional, defaults to now)'),
    text('zone', 'IANA timezone', 'UTC'),
  ], values => {
    const zone = values.zone || 'UTC'
    const moment = parseExactMoment(values.input ?? '', zone)
    const reference = values.reference?.trim() ? parseExactMoment(values.reference, zone) : Temporal.Now.instant()
    const seconds = (moment.epochMilliseconds - reference.epochMilliseconds) / 1000
    const sizes = [31536000, 2592000, 604800, 86400, 3600, 60, 1]
    const intervals = ['year', 'month', 'week', 'day', 'hour', 'minute', 'second'] as const
    const index = Math.max(0, sizes.findIndex(size => Math.abs(seconds) >= size))
    const selected = Math.abs(seconds) < 1 ? sizes.length - 1 : index
    return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(Math.round(seconds / sizes[selected]), intervals[selected])
  }),
  'working-days': action([
    ...fields,
    { name: 'holidays', label: 'Holiday dates (comma or newline separated)', kind: 'textarea' },
    { name: 'includeEnd', label: 'Include the end date', kind: 'checkbox' },
  ], values => {
    const holidays = new Set((values.holidays ?? '').split(/[,\n]/u).map(part => part.trim()).filter(Boolean))
    const count = weekdays(plainDate(values.start, 'Start date'), plainDate(values.end, 'End date'), values.includeEnd === 'true', holidays)
    return `${count} business days\nMonday–Friday, start included, end ${values.includeEnd === 'true' ? 'included' : 'excluded'}.`
  }),
  'add-days': action([
    text('start', 'Start date (YYYY-MM-DD)'),
    number('days', 'Days to add (use a negative number to subtract)', '7'),
  ], values => plainDate(values.start, 'Start date').add({ days: boundedInteger(values.days, 7, -366000, 366000) }).toString()),
  'age-calculator': action([
    text('start', 'Birth date (YYYY-MM-DD)'),
    text('end', 'Age on date (optional, defaults to today)'),
  ], values => {
    const birth = plainDate(values.start, 'Birth date')
    const today = values.end ? plainDate(values.end, 'Age on date') : Temporal.Now.plainDateISO()
    if (Temporal.PlainDate.compare(birth, today) > 0) throw new Error('Birth date must be on or before the age date.')
    const age = birth.until(today, { largestUnit: 'year' })
    const currentBirthday = birth.with({ year: today.year }, { overflow: 'constrain' })
    const next = Temporal.PlainDate.compare(currentBirthday, today) < 0
      ? birth.with({ year: today.year + 1 }, { overflow: 'constrain' })
      : currentBirthday
    return `${age.years} years, ${age.months} months, ${age.days} days\nNext birthday: ${next}\nDays until birthday: ${today.until(next).days}`
  }),
  'duration-calculator': action(durationFields, durations),
  'time-calculator': action(durationFields, durations),
}
