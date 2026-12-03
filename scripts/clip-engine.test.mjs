// Run with node --test scripts/clip-engine.test.mjs. Fast checks for the clip edit rules;
// scripts/clip-browser.test.mjs exports and decodes real media.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const directory = await mkdtemp(join(tmpdir(), 'nice-tools-clip-engine-'))
after(() => rm(directory, { recursive: true, force: true }))
await build({
  stdin: {
    contents: `
      export { planClipJob, gifDelayCentiseconds } from './src/lib/clip-ffmpeg'
      export { readGifInfo, checkGifBounds } from './src/lib/clip-gif'
      export { evenTimes, intervalTimes, scaledSize } from './src/lib/clip-frames'
      export { packFileName, readWebpInfo, validatePackSettings } from './src/lib/clip-pack'
    `,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  outfile: join(directory, 'lib.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  alias: { '@': './src' },
  logLevel: 'error',
})
const lib = await import(pathToFileURL(join(directory, 'lib.mjs')).href)

test('video edits combine into one filter chain and keep audio only when asked', () => {
  const plan = lib.planClipJob({
    kind: 'video', format: 'mp4', audio: 'remove', range: { start: 1.25, end: 3 },
    crop: { x: 10, y: 20, width: 100, height: 60 }, rotate: 270, flip: 'vertical', maxWidth: 640,
  })
  const args = plan.args.join(' ')
  assert.match(args, /-ss 1\.25 -i input -t 1\.75 /)
  assert.match(args, /-vf crop=100:60:10:20,transpose=cclock,vflip,scale=/)
  assert.match(args, / -an /)
  assert.equal(plan.requires, 'mp4')
  assert.equal(plan.duration, 1.75)
  assert.equal(lib.planClipJob({ kind: 'video', format: 'webm', audio: 'remove' }).requires, 'gifv')
  assert.equal(lib.planClipJob({ kind: 'video', format: 'webm', audio: 'remove', copyVideo: true }).requires, null)
})

test('invalid edits are rejected before they reach FFmpeg', () => {
  const reject = (edit, pattern) => assert.throws(() => lib.planClipJob(edit), pattern)
  reject({ kind: 'video', format: 'mp4', audio: 'remove', copyVideo: true, range: { start: 0, end: 1 } }, /Copying/)
  reject({ kind: 'video', format: 'mp4', audio: 'keep', crop: { x: 0, y: 0, width: 101, height: 60 } }, /even width/)
  reject({ kind: 'video', format: 'mp4', audio: 'keep', range: { start: 2, end: 2.01 } }, /at least 0\.05/)
  reject({ kind: 'audio', format: 'wav', gainDb: 31 }, /volume change/)
  reject({ kind: 'audio', format: 'wav', fadeOut: 1 }, /needs the clip end/)
  reject({ kind: 'gif', range: { start: 0, end: 30.5 }, fps: 10, maxWidth: 320, colors: 128, loop: true }, /up to 30 seconds/)
  reject({ kind: 'webp', range: { start: 0, end: 2 }, fps: 60, maxWidth: 320, quality: 75, loop: true }, /frame rate/)
  reject({ kind: 'gif-maker', frameCount: 301, frameDelayMs: 100, colors: 256, loop: true }, /1 to 300 images/)
})

test('GIF delays round to hundredths and the maker reads one PNG per frame', () => {
  assert.equal(lib.gifDelayCentiseconds(125), 13)
  assert.throws(() => lib.gifDelayCentiseconds(10), /frame delay/)
  const plan = lib.planClipJob({ kind: 'gif-maker', frameCount: 3, frameDelayMs: 250, colors: 64, loop: false })
  assert.deepEqual(plan.inputs, ['frame_0001.png', 'frame_0002.png', 'frame_0003.png'])
  assert.match(plan.args.join(' '), /-framerate 100\/25 .* -loop -1 /)
})

test('reads GIF frames, delays and loop count, and bounds large GIFs', async () => {
  const path = join(directory, 'delays.gif')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=64x48:rate=5', '-frames:v', '4', '-loop', '0', path])
  const info = lib.readGifInfo(new Uint8Array(await readFile(path)))
  assert.deepEqual({ ...info, delaysMs: undefined }, { width: 64, height: 48, frames: 4, delaysMs: undefined, loopCount: 0 })
  assert.ok(info.delaysMs.every((delay) => delay === 200))
  assert.throws(() => lib.readGifInfo(new TextEncoder().encode('GIF89a')), /ends unexpectedly|no frames/)
  assert.throws(() => lib.readGifInfo(new TextEncoder().encode('PNG...')), /not a GIF/)
  assert.throws(() => lib.checkGifBounds({ width: 4000, height: 4000, frames: 20, delaysMs: [], loopCount: 0 }), /too many large frames/)
})

test('frame times stay inside the range and respect the frame limit', () => {
  assert.deepEqual(lib.evenTimes({ start: 0, end: 4 }, 4), [0.5, 1.5, 2.5, 3.5])
  assert.deepEqual(lib.intervalTimes({ start: 1, end: 2 }, 0.25), [1, 1.25, 1.5, 1.75])
  assert.throws(() => lib.intervalTimes({ start: 0, end: 60 }, 0.1), /600 frames/)
  assert.deepEqual(lib.scaledSize({ width: 1920, height: 1080 }, 640), { width: 640, height: 360 })
  assert.deepEqual(lib.scaledSize({ width: 320, height: 180 }, 640), { width: 320, height: 180 })
})

test('Demo Clip Pack names match and the poster must sit inside the range', () => {
  assert.equal(lib.packFileName('Launch demo.mov', 'webm', 'jpeg'), 'Launch demo-clip.webm')
  assert.equal(lib.packFileName('Launch demo.mov', 'webp', 'jpeg'), 'Launch demo-clip.webp')
  assert.equal(lib.packFileName('Launch demo.mov', 'poster', 'jpeg'), 'Launch demo-clip-poster.jpg')
  const settings = { range: { start: 1, end: 3 }, posterTime: 3, maxWidth: 640, fps: 12, webpQuality: 75, keepAudio: false, posterFormat: 'png' }
  assert.throws(() => lib.validatePackSettings(settings), /poster time inside/)
  assert.doesNotThrow(() => lib.validatePackSettings({ ...settings, posterTime: 1 }))
})

test('reads the frame count of an animated WebP from its chunks', () => {
  const chunk = (type, body) => {
    const size = Buffer.alloc(4)
    size.writeUInt32LE(body.length)
    return Buffer.concat([Buffer.from(type), size, body, body.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)])
  }
  const vp8x = Buffer.alloc(10)
  vp8x[0] = 0x02
  vp8x.writeUIntLE(319, 4, 3)
  vp8x.writeUIntLE(179, 7, 3)
  const body = Buffer.concat([Buffer.from('WEBP'), chunk('VP8X', vp8x), chunk('ANIM', Buffer.alloc(6)), chunk('ANMF', Buffer.alloc(17)), chunk('ANMF', Buffer.alloc(16))])
  const riff = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), body])
  assert.deepEqual(lib.readWebpInfo(new Uint8Array(riff)), { animated: true, frames: 2, width: 320, height: 180 })
})
