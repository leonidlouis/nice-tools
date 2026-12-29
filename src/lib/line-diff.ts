export type DiffLine = { kind: 'same' | 'added' | 'removed'; text: string; before?: number; after?: number }

/** Bounds both time and memory: about a tenth of a second in a browser. */
const WORK_LIMIT = 10_000_000

export function splitLines(text: string) {
  return text ? text.split(/\r\n|\r|\n/u) : []
}

/** Shortest edit script (Myers), so cost follows the number of changes rather than the file sizes. */
export function diffLines(original: string, changed: string): DiffLine[] {
  const before = splitLines(original)
  const after = splitLines(changed)
  // rounds[d] holds how far into `before` each diagonal (before index - after index) gets with d edits.
  const rounds: { start: number; reach: number[] }[] = []
  const reachAt = (edits: number, diagonal: number) => rounds[edits]?.reach[(diagonal - rounds[edits].start) / 2] ?? -1
  let lowest = -after.length
  let highest = before.length
  let work = 0

  search: for (let edits = 0; ; edits++) {
    const start = lowest > -edits ? lowest + ((lowest + edits) & 1) : -edits
    const reach: number[] = []
    rounds.push({ start, reach })
    for (let diagonal = start; diagonal <= Math.min(edits, highest); diagonal += 2) {
      const removed = reachAt(edits - 1, diagonal - 1)
      const added = reachAt(edits - 1, diagonal + 1)
      let i = edits === 0 ? 0 : removed < added ? added : removed + 1
      const from = i
      while (i < before.length && i - diagonal < after.length && before[i] === after[i - diagonal]) i++
      reach.push(i)
      work += 1 + i - from
      if (work > WORK_LIMIT) throw new Error('Compare smaller inputs for a line-by-line diff.')
      const atBeforeEnd = i >= before.length
      const atAfterEnd = i - diagonal >= after.length
      if (atBeforeEnd && atAfterEnd) break search
      // Diagonals past an edge can no longer lead to a shorter script.
      if (atBeforeEnd) highest = diagonal - 1
      if (atAfterEnd) lowest = diagonal + 1
    }
  }

  const output: DiffLine[] = []
  let i = before.length
  let j = after.length
  const same = () => { output.push({ kind: 'same', text: before[--i], before: i + 1, after: j-- }) }
  for (let edits = rounds.length - 1; edits > 0; edits--) {
    const removed = reachAt(edits - 1, i - j - 1)
    const added = reachAt(edits - 1, i - j + 1)
    const from = removed < added ? added : removed + 1
    while (i > from) same()
    if (removed < added) output.push({ kind: 'added', text: after[--j], after: j + 1 })
    else output.push({ kind: 'removed', text: before[--i], before: i + 1 })
  }
  while (i > 0) same()
  return output.reverse()
}

export function summarizeDiff(lines: readonly DiffLine[]) {
  const added = lines.filter(line => line.kind === 'added').length
  const removed = lines.filter(line => line.kind === 'removed').length
  const count = (total: number) => `${total.toLocaleString('en-US')} ${total === 1 ? 'line' : 'lines'}`
  if (!added && !removed) return 'No lines changed'
  if (!removed) return `${count(added)} added`
  if (!added) return `${count(removed)} removed`
  return `${count(added)} added, ${removed.toLocaleString('en-US')} removed`
}

/** Splits a diff into shown ranges and long unchanged ranges that can start collapsed. */
export function foldDiff(lines: readonly DiffLine[], context = 3) {
  const sections: { start: number; end: number; folded: boolean }[] = []
  const add = (start: number, end: number, folded: boolean) => { if (end > start) sections.push({ start, end, folded }) }
  let shown = 0
  for (let index = 0; index < lines.length;) {
    if (lines[index].kind !== 'same') { index++; continue }
    let end = index
    while (end < lines.length && lines[end].kind === 'same') end++
    const from = index === 0 ? 0 : index + context
    const to = end === lines.length ? end : end - context
    if (to - from > context) {
      add(shown, from, false)
      add(from, to, true)
      shown = to
    }
    index = end
  }
  add(shown, lines.length, false)
  return sections
}
