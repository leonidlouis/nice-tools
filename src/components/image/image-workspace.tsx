"use client";

import { DEFAULT_SETTINGS, type ImageSettings } from "@/lib/image-engine";
import type { Control } from "./image-controls";
import { ProcessView } from "./process-view";
import { InspectView } from "./inspect-view";
import { CompareView } from "./compare-view";
import { PaletteView } from "./palette-view";
import { SvgView } from "./svg-view";

type ProcessMode = {
    view: "process";
    controls: readonly Control[];
    preset?: Partial<ImageSettings>;
    multiple?: boolean;
    accept?: string;
    hint?: string;
};

type Mode =
    | ProcessMode
    | { view: "inspect" }
    | { view: "compare" }
    | { view: "palette"; sampling: boolean; count: number }
    | { view: "svg"; optimize: boolean };

const convert = (from: string, accept: string, format: ImageSettings["format"]): ProcessMode => ({
    view: "process",
    controls: ["format", "quality"],
    preset: { format },
    multiple: true,
    accept,
    hint: `${from} files · converted on this device`,
});

const JPEG = "image/jpeg,.jpg,.jpeg";
const PNG = "image/png,.png";
const WEBP = "image/webp,.webp";
const AVIF = "image/avif,.avif";

/** Each image slug opens the shared workspace with its own preset. */
const MODES: Record<string, Mode> = {
    "image-compress": { view: "process", controls: ["format", "quality"], preset: { format: "webp", quality: 75 } },
    "batch-compress": { view: "process", controls: ["format", "quality"], preset: { format: "webp", quality: 75 }, multiple: true },
    "image-convert": { view: "process", controls: ["format", "quality"], preset: { format: "webp" } },
    "batch-convert": { view: "process", controls: ["format", "quality"], preset: { format: "webp" }, multiple: true },
    "image-resize": { view: "process", controls: ["resize", "format"], preset: { width: 1200 } },
    "batch-resize": { view: "process", controls: ["resize", "format"], preset: { width: 1200 }, multiple: true },
    "image-optimizer": {
        view: "process",
        controls: ["resize", "format", "quality"],
        preset: { width: 1920, height: 1920, upscale: false, format: "webp", quality: 80 },
        multiple: true,
    },
    "jpg-to-png": convert("JPEG", JPEG, "png"),
    "png-to-jpg": convert("PNG", PNG, "jpeg"),
    "jpg-to-webp": convert("JPEG", JPEG, "webp"),
    "png-to-webp": convert("PNG", PNG, "webp"),
    "webp-to-jpg": convert("WebP", WEBP, "jpeg"),
    "webp-to-png": convert("WebP", WEBP, "png"),
    "avif-to-jpg": convert("AVIF", AVIF, "jpeg"),
    "avif-to-png": convert("AVIF", AVIF, "png"),
    "bmp-to-png": convert("BMP", "image/bmp,.bmp", "png"),
    "gif-to-png": convert("GIF (first frame)", "image/gif,.gif", "png"),
    "image-crop": { view: "process", controls: ["crop", "format"] },
    "batch-crop": { view: "process", controls: ["crop", "format"], multiple: true },
    "image-rotate": { view: "process", controls: ["rotate", "format"], preset: { rotate: 90 } },
    "image-flip": { view: "process", controls: ["flip", "format"], preset: { flipH: true } },
    "batch-rotate": { view: "process", controls: ["rotate", "flip", "format"], preset: { rotate: 90 }, multiple: true },
    "image-transform": { view: "process", controls: ["crop", "rotate", "flip", "resize", "format", "quality"] },
    "svg-to-png": {
        view: "process",
        controls: ["resize", "format"],
        preset: { format: "png", width: 1024 },
        multiple: true,
        accept: ".svg,image/svg+xml",
        hint: "SVG files · sanitized, then rasterized with transparency",
    },
    "image-viewer": { view: "inspect" },
    "image-dimensions": { view: "inspect" },
    "image-compare": { view: "compare" },
    "color-extractor": { view: "palette", sampling: true, count: 6 },
    "image-palette": { view: "palette", sampling: false, count: 8 },
    "svg-tools": { view: "svg", optimize: true },
    "svg-inspector": { view: "svg", optimize: false },
};

export function ImageWorkspace({ slug }: { slug: string }) {
    const mode = MODES[slug];
    if (!mode) return null;

    switch (mode.view) {
        case "process":
            return (
                <ProcessView
                    slug={slug}
                    controls={mode.controls}
                    defaults={{ ...DEFAULT_SETTINGS, ...mode.preset }}
                    multiple={mode.multiple ?? false}
                    accept={mode.accept}
                    hint={mode.hint}
                />
            );
        case "inspect":
            return <InspectView slug={slug} />;
        case "compare":
            return <CompareView slug={slug} />;
        case "palette":
            return <PaletteView slug={slug} sampling={mode.sampling} initialCount={mode.count} />;
        case "svg":
            return <SvgView slug={slug} optimize={mode.optimize} />;
    }
}
