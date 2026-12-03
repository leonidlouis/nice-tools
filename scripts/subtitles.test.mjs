import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles } = await build({
  entryPoints: ['src/lib/subtitles.ts'], bundle: true, format: 'esm', platform: 'node', write: false,
});
const engine = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
const { parseSubtitles, serializeSubtitles, shiftSubtitles, parseSubtitleTime, formatSubtitleTime, subtitleOverlaps, plainCueText } = engine;

test('loads BOM and CRLF SRT with millisecond timing and multiline Unicode text', () => {
  const source = '\uFEFF1\r\n00:00:00,650 --> 00:00:02,300\r\nSelamat pagi ☕\r\nSecond line\r\n';
  const loaded = parseSubtitles(source);
  assert.deepEqual(loaded, { format: 'srt', cues: [{ startMs: 650, endMs: 2300, text: 'Selamat pagi ☕\nSecond line' }] });
  assert.deepEqual(parseSubtitles(serializeSubtitles(loaded, 'srt')), loaded);
});

test('keeps WebVTT header, styles, notes, regions, identifiers and placements on export', () => {
  const source = [
    'WEBVTT - English', 'STYLE\n::cue { color: lime; }', 'REGION\nid:focused\nwidth:50%', 'NOTE translator note',
    'intro\n00:01.050 --> 00:03.500 region:focused\n<v narrator>Hello <00:02.000>world</v>',
  ].join('\n\n');
  const loaded = parseSubtitles(source);
  assert.equal(loaded.header, 'WEBVTT - English');
  assert.equal(loaded.cues[0].identifier, 'intro');
  assert.equal(loaded.cues[0].settings, 'region:focused');
  assert.deepEqual(parseSubtitles(serializeSubtitles(loaded, 'vtt')), loaded);
  const shifted = shiftSubtitles(loaded, -1000);
  assert.equal(shifted.cues[0].startMs, 50);
  assert.match(shifted.cues[0].text, /<00:00:01\.000>/);
  assert.throws(() => shiftSubtitles(loaded, -1100), /outside the supported time range/);
});

test('converts between formats while keeping literal caption text readable', () => {
  const loaded = parseSubtitles('WEBVTT\n\nintro\n00:00.000 --> 00:02.000 align:start\n<b>A &amp; B</b><br><br>&lt;3');
  const asSrt = serializeSubtitles(loaded, 'srt');
  assert.equal(asSrt, '1\n00:00:00,000 --> 00:00:02,000\nA &amp; B\n&lt;3\n');
  const asVtt = serializeSubtitles(parseSubtitles(asSrt), 'vtt');
  assert.equal(plainCueText(parseSubtitles(asVtt).cues[0].text), 'A & B\n<3');
});

test('rejects reversed ranges, malformed times and duplicate cue identifiers', () => {
  assert.throws(() => parseSubtitles('1\n00:00:02,000 --> 00:00:01,700\nHello'), /Cue 1: The end time/);
  assert.throws(() => parseSubtitles('WEBVTT\n\n00:72.333 --> 00:01.500\nHello'), /invalid timing/);
  assert.throws(() => parseSubtitles('WEBVTT\n\nintro\n00:01.050 --> 00:03.500\nHi\n\nintro\n00:04.000 --> 00:05.000\nBye'), /repeats the identifier/);
  assert.throws(() => parseSubtitleTime('Infinity'), /Enter seconds/);
  assert.equal(parseSubtitleTime('7.25'), 7250);
  assert.equal(parseSubtitleTime(formatSubtitleTime(3600000025, 'srt')), 3600000025);
});

test('finds overlapping cues, permits touching boundaries and exports by start time', () => {
  const cues = [
    { startMs: 4000, endMs: 5000, text: 'third' },
    { startMs: 0, endMs: 4000, text: 'first' },
    { startMs: 1600, endMs: 2300, text: 'second' },
  ];
  assert.deepEqual(subtitleOverlaps(cues), [2]);
  const exported = serializeSubtitles({ format: 'srt', cues }, 'vtt');
  assert.deepEqual(parseSubtitles(exported).cues.map(cue => cue.text), ['first', 'second', 'third']);
});
