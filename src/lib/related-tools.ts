import { TOOLS, getTool, type Tool } from './catalog'

/** PDF print tools are steps of one job, so they always point at each other. */
const PRINT_TOOLS = ['pdf-preflight', 'pdf-booklet', 'pdf-n-up', 'pdf-margins']
const FILLER = new Set(('a an and are at by each for from in into is it its of on one or that the their to two with '
  + 'calculate calculator check convert converter estimate find generate generator see tool').split(' '))

function nameWords(tool: Tool) {
  const all = `${tool.title} ${tool.keywords.join(' ')}`.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  return new Set(all.map(word => word.replace(/s$/u, '')).filter(word => word.length > 1 && !FILLER.has(word)))
}

/** Tools in the same category whose names and keywords overlap most, then the ones listed closest by. */
export function relatedTools(tool: Tool, limit = 8): Tool[] {
  if (PRINT_TOOLS.includes(tool.slug)) return PRINT_TOOLS.filter(slug => slug !== tool.slug).flatMap(slug => getTool(slug) ?? [])
  const own = nameWords(tool)
  const position = TOOLS.indexOf(tool)
  return TOOLS.map((other, index) => ({
    other,
    shared: [...nameWords(other)].filter(word => own.has(word)).length,
    distance: Math.abs(index - position),
  }))
    .filter(({ other }) => other.category === tool.category && other !== tool)
    .sort((a, b) => b.shared - a.shared || a.distance - b.distance)
    .slice(0, limit)
    .map(({ other }) => other)
}
