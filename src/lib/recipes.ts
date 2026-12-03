// "Prep images for the web" batch recipe: settings storage and the runner.
// Only recipe settings are persisted; files, names and results stay in memory.

import {
    baseName,
    DEFAULT_SETTINGS,
    FORMAT_INFO,
    NameAllocator,
    processImage,
    readKind,
    releaseEncoders,
    sanitizeSvg,
    zipFiles,
    type RasterFormat,
} from "@/lib/image-engine";
import { defaultSettings as svgoDefaults, optimizeSvg } from "@/lib/svg-optimizer";

export type WebImagesSettings = {
    maxWidth: number | null;
    maxHeight: number | null;
    format: RasterFormat;
    quality: number;
    optimizeSvg: boolean;
    verifyMetadata: boolean;
};

export type SavedRecipe = { id: string; name: string; settings: WebImagesSettings };

export const DEFAULT_RECIPE: SavedRecipe = {
    id: "",
    name: "Prep images for the web",
    settings: { maxWidth: 1920, maxHeight: 1920, format: "webp", quality: 80, optimizeSvg: true, verifyMetadata: false },
};

const STORAGE_KEY = "nice-tools.recipes.v1";

type Stored = { recipes: SavedRecipe[]; activeId: string | null };

export function loadRecipes(): Stored {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return { recipes: [], activeId: null };
        const data = JSON.parse(raw);
        const recipes = Array.isArray(data?.recipes) ? data.recipes.flatMap((r: unknown) => parseRecipe(r) ?? []) : [];
        const activeId = recipes.some((r: SavedRecipe) => r.id === data.activeId) ? data.activeId : null;
        return { recipes, activeId };
    } catch {
        return { recipes: [], activeId: null };
    }
}

/** Returns false when storage is unavailable or full. */
export function storeRecipes(state: Stored): boolean {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        return true;
    } catch {
        return false;
    }
}

export function clearRecipes() {
    try {
        localStorage.removeItem(STORAGE_KEY);
    } catch {
        // nothing stored
    }
}

const dimension = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number.isInteger(v) && (v as number) > 0 && (v as number) <= 20000 ? (v as number) : undefined);

/** Validate untrusted recipe JSON (storage or an imported file). */
export function parseRecipe(value: unknown): SavedRecipe | null {
    if (!value || typeof value !== "object") return null;
    const v = value as Record<string, unknown>;
    const s = (v.settings ?? {}) as Record<string, unknown>;
    const maxWidth = dimension(s.maxWidth);
    const maxHeight = dimension(s.maxHeight);
    const name = typeof v.name === "string" ? v.name.trim().slice(0, 80) : "";
    if (
        !name ||
        maxWidth === undefined ||
        maxHeight === undefined ||
        typeof s.format !== "string" ||
        !Object.hasOwn(FORMAT_INFO, s.format) ||
        !Number.isInteger(s.quality) ||
        (s.quality as number) < 1 ||
        (s.quality as number) > 100 ||
        typeof s.optimizeSvg !== "boolean" ||
        (s.verifyMetadata !== undefined && typeof s.verifyMetadata !== "boolean")
    ) {
        return null;
    }
    return {
        id: typeof v.id === "string" && v.id ? v.id : crypto.randomUUID(),
        name,
        settings: { maxWidth, maxHeight, format: s.format as RasterFormat, quality: s.quality as number, optimizeSvg: s.optimizeSvg, verifyMetadata: s.verifyMetadata === true },
    };
}

/** Settings-only export file. */
export function exportRecipes(recipes: SavedRecipe[]) {
    return JSON.stringify({ kind: "nice-tools-recipes", version: 1, recipes: recipes.map(({ name, settings }) => ({ name, settings })) }, null, 2);
}

export function importRecipes(json: string): SavedRecipe[] {
    let data: unknown;
    try {
        data = JSON.parse(json);
    } catch {
        throw new Error("That file is not valid JSON.");
    }
    const list = Array.isArray((data as { recipes?: unknown })?.recipes) ? (data as { recipes: unknown[] }).recipes : [data];
    const recipes = list.map(parseRecipe);
    if (recipes.length === 0 || recipes.some((r) => !r)) throw new Error("That file does not contain valid recipe settings.");
    return recipes.map((r) => ({ ...r!, id: crypto.randomUUID() }));
}

// ------------------------------------------------------------------ runner

export type RecipeResult = {
    index: number;
    input: string;
    inputBytes: number;
    status: "ok" | "error";
    output?: string;
    blob?: Blob;
    width?: number;
    height?: number;
    metadataVerified?: true;
    error?: string;
};

export async function runWebImagesRecipe(
    files: File[],
    settings: WebImagesSettings,
    onResult: (result: RecipeResult) => void,
): Promise<RecipeResult[]> {
    const names = new NameAllocator();
    const results: RecipeResult[] = [];

    try {
        // One file at a time keeps memory bounded on phones.
        for (const [index, file] of files.entries()) {
            const base = { index, input: file.name, inputBytes: file.size };
            let result: RecipeResult;
            try {
                if ((await readKind(file)) === "svg") {
                    const safe = sanitizeSvg(await file.text()).svg;
                    let svg = safe;
                    if (settings.optimizeSvg) {
                        const res = await optimizeSvg(safe, svgoDefaults);
                        if (res.status !== "success" || !res.optimizedSvgString) throw new Error(res.error || "SVG optimization failed.");
                        svg = res.optimizedSvgString;
                    }
                    const check = sanitizeSvg(svg); // output must still parse as SVG; ship the re-sanitized markup
                    result = { ...base, status: "ok", output: names.take(baseName(file.name), "svg"), blob: new Blob([check.svg], { type: "image/svg+xml" }), width: check.width, height: check.height };
                } else {
                    const out = await processImage(file, {
                        ...DEFAULT_SETTINGS,
                        format: settings.format,
                        quality: settings.quality,
                        width: settings.maxWidth,
                        height: settings.maxHeight,
                        upscale: false,
                    });
                    result = { ...base, status: "ok", output: names.take(baseName(file.name), FORMAT_INFO[out.format].ext), blob: out.blob, width: out.width, height: out.height };
                    if (settings.verifyMetadata) {
                        const { inspectImageMetadata } = await import("@/lib/image-sharing");
                        if ((await inspectImageMetadata(out.blob)).categories.length) {
                            throw new Error("The raster output failed metadata verification.");
                        }
                        result.metadataVerified = true;
                    }
                }
            } catch (e) {
                result = { ...base, status: "error", error: e instanceof Error ? e.message : "Processing failed." };
            }
            results.push(result);
            onResult(result);
        }
    } finally {
        releaseEncoders();
    }
    return results;
}

/** ZIP with every output plus a manifest that accounts for every input. */
export async function recipeZip(name: string, settings: WebImagesSettings, results: RecipeResult[]) {
    const manifest = {
        recipe: { name, settings },
        createdAt: new Date().toISOString(),
        summary: { inputs: results.length, succeeded: results.filter((r) => r.status === "ok").length, failed: results.filter((r) => r.status === "error").length },
        files: results.map(({ blob, ...r }) => ({ ...r, outputBytes: blob?.size })),
    };
    return zipFiles([
        ...results.filter((r) => r.blob && r.output).map((r) => ({ path: r.output!, data: r.blob! })),
        { path: "manifest.json", data: JSON.stringify(manifest, null, 2) },
    ]);
}
