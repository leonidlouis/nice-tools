import { boundedInteger, type ToolAction, type ToolField, type ToolOutput } from './tool-action-types'

const textField = { name: 'input', label: 'Text', kind: 'textarea' } satisfies ToolField
const regexFields: readonly ToolField[] = [
  { name: 'pattern', label: 'Regular expression', kind: 'text', placeholder: '\\b\\w+\\b' },
  { name: 'flags', label: 'Flags', kind: 'text', initial: 'gu' },
  textField,
]

function regexAction(mode: 'test' | 'split' | 'extract' | 'replace', fields: readonly ToolField[] = regexFields): ToolAction {
  return {
    fields,
    run: ({ values }) => {
      const input = values.input ?? ''
      const pattern = values.pattern ?? ''
      const flags = values.flags ?? 'gu'
      const replace = values.replace ?? ''
      if (!pattern) throw new Error('Enter a regular expression.')
      if (input.length > 200_000 || pattern.length > 2_000 || replace.length > 2_000) {
        throw new Error('Use up to 200,000 text characters and 2,000 characters per expression or replacement.')
      }
      const group = boundedInteger(values.group, 0, 0, 99)

      return new Promise<ToolOutput>((resolve, reject) => {
        const worker = new Worker('/workers/regex.worker.js', { type: 'module' })
        function close() {
          clearTimeout(timeout)
          worker.terminate()
        }
        const timeout = setTimeout(() => {
          close()
          reject(new Error('The expression took too long. Narrow the expression or shorten the input.'))
        }, 1200)

        worker.onmessage = (event: MessageEvent<ToolOutput | { error: string }>) => {
          close()
          if ('error' in event.data) reject(new Error(event.data.error))
          else resolve(event.data)
        }
        worker.onerror = () => {
          close()
          reject(new Error('The browser could not run the expression.'))
        }
        worker.postMessage({ mode, input, pattern, flags, replace, group })
      })
    },
  }
}

const regexReplace = regexAction('replace')

export const findReplaceAction: ToolAction = {
  fields: [
    textField,
    { name: 'find', label: 'Find', kind: 'text' },
    { name: 'replacement', label: 'Replace with', kind: 'text' },
    { name: 'useRegex', label: 'Use regular expression', kind: 'checkbox' },
    { name: 'flags', label: 'Regex flags', kind: 'text', initial: 'gu' },
  ],
  run: ({ values, files }) => {
    if (!values.find) throw new Error('Enter text to find.')
    if (values.useRegex === 'true') {
      return regexReplace.run({ values: { ...values, pattern: values.find, replace: values.replacement }, files })
    }
    return { text: (values.input ?? '').replaceAll(values.find, () => values.replacement ?? ''), extension: 'txt' }
  },
}

export const regexActions: Record<string, ToolAction> = {
  'find-replace': findReplaceAction,
  'regex-escape': {
    fields: [textField],
    run: ({ values }) => ({
      text: (values.input ?? '').replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), extension: 'txt',
    }),
  },
  'regex-tester': regexAction('test', [...regexFields, { name: 'replace', label: 'Replace with (optional)', kind: 'text' }]),
  'regex-splitter': regexAction('split'),
  'regex-match-extractor': regexAction('extract', [
    ...regexFields, { name: 'group', label: 'Capture group (0 for the entire match)', kind: 'number', initial: '0' },
  ]),
}
