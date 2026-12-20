"use client";

import { useEffect, useRef, useState } from "react";
import { compareCanvases, decodeImage, formatBytes, kindLabel, rasterize, svgBlob, type SourceKind } from "@/lib/image-engine";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ImageDrop, Stat } from "./shared";
import { Viewer } from "./inspect-view";

type Side = { name: string; size: number; kind: SourceKind; width: number; height: number; preview: Blob; file: File } | { error: string } | null;

/** Two images side by side at the same zoom with synchronized scrolling and a pixel diff when sizes match. */
export function CompareView({ slug }: { slug: string }) {
    const [a, setA] = useState<Side>(null);
    const [b, setB] = useState<Side>(null);
    const [zoom, setZoom] = useState("fit");
    const [diff, setDiff] = useState<{ changedShare: number; meanDifference: number } | null>(null);
    const left = useRef<HTMLDivElement>(null);
    const right = useRef<HTMLDivElement>(null);
    const syncing = useRef(false);

    const load = async (file: File, set: (s: Side) => void) => {
        try {
            const img = await decodeImage(file);
            img.close();
            set({ name: file.name, size: file.size, kind: img.kind, width: img.width, height: img.height, preview: img.svg ? svgBlob(img.svg) : file, file });
        } catch (e) {
            set({ error: e instanceof Error ? e.message : "Could not open this file." });
        }
    };

    useEffect(() => {
        setDiff(null);
        if (!a || !b || "error" in a || "error" in b || a.width !== b.width || a.height !== b.height) return;
        let cancelled = false;
        (async () => {
            const [ia, ib] = await Promise.all([decodeImage(a.file), decodeImage(b.file)]);
            try {
                const result = compareCanvases(rasterize(ia), rasterize(ib));
                if (!cancelled) setDiff(result);
            } finally {
                ia.close();
                ib.close();
            }
        })().catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [a, b]);

    const sync = (from: HTMLDivElement | null, to: HTMLDivElement | null) => {
        if (!from || !to || syncing.current) return;
        syncing.current = true;
        to.scrollTop = from.scrollTop;
        to.scrollLeft = from.scrollLeft;
        requestAnimationFrame(() => (syncing.current = false));
    };

    const ok = (s: Side) => (s && !("error" in s) ? s : null);
    const sa = ok(a), sb = ok(b);

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">Both previews use the same zoom and scroll together.</p>
                <ToggleGroup type="single" variant="outline" size="sm" value={zoom} onValueChange={(v) => v && setZoom(v)} aria-label="Zoom">
                    <ToggleGroupItem value="fit">Fit</ToggleGroupItem>
                    <ToggleGroupItem value="0.5">50%</ToggleGroupItem>
                    <ToggleGroupItem value="1">100%</ToggleGroupItem>
                    <ToggleGroupItem value="2">200%</ToggleGroupItem>
                </ToggleGroup>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
                {([["A", a, setA, left, right], ["B", b, setB, right, left]] as const).map(([label, side, set, self, other]) => (
                    <section key={label} aria-label={`Image ${label}`} className="flex min-w-0 flex-col gap-2">
                        <ImageDrop id={`${slug}-${label}`} multiple={false} onFiles={(f) => f[0] && load(f[0], set)} label={`Image ${label}`} compact />
                        {side && "error" in side && (
                            <Alert variant="destructive" role="alert"><AlertDescription>{side.error}</AlertDescription></Alert>
                        )}
                        {side && !("error" in side) && (
                            <>
                                <dl className="flex flex-wrap gap-x-5 gap-y-1">
                                    <Stat label="File" value={<span className="block max-w-40 truncate">{side.name}</span>} />
                                    <Stat label="Pixels" value={`${side.width} × ${side.height}`} />
                                    <Stat label="Format" value={kindLabel(side.kind)} />
                                    <Stat label="Size" value={formatBytes(side.size)} />
                                </dl>
                                <Viewer blob={side.preview} width={side.width} zoom={zoom} scrollRef={self} onScroll={() => sync(self.current, other.current)} />
                            </>
                        )}
                    </section>
                ))}
            </div>
            {sa && sb && (
                <dl aria-live="polite" className="flex flex-wrap gap-x-8 gap-y-2 rounded-md border p-3">
                    <Stat label="Size difference" value={`${sb.size - sa.size >= 0 ? "+" : ""}${formatBytes(Math.abs(sb.size - sa.size))} (${Math.round(((sb.size - sa.size) / sa.size) * 100)}%)`} />
                    <Stat label="Dimensions" value={sa.width === sb.width && sa.height === sb.height ? "Identical" : `${sa.width}×${sa.height} vs ${sb.width}×${sb.height}`} />
                    {diff && <Stat label="Pixels changed" value={`${(diff.changedShare * 100).toFixed(2)}%`} />}
                    {diff && <Stat label="Mean difference" value={`${(diff.meanDifference * 100).toFixed(2)}%`} />}
                    {!diff && sa.width === sb.width && sa.height === sb.height && <Stat label="Pixels" value="Comparing…" />}
                </dl>
            )}
        </div>
    );
}
