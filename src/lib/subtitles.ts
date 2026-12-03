import { decodeHTML, escapeText } from 'entities';

export type SubtitleFormat = 'srt' | 'vtt';
export type SubtitleCue = { startMs: number; endMs: number; text: string; identifier?: string; settings?: string };
export type SubtitleDocument = { format: SubtitleFormat; cues: SubtitleCue[]; header?: string; blocks?: string[] };

export const SUBTITLE_MAX_BYTES = 2_000_000;
const MAX_CUES = 10_000;
const validTime = (ms: number) => Number.isSafeInteger(ms) && ms >= 0;
const newlines = (text: string) => text.replace(/\r\n?/g, '\n');
const blankLine = /\n[ \t]*\n/;
const stamp = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/;

export function parseSubtitleTime(value: string): number {
  const input = value.trim();
  const match = stamp.exec(input);
  const ms = match
    ? ((Number(match[1] ?? 0) * 60 + Number(match[2])) * 60 + Number(match[3])) * 1000 + Number(match[4])
    : /^\d+(?:\.\d{1,3})?$/.test(input) ? Math.round(Number(input) * 1000) : NaN;
  if (!validTime(ms)) throw new Error('Enter seconds or a time like 00:00:01.250.');
  return ms;
}

export function formatSubtitleTime(ms: number, format: SubtitleFormat = 'vtt'): string {
  if (!validTime(ms)) throw new Error('Subtitle time must be a non-negative whole number of milliseconds.');
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor(ms / 60_000) % 60;
  const seconds = Math.floor(ms / 1000) % 60;
  const time = [hours, minutes, seconds].map(value => String(value).padStart(2, '0')).join(':');
  return time + (format === 'srt' ? ',' : '.') + String(ms % 1000).padStart(3, '0');
}

export function validateSubtitleCue(cue: SubtitleCue): void {
  if (!validTime(cue.startMs) || !validTime(cue.endMs)) throw new Error('Cue times must be non-negative whole milliseconds.');
  if (cue.endMs <= cue.startMs) throw new Error('The end time must be after the start time.');
  if (!cue.text.trim()) throw new Error('Enter text for this cue.');
  if (blankLine.test(newlines(cue.text.trim()))) throw new Error('Use single line breaks between caption lines.');
}

const vttHeader = /^WEBVTT(?:[ \t]+[^\n]*)?(?:\n|$)/;
const supplementary = /^(?:NOTE(?:[ \t]|\n|$)|(?:STYLE|REGION)[ \t]*(?:\n|$))/;
const vttStamp = /^(?:\d{2,}:)?[0-5]\d:[0-5]\d\.\d{3}$/;
const srtStamp = /^\d{2,}:[0-5]\d:[0-5]\d[,.]\d{3}$/;

export function parseSubtitles(source: string): SubtitleDocument {
  if (source.length > SUBTITLE_MAX_BYTES || new TextEncoder().encode(source).length > SUBTITLE_MAX_BYTES) {
    throw new Error('Choose a subtitle file of 2 MB or less.');
  }
  const text = newlines(source.replace(/^\uFEFF/, '')).trim();
  if (!text) throw new Error('Choose a subtitle file or paste SRT or WebVTT text.');
  const format: SubtitleFormat = vttHeader.test(text) ? 'vtt' : 'srt';
  const sections = text.split(/\n[ \t]*\n(?:[ \t]*\n)*/);
  const header = format === 'vtt' ? sections.shift() : undefined;
  if (header?.includes('-->')) throw new Error('Put a blank line between the WebVTT header and the first cue.');

  const blocks: string[] = [];
  const cues: SubtitleCue[] = [];
  const identifiers = new Set<string>();
  for (const section of sections) {
    if (format === 'vtt' && supplementary.test(section)) {
      blocks.push(section);
      continue;
    }
    if (cues.length >= MAX_CUES) throw new Error(`Choose a file with up to ${MAX_CUES.toLocaleString('en-US')} cues.`);
    const lines = section.split('\n');
    const timingIndex = lines[0].includes('-->') ? 0 : 1;
    const id = timingIndex === 1 ? lines[0].trim() : '';
    const timing = /^(\S+)[ \t]+-->[ \t]+(\S+)(?:[ \t]+(.+?))?[ \t]*$/.exec(lines[timingIndex]?.trim() ?? '');
    const timePattern = format === 'vtt' ? vttStamp : srtStamp;
    const number = cues.length + 1;
    if (!timing || !timePattern.test(timing[1]) || !timePattern.test(timing[2]) || (format === 'srt' && id && !/^\d+$/.test(id))) {
      throw new Error(`Cue ${number} has an invalid timing line. Use two timestamps separated by “-->”.`);
    }
    const cue: SubtitleCue = {
      startMs: parseSubtitleTime(timing[1]),
      endMs: parseSubtitleTime(timing[2]),
      text: lines.slice(timingIndex + 1).join('\n').trim(),
      ...(format === 'vtt' && id ? { identifier: id } : {}),
      ...(timing[3] ? { settings: timing[3] } : {}),
    };
    if (cue.identifier) {
      if (identifiers.has(cue.identifier)) throw new Error(`Cue ${number} repeats the identifier “${cue.identifier}”.`);
      identifiers.add(cue.identifier);
    }
    try {
      validateSubtitleCue(cue);
    } catch (cause) {
      throw new Error(`Cue ${number}: ${cause instanceof Error ? cause.message : String(cause)}`);
    }
    cues.push(cue);
  }
  return format === 'vtt' ? { format, cues, header, blocks } : { format, cues };
}

const inlineStamp = /<((?:\d{2,}:)?[0-5]\d:[0-5]\d\.\d{3})>/g;

export function shiftSubtitles(doc: SubtitleDocument, offsetMs: number): SubtitleDocument {
  if (!Number.isSafeInteger(offsetMs)) throw new Error('Enter an offset in whole milliseconds.');
  return {
    ...doc,
    cues: doc.cues.map(cue => {
      const startMs = cue.startMs + offsetMs;
      const endMs = cue.endMs + offsetMs;
      if (!validTime(startMs) || !validTime(endMs)) throw new Error('This shift would put a cue outside the supported time range.');
      const text = doc.format === 'vtt' ? cue.text.replace(inlineStamp, (_, time: string) =>
        `<${formatSubtitleTime(parseSubtitleTime(time) + offsetMs)}>`) : cue.text;
      return { ...cue, startMs, endMs, text };
    }),
  };
}

export function plainCueText(text: string): string {
  return decodeHTML(text.replace(/<br\s*\/?>/gi, '\n').replace(inlineStamp, '').replace(/<\/?[a-z][^<>]*>/gi, ''));
}

export function serializeSubtitles(doc: SubtitleDocument, format: SubtitleFormat): string {
  const sameFormat = doc.format === format;
  const ordered = [...doc.cues].sort((a, b) => a.startMs - b.startMs);
  const blocks = format === 'vtt' ? [sameFormat && doc.header ? doc.header : 'WEBVTT', ...(sameFormat ? doc.blocks ?? [] : [])] : [];
  for (const [index, cue] of ordered.entries()) {
    validateSubtitleCue(cue);
    const settings = sameFormat && cue.settings ? ' ' + cue.settings : '';
    const start = formatSubtitleTime(cue.startMs, format);
    const end = formatSubtitleTime(cue.endMs, format);
    const identifier = format === 'srt' ? String(index + 1) : sameFormat ? cue.identifier : undefined;
    const normalized = newlines(cue.text).trim();
    const plain = sameFormat ? normalized : plainCueText(normalized).split('\n').filter(line => line.trim()).join('\n');
    if (!plain) throw new Error(`Cue ${index + 1} has no text to convert.`);
    const text = sameFormat ? plain : escapeText(plain);
    blocks.push([identifier, `${start} --> ${end}${settings}`, format === 'vtt' ? text.replace(/-->/g, '--&gt;') : text].filter(Boolean).join('\n'));
  }
  return blocks.join('\n\n') + (blocks.length ? '\n' : '');
}

export function subtitleOverlaps(cues: SubtitleCue[]): number[] {
  const sorted = cues.map((cue, index) => ({ index, ...cue })).sort((a, b) => a.startMs - b.startMs);
  const overlaps: number[] = [];
  let latestEnd = -1;
  for (const cue of sorted) {
    if (cue.startMs < latestEnd) overlaps.push(cue.index);
    latestEnd = Math.max(latestEnd, cue.endMs);
  }
  return overlaps.sort((a, b) => a - b);
}
