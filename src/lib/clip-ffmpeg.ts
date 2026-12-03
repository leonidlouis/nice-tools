// Turns typed clip edits into FFmpeg arguments. Pure, so the worker and tests share it.
import { AUDIO_ENCODING, MUXERS } from './ffmpeg-encoder'
import type { MediaOutputFormat } from './media-formats'
import {
  CLIP_LIMITS,
  type AudioEdit,
  type ClipEdit,
  type GifEdit,
  type GifMakerEdit,
  type TimeRange,
  type VideoEdit,
  type WebpEdit,
} from './clip-types'

export type ClipPlan = {
  args: string[]
  /** Input file names the arguments read, in the order the caller must provide them. */
  inputs: string[]
  output: { kind: 'file'; name: string } | { kind: 'sequence'; prefix: string; extension: string }
  /** Encoder capability from the worker's support map, or null when only bundled built-ins are used. */
  requires: MediaOutputFormat | null
  /** Expected output length in seconds, for progress. */
  duration?: number
}

export const INPUT_NAME = 'input'
export const frameName = (index: number) => `frame_${String(index + 1).padStart(4, '0')}.png`

const isInt = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max

function fail(message: string): never {
  throw new Error(message)
}

export function rangeDuration(range: TimeRange) {
  return range.end - range.start
}

export function validateRange(range: TimeRange, maxSeconds = Infinity) {
  const { start, end } = range
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end - start < 0.05) {
    fail('Choose a range at least 0.05 seconds long.')
  }
  if (end - start > maxSeconds + 1e-6) fail(`Choose a range up to ${maxSeconds} seconds long.`)
}

/** Seek before the input for frame-accurate, fast trimming when re-encoding. */
function inputArgs(input: string, range?: TimeRange, speed = 1) {
  return [
    '-nostdin', '-protocol_whitelist', 'file', '-fflags', '+genpts',
    ...(range ? ['-ss', seconds(range.start)] : []),
    '-i', input,
    ...(range ? ['-t', seconds(rangeDuration(range) / speed)] : []),
  ]
}

const seconds = (value: number) => value.toFixed(6).replace(/\.?0+$/, '') || '0'

function animatedFilters(edit: GifEdit | WebpEdit) {
  validateRange(edit.range, CLIP_LIMITS.animatedSeconds)
  if (!isInt(edit.fps, 1, CLIP_LIMITS.maxFps)) fail(`Choose a frame rate from 1 to ${CLIP_LIMITS.maxFps} fps.`)
  if (!isInt(edit.maxWidth, 16, CLIP_LIMITS.animatedMaxWidth)) {
    fail(`Choose a width from 16 to ${CLIP_LIMITS.animatedMaxWidth} pixels.`)
  }
  return `fps=${edit.fps},scale='min(iw,${edit.maxWidth})':-2:flags=lanczos`
}

function planVideo(edit: VideoEdit): ClipPlan {
  const { format, range, crop, rotate = 0, flip = 'none', maxWidth, copyVideo, audio, speed = 1 } = edit
  if (range) validateRange(range)
  if (!Number.isFinite(speed) || speed < 0.25 || speed > 4) fail('Choose a speed from 0.25× to 4×.')
  const filters: string[] = []
  if (crop) {
    const { x, y, width, height } = crop
    if (!isInt(x, 0, CLIP_LIMITS.maxDimension) || !isInt(y, 0, CLIP_LIMITS.maxDimension) ||
        !isInt(width, 2, CLIP_LIMITS.maxDimension) || !isInt(height, 2, CLIP_LIMITS.maxDimension) ||
        width % 2 || height % 2) {
      fail('Crop to an even width and height of at least 2 pixels inside the frame.')
    }
    filters.push(`crop=${width}:${height}:${x}:${y}`)
  }
  if (rotate === 90) filters.push('transpose=clock')
  else if (rotate === 270) filters.push('transpose=cclock')
  else if (rotate === 180) filters.push('hflip', 'vflip')
  if (flip === 'horizontal') filters.push('hflip')
  else if (flip === 'vertical') filters.push('vflip')
  if (maxWidth !== undefined) {
    if (!isInt(maxWidth, 2, CLIP_LIMITS.maxDimension) || maxWidth % 2) fail('Choose an even output width.')
    filters.push(`scale='trunc(min(iw,${maxWidth})/2)*2':-2:flags=lanczos`)
  }
  if (speed !== 1) filters.push(`setpts=(PTS-STARTPTS)/${speed}`)
  if (copyVideo && (filters.length || range || audio === 'keep')) {
    fail('Copying the video stream only works for removing audio without other edits.')
  }

  const args = [...inputArgs(INPUT_NAME, range, speed), '-map', '0:V:0']
  if (audio === 'keep') args.push('-map', '0:a:0?')
  else args.push('-an')
  if (copyVideo) {
    args.push('-c:v', 'copy')
  } else {
    // H.264 with 4:2:0 chroma needs even dimensions; VP8 accepts any but stays consistent.
    filters.push('pad=ceil(iw/2)*2:ceil(ih/2)*2', 'setsar=1')
    args.push('-vf', filters.join(','))
    if (speed !== 1) {
      args.push('-fps_mode', 'vfr', '-enc_time_base', '1:1000')
      if (audio === 'keep') {
        // Keep each atempo stage in the pitch-preserving 0.5–2× range.
        const first = Math.min(2, Math.max(0.5, speed))
        const second = speed / first
        args.push('-af', second === 1 ? `atempo=${first}` : `atempo=${first},atempo=${second}`)
      }
    }
    if (format === 'mp4') {
      args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p')
      if (audio === 'keep') args.push('-c:a', 'aac', '-b:a', '128k', '-ac', '2')
    } else {
      args.push('-c:v', 'libvpx', '-deadline', 'good', '-cpu-used', '4', '-crf', '10', '-b:v', '2M')
      if (audio === 'keep') args.push('-c:a', 'libvorbis', '-b:a', '128k')
    }
  }
  if (format === 'mp4') args.push('-movflags', '+faststart')
  const name = `output.${format}`
  args.push('-map_metadata', '-1', '-f', format, '-y', name)
  return {
    args,
    inputs: [INPUT_NAME],
    output: { kind: 'file', name },
    // The `gifv` capability is libvpx in a WebM muxer, which is all silent WebM needs.
    requires: copyVideo ? null : format === 'webm' && audio === 'remove' ? 'gifv' : format,
    duration: range && rangeDuration(range) / speed,
  }
}

const withoutForcedChannels = (args: string[]) => args.filter((arg, index) => arg !== '-ac' && args[index - 1] !== '-ac')

function planAudio(edit: AudioEdit): ClipPlan {
  const { format, range, gainDb = 0, fadeIn = 0, fadeOut = 0, normalizeLufs } = edit
  if (range) validateRange(range)
  if (normalizeLufs !== undefined && (!Number.isFinite(normalizeLufs) || normalizeLufs < -30 || normalizeLufs > -12)) {
    fail('Choose a loudness target from −30 to −12 LUFS.')
  }
  if (!Number.isFinite(gainDb) || gainDb < CLIP_LIMITS.minGainDb || gainDb > CLIP_LIMITS.maxGainDb) {
    fail(`Choose a volume change from ${CLIP_LIMITS.minGainDb} to +${CLIP_LIMITS.maxGainDb} dB.`)
  }
  for (const fade of [fadeIn, fadeOut]) {
    if (!Number.isFinite(fade) || fade < 0 || fade > CLIP_LIMITS.maxFadeSeconds) {
      fail(`Choose fades from 0 to ${CLIP_LIMITS.maxFadeSeconds} seconds.`)
    }
  }
  if (fadeOut > 0 && !range) fail('A fade out needs the clip end time.')
  const duration = range && rangeDuration(range)
  if (duration !== undefined && fadeIn + fadeOut > duration + 1e-6) fail('The fades are longer than the clip.')

  // Keep mono as mono and fold surround to stereo. Forcing stereo would play mono 3 dB quieter.
  const filters = ['aformat=channel_layouts=mono|stereo']
  if (gainDb) filters.push(`volume=${gainDb}dB`)
  if (normalizeLufs !== undefined) {
    filters.push(`loudnorm=I=${normalizeLufs}:TP=-1.5:LRA=11`, 'aformat=sample_rates=48000:channel_layouts=mono|stereo')
  }
  if (fadeIn) filters.push(`afade=t=in:st=0:d=${seconds(fadeIn)}`)
  if (fadeOut && duration !== undefined) filters.push(`afade=t=out:st=${seconds(duration - fadeOut)}:d=${seconds(fadeOut)}`)
  const name = `output.${format}`
  return {
    args: [
      ...inputArgs(INPUT_NAME, range), '-map', '0:a:0', '-vn', '-map_metadata', '-1', '-map_chapters', '-1',
      '-af', filters.join(','),
      ...withoutForcedChannels(AUDIO_ENCODING[format]), '-f', MUXERS[format], '-y', name,
    ],
    inputs: [INPUT_NAME],
    output: { kind: 'file', name },
    requires: format,
    duration,
  }
}

// One palette per frame streams frames through; a shared palette would hold every decoded frame in memory.
const PER_FRAME_PALETTE = (colors: number) =>
  `split[a][b];[a]palettegen=max_colors=${colors}:stats_mode=single[p];` +
  '[b][p]paletteuse=new=1:dither=sierra2_4a:diff_mode=rectangle[out]'

function planGif(edit: GifEdit): ClipPlan {
  const scale = animatedFilters(edit)
  if (!isInt(edit.colors, 2, 256)) fail('Choose 2 to 256 colors.')
  return {
    args: [
      ...inputArgs(INPUT_NAME, edit.range), '-an',
      '-filter_complex', `[0:V:0]${scale},${PER_FRAME_PALETTE(edit.colors)}`,
      '-map', '[out]', '-loop', edit.loop ? '0' : '-1', '-f', 'gif', '-y', 'output.gif',
    ],
    inputs: [INPUT_NAME],
    output: { kind: 'file', name: 'output.gif' },
    requires: 'gif',
    duration: rangeDuration(edit.range),
  }
}

function planWebp(edit: WebpEdit): ClipPlan {
  const scale = animatedFilters(edit)
  if (!isInt(edit.quality, 0, 100)) fail('Choose a quality from 0 to 100.')
  return {
    args: [
      ...inputArgs(INPUT_NAME, edit.range), '-map', '0:V:0', '-an', '-vf', scale,
      '-c:v', 'libwebp', '-lossless', '0', '-quality', String(edit.quality), '-compression_level', '4',
      // Animated WebP stores a play count: 0 repeats forever, 1 plays once.
      '-loop', edit.loop ? '0' : '1', '-map_metadata', '-1', '-f', 'webp', '-y', 'output.webp',
    ],
    inputs: [INPUT_NAME],
    output: { kind: 'file', name: 'output.webp' },
    requires: 'webp',
    duration: rangeDuration(edit.range),
  }
}

function planGifMaker(edit: GifMakerEdit): ClipPlan {
  const { frameCount, frameDelayMs, colors, loop } = edit
  if (!isInt(frameCount, 1, CLIP_LIMITS.maxGifImages)) fail(`Add 1 to ${CLIP_LIMITS.maxGifImages} images.`)
  if (!isInt(colors, 2, 256)) fail('Choose 2 to 256 colors.')
  const centiseconds = gifDelayCentiseconds(frameDelayMs)
  return {
    args: [
      '-nostdin', '-protocol_whitelist', 'file', '-framerate', `100/${centiseconds}`, '-start_number', '1',
      '-i', 'frame_%04d.png', '-frames:v', String(frameCount),
      '-filter_complex', `[0:v]${PER_FRAME_PALETTE(colors)}`,
      '-map', '[out]', '-loop', loop ? '0' : '-1', '-f', 'gif', '-y', 'output.gif',
    ],
    inputs: Array.from({ length: frameCount }, (_, index) => frameName(index)),
    output: { kind: 'file', name: 'output.gif' },
    requires: 'gif',
    duration: (frameCount * centiseconds) / 100,
  }
}

/** GIF delays are hundredths of a second; round to the nearest one the format can store. */
export function gifDelayCentiseconds(frameDelayMs: number) {
  if (!Number.isFinite(frameDelayMs) || frameDelayMs < CLIP_LIMITS.minFrameDelayMs || frameDelayMs > CLIP_LIMITS.maxFrameDelayMs) {
    fail(`Choose a frame delay from ${CLIP_LIMITS.minFrameDelayMs} to ${CLIP_LIMITS.maxFrameDelayMs} ms.`)
  }
  return Math.round(frameDelayMs / 10)
}

function planGifFrames(): ClipPlan {
  return {
    args: [
      '-nostdin', '-protocol_whitelist', 'file', '-i', 'input.gif', '-map', '0:v:0', '-vsync', 'passthrough',
      '-frames:v', String(CLIP_LIMITS.maxGifFrames), '-start_number', '1', '-f', 'image2', '-y', 'frame_%04d.png',
    ],
    inputs: ['input.gif'],
    output: { kind: 'sequence', prefix: 'frame_', extension: '.png' },
    requires: null,
  }
}

export function planClipJob(edit: ClipEdit): ClipPlan {
  switch (edit.kind) {
    case 'video': return planVideo(edit)
    case 'audio': return planAudio(edit)
    case 'gif': return planGif(edit)
    case 'webp': return planWebp(edit)
    case 'gif-maker': return planGifMaker(edit)
    case 'gif-frames': return planGifFrames()
  }
}
