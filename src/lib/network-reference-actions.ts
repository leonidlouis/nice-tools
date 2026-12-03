import { boundedInteger, choices, type ToolAction, type ToolField } from './tool-action-types'

const text = (name: string, label: string, initial: string): ToolField => ({ name, label, kind: 'text', initial })
const familyField = choices('family', 'Address family for integer input', ['IPv4', 'IPv6'])
const ipField = text('ip', 'IP address', '192.0.2.12')

const eight = BigInt(8)
const one = BigInt(1)
const zero = BigInt(0)
const byteMask = BigInt(255)

function integerAddress(bytes: number[]) {
  return bytes.reduce((integer, byte) => (integer << eight) | BigInt(byte), zero)
}

function bytesAddress(value: bigint, length: number) {
  const bytes = new Array<number>(length)
  for (let index = length - 1; index >= 0; index--) {
    bytes[index] = Number(value & byteMask)
    value >>= eight
  }
  return bytes
}

function numberAddress(raw: string, kind: string, size: number) {
  if (raw.length > 42 || !(kind === 'Hexadecimal' ? /^(?:0x)?[a-f\d]+$/iu : /^\d+$/u).test(raw)) {
    throw new Error('Enter a valid nonnegative integer in the selected base.')
  }
  const value = BigInt(kind === 'Hexadecimal' && !/^0x/i.test(raw) ? '0x' + raw : raw)
  if (value >= one << BigInt(size * 8)) throw new Error('That integer is outside the selected address family.')
  return value
}

export const networkReferenceActions: Record<string, ToolAction> = {
  'subnet-calculator': {
    fields: [ipField, { name: 'prefix', label: 'CIDR prefix', kind: 'number', initial: '24' }],
    run: async ({ values }) => {
      const { default: ipaddr } = await import('ipaddr.js')
      const input = (values.ip || '192.0.2.12').trim()
      const [address, suffix] = input.split('/')
      if (input.split('/').length > 2 || suffix === '' || !ipaddr.isValid(address) || address.includes('%')) {
        throw new Error('Enter a valid IPv4 or IPv6 address with an optional CIDR prefix.')
      }
      const ip = ipaddr.parse(address)
      const bytes = ip.toByteArray()
      const width = bytes.length * 8
      const prefix = boundedInteger(suffix ?? values.prefix, width === 32 ? 24 : 64, 0, width)
      const hostBits = BigInt(width - prefix)
      const total = one << hostBits
      const first = integerAddress(bytes) & ~(total - one)
      const last = first + total - one
      const render = (value: bigint) => ipaddr.fromByteArray(bytesAddress(value, bytes.length)).toString()
      const lines = [
        `Network: ${render(first)}/${prefix}`,
        `First address: ${render(first)}`,
        `Last address: ${render(last)}`,
        `Addresses: ${total.toLocaleString('en')}`,
      ]
      if (width === 32 && prefix < 31) lines.push(
        `Broadcast: ${render(last)}`,
        `Usable range: ${render(first + one)} – ${render(last - one)}`,
        `Usable hosts: ${(total - BigInt(2)).toLocaleString('en')}`,
      )
      if (width === 32 && prefix === 31) lines.push('Both addresses are usable on RFC 3021 point-to-point links.')
      if (width === 32 && prefix === 32) lines.push('Single host route.')
      return { text: lines.join('\n'), summary: `IPv${width === 32 ? '4' : '6'} / ${hostBits.toString()} host bits.` }
    },
  },
  'ip-converter': {
    fields: [text('input', 'Address or integer', '192.0.2.12'), choices('format', 'Input format', ['IP address', 'Decimal', 'Hexadecimal']), familyField],
    run: async ({ values }) => {
      const { default: ipaddr } = await import('ipaddr.js')
      const entered = (values.input ?? '192.0.2.12').trim()
      const format = values.format || 'IP address'
      let bytes: number[]
      if (format === 'IP address') {
        if (!ipaddr.isValid(entered) || entered.includes('%')) throw new Error('Enter a valid IPv4 or IPv6 address.')
        bytes = ipaddr.parse(entered).toByteArray()
      } else {
        const length = values.family === 'IPv6' ? 16 : 4
        bytes = bytesAddress(numberAddress(entered, format, length), length)
      }
      const numeric = integerAddress(bytes)
      const address = ipaddr.fromByteArray(bytes)
      return { text: [
        `Address: ${address.toString()}`,
        `Decimal: ${numeric.toString()}`,
        `Hexadecimal: 0x${numeric.toString(16).padStart(bytes.length * 2, '0')}`,
        `Binary: ${bytes.map(byte => byte.toString(2).padStart(8, '0')).join(' ')}`,
      ].join('\n'), summary: `IPv${bytes.length === 4 ? '4' : '6'}.` }
    },
  },
}
