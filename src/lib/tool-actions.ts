import { colorActions } from './color-tool-actions'
import { calculatorActions } from './calculator-tool-actions'
import { csvActions } from './csv-tool-actions'
import { dateActions } from './date-tool-actions'
import { designWave4Actions } from './design-wave-4-actions'
import { encodingActions } from './encoding-tool-actions'
import { formatActions } from './format-tool-actions'
import { jsonActions } from './json-tool-actions'
import { markdownActions } from './markdown-tool-actions'
import { regexActions } from './regex-tool-actions'
import { securityActions } from './security-tool-actions'
import { socialTextActions } from './social-text'
import { textActions } from './text-tool-actions'
import { textExtractionActions, textRedactorAction } from './text-extraction-actions'
import { unitActions } from './unit-tool-actions'
import type { ToolAction, ToolField, ToolInput, ToolOutput } from './tool-action-types'

export type { ToolField, ToolInput, ToolOutput } from './tool-action-types'

const actions: Record<string, ToolAction> = {
  ...calculatorActions, ...colorActions, ...csvActions, ...dateActions, ...designWave4Actions,
  ...encodingActions, ...formatActions, ...jsonActions, ...markdownActions,
  ...regexActions, ...securityActions, ...socialTextActions, ...textActions, ...textExtractionActions, ...unitActions,
  'text-redactor': textRedactorAction,
}

export function getActionFields(slug: string): readonly ToolField[] {
  if (!Object.hasOwn(actions, slug)) return []
  return actions[slug].fields
}

export async function runToolAction(slug: string, input: ToolInput): Promise<ToolOutput> {
  if (!Object.hasOwn(actions, slug)) throw new Error('This tool is unavailable.')
  return actions[slug].run(input)
}
