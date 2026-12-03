// Favicon, ICO and app icon exports. Byte formats (ICO, manifest, Xcode
// Contents.json) are pure; rendering uses a canvas and the image engine's PNG encoder.

import { encodeCanvas, verifyImage, zipFiles, type DecodedImage } from "@/lib/image-engine";

/** Sources larger than this are refused before rendering icons from them. */
export const MAX_ICON_SOURCE_PIXELS = 25_000_000;
export const MAX_ICON_SOURCE_BYTES = 40 * 1024 * 1024;

// ------------------------------------------------------------------ ICO

export type IcoImage = { width: number; height: number; png: Uint8Array };

export type IcoEntry = { width: number; height: number; bitCount: number; size: number; offset: number; png: boolean };

/**
 * Pack PNG images into an ICO container (Windows Vista+ and every browser read
 * PNG-compressed entries). Sizes must be square, 1–256 px, and unique.
 */
export function encodeIco(images: IcoImage[]): Uint8Array {
    if (images.length === 0) throw new Error("An ICO needs at least one size.");
    const seen = new Set<number>();
    for (const img of images) {
        if (img.width !== img.height || img.width < 1 || img.width > 256) throw new Error(`ICO sizes must be square and at most 256 px (got ${img.width}×${img.height}).`);
        if (seen.has(img.width)) throw new Error(`Duplicate ICO size ${img.width}.`);
        seen.add(img.width);
        if (!isPng(img.png)) throw new Error(`The ${img.width} px image is not a PNG.`);
    }
    const sorted = [...images].sort((a, b) => a.width - b.width);
    const headerSize = 6 + 16 * sorted.length;
    const total = headerSize + sorted.reduce((n, img) => n + img.png.length, 0);
    const out = new Uint8Array(total);
    const view = new DataView(out.buffer);
    view.setUint16(0, 0, true); // reserved
    view.setUint16(2, 1, true); // type 1 = icon
    view.setUint16(4, sorted.length, true);
    let offset = headerSize;
    sorted.forEach((img, i) => {
        const e = 6 + 16 * i;
        out[e] = img.width === 256 ? 0 : img.width;
        out[e + 1] = img.height === 256 ? 0 : img.height;
        out[e + 2] = 0; // palette colors
        out[e + 3] = 0; // reserved
        view.setUint16(e + 4, 1, true); // color planes
        view.setUint16(e + 6, 32, true); // bits per pixel
        view.setUint32(e + 8, img.png.length, true);
        view.setUint32(e + 12, offset, true);
        out.set(img.png, offset);
        offset += img.png.length;
    });
    return out;
}

/** Read an ICO directory and check that every entry points at data inside the file. */
export function parseIco(bytes: Uint8Array): IcoEntry[] {
    if (bytes.length < 6) throw new Error("Too short to be an ICO file.");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint16(0, true) !== 0 || view.getUint16(2, true) !== 1) throw new Error("Missing the ICO signature.");
    const count = view.getUint16(4, true);
    if (count === 0 || bytes.length < 6 + 16 * count) throw new Error("The ICO directory is incomplete.");
    const entries: IcoEntry[] = [];
    for (let i = 0; i < count; i++) {
        const e = 6 + 16 * i;
        const size = view.getUint32(e + 8, true);
        const offset = view.getUint32(e + 12, true);
        if (offset + size > bytes.length || offset < 6 + 16 * count) throw new Error(`ICO image ${i + 1} points outside the file.`);
        entries.push({
            width: bytes[e] || 256,
            height: bytes[e + 1] || 256,
            bitCount: view.getUint16(e + 6, true),
            size,
            offset,
            png: isPng(bytes.subarray(offset, offset + 8)),
        });
    }
    return entries;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function isPng(bytes: Uint8Array) {
    return PNG_SIGNATURE.every((b, i) => bytes[i] === b);
}

/** Width and height from a PNG's IHDR chunk. */
export function pngSize(bytes: Uint8Array) {
    if (!isPng(bytes) || bytes.length < 24) throw new Error("Not a PNG file.");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
}

// ------------------------------------------------------------------ plans

export type IconStyle = {
    /** Fraction of the icon left empty on each side, 0…0.4. */
    padding: number;
    /** Fill behind the art, or null to keep transparency. */
    background: string | null;
    /** Corner radius as a fraction of the size, 0…0.5 (0.5 = circle). */
    radius: number;
};

export type PlannedFile = {
    path: string;
    size: number;
    /** Forces an opaque fill (iOS and Apple touch icons cannot be transparent). */
    opaque?: boolean;
    /** Overrides the corner radius (Android round launcher icons). */
    radius?: number;
};

export const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256] as const;
export const DEFAULT_ICO_SIZES = [16, 32, 48, 256];
export const FAVICON_ICO_SIZES = [16, 32, 48];

export const FAVICON_FILES: PlannedFile[] = [
    { path: "favicon-16x16.png", size: 16 },
    { path: "favicon-32x32.png", size: 32 },
    { path: "favicon-48x48.png", size: 48 },
    { path: "apple-touch-icon.png", size: 180, opaque: true },
    { path: "android-chrome-192x192.png", size: 192 },
    { path: "android-chrome-512x512.png", size: 512 },
];

export type AppPlatform = "ios" | "android";

const IOS_ICONS: { size: number; idiom: string; point: number; scale: number }[] = [
    { idiom: "iphone", point: 20, scale: 2, size: 40 },
    { idiom: "iphone", point: 20, scale: 3, size: 60 },
    { idiom: "iphone", point: 29, scale: 2, size: 58 },
    { idiom: "iphone", point: 29, scale: 3, size: 87 },
    { idiom: "iphone", point: 40, scale: 2, size: 80 },
    { idiom: "iphone", point: 40, scale: 3, size: 120 },
    { idiom: "iphone", point: 60, scale: 2, size: 120 },
    { idiom: "iphone", point: 60, scale: 3, size: 180 },
    { idiom: "ipad", point: 20, scale: 1, size: 20 },
    { idiom: "ipad", point: 20, scale: 2, size: 40 },
    { idiom: "ipad", point: 29, scale: 1, size: 29 },
    { idiom: "ipad", point: 29, scale: 2, size: 58 },
    { idiom: "ipad", point: 40, scale: 1, size: 40 },
    { idiom: "ipad", point: 40, scale: 2, size: 80 },
    { idiom: "ipad", point: 76, scale: 1, size: 76 },
    { idiom: "ipad", point: 76, scale: 2, size: 152 },
    { idiom: "ipad", point: 83.5, scale: 2, size: 167 },
    { idiom: "ios-marketing", point: 1024, scale: 1, size: 1024 },
];

const IOS_DIR = "ios/AppIcon.appiconset";
const iosName = (size: number) => `icon-${size}.png`;

const ANDROID_DENSITIES: [string, number][] = [
    ["mdpi", 48],
    ["hdpi", 72],
    ["xhdpi", 96],
    ["xxhdpi", 144],
    ["xxxhdpi", 192],
];

export function appIconFiles(platforms: AppPlatform[]): PlannedFile[] {
    const files: PlannedFile[] = [];
    if (platforms.includes("ios")) {
        for (const size of [...new Set(IOS_ICONS.map((i) => i.size))].sort((a, b) => b - a)) {
            files.push({ path: `${IOS_DIR}/${iosName(size)}`, size, opaque: true, radius: 0 });
        }
    }
    if (platforms.includes("android")) {
        for (const [density, size] of ANDROID_DENSITIES) {
            files.push({ path: `android/mipmap-${density}/ic_launcher.png`, size });
            files.push({ path: `android/mipmap-${density}/ic_launcher_round.png`, size, radius: 0.5 });
        }
        files.push({ path: "android/play-store-512.png", size: 512, opaque: true, radius: 0 });
    }
    return files;
}

/** Xcode asset catalog index for the iOS icon set. */
export function iosContentsJson(): string {
    return JSON.stringify(
        {
            images: IOS_ICONS.map((i) => ({
                filename: iosName(i.size),
                idiom: i.idiom,
                scale: `${i.scale}x`,
                size: `${i.point}x${i.point}`,
            })),
            info: { author: "xcode", version: 1 },
        },
        null,
        2,
    );
}

export function webManifest({ name, themeColor, backgroundColor }: { name: string; themeColor: string; backgroundColor: string }) {
    return JSON.stringify(
        {
            name,
            short_name: name,
            icons: [
                { src: "/android-chrome-192x192.png", sizes: "192x192", type: "image/png" },
                { src: "/android-chrome-512x512.png", sizes: "512x512", type: "image/png" },
            ],
            theme_color: themeColor,
            background_color: backgroundColor,
            display: "standalone",
        },
        null,
        2,
    );
}

export function faviconHtml(themeColor: string) {
    return [
        '<link rel="icon" href="/favicon.ico" sizes="48x48">',
        '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">',
        '<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">',
        '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">',
        '<link rel="manifest" href="/site.webmanifest">',
        `<meta name="theme-color" content="${themeColor}">`,
        "",
    ].join("\n");
}

/** Up to three user-perceived characters, so emoji and accents stay whole. */
export function iconText(input: string, max = 3) {
    const trimmed = input.trim();
    const parts = typeof Intl !== "undefined" && "Segmenter" in Intl
        ? [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(trimmed)].map((s) => s.segment)
        : Array.from(trimmed);
    return parts.slice(0, max).join("");
}

// ------------------------------------------------------------------ rendering

/** Draws the icon art into the box (x, y, w, h) of a 2D context. */
export type IconArt = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => void;

/** Fit a decoded image inside the box, keeping its proportions. */
export function imageArt(image: DecodedImage): IconArt {
    return (ctx, x, y, w, h) => {
        const scale = Math.min(w / image.width, h / image.height);
        const dw = image.width * scale;
        const dh = image.height * scale;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(image.source, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    };
}

export type TextIcon = { text: string; color: string; font: "sans" | "serif" | "mono"; bold: boolean };

const FONTS: Record<TextIcon["font"], string> = {
    sans: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif',
    serif: 'ui-serif, Georgia, "Times New Roman", serif',
    mono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
};

/** Typed initials, sized from their measured ink bounds to fill the box. */
export function textArt({ text, color, font, bold }: TextIcon): IconArt {
    const label = iconText(text);
    return (ctx, x, y, w, h) => {
        if (!label) return;
        const family = `${bold ? "700" : "400"} 100px ${FONTS[font]}`;
        ctx.font = family;
        const m = ctx.measureText(label);
        const inkW = m.actualBoundingBoxLeft + m.actualBoundingBoxRight || m.width;
        const inkH = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent || 100;
        const scale = Math.min(w / inkW, h / inkH);
        ctx.font = `${bold ? "700" : "400"} ${100 * scale}px ${FONTS[font]}`;
        ctx.fillStyle = color;
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
        const left = x + (w - inkW * scale) / 2 + m.actualBoundingBoxLeft * scale;
        const base = y + (h - inkH * scale) / 2 + m.actualBoundingBoxAscent * scale;
        ctx.fillText(label, left, base);
    };
}

export function renderIcon(art: IconArt, size: number, style: IconStyle, overrides: { opaque?: boolean; radius?: number } = {}) {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser could not create a drawing canvas.");
    const radius = (overrides.radius ?? style.radius) * size;
    const background = style.background ?? (overrides.opaque ? "#ffffff" : null);
    if (radius > 0) {
        ctx.beginPath();
        ctx.roundRect(0, 0, size, size, Math.min(radius, size / 2));
        ctx.clip();
    }
    if (background) {
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, size, size);
    }
    const pad = Math.min(0.4, Math.max(0, style.padding)) * size;
    art(ctx, pad, pad, size - 2 * pad, size - 2 * pad);
    if (overrides.opaque && radius > 0) {
        // Opaque icons stay square; fill whatever the clip left transparent.
        const flat = document.createElement("canvas");
        flat.width = flat.height = size;
        const f = flat.getContext("2d")!;
        f.fillStyle = background!;
        f.fillRect(0, 0, size, size);
        f.drawImage(canvas, 0, 0);
        return flat;
    }
    return canvas;
}

export type RenderedFile = { path: string; blob: Blob; width: number; height: number };

/** Render and encode one PNG, then reopen it to confirm the exact pixel size. */
export async function renderPng(art: IconArt, file: PlannedFile, style: IconStyle): Promise<RenderedFile> {
    const blob = await encodeCanvas(renderIcon(art, file.size, style, file), "png", 100);
    const { width, height } = await verifyImage(blob, "png");
    if (width !== file.size || height !== file.size) throw new Error(`${file.path} came out ${width}×${height}, expected ${file.size}×${file.size}.`);
    return { path: file.path, blob, width, height };
}

export async function buildIco(art: IconArt, sizes: number[], style: IconStyle): Promise<Blob> {
    const images: IcoImage[] = [];
    for (const size of sizes) {
        const { blob } = await renderPng(art, { path: `${size}.png`, size }, style);
        images.push({ width: size, height: size, png: new Uint8Array(await blob.arrayBuffer()) });
    }
    const bytes = encodeIco(images);
    const entries = parseIco(bytes);
    if (entries.length !== sizes.length || !entries.every((e) => e.png)) throw new Error("The ICO file failed its own check.");
    return new Blob([bytes as BlobPart], { type: "image/x-icon" });
}

export type ZipManifestEntry = { path: string; width?: number; height?: number; bytes: number };

export async function buildFaviconZip(art: IconArt, style: IconStyle, meta: { name: string; themeColor: string }) {
    const entries: { path: string; data: Blob | string }[] = [];
    const listing: ZipManifestEntry[] = [];
    for (const file of FAVICON_FILES) {
        const r = await renderPng(art, file, style);
        entries.push({ path: r.path, data: r.blob });
        listing.push({ path: r.path, width: r.width, height: r.height, bytes: r.blob.size });
    }
    const ico = await buildIco(art, FAVICON_ICO_SIZES, style);
    entries.push({ path: "favicon.ico", data: ico });
    listing.push({ path: "favicon.ico", bytes: ico.size });
    const manifest = webManifest({ name: meta.name, themeColor: meta.themeColor, backgroundColor: style.background ?? "#ffffff" });
    const html = faviconHtml(meta.themeColor);
    entries.push({ path: "site.webmanifest", data: manifest }, { path: "favicon-head.html", data: html });
    listing.push({ path: "site.webmanifest", bytes: manifest.length }, { path: "favicon-head.html", bytes: html.length });
    return { zip: await zipFiles(entries), listing };
}

export async function buildAppIconZip(art: IconArt, style: IconStyle, platforms: AppPlatform[]) {
    const files = appIconFiles(platforms);
    if (files.length === 0) throw new Error("Choose at least one platform.");
    const entries: { path: string; data: Blob | string }[] = [];
    const listing: ZipManifestEntry[] = [];
    for (const file of files) {
        const r = await renderPng(art, file, style);
        entries.push({ path: file.path, data: r.blob });
        listing.push({ path: file.path, width: r.width, height: r.height, bytes: r.blob.size });
    }
    if (platforms.includes("ios")) {
        const json = iosContentsJson();
        entries.push({ path: `${IOS_DIR}/Contents.json`, data: json });
        listing.push({ path: `${IOS_DIR}/Contents.json`, bytes: json.length });
    }
    return { zip: await zipFiles(entries), listing };
}
