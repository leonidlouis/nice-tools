"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, Trash2 } from "lucide-react";
import { decodeImage, extractPalette, rasterize, svgBlob, toHex, type Swatch } from "@/lib/image-engine";
import { downloadBlob } from "@/lib/download";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { panel } from "@/components/workbench";
import { checkerboard, ImageDrop, useObjectUrl } from "./shared";

type Loaded = { preview: Blob; full: HTMLCanvasElement; small: HTMLCanvasElement };

/** Color extractor (click to sample pixels) and representative image palette. */
export function PaletteView({ slug, sampling, initialCount }: { slug: string; sampling: boolean; initialCount: number }) {
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [count, setCount] = useState(initialCount);
    const [palette, setPalette] = useState<Swatch[]>([]);
    const [samples, setSamples] = useState<{ hex: string; x: number; y: number }[]>([]);
    const imgRef = useRef<HTMLImageElement>(null);
    const url = useObjectUrl(loaded?.preview);

    const load = async (file: File) => {
        setError(null);
        setSamples([]);
        try {
            const img = await decodeImage(file);
            try {
                setLoaded({ preview: img.svg ? svgBlob(img.svg) : file, full: rasterize(img, 4096), small: rasterize(img, 160) });
            } finally {
                img.close();
            }
        } catch (e) {
            setLoaded(null);
            setError(e instanceof Error ? e.message : "Could not open this file.");
        }
    };

    useEffect(() => {
        setPalette(loaded ? extractPalette(loaded.small, count) : []);
    }, [loaded, count]);

    const sample = (e: React.MouseEvent<HTMLImageElement>) => {
        if (!loaded || !imgRef.current) return;
        const rect = imgRef.current.getBoundingClientRect();
        const x = Math.floor(((e.clientX - rect.left) / rect.width) * loaded.full.width);
        const y = Math.floor(((e.clientY - rect.top) / rect.height) * loaded.full.height);
        const [r, g, b, a] = loaded.full.getContext("2d", { willReadFrequently: true })!.getImageData(x, y, 1, 1).data;
        const hex = a === 0 ? "transparent" : toHex([r, g, b]);
        setSamples((s) => [{ hex, x, y }, ...s].slice(0, 24));
    };

    const exportCss = () => {
        const css = `:root {\n${palette.map((s, i) => `  --palette-${i + 1}: ${s.hex};`).join("\n")}\n}\n`;
        downloadBlob(new Blob([css], { type: "text/css" }), "palette.css");
    };

    return (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="flex min-w-0 flex-col gap-3">
                <ImageDrop id={`${slug}-input`} multiple={false} onFiles={(f) => f[0] && load(f[0])} compact={!!loaded} />
                {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
                {url && (
                    <div className={`flex justify-center border ${checkerboard}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            ref={imgRef}
                            src={url}
                            alt="Image to sample"
                            onClick={sampling ? sample : undefined}
                            className={`max-h-[65vh] max-w-full object-contain ${sampling ? "cursor-crosshair" : ""}`}
                        />
                    </div>
                )}
                {sampling && loaded && <p className="text-xs text-muted-foreground">Click anywhere on the image to sample the exact pixel color.</p>}
            </div>

            <aside className={`flex flex-col gap-5 lg:sticky lg:top-16 lg:self-start ${panel}`}>
                {sampling && (
                    <section className="flex flex-col gap-2" aria-label="Sampled colors">
                        <div className="flex items-center justify-between">
                            <h2 className="text-xs font-medium">Sampled colors</h2>
                            {samples.length > 0 && (
                                <Button variant="ghost" size="xs" onClick={() => setSamples([])}><Trash2 /> Clear</Button>
                            )}
                        </div>
                        {samples.length === 0 ? (
                            <p className="text-xs text-muted-foreground">No samples yet.</p>
                        ) : (
                            <ul className="flex flex-col gap-1" aria-live="polite">
                                {samples.map((s, i) => (
                                    <SwatchRow key={`${s.x}-${s.y}-${i}`} hex={s.hex} detail={`at ${s.x}, ${s.y}`} />
                                ))}
                            </ul>
                        )}
                    </section>
                )}
                <section className="flex flex-col gap-2" aria-label="Palette">
                    <div className="flex items-center justify-between">
                        <Label id={`${slug}-count`}>Palette colors</Label>
                        <span className="font-mono text-xs">{count}</span>
                    </div>
                    <Slider aria-labelledby={`${slug}-count`} min={2} max={16} step={1} value={[count]} onValueChange={([c]) => setCount(c)} />
                    {palette.length > 0 ? (
                        <>
                            <div className="flex h-10 overflow-hidden border" aria-hidden>
                                {palette.map((s) => (
                                    <div key={s.hex} style={{ background: s.hex, flexGrow: s.share }} />
                                ))}
                            </div>
                            <ul className="flex flex-col gap-1">
                                {palette.map((s) => (
                                    <SwatchRow key={s.hex} hex={s.hex} detail={`${Math.round(s.share * 100)}%`} />
                                ))}
                            </ul>
                            <Button variant="outline" size="sm" onClick={exportCss}><Download /> Download CSS variables</Button>
                        </>
                    ) : (
                        <p className="text-xs text-muted-foreground">Open an image to build its palette.</p>
                    )}
                </section>
            </aside>
        </div>
    );
}

function SwatchRow({ hex, detail }: { hex: string; detail: string }) {
    const [copied, setCopied] = useState(false);
    return (
        <li className="flex items-center gap-2 text-xs">
            <span className={`size-5 shrink-0 border ${hex === "transparent" ? checkerboard : ""}`} style={hex === "transparent" ? undefined : { background: hex }} />
            <span className="font-mono">{hex}</span>
            <span className="text-muted-foreground">{detail}</span>
            <Button
                variant="ghost"
                size="icon-xs"
                className="ml-auto"
                aria-label={`Copy ${hex}`}
                onClick={async () => {
                    await navigator.clipboard.writeText(hex);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1200);
                }}
            >
                {copied ? <Check /> : <Copy />}
            </Button>
        </li>
    );
}
