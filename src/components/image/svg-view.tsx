"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Download, Loader2, ShieldCheck, Wand2 } from "lucide-react";
import { formatBytes, sanitizeSvg, svgBlob, type SvgReport } from "@/lib/image-engine";
import { optimizeSvg, defaultSettings } from "@/lib/svg-optimizer";
import { downloadBlob } from "@/lib/download";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { checkerboard, ImageDrop, Stat, useObjectUrl } from "./shared";

const bytes = (s: string) => new TextEncoder().encode(s).length;

/** Sanitized SVG preview + inspector, with optional SVGO optimization. Markup is never injected into the page. */
export function SvgView({ slug, optimize }: { slug: string; optimize: boolean }) {
    const [name, setName] = useState("image.svg");
    const [source, setSource] = useState("");
    const [report, setReport] = useState<SvgReport | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [optimized, setOptimized] = useState<{ svg: string; report: SvgReport } | null>(null);
    const [busy, setBusy] = useState(false);

    const inspect = (markup: string) => {
        setSource(markup);
        setOptimized(null);
        if (!markup.trim()) {
            setReport(null);
            setError(null);
            return;
        }
        try {
            setReport(sanitizeSvg(markup));
            setError(null);
        } catch (e) {
            setReport(null);
            setError(e instanceof Error ? e.message : "Could not read this SVG.");
        }
    };

    const runOptimize = async () => {
        if (!report) return;
        setBusy(true);
        try {
            const res = await optimizeSvg(report.svg, defaultSettings);
            if (res.status !== "success" || !res.optimizedSvgString) throw new Error(res.error || "SVG optimization failed.");
            setOptimized({ svg: res.optimizedSvgString, report: sanitizeSvg(res.optimizedSvgString) });
        } catch (e) {
            setError(e instanceof Error ? e.message : "SVG optimization failed.");
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="grid gap-6 lg:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-3">
                <ImageDrop
                    id={`${slug}-input`}
                    multiple={false}
                    accept=".svg,image/svg+xml"
                    label="Drop an SVG"
                    hint="Scripts, event handlers and external references are removed before preview"
                    onFiles={async (f) => {
                        if (!f[0]) return;
                        setName(f[0].name);
                        inspect(await f[0].text());
                    }}
                    compact
                />
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${slug}-markup`}>Or paste SVG markup</Label>
                    <Textarea
                        id={`${slug}-markup`}
                        value={source}
                        onChange={(e) => inspect(e.target.value)}
                        spellCheck={false}
                        placeholder='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">…</svg>'
                        className="min-h-40 font-mono text-xs"
                    />
                </div>
                {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
                {report && <Inspection report={report} size={bytes(source)} />}
            </div>

            <div className="flex min-w-0 flex-col gap-3">
                {report ? (
                    <>
                        <SafePreview report={optimized?.report ?? report} label={optimized ? "Optimized preview" : "Sanitized preview"} />
                        <div className="flex flex-wrap gap-2">
                            {optimize && (
                                <Button onClick={runOptimize} disabled={busy}>
                                    {busy ? <Loader2 className="animate-spin" /> : <Wand2 />} Optimize with SVGO
                                </Button>
                            )}
                            <Button
                                variant="outline"
                                onClick={() => downloadBlob(new Blob([optimized?.svg ?? report.svg], { type: "image/svg+xml" }), name.replace(/\.svg$/i, "") + (optimized ? ".min.svg" : ".safe.svg"))}
                            >
                                <Download /> Download {optimized ? "optimized" : "sanitized"} SVG
                            </Button>
                            <Button variant="ghost" asChild>
                                <Link href="/tools/svg-to-png">Export PNG…</Link>
                            </Button>
                        </div>
                        {optimized && (
                            <dl className="flex flex-wrap gap-x-6 gap-y-1 border p-3" aria-live="polite">
                                <Stat label="Before" value={formatBytes(bytes(source))} />
                                <Stat label="After" value={formatBytes(bytes(optimized.svg))} />
                                <Stat label="Saved" value={`${Math.round((1 - bytes(optimized.svg) / bytes(source)) * 100)}%`} />
                                <Stat label="viewBox" value={optimized.report.viewBox ?? "none"} />
                            </dl>
                        )}
                    </>
                ) : (
                    <div className="flex min-h-64 items-center justify-center border border-dashed text-xs text-muted-foreground">Preview appears here</div>
                )}
            </div>
        </div>
    );
}

function SafePreview({ report, label }: { report: SvgReport; label: string }) {
    // Rendered through <img>, which never runs scripts or fetches external resources.
    const blob = useMemo(() => svgBlob(report), [report]);
    const url = useObjectUrl(blob);
    return (
        <figure className="flex flex-col gap-1">
            <div className={`flex aspect-[4/3] items-center justify-center border p-4 ${checkerboard}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {url && <img src={url} alt={label} className="max-h-full max-w-full object-contain" />}
            </div>
            <figcaption className="text-xs text-muted-foreground">{label} · {report.width}×{report.height}px</figcaption>
        </figure>
    );
}

function Inspection({ report, size }: { report: SvgReport; size: number }) {
    return (
        <section aria-label="SVG inspection" className="flex flex-col gap-3 border p-3">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
                <Stat label="File size" value={formatBytes(size)} />
                <Stat label="viewBox" value={report.viewBox ?? "none"} />
                <Stat label="Rendered size" value={`${report.width} × ${report.height}`} />
                <Stat label="width attr" value={report.widthAttr ?? "—"} />
                <Stat label="height attr" value={report.heightAttr ?? "—"} />
                <Stat label="Elements with id" value={report.idCount} />
            </dl>
            <div>
                <h3 className="mb-1 text-xs font-medium">Elements</h3>
                <p className="font-mono text-xs text-muted-foreground">
                    {report.elementCounts.map(([tag, n]) => `${tag} ${n}`).join(" · ")}
                </p>
            </div>
            <div className="flex items-start gap-2 text-xs">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
                {report.removed.length === 0 ? (
                    <span>No scripts, event handlers or external references found.</span>
                ) : (
                    <span>
                        Removed for safety: {[...new Set(report.removed)].map((r) => `${r} (${report.removed.filter((x) => x === r).length})`).join(", ")}
                    </span>
                )}
            </div>
        </section>
    );
}
