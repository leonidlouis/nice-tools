import { colorActions } from './color-tool-actions'
import { jsonActions } from './json-tool-actions'
import { regexActions } from './regex-tool-actions'
import { securityActions } from './security-tool-actions'
import { textActions } from './text-tool-actions'
import type { ToolField, ToolInput, ToolOutput } from './tool-action-types'

export type { ToolField, ToolInput, ToolOutput } from './tool-action-types'

const actions = { ...colorActions, ...jsonActions, ...regexActions, ...securityActions, ...textActions }

export function getActionFields(slug: string): readonly ToolField[] {
  if (!Object.hasOwn(actions, slug)) return []
  return actions[slug].fields
}

export async function runToolAction(slug: string, input: ToolInput): Promise<ToolOutput> {
  if (!Object.hasOwn(actions, slug)) throw new Error('This tool is unavailable.')
  return actions[slug].run(input)
}
