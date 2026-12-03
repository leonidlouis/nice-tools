import { analyticsEvents, analyticsPath, vitalNames } from './analytics-events'

const eventNames = new Set<string>(analyticsEvents)
const vitals = new Set<string>(vitalNames)
const visitPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export const maxAnalyticsBytes = 1024

export function parseAnalyticsEvent(input: unknown) {
  if (!input || typeof input !== 'object') return null
  if (!('event' in input) || typeof input.event !== 'string' || !eventNames.has(input.event)) return null
  if (!('path' in input) || typeof input.path !== 'string' || !('visitId' in input) ||
      typeof input.visitId !== 'string' || !visitPattern.test(input.visitId)) return null
  const { event, visitId } = input
  const path = analyticsPath(input.path)
  if (path === '/404' && event !== '$pageview' && event !== 'web_vital') return null
  if (event !== 'web_vital') return { event, visitId, path }
  const vital = 'vital' in input ? input.vital : null
  if (!vital || typeof vital !== 'object' || !('name' in vital) || typeof vital.name !== 'string' ||
      !vitals.has(vital.name) || !('value' in vital) || typeof vital.value !== 'number' ||
      !Number.isFinite(vital.value) || vital.value < 0 || vital.value > (vital.name === 'CLS' ? 100 : 120_000)) return null
  const value = vital.name === 'CLS' ? Math.round(vital.value * 1000) / 1000 : Math.round(vital.value)
  return { event, visitId, path, vital: { name: vital.name, value } }
}

export async function readAnalyticsBody(request: Request) {
  const reader = request.body?.getReader()
  if (!reader) return null
  const buffer = new Uint8Array(maxAnalyticsBytes)
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) return JSON.parse(new TextDecoder().decode(buffer.subarray(0, size))) as unknown
      if (size + value.byteLength > buffer.byteLength) {
        await reader.cancel()
        return null
      }
      buffer.set(value, size)
      size += value.byteLength
    }
  } catch {
    return null
  } finally {
    reader.releaseLock()
  }
}

export function postHogOrigin(configured: string | undefined) {
  // Restrict the server to the two PostHog Cloud ingestion hosts.
  try {
    return /^eu(?:\.i)?\.posthog\.com$/i.test(new URL(configured ?? '').hostname)
      ? 'https://eu.i.posthog.com' : 'https://us.i.posthog.com'
  } catch {
    return 'https://us.i.posthog.com'
  }
}
