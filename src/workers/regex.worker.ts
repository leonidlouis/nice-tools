type RegexRequest = {
  mode: 'test' | 'split' | 'extract' | 'replace'
  input: string
  pattern: string
  flags: string
  replace: string
  group: number
}

self.addEventListener('message', (event: MessageEvent<RegexRequest>) => {
  try {
    const { mode, input, pattern, flags, replace, group } = event.data
    const regex = new RegExp(pattern, flags)
    const maxParts = 5_000

    if (mode === 'split') {
      const pieces = input.split(regex, maxParts + 1)
      if (pieces.length > maxParts) throw new Error('The pattern produced more than 5,000 results.')
      self.postMessage({ text: JSON.stringify(pieces, null, 2), summary: `${pieces.length} parts`, extension: 'json' })
      return
    }

    const matching = new RegExp(pattern, regex.global ? regex.flags : `${regex.flags}g`)
    const matches: RegExpMatchArray[] = []
    for (const match of input.matchAll(matching)) {
      if (matches.length === maxParts) throw new Error('The pattern produced more than 5,000 matches.')
      matches.push(match)
    }

    if (mode === 'extract') {
      const groups = matches.map(match => match[group] ?? null)
      self.postMessage({ text: JSON.stringify(groups, null, 2), summary: `${groups.length} matches`, extension: 'json' })
      return
    }

    if (replace && (replace.length + input.length) * Math.max(1, matches.length) > 32_000_000 && /\$(?:[0-9&'\x60<])/u.test(replace)) {
      throw new Error('The replacement could produce too much output. Try a smaller input.')
    }
    if (mode === 'replace') {
      self.postMessage({ text: input.replace(regex, replace), summary: `${matches.length} matches`, extension: 'txt' })
      return
    }

    const output = matches.map(match => ({
      match: match[0], index: match.index, groups: match.slice(1), namedGroups: match.groups,
    }))
    const result = { matches: output, ...(replace ? { replaced: input.replace(regex, replace) } : {}) }
    self.postMessage({ text: JSON.stringify(result, null, 2), summary: `${matches.length} matches`, extension: 'json' })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Regex processing failed.' })
  }
})
