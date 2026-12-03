// Graphics and accessibility previews: color-vision simulation, deterministic
// noise, SVG patterns and backgrounds, and a small syntax highlighter. The pixel
// and markup math is pure; canvas helpers live at the bottom and only run in
// the browser.

import chroma from "chroma-js";
import { clampNumber, cssColor, farthestCorner, linearGradientLine, num, seededRandom, toHexColor, type Background, type Layer } from "@/lib/design-wave-4";

// ------------------------------------------------------------------ color vision

export type Deficiency = "protan" | "deutan" | "tritan" | "achromatopsia";

export const DEFICIENCIES: readonly { value: Deficiency; label: string; full: string; anomaly: string; note: string }[] = [
    { value: "protan", label: "Protan (red)", full: "Protanopia", anomaly: "Protanomaly", note: "Reduced or missing long-wavelength (red) cones. About 1–2% of men." },
    { value: "deutan", label: "Deutan (green)", full: "Deuteranopia", anomaly: "Deuteranomaly", note: "Reduced or missing medium-wavelength (green) cones. The most common type, about 5–6% of men." },
    { value: "tritan", label: "Tritan (blue)", full: "Tritanopia", anomaly: "Tritanomaly", note: "Reduced or missing short-wavelength (blue) cones. Rare, under 0.01%." },
    { value: "achromatopsia", label: "Achromatopsia", full: "Achromatopsia", anomaly: "Achromatomaly", note: "Little or no color perception. Very rare." },
];

/**
 * Machado, Oliveira & Fernandes (2009) dichromacy matrices at severity 1.0,
 * applied to linear RGB. Lower severities interpolate toward the identity, an
 * approximation of anomalous trichromacy.
 */
const MACHADO: Record<Exclude<Deficiency, "achromatopsia">, number[]> = {
    protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
    deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
    tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};
const LUMA = [0.2126, 0.7152, 0.0722];

export function simulationMatrix(type: Deficiency, severity: number): number[] {
    const s = clampNumber(severity, 0, 1);
    const full = type === "achromatopsia" ? [...LUMA, ...LUMA, ...LUMA] : MACHADO[type];
    const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    return full.map((v, i) => identity[i] * (1 - s) + v * s);
}

const TO_LINEAR = new Float32Array(256);
for (let i = 0; i < 256; i++) {
    const c = i / 255;
    TO_LINEAR[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
// 4096-entry table back to sRGB keeps the round trip exact for 8-bit input.
const TO_SRGB = new Uint8ClampedArray(4096);
for (let i = 0; i < 4096; i++) {
    const c = i / 4095;
    TO_SRGB[i] = Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255);
}
const encode = (linear: number) => TO_SRGB[Math.round(clampNumber(linear, 0, 1) * 4095)];

export function simulateRgb([r, g, b]: [number, number, number], matrix: readonly number[]): [number, number, number] {
    const lr = TO_LINEAR[r];
    const lg = TO_LINEAR[g];
    const lb = TO_LINEAR[b];
    return [
        encode(matrix[0] * lr + matrix[1] * lg + matrix[2] * lb),
        encode(matrix[3] * lr + matrix[4] * lg + matrix[5] * lb),
        encode(matrix[6] * lr + matrix[7] * lg + matrix[8] * lb),
    ];
}

/** Simulate in place on RGBA pixels; alpha is untouched. Same input, same bytes. */
export function simulatePixels<T extends Uint8ClampedArray>(data: T, type: Deficiency, severity: number): T {
    const m = simulationMatrix(type, severity);
    for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = simulateRgb([data[i], data[i + 1], data[i + 2]], m);
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
    }
    return data;
}

export function simulateHex(hex: string, type: Deficiency, severity = 1) {
    const [r, g, b] = chroma(toHexColor(hex)).rgb();
    return chroma(simulateRgb([r, g, b], simulationMatrix(type, severity))).hex("rgb");
}

/** Pixel difference between two equal-length RGBA buffers. */
export function diffPixels(a: Uint8ClampedArray, b: Uint8ClampedArray, threshold = 0) {
    if (a.length !== b.length) throw new Error("Images must be the same size to compare.");
    let changed = 0;
    let total = 0;
    let max = 0;
    for (let i = 0; i < a.length; i += 4) {
        const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) + Math.abs(a[i + 3] - b[i + 3]);
        total += d;
        if (d > max) max = d;
        if (d > threshold) changed++;
    }
    const pixels = a.length / 4;
    return { pixels, changed, changedShare: pixels ? changed / pixels : 0, meanDifference: pixels ? total / (pixels * 4 * 255) : 0, maxDifference: max / (4 * 255) };
}

/** Heat map of per-pixel difference (magenta on dimmed grayscale), written into `out`. */
export function diffHeatmap(a: Uint8ClampedArray, b: Uint8ClampedArray, out: Uint8ClampedArray) {
    for (let i = 0; i < a.length; i += 4) {
        const d = (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3;
        const gray = (a[i] * 0.2126 + a[i + 1] * 0.7152 + a[i + 2] * 0.0722) * 0.35 + 40;
        const t = Math.min(1, d / 64);
        out[i] = gray * (1 - t) + 236 * t;
        out[i + 1] = gray * (1 - t) + 72 * t;
        out[i + 2] = gray * (1 - t) + 153 * t;
        out[i + 3] = 255;
    }
    return out;
}

export type ConfusablePair = { a: string; b: string; type: Deficiency; before: number; after: number };

/** Color pairs that are distinct to typical vision but merge under a simulation (CIEDE2000). */
export function confusablePairs(colors: readonly string[], types: readonly Deficiency[] = ["protan", "deutan", "tritan"], threshold = 10): ConfusablePair[] {
    const hexes = colors.map((c) => toHexColor(c));
    const pairs: ConfusablePair[] = [];
    for (const type of types) {
        const simulated = hexes.map((h) => simulateHex(h, type));
        for (let i = 0; i < hexes.length; i++) {
            for (let j = i + 1; j < hexes.length; j++) {
                const before = chroma.deltaE(hexes[i], hexes[j]);
                const after = chroma.deltaE(simulated[i], simulated[j]);
                if (before >= threshold && after < threshold) pairs.push({ a: hexes[i], b: hexes[j], type, before, after });
            }
        }
    }
    return pairs;
}

export function parsePalette(text: string) {
    const found = text.match(/#[0-9a-f]{3,8}\b|(?:rgb|hsl|oklch|lab|lch)a?\([^)]*\)/giu) ?? [];
    const colors = [...new Set(found.filter((c) => chroma.valid(c)).map((c) => chroma(c).hex("rgb")))];
    if (colors.length > 24) throw new Error("Enter at most 24 colors.");
    return colors;
}

// ------------------------------------------------------------------ noise

export type NoiseSettings = {
    size: number;
    seed: number;
    kind: "grain" | "value" | "fractal";
    /** Lattice cells across the tile for smooth noise. */
    scale: number;
    octaves: number;
    contrast: number;
    color: "mono" | "rgb";
    /** Solid color to blend onto, or null for a transparent overlay. */
    background: string | null;
    opacity: number;
};

/** Tileable noise as RGBA bytes. Deterministic for a given seed and settings. */
export function noisePixels(s: NoiseSettings): Uint8ClampedArray {
    const size = clampNumber(Math.round(s.size), 8, 2048);
    const channels = s.color === "rgb" ? 3 : 1;
    const fields = Array.from({ length: channels }, (_, c) => noiseField(size, { ...s, seed: s.seed + c * 7919 }));
    const contrast = clampNumber(s.contrast, 0, 4);
    const opacity = clampNumber(s.opacity, 0, 1);
    const bg = s.background ? chroma(toHexColor(s.background)).rgb() : null;
    const out = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < size * size; i++) {
        for (let c = 0; c < 3; c++) {
            const v = clampNumber((fields[Math.min(c, channels - 1)][i] - 0.5) * contrast + 0.5, 0, 1) * 255;
            out[i * 4 + c] = bg ? bg[c] * (1 - opacity) + v * opacity : v;
        }
        out[i * 4 + 3] = bg ? 255 : opacity * 255;
    }
    return out;
}

function noiseField(size: number, s: NoiseSettings): Float32Array {
    const random = seededRandom(s.seed);
    const field = new Float32Array(size * size);
    if (s.kind === "grain") {
        for (let i = 0; i < field.length; i++) field[i] = random();
        return field;
    }
    const octaves = s.kind === "fractal" ? clampNumber(Math.round(s.octaves), 1, 6) : 1;
    let amplitude = 1;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
        // Period divides the tile so the texture repeats without seams.
        const cells = clampNumber(Math.round(s.scale) * 2 ** o, 1, size);
        const lattice = new Float32Array(cells * cells);
        for (let i = 0; i < lattice.length; i++) lattice[i] = random();
        const cell = size / cells;
        for (let y = 0; y < size; y++) {
            const gy = y / cell;
            const y0 = Math.floor(gy) % cells;
            const y1 = (y0 + 1) % cells;
            const ty = smooth(gy - Math.floor(gy));
            for (let x = 0; x < size; x++) {
                const gx = x / cell;
                const x0 = Math.floor(gx) % cells;
                const x1 = (x0 + 1) % cells;
                const tx = smooth(gx - Math.floor(gx));
                const top = lattice[y0 * cells + x0] * (1 - tx) + lattice[y0 * cells + x1] * tx;
                const bottom = lattice[y1 * cells + x0] * (1 - tx) + lattice[y1 * cells + x1] * tx;
                field[y * size + x] += (top * (1 - ty) + bottom * ty) * amplitude;
            }
        }
        norm += amplitude;
        amplitude /= 2;
    }
    for (let i = 0; i < field.length; i++) field[i] /= norm;
    return field;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

// ------------------------------------------------------------------ SVG helpers

const esc = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Compact, CSS-safe data URL for an SVG (UTF-8, minimal escaping). */
export function svgDataUrl(svg: string) {
    const encoded = svg
        .replace(/\s+/g, " ")
        .replace(/"/g, "'")
        .replace(/[%#<>{}|\\^`\n\r]/g, (c) => encodeURIComponent(c));
    return `data:image/svg+xml,${encoded}`;
}

/** CSS for an SVG background: a repeating tile when `tile` is given, otherwise a cover image. */
export function svgBackgroundCss(svg: string, tile?: { width: number; height: number }) {
    const url = `background-image: url("${svgDataUrl(svg)}");`;
    if (tile) return [url, `background-size: ${tile.width}px ${tile.height}px;`, "background-repeat: repeat;"].join("\n");
    return [url, "background-size: cover;", "background-position: center;"].join("\n");
}

// SVG tile patterns -------------------------------------------------------------

export type SvgPatternKind = "dots" | "grid" | "diagonal" | "cross" | "rings" | "triangles" | "hexagons" | "waves" | "zigzag" | "plus-dots";
export const SVG_PATTERNS: readonly { value: SvgPatternKind; label: string }[] = [
    { value: "dots", label: "Dots" },
    { value: "grid", label: "Grid" },
    { value: "diagonal", label: "Diagonal lines" },
    { value: "cross", label: "Crosshatch" },
    { value: "rings", label: "Rings" },
    { value: "triangles", label: "Triangles" },
    { value: "hexagons", label: "Hexagons" },
    { value: "waves", label: "Waves" },
    { value: "zigzag", label: "Zigzag" },
    { value: "plus-dots", label: "Plus signs" },
];

export type SvgPatternSettings = { kind: SvgPatternKind; size: number; stroke: number; foreground: string; background: string | null; opacity: number; rotate: number };

/** One seamless tile as standalone SVG. Lines that cross an edge are drawn on both sides. */
export function svgPatternTile(s: SvgPatternSettings): { svg: string; width: number; height: number } {
    const size = clampNumber(Math.round(s.size), 4, 512);
    const w = s.kind === "hexagons" ? Math.round(size * Math.sqrt(3)) : size;
    const h = s.kind === "hexagons" ? size * 3 : size;
    const fg = toHexColor(s.foreground);
    const sw = num(clampNumber(s.stroke, 0.25, size / 2), 2);
    const stroke = `fill="none" stroke="${fg}" stroke-width="${sw}" stroke-linecap="square"`;
    const half = size / 2;
    let body: string;
    switch (s.kind) {
        case "dots":
            body = `<circle cx="${half}" cy="${half}" r="${sw}" fill="${fg}"/>`;
            break;
        case "grid":
            body = `<path d="M0 0H${size}M0 0V${size}" ${stroke}/>`;
            break;
        case "diagonal":
            body = `<path d="M${-half} ${half}L${half} ${-half}M0 ${size}L${size} 0M${half} ${size + half}L${size + half} ${half}" ${stroke}/>`;
            break;
        case "cross":
            body = `<path d="M0 ${size}L${size} 0M${-half} ${half}L${half} ${-half}M${half} ${size + half}L${size + half} ${half}M0 0L${size} ${size}M${half} ${-half}L${size + half} ${half}M${-half} ${half}L${half} ${size + half}" ${stroke}/>`;
            break;
        case "rings":
            body = `<circle cx="${half}" cy="${half}" r="${num(size * 0.3, 2)}" ${stroke}/>`;
            break;
        case "triangles":
            body = `<path d="M0 ${size}L${half} 0L${size} ${size}Z" fill="${fg}"/>`;
            break;
        case "hexagons": {
            const r = size;
            const x = w / 2;
            const pts = (cx: number, cy: number) =>
                Array.from({ length: 6 }, (_, i) => {
                    const a = (Math.PI / 3) * i + Math.PI / 6;
                    return `${num(cx + r * Math.cos(a), 2)} ${num(cy + r * Math.sin(a), 2)}`;
                }).join("L");
            body = [`M${pts(x, 0)}Z`, `M${pts(0, h / 2)}Z`, `M${pts(w, h / 2)}Z`, `M${pts(x, h)}Z`].map((d) => `<path d="${d}" ${stroke}/>`).join("");
            break;
        }
        case "waves":
            body = `<path d="M0 ${half}C${size / 4} ${half - size / 4} ${size / 4} ${half - size / 4} ${half} ${half}S${(size * 3) / 4} ${half + size / 4} ${size} ${half}" ${stroke}/>`;
            break;
        case "zigzag":
            body = `<path d="M0 ${num(size * 0.65, 2)}L${half} ${num(size * 0.35, 2)}L${size} ${num(size * 0.65, 2)}" ${stroke} stroke-linejoin="miter"/>`;
            break;
        case "plus-dots": {
            const arm = num(size * 0.15, 2);
            body = `<path d="M${half} ${half}m-${arm} 0h${num(Number(arm) * 2, 2)}M${half} ${half}m0 -${arm}v${num(Number(arm) * 2, 2)}" ${stroke}/>`;
            break;
        }
    }
    const opacity = clampNumber(s.opacity, 0, 1);
    const group = `<g opacity="${num(opacity, 3)}"${s.rotate ? ` transform="rotate(${num(s.rotate, 2)} ${w / 2} ${h / 2})"` : ""}>${body}</g>`;
    const bg = s.background ? `<rect width="${w}" height="${h}" fill="${toHexColor(s.background)}"/>` : "";
    return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${bg}${group}</svg>`, width: w, height: h };
}

// SVG background scenes -----------------------------------------------------

export type SceneKind = "layered-waves" | "stacked-peaks" | "blob-scene" | "circle-scatter" | "low-poly";
export const SCENES: readonly { value: SceneKind; label: string }[] = [
    { value: "layered-waves", label: "Layered waves" },
    { value: "stacked-peaks", label: "Stacked peaks" },
    { value: "blob-scene", label: "Blob scene" },
    { value: "circle-scatter", label: "Circle scatter" },
    { value: "low-poly", label: "Low poly" },
];

export type SceneSettings = { kind: SceneKind; width: number; height: number; seed: number; background: string; from: string; to: string; layers: number; complexity: number };

/** Full-size decorative background as SVG, reproducible from its seed. */
export function sceneSvg(s: SceneSettings) {
    const w = clampNumber(Math.round(s.width), 16, 8192);
    const h = clampNumber(Math.round(s.height), 16, 8192);
    const layers = clampNumber(Math.round(s.layers), 1, 10);
    const points = clampNumber(Math.round(s.complexity), 2, 24);
    const random = seededRandom(s.seed);
    const colors = chroma.scale([toHexColor(s.from), toHexColor(s.to)]).mode("oklch").colors(layers);
    const shapes: string[] = [];
    const n = (v: number) => num(v, 1);

    if (s.kind === "layered-waves" || s.kind === "stacked-peaks") {
        for (let l = 0; l < layers; l++) {
            const baseY = h * (0.35 + (0.55 * (l + 1)) / (layers + 1));
            const amp = h * 0.08;
            const xs = Array.from({ length: points + 1 }, (_, i) => (w * i) / points);
            const ys = xs.map(() => baseY + (random() - 0.5) * 2 * amp);
            let d = `M0 ${n(ys[0])}`;
            if (s.kind === "stacked-peaks") d += xs.slice(1).map((x, i) => `L${n(x)} ${n(ys[i + 1])}`).join("");
            else {
                for (let i = 1; i < xs.length; i++) {
                    const cx = (xs[i - 1] + xs[i]) / 2;
                    d += `C${n(cx)} ${n(ys[i - 1])} ${n(cx)} ${n(ys[i])} ${n(xs[i])} ${n(ys[i])}`;
                }
            }
            shapes.push(`<path d="${d}L${w} ${h}L0 ${h}Z" fill="${colors[l]}"/>`);
        }
    } else if (s.kind === "blob-scene") {
        for (let l = 0; l < layers; l++) {
            const cx = random() * w;
            const cy = random() * h;
            const r = Math.min(w, h) * (0.15 + random() * 0.25);
            shapes.push(`<path d="${blobPath(cx, cy, r, points, random)}" fill="${colors[l]}" opacity="0.9"/>`);
        }
    } else if (s.kind === "circle-scatter") {
        const count = layers * points;
        for (let i = 0; i < count; i++) {
            const r = Math.min(w, h) * (0.02 + random() * 0.12);
            shapes.push(`<circle cx="${n(random() * w)}" cy="${n(random() * h)}" r="${n(r)}" fill="${colors[i % layers]}" opacity="${num(0.35 + random() * 0.55, 2)}"/>`);
        }
    } else {
        // Low poly: jittered grid split into triangles, shaded along the gradient.
        const cols = points;
        const rows = Math.max(2, Math.round((points * h) / w));
        const scale = chroma.scale([toHexColor(s.from), toHexColor(s.to)]).mode("oklch");
        const grid = Array.from({ length: rows + 1 }, (_, y) =>
            Array.from({ length: cols + 1 }, (_, x) => {
                const edgeX = x === 0 || x === cols;
                const edgeY = y === 0 || y === rows;
                return [(x + (edgeX ? 0 : (random() - 0.5) * 0.7)) * (w / cols), (y + (edgeY ? 0 : (random() - 0.5) * 0.7)) * (h / rows)];
            }),
        );
        for (let y = 0; y < rows; y++) {
            for (let x = 0; x < cols; x++) {
                const [a, b, c, d] = [grid[y][x], grid[y][x + 1], grid[y + 1][x + 1], grid[y + 1][x]];
                for (const tri of [[a, b, c], [a, c, d]]) {
                    const mx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3;
                    const my = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
                    const t = clampNumber((mx / w + my / h) / 2 + (random() - 0.5) * 0.08, 0, 1);
                    const color = scale(t).hex("rgb");
                    shapes.push(`<path d="M${tri.map((p) => `${n(p[0])} ${n(p[1])}`).join("L")}Z" fill="${color}" stroke="${color}" stroke-width="0.6"/>`);
                }
            }
        }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${toHexColor(s.background)}"/>${shapes.join("")}</svg>`;
}

function blobPath(cx: number, cy: number, r: number, points: number, random: () => number) {
    const count = Math.max(3, points);
    const pts = Array.from({ length: count }, (_, i) => {
        const a = (Math.PI * 2 * i) / count;
        const rr = r * (0.7 + random() * 0.5);
        return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr];
    });
    // Closed Catmull-Rom spline through the points, as cubic Béziers.
    let d = `M${num(pts[0][0], 1)} ${num(pts[0][1], 1)}`;
    for (let i = 0; i < count; i++) {
        const p0 = pts[(i - 1 + count) % count];
        const p1 = pts[i];
        const p2 = pts[(i + 1) % count];
        const p3 = pts[(i + 2) % count];
        const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
        const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
        d += `C${num(c1[0], 1)} ${num(c1[1], 1)} ${num(c2[0], 1)} ${num(c2[1], 1)} ${num(p2[0], 1)} ${num(p2[1], 1)}`;
    }
    return `${d}Z`;
}

// ------------------------------------------------------------------ syntax highlighting

export type TokenKind = "plain" | "comment" | "string" | "number" | "keyword" | "literal" | "function" | "type" | "property" | "tag" | "attribute" | "punctuation";
export type CodeToken = { kind: TokenKind; text: string };

type LanguageSpec = {
    label: string;
    line?: string[];
    block?: [string, string][];
    quotes: string[];
    keywords: string;
    literals?: string;
    types?: string;
    /** Identifiers followed by ":" are properties (CSS, JSON, YAML). */
    keysBeforeColon?: boolean;
    variablePrefix?: string;
};

const LANGUAGES = {
    typescript: {
        label: "TypeScript / JavaScript",
        line: ["//"],
        block: [["/*", "*/"]],
        quotes: ['"', "'", "`"],
        keywords: "abstract as async await break case catch class const continue debugger default delete do else enum export extends finally for from function get if implements import in instanceof interface let new of private protected public readonly return satisfies set static super switch this throw try type typeof var void while with yield",
        literals: "true false null undefined NaN Infinity",
        types: "string number boolean any unknown never object symbol bigint void Promise Record Array Map Set",
    },
    python: {
        label: "Python",
        line: ["#"],
        quotes: ['"""', "'''", '"', "'"],
        keywords: "and as assert async await break class continue def del elif else except finally for from global if import in is lambda match case nonlocal not or pass raise return try while with yield",
        literals: "True False None self",
        types: "int float str bool list dict set tuple bytes object",
    },
    css: { label: "CSS", block: [["/*", "*/"]], quotes: ['"', "'"], keywords: "@media @import @supports @layer @keyframes @font-face @container @theme !important", literals: "inherit initial unset auto none", keysBeforeColon: true, variablePrefix: "--" },
    html: { label: "HTML", quotes: ['"', "'"], keywords: "" },
    json: { label: "JSON", quotes: ['"'], keywords: "", literals: "true false null", keysBeforeColon: true },
    bash: { label: "Shell", line: ["#"], quotes: ['"', "'"], keywords: "if then else elif fi for in do done while until case esac function return export local readonly echo cd sudo set", literals: "true false", variablePrefix: "$" },
    sql: { label: "SQL", line: ["--"], block: [["/*", "*/"]], quotes: ["'", '"'], keywords: "select from where and or not insert into values update set delete create table alter drop index join left right inner outer on as group by order having limit offset distinct union all case when then else end primary key references default returning with", literals: "null true false", types: "int integer bigint text varchar char boolean date timestamp numeric serial uuid json jsonb" },
    go: { label: "Go", line: ["//"], block: [["/*", "*/"]], quotes: ['"', "'", "`"], keywords: "break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var", literals: "true false nil iota", types: "int int64 int32 uint string bool byte rune float64 error any" },
    rust: { label: "Rust", line: ["//"], block: [["/*", "*/"]], quotes: ['"'], keywords: "as async await break const continue crate else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while dyn", literals: "true false None Some Ok Err", types: "i32 i64 u8 u32 u64 usize f32 f64 bool char str String Vec Option Result Box" },
    swift: { label: "Swift", line: ["//"], block: [["/*", "*/"]], quotes: ['"'], keywords: "actor async await break case catch class continue default defer do else enum extension for func guard if import in init let protocol return self static struct switch throw throws try var where while some any", literals: "true false nil", types: "Int Double String Bool Array Dictionary Optional View" },
} satisfies Record<string, LanguageSpec>;

export type CodeLanguage = keyof typeof LANGUAGES;
export const CODE_LANGUAGES = Object.entries(LANGUAGES).map(([value, spec]) => ({ value: value as CodeLanguage, label: spec.label }));

const IDENTIFIER = {
    css: /^(?:--|@|-)?[A-Za-z_][\w-]*/,
    bash: /^\$?[A-Za-z_]\w*/,
    default: /^[A-Za-z_$][\w$]*/,
};

const wordSets = new Map<string, Set<string>>();
const words = (list: string | undefined, caseless = false) => {
    const key = `${caseless}:${list ?? ""}`;
    let set = wordSets.get(key);
    if (!set) wordSets.set(key, (set = new Set((list ?? "").split(" ").filter(Boolean).map((w) => (caseless ? w.toLowerCase() : w)))));
    return set;
};

/** Tokenize one source string. Never throws; unknown text is plain. */
export function tokenize(source: string, language: CodeLanguage): CodeToken[] {
    if (language === "html") return tokenizeHtml(source);
    const spec: LanguageSpec = LANGUAGES[language];
    const caseless = language === "sql";
    const keywords = words(spec.keywords, caseless);
    const literals = words(spec.literals, caseless);
    const types = words(spec.types, caseless);
    const tokens: CodeToken[] = [];
    const push = (kind: TokenKind, text: string) => {
        const last = tokens[tokens.length - 1];
        if (last && last.kind === kind && (kind === "plain" || kind === "punctuation")) last.text += text;
        else tokens.push({ kind, text });
    };
    let depth = 0;
    let i = 0;
    while (i < source.length) {
        const line = spec.line?.find((l) => source.startsWith(l, i));
        if (line) {
            const end = source.indexOf("\n", i);
            const stop = end < 0 ? source.length : end;
            push("comment", source.slice(i, stop));
            i = stop;
            continue;
        }
        const block = spec.block?.find(([open]) => source.startsWith(open, i));
        if (block) {
            const end = source.indexOf(block[1], i + block[0].length);
            const stop = end < 0 ? source.length : end + block[1].length;
            push("comment", source.slice(i, stop));
            i = stop;
            continue;
        }
        const quote = spec.quotes.find((q) => source.startsWith(q, i));
        if (quote) {
            let j = i + quote.length;
            while (j < source.length && !source.startsWith(quote, j)) {
                if (source[j] === "\\") j++;
                else if (quote.length === 1 && quote !== "`" && source[j] === "\n") break;
                j++;
            }
            const stop = Math.min(source.length, j + quote.length);
            const text = source.slice(i, stop);
            const isKey = spec.keysBeforeColon && /^\s*:/.test(source.slice(stop));
            push(isKey ? "property" : "string", text);
            i = stop;
            continue;
        }
        const ch = source[i];
        if (/\s/.test(ch)) {
            let j = i;
            while (j < source.length && /\s/.test(source[j])) j++;
            push("plain", source.slice(i, j));
            i = j;
            continue;
        }
        const numberMatch = /^(?:0x[\da-f_]+|\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?(?:%|[a-z]+)?|\.\d+(?:[a-z]+|%)?)/i.exec(source.slice(i, i + 64));
        if (numberMatch && !/[\w$]/.test(source[i - 1] ?? "")) {
            push("number", numberMatch[0]);
            i += numberMatch[0].length;
            continue;
        }
        if (language === "css" && ch === "#" && /^#[\da-f]{3,8}\b/i.test(source.slice(i, i + 10)) && depth > 0) {
            const m = /^#[\da-f]{3,8}/i.exec(source.slice(i))!;
            push("number", m[0]);
            i += m[0].length;
            continue;
        }
        const wordMatch = IDENTIFIER[language === "css" || language === "bash" ? language : "default"].exec(source.slice(i, i + 128));
        if (wordMatch) {
            const word = wordMatch[0];
            const after = source.slice(i + word.length);
            const key = caseless ? word.toLowerCase() : word;
            let kind: TokenKind = "plain";
            if (keywords.has(key)) kind = "keyword";
            else if (literals.has(key)) kind = "literal";
            else if (types.has(key)) kind = "type";
            else if (spec.variablePrefix && word.startsWith(spec.variablePrefix)) kind = "property";
            else if (spec.keysBeforeColon && depth > 0 && /^\s*:/.test(after)) kind = "property";
            else if (language === "css" && depth === 0) kind = "tag";
            else if (/^\s*\(/.test(after)) kind = "function";
            else if (/^[A-Z][a-z]/.test(word) && language !== "css") kind = "type";
            push(kind, word);
            i += word.length;
            continue;
        }
        if (ch === "{") depth++;
        if (ch === "}") depth = Math.max(0, depth - 1);
        push("punctuation", ch);
        i++;
    }
    return tokens;
}

function tokenizeHtml(source: string): CodeToken[] {
    const tokens: CodeToken[] = [];
    const re = /<!--[\s\S]*?(?:-->|$)|<\/?[A-Za-z][\w:-]*|\/?>|\s+|[A-Za-z_:][\w:.-]*(?=\s*=)|"[^"]*"?|'[^']*'?|=|[^<>"'=]+|[<>"'=]/g;
    let inTag = false;
    for (const match of source.matchAll(re)) {
        const text = match[0];
        let kind: TokenKind = "plain";
        if (text.startsWith("<!--")) kind = "comment";
        else if (/^<\/?[A-Za-z]/.test(text)) {
            kind = "tag";
            inTag = true;
        } else if (/^\/?>$/.test(text)) {
            kind = "tag";
            inTag = false;
        } else if (inTag && /^["']/.test(text)) kind = "string";
        else if (inTag && /^[A-Za-z_:]/.test(text) && text.trim()) kind = "attribute";
        else if (inTag && text === "=") kind = "punctuation";
        tokens.push({ kind, text });
    }
    return tokens;
}

/** Split tokens into lines (tokens that span newlines are cut at each break). */
export function tokenLines(tokens: readonly CodeToken[]): CodeToken[][] {
    const lines: CodeToken[][] = [[]];
    for (const token of tokens) {
        const parts = token.text.split("\n");
        parts.forEach((part, i) => {
            if (i > 0) lines.push([]);
            if (part) lines[lines.length - 1].push({ kind: token.kind, text: part });
        });
    }
    return lines;
}

export type CodeTheme = { label: string; background: string; foreground: string; lineNumber: string; chrome: string; colors: Partial<Record<TokenKind, string>> };

export const CODE_THEMES: Record<string, CodeTheme> = {
    lagoon: {
        label: "Lagoon (dark)",
        background: "#0b1416",
        foreground: "#d5e4e3",
        lineNumber: "#4b6164",
        chrome: "#132124",
        colors: { comment: "#5f7a7d", string: "#a5e6a1", number: "#f5b679", keyword: "#5eead4", literal: "#f5b679", function: "#7dd3fc", type: "#fcd34d", property: "#c4b5fd", tag: "#5eead4", attribute: "#fcd34d", punctuation: "#8aa3a5" },
    },
    midnight: {
        label: "Midnight (dark)",
        background: "#111827",
        foreground: "#e5e7eb",
        lineNumber: "#4b5563",
        chrome: "#1f2937",
        colors: { comment: "#6b7280", string: "#86efac", number: "#fca5a5", keyword: "#c084fc", literal: "#fca5a5", function: "#93c5fd", type: "#fde68a", property: "#f9a8d4", tag: "#f472b6", attribute: "#fde68a", punctuation: "#9ca3af" },
    },
    paper: {
        label: "Paper (light)",
        background: "#fbfaf7",
        foreground: "#27272a",
        lineNumber: "#a1a1aa",
        chrome: "#efede7",
        colors: { comment: "#8a8f98", string: "#047857", number: "#b45309", keyword: "#7c3aed", literal: "#b45309", function: "#1d4ed8", type: "#a16207", property: "#be185d", tag: "#0f766e", attribute: "#a16207", punctuation: "#52525b" },
    },
    contrast: {
        label: "High contrast",
        background: "#000000",
        foreground: "#ffffff",
        lineNumber: "#9ca3af",
        chrome: "#18181b",
        colors: { comment: "#a3a3a3", string: "#7fffa0", number: "#ffd166", keyword: "#6ee7ff", literal: "#ffd166", function: "#ffffff", type: "#ffb3ff", property: "#ffb3ff", tag: "#6ee7ff", attribute: "#ffd166", punctuation: "#e5e5e5" },
    },
};

// ------------------------------------------------------------------ canvas (browser only)

export function makeCanvas(width: number, height: number) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    return canvas;
}

export function context2d(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("This browser cannot draw on a canvas.");
    return ctx;
}

function stopOffset(at: number, unit: "%" | "px" | "deg", length: number) {
    return clampNumber(unit === "%" ? at / 100 : at / length, 0, 1);
}

function fillGradient(ctx: CanvasRenderingContext2D, layer: Layer, w: number, h: number) {
    let gradient: CanvasGradient;
    let length = 1;
    let unit: "%" | "px" = "%";
    ctx.save();
    if (layer.kind === "linear") {
        const line = linearGradientLine(layer.angle, w, h);
        gradient = ctx.createLinearGradient(line.x0, line.y0, line.x1, line.y1);
        length = line.length;
        unit = layer.unit;
    } else if (layer.kind === "radial") {
        const cx = (layer.at[0] / 100) * w;
        const cy = (layer.at[1] / 100) * h;
        const { rx, ry } = farthestCorner(layer.shape, cx, cy, w, h);
        // Ellipses are circles scaled vertically about the center.
        ctx.translate(cx, cy);
        ctx.scale(1, ry / rx);
        ctx.translate(-cx, -cy);
        // px stops are absolute along the ray; % stops are relative to it (rx).
        const outer = layer.unit === "px" ? Math.max(rx, ...layer.stops.map((s) => s.at)) : rx;
        gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, outer);
        length = outer;
        unit = layer.unit;
    } else {
        gradient = ctx.createConicGradient(((layer.from - 90) * Math.PI) / 180, (layer.at[0] / 100) * w, (layer.at[1] / 100) * h);
    }
    for (const stop of layer.stops) gradient.addColorStop(stopOffset(stop.at, layer.kind === "conic" ? "%" : unit, length), stop.color);
    ctx.fillStyle = gradient;
    // Cover the whole (possibly scaled) area.
    ctx.fillRect(-w * 4, -h * 4, w * 9, h * 9);
    ctx.restore();
}

/** Paint a CSS background model onto a canvas; last layer first, as CSS stacks them. */
export function paintBackground(ctx: CanvasRenderingContext2D, bg: Background, width: number, height: number) {
    ctx.save();
    ctx.fillStyle = cssColor(bg.color);
    ctx.fillRect(0, 0, width, height);
    for (const layer of [...bg.layers].reverse()) {
        if (!layer.size) {
            fillGradient(ctx, layer, width, height);
            continue;
        }
        const [tw, th] = layer.size;
        // Draw the tile at 4× for crisp edges, then repeat it as a pattern.
        const scale = Math.max(1, Math.min(4, Math.floor(2048 / Math.max(tw, th))));
        const tile = makeCanvas(tw * scale, th * scale);
        const tctx = context2d(tile);
        tctx.scale(scale, scale);
        fillGradient(tctx, layer, tw, th);
        const pattern = ctx.createPattern(tile, "repeat");
        if (!pattern) continue;
        const [px, py] = layer.position ?? [0, 0];
        pattern.setTransform(new DOMMatrix().translate(px, py).scale(1 / scale, 1 / scale));
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, width, height);
    }
    ctx.restore();
}

/** Same-origin SVG markup → image, for drawing onto a canvas without tainting it. */
export async function svgImage(svg: string) {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    try {
        const img = new Image();
        img.src = url;
        await img.decode();
        return img;
    } finally {
        URL.revokeObjectURL(url);
    }
}

export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The browser could not encode this image."))), "image/png"));
}

/** Read width and height from a PNG header, rejecting anything that is not PNG. */
export async function pngSize(blob: Blob) {
    const head = new Uint8Array(await blob.slice(0, 24).arrayBuffer());
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (head.length < 24 || signature.some((b, i) => head[i] !== b)) throw new Error("The export is not a valid PNG file.");
    const view = new DataView(head.buffer);
    return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** Encode a canvas as PNG and confirm the file's real dimensions. */
export async function exportPng(canvas: HTMLCanvasElement) {
    const blob = await canvasToPng(canvas);
    const size = await pngSize(blob);
    if (size.width !== canvas.width || size.height !== canvas.height) throw new Error("The exported PNG has unexpected dimensions.");
    return { blob, ...size };
}

export function noiseCanvas(s: NoiseSettings) {
    const size = clampNumber(Math.round(s.size), 8, 2048);
    const canvas = makeCanvas(size, size);
    context2d(canvas).putImageData(new ImageData(noisePixels(s) as Uint8ClampedArray<ArrayBuffer>, size, size), 0, 0);
    return canvas;
}

export async function patternCanvas(tile: { svg: string; width: number; height: number }, width: number, height: number) {
    const canvas = makeCanvas(width, height);
    const ctx = context2d(canvas);
    const image = await svgImage(tile.svg);
    const pattern = ctx.createPattern(image, "repeat");
    if (!pattern) throw new Error("This browser cannot repeat the pattern.");
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return canvas;
}

export async function svgCanvas(svg: string, width: number, height: number) {
    const canvas = makeCanvas(width, height);
    context2d(canvas).drawImage(await svgImage(svg), 0, 0, canvas.width, canvas.height);
    return canvas;
}

// Code card -------------------------------------------------------------------

export type CodeCardSettings = {
    code: string;
    language: CodeLanguage;
    theme: string;
    fontSize: number;
    padding: number;
    lineNumbers: boolean;
    windowChrome: boolean;
    title: string;
    background: Background | null;
    radius: number;
    scale: number;
    tabSize: number;
    fontFamily: string;
};

export const CODE_LIMITS = { maxLines: 400, maxColumns: 240, maxPixels: 40_000_000 };

/** Layout and draw a code card. Returns the canvas at `scale` device pixels per CSS pixel. */
export function drawCodeCard(s: CodeCardSettings): HTMLCanvasElement {
    const theme = CODE_THEMES[s.theme] ?? CODE_THEMES.lagoon;
    const source = s.code.replace(/\r\n?/g, "\n").replace(/\t/g, " ".repeat(clampNumber(s.tabSize, 1, 8))).replace(/\s+$/, "");
    const lines = tokenLines(tokenize(source, s.language));
    if (lines.length > CODE_LIMITS.maxLines) throw new Error(`Code cards fit up to ${CODE_LIMITS.maxLines} lines.`);
    const fontSize = clampNumber(s.fontSize, 8, 40);
    const lineHeight = Math.round(fontSize * 1.6);
    const font = `${fontSize}px ${s.fontFamily}`;
    const measure = context2d(makeCanvas(1, 1));
    measure.font = font;
    const charWidth = measure.measureText("M").width;
    const longest = Math.max(1, ...lines.map((l) => l.reduce((n, t) => n + t.text.length, 0)));
    if (longest > CODE_LIMITS.maxColumns) throw new Error(`Lines are limited to ${CODE_LIMITS.maxColumns} characters. Wrap long lines first.`);
    const gutter = s.lineNumbers ? Math.ceil(String(lines.length).length * charWidth + fontSize * 1.5) : 0;
    const inner = Math.ceil(16 + gutter + Math.max(...lines.map((l) => measure.measureText(l.map((t) => t.text).join("")).width), charWidth * 20) + 16);
    const bar = s.windowChrome ? Math.round(fontSize * 2.6) : 0;
    const cardW = Math.max(inner, s.windowChrome ? 240 : 0);
    const cardH = bar + 16 + lines.length * lineHeight + 16;
    const pad = s.background ? clampNumber(s.padding, 0, 256) : 0;
    const width = cardW + pad * 2;
    const height = cardH + pad * 2;
    const scale = clampNumber(s.scale, 1, 4);
    if (width * height * scale * scale > CODE_LIMITS.maxPixels) throw new Error("This card is too large to export. Lower the scale or shorten the code.");

    const canvas = makeCanvas(width * scale, height * scale);
    const ctx = context2d(canvas);
    ctx.scale(scale, scale);
    if (s.background) paintBackground(ctx, s.background, width, height);

    const radius = clampNumber(s.radius, 0, 32);
    ctx.save();
    if (s.background) {
        ctx.shadowColor = "rgb(0 0 0 / 0.35)";
        ctx.shadowBlur = 40;
        ctx.shadowOffsetY = 16;
    }
    ctx.beginPath();
    ctx.roundRect(pad, pad, cardW, cardH, radius);
    ctx.fillStyle = theme.background;
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(pad, pad, cardW, cardH, radius);
    ctx.clip();
    if (bar) {
        ctx.fillStyle = theme.chrome;
        ctx.fillRect(pad, pad, cardW, bar);
        ["#ff5f57", "#febc2e", "#28c840"].forEach((color, i) => {
            ctx.beginPath();
            ctx.arc(pad + 18 + i * 20, pad + bar / 2, 6, 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.fill();
        });
        if (s.title.trim()) {
            ctx.font = `${Math.round(fontSize * 0.85)}px ${s.fontFamily}`;
            ctx.fillStyle = theme.lineNumber;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(s.title.trim().slice(0, 80), pad + cardW / 2, pad + bar / 2, cardW - 140);
            ctx.textAlign = "left";
        }
    }
    ctx.font = font;
    ctx.textBaseline = "middle";
    lines.forEach((line, row) => {
        const y = pad + bar + 16 + row * lineHeight + lineHeight / 2;
        if (s.lineNumbers) {
            ctx.fillStyle = theme.lineNumber;
            ctx.textAlign = "right";
            ctx.fillText(String(row + 1), pad + 16 + gutter - fontSize, y);
            ctx.textAlign = "left";
        }
        let x = pad + 16 + gutter;
        for (const token of line) {
            ctx.fillStyle = theme.colors[token.kind] ?? theme.foreground;
            ctx.fillText(token.text, x, y);
            x += ctx.measureText(token.text).width;
        }
    });
    ctx.restore();
    return canvas;
}

/** Escape helper reused by the code card HTML export. */
export function codeHtml(s: Pick<CodeCardSettings, "code" | "language" | "theme">) {
    const theme = CODE_THEMES[s.theme] ?? CODE_THEMES.lagoon;
    const spans = tokenize(s.code, s.language)
        .map((t) => {
            const color = theme.colors[t.kind];
            return color ? `<span style="color:${color}">${esc(t.text)}</span>` : esc(t.text);
        })
        .join("");
    return `<pre style="margin:0;padding:16px;background:${theme.background};color:${theme.foreground};font:14px/1.6 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;overflow:auto;border-radius:8px"><code>${spans}</code></pre>`;
}
