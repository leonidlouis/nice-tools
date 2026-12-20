'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { CLIP_LIMITS, IMAGE_FORMATS, type ClipVideoFormat, type Flip, type ImageFormat, type PixelRect, type QuarterTurn, type TimeRange } from '@/lib/clip-types';
import { MEDIA_OUTPUTS } from '@/lib/media-formats';
import {
  baseName,
  CheckField,
  Choice,
  ClipResults,
  ColorField,
  describeMedia,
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
  type ClipSource,
} from './clip-controls';
import { formatClock } from './media-details';
import { panel } from '@/components/workbench';

const IMAGE_FORMAT_OPTIONS = (Object.keys(IMAGE_FORMATS) as ImageFormat[]).map(value => ({ value, label: IMAGE_FORMATS[value].label }));

function DecodeWarning({ source }: { source: ClipSource }) {
  if (!source.video || source.video.browserDecodable) return null;
  return (
    <Alert role="alert" variant="destructive">
      <AlertDescription>
        This browser cannot decode the {source.video.codec} video in this file, so it cannot read frames from it.
        Try another browser, or convert the video to MP4 first.
      </AlertDescription>
    </Alert>
  );
}

const canReadFrames = (source: ClipSource) => !!source.file && !!source.video?.browserDecodable;

// ------------------------------------------------------------------ video frames

/** Save the frame shown at chosen times, or at a fixed interval, as images. */
export function VideoFramesTool() {
  const player = useRef<HTMLVideoElement | null>(null);
  const [mode, setMode] = useState<'times' | 'interval'>('times');
  const [times, setTimes] = useState<number[]>([]);
  const [range, setRange] = useState<TimeRange>({ start: 0, end: 0 });
  const [step, setStep] = useState(1);
  const [format, setFormat] = useState<ImageFormat>('png');
  const [quality, setQuality] = useState(90);
  const [width, setWidth] = useState(0);
  const [outputs, setOutputs] = useState<ClipOutput[]>([]);
  const job = useJob();
  const source = useClipSource('video', data => {
    setRange(fullRange(data.duration));
    setTimes([0]);
    setOutputs([]);
  });
  const count = mode === 'times' ? times.length : Math.floor((range.end - range.start) / step - 1e-9) + 1;
  const sourceWidth = source.video?.width ?? 0;

  function addPlayhead() {
    const time = Math.round((player.current?.currentTime ?? 0) * 1000) / 1000;
    setTimes(current => current.includes(time) ? current : [...current, time].sort((a, b) => a - b).slice(0, CLIP_LIMITS.maxFrames));
  }

  const run = () => job.run(async (signal, report) => {
    const file = source.file!;
    const { captureFrames, intervalTimes, openVideo } = await import('@/lib/clip-frames');
    const chosen = mode === 'times' ? times : intervalTimes(range, step);
    const video = await openVideo(file);
    try {
      const frames = await captureFrames(video, chosen, {
        format, quality: quality / 100, maxWidth: width || undefined, signal,
        onFrame: done => report({ id: '', progress: (done / chosen.length) * 100, phase: 'converting' }),
      });
      setOutputs(frames.map(frame => ({
        name: `${baseName(file.name)}-${frame.time.toFixed(3)}s.${IMAGE_FORMATS[format].extension}`,
        blob: frame.blob,
        detail: `Frame shown at ${formatClock(frame.time)} (source frame starts at ${frame.frameTime.toFixed(3)} s), ${frame.width}×${frame.height}.`,
      })));
    } finally {
      video.dispose();
    }
  });

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-2">
      <SourcePanel kind="video" source={source} disabled={job.busy} playerRef={player} />
      <form className={`flex min-w-0 flex-col gap-4 self-start ${panel}`} onSubmit={event => { event.preventDefault(); void run(); }}>
        <DecodeWarning source={source} />
        <fieldset disabled={job.busy || !source.duration} className="grid gap-4">
          <ToggleGroup type="single" variant="outline" value={mode} onValueChange={value => value && setMode(value as typeof mode)} aria-label="Which frames">
            <ToggleGroupItem value="times">Chosen times</ToggleGroupItem>
            <ToggleGroupItem value="interval">Every few seconds</ToggleGroupItem>
          </ToggleGroup>
          {mode === 'times' ? (
            <div className="grid gap-2">
              <Button type="button" variant="outline" className="justify-self-start" onClick={addPlayhead} disabled={times.length >= CLIP_LIMITS.maxFrames}>
                <Plus />Add frame at playhead
              </Button>
              <p className="text-xs text-muted-foreground">Pause the video on the frame you want, then add it.</p>
              <ul className="flex flex-wrap gap-2" aria-label="Chosen times">
                {times.map(time => (
                  <li key={time} className="flex items-center gap-1 border py-0.5 pr-0.5 pl-2 font-mono text-xs">
                    {formatClock(time)}
                    <Button type="button" size="icon-xs" variant="ghost" aria-label={`Remove ${formatClock(time)}`} onClick={() => setTimes(current => current.filter(other => other !== time))}>
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <>
              <RangeField range={range} duration={source.duration || 1} onRange={setRange} playerRef={player} />
              <NumberField label="Every" suffix="s" value={step} min={0.04} max={3600} step={0.1} onValue={setStep} />
            </>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Choice label="Format" value={format} options={IMAGE_FORMAT_OPTIONS} onValue={setFormat} />
            <Choice
              label="Width"
              value={String(width)}
              onValue={value => setWidth(Number(value))}
              options={[{ value: '0', label: sourceWidth ? `Original (${sourceWidth} px)` : 'Original' },
                ...[1280, 960, 640, 320].filter(size => size < sourceWidth).map(size => ({ value: String(size), label: `${size} px` }))]}
            />
          </div>
          {format !== 'png' && <SliderField label="Quality" value={quality} min={40} max={100} format={value => `${value}%`} onValue={setQuality} />}
        </fieldset>
        <p className={count > CLIP_LIMITS.maxFrames ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
          {count} frame{count === 1 ? '' : 's'} · up to {CLIP_LIMITS.maxFrames}
        </p>
        <RunButtons job={job} label="Save frames" disabled={!canReadFrames(source) || count < 1 || count > CLIP_LIMITS.maxFrames} />
        <section aria-label="Result" aria-live="polite" className="grid gap-3">
          <JobStatus job={job} />
          <ClipResults outputs={outputs} zipName={source.file ? `${baseName(source.file.name)}-frames.zip` : undefined} />
        </section>
      </form>
    </div>
  );
}

// ------------------------------------------------------------------ thumbnails

/** A grid of evenly spaced thumbnails in one image. */
export function VideoThumbnailsTool() {
  const [range, setRange] = useState<TimeRange>({ start: 0, end: 0 });
  const [columns, setColumns] = useState(4);
  const [rows, setRows] = useState(4);
  const [thumbWidth, setThumbWidth] = useState(240);
  const [gap, setGap] = useState(4);
  const [background, setBackground] = useState('#000000');
  const [labels, setLabels] = useState(true);
  const [format, setFormat] = useState<ImageFormat>('jpeg');
  const [outputs, setOutputs] = useState<ClipOutput[]>([]);
  const player = useRef<HTMLVideoElement | null>(null);
  const job = useJob();
  const source = useClipSource('video', data => { setRange(fullRange(data.duration)); setOutputs([]); });
  const count = columns * rows;

  const run = () => job.run(async (signal, report) => {
    const file = source.file!;
    const { contactSheet, openVideo } = await import('@/lib/clip-frames');
    const video = await openVideo(file);
    try {
      const sheet = await contactSheet(video, { columns, rows, thumbWidth, gap, background, labels, format, range }, signal,
        done => report({ id: '', progress: (done / count) * 100, phase: 'converting' }));
      setOutputs([{
        name: `${baseName(file.name)}-thumbnails.${IMAGE_FORMATS[format].extension}`,
        blob: sheet.blob,
        detail: `${count} frames from ${formatClock(range.start)} to ${formatClock(range.end)}, ${sheet.width}×${sheet.height} px.`,
      }]);
    } finally {
      video.dispose();
    }
  });

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-2">
      <SourcePanel kind="video" source={source} disabled={job.busy} playerRef={player} />
      <form className={`flex min-w-0 flex-col gap-4 self-start ${panel}`} onSubmit={event => { event.preventDefault(); void run(); }}>
        <DecodeWarning source={source} />
        <fieldset disabled={job.busy || !source.duration} className="grid gap-4">
          <RangeField label="Take thumbnails from" range={range} duration={source.duration || 1} onRange={setRange} playerRef={player} />
          <div className="grid grid-cols-3 gap-3">
            <NumberField label="Columns" value={columns} min={1} max={10} onValue={setColumns} />
            <NumberField label="Rows" value={rows} min={1} max={10} onValue={setRows} />
            <NumberField label="Gap" suffix="px" value={gap} min={0} max={64} onValue={setGap} />
          </div>
          <SliderField label="Thumbnail width" value={thumbWidth} min={80} max={640} step={20} format={value => `${value} px`} onValue={setThumbWidth} />
          <div className="grid grid-cols-2 items-end gap-3">
            <Choice label="Format" value={format} options={IMAGE_FORMAT_OPTIONS} onValue={setFormat} />
            <ColorField label="Background" value={background} onValue={setBackground} />
          </div>
          <CheckField label="Show timestamps" checked={labels} onChecked={setLabels} />
        </fieldset>
        <RunButtons job={job} label="Make thumbnail sheet" disabled={!canReadFrames(source) || count > CLIP_LIMITS.maxThumbnails} />
        <section aria-label="Result" aria-live="polite" className="grid gap-3">
          <JobStatus job={job} />
          <ClipResults outputs={outputs} />
        </section>
      </form>
    </div>
  );
}

// ------------------------------------------------------------------ trim, crop, rotate, mute, speed

export type VideoEditTool = 'trim' | 'crop' | 'rotate' | 'mute' | 'speed';

const EDIT_LABELS: Record<VideoEditTool, { action: string; suffix: string }> = {
  trim: { action: 'Trim video', suffix: 'trimmed' },
  crop: { action: 'Crop video', suffix: 'cropped' },
  rotate: { action: 'Rotate video', suffix: 'rotated' },
  mute: { action: 'Remove audio', suffix: 'muted' },
  speed: { action: 'Change speed', suffix: 'speed' },
};

const SPEED_PRESETS = [0.25, 0.5, 0.75, 1.25, 1.5, 2, 3, 4];
const formatSpeed = (value: number) => `${Number(value.toFixed(2))}×`;

const COPY_CODECS: Record<ClipVideoFormat, string[]> = { mp4: ['avc', 'hevc', 'av1'], webm: ['vp8', 'vp9', 'av1'] };
const ASPECTS = { free: 'Free', '1:1': 'Square 1:1', '16:9': 'Wide 16:9', '9:16': 'Vertical 9:16', '4:5': 'Portrait 4:5', '4:3': 'Classic 4:3' } as const;
type Aspect = keyof typeof ASPECTS;

const even = (value: number) => Math.max(2, Math.floor(value / 2) * 2);

function centeredRect(width: number, height: number, aspect: Aspect): PixelRect {
  if (aspect === 'free') return { x: 0, y: 0, width: even(width), height: even(height) };
  const [w, h] = aspect.split(':').map(Number);
  const cropWidth = even(Math.min(width, (height * w) / h));
  const cropHeight = even(Math.min(height, (cropWidth * h) / w));
  return { x: Math.floor((width - cropWidth) / 2), y: Math.floor((height - cropHeight) / 2), width: cropWidth, height: cropHeight };
}

function clampRect(rect: PixelRect, width: number, height: number): PixelRect {
  const cropWidth = even(Math.min(rect.width, width));
  const cropHeight = even(Math.min(rect.height, height));
  return {
    width: cropWidth,
    height: cropHeight,
    x: Math.max(0, Math.min(Math.round(rect.x), width - cropWidth)),
    y: Math.max(0, Math.min(Math.round(rect.y), height - cropHeight)),
  };
}

/** Darkens everything outside the crop, drawn in source pixels over the player. */
function CropOverlay({ rect, width, height }: { rect: PixelRect; width: number; height: number }) {
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet" className="pointer-events-none absolute inset-0 size-full" aria-hidden>
      <path fillRule="evenodd" fill="rgb(0 0 0 / 0.55)" d={`M0 0H${width}V${height}H0Z M${rect.x} ${rect.y}h${rect.width}v${rect.height}h${-rect.width}Z`} />
      <rect x={rect.x} y={rect.y} width={rect.width} height={rect.height} fill="none" stroke="white" strokeWidth={Math.max(1, width / 320)} strokeDasharray={`${width / 80} ${width / 160}`} />
    </svg>
  );
}

/** A muted copy of the player that follows its time, with the chosen rotation and flip applied. */
function TransformPreview({ playerRef, src, rotate, flip, aspect }: {
  playerRef: RefObject<HTMLVideoElement | null>;
  src: string;
  rotate: QuarterTurn;
  flip: Flip;
  /** Source width divided by height. */
  aspect: number;
}) {
  const preview = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = playerRef.current;
    if (!video) return;
    const follow = () => {
      if (preview.current && Math.abs(preview.current.currentTime - video.currentTime) > 0.01) preview.current.currentTime = video.currentTime;
    };
    const events = ['seeked', 'timeupdate', 'pause'] as const;
    for (const event of events) video.addEventListener(event, follow);
    return () => { for (const event of events) video.removeEventListener(event, follow); };
  }, [playerRef]);
  // A quarter turn swaps width and height, so shrink it to stay inside the same box.
  const fit = rotate === 90 || rotate === 270 ? Math.min(aspect, 1 / aspect) : 1;
  const flipX = flip === 'horizontal' ? -1 : 1;
  const flipY = flip === 'vertical' ? -1 : 1;
  return (
    <figure className="grid gap-1.5">
      <div className="flex justify-center overflow-hidden bg-black">
        <video
          ref={preview}
          src={src}
          muted
          playsInline
          preload="auto"
          aria-hidden
          tabIndex={-1}
          className="max-h-80 w-full transition-transform"
          style={{ transform: `scale(${flipX * fit}, ${flipY * fit}) rotate(${rotate}deg)` }}
        />
      </div>
      <figcaption className="text-xs text-muted-foreground">Preview at the player&apos;s current time</figcaption>
    </figure>
  );
}

/** Trim, crop, rotate and flip, change the speed of, or remove the audio of one video. */
export function VideoEditTool({ tool }: { tool: VideoEditTool }) {
  const player = useRef<HTMLVideoElement | null>(null);
  const [format, setFormat] = useState<ClipVideoFormat>('mp4');
  const [keepAudio, setKeepAudio] = useState(tool !== 'mute');
  const [range, setRange] = useState<TimeRange>({ start: 0, end: 0 });
  const [aspect, setAspect] = useState<Aspect>('free');
  const [crop, setCrop] = useState<PixelRect>({ x: 0, y: 0, width: 2, height: 2 });
  const [rotate, setRotate] = useState<QuarterTurn>(90);
  const [flip, setFlip] = useState<Flip>('none');
  const [speed, setSpeed] = useState(2);
  const [outputs, setOutputs] = useState<ClipOutput[]>([]);
  const job = useJob();
  const source = useClipSource('video', data => {
    setRange(fullRange(data.duration));
    const video = data.tracks.find(track => track.kind === 'video');
    if (video?.kind === 'video') {
      setCrop(centeredRect(video.width, video.height, aspect));
      if (tool === 'mute') setFormat(COPY_CODECS.webm.includes(video.codec) && !COPY_CODECS.mp4.includes(video.codec) ? 'webm' : 'mp4');
    }
    setOutputs([]);
  });
  const support = useEncoderSupport(source.inspection.status === 'ready');
  const width = source.video?.width ?? 0;
  const height = source.video?.height ?? 0;
  const copyVideo = tool === 'mute' && !!source.video && COPY_CODECS[format].includes(source.video.codec);
  const audioMode = tool === 'mute' || !keepAudio ? 'remove' : 'keep';
  const needs = audioMode === 'remove' && format === 'webm' ? 'gifv' : format;
  const supported = copyVideo || (support.status === 'ready' && support.formats[needs]);

  const run = () => job.run(async (signal, report) => {
    const file = source.file!;
    const { runClipEdit } = await import('@/lib/clip-runner');
    const [output] = await runClipEdit({
      edit: {
        kind: 'video', format, audio: audioMode,
        ...(tool === 'trim' && { range }),
        ...(tool === 'crop' && { crop: clampRect(crop, width, height) }),
        ...(tool === 'rotate' && { rotate, flip }),
        ...(tool === 'speed' && { speed }),
        ...(copyVideo && { copyVideo: true }),
      },
      sources: [file],
      signal,
      onProgress: report,
    });
    const name = `${baseName(file.name)}-${EDIT_LABELS[tool].suffix}.${format}`;
    const blob = new Blob([output.data], { type: MEDIA_OUTPUTS[format].mimeType });
    setOutputs([{ name, blob, detail: await describeMedia(blob, name, 'video') }]);
  });

  const overlay = tool === 'crop' && width ? <CropOverlay rect={clampRect(crop, width, height)} width={width} height={height} /> : null;
  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-2">
      <SourcePanel kind="video" source={source} disabled={job.busy} playerRef={player} overlay={overlay}>
        {tool === 'rotate' && source.inspection.status === 'ready' && source.url && (
          <TransformPreview playerRef={player} src={source.url} rotate={rotate} flip={flip} aspect={width / height} />
        )}
      </SourcePanel>
      <form className={`flex min-w-0 flex-col gap-4 self-start ${panel}`} onSubmit={event => { event.preventDefault(); void run(); }}>
        <fieldset disabled={job.busy || !source.duration} className="grid gap-4">
          {tool === 'trim' && <RangeField label="Keep" range={range} duration={source.duration || 1} onRange={setRange} playerRef={player} />}
          {tool === 'crop' && (
            <>
              <Choice label="Aspect ratio" value={aspect} options={(Object.keys(ASPECTS) as Aspect[]).map(value => ({ value, label: ASPECTS[value] }))}
                onValue={value => { setAspect(value); if (width) setCrop(centeredRect(width, height, value)); }} />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <NumberField label="Left" suffix="px" value={crop.x} min={0} max={width} onValue={x => setCrop(clampRect({ ...crop, x }, width, height))} />
                <NumberField label="Top" suffix="px" value={crop.y} min={0} max={height} onValue={y => setCrop(clampRect({ ...crop, y }, width, height))} />
                <NumberField label="Width" suffix="px" value={crop.width} min={2} max={width || 2} step={2}
                  onValue={cropWidth => { setAspect('free'); setCrop(clampRect({ ...crop, width: cropWidth }, width, height)); }} />
                <NumberField label="Height" suffix="px" value={crop.height} min={2} max={height || 2} step={2}
                  onValue={cropHeight => { setAspect('free'); setCrop(clampRect({ ...crop, height: cropHeight }, width, height)); }} />
              </div>
              <p className="text-xs text-muted-foreground">Pixels of the picture as shown. Width and height are rounded to even numbers for the encoder.</p>
            </>
          )}
          {tool === 'rotate' && (
            <>
              <div className="grid gap-1.5">
                <span className="text-sm font-medium">Rotate clockwise</span>
                <ToggleGroup type="single" variant="outline" value={String(rotate)} onValueChange={value => value && setRotate(Number(value) as QuarterTurn)} aria-label="Rotate clockwise">
                  {[0, 90, 180, 270].map(turn => <ToggleGroupItem key={turn} value={String(turn)}>{turn}°</ToggleGroupItem>)}
                </ToggleGroup>
              </div>
              <Choice label="Flip after rotating" value={flip} onValue={setFlip}
                options={[{ value: 'none', label: 'No flip' }, { value: 'horizontal', label: 'Mirror left to right' }, { value: 'vertical', label: 'Upside down' }]} />
            </>
          )}
          {tool === 'speed' && (
            <>
              <SliderField label="Speed" value={speed} min={0.25} max={4} step={0.05} format={formatSpeed} onValue={setSpeed} />
              <ToggleGroup type="single" variant="outline" size="sm" className="flex-wrap" value={SPEED_PRESETS.includes(speed) ? String(speed) : ''}
                onValueChange={value => value && setSpeed(Number(value))} aria-label="Speed presets">
                {SPEED_PRESETS.map(preset => <ToggleGroupItem key={preset} value={String(preset)}>{formatSpeed(preset)}</ToggleGroupItem>)}
              </ToggleGroup>
              {!!source.duration && (
                <p className="text-xs text-muted-foreground">
                  {formatClock(source.duration)} → about {formatClock(source.duration / speed)}
                  {speed < 1 ? ' (slower).' : speed > 1 ? ' (faster).' : ', unchanged.'}
                  {keepAudio && source.audio ? ' The audio keeps its pitch.' : ''}
                </p>
              )}
            </>
          )}
          <Choice
            label="Output format"
            value={format}
            onValue={value => { setFormat(value); setOutputs([]); }}
            options={(['mp4', 'webm'] as const).map(value => ({ value, label: MEDIA_OUTPUTS[value].label }))}
            hint={copyVideo
              ? 'The video stream is copied without re-encoding, so the picture is unchanged.'
              : format === 'mp4' ? 'H.264 video with AAC audio.' : 'VP8 video with Vorbis audio.'}
          />
          {tool !== 'mute' && <CheckField label="Keep audio" checked={keepAudio} onChecked={setKeepAudio} />}
        </fieldset>
        {!supported && support.status === 'ready' && (
          <p className="text-xs text-destructive">{MEDIA_OUTPUTS[format].label} export is unavailable in the bundled encoder.</p>
        )}
        <RunButtons job={job} label={EDIT_LABELS[tool].action} disabled={!source.duration || !supported || (tool === 'speed' && speed === 1)} />
        <section aria-label="Result" aria-live="polite" className="grid gap-3">
          <JobStatus job={job} support={copyVideo ? undefined : support} />
          <ClipResults outputs={outputs} />
        </section>
      </form>
    </div>
  );
}

// ------------------------------------------------------------------ video to GIF

const GIF_FPS = [5, 8, 10, 12, 15, 20, 24, 30];
const GIF_WIDTHS = [240, 320, 480, 640, 800, 960, 1280];

/** A looping GIF from a short range of a video. */
export function VideoGifTool() {
  const player = useRef<HTMLVideoElement | null>(null);
  const [range, setRange] = useState<TimeRange>({ start: 0, end: 0 });
  const [fps, setFps] = useState(12);
  const [maxWidth, setMaxWidth] = useState(480);
  const [colors, setColors] = useState(256);
  const [loop, setLoop] = useState(true);
  const [outputs, setOutputs] = useState<ClipOutput[]>([]);
  const job = useJob();
  const source = useClipSource('video', data => { setRange(fullRange(data.duration, 5)); setOutputs([]); });
  const support = useEncoderSupport(source.inspection.status === 'ready');
  const sourceWidth = source.video?.width ?? 0;
  const widths = GIF_WIDTHS.filter(width => !sourceWidth || width <= sourceWidth);
  const length = range.end - range.start;

  const run = () => job.run(async (signal, report) => {
    const file = source.file!;
    const [{ runClipEdit }, { readGifInfo }] = await Promise.all([import('@/lib/clip-runner'), import('@/lib/clip-gif')]);
    const width = Math.min(maxWidth, sourceWidth || maxWidth);
    const [output] = await runClipEdit({
      edit: { kind: 'gif', range, fps, maxWidth: width, colors, loop }, sources: [file], signal, onProgress: report,
    });
    const info = readGifInfo(new Uint8Array(output.data));
    setOutputs([{
      name: `${baseName(file.name)}.gif`,
      blob: new Blob([output.data], { type: 'image/gif' }),
      detail: `Checked output: GIF ${info.width}×${info.height}, ${info.frames} frames, ${loop ? 'loops forever' : 'plays once'}.`,
    }]);
  });

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-2">
      <SourcePanel kind="video" source={source} disabled={job.busy} playerRef={player} />
      <form className={`flex min-w-0 flex-col gap-4 self-start ${panel}`} onSubmit={event => { event.preventDefault(); void run(); }}>
        <fieldset disabled={job.busy || !source.duration} className="grid gap-4">
          <RangeField range={range} duration={source.duration || 1} maxLength={CLIP_LIMITS.animatedSeconds} onRange={setRange} playerRef={player} />
          <div className="grid grid-cols-2 gap-3">
            <Choice label="Frame rate" value={String(fps)} onValue={value => setFps(Number(value))} options={GIF_FPS.map(value => ({ value: String(value), label: `${value} fps` }))} />
            <Choice label="Width" value={String(Math.min(maxWidth, widths.at(-1) ?? maxWidth))} onValue={value => setMaxWidth(Number(value))}
              options={(widths.length ? widths : [sourceWidth]).map(value => ({ value: String(value), label: `${value} px` }))} />
          </div>
          <Choice label="Colors" value={String(colors)} onValue={value => setColors(Number(value))}
            options={[32, 64, 128, 256].map(value => ({ value: String(value), label: `${value} colors per frame` }))} />
          <CheckField label="Loop forever" checked={loop} onChecked={setLoop} />
          <p className="text-xs text-muted-foreground">About {Math.max(1, Math.round(length * fps))} frames. GIFs have no audio and grow quickly with size and length.</p>
        </fieldset>
        <RunButtons job={job} label="Make GIF" disabled={!source.duration || length > CLIP_LIMITS.animatedSeconds + 1e-6 || !(support.status === 'ready' && support.formats.gif)} />
        <section aria-label="Result" aria-live="polite" className="grid gap-3">
          <JobStatus job={job} support={support} />
          <ClipResults outputs={outputs} />
        </section>
      </form>
    </div>
  );
}
