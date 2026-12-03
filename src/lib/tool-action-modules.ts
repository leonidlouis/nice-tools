import type { ToolAction } from './tool-action-types'

type Actions = Record<string, ToolAction>

/**
 * One lazy loader per action module, so a tool page downloads only the module
 * its slug lives in. Keys must match the registry in tool-actions.ts (checked there).
 */
export const actionModules = {
  businessMath: () => import('./business-math-actions').then(m => m.businessMathActions),
  calculator: () => import('./calculator-tool-actions').then(m => m.calculatorActions),
  color: () => import('./color-tool-actions').then(m => m.colorActions),
  csv: () => import('./csv-tool-actions').then(m => m.csvActions),
  date: () => import('./date-tool-actions').then(m => m.dateActions),
  designWave4: () => import('./design-wave-4-actions').then(m => m.designWave4Actions),
  developerReference: () => import('./developer-reference-actions').then(m => m.developerReferenceActions),
  encoding: () => import('./encoding-tool-actions').then(m => m.encodingActions),
  extraData: () => import('./extra-data-actions').then(m => m.extraDataActions),
  extraHousehold: () => import('./extra-household-actions').then(m => m.extraHouseholdActions),
  extraPlanning: () => import('./extra-planning-actions').then(m => m.extraPlanningActions),
  extraWeb: () => import('./extra-web-actions').then(m => m.extraWebActions),
  extraWriting: () => import('./extra-writing-actions').then(m => m.extraWritingActions),
  format: () => import('./format-tool-actions').then(m => m.formatActions),
  json: () => import('./json-tool-actions').then(m => m.jsonActions),
  markdown: () => import('./markdown-tool-actions').then(m => m.markdownActions),
  mathFinance: () => import('./math-finance-actions').then(m => m.mathFinanceActions),
  regex: () => import('./regex-tool-actions').then(m => m.regexActions),
  sampleData: () => import('./sample-data-actions').then(m => m.sampleDataActions),
  security: () => import('./security-tool-actions').then(m => m.securityActions),
  socialText: () => import('./social-text').then(m => m.socialTextActions),
  text: () => import('./text-tool-actions').then(m => m.textActions),
  textExtraction: () => import('./text-extraction-actions').then(m => ({ ...m.textExtractionActions, 'text-redactor': m.textRedactorAction })),
  unit: () => import('./unit-tool-actions').then(m => m.unitActions),
} satisfies Record<string, () => Promise<Actions>>

export type ActionModule = keyof typeof actionModules

export async function loadToolAction(module: ActionModule, slug: string): Promise<ToolAction> {
  const actions: Actions = await actionModules[module]()
  if (!Object.hasOwn(actions, slug)) throw new Error('This tool is unavailable.')
  return actions[slug]
}
