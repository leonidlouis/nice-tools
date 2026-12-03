// Run with node --test scripts/design-wave-4.test.mjs.
// The browser test needs Chrome (set CHROME_PATH to override).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createReadStream, existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { brotliDecompressSync, deflateSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { after, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const directory = await mkdtemp(join(tmpdir(), 'nice-tools-design-'))
after(() => rm(directory, { recursive: true, force: true }))

await build({
  entryPoints: { css: 'src/lib/design-wave-4.ts', actions: 'src/lib/design-wave-4-actions.ts', graphics: 'src/lib/design-wave-4-graphics.ts', font: 'src/lib/design-wave-4-font.ts' },
  outdir: directory,
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  alias: { '@': './src' },
  logLevel: 'error',
})
const css = await import(pathToFileURL(join(directory, 'css.mjs')).href)
const { designWave4Actions: actions, ...calc } = await import(pathToFileURL(join(directory, 'actions.mjs')).href)
const gfx = await import(pathToFileURL(join(directory, 'graphics.mjs')).href)
const font = await import(pathToFileURL(join(directory, 'font.mjs')).href)
const run = async (slug, values = {}) => (await actions[slug].run({ values, files: {} })).text

test('fluid clamp matches the Utopia formula and evaluates per viewport', () => {
  const fluid = css.fluidClamp({ minSize: 16, maxSize: 24, minViewport: 320, maxViewport: 1280, root: 16, unit: 'rem' })
  assert.equal(fluid.css, 'clamp(1rem, 0.8333rem + 0.8333vw, 1.5rem)')
  assert.equal(fluid.at(320), 16)
  assert.equal(fluid.at(800), 20)
  assert.equal(fluid.at(2000), 24)
  assert.equal(fluid.at(100), 16)
  assert.deepEqual(fluid.warnings, [])
  // Shrinking values keep clamp(min ≤ max) and a negative slope.
  const shrink = css.fluidClamp({ minSize: 40, maxSize: 20, minViewport: 400, maxViewport: 1200, root: 16, unit: 'px' })
  assert.match(shrink.css, /^clamp\(20px, 50px - 2\.5vw, 40px\)$/)
  assert.equal(shrink.at(800), 30)
  assert.equal(shrink.warnings.length, 1)
  assert.match(css.fluidClamp({ minSize: 10, maxSize: 60, minViewport: 320, maxViewport: 1280, root: 16, unit: 'rem' }).warnings[0], /WCAG 1\.4\.4/)
  assert.throws(() => css.fluidClamp({ minSize: 1, maxSize: 2, minViewport: 800, maxViewport: 800, root: 16, unit: 'rem' }), /wider/)
})

test('type scale steps, fluid steps and every token format', () => {
  const steps = css.typeScale({ base: 16, ratio: 1.25, stepsUp: 3, stepsDown: 1, unit: 'rem', root: 16 })
  assert.deepEqual(steps.map(s => [s.name, s.css]), [['2xl', '1.9531rem'], ['xl', '1.5625rem'], ['lg', '1.25rem'], ['base', '1rem'], ['sm', '0.8rem']])
  const set = css.typeScaleTokens(steps, 'rem', 16)
  assert.equal(css.exportTokens([set], 'css'), ':root {\n  --text-2xl: 1.9531rem;\n  --text-xl: 1.5625rem;\n  --text-lg: 1.25rem;\n  --text-base: 1rem;\n  --text-sm: 0.8rem;\n}\n')
  assert.match(css.exportTokens([set], 'tailwind'), /@theme \{\n  --text-2xl: 1\.9531rem;/)
  assert.match(css.exportTokens([set], 'scss'), /^\$text-2xl: 1\.9531rem;/)
  const json = JSON.parse(css.exportTokens([set], 'json'))
  assert.deepEqual(json.text.base, { $type: 'dimension', $value: { value: 1, unit: 'rem' } })

  const fluid = css.typeScale({ base: 16, ratio: 1.2, stepsUp: 1, stepsDown: 0, unit: 'rem', root: 16, fluid: { base: 20, ratio: 1.333, minViewport: 320, maxViewport: 1280 } })
  assert.equal(fluid[1].css, 'clamp(1rem, 0.9167rem + 0.4167vw, 1.25rem)')
  const fluidJson = JSON.parse(css.exportTokens([css.typeScaleTokens(fluid, 'rem', 16)], 'json'))
  assert.equal(fluidJson.text.base.$type, undefined)
  assert.match(fluidJson.text.base.$description, /16px to 20px/)
  assert.throws(() => css.typeScale({ base: 16, ratio: 1, stepsUp: 1, stepsDown: 0, unit: 'rem', root: 16 }), /Ratio/)
})

test('colors and palette tokens use the DTCG color shape', () => {
  assert.equal(css.cssColor('#0d9488'), '#0d9488')
  assert.equal(css.cssColor('#0d9488', 0.5), 'rgb(13 148 136 / 0.5)')
  assert.equal(css.cssColor('rgb(13 148 136 / 0.5)', 0.5), 'rgb(13 148 136 / 0.25)')
  const json = JSON.parse(css.exportTokens([css.paletteTokens(['#ff0000', 'teal'])], 'json'))
  assert.deepEqual(json.color['stop-1'].$value, { colorSpace: 'srgb', components: [1, 0, 0], alpha: 1, hex: '#ff0000' })
  assert.equal(json.color['stop-2'].$value.hex, '#008080')
})

test('gradient, mesh and CSS pattern layers serialize to valid CSS', () => {
  const linear = css.gradientLayer({ kind: 'linear', angle: 135, shape: 'circle', at: [50, 50], stops: [{ color: '#2dd4bf', at: 100 }, { color: '#0f766e', at: 0 }] })
  assert.equal(css.layerCss(linear), 'linear-gradient(135deg, #0f766e 0%, #2dd4bf 100%)')
  const conic = css.gradientLayer({ kind: 'conic', angle: 30, shape: 'circle', at: [25, 75], stops: [{ color: 'red', at: 0 }, { color: 'blue', at: 100 }] })
  assert.equal(css.layerCss(conic), 'conic-gradient(from 30deg at 25% 75%, #ff0000 0%, #0000ff 100%)')
  assert.throws(() => css.gradientLayer({ kind: 'linear', angle: 0, shape: 'circle', at: [50, 50], stops: [{ color: 'red', at: 0 }] }), /two color stops/)

  const mesh = css.meshBackground('#0f172a', css.randomMesh(7, ['#f472b6', '#38bdf8'], 3))
  assert.deepEqual(css.randomMesh(7, ['#f472b6', '#38bdf8'], 3), css.randomMesh(7, ['#f472b6', '#38bdf8'], 3))
  const meshCss = css.backgroundCss(mesh)
  assert.match(meshCss, /^background-color: #0f172a;\nbackground-image:\n {4}radial-gradient\(ellipse at \d+% \d+%, #f472b6 0%, rgb\(244 114 182 \/ 0\) \d+%\)/)
  assert.doesNotMatch(meshCss, /transparent/)

  for (const { value } of css.CSS_PATTERNS) {
    const bg = css.cssPattern({ kind: value, size: 24, foreground: '#0d9488', background: '#ffffff', thickness: 3, opacity: 1 })
    const text = css.backgroundCss(bg)
    assert.match(text, /background-size: 24px 24px/, value)
    for (const layer of bg.layers) {
      const positions = layer.stops.map(s => s.at)
      assert.deepEqual(positions, [...positions].sort((a, b) => a - b), `${value} stops ascend`)
    }
  }
  const line = css.linearGradientLine(90, 200, 100)
  assert.deepEqual([line.x0, line.y0, line.x1, line.length].map(Math.round), [0, 50, 200, 200])
  assert.deepEqual(css.farthestCorner('ellipse', 50, 50, 100, 100), { rx: 50 * Math.SQRT2, ry: 50 * Math.SQRT2 })
})

test('shadows, radius and blobs', () => {
  assert.equal(css.boxShadowCss(css.SHADOW_PRESETS.Soft), '0px 1px 2px 0px rgb(0 0 0 / 0.06), 0px 4px 12px -2px rgb(0 0 0 / 0.1)')
  assert.equal(css.boxShadowCss([{ x: 1, y: 2, blur: -3, spread: 0, color: '#123456', opacity: 1, inset: true }]), 'inset 1px 2px 0px 0px #123456')
  assert.equal(css.boxShadowCss([]), 'none')
  assert.equal(css.textShadowCss(css.TEXT_SHADOW_PRESETS.Subtle), '0px 1px 2px rgb(0 0 0 / 0.25)')

  const all = (x, y = x) => [{ x, y }, { x, y }, { x, y }, { x, y }]
  assert.equal(css.borderRadiusCss({ unit: 'px', corners: all(12) }), '12px')
  assert.equal(css.borderRadiusCss({ unit: 'px', corners: [{ x: 4, y: 4 }, { x: 8, y: 8 }, { x: 4, y: 4 }, { x: 8, y: 8 }] }), '4px 8px')
  assert.equal(css.borderRadiusCss({ unit: '%', corners: all(30, 50) }), '30% / 50%')

  const blob = css.blobRadius(42, 100)
  assert.deepEqual(blob, css.blobRadius(42, 100))
  const [tl, tr, br, bl] = blob.corners
  assert.equal(tl.x + tr.x, 100)
  assert.equal(bl.x + br.x, 100)
  assert.equal(tl.y + bl.y, 100)
  assert.equal(tr.y + br.y, 100)
  assert.match(css.borderRadiusCss(blob), /^\d+% \d+% \d+% \d+% \/ \d+% \d+% \d+% \d+%$/)
  assert.equal(css.borderRadiusCss(css.blobRadius(1, 0)), '50%')
  assert.match(css.blobKeyframes('My blob', [blob, css.blobRadius(2, 80)]), /^@keyframes my-blob \{\n {2}0% \{ border-radius: .+; \}\n {2}50% .+\n {2}100% /)
})

test('spacing, grid and button helpers', () => {
  const linear = css.spacingScale({ base: 4, method: 'linear', ratio: 1.5, count: 6, unit: 'rem', root: 16 })
  assert.deepEqual(linear.map(s => [s.name, s.css]), [['2', '0.125rem'], ['4', '0.25rem'], ['6', '0.375rem'], ['8', '0.5rem'], ['12', '0.75rem'], ['16', '1rem']])
  const geometric = css.spacingScale({ base: 4, method: 'geometric', ratio: 1.5, count: 6, unit: 'px', root: 16 })
  assert.equal(geometric.find(s => s.name === 'md').px, 16)
  assert.equal(css.exportTokens([css.spacingTokens(geometric, 'px', 16)], 'tailwind').includes('--spacing-md: 16px;'), true)

  const grid = css.layoutGrid({ container: 1200, columns: 12, gutter: 24, margin: 24 })
  assert.equal(grid.column, (1200 - 48 - 11 * 24) / 12)
  assert.equal(grid.spans[11].px, 1152)
  assert.match(grid.css, /grid-template-columns: repeat\(12, minmax\(0, 1fr\)\);/)
  assert.throws(() => css.layoutGrid({ container: 100, columns: 12, gutter: 24, margin: 0 }), /wider than the container/)

  const button = { label: 'Go', background: '#0d9488', color: '#ffffff', paddingX: 20, paddingY: 10, radius: 8, fontSize: 16, fontWeight: 600, borderWidth: 0, borderColor: '#000', shadow: 'sm', hover: 'darken', uppercase: false }
  const states = css.buttonStates(button)
  assert.ok(states.hover !== states.base)
  assert.ok(states.contrast > 3)
  const text = css.buttonCss(button, 'Primary Button')
  assert.match(text, /^\.primary-button \{/)
  assert.match(text, /\.primary-button:focus-visible \{\n {2}outline: 3px solid/)
  assert.match(text, /prefers-reduced-motion/)
  assert.doesNotMatch(text, /inherit;\n {2}font-size: undefined/)
  assert.equal(css.stackFamilies(css.FONT_STACKS[0].stack)[1], '-apple-system')
})

test('layout calculator actions', async () => {
  assert.equal((await run('px-to-rem', { values: '24, 12px', from: 'px', root: '16' })).split('\n')[0], '24px = 1.5rem = 18pt = 150%')
  assert.match(await run('px-to-rem', { values: '1.5', from: 'rem', root: '10' }), /^15px = 1\.5rem/)
  await assert.rejects(run('px-to-rem', { values: 'abc', from: 'px', root: '16' }), /Enter a number/)

  assert.match(await run('dpi-calculator', {}), /Print size at 300 DPI: 10 in \(25\.4 cm\) × 6\.667 in/)
  assert.match(await run('dpi-calculator', { mode: 'Pixels needed for a print', printWidth: '10', printHeight: '15', unit: 'cm', dpi: '300' }), /Pixels needed: 1182 × 1772 px/)
  assert.match(await run('dpi-calculator', { mode: 'DPI from pixels and print size', width: '3000', height: '2000', printWidth: '10', printHeight: '8', unit: 'in' }), /Effective: 250 DPI[\s\S]*cropped or stretched/)

  assert.equal((await run('viewport-calculator', { value: '50', unit: 'vw', width: '1440', height: '900', root: '16' })).split('\n').slice(0, 6).join(' '), '720px 50vw 80vh 80vmin 50vmax 45rem')

  const aspect = await run('aspect-ratio', { width: '1920', height: '1080', newWidth: '1280', newHeight: '' })
  assert.match(aspect, /^Ratio: 16:9\nDecimal: 1\.7778\nClosest common ratio: 16:9 widescreen \(match\)/)
  assert.match(aspect, /aspect-ratio: 16 \/ 9;/)
  assert.match(aspect, /At 1280 wide: 1280 × 720/)
  assert.deepEqual(calc.simplifyRatio(2.35, 1), [47, 20])

  const golden = await run('golden-ratio', { value: '100' })
  assert.match(golden, /Split 100 into 61\.803 \+ 38\.197/)
  assert.match(golden, /main 61\.803% · sidebar 38\.197%/)
})

test('color-vision simulation keeps neutrals and merges confusable colors', () => {
  for (const { value } of gfx.DEFICIENCIES) {
    assert.equal(gfx.simulateHex('#ffffff', value), '#ffffff', value)
    assert.equal(gfx.simulateHex('#000000', value), '#000000', value)
    assert.equal(gfx.simulateHex('#808080', value), '#808080', value)
    assert.equal(gfx.simulateHex('#d62728', value, 0), '#d62728', `${value} severity 0 is identity`)
  }
  const red = gfx.simulateHex('#ff0000', 'protan')
  const green = gfx.simulateHex('#00ff00', 'protan')
  assert.notEqual(red, '#ff0000')
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
  // Protans see red and green along one yellow–blue axis: red and green channels nearly equal.
  for (const [r, g, b] of [rgb(red), rgb(green)]) assert.ok(Math.abs(r - g) < 30 && b < 40, `${r} ${g} ${b}`)
  const gray = gfx.simulateHex('#ff0000', 'achromatopsia')
  assert.equal(gray.slice(1, 3), gray.slice(3, 5))

  const pairs = gfx.confusablePairs(['#d62728', '#2ca02c', '#1f77b4'])
  assert.ok(pairs.some(p => p.type === 'deutan' && p.a === '#d62728' && p.b === '#2ca02c'))
  assert.ok(!pairs.some(p => p.b === '#1f77b4' && p.type !== 'tritan'))
  assert.deepEqual(gfx.parsePalette('brand: #0D9488, rgb(255 0 0) and #0d9488 again, hsl(200 50% 50%) nope #zzz'), ['#0d9488', '#ff0000', '#4095bf'])

  const pixels = new Uint8ClampedArray([255, 0, 0, 255, 10, 200, 30, 128, 255, 255, 255, 0])
  const a = gfx.simulatePixels(pixels.slice(), 'deutan', 1)
  const b = gfx.simulatePixels(pixels.slice(), 'deutan', 1)
  assert.deepEqual(a, b)
  assert.deepEqual([a[7], a[11]], [128, 0], 'alpha untouched')
  const diff = gfx.diffPixels(pixels, a)
  assert.equal(diff.pixels, 3)
  assert.equal(diff.changed, 2)
  assert.equal(gfx.diffPixels(a, b).changed, 0)
  assert.throws(() => gfx.diffPixels(pixels, a.slice(4)), /same size/)
})

test('noise is deterministic and tiles seamlessly', () => {
  const settings = { size: 64, seed: 9, kind: 'value', scale: 4, octaves: 3, contrast: 1, color: 'mono', background: null, opacity: 0.5 }
  const a = gfx.noisePixels(settings)
  assert.deepEqual(a, gfx.noisePixels(settings))
  assert.notDeepEqual(a, gfx.noisePixels({ ...settings, seed: 10 }))
  assert.equal(a.length, 64 * 64 * 4)
  assert.equal(a[3], 128)
  // Wrapping edge (last → first column) changes no more than neighbouring columns do.
  const at = (x, y) => a[(y * 64 + x) * 4]
  let wrap = 0
  let inside = 0
  for (let y = 0; y < 64; y++) {
    wrap = Math.max(wrap, Math.abs(at(63, y) - at(0, y)))
    inside = Math.max(inside, Math.abs(at(31, y) - at(32, y)))
  }
  assert.ok(wrap <= inside + 2, `seam ${wrap} vs interior ${inside}`)
  const solid = gfx.noisePixels({ ...settings, kind: 'fractal', color: 'rgb', background: '#102030', opacity: 0 })
  assert.deepEqual([...solid.slice(0, 4)], [16, 32, 48, 255])
})

test('SVG patterns and scenes are well-formed and reproducible', () => {
  for (const { value } of gfx.SVG_PATTERNS) {
    const tile = gfx.svgPatternTile({ kind: value, size: 24, stroke: 2, foreground: '#0d9488', background: '#ffffff', opacity: 0.8, rotate: 0 })
    assert.match(tile.svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="\d+" height="\d+"/, value)
    assert.doesNotMatch(tile.svg, /NaN|undefined/, value)
    assert.ok(tile.width >= 24 && tile.height >= 24)
  }
  const url = gfx.svgDataUrl('<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#fff"/></svg>')
  assert.equal(url, "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Crect fill='%23fff'/%3E%3C/svg%3E")
  for (const { value } of gfx.SCENES) {
    const settings = { kind: value, width: 320, height: 180, seed: 5, background: '#0f172a', from: '#0d9488', to: '#f59e0b', layers: 4, complexity: 6 }
    const svg = gfx.sceneSvg(settings)
    assert.equal(svg, gfx.sceneSvg(settings), value)
    assert.notEqual(svg, gfx.sceneSvg({ ...settings, seed: 6 }), value)
    assert.doesNotMatch(svg, /NaN|undefined/, value)
    assert.match(svg, /<\/svg>$/)
  }
})

test('tokenizer highlights common languages', () => {
  const kinds = (code, lang) => gfx.tokenize(code, lang).filter(t => t.text.trim()).map(t => `${t.kind}:${t.text.trim()}`)
  assert.deepEqual(kinds('const n = fetch("a") // hi', 'typescript'), ['keyword:const', 'plain:n', 'punctuation:=', 'function:fetch', 'punctuation:(', 'string:"a"', 'punctuation:)', 'comment:// hi'])
  assert.deepEqual(kinds('.btn { color: #fff; --gap: 4px }', 'css'), ['punctuation:.', 'tag:btn', 'punctuation:{', 'property:color', 'punctuation::', 'number:#fff', 'punctuation:;', 'property:--gap', 'punctuation::', 'number:4px', 'punctuation:}'])
  assert.deepEqual(kinds('{"a": [1, true]}', 'json'), ['punctuation:{', 'property:"a"', 'punctuation::', 'punctuation:[', 'number:1', 'punctuation:,', 'literal:true', 'punctuation:]}'])
  assert.deepEqual(kinds('<a href="/x">Hi</a><!-- c -->', 'html'), ['tag:<a', 'attribute:href', 'punctuation:=', 'string:"/x"', 'tag:>', 'plain:Hi', 'tag:</a', 'tag:>', 'comment:<!-- c -->'])
  assert.deepEqual(kinds('def f(x):\n    """doc"""\n    return None', 'python'), ['keyword:def', 'function:f', 'punctuation:(', 'plain:x', 'punctuation:):', 'string:"""doc"""', 'keyword:return', 'literal:None'])
  assert.deepEqual(kinds('SELECT id FROM t -- x', 'sql'), ['keyword:SELECT', 'plain:id', 'keyword:FROM', 'plain:t', 'comment:-- x'])
  const lines = gfx.tokenLines(gfx.tokenize('/* a\nb */\nx', 'typescript'))
  assert.equal(lines.length, 3)
  assert.deepEqual(lines[1], [{ kind: 'comment', text: 'b */' }])
  assert.doesNotThrow(() => gfx.tokenize('"unterminated', 'typescript'))
  assert.match(gfx.codeHtml({ code: '<b>', language: 'html', theme: 'paper' }), /&lt;b<\/span>/)
})

// Wrap a TTF into WOFF 1.0, compressing every table with zlib.
function toWoff(ttf) {
  const view = new DataView(ttf.buffer, ttf.byteOffset, ttf.byteLength)
  const count = view.getUint16(4)
  const tables = []
  for (let i = 0; i < count; i++) {
    const r = 12 + i * 16
    const data = ttf.subarray(view.getUint32(r + 8), view.getUint32(r + 8) + view.getUint32(r + 12))
    const packed = deflateSync(data)
    tables.push({ tag: ttf.subarray(r, r + 4), checksum: view.getUint32(r + 4), data, stored: packed.length < data.length ? packed : data })
  }
  let offset = 44 + count * 20
  const parts = []
  const header = Buffer.alloc(44 + count * 20)
  header.write('wOFF', 0, 'latin1')
  header.writeUInt32BE(view.getUint32(0), 4)
  header.writeUInt16BE(count, 12)
  tables.forEach((t, i) => {
    const r = 44 + i * 20
    header.set(t.tag, r)
    header.writeUInt32BE(offset, r + 4)
    header.writeUInt32BE(t.stored.length, r + 8)
    header.writeUInt32BE(t.data.length, r + 12)
    header.writeUInt32BE(t.checksum, r + 16)
    const padded = Buffer.alloc(Math.ceil(t.stored.length / 4) * 4)
    padded.set(t.stored)
    parts.push(padded)
    offset += padded.length
  })
  header.writeUInt32BE(offset, 8)
  return new Uint8Array(Buffer.concat([header, ...parts]))
}

test('font inspector reads TTF and WOFF tables', async () => {
  const ttf = new Uint8Array(await readFile('node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf'))
  const report = await font.inspectFont(ttf)
  assert.equal(report.format, 'truetype')
  assert.equal(report.detail, 'full')
  assert.equal(report.outlines, 'TrueType (glyf)')
  assert.equal(report.family, 'Liberation Sans')
  assert.equal(report.subfamily, 'Regular')
  assert.equal(report.postScriptName, 'LiberationSans')
  assert.equal(report.unitsPerEm, 2048)
  assert.equal(report.weightClass, 400)
  assert.ok(report.glyphCount > 600)
  assert.equal(report.blocks.find(b => b.name === 'Basic Latin').covered, 95)
  assert.ok(report.blocks.some(b => b.name === 'Cyrillic' && b.covered > 50))
  assert.ok(report.characters > 600)
  assert.match(report.created, /^\d{4}-\d{2}-\d{2}$/)
  assert.ok(report.tables.some(t => t.tag === 'glyf'))
  assert.equal(report.monospace, false)
  assert.ok(report.embedding)
  assert.deepEqual(font.sampleCodePoints(report.ranges, 3), [0x21, 0x22, 0x23])
  const css = font.fontFaceCss(report, 'LiberationSans-Regular.ttf')
  assert.match(css, /font-family: "Liberation Sans";\n {2}src: url\("LiberationSans-Regular\.ttf"\) format\("truetype"\);\n {2}font-weight: 400;\n {2}font-style: normal;/)

  const woff = await font.inspectFont(toWoff(ttf))
  assert.equal(woff.format, 'woff')
  assert.ok(woff.tables.every(t => t.compressedLength <= t.length))
  for (const key of ['family', 'glyphCount', 'characters', 'unitsPerEm', 'weightClass', 'metrics', 'features']) assert.deepEqual(woff[key], report[key], key)

  await assert.rejects(font.inspectFont(ttf.subarray(0, 400)), /truncated|damaged/)
  await assert.rejects(font.inspectFont(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><font></font></svg>')), /SVG fonts are not supported/)
  await assert.rejects(font.inspectFont(new TextEncoder().encode('hello world, not a font')), /TTF, OTF, TTC\/OTC, WOFF and WOFF2/)
})

test('font inspector reads variable WOFF2 with Brotli and falls back to the directory', async () => {
  const woff2 = new Uint8Array(await readFile('node_modules/next/dist/next-devtools/server/font/geist-latin.woff2'))
  const full = await font.inspectFont(woff2, { brotli: data => new Uint8Array(brotliDecompressSync(data)) })
  assert.equal(full.format, 'woff2')
  assert.equal(full.detail, 'full')
  assert.equal(full.outlines, 'TrueType (glyf)')
  assert.match(full.family, /Geist/)
  const wght = full.axes.find(a => a.tag === 'wght')
  assert.ok(wght && wght.min < wght.max, 'variable weight axis')
  assert.ok(full.instances.length > 0)
  assert.ok(full.tables.some(t => t.tag === 'glyf' && t.transformed))
  assert.ok(full.characters > 90)
  assert.match(font.fontFaceCss(full, 'geist.woff2'), new RegExp(`font-weight: ${wght.min} ${wght.max};`))

  const viaJs = await font.inspectFont(woff2, { brotli: await font.loadBrotli() })
  assert.deepEqual([viaJs.family, viaJs.characters, viaJs.axes], [full.family, full.characters, full.axes])

  const directoryOnly = await font.inspectFont(woff2, { brotli: null })
  assert.equal(directoryOnly.detail, 'directory')
  assert.equal(directoryOnly.family, '')
  assert.match(directoryOnly.notes[0], /could not be decompressed/)
  assert.deepEqual(directoryOnly.tables.map(t => t.tag), full.tables.map(t => t.tag))
  assert.equal(font.featureLabel('ss03'), 'Stylistic set 3')
  assert.deepEqual(font.toggleableFeatures(['ccmp', 'liga', 'kern', 'mark']), ['liga', 'kern'])
})

// ------------------------------------------------------------------ browser

const chromePath = process.env.CHROME_PATH ?? (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : 'google-chrome')

function startChrome(profile) {
  const chrome = spawn(chromePath, [
    '--headless', '--disable-background-networking', '--remote-debugging-pipe', '--log-level=3', '--test-type',
    '--disable-component-update', '--disable-breakpad', '--no-first-run', '--force-color-profile=srgb', `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
  let nextId = 0
  let buffer = ''
  const pending = new Map()
  const closed = new Promise((resolve) => chrome.once('close', resolve))
  const failPending = (error) => {
    for (const { reject } of pending.values()) reject(error)
    pending.clear()
  }
  chrome.once('error', failPending)
  chrome.once('close', () => failPending(new Error('Chrome closed')))
  chrome.stdio[4].setEncoding('utf8').on('data', (chunk) => {
    buffer += chunk
    const frames = buffer.split('\0')
    buffer = frames.pop()
    for (const frame of frames) {
      const { id, result, error } = JSON.parse(frame)
      const request = pending.get(id)
      if (!request) continue
      pending.delete(id)
      if (error) request.reject(new Error(error.message))
      else request.resolve(result)
    }
  })
  return {
    send(method, params = {}, sessionId) {
      const id = ++nextId
      const result = new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
      chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0')
      return result
    },
    async close() {
      chrome.stdio[3].destroy()
      chrome.stdio[4].destroy()
      chrome.kill('SIGKILL')
      await closed
    },
  }
}

const pngHeader = (bytes) => {
  assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'PNG signature')
  assert.equal(bytes.toString('latin1', 12, 16), 'IHDR')
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
}

test('canvas exports match the CSS and produce verified PNG bytes in Chrome', { timeout: 120_000 }, async (t) => {
  await build({
    entryPoints: { fixture: 'scripts/design-wave-4.fixture.ts' },
    outdir: join(directory, 'web'),
    bundle: true,
    format: 'esm',
    alias: { '@': './src' },
    logLevel: 'error',
  })
  const server = createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname
    if (pathname === '/') {
      res.setHeader('Content-Type', 'text/html')
      res.end('<!doctype html><meta charset="utf-8"><body style="font-family: monospace"><script src="/fixture.js" type="module"></script>')
      return
    }
    const path = pathname === '/geist-latin.woff2' ? 'node_modules/next/dist/next-devtools/server/font/geist-latin.woff2' : join(directory, 'web', pathname)
    if (!existsSync(path)) return res.writeHead(404).end()
    res.setHeader('Content-Type', { '.js': 'text/javascript', '.woff2': 'font/woff2' }[extname(path)] ?? 'application/octet-stream')
    createReadStream(path).pipe(res)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const chrome = startChrome(join(directory, 'chrome'))
  t.after(async () => {
    await chrome.close()
    await new Promise((resolve) => server.close(resolve))
  })

  const { targetId } = await chrome.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true })
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 3000, deviceScaleFactor: 1, mobile: false }, sessionId)
  await chrome.send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` }, sessionId)
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await chrome.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId)
    assert.equal(exceptionDetails, undefined, exceptionDetails?.exception?.description)
    return result.value
  }
  for (let attempts = 0; ; attempts++) {
    const loaded = await chrome.send('Runtime.evaluate', { expression: 'Boolean(window.designTest)', returnByValue: true }, sessionId).catch(() => null)
    if (loaded?.result?.value) break
    if (attempts === 100) assert.fail('Browser fixture did not load')
    await delay(50)
  }
  const r = await evaluate('window.designTest')
  assert.equal(r.error, undefined, r.error)

  // Canvas painter vs Chrome's own CSS rendering of the same background.
  const parity = await evaluate('window.parity')
  const results = {}
  for (const [index, { name, y }] of parity.entries()) {
    const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y, width: 240, height: 160, scale: 1 } }, sessionId)
    const diff = await evaluate(`window.compareParity(${index}, ${JSON.stringify(data)})`)
    results[name] = `${(diff.meanDifference * 100).toFixed(2)}% mean, ${(diff.changedShare * 100).toFixed(1)}% px`
    // Smooth gradients match almost exactly; hard diagonal edges differ only in anti-aliasing.
    assert.ok(diff.meanDifference < 0.015, `${name}: ${results[name]}`)
    assert.ok(diff.changedShare < 0.12, `${name}: ${results[name]}`)
  }
  t.diagnostic(`CSS vs canvas: ${JSON.stringify(results)}`)

  assert.deepEqual([r.gradient.width, r.gradient.height], [1600, 900])
  assert.deepEqual(pngHeader(Buffer.from(r.gradient.head, 'base64')), [1600, 900])
  assert.ok(r.noise.sameBytes, 'same seed gives identical PNG bytes')
  assert.ok(r.noise.differentSeed)
  assert.deepEqual(pngHeader(Buffer.from(r.noise.png, 'base64')), [128, 128])
  for (const [name, p] of Object.entries(r.patterns)) {
    assert.deepEqual([p.width, p.height], [300, 200], name)
    assert.ok(p.foreground > 0.01 && p.foreground < 0.9, `${name} draws foreground: ${p.foreground}`)
  }
  assert.deepEqual([r.scene.width, r.scene.height], [800, 450])
  assert.ok(r.card.width > 400 && r.card.height > 200, JSON.stringify(r.card))
  assert.equal(r.card.width % 2, 0)
  assert.ok(r.card.keyword > 20, `keyword color drawn: ${r.card.keyword}`)
  assert.ok(r.card.comment > 20, `comment color drawn: ${r.card.comment}`)
  assert.deepEqual(r.card.cardBody, [0x0b, 0x14, 0x16, 255], 'card background inside the padding')
  assert.match(r.cardLimit, /240 characters/)
  assert.ok(r.vision.stats.changed > 0)
  assert.ok(Math.abs(r.vision.left[0] - r.vision.right[0]) < 60, `red and green converge: ${r.vision.left} ${r.vision.right}`)
  assert.equal(r.font.loaded, 'loaded')
  assert.equal(r.font.detail, 'full', 'WOFF2 tables decoded in the browser')
  assert.deepEqual([r.font.family, r.font.axes], ['Geist', ['wght']])
  t.diagnostic(JSON.stringify({ card: [r.card.width, r.card.height], font: r.font, patterns: Object.keys(r.patterns).length }))
})
