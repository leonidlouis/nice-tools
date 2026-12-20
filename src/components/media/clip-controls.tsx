'use client';

import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Archive, Download, Loader2, LocateFixed, Play, X } from 'lucide-react';
import { DropZone } from '@/components/drop-zone';
import { checkerboard, useObjectUrl } from '@/components/image/shared';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { downloadBlob } from '@/lib/download';
import type { TimeRange } from '@/lib/clip-types';
import type { MediaEncoderSupport } from '@/lib/media-formats';
import type { MediaInspection, MediaTrack } from '@/lib/media-inspection';
import { formatBytes } from '@/lib/video-conversion';
import { MAX_FILE_SIZE_MB, PHASE_DISPLAY_NAMES, type VideoConversionProgress } from '@/types/video-conversion';
import { formatClock, MediaDetails } from './media-details';
import { stage } from '@/components/workbench';

export const errorMessage = (error: unknown, fallback: string) => (error instanceof Error && error.message) || fallback;
const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';

export function baseName(name: string) {
  const dot = name.lastIndexOf('.');
  return (dot > 0 ? name.slice(0, dot) : name) || 'clip';
}

export async function zipBlobs(files: { name: string; blob: Blob }[]) {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  for (const file of files) zip.file(file.name, file.blob);
  return zip.generateAsync({ type: 'blob', compression: 'STORE' });
}

// ------------------------------------------------------------------ source

type Inspection =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; data: MediaInspection }
  | { status: 'error'; error: string };

export type ClipSource = {
  file: File | null;
  url: string | null;
  inspection: Inspection;
  video?: Extract<MediaTrack, { kind: 'video' }>;
  audio?: Extract<MediaTrack, { kind: 'audio' }>;
  duration: number;
  choose: (files: File[]) => void;
};

/** One local audio or video file, inspected for tracks and duration. */
export function useClipSource(kind: 'video' | 'audio', onReady?: (data: MediaInspection) => void): ClipSource {
  const [file, setFile] = useState<File | null>(null);
  const [inspection, setInspection] = useState<Inspection>({ status: 'idle' });
  const url = useObjectUrl(file);
  const run = useRef(0);
  const ready = useRef(onReady);
  useEffect(() => { ready.current = onReady; });

  async function choose(files: File[]) {
    const next = files[0];
    if (!next) return;
    const current = ++run.current;
    setFile(next);
    setInspection({ status: 'loading' });
    try {
      const { inspectMedia } = await import('@/lib/media-inspection');
      const data = await inspectMedia(next, kind);
      if (current !== run.current) return;
      if (!(data.duration > 0)) throw new Error(`The ${kind} has no playable length.`);
      setInspection({ status: 'ready', data });
      ready.current?.(data);
    } catch (cause) {
      if (current === run.current) setInspection({ status: 'error', error: errorMessage(cause, `Could not read this ${kind} file.`) });
    }
  }

  const tracks = inspection.status === 'ready' ? inspection.data.tracks : [];
  return {
    file, url, inspection,
    video: tracks.find((track): track is Extract<MediaTrack, { kind: 'video' }> => track.kind === 'video'),
    audio: tracks.find((track): track is Extract<MediaTrack, { kind: 'audio' }> => track.kind === 'audio'),
    duration: inspection.status === 'ready' ? inspection.data.duration : 0,
    choose: files => void choose(files),
  };
}

const ACCEPT = {
  video: 'video/*,.mkv,.mov,.m4v,.webm',
  audio: 'audio/*,video/*,.m4a,.flac,.opus,.wav',
};

/** Drop zone, preview player and track details for one source. */
export function SourcePanel({
  kind, source, disabled, playerRef, overlay, details = true, children,
}: {
  kind: 'video' | 'audio';
  source: ClipSource;
  disabled?: boolean;
  playerRef?: RefObject<HTMLVideoElement | HTMLAudioElement | null>;
  overlay?: ReactNode;
  details?: boolean;
  children?: ReactNode;
}) {
  const id = useId();
  const { file, url, inspection } = source;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <DropZone
        inputId={`${id}-file`}
        disabled={disabled}
        accept={ACCEPT[kind]}
        validator={() => true}
        multiple={false}
        instructionText={kind === 'video' ? 'Choose a video' : 'Choose an audio or video file'}
        descriptionText={`Up to ${MAX_FILE_SIZE_MB} MB · Stays on this device`}
        className="min-h-32"
        onFilesAdded={source.choose}
      />
      {file && (
        <section aria-label="Source" className={`overflow-hidden p-3 sm:p-4 ${stage}`}>
          <div className="dark grid gap-3">
          <p className="font-mono text-sm break-all">{file.name} · {formatBytes(file.size)}</p>
          {url && inspection.status !== 'error' && (kind === 'video'
            ? (
              <div className="relative">
                <video ref={playerRef as RefObject<HTMLVideoElement>} src={url} controls playsInline className="max-h-80 w-full rounded-sm bg-black" />
                {overlay}
              </div>
            )
            : <audio ref={playerRef as RefObject<HTMLAudioElement>} src={url} controls className="w-full" />)}
          {children}
          {inspection.status === 'loading' && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Reading tracks…</p>
          )}
          {inspection.status === 'error' && (
            <Alert role="alert" variant="destructive"><AlertDescription>{inspection.error}</AlertDescription></Alert>
          )}
          {details && inspection.status === 'ready' && <MediaDetails inspection={inspection.data} />}
          </div>
        </section>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ encoder and jobs

export type Support =
  | { status: 'idle' | 'loading' }
  | { status: 'ready'; formats: MediaEncoderSupport }
  | { status: 'error'; error: string };

/** Loads the bundled FFmpeg when the tool needs it and stops it when the tool closes. */
export function useEncoderSupport(enabled: boolean): Support {
  const [support, setSupport] = useState<Support>({ status: 'loading' });
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let close: (() => void) | undefined;
    import('@/lib/clip-runner')
      .then(({ getClipEncoderSupport, closeClipWorker }) => {
        if (!active) return;
        close = closeClipWorker;
        return getClipEncoderSupport().then(formats => { if (active) setSupport({ status: 'ready', formats }); });
      })
      .catch(cause => { if (active) setSupport({ status: 'error', error: errorMessage(cause, 'Could not load the bundled media encoder.') }); });
    // Close synchronously so the next clip tool's encoder, started in the same commit, survives.
    return () => {
      active = false;
      close?.();
    };
  }, [enabled]);
  return enabled ? support : { status: 'idle' };
}

export type Job = {
  busy: boolean;
  progress: VideoConversionProgress | null;
  error: string;
  status: string;
  run: (task: (signal: AbortSignal, report: (progress: VideoConversionProgress) => void) => Promise<void>) => Promise<void>;
  cancel: () => void;
  setStatus: (status: string) => void;
};

/** One cancellable export at a time, with progress and a readable error. */
export function useJob(): Job {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<VideoConversionProgress | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function run(task: Parameters<Job['run']>[0]) {
    const current = new AbortController();
    controller.current?.abort();
    controller.current = current;
    setBusy(true);
    setError('');
    setStatus('');
    setProgress({ id: '', progress: 0, phase: 'reading' });
    try {
      await task(current.signal, setProgress);
    } catch (cause) {
      if (controller.current === current) setError(isAbort(cause) ? 'Export cancelled.' : errorMessage(cause, 'The export failed.'));
    } finally {
      if (controller.current === current) {
        controller.current = null;
        setBusy(false);
        setProgress(null);
      }
    }
  }
  return { busy, progress, error, status, run, cancel: () => controller.current?.abort(), setStatus };
}

export function RunButtons({ job, label, disabled }: { job: Job; label: string; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={disabled || job.busy}>
        {job.busy ? <Loader2 className="animate-spin" /> : <Play />}{job.busy ? 'Working…' : label}
      </Button>
      {job.busy && <Button type="button" variant="outline" onClick={job.cancel}><X />Cancel</Button>}
    </div>
  );
}

export function JobStatus({ job, support }: { job: Job; support?: Support }) {
  return (
    <>
      {support?.status === 'loading' && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" />Loading the local encoder…</p>
      )}
      {support?.status === 'error' && <Alert role="alert" variant="destructive"><AlertDescription>{support.error}</AlertDescription></Alert>}
      {job.progress && (
        <div className="grid gap-1.5">
          <Progress value={job.progress.progress} />
          <p className="text-xs text-muted-foreground">
            {job.status || PHASE_DISPLAY_NAMES[job.progress.phase]} {Math.round(job.progress.progress)}%
          </p>
        </div>
      )}
      {job.error && <Alert role="alert" variant="destructive"><AlertDescription className="whitespace-pre-line">{job.error}</AlertDescription></Alert>}
    </>
  );
}

// ------------------------------------------------------------------ fields

export function Field({ label, htmlFor, hint, children }: { label: string; htmlFor?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function Choice<T extends string>({ label, value, options, onValue, hint, disabled }: {
  label: string;
  value: T;
  options: { value: T; label: string; disabled?: boolean }[];
  onValue: (value: T) => void;
  hint?: ReactNode;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <Field label={label} htmlFor={id} hint={hint}>
      {/* Radix reports an empty value when the options change under it; keep the last real choice. */}
      <Select value={value} disabled={disabled} onValueChange={next => { if (next) onValue(next as T); }}>
        <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>
          {options.map(option => (
            <SelectItem key={option.value} value={option.value} disabled={option.disabled}>{option.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

export function NumberField({ label, value, min, max, step = 1, onValue, suffix }: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onValue: (value: number) => void;
  suffix?: string;
}) {
  const id = useId();
  const [text, setText] = useState(String(value));
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setText(String(value));
  }
  return (
    <Field label={suffix ? `${label} (${suffix})` : label} htmlFor={id}>
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step < 1 ? 'any' : step}
        value={text}
        onChange={event => {
          setText(event.target.value);
          const number = Number(event.target.value);
          if (event.target.value !== '' && Number.isFinite(number) && number >= min && number <= max) {
            setShown(number);
            onValue(number);
          }
        }}
        onBlur={() => setText(String(value))}
      />
    </Field>
  );
}

export function SliderField({ label, value, min, max, step = 1, format = String, onValue }: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (value: number) => string;
  onValue: (value: number) => void;
}) {
  const id = useId();
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between">
        <Label id={id}>{label}</Label>
        <span className="font-mono text-xs">{format(value)}</span>
      </div>
      <Slider aria-labelledby={id} min={min} max={max} step={step} value={[value]} onValueChange={([next]) => onValue(next)} />
    </div>
  );
}

export function CheckField({ label, checked, onChecked }: { label: string; checked: boolean; onChecked: (checked: boolean) => void }) {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={value => onChecked(value === true)} />
      <Label htmlFor={id}>{label}</Label>
    </div>
  );
}

export function ColorField({ label, value, onValue }: { label: string; value: string; onValue: (value: string) => void }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-2">
      <Label htmlFor={id}>{label}</Label>
      <input id={id} type="color" value={value} onChange={event => onValue(event.target.value)} className="h-8 w-12 cursor-pointer rounded-md border bg-transparent" />
    </div>
  );
}

const roundTime = (value: number) => Math.round(value * 1000) / 1000;

/** Start and end of a range with a two-thumb slider, number fields and playhead buttons. */
export function RangeField({ label = 'Range', range, duration, maxLength, onRange, playerRef }: {
  label?: string;
  range: TimeRange;
  duration: number;
  maxLength?: number;
  onRange: (range: TimeRange) => void;
  playerRef?: RefObject<HTMLMediaElement | null>;
}) {
  const id = useId();
  const length = range.end - range.start;
  const tooLong = maxLength !== undefined && length > maxLength + 1e-6;
  const seek = (time: number) => {
    if (playerRef?.current) playerRef.current.currentTime = time;
  };
  const set = (start: number, end: number) => {
    const next = { start: roundTime(Math.max(0, Math.min(start, duration))), end: roundTime(Math.max(0, Math.min(end, duration))) };
    if (next.end - next.start >= 0.05) onRange(next);
  };
  const playhead = () => roundTime(playerRef?.current?.currentTime ?? 0);
  return (
    <fieldset className="grid gap-3">
      <legend id={id} className="mb-2 text-sm font-medium">{label}</legend>
      <Slider
        aria-labelledby={id}
        min={0}
        max={duration}
        step={0.01}
        minStepsBetweenThumbs={5}
        value={[range.start, range.end]}
        onValueChange={([start, end]) => {
          if (start !== range.start) seek(start);
          else if (end !== range.end) seek(end);
          set(start, end);
        }}
      />
      <div className="grid grid-cols-2 gap-3">
        <NumberField label="Start" suffix="s" value={range.start} min={0} max={duration} step={0.01} onValue={start => { set(start, range.end); seek(start); }} />
        <NumberField label="End" suffix="s" value={range.end} min={0} max={duration} step={0.01} onValue={end => { set(range.start, end); seek(end); }} />
      </div>
      {playerRef && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => set(playhead(), range.end)}><LocateFixed />Start at playhead</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => set(range.start, playhead())}><LocateFixed />End at playhead</Button>
        </div>
      )}
      <p className={tooLong ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
        {formatClock(range.start)} – {formatClock(range.end)} · {length.toFixed(2)} s
        {tooLong ? ` · choose up to ${maxLength} s` : maxLength ? ` · up to ${maxLength} s` : ''}
      </p>
    </fieldset>
  );
}

export function fullRange(duration: number, maxLength = Infinity): TimeRange {
  return { start: 0, end: roundTime(Math.min(duration, maxLength)) };
}

// ------------------------------------------------------------------ results

export type ClipOutput = { name: string; blob: Blob; detail?: string };

function OutputPreview({ output }: { output: ClipOutput }) {
  const url = useObjectUrl(output.blob);
  if (!url) return null;
  if (output.blob.type.startsWith('video/')) return <video src={url} controls playsInline className="max-h-80 w-full bg-black" />;
  if (output.blob.type.startsWith('audio/')) return <audio src={url} controls className="w-full" />;
  return (
    <div className={`flex justify-center rounded-md border border-frame ${checkerboard}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- local object URL */}
      <img src={url} alt={`Result: ${output.name}`} className="max-h-80 max-w-full object-contain" />
    </div>
  );
}

/** Preview of the chosen output, a list of all outputs and their downloads. */
export function ClipResults({ outputs, zipName, empty = 'Your export will appear here.' }: { outputs: ClipOutput[]; zipName?: string; empty?: string }) {
  const [selected, setSelected] = useState(0);
  const [shownOutputs, setShownOutputs] = useState(outputs);
  if (shownOutputs !== outputs) {
    setShownOutputs(outputs);
    setSelected(0);
  }
  const current = outputs[Math.min(selected, outputs.length - 1)];
  if (!current) return <p className="text-sm text-muted-foreground">{empty}</p>;
  const total = outputs.reduce((sum, output) => sum + output.blob.size, 0);
  return (
    <div className="grid gap-3">
      <OutputPreview output={current} />
      {current.detail && <p className="text-xs text-muted-foreground">{current.detail}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => downloadBlob(current.blob, current.name)}><Download />Download {outputs.length > 1 ? 'this file' : ''}</Button>
        {outputs.length > 1 && (
          <Button type="button" variant="outline" onClick={() => void zipBlobs(outputs).then(zip => downloadBlob(zip, zipName ?? 'clips.zip'))}>
            <Archive />Download all ({outputs.length}, ZIP)
          </Button>
        )}
      </div>
      {outputs.length > 1 && (
        <ul className="max-h-72 divide-y overflow-y-auto rounded-md border" aria-label={`Exported files, ${formatBytes(total)} in total`}>
          {outputs.map((output, index) => (
            <li key={output.name} className="flex items-center gap-2 px-3 py-1.5 text-sm">
              <button
                type="button"
                className="min-w-0 flex-1 truncate text-left underline-offset-2 hover:underline aria-pressed:font-semibold"
                aria-pressed={output === current}
                onClick={() => setSelected(index)}
              >
                {output.name}
              </button>
              <span className="shrink-0 font-mono text-xs text-muted-foreground">{formatBytes(output.blob.size)}</span>
              <Button type="button" size="icon-sm" variant="ghost" aria-label={`Download ${output.name}`} onClick={() => downloadBlob(output.blob, output.name)}>
                <Download />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {outputs.length === 1 && <p className="text-sm break-all">{current.name} · {formatBytes(current.blob.size)}</p>}
    </div>
  );
}

/** Reads the exported bytes back and describes what they contain. */
export async function describeMedia(blob: Blob, name: string, kind: 'video' | 'audio') {
  const { inspectMedia } = await import('@/lib/media-inspection');
  const info = await inspectMedia(new File([blob], name, { type: blob.type }), kind);
  const parts = info.tracks.map(track => track.kind === 'video'
    ? `${track.codec.toUpperCase()} ${track.width}×${track.height}`
    : `${track.codec} ${track.sampleRate / 1000} kHz ${track.channels === 1 ? 'mono' : track.channels === 2 ? 'stereo' : `${track.channels} ch`}`);
  if (kind === 'video' && !info.tracks.some(track => track.kind === 'audio')) parts.push('no audio');
  return `Checked output: ${parts.join(', ')}, ${info.duration.toFixed(2)} s.`;
}
