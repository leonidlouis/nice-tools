import { analyticsPath, type AnalyticsEventName } from './analytics-events'

let visitId: string | undefined
let enabled = false

export function enableAnalytics() {
  enabled = true
}

function capture(event: AnalyticsEventName, path: string, vital?: { name: string; value: number }) {
  if (!enabled || typeof window === 'undefined' || process.env.NODE_ENV !== 'production') return
  if (navigator.doNotTrack === '1' || ('globalPrivacyControl' in navigator && navigator.globalPrivacyControl === true)) return
  if (!crypto.randomUUID) return
  visitId ??= crypto.randomUUID()
  void fetch('/api/analytics', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event, path: analyticsPath(path), visitId, vital }),
    credentials: 'omit',
    keepalive: true,
    mode: 'same-origin',
    referrerPolicy: 'no-referrer',
  }).catch(() => {
    // Analytics failures have no effect on the tool.
  })
}

export function sendEvent(event: AnalyticsEventName, path?: string) {
  if (typeof window !== 'undefined') capture(event, path ?? window.location.pathname)
}

export function sendVital(path: string, name: string, value: number) {
  capture('web_vital', path, { name, value })
}
