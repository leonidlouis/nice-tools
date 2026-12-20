"use client";

import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CheckCircle2, Download, ImageIcon, Loader2 } from "lucide-react";
import { decodeImage, formatBytes, kindLabel, rasterize, releaseEncoders, type DecodedImage, type RasterFormat } from "@/lib/image-engine";
import {
    exportSocial,
    MAX_SOCIAL_SOURCE_BYTES,
    MAX_SOCIAL_SOURCE_PIXELS,
    PALETTES,
    renderSocial,
    SOCIAL_PRESETS,
    socialPreset,
    type Fit,
    type Point,
    type SocialDesign,
    type SocialExport,
    type TextOverlay,
} from "@/lib/social-image";
import { downloadBlob } from "@/lib/download";
import { cn } from "@/lib/utils";
import { ErrorNote } from "@/components/files/shared";
import { checkerboard, ImageDrop } from "@/components/image/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { panel, stage } from "@/components/workbench";

type Mode = {
    presets: readonly string[];
    /** "on": text starts enabled; "optional": a switch adds it; "off": image only. */
    text: "on" | "optional" | "off";
    profile?: boolean;
};

const ALL = SOCIAL_PRESETS.map((p) => p.id);

const MODES: Record<string, Mode> = {
    "social-image-maker": { presets: ALL, text: "on" },
    "social-image-resizer": { presets: ALL, text: "off" },
    "instagram-post-image": { presets: ["instagram-portrait", "instagram-square"], text: "optional" },
    "instagram-story-image": { presets: ["instagram-story"], text: "optional" },
    "x-post-image": { presets: ["x-post"], text: "optional" },
    "x-header-image": { presets: ["x-header"], text: "optional" },
    "linkedin-post-image": { presets: ["linkedin-post"], text: "optional" },
    "linkedin-banner-image": { presets: ["linkedin-banner"], text: "optional" },
    "youtube-thumbnail-image": { presets: ["youtube-thumbnail", "youtube-thumbnail-hd"], text: "optional" },
    "youtube-banner-image": { presets: ["youtube-banner"], text: "optional" },
    "og-image-maker": { presets: ["og-image"], text: "on" },
    "profile-picture-maker": { presets: ["x-avatar", "profile-1024"], text: "off", profile: true },
};

export const SOCIAL_IMAGE_SLUGS = Object.keys(MODES);

type Source = { file: File; image: DecodedImage; thumb: HTMLCanvasElement };

const DEFAULT_TEXT = { headline: "Your headline goes here", body: "A short line of supporting text" };

export function SocialImageWorkspace({ slug }: { slug: string }) {
    const mode = MODES[slug];
    if (!mode) throw new Error(`No social image workspace for ${slug}.`);
    const id = useId();
    const [presetId, setPresetId] = useState(mode.presets[0]);
    const [source, setSource] = useState<Source | null>(null);
    const [fit, setFit] = useState<Fit>("cover");
    const [focus, setFocus] = useState<Point>({ x: 0.5, y: 0.5 });
    const [zoom, setZoom] = useState(1);
    const [background, setBackground] = useState(PALETTES[0].background);
    const [textOn, setTextOn] = useState(mode.text === "on");
    const [overlay, setOverlay] = useState<TextOverlay>({ ...DEFAULT_TEXT, palette: PALETTES[0], position: "center", align: "left", scrim: true });
    const [guides, setGuides] = useState(true);
    const [circle, setCircle] = useState(!!mode.profile);
    const [format, setFormat] = useState<RasterFormat>("png");
    const [quality, setQuality] = useState(90);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<(SocialExport & { key: string }) | null>(null);

    useEffect(() => () => source?.image.close(), [source]);

    const preset = socialPreset(presetId);
    const round = !!mode.profile && circle;
    const outFormat: RasterFormat = round && format === "jpeg" ? "png" : format;
    const design: SocialDesign = useMemo(
        () => ({ preset, fit, focus, zoom, background, overlay: textOn && mode.text !== "off" ? overlay : null, circle: round }),
        [preset, fit, focus, zoom, background, textOn, mode.text, overlay, round],
    );
    const deferred = useDeferredValue(design);
    // Canvases exist only in the browser; render the preview after hydration.
    const inBrowser = useSyncExternalStore(noopSubscribe, () => true, () => false);
    const canvas = useMemo(
        () => (inBrowser && (source || deferred.overlay) ? renderSocial(source?.image ?? null, deferred) : null),
        [inBrowser, source, deferred],
    );
    const key = JSON.stringify({ ...design, preset: design.preset.id, file: source?.file.name, at: source?.file.lastModified, outFormat, quality });
    const current = result?.key === key ? result : null;

    const open = async (files: File[]) => {
        const file = files[0];
        if (!file) return;
        setError("");
        if (file.size > MAX_SOCIAL_SOURCE_BYTES) return setError(`This file is ${formatBytes(file.size)}. Images can be up to ${formatBytes(MAX_SOCIAL_SOURCE_BYTES)}.`);
        try {
            const image = await decodeImage(file);
            if (image.width * image.height > MAX_SOCIAL_SOURCE_PIXELS) {
                image.close();
                throw new Error(`This image is ${image.width}×${image.height}. Images can be up to ${MAX_SOCIAL_SOURCE_PIXELS / 1e6} megapixels.`);
            }
            setSource({ file, image, thumb: rasterize(image, 480) });
            setFocus({ x: 0.5, y: 0.5 });
            setZoom(1);
        } catch (e) {
            setError(e instanceof Error ? e.message : "This image could not be opened.");
        }
    };

    const create = async () => {
        setBusy(true);
        setError("");
        try {
            const out = await exportSocial(renderSocial(source?.image ?? null, design), preset, outFormat, quality, round ? "-circle" : "");
            setResult({ ...out, key });
        } catch (e) {
            setError(e instanceof Error ? e.message : "The image could not be created.");
        } finally {
            releaseEncoders();
            setBusy(false);
        }
    };

    const patch = (p: Partial<TextOverlay>) => setOverlay((o) => ({ ...o, ...p }));
    const ready = !!source || (textOn && mode.text !== "off" && !!(overlay.headline.trim() || overlay.body.trim()));

    return (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="flex min-w-0 flex-col gap-4">
                <ImageDrop
                    id={`${slug}-input`}
                    onFiles={open}
                    multiple={false}
                    label={mode.text === "off" ? "Drop an image" : "Drop a background image (optional)"}
                    hint="JPEG, PNG, WebP, AVIF, HEIC or SVG · stays on this device"
                    compact={!!source || mode.text !== "off"}
                />
                <ErrorNote message={error} />
                {source && (
                    <p className="text-xs text-muted-foreground">
                        {source.file.name} · {kindLabel(source.image.kind)} · {source.image.width}×{source.image.height}
                        {(source.image.width < preset.width || source.image.height < preset.height) && fit === "cover" && " · smaller than the output, so it is enlarged"}
                    </p>
                )}

                <div className={cn(stage, "p-3 sm:p-4")}>
                    {canvas ? (
                        <Preview canvas={canvas} design={deferred} guides={guides} />
                    ) : (
                        <p className="p-6 text-center text-xs text-on-chassis-muted">
                            {mode.text === "off" ? "Add an image to preview it at the selected size." : "Add an image or some text to see the preview."}
                        </p>
                    )}
                </div>

                <p className="text-xs text-muted-foreground">
                    <span className="font-mono text-foreground">{preset.width}×{preset.height}</span> ·{" "}
                    {preset.basis === "documented" ? "Documented size" : "Product preset"} · {preset.source}
                    {preset.url && (
                        <>
                            {" · "}
                            <a href={preset.url} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
                                source
                            </a>
                        </>
                    )}
                </p>

                {current && (
                    <p className="flex items-center gap-2 text-xs" role="status">
                        <CheckCircle2 className="size-4 text-success" />
                        Reopened and checked: {current.width}×{current.height} {current.format.toUpperCase()} · {current.name} · {formatBytes(current.blob.size)}
                    </p>
                )}
            </div>

            <aside className={cn(panel, "flex flex-col gap-5 lg:sticky lg:top-16 lg:self-start")}>
                {mode.presets.length > 1 && (
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor={`${id}-preset`}>Size</Label>
                        <Select value={presetId} onValueChange={setPresetId}>
                            <SelectTrigger id={`${id}-preset`} className="w-full">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {[...new Set(mode.presets.map((p) => socialPreset(p).platform))].map((platform) => (
                                    <SelectGroup key={platform}>
                                        <SelectLabel>{platform}</SelectLabel>
                                        {mode.presets
                                            .map(socialPreset)
                                            .filter((p) => p.platform === platform)
                                            .map((p) => (
                                                <SelectItem key={p.id} value={p.id}>
                                                    {p.label} · {p.width}×{p.height}
                                                </SelectItem>
                                            ))}
                                    </SelectGroup>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                )}

                {source && (
                    <fieldset className="flex flex-col gap-3">
                        <legend className="mb-2 text-xs font-medium">Image placement</legend>
                        <ToggleGroup type="single" variant="outline" value={fit} onValueChange={(v) => v && setFit(v as Fit)} aria-label="Fit">
                            <ToggleGroupItem value="cover">Fill and crop</ToggleGroupItem>
                            <ToggleGroupItem value="contain">Fit whole image</ToggleGroupItem>
                        </ToggleGroup>
                        <FocusPicker thumb={source.thumb} focus={focus} onChange={setFocus} />
                        <Range label="Focus left–right" value={Math.round(focus.x * 100)} min={0} max={100} unit="%" onChange={(v) => setFocus((f) => ({ ...f, x: v / 100 }))} />
                        <Range label="Focus top–bottom" value={Math.round(focus.y * 100)} min={0} max={100} unit="%" onChange={(v) => setFocus((f) => ({ ...f, y: v / 100 }))} />
                        <Range label="Zoom" value={Math.round(zoom * 100)} min={100} max={400} unit="%" onChange={(v) => setZoom(v / 100)} />
                    </fieldset>
                )}

                <ColorField label="Background" value={background} onChange={setBackground} />

                {mode.text !== "off" && (
                    <fieldset className="flex flex-col gap-3">
                        <div className="flex items-center justify-between">
                            <legend className="text-xs font-medium">Text</legend>
                            {mode.text === "optional" && <Switch aria-label="Add text" checked={textOn} onCheckedChange={setTextOn} />}
                        </div>
                        {textOn && (
                            <>
                                <div className="flex flex-col gap-1.5">
                                    <Label htmlFor={`${id}-headline`}>Headline</Label>
                                    <Input id={`${id}-headline`} value={overlay.headline} maxLength={200} onChange={(e) => patch({ headline: e.target.value })} />
                                </div>
                                <div className="flex flex-col gap-1.5">
                                    <Label htmlFor={`${id}-body`}>Supporting text</Label>
                                    <Textarea id={`${id}-body`} rows={3} value={overlay.body} maxLength={400} onChange={(e) => patch({ body: e.target.value })} />
                                </div>
                                <div className="flex flex-col gap-1.5">
                                    <Label id={`${id}-palette`}>Palette</Label>
                                    <div role="radiogroup" aria-labelledby={`${id}-palette`} className="flex flex-wrap gap-2">
                                        {PALETTES.map((p) => (
                                            <button
                                                key={p.id}
                                                type="button"
                                                role="radio"
                                                aria-checked={overlay.palette.id === p.id}
                                                title={p.label}
                                                aria-label={p.label}
                                                onClick={() => {
                                                    patch({ palette: p });
                                                    setBackground(p.background);
                                                }}
                                                className={cn("flex size-8 items-center justify-center border", overlay.palette.id === p.id && "ring-2 ring-ring ring-offset-2 ring-offset-background")}
                                                style={{ background: p.background, color: p.text }}
                                            >
                                                <span className="h-1 w-4" style={{ background: p.accent }} />
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                    <SelectField label="Position" value={overlay.position} onChange={(v) => patch({ position: v as TextOverlay["position"] })} options={[["top", "Top"], ["center", "Middle"], ["bottom", "Bottom"]]} />
                                    <SelectField label="Align" value={overlay.align} onChange={(v) => patch({ align: v as TextOverlay["align"] })} options={[["left", "Left"], ["center", "Center"]]} />
                                </div>
                                {source && (
                                    <div className="flex items-center justify-between">
                                        <Label htmlFor={`${id}-scrim`}>Tint behind text</Label>
                                        <Switch id={`${id}-scrim`} checked={overlay.scrim} onCheckedChange={(scrim) => patch({ scrim })} />
                                    </div>
                                )}
                            </>
                        )}
                    </fieldset>
                )}

                <div className="flex items-center justify-between">
                    <Label htmlFor={`${id}-guides`}>Show safe areas (preview only)</Label>
                    <Switch id={`${id}-guides`} checked={guides} onCheckedChange={setGuides} />
                </div>
                {mode.profile && (
                    <div className="flex items-center justify-between">
                        <Label htmlFor={`${id}-circle`}>Cut to a circle (transparent PNG)</Label>
                        <Switch id={`${id}-circle`} checked={circle} onCheckedChange={setCircle} />
                    </div>
                )}

                <div className="flex flex-col gap-3 border-t pt-4">
                    <div className="grid grid-cols-2 gap-2">
                        <SelectField
                            label="Format"
                            value={outFormat}
                            onChange={(v) => setFormat(v as RasterFormat)}
                            options={round ? [["png", "PNG"], ["webp", "WebP"]] : [["png", "PNG"], ["jpeg", "JPEG"], ["webp", "WebP"]]}
                        />
                        {outFormat !== "png" && <Range label="Quality" value={quality} min={40} max={100} unit="" onChange={setQuality} />}
                    </div>
                    <Button onClick={create} disabled={!ready || busy}>
                        {busy ? <Loader2 className="animate-spin" /> : <ImageIcon />}
                        {busy ? "Creating…" : `Create ${preset.width}×${preset.height} ${outFormat.toUpperCase()}`}
                    </Button>
                    <Button variant="outline" disabled={!current} onClick={() => current && downloadBlob(current.blob, current.name)}>
                        <Download /> Download {current ? current.name : ""}
                    </Button>
                </div>
            </aside>
        </div>
    );
}

/** The rendered image at its exact size, scaled to fit, with guides drawn on top in the page only. */
function Preview({ canvas, design, guides }: { canvas: HTMLCanvasElement; design: SocialDesign; guides: boolean }) {
    const ref = useRef<HTMLCanvasElement>(null);
    const { preset } = design;
    useEffect(() => {
        const view = ref.current;
        if (!view) return;
        view.width = canvas.width;
        view.height = canvas.height;
        const ctx = view.getContext("2d")!;
        ctx.clearRect(0, 0, view.width, view.height);
        ctx.drawImage(canvas, 0, 0);
    }, [canvas]);
    const pct = (v: number, of: number) => `${(v / of) * 100}%`;
    const showCircle = guides && (preset.round || design.circle);
    return (
        <div className="flex flex-col gap-3">
            <div
                className={cn("relative mx-auto w-full overflow-hidden border", checkerboard)}
                style={{ aspectRatio: `${preset.width} / ${preset.height}`, maxWidth: `min(100%, ${Math.round((560 * preset.width) / preset.height)}px)` }}
            >
                <canvas ref={ref} role="img" aria-label={`${preset.label} preview, ${preset.width} by ${preset.height} pixels`} className="absolute inset-0 size-full" />
                {guides &&
                    preset.zones.map((z, i) => (
                        <div
                            key={i}
                            title={z.label}
                            className={cn(
                                "pointer-events-none absolute flex items-start justify-start overflow-hidden",
                                z.kind === "keep" ? "border-2 border-dashed border-sky-400" : "bg-red-500/25 outline outline-1 outline-red-500/70",
                            )}
                            style={{ left: pct(z.x, preset.width), top: pct(z.y, preset.height), width: pct(z.width, preset.width), height: pct(z.height, preset.height) }}
                        >
                            <span className="m-1 rounded-sm bg-chassis/85 px-1 text-[10px] leading-tight text-on-chassis">{z.label}</span>
                        </div>
                    ))}
                {showCircle && (
                    <div
                        aria-hidden
                        className="pointer-events-none absolute inset-0 rounded-full border-2 border-dashed border-sky-400 shadow-[0_0_0_9999px_rgb(0_0_0/0.35)]"
                    />
                )}
            </div>
            {(preset.round || design.circle) && (
                <div className="flex items-end justify-center gap-4" aria-label="How the profile picture looks in a circle">
                    {[96, 48, 32].map((size) => (
                        <CirclePreview key={size} canvas={canvas} size={size} />
                    ))}
                </div>
            )}
        </div>
    );
}

function CirclePreview({ canvas, size }: { canvas: HTMLCanvasElement; size: number }) {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const view = ref.current;
        if (!view) return;
        const scale = Math.min(window.devicePixelRatio || 1, 3);
        view.width = Math.round(size * scale);
        view.height = Math.round(size * scale);
        const ctx = view.getContext("2d")!;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(canvas, 0, 0, view.width, view.height);
    }, [canvas, size]);
    return (
        <figure className="flex flex-col items-center gap-1">
            <canvas ref={ref} role="img" aria-label={`${size} pixel circle preview`} className="rounded-full border" style={{ width: size, height: size }} />
            <figcaption className="font-mono text-[10px] text-muted-foreground">{size}px</figcaption>
        </figure>
    );
}

/** Click or use the arrow keys on the source thumbnail to choose what stays in frame. */
function FocusPicker({ thumb, focus, onChange }: { thumb: HTMLCanvasElement; focus: Point; onChange: (p: Point) => void }) {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const view = ref.current;
        if (!view) return;
        view.width = thumb.width;
        view.height = thumb.height;
        view.getContext("2d")!.drawImage(thumb, 0, 0);
    }, [thumb]);
    const pick = (e: React.PointerEvent<HTMLDivElement>) => {
        const r = e.currentTarget.getBoundingClientRect();
        onChange({ x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) });
    };
    const nudge = (e: React.KeyboardEvent) => {
        const step = e.shiftKey ? 0.1 : 0.02;
        const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
        if (!d) return;
        e.preventDefault();
        onChange({ x: clamp01(focus.x + d[0]), y: clamp01(focus.y + d[1]) });
    };
    return (
        <div className="flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">Focal point: click the part that must stay in frame</span>
            <div
                role="group"
                tabIndex={0}
                aria-label={`Focal point ${Math.round(focus.x * 100)}% from left, ${Math.round(focus.y * 100)}% from top. Click or use arrow keys to move it.`}
                className="relative w-full cursor-crosshair touch-none border focus-visible:outline-2 focus-visible:outline-ring"
                onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    pick(e);
                }}
                onPointerMove={(e) => e.buttons === 1 && pick(e)}
                onKeyDown={nudge}
            >
                <canvas ref={ref} className="block h-auto w-full" />
                <span
                    aria-hidden
                    className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_black]"
                    style={{ left: `${focus.x * 100}%`, top: `${focus.y * 100}%` }}
                />
            </div>
        </div>
    );
}

const noopSubscribe = () => () => {};
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function Range({ label, value, min, max, unit, onChange }: { label: string; value: number; min: number; max: number; unit: string; onChange: (v: number) => void }) {
    const id = useId();
    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
                <Label id={id} className="text-xs">{label}</Label>
                <span className="font-mono text-xs">{value}{unit}</span>
            </div>
            <Slider aria-labelledby={id} min={min} max={max} step={1} value={[value]} onValueChange={([v]) => onChange(v)} />
        </div>
    );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
    const id = useId();
    return (
        <div className="flex items-center justify-between gap-2">
            <Label htmlFor={id}>{label}</Label>
            <input id={id} type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-8 w-12 cursor-pointer rounded-md border bg-transparent" />
        </div>
    );
}

function SelectField({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
    const id = useId();
    return (
        <div className="flex flex-col gap-1.5">
            <Label htmlFor={id} className="text-xs">{label}</Label>
            <Select value={value} onValueChange={onChange}>
                <SelectTrigger id={id} className="w-full">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {options.map(([v, l]) => (
                        <SelectItem key={v} value={v}>{l}</SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );
}
