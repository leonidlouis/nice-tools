// Pixel effects for the photo editor and the single-filter tools.
// Everything here works on plain RGBA buffers, so it runs (and is tested) without a DOM.

export type Pixels = { data: Uint8ClampedArray; width: number; height: number };

export type Duotone = { shadow: string; highlight: string };

export type Adjustments = {
    /** Stops of exposure, -2…2. */
    exposure: number;
    /** -100…100 */
    brightness: number;
    /** -100…100 */
    contrast: number;
    /** 0.2…5. Above 1 lifts the midtones: out = in^(1/gamma). */
    gamma: number;
    /** -100…100; -100 removes all color. */
    saturation: number;
    /** -100 (cool) … 100 (warm). */
    temperature: number;
    /** Degrees, -180…180. */
    hue: number;
    /** 0…100 */
    grayscale: number;
    /** 0…100 */
    sepia: number;
    /** Maps luminance from the shadow color to the highlight color. */
    duotone: Duotone | null;
    /** Luminance cut-off 0…255; pixels at or above it turn white, below it black. */
    threshold: number | null;
    /** 0…100 */
    invert: number;
    /** 0…100, darkens toward the corners. */
    vignette: number;
    /** 0…100, monochrome noise. */
    grain: number;
    /** Gaussian-like blur radius in source pixels, 0…50. */
    blur: number;
    /** Unsharp-mask amount, 0…200 %. */
    sharpen: number;
};

export const NEUTRAL: Adjustments = {
    exposure: 0,
    brightness: 0,
    contrast: 0,
    gamma: 1,
    saturation: 0,
    temperature: 0,
    hue: 0,
    grayscale: 0,
    sepia: 0,
    duotone: null,
    threshold: null,
    invert: 0,
    vignette: 0,
    grain: 0,
    blur: 0,
    sharpen: 0,
};

/** Largest image the editor opens, and the largest file it reads. */
export const MAX_PHOTO_PIXELS = 25_000_000;
export const MAX_PHOTO_BYTES = 60 * 1024 * 1024;

// ------------------------------------------------------------------ slider specs

export type NumericKey = Exclude<keyof Adjustments, "duotone" | "threshold">;

export type SliderSpec = { key: NumericKey; label: string; min: number; max: number; step: number; unit?: string };

export const SLIDERS: Record<NumericKey, SliderSpec> = {
    exposure: { key: "exposure", label: "Exposure", min: -2, max: 2, step: 0.05, unit: " EV" },
    brightness: { key: "brightness", label: "Brightness", min: -100, max: 100, step: 1 },
    contrast: { key: "contrast", label: "Contrast", min: -100, max: 100, step: 1 },
    gamma: { key: "gamma", label: "Gamma", min: 0.2, max: 5, step: 0.05 },
    saturation: { key: "saturation", label: "Saturation", min: -100, max: 100, step: 1 },
    temperature: { key: "temperature", label: "Temperature", min: -100, max: 100, step: 1 },
    hue: { key: "hue", label: "Hue shift", min: -180, max: 180, step: 1, unit: "°" },
    grayscale: { key: "grayscale", label: "Grayscale", min: 0, max: 100, step: 1, unit: "%" },
    sepia: { key: "sepia", label: "Sepia", min: 0, max: 100, step: 1, unit: "%" },
    invert: { key: "invert", label: "Invert", min: 0, max: 100, step: 1, unit: "%" },
    vignette: { key: "vignette", label: "Vignette", min: 0, max: 100, step: 1 },
    grain: { key: "grain", label: "Film grain", min: 0, max: 100, step: 1 },
    blur: { key: "blur", label: "Blur radius", min: 0, max: 50, step: 0.5, unit: " px" },
    sharpen: { key: "sharpen", label: "Sharpen", min: 0, max: 200, step: 1, unit: "%" },
};

export type Group = { title: string; keys: (NumericKey | "duotone" | "threshold")[] };

export const GROUPS: Group[] = [
    { title: "Light", keys: ["exposure", "brightness", "contrast", "gamma"] },
    { title: "Color", keys: ["saturation", "temperature", "hue"] },
    { title: "Filters", keys: ["grayscale", "sepia", "invert", "duotone", "threshold"] },
    { title: "Detail", keys: ["blur", "sharpen", "vignette", "grain"] },
];

// ------------------------------------------------------------------ named filters

export type FilterPreset = { name: string; adjustments: Partial<Adjustments> };

/** Looks offered by Image filters. Strength blends each numeric value from neutral. */
export const FILTERS: FilterPreset[] = [
    { name: "Vivid", adjustments: { saturation: 45, contrast: 18, brightness: 4 } },
    { name: "Warm", adjustments: { temperature: 45, saturation: 10 } },
    { name: "Cool", adjustments: { temperature: -45, contrast: 6 } },
    { name: "Fade", adjustments: { contrast: -30, brightness: 10, saturation: -25 } },
    { name: "Mono", adjustments: { grayscale: 100, contrast: 12 } },
    { name: "Noir", adjustments: { grayscale: 100, contrast: 55, vignette: 45, brightness: -6 } },
    { name: "Vintage", adjustments: { sepia: 55, contrast: -12, vignette: 35, grain: 18 } },
    { name: "Dramatic", adjustments: { contrast: 45, saturation: -15, vignette: 30, sharpen: 40 } },
];

/** Blend a filter's numeric values from neutral by `strength` (0…1). */
export function filterAdjustments(preset: FilterPreset, strength: number): Adjustments {
    const out: Adjustments = { ...NEUTRAL };
    for (const [key, value] of Object.entries(preset.adjustments) as [keyof Adjustments, unknown][]) {
        if (typeof value === "number") {
            const k = key as NumericKey;
            out[k] = round(NEUTRAL[k] + (value - NEUTRAL[k]) * strength);
        } else {
            (out as Record<string, unknown>)[key] = value;
        }
    }
    return out;
}

function round(n: number) {
    return Math.round(n * 100) / 100;
}

// ------------------------------------------------------------------ apply

export type ApplyOptions = {
    /** Rendered size ÷ source size, so a preview blurs and grains like the full export. */
    scale?: number;
    /** Seed for film grain; the same seed gives the same grain. */
    seed?: number;
};

/** Apply every adjustment to a copy of `src`. The source buffer is left untouched. */
export function applyAdjustments(src: Pixels, adj: Adjustments, options: ApplyOptions = {}): Pixels {
    const scale = options.scale ?? 1;
    const { width, height } = src;
    const data = new Uint8ClampedArray(src.data);
    const out = { data, width, height };

    if (adj.blur > 0) boxBlur(out, adj.blur * scale);
    if (adj.sharpen > 0) unsharp(out, adj.sharpen / 100);

    const lut = toneCurve(adj);
    const m = colorMatrix(adj);
    const identity = isIdentity(m);
    const duo = adj.duotone ? [parseHex(adj.duotone.shadow), parseHex(adj.duotone.highlight)] : null;
    const inv = adj.invert / 100;
    const vig = adj.vignette / 100;
    const grain = (adj.grain / 100) * 70;
    const seed = (options.seed ?? 1) >>> 0;
    const cx = (width - 1) / 2;
    const cy = (height - 1) / 2;
    const maxR = Math.hypot(cx, cy) || 1;

    for (let y = 0, i = 0; y < height; y++) {
        for (let x = 0; x < width; x++, i += 4) {
            let r = lut[data[i]];
            let g = lut[data[i + 1]];
            let b = lut[data[i + 2]];

            if (!identity) {
                const nr = m[0] * r + m[1] * g + m[2] * b;
                const ng = m[3] * r + m[4] * g + m[5] * b;
                const nb = m[6] * r + m[7] * g + m[8] * b;
                r = nr;
                g = ng;
                b = nb;
            }
            if (duo) {
                const t = luma(clamp(r), clamp(g), clamp(b)) / 255;
                r = duo[0][0] + (duo[1][0] - duo[0][0]) * t;
                g = duo[0][1] + (duo[1][1] - duo[0][1]) * t;
                b = duo[0][2] + (duo[1][2] - duo[0][2]) * t;
            }
            if (adj.threshold !== null) {
                const v = luma(clamp(r), clamp(g), clamp(b)) >= adj.threshold ? 255 : 0;
                r = g = b = v;
            }
            if (inv > 0) {
                r += (255 - 2 * r) * inv;
                g += (255 - 2 * g) * inv;
                b += (255 - 2 * b) * inv;
            }
            if (vig > 0) {
                const d = Math.hypot(x - cx, y - cy) / maxR;
                // Smooth falloff from the centre; corners lose up to 85 % at full strength.
                const f = 1 - vig * 0.85 * smoothstep(0.25, 1, d);
                r *= f;
                g *= f;
                b *= f;
            }
            if (grain > 0) {
                const sx = Math.floor(x / scale);
                const sy = Math.floor(y / scale);
                const n = (hash(sx, sy, seed) - 0.5) * 2 * grain;
                r += n;
                g += n;
                b += n;
            }
            data[i] = r;
            data[i + 1] = g;
            data[i + 2] = b;
        }
    }
    return out;
}

export function isNeutral(adj: Adjustments) {
    return (Object.keys(NEUTRAL) as (keyof Adjustments)[]).every((k) => adj[k] === NEUTRAL[k]);
}

// ------------------------------------------------------------------ tone

/** One 256-entry curve for exposure, brightness, contrast and gamma. */
function toneCurve(adj: Adjustments): Float32Array {
    const lut = new Float32Array(256);
    const exposure = 2 ** adj.exposure;
    const brightness = (adj.brightness / 100) * 255;
    const c = (adj.contrast / 100) * 255;
    const contrast = (259 * (c + 255)) / (255 * (259 - c));
    const g = 1 / Math.max(0.01, adj.gamma);
    for (let v = 0; v < 256; v++) {
        let x = v * exposure + brightness;
        x = (x - 128) * contrast + 128;
        x = 255 * Math.pow(clamp(x) / 255, g);
        lut[v] = x;
    }
    return lut;
}

// ------------------------------------------------------------------ color matrix

type Matrix = number[];

const I: Matrix = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function multiply(a: Matrix, b: Matrix): Matrix {
    const o = new Array<number>(9);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    return o;
}

function mix(a: Matrix, b: Matrix, t: number): Matrix {
    return a.map((v, i) => v + (b[i] - v) * t);
}

/** CSS Filter Effects saturate() matrix. */
function saturateMatrix(s: number): Matrix {
    return [
        0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
        0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
        0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s,
    ];
}

/** CSS Filter Effects hue-rotate() matrix. */
function hueMatrix(deg: number): Matrix {
    const a = (deg * Math.PI) / 180;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    return [
        0.213 + cos * 0.787 - sin * 0.213, 0.715 - cos * 0.715 - sin * 0.715, 0.072 - cos * 0.072 + sin * 0.928,
        0.213 - cos * 0.213 + sin * 0.143, 0.715 + cos * 0.285 + sin * 0.14, 0.072 - cos * 0.072 - sin * 0.283,
        0.213 - cos * 0.213 - sin * 0.787, 0.715 - cos * 0.715 + sin * 0.715, 0.072 + cos * 0.928 + sin * 0.072,
    ];
}

const SEPIA: Matrix = [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131];

function colorMatrix(adj: Adjustments): Matrix {
    let m = I;
    if (adj.temperature) {
        const t = adj.temperature / 100;
        m = multiply([1 + 0.18 * t, 0, 0, 0, 1 + 0.03 * t, 0, 0, 0, 1 - 0.18 * t], m);
    }
    if (adj.saturation) m = multiply(saturateMatrix(1 + adj.saturation / 100), m);
    if (adj.hue) m = multiply(hueMatrix(adj.hue), m);
    if (adj.grayscale) m = multiply(mix(I, saturateMatrix(0), adj.grayscale / 100), m);
    if (adj.sepia) m = multiply(mix(I, SEPIA, adj.sepia / 100), m);
    return m;
}

function isIdentity(m: Matrix) {
    return m.every((v, i) => Math.abs(v - I[i]) < 1e-9);
}

// ------------------------------------------------------------------ blur & sharpen

/** Three box passes approximate a Gaussian with the given standard-ish radius. */
function boxBlur(p: Pixels, radius: number) {
    if (radius < 0.5) return;
    const r = Math.max(1, Math.round(radius / Math.sqrt(3)));
    const { data } = p;
    // Blur premultiplied colour so transparent pixels do not bleed dark fringes.
    const opaque = everyOpaque(data);
    if (!opaque) premultiply(data);
    for (let pass = 0; pass < 3; pass++) {
        blurLines(data, p.width, p.height, r, 4, p.width * 4);
        blurLines(data, p.height, p.width, r, p.width * 4, 4);
    }
    if (!opaque) unpremultiply(data);
}

/**
 * Running-sum box blur along one axis. `count` samples per line, `lines` lines;
 * `step` is the byte distance between samples and `stride` between lines.
 */
function blurLines(data: Uint8ClampedArray, count: number, lines: number, r: number, step: number, stride: number) {
    const line = new Float32Array(count * 4);
    const size = 2 * r + 1;
    for (let l = 0; l < lines; l++) {
        const base = l * stride;
        for (let i = 0; i < count; i++) for (let c = 0; c < 4; c++) line[i * 4 + c] = data[base + i * step + c];
        for (let c = 0; c < 4; c++) {
            // Edges repeat the border sample.
            let sum = 0;
            for (let k = -r; k <= r; k++) sum += line[Math.min(count - 1, Math.max(0, k)) * 4 + c];
            for (let i = 0; i < count; i++) {
                data[base + i * step + c] = sum / size;
                const add = Math.min(count - 1, i + r + 1);
                const drop = Math.max(0, i - r);
                sum += line[add * 4 + c] - line[drop * 4 + c];
            }
        }
    }
}

/** Unsharp mask with a one-pixel halo: out = in + amount × (in − blurred). */
function unsharp(p: Pixels, amount: number) {
    const blurred = { ...p, data: new Uint8ClampedArray(p.data) };
    boxBlur(blurred, 1.5);
    const { data } = p;
    const b = blurred.data;
    for (let i = 0; i < data.length; i += 4) {
        for (let c = 0; c < 3; c++) data[i + c] = data[i + c] + (data[i + c] - b[i + c]) * amount;
    }
}

function everyOpaque(data: Uint8ClampedArray) {
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false;
    return true;
}

function premultiply(data: Uint8ClampedArray) {
    for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3] / 255;
        data[i] *= a;
        data[i + 1] *= a;
        data[i + 2] *= a;
    }
}

function unpremultiply(data: Uint8ClampedArray) {
    for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3];
        if (a === 0) continue;
        const f = 255 / a;
        data[i] *= f;
        data[i + 1] *= f;
        data[i + 2] *= f;
    }
}

// ------------------------------------------------------------------ helpers

export function luma(r: number, g: number, b: number) {
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function clamp(v: number) {
    return v < 0 ? 0 : v > 255 ? 255 : v;
}

function smoothstep(a: number, b: number, x: number) {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
}

/** Deterministic 0…1 noise for a pixel position. */
function hash(x: number, y: number, seed: number) {
    let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ seed;
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 0x1_0000_0000;
}

export function parseHex(hex: string): [number, number, number] {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) throw new Error(`Not a hex color: ${hex}`);
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// ------------------------------------------------------------------ per-slug setup

export type PhotoMode = {
    /** Controls shown first; the rest sit under "More adjustments". */
    focus: Group["keys"];
    initial: Partial<Adjustments>;
    /** Shows the named-filter gallery. */
    filters?: boolean;
    /** The whole editor with every group open. */
    full?: boolean;
};

export const PHOTO_MODES: Record<string, PhotoMode> = {
    "photo-editor": { focus: [], initial: {}, full: true },
    "image-filters": { focus: [], initial: filterAdjustments(FILTERS[0], 1), filters: true },
    "grayscale-image": { focus: ["grayscale", "contrast"], initial: { grayscale: 100 } },
    "sepia-filter": { focus: ["sepia"], initial: { sepia: 80 } },
    "invert-image": { focus: ["invert"], initial: { invert: 100 } },
    "duotone-generator": { focus: ["duotone", "contrast"], initial: { duotone: { shadow: "#1e1b4b", highlight: "#fbbf24" } } },
    "threshold-image": { focus: ["threshold"], initial: { threshold: 128 } },
    "vignette-effect": { focus: ["vignette"], initial: { vignette: 55 } },
    "film-grain": { focus: ["grain"], initial: { grain: 35 } },
    "blur-image": { focus: ["blur"], initial: { blur: 6 } },
    "sharpen-image": { focus: ["sharpen"], initial: { sharpen: 80 } },
    "gamma-correction": { focus: ["gamma"], initial: { gamma: 1.6 } },
    "hue-shift": { focus: ["hue", "saturation"], initial: { hue: 90 } },
};

export function initialAdjustments(slug: string): Adjustments {
    return { ...NEUTRAL, ...PHOTO_MODES[slug]?.initial };
}
