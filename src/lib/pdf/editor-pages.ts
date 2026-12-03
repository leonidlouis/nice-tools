/**
 * Page model for the PDF editor workspaces. Pure data and geometry with no
 * PDF library imports, so the UI can use it without loading pdf-lib.
 *
 * Coordinates: a "view" is the page as displayed with a total clockwise
 * rotation R (the page's own /Rotate plus anything the user added). View
 * points are PDF points measured from the view's top-left corner, y down.
 * Overlays remember the view rotation they were placed in, so they stay
 * attached to the page content when the page is rotated later.
 */

export type Rotation = 0 | 90 | 180 | 270;

/** The visible box of a source page in unrotated PDF user space. */
export type PageBox = { x: number; y: number; width: number; height: number };

export type PageItem = {
    id: string;
    source: number;
    index: number;
    /** Rotation added in the editor, on top of the page's own /Rotate. */
    rotation: Rotation;
};

export type Color = { r: number; g: number; b: number };

type Placed = { id: string; viewRotation: Rotation; color: Color; opacity: number };

export type Overlay = Placed & (
    | { kind: "text"; x: number; y: number; text: string; size: number }
    | { kind: "note"; x: number; y: number; text: string }
    | { kind: "highlight" | "rect" | "ellipse"; x: number; y: number; width: number; height: number; fill: boolean }
    | { kind: "line"; x1: number; y1: number; x2: number; y2: number; thickness: number }
    | { kind: "ink"; points: [number, number][]; thickness: number }
    | { kind: "image"; x: number; y: number; width: number; height: number; image: string }
);

export type StampPosition = "top-left" | "top-center" | "top-right" | "middle-center" | "bottom-left" | "bottom-center" | "bottom-right";

export type Stamp = {
    id: string;
    kind: "watermark" | "page-number" | "header" | "footer" | "date";
    /** Template; supports {n}, {total}, {date} and {file}. */
    text: string;
    position: StampPosition;
    size: number;
    color: Color;
    opacity: number;
    /** Counter-clockwise degrees relative to the final page view. */
    angle: number;
    /** 1-based page range of the output; empty means every page. */
    pages: string;
    /** Number shown on the first page counted by {n}. */
    start: number;
    margin: number;
};

export type ImageAsset = { bytes: Uint8Array; type: "png" | "jpg" };

export type EditPlan = {
    pages: PageItem[];
    overlays: Record<string, Overlay[]>;
    stamps: Stamp[];
    images: Record<string, ImageAsset>;
    formValues?: Record<string, string | boolean | string[]>;
    flattenForms?: boolean;
    flattenAnnotations?: boolean;
    fileName?: string;
    date?: string;
};

let counter = 0;
export function newId(prefix = "p") {
    counter += 1;
    return `${prefix}${Date.now().toString(36)}${counter.toString(36)}`;
}

export function normalizeRotation(degrees: number): Rotation {
    return ((((Math.round(degrees / 90) * 90) % 360) + 360) % 360) as Rotation;
}

/** Size of a box when shown with the given clockwise rotation. */
export function viewSize(box: PageBox, rotation: number) {
    return normalizeRotation(rotation) % 180 === 0
        ? { width: box.width, height: box.height }
        : { width: box.height, height: box.width };
}

/** Maps a point in a view rotated clockwise by `rotation` to PDF user space. */
export function viewToUser(box: PageBox, rotation: number, vx: number, vy: number): [number, number] {
    const { x, y, width: w, height: h } = box;
    switch (normalizeRotation(rotation)) {
        case 0: return [x + vx, y + h - vy];
        case 90: return [x + vy, y + vx];
        case 180: return [x + w - vx, y + vy];
        case 270: return [x + w - vy, y + h - vx];
    }
}

/** Inverse of viewToUser. */
export function userToView(box: PageBox, rotation: number, ux: number, uy: number): [number, number] {
    const px = ux - box.x;
    const py = uy - box.y;
    const { width: w, height: h } = box;
    switch (normalizeRotation(rotation)) {
        case 0: return [px, h - py];
        case 90: return [py, px];
        case 180: return [w - px, py];
        case 270: return [h - py, w - px];
    }
}

/** Moves a point between two views of the same page. */
export function viewToView(box: PageBox, from: number, to: number, vx: number, vy: number): [number, number] {
    const [ux, uy] = viewToUser(box, from, vx, vy);
    return userToView(box, to, ux, uy);
}

export type RangeResult = { ok: true; pages: number[] } | { ok: false; error: string };

/**
 * Parses a 1-based page range such as "1-3, 5, 8-" or "odd"/"even"/"last".
 * Keeps the written order and repeats; rejects pages outside 1..count.
 * Returns 0-based indexes.
 */
export function parseRange(spec: string, count: number): RangeResult {
    const pages: number[] = [];
    const parts = spec.split(/[,;\s]+/).map((p) => p.trim().toLowerCase()).filter(Boolean);
    if (parts.length === 0) return { ok: false, error: "Enter at least one page." };
    const at = (token: string) => (token === "last" || token === "end" ? count : Number(token));
    for (const part of parts) {
        if (part === "odd" || part === "even") {
            for (let p = part === "odd" ? 1 : 2; p <= count; p += 2) pages.push(p - 1);
            continue;
        }
        if (part === "all") {
            for (let p = 1; p <= count; p++) pages.push(p - 1);
            continue;
        }
        const m = /^(\d+|last|end)?\s*-\s*(\d+|last|end)?$/.exec(part);
        if (m && (m[1] || m[2])) {
            const from = m[1] ? at(m[1]) : 1;
            const to = m[2] ? at(m[2]) : count;
            for (const n of [from, to]) {
                if (!Number.isInteger(n) || n < 1 || n > count) return { ok: false, error: `Page ${n} is outside 1–${count}.` };
            }
            const step = from <= to ? 1 : -1;
            for (let p = from; p !== to + step; p += step) pages.push(p - 1);
            continue;
        }
        if (!/^(\d+|last|end)$/.test(part)) return { ok: false, error: `“${part}” is not a page or range.` };
        const n = at(part);
        if (n < 1 || n > count) return { ok: false, error: `Page ${n} is outside 1–${count}.` };
        pages.push(n - 1);
    }
    return { ok: true, pages };
}

/** Like parseRange, but an empty spec means every page and duplicates are dropped. */
export function pageSet(spec: string, count: number): RangeResult {
    if (!spec.trim()) return { ok: true, pages: Array.from({ length: count }, (_, i) => i) };
    const r = parseRange(spec, count);
    return r.ok ? { ok: true, pages: [...new Set(r.pages)].sort((a, b) => a - b) } : r;
}

/** Applies an explicit full order such as "3,1,2"; every page must appear once. */
export function applyOrder<T>(items: T[], spec: string): { ok: true; items: T[] } | { ok: false; error: string } {
    const r = parseRange(spec, items.length);
    if (!r.ok) return r;
    if (r.pages.length !== items.length || new Set(r.pages).size !== items.length) {
        const missing = items.map((_, i) => i).filter((i) => !r.pages.includes(i)).map((i) => i + 1);
        return {
            ok: false,
            error: missing.length
                ? `List every page once. Missing: ${missing.slice(0, 8).join(", ")}${missing.length > 8 ? "…" : ""}.`
                : "List every page exactly once.",
        };
    }
    return { ok: true, items: r.pages.map((i) => items[i]) };
}

export function move<T>(items: T[], from: number, to: number): T[] {
    if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return items;
    const next = items.slice();
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    return next;
}

/** Alternates pages from two lists, appending what is left of the longer one. */
export function interleave<T>(a: T[], b: T[]): T[] {
    const out: T[] = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        if (i < a.length) out.push(a[i]);
        if (i < b.length) out.push(b[i]);
    }
    return out;
}

/** Splits page indexes into groups: explicit ranges ("1-3, 4-6") or every N pages. */
export function splitGroups(count: number, mode: { every: number } | { ranges: string }): { ok: true; groups: number[][] } | { ok: false; error: string } {
    if ("every" in mode) {
        const n = Math.max(1, Math.floor(mode.every));
        const groups: number[][] = [];
        for (let i = 0; i < count; i += n) groups.push(Array.from({ length: Math.min(n, count - i) }, (_, k) => i + k));
        return { ok: true, groups };
    }
    const groups: number[][] = [];
    for (const part of mode.ranges.split(/[,;]+/).map((p) => p.trim()).filter(Boolean)) {
        const r = parseRange(part, count);
        if (!r.ok) return r;
        groups.push(r.pages);
    }
    return groups.length ? { ok: true, groups } : { ok: false, error: "Enter at least one range." };
}

/**
 * Share of rendered pixels that carry ink. Transparent pixels and pixels within
 * `tolerance` of white count as paper, so scanner noise does not mark a page
 * as content.
 */
export function inkRatio(rgba: ArrayLike<number>, tolerance = 40): number {
    let ink = 0;
    const total = rgba.length / 4;
    for (let i = 0; i < rgba.length; i += 4) {
        const a = rgba[i + 3] / 255;
        if (a < 0.06) continue;
        // Composite over white before comparing.
        const r = 255 - (255 - rgba[i]) * a;
        const g = 255 - (255 - rgba[i + 1]) * a;
        const b = 255 - (255 - rgba[i + 2]) * a;
        if (255 - Math.min(r, g, b) > tolerance) ink++;
    }
    return total ? ink / total : 0;
}

/** Fit the rotated text inside the page before anchoring it to an edge. */
export function stampLayout(stamp: Stamp, view: { width: number; height: number }, textWidth: number) {
    const angle = stamp.angle * Math.PI / 180;
    const sin = Math.abs(Math.sin(angle));
    const cos = Math.abs(Math.cos(angle));
    const width = textWidth * cos + stamp.size * sin;
    const height = textWidth * sin + stamp.size * cos;
    const m = Math.min(stamp.margin, view.width / 4, view.height / 4);
    const scale = Math.min(1, (view.width - 2 * m) / width, (view.height - 2 * m) / height);
    const w = width * scale;
    const h = height * scale;
    const [vertical, horizontal] = stamp.position === "middle-center" ? ["middle", "center"] : stamp.position.split("-");
    const x = horizontal === "left" ? m + w / 2 : horizontal === "right" ? view.width - m - w / 2 : view.width / 2;
    const y = vertical === "top" ? m + h / 2 : vertical === "bottom" ? view.height - m - h / 2 : view.height / 2;
    return { x, y, scale, size: stamp.size * scale };
}

export function fillTemplate(template: string, values: { n: number; total: number; date: string; file: string }) {
    return template
        .replaceAll("{n}", String(values.n))
        .replaceAll("{total}", String(values.total))
        .replaceAll("{date}", values.date)
        .replaceAll("{file}", values.file);
}

export function hexToColor(hex: string): Color {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    const n = m ? parseInt(m[1], 16) : 0;
    return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}

export function colorToHex(c: Color) {
    return "#" + [c.r, c.g, c.b].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
}
