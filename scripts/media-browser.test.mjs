// Run with node --test scripts/media-browser.test.mjs.
// Requires Chrome, ffmpeg and ffprobe. Set CHROME_PATH to override the executable.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createReadStream, existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from 'esbuild'

const chromePath = process.env.CHROME_PATH ?? (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : 'google-chrome')

function run(command, args) {
  return execFileSync(command, args, { encoding: 'utf8' })
}

function startChrome(directory) {
  const chrome = spawn(chromePath, [
    '--headless', '--disable-background-networking', '--remote-debugging-pipe',
    '--autoplay-policy=no-user-gesture-required', '--log-level=3', '--test-type',
    '--disable-component-update', '--disable-breakpad', '--no-first-run',
    `--user-data-dir=${join(directory, 'chrome')}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
  let nextId = 0
  let buffer = ''
  const pending = new Map()
  const closed = new Promise((resolve) => chrome.once('close', resolve))

  function failPending(error) {
    for (const { reject } of pending.values()) reject(error)
    pending.clear()
  }
  chrome.once('error', failPending)
  chrome.once('close', () => failPending(new Error('Chrome closed')))

  chrome.stdio[4].setEncoding('utf8').on('data', (chunk) => {
    buffer += chunk
    const frames = buffer.split('\0')
    buffer = frames.pop()
    for (const frame of frames) {
      const { id, result, error } = JSON.parse(frame)
      const request = pending.get(id)
      if (!request) continue
      pending.delete(id)
      if (error) request.reject(new Error(error.message))
      else request.resolve(result)
    }
  })

  return {
    send(method, params = {}, sessionId) {
      const id = ++nextId
      const result = new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
      chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0', (error) => {
        if (error) failPending(error)
      })
      return result
    },
    async close() {
      chrome.stdio[3].destroy()
      chrome.stdio[4].destroy()
      chrome.kill('SIGKILL')
      await closed
    },
  }
}

const types = {
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.mp4': 'video/mp4',
  '.wav': 'audio/wav',
}

test('exports playable media locally through the browser worker', { timeout: 90_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'nice-tools-media-'))
  let chrome
  let server
  t.after(async () => {
    if (chrome) await chrome.close()
    if (server) await new Promise((resolve) => server.close(resolve))
    await rm(directory, { recursive: true, force: true })
  })
  const fixture = join(directory, 'clip.mp4')
  run('ffmpeg', [
    '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=192x108:rate=24',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
    '-t', '1.25', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', fixture,
  ])

  run('ffmpeg', [
    '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=44100',
    '-t', '1.2', '-c:a', 'pcm_s16le', join(directory, 'tone.wav'),
  ])

  await build({
    entryPoints: {
      'workers/video-converter.worker': 'src/workers/video-converter.worker.ts',
      'fixture': 'scripts/media-browser.fixture.ts',
    },
    outdir: directory,
    bundle: true,
    format: 'esm',
    external: ['wasm-webp'],
  })

  const requests = []
  server = createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname
    requests.push({ method: req.method, pathname })
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; media-src blob:; img-src blob:; worker-src 'self'")
    if (pathname === '/') {
      res.setHeader('Content-Type', 'text/html')
      res.end('<!doctype html><meta charset="utf-8"><script src="/fixture.js" type="module"></script>')
      return
    }
    const testPath = join(directory, pathname)
    const path = existsSync(testPath) ? testPath : join('public', pathname)
    if (!existsSync(path)) {
      res.writeHead(404).end()
      return
    }
    res.setHeader('Content-Type', types[extname(path)] ?? 'application/octet-stream')
    createReadStream(path).pipe(res)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  chrome = startChrome(directory)
  const url = `http://127.0.0.1:${server.address().port}`
  const { targetId } = await chrome.send('Target.createTarget', { url })
  const { sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true })
  for (let attempts = 0; attempts < 100; attempts++) {
    const loaded = await chrome.send('Runtime.evaluate', {
      expression: 'Boolean(window.mediaTest)', returnByValue: true,
    }, sessionId).catch(() => null)
    if (loaded?.result?.value) break
    if (attempts === 99) assert.fail('Browser fixture did not load')
    await delay(50)
  }
  const { result, exceptionDetails } = await chrome.send('Runtime.evaluate', {
    expression: 'window.mediaTest',
    awaitPromise: true,
    returnByValue: true,
  }, sessionId)
  assert.equal(exceptionDetails, undefined, exceptionDetails?.exception?.description)
  assert.equal(result.value.error, undefined, `${result.value.error}
${[...new Set(requests.map(({ pathname }) => pathname))].join(', ')}`)
  const { outputs } = result.value
  assert.equal(outputs.length, 10)
  for (const { label, extension, width, height, bytes, videoCodecs, audioCodecs, duration, sampleRate, channels } of outputs) {
    const path = join(directory, `verified-${label}.${extension}`)
    await writeFile(path, Buffer.from(bytes, 'base64'))
    const info = JSON.parse(run('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', path]))
    const video = info.streams.find((stream) => stream.codec_type === 'video')
    const audio = info.streams.find((stream) => stream.codec_type === 'audio')
    assert.ok(videoCodecs.includes(video?.codec_name ?? null), `Got ${video?.codec_name} in ${label}`)
    assert.equal(video?.width, width)
    assert.equal(video?.height, height)
    assert.ok(audioCodecs.includes(audio?.codec_name ?? null), `Got ${audio?.codec_name} in ${label}`)
    if (sampleRate !== undefined) assert.equal(Number(audio?.sample_rate), sampleRate)
    if (channels !== undefined) assert.equal(audio?.channels, channels)
    assert.ok(Math.abs(Number(info.format.duration) - duration) < 0.15)
    run('ffmpeg', ['-v', 'error', '-i', path, '-f', 'null', '-'])
    t.diagnostic(`${label} (${extension}): ${video?.codec_name ?? 'audio only'} / ${audio?.codec_name ?? 'silent'}, ${width ?? '-'}×${height ?? '-'}, ${info.format.duration}s, ${info.format.size} bytes`)
  }
  assert.ok(requests.every(({ method }) => method === 'GET'))
  assert.ok(requests.some(({ pathname }) => pathname === '/ffmpeg/ffmpeg-core.wasm'))
  assert.ok(requests.some(({ pathname }) => pathname === '/ffmpeg/ffmpeg-core.mt.wasm'))
})
