import type { MediaAudioFormat } from './media-formats'

export type ImageFormat = 'png' | 'jpeg' | 'webp'

export const IMAGE_FORMATS: Record<ImageFormat, { label: string; mimeType: string; extension: string }> = {
  png: { label: 'PNG', mimeType: 'image/png', extension: 'png' },
  jpeg: { label: 'JPEG', mimeType: 'image/jpeg', extension: 'jpg' },
  webp: { label: 'WebP', mimeType: 'image/webp', extension: 'webp' },
}

export type PackVariant = 'webm' | 'webp' | 'poster'

export const PACK_LABELS: Record<PackVariant, string> = {
  webm: 'WebM video',
  webp: 'Animated WebP',
  poster: 'Poster image',
}

/** Seconds from the start of the source media. `end` is exclusive. */
export type TimeRange = { start: number; end: number }

/** A rectangle in display pixels, after the source's rotation metadata is applied. */
export type PixelRect = { x: number; y: number; width: number; height: number }

export type ClipVideoFormat = 'mp4' | 'webm'
export type QuarterTurn = 0 | 90 | 180 | 270
export type Flip = 'none' | 'horizontal' | 'vertical'

/** Trim, crop, rotate, flip, scale or mute a video. Encodes unless `copyVideo` is set. */
export type VideoEdit = {
  kind: 'video'
  format: ClipVideoFormat
  /** Keep the first audio track, or drop all audio. */
  audio: 'keep' | 'remove'
  range?: TimeRange
  crop?: PixelRect
  rotate?: QuarterTurn
  flip?: Flip
  /** Output playback rate, from 0.25× to 4×. */
  speed?: number
  /** Scale down (never up) to at most this width, keeping the aspect ratio. */
  maxWidth?: number
  /** Copy the video stream without re-encoding. Only valid without range, crop, rotate, flip or scale. */
  copyVideo?: boolean
}

/** Extract, trim, change volume and fade the first audio track. */
export type AudioEdit = {
  kind: 'audio'
  format: MediaAudioFormat
  range?: TimeRange
  gainDb?: number
  fadeIn?: number
  fadeOut?: number
  /** Integrated loudness target in LUFS. */
  normalizeLufs?: number
}

/** Animated GIF from a video range with a shared palette. */
export type GifEdit = {
  kind: 'gif'
  range: TimeRange
  fps: number
  maxWidth: number
  colors: number
  loop: boolean
}

/** Animated WebP from a video range. */
export type WebpEdit = {
  kind: 'webp'
  range: TimeRange
  fps: number
  maxWidth: number
  quality: number
  loop: boolean
}

/** Every frame of an animated GIF as composited PNG images. */
export type GifFramesEdit = { kind: 'gif-frames' }

/** An animated GIF from equally sized PNG frames named frame_0001.png onwards. */
export type GifMakerEdit = {
  kind: 'gif-maker'
  frameCount: number
  /** Delay per frame in milliseconds. GIF stores delays in hundredths of a second. */
  frameDelayMs: number
  colors: number
  loop: boolean
}

export type ClipEdit = VideoEdit | AudioEdit | GifEdit | WebpEdit | GifFramesEdit | GifMakerEdit

export type ClipFile = { name: string; data: ArrayBuffer }

export type ClipWorkerRequest = { id: string; inputs: ClipFile[]; edit: ClipEdit }

export type ClipWorkerResult =
  | { id: string; status: 'success'; files: ClipFile[] }
  | { id: string; status: 'error'; error: string }

/** Bounds that keep a browser tab responsive. Sizes are pixels, times seconds. */
export const CLIP_LIMITS = {
  /** Longest range for GIF, animated WebP and Demo Clip Pack exports. */
  animatedSeconds: 30,
  maxFps: 30,
  maxDimension: 4096,
  /** Largest width for GIF and animated WebP. */
  animatedMaxWidth: 1280,
  /** Frames saved by one Video frames export. */
  maxFrames: 120,
  /** Thumbnails on one contact sheet. */
  maxThumbnails: 100,
  /** Images in one GIF maker run. */
  maxGifImages: 300,
  /** Frames read from one animated GIF. */
  maxGifFrames: 1000,
  /** Pixels across all frames of one GIF disassembly, which are kept as PNG files in memory. */
  maxGifPixels: 150_000_000,
  minFrameDelayMs: 20,
  maxFrameDelayMs: 10_000,
  minGainDb: -60,
  maxGainDb: 30,
  maxFadeSeconds: 60,
  /** Time FFmpeg may spend on one job. */
  jobTimeoutMs: 20 * 60_000,
} as const
