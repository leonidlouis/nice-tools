// Demo Clip Pack: a WebM, an animated WebP and a poster from one range of one clip.
// Each variant is exported and checked on its own, so one failing encoder keeps the others.
import { captureFrames, IMAGE_FORMATS, openVideo, type ImageFormat } from './clip-frames'
import { validateRange } from './clip-ffmpeg'
import { runClipEdit } from './clip-runner'
import { CLIP_LIMITS, type TimeRange } from './clip-types'
import { inspectMedia } from './media-inspection'
import type { VideoConversionProgress } from '@/types/video-conversion'

export type PackVariant = 'webm' | 'webp' | 'poster'
export const PACK_VARIANTS: PackVariant[] = ['poster', 'webm', 'webp']

export const PACK_LABELS: Record<PackVariant, string> = {
  webm: 'WebM video',
  webp: 'Animated WebP',
  poster: 'Poster image',
}

export type PackSettings = {
  range: TimeRange
  /** Seconds after the first frame; must be inside the range. */
  posterTime: number
  maxWidth: number
  fps: number
  webpQuality: number
  keepAudio: boolean
  posterFormat: ImageFormat
}

export type PackOutput = {
  variant: PackVariant
  name: string
  blob: Blob
  /** What the exported bytes contain, read back after encoding. */
  verified: string
}

export type PackOutcome =
  | ({ status: 'done' } & PackOutput)
  | { status: 'failed'; variant: PackVariant; error: string }

export function packBaseName(fileName: string) {
  const dot = fileName.lastIndexOf('.')
  return `${(dot > 0 ? fileName.slice(0, dot) : fileName) || 'clip'}-clip`
}

export function packFileName(fileName: string, variant: PackVariant, posterFormat: ImageFormat) {
  const base = packBaseName(fileName)
  if (variant === 'poster') return `${base}-poster.${IMAGE_FORMATS[posterFormat].extension}`
  return `${base}.${variant}`
}

export function validatePackSettings(settings: PackSettings) {
  validateRange(settings.range, CLIP_LIMITS.animatedSeconds)
  const { range, posterTime } = settings
  if (!Number.isFinite(posterTime) || posterTime < range.start || posterTime >= range.end) {
    throw new Error('Choose a poster time inside the clip range.')
  }
}

/** Counts animation frames and reads the canvas size from a WebP's RIFF chunks. */
export function readWebpInfo(bytes: Uint8Array) {
  const text = (at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length))
  if (text(0, 4) !== 'RIFF' || text(8, 4) !== 'WEBP') throw new Error('The output is not a WebP file.')
  let frames = 0
  let animated = false
  let width = 0
  let height = 0
  const u24 = (at: number) => bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16)
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const type = text(offset, 4)
    const size = new DataView(bytes.buffer, bytes.byteOffset + offset + 4, 4).getUint32(0, true)
    if (type === 'VP8X') {
      animated = (bytes[offset + 8] & 0x02) !== 0
      width = u24(offset + 12) + 1
      height = u24(offset + 15) + 1
    } else if (type === 'ANMF') {
      frames++
    }
    offset += 8 + size + (size % 2)
  }
  return { animated, frames, width, height }
}

/**
 * Exports the variants in order (poster first, because it needs no encoder) and reports each
 * outcome as it lands. Cancelling stops the run; an encoder failure only fails its variant.
 */
export async function exportDemoClipPack({
  file,
  settings,
  signal,
  onOutcome,
  onProgress,
}: {
  file: File
  settings: PackSettings
  signal?: AbortSignal
  onOutcome?: (outcome: PackOutcome) => void
  onProgress?: (variant: PackVariant, progress: VideoConversionProgress) => void
}): Promise<PackOutcome[]> {
  validatePackSettings(settings)
  const { range, posterTime, maxWidth, fps, webpQuality, keepAudio, posterFormat } = settings
  const outcomes: PackOutcome[] = []

  async function attempt(variant: PackVariant, make: () => Promise<PackOutput>) {
    let outcome: PackOutcome
    try {
      outcome = { status: 'done', ...await make() }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error
      outcome = { status: 'failed', variant, error: error instanceof Error ? error.message : String(error) }
    }
    outcomes.push(outcome)
    onOutcome?.(outcome)
  }

  await attempt('poster', async () => {
    const source = await openVideo(file)
    try {
      const [frame] = await captureFrames(source, [posterTime], { format: posterFormat, signal })
      const image = await createImageBitmap(frame.blob)
      const size = `${image.width}×${image.height}`
      image.close()
      return {
        variant: 'poster',
        name: packFileName(file.name, 'poster', posterFormat),
        blob: frame.blob,
        verified: `${IMAGE_FORMATS[posterFormat].label} ${size}, frame at ${frame.frameTime.toFixed(3)} s`,
      }
    } finally {
      source.dispose()
    }
  })

  await attempt('webm', async () => {
    const [output] = await runClipEdit({
      edit: { kind: 'video', format: 'webm', audio: keepAudio ? 'keep' : 'remove', range, maxWidth },
      sources: [file],
      signal,
      onProgress: progress => onProgress?.('webm', progress),
    })
    const name = packFileName(file.name, 'webm', posterFormat)
    const blob = new Blob([output.data], { type: 'video/webm' })
    const info = await inspectMedia(new File([blob], name, { type: blob.type }), 'video')
    const video = info.tracks.find(track => track.kind === 'video')
    const audio = info.tracks.find(track => track.kind === 'audio')
    if (video?.kind !== 'video') throw new Error('The WebM has no video track.')
    return {
      variant: 'webm', name, blob,
      verified: `${video.codec.toUpperCase()}${audio ? ` + ${audio.codec}` : ', no audio'}, ${video.width}×${video.height}, ${info.duration.toFixed(2)} s`,
    }
  })

  await attempt('webp', async () => {
    const [output] = await runClipEdit({
      edit: { kind: 'webp', range, fps, maxWidth: Math.min(maxWidth, CLIP_LIMITS.animatedMaxWidth), quality: webpQuality, loop: true },
      sources: [file],
      signal,
      onProgress: progress => onProgress?.('webp', progress),
    })
    const info = readWebpInfo(new Uint8Array(output.data))
    if (!info.animated || !info.frames) throw new Error('The WebP is not animated.')
    return {
      variant: 'webp',
      name: packFileName(file.name, 'webp', posterFormat),
      blob: new Blob([output.data], { type: 'image/webp' }),
      verified: `Animated, ${info.frames} frames, ${info.width}×${info.height}`,
    }
  })

  return outcomes
}
