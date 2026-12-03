"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { decodeImage, formatBytes, kindLabel, svgBlob, type SourceKind } from "@/lib/image-engine";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { checkerboard, ImageDrop, Stat, useObjectUrl } from "./shared";

type Entry = {
    id: number;
    name: string;
    size: number;
    info?: { kind: SourceKind; width: number; height: number; preview: Blob };
    error?: string;
};

let nextId = 1;

function ratio(w: number, h: number) {
    const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
    const g = gcd(w, h);
    return `${w / g}:${h / g}`;
}

/** Image viewer and dimension reader: local decode, actual pixel size, zoom. */
export function InspectView({ slug }: { slug: string }) {
    const [entries, setEntries] = useState<Entry[]>([]);
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [zoom, setZoom] = useState("fit");

    const add = async (files: File[]) => {
        for (const file of files) {
            const id = nextId++;
            setEntries((list) => [...list, { id, name: file.name, size: file.size }]);
            setSelectedId((cur) => cur ?? id);
            try {
                const img = await decodeImage(file);
                img.close();
                const info = { kind: img.kind, width: img.width, height: img.height, preview: img.svg ? svgBlob(img.svg) : file };
                setEntries((list) => list.map((e) => (e.id === id ? { ...e, info } : e)));
            } catch (e) {
                const error = e instanceof Error ? e.message : "Could not open this file.";
                setEntries((list) => list.map((x) => (x.id === id ? { ...x, error } : x)));
            }
        }
    };

    const selected = entries.find((e) => e.id === selectedId) ?? entries[0];

    return (
        <div className="flex flex-col gap-4">
            <ImageDrop id={`${slug}-input`} onFiles={add} compact={entries.length > 0} />

            {selected?.info && (
                <section aria-label="Viewer" className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <dl className="flex flex-wrap gap-x-6 gap-y-1">
                            <Stat label="Pixels" value={`${selected.info.width} × ${selected.info.height}`} />
                            <Stat label="Aspect" value={ratio(selected.info.width, selected.info.height)} />
                            <Stat label="Megapixels" value={((selected.info.width * selected.info.height) / 1e6).toFixed(2)} />
                            <Stat label="Format" value={kindLabel(selected.info.kind)} />
                            <Stat label="File size" value={formatBytes(selected.size)} />
                        </dl>
                        <ToggleGroup type="single" variant="outline" size="sm" value={zoom} onValueChange={(v) => v && setZoom(v)} aria-label="Zoom">
                            <ToggleGroupItem value="fit">Fit</ToggleGroupItem>
                            <ToggleGroupItem value="1">100%</ToggleGroupItem>
                            <ToggleGroupItem value="2">200%</ToggleGroupItem>
                        </ToggleGroup>
                    </div>
                    <Viewer blob={selected.info.preview} width={selected.info.width} zoom={zoom} />
                </section>
            )}

            {entries.length > 0 && (
                <div className="overflow-x-auto border">
                    <table className="w-full text-left text-xs">
                        <thead className="bg-muted/50 text-muted-foreground">
                            <tr>
                                <th className="px-3 py-2 font-medium">File</th>
                                <th className="px-3 py-2 font-medium">Format</th>
                                <th className="px-3 py-2 font-medium">Width × height</th>
                                <th className="px-3 py-2 font-medium">Aspect</th>
                                <th className="px-3 py-2 font-medium">Size</th>
                                <th className="px-3 py-2"><span className="sr-only">Remove</span></th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {entries.map((e) => (
                                <tr key={e.id} className={cn(e.id === selected?.id && "bg-muted/60")}>
                                    <td className="max-w-48 truncate px-3 py-2">
                                        <button type="button" className="truncate hover:underline focus-visible:underline focus-visible:outline-none" onClick={() => setSelectedId(e.id)}>
                                            {e.name}
                                        </button>
                                    </td>
                                    {e.error ? (
                                        <td colSpan={4} className="px-3 py-2 text-destructive" role="alert">{e.error}</td>
                                    ) : e.info ? (
                                        <>
                                            <td className="px-3 py-2">{kindLabel(e.info.kind)}</td>
                                            <td className="px-3 py-2 font-mono">{e.info.width} × {e.info.height}</td>
                                            <td className="px-3 py-2 font-mono">{ratio(e.info.width, e.info.height)}</td>
                                            <td className="px-3 py-2 font-mono">{formatBytes(e.size)}</td>
                                        </>
                                    ) : (
                                        <td colSpan={4} className="px-3 py-2 text-muted-foreground">Reading…</td>
                                    )}
                                    <td className="px-1 py-1 text-right">
                                        <Button variant="ghost" size="icon-xs" aria-label={`Remove ${e.name}`} onClick={() => setEntries((l) => l.filter((x) => x.id !== e.id))}>
                                            <X />
                                        </Button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}

export function Viewer({ blob, width, zoom, className, onScroll, scrollRef }: {
    blob: Blob;
    width: number;
    zoom: string;
    className?: string;
    onScroll?: React.UIEventHandler<HTMLDivElement>;
    scrollRef?: React.Ref<HTMLDivElement>;
}) {
    const url = useObjectUrl(blob);
    return (
        <div
            ref={scrollRef}
            onScroll={onScroll}
            tabIndex={0}
            aria-label="Image preview, scrollable"
            className={cn("max-h-[70vh] overflow-auto border focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none", checkerboard, className)}
        >
            {url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    src={url}
                    alt="Preview"
                    style={zoom === "fit" ? undefined : { width: width * Number(zoom), maxWidth: "none" }}
                    className={cn(zoom === "fit" && "mx-auto max-h-[70vh] max-w-full object-contain", "[image-rendering:auto]")}
                />
            )}
        </div>
    );
}
