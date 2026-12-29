"use client";

import { useEffect, useId, useRef, useState, type ComponentType, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
    Circle,
    Highlighter,
    ImagePlus,
    Minus,
    MousePointer2,
    PenLine,
    Pencil,
    Signature,
    Square,
    StickyNote,
    Trash2,
    Type,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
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
    { tool: "select", label: "Select", icon: MousePointer2 },
    { tool: "text", label: "Text", icon: Type },
    { tool: "note", label: "Note", icon: StickyNote },
    { tool: "highlight", label: "Highlight", icon: Highlighter },
    { tool: "rect", label: "Rectangle", icon: Square },
    { tool: "ellipse", label: "Ellipse", icon: Circle },
    { tool: "line", label: "Line", icon: Minus },
    { tool: "ink", label: "Draw", icon: PenLine },
    { tool: "image", label: "Signature", icon: Signature },
];

export type EditorImage = { url: string; aspect: number; label: string };

export type StampPreview = { stamp: Stamp; text: string };

type Pt = [number, number];
type TextOverlay = Extract<Overlay, { kind: "text" }>;
/** Text being typed on the page. `id` is null until new text is committed. */
type Editing = { id: string | null; x: number; y: number; value: string };
type Press = { overlay: Overlay | null; from: Pt; clientX: number; clientY: number; moved: boolean };
type Draft = { kind: Tool; start: Pt; end: Pt; points: Pt[] };

const DEFAULT_COLOR: Partial<Record<Tool, string>> = { highlight: "#ffe14d", note: "#f5b400", text: "#111111", ink: "#1d3fbb", image: "#000000" };

const FONT = "Helvetica, Arial, sans-serif";
/** Tools that draw by dragging; the others place on a tap so a swipe can scroll the page. */
const DRAG_TOOLS: Tool[] = ["highlight", "rect", "ellipse", "line", "ink"];

let measure: CanvasRenderingContext2D | null = null;
/** Approximate Helvetica width for previews; the saved PDF uses exact font metrics. */
export function textWidth(text: string, size: number) {
    measure ??= document.createElement("canvas").getContext("2d");
    if (!measure) return text.length * size * 0.5;
    measure.font = `${size}px ${FONT}`;
    return measure.measureText(text).width;
}

/** How far to move a text box with 1.2 line height so its first baseline sits where the page draws it, in em. */
function baselineShift() {
    textWidth("", 100);
    const m = measure?.measureText("x");
    return m ? 0.78 - 0.6 - (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 200 : 0;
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
    const surface = useRef<HTMLDivElement>(null);
    const svg = useRef<SVGSVGElement>(null);
    const [width, setWidth] = useState(0);
    const [tool, setTool] = useState<Tool>(tools[0] ?? "select");
    const [colors, setColors] = useState<Partial<Record<Tool, string>>>({});
    const [textSize, setTextSize] = useState(14);
    const [thickness, setThickness] = useState(2);
    const [fill, setFill] = useState(false);
    const [editing, setEditing] = useState<Editing | null>(null);
    const [freshNote, setFreshNote] = useState<string | null>(null);
    const [imageId, setImageId] = useState<string | null>(null);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [draft, setDraft] = useState<Draft | null>(null);
    const textBox = useRef<HTMLTextAreaElement>(null);
    /** Overlay under the pointer, set by the overlay just before the surface handles the same press. */
    const hit = useRef<Overlay | null>(null);
    const press = useRef<Press | null>(null);
    const drag = useRef<Press | null>(null);
    const lastTap = useRef({ id: "", at: 0 });
    /** Style control in use, so one slider drag or typing session is one undo step. */
    const lastPatch = useRef<string | null>(null);

    const page = source.pages[item.index];
    const T = normalizeRotation(page.rotate + item.rotation);
    const view = viewSize(page.box, T);
    const scale = width / view.width;
    const selected = overlays.find((o) => o.id === selectedId) ?? null;
    /** What the style controls act on: the text being typed, the selected item or the active tool. */
    const styled: Tool = editing ? "text" : selected ? selected.kind : tool;
    const color = colors[styled] ?? DEFAULT_COLOR[styled] ?? "#d62828";
    const imageKeys = Object.keys(images);
    const activeImage = imageId && images[imageId] ? imageId : imageKeys.at(-1) ?? null;

    useEffect(() => {
        const el = surface.current;
        if (!el) return;
        const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.min(900, Math.floor(entry.contentRect.width)))));
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    // Buttons and page taps do not take focus on iOS, so end typing explicitly on any press outside the box.
    const typing = editing !== null;
    useEffect(() => {
        if (!typing) return;
        const away = (e: PointerEvent) => {
            if (e.target !== textBox.current) textBox.current?.blur();
        };
        document.addEventListener("pointerdown", away);
        return () => document.removeEventListener("pointerdown", away);
    }, [typing]);

    // Dragging an item must not scroll the page; everywhere else on the surface a swipe does.
    useEffect(() => {
        const el = svg.current;
        if (!el) return;
        const hold = (e: TouchEvent) => {
            if (drag.current) e.preventDefault();
        };
        el.addEventListener("touchmove", hold, { passive: false });
        return () => el.removeEventListener("touchmove", hold);
    }, [width]);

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

    /** Adds an item and selects it, ready to be moved. */
    const place = (o: Overlay) => {
        onChange([...overlays, o]);
        setTool("select");
        setSelectedId(o.id);
    };

    const update = (patch: Partial<Overlay>) => {
        if (!selected) return;
        const key = `${selected.id}:${Object.keys(patch)}`;
        onChange(overlays.map((o) => (o.id === selected.id ? ({ ...o, ...patch } as Overlay) : o)), lastPatch.current === key);
        lastPatch.current = key;
    };

    const removeSelected = () => {
        onChange(overlays.filter((o) => o.id !== selectedId));
        setSelectedId(null);
    };

    const editText = (o: TextOverlay) => {
        setSelectedId(o.id);
        setEditing({ id: o.id, x: o.x, y: o.y, value: o.text });
    };

    const finishText = () => {
        if (!editing) return;
        setEditing(null);
        const { id, x, y, value } = editing;
        const old = overlays.find((o) => o.id === id);
        if (old?.kind === "text") {
            setTool("select");
            if (!value.trim()) removeSelected();
            else if (value !== old.text) onChange(overlays.map((o) => (o.id === id ? { ...old, text: value } : o)));
        } else if (value.trim()) {
            place({ ...base, id: newId("o"), kind: "text", x, y, text: value, size: textSize });
        }
    };

    const onDown = (e: ReactPointerEvent<SVGSVGElement>) => {
        const overlay = hit.current;
        hit.current = null;
        press.current = null;
        // The press that ends typing does nothing else.
        if (e.button !== 0 || editing) return;
        const p = point(e);
        press.current = { overlay, from: p, clientX: e.clientX, clientY: e.clientY, moved: false };
        if (tool === "select" && overlay) {
            svg.current?.setPointerCapture(e.pointerId);
            setSelectedId(overlay.id);
            drag.current = press.current;
        } else if (DRAG_TOOLS.includes(tool)) {
            svg.current?.setPointerCapture(e.pointerId);
            setDraft({ kind: tool, start: p, end: p, points: [p] });
        }
    };

    // Browsers only send a click for a tap, never for a swipe that scrolled.
    const onClick = (e: ReactMouseEvent<SVGSVGElement>) => {
        const pressed = press.current;
        press.current = null;
        if (!pressed) return;
        const { overlay, from: p } = pressed;
        if (tool === "select") {
            if (!overlay) return setSelectedId(null);
            const again = lastTap.current.id === overlay.id && e.timeStamp - lastTap.current.at < 400;
            lastTap.current = { id: pressed.moved ? "" : overlay.id, at: e.timeStamp };
            if (again && !pressed.moved && overlay.kind === "text") editText(overlay);
        } else if (tool === "text") {
            if (overlay?.kind === "text") editText(overlay);
            else setEditing({ id: null, x: p[0], y: Math.max(0, p[1] - textSize / 2), value: "" });
        } else if (tool === "note") {
            const id = newId("o");
            setFreshNote(id);
            place({ ...base, id, kind: "note", x: p[0], y: p[1], text: "Note" });
        } else if (tool === "image") {
            if (!activeImage) return onAddImage?.();
            const w = Math.min(160, view.width * 0.4);
            const h = w / images[activeImage].aspect;
            place({ ...base, color: hexToColor("#000000"), id: newId("o"), kind: "image", x: p[0] - w / 2, y: p[1] - h / 2, width: w, height: h, image: activeImage });
        }
    };

    const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
        if (drag.current) {
            const p = point(e);
            const { overlay: original, from, clientX, clientY, moved } = drag.current;
            if (!original || (!moved && Math.hypot(e.clientX - clientX, e.clientY - clientY) < 4)) return;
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
        const draw = (o: Overlay) => onChange([...overlays, o]);
        const [x1, y1] = draft.start;
        const [x2, y2] = draft.end;
        const rect = { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
        if (draft.kind === "ink") {
            if (draft.points.length > 1) draw({ ...base, id: newId("o"), kind: "ink", points: draft.points, thickness });
        } else if (draft.kind === "line") {
            if (Math.hypot(x2 - x1, y2 - y1) > 3) draw({ ...base, id: newId("o"), kind: "line", x1, y1, x2, y2, thickness });
        } else if ((draft.kind === "highlight" || draft.kind === "rect" || draft.kind === "ellipse") && rect.width > 3 && rect.height > 3) {
            draw({
                ...base, id: newId("o"), kind: draft.kind, ...rect,
                fill: draft.kind === "highlight" ? true : fill,
                opacity: draft.kind === "highlight" ? 0.4 : 1,
            });
        }
    };

    const hex = (o: Overlay) => colorToHex(o.color);

    const renderOverlay = (o: Overlay) => {
        const isSel = o.id === selectedId;
        const common = {
            onPointerDown: () => {
                hit.current = o;
            },
            style: { cursor: tool === "select" ? "move" : undefined },
        };
        const angle = T - o.viewRotation;
        switch (o.kind) {
            case "text": {
                if (o.id === editing?.id) return null;
                const [x, y] = toView(o, o.x, o.y);
                const lines = o.text.split("\n");
                const w = Math.max(...lines.map((l) => textWidth(l, o.size)));
                return (
                    <g key={o.id} transform={`translate(${x} ${y}) rotate(${angle})`} {...common}>
                        <rect width={w} height={o.size * (lines.length * 1.2 - 0.2)} fill="transparent" stroke={isSel ? "#2563eb" : "none"} strokeDasharray="3 2" strokeWidth={1 / scale} />
                        {lines.map((line, i) => (
                            <text key={i} y={o.size * (0.78 + i * 1.2)} fontSize={o.size} fontFamily={FONT} fill={hex(o)} opacity={o.opacity} style={{ whiteSpace: "pre" }}>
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
                fontFamily={FONT}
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
            <div className={cn(stage, "min-w-0 overflow-auto p-3")}>
                <div ref={surface}>
                    {width > 0 && (
                        <PageImage source={source} index={item.index} rotation={item.rotation} width={width} lazy={false}>
                            <svg aria-label="Page preview" viewBox={`0 0 ${view.width} ${view.height}`} className="pointer-events-none absolute inset-0 size-full">
                                {overlays.map((o) => renderOverlay(o))}
                                {stamps.map((s) => renderStamp(s))}
                            </svg>
                        </PageImage>
                    )}
                </div>
            </div>
        );
    }

    const renderTextBox = () => {
        if (!editing) return null;
        const old = selected?.kind === "text" && selected.id === editing.id ? selected : null;
        const [x, y] = old ? toView(old, old.x, old.y) : [editing.x, editing.y];
        // Set at 16px and scaled to size: iOS zooms the whole page into any smaller input.
        const zoom = ((old?.size ?? textSize) * scale) / 16;
        return (
            <textarea
                ref={textBox}
                autoFocus
                aria-label="Text on the page"
                placeholder="Type here"
                wrap="off"
                rows={editing.value.split("\n").length}
                value={editing.value}
                onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
                onKeyDown={(e) => e.key === "Escape" && e.currentTarget.blur()}
                onBlur={(e) => {
                    // Switching to another window also blurs, but keeps the box as the active element.
                    if (document.activeElement !== e.currentTarget) finishText();
                }}
                className="absolute top-0 left-0 block origin-top-left scroll-mt-44 resize-none overflow-hidden border-0 bg-transparent p-0 whitespace-pre outline-2 outline-offset-2 outline-[#2563eb] placeholder:text-neutral-500"
                style={{
                    fontFamily: FONT,
                    fontSize: 16,
                    lineHeight: 1.2,
                    color: old ? colorToHex(old.color) : color,
                    opacity: old?.opacity,
                    width: Math.max(...(editing.value || "Type here").split("\n").map((l) => textWidth(l, 16))) + 4,
                    transform: `translate(${x * scale}px, ${y * scale}px) rotate(${old ? T - old.viewRotation : 0}deg) scale(${zoom}) translateY(${baselineShift()}em)`,
                }}
            />
        );
    };

    const label = TOOLS.find((t) => t.tool === styled)!.label;

    return (
        <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_15rem]">
            {/* Below lg the options stay one fixed-height row, so selecting an item never shifts the page under the finger. */}
            <aside
                className={cn(panel, "sticky top-16 z-20 flex flex-col gap-1.5 p-1.5 text-sm sm:p-1.5 lg:order-last lg:gap-4 lg:self-start lg:p-4")}
                aria-label="Drawing tools"
                onPointerDownCapture={() => {
                    lastPatch.current = null;
                }}
                onFocusCapture={() => {
                    lastPatch.current = null;
                }}
            >
                <div role="toolbar" aria-label="Tools" className="flex lg:grid lg:grid-cols-2 lg:gap-1">
                    {TOOLS.filter((t) => tools.includes(t.tool)).map((t) => (
                        <Button
                            key={t.tool}
                            variant={tool === t.tool ? "default" : "ghost"}
                            className="min-w-0 flex-1 px-0 lg:justify-start lg:px-2"
                            title={t.label}
                            aria-label={t.label}
                            aria-pressed={tool === t.tool}
                            onClick={() => {
                                setTool(t.tool);
                                setSelectedId(null);
                            }}
                        >
                            <t.icon />
                            <span className="hidden lg:inline">{t.label}</span>
                        </Button>
                    ))}
                </div>

                <div className="flex h-12 items-center gap-2.5 overflow-x-auto px-1 *:shrink-0 lg:h-auto lg:flex-col lg:items-stretch lg:gap-3 lg:overflow-visible lg:border-t lg:px-0 lg:pt-3">
                    <p className="font-semibold">
                        {label}
                        {selected && <span className="max-lg:sr-only"> selected</span>}
                    </p>

                    {!selected && !editing && (tool === "select" || tool === "text" || tool === "note" || (tool === "image" && imageKeys.length > 0)) && (
                        <p className={cn("text-xs text-muted-foreground", tool === "image" && "max-lg:hidden")}>
                            {tool === "select" ? "Tap an item to move or change it." : tool === "text" ? "Tap the page and type." : "Tap the page to place it."}
                        </p>
                    )}

                    {selected?.kind === "text" && !editing && (
                        <Button variant="outline" size="sm" onClick={() => editText(selected)}>
                            <Pencil />
                            Edit
                        </Button>
                    )}
                    {selected?.kind === "note" && (
                        <Textarea
                            key={selected.id}
                            aria-label="Note text"
                            rows={1}
                            autoFocus={selected.id === freshNote}
                            onFocus={(e) => {
                                if (selected.id === freshNote) e.currentTarget.select();
                                setFreshNote(null);
                            }}
                            value={selected.text}
                            onChange={(e) => update({ text: e.target.value })}
                            className="h-9 min-h-0 w-36 lg:h-20 lg:w-full"
                        />
                    )}

                    {styled !== "select" && styled !== "image" && (
                        <div key="color" className="flex items-center gap-2">
                            <Label htmlFor={`${ids}-color`} className="max-lg:sr-only">Color</Label>
                            <input
                                id={`${ids}-color`}
                                type="color"
                                value={selected ? colorToHex(selected.color) : color}
                                onChange={(e) => (selected ? update({ color: hexToColor(e.target.value) }) : setColors({ ...colors, [styled]: e.target.value }))}
                                className="h-8 w-10 cursor-pointer rounded-md border bg-transparent"
                            />
                        </div>
                    )}
                    {styled === "text" && (
                        <div key="size" className="w-24 lg:w-auto">
                            <Range label="Size" value={selected?.kind === "text" ? selected.size : textSize} min={6} max={72} onChange={(size) => (selected ? update({ size }) : setTextSize(size))} unit="pt" />
                        </div>
                    )}
                    {!selected && (styled === "ink" || styled === "line") && (
                        <div className="w-28 lg:w-auto">
                            <Range label="Thickness" value={thickness} min={0.5} max={12} step={0.5} onChange={setThickness} unit="pt" />
                        </div>
                    )}
                    {!selected && (styled === "rect" || styled === "ellipse") && (
                        <div className="flex items-center gap-2">
                            <Switch id={`${ids}-fill`} checked={fill} onCheckedChange={setFill} />
                            <Label htmlFor={`${ids}-fill`}>Filled</Label>
                        </div>
                    )}

                    {tool === "image" && (
                        <>
                            {imageKeys.map((key) => (
                                <button
                                    key={key}
                                    type="button"
                                    aria-label={`Use ${images[key].label}`}
                                    aria-pressed={key === activeImage}
                                    onClick={() => setImageId(key)}
                                    className={cn("h-9 w-20 border bg-white p-1 lg:h-12 lg:w-24", key === activeImage && "border-primary ring-1 ring-primary ring-inset")}
                                >
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={images[key].url} alt="" className="size-full object-contain" />
                                </button>
                            ))}
                            {onAddImage && (
                                <Button variant="outline" size="sm" onClick={onAddImage}>
                                    <ImagePlus />
                                    {imageKeys.length ? "Add another" : "Create signature"}
                                </Button>
                            )}
                        </>
                    )}
                    {selected?.kind === "image" && (
                        <div className="w-24 lg:w-auto">
                            <Range
                                label="Width"
                                value={Math.round(selected.width)}
                                min={20}
                                max={Math.round(view.width)}
                                onChange={(w) => update({ width: w, height: (w * selected.height) / selected.width })}
                                unit="pt"
                            />
                        </div>
                    )}
                    {selected && (
                        <>
                            <Button variant="destructive" size="sm" onClick={removeSelected} aria-label="Remove" className="lg:order-last">
                                <Trash2 />
                                <span className="hidden lg:inline">Remove</span>
                            </Button>
                            <div className="w-24 lg:w-auto">
                                <Range label="Opacity" value={Math.round(selected.opacity * 100)} min={10} max={100} onChange={(v) => update({ opacity: v / 100 })} unit="%" />
                            </div>
                        </>
                    )}
                </div>
                <p className="hidden text-xs text-muted-foreground lg:block">
                    {overlays.length ? `${overlays.length} item${overlays.length === 1 ? "" : "s"} on this page.` : "Nothing added to this page yet."} Items stay vector in the saved PDF.
                </p>
            </aside>

            <div className={cn(stage, "min-w-0 self-start overflow-auto p-3 max-lg:self-stretch")}>
                <div ref={surface}>
                    {width > 0 && (
                        <PageImage source={source} index={item.index} rotation={item.rotation} width={width} lazy={false}>
                            <svg
                                ref={svg}
                                aria-label="Page editing surface"
                                viewBox={`0 0 ${view.width} ${view.height}`}
                                className={cn(
                                    "absolute inset-0 size-full",
                                    DRAG_TOOLS.includes(tool) ? "touch-none" : "touch-manipulation",
                                    tool === "select" ? "cursor-default" : "cursor-crosshair",
                                )}
                                onPointerDown={onDown}
                                onPointerMove={onMove}
                                onPointerUp={onUp}
                                onPointerCancel={onUp}
                                onClick={onClick}
                            >
                                {stamps.map(renderStamp)}
                                {overlays.map(renderOverlay)}
                                {renderDraft()}
                            </svg>
                            {renderTextBox()}
                        </PageImage>
                    )}
                </div>
            </div>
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
