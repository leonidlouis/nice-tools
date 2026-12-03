// Quick image utilities: light background removal, text overlays, ordered sprite sheets,
// placeholders and Base64 export. Pixel maths, layout, atlas and snippets are pure and
// testable in Node; the render functions draw on a canvas and reopen every export.

import {
    checkInputSize,
    checkOutputSize,
    createCanvas,
    encodeVerified,
    hexToRgb,
    type Rect,
    type Verified,
} from "@/lib/image-composition";
import { baseName, readKind, type DecodedImage, type RasterFormat, type SourceKind } from "@/lib/image-engine";
import { wrapText, type Measure } from "@/lib/screenshot-kit";

// ------------------------------------------------------------------ modes

export const QUICK_IMAGE_SLUGS = [
    "remove-white-background",
    "add-text-to-image",
    "sprite-sheet-generator",
    "placeholder-image",
    "image-to-base64",
] as const;
export type QuickImageSlug = (typeof QUICK_IMAGE_SLUGS)[number];
export const isQuickImageSlug = (slug: string): slug is QuickImageSlug => (QUICK_IMAGE_SLUGS as readonly string[]).includes(slug);

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

// ------------------------------------------------------------------ background removal

export type BackgroundOptions = {
    /** Colour distance (0–255) at or below which a pixel becomes fully transparent. */
    tolerance: number;
    /** Extra distance over which alpha ramps back up to opaque, for soft edges. */
    softness: number;
    /** Only clear background connected to the image edges, keeping enclosed light areas. */
    edgesOnly: boolean;
    /** Background colour to remove, usually white. */
    color: string;
};

export const DEFAULT_BACKGROUND: BackgroundOptions = { tolerance: 24, softness: 32, edgesOnly: false, color: "#ffffff" };

/**
 * Makes pixels near the background colour transparent, in place. Partly transparent edge
 * pixels have the background colour taken back out so dark ink keeps its colour on any backdrop.
 */
export function removeBackground(data: Uint8ClampedArray, width: number, height: number, options: BackgroundOptions) {
    const [br, bg, bb] = hexToRgb(options.color);
    const tolerance = clamp(options.tolerance, 0, 255);
    const softness = clamp(options.softness, 0, 255);
    const count = width * height;
    const keep = (i: number) => {
        const d = Math.max(Math.abs(data[i * 4] - br), Math.abs(data[i * 4 + 1] - bg), Math.abs(data[i * 4 + 2] - bb));
        if (d <= tolerance) return 0;
        if (d >= tolerance + softness) return 1;
        return (d - tolerance) / softness;
    };

    let selected: Uint8Array | null = null;
    if (options.edgesOnly) {
        selected = new Uint8Array(count);
        const queue = new Int32Array(count);
        let head = 0;
        let tail = 0;
        const push = (i: number) => {
            if (!selected![i] && keep(i) < 1) {
                selected![i] = 1;
                queue[tail++] = i;
            }
        };
        for (let x = 0; x < width; x++) {
            push(x);
            push((height - 1) * width + x);
        }
        for (let y = 0; y < height; y++) {
            push(y * width);
            push(y * width + width - 1);
        }
        while (head < tail) {
            const i = queue[head++];
            const x = i % width;
            if (x > 0) push(i - 1);
            if (x < width - 1) push(i + 1);
            if (i >= width) push(i - width);
            if (i < count - width) push(i + width);
        }
    }

    let cleared = 0;
    let softened = 0;
    for (let i = 0; i < count; i++) {
        if (selected && !selected[i]) continue;
        const factor = keep(i);
        if (factor >= 1) continue;
        const p = i * 4;
        if (factor === 0) {
            data[p + 3] = 0;
            cleared++;
            continue;
        }
        // Un-blend: observed = factor·ink + (1 − factor)·background.
        data[p] = clamp(Math.round((data[p] - (1 - factor) * br) / factor), 0, 255);
        data[p + 1] = clamp(Math.round((data[p + 1] - (1 - factor) * bg) / factor), 0, 255);
        data[p + 2] = clamp(Math.round((data[p + 2] - (1 - factor) * bb) / factor), 0, 255);
        data[p + 3] = Math.round(data[p + 3] * factor);
        softened++;
    }
    return { cleared, softened };
}

// ------------------------------------------------------------------ text overlay

export const TEXT_ANCHORS = [
    "top-left", "top-center", "top-right",
    "middle-left", "middle-center", "middle-right",
    "bottom-left", "bottom-center", "bottom-right",
] as const;
export type TextAnchor = (typeof TEXT_ANCHORS)[number];

export const TEXT_FONTS = {
    sans: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif",
    serif: "ui-serif, Georgia, 'Times New Roman', serif",
    mono: "ui-monospace, Menlo, Consolas, monospace",
} as const;
export type TextFont = keyof typeof TEXT_FONTS;

export type TextOptions = {
    text: string;
    /** Font size as a percentage of the image's shorter side. */
    size: number;
    color: string;
    /** Outline width as a percentage of the font size; 0 turns it off. */
    outline: number;
    outlineColor: string;
    anchor: TextAnchor;
    /** Distance from the edges as a percentage of the shorter side. */
    margin: number;
    font: TextFont;
    bold: boolean;
};

export const DEFAULT_TEXT: TextOptions = {
    text: "Your text here",
    size: 8,
    color: "#ffffff",
    outline: 8,
    outlineColor: "#000000",
    anchor: "bottom-center",
    margin: 4,
    font: "sans",
    bold: true,
};

export const LINE_HEIGHT = 1.2;

export const textFont = (options: Pick<TextOptions, "font" | "bold">, size: number) => `${options.bold ? "700" : "400"} ${size}px ${TEXT_FONTS[options.font]}`;

export type TextLayout = { fontSize: number; lineHeight: number; align: CanvasTextAlign; lines: { text: string; x: number; y: number }[]; box: Rect };

/** Wraps and places the text block; `y` values are line tops. */
export function textLayout(width: number, height: number, options: TextOptions, measure: Measure): TextLayout {
    const short = Math.min(width, height);
    const fontSize = Math.max(4, Math.round((short * clamp(options.size, 0.5, 50)) / 100));
    const margin = Math.round((short * clamp(options.margin, 0, 40)) / 100);
    const lines = wrapText(options.text, Math.max(1, width - 2 * margin), fontSize, measure);
    const lineHeight = fontSize * LINE_HEIGHT;
    const blockHeight = lines.length * lineHeight;
    const blockWidth = Math.max(0, ...lines.map((line) => measure(line, fontSize)));
    const [vertical, horizontal] = options.anchor.split("-") as ["top" | "middle" | "bottom", "left" | "center" | "right"];
    const top = vertical === "top" ? margin : vertical === "bottom" ? height - margin - blockHeight : (height - blockHeight) / 2;
    const x = horizontal === "left" ? margin : horizontal === "right" ? width - margin : width / 2;
    const left = horizontal === "left" ? x : horizontal === "right" ? x - blockWidth : x - blockWidth / 2;
    return {
        fontSize,
        lineHeight,
        align: horizontal,
        lines: lines.map((text, i) => ({ text, x, y: top + i * lineHeight })),
        box: { x: left, y: top, width: blockWidth, height: blockHeight },
    };
}

export function drawText(ctx: CanvasRenderingContext2D, layout: TextLayout, options: TextOptions) {
    ctx.save();
    ctx.font = textFont(options, layout.fontSize);
    ctx.textAlign = layout.align;
    ctx.textBaseline = "top";
    ctx.lineJoin = "round";
    const outline = (layout.fontSize * clamp(options.outline, 0, 40)) / 100;
    for (const line of layout.lines) {
        // Centre the glyphs inside the line box.
        const y = line.y + (layout.lineHeight - layout.fontSize) / 2;
        if (outline > 0) {
            ctx.strokeStyle = options.outlineColor;
            ctx.lineWidth = outline * 2;
            ctx.strokeText(line.text, line.x, y);
        }
        ctx.fillStyle = options.color;
        ctx.fillText(line.text, line.x, y);
    }
    ctx.restore();
}

export function canvasTextMeasure(options: Pick<TextOptions, "font" | "bold">): Measure {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) throw new Error("This browser could not create a drawing canvas.");
    return (text, size) => {
        ctx.font = textFont(options, size);
        return ctx.measureText(text).width;
    };
}

// ------------------------------------------------------------------ sprite sheet

export type SpriteOptions = {
    /** Frames per row; 0 picks a near-square grid. */
    columns: number;
    /** Transparent pixels between frames and around the edge. */
    padding: number;
    /** Same-size cells (frames centred) for animation strips; otherwise rows pack tightly. */
    uniform: boolean;
};

export const DEFAULT_SPRITE: SpriteOptions = { columns: 0, padding: 2, uniform: true };
export const MAX_SPRITES = 256;

export type SpriteLayout = { width: number; height: number; columns: number; rows: number; cell: { width: number; height: number } | null; frames: Rect[] };

/** Places frames in the given order, left to right then top to bottom, at their own pixel size. */
export function spriteLayout(sizes: readonly { width: number; height: number }[], options: SpriteOptions): SpriteLayout {
    if (!sizes.length) throw new Error("Add at least one image.");
    if (sizes.length > MAX_SPRITES) throw new Error(`Use up to ${MAX_SPRITES} frames per sheet.`);
    const padding = Math.round(clamp(options.padding, 0, 64));
    const columns = Math.round(clamp(options.columns || Math.ceil(Math.sqrt(sizes.length)), 1, sizes.length));
    const rows = Math.ceil(sizes.length / columns);
    const frames: Rect[] = [];
    let width: number;
    let height: number;
    let cell: SpriteLayout["cell"] = null;

    if (options.uniform) {
        cell = { width: Math.max(...sizes.map((s) => s.width)), height: Math.max(...sizes.map((s) => s.height)) };
        sizes.forEach((s, i) => {
            const cx = padding + (i % columns) * (cell!.width + padding);
            const cy = padding + Math.floor(i / columns) * (cell!.height + padding);
            frames.push({ x: cx + Math.floor((cell!.width - s.width) / 2), y: cy + Math.floor((cell!.height - s.height) / 2), width: s.width, height: s.height });
        });
        width = padding + columns * (cell.width + padding);
        height = padding + rows * (cell.height + padding);
    } else {
        width = 0;
        let y = padding;
        for (let row = 0; row < rows; row++) {
            const items = sizes.slice(row * columns, row * columns + columns);
            let x = padding;
            for (const s of items) {
                frames.push({ x, y, width: s.width, height: s.height });
                x += s.width + padding;
            }
            width = Math.max(width, x);
            y += Math.max(...items.map((s) => s.height)) + padding;
        }
        height = y;
    }
    checkOutputSize(width, height);
    return { width, height, columns, rows, cell, frames };
}

/** Frame names in order, unique, without extensions: walk-1, walk-2, … */
export function frameNames(fileNames: readonly string[]) {
    const used = new Set<string>();
    return fileNames.map((file) => {
        let name = baseName(file);
        for (let i = 2; used.has(name.toLowerCase()); i++) name = `${baseName(file)}-${i}`;
        used.add(name.toLowerCase());
        return name;
    });
}

/** A JSON-array atlas (TexturePacker style), ordered like the sheet. */
export function spriteAtlas(names: readonly string[], layout: SpriteLayout, image: string) {
    return {
        frames: layout.frames.map((f, index) => ({
            filename: names[index],
            index,
            frame: { x: f.x, y: f.y, w: f.width, h: f.height },
            rotated: false,
            trimmed: false,
            spriteSourceSize: { x: 0, y: 0, w: f.width, h: f.height },
            sourceSize: { w: f.width, h: f.height },
        })),
        meta: {
            image,
            format: "RGBA8888",
            size: { w: layout.width, h: layout.height },
            scale: "1",
            columns: layout.columns,
            rows: layout.rows,
            ...(layout.cell && { cell: { w: layout.cell.width, h: layout.cell.height } }),
        },
    };
}

// ------------------------------------------------------------------ placeholder

export type PlaceholderOptions = { width: number; height: number; background: string; foreground: string; text: string };

export const DEFAULT_PLACEHOLDER: PlaceholderOptions = { width: 1200, height: 630, background: "#cbd5e1", foreground: "#334155", text: "" };

export const placeholderLabel = (o: Pick<PlaceholderOptions, "width" | "height" | "text">) => o.text.trim() || `${o.width} × ${o.height}`;

export function checkPlaceholder(o: PlaceholderOptions) {
    if (![o.width, o.height].every((v) => Number.isInteger(v) && v >= 1 && v <= 8000)) throw new Error("Use whole-pixel sizes from 1 to 8,000.");
    checkOutputSize(o.width, o.height);
}

/** Font size that fits the label in about 80% of the width and a quarter of the height. */
export function placeholderFontSize(o: Pick<PlaceholderOptions, "width" | "height" | "text">) {
    const label = placeholderLabel(o);
    return Math.max(1, Math.floor(Math.min(o.height * 0.25, (o.width * 0.8) / Math.max(1, label.length * 0.6))));
}

const escapeXml = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function placeholderSvg(o: PlaceholderOptions) {
    checkPlaceholder(o);
    const size = placeholderFontSize(o);
    return (
        `<svg xmlns="http://www.w3.org/2000/svg" width="${o.width}" height="${o.height}" viewBox="0 0 ${o.width} ${o.height}">` +
        `<rect width="100%" height="100%" fill="${escapeXml(o.background)}"/>` +
        `<text x="50%" y="50%" fill="${escapeXml(o.foreground)}" font-family="ui-sans-serif, system-ui, Arial, sans-serif" font-size="${size}" font-weight="600" text-anchor="middle" dominant-baseline="central">${escapeXml(placeholderLabel(o))}</text>` +
        `</svg>`
    );
}

// ------------------------------------------------------------------ Base64

export const MAX_BASE64_BYTES = 10 * 1024 * 1024;

export const MIME_TYPES: Record<Exclude<SourceKind, "unknown">, string> = {
    png: "image/png",
    jpeg: "image/jpeg",
    webp: "image/webp",
    gif: "image/gif",
    bmp: "image/bmp",
    avif: "image/avif",
    heic: "image/heic",
    svg: "image/svg+xml",
};

export function bytesToBase64(bytes: Uint8Array) {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
}

export function base64ToBytes(base64: string) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

export function base64Snippets(dataUrl: string, alt: string) {
    return {
        html: `<img src="${dataUrl}" alt="${alt.replace(/"/g, "&quot;")}">`,
        css: `background-image: url("${dataUrl}");`,
        markdown: `![${alt.replace(/[[\]]/g, "")}](${dataUrl})`,
    };
}

// ------------------------------------------------------------------ browser renderers

const pixelsOf = (image: DecodedImage) => {
    checkInputSize(image.width, image.height);
    const { canvas, ctx } = createCanvas(image.width, image.height, true);
    ctx.drawImage(image.source, 0, 0);
    return { canvas, ctx };
};

export async function renderBackgroundRemoval(image: DecodedImage, options: BackgroundOptions, format: RasterFormat, quality: number) {
    if (format === "jpeg") throw new Error("Transparency needs PNG or WebP.");
    const { canvas, ctx } = pixelsOf(image);
    const pixels = ctx.getImageData(0, 0, image.width, image.height);
    const stats = removeBackground(pixels.data, image.width, image.height, options);
    ctx.putImageData(pixels, 0, 0);
    const output = await encodeVerified(canvas, format, quality, (decoded) => {
        let transparent = 0;
        for (let i = 3; i < decoded.data.length; i += 4) if (decoded.data[i] === 0) transparent++;
        if (format === "png" && transparent !== stats.cleared) return `${transparent} transparent pixels instead of ${stats.cleared}`;
        if (stats.cleared > 0 && transparent === 0) return "the background is still opaque";
        return null;
    });
    return { output, ...stats };
}

export async function renderTextImage(image: DecodedImage, options: TextOptions, format: RasterFormat, quality: number): Promise<Verified> {
    if (!options.text.trim()) throw new Error("Enter some text to add.");
    checkInputSize(image.width, image.height);
    const { canvas, ctx } = createCanvas(image.width, image.height);
    if (format === "jpeg") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, image.width, image.height);
    }
    ctx.drawImage(image.source, 0, 0);
    drawText(ctx, textLayout(image.width, image.height, options, canvasTextMeasure(options)), options);
    return encodeVerified(canvas, format, quality);
}

export type SpriteFrame = { name: string; image: DecodedImage };

/** Draws the sheet, then checks each frame's centre pixel in the reopened PNG against its source. */
export async function renderSpriteSheet(frames: readonly SpriteFrame[], options: SpriteOptions, format: "png" | "webp", quality: number, sheetName: string) {
    const layout = spriteLayout(frames.map((f) => f.image), options);
    const { canvas, ctx } = createCanvas(layout.width, layout.height);
    const expected: number[][] = [];
    for (const [i, frame] of frames.entries()) {
        const rect = layout.frames[i];
        ctx.drawImage(frame.image.source, rect.x, rect.y);
        const probe = createCanvas(1, 1, true);
        probe.ctx.drawImage(frame.image.source, Math.floor(rect.width / 2), Math.floor(rect.height / 2), 1, 1, 0, 0, 1, 1);
        expected.push(Array.from(probe.ctx.getImageData(0, 0, 1, 1).data));
        probe.canvas.width = probe.canvas.height = 0;
    }
    const tolerance = format === "png" ? 0 : 40;
    const sheet = await encodeVerified(canvas, format, quality, (decoded) => {
        for (const [i, rect] of layout.frames.entries()) {
            const p = ((rect.y + Math.floor(rect.height / 2)) * decoded.width + rect.x + Math.floor(rect.width / 2)) * 4;
            const actual = Array.from(decoded.data.slice(p, p + 4));
            // Fully transparent pixels can carry any colour; compare alpha only for those.
            const same = expected[i][3] === 0 ? actual[3] <= tolerance : actual.every((v, k) => Math.abs(v - expected[i][k]) <= tolerance);
            if (!same) return `frame ${i + 1} (${frames[i].name}) is not where the atlas says`;
        }
        return null;
    });
    const atlas = spriteAtlas(frames.map((f) => f.name), layout, sheetName);
    return { sheet, layout, atlas: JSON.stringify(atlas, null, 2) };
}

export async function renderPlaceholder(options: PlaceholderOptions, format: RasterFormat | "svg", quality: number) {
    checkPlaceholder(options);
    if (format === "svg") {
        const blob = new Blob([placeholderSvg(options)], { type: "image/svg+xml" });
        const img = new Image();
        const url = URL.createObjectURL(blob);
        try {
            img.src = url;
            await img.decode();
            if (img.naturalWidth !== options.width || img.naturalHeight !== options.height) throw new Error("The SVG placeholder reopened at the wrong size.");
        } finally {
            URL.revokeObjectURL(url);
        }
        return { blob, width: options.width, height: options.height };
    }
    const { canvas, ctx } = createCanvas(options.width, options.height);
    ctx.fillStyle = options.background;
    ctx.fillRect(0, 0, options.width, options.height);
    ctx.fillStyle = options.foreground;
    ctx.font = `600 ${placeholderFontSize(options)}px ui-sans-serif, system-ui, Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(placeholderLabel(options), options.width / 2, options.height / 2);
    const [r, g, b] = hexToRgb(options.background);
    return encodeVerified(canvas, format, quality, (decoded) => {
        const corner = Array.from(decoded.data.slice(0, 3));
        return corner.every((v, i) => Math.abs(v - [r, g, b][i]) <= (format === "png" ? 0 : 12)) ? null : "the background colour changed";
    });
}

/** Encodes the original file bytes (no re-encode) and proves the result decodes back to the same image. */
export async function imageToBase64(file: File) {
    if (file.size > MAX_BASE64_BYTES) throw new Error("Choose an image of 10 MB or less; larger Base64 strings are impractical to paste.");
    const kind = await readKind(file);
    if (kind === "unknown") throw new Error("This file is not a supported image type.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const base64 = bytesToBase64(bytes);
    const mime = MIME_TYPES[kind];
    const dataUrl = `data:${mime};base64,${base64}`;
    const back = base64ToBytes(base64);
    if (back.length !== bytes.length || back.some((v, i) => v !== bytes[i])) throw new Error("The Base64 text did not decode back to the original bytes.");
    let size: { width: number; height: number } | null = null;
    if (kind !== "heic") {
        const img = new Image();
        img.src = dataUrl;
        await img.decode().catch(() => {
            throw new Error("The data URL did not open as an image in this browser.");
        });
        size = { width: img.naturalWidth, height: img.naturalHeight };
    }
    return { kind, mime, bytes: bytes.length, base64, dataUrl, size, snippets: base64Snippets(dataUrl, baseName(file.name)) };
}
