'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Download, Loader2, Play, X } from 'lucide-react';
import { DropZone } from '@/components/drop-zone';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { downloadBlob } from '@/lib/download';
import {
  MAX_RESIZE_DIMENSION,
  MEDIA_AUDIO_FORMATS,
  MEDIA_OUTPUTS,
  MEDIA_VIDEO_FORMATS,
  isResizeDimension,
  type MediaEncoderSupport,
  type MediaOutputFormat,
} from '@/lib/media-formats';
import type { MediaInspection } from '@/lib/media-inspection';
import { formatBytes, formatDuration, terminateVideoWorker } from '@/lib/video-conversion';
import {
  MAX_FILE_SIZE_MB,
  PHASE_DISPLAY_NAMES,
  type VideoConversionProgress,
  type VideoQuality,
} from '@/types/video-conversion';
import { MediaDetails } from './media-details';
import { panel, stage } from '@/components/workbench';

type Action = 'inspect' | 'video-compress' | 'video-resize' | 'audio-converter';

const TOOLS: Record<string, { media: 'video' | 'audio'; action: Action }> = {
  'video-inspector': { media: 'video', action: 'inspect' },
  'video-compress': { media: 'video', action: 'video-compress' },
  'video-resize': { media: 'video', action: 'video-resize' },
  'audio-inspector': { media: 'audio', action: 'inspect' },
  'audio-converter': { media: 'audio', action: 'audio-converter' },
};

const QUALITY_LABELS: Record<VideoQuality, string> = {
  high: 'High quality, larger file',
  medium: 'Balanced',
  low: 'Smallest file',
};

type Inspection =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; data: MediaInspection }
  | { status: 'error'; error: string };

type Support =
  | { status: 'loading' }
  | { status: 'ready'; formats: MediaEncoderSupport }
  | { status: 'error'; error: string };

type Output = { blob: Blob; name: string; url: string };

const message = (error: unknown, fallback: string) => (error instanceof Error && error.message) || fallback;
const even = (value: number) => Math.min(MAX_RESIZE_DIMENSION, Math.max(2, Math.round(value / 2) * 2));

/** Local inspect, preview and export workspace for the Wave 3 audio and video tools. */
export function MediaWorkspace({ slug }: { slug: string }) {
  const tool = TOOLS[slug];
  if (!tool) {
    return <Alert variant="destructive"><AlertDescription>Unknown media tool: {slug}</AlertDescription></Alert>;
  }
  return <Workspace key={slug} media={tool.media} action={tool.action} />;
}

function Workspace({ media, action }: { media: 'video' | 'audio'; action: Action }) {
  const id = useId();
  const exports = action !== 'inspect';
  const formats: readonly MediaOutputFormat[] = action === 'audio-converter' ? MEDIA_AUDIO_FORMATS : MEDIA_VIDEO_FORMATS;

  const [file, setFile] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState('');
  const [inspection, setInspection] = useState<Inspection>({ status: 'idle' });
  const [support, setSupport] = useState<Support>({ status: 'loading' });
  const [format, setFormat] = useState<MediaOutputFormat>(action === 'audio-converter' ? 'mp3' : 'mp4');
  const [quality, setQuality] = useState<VideoQuality>('medium');
  const [width, setWidth] = useState('');
  const [height, setHeight] = useState('');
  const [keepAspect, setKeepAspect] = useState(true);
  const [progress, setProgress] = useState<VideoConversionProgress | null>(null);
  const [output, setOutput] = useState<Output | null>(null);
  const [error, setError] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const inspectRun = useRef(0);
  const busy = progress !== null;
  const needsEncoder = exports && inspection.status === 'ready';

  // Load the bundled encoder once and read which outputs it can produce.
  useEffect(() => {
    if (!needsEncoder) return;
    let active = true;
    import('@/lib/media-conversion')
      .then(({ getMediaEncoderSupport }) => getMediaEncoderSupport())
      .then(formats => { if (active) setSupport({ status: 'ready', formats }); })
      .catch(cause => { if (active) setSupport({ status: 'error', error: message(cause, 'Could not load the bundled media encoder.') }); });
    return () => {
      active = false;
      abortRef.current?.abort();
      terminateVideoWorker();
    };
  }, [needsEncoder]);

  // Default to the first output the encoder supports.
  useEffect(() => {
    if (support.status === 'ready' && !support.formats[format]) {
      const first = formats.find(candidate => support.formats[candidate]);
      if (first) setFormat(first);
    }
  }, [support, format, formats]);

  useEffect(() => () => { if (sourceUrl) URL.revokeObjectURL(sourceUrl); }, [sourceUrl]);
  useEffect(() => () => { if (output) URL.revokeObjectURL(output.url); }, [output]);

  const videoTrack = inspection.status === 'ready'
    ? inspection.data.tracks.find(track => track.kind === 'video')
    : undefined;
  const aspect = videoTrack?.kind === 'video' && videoTrack.height ? videoTrack.width / videoTrack.height : null;

  async function chooseFile(selection: File[]) {
    const next = selection[0];
    if (!next) return;
    const run = ++inspectRun.current;
    setFile(next);
    setSourceUrl(URL.createObjectURL(next));
    setOutput(null);
    setError('');
    setInspection({ status: 'loading' });
    try {
      const { inspectMedia } = await import('@/lib/media-inspection');
      const data = await inspectMedia(next, media);
      if (run !== inspectRun.current) return;
      setInspection({ status: 'ready', data });
      const track = data.tracks.find(candidate => candidate.kind === 'video');
      if (track?.kind === 'video') {
        setWidth(String(even(track.width)));
        setHeight(String(even(track.height)));
      }
    } catch (cause) {
      if (run === inspectRun.current) {
        setInspection({ status: 'error', error: message(cause, `Could not read this ${media} file.`) });
      }
    }
  }

  function changeWidth(value: string) {
    setWidth(value);
    const number = Number(value);
    if (keepAspect && aspect && number > 0) setHeight(String(even(number / aspect)));
  }

  function changeHeight(value: string) {
    setHeight(value);
    const number = Number(value);
    if (keepAspect && aspect && number > 0) setWidth(String(even(number * aspect)));
  }

  const dimensionsValid = action !== 'video-resize' || (isResizeDimension(Number(width)) && isResizeDimension(Number(height)));
  const formatSupported = support.status === 'ready' && support.formats[format];
  const canExport = exports && !!file && inspection.status === 'ready' && formatSupported && dimensionsValid && !busy;

  async function runExport() {
    if (!file || !canExport) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setOutput(null);
    setError('');
    setProgress({ id: '', progress: 0, phase: 'reading' });
    try {
      const { exportMedia } = await import('@/lib/media-conversion');
      const settings = action === 'audio-converter'
        ? { kind: action, format: format as typeof MEDIA_AUDIO_FORMATS[number] }
        : action === 'video-resize'
          ? { kind: action, format: format as typeof MEDIA_VIDEO_FORMATS[number], width: Number(width), height: Number(height) }
          : { kind: 'video-compress' as const, format: format as typeof MEDIA_VIDEO_FORMATS[number], quality };
      const result = await exportMedia({ file, settings, signal: controller.signal, onProgress: setProgress });
      setOutput({ ...result, url: URL.createObjectURL(result.blob) });
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === 'AbortError')) {
        setError(message(cause, 'The export failed.'));
      } else if (abortRef.current === controller) {
        setError('Export cancelled.');
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setProgress(null);
      }
    }
  }

  const accept = media === 'video' ? 'video/*,.mkv,.mov,.m4v' : 'audio/*,video/*,.m4a,.flac,.opus';
  const sizeChange = output && file ? output.blob.size - file.size : 0;

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-4">
        <DropZone
          inputId={`${id}-file`}
          disabled={busy}
          accept={accept}
          validator={() => true}
          multiple={false}
          instructionText={media === 'video' ? 'Choose a video' : 'Choose an audio file'}
          descriptionText={`Up to ${MAX_FILE_SIZE_MB} MB · Stays on this device`}
          className="min-h-32"
          onFilesAdded={selection => void chooseFile(selection)}
        />

        {file && (
          <section aria-label="Source" className={`overflow-hidden p-3 sm:p-4 ${stage}`}>
            <div className="dark grid gap-3">
            <p className="font-mono text-sm break-all">{file.name} · {formatBytes(file.size)}</p>
            {sourceUrl && inspection.status !== 'error' && (media === 'video'
              ? <video src={sourceUrl} controls playsInline className="max-h-80 w-full rounded-sm bg-black" />
              : <audio src={sourceUrl} controls className="w-full" />)}
            {inspection.status === 'loading' && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Reading tracks…</p>
            )}
            {inspection.status === 'error' && (
              <Alert role="alert" variant="destructive"><AlertDescription>{inspection.error}</AlertDescription></Alert>
            )}
            {inspection.status === 'ready' && <MediaDetails inspection={inspection.data} />}
            </div>
          </section>
        )}
      </div>

      {exports && (
        <form className={`flex min-w-0 flex-col gap-4 self-start ${panel}`} onSubmit={event => { event.preventDefault(); void runExport(); }}>
          <fieldset disabled={busy} className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-format`}>Output format</Label>
              <Select
                value={format}
                disabled={busy || (needsEncoder && support.status !== 'ready')}
                onValueChange={value => { setFormat(value as MediaOutputFormat); setOutput(null); }}
              >
                <SelectTrigger id={`${id}-format`} className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {formats.map(candidate => (
                    <SelectItem key={candidate} value={candidate} disabled={support.status === 'ready' && !support.formats[candidate]}>
                      {MEDIA_OUTPUTS[candidate].label}
                      {support.status === 'ready' && !support.formats[candidate] ? ' (unavailable)' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{MEDIA_OUTPUTS[format].description}</p>
              {needsEncoder && support.status === 'loading' && (
                <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" />Loading the local encoder…</p>
              )}
              {support.status === 'ready' && !support.formats[format] && (
                <p className="text-xs text-destructive">{MEDIA_OUTPUTS[format].label} export is unavailable in the bundled encoder.</p>
              )}
            </div>

            {action === 'video-compress' && (
              <div className="grid gap-1.5">
                <Label htmlFor={`${id}-quality`}>Quality</Label>
                <Select value={quality} disabled={busy} onValueChange={value => { setQuality(value as VideoQuality); setOutput(null); }}>
                  <SelectTrigger id={`${id}-quality`} className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(QUALITY_LABELS) as VideoQuality[]).map(level => (
                      <SelectItem key={level} value={level}>{QUALITY_LABELS[level]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {action === 'video-resize' && (
              <div className="grid gap-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="grid gap-1.5">
                    <Label htmlFor={`${id}-width`}>Width (px)</Label>
                    <Input id={`${id}-width`} type="number" inputMode="numeric" min={2} max={MAX_RESIZE_DIMENSION} step={2}
                      value={width} onChange={event => changeWidth(event.target.value)} />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor={`${id}-height`}>Height (px)</Label>
                    <Input id={`${id}-height`} type="number" inputMode="numeric" min={2} max={MAX_RESIZE_DIMENSION} step={2}
                      value={height} onChange={event => changeHeight(event.target.value)} />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Switch id={`${id}-aspect`} checked={keepAspect} onCheckedChange={setKeepAspect} />
                  <Label htmlFor={`${id}-aspect`}>Keep aspect ratio</Label>
                </div>
                {!dimensionsValid && (
                  <p className="text-xs text-destructive">Enter even width and height values between 2 and {MAX_RESIZE_DIMENSION} pixels.</p>
                )}
              </div>
            )}
          </fieldset>

          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={!canExport}>
              {busy ? <Loader2 className="animate-spin" /> : <Play />}{busy ? 'Exporting…' : 'Export'}
            </Button>
            {busy && (
              <Button type="button" variant="outline" onClick={() => abortRef.current?.abort()}><X />Cancel</Button>
            )}
          </div>

          {support.status === 'error' && (
            <Alert role="alert" variant="destructive"><AlertDescription>{support.error}</AlertDescription></Alert>
          )}

          <section aria-label="Result" aria-live="polite" className="grid gap-3">
            {progress && (
              <div className="grid gap-1.5">
                <Progress value={progress.progress} />
                <p className="text-xs text-muted-foreground">
                  {PHASE_DISPLAY_NAMES[progress.phase]} {Math.round(progress.progress)}%
                  {progress.estimatedTimeRemaining ? ` · about ${formatDuration(progress.estimatedTimeRemaining)} left` : ''}
                </p>
              </div>
            )}
            {error && <Alert role="alert" variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
            {output && file && (
              <div className="grid gap-3">
                {media === 'video' && output.blob.type.startsWith('video/')
                  ? <video src={output.url} controls playsInline className="max-h-80 w-full bg-black" />
                  : <audio src={output.url} controls className="w-full" />}
                <p className="text-sm break-all">
                  {output.name} · {formatBytes(output.blob.size)}
                  <span className="text-muted-foreground">
                    {' · '}{sizeChange < 0
                      ? `${Math.round((-sizeChange / file.size) * 100)}% smaller`
                      : sizeChange > 0 ? `${Math.round((sizeChange / file.size) * 100)}% larger` : 'Same size'}
                  </span>
                </p>
                <Button type="button" variant="outline" className="self-start" onClick={() => downloadBlob(output.blob, output.name)}>
                  <Download />Download
                </Button>
              </div>
            )}
            {!output && !progress && !error && <p className="text-sm text-muted-foreground">Your export will appear here.</p>}
          </section>
        </form>
      )}
    </div>
  );
}
