"use client";

import { useMemo, useState } from "react";
import { AlertCircle, Archive, CheckCircle2, Download, Loader2, Play, Trash2, X } from "lucide-react";
import {
    baseName,
    clampCrop,
    decodeImage,
    FORMAT_INFO,
    formatBytes,
    kindLabel,
    NameAllocator,
    outputSize,
    processImage,
    releaseEncoders,
    resolveFormat,
    svgBlob,
    zipFiles,
    type ImageSettings,
    type ProcessedImage,
    type SourceKind,
} from "@/lib/image-engine";
import { downloadBlob } from "@/lib/download";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ImageControls, type Control } from "./image-controls";
import { checkerboardDark, ImageDrop, useObjectUrl } from "./shared";

type Item = {
    id: number;
    file: File;
    info?: { kind: SourceKind; width: number; height: number; preview: Blob };
    status: "pending" | "processing" | "done" | "error";
    result?: ProcessedImage;
    error?: string;
};

let nextId = 1;

export function ProcessView({
    slug,
    controls,
    defaults,
    multiple,
    accept,
    hint,
}: {
    slug: string;
    controls: readonly Control[];
    defaults: ImageSettings;
    multiple: boolean;
    accept?: string;
    hint?: string;
}) {
    const [items, setItems] = useState<Item[]>([]);
    const [settings, setSettings] = useState<ImageSettings>(defaults);
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [running, setRunning] = useState(false);
    const [zipping, setZipping] = useState(false);

    const update = (id: number, patch: Partial<Item>) =>
        setItems((list) => list.map((it) => (it.id === id ? { ...it, ...patch } : it)));

    const addFiles = async (files: File[]) => {
        const added: Item[] = (multiple ? files : files.slice(0, 1)).map((file) => ({ id: nextId++, file, status: "pending" }));
        setItems((list) => (multiple ? [...list, ...added] : added));
        setSelectedId((cur) => (multiple && cur !== null ? cur : added[0]?.id ?? null));
        // Read dimensions one file at a time; unreadable files are flagged immediately.
        for (const item of added) {
            try {
                const img = await decodeImage(item.file);
                img.close();
                update(item.id, { info: { kind: img.kind, width: img.width, height: img.height, preview: img.svg ? svgBlob(img.svg) : item.file } });
            } catch (e) {
                update(item.id, { status: "error", error: message(e) });
            }
        }
    };

    const changeSettings = (patch: Partial<ImageSettings>) => {
        setSettings((s) => ({ ...s, ...patch }));
        // Results no longer match the settings; keep the inputs.
        setItems((list) => list.map((it) => (it.status === "done" ? { ...it, status: "pending", result: undefined } : it)));
    };

    const run = async () => {
        setRunning(true);
        try {
            for (const item of items) {
                if (item.status === "error" && !item.info) continue;
                update(item.id, { status: "processing", error: undefined });
                try {
                    const result = await processImage(item.file, settings);
                    update(item.id, { status: "done", result });
                } catch (e) {
                    update(item.id, { status: "error", error: message(e) });
                }
            }
        } finally {
            releaseEncoders();
            setRunning(false);
        }
    };

    // Output names are allocated in list order so duplicates get distinct names.
    const names = useMemo(() => {
        const alloc = new NameAllocator();
        return new Map(items.filter((it) => it.result).map((it) => [it.id, alloc.take(baseName(it.file.name), FORMAT_INFO[it.result!.format].ext)]));
    }, [items]);

    const done = items.filter((it) => it.status === "done" && it.result);
    const runnable = items.filter((it) => it.info).length;
    const selected = items.find((it) => it.id === selectedId) ?? items[0];

    const downloadAll = async () => {
        if (done.length === 1) return downloadBlob(done[0].result!.blob, names.get(done[0].id)!);
        setZipping(true);
        try {
            const zip = await zipFiles(done.map((it) => ({ path: names.get(it.id)!, data: it.result!.blob })));
            downloadBlob(zip, `${slug}.zip`);
        } finally {
            setZipping(false);
        }
    };

    const drop = (compact: boolean) => (
        <ImageDrop id={`${slug}-input`} onFiles={addFiles} multiple={multiple} accept={accept} hint={hint} compact={compact} />
    );

    return (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="flex min-w-0 flex-col gap-4">
                {selected ? <Stage item={selected} settings={settings} controls={controls} /> : drop(false)}

                {items.length > 0 && (
                    <section aria-label="Files" className="overflow-hidden rounded-lg border-[1.5px] border-frame bg-card">
                        <div className="flex items-center justify-between gap-3 border-b border-border bg-muted px-4 py-2.5">
                            <h2 className="text-sm font-bold">{items.length === 1 ? "Loaded image" : `Loaded images (${items.length})`}</h2>
                            <span className="font-mono text-xs text-muted-foreground">
                                {done.length} file{done.length === 1 ? "" : "s"} processed
                            </span>
                        </div>
                        <ul className="divide-y divide-border">
                            {items.map((it) => (
                                <FileRow
                                    key={it.id}
                                    item={it}
                                    name={names.get(it.id)}
                                    selected={items.length > 1 && it.id === selected?.id}
                                    onSelect={() => setSelectedId(it.id)}
                                    onRemove={() => setItems((list) => list.filter((x) => x.id !== it.id))}
                                />
                            ))}
                        </ul>
                        <div className="border-t border-dashed border-border p-3">{drop(true)}</div>
                    </section>
                )}
            </div>

            <aside
                aria-label="Output settings"
                className="flex flex-col gap-5 rounded-lg border-[1.5px] border-frame bg-card p-5 shadow-plate lg:sticky lg:top-16"
            >
                <h2 className="border-b border-border pb-3 font-heading text-lg font-bold">Output settings</h2>
                <ImageControls
                    controls={controls}
                    settings={settings}
                    onChange={changeSettings}
                    source={selected?.info ? { width: selected.info.width, height: selected.info.height } : undefined}
                />
                <div className="flex flex-col gap-2.5 border-t border-border pt-5">
                    <Button size="lg" onClick={run} disabled={running || runnable === 0}>
                        {running ? <Loader2 className="animate-spin" /> : <Play />}
                        {running ? "Processing…" : `Process ${runnable || ""} image${runnable === 1 ? "" : "s"}`}
                    </Button>
                    <Button size="lg" variant="outline" onClick={downloadAll} disabled={done.length === 0 || running || zipping}>
                        {done.length > 1 ? <Archive /> : <Download />}
                        {done.length > 1
                            ? `Download ZIP (${done.length})`
                            : `Download${done[0] ? ` ${FORMAT_INFO[done[0].result!.format].label}` : ""}`}
                    </Button>
                    {items.length > 0 && (
                        <Button variant="ghost" size="sm" onClick={() => setItems([])} disabled={running}>
                            <Trash2 /> Clear files
                        </Button>
                    )}
                </div>
            </aside>
        </div>
    );
}

function message(e: unknown) {
    return e instanceof Error ? e.message : "Something went wrong.";
}

function FileRow({ item, name, selected, onSelect, onRemove }: { item: Item; name?: string; selected: boolean; onSelect: () => void; onRemove: () => void }) {
    const r = item.result;
    return (
        <li className={cn("flex items-center gap-3 px-4 py-3 text-xs", selected && "bg-surface-alt shadow-[inset_3px_0_0_var(--primary)]")}>
            <button
                type="button"
                onClick={onSelect}
                aria-current={selected || undefined}
                className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left focus-visible:underline focus-visible:outline-none"
            >
                <span className="w-full truncate text-sm font-semibold">{item.file.name}</span>
                <span className="font-mono text-muted-foreground">
                    {item.info ? `${kindLabel(item.info.kind)} · ${item.info.width}×${item.info.height} · ${formatBytes(item.file.size)}` : formatBytes(item.file.size)}
                    {r && ` → ${FORMAT_INFO[r.format].label} · ${r.width}×${r.height} · ${formatBytes(r.blob.size)} `}
                    {r && <span className={cn("font-semibold", r.blob.size <= item.file.size ? "text-success" : "text-accent-text")}>({delta(item.file.size, r.blob.size)})</span>}
                </span>
                {item.error && <span className="text-destructive" role="alert">{item.error}</span>}
            </button>
            <StatusIcon status={item.status} />
            {r && name && (
                <Button variant="outline" size="icon-sm" aria-label={`Download ${name}`} onClick={() => downloadBlob(r.blob, name)}>
                    <Download />
                </Button>
            )}
            <Button variant="outline" size="icon-sm" aria-label={`Remove ${item.file.name}`} onClick={onRemove}>
                <X />
            </Button>
        </li>
    );
}

function delta(before: number, after: number) {
    const pct = Math.round(((after - before) / before) * 100);
    return `${pct > 0 ? "+" : ""}${pct}%`;
}

function StatusIcon({ status }: { status: Item["status"] }) {
    if (status === "processing") return <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Processing" />;
    if (status === "done") return <CheckCircle2 className="size-4 text-success" aria-label="Done" />;
    if (status === "error") return <AlertCircle className="size-4 text-destructive" aria-label="Failed" />;
    return null;
}

type ViewMode = "side" | "split" | "output";

const VIEW_MODES: { value: ViewMode; label: string }[] = [
    { value: "side", label: "Side by side" },
    { value: "split", label: "Split wipe" },
    { value: "output", label: "Output only" },
];

/** Dark preview stage: view tabs, before/after frames and the byte telemetry for the selected file. */
function Stage({ item, settings, controls }: { item: Item; settings: ImageSettings; controls: readonly Control[] }) {
    const [mode, setMode] = useState<ViewMode>("side");
    const before = useObjectUrl(item.info?.preview);
    const after = useObjectUrl(item.result?.blob);
    const r = item.result;

    if (!item.info) {
        return (
            <div className="rounded-lg border-[1.5px] border-frame bg-chassis p-6 text-center text-xs text-on-chassis-muted shadow-plate">
                {item.status === "error" ? "This file can’t be previewed. See the error in the file list." : "Reading image…"}
            </div>
        );
    }

    const { width, height, kind } = item.info;
    const showCrop = controls.includes("crop") && Boolean(settings.crop);
    const crop = clampCrop(settings.crop, width, height);
    const planned = outputSize(settings, width, height);
    const format = resolveFormat(settings.format, kind);
    // A wipe only makes sense when both images frame the same picture.
    const canSplit = Boolean(r && after) && !showCrop && Math.abs(r!.width / r!.height - width / height) < 0.01;
    const available = (m: ViewMode) => m === "side" || (m === "split" ? canSplit : Boolean(after));
    const view = available(mode) ? mode : "side";
    const lossy = format !== "png" && (controls.includes("quality") || controls.includes("format"));
    const saved = r ? item.file.size - r.blob.size : 0;

    const original = (
        <div className="relative max-h-full max-w-full" style={{ aspectRatio: `${width} / ${height}`, ...(width / height >= 3 / 2 ? { width: "100%" } : { height: "100%" }) }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {before && <img src={before} alt="Original" className="size-full object-contain" />}
            {showCrop && (
                <div
                    aria-hidden
                    className="absolute border-2 border-primary shadow-[0_0_0_9999px_rgb(0_0_0/0.45)]"
                    style={{
                        left: `${(crop.x / width) * 100}%`,
                        top: `${(crop.y / height) * 100}%`,
                        width: `${(crop.width / width) * 100}%`,
                        height: `${(crop.height / height) * 100}%`,
                    }}
                />
            )}
        </div>
    );
    const output = after ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={after} alt="Result" className="max-h-full max-w-full object-contain" />
    ) : (
        <span className="px-4 text-center font-mono text-xs text-on-chassis-muted">
            Will export {FORMAT_INFO[format].label} at {planned.width}×{planned.height}
        </span>
    );
    const outputCaption = r ? (
        <span className="text-success">
            {formatBytes(r.blob.size)} ({delta(item.file.size, r.blob.size)})
        </span>
    ) : (
        "not processed yet"
    );

    return (
        <section aria-label="Preview" className="overflow-hidden rounded-lg border-[1.5px] border-frame bg-chassis text-on-chassis shadow-plate">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-chassis-border bg-chassis-2 px-4 py-3">
                <div role="group" aria-label="Preview mode" className="inline-flex gap-1 rounded-md border border-chassis-border bg-chassis p-1">
                    {VIEW_MODES.map((m) => (
                        <button
                            key={m.value}
                            type="button"
                            aria-pressed={view === m.value}
                            disabled={!available(m.value)}
                            onClick={() => setMode(m.value)}
                            className={cn(
                                "rounded-sm px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap text-on-chassis-muted outline-none hover:text-on-chassis focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-on-chassis-muted",
                                view === m.value && "bg-primary text-primary-foreground hover:text-primary-foreground",
                            )}
                        >
                            {m.label}
                        </button>
                    ))}
                </div>
                <p className="min-w-0 truncate font-mono text-xs text-on-chassis-muted">
                    {item.file.name} · {width} × {height}
                </p>
            </div>

            {/* Dark tokens inside the stage keep success and accent colors readable in light mode. */}
            <div className="dark p-4">
                {view === "side" && (
                    <div className="grid gap-4 sm:grid-cols-2">
                        <Frame label="Original" caption={`${kindLabel(kind)} · ${width} × ${height} · ${formatBytes(item.file.size)}`}>
                            {original}
                        </Frame>
                        <Frame label={`Output (${FORMAT_INFO[format].label})`} caption={outputCaption}>
                            {output}
                        </Frame>
                    </div>
                )}
                {view === "output" && (
                    <Frame label={`Output (${FORMAT_INFO[format].label})`} caption={outputCaption} tall>
                        {output}
                    </Frame>
                )}
                {view === "split" && before && after && r && <SplitWipe before={before} after={after} width={width} height={height} />}
                {showCrop && (
                    <p className="mt-3 font-mono text-xs text-on-chassis-muted">
                        Crop {crop.width}×{crop.height} at {crop.x},{crop.y}
                    </p>
                )}
            </div>

            <dl className="grid border-t border-chassis-border bg-chassis-2 sm:grid-cols-3">
                <Telemetry label="Original file" value={`${kindLabel(kind)} · ${formatBytes(item.file.size)}`} />
                <Telemetry
                    label={`Output ${FORMAT_INFO[format].label}${lossy ? ` (Q ${settings.quality})` : ""}`}
                    value={r ? `${FORMAT_INFO[r.format].label} · ${formatBytes(r.blob.size)}` : "—"}
                />
                <Telemetry
                    label={saved >= 0 ? "Saved bytes" : "Added bytes"}
                    value={r ? `${delta(item.file.size, r.blob.size)} (${formatBytes(Math.abs(saved))} ${saved >= 0 ? "smaller" : "larger"})` : "—"}
                    tone={r ? (saved >= 0 ? "text-success" : "text-accent-text") : undefined}
                />
            </dl>
        </section>
    );
}

function Frame({ label, caption, tall, children }: { label: string; caption: React.ReactNode; tall?: boolean; children: React.ReactNode }) {
    return (
        <figure className="flex min-w-0 flex-col gap-2">
            <div className={cn("relative flex items-center justify-center overflow-hidden rounded-md border border-chassis-border", tall ? "aspect-[3/2] max-h-[32rem]" : "aspect-[3/2]", checkerboardDark)}>
                {children}
            </div>
            <figcaption className="flex flex-wrap items-baseline justify-between gap-x-3 font-mono text-xs text-on-chassis-muted">
                <strong className="font-sans text-sm text-on-chassis">{label}</strong>
                {caption}
            </figcaption>
        </figure>
    );
}

function SplitWipe({ before, after, width, height }: { before: string; after: string; width: number; height: number }) {
    const [split, setSplit] = useState(50);
    return (
        <div
            className={cn("relative mx-auto max-h-[32rem] max-w-full overflow-hidden rounded-md border border-chassis-border select-none", checkerboardDark)}
            style={{ aspectRatio: `${width} / ${height}` }}
        >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={before} alt="Original" className="absolute inset-0 size-full object-contain" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={after} alt="Result" className="absolute inset-0 size-full object-contain" style={{ clipPath: `inset(0 0 0 ${split}%)` }} />
            <div aria-hidden className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-primary" style={{ left: `${split}%` }} />
            <span className="pointer-events-none absolute bottom-3 left-3 rounded-sm border border-chassis-border bg-chassis/90 px-2 py-1 font-mono text-xs">Original</span>
            <span className="pointer-events-none absolute right-3 bottom-3 rounded-sm border border-chassis-border bg-chassis/90 px-2 py-1 font-mono text-xs text-success">Output</span>
            <input
                type="range"
                min={0}
                max={100}
                value={split}
                onChange={(e) => setSplit(Number(e.target.value))}
                aria-label="Wipe position: original on the left, output on the right"
                className="peer absolute inset-0 size-full cursor-ew-resize opacity-0"
            />
            <div
                aria-hidden
                className="pointer-events-none absolute top-1/2 grid size-8 -translate-1/2 place-items-center rounded-full border-2 border-chassis bg-primary font-mono text-xs font-bold text-primary-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-on-chassis"
                style={{ left: `${split}%` }}
            >
                ↔
            </div>
        </div>
    );
}

function Telemetry({ label, value, tone }: { label: string; value: string; tone?: string }) {
    return (
        <div className="dark border-chassis-border px-4 py-3 not-last:border-b sm:not-last:border-r sm:not-last:border-b-0">
            <dt className="text-xs text-on-chassis-muted">{label}</dt>
            <dd className={cn("mt-0.5 font-mono text-[0.9375rem] font-semibold tabular-nums text-on-chassis", tone)}>{value}</dd>
        </div>
    );
}
