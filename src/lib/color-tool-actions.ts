import chroma from 'chroma-js'
import { type ToolAction, type ToolField } from './tool-action-types'

const colorField = { name: 'input', label: 'Color (HEX, RGB, HSL, HSV or OKLCH)', kind: 'text', initial: '#0d9488' } satisfies ToolField
const foreground = { name: 'foreground', label: 'Foreground', kind: 'text', initial: '#111827' } satisfies ToolField
const background = { name: 'background', label: 'Background', kind: 'text', initial: '#ffffff' } satisfies ToolField

function parseColor(input: string) {
  const hsv = /^hsv\(\s*([+-]?[\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%\s*\)$/iu.exec(input)
  if (hsv) {
    const [, hue, saturation, value] = hsv.map(Number)
    if ([hue, saturation, value].every(Number.isFinite) && saturation <= 100 && value <= 100) {
      return chroma.hsv(hue, saturation / 100, value / 100)
    }
  }
  if (!chroma.valid(input)) throw new Error('Enter a valid color, for example #0d9488 or hsl(175 84% 32%).')
  return chroma(input)
}

export const colorActions: Record<string, ToolAction> = {
  'color-tools': {
    fields: [colorField],
    run: ({ values }) => {
      const color = parseColor(values.input?.trim() || '#0d9488')
      const [hue, saturation, value] = color.hsv()
      return {
        text: [
          `HEX: ${color.hex()}`,
          `RGB: ${color.css('rgb')}`,
          `HSL: ${color.css('hsl')}`,
          `HSV: hsv(${(hue || 0).toFixed(1)} ${(saturation * 100).toFixed(1)}% ${(value * 100).toFixed(1)}%)`,
          `OKLCH: ${color.css('oklch')}`,
        ].join('\n'),
        extension: 'txt',
      }
    },
  },
  'contrast-checker': {
    fields: [foreground, background],
    run: ({ values }) => {
      const a = parseColor(values.foreground?.trim() || '#111827')
      const b = parseColor(values.background?.trim() || '#ffffff')
      if (a.alpha() !== 1 || b.alpha() !== 1) throw new Error('Enter opaque colors to measure contrast.')
      const ratio = chroma.contrast(a, b)
      const pass = (threshold: number) => ratio >= threshold ? 'Pass' : 'Fail'
      return {
        text: [
          `Contrast: ${ratio.toFixed(2)}:1`,
          `AA normal text: ${pass(4.5)}`,
          `AA large text: ${pass(3)}`,
          `AAA normal text: ${pass(7)}`,
          `AAA large text: ${pass(4.5)}`,
          `UI components: ${pass(3)}`,
        ].join('\n'),
        extension: 'txt',
      }
    },
  },
}
