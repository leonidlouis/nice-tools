import { convertVideoFile, getDefaultVideoSettings, terminateVideoWorker } from '../src/lib/video-conversion'
import { exportMedia, getMediaEncoderSupport, MEDIA_AUDIO_FORMATS, MEDIA_OUTPUTS } from '../src/lib/media-conversion'
import { inspectMedia } from '../src/lib/media-inspection'
import type { VideoFormat } from '../src/types/video-conversion'

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

async function playback(blob: Blob, kind: 'audio' | 'video') {
  const url = URL.createObjectURL(blob)
  const element = document.createElement(kind)
  const finishPlayback = new Promise<void>((resolve, reject) => {
    element.addEventListener('ended', () => resolve(), { once: true })
    element.addEventListener('error', () => reject(element.error), { once: true })
  })
  let timer = 0
  try {
    element.src = url
    element.muted = true
    await Promise.race([
      Promise.all([element.play(), finishPlayback]),
      new Promise((_, reject) => {
        timer = window.setTimeout(() => reject(new Error(`Playback timed out for ${blob.type} at ${element.currentTime}s.`)), 8_000)
      }),
    ])
    check(element.currentTime > 1, 'Clip did not play to the end')
    return element.duration
  } finally {
    window.clearTimeout(timer)
    element.pause()
    element.removeAttribute('src')
    element.load()
    URL.revokeObjectURL(url)
  }
}

async function toBase64(blob: Blob) {
  const view = new Uint8Array(await blob.arrayBuffer())
  return btoa(Array.from(view, byte => String.fromCharCode(byte)).join(''))
}

async function fixture(path: string) {
  const blob = await (await fetch(path)).blob()
  return new File([blob], path.slice(1), { type: blob.type })
}

async function videoExport(file: File, outputFormat: VideoFormat, multiThreaded = false) {
  const result = await convertVideoFile({
    id: outputFormat, file, name: file.name, originalSize: file.size, status: 'pending', progress: 0,
  }, { ...getDefaultVideoSettings(), outputFormat, multiThreaded }, () => {})
  check(result.status === 'done' && result.outputBlob, result.error ?? `${outputFormat} missing`)
  check(result.name === `clip.${outputFormat}`, 'Wrong video extension')
  check(result.outputBlob.type === MEDIA_OUTPUTS[outputFormat].mimeType, 'Wrong video MIME type')
  return result.outputBlob
}

async function imagePlayback(blob: Blob) {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    check(image.naturalWidth > 0, 'Image could not be decoded')
  } finally {
    URL.revokeObjectURL(url)
  }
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

const audioRequirements = {
  wav: { codec: 'pcm_s16le', sampleRate: 44_100, channels: 1 },
  mp3: { codec: 'mp3', sampleRate: 48_000, channels: 2 },
  m4a: { codec: 'aac', sampleRate: 48_000, channels: 2 },
  ogg: { codec: 'vorbis', sampleRate: 48_000, channels: 2 },
}

async function run() {
  const [file, tone, support] = await Promise.all([fixture('/clip.mp4'), fixture('/tone.wav'), getMediaEncoderSupport()])
  check(Object.values(support).every(Boolean), `Missing local encoders: ${JSON.stringify(support)}`)

  const video = await inspectMedia(file, 'video')
  const videoTrack = video.tracks.find(track => track.kind === 'video')
  const sourceAudioTrack = video.tracks.find(track => track.kind === 'audio')
  check(videoTrack?.width === 192 && videoTrack.height === 108 && videoTrack.codec === 'avc', 'Incorrect video track inspection')
  check(Math.abs((videoTrack.frameRate ?? 0) - 24) < 0.05, 'Incorrect frame rate')
  check(sourceAudioTrack?.codec === 'aac' && sourceAudioTrack.sampleRate === 48_000, 'Incorrect video audio track inspection')
  check(video.duration > 1.2 && video.duration < 1.4 && video.size === file.size, 'Incorrect video duration or size')
  const audio = await inspectMedia(tone, 'audio')
  const audioTrack = audio.tracks[0]
  check(audioTrack?.kind === 'audio' && audioTrack.codec === 'pcm-s16' &&
    audioTrack.sampleRate === 44_100 && audioTrack.channels === 1, 'Incorrect audio inspection')
  await rejectWith(inspectMedia(tone, 'video'), /does not contain a video track/)
  await rejectWith(inspectMedia(new File([], 'empty.mp4'), 'video'), /empty/)

  const outputs = []
  for (const extension of ['mp4', 'webm', 'gifv'] as const) {
    const blob = await videoExport(file, extension)
    outputs.push({
      label: 'convert-' + extension, extension, width: 192, height: 108,
      duration: await playback(blob, 'video'), bytes: await toBase64(blob),
      videoCodecs: extension === 'mp4' ? ['h264'] : ['vp9', 'vp8'],
      audioCodecs: extension === 'mp4' ? ['aac'] : extension === 'gifv' ? [null] : ['opus', 'vorbis'],
    })
  }
  for (const extension of ['gif', 'webp'] as const) {
    const blob = await videoExport(file, extension)
    await imagePlayback(blob)
    if (extension === 'webp') {
      const bytes = new TextDecoder().decode(await blob.slice(0, 128).arrayBuffer())
      check(bytes.includes('ANIM'), 'WebP should be animated')
    }
  }

  const resized = await exportMedia({ file, settings: { kind: 'video-resize', format: 'webm', width: 120, height: 120 } })
  outputs.push({
    label: 'resize', extension: 'webm', width: 120, height: 120,
    duration: await playback(resized.blob, 'video'), bytes: await toBase64(resized.blob),
    videoCodecs: ['vp8'], audioCodecs: ['vorbis'],
  })
  await rejectWith(exportMedia({ file, settings: { kind: 'video-resize', format: 'mp4', width: 15, height: 120 } }), /even width/)

  const settings = { kind: 'video-compress', format: 'mp4', quality: 'low' } as const
  const controller = new AbortController()
  await rejectWith(exportMedia({
    file,
    settings,
    signal: controller.signal,
    onProgress: ({ phase }) => { if (phase === 'converting') controller.abort() },
  }), /AbortError/)
  const compressed = await exportMedia({ file, settings })
  check(compressed.blob.size < file.size, 'The low quality preset did not shrink the generated clip.')
  outputs.push({
    label: 'compress', extension: 'mp4', width: 192, height: 108,
    duration: await playback(compressed.blob, 'video'), bytes: await toBase64(compressed.blob),
    videoCodecs: ['h264'], audioCodecs: ['aac'],
  })

  for (const extension of MEDIA_AUDIO_FORMATS) {
    const { blob, name } = await exportMedia({ file: tone, settings: { kind: 'audio-converter', format: extension } })
      .catch((error: unknown) => { throw new Error(`${extension}: ${String(error)}`) })
    check(blob.type === MEDIA_OUTPUTS[extension].mimeType && name === `tone.${extension}`, 'Wrong audio download')
    const { codec, sampleRate, channels } = audioRequirements[extension]
    outputs.push({
      label: 'audio-' + extension, extension, duration: await playback(blob, 'audio'), bytes: await toBase64(blob),
      videoCodecs: [null], audioCodecs: [codec], sampleRate, channels,
    })
  }
  check(crossOriginIsolated, 'The threaded encoder needs a cross-origin isolated context.')
  const threaded = await videoExport(file, 'mp4', true)
  outputs.push({
    label: 'convert-mp4-threaded', extension: 'mp4', width: 192, height: 108,
    duration: await playback(threaded, 'video'), bytes: await toBase64(threaded),
    videoCodecs: ['h264'], audioCodecs: ['aac'],
  })
  return { outputs }
}

Object.assign(window, {
  mediaTest: run().catch((error: unknown) => ({
    error: error instanceof Error ? error.stack ?? error.message : String(error),
  })).finally(terminateVideoWorker),
})
