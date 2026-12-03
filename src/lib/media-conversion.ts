import {
  generateId,
  getDefaultVideoSettings,
  initVideoWorker,
  mediaOutputName,
  requestMediaConversion,
} from './video-conversion'
import { MEDIA_OUTPUTS, isResizeDimension, type MediaExportSettings } from './media-formats'
import type { VideoConversionProgress } from '@/types/video-conversion'

export {
  MEDIA_AUDIO_FORMATS,
  MEDIA_VIDEO_FORMATS,
  MEDIA_OUTPUTS,
  MAX_RESIZE_DIMENSION,
  isResizeDimension,
} from './media-formats'
export type { MediaAudioFormat, MediaVideoFormat, MediaOutputFormat, MediaExportSettings } from './media-formats'

export async function getMediaEncoderSupport() {
  return initVideoWorker()
}

export async function exportMedia({
  file,
  settings,
  onProgress,
  signal,
}: {
  file: File
  settings: MediaExportSettings
  onProgress?: (progress: VideoConversionProgress) => void
  signal?: AbortSignal
}): Promise<{ blob: Blob; name: string }> {
  const common = { file, id: generateId(), signal, onProgress }
  const { format } = settings
  let result

  if (settings.kind === 'audio-converter') {
    result = await requestMediaConversion({ ...common, kind: 'audio', format: settings.format })
  } else {
    const defaults = { ...getDefaultVideoSettings(), outputFormat: settings.format }
    if (settings.kind === 'video-resize') {
      const { width, height } = settings
      if (!isResizeDimension(width) || !isResizeDimension(height)) {
        throw new Error('Enter even width and height values between 2 and 4096 pixels.')
      }
      result = await requestMediaConversion({ ...common, kind: 'video', settings: { ...defaults, resize: { width, height } } })
    } else {
      result = await requestMediaConversion({ ...common, kind: 'video', settings: { ...defaults, quality: settings.quality } })
    }
  }

  if (result.status === 'cancelled') throw new DOMException('Conversion cancelled.', 'AbortError')
  if (result.status === 'error') throw new Error(result.error)
  return {
    blob: new Blob([result.outputData], { type: MEDIA_OUTPUTS[format].mimeType }),
    name: mediaOutputName(file.name, format),
  }
}
