// CSS, typography and layout engine for the Wave 4 design tools. Everything
// here is pure: settings in, CSS text or token files out, so the browser
// previews and the copied code always come from the same values.

import chroma from "chroma-js";

// ------------------------------------------------------------------ numbers and colors

/** Round for CSS output: at most `places` decimals, no trailing zeros, no -0. */
export function num(value: number, places = 4): string {
    if (!Number.isFinite(value)) throw new Error("The result is outside the supported range.");
    const rounded = Number(value.toFixed(places));
    return String(rounded === 0 ? 0 : rounded);
}

export function clampNumber(value: number, min: number, max: number) {
    return Math.min(max, Math.max(min, value));
}

/** True when chroma.js can read the color (HEX, RGB, HSL, OKLCH, names). */
export function isColor(input: string) {
    return chroma.valid(input.trim());
}

export function toHexColor(input: string, fallback = "#000000") {
    return isColor(input) ? chroma(input.trim()).hex("rgb") : fallback;
}

/** `rgb(r g b / a)` with the alpha folded in; opaque colors stay hex. */
export function cssColor(input: string, alpha = 1): string {
    const color = chroma(isColor(input) ? input.trim() : "#000000");
    const a = clampNumber(color.alpha() * alpha, 0, 1);
    if (a === 1) return color.hex("rgb");
    const [r, g, b] = color.rgb();
    return `rgb(${r} ${g} ${b} / ${num(a, 3)})`;
}

export function contrastRatio(a: string, b: string) {
    return chroma.contrast(toHexColor(a), toHexColor(b));
}

// ------------------------------------------------------------------ seeded random

/** Small deterministic PRNG (mulberry32): the same seed gives the same sequence everywhere. */
export function seededRandom(seed: number) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function randomSeed() {
    return crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
}

// ------------------------------------------------------------------ design tokens

export type TokenFormat = "css" | "scss" | "json" | "tailwind";
export const TOKEN_FORMATS: readonly { value: TokenFormat; label: string; ext: string; mime: string }[] = [
    { value: "css", label: "CSS variables", ext: "css", mime: "text/css" },
    { value: "scss", label: "SCSS variables", ext: "scss", mime: "text/x-scss" },
    { value: "json", label: "Design tokens JSON (DTCG)", ext: "tokens.json", mime: "application/json" },
    { value: "tailwind", label: "Tailwind v4 @theme", ext: "css", mime: "text/css" },
];

/** Namespaces match Tailwind v4 theme variables, so one name works in every format. */
export type TokenNamespace = "text" | "spacing" | "color" | "radius" | "shadow" | "font" | "container";

export type DtcgValue =
    | { $type: "dimension"; $value: { value: number; unit: "px" | "rem" } }
    | { $type: "color"; $value: { colorSpace: "srgb"; components: [number, number, number]; alpha: number; hex: string } }
    | { $type: "fontFamily"; $value: string[] }
    | { $type?: undefined; $value: string };

export type Token = { name: string; css: string; dtcg?: DtcgValue; description?: string };
export type TokenSet = { namespace: TokenNamespace; tokens: Token[] };

export function dimensionToken(name: string, px: number, unit: "px" | "rem", root = 16): Token {
    const value = unit === "rem" ? Number(num(px / root)) : Number(num(px, 2));
    return { name, css: `${value}${unit}`, dtcg: { $type: "dimension", $value: { value, unit } } };
}

export function colorToken(name: string, color: string): Token {
    const c = chroma(toHexColor(color));
    const [r, g, b] = c.rgb();
    return {
        name,
        css: c.hex("rgb"),
        dtcg: {
            $type: "color",
            $value: { colorSpace: "srgb", components: [r, g, b].map((v) => Number(num(v / 255))) as [number, number, number], alpha: 1, hex: c.hex("rgb") },
        },
    };
}

export function tokenName(input: string) {
    return input.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "token";
}

function dtcgEntry(token: Token) {
    const entry: Record<string, unknown> = token.dtcg ? { ...token.dtcg } : { $value: token.css };
    if (!token.dtcg?.$type) delete entry.$type;
    if (token.description) entry.$description = token.description;
    return entry;
}

export function exportTokens(sets: readonly TokenSet[], format: TokenFormat): string {
    const lines = sets.flatMap((set) => set.tokens.map((t) => ({ name: `${set.namespace}-${tokenName(t.name)}`, css: t.css })));
    switch (format) {
        case "css":
            return `:root {\n${lines.map((l) => `  --${l.name}: ${l.css};`).join("\n")}\n}\n`;
        case "tailwind":
            return `@import "tailwindcss";\n\n@theme {\n${lines.map((l) => `  --${l.name}: ${l.css};`).join("\n")}\n}\n`;
        case "scss":
            return `${lines.map((l) => `$${l.name}: ${l.css};`).join("\n")}\n`;
        case "json": {
            const root: Record<string, Record<string, unknown>> = {};
            for (const set of sets) {
                const group = (root[set.namespace] ??= {});
                for (const token of set.tokens) group[tokenName(token.name)] = dtcgEntry(token);
            }
            return `${JSON.stringify(root, null, 2)}\n`;
        }
    }
}

// ------------------------------------------------------------------ gradients and background layers

export type Stop = { color: string; at: number };
export type LayerUnit = "%" | "px";

/**
 * One CSS background layer. The CSS text and the canvas painter both read this
 * model, so a PNG export matches the copied CSS.
 */
export type Layer =
    | { kind: "linear"; angle: number; stops: Stop[]; unit: LayerUnit; size?: [number, number]; position?: [number, number] }
    | {
          kind: "radial";
          shape: "circle" | "ellipse";
          /** Center in % of the tile. */
          at: [number, number];
          stops: Stop[];
          unit: LayerUnit;
          size?: [number, number];
          position?: [number, number];
      }
    | { kind: "conic"; from: number; at: [number, number]; stops: Stop[]; size?: [number, number]; position?: [number, number] };

export type Background = { color: string; layers: Layer[] };

function stopList(stops: readonly Stop[], unit: string) {
    return stops.map((s) => `${cssColor(s.color)} ${num(s.at, 2)}${unit}`).join(", ");
}

export function layerCss(layer: Layer): string {
    switch (layer.kind) {
        case "linear":
            return `linear-gradient(${num(layer.angle, 2)}deg, ${stopList(layer.stops, layer.unit)})`;
        case "radial":
            return `radial-gradient(${layer.shape} at ${num(layer.at[0], 2)}% ${num(layer.at[1], 2)}%, ${stopList(layer.stops, layer.unit)})`;
        case "conic":
            return `conic-gradient(from ${num(layer.from, 2)}deg at ${num(layer.at[0], 2)}% ${num(layer.at[1], 2)}%, ${stopList(layer.stops, "%")})`;
    }
}

/** CSS declarations for a background; first layer paints on top, as in CSS. */
export function backgroundCss(bg: Background): string {
    const lines = [`background-color: ${cssColor(bg.color)};`];
    if (bg.layers.length) {
        lines.push(`background-image:\n    ${bg.layers.map(layerCss).join(",\n    ")};`);
        if (bg.layers.some((l) => l.size)) {
            lines.push(`background-size: ${bg.layers.map((l) => (l.size ? `${num(l.size[0], 2)}px ${num(l.size[1], 2)}px` : "auto")).join(", ")};`);
        }
        if (bg.layers.some((l) => l.position)) {
            lines.push(`background-position: ${bg.layers.map((l) => (l.position ? `${num(l.position[0], 2)}px ${num(l.position[1], 2)}px` : "0 0")).join(", ")};`);
        }
    }
    return lines.join("\n");
}

/** Inline style object for previews built from the same layers. */
export function backgroundStyle(bg: Background): Record<string, string> {
    const style: Record<string, string> = { backgroundColor: cssColor(bg.color) };
    if (bg.layers.length) {
        style.backgroundImage = bg.layers.map(layerCss).join(", ");
        if (bg.layers.some((l) => l.size)) style.backgroundSize = bg.layers.map((l) => (l.size ? `${l.size[0]}px ${l.size[1]}px` : "auto")).join(", ");
        if (bg.layers.some((l) => l.position)) style.backgroundPosition = bg.layers.map((l) => (l.position ? `${l.position[0]}px ${l.position[1]}px` : "0 0")).join(", ");
    }
    return style;
}

/** CSS gradient line for a w×h box: start and end points along `angle` (0deg points up). */
export function linearGradientLine(angle: number, w: number, h: number) {
    const rad = (angle * Math.PI) / 180;
    const dx = Math.sin(rad);
    const dy = -Math.cos(rad);
    const length = Math.abs(w * dx) + Math.abs(h * dy);
    const cx = w / 2;
    const cy = h / 2;
    return { x0: cx - (dx * length) / 2, y0: cy - (dy * length) / 2, x1: cx + (dx * length) / 2, y1: cy + (dy * length) / 2, length };
}

/** farthest-corner radii for a radial gradient centred at (cx, cy) in a w×h box. */
export function farthestCorner(shape: "circle" | "ellipse", cx: number, cy: number, w: number, h: number) {
    if (shape === "circle") {
        const r = Math.max(Math.hypot(cx, cy), Math.hypot(w - cx, cy), Math.hypot(cx, h - cy), Math.hypot(w - cx, h - cy));
        return { rx: r, ry: r };
    }
    const sx = Math.max(cx, w - cx);
    const sy = Math.max(cy, h - cy);
    return { rx: Math.max(Math.SQRT2 * sx, 0.0001), ry: Math.max(Math.SQRT2 * sy, 0.0001) };
}

// Gradient generator ---------------------------------------------------

export type GradientSettings = {
    kind: "linear" | "radial" | "conic";
    angle: number;
    shape: "circle" | "ellipse";
    at: [number, number];
    stops: Stop[];
};

export function sortStops(stops: readonly Stop[]) {
    return [...stops].sort((a, b) => a.at - b.at).map((s) => ({ ...s, at: clampNumber(s.at, 0, 100) }));
}

export function gradientLayer(g: GradientSettings): Layer {
    const stops = sortStops(g.stops);
    if (stops.length < 2) throw new Error("A gradient needs at least two color stops.");
    if (g.kind === "linear") return { kind: "linear", angle: g.angle, stops, unit: "%" };
    if (g.kind === "radial") return { kind: "radial", shape: g.shape, at: g.at, stops, unit: "%" };
    return { kind: "conic", from: g.angle, at: g.at, stops };
}

/** Palette tokens for the stops of a gradient (or any color list). */
export function paletteTokens(colors: readonly string[], prefix = "stop"): TokenSet {
    return { namespace: "color", tokens: colors.map((c, i) => colorToken(`${prefix}-${i + 1}`, c)) };
}

// Mesh gradient ----------------------------------------------------------

export type MeshPoint = { x: number; y: number; color: string; spread: number };

export function meshBackground(base: string, points: readonly MeshPoint[]): Background {
    return {
        color: base,
        layers: points.map((p) => ({
            kind: "radial" as const,
            shape: "ellipse" as const,
            at: [clampNumber(p.x, 0, 100), clampNumber(p.y, 0, 100)] as [number, number],
            unit: "%" as const,
            // Same color fading to its own transparent value avoids gray fringes.
            stops: [
                { color: toHexColor(p.color), at: 0 },
                { color: chroma(toHexColor(p.color)).alpha(0).css(), at: clampNumber(p.spread, 1, 100) },
            ],
        })),
    };
}

export function randomMesh(seed: number, colors: readonly string[], count = 5): MeshPoint[] {
    const random = seededRandom(seed);
    return Array.from({ length: count }, (_, i) => ({
        x: Math.round(random() * 100),
        y: Math.round(random() * 100),
        color: colors[i % colors.length],
        spread: Math.round(45 + random() * 35),
    }));
}

// CSS patterns -------------------------------------------------------------

export type CssPatternKind = "stripes" | "diagonal-stripes" | "checkerboard" | "polka-dots" | "grid" | "zigzag" | "triangles" | "plaid";
export const CSS_PATTERNS: readonly { value: CssPatternKind; label: string }[] = [
    { value: "stripes", label: "Vertical stripes" },
    { value: "diagonal-stripes", label: "Diagonal stripes" },
    { value: "checkerboard", label: "Checkerboard" },
    { value: "polka-dots", label: "Polka dots" },
    { value: "grid", label: "Grid lines" },
    { value: "zigzag", label: "Zigzag" },
    { value: "triangles", label: "Triangles" },
    { value: "plaid", label: "Plaid" },
];

export type CssPatternSettings = { kind: CssPatternKind; size: number; foreground: string; background: string; thickness: number; opacity: number };

/** Pure CSS gradient patterns built from repeating background tiles. */
export function cssPattern({ kind, size: rawSize, foreground, background, thickness: rawThickness, opacity }: CssPatternSettings): Background {
    const s = clampNumber(Math.round(rawSize), 4, 400);
    const fg = cssColor(foreground, clampNumber(opacity, 0, 1));
    const clear = chroma(toHexColor(foreground)).alpha(0).css();
    const t = clampNumber(rawThickness, 1, s / 2);
    const tile: [number, number] = [s, s];
    const hard = (color: string, from: number, to: number): Stop[] => [
        { color, at: from },
        { color, at: to },
    ];
    switch (kind) {
        case "stripes":
            return { color: background, layers: [{ kind: "linear", angle: 90, unit: "px", size: tile, stops: [...hard(fg, 0, t), ...hard(clear, t, s)] }] };
        case "diagonal-stripes": {
            // In a square 45° tile the gradient line is s·√2 long and holds two stripe periods.
            const period = s / Math.SQRT2;
            const a = (50 * clampNumber(t, 1, period)) / period;
            return {
                color: background,
                layers: [{ kind: "linear", angle: 45, unit: "%", size: tile, stops: [...hard(fg, 0, a), ...hard(clear, a, 50), ...hard(fg, 50, 50 + a), ...hard(clear, 50 + a, 100)] }],
            };
        }
        case "checkerboard":
            return {
                color: background,
                layers: [{ kind: "conic", from: 0, at: [50, 50], size: tile, stops: [...hard(fg, 0, 25), ...hard(clear, 25, 50), ...hard(fg, 50, 75), ...hard(clear, 75, 100)] }],
            };
        case "polka-dots": {
            const r = clampNumber(t, 1, s / 2);
            return {
                color: background,
                layers: [{ kind: "radial", shape: "circle", at: [50, 50], unit: "px", size: tile, stops: [...hard(fg, 0, r), { color: clear, at: r }] }],
            };
        }
        case "grid":
            return {
                color: background,
                layers: [
                    { kind: "linear", angle: 0, unit: "px", size: tile, stops: [...hard(fg, 0, t), ...hard(clear, t, s)] },
                    { kind: "linear", angle: 90, unit: "px", size: tile, stops: [...hard(fg, 0, t), ...hard(clear, t, s)] },
                ],
            };
        case "zigzag": {
            const half = s / 2;
            return {
                color: background,
                layers: [
                    { kind: "linear", angle: 135, unit: "%", size: [s, s], position: [half, 0], stops: [...hard(fg, 0, 25), ...hard(clear, 25, 100)] },
                    { kind: "linear", angle: 225, unit: "%", size: [s, s], position: [half, 0], stops: [...hard(fg, 0, 25), ...hard(clear, 25, 100)] },
                    { kind: "linear", angle: 315, unit: "%", size: [s, s], stops: [...hard(fg, 0, 25), ...hard(clear, 25, 100)] },
                    { kind: "linear", angle: 45, unit: "%", size: [s, s], stops: [...hard(fg, 0, 25), ...hard(clear, 25, 100)] },
                ],
            };
        }
        case "triangles":
            return {
                color: background,
                layers: [{ kind: "linear", angle: 45, unit: "%", size: tile, stops: [...hard(fg, 0, 50), ...hard(clear, 50, 100)] }],
            };
        case "plaid": {
            const soft = cssColor(foreground, clampNumber(opacity, 0, 1) * 0.5);
            return {
                color: background,
                layers: [
                    { kind: "linear", angle: 0, unit: "px", size: tile, stops: [...hard(soft, 0, t * 2), ...hard(clear, t * 2, s)] },
                    { kind: "linear", angle: 90, unit: "px", size: tile, stops: [...hard(soft, 0, t * 2), ...hard(clear, t * 2, s)] },
                    { kind: "linear", angle: 90, unit: "px", size: tile, position: [t * 4, 0], stops: [...hard(fg, 0, t / 2), ...hard(clear, t / 2, s)] },
                ],
            };
        }
    }
}

// ------------------------------------------------------------------ shadows

export type ShadowLayer = { x: number; y: number; blur: number; spread: number; color: string; opacity: number; inset: boolean };

export function boxShadowCss(layers: readonly ShadowLayer[]): string {
    if (!layers.length) return "none";
    return layers
        .map((l) => `${l.inset ? "inset " : ""}${num(l.x, 2)}px ${num(l.y, 2)}px ${num(Math.max(0, l.blur), 2)}px ${num(l.spread, 2)}px ${cssColor(l.color, l.opacity)}`)
        .join(", ");
}

export type TextShadowLayer = { x: number; y: number; blur: number; color: string; opacity: number };

export function textShadowCss(layers: readonly TextShadowLayer[]): string {
    if (!layers.length) return "none";
    return layers.map((l) => `${num(l.x, 2)}px ${num(l.y, 2)}px ${num(Math.max(0, l.blur), 2)}px ${cssColor(l.color, l.opacity)}`).join(", ");
}

export const SHADOW_PRESETS: Record<string, ShadowLayer[]> = {
    Soft: [
        { x: 0, y: 1, blur: 2, spread: 0, color: "#000000", opacity: 0.06, inset: false },
        { x: 0, y: 4, blur: 12, spread: -2, color: "#000000", opacity: 0.1, inset: false },
    ],
    Raised: [
        { x: 0, y: 10, blur: 15, spread: -3, color: "#000000", opacity: 0.1, inset: false },
        { x: 0, y: 4, blur: 6, spread: -4, color: "#000000", opacity: 0.1, inset: false },
    ],
    Floating: [{ x: 0, y: 25, blur: 50, spread: -12, color: "#000000", opacity: 0.25, inset: false }],
    Sharp: [{ x: 6, y: 6, blur: 0, spread: 0, color: "#0d9488", opacity: 1, inset: false }],
    Inset: [{ x: 0, y: 2, blur: 4, spread: 0, color: "#000000", opacity: 0.12, inset: true }],
};

export const TEXT_SHADOW_PRESETS: Record<string, TextShadowLayer[]> = {
    Subtle: [{ x: 0, y: 1, blur: 2, color: "#000000", opacity: 0.25 }],
    Glow: [
        { x: 0, y: 0, blur: 8, color: "#2dd4bf", opacity: 0.9 },
        { x: 0, y: 0, blur: 24, color: "#2dd4bf", opacity: 0.6 },
    ],
    Retro: [
        { x: 3, y: 3, blur: 0, color: "#0d9488", opacity: 1 },
        { x: 6, y: 6, blur: 0, color: "#f59e0b", opacity: 1 },
    ],
    Outline: [
        { x: -1, y: -1, blur: 0, color: "#000000", opacity: 1 },
        { x: 1, y: -1, blur: 0, color: "#000000", opacity: 1 },
        { x: -1, y: 1, blur: 0, color: "#000000", opacity: 1 },
        { x: 1, y: 1, blur: 0, color: "#000000", opacity: 1 },
    ],
};

// ------------------------------------------------------------------ border radius and blobs

export type Corner = { x: number; y: number };
export type Radius = { unit: "px" | "%"; corners: [Corner, Corner, Corner, Corner] };

/** Shortest border-radius value for top-left, top-right, bottom-right, bottom-left. */
export function borderRadiusCss({ unit, corners }: Radius): string {
    const xs = corners.map((c) => `${num(Math.max(0, c.x), 2)}${unit}`);
    const ys = corners.map((c) => `${num(Math.max(0, c.y), 2)}${unit}`);
    const short = (v: string[]) => {
        const [a, b, c, d] = v;
        if (b === d) {
            if (a === c) return a === b ? [a] : [a, b];
            return [a, b, c];
        }
        return v;
    };
    const x = short(xs).join(" ");
    const y = short(ys).join(" ");
    return x === y ? x : `${x} / ${y}`;
}

/** Organic blob drawn with eight-value border-radius; edges meet so the shape stays closed. */
export function blobRadius(seed: number, variance: number): Radius {
    const random = seededRandom(seed);
    const spread = clampNumber(variance, 0, 100) / 100;
    const pick = () => Math.round(50 + (random() - 0.5) * 60 * spread);
    const [top, right, bottom, left] = [pick(), pick(), pick(), pick()];
    return {
        unit: "%",
        corners: [
            { x: top, y: left },
            { x: 100 - top, y: right },
            { x: 100 - bottom, y: 100 - right },
            { x: bottom, y: 100 - left },
        ],
    };
}

export function blobKeyframes(name: string, shapes: readonly Radius[]) {
    const steps = shapes.length > 1 ? [...shapes, shapes[0]] : shapes;
    const frames = steps.map((shape, i) => `  ${num((i / Math.max(1, steps.length - 1)) * 100, 2)}% { border-radius: ${borderRadiusCss(shape)}; }`);
    return `@keyframes ${tokenName(name)} {\n${frames.join("\n")}\n}`;
}

// ------------------------------------------------------------------ fluid values (clamp)

export type FluidInput = {
    /** Smallest and largest value in px. */
    minSize: number;
    maxSize: number;
    /** Viewport widths in px where the value stops changing. */
    minViewport: number;
    maxViewport: number;
    root: number;
    unit: "rem" | "px";
};

export type Fluid = { css: string; slope: number; intercept: number; preferred: string; at: (viewport: number) => number; warnings: string[] };

export function fluidClamp(input: FluidInput): Fluid {
    const { minSize, maxSize, minViewport, maxViewport, root, unit } = input;
    if (![minSize, maxSize, minViewport, maxViewport, root].every(Number.isFinite)) throw new Error("Enter numbers for every field.");
    if (minSize <= 0 || maxSize <= 0) throw new Error("Sizes must be greater than zero.");
    if (root <= 0) throw new Error("Root font size must be greater than zero.");
    if (maxViewport <= minViewport) throw new Error("The maximum viewport must be wider than the minimum viewport.");

    const slope = (maxSize - minSize) / (maxViewport - minViewport);
    const intercept = minSize - slope * minViewport;
    const len = (px: number) => (unit === "rem" ? `${num(px / root)}rem` : `${num(px, 2)}px`);
    const vw = num(slope * 100);
    const preferred = Number(vw) === 0 ? len(intercept) : `${len(intercept)} ${Number(vw) < 0 ? "-" : "+"} ${num(Math.abs(slope * 100))}vw`;
    const lower = Math.min(minSize, maxSize);
    const upper = Math.max(minSize, maxSize);
    const css = minSize === maxSize ? len(minSize) : `clamp(${len(lower)}, ${preferred}, ${len(upper)})`;
    const warnings: string[] = [];
    if (unit === "px") warnings.push("Pixel bounds ignore the reader’s browser font size. Use rem so text scales with their settings.");
    if (upper / lower > 2.5) warnings.push("The largest size is more than 2.5× the smallest. At 200% browser zoom the text may not reach double size (WCAG 1.4.4); test zoom or narrow the range.");
    return { css, slope, intercept, preferred, at: (v) => clampNumber(intercept + slope * v, lower, upper), warnings };
}

// ------------------------------------------------------------------ type scale

export const SCALE_RATIOS: readonly { value: number; label: string }[] = [
    { value: 1.067, label: "Minor second (1.067)" },
    { value: 1.125, label: "Major second (1.125)" },
    { value: 1.2, label: "Minor third (1.2)" },
    { value: 1.25, label: "Major third (1.25)" },
    { value: 1.333, label: "Perfect fourth (1.333)" },
    { value: 1.414, label: "Augmented fourth (1.414)" },
    { value: 1.5, label: "Perfect fifth (1.5)" },
    { value: 1.618, label: "Golden ratio (1.618)" },
];

export type TypeScaleInput = {
    base: number;
    ratio: number;
    stepsUp: number;
    stepsDown: number;
    unit: "rem" | "px";
    root: number;
    /** When set, each step becomes a clamp() between this scale and the main one. */
    fluid?: { base: number; ratio: number; minViewport: number; maxViewport: number };
};

export type TypeStep = { step: number; name: string; px: number; maxPx?: number; css: string };

const STEP_NAMES: Record<number, string> = { [-3]: "2xs", [-2]: "xs", [-1]: "sm", 0: "base", 1: "lg", 2: "xl", 3: "2xl", 4: "3xl", 5: "4xl", 6: "5xl", 7: "6xl", 8: "7xl" };

export function typeScale(input: TypeScaleInput): TypeStep[] {
    const { base, ratio, unit, root } = input;
    if (!(base > 0 && base <= 200)) throw new Error("Base size must be between 0 and 200 px.");
    if (!(ratio > 1 && ratio <= 3)) throw new Error("Ratio must be greater than 1 and at most 3.");
    if (!(root > 0)) throw new Error("Root font size must be greater than zero.");
    const up = clampNumber(Math.round(input.stepsUp), 0, 8);
    const down = clampNumber(Math.round(input.stepsDown), 0, 3);
    const steps: TypeStep[] = [];
    for (let step = up; step >= -down; step--) {
        const px = base * ratio ** step;
        const name = STEP_NAMES[step] ?? `step-${step}`;
        if (input.fluid) {
            const maxPx = input.fluid.base * input.fluid.ratio ** step;
            const fluid = fluidClamp({ minSize: px, maxSize: maxPx, minViewport: input.fluid.minViewport, maxViewport: input.fluid.maxViewport, root, unit });
            steps.push({ step, name, px, maxPx, css: fluid.css });
        } else {
            steps.push({ step, name, px, css: unit === "rem" ? `${num(px / root)}rem` : `${num(px, 2)}px` });
        }
    }
    return steps;
}

export function typeScaleTokens(steps: readonly TypeStep[], unit: "rem" | "px", root: number): TokenSet {
    return {
        namespace: "text",
        tokens: steps.map((s) => (s.maxPx === undefined ? dimensionToken(s.name, s.px, unit, root) : { name: s.name, css: s.css, description: `Fluid from ${num(s.px, 2)}px to ${num(s.maxPx, 2)}px` })),
    };
}

// ------------------------------------------------------------------ spacing

export type SpacingMethod = "linear" | "geometric" | "fibonacci";
export type SpacingInput = { base: number; method: SpacingMethod; ratio: number; count: number; unit: "rem" | "px"; root: number };
export type SpacingStep = { name: string; px: number; css: string; multiplier: number };

const LINEAR_MULTIPLIERS = [0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 40];
const FIBONACCI = [1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233];
const SIZE_NAMES = ["3xs", "2xs", "xs", "sm", "md", "lg", "xl", "2xl", "3xl", "4xl", "5xl", "6xl"];

export function spacingScale({ base, method, ratio, count, unit, root }: SpacingInput): SpacingStep[] {
    if (!(base > 0 && base <= 64)) throw new Error("Base unit must be between 0 and 64 px.");
    const n = clampNumber(Math.round(count), 3, method === "linear" ? LINEAR_MULTIPLIERS.length : SIZE_NAMES.length);
    const css = (px: number) => (unit === "rem" ? `${num(px / root)}rem` : `${num(px, 2)}px`);
    if (method === "linear") {
        return LINEAR_MULTIPLIERS.slice(0, n).map((m) => ({ name: num(m * 4, 2).replace(".", "_"), px: base * m, css: css(base * m), multiplier: m }));
    }
    // Named sizes with "md" anchored at the base unit × 4 (a typical 16px gap for a 4px grid).
    const anchor = 4;
    if (method === "geometric" && !(ratio > 1 && ratio <= 3)) throw new Error("Ratio must be greater than 1 and at most 3.");
    const multipliers = method === "geometric" ? SIZE_NAMES.map((_, i) => 4 * ratio ** (i - anchor)) : FIBONACCI;
    return SIZE_NAMES.slice(0, n).map((name, i) => {
        const px = Math.round(base * multipliers[i] * 100) / 100;
        return { name, px, css: css(px), multiplier: px / base };
    });
}

export function spacingTokens(steps: readonly SpacingStep[], unit: "rem" | "px", root: number): TokenSet {
    return { namespace: "spacing", tokens: steps.map((s) => dimensionToken(s.name, s.px, unit, root)) };
}

// ------------------------------------------------------------------ layout grid

export type GridInput = { container: number; columns: number; gutter: number; margin: number };

export function layoutGrid({ container, columns, gutter, margin }: GridInput) {
    if (!(container > 0 && container <= 10000)) throw new Error("Container width must be between 1 and 10,000 px.");
    if (!Number.isInteger(columns) || columns < 1 || columns > 48) throw new Error("Columns must be a whole number from 1 to 48.");
    if (gutter < 0 || margin < 0) throw new Error("Gutter and margin cannot be negative.");
    const content = container - margin * 2;
    const column = (content - gutter * (columns - 1)) / columns;
    if (column <= 0) throw new Error("The gutters and margins are wider than the container.");
    const spans = Array.from({ length: columns }, (_, i) => ({ span: i + 1, px: column * (i + 1) + gutter * i }));
    const css = [
        ".grid {",
        "  display: grid;",
        `  grid-template-columns: repeat(${columns}, minmax(0, 1fr));`,
        `  column-gap: ${num(gutter, 2)}px;`,
        `  max-width: ${num(container, 2)}px;`,
        `  padding-inline: ${num(margin, 2)}px;`,
        "  margin-inline: auto;",
        "  box-sizing: border-box;",
        "}",
        "",
        `.span-${Math.ceil(columns / 2)} { grid-column: span ${Math.ceil(columns / 2)}; }`,
    ].join("\n");
    return { content, column, spans, css, columnPercent: (column / content) * 100, gutterPercent: (gutter / content) * 100 };
}

// ------------------------------------------------------------------ button

export type ButtonSettings = {
    label: string;
    background: string;
    color: string;
    paddingX: number;
    paddingY: number;
    radius: number;
    fontSize: number;
    fontWeight: number;
    borderWidth: number;
    borderColor: string;
    shadow: "none" | "sm" | "md" | "lg";
    hover: "darken" | "lighten" | "lift";
    uppercase: boolean;
};

const BUTTON_SHADOWS = { none: "none", sm: "0 1px 2px rgb(0 0 0 / 0.08)", md: "0 4px 10px -2px rgb(0 0 0 / 0.18)", lg: "0 10px 24px -6px rgb(0 0 0 / 0.28)" };

export function buttonStates(s: ButtonSettings) {
    const bg = chroma(toHexColor(s.background));
    const hoverBg = s.hover === "lighten" ? bg.brighten(0.5) : s.hover === "darken" ? bg.darken(0.5) : bg;
    return {
        base: bg.hex("rgb"),
        hover: hoverBg.hex("rgb"),
        active: bg.darken(0.8).hex("rgb"),
        ring: bg.alpha(0.45).css(),
        contrast: chroma.contrast(bg, toHexColor(s.color)),
        hoverContrast: chroma.contrast(hoverBg, toHexColor(s.color)),
    };
}

export function buttonCss(s: ButtonSettings, className = "button"): string {
    const state = buttonStates(s);
    const cls = tokenName(className);
    const lines = [
        `.${cls} {`,
        "  display: inline-flex;",
        "  align-items: center;",
        "  justify-content: center;",
        "  gap: 0.5em;",
        `  padding: ${num(s.paddingY, 2)}px ${num(s.paddingX, 2)}px;`,
        "  font-family: inherit;",
        `  font-size: ${num(s.fontSize, 2)}px;`,
        `  font-weight: ${s.fontWeight};`,
        "  line-height: 1.2;",
        ...(s.uppercase ? ["  text-transform: uppercase;", "  letter-spacing: 0.04em;"] : []),
        `  color: ${toHexColor(s.color)};`,
        `  background: ${state.base};`,
        `  border: ${s.borderWidth > 0 ? `${num(s.borderWidth, 2)}px solid ${toHexColor(s.borderColor)}` : "0"};`,
        `  border-radius: ${num(s.radius, 2)}px;`,
        `  box-shadow: ${BUTTON_SHADOWS[s.shadow]};`,
        "  cursor: pointer;",
        "  transition: background-color 150ms ease, box-shadow 150ms ease, transform 150ms ease;",
        "}",
        `.${cls}:hover {`,
        `  background: ${state.hover};`,
        ...(s.hover === "lift" ? ["  transform: translateY(-2px);", `  box-shadow: ${BUTTON_SHADOWS.lg};`] : []),
        "}",
        `.${cls}:active {`,
        `  background: ${state.active};`,
        "  transform: translateY(1px);",
        "}",
        `.${cls}:focus-visible {`,
        `  outline: 3px solid ${state.ring};`,
        "  outline-offset: 2px;",
        "}",
        `.${cls}:disabled {`,
        "  opacity: 0.5;",
        "  cursor: not-allowed;",
        "}",
        "@media (prefers-reduced-motion: reduce) {",
        `  .${cls} { transition: none; }`,
        "}",
    ];
    return lines.join("\n");
}

// ------------------------------------------------------------------ font pairing

export type FontStack = { name: string; stack: string; category: "serif" | "sans-serif" | "monospace" | "display" };

/** System and commonly installed families only: no network font loading. */
export const FONT_STACKS: readonly FontStack[] = [
    { name: "System UI", stack: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif', category: "sans-serif" },
    { name: "Humanist", stack: 'Seravek, "Gill Sans Nova", Ubuntu, Calibri, "DejaVu Sans", source-sans-pro, sans-serif', category: "sans-serif" },
    { name: "Geometric", stack: 'Avenir, Montserrat, Corbel, "URW Gothic", source-sans-pro, sans-serif', category: "sans-serif" },
    { name: "Neo-grotesque", stack: 'Inter, Roboto, "Helvetica Neue", "Arial Nova", "Nimbus Sans", Arial, sans-serif', category: "sans-serif" },
    { name: "Classical humanist", stack: 'Optima, Candara, "Noto Sans", source-sans-pro, sans-serif', category: "sans-serif" },
    { name: "Transitional", stack: 'Charter, "Bitstream Charter", "Sitka Text", Cambria, serif', category: "serif" },
    { name: "Old style", stack: '"Iowan Old Style", "Palatino Linotype", "URW Palladio L", P052, serif', category: "serif" },
    { name: "Didone", stack: 'Didot, "Bodoni MT", "Noto Serif Display", "URW Palladio L", P052, Sylfaen, serif', category: "serif" },
    { name: "Slab serif", stack: 'Rockwell, "Rockwell Nova", "Roboto Slab", "DejaVu Serif", "Sitka Small", serif', category: "serif" },
    { name: "Antique", stack: 'Superclarendon, "Bookman Old Style", "URW Bookman", "URW Bookman L", "Georgia Pro", Georgia, serif', category: "serif" },
    { name: "Industrial", stack: 'Bahnschrift, "DIN Alternate", "Franklin Gothic Medium", "Nimbus Sans Narrow", sans-serif-condensed, sans-serif', category: "display" },
    { name: "Rounded", stack: 'ui-rounded, "Hiragino Maru Gothic ProN", Quicksand, Comfortaa, Manjari, "Arial Rounded MT", "Arial Rounded MT Bold", Calibri, source-sans-pro, sans-serif', category: "display" },
    { name: "Monospace code", stack: 'ui-monospace, "Cascadia Code", "Source Code Pro", Menlo, Consolas, "DejaVu Sans Mono", monospace', category: "monospace" },
];

export const FONT_PAIRINGS: readonly { heading: string; body: string; why: string }[] = [
    { heading: "Didone", body: "Neo-grotesque", why: "High-contrast serif headings over a neutral sans: editorial and calm." },
    { heading: "Transitional", body: "Humanist", why: "Readable serif voice with a warm sans for long text." },
    { heading: "Geometric", body: "Old style", why: "Crisp geometric headings with a bookish body for essays." },
    { heading: "Slab serif", body: "System UI", why: "Sturdy slab headings, native UI body that loads instantly." },
    { heading: "Industrial", body: "Transitional", why: "Condensed display headings with a sturdy serif body." },
    { heading: "Rounded", body: "System UI", why: "Friendly rounded headings for product and onboarding screens." },
    { heading: "Neo-grotesque", body: "Neo-grotesque", why: "One family, contrast from weight and size alone." },
    { heading: "Antique", body: "Classical humanist", why: "Warm, vintage headings with an open sans body." },
];

export function fontPairingCss(heading: FontStack, body: FontStack, headingWeight: number, bodySize: number, lineHeight: number) {
    return [
        ":root {",
        `  --font-heading: ${heading.stack};`,
        `  --font-body: ${body.stack};`,
        "}",
        "body {",
        "  font-family: var(--font-body);",
        `  font-size: ${num(bodySize / 16)}rem;`,
        `  line-height: ${num(lineHeight, 2)};`,
        "}",
        "h1, h2, h3, h4 {",
        "  font-family: var(--font-heading);",
        `  font-weight: ${headingWeight};`,
        "  line-height: 1.15;",
        "  text-wrap: balance;",
        "}",
    ].join("\n");
}

/** First family of a stack, unquoted (for availability checks). */
export function stackFamilies(stack: string) {
    return stack.split(",").map((f) => f.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
}

export const GENERIC_FAMILIES = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-monospace", "ui-rounded", "ui-serif", "ui-sans-serif", "-apple-system", "sans-serif-condensed", "math", "emoji"]);

// ------------------------------------------------------------------ viewport presets

export const VIEWPORTS: readonly { label: string; width: number }[] = [
    { label: "Phone", width: 375 },
    { label: "Tablet", width: 768 },
    { label: "Laptop", width: 1280 },
    { label: "Desktop", width: 1920 },
];
