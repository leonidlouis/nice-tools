// Screenshot frames, stitching and the Release Screenshot Kit. Layout, caption
// wrapping, frame geometry, naming and saved settings are pure and testable;
// drawing uses one canvas code path for both the preview and the export, and
// every export is re-opened to confirm its real size.

import { baseName, FORMAT_INFO, type RasterFormat } from "@/lib/image-engine";
import { combineLayout, createCanvas, encodeVerified, type Rect, type Verified } from "@/lib/image-composition";

export type Size = { width: number; height: number };

// ------------------------------------------------------------------ modes

export type FrameKind = "none" | "browser" | "macos" | "windows" | "phone" | "laptop";

export const FRAME_KINDS: readonly FrameKind[] = ["none", "browser", "macos", "windows", "phone", "laptop"];

export const FRAME_LABELS: Record<FrameKind, string> = {
    none: "No frame",
    browser: "Browser window",
    macos: "Desktop window (traffic lights)",
    windows: "Desktop window (title buttons)",
    phone: "Phone",
    laptop: "Laptop",
};

export type ScreenshotMode =
    | { kind: "kit"; frame: FrameKind }
    | { kind: "stitch"; direction: "vertical" | "horizontal" };

export const SCREENSHOT_MODES = {
    "screenshot-studio": { kind: "kit", frame: "macos" },
    "browser-mockup": { kind: "kit", frame: "browser" },
    "macos-window-frame": { kind: "kit", frame: "macos" },
    "windows-window-frame": { kind: "kit", frame: "windows" },
    "phone-mockup": { kind: "kit", frame: "phone" },
    "laptop-mockup": { kind: "kit", frame: "laptop" },
    "screenshot-stitch-vertical": { kind: "stitch", direction: "vertical" },
    "screenshot-stitch-horizontal": { kind: "stitch", direction: "horizontal" },
} as const satisfies Record<string, ScreenshotMode>;

export type ScreenshotSlug = keyof typeof SCREENSHOT_MODES;

export const SCREENSHOT_SLUGS = Object.keys(SCREENSHOT_MODES) as ScreenshotSlug[];

export function isScreenshotSlug(slug: string): slug is ScreenshotSlug {
    return Object.hasOwn(SCREENSHOT_MODES, slug);
}

export const KIT_LIMITS = {
    maxSources: 12,
    maxTargets: 8,
    /** Decoded pixels held in memory across all sources. */
    maxHeldPixels: 100_000_000,
    minTargetSide: 16,
    maxTargetSide: 8192,
    maxCaption: 280,
    maxSlotName: 60,
} as const;

// ------------------------------------------------------------------ settings

export type KitStyle = {
    frame: FrameKind;
    /** Gradient from top to bottom; equal colors give a solid fill. */
    background: string;
    backgroundEnd: string;
    /** Space around the content, as a percent of the output's shorter side. */
    padding: number;
    /** Corner radius of an unframed screenshot, as a percent of its shorter side. */
    radius: number;
    shadow: boolean;
    captionColor: string;
    /** Caption font size as a percent of the output's shorter side. */
    captionSize: number;
    captionPosition: "top" | "bottom";
};

export type Target = { id: string; label: string; width: number; height: number };

/** A source position. The file itself is never saved; captions and order are. */
export type Slot = { id: string; name: string; caption: string };

export type KitSettings = {
    style: KitStyle;
    /** Empty means each source exports at its natural framed size. */
    targets: Target[];
    slots: Slot[];
    format: RasterFormat;
    quality: number;
    stitch: { gap: number; match: boolean };
};

export const TARGET_PRESETS: readonly Target[] = [
    { id: "phone-listing", label: "Phone store listing", width: 1290, height: 2796 },
    { id: "tablet-listing", label: "Tablet store listing", width: 2048, height: 2732 },
    { id: "site-hero", label: "Website hero", width: 1920, height: 1080 },
    { id: "social-landscape", label: "Social post, landscape", width: 1200, height: 675 },
    { id: "social-square", label: "Social post, square", width: 1080, height: 1080 },
    { id: "social-portrait", label: "Social post, portrait", width: 1080, height: 1350 },
    { id: "link-preview", label: "Link preview", width: 1200, height: 630 },
];

export const DEFAULT_STYLE: KitStyle = {
    frame: "macos",
    background: "#e0e7ff",
    backgroundEnd: "#a5b4fc",
    padding: 8,
    radius: 2,
    shadow: true,
    captionColor: "#111827",
    captionSize: 5,
    captionPosition: "top",
};

export function defaultSettings(slug: ScreenshotSlug): KitSettings {
    const mode: ScreenshotMode = SCREENSHOT_MODES[slug];
    return {
        style: { ...DEFAULT_STYLE, frame: mode.kind === "kit" ? mode.frame : "none" },
        targets: slug === "screenshot-studio" ? TARGET_PRESETS.filter((t) => ["phone-listing", "site-hero", "social-landscape"].includes(t.id)) : [],
        slots: [],
        format: "png",
        quality: 90,
        stitch: { gap: 0, match: true },
    };
}

const HEX = /^#[0-9a-f]{6}$/i;
const num = (v: unknown, min: number, max: number, fallback: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
const str = (v: unknown, max: number, fallback: string) => (typeof v === "string" ? v.slice(0, max) : fallback);
const color = (v: unknown, fallback: string) => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : fallback);
const pick = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);
const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function targetSide(v: unknown) {
    return typeof v === "number" && Number.isInteger(v) && v >= KIT_LIMITS.minTargetSide && v <= KIT_LIMITS.maxTargetSide ? v : null;
}

/** Drop invalid entries, duplicate sizes and anything past the target limit. */
export function normalizeTargets(list: unknown): Target[] {
    const seen = new Set<string>();
    const out: Target[] = [];
    for (const raw of Array.isArray(list) ? list : []) {
        const t = record(raw);
        const width = targetSide(t.width);
        const height = targetSide(t.height);
        if (!width || !height || seen.has(`${width}x${height}`) || out.length >= KIT_LIMITS.maxTargets) continue;
        seen.add(`${width}x${height}`);
        out.push({ id: str(t.id, 40, "") || `custom-${width}x${height}`, label: str(t.label, 60, "") || "Custom size", width, height });
    }
    return out;
}

/** Parse saved settings, falling back field by field so old or damaged data never breaks the tool. */
export function parseSettings(raw: string | null, slug: ScreenshotSlug): KitSettings {
    const base = defaultSettings(slug);
    if (!raw) return base;
    let data: Record<string, unknown>;
    try {
        data = record(JSON.parse(raw));
    } catch {
        return base;
    }
    if (data.version !== 1) return base;
    const s = record(data.style);
    const d = base.style;
    const ids = new Set<string>();
    const slots: Slot[] = [];
    for (const rawSlot of Array.isArray(data.slots) ? data.slots : []) {
        const slot = record(rawSlot);
        const id = str(slot.id, 40, "");
        if (!id || ids.has(id) || slots.length >= KIT_LIMITS.maxSources) continue;
        ids.add(id);
        slots.push({ id, name: str(slot.name, KIT_LIMITS.maxSlotName, "screenshot") || "screenshot", caption: str(slot.caption, KIT_LIMITS.maxCaption, "") });
    }
    const stitch = record(data.stitch);
    return {
        style: {
            frame: pick(s.frame, FRAME_KINDS, d.frame),
            background: color(s.background, d.background),
            backgroundEnd: color(s.backgroundEnd, d.backgroundEnd),
            padding: num(s.padding, 0, 25, d.padding),
            radius: num(s.radius, 0, 20, d.radius),
            shadow: typeof s.shadow === "boolean" ? s.shadow : d.shadow,
            captionColor: color(s.captionColor, d.captionColor),
            captionSize: num(s.captionSize, 2, 12, d.captionSize),
            captionPosition: pick(s.captionPosition, ["top", "bottom"] as const, d.captionPosition),
        },
        targets: Array.isArray(data.targets) ? normalizeTargets(data.targets) : base.targets,
        slots,
        format: pick(data.format, ["png", "jpeg", "webp"] as const, base.format),
        quality: num(data.quality, 1, 100, base.quality),
        stitch: { gap: num(stitch.gap, 0, 400, base.stitch.gap), match: typeof stitch.match === "boolean" ? stitch.match : base.stitch.match },
    };
}

/** Settings only: no pixels, file contents or file sizes are ever stored. */
export function serializeSettings(settings: KitSettings): string {
    return JSON.stringify({ version: 1, ...settings });
}

export const storageKey = (slug: ScreenshotSlug) => `nice-tools.screenshot.v1.${slug}`;

// ------------------------------------------------------------------ slots

let slotCounter = 0;
export function newSlotId() {
    slotCounter += 1;
    return `s${Date.now().toString(36)}${slotCounter.toString(36)}`;
}

export function slotName(fileName: string) {
    return baseName(fileName).slice(0, KIT_LIMITS.maxSlotName);
}

export function moveSlot(slots: Slot[], id: string, delta: number): Slot[] {
    const from = slots.findIndex((s) => s.id === id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= slots.length) return slots;
    const next = [...slots];
    const [slot] = next.splice(from, 1);
    next.splice(to, 0, slot);
    return next;
}

export function updateSlot(slots: Slot[], id: string, patch: Partial<Omit<Slot, "id">>): Slot[] {
    return slots.map((s) =>
        s.id === id
            ? {
                  ...s,
                  ...(patch.name !== undefined && { name: patch.name.slice(0, KIT_LIMITS.maxSlotName) }),
                  ...(patch.caption !== undefined && { caption: patch.caption.slice(0, KIT_LIMITS.maxCaption) }),
              }
            : s,
    );
}

// ------------------------------------------------------------------ captions

export type Measure = (text: string, fontSize: number) => number;

export const LINE_HEIGHT = 1.25;

/** Greedy word wrap; words wider than the line are broken between characters. */
export function wrapText(text: string, maxWidth: number, fontSize: number, measure: Measure): string[] {
    const lines: string[] = [];
    for (const paragraph of text.split(/\r?\n/)) {
        const words = paragraph.split(/\s+/).filter(Boolean);
        let line = "";
        for (let word of words) {
            const candidate = line ? `${line} ${word}` : word;
            if (measure(candidate, fontSize) <= maxWidth) {
                line = candidate;
                continue;
            }
            if (line) lines.push(line);
            line = "";
            while (measure(word, fontSize) > maxWidth) {
                let cut = 1;
                while (cut < word.length && measure(word.slice(0, cut + 1), fontSize) <= maxWidth) cut++;
                lines.push(word.slice(0, cut));
                word = word.slice(cut);
            }
            line = word;
        }
        if (line) lines.push(line);
    }
    return lines;
}

export type CaptionLayout = { lines: string[]; fontSize: number; lineHeight: number; height: number };

const NO_CAPTION: CaptionLayout = { lines: [], fontSize: 0, lineHeight: 0, height: 0 };

/**
 * Wrap a caption to fit a box. Shrinks the font down to 40% of the requested size,
 * then cuts lines and ends the last one with an ellipsis. Every line fits maxWidth.
 */
export function fitCaption(text: string, maxWidth: number, maxHeight: number, fontSize: number, measure: Measure): CaptionLayout {
    if (!text.trim() || maxWidth <= 0 || fontSize <= 0) return NO_CAPTION;
    const floor = Math.max(6, fontSize * 0.4);
    let size = fontSize;
    for (;;) {
        const lines = wrapText(text, maxWidth, size, measure);
        const lineHeight = size * LINE_HEIGHT;
        if (lines.length * lineHeight <= maxHeight) return { lines, fontSize: size, lineHeight, height: Math.ceil(lines.length * lineHeight) };
        const smaller = size * 0.9;
        if (smaller < floor) {
            const room = Math.floor(maxHeight / lineHeight);
            if (room < 1) return NO_CAPTION;
            const kept = lines.slice(0, room);
            let last = kept[room - 1];
            while (last && measure(`${last}…`, size) > maxWidth) last = last.slice(0, -1);
            kept[room - 1] = `${last.trimEnd()}…`;
            return { lines: kept, fontSize: size, lineHeight, height: Math.ceil(room * lineHeight) };
        }
        size = smaller;
    }
}

// ------------------------------------------------------------------ frames

export type FrameGeometry = Size & { screen: Rect; k: number; /** Laptop lid; the base fills the rest below it. */ lid?: Rect };

/** Outer size of a frame around a screenshot of the given size, and where the screenshot sits. */
export function frameGeometry(kind: FrameKind, width: number, height: number): FrameGeometry {
    const k = width / 100;
    const r = Math.round;
    switch (kind) {
        case "none":
            return { width, height, screen: { x: 0, y: 0, width, height }, k };
        case "browser":
        case "macos":
        case "windows": {
            const bar = Math.max(1, r(k * { browser: 6.5, macos: 5, windows: 4.5 }[kind]));
            return { width, height: height + bar, screen: { x: 0, y: bar, width, height }, k };
        }
        case "phone": {
            const bezel = Math.max(1, r(k * 4));
            return { width: width + 2 * bezel, height: height + 2 * bezel, screen: { x: bezel, y: bezel, width, height }, k };
        }
        case "laptop": {
            const side = Math.max(1, r(k * 2.5));
            const top = Math.max(1, r(k * 4));
            const lidW = width + 2 * side;
            const lidH = height + top + side;
            const baseW = r(lidW * 1.14);
            const baseH = Math.max(1, r(k * 3.5));
            const lidX = r((baseW - lidW) / 2);
            return { width: baseW, height: lidH + baseH, screen: { x: lidX + side, y: top, width, height }, k, lid: { x: lidX, y: 0, width: lidW, height: lidH } };
        }
    }
}

// ------------------------------------------------------------------ layout

export type Plan = Size & { padding: number; frame: Rect; caption: CaptionLayout & { y: number; maxWidth: number } };

/**
 * Place a framed screenshot and its caption on the output. With a target the output is
 * exactly that size and the frame is scaled to fit; without one the frame keeps its
 * natural size and the padding and caption grow the canvas around it.
 */
export function planLayout(source: Size, style: KitStyle, caption: string, target: Size | null, measure: Measure): Plan {
    const frame = frameGeometry(style.frame, source.width, source.height);
    const padPct = Math.min(25, Math.max(0, style.padding)) / 100;
    const sizePct = Math.min(12, Math.max(2, style.captionSize)) / 100;

    if (!target) {
        const padding = Math.round(padPct * Math.min(frame.width, frame.height));
        const width = frame.width + 2 * padding;
        const cap = fitCaption(caption, frame.width, frame.height, sizePct * Math.min(width, frame.height + 2 * padding), measure);
        const gap = cap.lines.length ? Math.round(Math.max(padding / 2, cap.fontSize * 0.6)) : 0;
        const height = frame.height + 2 * padding + cap.height + gap;
        const top = style.captionPosition === "top";
        const frameRect = { x: padding, y: top ? padding + cap.height + gap : padding, width: frame.width, height: frame.height };
        const capY = top ? padding : padding + frame.height + gap;
        return { width, height, padding, frame: frameRect, caption: { ...cap, y: capY, maxWidth: frame.width } };
    }

    const { width, height } = target;
    const padding = Math.round(padPct * Math.min(width, height));
    const inner = { width: width - 2 * padding, height: height - 2 * padding };
    const cap = fitCaption(caption, inner.width, inner.height * 0.35, sizePct * Math.min(width, height), measure);
    const gap = cap.lines.length ? Math.round(Math.max(padding / 2, cap.fontSize * 0.6)) : 0;
    const box = { width: inner.width, height: inner.height - cap.height - gap };
    const scale = Math.min(box.width / frame.width, box.height / frame.height);
    const fw = frame.width * scale;
    const fh = frame.height * scale;
    // Center the caption and frame together as one group.
    const groupTop = padding + (inner.height - (fh + gap + cap.height)) / 2;
    const top = style.captionPosition === "top";
    const frameRect = { x: (width - fw) / 2, y: top ? groupTop + cap.height + gap : groupTop, width: fw, height: fh };
    const capY = top ? groupTop : groupTop + fh + gap;
    return { width, height, padding, frame: frameRect, caption: { ...cap, y: capY, maxWidth: inner.width } };
}

// ------------------------------------------------------------------ names

const slug = (text: string) =>
    text
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[^\w\s-]/g, "")
        .trim()
        .replace(/[\s_]+/g, "-")
        .replace(/-+/g, "-")
        .slice(0, 40) || "screenshot";

/** `01-home-1290x2796.png`: position, slot name and exact size, so re-exports overwrite cleanly. */
export function outputName(index: number, total: number, name: string, size: Size, format: RasterFormat) {
    const position = String(index + 1).padStart(Math.max(2, String(total).length), "0");
    return `${position}-${slug(name)}-${size.width}x${size.height}.${FORMAT_INFO[format].ext}`;
}

// ------------------------------------------------------------------ drawing

export const CAPTION_FONT = `ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
export const captionFont = (size: number) => `600 ${size}px ${CAPTION_FONT}`;

/** Text measurement from a shared scratch canvas. */
export function canvasMeasure(): Measure {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) throw new Error("This browser could not create a drawing canvas.");
    return (text, size) => {
        ctx.font = captionFont(size);
        return ctx.measureText(text).width;
    };
}

type Radii = number | [number, number, number, number];

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radii: Radii) {
    const [tl, tr, br, bl] = (typeof radii === "number" ? [radii, radii, radii, radii] : radii).map((r) => Math.max(0, Math.min(r, w / 2, h / 2)));
    ctx.beginPath();
    ctx.moveTo(x + tl, y);
    ctx.arcTo(x + w, y, x + w, y + h, tr);
    ctx.arcTo(x + w, y + h, x, y + h, br);
    ctx.arcTo(x, y + h, x, y, bl);
    ctx.arcTo(x, y, x + w, y, tl);
    ctx.closePath();
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
}

/**
 * Draw a generic, original device or window frame with the screenshot inside it, scaled
 * into `dest`. Shapes only suggest the device class; no vendor UI is reproduced.
 * `pixelScale` converts output pixels to device pixels (for the preview) so shadows,
 * which ignore the canvas transform, scale with the drawing.
 */
export function drawFrame(
    ctx: CanvasRenderingContext2D,
    kind: FrameKind,
    image: CanvasImageSource,
    source: Size,
    dest: Rect,
    style: Pick<KitStyle, "radius" | "shadow">,
    pixelScale = 1,
) {
    const g = frameGeometry(kind, source.width, source.height);
    const s = dest.width / g.width;
    const { k, screen } = g;
    ctx.save();
    ctx.translate(dest.x, dest.y);
    ctx.scale(s, s);

    const shadow = (blur: number, offset: number) => {
        if (!style.shadow) return;
        ctx.shadowColor = "rgba(15, 23, 42, 0.28)";
        ctx.shadowBlur = blur * k * s * pixelScale;
        ctx.shadowOffsetY = offset * k * s * pixelScale;
    };
    const noShadow = () => {
        ctx.shadowColor = "transparent";
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
    };
    const drawScreen = (radii: Radii) => {
        ctx.save();
        roundedRect(ctx, screen.x, screen.y, screen.width, screen.height, radii);
        ctx.clip();
        ctx.drawImage(image, screen.x, screen.y, screen.width, screen.height);
        ctx.restore();
    };
    const hairline = (fill: string) => {
        ctx.strokeStyle = fill;
        ctx.lineWidth = Math.max(0.15 * k, 1 / s);
        ctx.stroke();
    };

    switch (kind) {
        case "none": {
            const r = (Math.min(source.width, source.height) * style.radius) / 100;
            roundedRect(ctx, 0, 0, g.width, g.height, r);
            shadow(4, 1.5);
            ctx.fillStyle = "#ffffff";
            ctx.fill();
            noShadow();
            drawScreen(r);
            break;
        }
        case "browser":
        case "macos":
        case "windows": {
            const bar = screen.y;
            const r = kind === "windows" ? 0.8 * k : 1.4 * k;
            roundedRect(ctx, 0, 0, g.width, g.height, r);
            shadow(4, 1.5);
            ctx.fillStyle = kind === "windows" ? "#ffffff" : "#f1f3f5";
            ctx.fill();
            noShadow();
            if (kind === "macos") {
                const grad = ctx.createLinearGradient(0, 0, 0, bar);
                grad.addColorStop(0, "#f6f6f7");
                grad.addColorStop(1, "#e4e5e8");
                roundedRect(ctx, 0, 0, g.width, bar, [r, r, 0, 0]);
                ctx.fillStyle = grad;
                ctx.fill();
            }
            drawScreen([0, 0, r, r]);
            roundedRect(ctx, 0, 0, g.width, g.height, r);
            hairline("rgba(15, 23, 42, 0.16)");
            const cy = bar / 2;
            ctx.strokeStyle = "#6b7280";
            ctx.lineWidth = 0.35 * k;
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            if (kind === "macos") {
                ["#ff5f57", "#febc2e", "#28c840"].forEach((fill, i) => circle(ctx, (2.4 + i * 2.1) * k, cy, 0.7 * k, fill));
            } else if (kind === "windows") {
                const w = 4.5 * k;
                const glyph = 0.9 * k;
                const cx = (i: number) => g.width - w * (i + 0.5);
                ctx.beginPath();
                ctx.moveTo(cx(2) - glyph, cy);
                ctx.lineTo(cx(2) + glyph, cy);
                ctx.rect(cx(1) - glyph, cy - glyph, glyph * 2, glyph * 2);
                ctx.moveTo(cx(0) - glyph, cy - glyph);
                ctx.lineTo(cx(0) + glyph, cy + glyph);
                ctx.moveTo(cx(0) + glyph, cy - glyph);
                ctx.lineTo(cx(0) - glyph, cy + glyph);
                ctx.stroke();
                roundedRect(ctx, 1.6 * k, cy - 0.9 * k, 1.8 * k, 1.8 * k, 0.3 * k);
                ctx.fillStyle = "#94a3b8";
                ctx.fill();
            } else {
                // Back, forward and reload glyphs, then a rounded address field.
                const a = 0.8 * k;
                ctx.beginPath();
                ctx.moveTo(2.6 * k, cy - a);
                ctx.lineTo(2.6 * k - a, cy);
                ctx.lineTo(2.6 * k, cy + a);
                ctx.moveTo(5.2 * k - a, cy - a);
                ctx.lineTo(5.2 * k, cy);
                ctx.lineTo(5.2 * k - a, cy + a);
                ctx.moveTo(8.1 * k + a, cy);
                ctx.arc(8.1 * k, cy, a, 0, Math.PI * 1.5);
                ctx.stroke();
                const fieldH = 3.6 * k;
                roundedRect(ctx, 11 * k, cy - fieldH / 2, g.width - 15 * k, fieldH, fieldH / 2);
                ctx.fillStyle = "#ffffff";
                ctx.fill();
                hairline("rgba(15, 23, 42, 0.14)");
                roundedRect(ctx, 13 * k, cy - 0.35 * k, Math.min(22 * k, g.width - 20 * k), 0.7 * k, 0.35 * k);
                ctx.fillStyle = "#cbd5e1";
                ctx.fill();
                [0, 1, 2].forEach((i) => circle(ctx, g.width - 2 * k, cy + (i - 1) * 0.8 * k, 0.25 * k, "#6b7280"));
            }
            break;
        }
        case "phone": {
            const outer = 13 * k;
            roundedRect(ctx, 0, 0, g.width, g.height, outer);
            shadow(5, 2);
            ctx.fillStyle = "#17191e";
            ctx.fill();
            noShadow();
            hairline("#3b3f47");
            drawScreen(Math.max(0, outer - screen.x));
            circle(ctx, g.width / 2, screen.y + 2.6 * k, 1.1 * k, "#0b0c0f");
            break;
        }
        case "laptop": {
            const lid = g.lid!;
            const lidH = lid.height;
            const baseH = g.height - lidH;
            roundedRect(ctx, lid.x, 0, lid.width, lidH, [2.4 * k, 2.4 * k, 0, 0]);
            shadow(5, 2);
            ctx.fillStyle = "#1b1d22";
            ctx.fill();
            roundedRect(ctx, 0, lidH, g.width, baseH, [0.4 * k, 0.4 * k, baseH * 0.6, baseH * 0.6]);
            const grad = ctx.createLinearGradient(0, lidH, 0, g.height);
            grad.addColorStop(0, "#e2e5ea");
            grad.addColorStop(1, "#a4a9b1");
            ctx.fillStyle = grad;
            ctx.fill();
            noShadow();
            roundedRect(ctx, g.width / 2 - 7 * k, lidH, 14 * k, baseH * 0.32, [0, 0, 0.8 * k, 0.8 * k]);
            ctx.fillStyle = "#9aa0a8";
            ctx.fill();
            circle(ctx, g.width / 2, screen.y / 2, 0.55 * k, "#3a3d44");
            drawScreen(0);
            break;
        }
    }
    ctx.restore();
}

/** Draw a complete kit image in output pixels. Call with a scaled context for previews. */
export function drawComposition(ctx: CanvasRenderingContext2D, plan: Plan, image: CanvasImageSource, source: Size, style: KitStyle, pixelScale = 1) {
    const grad = ctx.createLinearGradient(0, 0, 0, plan.height);
    grad.addColorStop(0, style.background);
    grad.addColorStop(1, style.backgroundEnd);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, plan.width, plan.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    drawFrame(ctx, style.frame, image, source, plan.frame, style, pixelScale);

    const cap = plan.caption;
    if (cap.lines.length) {
        ctx.save();
        ctx.font = captionFont(cap.fontSize);
        ctx.fillStyle = style.captionColor;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        cap.lines.forEach((line, i) => ctx.fillText(line, plan.width / 2, cap.y + (i + 0.5) * cap.lineHeight, cap.maxWidth));
        ctx.restore();
    }
}

// ------------------------------------------------------------------ export

export type KitSource = { name: string; caption: string; image: CanvasImageSource; width: number; height: number };

export type KitOutput = Verified & { name: string; source: number; target: Target | null };

/** Every planned output, in source-then-target order, with its exact size. */
export function planExports(sources: Pick<KitSource, "name" | "caption" | "width" | "height">[], settings: Pick<KitSettings, "style" | "targets" | "format">, measure: Measure) {
    const targets: (Target | null)[] = settings.targets.length ? settings.targets : [null];
    return sources.flatMap((source, index) =>
        targets.map((target) => {
            const plan = planLayout(source, settings.style, source.caption, target, measure);
            return { source: index, target, plan, name: outputName(index, sources.length, source.name, plan, settings.format) };
        }),
    );
}

/**
 * Render, encode and verify each source × target one at a time. Only the encoded files are
 * kept; each canvas is freed before the next is drawn.
 */
export async function exportKit(
    sources: KitSource[],
    settings: Pick<KitSettings, "style" | "targets" | "format" | "quality">,
    onProgress?: (done: number, total: number) => void,
    signal?: AbortSignal,
): Promise<KitOutput[]> {
    const measure = canvasMeasure();
    const jobs = planExports(sources, settings, measure);
    const out: KitOutput[] = [];
    for (const job of jobs) {
        signal?.throwIfAborted();
        const source = sources[job.source];
        const { canvas, ctx } = createCanvas(job.plan.width, job.plan.height);
        drawComposition(ctx, job.plan, source.image, source, settings.style);
        const verified = await encodeVerified(canvas, settings.format, settings.quality);
        out.push({ ...verified, name: job.name, source: job.source, target: job.target });
        onProgress?.(out.length, jobs.length);
    }
    return out;
}

/** Stitch layout: the shared combine layout in a single row or column. */
export function stitchLayout(sizes: Size[], direction: "vertical" | "horizontal", gap: number, match: boolean) {
    return combineLayout(sizes, { direction, columns: 1, gap, match });
}

/** Draw a stitched image in output pixels; the preview passes a scaled context. */
export function drawStitch(ctx: CanvasRenderingContext2D, layout: ReturnType<typeof stitchLayout>, images: CanvasImageSource[], background: string) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, layout.width, layout.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    images.forEach((image, i) => {
        const p = layout.places[i];
        ctx.drawImage(image, p.x, p.y, p.width, p.height);
    });
}

export async function exportStitch(
    images: { image: CanvasImageSource; width: number; height: number }[],
    direction: "vertical" | "horizontal",
    settings: Pick<KitSettings, "stitch" | "format" | "quality"> & { background: string },
): Promise<Verified> {
    const layout = stitchLayout(images, direction, settings.stitch.gap, settings.stitch.match);
    const { canvas, ctx } = createCanvas(layout.width, layout.height);
    drawStitch(ctx, layout, images.map((i) => i.image), settings.background);
    return encodeVerified(canvas, settings.format, settings.quality);
}
