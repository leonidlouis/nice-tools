import { peakColumns, readPeaks, waveformImage } from '../src/lib/clip-audio'
import { captureFrames, contactSheet, openVideo } from '../src/lib/clip-frames'
import { readGifInfo, renderGifFrames } from '../src/lib/clip-gif'
import { exportDemoClipPack, type PackSettings } from '../src/lib/clip-pack'
import { closeClipWorker, getClipEncoderSupport, runClipEdit } from '../src/lib/clip-runner'
import type { ClipEdit } from '../src/lib/clip-types'

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

async function fixture(path: string) {
  const blob = await (await fetch(path)).blob()
  return new File([blob], path.slice(1), { type: blob.type })
}

async function toBase64(data: Blob | ArrayBuffer) {
  const view = new Uint8Array(data instanceof Blob ? await data.arrayBuffer() : data)
  let text = ''
  for (let i = 0; i < view.length; i += 0x8000) text += String.fromCharCode(...view.subarray(i, i + 0x8000))
  return btoa(text)
}

async function rejectWith(operation: Promise<unknown>, pattern: RegExp) {
  try {
    await operation
  } catch (error) {
    check(pattern.test(String(error)), `Unexpected error: ${String(error)}`)
    return
  }
  throw new Error(`Expected rejection matching ${pattern}`)
}

async function playback(blob: Blob, kind: 'audio' | 'video') {
  const url = URL.createObjectURL(blob)
  const element = document.createElement(kind)
  try {
    element.src = url
    element.muted = true
    const ended = new Promise<void>((resolve, reject) => {
      element.addEventListener('ended', () => resolve(), { once: true })
      element.addEventListener('error', () => reject(new Error(`Playback failed for ${blob.type}`)), { once: true })
    })
    await element.play()
    let timer = 0
    await Promise.race([ended, new Promise((_, reject) => { timer = window.setTimeout(() => reject(new Error('Playback timed out')), 10_000) })])
    window.clearTimeout(timer)
    return element.duration
  } finally {
    element.pause()
    element.removeAttribute('src')
    element.load()
    URL.revokeObjectURL(url)
  }
}

async function decodeImage(blob: Blob) {
  const bitmap = await createImageBitmap(blob)
  const size = { width: bitmap.width, height: bitmap.height }
  bitmap.close()
  return size
}

/** Decodes every frame of an animated image with the browser's own decoder. */
async function decodeAllFrames(blob: Blob) {
  const decoder = new ImageDecoder({ data: await blob.arrayBuffer(), type: blob.type })
  try {
    await decoder.tracks.ready
    const count = decoder.tracks.selectedTrack?.frameCount ?? 0
    for (let frameIndex = 0; frameIndex < count; frameIndex++) (await decoder.decode({ frameIndex })).image.close()
    return count
  } finally {
    decoder.close()
  }
}

type Output = { label: string; extension: string; bytes: string; playedDuration?: number; meta?: unknown }

async function run() {
  const [clip, tone] = await Promise.all([fixture('/clip.mp4'), fixture('/tone.wav')])
  const gifSource = await fixture('/anim.gif')
  const support = await getClipEncoderSupport()
  check(support.mp4 && support.webm && support.gif && support.webp && support.m4a && support.wav, `Missing encoders ${JSON.stringify(support)}`)
  const outputs: Output[] = []
  const timings: Record<string, number> = {}
  const timed = async <T>(label: string, task: () => Promise<T>) => {
    const started = performance.now()
    try { return await task() } finally { timings[label] = Math.round(performance.now() - started) }
  }
  const edit = async (label: string, extension: string, clipEdit: ClipEdit, source: Blob = clip, kind?: 'audio' | 'video') => {
    const [file] = await timed(label, () => runClipEdit({ edit: clipEdit, sources: [source] }))
    const blob = new Blob([file.data], { type: kind === 'audio' ? 'audio/' + extension : 'video/' + extension })
    outputs.push({ label, extension, bytes: await toBase64(blob), playedDuration: kind ? await playback(blob, kind) : undefined })
    return file
  }

  // Video frames, thumbnails and the decoded-frame timeline.
  const video = await openVideo(clip)
  try {
    check(video.width === 320 && video.height === 180 && Math.abs(video.duration - 4) < 0.05, `Bad source ${video.width}x${video.height} ${video.duration}`)
    const frames = await timed('frames', () => captureFrames(video, [0, 1.5, 2.02, 3.99], { format: 'png' }))
    for (const [index, frame] of frames.entries()) {
      check(frame.width === 320 && frame.height === 180, 'Frame size')
      outputs.push({ label: `frame-${index}`, extension: 'png', bytes: await toBase64(frame.blob), meta: { time: frame.time, frameTime: frame.frameTime } })
    }
    const scaled = await captureFrames(video, [1], { format: 'jpeg', maxWidth: 160 })
    check(scaled[0].blob.type === 'image/jpeg', 'JPEG frame type')
    check((await decodeImage(scaled[0].blob)).width === 160, 'Scaled frame width')
    await rejectWith(captureFrames(video, [4.5]), /Choose times/)
    const sheet = await timed('thumbnails', () => contactSheet(video, {
      columns: 4, rows: 3, thumbWidth: 120, gap: 4, background: '#111111', labels: true, format: 'png', range: { start: 0, end: video.duration },
    }))
    const sheetSize = await decodeImage(sheet.blob)
    check(sheetSize.width === 4 * 120 + 5 * 4 && sheetSize.height === 3 * 68 + 4 * 4, `Sheet size ${JSON.stringify(sheetSize)}`)
    outputs.push({ label: 'sheet', extension: 'png', bytes: await toBase64(sheet.blob) })
  } finally {
    video.dispose()
  }

  // Video edits.
  await edit('trim', 'mp4', { kind: 'video', format: 'mp4', audio: 'keep', range: { start: 1, end: 2.5 } }, clip, 'video')
  await edit('speed', 'mp4', { kind: 'video', format: 'mp4', audio: 'keep', speed: 2 }, clip, 'video')
  await edit('slow', 'webm', { kind: 'video', format: 'webm', audio: 'remove', speed: 0.5 })
  await edit('crop', 'webm', { kind: 'video', format: 'webm', audio: 'keep', crop: { x: 40, y: 20, width: 160, height: 100 } }, clip, 'video')
  await edit('rotate', 'mp4', { kind: 'video', format: 'mp4', audio: 'keep', rotate: 90, flip: 'horizontal' }, clip, 'video')
  await edit('mute-copy', 'mp4', { kind: 'video', format: 'mp4', audio: 'remove', copyVideo: true }, clip, 'video')
  await edit('mute-webm', 'webm', { kind: 'video', format: 'webm', audio: 'remove' }, clip, 'video')
  await rejectWith(runClipEdit({ edit: { kind: 'video', format: 'mp4', audio: 'remove', copyVideo: true, rotate: 90 }, sources: [clip] }), /Copying the video stream/)
  await rejectWith(runClipEdit({ edit: { kind: 'video', format: 'mp4', audio: 'keep', crop: { x: 0, y: 0, width: 15, height: 10 } }, sources: [clip] }), /even width/)

  // Audio from video, and audio edits.
  await edit('extract-audio', 'm4a', { kind: 'audio', format: 'm4a' }, clip, 'audio')
  await edit('audio-trim', 'wav', { kind: 'audio', format: 'wav', range: { start: 0.5, end: 2.5 } }, tone, 'audio')
  await edit('audio-volume', 'wav', { kind: 'audio', format: 'wav', gainDb: -6 }, tone, 'audio')
  await edit('audio-normalized', 'wav', { kind: 'audio', format: 'wav', normalizeLufs: -16 }, tone, 'audio')
  await edit('audio-fade', 'wav', { kind: 'audio', format: 'wav', range: { start: 0, end: 3 }, fadeIn: 1, fadeOut: 1 }, tone, 'audio')
  await edit('audio-mp3', 'mp3', { kind: 'audio', format: 'mp3', range: { start: 0, end: 2 }, gainDb: 3 }, tone, 'audio')
  await rejectWith(runClipEdit({ edit: { kind: 'audio', format: 'wav', range: { start: 0, end: 1 }, fadeIn: 0.8, fadeOut: 0.8 }, sources: [tone] }), /fades are longer/)

  const peaks = await timed('waveform', () => readPeaks(tone))
  check(Math.abs(peaks.duration - 3) < 0.01 && peaks.sampleRate === 44_100, `Peaks timeline ${peaks.duration} ${peaks.sampleRate}`)
  const columns = peakColumns(peaks, 30)
  const loudest = Math.max(...columns.max)
  check(loudest > 0.45 && loudest < 0.55, `Peak level ${loudest}`)
  const waveform = await waveformImage(peaks, { width: 600, height: 120, color: '#0d9488', background: null, mode: 'bars' })
  const waveformSize = await decodeImage(waveform)
  check(waveformSize.width === 600 && waveformSize.height === 120, 'Waveform size')
  const videoPeaks = await readPeaks(clip)
  check(Math.abs(videoPeaks.duration - 4) < 0.1, 'Peaks from a video soundtrack')

  // GIFs.
  await edit('video-gif', 'gif', { kind: 'gif', range: { start: 0.5, end: 2.5 }, fps: 10, maxWidth: 160, colors: 128, loop: true })
  const gifInfo = readGifInfo(new Uint8Array(await gifSource.arrayBuffer()))
  check(gifInfo.frames === 12 && gifInfo.width === 96 && gifInfo.height === 64, `GIF info ${JSON.stringify(gifInfo)}`)
  const gifFrames = await timed('gif-frames', () => runClipEdit({ edit: { kind: 'gif-frames' }, sources: [gifSource] }))
  check(gifFrames.length === gifInfo.frames, `Unpacked ${gifFrames.length} of ${gifInfo.frames} frames`)
  for (const [index, frame] of gifFrames.entries()) {
    const size = await decodeImage(new Blob([frame.data], { type: 'image/png' }))
    check(size.width === 96 && size.height === 64 && frame.name === `frame_${String(index + 1).padStart(4, '0')}.png`, 'GIF frame')
  }
  outputs.push({ label: 'gif-frame-5', extension: 'png', bytes: await toBase64(gifFrames[5].data) })

  const swatches = await Promise.all([['#ff0000', 120, 80], ['#00ff00', 80, 120], ['#0000ff', 200, 100]].map(async ([color, width, height]) => {
    const canvas = new OffscreenCanvas(width as number, height as number)
    const context = canvas.getContext('2d')!
    context.fillStyle = color as string
    context.fillRect(0, 0, canvas.width, canvas.height)
    return canvas.convertToBlob({ type: 'image/png' })
  }))
  const pngFrames = await renderGifFrames(swatches, { width: 200, height: 150, fit: 'contain', background: '#ffffff' })
  const [made] = await timed('gif-maker', () => runClipEdit({
    edit: { kind: 'gif-maker', frameCount: 3, frameDelayMs: 250, colors: 64, loop: true }, sources: pngFrames,
  }))
  const madeInfo = readGifInfo(new Uint8Array(made.data))
  check(madeInfo.frames === 3 && madeInfo.delaysMs.every(delay => delay === 250) && madeInfo.loopCount === 0,
    `GIF maker info ${JSON.stringify(madeInfo)}`)
  check(madeInfo.width === 200 && madeInfo.height === 150, 'GIF maker size')
  outputs.push({ label: 'gif-maker', extension: 'gif', bytes: await toBase64(made.data) })

  // Bounds and cancellation.
  await rejectWith(runClipEdit({ edit: { kind: 'gif', range: { start: 0, end: 31 }, fps: 10, maxWidth: 160, colors: 64, loop: true }, sources: [clip] }), /up to 30 seconds/)
  const controller = new AbortController()
  const cancelled = runClipEdit({
    edit: { kind: 'video', format: 'mp4', audio: 'keep' }, sources: [clip], signal: controller.signal,
    onProgress: ({ phase }) => { if (phase === 'converting') controller.abort() },
  })
  await rejectWith(cancelled, /AbortError/)

  // Demo Clip Pack, then the same pack with a WebP setting the encoder rejects.
  const settings: PackSettings = {
    range: { start: 1, end: 3 }, posterTime: 2.02, maxWidth: 320, fps: 12, webpQuality: 70, keepAudio: false, posterFormat: 'png',
  }
  const pack = await timed('demo-pack', () => exportDemoClipPack({ file: clip, settings }))
  const packed = pack.map(outcome => outcome.status === 'done' ? outcome.name : `${outcome.variant}: ${outcome.error}`)
  check(pack.every(outcome => outcome.status === 'done'), `Pack failures ${packed.join('; ')}`)
  check(packed.join(',') === 'clip-clip-poster.png,clip-clip.webm,clip-clip.webp', `Pack names ${packed.join(',')}`)
  for (const outcome of pack) {
    if (outcome.status !== 'done') continue
    if (outcome.variant === 'webm') {
      outputs.push({ label: 'pack-webm', extension: 'webm', bytes: await toBase64(outcome.blob), playedDuration: await playback(outcome.blob, 'video'), meta: outcome.verified })
    } else {
      await decodeImage(outcome.blob)
      if (outcome.variant === 'webp') check(await decodeAllFrames(outcome.blob) === 24, 'Every WebP frame decodes')
      outputs.push({ label: `pack-${outcome.variant}`, extension: outcome.variant === 'poster' ? 'png' : 'webp', bytes: await toBase64(outcome.blob), meta: outcome.verified })
    }
  }
  const partial = await exportDemoClipPack({ file: clip, settings: { ...settings, webpQuality: 101 } })
  const partialStatus = partial.map(outcome => `${outcome.variant}:${outcome.status}`).join(',')
  check(partialStatus === 'poster:done,webm:done,webp:failed', `Partial pack ${partialStatus}`)
  await rejectWith(exportDemoClipPack({ file: clip, settings: { ...settings, posterTime: 3.2 } }), /poster time inside/)

  return { outputs, timings, partial: partial.map(outcome => outcome.status === 'failed' ? outcome.error : outcome.name) }
}

Object.assign(window, {
  clipTest: run().catch((error: unknown) => ({
    error: error instanceof Error ? error.stack ?? error.message : String(error),
  })).finally(closeClipWorker),
})
