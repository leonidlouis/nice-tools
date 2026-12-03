import { durationSeconds, formatDurationClock } from './date-tool-actions'
import { choices, type ToolAction, type ToolField } from './tool-action-types'
import { decimal, plainNumber as number } from './unit-tool-actions'

const field = (name: string, label: string, initial: string, kind: ToolField['kind'] = 'number'): ToolField => ({ name, label, initial, kind })
const output = (...lines: string[]) => ({ text: lines.join('\n') })
const positive = (raw: string | undefined, label: string, max = 1_000_000_000) => decimal(raw, label, 0.000001, max)
const nonnegative = (raw: string | undefined, label: string, max = 1_000_000_000) => decimal(raw, label, 0, max)
const duration = (seconds: number) => formatDurationClock(Math.round(seconds * 1000))

function whole(raw: string | undefined, label: string, min: number, max: number) {
  const n = decimal(raw, label, min, max)
  if (!Number.isInteger(n)) throw new Error(`Enter a whole number for ${label}.`)
  return n
}

function inputRows(input: string | undefined, label: string) {
  if (!input?.trim()) throw new Error(`Enter ${label}.`)
  if (input.length > 20_000) throw new Error('Enter up to 20,000 characters.')
  const rows = input.trim().split(/\r?\n/u).map(line => line.trim()).filter(Boolean)
  if (rows.length > 500) throw new Error('Enter up to 500 rows.')
  return rows
}

function mediaSeconds(input: string | undefined) {
  const raw = input?.trim() ?? ''
  const clock = /^\d+:\d{2}(?:\.\d+)?$/u.test(raw) ? `0:${raw}` : raw
  const seconds = durationSeconds(clock)
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 31_536_000) {
    throw new Error('Enter a positive duration up to one year.')
  }
  return seconds
}

const frameRates: Record<string, { rate: number; nominal: number; drop?: number }> = {
  '23.976': { rate: 24_000 / 1001, nominal: 24 },
  '24': { rate: 24, nominal: 24 },
  '25': { rate: 25, nominal: 25 },
  '29.97': { rate: 30_000 / 1001, nominal: 30, drop: 2 },
  '30': { rate: 30, nominal: 30 },
  '50': { rate: 50, nominal: 50 },
  '59.94': { rate: 60_000 / 1001, nominal: 60, drop: 4 },
  '60': { rate: 60, nominal: 60 },
}
const two = (n: number) => String(n).padStart(2, '0')

function timecodeFrames(input: string, fps: number, drop: number) {
  if (/^\d+$/u.test(input)) return whole(input, 'frame number', 0, 1_000_000_000)
  const match = /^(\d{2,}):([0-5]\d):([0-5]\d)([:;])(\d\d)$/u.exec(input)
  if (!match) throw new Error('Enter a frame number or timecode such as 00:01:23:12.')
  const [, hourText, minuteText, secondText, separator, frameText] = match
  const hours = whole(hourText, 'hours', 0, 100_000)
  const minute = Number(minuteText)
  const second = Number(secondText)
  const frame = Number(frameText)
  if (separator !== (drop ? ';' : ':')) throw new Error(drop ? 'Use a semicolon before the frame for drop-frame timecode.' : 'Use colons for non-drop timecode.')
  if (frame >= fps) throw new Error(`The frame field must be between 00 and ${two(fps - 1)}.`)
  if (drop && minute % 10 !== 0 && second === 0 && frame < drop) {
    throw new Error(`Drop-frame skips labels 00 through ${two(drop - 1)} at the start of this minute.`)
  }
  const minutes = hours * 60 + minute
  const nominal = (minutes * 60 + second) * fps + frame
  const frames = nominal - drop * (minutes - Math.floor(minutes / 10))
  if (frames > 1_000_000_000) throw new Error('Enter a timecode up to one billion frames.')
  return frames
}

function frameTimecode(frames: number, fps: number, drop: number) {
  let label = frames
  if (drop) {
    const block = fps * 600 - drop * 9
    const adjustedMinute = fps * 60 - drop
    const skips = 9 * Math.floor(frames / block) + Math.max(0, Math.floor(((frames % block) - drop) / adjustedMinute))
    label += skips * drop
  }
  const elapsed = Math.floor(label / fps)
  return `${two(Math.floor(elapsed / 3600))}:${two(Math.floor(elapsed / 60) % 60)}:${two(elapsed % 60)}${drop ? ';' : ':'}${two(label % fps)}`
}

export const extraPlanningActions = {
  'battery-runtime': {
    fields: [field('volts', 'Nominal battery voltage (V)', '12'), field('capacity', 'Capacity (Ah)', '50'),
      field('load', 'Average load (W)', '80'), field('usable', 'Usable capacity (%)', '80'), field('efficiency', 'System efficiency (%)', '90')],
    run: ({ values }) => {
      const total = positive(values.volts, 'nominal voltage', 10_000) * positive(values.capacity, 'capacity', 1_000_000)
      const usable = total * decimal(values.usable, 'usable capacity', 0, 100) / 100
      const delivered = usable * decimal(values.efficiency, 'system efficiency', 0, 100) / 100
      const hours = delivered / positive(values.load, 'average load')
      return output(`Nominal energy: ${number(total)} Wh`, `Delivered energy: ${number(delivered)} Wh`,
        `Estimated runtime at a constant load: ${number(hours)} hours`)
    },
  },
  'storage-retention': {
    fields: [field('capacity', 'Available capacity (GB)', '1000'), field('daily', 'New data per day (GB)', '12'),
      field('copies', 'Copies on this storage', '2'), field('reserve', 'Space to leave free (%)', '10'), field('target', 'Target retention (days)', '30')],
    run: ({ values }) => {
      const usable = nonnegative(values.capacity, 'available capacity') * (1 - decimal(values.reserve, 'free space', 0, 100) / 100)
      const perDay = positive(values.daily, 'new data per day') * whole(values.copies, 'copy count', 1, 1000)
      const days = Math.floor(usable / perDay + Number.EPSILON * (usable / perDay) * 4)
      if (!Number.isSafeInteger(days)) throw new Error('The retention estimate is outside the supported range.')
      const target = perDay * whole(values.target, 'target days', 1, 36_500)
      return output(`Usable space: ${number(usable)} GB`, `Storage needed each day: ${number(perDay)} GB`,
        `Full days retained: ${days}`, `Space needed for target: ${number(target)} GB`)
    },
  },
  'meeting-cost': {
    fields: [field('people', 'Headcount, hourly rate (one group per line)', '2, 80\n3, 45', 'textarea'),
      field('minutes', 'Meeting length (minutes)', '45'), field('meetings', 'Number of meetings', '4')],
    run: ({ values }) => {
      let count = 0
      let hourly = 0
      for (const [index, line] of inputRows(values.people, 'at least one attendee group').entries()) {
        const parts = line.split(',')
        if (parts.length !== 2) throw new Error(`Line ${index + 1}: enter headcount and hourly rate separated by a comma.`)
        const quantity = whole(parts[0], 'headcount', 1, 100_000)
        count += quantity
        hourly += quantity * nonnegative(parts[1], 'hourly rate', 1_000_000)
      }
      const hours = positive(values.minutes, 'meeting length', 1440) / 60
      const meetings = whole(values.meetings, 'meeting count', 1, 10_000)
      return output(`Attendees: ${count}`, `Person-hours per meeting: ${number(count * hours)}`,
        `Cost per meeting: ${(hourly * hours).toFixed(2)}`, `Total cost for ${meetings}: ${(hourly * hours * meetings).toFixed(2)}`,
        'Totals use the same currency as the hourly rates.')
    },
  },
  'reading-plan': {
    fields: [field('total', 'Total numbered pages', '320'), field('read', 'Pages already read', '40'),
      field('sessions', 'Reading sessions available', '10'), field('pace', 'Minutes per page', '1.5')],
    run: ({ values }) => {
      const last = whole(values.total, 'total pages', 1, 100_000)
      const read = whole(values.read, 'pages already read', 0, last)
      const requested = whole(values.sessions, 'sessions', 1, 365)
      const minutes = positive(values.pace, 'minutes per page', 60)
      const remaining = last - read
      const sessions = Math.min(requested, remaining)
      if (!sessions) return output('All pages have been read.')
      const schedule = Array.from({ length: sessions }, (_, index) => {
        const start = read + Math.floor(index * remaining / sessions) + 1
        const end = read + Math.floor((index + 1) * remaining / sessions)
        const pages = start === end ? `page ${start}` : `pages ${start}–${end}`
        return `Session ${index + 1}: ${pages} · about ${number((end - start + 1) * minutes)} min`
      })
      return output(`${remaining} pages in ${sessions} sessions`, ...schedule)
    },
  },
  'video-timecode': {
    fields: [field('input', 'Timecode or frame number', '00:01:23:12', 'text'),
      choices('fps', 'Frame rate', ['23.976', '24', '25', '29.97', '30', '50', '59.94', '60'], '24'),
      choices('numbering', 'Frame numbering', ['Non-drop', 'Drop-frame'])],
    run: ({ values }) => {
      const key = values.fps ?? '24'
      if (!Object.hasOwn(frameRates, key)) throw new Error('Choose a supported frame rate.')
      const profile = frameRates[key]
      const drop = values.numbering === 'Drop-frame' ? profile.drop : 0
      if (drop === undefined) throw new Error('Choose 29.97 or 59.94 fps for drop-frame timecode.')
      const frames = timecodeFrames(values.input?.trim() ?? '', profile.nominal, drop)
      return output(`Timecode: ${frameTimecode(frames, profile.nominal, drop)}`, `Zero-based frame number: ${frames}`,
        `Elapsed time: ${duration(frames / profile.rate)}`)
    },
  },
  'playback-time': {
    fields: [field('durations', 'Durations, one per line (MM:SS, H:MM:SS, or seconds)', '42:30\n18:20\n5m', 'textarea'),
      field('speed', 'Playback speed (×)', '1.5')],
    run: ({ values }) => {
      const total = inputRows(values.durations, 'one or more durations').reduce((sum, row) => sum + mediaSeconds(row), 0)
      const speed = decimal(values.speed, 'playback speed', 0.1, 20)
      const adjusted = total / speed
      return output(`Original duration: ${duration(total)}`, `At ${speed}×: ${duration(adjusted)}`,
        speed >= 1 ? `Time saved: ${duration(total - adjusted)}` : `Extra time: ${duration(adjusted - total)}`)
    },
  },
  'speaker-delay': {
    fields: [field('near', 'Distance to nearer speaker (m)', '3'), field('far', 'Distance to farther speaker (m)', '12'),
      field('speed', 'Speed of sound (m/s)', '343')],
    run: ({ values }) => {
      const near = nonnegative(values.near, 'nearer distance', 10_000)
      const far = decimal(values.far, 'farther distance', near, 10_000)
      const speed = positive(values.speed, 'speed of sound', 10_000)
      return output(`Delay for the nearer speaker: ${number((far - near) / speed * 1000)} ms`,
        `Path difference: ${number(far - near)} m`, `Sound speed used: ${number(speed)} m/s`)
    },
  },
  'video-bitrate-budget': {
    fields: [field('duration', 'Video duration (MM:SS, H:MM:SS, or seconds)', '6:00', 'text'),
      field('size', 'Target file size (MB, decimal)', '100'), field('audio', 'Combined audio bitrate (kbps)', '128'),
      field('overhead', 'Space reserved for container overhead (%)', '2')],
    run: ({ values }) => {
      const seconds = mediaSeconds(values.duration)
      const size = positive(values.size, 'file size')
      const overhead = decimal(values.overhead, 'overhead reserve', 0, 95)
      const audio = nonnegative(values.audio, 'audio bitrate', 1_000_000)
      const streamBudget = size * 8000 / seconds * (1 - overhead / 100)
      const video = Math.floor(streamBudget - audio)
      if (video < 1) throw new Error('The target is too small for this duration and audio bitrate.')
      return output(`Target video bitrate: ${video} kbps`, `Audio bitrate: ${number(audio)} kbps`,
        `Reserved overhead: ${number(size * overhead / 100)} MB`, `Duration: ${duration(seconds)}`,
        'File size is an estimate based on average bitrates.')
    },
  },
} satisfies Record<string, ToolAction>
