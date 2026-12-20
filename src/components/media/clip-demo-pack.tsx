'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Circle, Loader2, LocateFixed } from 'lucide-react';
import { useObjectUrl } from '@/components/image/shared';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { VideoSource } from '@/lib/clip-frames';
import type { PackOutcome } from '@/lib/clip-pack';
import { CLIP_LIMITS, IMAGE_FORMATS, PACK_LABELS, type ImageFormat, type PackVariant, type TimeRange } from '@/lib/clip-types';
import {
  baseName,
  CheckField,
  Choice,
  ClipResults,
  errorMessage,
  fullRange,
  JobStatus,
  NumberField,
  RangeField,
  RunButtons,
  SliderField,
  SourcePanel,
  useClipSource,
  useEncoderSupport,
  useJob,
} from './clip-controls';
import { formatClock } from './media-details';
import { panel } from '@/components/workbench';

type Poster = { status: 'idle' | 'loading' } | { status: 'ready'; blob: Blob; frameTime: number } | { status: 'error'; error: string };
type VariantState = { status: 'waiting' | 'working' } | PackOutcome;

const WIDTHS = [1920, 1280, 960, 720, 640, 480, 320];
const FPS = [8, 10, 12, 15, 20, 24];
const PACK_VARIANTS: PackVariant[] = ['poster', 'webm', 'webp'];

/** Keeps the decoder for the chosen file open and shows the exact poster frame. */
function usePosterPreview(file: File | null, enabled: boolean, time: number) {
  const source = useRef<Promise<VideoSource> | null>(null);
  const [poster, setPoster] = useState<Poster>({ status: 'idle' });

  useEffect(() => {
    if (!file || !enabled) return;
    const opened = import('@/lib/clip-frames').then(({ openVideo }) => openVideo(file));
    source.current = opened;
    opened.catch(() => {});
    return () => {
      source.current = null;
      void opened.then(video => video.dispose(), () => {});
    };
  }, [file, enabled]);

  useEffect(() => {
    const opened = source.current;
    if (!opened) return;
    let active = true;
    const timer = window.setTimeout(() => {
      setPoster(current => current.status === 'ready' ? current : { status: 'loading' });
      Promise.all([opened, import('@/lib/clip-frames')])
        .then(([video, { captureFrames }]) => captureFrames(video, [time], { format: 'jpeg', maxWidth: 640 }))
        .then(([frame]) => { if (active) setPoster({ status: 'ready', blob: frame.blob, frameTime: frame.frameTime }); })
        .catch(cause => { if (active) setPoster({ status: 'error', error: errorMessage(cause, 'Could not decode this frame.') }); });
    }, 150);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [file, enabled, time]);
  return poster;
}

function StatusIcon({ state }: { state: VariantState }) {
  if (state.status === 'working') return <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden />;
  if (state.status === 'done') return <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden />;
  if (state.status === 'failed') return <AlertCircle className="size-4 shrink-0 text-destructive" aria-hidden />;
  return <Circle className="size-4 shrink-0 text-muted-foreground" aria-hidden />;
}

/** Demo Clip Pack: one range of a clip as a WebM, an animated WebP and a poster with matching names. */
export function DemoClipPack() {
  const player = useRef<HTMLVideoElement | null>(null);
  const [range, setRange] = useState<TimeRange>({ start: 0, end: 0 });
  const [posterTime, setPosterTime] = useState(0);
  const [maxWidth, setMaxWidth] = useState(960);
  const [fps, setFps] = useState(12);
  const [webpQuality, setWebpQuality] = useState(75);
  const [keepAudio, setKeepAudio] = useState(false);
  const [posterFormat, setPosterFormat] = useState<ImageFormat>('jpeg');
  const [states, setStates] = useState<Record<PackVariant, VariantState> | null>(null);
  const job = useJob();
  const source = useClipSource('video', data => {
    const next = fullRange(data.duration, 6);
    setRange(next);
    setPosterTime(next.start);
    const video = data.tracks.find(track => track.kind === 'video');
    if (video?.kind === 'video') setMaxWidth(WIDTHS.find(width => width <= Math.min(video.width, 960)) ?? video.width - (video.width % 2));
    setStates(null);
  });
  const decodable = !!source.video?.browserDecodable;
  const support = useEncoderSupport(decodable);
  const poster = usePosterPreview(source.file, source.inspection.status === 'ready' && decodable, posterTime);
  const posterUrl = useObjectUrl(poster.status === 'ready' ? poster.blob : null);
  const sourceWidth = source.video?.width ?? 0;
  const widths = WIDTHS.filter(width => width <= sourceWidth);
  const length = range.end - range.start;

  function changeRange(next: TimeRange) {
    setRange(next);
    setPosterTime(time => Math.min(Math.max(time, next.start), Math.max(next.start, next.end - 0.01)));
  }

  const run = () => job.run(async (signal, report) => {
    const file = source.file!;
    const { exportDemoClipPack } = await import('@/lib/clip-pack');
    setStates({ poster: { status: 'working' }, webm: { status: 'waiting' }, webp: { status: 'waiting' } });
    const width = Math.min(maxWidth, sourceWidth - (sourceWidth % 2)) || maxWidth;
    let finished = 0;
    await exportDemoClipPack({
      file,
      settings: { range, posterTime, maxWidth: width, fps, webpQuality, keepAudio, posterFormat },
      signal,
      onOutcome: outcome => {
        finished++;
        const next = PACK_VARIANTS[PACK_VARIANTS.indexOf(outcome.variant) + 1];
        setStates(current => current && ({ ...current, [outcome.variant]: outcome, ...(next && { [next]: { status: 'working' } }) }));
        report({ id: '', progress: (finished / PACK_VARIANTS.length) * 100, phase: 'converting' });
      },
      onProgress: (variant, progress) => {
        job.setStatus(`${PACK_LABELS[variant]}:`);
        report({ ...progress, progress: ((finished + progress.progress / 100) / PACK_VARIANTS.length) * 100 });
      },
    });
  });

  const done = states ? PACK_VARIANTS.flatMap(variant => {
    const state = states[variant];
    return state.status === 'done' ? [{ name: state.name, blob: state.blob, detail: `Checked output: ${state.verified}.` }] : [];
  }) : [];
  const failed = states ? PACK_VARIANTS.filter(variant => states[variant].status === 'failed') : [];

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-2">
      <SourcePanel kind="video" source={source} disabled={job.busy} playerRef={player} details={false}>
        {source.inspection.status === 'ready' && !decodable && (
          <Alert role="alert" variant="destructive">
            <AlertDescription>This browser cannot decode this video to choose a poster frame. Try another browser, or convert it to MP4 first.</AlertDescription>
          </Alert>
        )}
      </SourcePanel>
      <form className={`flex min-w-0 flex-col gap-4 self-start ${panel}`} onSubmit={event => { event.preventDefault(); void run(); }}>
        <fieldset disabled={job.busy || !source.duration} className="grid gap-4">
          <RangeField label="Clip range" range={range} duration={source.duration || 1} maxLength={CLIP_LIMITS.animatedSeconds} onRange={changeRange} playerRef={player} />
          <fieldset className="grid gap-3">
            <legend className="mb-2 text-sm font-medium">Poster frame</legend>
            <SliderField label="Poster time" value={posterTime} min={range.start} max={Math.max(range.start, range.end - 0.01)} step={0.01}
              format={formatClock} onValue={time => { setPosterTime(time); if (player.current) player.current.currentTime = time; }} />
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-36">
                <NumberField label="Time" suffix="s" value={posterTime} min={range.start} max={range.end} step={0.01}
                  onValue={time => { if (time < range.end) setPosterTime(time); }} />
              </div>
              <Button type="button" variant="outline" onClick={() => {
                const time = Math.round((player.current?.currentTime ?? 0) * 1000) / 1000;
                if (time >= range.start && time < range.end) setPosterTime(time);
              }}>
                <LocateFixed />Use playhead
              </Button>
            </div>
            {poster.status === 'ready' && posterUrl && (
              <figure className="grid gap-1.5">
                {/* eslint-disable-next-line @next/next/no-img-element -- local object URL */}
                <img src={posterUrl} alt={`Poster frame at ${formatClock(posterTime)}`} className="max-h-48 justify-self-start rounded-sm border border-frame" />
                <figcaption className="text-xs text-muted-foreground">Decoded source frame starting at {poster.frameTime.toFixed(3)} s</figcaption>
              </figure>
            )}
            {poster.status === 'loading' && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" />Decoding the frame…</p>}
            {poster.status === 'error' && <p className="text-xs text-destructive">{poster.error}</p>}
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <Choice label="Width" value={String(maxWidth)} onValue={value => setMaxWidth(Number(value))}
              options={(widths.length ? widths : [maxWidth]).map(value => ({ value: String(value), label: value === sourceWidth ? `${value} px (source)` : `${value} px` }))} />
            <Choice label="Poster format" value={posterFormat} onValue={setPosterFormat}
              options={(Object.keys(IMAGE_FORMATS) as ImageFormat[]).map(value => ({ value, label: IMAGE_FORMATS[value].label }))} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Choice label="WebP frame rate" value={String(fps)} onValue={value => setFps(Number(value))} options={FPS.map(value => ({ value: String(value), label: `${value} fps` }))} />
            <SliderField label="WebP quality" value={webpQuality} min={30} max={100} onValue={setWebpQuality} />
          </div>
          <CheckField label="Keep audio in the WebM" checked={keepAudio} onChecked={setKeepAudio} />
          <p className="text-xs text-muted-foreground">
            Exports {source.file ? `${baseName(source.file.name)}-clip.webm, ${baseName(source.file.name)}-clip.webp and ${baseName(source.file.name)}-clip-poster.${IMAGE_FORMATS[posterFormat].extension}` : 'a WebM, an animated WebP and a poster with matching names'}.
            The WebM is VP8{keepAudio ? ' with Vorbis audio' : ' without audio'}; the WebP has no audio.
          </p>
        </fieldset>
        <RunButtons job={job} label="Export pack" disabled={!source.duration || !decodable || length > CLIP_LIMITS.animatedSeconds + 1e-6 || support.status === 'loading'} />
        <section aria-label="Result" aria-live="polite" className="grid gap-3">
          <JobStatus job={job} support={support} />
          {states && (
            <ul className="divide-y rounded-md border" aria-label="Pack exports">
              {PACK_VARIANTS.map(variant => {
                const state = states[variant];
                return (
                  <li key={variant} className="flex items-start gap-2 px-3 py-2 text-sm">
                    <StatusIcon state={state} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{PACK_LABELS[variant]}</span>
                      <span className={state.status === 'failed' ? 'block text-xs break-words text-destructive' : 'block text-xs text-muted-foreground'}>
                        {state.status === 'done' ? `${state.name} · ${state.verified}`
                          : state.status === 'failed' ? `Not exported: ${state.error.split('\n')[0]}`
                          : state.status === 'working' ? 'Exporting…' : 'Waiting'}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {failed.length > 0 && done.length > 0 && (
            <p className="text-xs text-muted-foreground">The other exports are complete and ready to download.</p>
          )}
          <ClipResults outputs={done} zipName={source.file ? `${baseName(source.file.name)}-clip-pack.zip` : undefined} empty="Your WebM, animated WebP and poster will appear here." />
        </section>
      </form>
    </div>
  );
}
