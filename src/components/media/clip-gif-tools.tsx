'use client';

import { useEffect, useId, useState } from 'react';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { checkerboard, ImageDrop, useObjectUrl } from '@/components/image/shared';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { GifInfo } from '@/lib/clip-gif';
import { CLIP_LIMITS } from '@/lib/clip-types';
import { formatBytes } from '@/lib/video-conversion';
import { MAX_FILE_SIZE_BYTES, MAX_FILE_SIZE_MB } from '@/types/video-conversion';
import {
  baseName,
  CheckField,
  Choice,
  ClipResults,
  ColorField,
  errorMessage,
  JobStatus,
  NumberField,
  RunButtons,
  SliderField,
  useEncoderSupport,
  useJob,
  type ClipOutput,
} from './clip-controls';
import { panel } from '@/components/workbench';

const totalMs = (info: GifInfo) => info.delaysMs.reduce((sum, delay) => sum + delay, 0);

// ------------------------------------------------------------------ GIF frames

type GifSource = { file: File; info: GifInfo } | { file: File; error: string };

/** Unpacks every frame of an animated GIF as full-size PNG images. */
export function GifFramesTool() {
  const id = useId();
  const [source, setSource] = useState<GifSource | null>(null);
  const [outputs, setOutputs] = useState<ClipOutput[]>([]);
  const support = useEncoderSupport(!!source && !('error' in source));
  const job = useJob();
  const url = useObjectUrl(source?.file);

  async function choose(files: File[]) {
    const file = files[0];
    if (!file) return;
    setOutputs([]);
    try {
      if (file.size > MAX_FILE_SIZE_BYTES) throw new Error(`Choose a GIF up to ${MAX_FILE_SIZE_MB} MB.`);
      const { checkGifBounds, readGifInfo } = await import('@/lib/clip-gif');
      const info = readGifInfo(new Uint8Array(await file.arrayBuffer()));
      checkGifBounds(info);
      setSource({ file, info });
    } catch (cause) {
      setSource({ file, error: errorMessage(cause, 'Could not read this GIF.') });
    }
  }

  const run = () => job.run(async (signal, report) => {
    if (!source || 'error' in source) return;
    const { runClipEdit } = await import('@/lib/clip-runner');
    const frames = await runClipEdit({ edit: { kind: 'gif-frames' }, sources: [source.file], signal, onProgress: report });
    const { info } = source;
    if (frames.length !== info.frames) job.setStatus(`FFmpeg returned ${frames.length} of ${info.frames} frames.`);
    setOutputs(frames.map((frame, index) => ({
      name: `${baseName(source.file.name)}-${frame.name.replace('_', '-')}`,
      blob: new Blob([frame.data], { type: 'image/png' }),
      detail: `Frame ${index + 1} of ${info.frames}, ${info.width}×${info.height}` +
        (info.delaysMs[index] !== undefined ? `, shown for ${info.delaysMs[index]} ms.` : '.'),
    })));
  });

  const ready = source && !('error' in source) ? source : null;
  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-4">
        <ImageDrop id={`${id}-gif`} multiple={false} accept="image/gif,.gif" label="Choose an animated GIF" hint={`Up to ${MAX_FILE_SIZE_MB} MB · Stays on this device`} compact onFiles={files => void choose(files)} />
        {source && (
          <section aria-label="Source" className="grid gap-3">
            <p className="text-sm break-all">{source.file.name} · {formatBytes(source.file.size)}</p>
            {'error' in source
              ? <Alert role="alert" variant="destructive"><AlertDescription>{source.error}</AlertDescription></Alert>
              : (
                <>
                  {url && (
                    <div className={`flex justify-center border ${checkerboard}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- local object URL */}
                      <img src={url} alt={`Source GIF: ${source.file.name}`} className="max-h-80 max-w-full object-contain" />
                    </div>
                  )}
                  <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                    <Stat label="Size" value={`${source.info.width}×${source.info.height}`} />
                    <Stat label="Frames" value={String(source.info.frames)} />
                    <Stat label="Length" value={`${(totalMs(source.info) / 1000).toFixed(2)} s`} />
                    <Stat label="Loop" value={source.info.loopCount === null ? 'Plays once' : source.info.loopCount === 0 ? 'Forever' : `${source.info.loopCount + 1} times`} />
                  </dl>
                </>
              )}
          </section>
        )}
      </div>
      <form className={`flex min-w-0 flex-col gap-4 self-start ${panel}`} onSubmit={event => { event.preventDefault(); void run(); }}>
        <p className="text-sm text-muted-foreground">Each frame is saved as a full PNG, with earlier frames composited underneath as the GIF shows them. Up to {CLIP_LIMITS.maxGifFrames} frames.</p>
        <RunButtons job={job} label="Extract frames" disabled={!ready || support.status !== 'ready'} />
        <section aria-label="Result" aria-live="polite" className="grid gap-3">
          <JobStatus job={job} support={support} />
          {job.status && !job.busy && <p className="text-xs text-destructive">{job.status}</p>}
          <ClipResults outputs={outputs} zipName={ready ? `${baseName(ready.file.name)}-frames.zip` : undefined} />
        </section>
      </form>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border px-2 py-1.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-mono">{value}</dd>
    </div>
  );
}

// ------------------------------------------------------------------ GIF maker

type Frame = { id: number; file: File; size?: { width: number; height: number }; error?: string };
let frameIds = 0;

function FramePreview({ frames, delay, width, height, fit, background }: {
  frames: Frame[];
  delay: number;
  width: number;
  height: number;
  fit: 'contain' | 'cover';
  background: string | null;
}) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (frames.length < 2) return;
    const timer = window.setInterval(() => setTick(value => value + 1), Math.max(CLIP_LIMITS.minFrameDelayMs, delay));
    return () => window.clearInterval(timer);
  }, [frames.length, delay]);
  const frame = frames[tick % Math.max(1, frames.length)];
  const url = useObjectUrl(frame?.file);
  if (!frame) return null;
  return (
    <figure className="grid gap-1.5">
      <div className={`mx-auto w-full max-w-md overflow-hidden border ${background ? '' : checkerboard}`} style={{ aspectRatio: `${width} / ${height}`, background: background ?? undefined }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- local object URL */}
        {url && <img src={url} alt={`Frame ${(tick % frames.length) + 1} of ${frames.length}`} className="size-full" style={{ objectFit: fit }} />}
      </div>
      <figcaption className="text-center text-xs text-muted-foreground">Live preview · frame {(tick % frames.length) + 1} of {frames.length}</figcaption>
    </figure>
  );
}

/** An animated GIF from ordered images at one size. */
export function GifMakerTool() {
  const id = useId();
  const [frames, setFrames] = useState<Frame[]>([]);
  const [width, setWidth] = useState(480);
  const [height, setHeight] = useState(360);
  const [fit, setFit] = useState<'contain' | 'cover'>('contain');
  const [transparent, setTransparent] = useState(false);
  const [background, setBackground] = useState('#ffffff');
  const [delay, setDelay] = useState(500);
  const [colors, setColors] = useState(256);
  const [loop, setLoop] = useState(true);
  const [outputs, setOutputs] = useState<ClipOutput[]>([]);
  const job = useJob();
  const ready = frames.filter(frame => frame.size);
  const support = useEncoderSupport(ready.length > 0);

  async function add(files: File[]) {
    const added = files.slice(0, CLIP_LIMITS.maxGifImages - frames.length).map(file => ({ id: ++frameIds, file }));
    setOutputs([]);
    setFrames(current => [...current, ...added]);
    for (const frame of added) {
      const update = await createImageBitmap(frame.file)
        .then(bitmap => { const size = { width: bitmap.width, height: bitmap.height }; bitmap.close(); return { size }; })
        .catch(() => ({ error: 'This browser cannot decode this image.' }));
      setFrames(current => current.map(other => other.id === frame.id ? { ...other, ...update } : other));
      if (frame === added[0] && 'size' in update && !frames.length) {
        const scale = Math.min(1, CLIP_LIMITS.animatedMaxWidth / update.size.width, 720 / update.size.height);
        setWidth(Math.max(16, Math.round(update.size.width * scale)));
        setHeight(Math.max(16, Math.round(update.size.height * scale)));
      }
    }
  }

  function move(index: number, by: number) {
    setOutputs([]);
    setFrames(current => {
      const next = [...current];
      const [frame] = next.splice(index, 1);
      next.splice(index + by, 0, frame);
      return next;
    });
  }

  const run = () => job.run(async (signal, report) => {
    const [{ renderGifFrames, readGifInfo }, { runClipEdit }] = await Promise.all([import('@/lib/clip-gif'), import('@/lib/clip-runner')]);
    job.setStatus('Drawing frames…');
    const pngs = await renderGifFrames(ready.map(frame => frame.file), { width, height, fit, background: transparent ? null : background }, signal,
      done => report({ id: '', progress: (done / ready.length) * 40, phase: 'reading' }));
    job.setStatus('Encoding GIF…');
    const [output] = await runClipEdit({
      edit: { kind: 'gif-maker', frameCount: pngs.length, frameDelayMs: delay, colors, loop },
      sources: pngs,
      signal,
      onProgress: progress => report({ ...progress, progress: 40 + progress.progress * 0.6 }),
    });
    const info = readGifInfo(new Uint8Array(output.data));
    setOutputs([{
      name: `${ready.length ? baseName(ready[0].file.name) : 'frames'}-animation.gif`,
      blob: new Blob([output.data], { type: 'image/gif' }),
      detail: `Checked output: GIF ${info.width}×${info.height}, ${info.frames} frames at ${info.delaysMs[0]} ms, ${loop ? 'loops forever' : 'plays once'}.`,
    }]);
  });

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-4">
        <ImageDrop id={`${id}-images`} label="Add images" hint={`Up to ${CLIP_LIMITS.maxGifImages} images · in the order you add them`} compact onFiles={files => void add(files)} />
        {frames.length > 0 && (
          <ol className="max-h-80 divide-y overflow-y-auto border" aria-label="Frames in order">
            {frames.map((frame, index) => (
              <li key={frame.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                <span className="w-6 shrink-0 font-mono text-xs text-muted-foreground">{index + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{frame.file.name}</span>
                  <span className={frame.error ? 'block text-xs text-destructive' : 'block font-mono text-xs text-muted-foreground'}>
                    {frame.error ?? (frame.size ? `${frame.size.width}×${frame.size.height}` : 'Reading…')}
                  </span>
                </span>
                <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move ${frame.file.name} up`} disabled={job.busy || index === 0} onClick={() => move(index, -1)}><ArrowUp /></Button>
                <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move ${frame.file.name} down`} disabled={job.busy || index === frames.length - 1} onClick={() => move(index, 1)}><ArrowDown /></Button>
                <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove ${frame.file.name}`} disabled={job.busy}
                  onClick={() => { setOutputs([]); setFrames(current => current.filter(other => other.id !== frame.id)); }}><Trash2 /></Button>
              </li>
            ))}
          </ol>
        )}
        <FramePreview frames={ready} delay={delay} width={width} height={height} fit={fit} background={transparent ? null : background} />
      </div>
      <form className={`flex min-w-0 flex-col gap-4 self-start ${panel}`} onSubmit={event => { event.preventDefault(); void run(); }}>
        <fieldset disabled={job.busy} className="grid gap-4">
          <div className="grid grid-cols-2 gap-3">
            <NumberField label="Width" suffix="px" value={width} min={16} max={CLIP_LIMITS.animatedMaxWidth} onValue={setWidth} />
            <NumberField label="Height" suffix="px" value={height} min={16} max={CLIP_LIMITS.animatedMaxWidth} onValue={setHeight} />
          </div>
          <Choice label="Fit" value={fit} onValue={setFit}
            options={[{ value: 'contain', label: 'Fit whole image, add background' }, { value: 'cover', label: 'Fill the frame, crop edges' }]} />
          <SliderField label="Frame delay" value={delay} min={20} max={3000} step={10} format={value => `${value} ms`} onValue={setDelay} />
          <Choice label="Colors" value={String(colors)} onValue={value => setColors(Number(value))}
            options={[32, 64, 128, 256].map(value => ({ value: String(value), label: `${value} colors per frame` }))} />
          <CheckField label="Transparent background" checked={transparent} onChecked={setTransparent} />
          {!transparent && <ColorField label="Background" value={background} onValue={setBackground} />}
          <CheckField label="Loop forever" checked={loop} onChecked={setLoop} />
          <p className="text-xs text-muted-foreground">GIF stores delays in hundredths of a second. Most browsers show delays under 20 ms more slowly.</p>
        </fieldset>
        <RunButtons job={job} label="Make GIF" disabled={!ready.length || !(support.status === 'ready' && support.formats.gif)} />
        <section aria-label="Result" aria-live="polite" className="grid gap-3">
          <JobStatus job={job} support={support} />
          <ClipResults outputs={outputs} />
        </section>
      </form>
    </div>
  );
}
