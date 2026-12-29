import type { ToolOutput } from './tool-action-types'

export type ResultLine = { label?: string; value: string }
/** A calculator's text output, split up so the answer can be shown large. */
export type ResultView = { answer: ResultLine; rows: ResultLine[]; notes: string[]; rest: string }

/** The line people came for, for tools that print something else first. */
export const ANSWER_LABELS: Record<string, string> = {
  'battery-runtime': 'Estimated runtime at a constant load',
  'break-even-calculator': 'Units to break even',
  'browser-info': 'Viewport',
  'electricity-cost-calculator': 'Monthly (30 days)',
  'emi-calculator': 'Monthly installment',
  'freelance-rate-calculator': 'Hourly rate',
  'fuel-cost-calculator': 'Trip cost',
  'ip-converter': 'Decimal',
  'loan-calculator': 'Monthly payment',
  'markup-calculator': 'Selling price',
  'mortgage-calculator': 'Estimated monthly payment',
  'pace-calculator': 'Pace',
  'profit-margin': 'Margin',
  'revenue-calculator': 'Net revenue',
  'roi-calculator': 'ROI',
  'soil-volume': 'Purchase',
  'split-bill': 'Each person pays',
  'storage-retention': 'Full days retained',
  'tile-layout': 'Purchase',
  'tip-calculator': 'Each person pays',
  'vat-calculator': 'Including VAT',
}

/** Tools that give something new each time they run, and what their button says. */
export const RERUN_LABELS: Record<string, string> = {
  'lorem-ipsum': 'Generate',
  'nanoid-generator': 'Generate',
  'passphrase-generator': 'Generate',
  'pin-generator': 'Generate',
  'random-base64': 'Generate',
  'random-hex': 'Generate',
  'random-string': 'Generate',
  'secret-generator': 'Generate',
  'timestamp-converter': 'Refresh',
  'unix-timestamp': 'Refresh',
}

/** Text where no single line is the answer. */
const PLAIN_TEXT = ['golden-ratio', 'lorem-ipsum']
const MAX_PLAIN_LINES = 6

function parseLine(line: string): ResultLine {
  // Lowercase starts are left alone so CSS such as "object-fit: cover;" stays code.
  const named = /^([^a-z\s].{0,59}?): (.+)$/u.exec(line) ?? /^([^=]{1,48}) = ([^=]+)$/u.exec(line)
  return named ? { label: named[1], value: named[2] } : { value: line }
}

const isNote = (line: string) => line.startsWith('Formula: ') || (line.endsWith('.') && line.length > 40)

/** Null when the output is code, a table or prose, which belongs in the plain text pane. */
export function resultView(slug: string, { text, extension = 'txt' }: ToolOutput): ResultView | null {
  if (extension !== 'txt' || !text || PLAIN_TEXT.includes(slug)) return null
  const [head, ...blocks] = text.split(/\r?\n\r?\n/u)
  const lines = head.split(/\r?\n/u)
  if (lines.length > 1 && lines.some(line => /\t| {2}/u.test(line))) return null

  const rows: ResultLine[] = []
  const notes: string[] = []
  const rest: string[] = []
  for (const [index, line] of lines.entries()) {
    if (index > 0 && isNote(line)) notes.push(line)
    else rows.push(parseLine(line.replace('\t', ' ')))
  }
  if (rows.filter(row => !row.label).length > MAX_PLAIN_LINES || rows[0].value.length > 600) return null

  for (const block of blocks) {
    const parsed = block.split(/\r?\n/u).map(line => isNote(line) ? line : parseLine(line))
    if (/\t/u.test(block) || parsed.some(line => typeof line !== 'string' && !line.label)) rest.push(block)
    else for (const line of parsed) if (typeof line === 'string') notes.push(line); else rows.push(line)
  }
  const answer = rows.find(row => row.label === ANSWER_LABELS[slug]) ?? rows[0]
  return { answer, rows: rows.filter(row => row !== answer), notes, rest: rest.join('\n\n') }
}
