import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'esbuild'

const { outputFiles } = await build({
  stdin: {
    contents: `
      export { extraHouseholdActions } from './src/lib/extra-household-actions'
      export { extraPlanningActions } from './src/lib/extra-planning-actions'
    `,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true, format: 'esm', platform: 'node', write: false,
})
const { extraHouseholdActions, extraPlanningActions } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))
const actions = { ...extraHouseholdActions, ...extraPlanningActions }
function run(slug, values = {}) {
  const defaults = Object.fromEntries(actions[slug].fields.map(field => [field.name, field.initial ?? '']))
  return actions[slug].run({ values: { ...defaults, ...values }, files: {} }).text
}

test('recipe scaling accepts decimal and mixed or Unicode fractions', () => {
  assert.equal(run('recipe-scaler'), '2.25 cups flour\n3 eggs\n0.375 tsp salt')
  assert.equal(run('recipe-scaler', { from: '1', to: '2', items: '1½ cups milk\n\n.25 g cinnamon' }), '3 cups milk\n\n0.5 g cinnamon')
  assert.throws(() => run('recipe-scaler', { items: '1/0 cups milk' }), /zero denominator/)
})

test('paint coverage subtracts openings, accounts for coats, and rounds cans up', () => {
  assert.match(run('paint-coverage'), /^Buy: 2 × 5 L cans\nPaint needed: 8\.8 L\nArea to paint: 40 m²\nLeft out for doors and windows: 5 m²\n/)
  assert.match(run('paint-coverage', { ceiling: 'true' }), /^Buy: 3 × 5 L cans\n[^]*Area to paint: 60 m²/)
  assert.match(run('paint-coverage', { units: 'us', length: '16', width: '13', height: '8', coverage: '350', can: '1' }), /^Buy: 3 × 1 gal cans\nPaint needed: 2\.6 gal\nArea to paint: 413 ft²/)
  assert.throws(() => run('paint-coverage', { windows: '50' }), /larger than the walls/)
})

test('wallpaper repeats round cut length up and count whole strips per roll', () => {
  assert.match(run('wallpaper-rolls'), /Rolls: 10\nFull-height strips: 28\nCut length: 2\.6 m\nStrips per roll: 3/)
  assert.throws(() => run('wallpaper-rolls', { length: '2' }), /too short/)
})

test('tile grid rounds each axis independently and orders whole boxes', () => {
  assert.match(run('tile-layout'), /5 along the length × 7 across\nTiles including extra: 39\nPurchase: 5 boxes \(40 tiles\)/)
  assert.match(run('tile-layout', { gap: '0', length: '1.2', width: '0.9', waste: '0' }), /2 along the length × 3 across/)
})

test('soil and moving-box volumes convert cubic centimetres correctly', () => {
  assert.match(run('soil-volume'), /216 L\nTotal soil: 432 L\nPurchase: 11 × 40 L/)
  assert.match(run('moving-box-volume'), /Boxes: 6\nCombined volume: 0\.4785 m³ \(478\.5 L\)\nShare of available volume: 23\.925%/)
  assert.throws(() => run('moving-box-volume', { items: '2,40,20' }), /Line 1/)
})

test('battery runtime and retention account for reserves and multiple copies', () => {
  assert.equal(run('battery-runtime'), 'Nominal energy: 600 Wh\nDelivered energy: 432 Wh\nEstimated runtime at a constant load: 5.4 hours')
  assert.match(run('storage-retention'), /Usable space: 900 GB\nStorage needed each day: 24 GB\nFull days retained: 37\nSpace needed for target: 720 GB/)
  assert.match(run('storage-retention', { reserve: '100' }), /Full days retained: 0/)
})

test('meeting cost sums group rates and reading plan assigns every remaining page once', () => {
  assert.match(run('meeting-cost'), /Attendees: 5\nPerson-hours per meeting: 3\.75\nCost per meeting: 221\.25\nTotal cost for 4: 885\.00/)
  assert.equal(run('reading-plan', { total: '12', read: '5', sessions: '3', pace: '1' }),
    '7 pages in 3 sessions\nSession 1: pages 6–7 · about 2 min\nSession 2: pages 8–9 · about 2 min\nSession 3: pages 10–12 · about 3 min')
  assert.match(run('reading-plan', { total: '12', read: '12' }), /All pages have been read/)
})

test('video timecode handles elapsed time and the drop-frame minute boundaries', () => {
  assert.match(run('video-timecode'), /Timecode: 00:01:23:12\nZero-based frame number: 2004\nElapsed time: 00:01:23\.500/)
  for (const [fps, entries] of [
    ['29.97', [[1799, '00:00:59;29'], [1800, '00:01:00;02'], [17982, '00:10:00;00'], [107892, '01:00:00;00']]],
    ['59.94', [[3599, '00:00:59;59'], [3600, '00:01:00;04'], [35964, '00:10:00;00']]],
  ]) {
    for (const [frame, code] of entries) {
      assert.ok(run('video-timecode', { fps, numbering: 'Drop-frame', input: String(frame) }).startsWith(`Timecode: ${code}\n`))
      assert.ok(run('video-timecode', { fps, numbering: 'Drop-frame', input: code }).includes(`frame number: ${frame}\n`))
    }
  }
  assert.throws(() => run('video-timecode', { fps: '29.97', numbering: 'Drop-frame', input: '00:01:00;00' }), /skips labels/)
})

test('playback duration, speaker delay and video bitrate match worked examples', () => {
  assert.equal(run('playback-time', { durations: '2:00\n00:02:20.500\n39.5', speed: '2' }),
    'Original duration: 00:05:00\nAt 2×: 00:02:30\nTime saved: 00:02:30')
  assert.match(run('speaker-delay', { near: '1', far: '4.43' }), /Delay for the nearer speaker: 10 ms/)
  assert.match(run('video-bitrate-budget'), /Target video bitrate: 2049 kbps\nAudio bitrate: 128 kbps/)
  assert.throws(() => run('video-bitrate-budget', { size: '1' }), /too small/)
})
