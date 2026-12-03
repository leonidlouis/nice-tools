// Video conversion orchestration - manages the video converter worker

import type {
  VideoFile,
  VideoConversionSettings,
  VideoConversionRequest,
  VideoWorkerMessage,
  VideoWorkerResponse,
  VideoConversionProgress,
  VideoConversionResult,
  BrowserCapabilities,
  ProcessingEngine,
} from '@/types/video-conversion';
import {
  SUPPORTED_VIDEO_TYPES,
  SUPPORTED_VIDEO_EXTENSIONS,
} from '@/types/video-conversion';

import { MEDIA_OUTPUTS, validateMediaFile, type MediaAudioFormat, type MediaEncoderSupport } from './media-formats';

type ActiveJob = {
  id: string;
  onProgress: (progress: VideoConversionProgress) => void;
  finish: (result: VideoConversionResult) => void;
};

type WorkerSession = {
  worker: Worker;
  multiThreaded: boolean;
  ready: Promise<MediaEncoderSupport>;
  close: (error?: string) => void;
  active?: ActiveJob;
};

let session: WorkerSession | undefined;
let batchGeneration = 0;

/**
 * Generates a unique ID for file tracking.
 */
export function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Formats bytes into a human-readable string.
 */
export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

/**
 * Formats seconds into human-readable duration.
 */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.round(seconds % 60);
    return `${mins}m ${secs}s`;
  }
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  return `${hours}h ${mins}m`;
}

/**
 * Validates if a file is a supported video file.
 */
export function isValidVideoFile(file: File): boolean {
  // Check MIME type
  if (SUPPORTED_VIDEO_TYPES.includes(file.type.toLowerCase())) {
    return true;
  }
  
  // Check extension as fallback
  const ext = file.name.toLowerCase().slice(file.name.lastIndexOf('.'));
  if (SUPPORTED_VIDEO_EXTENSIONS.includes(ext)) {
    return true;
  }
  
  return false;
}

function getWorkerSession(multiThreaded: boolean): WorkerSession {
  if (session?.multiThreaded === multiThreaded) return session;
  if (session?.active) throw new Error('A media conversion is already running.');
  session?.close();

  const worker = new Worker('/workers/video-converter.worker.js', { type: 'module' });
  let resolve: (support: MediaEncoderSupport) => void = () => {};
  let reject: (error: Error) => void = () => {};
  const ready = new Promise<MediaEncoderSupport>((onReady, onError) => {
    resolve = onReady;
    reject = onError;
  });
  const next: WorkerSession = {
    worker,
    multiThreaded,
    ready,
    close(error) {
      clearTimeout(timeout);
      worker.terminate();
      next.active?.finish(error
        ? { id: next.active.id, status: 'error', error }
        : { id: next.active.id, status: 'cancelled' });
      reject(error ? new Error(error) : new DOMException('Conversion cancelled.', 'AbortError'));
      if (session === next) session = undefined;
    },
  };

  const timeout = setTimeout(() => next.close('The bundled media encoder did not respond.'), 60_000);
  worker.onmessage = ({ data }: MessageEvent<VideoWorkerResponse>) => {
    if (data.type === 'ready') {
      clearTimeout(timeout);
      resolve(data.payload);
    } else if (data.type === 'init-error') {
      next.close(data.payload.message);
    } else if (data.type === 'progress' && next.active?.id === data.payload.id) {
      next.active.onProgress(data.payload);
    } else if (data.type === 'result' && next.active?.id === data.payload.id) {
      next.active.finish(data.payload);
      if (data.payload.status === 'error') next.close();
    }
  };
  worker.onerror = () => next.close('The bundled media encoder could not start or stopped unexpectedly.');
  const message: VideoWorkerMessage = { type: 'init', payload: { multiThreaded } };
  session = next;
  worker.postMessage(message);
  return next;
}

export function initVideoWorker(multiThreaded = false): Promise<MediaEncoderSupport> {
  return getWorkerSession(multiThreaded).ready;
}

export function terminateVideoWorker(): void {
  batchGeneration++;
  session?.close();
}

export function cancelConversion(id: string): void {
  if (session?.active?.id === id) session.close();
}

type MediaJob = {
  file: File;
  id: string;
  onProgress?: (progress: VideoConversionProgress) => void;
  signal?: AbortSignal;
} & (
  | { kind: 'video'; settings: VideoConversionSettings }
  | { kind: 'audio'; format: MediaAudioFormat }
);

export async function requestMediaConversion(job: MediaJob): Promise<VideoConversionResult> {
  const { file, id, signal, onProgress } = job;
  const cancelled: VideoConversionResult = { id, status: 'cancelled' };
  if (signal?.aborted) return cancelled;
  validateMediaFile(file);
  const multiThreaded = job.kind === 'video' && job.settings.outputFormat !== 'gif' && job.settings.multiThreaded;
  const current = getWorkerSession(multiThreaded);
  if (current.active) return { id, status: 'error', error: 'A media conversion is already running.' };
  const format = job.kind === 'video' ? job.settings.outputFormat : job.format;
  const abort = () => current.close();
  let finished = false;

  async function sendRequest() {
    const support = await current.ready;
    if (finished) return;
    if (!support[format]) throw new Error(`${MEDIA_OUTPUTS[format].label} export is unavailable in the bundled encoder.`);
    const videoData = await file.arrayBuffer();
    if (finished) return;
    const payload: VideoConversionRequest = job.kind === 'video'
      ? { id, videoData, kind: 'video', settings: job.settings }
      : { id, videoData, kind: 'audio', format: job.format };
    const message: VideoWorkerMessage = { type: 'convert', payload };
    current.worker.postMessage(message, [videoData]);
  }

  return new Promise<VideoConversionResult>((resolve) => {
    const finish = (result: VideoConversionResult) => {
      finished = true;
      signal?.removeEventListener('abort', abort);
      current.active = undefined;
      resolve(result);
    };
    current.active = { id, finish, onProgress: progress => onProgress?.(progress) };
    signal?.addEventListener('abort', abort, { once: true });
    void sendRequest().catch((error: unknown) => {
      if (!finished) finish({ id, status: 'error', error: error instanceof Error ? error.message : String(error) });
    });
  });
}

export async function convertVideoFile(
  videoFile: VideoFile,
  settings: VideoConversionSettings,
  onProgress: (progress: VideoConversionProgress) => void
): Promise<VideoFile> {
  const { file, id } = videoFile;
  const source: VideoFile = {
    ...videoFile, name: file.name, outputBlob: undefined, outputSize: undefined,
    error: undefined, estimatedTimeRemaining: undefined, phase: undefined, progress: 0,
  };
  try {
    const result = await requestMediaConversion({ kind: 'video', file, id, settings, onProgress });
    if (result.status === 'cancelled') return { ...source, status: 'cancelled' };
    if (result.status === 'error') return { ...source, status: 'error', error: result.error };
    const blob = new Blob([result.outputData], { type: MEDIA_OUTPUTS[settings.outputFormat].mimeType });
    return {
      ...source,
      status: 'done',
      progress: 100,
      phase: 'complete',
      outputBlob: blob,
      outputSize: blob.size,
      name: mediaOutputName(file.name, settings.outputFormat),
    };
  } catch (error) {
    return { ...source, status: 'error', error: error instanceof Error ? error.message : 'Video conversion failed.' };
  }
}

export function mediaOutputName(fileName: string, extension: string): string {
  const dot = fileName.lastIndexOf('.');
  return `${dot > 0 ? fileName.slice(0, dot) : fileName}.${extension}`;
}

export async function convertVideoFiles(
  files: VideoFile[],
  settings: VideoConversionSettings,
  onFileProgress: (file: VideoFile) => void
): Promise<VideoFile[]> {
  const generation = batchGeneration;
  const results: VideoFile[] = [];
  const pendingCount = files.filter(file => file.status === 'pending' || file.status === 'cancelled').length;
  const effectiveSettings = pendingCount > 1 ? { ...settings, multiThreaded: false } : settings;

  for (const file of files) {
    if (generation !== batchGeneration || (file.status !== 'pending' && file.status !== 'cancelled')) {
      results.push(file);
      continue;
    }

    const result = await convertVideoFile(file, effectiveSettings, (progress) => {
      onFileProgress({
        ...file,
        status: 'processing',
        progress: progress.progress,
        phase: progress.phase,
        estimatedTimeRemaining: progress.estimatedTimeRemaining,
      });
    });
    results.push(result);
    if (generation === batchGeneration) {
      if (effectiveSettings.multiThreaded) session?.close();
      onFileProgress(result);
    }
  }

  return results;
}

/**
 * Gets default video conversion settings.
 */
export function getDefaultVideoSettings(): VideoConversionSettings {
  return {
    mode: 'convert',
    outputFormat: 'webm',
    quality: 'medium',
    resolution: 'original',
    preset: 'medium',
    fps: 'original',
    multiThreaded: false,
    gifOptimization: 'balanced',
  };
}

/**
 * Detects if browser is Safari (desktop or iOS).
 * Used to warn about WebM/GIFV compatibility.
 */
export function isSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  
  const ua = navigator.userAgent.toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua);
  const isSafariBrowser = /safari/.test(ua) && !/chrome/.test(ua) && !/chromium/.test(ua);
  
  return isSafariBrowser || isIOS;
}

/**
 * Detects if browser is iOS Safari specifically.
 * iOS Safari doesn't support WebM/GIFV playback.
 */
export function isIOSSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  
  const ua = navigator.userAgent.toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua);
  const isSafari = /safari/.test(ua) && !/crios/.test(ua) && !/fxios/.test(ua);
  
  return isIOS && isSafari;
}

/**
 * Detects if device is mobile.
 */
export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  
  const mobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent
  );
  
  const isTouch = navigator.maxTouchPoints > 0;
  const isSmallScreen = typeof window !== 'undefined' && window.innerWidth < 1024;
  
  return mobileUA || (isTouch && isSmallScreen);
}

/**
 * Checks if multi-threaded FFmpeg is likely to work.
 * Requires COOP/COEP headers which may not be present on all hosts.
 */
export function isMultiThreadingSupported(): boolean {
  if (typeof window === 'undefined') return false;
  
  // Check for SharedArrayBuffer support (required for multi-threading)
  if (typeof SharedArrayBuffer === 'undefined') {
    return false;
  }
  
  // Check if we're in a cross-origin isolated context
  if ((window as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated === true) {
    return true;
  }
  
  // On localhost, it might work even without the headers
  if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
    return true;
  }
  
  return false;
}

// Browser capability cache to avoid repeated detection
let cachedCapabilities: BrowserCapabilities | null = null;

/**
 * Detects browser capabilities for WebCodecs API support.
 * Caches result to avoid repeated checks.
 */
export async function detectCapabilities(): Promise<BrowserCapabilities> {
  if (cachedCapabilities) {
    return cachedCapabilities;
  }

  const capabilities: BrowserCapabilities = {
    webCodecsSupported: false,
    supportedVideoEncoders: [],
    supportedVideoDecoders: [],
    webCodecsVP9Supported: false,
    webCodecsAV1Supported: false,
    webCodecsH264Supported: false,
    webCodecsVP8Supported: false,
  };

  // Check basic WebCodecs support
  if (!('VideoEncoder' in window) || !('VideoDecoder' in window)) {
    cachedCapabilities = capabilities;
    return capabilities;
  }

  capabilities.webCodecsSupported = true;

  // Check VP8 support (codec string: vp8)
  try {
    const vp8Support = await VideoEncoder.isConfigSupported({
      codec: 'vp8',
      width: 1920,
      height: 1080,
      bitrate: 2_000_000,
      framerate: 30,
    });
    const isSupported = vp8Support.supported ?? false;
    capabilities.webCodecsVP8Supported = isSupported;
    capabilities.supportedVideoEncoders.push({
      codec: 'vp8',
      supported: isSupported,
    });
  } catch {
    capabilities.supportedVideoEncoders.push({
      codec: 'vp8',
      supported: false,
    });
  }

  // Check VP9 support (profile 0, level 1.0, bit depth 8)
  try {
    const vp9Support = await VideoEncoder.isConfigSupported({
      codec: 'vp09.00.10.08',
      width: 1920,
      height: 1080,
      bitrate: 2_000_000,
      framerate: 30,
    });
    const isSupported = vp9Support.supported ?? false;
    capabilities.webCodecsVP9Supported = isSupported;
    capabilities.supportedVideoEncoders.push({
      codec: 'vp9',
      supported: isSupported,
    });
  } catch {
    capabilities.supportedVideoEncoders.push({
      codec: 'vp9',
      supported: false,
    });
  }

  // Check AV1 support (profile 0, level 2.0, tier main)
  try {
    const av1Support = await VideoEncoder.isConfigSupported({
      codec: 'av01.0.00M.08',
      width: 1920,
      height: 1080,
      bitrate: 2_000_000,
      framerate: 30,
    });
    const isSupported = av1Support.supported ?? false;
    capabilities.webCodecsAV1Supported = isSupported;
    capabilities.supportedVideoEncoders.push({
      codec: 'av1',
      supported: isSupported,
    });
  } catch {
    capabilities.supportedVideoEncoders.push({
      codec: 'av1',
      supported: false,
    });
  }

  // Check H.264 support (baseline profile, level 3.0)
  try {
    const h264Support = await VideoEncoder.isConfigSupported({
      codec: 'avc1.42001e',
      width: 1920,
      height: 1080,
      bitrate: 2_000_000,
      framerate: 30,
    });
    const isSupported = h264Support.supported ?? false;
    capabilities.webCodecsH264Supported = isSupported;
    capabilities.supportedVideoEncoders.push({
      codec: 'h264',
      supported: isSupported,
    });
  } catch {
    capabilities.supportedVideoEncoders.push({
      codec: 'h264',
      supported: false,
    });
  }

  cachedCapabilities = capabilities;
  console.log('[VideoConversion] Browser capabilities detected:', capabilities);
  return capabilities;
}

/**
 * Clears the cached capabilities. Useful for testing.
 */
export function clearCapabilitiesCache(): void {
  cachedCapabilities = null;
}

/**
 * Determines if WebCodecs can be used for the given conversion settings.
 */
export function canUseWebCodecs(
  settings: VideoConversionSettings,
  capabilities: BrowserCapabilities
): boolean {
  // Must have WebCodecs support
  if (!capabilities.webCodecsSupported) {
    return false;
  }

  // GIF and WebP require ffmpeg.wasm (WebCodecs only supports video codecs)
  if (settings.outputFormat === 'gif' || settings.outputFormat === 'webp') {
    return false;
  }

  // WebM and GIFV - WebCodecs can handle these (GIFV is just renamed WebM)
  if (settings.outputFormat === 'webm' || settings.outputFormat === 'gifv') {
    return capabilities.webCodecsVP9Supported || capabilities.webCodecsVP8Supported;
  }

  // Default to ffmpeg.wasm for unsupported formats
  return false;
}

/**
 * Determines which processing engine should be used.
 * Returns the engine type and additional metadata.
 */
export function determineProcessingEngine(
  settings: VideoConversionSettings,
  capabilities: BrowserCapabilities
): { engine: ProcessingEngine; codec: 'vp8' | 'vp9' | null } {
  if (canUseWebCodecs(settings, capabilities)) {
    // Prefer VP9 for better quality, fall back to VP8
    if (capabilities.webCodecsVP9Supported) {
      return { engine: 'webcodecs', codec: 'vp9' };
    }
    if (capabilities.webCodecsVP8Supported) {
      return { engine: 'webcodecs', codec: 'vp8' };
    }
  }
  
  return { engine: 'ffmpeg', codec: null };
}
