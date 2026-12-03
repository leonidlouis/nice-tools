// Decoded video frames through Mediabunny and WebCodecs: stills, contact sheets and posters.
import { ALL_FORMATS, BlobSource, CanvasSink, Input, type InputVideoTrack } from 'mediabunny'
import { validateMediaFile } from './media-formats'
import { CLIP_LIMITS, type TimeRange } from './clip-types'

export type ImageFormat = 'png' | 'jpeg' | 'webp'

export const IMAGE_FORMATS: Record<ImageFormat, { label: string; mimeType: string; extension: string }> = {
  png: { label: 'PNG', mimeType: 'image/png', extension: 'png' },
  jpeg: { label: 'JPEG', mimeType: 'image/jpeg', extension: 'jpg' },
  webp: { label: 'WebP', mimeType: 'image/webp', extension: 'webp' },
}

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas

export function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('The export was cancelled.', 'AbortError')
}

export function createCanvas(width: number, height: number): AnyCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

/** Encodes a canvas and fails when the browser silently substitutes another format. */
export async function canvasToBlob(canvas: AnyCanvas, type: string, quality?: number): Promise<Blob> {
  const blob = 'convertToBlob' in canvas
    ? await canvas.convertToBlob({ type, quality })
    : await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality))
  if (!blob) throw new Error('The browser could not encode the image.')
  if (blob.type !== type) throw new Error(`This browser cannot encode ${type.replace('image/', '').toUpperCase()} images.`)
  return blob
}

export type VideoSource = {
  track: InputVideoTrack
  /** Media time of the first frame; tool times are seconds after it. */
  origin: number
  duration: number
  width: number
  height: number
  codec: string
  dispose: () => void
}

/** Opens the first video track and checks that this browser can decode it. Call `dispose` when done. */
export async function openVideo(file: File): Promise<VideoSource> {
  validateMediaFile(file)
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new Error('The file does not contain a video track.')
    const codec = track.codec ?? 'unknown'
    if (!await track.canDecode()) {
      throw new Error(`This browser cannot decode the ${codec} video in this file. Try another browser, or convert it to MP4 first.`)
    }
    const [first, end] = await Promise.all([input.getFirstTimestamp(), input.computeDuration()])
    const origin = Math.max(first, 0)
    return {
      track, origin, codec,
      duration: Math.max(0, end - origin),
      width: track.displayWidth,
      height: track.displayHeight,
      dispose: () => input.dispose(),
    }
  } catch (error) {
    input.dispose()
    throw error
  }
}

/** Evenly spaced times in the middle of equal slices of the range. */
export function evenTimes(range: TimeRange, count: number) {
  const span = range.end - range.start
  return Array.from({ length: count }, (_, index) => range.start + ((index + 0.5) * span) / count)
}

/** Times every `step` seconds from the range start, up to the frame limit. */
export function intervalTimes(range: TimeRange, step: number) {
  if (!Number.isFinite(step) || step <= 0) throw new Error('Choose an interval above 0 seconds.')
  const count = Math.floor((range.end - range.start) / step - 1e-9) + 1
  if (count > CLIP_LIMITS.maxFrames) {
    throw new Error(`That interval gives ${count} frames. Choose a longer interval or a shorter range (up to ${CLIP_LIMITS.maxFrames} frames).`)
  }
  return Array.from({ length: count }, (_, index) => range.start + index * step)
}

export function scaledSize(source: { width: number; height: number }, maxWidth?: number) {
  const width = Math.max(2, Math.min(source.width, maxWidth ?? source.width))
  return { width: Math.round(width), height: Math.max(2, Math.round((width * source.height) / source.width)) }
}

export type CapturedFrame = {
  /** Requested time in seconds after the first frame. */
  time: number
  /** Start time of the decoded source frame, in the same timeline. */
  frameTime: number
  blob: Blob
  width: number
  height: number
}

/** Decodes the frame shown at each time and encodes it as an image. Times must be inside the video. */
export async function captureFrames(
  source: VideoSource,
  times: number[],
  { format = 'png', quality = 0.92, maxWidth, signal, onFrame }: {
    format?: ImageFormat
    quality?: number
    maxWidth?: number
    signal?: AbortSignal
    onFrame?: (done: number) => void
  } = {},
): Promise<CapturedFrame[]> {
  if (!times.length || times.length > CLIP_LIMITS.maxFrames) throw new Error(`Choose 1 to ${CLIP_LIMITS.maxFrames} frames.`)
  const size = scaledSize(source, maxWidth)
  const sink = new CanvasSink(source.track, { ...size, fit: 'fill' })
  const order = times.map((time, index) => ({ time, index })).sort((a, b) => a.time - b.time)
  const frames: CapturedFrame[] = new Array(times.length)
  let done = 0
  for await (const wrapped of sink.canvasesAtTimestamps(order.map(({ time }) => source.origin + clampTime(source, time)))) {
    throwIfAborted(signal)
    const { time, index } = order[done]
    if (!wrapped) throw new Error(`No frame is shown at ${time.toFixed(2)} s.`)
    frames[index] = {
      time,
      frameTime: wrapped.timestamp - source.origin,
      blob: await canvasToBlob(wrapped.canvas, IMAGE_FORMATS[format].mimeType, format === 'png' ? undefined : quality),
      ...size,
    }
    done++
    onFrame?.(done)
  }
  if (done !== times.length) throw new Error(`Decoded ${done} of ${times.length} frames.`)
  return frames
}

/** Keeps a request on the last frame instead of past the end. */
function clampTime(source: VideoSource, time: number) {
  if (!Number.isFinite(time) || time < 0 || time > source.duration + 1e-6) {
    throw new Error(`Choose times from 0 to ${source.duration.toFixed(2)} seconds.`)
  }
  return Math.min(time, Math.max(0, source.duration - 1e-4))
}

export type SheetOptions = {
  columns: number
  rows: number
  thumbWidth: number
  gap: number
  background: string
  labels: boolean
  format: ImageFormat
  range: TimeRange
}

/** Draws evenly spaced frames from the range into one grid image. */
export async function contactSheet(source: VideoSource, options: SheetOptions, signal?: AbortSignal, onFrame?: (done: number) => void) {
  const { columns, rows, thumbWidth, gap, background, labels, format, range } = options
  const count = columns * rows
  if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 1 || rows < 1 || count > CLIP_LIMITS.maxThumbnails) {
    throw new Error(`Choose up to ${CLIP_LIMITS.maxThumbnails} thumbnails.`)
  }
  const thumb = scaledSize(source, thumbWidth)
  const width = columns * thumb.width + (columns + 1) * gap
  const height = rows * thumb.height + (rows + 1) * gap
  if (width > 8192 || height > 8192) throw new Error('The sheet would be larger than 8192 pixels. Use smaller thumbnails or fewer of them.')

  const sheet = createCanvas(width, height)
  const context = sheet.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!context) throw new Error('The browser could not create a drawing canvas.')
  context.fillStyle = background
  context.fillRect(0, 0, width, height)
  const times = evenTimes(range, count)
  const sink = new CanvasSink(source.track, { ...thumb, fit: 'fill' })
  let index = 0
  for await (const wrapped of sink.canvasesAtTimestamps(times.map(time => source.origin + clampTime(source, time)))) {
    throwIfAborted(signal)
    const x = gap + (index % columns) * (thumb.width + gap)
    const y = gap + Math.floor(index / columns) * (thumb.height + gap)
    if (wrapped) context.drawImage(wrapped.canvas, x, y)
    if (labels) {
      const text = formatTimestamp(times[index])
      const size = Math.max(10, Math.round(thumb.height / 9))
      context.font = `600 ${size}px ui-monospace, monospace`
      const textWidth = context.measureText(text).width
      context.fillStyle = 'rgb(0 0 0 / 0.7)'
      context.fillRect(x + thumb.width - textWidth - size, y + thumb.height - size * 1.6, textWidth + size, size * 1.6)
      context.fillStyle = '#fff'
      context.textBaseline = 'middle'
      context.fillText(text, x + thumb.width - textWidth - size / 2, y + thumb.height - size * 0.8)
    }
    index++
    onFrame?.(index)
  }
  const blob = await canvasToBlob(sheet, IMAGE_FORMATS[format].mimeType, format === 'png' ? undefined : 0.9)
  return { blob, width, height, times }
}

export function formatTimestamp(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  const rest = seconds - minutes * 60
  return `${minutes}:${rest.toFixed(2).padStart(5, '0')}`
}
