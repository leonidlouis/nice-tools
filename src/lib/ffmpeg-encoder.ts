// FFmpeg encoder module for video conversion
import { isResizeDimension, type MediaAudioFormat, type MediaOutputFormat } from './media-formats';

import type { VideoConversionSettings, GifOptimizationLevel } from '@/types/video-conversion';
import { 
  QUALITY_CRF, 
  RESOLUTION_DIMENSIONS, 
  GIF_OPTIMIZATION_PRESETS,
} from '@/types/video-conversion';

/**
 * Builds FFmpeg arguments based on conversion settings.
 * This function is shared between the worker and can be used standalone.
 */
export function buildFFmpegArgs(
  input: string,
  output: string,
  settings: VideoConversionSettings
): string[] {
  const multiThreaded = settings.outputFormat !== 'gif' && settings.multiThreaded;
  const args = inputArgs(input, multiThreaded);

  // Route to appropriate encoder based on format
  switch (settings.outputFormat) {
    case 'gif':
      args.push(...buildGifArgs(settings));
      break;
    case 'gifv':
      args.push(...buildGifvArgs(settings));
      break;
    case 'webp':
      args.push(...buildWebpArgs(settings));
      break;
    case 'mp4':
    case 'webm':
      args.push(...buildClipArgs(settings));
      break;
  }

  // Overwrite output
  if (multiThreaded) args.push('-threads', '4');
  args.push('-y', output);

  return args;
}

/**
 * Builds FFmpeg arguments for GIF encoding with optimization presets.
 */
function buildGifArgs(settings: VideoConversionSettings): string[] {
  const args: string[] = [];
  
  // No audio for GIF
  args.push('-an');
  
  // Use optimization preset
  const preset = GIF_OPTIMIZATION_PRESETS[settings.gifOptimization ?? 'balanced'];
  
  // Build GIF filter chain
  const gifFilter = buildGifFilter(settings, preset);
  args.push('-vf', gifFilter);
  
  return args;
}

/**
 * Builds GIF filter string with palette optimization.
 */
function buildGifFilter(
  settings: VideoConversionSettings,
  preset: typeof GIF_OPTIMIZATION_PRESETS[GifOptimizationLevel]
): string {
  let filter = `fps=${preset.fps}`;
  
  // Determine resolution - use preset resolution unless explicitly set
  let targetResolution = settings.resolution;
  if (targetResolution === 'original') {
    targetResolution = preset.resolution;
  }
  
  const dims = RESOLUTION_DIMENSIONS[targetResolution];
  if (dims) {
    filter += `,scale=${dims.width}:${dims.height}:force_original_aspect_ratio=decrease:flags=lanczos`;
  }
  
  // Palette generation and application
  filter += `,split[s0][s1];[s0]palettegen=max_colors=${preset.maxColors}:stats_mode=${preset.statsMode}[p];[s1][p]paletteuse=dither=${preset.dither}`;
  
  return filter;
}

/**
 * Builds FFmpeg arguments for GIFV (WebM renamed to .gifv).
 * GIFV is literally just WebM with a different extension - no special encoding needed.
 * Uses the same VP8 encoding as WebM but strips audio.
 */
function buildGifvArgs(settings: VideoConversionSettings): string[] {
  return buildClipArgs({ ...settings, outputFormat: 'gifv' });
}

/**
 * Builds FFmpeg arguments for animated WebP.
 * Uses libwebp codec with quality settings.
 */
function buildWebpArgs(settings: VideoConversionSettings): string[] {
  const args: string[] = [];
  
  // No audio for WebP
  args.push('-an');
  
  // WebP encoder
  args.push('-c:v', 'libwebp');
  
  // Default quality (balanced)
  args.push('-quality', '75');
  
  // WebP-specific settings
  args.push('-lossless', '0'); // Lossy for smaller files
  args.push('-loop', '0'); // Infinite loop
  args.push('-preset', 'picture'); // Optimized for photos/videos
  args.push('-vsync', 'vfr'); // Variable frame rate support
  
  // Build video filter
  let filter = '';
  
  // Resolution scaling
  if (settings.resolution !== 'original') {
    const dims = RESOLUTION_DIMENSIONS[settings.resolution];
    if (dims) {
      filter = `scale=${dims.width}:${dims.height}:force_original_aspect_ratio=decrease:flags=lanczos`;
    }
  }
  
  if (filter) {
    args.push('-vf', filter);
  }
  
  // Frame rate
  if (settings.fps !== 'original') {
    args.push('-r', settings.fps);
  }
  
  return args;
}

export const MUXERS = {
  mp4: 'mp4', webm: 'webm', gifv: 'webm', gif: 'gif', webp: 'webp',
  wav: 'wav', mp3: 'mp3', m4a: 'ipod', ogg: 'ogg',
} satisfies Record<MediaOutputFormat, string>;

export const AUDIO_ENCODING = {
  wav: ['-c:a', 'pcm_s16le'],
  mp3: ['-c:a', 'libmp3lame', '-b:a', '192k', '-ar', '48000', '-ac', '2'],
  m4a: ['-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2'],
  ogg: ['-c:a', 'libvorbis', '-b:a', '128k', '-ar', '48000', '-ac', '2'],
} satisfies Record<MediaAudioFormat, string[]>;

const FFMPEG_FORMAT_REQUIREMENTS = {
  mp4: ['libx264', 'aac'],
  webm: ['libvpx', 'libvorbis'],
  gifv: ['libvpx'],
  gif: ['gif'],
  webp: ['libwebp'],
  wav: [AUDIO_ENCODING.wav[1]],
  mp3: [AUDIO_ENCODING.mp3[1]],
  m4a: [AUDIO_ENCODING.m4a[1]],
  ogg: [AUDIO_ENCODING.ogg[1]],
} satisfies Record<MediaOutputFormat, string[]>;

export function supportsFFmpegFormat(format: MediaOutputFormat, encoders: Set<string>, muxers: Set<string>) {
  return muxers.has(MUXERS[format]) && FFMPEG_FORMAT_REQUIREMENTS[format].every(encoder => encoders.has(encoder));
}

export function buildAudioFFmpegArgs(input: string, output: string, format: MediaAudioFormat): string[] {
  return [
    ...inputArgs(input), '-map', '0:a:0', '-vn', '-map_metadata', '-1', '-map_chapters', '-1',
    ...AUDIO_ENCODING[format], '-f', MUXERS[format], '-y', output,
  ];
}

function inputArgs(input: string, multiThreaded = false): string[] {
  return [
    '-nostdin', '-protocol_whitelist', 'file', '-fflags', '+genpts',
    ...(multiThreaded ? ['-threads', '4', '-filter_threads', '2'] : []),
    '-i', input,
  ];
}

function buildClipArgs(settings: VideoConversionSettings): string[] {
  const { outputFormat, quality, preset, fps, resolution, resize } = settings;
  const crf = QUALITY_CRF[quality].toString();
  const args = ['-map', '0:V:0'];
  if (outputFormat === 'gifv') {
    args.push('-an');
  } else {
    args.push('-map', '0:a:0?');
  }

  if (outputFormat === 'mp4') {
    args.push('-c:v', 'libx264', '-crf', crf, '-preset', preset, '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-movflags', '+faststart');
  } else {
    args.push('-c:v', 'libvpx', '-crf', crf, '-b:v', '0');
    if (outputFormat !== 'gifv') args.push('-c:a', 'libvorbis', '-b:a', '128k');
  }

  const dimensions = RESOLUTION_DIMENSIONS[resolution];
  const filters: string[] = [];
  if (resize) {
    const { width, height } = resize;
    if (!isResizeDimension(width) || !isResizeDimension(height)) {
      throw new Error('Enter even width and height values between 2 and 4096 pixels.');
    }
    filters.push(
      `scale='max(2,trunc(min(${width},${height}*dar)/2)*2)':'max(2,trunc(min(${height},${width}/dar)/2)*2)'`,
      'setsar=1',
      `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`,
    );
  } else if (dimensions) {
    filters.push(`scale=${dimensions.width}:${dimensions.height}:force_original_aspect_ratio=decrease`);
  }
  if (outputFormat === 'mp4' && !resize) {
    filters.push('pad=ceil(iw/2)*2:ceil(ih/2)*2');
  }
  if (filters.length) args.push('-vf', filters.join(','));
  if (fps !== 'original') args.push('-r', fps);
  args.push('-f', outputFormat === 'mp4' ? 'mp4' : 'webm');
  return args;
}
