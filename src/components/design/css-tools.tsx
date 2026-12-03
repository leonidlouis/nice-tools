"use client";

import { useId, useMemo, useState, type ReactNode } from "react";
import { ArrowLeftRight, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    backgroundStyle,
    blobKeyframes,
    blobRadius,
    borderRadiusCss,
    boxShadowCss,
    buttonCss,
    buttonStates,
    cssColor,
    gradientLayer,
    layerCss,
    num,
    paletteTokens,
    SHADOW_PRESETS,
    TEXT_SHADOW_PRESETS,
    textShadowCss,
    type ButtonSettings,
    type Corner,
    type GradientSettings,
    type Radius,
    type ShadowLayer,
    type TextShadowLayer,
} from "@/lib/design-wave-4";
import { context2d, exportPng, makeCanvas, paintBackground } from "@/lib/design-wave-4-graphics";
import {
    CodeOutput,
    ColorControl,
    Group,
    Notice,
    NumberControl,
    PngExport,
    PreviewBox,
    Segmented,
    SeedControl,
    SelectControl,
    SURFACES,
    SwitchControl,
    TextControl,
    TokenOutput,
    ToolLayout,
    type Surface,
} from "./shared";

/** Render a CSS background model to a verified PNG. */
export async function backgroundPng(bg: Parameters<typeof paintBackground>[1], width: number, height: number) {
    const canvas = makeCanvas(width, height);
    paintBackground(context2d(canvas), bg, canvas.width, canvas.height);
    return exportPng(canvas);
}

function ExportSize({ width, height, onChange }: { width: number; height: number; onChange: (size: { width: number; height: number }) => void }) {
    return (
        <div className="grid grid-cols-2 gap-3">
            <NumberControl label="Export width" unit="px" value={width} min={16} max={4096} slider={false} onChange={(v) => onChange({ width: Math.round(v), height })} />
            <NumberControl label="Export height" unit="px" value={height} min={16} max={4096} slider={false} onChange={(v) => onChange({ width, height: Math.round(v) })} />
        </div>
    );
}

// ------------------------------------------------------------------ gradient

const GRADIENT_PRESETS: Record<string, GradientSettings["stops"]> = {
    Lagoon: [
        { color: "#0f766e", at: 0 },
        { color: "#2dd4bf", at: 100 },
    ],
    Sunset: [
        { color: "#f97316", at: 0 },
        { color: "#ec4899", at: 50 },
        { color: "#8b5cf6", at: 100 },
    ],
    Dusk: [
        { color: "#0f172a", at: 0 },
        { color: "#334155", at: 60 },
        { color: "#94a3b8", at: 100 },
    ],
    Meadow: [
        { color: "#fef08a", at: 0 },
        { color: "#4ade80", at: 100 },
    ],
};

export function GradientTool() {
    const [g, setG] = useState<GradientSettings>({ kind: "linear", angle: 135, shape: "circle", at: [50, 50], stops: GRADIENT_PRESETS.Lagoon });
    const [size, setSize] = useState({ width: 1600, height: 900 });
    const change = (patch: Partial<GradientSettings>) => setG((v) => ({ ...v, ...patch }));
    const setStop = (i: number, patch: Partial<GradientSettings["stops"][number]>) => change({ stops: g.stops.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
    const bg = { color: "#ffffff", layers: [gradientLayer(g)] };
    const css = `background: ${layerCss(bg.layers[0])};`;
    return (
        <ToolLayout
            controls={
                <>
                    <Segmented
                        label="Type"
                        value={g.kind}
                        options={[
                            { value: "linear", label: "Linear" },
                            { value: "radial", label: "Radial" },
                            { value: "conic", label: "Conic" },
                        ]}
                        onChange={(kind) => change({ kind })}
                    />
                    {g.kind !== "radial" && <NumberControl label={g.kind === "conic" ? "Start angle" : "Angle"} unit="deg" value={g.angle} min={0} max={360} onChange={(angle) => change({ angle })} />}
                    {g.kind === "radial" && (
                        <Segmented
                            label="Shape"
                            value={g.shape}
                            options={[
                                { value: "circle", label: "Circle" },
                                { value: "ellipse", label: "Ellipse" },
                            ]}
                            onChange={(shape) => change({ shape })}
                        />
                    )}
                    {g.kind !== "linear" && (
                        <div className="grid grid-cols-2 gap-3">
                            <NumberControl label="Center X" unit="%" value={g.at[0]} min={0} max={100} onChange={(x) => change({ at: [x, g.at[1]] })} />
                            <NumberControl label="Center Y" unit="%" value={g.at[1]} min={0} max={100} onChange={(y) => change({ at: [g.at[0], y] })} />
                        </div>
                    )}
                    <Group
                        title={`Color stops (${g.stops.length})`}
                        actions={
                            <span className="flex gap-1">
                                <Button variant="ghost" size="xs" onClick={() => change({ stops: g.stops.map((s) => ({ ...s, at: 100 - s.at })) })}>
                                    <ArrowLeftRight />
                                    Reverse
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="xs"
                                    disabled={g.stops.length >= 8}
                                    onClick={() => change({ stops: [...g.stops, { color: g.stops[g.stops.length - 1].color, at: 100 }] })}
                                >
                                    <Plus />
                                    Add
                                </Button>
                            </span>
                        }
                    >
                        {g.stops.map((stop, i) => (
                            <div key={i} className="grid grid-cols-[1fr_auto] items-end gap-2 border-b pb-3 last:border-0 last:pb-0">
                                <div className="grid gap-2 sm:grid-cols-2">
                                    <ColorControl label={`Stop ${i + 1}`} value={stop.color} onChange={(color) => setStop(i, { color })} />
                                    <NumberControl label="Position" unit="%" value={stop.at} min={0} max={100} onChange={(at) => setStop(i, { at })} />
                                </div>
                                <Button variant="ghost" size="icon-sm" aria-label={`Remove stop ${i + 1}`} disabled={g.stops.length <= 2} onClick={() => change({ stops: g.stops.filter((_, k) => k !== i) })}>
                                    <Trash2 />
                                </Button>
                            </div>
                        ))}
                    </Group>
                    <div className="flex flex-wrap gap-2">
                        {Object.entries(GRADIENT_PRESETS).map(([name, stops]) => (
                            <Button key={name} variant="outline" size="sm" onClick={() => change({ stops })}>
                                <span aria-hidden className="size-3 border" style={backgroundStyle({ color: "#fff", layers: [gradientLayer({ ...g, kind: "linear", angle: 90, stops })] })} />
                                {name}
                            </Button>
                        ))}
                    </div>
                    <ExportSize width={size.width} height={size.height} onChange={setSize} />
                </>
            }
            preview={
                <>
                    <div role="img" aria-label="Gradient preview" className="aspect-video w-full border" style={backgroundStyle(bg)} />
                    <PngExport filename={`gradient-${size.width}x${size.height}.png`} render={() => backgroundPng(bg, size.width, size.height)} />
                    <CodeOutput code={css} filename="gradient.css" />
                    <TokenOutput name="gradient-palette" sets={[paletteTokens(g.stops.map((s) => s.color))]} />
                </>
            }
        />
    );
}

// ------------------------------------------------------------------ shadows

function ShadowLayers<T extends { x: number; y: number; blur: number; color: string; opacity: number }>({
    layers,
    onChange,
    make,
    extra,
}: {
    layers: T[];
    onChange: (layers: T[]) => void;
    make: () => T;
    extra?: (layer: T, set: (patch: Partial<T>) => void) => ReactNode;
}) {
    const set = (i: number, patch: Partial<T>) => onChange(layers.map((l, k) => (k === i ? { ...l, ...patch } : l)));
    return (
        <>
            {layers.map((layer, i) => (
                <Group
                    key={i}
                    title={`Layer ${i + 1}`}
                    actions={
                        <Button variant="ghost" size="xs" disabled={layers.length <= 1} onClick={() => onChange(layers.filter((_, k) => k !== i))}>
                            <Trash2 />
                            Remove
                        </Button>
                    }
                >
                    <div className="grid gap-3 sm:grid-cols-2">
                        <NumberControl label="X offset" unit="px" value={layer.x} min={-100} max={100} onChange={(x) => set(i, { x } as Partial<T>)} />
                        <NumberControl label="Y offset" unit="px" value={layer.y} min={-100} max={100} onChange={(y) => set(i, { y } as Partial<T>)} />
                        <NumberControl label="Blur" unit="px" value={layer.blur} min={0} max={150} onChange={(blur) => set(i, { blur } as Partial<T>)} />
                        {extra?.(layer, (patch) => set(i, patch))}
                        <ColorControl label="Color" value={layer.color} onChange={(color) => set(i, { color } as Partial<T>)} />
                        <NumberControl label="Opacity" unit="%" value={Math.round(layer.opacity * 100)} min={0} max={100} onChange={(o) => set(i, { opacity: o / 100 } as Partial<T>)} />
                    </div>
                </Group>
            ))}
            <Button variant="outline" disabled={layers.length >= 6} onClick={() => onChange([...layers, make()])}>
                <Plus />
                Add layer
            </Button>
        </>
    );
}

export function ShadowTool() {
    const [layers, setLayers] = useState<ShadowLayer[]>(SHADOW_PRESETS.Raised);
    const [box, setBox] = useState({ color: "#ffffff", radius: 12 });
    const [surface, setSurface] = useState<Surface>("light");
    const value = boxShadowCss(layers);
    return (
        <ToolLayout
            controls={
                <>
                    <div className="flex flex-wrap gap-2">
                        {Object.entries(SHADOW_PRESETS).map(([name, preset]) => (
                            <Button key={name} variant="outline" size="sm" onClick={() => setLayers(preset)}>
                                {name}
                            </Button>
                        ))}
                    </div>
                    <ShadowLayers
                        layers={layers}
                        onChange={setLayers}
                        make={() => ({ x: 0, y: 8, blur: 24, spread: 0, color: "#000000", opacity: 0.15, inset: false })}
                        extra={(layer, set) => (
                            <>
                                <NumberControl label="Spread" unit="px" value={layer.spread} min={-50} max={50} onChange={(spread) => set({ spread })} />
                                <div className="sm:col-span-2">
                                    <SwitchControl label="Inset" checked={layer.inset} onChange={(inset) => set({ inset })} />
                                </div>
                            </>
                        )}
                    />
                    <Group title="Preview box">
                        <ColorControl label="Box color" value={box.color} onChange={(color) => setBox((b) => ({ ...b, color }))} />
                        <NumberControl label="Corner radius" unit="px" value={box.radius} min={0} max={80} onChange={(radius) => setBox((b) => ({ ...b, radius }))} />
                    </Group>
                </>
            }
            preview={
                <>
                    <Segmented label="Background" value={surface} options={SURFACES} onChange={setSurface} />
                    <PreviewBox surface={surface} label="Box shadow preview">
                        <div className="size-40 sm:size-48" style={{ background: cssColor(box.color), borderRadius: box.radius, boxShadow: value }} />
                    </PreviewBox>
                    <CodeOutput code={`box-shadow: ${value};`} filename="box-shadow.css" />
                    <TokenOutput name="shadow" sets={[{ namespace: "shadow", tokens: [{ name: "custom", css: value }] }]} />
                </>
            }
        />
    );
}

export function TextShadowTool() {
    const [layers, setLayers] = useState<TextShadowLayer[]>(TEXT_SHADOW_PRESETS.Retro);
    const [text, setText] = useState("Nice Tools");
    const [style, setStyle] = useState({ size: 72, weight: 800, color: "#0f172a" });
    const [surface, setSurface] = useState<Surface>("light");
    const value = textShadowCss(layers);
    return (
        <ToolLayout
            controls={
                <>
                    <div className="flex flex-wrap gap-2">
                        {Object.entries(TEXT_SHADOW_PRESETS).map(([name, preset]) => (
                            <Button key={name} variant="outline" size="sm" onClick={() => setLayers(preset)}>
                                {name}
                            </Button>
                        ))}
                    </div>
                    <TextControl label="Preview text" value={text} onChange={setText} />
                    <div className="grid gap-3 sm:grid-cols-2">
                        <NumberControl label="Font size" unit="px" value={style.size} min={12} max={160} onChange={(size) => setStyle((s) => ({ ...s, size }))} />
                        <NumberControl label="Font weight" value={style.weight} min={100} max={900} step={100} onChange={(weight) => setStyle((s) => ({ ...s, weight }))} />
                    </div>
                    <ColorControl label="Text color" value={style.color} onChange={(color) => setStyle((s) => ({ ...s, color }))} />
                    <ShadowLayers layers={layers} onChange={setLayers} make={() => ({ x: 2, y: 2, blur: 4, color: "#000000", opacity: 0.3 })} />
                </>
            }
            preview={
                <>
                    <Segmented label="Background" value={surface} options={SURFACES} onChange={setSurface} />
                    <PreviewBox surface={surface} label="Text shadow preview">
                        <p className="max-w-full text-center leading-tight break-words" style={{ fontSize: `clamp(24px, 10vw, ${style.size}px)`, fontWeight: style.weight, color: cssColor(style.color), textShadow: value }}>
                            {text || "Preview"}
                        </p>
                    </PreviewBox>
                    <CodeOutput code={`text-shadow: ${value};`} filename="text-shadow.css" />
                </>
            }
        />
    );
}

// ------------------------------------------------------------------ border radius

type RadiusMode = "all" | "corners" | "elliptical";
const CORNER_NAMES = ["Top left", "Top right", "Bottom right", "Bottom left"];

export function RadiusTool() {
    const [mode, setMode] = useState<RadiusMode>("corners");
    const [radius, setRadius] = useState<Radius>({ unit: "px", corners: [{ x: 32, y: 32 }, { x: 8, y: 8 }, { x: 32, y: 32 }, { x: 8, y: 8 }] });
    const [box, setBox] = useState({ width: 240, height: 160, color: "#0d9488" });
    const max = radius.unit === "%" ? 100 : 200;
    const setCorner = (i: number, patch: Partial<Corner>) =>
        setRadius((r) => ({
            ...r,
            corners: r.corners.map((c, k) => {
                if (mode === "all" || k === i) {
                    const next = { ...c, ...patch };
                    return mode === "elliptical" ? next : { x: patch.x ?? patch.y ?? next.x, y: patch.x ?? patch.y ?? next.y };
                }
                return c;
            }) as Radius["corners"],
        }));
    const value = borderRadiusCss(radius);
    return (
        <ToolLayout
            controls={
                <>
                    <Segmented
                        label="Mode"
                        value={mode}
                        options={[
                            { value: "all", label: "All corners" },
                            { value: "corners", label: "Per corner" },
                            { value: "elliptical", label: "Elliptical" },
                        ]}
                        onChange={(m) => {
                            setMode(m);
                            if (m === "all") setRadius((r) => ({ ...r, corners: r.corners.map(() => ({ ...r.corners[0], y: r.corners[0].x })) as Radius["corners"] }));
                        }}
                    />
                    <Segmented
                        label="Unit"
                        value={radius.unit}
                        options={[
                            { value: "px", label: "px" },
                            { value: "%", label: "%" },
                        ]}
                        onChange={(unit) => setRadius((r) => ({ unit, corners: r.corners.map((c) => ({ x: Math.min(c.x, unit === "%" ? 50 : c.x), y: Math.min(c.y, unit === "%" ? 50 : c.y) })) as Radius["corners"] }))}
                    />
                    {(mode === "all" ? [0] : [0, 1, 2, 3]).map((i) => (
                        <Group key={i} title={mode === "all" ? "Radius" : CORNER_NAMES[i]}>
                            <NumberControl label={mode === "elliptical" ? "Horizontal" : "Radius"} unit={radius.unit} value={radius.corners[i].x} min={0} max={max} onChange={(x) => setCorner(i, { x })} />
                            {mode === "elliptical" && <NumberControl label="Vertical" unit={radius.unit} value={radius.corners[i].y} min={0} max={max} onChange={(y) => setCorner(i, { y })} />}
                        </Group>
                    ))}
                    <Group title="Preview box">
                        <div className="grid grid-cols-2 gap-3">
                            <NumberControl label="Width" unit="px" value={box.width} min={40} max={480} slider={false} onChange={(width) => setBox((b) => ({ ...b, width }))} />
                            <NumberControl label="Height" unit="px" value={box.height} min={40} max={480} slider={false} onChange={(height) => setBox((b) => ({ ...b, height }))} />
                        </div>
                        <ColorControl label="Fill" value={box.color} onChange={(color) => setBox((b) => ({ ...b, color }))} />
                    </Group>
                </>
            }
            preview={
                <>
                    <PreviewBox label="Border radius preview">
                        <div className="max-w-full" style={{ width: box.width, height: box.height, background: cssColor(box.color), borderRadius: value }} />
                    </PreviewBox>
                    <CodeOutput code={`border-radius: ${value};`} filename="border-radius.css" />
                    <TokenOutput name="radius" sets={[{ namespace: "radius", tokens: [{ name: "custom", css: value }] }]} />
                </>
            }
        />
    );
}

// ------------------------------------------------------------------ blob

export function BlobTool() {
    const [seed, setSeed] = useState(4127);
    const [variance, setVariance] = useState(70);
    const [size, setSize] = useState(280);
    const [colors, setColors] = useState({ from: "#2dd4bf", to: "#6366f1", gradient: true });
    const [animate, setAnimate] = useState({ on: false, duration: 8 });
    const shape = useMemo(() => blobRadius(seed, variance), [seed, variance]);
    const shapes = useMemo(() => [shape, blobRadius(seed + 1, variance), blobRadius(seed + 2, variance)], [seed, variance, shape]);
    const id = useId().replace(/[^a-z0-9]/gi, "");
    const fill = colors.gradient ? `linear-gradient(135deg, ${cssColor(colors.from)}, ${cssColor(colors.to)})` : cssColor(colors.from);
    const keyframes = blobKeyframes("blob-morph", shapes);
    const code = [
        ".blob {",
        `  width: ${size}px;`,
        "  aspect-ratio: 1;",
        `  background: ${fill};`,
        `  border-radius: ${borderRadiusCss(shape)};`,
        ...(animate.on ? [`  animation: blob-morph ${num(animate.duration, 2)}s ease-in-out infinite;`] : []),
        "}",
        ...(animate.on ? ["", keyframes, "", "@media (prefers-reduced-motion: reduce) {", "  .blob { animation: none; }", "}"] : []),
    ].join("\n");
    return (
        <ToolLayout
            controls={
                <>
                    <SeedControl seed={seed} onSeed={setSeed} />
                    <NumberControl label="Irregularity" unit="%" value={variance} min={0} max={100} onChange={setVariance} />
                    <NumberControl label="Size" unit="px" value={size} min={60} max={600} onChange={setSize} />
                    <SwitchControl label="Gradient fill" checked={colors.gradient} onChange={(gradient) => setColors((c) => ({ ...c, gradient }))} />
                    <div className="grid gap-3 sm:grid-cols-2">
                        <ColorControl label={colors.gradient ? "From" : "Fill"} value={colors.from} onChange={(from) => setColors((c) => ({ ...c, from }))} />
                        {colors.gradient && <ColorControl label="To" value={colors.to} onChange={(to) => setColors((c) => ({ ...c, to }))} />}
                    </div>
                    <SwitchControl label="Morph animation" checked={animate.on} onChange={(on) => setAnimate((a) => ({ ...a, on }))} />
                    {animate.on && <NumberControl label="Duration" unit="s" value={animate.duration} min={2} max={30} onChange={(duration) => setAnimate((a) => ({ ...a, duration }))} />}
                </>
            }
            preview={
                <>
                    {animate.on && <style>{`${keyframes.replace("blob-morph", `blob-morph-${id}`)} @media (prefers-reduced-motion: reduce){.blob-${id}{animation:none!important}}`}</style>}
                    <PreviewBox label="Blob preview">
                        <div
                            className={`blob-${id} max-w-full`}
                            style={{
                                width: size,
                                aspectRatio: "1",
                                background: fill,
                                borderRadius: borderRadiusCss(shape),
                                animation: animate.on ? `blob-morph-${id} ${animate.duration}s ease-in-out infinite` : undefined,
                            }}
                        />
                    </PreviewBox>
                    <CodeOutput code={code} filename="blob.css" />
                </>
            }
        />
    );
}

// ------------------------------------------------------------------ button

const BUTTON_DEFAULTS: ButtonSettings = {
    label: "Get started",
    background: "#0d9488",
    color: "#ffffff",
    paddingX: 20,
    paddingY: 10,
    radius: 8,
    fontSize: 16,
    fontWeight: 600,
    borderWidth: 0,
    borderColor: "#0f766e",
    shadow: "sm",
    hover: "darken",
    uppercase: false,
};

export function ButtonTool() {
    const [s, setS] = useState<ButtonSettings>(BUTTON_DEFAULTS);
    const [surface, setSurface] = useState<Surface>("light");
    const change = (patch: Partial<ButtonSettings>) => setS((v) => ({ ...v, ...patch }));
    const id = useId().replace(/[^a-z0-9]/gi, "");
    const states = buttonStates(s);
    const previewCss = buttonCss(s, `preview-${id}`);
    const label = s.label.trim() || "Button";
    const aa = s.fontSize >= 24 || (s.fontSize >= 18.66 && s.fontWeight >= 700) ? 3 : 4.5;
    return (
        <ToolLayout
            controls={
                <>
                    <TextControl label="Label" value={s.label} onChange={(label) => change({ label })} />
                    <div className="grid gap-3 sm:grid-cols-2">
                        <ColorControl label="Background" value={s.background} onChange={(background) => change({ background })} />
                        <ColorControl label="Text" value={s.color} onChange={(color) => change({ color })} />
                        <NumberControl label="Padding X" unit="px" value={s.paddingX} min={0} max={64} onChange={(paddingX) => change({ paddingX })} />
                        <NumberControl label="Padding Y" unit="px" value={s.paddingY} min={0} max={40} onChange={(paddingY) => change({ paddingY })} />
                        <NumberControl label="Corner radius" unit="px" value={s.radius} min={0} max={40} onChange={(radius) => change({ radius })} />
                        <NumberControl label="Font size" unit="px" value={s.fontSize} min={10} max={32} onChange={(fontSize) => change({ fontSize })} />
                        <NumberControl label="Font weight" value={s.fontWeight} min={100} max={900} step={100} onChange={(fontWeight) => change({ fontWeight })} />
                        <NumberControl label="Border" unit="px" value={s.borderWidth} min={0} max={8} onChange={(borderWidth) => change({ borderWidth })} />
                    </div>
                    {s.borderWidth > 0 && <ColorControl label="Border color" value={s.borderColor} onChange={(borderColor) => change({ borderColor })} />}
                    <SelectControl
                        label="Shadow"
                        value={s.shadow}
                        options={[
                            { value: "none", label: "None" },
                            { value: "sm", label: "Small" },
                            { value: "md", label: "Medium" },
                            { value: "lg", label: "Large" },
                        ]}
                        onChange={(shadow) => change({ shadow })}
                    />
                    <Segmented
                        label="Hover"
                        value={s.hover}
                        options={[
                            { value: "darken", label: "Darken" },
                            { value: "lighten", label: "Lighten" },
                            { value: "lift", label: "Lift" },
                        ]}
                        onChange={(hover) => change({ hover })}
                    />
                    <SwitchControl label="Uppercase" checked={s.uppercase} onChange={(uppercase) => change({ uppercase })} />
                </>
            }
            preview={
                <>
                    <style>{previewCss}</style>
                    <Segmented label="Background" value={surface} options={SURFACES} onChange={setSurface} />
                    <PreviewBox surface={surface} label="Button preview" className="flex-col gap-4">
                        <button type="button" className={`preview-${id}`}>
                            {label}
                        </button>
                        <button type="button" className={`preview-${id}`} disabled>
                            {label}
                        </button>
                        <span className="text-[11px] opacity-70">Hover, press and Tab to the first button to see each state. The second is disabled.</span>
                    </PreviewBox>
                    <Notice tone={states.contrast < aa || states.hoverContrast < aa ? "warning" : "muted"}>
                        Text contrast {states.contrast.toFixed(2)}:1 (hover {states.hoverContrast.toFixed(2)}:1).{" "}
                        {states.contrast >= aa && states.hoverContrast >= aa ? `Meets WCAG AA (${aa}:1) at this size.` : `Below WCAG AA (${aa}:1) at this size.`}
                    </Notice>
                    <CodeOutput code={buttonCss(s)} filename="button.css" />
                    <CodeOutput title="HTML" code={`<button type="button" class="button">${label.replace(/[<>&]/g, "")}</button>`} mime="text/html" />
                </>
            }
        />
    );
}
