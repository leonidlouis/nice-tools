'use client';

import type { ReactNode } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AudioEditTool, AudioWaveformTool } from './clip-audio-tools';
import { DemoClipPack } from './clip-demo-pack';
import { GifFramesTool, GifMakerTool } from './clip-gif-tools';
import { VideoEditTool, VideoFramesTool, VideoGifTool, VideoThumbnailsTool } from './clip-video-tools';

/** Video, GIF and audio edit tools and the Demo Clip Pack, by public slug. */
export const CLIP_TOOLS = {
  'video-frames': () => <VideoFramesTool />,
  'video-thumbnails': () => <VideoThumbnailsTool />,
  'video-to-gif': () => <VideoGifTool />,
  'gif-frames': () => <GifFramesTool />,
  'gif-maker': () => <GifMakerTool />,
  'gif-maker-media': () => <GifMakerTool />,
  'extract-audio': () => <AudioEditTool tool="extract" />,
  'video-trim': () => <VideoEditTool tool="trim" />,
  'video-crop': () => <VideoEditTool tool="crop" />,
  'mute-video': () => <VideoEditTool tool="mute" />,
  'video-rotate': () => <VideoEditTool tool="rotate" />,
  'video-speed': () => <VideoEditTool tool="speed" />,
  'audio-waveform': () => <AudioWaveformTool />,
  'audio-trimmer': () => <AudioEditTool tool="trim" />,
  'audio-volume': () => <AudioEditTool tool="volume" />,
  'audio-fade': () => <AudioEditTool tool="fade" />,
  'normalize-audio': () => <AudioEditTool tool="normalize" />,
  'demo-clip-pack': () => <DemoClipPack />,
} satisfies Record<string, () => ReactNode>;

export type ClipToolSlug = keyof typeof CLIP_TOOLS;

export function isClipToolSlug(slug: string): slug is ClipToolSlug {
  return Object.hasOwn(CLIP_TOOLS, slug);
}

/** Local workspace for one clip tool. Files never leave the device. */
export function ClipWorkspace({ slug }: { slug: string }) {
  if (!isClipToolSlug(slug)) {
    return <Alert variant="destructive"><AlertDescription>Unknown clip tool: {slug}</AlertDescription></Alert>;
  }
  const Tool = CLIP_TOOLS[slug];
  return <div key={slug} className="contents"><Tool /></div>;
}
