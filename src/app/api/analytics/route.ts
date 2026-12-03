import { parseAnalyticsEvent, postHogOrigin, readAnalyticsBody } from '@/lib/analytics-server'

const siteOrigin = 'https://tools.bylouis.io'

export async function POST(request: Request) {
  const origin = request.headers.get('origin')
  if (origin !== siteOrigin && origin !== new URL(request.url).origin) {
    return new Response(null, { status: 403 })
  }
  if (request.headers.get('sec-gpc') === '1' || request.headers.get('dnt') === '1') return new Response(null, { status: 204 })
  if (request.headers.get('content-type')?.split(';', 1)[0] !== 'application/json') {
    return new Response(null, { status: 415 })
  }

  const capture = parseAnalyticsEvent(await readAnalyticsBody(request))
  if (!capture) return new Response(null, { status: 400 })
  const { event, visitId, path, vital } = capture

  // Independent, identifier-free counts and timings in the host's container logs.
  if (event === '$pageview' || event === 'tool_export' || vital) {
    console.info(JSON.stringify({ source: 'site-analytics', event, path, vital }))
  }

  const token = process.env.NEXT_PUBLIC_POSTHOG_KEY
  if (!token) return new Response(null, { status: 204 })

  try {
    const response = await fetch(new URL('/i/v0/e/', postHogOrigin(process.env.NEXT_PUBLIC_POSTHOG_HOST)), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: token,
        event,
        distinct_id: visitId,
        properties: {
          $pathname: path,
          $current_url: siteOrigin + path,
          $process_person_profile: false,
          $geoip_disable: true,
          ...(vital && { metric: vital.name, value: vital.value }),
        },
      }),
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(4000),
    })
    if (!response.ok) return new Response(null, { status: 502 })
    const result: unknown = await response.json()
    if (!result || typeof result !== 'object' || !('status' in result) || result.status !== 'Ok') {
      return new Response(null, { status: 502 })
    }
    return new Response(null, { status: 204, headers: { 'X-Analytics-Forwarded': 'posthog' } })
  } catch {
    return new Response(null, { status: 502 })
  }
}
