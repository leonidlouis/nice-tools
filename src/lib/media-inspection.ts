import { ALL_FORMATS, BlobSource, Input, type InputTrack } from 'mediabunny'
import { validateMediaFile } from './media-formats'

type TrackInfo = {
  id: number
  codec: string
  codecParameter: string | null
  browserDecodable: boolean
}

export type MediaTrack =
  | (TrackInfo & { kind: 'video'; width: number; height: number; rotation: number; frameRate: number | null })
  | (TrackInfo & { kind: 'audio'; sampleRate: number; channels: number })

export type MediaInspection = {
  container: string
  mimeType: string
  duration: number
  size: number
  tracks: MediaTrack[]
}

export async function inspectMedia(file: File, kind: 'video' | 'audio'): Promise<MediaInspection> {
  validateMediaFile(file)
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  try {
    const [format, tracks] = await Promise.all([input.getFormat(), input.getTracks()])
    if (!tracks.some(track => kind === 'video'
      ? track.isVideoTrack()
      : track.isAudioTrack())) {
      throw new Error(`The file does not contain a ${kind} track.`)
    }
    const [end, start, trackDetails] = await Promise.all([
      input.computeDuration(),
      input.getFirstTimestamp(),
      Promise.all(tracks.map(inspectTrack)),
    ])
    const duration = end - Math.max(start, 0)
    return {
      container: format.name,
      mimeType: format.mimeType,
      duration: Number.isFinite(duration) && duration >= 0 ? duration : 0,
      size: file.size,
      tracks: trackDetails.filter(track => track !== null),
    }
  } finally {
    input.dispose()
  }
}

async function inspectTrack(track: InputTrack): Promise<MediaTrack | null> {
  if (!track.isVideoTrack() && !track.isAudioTrack()) return null
  const [codecParameter, browserDecodable] = await Promise.all([
    track.getCodecParameterString().catch(() => null),
    track.canDecode().catch(() => false),
  ])
  const info = {
    id: track.id,
    codec: track.codec ?? String(track.internalCodecId ?? 'Unknown'),
    codecParameter,
    browserDecodable,
  }
  if (track.isVideoTrack()) {
    const fps = await track.computePacketStats(100).then(stats => stats.averagePacketRate).catch(() => null)
    return {
      ...info, kind: 'video', width: track.displayWidth, height: track.displayHeight,
      rotation: track.rotation, frameRate: fps && Number.isFinite(fps) ? fps : null,
    }
  }
  return { ...info, kind: 'audio', sampleRate: track.sampleRate, channels: track.numberOfChannels }
}
