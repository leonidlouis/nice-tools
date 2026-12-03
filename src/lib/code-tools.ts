import type { QRCodeRenderersOptions } from 'qrcode'
import { detectFileType } from './file-tools'

const MAX_IMAGE_BYTES = 20 * 1024 * 1024
const MAX_IMAGE_PIXELS = 32_000_000
const MAX_SCAN_EDGE = 2400
const MAX_QR_BYTES = 5596
const QR_OPTIONS = { margin: 4, scale: 6, errorCorrectionLevel: 'M' } satisfies QRCodeRenderersOptions
const encoder = new TextEncoder()

type WifiNetwork = { ssid: string; password: string; security: 'WPA' | 'WEP' | 'nopass'; hidden: boolean }

export function wifiPayload({ ssid, password, security, hidden }: WifiNetwork) {
  if (!ssid || encoder.encode(ssid).length > 32) throw new Error('Enter a network name from 1 to 32 UTF-8 bytes.')
  if (security !== 'nopass' && !password) throw new Error('Enter the Wi-Fi password.')
  const escape = (value: string, rawHex = false) => {
    if (Array.from(value).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) {
      throw new Error('Remove control characters from the Wi-Fi fields.')
    }
    const escaped = value.replace(/[\\;,":]/g, '\\$&')
    // Some readers treat an unquoted hexadecimal-looking field as raw bytes.
    return !rawHex && /^(?:[0-9a-f]{2})+$/i.test(value) ? `"${escaped}"` : escaped
  }
  const rawKey = security === 'WPA' ? password.length === 64 : [10, 26, 58].includes(password.length)
  const credentials = security === 'nopass' ? '' : `P:${escape(password, rawKey)};`
  return `WIFI:T:${security};S:${escape(ssid)};${credentials}${hidden ? 'H:true;' : ''};`
}

type Contact = {
  firstName: string
  lastName: string
  company?: string
  title?: string
  phone?: string
  email?: string
  website?: string
}

function escapeVCardText(value: string) {
  return value.replace(/[\\;,]/g, '\\$&').replace(/\r\n|\r|\n/g, '\\n')
}

function foldVCardLine(line: string) {
  let result = ''
  let bytes = 0
  for (const char of line) {
    const length = encoder.encode(char).length
    if (bytes + length > 75) {
      result += '\r\n '
      bytes = 1
    }
    result += char
    bytes += length
  }
  return result
}

export function vcardPayload({ firstName, lastName, company, title, phone, email, website }: Contact) {
  const given = firstName.trim()
  const family = lastName.trim()
  if (!given && !family) throw new Error('Enter a first or last name.')
  const full = [given, family].filter(Boolean).join(' ')
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', `N:${escapeVCardText(family)};${escapeVCardText(given)};;;`, `FN:${escapeVCardText(full)}`]
  for (const [key, value] of Object.entries({ ORG: company, TITLE: title, TEL: phone, EMAIL: email })) {
    if (value?.trim()) lines.push(`${key}:${escapeVCardText(value.trim())}`)
  }
  if (website?.trim()) {
    const url = website.trim()
    if (!/^https?:\/\/[^\s]+$/i.test(url) || !URL.canParse(url)) throw new Error('Enter a complete website URL beginning with https:// or http://.')
    lines.push(`URL:${url}`)
  }
  lines.push('END:VCARD', '')
  return lines.map(foldVCardLine).join('\r\n')
}

function canvasPng(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob)
      else reject(new Error('The PNG could not be created.'))
    }, 'image/png')
  })
}

export async function makeQr(payload: string) {
  if (!payload.trim()) throw new Error('Enter content for the QR code.')
  if (encoder.encode(payload).length > MAX_QR_BYTES) throw new Error('The content is too long for a QR code.')
  const { default: QRCode } = await import('qrcode')
  const canvas = document.createElement('canvas')
  let markup: string
  try {
    await QRCode.toCanvas(canvas, payload, QR_OPTIONS)
    markup = await QRCode.toString(payload, { ...QR_OPTIONS, type: 'svg' })
  } catch {
    throw new Error('The content could not fit in a QR code. Try a shorter message.')
  }
  return { png: await canvasPng(canvas), svg: new Blob([markup], { type: 'image/svg+xml' }) }
}

export async function decodeQrPixels({ data, width, height }: Pick<ImageData, 'data' | 'width' | 'height'>) {
  const { default: jsQR } = await import('jsqr')
  return jsQR(data, width, height, { inversionAttempts: 'attemptBoth' })?.data ?? null
}

export async function scanQr(file: Blob) {
  if (file.size > MAX_IMAGE_BYTES) throw new Error('Choose an image no larger than 20 MiB.')
  const kind = await detectFileType(file)
  if (!kind || !['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp', 'image/avif'].includes(kind.mime)) {
    throw new Error('Choose a PNG, JPEG, WebP, GIF, BMP or AVIF image.')
  }
  const image = await createImageBitmap(new Blob([file], { type: kind.mime })).catch(() => {
    throw new Error('This browser could not open the image.')
  })
  const canvas = document.createElement('canvas')
  try {
    if (image.width * image.height > MAX_IMAGE_PIXELS) throw new Error('Choose an image no larger than 32 megapixels.')
    const scale = Math.min(1, MAX_SCAN_EDGE / Math.max(image.width, image.height))
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('The image decoder is unavailable in this browser.')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await decodeQrPixels(context.getImageData(0, 0, canvas.width, canvas.height))
  } finally {
    image.close()
    canvas.width = canvas.height = 0
  }
}

const RETAIL_LENGTHS = { EAN13: 13, EAN8: 8, UPC: 12 }
export type BarcodeFormat = keyof typeof RETAIL_LENGTHS | 'CODE128' | 'CODE39' | 'ITF'

export function normalizeBarcode(format: BarcodeFormat, input: string) {
  if (format === 'EAN13' || format === 'EAN8' || format === 'UPC') {
    const length = RETAIL_LENGTHS[format]
    const value = input.trim()
    if (!/^\d+$/.test(value) || (value.length !== length && value.length !== length - 1)) {
      throw new Error(`Enter ${length - 1} digits, or ${length} digits including the check digit.`)
    }
    const body = value.slice(0, length - 1)
    const sum = Array.from(body).reverse().reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 3 : 1), 0)
    const checkDigit = String((10 - sum % 10) % 10)
    if (value.length === length && value.at(-1) !== checkDigit) throw new Error(`Incorrect check digit. Expected ${checkDigit}.`)
    return { value: body + checkDigit, checkDigit }
  }

  if (!input.trim() || input.length > 80) throw new Error('Enter barcode content of up to 80 characters.')
  if (format === 'ITF' && (!/^\d+$/.test(input) || input.length % 2 !== 0)) throw new Error('ITF needs an even number of digits.')
  if (format === 'CODE39' && !/^[A-Za-z0-9 $.%+\/-]+$/.test(input)) throw new Error('Use letters A–Z, digits, spaces or . $ % + / - for Code 39.')
  if (format === 'CODE128' && !/^[ -~]+$/.test(input)) throw new Error('Code 128 supports printable ASCII characters.')
  return { value: format === 'CODE39' ? input.toUpperCase() : input, checkDigit: null }
}

export async function makeBarcode(format: BarcodeFormat, input: string) {
  const normalized = normalizeBarcode(format, input)
  const { default: JsBarcode } = await import('jsbarcode')
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const canvas = document.createElement('canvas')
  const options = { format, width: 2, height: 84, margin: 24, fontSize: 18 }
  JsBarcode(svg, normalized.value, options)
  JsBarcode(canvas, normalized.value, options)
  return {
    ...normalized,
    png: await canvasPng(canvas),
    svg: new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }),
  }
}
