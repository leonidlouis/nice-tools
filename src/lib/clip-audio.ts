// Decoded audio peaks and waveform drawing.
import { ALL_FORMATS, AudioBufferSink, BlobSource, Input } from 'mediabunny'
import { validateMediaFile } from './media-formats'
import { canvasToBlob, createCanvas, throwIfAborted } from './clip-frames'
import type { TimeRange } from './clip-types'

/** Minimum and maximum sample per bucket across all channels, in [-1, 1]. */
export type Peaks = { min: Float32Array; max: Float32Array; duration: number; sampleRate: number; channels: number }

const DEFAULT_BUCKETS = 4000

function emptyPeaks(buckets: number) {
  return { min: new Float32Array(buckets), max: new Float32Array(buckets) }
}

function addBuffer(peaks: { min: Float32Array; max: Float32Array }, buffer: AudioBuffer, offset: number, duration: number) {
  const buckets = peaks.min.length
  const perSecond = buckets / duration
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel)
    for (let i = 0; i < data.length; i++) {
      const bucket = Math.min(buckets - 1, Math.max(0, Math.floor((offset + i / buffer.sampleRate) * perSecond)))
      const value = data[i]
      if (value < peaks.min[bucket]) peaks.min[bucket] = value
      if (value > peaks.max[bucket]) peaks.max[bucket] = value
    }
  }
}

/**
 * Streams the first audio track through the browser decoder and keeps only peaks, so long
 * files never sit in memory as PCM. Falls back to Web Audio when WebCodecs cannot decode it.
 */
export async function readPeaks(file: File, { buckets = DEFAULT_BUCKETS, signal }: { buckets?: number; signal?: AbortSignal } = {}): Promise<Peaks> {
  validateMediaFile(file)
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  try {
    const track = await input.getPrimaryAudioTrack()
    if (!track) throw new Error('The file does not contain an audio track.')
    const [first, end] = await Promise.all([input.getFirstTimestamp(), input.computeDuration()])
    const origin = Math.max(first, 0)
    const duration = end - origin
    if (!(duration > 0)) throw new Error('The audio track is empty.')
    const peaks = emptyPeaks(buckets)
    if (await track.canDecode()) {
      for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers()) {
        throwIfAborted(signal)
        addBuffer(peaks, buffer, timestamp - origin, duration)
      }
      return { ...peaks, duration, sampleRate: track.sampleRate, channels: track.numberOfChannels }
    }
  } finally {
    input.dispose()
  }
  return readPeaksWithWebAudio(file, buckets, signal)
}

async function readPeaksWithWebAudio(file: File, buckets: number, signal?: AbortSignal): Promise<Peaks> {
  if (typeof OfflineAudioContext === 'undefined') throw new Error('This browser cannot decode this audio track.')
  const context = new OfflineAudioContext(1, 1, 44_100)
  const buffer = await context.decodeAudioData(await file.arrayBuffer()).catch(() => {
    throw new Error('This browser cannot decode this audio track.')
  })
  throwIfAborted(signal)
  const peaks = emptyPeaks(buckets)
  addBuffer(peaks, buffer, 0, buffer.duration)
  return { ...peaks, duration: buffer.duration, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels }
}

/** Merges peak buckets for a time range into `count` columns. */
export function peakColumns(peaks: Peaks, count: number, range: TimeRange = { start: 0, end: peaks.duration }) {
  const total = peaks.min.length
  const from = (range.start / peaks.duration) * total
  const to = (range.end / peaks.duration) * total
  const min = new Float32Array(count)
  const max = new Float32Array(count)
  for (let column = 0; column < count; column++) {
    const start = Math.floor(from + ((to - from) * column) / count)
    const stop = Math.max(start + 1, Math.floor(from + ((to - from) * (column + 1)) / count))
    for (let bucket = start; bucket < Math.min(stop, total); bucket++) {
      if (peaks.min[bucket] < min[column]) min[column] = peaks.min[bucket]
      if (peaks.max[bucket] > max[column]) max[column] = peaks.max[bucket]
    }
  }
  return { min, max }
}

export type WaveformStyle = {
  width: number
  height: number
  color: string
  /** CSS color, or null for a transparent image. */
  background: string | null
  mode: 'bars' | 'line'
  /** Draws a dimmed outside region and a highlighted selection. */
  selection?: TimeRange
  range?: TimeRange
}

type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/** Draws the waveform into an existing 2D context. */
export function drawWaveform(context: Context2D, peaks: Peaks, style: WaveformStyle) {
  const { width, height, color, background, mode, selection, range = { start: 0, end: peaks.duration } } = style
  context.clearRect(0, 0, width, height)
  if (background) {
    context.fillStyle = background
    context.fillRect(0, 0, width, height)
  }
  const bar = mode === 'bars' ? 3 : 1
  const columns = Math.max(1, Math.floor(width / bar))
  const { min, max } = peakColumns(peaks, columns, range)
  const middle = height / 2
  context.fillStyle = color
  for (let column = 0; column < columns; column++) {
    const top = middle - Math.max(max[column], 0) * middle
    const bottom = middle - Math.min(min[column], 0) * middle
    context.fillRect(column * bar, top, mode === 'bars' ? bar - 1 : 1, Math.max(1, bottom - top))
  }
  if (selection) {
    const span = range.end - range.start
    const left = ((selection.start - range.start) / span) * width
    const right = ((selection.end - range.start) / span) * width
    context.fillStyle = 'rgb(128 128 128 / 0.45)'
    context.fillRect(0, 0, Math.max(0, left), height)
    context.fillRect(right, 0, Math.max(0, width - right), height)
  }
}

/** Renders the waveform as a PNG image. */
export async function waveformImage(peaks: Peaks, style: WaveformStyle) {
  const canvas = createCanvas(style.width, style.height)
  const context = canvas.getContext('2d') as Context2D | null
  if (!context) throw new Error('The browser could not create a drawing canvas.')
  drawWaveform(context, peaks, style)
  return canvasToBlob(canvas, 'image/png')
}
