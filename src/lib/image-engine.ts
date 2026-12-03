// Browser image engine shared by the image workspace and batch recipes.
// Decoding and transforms use the platform decoder and a canvas; JPEG/WebP
// encoding reuses the jSquash worker pool from the Image Compressor.

import { compressFile, generateId } from "@/lib/compression";
import { getWorkerPool } from "@/lib/worker-pool";

export type RasterFormat = "png" | "jpeg" | "webp";
export type OutputFormat = "original" | RasterFormat;

export type Crop = { x: number; y: number; width: number; height: number };

export type ImageSettings = {
    format: OutputFormat;
    /** 1–100, used for JPEG and WebP. */
    quality: number;
    /** Fill for transparent pixels when the output has no alpha (JPEG). */
    background: string;
    width: number | null;
    height: number | null;
    /** When false, resize never enlarges the image. */
    upscale: boolean;
    crop: Crop | null;
    rotate: 0 | 90 | 180 | 270;
    flipH: boolean;
    flipV: boolean;
};

export const DEFAULT_SETTINGS: ImageSettings = {
    format: "original",
    quality: 80,
    background: "#ffffff",
    width: null,
    height: null,
    upscale: true,
    crop: null,
    rotate: 0,
    flipH: false,
    flipV: false,
};

export const FORMAT_INFO: Record<RasterFormat, { label: string; mime: string; ext: string; alpha: boolean }> = {
    png: { label: "PNG", mime: "image/png", ext: "png", alpha: true },
    jpeg: { label: "JPEG", mime: "image/jpeg", ext: "jpg", alpha: false },
    webp: { label: "WebP", mime: "image/webp", ext: "webp", alpha: true },
};

// ------------------------------------------------------------------ detection

export type SourceKind = "png" | "jpeg" | "webp" | "gif" | "bmp" | "avif" | "heic" | "svg" | "unknown";

const KIND_LABEL: Record<SourceKind, string> = {
    png: "PNG", jpeg: "JPEG", webp: "WebP", gif: "GIF", bmp: "BMP", avif: "AVIF", heic: "HEIC", svg: "SVG", unknown: "Unknown",
};

export function kindLabel(kind: SourceKind) {
    return KIND_LABEL[kind];
}

/** Identify a file by its leading bytes rather than its name or MIME type. */
export function sniffKind(bytes: Uint8Array): SourceKind {
    const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
    if (bytes[0] === 0x89 && ascii(1, 4) === "PNG") return "png";
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
    if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
    if (ascii(0, 4) === "GIF8") return "gif";
    if (ascii(0, 2) === "BM") return "bmp";
    if (ascii(4, 8) === "ftyp") {
        const brand = ascii(8, 12);
        if (brand === "avif" || brand === "avis") return "avif";
        if (/^(heic|heix|hevc|heim|heis|mif1|msf1)$/.test(brand)) return "heic";
    }
    const head = new TextDecoder().decode(bytes.slice(0, 1024)).trimStart().toLowerCase();
    if (head.startsWith("<svg") || ((head.startsWith("<?xml") || head.startsWith("<!--") || head.startsWith("<!doctype")) && head.includes("<svg"))) {
        return "svg";
    }
    return "unknown";
}

export async function readKind(file: Blob): Promise<SourceKind> {
    return sniffKind(new Uint8Array(await file.slice(0, 1024).arrayBuffer()));
}

// ------------------------------------------------------------------ SVG safety

export type SvgReport = {
    /** The serialized <svg> root with scripts, handlers and external references removed. */
    svg: string;
    removed: string[];
    width: number;
    height: number;
    viewBox: string | null;
    widthAttr: string | null;
    heightAttr: string | null;
    elementCounts: [string, number][];
    idCount: number;
};

const BLOCKED_ELEMENTS = new Set(["script", "foreignobject", "iframe", "embed", "object", "audio", "video", "canvas", "handler", "listener"]);
const ANIMATION_ELEMENTS = new Set(["set", "animate", "animatemotion", "animatetransform", "animatecolor"]);
const SAFE_DATA_URL = /^data:image\/(png|jpe?g|gif|webp|avif);/i;
const isLocalRef = (target: string) => target.startsWith("#") || SAFE_DATA_URL.test(target);
const isLinkAttr = (name: string) => name === "href" || name.endsWith(":href") || name === "src";
// CSS escapes and these image functions can hide or carry a URL; such CSS is dropped rather than parsed.
const OPAQUE_CSS = /\\|image-set\s*\(|cross-fade\s*\(|(?:^|[^\w-])image\s*\(/i;

/** Neutralize CSS that could load another resource. Returns null when the CSS cannot be made safe. */
function cleanCss(css: string): string | null {
    if (OPAQUE_CSS.test(css)) return null;
    return css.replace(/@import\b[^;]*;?/gi, "").replace(/url\(([^)]*)\)?/gi, (match, inner: string) => {
        const target = inner.trim().replace(/^(['"])([\s\S]*)\1$/, "$2").trim();
        return isLocalRef(target) ? match : "none";
    });
}

/**
 * Parse untrusted SVG markup and strip anything that can run code or load other resources:
 * processing instructions (xml-stylesheet), scripts, event handlers, links, @import and
 * non-local url() in CSS or presentation attributes. Local #fragment paints and data:image
 * references stay. Only the cleaned <svg> root is serialized.
 */
export function sanitizeSvg(markup: string): SvgReport {
    const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
    const root = doc.documentElement;
    if (doc.getElementsByTagName("parsererror").length > 0 || root.localName !== "svg") {
        throw new Error("This file is not valid SVG markup.");
    }

    const removed: string[] = [];
    const counts = new Map<string, number>();
    let idCount = 0;

    // Processing instructions (e.g. <?xml-stylesheet href="https://…"?>) can load stylesheets.
    // Those before the root are dropped by serializing only the root; those inside it are removed here.
    for (const node of Array.from(doc.childNodes)) {
        if (node.nodeType === Node.PROCESSING_INSTRUCTION_NODE) removed.push("processing instruction");
    }
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_PROCESSING_INSTRUCTION);
    const innerPis: Node[] = [];
    while (walker.nextNode()) innerPis.push(walker.currentNode);
    for (const pi of innerPis) {
        removed.push("processing instruction");
        pi.parentNode?.removeChild(pi);
    }

    for (const el of Array.from(root.querySelectorAll("*")).concat(root)) {
        if (!root.contains(el)) continue; // inside an element already removed
        const tag = el.localName.toLowerCase();
        if (BLOCKED_ELEMENTS.has(tag)) {
            removed.push(`<${el.localName}> element`);
            el.remove();
            continue;
        }
        // SMIL can swap a link in after load, e.g. <set attributeName="href" to="https://…">.
        if (ANIMATION_ELEMENTS.has(tag) && isLinkAttr((el.getAttribute("attributeName") ?? "").toLowerCase())) {
            removed.push(`<${el.localName}> of a link`);
            el.remove();
            continue;
        }

        for (const attr of Array.from(el.attributes)) {
            const name = attr.name.toLowerCase();
            const value = attr.value.trim();
            if (name.startsWith("on")) {
                removed.push(`${attr.name} handler on <${el.localName}>`);
                el.removeAttribute(attr.name);
            } else if (isLinkAttr(name) && !isLocalRef(value)) {
                removed.push(`external reference on <${el.localName}>`);
                el.removeAttribute(attr.name);
            } else if (name === "xml:base") {
                el.removeAttribute(attr.name);
            } else if (name === "style" || /url\(|\\|image-set|cross-fade|image\s*\(/i.test(value)) {
                // style="" and presentation attributes such as fill="url(…)" or filter="url(…)".
                const cleaned = cleanCss(value);
                if (cleaned === value) continue;
                removed.push(`external url() in ${attr.name} on <${el.localName}>`);
                if (cleaned === null) el.removeAttribute(attr.name);
                else el.setAttribute(attr.name, cleaned);
            }
        }

        if (tag === "style" && el.textContent) {
            const css = el.textContent;
            const cleaned = cleanCss(css);
            if (cleaned !== css) {
                removed.push("external url() or @import in <style>");
                el.textContent = cleaned ?? "";
            }
        }

        counts.set(el.localName, (counts.get(el.localName) ?? 0) + 1);
        if (el.hasAttribute("id")) idCount++;
    }

    const viewBox = root.getAttribute("viewBox");
    const widthAttr = root.getAttribute("width");
    const heightAttr = root.getAttribute("height");
    const vb = viewBox?.trim().split(/[\s,]+/).map(Number);
    const vbW = vb && vb.length === 4 && vb[2] > 0 ? vb[2] : null;
    const vbH = vb && vb.length === 4 && vb[3] > 0 ? vb[3] : null;
    let width = absoluteLength(widthAttr) ?? vbW ?? 300;
    let height = absoluteLength(heightAttr) ?? vbH ?? 150;
    if (absoluteLength(widthAttr) === null && absoluteLength(heightAttr) !== null && vbW && vbH) width = (height * vbW) / vbH;
    if (absoluteLength(heightAttr) === null && absoluteLength(widthAttr) !== null && vbW && vbH) height = (width * vbH) / vbW;

    return {
        svg: new XMLSerializer().serializeToString(root),
        removed,
        width: Math.max(1, Math.round(width)),
        height: Math.max(1, Math.round(height)),
        viewBox,
        widthAttr,
        heightAttr,
        elementCounts: [...counts.entries()].sort((a, b) => b[1] - a[1]),
        idCount,
    };
}

function absoluteLength(value: string | null): number | null {
    if (!value) return null;
    const m = value.trim().match(/^([\d.]+)(px)?$/);
    return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

/** A sanitized SVG blob with explicit pixel dimensions so every browser rasterizes it at a known size. */
export function svgBlob(report: SvgReport): Blob {
    const doc = new DOMParser().parseFromString(report.svg, "image/svg+xml");
    doc.documentElement.setAttribute("width", String(report.width));
    doc.documentElement.setAttribute("height", String(report.height));
    if (!report.viewBox) doc.documentElement.setAttribute("viewBox", `0 0 ${report.width} ${report.height}`);
    return new Blob([new XMLSerializer().serializeToString(doc)], { type: "image/svg+xml" });
}

// ------------------------------------------------------------------ decode

export type DecodedImage = {
    source: CanvasImageSource;
    width: number;
    height: number;
    kind: SourceKind;
    /** Sanitized SVG details when the input was SVG. */
    svg?: SvgReport;
    close: () => void;
};

export async function decodeImage(file: File): Promise<DecodedImage> {
    const kind = await readKind(file);
    const fail = (why: string) => new Error(`Could not open this ${kind === "unknown" ? "file" : KIND_LABEL[kind]} as an image: ${why}`);

    if (kind === "svg") {
        const report = sanitizeSvg(await file.text());
        const url = URL.createObjectURL(svgBlob(report));
        try {
            const img = new Image();
            img.decoding = "async";
            img.src = url;
            await img.decode().catch(() => {
                throw fail("the SVG could not be rendered.");
            });
            return { source: img, width: report.width, height: report.height, kind, svg: report, close: () => URL.revokeObjectURL(url) };
        } catch (e) {
            URL.revokeObjectURL(url);
            throw e;
        }
    }

    if (kind === "unknown") throw fail("the format is not a supported image type.");

    let blob: Blob = file;
    if (kind === "heic") {
        const heic2any = (await import("heic2any")).default;
        const converted = await heic2any({ blob: file, toType: "image/png" }).catch(() => {
            throw fail("the HEIC data could not be converted.");
        });
        blob = Array.isArray(converted) ? converted[0] : converted;
    }

    try {
        const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
        return { source: bitmap, width: bitmap.width, height: bitmap.height, kind, close: () => bitmap.close() };
    } catch {
        throw fail(kind === "avif" ? "this browser cannot decode AVIF." : "the data is damaged or unsupported.");
    }
}

// ------------------------------------------------------------------ transform

export function clampCrop(crop: Crop | null, width: number, height: number): Crop {
    if (!crop) return { x: 0, y: 0, width, height };
    const x = Math.min(Math.max(0, Math.round(crop.x)), width - 1);
    const y = Math.min(Math.max(0, Math.round(crop.y)), height - 1);
    return {
        x,
        y,
        width: Math.max(1, Math.min(Math.round(crop.width), width - x)),
        height: Math.max(1, Math.min(Math.round(crop.height), height - y)),
    };
}

/** Final output size after crop, rotation and proportional resize. */
export function outputSize(settings: ImageSettings, width: number, height: number) {
    const crop = clampCrop(settings.crop, width, height);
    const turned = settings.rotate === 90 || settings.rotate === 270;
    const w = turned ? crop.height : crop.width;
    const h = turned ? crop.width : crop.height;

    let scale = 1;
    if (settings.width && settings.height) scale = Math.min(settings.width / w, settings.height / h);
    else if (settings.width) scale = settings.width / w;
    else if (settings.height) scale = settings.height / h;
    if (!settings.upscale) scale = Math.min(scale, 1);

    return { crop, width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

export function resolveFormat(format: OutputFormat, kind: SourceKind): RasterFormat {
    if (format !== "original") return format;
    if (kind === "jpeg") return "jpeg";
    if (kind === "webp") return "webp";
    return "png";
}

export function renderImage(image: DecodedImage, settings: ImageSettings, format: RasterFormat): HTMLCanvasElement {
    const { crop, width, height } = outputSize(settings, image.width, image.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser could not create a drawing canvas.");

    if (!FORMAT_INFO[format].alpha) {
        ctx.fillStyle = settings.background;
        ctx.fillRect(0, 0, width, height);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    const turned = settings.rotate === 90 || settings.rotate === 270;
    const drawW = turned ? height : width;
    const drawH = turned ? width : height;
    ctx.translate(width / 2, height / 2);
    ctx.rotate((settings.rotate * Math.PI) / 180);
    ctx.scale(settings.flipH ? -1 : 1, settings.flipV ? -1 : 1);
    ctx.drawImage(image.source, crop.x, crop.y, crop.width, crop.height, -drawW / 2, -drawH / 2, drawW, drawH);
    return canvas;
}

// ------------------------------------------------------------------ encode

function canvasBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
    return new Promise((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The browser could not encode this image."))), mime, quality),
    );
}

export async function encodeCanvas(canvas: HTMLCanvasElement, format: RasterFormat, quality: number): Promise<Blob> {
    const png = await canvasBlob(canvas, "image/png");
    if (format === "png") return png;

    // Lossless PNG hand-off to the existing jSquash worker (MozJPEG / libwebp).
    try {
        const file = new File([png], "frame.png", { type: "image/png" });
        const result = await compressFile(
            { id: generateId(), file, name: file.name, originalSize: file.size, status: "pending" },
            { format, quality, parallelWorkers: 1 },
            () => {},
        );
        if (result.status === "done" && result.compressedBlob) return result.compressedBlob;
    } catch {
        // fall through to the canvas encoder
    }
    const blob = await canvasBlob(canvas, FORMAT_INFO[format].mime, quality / 100);
    if ((await readKind(blob)) !== format) throw new Error(`This browser cannot encode ${FORMAT_INFO[format].label}.`);
    return blob;
}

/** Release the encoder workers after a batch. */
export function releaseEncoders() {
    getWorkerPool(1).terminate();
}

export type ProcessedImage = {
    blob: Blob;
    format: RasterFormat;
    width: number;
    height: number;
    inputWidth: number;
    inputHeight: number;
    inputKind: SourceKind;
};

/** Decode → transform → encode, then reopen the output to confirm its signature and size. */
export async function processImage(file: File, settings: ImageSettings): Promise<ProcessedImage> {
    const image = await decodeImage(file);
    try {
        const format = resolveFormat(settings.format, image.kind);
        const blob = await encodeCanvas(renderImage(image, settings, format), format, settings.quality);
        const check = await verifyImage(blob, format);
        return { blob, format, ...check, inputWidth: image.width, inputHeight: image.height, inputKind: image.kind };
    } finally {
        image.close();
    }
}

export async function verifyImage(blob: Blob, format: RasterFormat) {
    if ((await readKind(blob)) !== format) throw new Error(`Encoded output is not a valid ${FORMAT_INFO[format].label} file.`);
    const bitmap = await createImageBitmap(blob).catch(() => {
        throw new Error("Encoded output could not be reopened.");
    });
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
}

// ------------------------------------------------------------------ naming & ZIP

export function baseName(name: string) {
    return name.replace(/\.[^./\\]+$/, "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").trim() || "image";
}

/** Hands out collision-free file names (case-insensitive): a.webp, a-2.webp, … */
export class NameAllocator {
    private used = new Set<string>();

    take(base: string, ext: string) {
        let name = `${base}.${ext}`;
        for (let i = 2; this.used.has(name.toLowerCase()); i++) name = `${base}-${i}.${ext}`;
        this.used.add(name.toLowerCase());
        return name;
    }
}

export async function zipFiles(entries: { path: string; data: Blob | string }[]): Promise<Blob> {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    for (const e of entries) zip.file(e.path, e.data);
    return zip.generateAsync({ type: "blob", compression: "STORE" });
}

// ------------------------------------------------------------------ colors

export type Swatch = { hex: string; rgb: [number, number, number]; share: number };

export function toHex([r, g, b]: [number, number, number]) {
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** Draw a decoded image to a canvas of at most `maxSide` pixels on its longest edge. */
export function rasterize(image: DecodedImage, maxSide = Infinity): HTMLCanvasElement {
    const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext("2d", { willReadFrequently: true })!.drawImage(image.source, 0, 0, canvas.width, canvas.height);
    return canvas;
}

/** Median-cut palette of opaque pixels, most common colors first. */
export function extractPalette(canvas: HTMLCanvasElement, count: number): Swatch[] {
    const { data } = canvas.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height);
    const pixels: [number, number, number][] = [];
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] >= 128) pixels.push([data[i], data[i + 1], data[i + 2]]);
    if (pixels.length === 0) return [];

    let boxes = [pixels];
    while (boxes.length < count) {
        let best = -1, bestRange = 0, channel = 0;
        boxes.forEach((box, i) => {
            if (box.length < 2) return;
            for (let c = 0; c < 3; c++) {
                let min = 255, max = 0;
                for (const p of box) { if (p[c] < min) min = p[c]; if (p[c] > max) max = p[c]; }
                if (max - min > bestRange) { bestRange = max - min; best = i; channel = c; }
            }
        });
        if (best < 0) break;
        const box = boxes[best].sort((a, b) => a[channel] - b[channel]);
        const mid = box.length >> 1;
        boxes = [...boxes.slice(0, best), box.slice(0, mid), box.slice(mid), ...boxes.slice(best + 1)];
    }

    // Flat-color images split into identical boxes; merge them by hex.
    const merged = new Map<string, Swatch>();
    for (const box of boxes) {
        const sum = box.reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]);
        const rgb = sum.map((v) => Math.round(v / box.length)) as [number, number, number];
        const hex = toHex(rgb);
        const share = box.length / pixels.length + (merged.get(hex)?.share ?? 0);
        merged.set(hex, { hex, rgb, share });
    }
    return [...merged.values()].sort((a, b) => b.share - a.share);
}

/** Pixel-level difference between two same-size canvases. */
export function compareCanvases(a: HTMLCanvasElement, b: HTMLCanvasElement) {
    const da = a.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, a.width, a.height).data;
    const db = b.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, b.width, b.height).data;
    let changed = 0, total = 0;
    for (let i = 0; i < da.length; i += 4) {
        const d = Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) + Math.abs(da[i + 3] - db[i + 3]);
        total += d;
        if (d > 0) changed++;
    }
    const pixels = da.length / 4;
    return { changedShare: changed / pixels, meanDifference: total / (pixels * 4 * 255) };
}

export function formatBytes(bytes: number) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
