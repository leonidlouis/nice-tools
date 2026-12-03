import { businessMathActions } from './business-math-actions'
import { colorActions } from './color-tool-actions'
import { calculatorActions } from './calculator-tool-actions'
import { csvActions } from './csv-tool-actions'
import { dateActions } from './date-tool-actions'
import { designWave4Actions } from './design-wave-4-actions'
import { developerReferenceActions } from './developer-reference-actions'
import { encodingActions } from './encoding-tool-actions'
import { extraDataActions } from './extra-data-actions'
import { extraHouseholdActions } from './extra-household-actions'
import { extraPlanningActions } from './extra-planning-actions'
import { extraWebActions } from './extra-web-actions'
import { extraWritingActions } from './extra-writing-actions'
import { formatActions } from './format-tool-actions'
import { jsonActions } from './json-tool-actions'
import { markdownActions } from './markdown-tool-actions'
import { mathFinanceActions } from './math-finance-actions'
import { regexActions } from './regex-tool-actions'
import { securityActions } from './security-tool-actions'
import { sampleDataActions } from './sample-data-actions'
import { socialTextActions } from './social-text'
import { textActions } from './text-tool-actions'
import { textExtractionActions, textRedactorAction } from './text-extraction-actions'
import { unitActions } from './unit-tool-actions'
import type { ActionModule } from './tool-action-modules'
import type { ToolAction, ToolField, ToolInput, ToolOutput } from './tool-action-types'

export type { ToolField, ToolInput, ToolOutput } from './tool-action-types'

/**
 * Full static registry for server rendering and tests. Browsers load one module
 * at a time through tool-action-modules.ts, whose keys this object must match.
 */
const modules = {
  businessMath: businessMathActions, calculator: calculatorActions, color: colorActions, csv: csvActions, date: dateActions,
  designWave4: designWave4Actions, developerReference: developerReferenceActions, encoding: encodingActions,
  extraData: extraDataActions, extraHousehold: extraHouseholdActions, extraPlanning: extraPlanningActions,
  extraWeb: extraWebActions, extraWriting: extraWritingActions, format: formatActions, json: jsonActions,
  markdown: markdownActions, mathFinance: mathFinanceActions, regex: regexActions, sampleData: sampleDataActions,
  security: securityActions, socialText: socialTextActions, text: textActions,
  textExtraction: { ...textExtractionActions, 'text-redactor': textRedactorAction }, unit: unitActions,
} satisfies Record<ActionModule, Record<string, ToolAction>>

const actions: Record<string, ToolAction> = Object.assign({}, ...Object.values(modules))

export function getActionFields(slug: string): readonly ToolField[] {
  if (!Object.hasOwn(actions, slug)) return []
  return actions[slug].fields
}

/** Which lazily loadable module holds this slug's action. */
export function getActionModule(slug: string): ActionModule | undefined {
  return (Object.keys(modules) as ActionModule[]).find(key => Object.hasOwn(modules[key], slug))
}

export async function runToolAction(slug: string, input: ToolInput): Promise<ToolOutput> {
  if (!Object.hasOwn(actions, slug)) throw new Error('This tool is unavailable.')
  return actions[slug].run(input)
}
