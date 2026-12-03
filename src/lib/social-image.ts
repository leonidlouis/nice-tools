// Social share images at exact pixel sizes. Layout math (crop/fit, focal point,
// safe areas, text wrapping) is pure; drawing uses a canvas and the image engine's encoders.

import { encodeCanvas, verifyImage, type DecodedImage, type RasterFormat } from "@/lib/image-engine";

export type ZoneKind = "keep" | "covered";

/** Preview-only guide in output pixels. "keep" marks where text stays visible; "covered" marks areas UI hides or crops. */
export type Zone = { label: string; kind: ZoneKind; x: number; y: number; width: number; height: number };

export type SocialPreset = {
    id: string;
    platform: string;
    label: string;
    width: number;
    height: number;
    /** "documented" sizes come from the platform's own help pages; "product" sizes are this tool's recommendation. */
    basis: "documented" | "product";
    source: string;
    url?: string;
    zones: Zone[];
    /** The platform shows this image in a circle. */
    round?: boolean;
};

const band = (label: string, w: number, h: number, size: number): Zone[] => [
    { label, kind: "covered", x: 0, y: 0, width: w, height: size },
    { label, kind: "covered", x: 0, y: h - size, width: w, height: size },
];

export const SOCIAL_PRESETS: readonly SocialPreset[] = [
    {
        id: "instagram-portrait", platform: "Instagram", label: "Instagram post · portrait 4:5", width: 1080, height: 1350, basis: "documented",
        source: "Instagram Help: 1080 px wide, aspect ratio from 1.91:1 to 4:5", url: "https://help.instagram.com/1631821640426723",
        zones: [{ label: "Profile grid shows a 3:4 crop (approx.)", kind: "keep", x: 34, y: 0, width: 1012, height: 1350 }],
    },
    {
        id: "instagram-square", platform: "Instagram", label: "Instagram post · square", width: 1080, height: 1080, basis: "documented",
        source: "Instagram Help: 1080 px wide, aspect ratio from 1.91:1 to 4:5", url: "https://help.instagram.com/1631821640426723", zones: [],
    },
    {
        id: "instagram-story", platform: "Instagram", label: "Instagram story · 9:16", width: 1080, height: 1920, basis: "documented",
        source: "Meta Business Help, Stories design: 1080×1920, keep about 14% (250 px) at top and bottom free of text", url: "https://www.facebook.com/business/help/2222978001316177",
        zones: band("Story controls cover this", 1080, 1920, 250),
    },
    {
        id: "x-post", platform: "X", label: "X post image · 16:9", width: 1600, height: 900, basis: "product",
        source: "Product preset. X Help shows single images from 2:1 to 3:4 in full", url: "https://help.x.com/en/using-x/posting-gifs-and-pictures", zones: [],
    },
    {
        id: "x-header", platform: "X", label: "X header", width: 1500, height: 500, basis: "documented",
        source: "X Help: header 1500×500; about 60 px at top and bottom may be cropped", url: "https://help.x.com/en/managing-your-account/how-to-customize-your-profile",
        zones: [...band("May be cropped", 1500, 500, 60), { label: "Profile photo overlaps (approx.)", kind: "covered", x: 40, y: 330, width: 340, height: 170 }],
    },
    {
        id: "x-avatar", platform: "X", label: "X profile photo", width: 400, height: 400, basis: "documented", round: true,
        source: "X Help: profile photo 400×400", url: "https://help.x.com/en/managing-your-account/how-to-customize-your-profile", zones: [],
    },
    {
        id: "linkedin-post", platform: "LinkedIn", label: "LinkedIn link post", width: 1200, height: 627, basis: "documented",
        source: "LinkedIn Help: link post image 1200×627", url: "https://www.linkedin.com/help/lms/answer/a567368", zones: [],
    },
    {
        id: "linkedin-banner", platform: "LinkedIn", label: "LinkedIn profile banner", width: 1584, height: 396, basis: "documented",
        source: "LinkedIn Help: profile background 1584×396", url: "https://www.linkedin.com/help/linkedin/answer/a568217",
        zones: [{ label: "Profile photo overlaps (approx.)", kind: "covered", x: 40, y: 200, width: 400, height: 196 }],
    },
    {
        id: "youtube-thumbnail", platform: "YouTube", label: "YouTube thumbnail · 4K", width: 3840, height: 2160, basis: "documented",
        source: "YouTube Help: custom thumbnails, 16:9, 3840×2160 recommended", url: "https://support.google.com/youtube/answer/72431",
        zones: [{ label: "Video length badge (approx.)", kind: "covered", x: 3280, y: 1900, width: 480, height: 200 }],
    },
    {
        id: "youtube-thumbnail-hd", platform: "YouTube", label: "YouTube thumbnail · 1280×720", width: 1280, height: 720, basis: "product",
        source: "Product preset: smaller 16:9 file for the same slot",
        zones: [{ label: "Video length badge (approx.)", kind: "covered", x: 1093, y: 633, width: 160, height: 67 }],
    },
    {
        id: "youtube-banner", platform: "YouTube", label: "YouTube channel banner", width: 2560, height: 1440, basis: "documented",
        source: "YouTube Help: banner 2560×1440; text and logos inside the centred safe area (1235×338 at 2048 wide)", url: "https://support.google.com/youtube/answer/2972003",
        zones: [{ label: "Safe area on every device", kind: "keep", x: 508, y: 508, width: 1544, height: 423 }],
    },
    {
        id: "og-image", platform: "Web", label: "Open Graph share image", width: 1200, height: 630, basis: "product",
        source: "Product preset. The Open Graph protocol sets no size; 1200×630 (1.91:1) suits most link previews", url: "https://ogp.me/",
        zones: [],
    },
    {
        id: "profile-1024", platform: "Any", label: "Profile picture · 1024 square", width: 1024, height: 1024, basis: "product", round: true,
        source: "Product preset: large square that platforms scale down", zones: [],
    },
];

export function socialPreset(id: string): SocialPreset {
    const preset = SOCIAL_PRESETS.find((p) => p.id === id);
    if (!preset) throw new Error(`Unknown preset ${id}.`);
    return preset;
}

// ------------------------------------------------------------------ placement

export type Fit = "cover" | "contain";
export type Point = { x: number; y: number };
export type Placement = { sx: number; sy: number; sw: number; sh: number; dx: number; dy: number; dw: number; dh: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/**
 * Where the source lands in the output. "cover" fills and crops around the focal
 * point; "contain" shows the whole image and aligns it toward the focal point.
 * `zoom` (≥ 1) enlarges past the fit, cropping around the focal point.
 */
export function placeSource(src: { width: number; height: number }, out: { width: number; height: number }, fit: Fit, focus: Point, zoom = 1): Placement {
    const base = fit === "cover" ? Math.max(out.width / src.width, out.height / src.height) : Math.min(out.width / src.width, out.height / src.height);
    const scale = base * Math.max(1, zoom);
    const axis = (s: number, o: number, f: number) => {
        const drawn = s * scale;
        if (drawn <= o + 1e-6) return { s0: 0, sLen: s, d0: (o - drawn) * f, dLen: drawn };
        const sLen = o / scale;
        return { s0: clamp(f * s - sLen / 2, 0, s - sLen), sLen, d0: 0, dLen: o };
    };
    const x = axis(src.width, out.width, clamp(focus.x, 0, 1));
    const y = axis(src.height, out.height, clamp(focus.y, 0, 1));
    return { sx: x.s0, sy: y.s0, sw: x.sLen, sh: y.sLen, dx: x.d0, dy: y.d0, dw: x.dLen, dh: y.dLen };
}

// ------------------------------------------------------------------ text

export type Palette = { id: string; label: string; background: string; text: string; accent: string };

export const PALETTES: readonly Palette[] = [
    { id: "ink", label: "Ink", background: "#111827", text: "#ffffff", accent: "#f59e0b" },
    { id: "paper", label: "Paper", background: "#f7f3ea", text: "#1c1917", accent: "#c2410c" },
    { id: "ocean", label: "Ocean", background: "#0c4a6e", text: "#f0f9ff", accent: "#38bdf8" },
    { id: "forest", label: "Forest", background: "#14532d", text: "#f0fdf4", accent: "#a3e635" },
    { id: "berry", label: "Berry", background: "#701a75", text: "#fdf4ff", accent: "#f9a8d4" },
];

export type TextOverlay = {
    headline: string;
    body: string;
    palette: Palette;
    position: "top" | "center" | "bottom";
    align: "left" | "center";
    /** Tinted band behind the text so it reads over a photo. */
    scrim: boolean;
};

export type Box = { x: number; y: number; width: number; height: number };

/** Where text goes: inside the "keep" zone if there is one, clear of full-width covered bands, with a margin. */
export function textBox(preset: Pick<SocialPreset, "width" | "height" | "zones">): Box {
    const keep = preset.zones.find((z) => z.kind === "keep");
    let box: Box = keep ? { x: keep.x, y: keep.y, width: keep.width, height: keep.height } : { x: 0, y: 0, width: preset.width, height: preset.height };
    for (const z of preset.zones) {
        if (z.kind !== "covered" || z.width < preset.width) continue;
        if (z.y === 0) box = { ...box, y: Math.max(box.y, z.height), height: box.height - Math.max(0, z.height - box.y) };
        else box = { ...box, height: Math.min(box.height, z.y - box.y) };
    }
    const margin = Math.round(Math.min(box.width, box.height) * 0.08);
    return { x: box.x + margin, y: box.y + margin, width: box.width - 2 * margin, height: box.height - 2 * margin };
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Greedy word wrap that keeps typed line breaks and breaks words (or unspaced scripts) that are wider than the line. */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
    const lines: string[] = [];
    for (const paragraph of text.replace(/\r\n?/g, "\n").split("\n")) {
        let line = "";
        for (const word of paragraph.split(/(?<=\s)/u)) {
            const candidate = line + word;
            if (measure(candidate.trimEnd()) <= maxWidth) {
                line = candidate;
                continue;
            }
            if (line.trim()) lines.push(line.trimEnd());
            line = "";
            if (measure(word.trimEnd()) <= maxWidth) {
                line = word;
                continue;
            }
            for (const { segment } of graphemes.segment(word)) {
                if (line && measure((line + segment).trimEnd()) > maxWidth) {
                    lines.push(line.trimEnd());
                    line = "";
                }
                line += segment;
            }
        }
        lines.push(line.trimEnd());
    }
    return lines;
}

export type TextLayout = { headline: { size: number; lines: string[] }; body: { size: number; lines: string[] }; gap: number; height: number };

export const FONT_STACK = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Helvetica Neue", Arial, sans-serif';
const HEADLINE_LEADING = 1.15;
const BODY_LEADING = 1.35;

/**
 * Largest headline size (body at 45% of it) at which both blocks fit the box.
 * `measure(text, px, bold)` returns the drawn width.
 */
export function layoutText(headline: string, body: string, box: Box, measure: (s: string, px: number, bold: boolean) => number): TextLayout {
    const h = headline.trim();
    const b = body.trim();
    let size = Math.max(8, Math.round(Math.min(box.height * 0.3, box.width * 0.12)));
    for (;;) {
        const bodySize = Math.max(6, Math.round(size * (h ? 0.45 : 0.6)));
        const hl = h ? wrapText(h, box.width, (s) => measure(s, size, true)) : [];
        const bl = b ? wrapText(b, box.width, (s) => measure(s, bodySize, false)) : [];
        const gap = hl.length && bl.length ? Math.round(size * 0.4) : 0;
        const height = hl.length * size * HEADLINE_LEADING + gap + bl.length * bodySize * BODY_LEADING;
        if (height <= box.height || size <= 8) return { headline: { size, lines: hl }, body: { size: bodySize, lines: bl }, gap, height };
        size = Math.max(8, Math.floor(size * 0.92));
    }
}

// ------------------------------------------------------------------ render

export type SocialDesign = {
    preset: SocialPreset;
    fit: Fit;
    focus: Point;
    zoom: number;
    background: string;
    overlay: TextOverlay | null;
    /** Transparent outside a centred circle (profile pictures). */
    circle: boolean;
};

export const MAX_SOCIAL_SOURCE_PIXELS = 50_000_000;
export const MAX_SOCIAL_SOURCE_BYTES = 60 * 1024 * 1024;

const font = (px: number, bold: boolean) => `${bold ? 700 : 400} ${px}px ${FONT_STACK}`;

/** Draw the design at its exact preset size. Safe-area guides are never drawn into the image. */
export function renderSocial(image: DecodedImage | null, design: SocialDesign): HTMLCanvasElement {
    const { width, height } = design.preset;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser could not create a drawing canvas.");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    ctx.fillStyle = design.background;
    ctx.fillRect(0, 0, width, height);
    if (image) {
        const p = placeSource(image, { width, height }, design.fit, design.focus, design.zoom);
        ctx.drawImage(image.source, p.sx, p.sy, p.sw, p.sh, p.dx, p.dy, p.dw, p.dh);
    }
    if (design.overlay && (design.overlay.headline.trim() || design.overlay.body.trim())) drawOverlay(ctx, design, !!image);

    if (design.circle) {
        ctx.globalCompositeOperation = "destination-in";
        ctx.beginPath();
        ctx.arc(width / 2, height / 2, Math.min(width, height) / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = "source-over";
    }
    return canvas;
}

function drawOverlay(ctx: CanvasRenderingContext2D, design: SocialDesign, overImage: boolean) {
    const o = design.overlay!;
    const box = textBox(design.preset);
    const measure = (s: string, px: number, bold: boolean) => {
        ctx.font = font(px, bold);
        return ctx.measureText(s).width;
    };
    const layout = layoutText(o.headline, o.body, box, measure);
    const top = o.position === "top" ? box.y : o.position === "center" ? box.y + (box.height - layout.height) / 2 : box.y + box.height - layout.height;

    if (overImage && o.scrim) {
        const pad = Math.round(Math.min(design.preset.width, design.preset.height) * 0.05);
        ctx.globalAlpha = 0.78;
        ctx.fillStyle = o.palette.background;
        ctx.fillRect(0, Math.max(0, top - pad), design.preset.width, Math.min(design.preset.height, layout.height + 2 * pad));
        ctx.globalAlpha = 1;
    }

    const x = o.align === "center" ? box.x + box.width / 2 : box.x;
    ctx.textAlign = o.align;
    ctx.textBaseline = "top";
    let y = top;
    if (layout.headline.lines.length) {
        const bar = Math.max(2, Math.round(layout.headline.size * 0.08));
        ctx.fillStyle = o.palette.accent;
        const barWidth = Math.round(layout.headline.size * 1.2);
        ctx.fillRect(o.align === "center" ? x - barWidth / 2 : x, Math.max(0, y - bar * 3), barWidth, bar);
    }
    ctx.fillStyle = o.palette.text;
    ctx.font = font(layout.headline.size, true);
    for (const line of layout.headline.lines) {
        ctx.fillText(line, x, y + layout.headline.size * 0.08);
        y += layout.headline.size * HEADLINE_LEADING;
    }
    y += layout.gap;
    ctx.font = font(layout.body.size, false);
    for (const line of layout.body.lines) {
        ctx.fillText(line, x, y + layout.body.size * 0.12);
        y += layout.body.size * BODY_LEADING;
    }
}

export type SocialExport = { blob: Blob; name: string; width: number; height: number; format: RasterFormat };

/** Encode, then reopen the file to confirm it has exactly the preset's pixel size. */
export async function exportSocial(canvas: HTMLCanvasElement, preset: SocialPreset, format: RasterFormat, quality: number, suffix = ""): Promise<SocialExport> {
    const blob = await encodeCanvas(canvas, format, quality);
    const size = await verifyImage(blob, format);
    if (size.width !== preset.width || size.height !== preset.height) {
        throw new Error(`The encoded image is ${size.width}×${size.height}, not ${preset.width}×${preset.height}.`);
    }
    const ext = format === "jpeg" ? "jpg" : format;
    return { blob, name: `${preset.id}${suffix}-${preset.width}x${preset.height}.${ext}`, ...size, format };
}
