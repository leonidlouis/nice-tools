"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, RotateCw, Search, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { normalizeRotation, viewSize, type Rotation } from "@/lib/pdf/editor-pages";
import { PageImage } from "./page-image";
import type { PdfSource } from "./sources";
import { stage } from "@/components/workbench";

type TextItem = { str: string; box: [number, number, number, number] };
type PageText = { text: string; items: TextItem[] };

/** Text of every page with each item's box in the page's own view, in points. */
async function readText(source: PdfSource, index: number): Promise<PageText> {
    const page = await source.doc.getPage(index + 1);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items: TextItem[] = [];
    for (const raw of content.items) {
        if (!("str" in raw) || !raw.str) continue;
        const [, , , , e, f] = raw.transform;
        const h = Math.hypot(raw.transform[2], raw.transform[3]) || 10;
        const [x1, y1] = viewport.convertToViewportPoint(e, f - h * 0.2);
        const [x2, y2] = viewport.convertToViewportPoint(e + raw.width, f + h * 0.9);
        items.push({ str: raw.str, box: [Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)] });
    }
    return { text: items.map((i) => i.str).join(" "), items };
}

/** Thumbnails, page view and full-text search for one PDF. Nothing is written. */
export function PdfViewer({ source }: { source: PdfSource }) {
    const [current, setCurrent] = useState(0);
    const [zoom, setZoom] = useState(1);
    const [rotation, setRotation] = useState<Rotation>(0);
    const [query, setQuery] = useState("");
    const [texts, setTexts] = useState<(PageText | null)[]>([]);
    const [reading, setReading] = useState(false);
    const wrap = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(640);
    const count = source.pages.length;

    useEffect(() => {
        const el = wrap.current;
        if (!el) return;
        const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    // Text is read once, on the first search. The parent remounts this view for a new file.
    const started = useRef(false);
    const search = (value: string) => {
        setQuery(value);
        if (!value.trim() || started.current) return;
        started.current = true;
        setReading(true);
        (async () => {
            const out: (PageText | null)[] = [];
            for (let i = 0; i < count; i++) out.push(await readText(source, i).catch(() => null));
            setTexts(out);
            setReading(false);
        })();
    };

    const q = query.trim().toLowerCase();
    const results = useMemo(() => {
        if (!q || !texts.length) return [];
        const hits: { page: number; snippet: string }[] = [];
        texts.forEach((t, page) => {
            if (!t) return;
            const lower = t.text.toLowerCase();
            let at = lower.indexOf(q);
            let n = 0;
            while (at >= 0 && n < 20) {
                hits.push({ page, snippet: t.text.slice(Math.max(0, at - 30), at + q.length + 30) });
                at = lower.indexOf(q, at + q.length);
                n++;
            }
        });
        return hits;
    }, [q, texts]);
    const noText = texts.length > 0 && texts.every((t) => !t || !t.text.trim());

    const own = source.pages[current];
    const T = normalizeRotation(own.rotate + rotation);
    const view = viewSize(own.box, T);
    const base = viewSize(own.box, own.rotate);
    const pageWidth = Math.max(200, Math.min(width - 24, 1000) * zoom);
    const marks = q && texts[current] ? texts[current]!.items.filter((i) => i.str.toLowerCase().includes(q)) : [];

    const go = (n: number) => setCurrent(Math.max(0, Math.min(count - 1, n)));

    return (
        <div className="grid gap-4 md:grid-cols-[11rem_minmax(0,1fr)]">
            <nav aria-label="Page thumbnails" className="order-2 flex max-h-[75vh] gap-2 overflow-auto md:order-1 md:flex-col">
                {source.pages.map((p, i) => {
                    const s = viewSize(p.box, p.rotate);
                    const k = 120 / Math.max(s.width, s.height);
                    return (
                        <button
                            key={i}
                            type="button"
                            aria-current={i === current ? "page" : undefined}
                            onClick={() => setCurrent(i)}
                            className={cn("flex shrink-0 flex-col items-center gap-1 rounded-md border-[1.5px] p-1.5 text-xs", i === current ? "border-primary" : "border-transparent hover:bg-muted")}
                        >
                            <PageImage source={source} index={i} rotation={0} width={s.width * k} renderSize={160} />
                            {i + 1}
                        </button>
                    );
                })}
            </nav>
            <section className="order-1 flex min-w-0 flex-col gap-3 md:order-2" aria-label="Page view">
                <div className="flex flex-wrap items-center gap-2">
                    <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={current === 0} onClick={() => go(current - 1)}>
                        <ChevronLeft />
                    </Button>
                    <span className="text-xs tabular-nums">
                        Page{" "}
                        <Input
                            aria-label="Page number"
                            className="inline-flex h-7 w-14 text-center"
                            type="number"
                            min={1}
                            max={count}
                            value={current + 1}
                            onChange={(e) => go(Number(e.target.value) - 1)}
                        />{" "}
                        of {count}
                    </span>
                    <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={current === count - 1} onClick={() => go(current + 1)}>
                        <ChevronRight />
                    </Button>
                    <Button variant="outline" size="icon-sm" aria-label="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}>
                        <ZoomOut />
                    </Button>
                    <span className="w-10 text-center text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
                    <Button variant="outline" size="icon-sm" aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom((z) => Math.min(3, z + 0.25))}>
                        <ZoomIn />
                    </Button>
                    <Button variant="outline" size="icon-sm" aria-label="Rotate view" onClick={() => setRotation((r) => normalizeRotation(r + 90))}>
                        <RotateCw />
                    </Button>
                    <span className="text-xs text-muted-foreground">
                        {Math.round(base.width)} × {Math.round(base.height)} pt
                    </span>
                    <div className="relative ml-auto w-full sm:w-64">
                        <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input aria-label="Search text" placeholder="Search text" className="pl-7" value={query} onChange={(e) => search(e.target.value)} />
                    </div>
                </div>
                {q && (
                    <div className="max-h-40 overflow-auto rounded-md border bg-card text-xs" aria-live="polite">
                        {reading ? (
                            <p className="p-2 text-muted-foreground">Reading text…</p>
                        ) : noText ? (
                            <p className="p-2 text-muted-foreground">This PDF has no text layer. It is probably a scan.</p>
                        ) : results.length === 0 ? (
                            <p className="p-2 text-muted-foreground">No matches.</p>
                        ) : (
                            <ul>
                                <li className="px-2 py-1 text-muted-foreground">{results.length} match{results.length === 1 ? "" : "es"}</li>
                                {results.map((r, i) => (
                                    <li key={i}>
                                        <button type="button" className="w-full px-2 py-1 text-left hover:bg-muted" onClick={() => setCurrent(r.page)}>
                                            <span className="font-medium">p. {r.page + 1}</span> <span className="text-muted-foreground">…{r.snippet}…</span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                )}
                <div ref={wrap} className={cn(stage, "overflow-auto p-3")}>
                    <PageImage source={source} index={current} rotation={rotation} width={pageWidth} renderSize={Math.min(2400, Math.max(1000, pageWidth))} lazy={false}>
                        {marks.length > 0 && (
                            <svg viewBox={`0 0 ${view.width} ${view.height}`} className="pointer-events-none absolute inset-0 size-full" aria-hidden>
                                <g transform={viewTransform(rotation, base)}>
                                    {marks.map((m, i) => (
                                        <rect key={i} x={m.box[0]} y={m.box[1]} width={m.box[2]} height={m.box[3]} fill="#facc15" opacity={0.45} />
                                    ))}
                                </g>
                            </svg>
                        )}
                    </PageImage>
                </div>
            </section>
        </div>
    );
}

/** SVG transform that turns the page's own view by an extra clockwise rotation. */
function viewTransform(rotation: Rotation, base: { width: number; height: number }) {
    switch (rotation) {
        case 0: return "";
        case 90: return `translate(${base.height} 0) rotate(90)`;
        case 180: return `translate(${base.width} ${base.height}) rotate(180)`;
        case 270: return `translate(0 ${base.width}) rotate(270)`;
    }
}
