"use client";

import { useEffect, useId, useRef, useState, type ComponentType, type PointerEvent as ReactPointerEvent } from "react";
import {
    Circle,
    Highlighter,
    ImagePlus,
    Minus,
    MousePointer2,
    PenLine,
    Signature,
    Square,
    StickyNote,
    Trash2,
    Type,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
    colorToHex,
    hexToColor,
    newId,
    normalizeRotation,
    stampLayout,
    viewSize,
    viewToView,
    type Overlay,
    type PageItem,
    type Rotation,
    type Stamp,
} from "@/lib/pdf/editor-pages";
import { PageImage } from "./page-image";
import type { PdfSource } from "./sources";
import { panel, stage } from "@/components/workbench";

export type Tool = "select" | "text" | "note" | "highlight" | "rect" | "ellipse" | "line" | "ink" | "image";

const TOOLS: { tool: Tool; label: string; icon: ComponentType }[] = [
    { tool: "select", label: "Select and move", icon: MousePointer2 },
    { tool: "text", label: "Text", icon: Type },
    { tool: "note", label: "Sticky note", icon: StickyNote },
    { tool: "highlight", label: "Highlight", icon: Highlighter },
    { tool: "rect", label: "Rectangle", icon: Square },
    { tool: "ellipse", label: "Ellipse", icon: Circle },
    { tool: "line", label: "Line", icon: Minus },
    { tool: "ink", label: "Freehand drawing", icon: PenLine },
    { tool: "image", label: "Signature or image", icon: Signature },
];

export type EditorImage = { url: string; aspect: number; label: string };

export type StampPreview = { stamp: Stamp; text: string };

type Pt = [number, number];
type Draft = { kind: Tool; start: Pt; end: Pt; points: Pt[] };

const DEFAULT_COLOR: Partial<Record<Tool, string>> = { highlight: "#ffe14d", note: "#f5b400", text: "#111111", ink: "#1d3fbb", image: "#000000" };

let measure: CanvasRenderingContext2D | null = null;
/** Approximate Helvetica width for previews; the saved PDF uses exact font metrics. */
export function textWidth(text: string, size: number) {
    measure ??= document.createElement("canvas").getContext("2d");
    if (!measure) return text.length * size * 0.5;
    measure.font = `${size}px Helvetica, Arial, sans-serif`;
    return measure.measureText(text).width;
}

/** Moves every coordinate of an overlay by a delta given in its own view. */
function shift(o: Overlay, dx: number, dy: number): Overlay {
    switch (o.kind) {
        case "line":
            return { ...o, x1: o.x1 + dx, y1: o.y1 + dy, x2: o.x2 + dx, y2: o.y2 + dy };
        case "ink":
            return { ...o, points: o.points.map(([x, y]) => [x + dx, y + dy]) };
        default:
            return { ...o, x: o.x + dx, y: o.y + dy };
    }
}

/**
 * One page with its overlays. Overlays are stored in the view they were drawn
 * in and re-projected when the page is shown at another rotation.
 */
export function PageEditor({ source, item, overlays, onChange, tools, images, onAddImage, stamps = [], readOnly = false }: {
    source: PdfSource;
    item: PageItem;
    overlays: Overlay[];
    /** `continued` marks repeated updates of one gesture, so undo treats them as one step. */
    onChange: (next: Overlay[], continued?: boolean) => void;
    tools: Tool[];
    /** Preview only: no tools, no pointer editing. */
    readOnly?: boolean;
    images: Record<string, EditorImage>;
    onAddImage?: () => void;
    stamps?: StampPreview[];
}) {
    const ids = useId();
    const wrap = useRef<HTMLDivElement>(null);
    const svg = useRef<SVGSVGElement>(null);
    const [width, setWidth] = useState(640);
    const [tool, setTool] = useState<Tool>(tools.find((t) => t !== "select") ?? "select");
    const [colors, setColors] = useState<Partial<Record<Tool, string>>>({});
    const [textSize, setTextSize] = useState(14);
    const [thickness, setThickness] = useState(2);
    const [fill, setFill] = useState(false);
    const [text, setText] = useState("");
    const [imageId, setImageId] = useState<string | null>(null);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [draft, setDraft] = useState<Draft | null>(null);
    const drag = useRef<{ id: string; from: Pt; original: Overlay; moved: boolean } | null>(null);

    const page = source.pages[item.index];
    const T = normalizeRotation(page.rotate + item.rotation);
    const view = viewSize(page.box, T);
    const scale = width / view.width;
    const color = colors[tool] ?? DEFAULT_COLOR[tool] ?? "#d62828";
    const selected = overlays.find((o) => o.id === selectedId) ?? null;
    const imageKeys = Object.keys(images);
    const activeImage = imageId && images[imageId] ? imageId : imageKeys.at(-1) ?? null;

    useEffect(() => {
        const el = wrap.current;
        if (!el) return;
        const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.min(900, Math.floor(entry.contentRect.width)))));
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (!selectedId || (e.key !== "Delete" && e.key !== "Backspace")) return;
            const target = e.target as HTMLElement | null;
            if (target && (target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(target.tagName))) return;
            e.preventDefault();
            onChange(overlays.filter((o) => o.id !== selectedId));
            setSelectedId(null);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [selectedId, overlays, onChange]);

    const toView = (o: Overlay, x: number, y: number) => viewToView(page.box, o.viewRotation, T, x, y);
    const fromView = (o: Overlay, x: number, y: number) => viewToView(page.box, T, o.viewRotation, x, y);

    const point = (e: ReactPointerEvent): Pt => {
        const rect = svg.current!.getBoundingClientRect();
        return [
            Math.max(0, Math.min(view.width, ((e.clientX - rect.left) / rect.width) * view.width)),
            Math.max(0, Math.min(view.height, ((e.clientY - rect.top) / rect.height) * view.height)),
        ];
    };

    const base = { viewRotation: T as Rotation, color: hexToColor(color), opacity: 1 };

    const add = (o: Overlay) => {
        onChange([...overlays, o]);
        setSelectedId(o.id);
    };

    const update = (patch: Partial<Overlay>) => {
        if (!selected) return;
        onChange(overlays.map((o) => (o.id === selected.id ? ({ ...o, ...patch } as Overlay) : o)));
    };

    const onDown = (e: ReactPointerEvent<SVGSVGElement>) => {
        if (e.button !== 0) return;
        const p = point(e);
        if (tool === "select") {
            setSelectedId(null);
            return;
        }
        if (tool === "text") {
            add({ ...base, id: newId("o"), kind: "text", x: p[0], y: p[1] - textSize / 2, text: text || "Text", size: textSize });
            return;
        }
        if (tool === "note") {
            add({ ...base, id: newId("o"), kind: "note", x: p[0], y: p[1], text: text || "Note" });
            return;
        }
        if (tool === "image") {
            if (!activeImage) {
                onAddImage?.();
                return;
            }
            const w = Math.min(160, view.width * 0.4);
            const h = w / images[activeImage].aspect;
            add({ ...base, color: hexToColor("#000000"), id: newId("o"), kind: "image", x: p[0] - w / 2, y: p[1] - h / 2, width: w, height: h, image: activeImage });
            return;
        }
        svg.current?.setPointerCapture(e.pointerId);
        setDraft({ kind: tool, start: p, end: p, points: [p] });
    };

    const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
        if (drag.current) {
            const p = point(e);
            const { original, from, moved } = drag.current;
            const [ax, ay] = fromView(original, from[0], from[1]);
            const [bx, by] = fromView(original, p[0], p[1]);
            drag.current.moved = true;
            onChange(overlays.map((o) => (o.id === original.id ? shift(original, bx - ax, by - ay) : o)), moved);
            return;
        }
        if (!draft) return;
        const p = point(e);
        setDraft({ ...draft, end: p, points: draft.kind === "ink" ? [...draft.points, p] : draft.points });
    };

    const onUp = () => {
        drag.current = null;
        if (!draft) return;
        setDraft(null);
        const [x1, y1] = draft.start;
        const [x2, y2] = draft.end;
        const rect = { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
        if (draft.kind === "ink") {
            if (draft.points.length > 1) add({ ...base, id: newId("o"), kind: "ink", points: draft.points, thickness });
        } else if (draft.kind === "line") {
            if (Math.hypot(x2 - x1, y2 - y1) > 3) add({ ...base, id: newId("o"), kind: "line", x1, y1, x2, y2, thickness });
        } else if ((draft.kind === "highlight" || draft.kind === "rect" || draft.kind === "ellipse") && rect.width > 3 && rect.height > 3) {
            add({
                ...base, id: newId("o"), kind: draft.kind, ...rect,
                fill: draft.kind === "highlight" ? true : fill,
                opacity: draft.kind === "highlight" ? 0.4 : 1,
            });
        }
    };

    const startDrag = (e: ReactPointerEvent, o: Overlay) => {
        if (tool !== "select") return;
        e.stopPropagation();
        svg.current?.setPointerCapture(e.pointerId);
        setSelectedId(o.id);
        drag.current = { id: o.id, from: point(e), original: o, moved: false };
    };

    const hex = (o: Overlay) => colorToHex(o.color);

    const renderOverlay = (o: Overlay) => {
        const isSel = o.id === selectedId;
        const common = {
            onPointerDown: (e: ReactPointerEvent) => startDrag(e, o),
            style: { cursor: tool === "select" ? "move" : undefined },
        };
        const angle = T - o.viewRotation;
        switch (o.kind) {
            case "text": {
                const [x, y] = toView(o, o.x, o.y);
                const lines = o.text.split("\n");
                const w = Math.max(...lines.map((l) => textWidth(l, o.size)));
                return (
                    <g key={o.id} transform={`translate(${x} ${y}) rotate(${angle})`} {...common}>
                        <rect width={w} height={o.size * (lines.length * 1.2 - 0.2)} fill="transparent" stroke={isSel ? "#2563eb" : "none"} strokeDasharray="3 2" strokeWidth={1 / scale} />
                        {lines.map((line, i) => (
                            <text key={i} y={o.size * (0.78 + i * 1.2)} fontSize={o.size} fontFamily="Helvetica, Arial, sans-serif" fill={hex(o)} opacity={o.opacity} style={{ whiteSpace: "pre" }}>
                                {line}
                            </text>
                        ))}
                    </g>
                );
            }
            case "note": {
                const [x, y] = toView(o, o.x, o.y);
                return (
                    <g key={o.id} transform={`translate(${x} ${y}) rotate(${angle})`} {...common}>
                        <rect width={20} height={20} fill={hex(o)} stroke={isSel ? "#2563eb" : "#00000055"} strokeWidth={isSel ? 2 / scale : 1 / scale} />
                        <path d="M4 6h12M4 10h12M4 14h8" stroke="#000" strokeOpacity={0.6} strokeWidth={1.2} />
                        <title>{o.text}</title>
                    </g>
                );
            }
            case "highlight":
            case "rect":
            case "ellipse": {
                const [ax, ay] = toView(o, o.x, o.y);
                const [bx, by] = toView(o, o.x + o.width, o.y + o.height);
                const r = { x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay) };
                const stroke = o.kind === "highlight" ? "none" : hex(o);
                const fillColor = o.fill ? hex(o) : "transparent";
                return (
                    <g key={o.id} {...common}>
                        {o.kind === "ellipse" ? (
                            <ellipse cx={r.x + r.width / 2} cy={r.y + r.height / 2} rx={r.width / 2} ry={r.height / 2} fill={fillColor} stroke={stroke} strokeWidth={1.5} opacity={o.opacity} />
                        ) : (
                            <rect {...r} fill={fillColor} stroke={stroke} strokeWidth={1.5} opacity={o.opacity} style={o.kind === "highlight" ? { mixBlendMode: "multiply" } : undefined} />
                        )}
                        {isSel && <rect {...r} fill="none" stroke="#2563eb" strokeDasharray="3 2" strokeWidth={1 / scale} />}
                    </g>
                );
            }
            case "line": {
                const [x1, y1] = toView(o, o.x1, o.y1);
                const [x2, y2] = toView(o, o.x2, o.y2);
                return (
                    <g key={o.id} {...common}>
                        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={Math.max(8 / scale, o.thickness)} />
                        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={isSel ? "#2563eb" : hex(o)} strokeWidth={o.thickness} strokeLinecap="round" opacity={o.opacity} />
                    </g>
                );
            }
            case "ink": {
                const pts = o.points.map(([x, y]) => toView(o, x, y).join(",")).join(" ");
                return (
                    <g key={o.id} {...common}>
                        <polyline points={pts} fill="none" stroke="transparent" strokeWidth={Math.max(8 / scale, o.thickness)} />
                        <polyline points={pts} fill="none" stroke={isSel ? "#2563eb" : hex(o)} strokeWidth={o.thickness} strokeLinecap="round" strokeLinejoin="round" opacity={o.opacity} />
                    </g>
                );
            }
            case "image": {
                const [cx, cy] = toView(o, o.x + o.width / 2, o.y + o.height / 2);
                const img = images[o.image];
                return (
                    <g key={o.id} transform={`translate(${cx} ${cy}) rotate(${angle})`} {...common}>
                        {img && <image href={img.url} x={-o.width / 2} y={-o.height / 2} width={o.width} height={o.height} opacity={o.opacity} preserveAspectRatio="none" />}
                        <rect x={-o.width / 2} y={-o.height / 2} width={o.width} height={o.height} fill="transparent" stroke={isSel ? "#2563eb" : "none"} strokeDasharray="3 2" strokeWidth={1 / scale} />
                    </g>
                );
            }
        }
    };

    const renderDraft = () => {
        if (!draft) return null;
        const c = color;
        const [x1, y1] = draft.start;
        const [x2, y2] = draft.end;
        const r = { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
        if (draft.kind === "ink") return <polyline points={draft.points.map((p) => p.join(",")).join(" ")} fill="none" stroke={c} strokeWidth={thickness} strokeLinecap="round" />;
        if (draft.kind === "line") return <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={c} strokeWidth={thickness} strokeLinecap="round" />;
        if (draft.kind === "ellipse") return <ellipse cx={r.x + r.width / 2} cy={r.y + r.height / 2} rx={r.width / 2} ry={r.height / 2} fill={fill ? c : "none"} stroke={c} strokeWidth={1.5} />;
        return <rect {...r} fill={draft.kind === "highlight" || fill ? c : "none"} opacity={draft.kind === "highlight" ? 0.4 : 1} stroke={draft.kind === "highlight" ? "none" : c} strokeWidth={1.5} />;
    };

    const renderStamp = ({ stamp, text: value }: StampPreview) => {
        const w = textWidth(value, stamp.size);
        const { x: cx, y: cy, size } = stampLayout(stamp, view, w);
        return (
            <text
                key={stamp.id}
                x={cx}
                y={cy + size * 0.35}
                textAnchor="middle"
                fontSize={size}
                fontFamily="Helvetica, Arial, sans-serif"
                fill={colorToHex(stamp.color)}
                opacity={stamp.opacity}
                transform={`rotate(${-stamp.angle} ${cx} ${cy})`}
                pointerEvents="none"
                style={{ whiteSpace: "pre" }}
            >
                {value}
            </text>
        );
    };

    if (readOnly) {
        return (
            <div ref={wrap} className={cn(stage, "min-w-0 overflow-auto p-3")}>
                <PageImage source={source} index={item.index} rotation={item.rotation} width={width - 24} renderSize={Math.min(1600, Math.max(900, width))} lazy={false}>
                    <svg aria-label="Page preview" viewBox={`0 0 ${view.width} ${view.height}`} className="pointer-events-none absolute inset-0 size-full">
                        {overlays.map((o) => renderOverlay(o))}
                        {stamps.map((s) => renderStamp(s))}
                    </svg>
                </PageImage>
            </div>
        );
    }

    const showStyle = tool !== "select" && tool !== "image";

    return (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_15rem]">
            <div ref={wrap} className="min-w-0">
                <div className={cn(stage, "overflow-auto p-3")}>
                    <PageImage source={source} index={item.index} rotation={item.rotation} width={width - 24} renderSize={Math.min(1600, Math.max(900, width))} lazy={false}>
                        <svg
                            ref={svg}
                            aria-label="Page editing surface"
                            viewBox={`0 0 ${view.width} ${view.height}`}
                            className={cn("absolute inset-0 size-full touch-none", tool === "select" ? "cursor-default" : "cursor-crosshair")}
                            onPointerDown={onDown}
                            onPointerMove={onMove}
                            onPointerUp={onUp}
                            onPointerCancel={onUp}
                        >
                            {stamps.map(renderStamp)}
                            {overlays.map(renderOverlay)}
                            {renderDraft()}
                        </svg>
                    </PageImage>
                </div>
            </div>

            <aside className={cn(panel, "flex flex-col gap-4 self-start text-sm sm:p-4")} aria-label="Drawing tools">
                <div role="toolbar" aria-label="Tools" className="flex flex-wrap gap-0.5 rounded-md border p-0.5">
                    {TOOLS.filter((t) => tools.includes(t.tool)).map((t) => (
                        <Tooltip key={t.tool}>
                            <TooltipTrigger asChild>
                                <Button
                                    variant={tool === t.tool ? "default" : "ghost"}
                                    size="icon-sm"
                                    aria-label={t.label}
                                    aria-pressed={tool === t.tool}
                                    onClick={() => setTool(t.tool)}
                                >
                                    <t.icon />
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent>{t.label}</TooltipContent>
                        </Tooltip>
                    ))}
                </div>

                {showStyle && (
                    <div className="flex flex-col gap-3">
                        <div className="flex items-center gap-2">
                            <Label htmlFor={`${ids}-color`}>Color</Label>
                            <input
                                id={`${ids}-color`}
                                type="color"
                                value={color}
                                onChange={(e) => setColors({ ...colors, [tool]: e.target.value })}
                                className="h-7 w-10 cursor-pointer rounded-md border bg-transparent"
                            />
                        </div>
                        {(tool === "text" || tool === "note") && (
                            <div className="flex flex-col gap-1.5">
                                <Label htmlFor={`${ids}-text`}>{tool === "note" ? "Note text" : "Text to place"}</Label>
                                <Textarea id={`${ids}-text`} rows={2} value={text} placeholder={tool === "note" ? "Note" : "Text"} onChange={(e) => setText(e.target.value)} />
                            </div>
                        )}
                        {tool === "text" && <Range label="Size" value={textSize} min={6} max={72} onChange={setTextSize} unit="pt" />}
                        {(tool === "ink" || tool === "line") && <Range label="Thickness" value={thickness} min={0.5} max={12} step={0.5} onChange={setThickness} unit="pt" />}
                        {(tool === "rect" || tool === "ellipse") && (
                            <div className="flex items-center gap-2">
                                <Switch id={`${ids}-fill`} checked={fill} onCheckedChange={setFill} />
                                <Label htmlFor={`${ids}-fill`}>Filled</Label>
                            </div>
                        )}
                    </div>
                )}

                {tool === "image" && (
                    <div className="flex flex-col gap-2">
                        {imageKeys.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                                {imageKeys.map((key) => (
                                    <button
                                        key={key}
                                        type="button"
                                        aria-label={`Use ${images[key].label}`}
                                        aria-pressed={key === activeImage}
                                        onClick={() => setImageId(key)}
                                        className={cn("h-12 w-24 border bg-white p-1", key === activeImage && "border-primary ring-1 ring-primary")}
                                    >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img src={images[key].url} alt="" className="size-full object-contain" />
                                    </button>
                                ))}
                            </div>
                        )}
                        {onAddImage && (
                            <Button variant="outline" size="sm" onClick={onAddImage}>
                                <ImagePlus />
                                {imageKeys.length ? "Add another" : "Create signature"}
                            </Button>
                        )}
                        <p className="text-xs text-muted-foreground">Click the page to place it.</p>
                    </div>
                )}

                {selected && (
                    <div className="flex flex-col gap-3 border-t pt-3">
                        <p className="text-xs font-medium text-muted-foreground">Selected {selected.kind}</p>
                        {(selected.kind === "text" || selected.kind === "note") && (
                            <Textarea aria-label="Selected text" rows={2} value={selected.text} onChange={(e) => update({ text: e.target.value })} />
                        )}
                        {selected.kind === "text" && <Range label="Size" value={selected.size} min={6} max={72} onChange={(size) => update({ size })} unit="pt" />}
                        {selected.kind === "image" && (
                            <Range
                                label="Width"
                                value={Math.round(selected.width)}
                                min={20}
                                max={Math.round(view.width)}
                                onChange={(w) => update({ width: w, height: (w * selected.height) / selected.width })}
                                unit="pt"
                            />
                        )}
                        {selected.kind !== "image" && selected.kind !== "highlight" && (
                            <Input aria-label="Selected color" type="color" value={colorToHex(selected.color)} onChange={(e) => update({ color: hexToColor(e.target.value) })} className="h-8 w-14 p-0.5" />
                        )}
                        <Range label="Opacity" value={Math.round(selected.opacity * 100)} min={10} max={100} onChange={(v) => update({ opacity: v / 100 })} unit="%" />
                        <Button
                            variant="destructive"
                            size="sm"
                            onClick={() => {
                                onChange(overlays.filter((o) => o.id !== selected.id));
                                setSelectedId(null);
                            }}
                        >
                            <Trash2 />
                            Remove
                        </Button>
                    </div>
                )}
                <p className="text-xs text-muted-foreground">
                    {overlays.length ? `${overlays.length} item${overlays.length === 1 ? "" : "s"} on this page.` : "Nothing added to this page yet."} Items stay vector in the saved PDF.
                </p>
            </aside>
        </div>
    );
}

export function Range({ label, value, min, max, step = 1, unit, onChange }: {
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    unit?: string;
    onChange: (value: number) => void;
}) {
    const id = useId();
    return (
        <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
                <Label htmlFor={id}>{label}</Label>
                <span className="text-xs tabular-nums text-muted-foreground">
                    {value}
                    {unit}
                </span>
            </div>
            <Slider id={id} aria-label={label} value={[value]} min={min} max={max} step={step} onValueChange={([v]) => onChange(v)} />
        </div>
    );
}
