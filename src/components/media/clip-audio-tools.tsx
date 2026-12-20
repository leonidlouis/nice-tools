'use client';

import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { Peaks, WaveformStyle } from '@/lib/clip-audio';
import { CLIP_LIMITS, type TimeRange } from '@/lib/clip-types';
import { MEDIA_AUDIO_FORMATS, MEDIA_OUTPUTS, type MediaAudioFormat } from '@/lib/media-formats';
import {
  baseName,
  CheckField,
  Choice,
  ClipResults,
  ColorField,
  describeMedia,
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
  type ClipOutput,
} from './clip-controls';
import { formatClock } from './media-details';
import { panel } from '@/components/workbench';

type PeakState = { status: 'idle' | 'loading' } | { status: 'ready'; peaks: Peaks } | { status: 'error'; error: string };

/** Peaks for the chosen file, read once per file. */
function usePeaks(file: File | null, enabled: boolean): PeakState {
  const [state, setState] = useState<PeakState>({ status: 'idle' });
  const [shownFile, setShownFile] = useState<File | null>(null);
  if (shownFile !== file) {
    setShownFile(file);
    setState({ status: file && enabled ? 'loading' : 'idle' });
  }
  useEffect(() => {
    if (!file || !enabled) return;
    const controller = new AbortController();
    import('@/lib/clip-audio')
      .then(({ readPeaks }) => readPeaks(file, { signal: controller.signal }))
      .then(peaks => { if (!controller.signal.aborted) setState({ status: 'ready', peaks }); })
      .catch(cause => { if (!controller.signal.aborted) setState({ status: 'error', error: errorMessage(cause, 'Could not decode the audio.') }); });
    return () => controller.abort();
  }, [file, enabled]);
  return state;
}

/** Draws peaks into a canvas at the given pixel size; CSS scales it to the column. */
function WaveformCanvas({ peaks, style, label, checker }: { peaks: Peaks; style: WaveformStyle; label: string; checker?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let active = true;
    void import('@/lib/clip-audio').then(({ drawWaveform }) => {
      const context = canvas.current?.getContext('2d');
      if (active && context) drawWaveform(context, peaks, style);
    });
    return () => { active = false; };
  }, [peaks, style]);
  return (
    <canvas
      ref={canvas}
      width={style.width}
      height={style.height}
      role="img"
      aria-label={label}
      className={`h-auto w-full border ${checker ? 'bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:16px_16px]' : ''}`}
    />
  );
}

function PeakStatus({ state }: { state: PeakState }) {
  if (state.status === 'loading') {
    return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Decoding the waveform…</p>;
  }
  if (state.status === 'error') return <Alert role="alert" variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>;
  return null;
}

const peakDb = (peaks: Peaks) => {
  let peak = 0;
  for (let i = 0; i < peaks.min.length; i++) peak = Math.max(peak, -peaks.min[i], peaks.max[i]);
  return peak > 0 ? 20 * Math.log10(peak) : -Infinity;
};

// ------------------------------------------------------------------ waveform image

/** A PNG waveform of any audio track. */
export function AudioWaveformTool() {
  const [range, setRange] = useState<TimeRange>({ start: 0, end: 0 });
  const [width, setWidth] = useState(1200);
  const [height, setHeight] = useState(240);
  const [color, setColor] = useState('#0d9488');
  const [transparent, setTransparent] = useState(true);
  const [background, setBackground] = useState('#ffffff');
  const [mode, setMode] = useState<'bars' | 'line'>('bars');
  const [outputs, setOutputs] = useState<ClipOutput[]>([]);
  const player = useRef<HTMLAudioElement | null>(null);
  const job = useJob();
  const source = useClipSource('audio', data => { setRange(fullRange(data.duration)); setOutputs([]); });
  const peaks = usePeaks(source.file, source.inspection.status === 'ready');
  const style: WaveformStyle = { width, height, color, background: transparent ? null : background, mode, range };

  const run = () => job.run(async () => {
    if (peaks.status !== 'ready') return;
    const { waveformImage } = await import('@/lib/clip-audio');
    const blob = await waveformImage(peaks.peaks, style);
    setOutputs([{
      name: `${baseName(source.file!.name)}-waveform.png`,
      blob,
      detail: `PNG ${width}×${height} of ${formatClock(range.start)}–${formatClock(range.end)}, ${peaks.peaks.channels === 1 ? 'mono' : `${peaks.peaks.channels} channels`} at ${peaks.peaks.sampleRate / 1000} kHz.`,
    }]);
  });

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-2">
      <SourcePanel kind="audio" source={source} disabled={job.busy} playerRef={player}>
        <PeakStatus state={peaks} />
      </SourcePanel>
      <form className={`flex min-w-0 flex-col gap-4 self-start ${panel}`} onSubmit={event => { event.preventDefault(); void run(); }}>
        {peaks.status === 'ready' && <WaveformCanvas peaks={peaks.peaks} style={style} label="Waveform preview" checker={transparent} />}
        <fieldset disabled={job.busy || peaks.status !== 'ready'} className="grid gap-4">
          <RangeField label="Show" range={range} duration={source.duration || 1} onRange={setRange} playerRef={player} />
          <div className="grid grid-cols-2 gap-3">
            <NumberField label="Width" suffix="px" value={width} min={100} max={4000} onValue={setWidth} />
            <NumberField label="Height" suffix="px" value={height} min={40} max={1000} onValue={setHeight} />
          </div>
          <ToggleGroup type="single" variant="outline" value={mode} onValueChange={value => value && setMode(value as typeof mode)} aria-label="Style">
            <ToggleGroupItem value="bars">Bars</ToggleGroupItem>
            <ToggleGroupItem value="line">Continuous</ToggleGroupItem>
          </ToggleGroup>
          <ColorField label="Wave color" value={color} onValue={setColor} />
          <CheckField label="Transparent background" checked={transparent} onChecked={setTransparent} />
          {!transparent && <ColorField label="Background" value={background} onValue={setBackground} />}
        </fieldset>
        <RunButtons job={job} label="Save waveform PNG" disabled={peaks.status !== 'ready'} />
        <section aria-label="Result" aria-live="polite" className="grid gap-3">
          <JobStatus job={job} />
          <ClipResults outputs={outputs} />
        </section>
      </form>
    </div>
  );
}

// ------------------------------------------------------------------ extract, trim, volume, fade, normalize

export type AudioEditTool = 'extract' | 'trim' | 'volume' | 'fade' | 'normalize';

const AUDIO_LABELS: Record<AudioEditTool, { action: string; suffix: string }> = {
  extract: { action: 'Extract audio', suffix: 'audio' },
  trim: { action: 'Trim audio', suffix: 'trimmed' },
  volume: { action: 'Change volume', suffix: 'volume' },
  fade: { action: 'Add fades', suffix: 'faded' },
  normalize: { action: 'Normalize loudness', suffix: 'normalized' },
};

const LOUDNESS_TARGETS = [
  { value: -14, label: 'Music streaming' },
  { value: -16, label: 'Podcasts' },
  { value: -23, label: 'Broadcast (EBU R128)' },
];

const AUDIO_HINTS: Record<MediaAudioFormat, string> = {
  wav: 'Uncompressed 16-bit PCM at the source sample rate.',
  mp3: 'MP3 at 192 kbps, 48 kHz.',
  m4a: 'AAC at 128 kbps, 48 kHz.',
  ogg: 'Ogg Vorbis at about 128 kbps, 48 kHz.',
};

/** Extract, trim, change the volume of, fade, or normalize the loudness of the first audio track. */
export function AudioEditTool({ tool }: { tool: AudioEditTool }) {
  const player = useRef<HTMLAudioElement | HTMLVideoElement | null>(null);
  const [format, setFormat] = useState<MediaAudioFormat>(tool === 'extract' ? 'm4a' : 'mp3');
  const [range, setRange] = useState<TimeRange>({ start: 0, end: 0 });
  const [gainDb, setGainDb] = useState(-6);
  const [fadeIn, setFadeIn] = useState(1);
  const [fadeOut, setFadeOut] = useState(1);
  const [normalizeLufs, setNormalizeLufs] = useState(-16);
  const [outputs, setOutputs] = useState<ClipOutput[]>([]);
  const job = useJob();
  const kind = tool === 'extract' ? 'video' : 'audio';
  const source = useClipSource(kind, data => {
    setRange(fullRange(data.duration));
    const audio = data.tracks.find(track => track.kind === 'audio');
    if (tool !== 'extract' && audio?.kind === 'audio' && audio.codec.startsWith('pcm')) setFormat('wav');
    const fade = Math.min(1, Math.floor((data.duration / 4) * 10) / 10);
    setFadeIn(fade);
    setFadeOut(fade);
    setOutputs([]);
  });
  const support = useEncoderSupport(!!source.audio);
  const peaks = usePeaks(source.file, tool !== 'extract' && source.inspection.status === 'ready');
  const hasAudio = !!source.audio;
  const maxFade = Math.min(CLIP_LIMITS.maxFadeSeconds, Math.floor(source.duration * 10) / 10);
  const fadesFit = fadeIn + fadeOut <= source.duration + 1e-6;
  const peak = peaks.status === 'ready' ? peakDb(peaks.peaks) : null;
  const supported = support.status === 'ready' && support.formats[format];

  const run = () => job.run(async (signal, report) => {
    const file = source.file!;
    const { runClipEdit } = await import('@/lib/clip-runner');
    const [output] = await runClipEdit({
      edit: {
        kind: 'audio', format,
        ...(tool === 'trim' && { range }),
        ...(tool === 'volume' && { gainDb }),
        ...(tool === 'fade' && { range: fullRange(source.duration), fadeIn, fadeOut }),
        ...(tool === 'normalize' && { normalizeLufs }),
      },
      sources: [file],
      signal,
      onProgress: report,
    });
    const name = `${baseName(file.name)}-${AUDIO_LABELS[tool].suffix}.${format}`;
    const blob = new Blob([output.data], { type: MEDIA_OUTPUTS[format].mimeType });
    setOutputs([{ name, blob, detail: await describeMedia(blob, name, 'audio') }]);
  });

  const style: WaveformStyle | null = source.duration
    ? { width: 1000, height: 120, color: '#0d9488', background: null, mode: 'bars', ...(tool === 'trim' && { selection: range }) }
    : null;
  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-2">
      <SourcePanel kind={kind} source={source} disabled={job.busy} playerRef={player}>
        {source.inspection.status === 'ready' && !hasAudio && (
          <Alert role="alert" variant="destructive"><AlertDescription>This file has no audio track.</AlertDescription></Alert>
        )}
        <PeakStatus state={peaks} />
        {peaks.status === 'ready' && style && <WaveformCanvas peaks={peaks.peaks} style={style} label="Waveform of the source audio" />}
      </SourcePanel>
      <form className={`flex min-w-0 flex-col gap-4 self-start ${panel}`} onSubmit={event => { event.preventDefault(); void run(); }}>
        <fieldset disabled={job.busy || !hasAudio} className="grid gap-4">
          {tool === 'trim' && <RangeField label="Keep" range={range} duration={source.duration || 1} onRange={setRange} playerRef={player} />}
          {tool === 'volume' && (
            <>
              <SliderField label="Volume change" value={gainDb} min={CLIP_LIMITS.minGainDb / 2} max={CLIP_LIMITS.maxGainDb} step={0.5}
                format={value => `${value > 0 ? '+' : ''}${value} dB`} onValue={setGainDb} />
              {peak !== null && Number.isFinite(peak) && (
                <p className={peak + gainDb > 0 ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
                  Loudest sample {peak.toFixed(1)} dBFS → {(peak + gainDb).toFixed(1)} dBFS
                  {peak + gainDb > 0 ? '. Peaks above 0 dBFS will clip and distort.' : '.'}
                </p>
              )}
            </>
          )}
          {tool === 'fade' && (
            <>
              <SliderField label="Fade in" value={fadeIn} min={0} max={Math.max(0.1, Math.min(10, maxFade))} step={0.1} format={value => `${value.toFixed(1)} s`} onValue={setFadeIn} />
              <SliderField label="Fade out" value={fadeOut} min={0} max={Math.max(0.1, Math.min(10, maxFade))} step={0.1} format={value => `${value.toFixed(1)} s`} onValue={setFadeOut} />
              {!fadesFit && <p className="text-xs text-destructive">The fades are longer than the audio.</p>}
            </>
          )}
          {tool === 'normalize' && (
            <>
              <SliderField label="Target loudness" value={normalizeLufs} min={-30} max={-12} step={1} format={value => `${value} LUFS`} onValue={setNormalizeLufs} />
              <ToggleGroup type="single" variant="outline" size="sm" className="flex-wrap" value={String(normalizeLufs)}
                onValueChange={value => value && setNormalizeLufs(Number(value))} aria-label="Common targets">
                {LOUDNESS_TARGETS.map(target => (
                  <ToggleGroupItem key={target.value} value={String(target.value)}>{target.label} {target.value}</ToggleGroupItem>
                ))}
              </ToggleGroup>
              <p className="text-xs text-muted-foreground">
                Measures the whole track&apos;s perceived loudness (EBU R128), then turns it up or down to the target with true peaks kept below -1.5 dBTP.
                Higher targets sound louder.
              </p>
            </>
          )}
          <Choice
            label="Output format"
            value={format}
            onValue={value => { setFormat(value); setOutputs([]); }}
            options={MEDIA_AUDIO_FORMATS.map(value => ({
              value, label: MEDIA_OUTPUTS[value].label, disabled: support.status === 'ready' && !support.formats[value],
            }))}
            hint={`${AUDIO_HINTS[format]} Mono stays mono and surround becomes stereo.`}
          />
        </fieldset>
        <RunButtons job={job} label={AUDIO_LABELS[tool].action} disabled={!hasAudio || !supported || (tool === 'fade' && (!fadesFit || fadeIn + fadeOut === 0)) || (tool === 'volume' && gainDb === 0)} />
        <section aria-label="Result" aria-live="polite" className="grid gap-3">
          <JobStatus job={job} support={support} />
          <ClipResults outputs={outputs} />
        </section>
      </form>
    </div>
  );
}
