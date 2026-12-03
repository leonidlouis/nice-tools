import {
  MAX_FILE_SIZE_BYTES,
  MAX_FILE_SIZE_MB,
  type VideoFormat,
  type VideoQuality,
} from '@/types/video-conversion'

export const MEDIA_VIDEO_FORMATS = ['mp4', 'webm'] as const
export const MEDIA_AUDIO_FORMATS = ['wav', 'mp3', 'm4a', 'ogg'] as const

export type MediaVideoFormat = typeof MEDIA_VIDEO_FORMATS[number]
export type MediaAudioFormat = typeof MEDIA_AUDIO_FORMATS[number]
export type MediaOutputFormat = VideoFormat | MediaAudioFormat
export type MediaEncoderSupport = Record<MediaOutputFormat, boolean>

export type MediaExportSettings =
  | { kind: 'video-compress'; format: MediaVideoFormat; quality: VideoQuality }
  | { kind: 'video-resize'; format: MediaVideoFormat; width: number; height: number }
  | { kind: 'audio-converter'; format: MediaAudioFormat }

export const MEDIA_OUTPUTS = {
  mp4: { label: 'MP4', mimeType: 'video/mp4', description: 'H.264 video (8-bit 4:2:0) and stereo AAC audio at 128 kbps.' },
  webm: { label: 'WebM', mimeType: 'video/webm', description: 'VP9 or VP8 with Opus using WebCodecs. VP8 with Vorbis using FFmpeg.' },
  gif: { label: 'GIF', mimeType: 'image/gif', description: 'Animated GIF, up to 256 colors. No audio.' },
  gifv: { label: 'GIFV', mimeType: 'video/webm', description: 'Silent WebM downloaded with a .gifv extension.' },
  webp: { label: 'WebP', mimeType: 'image/webp', description: 'Animated WebP. No audio.' },
  wav: { label: 'WAV', mimeType: 'audio/wav', description: 'Uncompressed 16-bit PCM with the source sample rate and channels.' },
  mp3: { label: 'MP3', mimeType: 'audio/mpeg', description: 'MP3 at 192 kbps, 48 kHz stereo.' },
  m4a: { label: 'M4A', mimeType: 'audio/mp4', description: 'AAC at 128 kbps, 48 kHz stereo.' },
  ogg: { label: 'Ogg Vorbis', mimeType: 'audio/ogg', description: 'Vorbis at a target of 128 kbps, 48 kHz stereo.' },
} satisfies Record<MediaOutputFormat, { label: string; mimeType: string; description: string }>

export const MAX_RESIZE_DIMENSION = 4096

export function isResizeDimension(value: number): boolean {
  return Number.isInteger(value) && value >= 2 && value <= MAX_RESIZE_DIMENSION && value % 2 === 0
}

export function validateMediaFile(file: File) {
  if (file.size === 0) throw new Error('The selected file is empty.')
  if (file.size > MAX_FILE_SIZE_BYTES) throw new Error(`Choose a file up to ${MAX_FILE_SIZE_MB} MB.`)
}
