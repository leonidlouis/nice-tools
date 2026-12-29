// Image composition tools: split, combine, contact sheet, watermark, border,
// rounded corners, circle crop, redaction and pixelation. Geometry is pure and
// testable; rendering draws on a canvas and every output is re-opened and
// checked (format, real dimensions and the pixels the tool promised to change).

import {
    baseName,
    clampCrop,
    encodeCanvas,
    FORMAT_INFO,
    verifyImage,
    type Crop,
    type DecodedImage,
    type RasterFormat,
} from "@/lib/image-engine";

export type Rect = Crop;

export type CompositionMode =
    | "image-split"
    | "image-combine"
    | "contact-sheet"
    | "image-watermark"
    | "image-border"
    | "rounded-corners"
    | "circle-crop"
    | "image-redact"
    | "image-pixelate";

export const COMPOSITION_MODES: readonly CompositionMode[] = [
    "image-split",
    "image-combine",
    "contact-sheet",
    "image-watermark",
    "image-border",
    "rounded-corners",
    "circle-crop",
    "image-redact",
    "image-pixelate",
];

export function isCompositionMode(slug: string): slug is CompositionMode {
    return (COMPOSITION_MODES as readonly string[]).includes(slug);
}

export const LIMITS = {
    /** Files per batch (watermark, border, corners, circle) and per combine. */
    maxFiles: 50,
    maxSheetFiles: 120,
    /** Decoded input size. */
    maxInputPixels: 50_000_000,
    /** Any single output canvas. */
    maxOutputPixels: 40_000_000,
    /** Combine holds every decoded input at once. */
    maxCombinePixels: 120_000_000,
    maxSide: 16_384,
    maxGrid: 20,
    maxRegions: 20,
} as const;

export function checkInputSize(width: number, height: number) {
    if (width * height > LIMITS.maxInputPixels) {
        throw new Error(`This image is ${(width * height / 1e6).toFixed(1)} megapixels; the limit is ${LIMITS.maxInputPixels / 1e6}.`);
    }
}

export function checkOutputSize(width: number, height: number) {
    if (width < 1 || height < 1) throw new Error("The output would be empty.");
    if (width > LIMITS.maxSide || height > LIMITS.maxSide || width * height > LIMITS.maxOutputPixels) {
        throw new Error(
            `The output would be ${width}×${height} px. Keep each side at most ${LIMITS.maxSide.toLocaleString("en-US")} px and the total under ${LIMITS.maxOutputPixels / 1e6} megapixels.`,
        );
    }
}

const clampInt = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number.isFinite(value) ? value : min)));

// ------------------------------------------------------------------ split

/** Rows and columns clamped so every tile is at least one pixel. */
export function gridSize(width: number, height: number, rows: number, columns: number) {
    return { rows: clampInt(rows, 1, Math.min(LIMITS.maxGrid, height)), columns: clampInt(columns, 1, Math.min(LIMITS.maxGrid, width)) };
}

/** Row-major tiles that cover the image exactly; leftover pixels are spread across tiles. */
export function splitGrid(width: number, height: number, rows: number, columns: number): Rect[] {
    const { rows: r, columns: c } = gridSize(width, height, rows, columns);
    const xs = Array.from({ length: c + 1 }, (_, i) => Math.round((i * width) / c));
    const ys = Array.from({ length: r + 1 }, (_, i) => Math.round((i * height) / r));
    const tiles: Rect[] = [];
    for (let row = 0; row < r; row++) {
        for (let col = 0; col < c; col++) {
            tiles.push({ x: xs[col], y: ys[row], width: xs[col + 1] - xs[col], height: ys[row + 1] - ys[row] });
        }
    }
    return tiles;
}

export function tileName(base: string, row: number, column: number, rows: number, columns: number, ext: string) {
    const pad = (n: number, of: number) => String(n).padStart(String(of).length, "0");
    return `${base}-r${pad(row, rows)}-c${pad(column, columns)}.${ext}`;
}

// ------------------------------------------------------------------ combine

export type CombineOptions = {
    direction: "horizontal" | "vertical" | "grid";
    /** Grid columns. */
    columns: number;
    /** Space between images and around the edge, in output pixels. */
    gap: number;
    /** Scale images to a shared height (horizontal), width (vertical) or cell (grid). */
    match: boolean;
};

export type Layout = { width: number; height: number; places: Rect[] };

/** Place images in a row, column or grid. Scales the whole layout down when it would exceed the output limits. */
export function combineLayout(sizes: { width: number; height: number }[], options: CombineOptions): Layout {
    if (sizes.length === 0) throw new Error("Add at least one image.");
    const gap = clampInt(options.gap, 0, 500);
    let layout = arrange(sizes, options, gap);
    const scale = Math.min(
        1,
        LIMITS.maxSide / layout.width,
        LIMITS.maxSide / layout.height,
        Math.sqrt(LIMITS.maxOutputPixels / (layout.width * layout.height)),
    );
    if (scale < 1) {
        // Scale sizes and gap a little extra so rounding cannot push the result back over.
        const s = scale * 0.995;
        const scaled = sizes.map((d) => ({ width: Math.max(1, Math.floor(d.width * s)), height: Math.max(1, Math.floor(d.height * s)) }));
        layout = arrange(scaled, options, Math.floor(gap * s));
    }
    return layout;
}

function arrange(sizes: { width: number; height: number }[], { direction, columns, match }: CombineOptions, gap: number): Layout {
    const fit = (w: number, h: number, boxW: number, boxH: number) => {
        const s = Math.min(boxW / w, boxH / h);
        return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
    };

    if (direction === "grid") {
        const cols = clampInt(columns, 1, Math.min(LIMITS.maxGrid, sizes.length));
        const rows = Math.ceil(sizes.length / cols);
        const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];
        const cellW = match ? median(sizes.map((d) => d.width)) : Math.max(...sizes.map((d) => d.width));
        const cellH = match ? median(sizes.map((d) => d.height)) : Math.max(...sizes.map((d) => d.height));
        const places = sizes.map((d, i) => {
            const size = match || d.width > cellW || d.height > cellH ? fit(d.width, d.height, cellW, cellH) : d;
            const cx = gap + (i % cols) * (cellW + gap);
            const cy = gap + Math.floor(i / cols) * (cellH + gap);
            return { x: cx + Math.floor((cellW - size.width) / 2), y: cy + Math.floor((cellH - size.height) / 2), ...size };
        });
        return { width: gap + cols * (cellW + gap), height: gap + rows * (cellH + gap), places };
    }

    const horizontal = direction === "horizontal";
    const cross = horizontal ? Math.min(...sizes.map((d) => d.height)) : Math.min(...sizes.map((d) => d.width));
    const placed = sizes.map((d) => {
        if (!match) return d;
        return horizontal
            ? { width: Math.max(1, Math.round((d.width * cross) / d.height)), height: cross }
            : { width: cross, height: Math.max(1, Math.round((d.height * cross) / d.width)) };
    });
    const span = Math.max(...placed.map((d) => (horizontal ? d.height : d.width)));
    let along = gap;
    const places = placed.map((d) => {
        const offset = gap + Math.floor((span - (horizontal ? d.height : d.width)) / 2);
        const rect = horizontal ? { x: along, y: offset, ...d } : { x: offset, y: along, ...d };
        along += (horizontal ? d.width : d.height) + gap;
        return rect;
    });
    return horizontal
        ? { width: along, height: span + 2 * gap, places }
        : { width: span + 2 * gap, height: along, places };
}

// ------------------------------------------------------------------ contact sheet

export type Paper = "a4" | "letter" | "a3";
export const PAPERS: Record<Paper, { label: string; inches: [number, number] }> = {
    a4: { label: "A4", inches: [8.27, 11.69] },
    letter: { label: "US Letter", inches: [8.5, 11] },
    a3: { label: "A3", inches: [11.69, 16.54] },
};

export type SheetOptions = {
    paper: Paper;
    landscape: boolean;
    dpi: 150 | 300;
    columns: number;
    captions: boolean;
};

export type SheetLayout = {
    pageWidth: number;
    pageHeight: number;
    columns: number;
    rowsPerPage: number;
    perPage: number;
    pages: number;
    /** Frame each thumbnail is contained in. */
    frame: { width: number; height: number };
    captionSize: number;
    /** Top-left of item i's frame on its page. */
    place: (index: number) => { page: number; x: number; y: number };
};

/** A printable grid of square-framed thumbnails with half-inch margins, paginated. */
export function sheetLayout(count: number, options: SheetOptions): SheetLayout {
    const [wIn, hIn] = PAPERS[options.paper].inches;
    const pageWidth = Math.round((options.landscape ? hIn : wIn) * options.dpi);
    const pageHeight = Math.round((options.landscape ? wIn : hIn) * options.dpi);
    const margin = Math.round(options.dpi / 2);
    const gap = Math.round(options.dpi / 10);
    const captionSize = options.captions ? Math.round(options.dpi / 12) : 0;
    const captionBox = options.captions ? Math.round(captionSize * 1.8) : 0;
    const columns = clampInt(options.columns, 1, 10);
    const frameW = Math.floor((pageWidth - 2 * margin - (columns - 1) * gap) / columns);
    const frameH = Math.min(frameW, pageHeight - 2 * margin - captionBox);
    const cellH = frameH + captionBox;
    const rowsPerPage = Math.max(1, Math.floor((pageHeight - 2 * margin + gap) / (cellH + gap)));
    const perPage = rowsPerPage * columns;
    return {
        pageWidth,
        pageHeight,
        columns,
        rowsPerPage,
        perPage,
        pages: Math.max(1, Math.ceil(count / perPage)),
        frame: { width: frameW, height: frameH },
        captionSize,
        place(index) {
            const local = index % perPage;
            return {
                page: Math.floor(index / perPage),
                x: margin + (local % columns) * (frameW + gap),
                y: margin + Math.floor(local / columns) * (cellH + gap),
            };
        },
    };
}

/** Largest size of (width × height) that fits the box, centered. */
export function containIn(width: number, height: number, box: Rect): Rect {
    const s = Math.min(box.width / width, box.height / height);
    const w = Math.max(1, Math.round(width * s));
    const h = Math.max(1, Math.round(height * s));
    return { x: box.x + Math.floor((box.width - w) / 2), y: box.y + Math.floor((box.height - h) / 2), width: w, height: h };
}

// ------------------------------------------------------------------ watermark

export type WatermarkPosition =
    | "top-left" | "top" | "top-right"
    | "left" | "center" | "right"
    | "bottom-left" | "bottom" | "bottom-right"
    | "tile";

export const WATERMARK_POSITIONS: readonly WatermarkPosition[] = [
    "top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right", "tile",
];

export type WatermarkOptions = {
    text: string;
    position: WatermarkPosition;
    /** 5–100 */
    opacity: number;
    /** Font size as a percentage of the shorter side, 1–25. */
    size: number;
    color: string;
};

/** Anchor point and alignment for a single text watermark. */
export function watermarkAnchor(width: number, height: number, position: Exclude<WatermarkPosition, "tile">) {
    const margin = Math.round(Math.min(width, height) * 0.04);
    const col = position.endsWith("left") ? 0 : position.endsWith("right") ? 2 : 1;
    const row = position.startsWith("top") ? 0 : position.startsWith("bottom") ? 2 : 1;
    const align: CanvasTextAlign = (["left", "center", "right"] as const)[col];
    const baseline: CanvasTextBaseline = (["top", "middle", "bottom"] as const)[row];
    const x = [margin, width / 2, width - margin][col];
    const y = [margin, height / 2, height - margin][row];
    return { x, y, align, baseline };
}

// ------------------------------------------------------------------ pixelate

/**
 * Pixelate a rectangle of RGBA pixels in place. Blocks start at the rectangle's
 * corner; each block gets its alpha-weighted mean color so transparent pixels
 * don't darken the result.
 */
export function pixelateRegion(data: Uint8ClampedArray, width: number, height: number, rect: Rect, block: number) {
    const size = clampInt(block, 2, 512);
    const r = clampCrop(rect, width, height);
    for (let by = r.y; by < r.y + r.height; by += size) {
        for (let bx = r.x; bx < r.x + r.width; bx += size) {
            const ex = Math.min(bx + size, r.x + r.width);
            const ey = Math.min(by + size, r.y + r.height);
            let a = 0, red = 0, green = 0, blue = 0;
            for (let y = by; y < ey; y++) {
                for (let x = bx; x < ex; x++) {
                    const i = (y * width + x) * 4;
                    const alpha = data[i + 3];
                    a += alpha;
                    red += data[i] * alpha;
                    green += data[i + 1] * alpha;
                    blue += data[i + 2] * alpha;
                }
            }
            const n = (ex - bx) * (ey - by);
            const out = a === 0 ? [0, 0, 0, 0] : [red / a, green / a, blue / a, a / n].map(Math.round);
            for (let y = by; y < ey; y++) {
                for (let x = bx; x < ex; x++) {
                    data.set(out, (y * width + x) * 4);
                }
            }
        }
    }
}

// ------------------------------------------------------------------ canvas helpers

/** `readback` marks canvases whose pixels are read on the CPU (watermark check, pixelation). */
export function createCanvas(width: number, height: number, readback = false) {
    checkOutputSize(width, height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: readback });
    if (!ctx) throw new Error("This browser could not create a drawing canvas.");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    return { canvas, ctx };
}

/** Free a canvas's backing memory now rather than at garbage collection. */
export function release(canvas: HTMLCanvasElement) {
    canvas.width = 0;
    canvas.height = 0;
}

function prepare(ctx: CanvasRenderingContext2D, format: RasterFormat, background: string) {
    if (FORMAT_INFO[format].alpha) return;
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
}

export type PixelCheck = (pixels: ImageData) => string | null;

export type Verified = { blob: Blob; format: RasterFormat; width: number; height: number };

/**
 * Encode a canvas (PNG on the main thread, JPEG/WebP in the jSquash worker), reopen the
 * file, confirm its signature and real dimensions and, when given, run a pixel check on
 * the decoded output. The canvas is released afterwards.
 */
export async function encodeVerified(canvas: HTMLCanvasElement, format: RasterFormat, quality: number, check?: PixelCheck): Promise<Verified> {
    const expected = { width: canvas.width, height: canvas.height };
    try {
        const blob = await encodeCanvas(canvas, format, quality);
        const size = await verifyImage(blob, format);
        if (size.width !== expected.width || size.height !== expected.height) {
            throw new Error(`The exported image is ${size.width}×${size.height} px instead of ${expected.width}×${expected.height} px.`);
        }
        if (check) {
            const problem = check(await readPixels(blob));
            if (problem) throw new Error(`The exported image failed verification: ${problem}`);
        }
        return { blob, format, ...size };
    } finally {
        release(canvas);
    }
}

export async function readPixels(blob: Blob): Promise<ImageData> {
    const bitmap = await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
    try {
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(bitmap, 0, 0);
        const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
        release(canvas);
        return data;
    } finally {
        bitmap.close();
    }
}

const pixelAt = (img: ImageData, x: number, y: number) => {
    const i = (Math.min(img.height - 1, Math.max(0, y)) * img.width + Math.min(img.width - 1, Math.max(0, x))) * 4;
    return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
};

export function hexToRgb(hex: string): [number, number, number] {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    const n = m ? parseInt(m[1], 16) : 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const near = (a: number[], b: number[], tolerance: number) => a.every((v, i) => Math.abs(v - b[i]) <= tolerance);
const tolerance = (format: RasterFormat) => (format === "png" ? 0 : 40);

// ------------------------------------------------------------------ renderers

/** Draw an image at its own size (optionally a sub-rectangle) into a new canvas. */
function drawSource(image: DecodedImage, format: RasterFormat, background: string, crop?: Rect) {
    const r = crop ?? { x: 0, y: 0, width: image.width, height: image.height };
    const { canvas, ctx } = createCanvas(r.width, r.height);
    prepare(ctx, format, background);
    ctx.drawImage(image.source, r.x, r.y, r.width, r.height, 0, 0, r.width, r.height);
    return { canvas, ctx };
}

export type SplitTile = Verified & { name: string; row: number; column: number };

/** Split into tiles and encode them one at a time, in row-major order. */
export async function splitImage(
    image: DecodedImage,
    name: string,
    rows: number,
    columns: number,
    format: RasterFormat,
    quality: number,
    background: string,
    onTile?: (done: number, total: number) => void,
): Promise<SplitTile[]> {
    checkInputSize(image.width, image.height);
    const { rows: r, columns: c } = gridSize(image.width, image.height, rows, columns);
    const tiles = splitGrid(image.width, image.height, r, c);
    const out: SplitTile[] = [];
    for (const [i, tile] of tiles.entries()) {
        const { canvas } = drawSource(image, format, background, tile);
        const row = Math.floor(i / c) + 1;
        const column = (i % c) + 1;
        const result = await encodeVerified(canvas, format, quality);
        out.push({ ...result, row, column, name: tileName(baseName(name), row, column, r, c, FORMAT_INFO[format].ext) });
        onTile?.(i + 1, tiles.length);
    }
    return out;
}

export async function renderCombine(
    images: DecodedImage[],
    options: CombineOptions & { background: string },
    format: RasterFormat,
    quality: number,
): Promise<Verified> {
    const total = images.reduce((sum, img) => sum + img.width * img.height, 0);
    if (total > LIMITS.maxCombinePixels) {
        throw new Error(`These images add up to ${(total / 1e6).toFixed(0)} megapixels; combine at most ${LIMITS.maxCombinePixels / 1e6} at once.`);
    }
    const layout = combineLayout(images, options);
    const { canvas, ctx } = createCanvas(layout.width, layout.height);
    if (options.background === "transparent") prepare(ctx, format, "#ffffff");
    else {
        ctx.fillStyle = options.background;
        ctx.fillRect(0, 0, layout.width, layout.height);
    }
    images.forEach((img, i) => {
        const p = layout.places[i];
        ctx.drawImage(img.source, p.x, p.y, p.width, p.height);
    });
    return encodeVerified(canvas, format, quality);
}

/** A blank white contact-sheet page. */
export function startSheetPage(layout: SheetLayout) {
    const page = createCanvas(layout.pageWidth, layout.pageHeight);
    page.ctx.fillStyle = "#ffffff";
    page.ctx.fillRect(0, 0, layout.pageWidth, layout.pageHeight);
    return page;
}

/** Draw item `index` into its frame on the current page, so callers can decode and close one image at a time. */
export function drawSheetItem(ctx: CanvasRenderingContext2D, layout: SheetLayout, image: DecodedImage, caption: string, index: number) {
    const { x, y } = layout.place(index);
    const frame = { x, y, ...layout.frame };
    ctx.fillStyle = "#f2f2f2";
    ctx.fillRect(frame.x, frame.y, frame.width, frame.height);
    const fit = containIn(image.width, image.height, frame);
    ctx.drawImage(image.source, fit.x, fit.y, fit.width, fit.height);
    if (!layout.captionSize) return;
    ctx.fillStyle = "#222222";
    ctx.font = `${layout.captionSize}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const text = ellipsize(ctx, `${index + 1}. ${caption}`, frame.width);
    ctx.fillText(text, frame.x + frame.width / 2, frame.y + frame.height + Math.round(layout.captionSize * 0.4));
}

function ellipsize(ctx: CanvasRenderingContext2D, text: string, max: number) {
    if (ctx.measureText(text).width <= max) return text;
    let lo = 0, hi = text.length;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (ctx.measureText(text.slice(0, mid) + "…").width <= max) lo = mid;
        else hi = mid - 1;
    }
    return text.slice(0, lo) + "…";
}

export type Effect =
    | { mode: "image-watermark"; watermark: WatermarkOptions }
    | { mode: "image-border"; width: number; color: string }
    | { mode: "rounded-corners"; radius: number }
    | { mode: "circle-crop"; circle?: Circle }
    | { mode: "image-redact"; regions: Rect[]; color: string }
    | { mode: "image-pixelate"; regions: Rect[]; block: number };

/** Formats an effect can be written as: alpha shapes and redactions stay lossless PNG. */
export function effectFormats(mode: CompositionMode): RasterFormat[] {
    return mode === "rounded-corners" || mode === "circle-crop" || mode === "image-redact" || mode === "image-pixelate"
        ? ["png"]
        : ["png", "jpeg", "webp"];
}

/** Output size of a single-image effect. */
/** Circle on the source image: center and diameter in source pixels. */
export type Circle = { cx: number; cy: number; size: number };

/** Whole-pixel square around the circle, kept inside the image. Without a circle: the largest centered one. */
export function circleSquare(circle: Circle | undefined, width: number, height: number): Rect {
    const largest = Math.min(width, height);
    const { cx, cy, size } = circle ?? { cx: width / 2, cy: height / 2, size: largest };
    const side = Math.min(largest, Math.max(1, Math.round(size)));
    const place = (center: number, length: number) => Math.min(length - side, Math.max(0, Math.floor(center - side / 2)));
    return { x: place(cx, width), y: place(cy, height), width: side, height: side };
}

export function effectSize(effect: Effect, width: number, height: number) {
    if (effect.mode === "image-border") {
        const b = borderWidth(effect.width);
        return { width: width + 2 * b, height: height + 2 * b };
    }
    if (effect.mode === "circle-crop") {
        const square = circleSquare(effect.circle, width, height);
        return { width: square.width, height: square.height };
    }
    return { width, height };
}

export const borderWidth = (value: number) => clampInt(value, 0, 2000);
/** Corner radius in px from a percentage of the shorter side (0–50). */
export const cornerRadius = (percent: number, width: number, height: number) =>
    Math.round((clampInt(percent, 0, 50) / 100) * Math.min(width, height));

export function normalizeRegions(regions: Rect[], width: number, height: number): Rect[] {
    return regions.slice(0, LIMITS.maxRegions).map((r) => clampCrop(r, width, height));
}

/** Apply a single-image effect, encode and verify the pixels it changed. */
export async function applyEffect(image: DecodedImage, effect: Effect, format: RasterFormat, quality: number): Promise<Verified> {
    checkInputSize(image.width, image.height);
    if (!effectFormats(effect.mode).includes(format)) format = "png";
    const { width: W, height: H } = image;
    const size = effectSize(effect, W, H);
    const { canvas, ctx } = createCanvas(size.width, size.height, effect.mode === "image-watermark" || effect.mode === "image-pixelate");
    const tol = tolerance(format);
    let check: PixelCheck | undefined;

    switch (effect.mode) {
        case "image-watermark": {
            const wm = effect.watermark;
            const text = wm.text.trim().slice(0, 200);
            if (!text) throw new Error("Enter watermark text.");
            prepare(ctx, format, "#ffffff");
            ctx.drawImage(image.source, 0, 0);
            const before = ctx.getImageData(0, 0, W, H).data;
            drawWatermark(ctx, W, H, { ...wm, text });
            const after = ctx.getImageData(0, 0, W, H).data;
            let changed = 0;
            for (let i = 0; i < after.length; i += 4) if (after[i] !== before[i] || after[i + 1] !== before[i + 1] || after[i + 2] !== before[i + 2] || after[i + 3] !== before[i + 3]) changed++;
            // Same color as the image under it, or too faint to show: say so instead of exporting an unchanged copy.
            if (changed === 0) throw new Error("The watermark did not change any pixels. Pick a contrasting color or a higher opacity.");
            break;
        }
        case "image-border": {
            const b = borderWidth(effect.width);
            ctx.fillStyle = effect.color;
            ctx.fillRect(0, 0, size.width, size.height);
            // The image keeps its own transparency; JPEG gets white behind it instead.
            ctx.clearRect(b, b, W, H);
            if (!FORMAT_INFO[format].alpha) {
                ctx.fillStyle = "#ffffff";
                ctx.fillRect(b, b, W, H);
            }
            ctx.drawImage(image.source, b, b);
            const color = [...hexToRgb(effect.color), 255];
            if (b > 0) check = (px) => (near(pixelAt(px, Math.floor(b / 2), Math.floor(b / 2)), color, tol) && near(pixelAt(px, size.width - 1 - Math.floor(b / 2), size.height - 1 - Math.floor(b / 2)), color, tol) ? null : "the border color is missing");
            break;
        }
        case "rounded-corners":
        case "circle-crop": {
            const circle = effect.mode === "circle-crop";
            const from = circle ? circleSquare(effect.circle, W, H) : { x: 0, y: 0 };
            const side = size.width;
            ctx.drawImage(image.source, from.x, from.y, size.width, size.height, 0, 0, size.width, size.height);
            const radius = circle ? side / 2 : cornerRadius(effect.radius, W, H);
            if (radius > 0) {
                // Keep only the pixels inside the shape; the anti-aliased edge scales existing alpha.
                ctx.globalCompositeOperation = "destination-in";
                ctx.fillStyle = "#000";
                ctx.beginPath();
                if (circle) ctx.arc(side / 2, side / 2, side / 2, 0, Math.PI * 2);
                else ctx.roundRect(0, 0, W, H, radius);
                ctx.fill();
                ctx.globalCompositeOperation = "source-over";
                const sourceCenter = ctx.getImageData(Math.floor(size.width / 2), Math.floor(size.height / 2), 1, 1).data[3];
                check = (px) => {
                    const corners = [pixelAt(px, 0, 0), pixelAt(px, size.width - 1, 0), pixelAt(px, 0, size.height - 1), pixelAt(px, size.width - 1, size.height - 1)];
                    if (radius >= 4 && corners.some((c) => c[3] !== 0)) return "the corners are not transparent";
                    if (pixelAt(px, Math.floor(size.width / 2), Math.floor(size.height / 2))[3] !== sourceCenter) return "the center lost its opacity";
                    return null;
                };
            }
            break;
        }
        case "image-redact": {
            const regions = normalizeRegions(effect.regions, W, H);
            if (!regions.length) throw new Error("Select at least one area to redact.");
            ctx.drawImage(image.source, 0, 0);
            // An opaque fill on whole pixels replaces everything under it, transparent pixels included.
            ctx.fillStyle = effect.color;
            for (const r of regions) ctx.fillRect(r.x, r.y, r.width, r.height);
            const color = [...hexToRgb(effect.color), 255];
            check = (px) => {
                for (const r of regions) {
                    for (let y = r.y; y < r.y + r.height; y++) {
                        for (let x = r.x; x < r.x + r.width; x++) {
                            if (!near(pixelAt(px, x, y), color, tol)) return `pixel ${x},${y} is not covered`;
                        }
                    }
                }
                return null;
            };
            break;
        }
        case "image-pixelate": {
            const regions = normalizeRegions(effect.regions, W, H);
            if (!regions.length) throw new Error("Select at least one area to pixelate.");
            ctx.drawImage(image.source, 0, 0);
            const data = ctx.getImageData(0, 0, W, H);
            for (const r of regions) pixelateRegion(data.data, W, H, r, effect.block);
            ctx.putImageData(data, 0, 0);
            const expected = data.data;
            // Canvas stores premultiplied alpha, so translucent colors round; compare those with a matching tolerance.
            check = (px) => {
                for (const r of regions) {
                    for (let y = r.y; y < r.y + r.height; y++) {
                        for (let x = r.x; x < r.x + r.width; x++) {
                            const i = (y * W + x) * 4;
                            const got = [px.data[i], px.data[i + 1], px.data[i + 2], px.data[i + 3]];
                            const want = [expected[i], expected[i + 1], expected[i + 2], expected[i + 3]];
                            const ok = want[3] === 0 ? got[3] === 0 : near(got, want, want[3] === 255 ? 0 : Math.ceil(255 / want[3]) + 1);
                            if (!ok) return `pixel ${x},${y} is not pixelated`;
                        }
                    }
                }
                return null;
            };
            break;
        }
    }
    return encodeVerified(canvas, format, quality, check);
}

export function drawWatermark(ctx: CanvasRenderingContext2D, width: number, height: number, wm: WatermarkOptions) {
    const fontSize = Math.max(8, Math.round((Math.min(25, Math.max(1, wm.size)) / 100) * Math.min(width, height)));
    ctx.save();
    ctx.globalAlpha = Math.min(100, Math.max(5, wm.opacity)) / 100;
    ctx.fillStyle = wm.color;
    ctx.font = `600 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
    if (wm.position === "tile") {
        const diagonal = Math.hypot(width, height);
        let step = ctx.measureText(wm.text).width + fontSize * 2;
        let lineStep = fontSize * 3;
        // Keep very small text on very large images to a few thousand draws.
        const spread = Math.sqrt(((diagonal / step) * (diagonal / lineStep)) / 4000);
        if (spread > 1) {
            step *= spread;
            lineStep *= spread;
        }
        ctx.translate(width / 2, height / 2);
        ctx.rotate(-Math.PI / 6);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (let y = -diagonal / 2, row = 0; y <= diagonal / 2; y += lineStep, row++) {
            for (let x = -diagonal / 2 + (row % 2) * (step / 2); x <= diagonal / 2; x += step) ctx.fillText(wm.text, x, y);
        }
    } else {
        const a = watermarkAnchor(width, height, wm.position);
        ctx.textAlign = a.align;
        ctx.textBaseline = a.baseline;
        ctx.fillText(wm.text, a.x, a.y);
    }
    ctx.restore();
}
