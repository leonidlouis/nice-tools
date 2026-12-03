import { choices, type ToolAction, type ToolField } from './tool-action-types'
import { csvActions } from './csv-tool-actions'
import { HTTP_STATUS_CODES } from './http-status-codes'
import { networkReferenceActions } from './network-reference-actions'

const text = (name: string, label: string, initial?: string): ToolField => ({ name, label, kind: 'text', initial })
const textarea = (name: string, label: string, initial?: string): ToolField => ({ name, label, kind: 'textarea', initial })
const commitTypes = ['feat', 'fix', 'docs', 'style', 'refactor', 'perf', 'test', 'build', 'ci', 'chore', 'revert']
const bumpTypes = ['patch', 'minor', 'major', 'prerelease'] as const
const gitignore = {
  'Node': ['node_modules/', '.npm/', 'coverage/', 'dist/', '*.log'],
  'Next.js': ['node_modules/', '.next/', 'out/', 'coverage/', '.env*', '!.env.example', '*.tsbuildinfo'],
  'Python': ['__pycache__/', '*.py[cod]', '.venv/', '.pytest_cache/', '.mypy_cache/', 'dist/', 'build/'],
  'macOS': ['.DS_Store', '.AppleDouble', '.LSOverride', '._*'],
  'Windows': ['Thumbs.db', 'Desktop.ini', '$RECYCLE.BIN/'],
  'Editors': ['.idea/', '.vscode/', '*.swp', '*~'],
}

function branchPart(value: string) {
  return value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

function chmodMode(raw: string) {
  const input = raw.trim()
  if (/^[0-7]{3,4}$/.test(input)) return input.padStart(4, '0')
  const symbolic = /^[d-]?([r-][w-][xsS-])([r-][w-][xsS-])([r-][w-][xtT-])$/.exec(input)
  if (!symbolic) throw new Error('Enter an octal mode such as 0755 or symbolic permissions such as rwxr-xr-x.')
  const groups = symbolic.slice(1)
  const flags = (/[sS]$/.test(groups[0]) ? 4 : 0) + (/[sS]$/.test(groups[1]) ? 2 : 0) + (/[tT]$/.test(groups[2]) ? 1 : 0)
  return String(flags) + groups.map(group => (group[0] === 'r' ? 4 : 0) + (group[1] === 'w' ? 2 : 0) + (/[xst]$/.test(group) ? 1 : 0)).join('')
}

function chmodSymbolic(mode: string) {
  const flags = Number(mode[0])
  return mode.slice(1).split('').map((code, index) => {
    const bits = Number(code)
    const special = flags & (4 >> index)
    const execute = bits & 1
    const letter = index === 2 ? 't' : 's'
    const end = special ? (execute ? letter : letter.toUpperCase()) : (execute ? 'x' : '-')
    return (bits & 4 ? 'r' : '-') + (bits & 2 ? 'w' : '-') + end
  }).join('')
}

const gitignoreFields: ToolField[] = Object.keys(gitignore).map(name => ({
  name,
  label: name,
  kind: 'checkbox',
  initial: name === 'Node' || name === 'macOS' ? 'true' : 'false',
}))

export const developerReferenceActions: Record<string, ToolAction> = {
  ...networkReferenceActions,
  'http-status': {
    fields: [text('query', 'Code, range, or phrase', '404')],
    run: ({ values }) => {
      const query = (values.query ?? '404').trim().toLowerCase()
      const hits = HTTP_STATUS_CODES.filter(([code, title]) => !query ||
        (/^[1-5]xx$/.test(query) ? String(code).startsWith(query[0]) : String(code).includes(query) || title.toLowerCase().includes(query)))
      return {
        text: hits.length ? hits.map(([code, title]) => `${code}\t${title}`).join('\n') : 'No registered code matches this search.',
        summary: `${hits.length} permanent IANA ${hits.length === 1 ? 'registration' : 'registrations'}.`,
      }
    },
  },
  'mime-lookup': {
    fields: [text('query', 'File extension or MIME type', '.png')],
    run: async ({ values }) => {
      const query = (values.query ?? '.png').trim().toLowerCase().replace(/^\./, '')
      if (!query) throw new Error('Enter a MIME type or file extension.')
      const { default: database } = await import('mime-db')
      const hits = Object.entries(database).filter(([type, info]) => type.includes(query) || info.extensions?.includes(query))
      return {
        text: hits.length ? hits.slice(0, 100).map(([type, info]) =>
          `${type}  ${info.extensions?.map(extension => '.'+extension).join(', ') ?? ''}`.trimEnd(),
        ).join('\n') : 'No MIME type matches this search.',
        summary: `${hits.length} matches in the local MIME database${hits.length > 100 ? ' · first 100 shown' : ''}.`,
      }
    },
  },
  'browser-info': {
    fields: [{ name: 'display', label: 'Include screen dimensions', kind: 'checkbox', initial: 'false' }],
    run: ({ values }) => {
      if (typeof window === 'undefined') throw new Error('Open this page in the browser to read its details.')
      const details = [
        `User agent: ${navigator.userAgent}`,
        `Languages: ${navigator.languages.join(', ')}`,
        `Viewport: ${innerWidth} × ${innerHeight} CSS pixels`,
        `Device pixel ratio: ${devicePixelRatio}`,
        `Touch points: ${navigator.maxTouchPoints}`,
        `Timezone: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`,
      ]
      if (values.display === 'true') details.push(`Screen: ${screen.width} × ${screen.height}`)
      return { text: details.join('\n'), summary: 'Details reported by this browser.' }
    },
  },
  'gitignore-generator': {
    fields: [...gitignoreFields, textarea('extra', 'Additional patterns')],
    run: ({ values }) => {
      const exclusions = new Set<string>()
      for (const [kind, patterns] of Object.entries(gitignore)) {
        if ((values[kind] ?? (kind === 'Node' || kind === 'macOS' ? 'true' : 'false')) === 'true') patterns.forEach(pattern => exclusions.add(pattern))
      }
      const extra = (values.extra ?? '').trim()
      return { text: [...exclusions, ...(extra ? [extra] : [])].join('\n') + '\n', summary: 'Copy into the repository’s .gitignore.', extension: 'txt' }
    },
  },
  'conventional-commit': {
    fields: [
      choices('type', 'Type', commitTypes),
      text('scope', 'Scope'),
      text('subject', 'Summary', 'add export controls'),
      textarea('body', 'Body'),
      textarea('breaking', 'Breaking change description'),
      textarea('footer', 'Additional footer'),
    ],
    run: ({ values }) => {
      const type = values.type ?? 'feat'
      const scope = (values.scope ?? '').trim()
      const subject = (values.subject ?? 'add export controls').trim()
      const breaking = (values.breaking ?? '').trim()
      if (!commitTypes.includes(type) || /[):\r\n]/u.test(scope) || !subject || /[\r\n]/u.test(subject)) {
        throw new Error('Choose a commit type and enter a single-line scope and summary.')
      }
      const header = `${type}${scope ? '(' + scope + ')' : ''}${breaking ? '!' : ''}: ${subject}`
      const footer = [breaking ? `BREAKING CHANGE: ${breaking}` : '', values.footer?.trim()].filter(Boolean).join('\n')
      return { text: [header, values.body?.trim(), footer].filter(Boolean).join('\n\n'), summary: 'Conventional Commits 1.0.' }
    },
  },
  'git-branch-name': {
    fields: [choices('prefix', 'Branch type', ['feature', 'fix', 'chore', 'docs', 'refactor', 'release']), text('issue', 'Issue reference'), text('description', 'Description', 'Add image exports')],
    run: ({ values }) => {
      const prefix = branchPart(values.prefix ?? 'feature')
      const issue = branchPart(values.issue ?? '')
      const description = branchPart(values.description ?? 'Add image exports')
      if (!prefix || !description) throw new Error('Enter a branch type and description containing letters or digits.')
      const name = prefix + '/' + [issue, description].filter(Boolean).join('-').slice(0, 180).replace(/-+$/u, '')
      return { text: name, summary: 'Git-compatible branch name.' }
    },
  },
  'semver-parser': {
    fields: [text('version', 'Version', '1.2.3-rc.1+build.5')],
    run: async ({ values }) => {
      const { default: semver } = await import('semver')
      const parsed = semver.parse((values.version ?? '1.2.3-rc.1+build.5').trim())
      if (!parsed) throw new Error('Enter a semantic version such as 1.2.3 or 1.2.3-rc.1.')
      return { text: JSON.stringify({ major: parsed.major, minor: parsed.minor, patch: parsed.patch, prerelease: parsed.prerelease, build: parsed.build }, null, 2), extension: 'json', summary: 'Semantic Versioning 2.0.' }
    },
  },
  'semver-calculator': {
    fields: [text('version', 'Version', '1.2.3'), text('comparison', 'Compare with version'), text('range', 'Dependency range', '^1.0.0'), choices('bump', 'Increment', bumpTypes)],
    run: async ({ values }) => {
      const { default: semver } = await import('semver')
      const current = semver.valid(values.version ?? '1.2.3')
      if (!current) throw new Error('Enter a valid semantic version.')
      const key = values.bump
      const bump = key === 'major' || key === 'minor' || key === 'prerelease' ? key : 'patch'
      const result = [`Next ${bump}: ${semver.inc(current, bump)}`]
      const compare = values.comparison?.trim()
      const range = values.range?.trim()
      if (compare) {
        if (!semver.valid(compare)) throw new Error('Enter a valid comparison version.')
        const order = semver.compare(current, compare)
        result.push(`${current} ${order < 0 ? '<' : order > 0 ? '>' : '='} ${compare}`)
      }
      if (range) {
        if (!semver.validRange(range)) throw new Error('Enter a valid dependency range.')
        result.push(`Satisfies ${range}: ${semver.satisfies(current, range) ? 'Yes' : 'No'}`)
      }
      return { text: result.join('\n'), summary: 'Build identifiers do not affect version precedence.' }
    },
  },
  'sql-insert-generator': csvActions['json-to-sql'],
  'sql-in-clause': {
    fields: [textarea('values', 'Values (one per line)', 'Alice\nO’Connor\nBeatriz'), text('column', 'Column name'), choices('kind', 'Value type', ['Text', 'Numbers'])],
    run: ({ values }) => {
      const items = (values.values ?? '').split(/\r\n?|\n/).map(item => item.trim()).filter(Boolean)
      if (!items.length) throw new Error('Enter at least one value.')
      const literals = items.map(item => {
        if (values.kind !== 'Numbers') return "'" + item.replaceAll("'", "''") + "'"
        if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(item) || !Number.isFinite(Number(item))) throw new Error('Remove nonnumeric lines or choose Text.')
        return item
      })
      const column = values.column?.trim()
      const prefix = column ? '"' + column.replaceAll('"', '""') + '" ' : ''
      return { text: prefix + 'IN (' + literals.join(', ') + ')', extension: 'sql', summary: `${items.length} SQL ${items.length === 1 ? 'literal' : 'literals'}.` }
    },
  },
  'chmod-calculator': {
    fields: [text('mode', 'Octal or symbolic permissions', '0755')],
    run: ({ values }) => {
      const mode = chmodMode(values.mode ?? '0755')
      return { text: `Octal: ${mode}\nSymbolic: ${chmodSymbolic(mode)}\nCommand: chmod ${mode} -- path/to/file`, summary: 'Order is owner, group, then others.' }
    },
  },
}
