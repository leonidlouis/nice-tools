"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Download, Loader2, Redo2, RotateCcw, Undo2 } from "lucide-react";
import {
    baseName,
    decodeImage,
    DEFAULT_SETTINGS,
    encodeCanvas,
    FORMAT_INFO,
    formatBytes,
    kindLabel,
    rasterize,
    releaseEncoders,
    resolveFormat,
    verifyImage,
    type DecodedImage,
    type ImageSettings,
} from "@/lib/image-engine";
import {
    applyAdjustments,
    FILTERS,
    filterAdjustments,
    GROUPS,
    initialAdjustments,
    MAX_PHOTO_BYTES,
    MAX_PHOTO_PIXELS,
    PHOTO_MODES,
    SLIDERS,
    type Adjustments,
    type Group,
    type Pixels,
} from "@/lib/photo-effects";
import { downloadBlob } from "@/lib/download";
import { cn } from "@/lib/utils";
import { ErrorNote } from "@/components/files/shared";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ImageControls } from "./image-controls";
import { checkerboard, ImageDrop } from "./shared";
import { panel } from "@/components/workbench";

const PREVIEW_SIDE = 1200;
const GRAIN_SEED = 1;

type Loaded = { file: File; image: DecodedImage; preview: Pixels; scale: number };
type ControlKey = Group["keys"][number];

// ------------------------------------------------------------------ history

type History = { past: Adjustments[]; present: Adjustments; future: Adjustments[]; live: Adjustments };

const same = (a: Adjustments, b: Adjustments) => JSON.stringify(a) === JSON.stringify(b);

/** Live values follow a dragged slider; a step is recorded only when the change is committed. */
function useHistory(initial: Adjustments) {
    const [h, setH] = useState<History>({ past: [], present: initial, future: [], live: initial });
    return {
        value: h.live,
        canUndo: h.past.length > 0,
        canRedo: h.future.length > 0,
        preview: (live: Adjustments) => setH((s) => ({ ...s, live })),
        commit: (next: Adjustments) =>
            setH((s) => (same(next, s.present) ? { ...s, live: next } : { past: [...s.past, s.present].slice(-100), present: next, future: [], live: next })),
        undo: () => setH((s) => (s.past.length ? { past: s.past.slice(0, -1), present: s.past.at(-1)!, future: [s.present, ...s.future], live: s.past.at(-1)! } : s)),
        redo: () => setH((s) => (s.future.length ? { past: [...s.past, s.present], present: s.future[0], future: s.future.slice(1), live: s.future[0] } : s)),
    };
}

// ------------------------------------------------------------------ workspace

export function PhotoWorkspace({ slug }: { slug: string }) {
    const mode = PHOTO_MODES[slug];
    if (!mode) throw new Error(`No photo workspace for ${slug}.`);
    const initial = initialAdjustments(slug);
    const history = useHistory(initial);
    const adj = history.value;
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [split, setSplit] = useState(50);
    const [settings, setSettings] = useState<ImageSettings>({ ...DEFAULT_SETTINGS, quality: 90 });
    const [exporting, setExporting] = useState(false);
    const [exported, setExported] = useState<{ name: string; size: number; width: number; height: number } | null>(null);
    const [filter, setFilter] = useState({ index: mode.filters ? 0 : -1, strength: 100 });
    const before = useRef<HTMLCanvasElement>(null);
    const after = useRef<HTMLCanvasElement>(null);

    // Close the decoded source when it is replaced or the page unmounts.
    useEffect(() => () => loaded?.image.close(), [loaded]);

    const open = async (files: File[]) => {
        const file = files[0];
        if (!file) return;
        setError("");
        setExported(null);
        if (file.size > MAX_PHOTO_BYTES) return setError(`This file is ${formatBytes(file.size)}. The editor opens files up to ${formatBytes(MAX_PHOTO_BYTES)}.`);
        setLoading(true);
        try {
            const image = await decodeImage(file);
            if (image.width * image.height > MAX_PHOTO_PIXELS) {
                image.close();
                throw new Error(`This image is ${image.width}×${image.height}. The editor works on images up to ${(MAX_PHOTO_PIXELS / 1e6).toFixed(0)} megapixels.`);
            }
            const canvas = rasterize(image, PREVIEW_SIDE);
            const preview = canvas.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height);
            setLoaded({ file, image, preview, scale: canvas.width / image.width });
        } catch (e) {
            setError(e instanceof Error ? e.message : "This image could not be opened.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (!loaded || !before.current) return;
        paint(before.current, loaded.preview);
    }, [loaded]);

    useEffect(() => {
        if (!loaded || !after.current) return;
        const canvas = after.current;
        const frame = requestAnimationFrame(() => paint(canvas, applyAdjustments(loaded.preview, adj, { scale: loaded.scale, seed: GRAIN_SEED })));
        return () => cancelAnimationFrame(frame);
    }, [loaded, adj]);

    const format = loaded ? resolveFormat(settings.format, loaded.image.kind) : "png";

    const exportImage = async () => {
        if (!loaded) return;
        setExporting(true);
        setError("");
        try {
            // Let the spinner paint before the full-size pass blocks the thread.
            await new Promise((r) => setTimeout(r, 30));
            const canvas = rasterize(loaded.image);
            const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
            const result = applyAdjustments(ctx.getImageData(0, 0, canvas.width, canvas.height), adj, { seed: GRAIN_SEED });
            paint(canvas, result);
            const blob = await encodeCanvas(FORMAT_INFO[format].alpha ? canvas : flatten(canvas, settings.background), format, settings.quality);
            const size = await verifyImage(blob, format);
            const name = `${baseName(loaded.file.name)}-${slug}.${FORMAT_INFO[format].ext}`;
            downloadBlob(blob, name);
            setExported({ name, size: blob.size, ...size });
        } catch (e) {
            setError(e instanceof Error ? e.message : "The image could not be exported.");
        } finally {
            releaseEncoders();
            setExporting(false);
        }
    };

    const set = (key: keyof Adjustments, value: Adjustments[keyof Adjustments], commit: boolean) => {
        const next = { ...adj, [key]: value };
        if (commit) history.commit(next);
        else history.preview(next);
    };

    const chooseFilter = (index: number, strength: number, commit = true) => {
        setFilter({ index, strength });
        const next = filterAdjustments(FILTERS[index], strength / 100);
        if (commit) history.commit(next);
        else history.preview(next);
    };

    const focus = new Set(mode.focus);
    const rest = GROUPS.map((g) => ({ ...g, keys: g.keys.filter((k) => !focus.has(k)) })).filter((g) => g.keys.length);
    const controls = (keys: ControlKey[]) => keys.map((k) => <AdjustControl key={k} control={k} adj={adj} onSet={set} />);

    return (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="flex min-w-0 flex-col gap-4">
                <ImageDrop
                    id={`${slug}-input`}
                    onFiles={open}
                    multiple={false}
                    hint={`JPEG, PNG, WebP, GIF, BMP, AVIF, HEIC and SVG · up to ${(MAX_PHOTO_PIXELS / 1e6).toFixed(0)} MP · edited on this device`}
                    compact={!!loaded}
                />
                <ErrorNote message={error} />
                {loading && (
                    <p className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Loader2 className="size-4 animate-spin" /> Opening image…
                    </p>
                )}
                {loaded && (
                    <>
                        <figure className="flex min-w-0 flex-col gap-2">
                            <div className={cn("flex items-center justify-center overflow-hidden border p-2", checkerboard)}>
                                <div className="relative max-h-[70vh] max-w-full" style={{ aspectRatio: `${loaded.preview.width} / ${loaded.preview.height}` }}>
                                    <canvas ref={before} aria-label="Before" className="block h-auto max-h-[70vh] w-full object-contain" />
                                    <canvas
                                        ref={after}
                                        aria-label="After"
                                        className="absolute inset-0 size-full"
                                        style={{ clipPath: `inset(0 0 0 ${split}%)` }}
                                    />
                                    <div aria-hidden className="absolute inset-y-0 w-px bg-primary" style={{ left: `${split}%` }} />
                                    <span className="absolute left-1 top-1 bg-background/80 px-1 text-[10px] uppercase">Before</span>
                                    <span className="absolute right-1 top-1 bg-background/80 px-1 text-[10px] uppercase">After</span>
                                </div>
                            </div>
                            <Slider aria-label="Before and after divider" min={0} max={100} step={1} value={[split]} onValueChange={([v]) => setSplit(v)} />
                            <figcaption className="text-xs text-muted-foreground">
                                {loaded.file.name} · {kindLabel(loaded.image.kind)} · {loaded.image.width}×{loaded.image.height} · {formatBytes(loaded.file.size)}
                                {loaded.scale < 1 && ` · preview at ${loaded.preview.width}×${loaded.preview.height}, export at full size`}
                            </figcaption>
                        </figure>
                        <SourceNote image={loaded.image} />
                    </>
                )}
            </div>

            <aside className={cn(panel, "flex flex-col gap-5 lg:sticky lg:top-16 lg:self-start")}>
                <div className="flex gap-1">
                    <Button variant="outline" size="sm" onClick={history.undo} disabled={!history.canUndo}>
                        <Undo2 /> Undo
                    </Button>
                    <Button variant="outline" size="sm" onClick={history.redo} disabled={!history.canRedo}>
                        <Redo2 /> Redo
                    </Button>
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                            history.commit(initial);
                            if (mode.filters) setFilter({ index: 0, strength: 100 });
                        }}
                        disabled={same(adj, initial)}
                    >
                        <RotateCcw /> Reset
                    </Button>
                </div>

                {mode.filters && (
                    <FilterPicker
                        index={filter.index}
                        strength={filter.strength}
                        onPick={(i) => chooseFilter(i, filter.strength)}
                        onStrength={(s, commit) => filter.index >= 0 && chooseFilter(filter.index, s, commit)}
                    />
                )}

                {mode.full
                    ? GROUPS.map((g) => (
                          <fieldset key={g.title} className="flex flex-col gap-4">
                              <legend className="mb-1 text-xs font-medium">{g.title}</legend>
                              {controls(g.keys)}
                          </fieldset>
                      ))
                    : (
                        <>
                            {mode.focus.length > 0 && <div className="flex flex-col gap-4">{controls(mode.focus)}</div>}
                            <Collapsible className="flex flex-col gap-4">
                                <CollapsibleTrigger className="group flex items-center justify-between text-xs font-medium">
                                    {mode.filters ? "Fine-tune" : "More adjustments"}
                                    <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" />
                                </CollapsibleTrigger>
                                <CollapsibleContent className="flex flex-col gap-5">
                                    {rest.map((g) => (
                                        <fieldset key={g.title} className="flex flex-col gap-4">
                                            <legend className="mb-1 text-xs text-muted-foreground">{g.title}</legend>
                                            {controls(g.keys)}
                                        </fieldset>
                                    ))}
                                </CollapsibleContent>
                            </Collapsible>
                        </>
                    )}

                <div className="flex flex-col gap-3 border-t pt-4">
                    <ImageControls controls={["format"]} settings={settings} onChange={(p) => setSettings((s) => ({ ...s, ...p }))} />
                    <Button onClick={exportImage} disabled={!loaded || exporting}>
                        {exporting ? <Loader2 className="animate-spin" /> : <Download />}
                        {exporting ? "Exporting…" : `Export ${FORMAT_INFO[format].label}`}
                    </Button>
                    {exported && (
                        <p className="text-xs text-muted-foreground" role="status">
                            Saved {exported.name} · {exported.width}×{exported.height} · {formatBytes(exported.size)}
                        </p>
                    )}
                </div>
            </aside>
        </div>
    );
}

// ------------------------------------------------------------------ pieces

function paint(canvas: HTMLCanvasElement, pixels: Pixels) {
    if (canvas.width !== pixels.width) canvas.width = pixels.width;
    if (canvas.height !== pixels.height) canvas.height = pixels.height;
    const data = new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height);
    canvas.getContext("2d")!.putImageData(data, 0, 0);
}

function flatten(canvas: HTMLCanvasElement, background: string) {
    const out = document.createElement("canvas");
    out.width = canvas.width;
    out.height = canvas.height;
    const ctx = out.getContext("2d")!;
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(canvas, 0, 0);
    return out;
}

function SourceNote({ image }: { image: DecodedImage }) {
    const note =
        image.kind === "svg"
            ? `SVG input is sanitized and rasterized at ${image.width}×${image.height}; the export is a flat raster image, not an SVG.`
            : image.kind === "heic"
              ? "HEIC input was converted on this device before editing; the export is PNG, JPEG or WebP."
              : image.kind === "gif"
                ? "GIF input is edited from its first frame only."
                : "";
    return note ? <p className="rounded-md border p-2 text-xs text-muted-foreground">{note}</p> : null;
}

type SetFn = (key: keyof Adjustments, value: Adjustments[keyof Adjustments], commit: boolean) => void;

function AdjustControl({ control, adj, onSet }: { control: ControlKey; adj: Adjustments; onSet: SetFn }) {
    if (control === "duotone") return <DuotoneControl adj={adj} onSet={onSet} />;
    if (control === "threshold") return <ThresholdControl adj={adj} onSet={onSet} />;
    const spec = SLIDERS[control];
    return (
        <SliderRow
            label={spec.label}
            value={adj[control]}
            display={`${formatValue(adj[control], spec.step)}${spec.unit ?? ""}`}
            min={spec.min}
            max={spec.max}
            step={spec.step}
            onChange={(v, commit) => onSet(control, v, commit)}
        />
    );
}

function formatValue(v: number, step: number) {
    return step < 1 ? v.toFixed(2) : String(Math.round(v));
}

function SliderRow({ label, value, display, min, max, step, onChange }: {
    label: string;
    value: number;
    display: string;
    min: number;
    max: number;
    step: number;
    onChange: (v: number, commit: boolean) => void;
}) {
    const id = useId();
    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
                <Label id={id}>{label}</Label>
                <span className="font-mono text-xs">{display}</span>
            </div>
            <Slider
                aria-labelledby={id}
                min={min}
                max={max}
                step={step}
                value={[value]}
                onValueChange={([v]) => onChange(v, false)}
                onValueCommit={([v]) => onChange(v, true)}
            />
        </div>
    );
}

const DEFAULT_DUOTONE = { shadow: "#1e1b4b", highlight: "#fbbf24" };

function DuotoneControl({ adj, onSet }: { adj: Adjustments; onSet: SetFn }) {
    const id = useId();
    const duo = adj.duotone;
    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
                <Label htmlFor={id}>Duotone</Label>
                <Switch id={id} checked={!!duo} onCheckedChange={(on) => onSet("duotone", on ? DEFAULT_DUOTONE : null, true)} />
            </div>
            {duo && (
                <div className="grid grid-cols-2 gap-2">
                    {(["shadow", "highlight"] as const).map((k) => (
                        <label key={k} className="flex items-center justify-between gap-2 rounded-md border px-2 py-1 text-xs capitalize">
                            {k}
                            <input
                                type="color"
                                value={duo[k]}
                                onChange={(e) => onSet("duotone", { ...duo, [k]: e.target.value }, false)}
                                onBlur={(e) => onSet("duotone", { ...duo, [k]: e.target.value }, true)}
                                className="h-6 w-10 cursor-pointer rounded-sm border bg-transparent"
                            />
                        </label>
                    ))}
                </div>
            )}
        </div>
    );
}

function ThresholdControl({ adj, onSet }: { adj: Adjustments; onSet: SetFn }) {
    const id = useId();
    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
                <Label htmlFor={id}>Threshold (black and white)</Label>
                <Switch id={id} checked={adj.threshold !== null} onCheckedChange={(on) => onSet("threshold", on ? 128 : null, true)} />
            </div>
            {adj.threshold !== null && (
                <SliderRow
                    label="Cut-off level"
                    value={adj.threshold}
                    display={String(adj.threshold)}
                    min={1}
                    max={255}
                    step={1}
                    onChange={(v, commit) => onSet("threshold", v, commit)}
                />
            )}
        </div>
    );
}

function FilterPicker({ index, strength, onPick, onStrength }: {
    index: number;
    strength: number;
    onPick: (i: number) => void;
    onStrength: (s: number, commit: boolean) => void;
}) {
    return (
        <div className="flex flex-col gap-3">
            <span className="text-xs font-medium">Filter</span>
            <div className="grid grid-cols-2 gap-1" role="group" aria-label="Filters">
                {FILTERS.map((f, i) => (
                    <Button key={f.name} variant={i === index ? "default" : "outline"} size="sm" aria-pressed={i === index} onClick={() => onPick(i)}>
                        {f.name}
                    </Button>
                ))}
            </div>
            <SliderRow label="Strength" value={strength} display={`${strength}%`} min={0} max={100} step={1} onChange={onStrength} />
        </div>
    );
}
