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
import { checkerboard, ImageDrop, useObjectUrl } from "./shared";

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

    return (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="flex min-w-0 flex-col gap-4">
                <ImageDrop id={`${slug}-input`} onFiles={addFiles} multiple={multiple} accept={accept} hint={hint} compact={items.length > 0} />

                {selected && <Preview item={selected} settings={settings} showCrop={controls.includes("crop")} />}

                {items.length > 0 && (
                    <ul className="divide-y border" aria-label="Files">
                        {items.map((it) => (
                            <FileRow
                                key={it.id}
                                item={it}
                                name={names.get(it.id)}
                                selected={it.id === selected?.id}
                                onSelect={() => setSelectedId(it.id)}
                                onRemove={() => setItems((list) => list.filter((x) => x.id !== it.id))}
                            />
                        ))}
                    </ul>
                )}
            </div>

            <aside className="flex flex-col gap-5 border p-4 lg:sticky lg:top-16 lg:self-start">
                <ImageControls
                    controls={controls}
                    settings={settings}
                    onChange={changeSettings}
                    source={selected?.info ? { width: selected.info.width, height: selected.info.height } : undefined}
                />
                <div className="flex flex-col gap-2 border-t pt-4">
                    <Button onClick={run} disabled={running || runnable === 0}>
                        {running ? <Loader2 className="animate-spin" /> : <Play />}
                        {running ? "Processing…" : `Process ${runnable || ""} image${runnable === 1 ? "" : "s"}`}
                    </Button>
                    <Button variant="outline" onClick={downloadAll} disabled={done.length === 0 || running || zipping}>
                        {done.length > 1 ? <Archive /> : <Download />}
                        {done.length > 1 ? `Download ZIP (${done.length})` : "Download"}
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
        <li className={cn("flex items-center gap-3 px-3 py-2 text-xs", selected && "bg-muted/60")}>
            <button type="button" onClick={onSelect} className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left focus-visible:underline focus-visible:outline-none">
                <span className="w-full truncate font-medium">{item.file.name}</span>
                <span className="text-muted-foreground">
                    {item.info ? `${kindLabel(item.info.kind)} · ${item.info.width}×${item.info.height} · ${formatBytes(item.file.size)}` : formatBytes(item.file.size)}
                    {r && ` → ${FORMAT_INFO[r.format].label} · ${r.width}×${r.height} · ${formatBytes(r.blob.size)} (${delta(item.file.size, r.blob.size)})`}
                </span>
                {item.error && <span className="text-destructive" role="alert">{item.error}</span>}
            </button>
            <StatusIcon status={item.status} />
            {r && name && (
                <Button variant="ghost" size="icon-sm" aria-label={`Download ${name}`} onClick={() => downloadBlob(r.blob, name)}>
                    <Download />
                </Button>
            )}
            <Button variant="ghost" size="icon-sm" aria-label={`Remove ${item.file.name}`} onClick={onRemove}>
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
    if (status === "done") return <CheckCircle2 className="size-4 text-primary" aria-label="Done" />;
    if (status === "error") return <AlertCircle className="size-4 text-destructive" aria-label="Failed" />;
    return null;
}

function Preview({ item, settings, showCrop }: { item: Item; settings: ImageSettings; showCrop: boolean }) {
    const before = useObjectUrl(item.info?.preview);
    const after = useObjectUrl(item.result?.blob);
    if (!item.info) return null;
    const { width, height } = item.info;
    const crop = clampCrop(settings.crop, width, height);
    const planned = outputSize(settings, width, height);
    const format = resolveFormat(settings.format, item.info.kind);

    return (
        <div className="grid gap-3 sm:grid-cols-2">
            <figure className="flex min-w-0 flex-col gap-1">
                <div className={cn("relative flex aspect-[4/3] items-center justify-center overflow-hidden border", checkerboard)}>
                    {before && (
                        <div className="relative max-h-full max-w-full" style={{ aspectRatio: `${width} / ${height}`, ...(width / height >= 4 / 3 ? { width: "100%" } : { height: "100%" }) }}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={before} alt="Original" className="size-full object-contain" />
                            {showCrop && settings.crop && (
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
                    )}
                </div>
                <figcaption className="text-xs text-muted-foreground">
                    Original · {width}×{height}
                    {showCrop && settings.crop && ` · crop ${crop.width}×${crop.height} at ${crop.x},${crop.y}`}
                </figcaption>
            </figure>
            <figure className="flex min-w-0 flex-col gap-1">
                <div className={cn("flex aspect-[4/3] items-center justify-center overflow-hidden border", checkerboard)}>
                    {after ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={after} alt="Result" className="max-h-full max-w-full object-contain" />
                    ) : (
                        <span className="px-4 text-center text-xs text-muted-foreground">
                            Will export {FORMAT_INFO[format].label} at {planned.width}×{planned.height}
                        </span>
                    )}
                </div>
                <figcaption className="text-xs text-muted-foreground">
                    {item.result
                        ? `Result · ${item.result.width}×${item.result.height} · ${formatBytes(item.result.blob.size)}`
                        : "Result · not processed yet"}
                </figcaption>
            </figure>
        </div>
    );
}
