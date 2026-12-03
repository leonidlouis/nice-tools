// Run with node --test scripts/clip-browser.test.mjs.
// Requires Chrome, ffmpeg and ffprobe, plus the public FFmpeg assets from npm install.
// Set CHROME_PATH to override the executable.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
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
const FPS = 24

const run = (command, args) => execFileSync(command, args, { encoding: 'utf8' })
const stderr = (args) => spawnSync('ffmpeg', ['-hide_banner', ...args], { encoding: 'utf8' }).stderr

function probe(path) {
  return JSON.parse(run('ffprobe', ['-v', 'error', '-count_frames', '-show_format', '-show_streams', '-of', 'json', path]))
}

/** First frame of a video as a PNG, so comparisons do not depend on stream start times. */
function firstFrame(path) {
  if (path.endsWith('.png')) return path
  const image = `${path}.first.png`
  run('ffmpeg', ['-v', 'error', '-y', '-i', path, '-frames:v', '1', image])
  return image
}

/** PSNR in dB between two images or first frames (inf when identical). */
function psnr(a, b) {
  const match = /average:(inf|[\d.]+)/.exec(stderr(['-i', firstFrame(a), '-i', firstFrame(b), '-lavfi', '[0:v]format=rgb24[x];[1:v]format=rgb24[y];[x][y]psnr', '-f', 'null', '-']))
  assert.ok(match, `No PSNR for ${a} and ${b}`)
  return match[1] === 'inf' ? Infinity : Number(match[1])
}

/** Writes source frame `index` (optionally filtered) as a PNG. */
function sourceFrame(directory, source, index, filter = '') {
  const path = join(directory, `source-${index}-${filter.replace(/\W+/g, '_')}.png`)
  run('ffmpeg', ['-v', 'error', '-y', '-i', source, '-vf', `select=eq(n\\,${index})${filter ? ',' + filter : ''}`, '-frames:v', '1', path])
  return path
}

const SOURCE_FRAMES = 4 * FPS

/**
 * Index of the source frame that best matches `image` among `expected` and its neighbours.
 * Browser and FFmpeg YUV-to-RGB conversion differ, so the match must win by a margin rather
 * than reach a fixed PSNR.
 */
function bestFrame(directory, source, image, expected) {
  const scores = [expected - 1, expected, expected + 1]
    .filter((index) => index >= 0 && index < SOURCE_FRAMES)
    .map((index) => ({ index, score: psnr(image, sourceFrame(directory, source, index)) }))
    .sort((a, b) => b.score - a.score)
  assert.ok(scores[0].score - scores[1].score > 2, `No clear frame match: ${JSON.stringify(scores)}`)
  return { ...scores[0], scores: scores.map(({ index, score }) => `${index}:${score.toFixed(1)}`).join(' ') }
}

function volume(path, filter = '') {
  const text = stderr(['-i', path, '-af', `${filter ? filter + ',' : ''}volumedetect`, '-f', 'null', '-'])
  return {
    mean: Number(/mean_volume: (-?[\d.]+)/.exec(text)?.[1]),
    max: Number(/max_volume: (-?[\d.]+)/.exec(text)?.[1]),
  }
}

const decodeMd5 = (path) => run('ffmpeg', ['-v', 'error', '-i', path, '-map', '0:v:0', '-f', 'md5', '-']).trim()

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
  const failPending = (error) => {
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

const types = { '.js': 'text/javascript', '.wasm': 'application/wasm', '.mp4': 'video/mp4', '.wav': 'audio/wav', '.gif': 'image/gif' }

test('clip edits export real, decodable media through the browser worker', { timeout: 240_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'nice-tools-clip-'))
  let chrome
  let server
  t.after(async () => {
    if (chrome) await chrome.close()
    if (server) await new Promise((resolve) => server.close(resolve))
    if (!process.env.KEEP_CLIP_OUTPUTS) await rm(directory, { recursive: true, force: true })
    else t.diagnostic(`outputs kept in ${directory}`)
  })

  const clip = join(directory, 'clip.mp4')
  const tone = join(directory, 'tone.wav')
  const gif = join(directory, 'anim.gif')
  run('ffmpeg', [
    '-v', 'error', '-f', 'lavfi', '-i', `testsrc2=size=320x180:rate=${FPS}`,
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
    '-t', '4', '-c:v', 'libx264', '-g', '48', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip,
  ])
  run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'aevalsrc=0.5*sin(2*PI*440*t):s=44100:d=3', '-c:a', 'pcm_s16le', tone])
  run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=96x64:rate=10', '-frames:v', '12', gif])

  await build({
    entryPoints: {
      'workers/video-converter.worker': 'src/workers/video-converter.worker.ts',
      fixture: 'scripts/clip-browser.fixture.ts',
    },
    outdir: directory,
    bundle: true,
    format: 'esm',
    external: ['wasm-webp'],
    logLevel: 'error',
  })

  const requests = []
  server = createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname
    requests.push({ method: req.method, pathname })
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; media-src blob:; img-src blob: data:; worker-src 'self'")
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
  const { targetId } = await chrome.send('Target.createTarget', { url: `http://127.0.0.1:${server.address().port}` })
  const { sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true })
  for (let attempts = 0; attempts < 100; attempts++) {
    const loaded = await chrome.send('Runtime.evaluate', { expression: 'Boolean(window.clipTest)', returnByValue: true }, sessionId).catch(() => null)
    if (loaded?.result?.value) break
    if (attempts === 99) assert.fail('Browser fixture did not load')
    await delay(50)
  }
  const { result, exceptionDetails } = await chrome.send('Runtime.evaluate', {
    expression: 'window.clipTest', awaitPromise: true, returnByValue: true,
  }, sessionId)
  assert.equal(exceptionDetails, undefined, exceptionDetails?.exception?.description)
  assert.equal(result.value.error, undefined, result.value.error)
  const { outputs, timings, partial } = result.value
  t.diagnostic(`timings (ms): ${JSON.stringify(timings)}`)
  t.diagnostic(`partial pack: ${partial.join(' | ')}`)

  const files = {}
  for (const output of outputs) {
    const path = join(directory, `out-${output.label}.${output.extension}`)
    await writeFile(path, Buffer.from(output.bytes, 'base64'))
    files[output.label] = { ...output, path }
  }
  const streams = (label) => {
    const info = probe(files[label].path)
    return {
      info,
      video: info.streams.find((stream) => stream.codec_type === 'video'),
      audio: info.streams.find((stream) => stream.codec_type === 'audio'),
      duration: Number(info.format.duration),
    }
  }
  const near = (actual, expected, tolerance, what) =>
    assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual} is not within ${tolerance} of ${expected}`)

  // Frames come from the source frame shown at each requested time.
  for (const [index, time] of [0, 1.5, 2.02, 3.99].entries()) {
    const frame = files[`frame-${index}`]
    const expected = Math.min(Math.floor(time * FPS + 1e-6), SOURCE_FRAMES - 1)
    near(frame.meta.frameTime, expected / FPS, 0.002, `frame ${index} timestamp`)
    const best = bestFrame(directory, clip, frame.path, expected)
    assert.equal(best.index, expected, `frame at ${time}s matched source frame ${best.index}`)
    t.diagnostic(`frame at ${time}s → ${best.scores}`)
  }
  const sheet = streams('sheet')
  assert.deepEqual([sheet.video.width, sheet.video.height], [500, 220])

  const trim = streams('trim')
  assert.equal(trim.video.codec_name, 'h264')
  assert.equal(trim.audio.codec_name, 'aac')
  near(trim.duration, 1.5, 0.1, 'trim duration')
  near(files.trim.playedDuration, 1.5, 0.1, 'trim playback')
  assert.equal(bestFrame(directory, clip, files.trim.path, FPS).index, FPS, 'trim starts on the frame at 1 s')

  const speed = streams('speed')
  assert.equal(speed.video.codec_name, 'h264')
  assert.equal(speed.audio.codec_name, 'aac')
  near(speed.duration, 2, 0.12, '2× duration')
  near(files.speed.playedDuration, 2, 0.12, '2× playback')
  near(streams('slow').duration, 8, 0.12, '0.5× duration')
  assert.equal(streams('slow').audio, undefined)
  const audio = execFileSync('ffmpeg', ['-v', 'error', '-i', files.speed.path, '-t', '1', '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'])
  const sourceAudio = execFileSync('ffmpeg', ['-v', 'error', '-i', clip, '-t', '1', '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'])
  const crossings = (pcm) => {
    let count = 0
    for (let i = 2; i < pcm.length; i += 2) {
      if (pcm.readInt16LE(i - 2) < 0 && pcm.readInt16LE(i) >= 0) count++
    }
    return count
  }
  near(crossings(audio), crossings(sourceAudio), 8, 'audio pitch at 2×')

  const normalized = streams('audio-normalized')
  near(normalized.duration, 3, 0.05, 'normalized duration')
  assert.equal(normalized.audio.channels, 1)
  const measured = stderr(['-i', files['audio-normalized'].path, '-af', 'ebur128=peak=true', '-f', 'null', '-'])
  const summary = measured.slice(measured.lastIndexOf('Summary:'))
  const loudness = /I:\s*(-?\d+\.\d+) LUFS/.exec(summary)
  const peak = /Peak:\s*(-?\d+\.\d+) dBFS/.exec(summary)
  assert.ok(loudness && peak, summary)
  near(Number(loudness[1]), -16, 0.5, 'normalized integrated loudness')
  assert.ok(Number(peak[1]) <= -1.4, 'true peak stays below the limit')

  const crop = streams('crop')
  assert.deepEqual([crop.video.codec_name, crop.video.width, crop.video.height, crop.audio.codec_name], ['vp8', 160, 100, 'vorbis'])
  const cropScore = psnr(files.crop.path, sourceFrame(directory, clip, 0, 'crop=160:100:40:20'))
  const cropShifted = psnr(files.crop.path, sourceFrame(directory, clip, 0, 'crop=160:100:60:40'))
  t.diagnostic(`crop PSNR ${cropScore.toFixed(1)} dB (a shifted region scores ${cropShifted.toFixed(1)} dB)`)
  assert.ok(cropScore > 35 && cropScore - cropShifted > 5, 'crop shows the chosen region')

  const rotate = streams('rotate')
  assert.deepEqual([rotate.video.codec_name, rotate.video.width, rotate.video.height], ['h264', 180, 320])
  const rotateScore = psnr(files.rotate.path, sourceFrame(directory, clip, 0, 'transpose=clock,hflip'))
  const unflipped = psnr(files.rotate.path, sourceFrame(directory, clip, 0, 'transpose=clock'))
  t.diagnostic(`rotate PSNR ${rotateScore.toFixed(1)} dB (without the flip ${unflipped.toFixed(1)} dB)`)
  assert.ok(rotateScore > 35 && rotateScore - unflipped > 5, 'rotate turns and flips the picture')

  const muteCopy = streams('mute-copy')
  assert.equal(muteCopy.audio, undefined)
  assert.equal(muteCopy.video.codec_name, 'h264')
  assert.equal(decodeMd5(files['mute-copy'].path), decodeMd5(clip), 'mute without re-encoding keeps every video frame')
  const muteWebm = streams('mute-webm')
  assert.deepEqual([muteWebm.video.codec_name, muteWebm.audio], ['vp8', undefined])
  near(muteWebm.duration, 4, 0.1, 'muted WebM duration')

  const extracted = streams('extract-audio')
  assert.deepEqual([extracted.video, extracted.audio.codec_name, extracted.audio.channels], [undefined, 'aac', 1])
  near(extracted.duration, 4, 0.1, 'extracted audio duration')

  const sourceVolume = volume(tone)
  near(streams('audio-trim').duration, 2, 0.01, 'audio trim duration')
  near(volume(files['audio-volume'].path).max - sourceVolume.max, -6, 0.3, 'volume change')
  const fadeStart = volume(files['audio-fade'].path, 'atrim=0:0.2').mean
  const fadeMiddle = volume(files['audio-fade'].path, 'atrim=1.3:1.7').mean
  const fadeEnd = volume(files['audio-fade'].path, 'atrim=2.8:3').mean
  near(fadeMiddle, sourceVolume.mean, 0.3, 'unfaded middle')
  assert.ok(fadeMiddle - fadeStart > 12 && fadeMiddle - fadeEnd > 12, `fades ${fadeStart} / ${fadeMiddle} / ${fadeEnd}`)
  const mp3 = streams('audio-mp3')
  assert.equal(mp3.audio.codec_name, 'mp3')
  near(mp3.duration, 2, 0.08, 'mp3 duration')
  near(volume(files['audio-mp3'].path).max - sourceVolume.max, 3, 0.5, 'mp3 gain')

  const videoGif = streams('video-gif')
  assert.deepEqual([videoGif.video.codec_name, videoGif.video.width, videoGif.video.height, Number(videoGif.video.nb_read_frames)], ['gif', 160, 90, 20])
  near(videoGif.duration, 2, 0.11, 'GIF duration')

  assert.ok(psnr(files['gif-frame-5'].path, sourceFrame(directory, gif, 5)) > 40, 'GIF frame 5 matches the source GIF')
  const made = streams('gif-maker')
  assert.deepEqual([made.video.width, made.video.height, Number(made.video.nb_read_frames)], [200, 150, 3])
  near(made.duration, 0.75, 0.01, 'GIF maker duration')

  const packWebm = streams('pack-webm')
  assert.deepEqual([packWebm.video.codec_name, packWebm.video.width, packWebm.video.height, packWebm.audio], ['vp8', 320, 180, undefined])
  near(packWebm.duration, 2, 0.1, 'pack WebM duration')
  assert.equal(bestFrame(directory, clip, files['pack-webm'].path, FPS).index, FPS, 'pack WebM starts on the range start')
  assert.match(files['pack-webp'].meta, /^Animated, 24 frames, 320×180$/)
  assert.match(files['pack-poster'].meta, /frame at 2\.000 s$/)
  const poster = bestFrame(directory, clip, files['pack-poster'].path, Math.floor(2.02 * FPS))
  assert.equal(poster.index, 48, `poster matched source frame ${poster.index}`)
  assert.ok(partial[2].includes('quality'), 'the failed WebP names its reason')

  for (const label of ['trim', 'crop', 'rotate', 'mute-copy', 'mute-webm', 'extract-audio', 'audio-trim', 'audio-mp3', 'video-gif', 'gif-maker', 'pack-webm']) {
    run('ffmpeg', ['-v', 'error', '-i', files[label].path, '-f', 'null', '-'])
  }
  assert.ok(requests.every(({ method }) => method === 'GET'))
  assert.ok(requests.every(({ pathname }) => !pathname.startsWith('http')))
})
