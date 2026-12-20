"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Archive, ArrowDown, ArrowUp, CheckCircle2, Download, Loader2, Play, RefreshCw, Trash2, X } from "lucide-react";
import { decodeImage, formatBytes, releaseEncoders, zipFiles, type DecodedImage } from "@/lib/image-engine";
import { checkInputSize } from "@/lib/image-composition";
import { downloadBlob } from "@/lib/download";
import {
    canvasMeasure,
    exportKit,
    exportStitch,
    isScreenshotSlug,
    KIT_LIMITS,
    moveSlot,
    newSlotId,
    parseSettings,
    planExports,
    SCREENSHOT_MODES,
    serializeSettings,
    slotName,
    stitchLayout,
    storageKey,
    updateSlot,
    type KitSettings,
    type Measure,
    type ScreenshotMode,
    type ScreenshotSlug,
    type Slot,
} from "@/lib/screenshot-kit";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { ImageDrop } from "@/components/image/shared";
import { FormatControls, StitchControls, StyleControls, TargetControls } from "./screenshot-controls";
import { KitPreview, StitchPreview } from "./screenshot-preview";
import { panel, stage } from "@/components/workbench";

type Loaded = { image: DecodedImage; fileName: string };
type Result = { blob: Blob; name: string; files: { name: string; width: number; height: number; size: number }[] };

const message = (e: unknown) => (e instanceof Error && e.message) || "Something went wrong.";
const omit = <T,>(record: Record<string, T>, key: string) => Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));
const heldPixels = (sources: Record<string, Loaded>, except?: string) =>
    Object.entries(sources).reduce((sum, [id, s]) => (id === except ? sum : sum + s.image.width * s.image.height), 0);

/** Frames, mockups, stitching and the Release Screenshot Kit for the eight screenshot slugs. */
export function ScreenshotWorkspace({ slug }: { slug: string }) {
    if (!isScreenshotSlug(slug)) {
        return (
            <Alert variant="destructive">
                <AlertDescription>Unknown screenshot tool: {slug}</AlertDescription>
            </Alert>
        );
    }
    return <Workspace key={slug} slug={slug} />;
}

function Workspace({ slug }: { slug: ScreenshotSlug }) {
    const mode: ScreenshotMode = SCREENSHOT_MODES[slug];
    const isKit = mode.kind === "kit";
    const [settings, setSettings] = useState<KitSettings>(() => parseSettings(null, slug));
    const [loaded, setLoaded] = useState(false);
    const [storageFailed, setStorageFailed] = useState(false);
    const [sources, setSources] = useState<Record<string, Loaded>>({});
    const [slotErrors, setSlotErrors] = useState<Record<string, string>>({});
    const [notice, setNotice] = useState("");
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
    const [result, setResult] = useState<Result | null>(null);
    const [exportError, setExportError] = useState("");
    const [measure, setMeasure] = useState<Measure | null>(null);
    // Mirrors `sources` synchronously so async loads and cleanup always see the latest bitmaps.
    const sourcesRef = useRef<Record<string, Loaded>>({});

    // Settings live in browser storage; read after mount so server and client render the same.
    useEffect(() => {
        let raw: string | null = null;
        try {
            raw = localStorage.getItem(storageKey(slug));
        } catch {
            // storage blocked: keep defaults
        }
        setSettings(parseSettings(raw, slug));
        setLoaded(true);
        setMeasure(() => canvasMeasure());
    }, [slug]);

    useEffect(() => {
        if (!loaded) return;
        try {
            localStorage.setItem(storageKey(slug), serializeSettings(settings));
                setStorageFailed(false);
        } catch {
            setStorageFailed(true);
        }
    }, [loaded, settings, slug]);

    // Free every decoded bitmap when the tool closes.
    useEffect(() => () => Object.values(sourcesRef.current).forEach((s) => s.image.close()), []);

    const change = (patch: Partial<KitSettings>) => {
        setSettings((s) => ({ ...s, ...patch }));
        setResult(null);
    };
    const setSlots = (update: (slots: Slot[]) => Slot[]) => change({ slots: update(settings.slots) });

    /** Decode one file for a slot, enforcing the per-image and held-memory limits. */
    async function load(file: File, slotId: string): Promise<Loaded> {
        const image = await decodeImage(file);
        try {
            checkInputSize(image.width, image.height);
            if (heldPixels(sourcesRef.current, slotId) + image.width * image.height > KIT_LIMITS.maxHeldPixels) {
                throw new Error(`Open screenshots would pass ${KIT_LIMITS.maxHeldPixels / 1e6} megapixels. Remove one or use smaller images.`);
            }
        } catch (e) {
            image.close();
            throw e;
        }
        return { image, fileName: file.name };
    }

    function attach(slotId: string, next: Loaded) {
        sourcesRef.current[slotId]?.image.close();
        sourcesRef.current = { ...sourcesRef.current, [slotId]: next };
        setSources(sourcesRef.current);
        setSlotErrors((errs) => omit(errs, slotId));
        setResult(null);
    }

    /** New files fill saved empty slots first (in order), then add slots at the end. */
    async function addFiles(files: File[]) {
        setNotice("");
        const slots = [...settings.slots];
        const empty = slots.filter((s) => !sources[s.id]).map((s) => s.id);
        const room = KIT_LIMITS.maxSources - slots.length + empty.length;
        if (files.length > room) setNotice(`Only ${KIT_LIMITS.maxSources} screenshots fit in one set; ${files.length - room} were not added.`);
        const plan = files.slice(0, Math.max(0, room)).map((file) => {
            const reuse = empty.shift();
            if (reuse) return { file, id: reuse };
            const slot = { id: newSlotId(), name: slotName(file.name), caption: "" };
            slots.push(slot);
            return { file, id: slot.id };
        });
        if (slots.length !== settings.slots.length) change({ slots });
        if (plan[0]) setSelectedId((cur) => cur ?? plan[0].id);
        for (const { file, id } of plan) {
            try {
                attach(id, await load(file, id));
            } catch (e) {
                setSlotErrors((errs) => ({ ...errs, [id]: message(e) }));
            }
        }
    }

    async function replace(slotId: string, file: File) {
        try {
            attach(slotId, await load(file, slotId));
        } catch (e) {
            setSlotErrors((errs) => ({ ...errs, [slotId]: message(e) }));
        }
    }

    function remove(slotId: string) {
        sourcesRef.current[slotId]?.image.close();
        sourcesRef.current = omit(sourcesRef.current, slotId);
        setSources(sourcesRef.current);
        setSlots((slots) => slots.filter((s) => s.id !== slotId));
    }

    function clearAll() {
        Object.values(sourcesRef.current).forEach((s) => s.image.close());
        sourcesRef.current = {};
        setSources({});
        setSlotErrors({});
        change({ slots: [] });
    }

    const slots = settings.slots;
    const ready = slots.filter((s) => sources[s.id]);
    const missing = slots.length - ready.length;
    const selected = slots.find((s) => s.id === selectedId && sources[s.id]) ?? ready[0];
    const busy = progress !== null;

    const planned =
        measure && isKit ? planExports(ready.map((s) => ({ ...s, width: sources[s.id].image.width, height: sources[s.id].image.height })), settings, measure) : [];
    const stitchSize =
        mode.kind === "stitch" && ready.length > 0
            ? stitchLayout(ready.map((s) => sources[s.id].image), mode.direction, settings.stitch.gap, settings.stitch.match)
            : null;

    async function runExport() {
        setExportError("");
        setResult(null);
        try {
            if (mode.kind === "stitch") {
                setProgress({ done: 0, total: 1 });
                const out = await exportStitch(
                    ready.map((s) => ({ image: sources[s.id].image.source, width: sources[s.id].image.width, height: sources[s.id].image.height })),
                    mode.direction,
                    { ...settings, background: settings.style.background },
                );
                const name = `stitched-${mode.direction}-${out.width}x${out.height}.${out.format === "jpeg" ? "jpg" : out.format}`;
                setResult({ blob: out.blob, name, files: [{ name, width: out.width, height: out.height, size: out.blob.size }] });
            } else {
                const kitSources = ready.map((s) => ({ ...s, image: sources[s.id].image.source, width: sources[s.id].image.width, height: sources[s.id].image.height }));
                setProgress({ done: 0, total: planned.length });
                const outputs = await exportKit(kitSources, settings, (done, total) => setProgress({ done, total }));
                const files = outputs.map((o) => ({ name: o.name, width: o.width, height: o.height, size: o.blob.size }));
                if (outputs.length === 1) {
                    setResult({ blob: outputs[0].blob, name: outputs[0].name, files });
                } else {
                    const zip = await zipFiles(outputs.map((o) => ({ path: o.name, data: o.blob })));
                    setResult({ blob: zip, name: `${slug}.zip`, files });
                }
            }
        } catch (e) {
            setExportError(message(e));
        } finally {
            releaseEncoders();
            setProgress(null);
        }
    }

    const canExport = ready.length > 0 && missing === 0 && !busy && (isKit || ready.length >= 2);
    const outputCount = isKit ? planned.length : ready.length > 0 ? 1 : 0;

    return (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="flex min-w-0 flex-col gap-4">
                <ImageDrop
                    id={`${slug}-input`}
                    onFiles={addFiles}
                    label={missing > 0 ? `Drop screenshots to fill ${missing} saved slot${missing === 1 ? "" : "s"}` : "Drop screenshots"}
                    hint={`Up to ${KIT_LIMITS.maxSources} images · PNG, JPEG, WebP and more · stays on this device`}
                    compact={slots.length > 0}
                />
                {notice && (
                    <Alert>
                        <AlertDescription>{notice}</AlertDescription>
                    </Alert>
                )}

                {selected && measure && isKit && (
                    <div className={cn(stage, "p-4")}><div className="dark flex flex-col gap-3">
                        <div className="flex flex-wrap items-start justify-center gap-4">
                            {(settings.targets.length ? settings.targets : [null]).map((target) => (
                                <KitPreview
                                    key={target ? `${target.width}x${target.height}` : "natural"}
                                    image={sources[selected.id].image.source}
                                    source={sources[selected.id].image}
                                    style={settings.style}
                                    caption={selected.caption}
                                    target={target}
                                    measure={measure}
                                    box={settings.targets.length > 1 ? { maxWidth: 300, maxHeight: 340 } : undefined}
                                />
                            ))}
                        </div>
                        <p className="text-center text-xs text-muted-foreground">Previewing {selected.name}. Select another screenshot below to preview it.</p>
                    </div></div>
                )}
                {!isKit && mode.kind === "stitch" && ready.length > 0 && (
                    <div className={cn(stage, "p-4")}><div className="dark">
                    <StitchPreview
                        images={ready.map((s) => ({ image: sources[s.id].image.source, width: sources[s.id].image.width, height: sources[s.id].image.height }))}
                        direction={mode.direction}
                        gap={settings.stitch.gap}
                        match={settings.stitch.match}
                        background={settings.style.background}
                    />
                    </div></div>
                )}

                {slots.length > 0 && (
                    <ol className="flex flex-col divide-y rounded-md border bg-card" aria-label="Screenshots in export order">
                        {slots.map((slot, index) => (
                            <SlotRow
                                key={slot.id}
                                slot={slot}
                                index={index}
                                count={slots.length}
                                source={sources[slot.id]}
                                error={slotErrors[slot.id]}
                                captions={isKit}
                                selected={isKit && slot.id === selected?.id}
                                disabled={busy}
                                onSelect={() => setSelectedId(slot.id)}
                                onChange={(patch) => setSlots((list) => updateSlot(list, slot.id, patch))}
                                onMove={(delta) => setSlots((list) => moveSlot(list, slot.id, delta))}
                                onReplace={(file) => replace(slot.id, file)}
                                onRemove={() => remove(slot.id)}
                            />
                        ))}
                    </ol>
                )}

                {(planned.length > 0 || result) && (
                    <section className="flex flex-col gap-2 rounded-md border bg-card p-3" aria-label="Exports">
                        <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            {result ? `Exported and verified · ${result.files.length} file${result.files.length === 1 ? "" : "s"}` : `Will export ${planned.length} file${planned.length === 1 ? "" : "s"}`}
                        </h3>
                        <ul className="flex flex-col gap-1 font-mono text-xs">
                            {(result?.files ?? planned.map((p) => ({ name: p.name, width: p.plan.width, height: p.plan.height, size: 0 }))).map((f) => (
                                <li key={f.name} className="flex items-center gap-2">
                                    {result && <CheckCircle2 className="size-3.5 shrink-0 text-success" aria-label="Verified" />}
                                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                                    <span>
                                        {f.width}×{f.height}
                                    </span>
                                    {f.size > 0 && <span className="text-muted-foreground">{formatBytes(f.size)}</span>}
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
            </div>

            <aside className={cn(panel, "flex flex-col gap-5 lg:sticky lg:top-16 lg:self-start")}>
                {isKit ? (
                    <>
                        <StyleControls settings={settings} onChange={change} />
                        <TargetControls targets={settings.targets} onChange={(targets) => change({ targets })} />
                    </>
                ) : (
                    <StitchControls settings={settings} onChange={change} direction={mode.kind === "stitch" ? mode.direction : "vertical"} />
                )}
                <FormatControls settings={settings} onChange={change} />

                <div className="flex flex-col gap-2 border-t pt-4">
                    {busy && progress && <Progress value={(progress.done / Math.max(1, progress.total)) * 100} aria-label="Export progress" />}
                    <Button onClick={runExport} disabled={!canExport}>
                        {busy ? <Loader2 className="animate-spin" /> : <Play />}
                        {busy ? `Exporting ${progress!.done}/${progress!.total}…` : isKit ? `Export ${outputCount || ""} image${outputCount === 1 ? "" : "s"}` : "Stitch"}
                    </Button>
                    <Button variant="outline" onClick={() => result && downloadBlob(result.blob, result.name)} disabled={!result || busy}>
                        {result && result.files.length > 1 ? <Archive /> : <Download />}
                        {result && result.files.length > 1 ? `Download ZIP (${result.files.length})` : "Download"}
                    </Button>
                    {missing > 0 && <p className="text-xs text-muted-foreground">Attach or remove {missing} empty slot{missing === 1 ? "" : "s"} to export.</p>}
                    {!isKit && ready.length === 1 && <p className="text-xs text-muted-foreground">Add at least two screenshots to stitch.</p>}
                    {stitchSize && !isKit && (
                        <p className="text-xs text-muted-foreground">
                            Output <span className="font-mono">{stitchSize.width}×{stitchSize.height}</span>
                        </p>
                    )}
                    {exportError && (
                        <p className="text-xs text-destructive" role="alert">
                            {exportError}
                        </p>
                    )}
                    {slots.length > 0 && (
                        <Button variant="ghost" size="sm" onClick={clearAll} disabled={busy}>
                            <Trash2 /> Clear screenshots and slots
                        </Button>
                    )}
                    <p className="text-xs text-muted-foreground">
                        {storageFailed
                            ? "Settings could not be saved in this browser."
                            : isKit
                              ? "Style, sizes, captions and slot order are saved in this browser. Screenshots are not."
                              : "Layout and order are saved in this browser. Screenshots are not."}
                    </p>
                </div>
            </aside>
        </div>
    );
}

function SlotRow({
    slot,
    index,
    count,
    source,
    error,
    captions,
    selected,
    disabled,
    onSelect,
    onChange,
    onMove,
    onReplace,
    onRemove,
}: {
    slot: Slot;
    index: number;
    count: number;
    source?: Loaded;
    error?: string;
    captions: boolean;
    selected: boolean;
    disabled: boolean;
    onSelect: () => void;
    onChange: (patch: Partial<Omit<Slot, "id">>) => void;
    onMove: (delta: number) => void;
    onReplace: (file: File) => void;
    onRemove: () => void;
}) {
    const id = useId();
    const fileInput = useRef<HTMLInputElement>(null);
    return (
        <li className={cn("flex flex-col gap-2 px-3 py-2 text-xs", selected && "bg-muted/60")} onFocusCapture={source ? onSelect : undefined} onClick={source ? onSelect : undefined}>
            <div className="flex items-center gap-2">
                <span className="w-6 shrink-0 font-mono text-muted-foreground">{String(index + 1).padStart(2, "0")}</span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <Label htmlFor={`${id}-name`} className="sr-only">
                        Name for screenshot {index + 1}
                    </Label>
                    <Input id={`${id}-name`} value={slot.name} maxLength={KIT_LIMITS.maxSlotName} onChange={(e) => onChange({ name: e.target.value })} className="h-7 text-xs" />
                    <span className={cn("truncate", source ? "text-muted-foreground" : "text-fam-sec")}>
                        {source ? `${source.fileName} · ${source.image.width}×${source.image.height}` : "Empty slot · drop or attach a screenshot"}
                    </span>
                    {error && (
                        <span className="text-destructive" role="alert">
                            {error}
                        </span>
                    )}
                </div>
                <Button variant="ghost" size="icon-sm" aria-label={`Move ${slot.name} up`} disabled={disabled || index === 0} onClick={() => onMove(-1)}>
                    <ArrowUp />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label={`Move ${slot.name} down`} disabled={disabled || index === count - 1} onClick={() => onMove(1)}>
                    <ArrowDown />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label={source ? `Replace ${slot.name}` : `Attach a screenshot to ${slot.name}`} disabled={disabled} onClick={() => fileInput.current?.click()}>
                    <RefreshCw />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label={`Remove ${slot.name}`} disabled={disabled} onClick={onRemove}>
                    <X />
                </Button>
                <input
                    ref={fileInput}
                    type="file"
                    accept="image/*,.svg,.heic,.heif,.avif,.bmp"
                    className="sr-only"
                    tabIndex={-1}
                    aria-hidden
                    onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) onReplace(file);
                    }}
                />
            </div>
            {captions && (
                <div className="pl-8">
                    <Label htmlFor={`${id}-caption`} className="sr-only">
                        Caption for {slot.name}
                    </Label>
                    <Textarea
                        id={`${id}-caption`}
                        value={slot.caption}
                        maxLength={KIT_LIMITS.maxCaption}
                        placeholder="Caption (optional)"
                        rows={2}
                        onChange={(e) => onChange({ caption: e.target.value })}
                        className="min-h-0 text-xs"
                    />
                </div>
            )}
        </li>
    );
}
