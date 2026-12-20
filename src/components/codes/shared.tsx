"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Download, Loader2, XCircle } from "lucide-react";
import { useObjectUrl } from "@/components/image/shared";
import { Button } from "@/components/ui/button";
import { downloadBlob } from "@/lib/download";
import { stage } from "@/components/workbench";

export type Images = { png: Blob; svg: Blob };
type Settled<T> = { input: string; value?: T; error?: string };

/**
 * Debounced async generation for the latest valid input. Results are tagged with
 * their input so a slow, outdated render never shows next to newer fields.
 */
export function useGenerated<T>(input: string | null, make: (input: string) => Promise<T>) {
    const [settled, setSettled] = useState<Settled<T> | null>(null);
    useEffect(() => {
        if (input === null) return;
        let live = true;
        const timer = setTimeout(() => {
            make(input).then(
                (value) => { if (live) setSettled({ input, value }); },
                (cause) => { if (live) setSettled({ input, error: cause instanceof Error ? cause.message : "The code could not be created." }); },
            );
        }, 150);
        return () => { live = false; clearTimeout(timer); };
    }, [input, make]);
    const current = settled && settled.input === input ? settled : null;
    const busy = input !== null && !current;
    // While the next render is pending, keep showing the last one to avoid flicker.
    return { value: current?.value, shown: current ? current.value : busy ? settled?.value : undefined, error: current?.error ?? "", busy };
}

export function CodePreview({ images, shown, alt, filename, busy, children }: {
    images: Images | undefined;
    shown: Images | undefined;
    alt: string;
    filename: string;
    busy: boolean;
    children?: React.ReactNode;
}) {
    const url = useObjectUrl(shown?.png);
    return (
        <div className="flex min-w-0 flex-col gap-3">
            <div className={`flex min-h-64 items-center justify-center p-4 sm:p-6 ${stage}`} aria-busy={busy}>
                {/* eslint-disable-next-line @next/next/no-img-element -- local object URL */}
                {url ? <img src={url} alt={alt} className={`max-h-80 max-w-full rounded-sm bg-white [image-rendering:pixelated] ${images ? "" : "opacity-40"}`} /> : busy
                    ? <Loader2 className="size-6 animate-spin text-on-chassis-muted" aria-label="Rendering" />
                    : <p className="text-xs text-on-chassis-muted">Fill in the fields to see a preview.</p>}
            </div>
            {children}
            <div className="flex flex-wrap gap-2">
                <Button disabled={!images} onClick={() => images && downloadBlob(images.png, `${filename}.png`)}><Download /> PNG</Button>
                <Button variant="outline" disabled={!images} onClick={() => images && downloadBlob(images.svg, `${filename}.svg`)}><Download /> SVG</Button>
            </div>
        </div>
    );
}

export function Check({ ok, children }: { ok: boolean; children: React.ReactNode }) {
    return (
        <p role="status" className={`flex items-start gap-2 rounded-md border p-2 text-xs ${ok ? "bg-card" : "border-destructive/40 bg-destructive/5 text-destructive"}`}>
            {ok ? <CheckCircle2 className="size-4 shrink-0 text-success" /> : <XCircle className="size-4 shrink-0" />}
            <span>{children}</span>
        </p>
    );
}
