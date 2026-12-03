import { FFmpeg } from '@ffmpeg/ffmpeg';
import { planClipJob } from '../lib/clip-ffmpeg';
import { CLIP_LIMITS, type ClipFile, type ClipWorkerRequest } from '../lib/clip-types';
import { buildAudioFFmpegArgs, buildFFmpegArgs, supportsFFmpegFormat } from '../lib/ffmpeg-encoder';
import { MEDIA_OUTPUTS, type MediaEncoderSupport, type MediaOutputFormat } from '../lib/media-formats';
import { convertWithWebCodecs } from '../lib/webcodecs-encoder';
import type {
  ConversionPhase,
  VideoConversionRequest,
  VideoWorkerMessage,
  VideoWorkerResponse,
} from '../types/video-conversion';

const EXEC_TIMEOUT_MS = 30 * 60_000;
const ffmpeg = new FFmpeg();
let initialization: Promise<MediaEncoderSupport> | undefined;
let activeJob: string | undefined;

function send(message: VideoWorkerResponse) {
  self.postMessage(message);
}

function progress(id: string, value: number, phase: ConversionPhase, estimatedTimeRemaining?: number) {
  send({ type: 'progress', payload: { id, phase, progress: value, estimatedTimeRemaining } });
}

async function listFFmpegOptions(flag: '-encoders' | '-muxers', entry: RegExp) {
  const names = new Set<string>();
  const readLog = ({ message }: { message: string }) => {
    const match = entry.exec(message);
    if (match) names.add(match[1]);
  };
  ffmpeg.on('log', readLog);
  try {
    if (await ffmpeg.exec(['-hide_banner', flag], 10_000) !== 0 || !names.size) {
      throw new Error('Could not check the bundled FFmpeg encoders and formats.');
    }
    return names;
  } finally {
    ffmpeg.off('log', readLog);
  }
}

async function loadFFmpeg(multiThreaded: boolean): Promise<MediaEncoderSupport> {
  const origin = self.location.origin;
  const core = multiThreaded ? 'ffmpeg-core.mt' : 'ffmpeg-core';
  await ffmpeg.load({
    classWorkerURL: `${origin}/ffmpeg/worker.js`,
    coreURL: `${origin}/ffmpeg/${core}.js`,
    wasmURL: `${origin}/ffmpeg/${core}.wasm`,
    ...(multiThreaded && { workerURL: `${origin}/ffmpeg/ffmpeg-worker.mt.js` }),
  });

  const encoders = await listFFmpegOptions('-encoders', /^\s*[VAS][A-Z.]{5}\s+(\S+)/);
  const muxers = await listFFmpegOptions('-muxers', /^\s*E\s+(\S+)/);
  const supports = (format: MediaOutputFormat) => supportsFFmpegFormat(format, encoders, muxers);
  return {
    mp4: supports('mp4'),
    webm: supports('webm'),
    gif: supports('gif'),
    gifv: supports('gifv'),
    webp: supports('webp'),
    wav: supports('wav'),
    mp3: supports('mp3'),
    m4a: supports('m4a'),
    ogg: supports('ogg'),
  };
}

async function convertWithFFmpeg(request: VideoConversionRequest, format: MediaOutputFormat) {
  const { id, videoData } = request;
  const input = 'input.tmp';
  const output = `output.${format}`;
  const args = request.kind === 'video'
    ? buildFFmpegArgs(input, output, request.settings)
    : buildAudioFFmpegArgs(input, output, request.format);

  const logs: string[] = [];
  const collectLog = ({ message }: { message: string }) => {
    logs.push(message);
    if (logs.length > 12) logs.shift();
  };
  const started = Date.now();
  let lastProgress = 0;
  const reportProgress = ({ progress: ratio }: { progress: number }) => {
    const value = Math.round(Math.min(ratio, 1) * 90);
    if (!Number.isFinite(value) || value <= lastProgress) return;
    lastProgress = value;
    const remaining = Math.round((Date.now() - started) / 1000 * (90 / value - 1));
    progress(id, value, 'converting', remaining);
  };

  ffmpeg.on('log', collectLog);
  ffmpeg.on('progress', reportProgress);
  try {
    progress(id, 5, 'reading');
    await ffmpeg.writeFile(input, new Uint8Array(videoData));
    progress(id, 5, 'converting');
    if (await ffmpeg.exec(args, EXEC_TIMEOUT_MS) !== 0) {
      throw new Error(`FFmpeg could not decode this source or encode ${MEDIA_OUTPUTS[format].label}.\n${logs.join('\n')}`);
    }
    progress(id, 95, 'writing');
    const data = await ffmpeg.readFile(output);
    if (!(data instanceof Uint8Array) || !data.length) throw new Error('FFmpeg produced an empty file.');
    return new Uint8Array(data).buffer;
  } finally {
    ffmpeg.off('log', collectLog);
    ffmpeg.off('progress', reportProgress);
    await Promise.allSettled([ffmpeg.deleteFile(input), ffmpeg.deleteFile(output)]);
  }
}

async function encode(request: VideoConversionRequest, support: MediaEncoderSupport) {
  const format = request.kind === 'video' ? request.settings.outputFormat : request.format;
  if (!support[format]) throw new Error(`${MEDIA_OUTPUTS[format].label} export is unavailable in the bundled encoder.`);

  if (request.kind === 'video' && !request.settings.resize &&
      (format === 'webm' || format === 'gifv') && typeof VideoEncoder !== 'undefined') {
    try {
      progress(request.id, 5, 'reading');
      return await convertWithWebCodecs(request.videoData, request.settings, ratio => {
        progress(request.id, 5 + Math.round(ratio * 85), 'converting');
      });
    } catch {
      // FFmpeg can decode sources or encode output tracks unavailable through WebCodecs.
    }
  }
  return convertWithFFmpeg(request, format);
}

/** Runs one planned clip edit in the FFmpeg working directory and removes every file it wrote. */
async function runClip({ id, inputs, edit }: ClipWorkerRequest, support: MediaEncoderSupport): Promise<ClipFile[]> {
  const plan = planClipJob(edit);
  if (plan.requires && !support[plan.requires]) {
    throw new Error(`${MEDIA_OUTPUTS[plan.requires].label} export is unavailable in the bundled encoder.`);
  }
  if (inputs.length !== plan.inputs.length || inputs.some((input, index) => input.name !== plan.inputs[index])) {
    throw new Error('The clip inputs do not match the edit.');
  }

  const logs: string[] = [];
  const readLog = ({ message }: { message: string }) => {
    logs.push(message);
    if (logs.length > 12) logs.shift();
    const time = /time=(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(message);
    if (time && plan.duration) {
      const done = Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]);
      progress(id, 5 + Math.round(Math.min(done / plan.duration, 1) * 85), 'converting');
    }
  };
  const { output } = plan;
  const outputNames = async () => output.kind === 'file'
    ? [output.name]
    : (await ffmpeg.listDir('.'))
      .filter(node => !node.isDir && node.name.startsWith(output.prefix) && node.name.endsWith(output.extension))
      .map(node => node.name)
      .sort();
  ffmpeg.on('log', readLog);
  try {
    progress(id, 2, 'reading');
    for (const input of inputs) await ffmpeg.writeFile(input.name, new Uint8Array(input.data));
    progress(id, 5, 'converting');
    if (await ffmpeg.exec(plan.args, CLIP_LIMITS.jobTimeoutMs) !== 0) {
      throw new Error(`FFmpeg could not finish this edit.\n${logs.join('\n')}`);
    }
    progress(id, 92, 'writing');
    const files: ClipFile[] = [];
    for (const name of await outputNames()) {
      const data = await ffmpeg.readFile(name);
      if (!(data instanceof Uint8Array) || !data.length) throw new Error('FFmpeg produced an empty file.');
      files.push({ name, data: new Uint8Array(data).buffer });
    }
    if (!files.length) throw new Error('FFmpeg produced no output.');
    return files;
  } finally {
    ffmpeg.off('log', readLog);
    const written = [...inputs.map(input => input.name), ...await outputNames().catch(() => [])];
    await Promise.allSettled(written.map(name => ffmpeg.deleteFile(name)));
  }
}

self.onmessage = async (event: MessageEvent<VideoWorkerMessage>) => {
  const message = event.data;
  if (message.type === 'clip') {
    const { id } = message.payload;
    if (activeJob !== undefined || !initialization) {
      send({ type: 'clip-result', payload: { id, status: 'error', error: 'The media encoder is busy or unavailable.' } });
      return;
    }
    activeJob = id;
    try {
      const files = await runClip(message.payload, await initialization);
      progress(id, 100, 'complete');
      self.postMessage({
        type: 'clip-result',
        payload: { id, status: 'success', files },
      } satisfies VideoWorkerResponse, { transfer: files.map(file => file.data) });
    } catch (error) {
      send({ type: 'clip-result', payload: { id, status: 'error', error: error instanceof Error ? error.message : String(error) } });
    } finally {
      activeJob = undefined;
    }
    return;
  }
  if (message.type === 'init') {
    try {
      initialization ??= loadFFmpeg(message.payload.multiThreaded);
      send({ type: 'ready', payload: await initialization });
    } catch {
      ffmpeg.terminate();
      send({ type: 'init-error', payload: { message: 'Could not load the bundled FFmpeg encoder.' } });
    }
    return;
  }

  const request = message.payload;
  const { id } = request;
  if (activeJob !== undefined || !initialization) {
    send({ type: 'result', payload: { id, status: 'error', error: 'The media encoder is busy or unavailable.' } });
    return;
  }

  activeJob = id;
  try {
    const outputData = await encode(request, await initialization);
    progress(id, 100, 'complete');
    self.postMessage({
      type: 'result',
      payload: { id, status: 'success', outputData },
    } satisfies VideoWorkerResponse, { transfer: [outputData] });
  } catch (error) {
    send({
      type: 'result',
      payload: { id, status: 'error', error: error instanceof Error ? error.message : String(error) },
    });
  } finally {
    activeJob = undefined;
  }
};
