export type ToolField = {
  name: string
  label: string
  kind: 'textarea' | 'text' | 'number' | 'password' | 'checkbox' | 'select' | 'file'
  initial?: string
  placeholder?: string
  accept?: string
  options?: readonly { value: string; label: string }[]
}

export type ToolInput = { values: Record<string, string>; files: Record<string, File> }
export type ToolOutput = { text: string; summary?: string; extension?: string }
export type ToolAction = {
  fields: readonly ToolField[]
  run: (input: ToolInput) => ToolOutput | Promise<ToolOutput>
}

export function choices(name: string, label: string, options: readonly string[], initial = options[0]): ToolField {
  return { name, label, kind: 'select', initial, options: options.map(value => ({ value, label: value })) }
}

export function boundedInteger(input: string | undefined, fallback: number, min: number, max: number): number {
  const value = input?.trim() ? Number(input) : fallback
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`Enter a whole number from ${min} to ${max}.`)
  }
  return value
}

export function randomIndex(length: number): number {
  const buffer = new Uint32Array(1)
  const limit = 2 ** 32 - (2 ** 32 % length)
  do {
    crypto.getRandomValues(buffer)
  } while (buffer[0] >= limit)
  return buffer[0] % length
}
