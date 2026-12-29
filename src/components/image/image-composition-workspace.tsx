"use client";

import { useId, useRef, useState } from "react";
import { AlertCircle, Archive, ArrowDown, ArrowUp, CheckCircle2, Download, Loader2, Play, Plus, Trash2, X } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { downloadBlob } from "@/lib/download";
import {
    applyEffect,
    checkInputSize,
    circleSquare,
    drawSheetItem,
    effectFormats,
    effectSize,
    encodeVerified,
    gridSize,
    isCompositionMode,
    LIMITS,
    PAPERS,
    renderCombine,
    sheetLayout,
    splitGrid,
    splitImage,
    startSheetPage,
    WATERMARK_POSITIONS,
    type Circle,
    type CombineOptions,
    type CompositionMode,
    type Effect,
    type Paper,
    type Rect,
    type SheetOptions,
    type WatermarkOptions,
} from "@/lib/image-composition";
import {
    baseName,
    decodeImage,
    FORMAT_INFO,
    formatBytes,
    NameAllocator,
    releaseEncoders,
    svgBlob,
    zipFiles,
    type DecodedImage,
    type RasterFormat,
} from "@/lib/image-engine";
import { cn } from "@/lib/utils";
import { checkerboard, IMAGE_ACCEPT, ImageDrop, useObjectUrl } from "./shared";
import { panel } from "@/components/workbench";

// ------------------------------------------------------------------ model

type Kind = "split" | "combine" | "sheet" | "effect" | "region";

const MODES: Record<CompositionMode, { kind: Kind; suffix: string; action: string }> = {
    "image-split": { kind: "split", suffix: "", action: "Split image" },
    "image-combine": { kind: "combine", suffix: "combined", action: "Combine images" },
    "contact-sheet": { kind: "sheet", suffix: "contact-sheet", action: "Make contact sheet" },
    "image-watermark": { kind: "effect", suffix: "watermarked", action: "Add watermark" },
    "image-border": { kind: "effect", suffix: "border", action: "Add border" },
    "rounded-corners": { kind: "effect", suffix: "rounded", action: "Round corners" },
    "circle-crop": { kind: "effect", suffix: "circle", action: "Crop to circle" },
    "image-redact": { kind: "region", suffix: "redacted", action: "Redact areas" },
    "image-pixelate": { kind: "region", suffix: "pixelated", action: "Pixelate areas" },
};

type Item = { id: number; file: File; info?: { width: number; height: number; preview: Blob }; error?: string; circle?: Circle };
type Output = { name: string; blob: Blob; width: number; height: number; source?: string };
type Failure = { name: string; error: string };

type Settings = {
    format: RasterFormat;
    quality: number;
    rows: number;
    columns: number;
    combine: CombineOptions & { background: string; transparent: boolean };
    sheet: SheetOptions;
    watermark: WatermarkOptions;
    border: { width: number; color: string };
    radius: number;
    redactColor: string;
    block: number;
};

const DEFAULTS: Settings = {
    format: "png",
    quality: 85,
    rows: 2,
    columns: 2,
    combine: { direction: "horizontal", columns: 3, gap: 0, match: true, background: "#ffffff", transparent: false },
    sheet: { paper: "a4", landscape: false, dpi: 150, columns: 4, captions: true },
    watermark: { text: "© Your name", position: "bottom-right", opacity: 60, size: 5, color: "#ffffff" },
    border: { width: 20, color: "#ffffff" },
    radius: 10,
    redactColor: "#000000",
    block: 16,
};

const multipleFor = (kind: Kind) => kind === "combine" || kind === "sheet" || kind === "effect";
const maxFilesFor = (kind: Kind) => (kind === "sheet" ? LIMITS.maxSheetFiles : multipleFor(kind) ? LIMITS.maxFiles : 1);
const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong with this image.");

function formatsFor(mode: CompositionMode): RasterFormat[] {
    if (mode === "contact-sheet") return ["png", "jpeg"];
    return effectFormats(mode);
}

let nextId = 1;

// ------------------------------------------------------------------ workspace

export function ImageCompositionWorkspace({ slug }: { slug: string }) {
    const mode: CompositionMode = isCompositionMode(slug) ? slug : "image-watermark";
    const { kind, action } = MODES[mode];
    const dropId = useId();
    const [items, setItems] = useState<Item[]>([]);
    const [settings, setSettings] = useState<Settings>(() => ({
        ...DEFAULTS,
        format: mode === "contact-sheet" ? "jpeg" : "png",
    }));
    const [regions, setRegions] = useState<Rect[]>([]);
    const [outputs, setOutputs] = useState<Output[]>([]);
    const [failures, setFailures] = useState<Failure[]>([]);
    const [selected, setSelected] = useState(0);
    const [stageId, setStageId] = useState<number | null>(null);
    const [busy, setBusy] = useState(false);
    const [progress, setProgress] = useState("");
    const [notice, setNotice] = useState("");

    const ready = items.filter((it) => it.info);
    const first = ready[0];
    const circleCrop = mode === "circle-crop";
    const staged = ready.find((it) => it.id === stageId) ?? first;

    const clearResults = () => {
        setOutputs([]);
        setFailures([]);
        setSelected(0);
    };
    const change = (patch: Partial<Settings>) => {
        setSettings((s) => ({ ...s, ...patch }));
        clearResults();
    };

    const addFiles = async (files: File[]) => {
        if (busy || files.length === 0) return;
        const max = maxFilesFor(kind);
        const keep = multipleFor(kind) ? items : [];
        const room = Math.max(0, max - keep.length);
        setNotice(files.length > room ? `Only ${max} ${max === 1 ? "image is" : "images are"} used at a time; extra files were skipped.` : "");
        const added = files.slice(0, room).map((file): Item => ({ id: nextId++, file }));
        setItems([...keep, ...added]);
        if (!multipleFor(kind)) setRegions([]);
        clearResults();
        // Read sizes one at a time so a large batch never holds many decoded images.
        for (const item of added) {
            let patch: Partial<Item>;
            try {
                const img = await decodeImage(item.file);
                try {
                    checkInputSize(img.width, img.height);
                    patch = { info: { width: img.width, height: img.height, preview: img.svg ? svgBlob(img.svg) : item.file } };
                } finally {
                    img.close();
                }
            } catch (e) {
                patch = { error: message(e) };
            }
            setItems((list) => list.map((it) => (it.id === item.id ? { ...it, ...patch } : it)));
        }
    };

    const removeItem = (id: number) => {
        setItems((list) => list.filter((it) => it.id !== id));
        clearResults();
    };
    const moveCircle = (id: number, circle: Circle) => {
        setItems((list) => list.map((it) => (it.id === id ? { ...it, circle } : it)));
        clearResults();
    };
    const moveItem = (index: number, by: number) => {
        setItems((list) => {
            const next = [...list];
            const [it] = next.splice(index, 1);
            next.splice(index + by, 0, it);
            return next;
        });
        clearResults();
    };

    const run = async () => {
        if (busy || ready.length === 0) return;
        setBusy(true);
        clearResults();
        setNotice("");
        const names = new NameAllocator();
        const ext = FORMAT_INFO[settings.format].ext;
        const done: Output[] = [];
        const failed: Failure[] = [];
        try {
            if (kind === "split" && first) {
                const img = await decodeImage(first.file);
                try {
                    const tiles = await splitImage(img, first.file.name, settings.rows, settings.columns, settings.format, settings.quality, "#ffffff", (n, total) =>
                        setProgress(`Encoded tile ${n} of ${total}`),
                    );
                    done.push(...tiles.map((t) => ({ name: t.name, blob: t.blob, width: t.width, height: t.height })));
                } finally {
                    img.close();
                }
            } else if (kind === "combine") {
                if (ready.length < 2) throw new Error("Add at least two images to combine.");
                const opened: DecodedImage[] = [];
                try {
                    for (const it of ready) {
                        setProgress(`Reading ${opened.length + 1} of ${ready.length}`);
                        opened.push(await decodeImage(it.file));
                    }
                    setProgress("Encoding");
                    const { transparent, background, ...layout } = settings.combine;
                    const out = await renderCombine(opened, { ...layout, background: transparent ? "transparent" : background }, settings.format, settings.quality);
                    done.push({ ...out, name: names.take("combined", ext) });
                } finally {
                    opened.forEach((img) => img.close());
                }
            } else if (kind === "sheet") {
                const layout = sheetLayout(ready.length, settings.sheet);
                for (let page = 0; page < layout.pages; page++) {
                    const { canvas, ctx } = startSheetPage(layout);
                    const start = page * layout.perPage;
                    for (let i = start; i < Math.min(ready.length, start + layout.perPage); i++) {
                        setProgress(`Page ${page + 1} of ${layout.pages}: image ${i + 1} of ${ready.length}`);
                        try {
                            const img = await decodeImage(ready[i].file);
                            try {
                                drawSheetItem(ctx, layout, img, ready[i].file.name, i);
                            } finally {
                                img.close();
                            }
                        } catch (e) {
                            failed.push({ name: ready[i].file.name, error: message(e) });
                        }
                    }
                    const out = await encodeVerified(canvas, settings.format, settings.quality);
                    done.push({ ...out, name: names.take(layout.pages > 1 ? `contact-sheet-page-${page + 1}` : "contact-sheet", ext) });
                }
            } else {
                const targets = kind === "region" ? ready.slice(0, 1) : ready;
                for (const [i, it] of targets.entries()) {
                    setProgress(`Processing ${i + 1} of ${targets.length}`);
                    try {
                        const img = await decodeImage(it.file);
                        try {
                            const out = await applyEffect(img, effectFor(mode, settings, regions, it.circle), settings.format, settings.quality);
                            done.push({ ...out, source: it.file.name, name: names.take(`${baseName(it.file.name)}-${MODES[mode].suffix}`, FORMAT_INFO[out.format].ext) });
                        } finally {
                            img.close();
                        }
                    } catch (e) {
                        failed.push({ name: it.file.name, error: message(e) });
                    }
                    setOutputs([...done]);
                    setFailures([...failed]);
                }
            }
        } catch (e) {
            failed.push({ name: kind === "split" || kind === "region" ? first?.file.name ?? "Image" : "Output", error: message(e) });
        } finally {
            releaseEncoders();
            setOutputs(done);
            setFailures(failed);
            setProgress("");
            setBusy(false);
        }
    };

    const downloadAll = async () => {
        setBusy(true);
        try {
            const zip = await zipFiles(outputs.map((o) => ({ path: o.name, data: o.blob })));
            const base = kind === "split" && first ? `${baseName(first.file.name)}-tiles` : `${mode}`;
            downloadBlob(zip, `${base}.zip`);
        } catch {
            setNotice("The ZIP could not be built. Download the files one at a time instead.");
        } finally {
            setBusy(false);
        }
    };

    const formats = formatsFor(mode);
    const errors = items.filter((it) => it.error);
    const actions = items.length > 0 && (
        <div className="flex flex-wrap gap-2">
            <Button onClick={() => void run()} disabled={busy || ready.length === 0 || (kind === "region" && regions.length === 0) || (kind === "combine" && ready.length < 2)}>
                {busy ? <Loader2 className="animate-spin" /> : <Play />}
                {action}
            </Button>
            <Button
                variant="ghost"
                disabled={busy}
                onClick={() => {
                    setItems([]);
                    setRegions([]);
                    clearResults();
                    setNotice("");
                }}
            >
                <Trash2 />
                Clear
            </Button>
        </div>
    );
    const current = outputs[Math.min(selected, outputs.length - 1)];

    return (
        <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <div className="flex min-w-0 flex-col gap-5">
                {circleCrop && items.length > 0 ? (
                    <AddImages busy={busy} onFiles={(files) => void addFiles(files)} />
                ) : (
                    <ImageDrop
                        id={dropId}
                        compact={items.length > 0}
                        multiple={multipleFor(kind)}
                        onFiles={(files) => void addFiles(files)}
                        label={multipleFor(kind) ? "Drop images" : items.length ? "Drop another image to replace it" : "Drop an image"}
                        hint={`Processed on this device · up to ${maxFilesFor(kind)} ${maxFilesFor(kind) === 1 ? "image" : "images"}, ${LIMITS.maxInputPixels / 1e6} MP each`}
                    />
                )}
                {notice && (
                    <Alert>
                        <AlertDescription>{notice}</AlertDescription>
                    </Alert>
                )}

                {multipleFor(kind) && items.length > 0 && (
                    <FileList items={items} reorder={kind === "combine" || kind === "sheet"} busy={busy} onRemove={removeItem} onMove={moveItem} current={circleCrop ? staged?.id : undefined} onSelect={circleCrop ? setStageId : undefined} />
                )}
                {!multipleFor(kind) && errors.length > 0 && <p className="text-sm text-destructive">{errors[0].error}</p>}

                {(circleCrop ? staged : items.length > 0) && (
                    <div className={cn(panel, "flex flex-col gap-5")}>
                        {circleCrop ? (
                            staged?.info && <CircleControls info={staged.info} circle={staged.circle} busy={busy} onChange={(circle) => moveCircle(staged.id, circle)} />
                        ) : (
                            <ModeControls mode={mode} settings={settings} change={change} source={first?.info} />
                        )}
                        <FormatControls formats={formats} settings={settings} change={change} />
                    </div>
                )}

                {!circleCrop && actions}
                {kind === "region" && first && regions.length === 0 && <p className="text-xs text-muted-foreground">Drag on the image or use “Add area” to choose what to {mode === "image-redact" ? "cover" : "pixelate"}.</p>}
                {kind === "combine" && ready.length === 1 && <p className="text-xs text-muted-foreground">Add at least one more image to combine.</p>}
            </div>

            <section aria-label="Preview and results" aria-busy={busy} className="flex min-w-0 flex-col gap-4">
                <p className="text-xs text-muted-foreground empty:sr-only" aria-live="polite">
                    {busy ? progress || "Working…" : outputs.length ? `${outputs.length} verified ${outputs.length === 1 ? "file" : "files"}${failures.length ? `, ${failures.length} failed` : ""}.` : ""}
                </p>

                {kind === "region" && first?.info && (
                    <RegionEditor
                        mode={mode}
                        info={first.info}
                        regions={regions}
                        color={settings.redactColor}
                        onChange={(next) => {
                            setRegions(next);
                            clearResults();
                        }}
                    />
                )}
                {circleCrop && staged?.info && (
                    <CircleStage key={staged.id} name={staged.file.name} info={staged.info} circle={staged.circle} busy={busy} onChange={(circle) => moveCircle(staged.id, circle)} />
                )}
                {circleCrop && actions}
                {kind === "split" && first?.info && outputs.length === 0 && <SplitPreview info={first.info} rows={settings.rows} columns={settings.columns} />}
                {kind !== "split" && kind !== "region" && !circleCrop && outputs.length === 0 && first?.info && (
                    <SourcePreview item={first} note={kind === "effect" ? effectNote(mode, settings, first.info) : undefined} />
                )}
                {items.length === 0 && <p className="text-sm text-muted-foreground">Choose {multipleFor(kind) ? "images" : "an image"} to start.</p>}

                {failures.length > 0 && (
                    <ul className="space-y-1" aria-label="Failed files">
                        {failures.map((f, i) => (
                            <li key={i} className="flex items-start gap-2 text-sm text-destructive">
                                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                                <span className="min-w-0 break-words">
                                    <span className="font-medium">{f.name}</span>: {f.error}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}

                {current && (
                    <>
                        <ResultPreview output={current} />
                        <div className="flex flex-wrap gap-2">
                            <Button onClick={() => downloadBlob(current.blob, current.name)} disabled={busy}>
                                <Download />
                                Download {current.name}
                            </Button>
                            {outputs.length > 1 && (
                                <Button variant="outline" onClick={() => void downloadAll()} disabled={busy}>
                                    <Archive />
                                    Download all ({outputs.length}) as ZIP
                                </Button>
                            )}
                        </div>
                    </>
                )}
                {outputs.length > 1 && (
                    <ul className="divide-y border" aria-label="Exported files">
                        {outputs.map((o, i) => (
                            <li key={o.name} className={cn("flex items-center gap-2 px-3 py-2 text-sm", i === selected && "bg-muted")}>
                                <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden />
                                <button type="button" className="min-w-0 flex-1 truncate text-left underline-offset-2 hover:underline" onClick={() => setSelected(i)} aria-pressed={i === selected}>
                                    {o.name}
                                </button>
                                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                                    {o.width}×{o.height} · {formatBytes(o.blob.size)}
                                </span>
                                <Button variant="ghost" size="icon-sm" aria-label={`Download ${o.name}`} onClick={() => downloadBlob(o.blob, o.name)} disabled={busy}>
                                    <Download />
                                </Button>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );
}

function effectFor(mode: CompositionMode, s: Settings, regions: Rect[], circle?: Circle): Effect {
    switch (mode) {
        case "image-watermark":
            return { mode, watermark: s.watermark };
        case "image-border":
            return { mode, ...s.border };
        case "rounded-corners":
            return { mode, radius: s.radius };
        case "circle-crop":
            return { mode, circle };
        case "image-redact":
            return { mode, regions, color: s.redactColor };
        case "image-pixelate":
            return { mode, regions, block: s.block };
        default:
            throw new Error("This tool does not apply an effect.");
    }
}

function effectNote(mode: CompositionMode, s: Settings, info: { width: number; height: number }) {
    const size = effectSize(effectFor(mode, s, []), info.width, info.height);
    return `${info.width}×${info.height} → ${size.width}×${size.height} px`;
}

// ------------------------------------------------------------------ controls

type ChangeProps = { settings: Settings; change: (patch: Partial<Settings>) => void };

function NumberField({ label, value, min, max, onValue, suffix }: { label: string; value: number; min: number; max: number; onValue: (v: number) => void; suffix?: string }) {
    const id = useId();
    return (
        <div className="flex flex-col gap-1">
            <Label htmlFor={id} className="text-xs text-muted-foreground">
                {label}
                {suffix ? ` (${suffix})` : ""}
            </Label>
            <Input
                id={id}
                type="number"
                inputMode="numeric"
                min={min}
                max={max}
                value={value}
                onChange={(e) => {
                    const n = Math.round(Number(e.target.value));
                    if (e.target.value !== "" && Number.isFinite(n)) onValue(Math.min(max, Math.max(min, n)));
                }}
            />
        </div>
    );
}

function SliderField({ label, value, min, max, step = 1, unit = "", disabled, onValue }: { disabled?: boolean; label: string; value: number; min: number; max: number; step?: number; unit?: string; onValue: (v: number) => void }) {
    const id = useId();
    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
                <Label id={id}>{label}</Label>
                <span className="font-mono text-xs">
                    {value}
                    {unit}
                </span>
            </div>
            <Slider aria-labelledby={id} disabled={disabled} min={min} max={max} step={step} value={[value]} onValueChange={([v]) => onValue(v)} />
        </div>
    );
}

function ColorField({ label, value, onValue }: { label: string; value: string; onValue: (v: string) => void }) {
    const id = useId();
    return (
        <div className="flex items-center justify-between gap-2">
            <Label htmlFor={id}>{label}</Label>
            <input id={id} type="color" value={value} onChange={(e) => onValue(e.target.value)} className="h-8 w-12 cursor-pointer rounded-md border bg-transparent" />
        </div>
    );
}

function CheckField({ label, checked, onChecked }: { label: string; checked: boolean; onChecked: (v: boolean) => void }) {
    const id = useId();
    return (
        <div className="flex items-center gap-2">
            <Checkbox id={id} checked={checked} onCheckedChange={(c) => onChecked(c === true)} />
            <Label htmlFor={id}>{label}</Label>
        </div>
    );
}

function Choice<T extends string>({ label, value, options, onValue }: { label: string; value: T; options: { value: T; label: string }[]; onValue: (v: T) => void }) {
    const id = useId();
    return (
        <div className="flex flex-col gap-1.5">
            <Label htmlFor={id}>{label}</Label>
            <Select value={value} onValueChange={(v) => onValue(v as T)}>
                <SelectTrigger id={id} className="w-full">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {options.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                            {o.label}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );
}

const POSITION_LABEL: Record<string, string> = {
    "top-left": "Top left", top: "Top", "top-right": "Top right", left: "Left", center: "Center", right: "Right",
    "bottom-left": "Bottom left", bottom: "Bottom", "bottom-right": "Bottom right", tile: "Tiled across the image",
};

function ModeControls({ mode, settings: s, change, source }: ChangeProps & { mode: CompositionMode; source?: { width: number; height: number } }) {
    switch (mode) {
        case "image-split": {
            const grid = source ? gridSize(source.width, source.height, s.rows, s.columns) : { rows: s.rows, columns: s.columns };
            const tile = source ? splitGrid(source.width, source.height, grid.rows, grid.columns)[0] : null;
            return (
                <fieldset className="flex flex-col gap-2">
                    <legend className="mb-2 text-xs font-medium">Grid</legend>
                    <div className="grid grid-cols-2 gap-2">
                        <NumberField label="Rows" value={s.rows} min={1} max={LIMITS.maxGrid} onValue={(rows) => change({ rows })} />
                        <NumberField label="Columns" value={s.columns} min={1} max={LIMITS.maxGrid} onValue={(columns) => change({ columns })} />
                    </div>
                    {tile && (
                        <p className="text-xs text-muted-foreground">
                            {grid.rows * grid.columns} tiles of about {tile.width}×{tile.height} px, numbered row by row in the ZIP.
                        </p>
                    )}
                </fieldset>
            );
        }
        case "image-combine": {
            const c = s.combine;
            const set = (patch: Partial<Settings["combine"]>) => change({ combine: { ...c, ...patch } });
            return (
                <>
                    <div className="flex flex-col gap-1.5">
                        <span className="text-xs font-medium">Layout</span>
                        <ToggleGroup type="single" variant="outline" value={c.direction} onValueChange={(v) => v && set({ direction: v as CombineOptions["direction"] })} aria-label="Layout">
                            <ToggleGroupItem value="horizontal">Side by side</ToggleGroupItem>
                            <ToggleGroupItem value="vertical">Stacked</ToggleGroupItem>
                            <ToggleGroupItem value="grid">Grid</ToggleGroupItem>
                        </ToggleGroup>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                        {c.direction === "grid" && <NumberField label="Columns" value={c.columns} min={1} max={LIMITS.maxGrid} onValue={(columns) => set({ columns })} />}
                        <NumberField label="Spacing" suffix="px" value={c.gap} min={0} max={500} onValue={(gap) => set({ gap })} />
                    </div>
                    <CheckField
                        label={c.direction === "horizontal" ? "Scale to the same height" : c.direction === "vertical" ? "Scale to the same width" : "Fit every image to the same cell"}
                        checked={c.match}
                        onChecked={(match) => set({ match })}
                    />
                    <CheckField label="Transparent background (PNG, WebP)" checked={c.transparent} onChecked={(transparent) => set({ transparent })} />
                    {!c.transparent && <ColorField label="Background" value={c.background} onValue={(background) => set({ background })} />}
                    <p className="text-xs text-muted-foreground">
                        Large layouts are scaled down to stay within {LIMITS.maxSide.toLocaleString("en-US")} px per side and {LIMITS.maxOutputPixels / 1e6} megapixels.
                    </p>
                </>
            );
        }
        case "contact-sheet": {
            const sh = s.sheet;
            const set = (patch: Partial<SheetOptions>) => change({ sheet: { ...sh, ...patch } });
            return (
                <>
                    <div className="grid grid-cols-2 gap-2">
                        <Choice<Paper> label="Paper" value={sh.paper} options={(Object.keys(PAPERS) as Paper[]).map((p) => ({ value: p, label: PAPERS[p].label }))} onValue={(paper) => set({ paper })} />
                        <Choice label="Resolution" value={String(sh.dpi) as "150" | "300"} options={[{ value: "150", label: "150 DPI" }, { value: "300", label: "300 DPI (print)" }]} onValue={(v) => set({ dpi: Number(v) as 150 | 300 })} />
                        <NumberField label="Columns" value={sh.columns} min={1} max={10} onValue={(columns) => set({ columns })} />
                    </div>
                    <CheckField label="Landscape" checked={sh.landscape} onChecked={(landscape) => set({ landscape })} />
                    <CheckField label="File name captions" checked={sh.captions} onChecked={(captions) => set({ captions })} />
                </>
            );
        }
        case "image-watermark": {
            const wm = s.watermark;
            const set = (patch: Partial<WatermarkOptions>) => change({ watermark: { ...wm, ...patch } });
            return (
                <WatermarkControls wm={wm} set={set} />
            );
        }
        case "image-border":
            return (
                <>
                    <NumberField label="Border width" suffix="px" value={s.border.width} min={0} max={2000} onValue={(width) => change({ border: { ...s.border, width } })} />
                    <ColorField label="Border color" value={s.border.color} onValue={(color) => change({ border: { ...s.border, color } })} />
                </>
            );
        case "rounded-corners":
            return (
                <>
                    <SliderField label="Corner radius" value={s.radius} min={1} max={50} unit="% of the shorter side" onValue={(radius) => change({ radius })} />
                    <p className="text-xs text-muted-foreground">Saved as PNG so the corners stay transparent. 50% makes a pill or circle.</p>
                </>
            );
        case "image-redact":
            return (
                <>
                    <ColorField label="Cover color" value={s.redactColor} onValue={(redactColor) => change({ redactColor })} />
                    <p className="text-xs text-muted-foreground">Covered pixels are replaced with a solid fill, not blurred, and saved as lossless PNG without the original metadata.</p>
                </>
            );
        case "image-pixelate":
            return (
                <>
                    <SliderField label="Block size" value={s.block} min={4} max={128} unit=" px" onValue={(block) => change({ block })} />
                    <p className="text-xs text-muted-foreground">Larger blocks hide more detail. Use Redact for text that must be unreadable.</p>
                </>
            );
    }
}

function WatermarkControls({ wm, set }: { wm: WatermarkOptions; set: (patch: Partial<WatermarkOptions>) => void }) {
    const id = useId();
    return (
        <>
            <div className="flex flex-col gap-1.5">
                <Label htmlFor={id}>Watermark text</Label>
                <Input id={id} value={wm.text} maxLength={200} onChange={(e) => set({ text: e.target.value })} />
            </div>
            <Choice label="Position" value={wm.position} options={WATERMARK_POSITIONS.map((p) => ({ value: p, label: POSITION_LABEL[p] }))} onValue={(position) => set({ position })} />
            <SliderField label="Opacity" value={wm.opacity} min={5} max={100} unit="%" onValue={(opacity) => set({ opacity })} />
            <SliderField label="Text size" value={wm.size} min={1} max={25} unit="% of the shorter side" onValue={(size) => set({ size })} />
            <ColorField label="Text color" value={wm.color} onValue={(color) => set({ color })} />
        </>
    );
}

function FormatControls({ formats, settings, change }: ChangeProps & { formats: RasterFormat[] }) {
    return (
        <>
            {formats.length > 1 && (
                <Choice<RasterFormat>
                    label="Output format"
                    value={formats.includes(settings.format) ? settings.format : formats[0]}
                    options={formats.map((f) => ({ value: f, label: `${FORMAT_INFO[f].label}${FORMAT_INFO[f].alpha ? " · keeps transparency" : " · white behind transparency"}` }))}
                    onValue={(format) => change({ format })}
                />
            )}
            {formats.includes(settings.format) && settings.format !== "png" && (
                <SliderField label="Quality" value={settings.quality} min={40} max={100} onValue={(quality) => change({ quality })} />
            )}
        </>
    );
}

// ------------------------------------------------------------------ lists & previews

function FileList({ items, reorder, busy, onRemove, onMove, current, onSelect }: { current?: number; onSelect?: (id: number) => void; items: Item[]; reorder: boolean; busy: boolean; onRemove: (id: number) => void; onMove: (index: number, by: number) => void }) {
    return (
        <ol className="max-h-72 divide-y overflow-y-auto border" aria-label="Chosen images">
            {items.map((it, i) => (
                <li key={it.id} className={cn("flex items-center gap-2 px-3 py-1.5 text-sm", it.id === current && "bg-muted")}>
                    <span className="w-6 shrink-0 font-mono text-xs text-muted-foreground">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                        {onSelect && it.info ? (
                            <button type="button" className="block max-w-full truncate rounded-sm text-left underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring" aria-current={it.id === current} onClick={() => onSelect(it.id)}>
                                {it.file.name}
                            </button>
                        ) : (
                            <span className="block truncate">{it.file.name}</span>
                        )}
                        {it.error ? (
                            <span className="block text-xs text-destructive">{it.error}</span>
                        ) : (
                            <span className="block font-mono text-xs text-muted-foreground">{it.info ? `${it.info.width}×${it.info.height}` : "Reading…"}</span>
                        )}
                    </span>
                    {reorder && (
                        <>
                            <Button variant="ghost" size="icon-xs" aria-label={`Move ${it.file.name} up`} disabled={busy || i === 0} onClick={() => onMove(i, -1)}>
                                <ArrowUp />
                            </Button>
                            <Button variant="ghost" size="icon-xs" aria-label={`Move ${it.file.name} down`} disabled={busy || i === items.length - 1} onClick={() => onMove(i, 1)}>
                                <ArrowDown />
                            </Button>
                        </>
                    )}
                    <Button variant="ghost" size="icon-xs" aria-label={`Remove ${it.file.name}`} disabled={busy} onClick={() => onRemove(it.id)}>
                        <X />
                    </Button>
                </li>
            ))}
        </ol>
    );
}

function Frame({ children, className }: { children: React.ReactNode; className?: string }) {
    return <div className={cn("flex min-h-48 items-center justify-center overflow-hidden border p-2", checkerboard, className)}>{children}</div>;
}

function SourcePreview({ item, note }: { item: Item; note?: string }) {
    const url = useObjectUrl(item.info?.preview);
    return (
        <figure className="flex flex-col gap-2">
            <Frame>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {url && <img src={url} alt={`Source: ${item.file.name}`} className="max-h-[60vh] max-w-full object-contain" />}
            </Frame>
            <figcaption className="text-xs text-muted-foreground">
                {item.file.name}
                {note ? ` · ${note}` : ""}
            </figcaption>
        </figure>
    );
}

function ResultPreview({ output }: { output: Output }) {
    const url = useObjectUrl(output.blob);
    return (
        <figure className="flex flex-col gap-2">
            <Frame>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {url && <img src={url} alt={`Result: ${output.name}`} className="max-h-[60vh] max-w-full object-contain" />}
            </Frame>
            <figcaption className="text-xs text-muted-foreground">
                {output.name} · {output.width}×{output.height} px · {formatBytes(output.blob.size)} · verified
            </figcaption>
        </figure>
    );
}

function SplitPreview({ info, rows, columns }: { info: NonNullable<Item["info"]>; rows: number; columns: number }) {
    const url = useObjectUrl(info.preview);
    const tiles = splitGrid(info.width, info.height, rows, columns);
    return (
        <Frame>
            <div className="relative inline-block max-w-full">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {url && <img src={url} alt="Image with the split grid" className="block max-h-[60vh] max-w-full" />}
                {tiles.map((t, i) => (
                    <div
                        key={i}
                        aria-hidden
                        className="absolute border border-white/90 outline outline-1 outline-black/60"
                        style={{ left: `${(t.x / info.width) * 100}%`, top: `${(t.y / info.height) * 100}%`, width: `${(t.width / info.width) * 100}%`, height: `${(t.height / info.height) * 100}%` }}
                    />
                ))}
            </div>
        </Frame>
    );
}

// ------------------------------------------------------------------ circle crop

type CircleProps = { info: NonNullable<Item["info"]>; circle?: Circle; busy: boolean; onChange: (circle: Circle) => void };

/** Replaces the drop zone once images are chosen, so the stage stays close to the top. */
function AddImages({ busy, onFiles }: { busy: boolean; onFiles: (files: File[]) => void }) {
    return (
        <label
            className={cn(
                "flex h-11 cursor-pointer items-center justify-center gap-2 rounded-md border-[1.5px] border-dashed border-frame bg-card text-sm font-semibold hover:bg-surface-alt has-focus-visible:ring-2 has-focus-visible:ring-ring",
                busy && "pointer-events-none opacity-50",
            )}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
                e.preventDefault();
                onFiles(Array.from(e.dataTransfer.files));
            }}
        >
            <Plus className="size-4" aria-hidden />
            Add more images
            <input
                type="file"
                multiple
                accept={IMAGE_ACCEPT}
                disabled={busy}
                className="sr-only"
                onChange={(e) => {
                    onFiles(Array.from(e.target.files ?? []));
                    e.target.value = "";
                }}
            />
        </label>
    );
}

function CircleControls({ info, circle, busy, onChange }: CircleProps) {
    const square = circleSquare(circle, info.width, info.height);
    const largest = Math.min(info.width, info.height);
    return (
        <>
            <SliderField
                label="Size"
                value={Math.round((square.width / largest) * 100)}
                min={5}
                max={100}
                unit="%"
                disabled={busy}
                // Resize around the chosen center, not the whole-pixel square, so small steps do not drift.
                onValue={(percent) => onChange({ cx: circle?.cx ?? info.width / 2, cy: circle?.cy ?? info.height / 2, size: (largest * percent) / 100 })}
            />
            <p className="text-xs text-muted-foreground">Drag the circle, or focus it and use the arrow keys. Make it smaller to move it further. Saved as PNG with a transparent outside.</p>
        </>
    );
}

function CircleStage({ name, info, circle, busy, onChange }: CircleProps & { name: string }) {
    const url = useObjectUrl(info.preview);
    const drag = useRef<{ x: number; y: number; from: Circle } | null>(null);
    const square = circleSquare(circle, info.width, info.height);
    const radius = square.width / 2;
    const now: Circle = { cx: square.x + radius, cy: square.y + radius, size: square.width };
    const moveFrom = (from: Circle, dx: number, dy: number) =>
        onChange({
            ...from,
            cx: Math.min(info.width - radius, Math.max(radius, from.cx + dx)),
            cy: Math.min(info.height - radius, Math.max(radius, from.cy + dy)),
        });
    const pct = (v: number, of: number) => `${(v / of) * 100}%`;

    return (
        <figure className="flex flex-col gap-2">
            <Frame className="p-0">
                <div className="relative inline-block max-w-full overflow-hidden select-none">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {url && <img src={url} alt={`Source: ${name}`} draggable={false} className="block max-h-[60vh] max-w-full" />}
                    <div
                        role="application"
                        tabIndex={0}
                        aria-label="Crop circle. Use the arrow keys to move it, with Shift for larger steps."
                        aria-disabled={busy}
                        className="absolute cursor-move touch-none rounded-full border-2 border-white shadow-[0_0_0_9999px_rgb(0_0_0/0.6)] -outline-offset-6 focus-visible:border-primary focus-visible:outline-3 focus-visible:outline-primary"
                        style={{ left: pct(square.x, info.width), top: pct(square.y, info.height), width: pct(square.width, info.width), height: pct(square.height, info.height) }}
                        onPointerDown={(e) => {
                            if (e.button !== 0 || busy) return;
                            e.currentTarget.setPointerCapture(e.pointerId);
                            drag.current = { x: e.clientX, y: e.clientY, from: now };
                        }}
                        onPointerMove={(e) => {
                            if (!drag.current) return;
                            const scale = info.width / e.currentTarget.parentElement!.clientWidth;
                            const { x, y, from } = drag.current;
                            moveFrom(from, (e.clientX - x) * scale, (e.clientY - y) * scale);
                        }}
                        onPointerUp={() => {
                            drag.current = null;
                        }}
                        onPointerCancel={() => {
                            drag.current = null;
                        }}
                        onKeyDown={(e) => {
                            const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] ?? [0, 0];
                            if (busy || (!dx && !dy)) return;
                            e.preventDefault();
                            const step = Math.max(1, Math.round(Math.min(info.width, info.height) * (e.shiftKey ? 0.1 : 0.01)));
                            moveFrom(now, dx * step, dy * step);
                        }}
                    />
                </div>
            </Frame>
            <figcaption className="text-xs text-muted-foreground">
                {name} · {info.width}×{info.height} → {square.width}×{square.height} px
            </figcaption>
        </figure>
    );
}

// ------------------------------------------------------------------ region editor

function RegionEditor({ mode, info, regions, color, onChange }: { mode: CompositionMode; info: NonNullable<Item["info"]>; regions: Rect[]; color: string; onChange: (regions: Rect[]) => void }) {
    const url = useObjectUrl(info.preview);
    const box = useRef<HTMLDivElement>(null);
    const [draft, setDraft] = useState<{ x0: number; y0: number; rect: Rect } | null>(null);
    const [active, setActive] = useState(0);
    const redact = mode === "image-redact";

    const toImage = (e: React.PointerEvent) => {
        const r = box.current!.getBoundingClientRect();
        return {
            x: Math.min(info.width, Math.max(0, Math.round(((e.clientX - r.left) / r.width) * info.width))),
            y: Math.min(info.height, Math.max(0, Math.round(((e.clientY - r.top) / r.height) * info.height))),
        };
    };
    const span = (x0: number, y0: number, x1: number, y1: number): Rect => ({ x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) });

    const update = (index: number, patch: Partial<Rect>) => {
        const next = regions.map((r, i) => {
            if (i !== index) return r;
            const merged = { ...r, ...patch };
            const x = Math.min(Math.max(0, merged.x), info.width - 1);
            const y = Math.min(Math.max(0, merged.y), info.height - 1);
            return { x, y, width: Math.min(Math.max(1, merged.width), info.width - x), height: Math.min(Math.max(1, merged.height), info.height - y) };
        });
        onChange(next);
    };
    const add = (rect: Rect) => {
        if (regions.length >= LIMITS.maxRegions) return;
        onChange([...regions, rect]);
        setActive(regions.length);
    };
    const shown = draft ? [...regions, draft.rect] : regions;
    const pct = (v: number, of: number) => `${(v / of) * 100}%`;

    return (
        <div className="flex flex-col gap-3">
            <Frame className="p-0">
                <div
                    ref={box}
                    className="relative inline-block max-w-full cursor-crosshair touch-none select-none"
                    onPointerDown={(e) => {
                        if (e.button !== 0 || regions.length >= LIMITS.maxRegions) return;
                        e.currentTarget.setPointerCapture(e.pointerId);
                        const p = toImage(e);
                        setDraft({ x0: p.x, y0: p.y, rect: { x: p.x, y: p.y, width: 0, height: 0 } });
                    }}
                    onPointerMove={(e) => {
                        if (!draft) return;
                        const p = toImage(e);
                        setDraft({ ...draft, rect: span(draft.x0, draft.y0, p.x, p.y) });
                    }}
                    onPointerUp={() => {
                        if (draft && draft.rect.width >= 2 && draft.rect.height >= 2) add(draft.rect);
                        setDraft(null);
                    }}
                    onPointerCancel={() => setDraft(null)}
                >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {url && <img src={url} alt="Image to edit; drag to select an area" draggable={false} className="block max-h-[60vh] max-w-full" />}
                    {shown.map((r, i) => (
                        <div
                            key={i}
                            aria-hidden
                            className={cn(
                                "pointer-events-none absolute border-2",
                                i === active && i < regions.length ? "border-primary" : "border-white/80",
                                !redact && "backdrop-blur-md",
                            )}
                            style={{ left: pct(r.x, info.width), top: pct(r.y, info.height), width: pct(r.width, info.width), height: pct(r.height, info.height), background: redact ? color : undefined, opacity: redact ? 0.85 : 1 }}
                        />
                    ))}
                </div>
            </Frame>
            <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                    {regions.length} of {LIMITS.maxRegions} areas · image {info.width}×{info.height} px
                </span>
                <Button
                    variant="outline"
                    size="sm"
                    disabled={regions.length >= LIMITS.maxRegions}
                    onClick={() => add({ x: Math.round(info.width / 4), y: Math.round(info.height / 4), width: Math.max(1, Math.round(info.width / 2)), height: Math.max(1, Math.round(info.height / 4)) })}
                >
                    <Plus />
                    Add area
                </Button>
            </div>
            {regions.length > 0 && (
                <ol className="flex flex-col gap-2" aria-label="Selected areas">
                    {regions.map((r, i) => (
                        <li key={i} className={cn("border p-2", i === active && "border-primary")} onFocusCapture={() => setActive(i)}>
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-medium">Area {i + 1}</span>
                                <Button
                                    variant="ghost"
                                    size="icon-xs"
                                    aria-label={`Remove area ${i + 1}`}
                                    onClick={() => {
                                        onChange(regions.filter((_, j) => j !== i));
                                        setActive(0);
                                    }}
                                >
                                    <X />
                                </Button>
                            </div>
                            <fieldset aria-label={`Area ${i + 1} position and size in pixels`}>
                                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                    <NumberField label="X" value={r.x} min={0} max={info.width - 1} onValue={(x) => update(i, { x })} />
                                    <NumberField label="Y" value={r.y} min={0} max={info.height - 1} onValue={(y) => update(i, { y })} />
                                    <NumberField label="Width" value={r.width} min={1} max={info.width} onValue={(width) => update(i, { width })} />
                                    <NumberField label="Height" value={r.height} min={1} max={info.height} onValue={(height) => update(i, { height })} />
                                </div>
                            </fieldset>
                        </li>
                    ))}
                </ol>
            )}
        </div>
    );
}
