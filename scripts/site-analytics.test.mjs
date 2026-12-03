import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { build } from 'esbuild'

const { outputFiles } = await build({
  stdin: {
    contents: "export { POST } from './src/app/api/analytics/route'; export { publicHrefs } from './src/lib/catalog';",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
})
const { POST, publicHrefs } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))
const origin = 'https://tools.bylouis.io'
const visitId = '68d227d6-ccc6-4f7c-a33d-03294cb1dbee'
const requests = []
const logs = []
const original = { fetch: globalThis.fetch, info: console.info, key: process.env.NEXT_PUBLIC_POSTHOG_KEY, host: process.env.NEXT_PUBLIC_POSTHOG_HOST }

process.env.NEXT_PUBLIC_POSTHOG_KEY = 'fixture-token'
process.env.NEXT_PUBLIC_POSTHOG_HOST = 'https://eu.posthog.com'
globalThis.fetch = async (url, options) => {
  requests.push({ url: String(url), data: JSON.parse(options.body), options })
  return Response.json({ status: 'Ok' })
}
console.info = line => { logs.push(JSON.parse(line)) }
after(() => {
  globalThis.fetch = original.fetch
  console.info = original.info
  for (const [key, value] of [['NEXT_PUBLIC_POSTHOG_KEY', original.key], ['NEXT_PUBLIC_POSTHOG_HOST', original.host]]) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

function send(payload, headers = {}) {
  return POST(new Request(origin + '/api/analytics', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ event: '$pageview', visitId, ...payload }),
  }))
}

test('each public tool path and settings forwards an anonymous pageview', async () => {
  for (const path of ['/', '/settings', ...publicHrefs()]) {
    const response = await send({ path })
    assert.equal(response.status, 204, path)
    assert.equal(response.headers.get('x-analytics-forwarded'), 'posthog', path)
    assert.equal(requests.at(-1).data.properties.$pathname, path)
  }
})

test('only sends allowed analytics fields and keeps the local summary identifier-free', async () => {
  const filename = 'fixture-sensitive-document.pdf'
  await send({ path: '/tools/pdf-preflight', filename, query: '?input=private', referrer: 'https://example.com/secret' })
  const forwarded = requests.at(-1)
  assert.equal(forwarded.url, 'https://eu.i.posthog.com/i/v0/e/')
  assert.deepEqual(forwarded.data, {
    api_key: 'fixture-token', event: '$pageview', distinct_id: visitId,
    properties: {
      $pathname: '/tools/pdf-preflight', $current_url: origin + '/tools/pdf-preflight',
      $process_person_profile: false, $geoip_disable: true,
    },
  })
  assert.deepEqual(logs.at(-1), { source: 'site-analytics', event: '$pageview', path: '/tools/pdf-preflight' })

  await send({ path: '/invalid/' + filename + '?data=private' })
  assert.equal(requests.at(-1).data.properties.$pathname, '/404')
  assert.deepEqual(logs.at(-1), { source: 'site-analytics', event: '$pageview', path: '/404' })
  assert.ok(!JSON.stringify([forwarded, logs.at(-1)]).includes(filename))
})

test('collects numeric vitals and rejects opt-outs, oversized bodies, unknown events and cross-site posts', async () => {
  const path = '/tools/json-formatter'
  const response = await send({ event: 'web_vital', path, vital: { name: 'INP', value: 17.125, element: 'private-user-data' } })
  assert.equal(response.status, 204)
  assert.equal(requests.at(-1).data.properties.metric, 'INP')
  assert.equal(requests.at(-1).data.properties.value, 17)
  assert.deepEqual(logs.at(-1).vital, { name: 'INP', value: 17 })
  const count = requests.length
  assert.equal((await send({ path }, { dnt: '1' })).status, 204)
  assert.equal((await send({ path }, { 'sec-gpc': '1' })).status, 204)
  assert.equal((await send({ path }, { origin: 'https://example.com' })).status, 403)
  assert.equal((await send({ path }, { 'content-type': 'text/plain' })).status, 415)
  for (const payload of [
    { path, event: 'unrecognized' },
    { path, visitId: 'input-data' },
    { path, sample: 'x'.repeat(2000) },
    { path, event: 'web_vital', vital: { name: 'url', value: 1 } },
  ]) {
    assert.equal((await send(payload)).status, 400)
  }
  assert.equal(requests.length, count)
})

test('first-party totals still log when the PostHog integration is missing or unavailable', async () => {
  const count = requests.length
  delete process.env.NEXT_PUBLIC_POSTHOG_KEY
  const local = await send({ path: '/' })
  assert.equal(local.status, 204)
  assert.equal(local.headers.get('x-analytics-forwarded'), null)
  assert.equal(requests.length, count)
  assert.deepEqual(logs.at(-1), { source: 'site-analytics', event: '$pageview', path: '/' })
  process.env.NEXT_PUBLIC_POSTHOG_KEY = 'fixture-token'
  const upstream = globalThis.fetch
  globalThis.fetch = async () => Response.json({ status: 0 })
  try {
    assert.equal((await send({ path: '/settings' })).status, 502)
    assert.deepEqual(logs.at(-1), { source: 'site-analytics', event: '$pageview', path: '/settings' })
  } finally {
    globalThis.fetch = upstream
  }
})
