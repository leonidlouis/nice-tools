"use client";

import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ImageDrop, useObjectUrl } from "@/components/image/shared";
import {
    backgroundCss,
    backgroundStyle,
    colorToken,
    CSS_PATTERNS,
    cssPattern,
    meshBackground,
    num,
    paletteTokens,
    randomMesh,
    type CssPatternSettings,
    type MeshPoint,
} from "@/lib/design-wave-4";
import {
    confusablePairs,
    context2d,
    DEFICIENCIES,
    diffHeatmap,
    diffPixels,
    exportPng,
    makeCanvas,
    noiseCanvas,
    parsePalette,
    patternCanvas,
    SCENES,
    sceneSvg,
    simulateHex,
    simulatePixels,
    svgBackgroundCss,
    svgCanvas,
    svgDataUrl,
    SVG_PATTERNS,
    svgPatternTile,
    type Deficiency,
    type NoiseSettings,
    type SceneSettings,
    type SvgPatternSettings,
} from "@/lib/design-wave-4-graphics";
import { baseName, decodeImage, formatBytes, rasterize } from "@/lib/image-engine";
import { downloadBlob } from "@/lib/download";
import { cn } from "@/lib/utils";
import { backgroundPng } from "./css-tools";
import { CodeOutput, ColorControl, Group, Notice, NumberControl, PngExport, Segmented, SeedControl, SelectControl, SwitchControl, TokenOutput, ToolLayout } from "./shared";

const SIMULATION_NOTE = "Simulation only: a model of typical color-vision deficiency (Machado et al. 2009). Real perception varies from person to person.";

function SimulationBadge() {
    return <Badge variant="outline">Simulation</Badge>;
}

/** Draws a canvas into a visible, responsive <canvas>. */
function CanvasView({ source, label, className }: { source: HTMLCanvasElement; label: string; className?: string }) {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const target = ref.current;
        if (!target) return;
        target.width = source.width;
        target.height = source.height;
        target.getContext("2d")!.drawImage(source, 0, 0);
    }, [source]);
    return <canvas ref={ref} role="img" aria-label={label} className={cn("h-auto max-w-full border", className)} />;
}

async function sha256(bytes: Uint8ClampedArray) {
    const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8ClampedArray<ArrayBuffer>);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ------------------------------------------------------------------ image color blindness

const MAX_SIDE = 4096;

type Simulated = { canvas: HTMLCanvasElement; heatmap: HTMLCanvasElement; stats: ReturnType<typeof diffPixels>; checksum: string };

export function ImageColorBlindnessTool() {
    const dropId = useId();
    const [source, setSource] = useState<{ name: string; canvas: HTMLCanvasElement; scaled: boolean } | null>(null);
    const [type, setType] = useState<Deficiency>("deutan");
    const [severity, setSeverity] = useState(100);
    const [view, setView] = useState<"side" | "split" | "difference" | "all">("side");
    const [split, setSplit] = useState(50);
    const [result, setResult] = useState<Simulated | null>(null);
    const [all, setAll] = useState<{ type: Deficiency; canvas: HTMLCanvasElement }[]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const info = DEFICIENCIES.find((d) => d.value === type)!;
    const typeName = severity >= 100 ? info.full : `${info.anomaly} ${severity}%`;

    const open = async (files: File[]) => {
        const file = files[0];
        if (!file) return;
        setError(null);
        setBusy(true);
        try {
            const image = await decodeImage(file);
            try {
                setSource({ name: baseName(file.name), canvas: rasterize(image, MAX_SIDE), scaled: Math.max(image.width, image.height) > MAX_SIDE });
            } finally {
                image.close();
            }
        } catch (e) {
            setSource(null);
            setError(e instanceof Error ? e.message : "This image could not be opened.");
        } finally {
            setBusy(false);
        }
    };

    useEffect(() => {
        if (!source) return;
        let cancelled = false;
        const timer = setTimeout(async () => {
            const { width, height } = source.canvas;
            const original = context2d(source.canvas).getImageData(0, 0, width, height);
            const simulated = new ImageData(simulatePixels(original.data.slice(), type, severity / 100), width, height);
            const canvas = makeCanvas(width, height);
            context2d(canvas).putImageData(simulated, 0, 0);
            const heat = new ImageData(width, height);
            diffHeatmap(original.data, simulated.data, heat.data);
            const heatmap = makeCanvas(width, height);
            context2d(heatmap).putImageData(heat, 0, 0);
            const stats = diffPixels(original.data, simulated.data, 6);
            const checksum = await sha256(simulated.data);
            if (!cancelled) setResult({ canvas, heatmap, stats, checksum });
        }, 120);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [source, type, severity]);

    useEffect(() => {
        if (!source || view !== "all") return;
        // Thumbnails of every type, at most 640 px wide.
        const scale = Math.min(1, 640 / source.canvas.width);
        const w = Math.max(1, Math.round(source.canvas.width * scale));
        const h = Math.max(1, Math.round(source.canvas.height * scale));
        const thumb = makeCanvas(w, h);
        context2d(thumb).drawImage(source.canvas, 0, 0, w, h);
        const base = context2d(thumb).getImageData(0, 0, w, h);
        // Derived canvases for the grid view; computed once per source or severity.
        setAll(
            DEFICIENCIES.map((d) => {
                const c = makeCanvas(w, h);
                context2d(c).putImageData(new ImageData(simulatePixels(base.data.slice(), d.value, severity / 100), w, h), 0, 0);
                return { type: d.value, canvas: c };
            }),
        );
    }, [source, view, severity]);

    const slug = `${typeName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-simulation`;
    return (
        <ToolLayout
            controls={
                <>
                    <ImageDrop id={dropId} multiple={false} compact={Boolean(source)} onFiles={(f) => void open(f)} label={source ? "Drop another image to replace it" : "Drop an image"} hint={`Processed on this device · large images are reduced to ${MAX_SIDE} px`} />
                    {busy && <Notice>Opening image…</Notice>}
                    {error && <Notice tone="error">{error}</Notice>}
                    <SelectControl label="Simulate" value={type} options={DEFICIENCIES.map((d) => ({ value: d.value, label: d.label }))} onChange={setType} />
                    <NumberControl label="Severity" unit="%" value={severity} min={0} max={100} onChange={(v) => setSeverity(Math.round(v))} />
                    <Notice>
                        {info.note} Below 100% the model approximates {info.anomaly.toLowerCase()} by blending toward typical vision.
                    </Notice>
                    <Segmented
                        label="View"
                        value={view}
                        options={[
                            { value: "side", label: "Side by side" },
                            { value: "split", label: "Split" },
                            { value: "difference", label: "Difference" },
                            { value: "all", label: "All types" },
                        ]}
                        onChange={setView}
                    />
                    {view === "split" && <NumberControl label="Split position" unit="%" value={split} min={0} max={100} onChange={setSplit} />}
                </>
            }
            preview={
                !source ? (
                    <p className="text-sm text-muted-foreground">Choose an image, chart or screenshot to see how it may look with color-vision deficiencies.</p>
                ) : (
                    <>
                        <div className="flex flex-wrap items-center gap-2">
                            <SimulationBadge />
                            <span className="text-xs text-muted-foreground">{SIMULATION_NOTE}</span>
                        </div>
                        {source.scaled && <Notice tone="warning">The image was reduced to {source.canvas.width}×{source.canvas.height} px for simulation.</Notice>}
                        {!result ? (
                            <Notice>
                                <Loader2 className="inline size-3 animate-spin" /> Simulating…
                            </Notice>
                        ) : (
                            <>
                                {view === "side" && (
                                    <div className="grid gap-3 sm:grid-cols-2">
                                        <figure className="flex flex-col gap-1">
                                            <CanvasView source={source.canvas} label="Original image" />
                                            <figcaption className="text-xs text-muted-foreground">Original</figcaption>
                                        </figure>
                                        <figure className="flex flex-col gap-1">
                                            <CanvasView source={result.canvas} label={`${typeName} simulation`} />
                                            <figcaption className="text-xs text-muted-foreground">{typeName} (simulated)</figcaption>
                                        </figure>
                                    </div>
                                )}
                                {view === "split" && (
                                    <div className="relative" role="img" aria-label={`Original left, ${typeName} simulation right`}>
                                        <CanvasView source={source.canvas} label="Original image" className="block w-full" />
                                        <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${split}%)` }}>
                                            <CanvasView source={result.canvas} label={`${typeName} simulation`} className="block w-full" />
                                        </div>
                                        <div aria-hidden className="absolute inset-y-0 w-0.5 bg-white shadow" style={{ left: `${split}%` }} />
                                    </div>
                                )}
                                {view === "difference" && (
                                    <figure className="flex flex-col gap-1">
                                        <CanvasView source={result.heatmap} label="Difference heat map" />
                                        <figcaption className="text-xs text-muted-foreground">Magenta marks pixels that change most under the simulation.</figcaption>
                                    </figure>
                                )}
                                {view === "all" && (
                                    <div className="grid gap-3 sm:grid-cols-2">
                                        {all.map((a) => {
                                            const d = DEFICIENCIES.find((x) => x.value === a.type)!;
                                            return (
                                                <figure key={a.type} className="flex flex-col gap-1">
                                                    <CanvasView source={a.canvas} label={`${d.full} simulation`} />
                                                    <figcaption className="text-xs text-muted-foreground">{severity >= 100 ? d.full : `${d.anomaly} ${severity}%`} (simulated)</figcaption>
                                                </figure>
                                            );
                                        })}
                                    </div>
                                )}
                                <dl className="grid grid-cols-2 gap-3 rounded-md border p-3 text-xs sm:grid-cols-4">
                                    <div>
                                        <dt className="text-muted-foreground">Pixels changed</dt>
                                        <dd className="font-mono">{num(result.stats.changedShare * 100, 2)}%</dd>
                                    </div>
                                    <div>
                                        <dt className="text-muted-foreground">Mean difference</dt>
                                        <dd className="font-mono">{num(result.stats.meanDifference * 100, 2)}%</dd>
                                    </div>
                                    <div>
                                        <dt className="text-muted-foreground">Largest change</dt>
                                        <dd className="font-mono">{num(result.stats.maxDifference * 100, 1)}%</dd>
                                    </div>
                                    <div className="col-span-2 sm:col-span-1">
                                        <dt className="text-muted-foreground">Size</dt>
                                        <dd className="font-mono">
                                            {source.canvas.width}×{source.canvas.height}
                                        </dd>
                                    </div>
                                    <div className="col-span-2 sm:col-span-4">
                                        <dt className="text-muted-foreground">Pixel checksum (SHA-256, same input and settings give the same value)</dt>
                                        <dd className="font-mono break-all">{result.checksum}</dd>
                                    </div>
                                </dl>
                                <div className="flex flex-wrap gap-3">
                                    <PngExport label="Download simulation" filename={`${source.name}-${slug}.png`} render={() => exportPng(result.canvas)} />
                                    <PngExport label="Download difference map" filename={`${source.name}-${slug}-difference.png`} render={() => exportPng(result.heatmap)} />
                                </div>
                            </>
                        )}
                    </>
                )
            }
        />
    );
}

// ------------------------------------------------------------------ palette simulator

const DEFAULT_PALETTE = "#d62728 #2ca02c #1f77b4 #ff7f0e #9467bd #8c564b #e377c2 #7f7f7f";

export function ColorBlindnessSimulatorTool() {
    const [text, setText] = useState(DEFAULT_PALETTE);
    const [severity, setSeverity] = useState(100);
    const [exportType, setExportType] = useState<Deficiency>("deutan");
    const parsed = useMemo(() => {
        try {
            return { colors: parsePalette(text), error: null };
        } catch (e) {
            return { colors: [] as string[], error: e instanceof Error ? e.message : "Check the colors." };
        }
    }, [text]);
    const colors = parsed.colors;
    const pairs = useMemo(() => confusablePairs(colors, ["protan", "deutan", "tritan", "achromatopsia"]), [colors]);
    const rows = [{ label: "Typical vision", type: null as Deficiency | null }, ...DEFICIENCIES.map((d) => ({ label: severity >= 100 ? d.full : `${d.anomaly} ${severity}%`, type: d.value }))];
    const simulatedFor = (type: Deficiency) => colors.map((c) => simulateHex(c, type, severity / 100));
    return (
        <ToolLayout
            controls={
                <>
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor="palette-input" className="text-xs text-muted-foreground">
                            Colors (HEX, rgb(), hsl() or oklch(), separated by spaces or lines)
                        </label>
                        <Textarea id="palette-input" value={text} onChange={(e) => setText(e.target.value)} className="min-h-28 font-mono text-xs" spellCheck={false} />
                    </div>
                    {parsed.error && <Notice tone="error">{parsed.error}</Notice>}
                    {!parsed.error && colors.length === 0 && <Notice tone="warning">No colors found yet.</Notice>}
                    <NumberControl label="Severity" unit="%" value={severity} min={0} max={100} onChange={(v) => setSeverity(Math.round(v))} />
                    <Notice>{SIMULATION_NOTE}</Notice>
                </>
            }
            preview={
                <>
                    <div className="flex items-center gap-2">
                        <SimulationBadge />
                        <span className="text-xs text-muted-foreground">Rows below the first are simulated.</span>
                    </div>
                    <div className="flex flex-col gap-3" role="table" aria-label="Palette by vision type">
                        {rows.map((row) => (
                            <div key={row.label} role="row" className="flex flex-col gap-1">
                                <span role="rowheader" className="text-xs font-medium">
                                    {row.label}
                                </span>
                                <div className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-1">
                                    {(row.type ? simulatedFor(row.type) : colors).map((hex, i) => (
                                        <div key={i} role="cell" className="flex flex-col border">
                                            <span className="h-10" style={{ background: hex }} />
                                            <span className="px-1 py-0.5 font-mono text-[10px]">{hex}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                    <Group title={`Hard-to-tell-apart pairs (${pairs.length})`}>
                        {pairs.length === 0 ? (
                            <p className="text-xs text-muted-foreground">No pair drops below a CIEDE2000 difference of 10 at full severity.</p>
                        ) : (
                            <ul className="flex flex-col gap-1.5 text-xs">
                                {pairs.map((p) => (
                                    <li key={`${p.type}-${p.a}-${p.b}`} className="flex flex-wrap items-center gap-2">
                                        <span className="size-4 border" style={{ background: p.a }} />
                                        <span className="size-4 border" style={{ background: p.b }} />
                                        <span className="font-mono">
                                            {p.a} / {p.b}
                                        </span>
                                        <span className="text-muted-foreground">
                                            {DEFICIENCIES.find((d) => d.value === p.type)!.full}: ΔE {num(p.before, 1)} → {num(p.after, 1)}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                        <p className="text-[11px] text-muted-foreground">Add labels, patterns or lightness contrast so these pairs never carry meaning by color alone (WCAG 1.4.1).</p>
                    </Group>
                    <SelectControl label="Export simulated palette for" value={exportType} options={DEFICIENCIES.map((d) => ({ value: d.value, label: d.full }))} onChange={setExportType} />
                    {colors.length > 0 && (
                        <TokenOutput
                            name={`palette-${exportType}-simulation`}
                            sets={[
                                paletteTokens(colors, "original"),
                                { namespace: "color", tokens: simulatedFor(exportType).map((c, i) => ({ ...colorToken(`${exportType}-sim-${i + 1}`, c), description: `Simulated ${exportType} view of ${colors[i]}` })) },
                            ]}
                        />
                    )}
                </>
            }
        />
    );
}

// ------------------------------------------------------------------ SVG backgrounds

export function BackgroundGeneratorTool() {
    const [s, setS] = useState<SceneSettings>({ kind: "layered-waves", width: 1600, height: 900, seed: 2026, background: "#0b1416", from: "#0d9488", to: "#a7f3d0", layers: 4, complexity: 6 });
    const change = (patch: Partial<SceneSettings>) => setS((v) => ({ ...v, ...patch }));
    const svg = useMemo(() => sceneSvg(s), [s]);
    const blob = useMemo(() => new Blob([svg], { type: "image/svg+xml" }), [svg]);
    const url = useObjectUrl(blob);
    const css = svgBackgroundCss(svg);
    return (
        <ToolLayout
            controls={
                <>
                    <SelectControl label="Style" value={s.kind} options={SCENES} onChange={(kind) => change({ kind })} />
                    <SeedControl seed={s.seed} onSeed={(seed) => change({ seed })} />
                    <div className="grid gap-3 sm:grid-cols-3">
                        <ColorControl label="Background" value={s.background} onChange={(background) => change({ background })} />
                        <ColorControl label="From" value={s.from} onChange={(from) => change({ from })} />
                        <ColorControl label="To" value={s.to} onChange={(to) => change({ to })} />
                    </div>
                    <NumberControl label={s.kind === "circle-scatter" ? "Color groups" : "Layers"} value={s.layers} min={1} max={10} onChange={(layers) => change({ layers: Math.round(layers) })} />
                    <NumberControl label={s.kind === "low-poly" ? "Columns" : "Detail"} value={s.complexity} min={2} max={24} onChange={(complexity) => change({ complexity: Math.round(complexity) })} />
                    <div className="grid grid-cols-2 gap-3">
                        <NumberControl label="Width" unit="px" value={s.width} min={16} max={4096} slider={false} onChange={(width) => change({ width: Math.round(width) })} />
                        <NumberControl label="Height" unit="px" value={s.height} min={16} max={4096} slider={false} onChange={(height) => change({ height: Math.round(height) })} />
                    </div>
                </>
            }
            preview={
                <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {url && <img src={url} alt="Generated background preview" className="h-auto w-full border" width={s.width} height={s.height} />}
                    <div className="flex flex-wrap gap-3">
                        <PngExport filename={`${s.kind}-${s.width}x${s.height}.png`} render={async () => exportPng(await svgCanvas(svg, s.width, s.height))} />
                        <Button variant="outline" onClick={() => downloadBlob(blob, `${s.kind}-${s.seed}.svg`)}>
                            Download SVG · {formatBytes(blob.size)}
                        </Button>
                    </div>
                    {blob.size > 64 * 1024 && <Notice tone="warning">The SVG is {formatBytes(blob.size)}. Link the SVG file instead of inlining it as a data URL.</Notice>}
                    <CodeOutput code={css} filename="background.css" />
                </>
            }
        />
    );
}

// ------------------------------------------------------------------ mesh gradient

export function MeshGradientTool() {
    const [base, setBase] = useState("#0f172a");
    const [seed, setSeed] = useState(11);
    const [points, setPoints] = useState<MeshPoint[]>(() => randomMesh(11, ["#f472b6", "#38bdf8", "#a78bfa", "#34d399", "#fbbf24"], 5));
    const [size, setSize] = useState({ width: 1600, height: 900 });
    const [selected, setSelected] = useState(0);
    const area = useRef<HTMLDivElement>(null);
    const drag = useRef<number | null>(null);
    const bg = meshBackground(base, points);
    const set = (i: number, patch: Partial<MeshPoint>) => setPoints((ps) => ps.map((p, k) => (k === i ? { ...p, ...patch } : p)));
    const move = (e: PointerEvent) => {
        if (drag.current === null || !area.current) return;
        const r = area.current.getBoundingClientRect();
        set(drag.current, { x: Math.round(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100))), y: Math.round(Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100))) });
    };
    const current = points[Math.min(selected, points.length - 1)];
    return (
        <ToolLayout
            controls={
                <>
                    <ColorControl label="Base color" value={base} onChange={setBase} />
                    <SeedControl
                        seed={seed}
                        onSeed={(next) => {
                            setSeed(next);
                            setPoints((ps) => randomMesh(next, ps.map((p) => p.color), ps.length));
                        }}
                    />
                    <Group
                        title={`Color points (${points.length})`}
                        actions={
                            <Button variant="ghost" size="xs" disabled={points.length >= 8} onClick={() => setPoints((ps) => [...ps, { x: 50, y: 50, color: "#ffffff", spread: 50 }])}>
                                <Plus />
                                Add
                            </Button>
                        }
                    >
                        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Edit point">
                            {points.map((p, i) => (
                                <button
                                    key={i}
                                    type="button"
                                    role="radio"
                                    aria-checked={i === selected}
                                    aria-label={`Point ${i + 1}`}
                                    onClick={() => setSelected(i)}
                                    className={cn("size-7 border-2", i === selected ? "border-foreground" : "border-transparent")}
                                    style={{ background: p.color }}
                                />
                            ))}
                        </div>
                        {current && (
                            <>
                                <ColorControl label={`Point ${selected + 1} color`} value={current.color} onChange={(color) => set(selected, { color })} />
                                <div className="grid grid-cols-2 gap-3">
                                    <NumberControl label="X" unit="%" value={current.x} min={0} max={100} onChange={(x) => set(selected, { x })} />
                                    <NumberControl label="Y" unit="%" value={current.y} min={0} max={100} onChange={(y) => set(selected, { y })} />
                                </div>
                                <NumberControl label="Spread" unit="%" value={current.spread} min={5} max={100} onChange={(spread) => set(selected, { spread })} />
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={points.length <= 1}
                                    onClick={() => {
                                        setPoints((ps) => ps.filter((_, k) => k !== selected));
                                        setSelected(0);
                                    }}
                                >
                                    <Trash2 />
                                    Remove point
                                </Button>
                            </>
                        )}
                    </Group>
                    <div className="grid grid-cols-2 gap-3">
                        <NumberControl label="Export width" unit="px" value={size.width} min={16} max={4096} slider={false} onChange={(width) => setSize((v) => ({ ...v, width: Math.round(width) }))} />
                        <NumberControl label="Export height" unit="px" value={size.height} min={16} max={4096} slider={false} onChange={(height) => setSize((v) => ({ ...v, height: Math.round(height) }))} />
                    </div>
                </>
            }
            preview={
                <>
                    <div
                        ref={area}
                        className="relative w-full touch-none border"
                        style={{ ...backgroundStyle(bg), aspectRatio: `${size.width} / ${size.height}` }}
                        onPointerMove={move}
                        onPointerUp={() => (drag.current = null)}
                        onPointerCancel={() => (drag.current = null)}
                        role="img"
                        aria-label="Mesh gradient preview. Drag the handles to move color points."
                    >
                        {points.map((p, i) => (
                            <button
                                key={i}
                                type="button"
                                aria-label={`Move point ${i + 1}`}
                                className={cn("absolute size-5 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full border-2 border-white shadow-md", i === selected && "ring-2 ring-black/60")}
                                style={{ left: `${p.x}%`, top: `${p.y}%`, background: p.color }}
                                onPointerDown={(e) => {
                                    e.currentTarget.parentElement?.setPointerCapture(e.pointerId);
                                    drag.current = i;
                                    setSelected(i);
                                }}
                            />
                        ))}
                    </div>
                    <PngExport filename={`mesh-gradient-${size.width}x${size.height}.png`} render={() => backgroundPng(bg, size.width, size.height)} />
                    <CodeOutput code={backgroundCss(bg)} filename="mesh-gradient.css" />
                    <TokenOutput name="mesh-palette" sets={[paletteTokens([base, ...points.map((p) => p.color)], "mesh")]} />
                </>
            }
        />
    );
}

// ------------------------------------------------------------------ SVG patterns

export function PatternGeneratorTool() {
    const [s, setS] = useState<SvgPatternSettings>({ kind: "hexagons", size: 28, stroke: 1.5, foreground: "#0d9488", background: "#f0fdfa", opacity: 1, rotate: 0 });
    const [transparent, setTransparent] = useState(false);
    const [size, setSize] = useState({ width: 1200, height: 630 });
    const change = (patch: Partial<SvgPatternSettings>) => setS((v) => ({ ...v, ...patch }));
    const tile = useMemo(() => svgPatternTile({ ...s, background: transparent ? null : s.background }), [s, transparent]);
    const css = svgBackgroundCss(tile.svg, tile);
    return (
        <ToolLayout
            controls={
                <>
                    <SelectControl label="Pattern" value={s.kind} options={SVG_PATTERNS} onChange={(kind) => change({ kind })} />
                    <NumberControl label="Tile size" unit="px" value={s.size} min={6} max={200} onChange={(v) => change({ size: Math.round(v) })} />
                    <NumberControl label="Stroke or dot size" unit="px" value={s.stroke} min={0.5} max={20} step={0.5} onChange={(stroke) => change({ stroke })} />
                    <NumberControl label="Rotation" unit="deg" value={s.rotate} min={0} max={90} onChange={(rotate) => change({ rotate })} />
                    <NumberControl label="Opacity" unit="%" value={Math.round(s.opacity * 100)} min={5} max={100} onChange={(o) => change({ opacity: o / 100 })} />
                    <div className="grid gap-3 sm:grid-cols-2">
                        <ColorControl label="Foreground" value={s.foreground} onChange={(foreground) => change({ foreground })} />
                        {!transparent && <ColorControl label="Background" value={s.background ?? "#ffffff"} onChange={(background) => change({ background })} />}
                    </div>
                    <SwitchControl label="Transparent background" checked={transparent} onChange={setTransparent} />
                    <div className="grid grid-cols-2 gap-3">
                        <NumberControl label="Export width" unit="px" value={size.width} min={16} max={4096} slider={false} onChange={(width) => setSize((v) => ({ ...v, width: Math.round(width) }))} />
                        <NumberControl label="Export height" unit="px" value={size.height} min={16} max={4096} slider={false} onChange={(height) => setSize((v) => ({ ...v, height: Math.round(height) }))} />
                    </div>
                    {s.rotate % 90 !== 0 && <Notice>Rotated tiles may show seams at the edges; 0° and 90° always tile seamlessly.</Notice>}
                </>
            }
            preview={
                <>
                    <div
                        role="img"
                        aria-label="Pattern preview"
                        className="w-full border"
                        style={{ aspectRatio: `${size.width} / ${size.height}`, backgroundImage: `url("${svgDataUrl(tile.svg)}")`, backgroundSize: `${tile.width}px ${tile.height}px` }}
                    />
                    <div className="flex flex-wrap gap-3">
                        <PngExport filename={`${s.kind}-pattern-${size.width}x${size.height}.png`} render={async () => exportPng(await patternCanvas(tile, size.width, size.height))} />
                        <Button variant="outline" onClick={() => downloadBlob(new Blob([tile.svg], { type: "image/svg+xml" }), `${s.kind}-tile.svg`)}>
                            Download SVG tile
                        </Button>
                    </div>
                    <CodeOutput code={css} filename="pattern.css" />
                </>
            }
        />
    );
}

// ------------------------------------------------------------------ noise

export function NoiseTextureTool() {
    const [s, setS] = useState<NoiseSettings>({ size: 256, seed: 7, kind: "grain", scale: 8, octaves: 4, contrast: 1, color: "mono", background: null, opacity: 0.18 });
    const [solid, setSolid] = useState("#0f766e");
    const change = (patch: Partial<NoiseSettings>) => setS((v) => ({ ...v, ...patch }));
    // Canvas work is browser-only, so the tile is drawn after mount (and on every change).
    const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
    const [preview, setPreview] = useState<{ url: string; bytes: number } | null>(null);
    useEffect(() => {
        let cancelled = false;
        let url = "";
        const tile = noiseCanvas(s);
        tile.toBlob((blob) => {
            if (!blob || cancelled) return;
            url = URL.createObjectURL(blob);
            setCanvas(tile);
            setPreview({ url, bytes: blob.size });
        }, "image/png");
        return () => {
            cancelled = true;
            if (url) URL.revokeObjectURL(url);
        };
    }, [s]);
    const css = s.background
        ? [`background-image: url("noise-${s.seed}.png");`, `background-size: ${s.size}px ${s.size}px;`].join("\n")
        : [`background-color: ${solid};`, `background-image: url("noise-${s.seed}.png");`, `background-size: ${s.size}px ${s.size}px;`].join("\n");
    return (
        <ToolLayout
            controls={
                <>
                    <Segmented
                        label="Noise"
                        value={s.kind}
                        options={[
                            { value: "grain", label: "Film grain" },
                            { value: "value", label: "Smooth" },
                            { value: "fractal", label: "Fractal" },
                        ]}
                        onChange={(kind) => change({ kind })}
                    />
                    <SeedControl seed={s.seed} onSeed={(seed) => change({ seed })} />
                    <SelectControl
                        label="Tile size"
                        value={String(s.size)}
                        options={[64, 128, 256, 512, 1024].map((v) => ({ value: String(v), label: `${v} × ${v} px` }))}
                        onChange={(v) => change({ size: Number(v) })}
                    />
                    {s.kind !== "grain" && <NumberControl label="Scale (cells across)" value={s.scale} min={1} max={64} onChange={(scale) => change({ scale: Math.round(scale) })} />}
                    {s.kind === "fractal" && <NumberControl label="Octaves" value={s.octaves} min={1} max={6} onChange={(octaves) => change({ octaves: Math.round(octaves) })} />}
                    <NumberControl label="Contrast" value={s.contrast} min={0.2} max={4} step={0.1} onChange={(contrast) => change({ contrast })} />
                    <NumberControl label="Opacity" unit="%" value={Math.round(s.opacity * 100)} min={1} max={100} onChange={(o) => change({ opacity: o / 100 })} />
                    <Segmented
                        label="Color"
                        value={s.color}
                        options={[
                            { value: "mono", label: "Monochrome" },
                            { value: "rgb", label: "RGB" },
                        ]}
                        onChange={(color) => change({ color })}
                    />
                    <SwitchControl label="Bake onto a solid color" checked={s.background !== null} onChange={(on) => change({ background: on ? solid : null })} />
                    <ColorControl
                        label={s.background ? "Background (in the PNG)" : "Preview background (CSS only)"}
                        value={solid}
                        onChange={(c) => {
                            setSolid(c);
                            if (s.background) change({ background: c });
                        }}
                    />
                    <Notice>The same seed and settings always produce the same pixels. Tiles repeat without seams.</Notice>
                </>
            }
            preview={
                <>
                    <div
                        role="img"
                        aria-label="Noise texture tiled over the background"
                        className="aspect-video w-full border"
                        style={{ backgroundColor: s.background ? undefined : solid, backgroundImage: preview ? `url("${preview.url}")` : undefined, backgroundSize: `${s.size}px ${s.size}px` }}
                    />
                    {canvas && <PngExport filename={`noise-${s.seed}.png`} label={`Download ${s.size}×${s.size} tile`} render={() => exportPng(canvas)} />}
                    {preview && <p className="text-xs text-muted-foreground">Tile size {formatBytes(preview.bytes)} as PNG.</p>}
                    <CodeOutput code={css} filename="noise.css" />
                </>
            }
        />
    );
}

// ------------------------------------------------------------------ CSS patterns

export function CssPatternTool() {
    const [s, setS] = useState<CssPatternSettings>({ kind: "polka-dots", size: 24, foreground: "#0d9488", background: "#f0fdfa", thickness: 4, opacity: 1 });
    const [size, setSize] = useState({ width: 1200, height: 630 });
    const change = (patch: Partial<CssPatternSettings>) => setS((v) => ({ ...v, ...patch }));
    const bg = cssPattern(s);
    const usesThickness = ["stripes", "diagonal-stripes", "polka-dots", "grid", "plaid"].includes(s.kind);
    return (
        <ToolLayout
            controls={
                <>
                    <SelectControl label="Pattern" value={s.kind} options={CSS_PATTERNS} onChange={(kind) => change({ kind })} />
                    <NumberControl label="Tile size" unit="px" value={s.size} min={4} max={200} onChange={(v) => change({ size: Math.round(v) })} />
                    {usesThickness && <NumberControl label={s.kind === "polka-dots" ? "Dot radius" : "Line thickness"} unit="px" value={s.thickness} min={1} max={Math.max(1, s.size / 2)} onChange={(thickness) => change({ thickness })} />}
                    <NumberControl label="Opacity" unit="%" value={Math.round(s.opacity * 100)} min={5} max={100} onChange={(o) => change({ opacity: o / 100 })} />
                    <div className="grid gap-3 sm:grid-cols-2">
                        <ColorControl label="Foreground" value={s.foreground} onChange={(foreground) => change({ foreground })} />
                        <ColorControl label="Background" value={s.background} onChange={(background) => change({ background })} />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <NumberControl label="Export width" unit="px" value={size.width} min={16} max={4096} slider={false} onChange={(width) => setSize((v) => ({ ...v, width: Math.round(width) }))} />
                        <NumberControl label="Export height" unit="px" value={size.height} min={16} max={4096} slider={false} onChange={(height) => setSize((v) => ({ ...v, height: Math.round(height) }))} />
                    </div>
                </>
            }
            preview={
                <>
                    <div role="img" aria-label="CSS pattern preview" className="w-full border" style={{ ...backgroundStyle(bg), aspectRatio: `${size.width} / ${size.height}` }} />
                    <PngExport filename={`${s.kind}-${size.width}x${size.height}.png`} render={() => backgroundPng(bg, size.width, size.height)} />
                    <CodeOutput code={backgroundCss(bg)} filename={`${s.kind}.css`} />
                    <Notice>Pure CSS gradients: no images to download, and the pattern stays sharp at any zoom.</Notice>
                </>
            }
        />
    );
}
