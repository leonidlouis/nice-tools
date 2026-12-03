import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Input,
  Output,
  Conversion,
  WebMOutputFormat,
  QUALITY_HIGH,
  QUALITY_MEDIUM,
  QUALITY_LOW,
  canEncodeVideo,
} from 'mediabunny';
import { RESOLUTION_DIMENSIONS, type VideoConversionSettings } from '@/types/video-conversion';

const QUALITY = { high: QUALITY_HIGH, medium: QUALITY_MEDIUM, low: QUALITY_LOW };

export async function convertWithWebCodecs(
  data: ArrayBuffer,
  settings: VideoConversionSettings,
  onProgress: (progress: number) => void,
): Promise<ArrayBuffer> {
  const input = new Input({ source: new BlobSource(new Blob([data])), formats: ALL_FORMATS });
  try {
    const [[videoTrack], [audioTrack]] = await Promise.all([input.getVideoTracks(), input.getAudioTracks()]);
    if (!videoTrack || !await videoTrack.canDecode()) {
      throw new Error('The browser cannot decode the first video track.');
    }

    const dimensions = RESOLUTION_DIMENSIONS[settings.resolution];
    const width = dimensions?.width ?? videoTrack.displayWidth;
    const height = dimensions?.height ?? videoTrack.displayHeight;
    const bitrate = QUALITY[settings.quality];
    const codec = await canEncodeVideo('vp9', { width, height, bitrate }) ? 'vp9' : 'vp8';
    const keepAudio = settings.outputFormat !== 'gifv';
    const target = new BufferTarget();
    const conversion = await Conversion.init({
      input,
      output: new Output({ format: new WebMOutputFormat(), target }),
      showWarnings: false,
      video: track => track === videoTrack ? {
        codec,
        bitrate,
        forceTranscode: true,
        ...(dimensions && { ...dimensions, fit: 'contain' }),
        frameRate: settings.fps === 'original' ? undefined : Number(settings.fps),
      } : { discard: true },
      audio: track => keepAudio && track === audioTrack ? { codec: 'opus' } : { discard: true },
    });

    if (!conversion.isValid || !conversion.utilizedTracks.includes(videoTrack) ||
        (keepAudio && audioTrack && !conversion.utilizedTracks.includes(audioTrack))) {
      throw new Error('WebCodecs could not encode all required tracks.');
    }
    conversion.onProgress = onProgress;
    await conversion.execute();
    if (!target.buffer?.byteLength) throw new Error('WebCodecs produced an empty file.');
    return target.buffer;
  } finally {
    input.dispose();
  }
}
