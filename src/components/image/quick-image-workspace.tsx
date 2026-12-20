"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, CheckCircle2, Copy, Download, Loader2, Play, Trash2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import { downloadBlob } from "@/lib/download";
import { baseName, decodeImage, FORMAT_INFO, formatBytes, type DecodedImage, type RasterFormat } from "@/lib/image-engine";
import {
    canvasTextMeasure,
    DEFAULT_BACKGROUND,
    DEFAULT_PLACEHOLDER,
    DEFAULT_SPRITE,
    DEFAULT_TEXT,
    drawText,
    frameNames,
    isQuickImageSlug,
    MAX_SPRITES,
    placeholderSvg,
    TEXT_ANCHORS,
    TEXT_FONTS,
    textLayout,
    type BackgroundOptions,
    type PlaceholderOptions,
    type QuickImageSlug,
    type SpriteOptions,
    type TextAnchor,
    type TextFont,
    type TextOptions,
} from "@/lib/quick-image-tools";
import { cn } from "@/lib/utils";
import { panel } from "@/components/workbench";
import { checkerboard, ImageDrop, Stat, useObjectUrl } from "./shared";

type Output = { blob: Blob; name: string; width: number; height: number; note?: string; extra?: { blob: Blob; name: string; label: string } };
type Loaded = { file: File; image: DecodedImage };
type Sprite = { id: number; file: File };
type Base64Result = Awaited<ReturnType<typeof import("@/lib/quick-image-tools").imageToBase64>>;

const ACTIONS: Record<QuickImageSlug, string> = {
    "remove-white-background": "Remove background",
    "add-text-to-image": "Add text",
    "sprite-sheet-generator": "Build sprite sheet",
    "placeholder-image": "Export placeholder",
    "image-to-base64": "Encode",
};
const FORMATS: Record<QuickImageSlug, (RasterFormat | "svg")[]> = {
    "remove-white-background": ["png", "webp"],
    "add-text-to-image": ["png", "jpeg", "webp"],
    "sprite-sheet-generator": ["png", "webp"],
    "placeholder-image": ["png", "jpeg", "webp", "svg"],
    "image-to-base64": [],
};
const ANCHOR_LABELS: Record<TextAnchor, string> = {
    "top-left": "Top left", "top-center": "Top centre", "top-right": "Top right",
    "middle-left": "Middle left", "middle-center": "Centre", "middle-right": "Middle right",
    "bottom-left": "Bottom left", "bottom-center": "Bottom centre", "bottom-right": "Bottom right",
};
const FONT_LABELS: Record<TextFont, string> = { sans: "Sans serif", serif: "Serif", mono: "Monospace" };
const QUALITY = 90;
const message = (cause: unknown) => (cause instanceof Error ? cause.message : "Something went wrong with this image.");
const extOf = (format: RasterFormat | "svg") => (format === "svg" ? "svg" : FORMAT_INFO[format].ext);

let nextSprite = 1;

export function QuickImageWorkspace({ slug }: { slug: string }) {
    const mode: QuickImageSlug = isQuickImageSlug(slug) ? slug : "image-to-base64";
    const id = useId();
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [sprites, setSprites] = useState<Sprite[]>([]);
    const [format, setFormat] = useState<RasterFormat | "svg">("png");
    const [background, setBackground] = useState<BackgroundOptions>(DEFAULT_BACKGROUND);
    const [text, setText] = useState<TextOptions>(DEFAULT_TEXT);
    const [sprite, setSprite] = useState<SpriteOptions>(DEFAULT_SPRITE);
    const [placeholder, setPlaceholder] = useState<PlaceholderOptions>(DEFAULT_PLACEHOLDER);
    const [base64, setBase64] = useState<{ file: File; result: Base64Result } | null>(null);
    const [output, setOutput] = useState<Output | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => () => loaded?.image.close(), [loaded]);

    const reset = () => {
        setOutput(null);
        setError("");
    };

    async function openImage(file: File | undefined) {
        if (!file) return;
        reset();
        setBusy(true);
        try {
            if (mode === "image-to-base64") {
                const { imageToBase64 } = await import("@/lib/quick-image-tools");
                setBase64({ file, result: await imageToBase64(file) });
                return;
            }
            setLoaded({ file, image: await decodeImage(file) });
        } catch (cause) {
            setLoaded(null);
            setBase64(null);
            setError(message(cause));
        } finally {
            setBusy(false);
        }
    }

    async function run() {
        reset();
        setBusy(true);
        try {
            const lib = await import("@/lib/quick-image-tools");
            if (mode === "placeholder-image") {
                const result = await lib.renderPlaceholder(placeholder, format, QUALITY);
                setOutput({ ...result, name: `placeholder-${placeholder.width}x${placeholder.height}.${extOf(format)}` });
                return;
            }
            if (mode === "sprite-sheet-generator") {
                const decoded: DecodedImage[] = [];
                try {
                    for (const s of sprites) decoded.push(await decodeImage(s.file));
                    const names = frameNames(sprites.map((s) => s.file.name));
                    const sheetName = `sprite-sheet.${extOf(format)}`;
                    const { sheet, atlas, layout } = await lib.renderSpriteSheet(
                        decoded.map((image, i) => ({ name: names[i], image })),
                        sprite,
                        format === "webp" ? "webp" : "png",
                        QUALITY,
                        sheetName,
                    );
                    setOutput({
                        ...sheet,
                        name: sheetName,
                        note: `${sprites.length} frames · ${layout.columns} × ${layout.rows} grid${layout.cell ? ` · ${layout.cell.width} × ${layout.cell.height} px cells` : ""} · every frame checked in the reopened sheet`,
                        extra: { blob: new Blob([atlas], { type: "application/json" }), name: "sprite-sheet.json", label: "Atlas JSON" },
                    });
                } finally {
                    decoded.forEach((image) => image.close());
                }
                return;
            }
            if (!loaded) throw new Error("Choose an image first.");
            const base = baseName(loaded.file.name);
            const raster = format === "svg" ? "png" : format;
            if (mode === "remove-white-background") {
                const { output: result, cleared, softened } = await lib.renderBackgroundRemoval(loaded.image, background, raster, QUALITY);
                const total = loaded.image.width * loaded.image.height;
                setOutput({
                    ...result,
                    name: `${base}-transparent.${extOf(raster)}`,
                    note: `${((cleared / total) * 100).toFixed(1)}% of pixels cleared · ${softened.toLocaleString()} edge pixels softened`,
                });
            } else {
                const result = await lib.renderTextImage(loaded.image, text, raster, QUALITY);
                setOutput({ ...result, name: `${base}-text.${extOf(raster)}` });
            }
        } catch (cause) {
            setError(message(cause));
        } finally {
            setBusy(false);
        }
    }

    const formats = FORMATS[mode];
    const canRun =
        mode === "placeholder-image" ? true : mode === "sprite-sheet-generator" ? sprites.length > 0 : Boolean(loaded) && (mode !== "add-text-to-image" || Boolean(text.text.trim()));

    if (mode === "image-to-base64") {
        return (
            <div className="flex min-w-0 flex-col gap-4">
                <ImageDrop id={`${id}-file`} multiple={false} onFiles={(files) => void openImage(files[0])} hint="PNG, JPEG, WebP, GIF, BMP, AVIF and SVG up to 10 MB · encoded on this device" compact />
                {busy && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Encoding…</p>}
                {error && <Alert role="alert" variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
                {base64 && <Base64View file={base64.file} result={base64.result} />}
            </div>
        );
    }

    return (
        <form className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]" onSubmit={(event) => { event.preventDefault(); void run(); }}>
            <fieldset disabled={busy} className={cn(panel, "flex min-w-0 flex-col gap-4")}>
                {mode === "sprite-sheet-generator" ? (
                    <SpriteList id={id} sprites={sprites} onChange={(next) => { setSprites(next); reset(); }} />
                ) : mode !== "placeholder-image" && (
                    <>
                        <ImageDrop id={`${id}-file`} multiple={false} onFiles={(files) => void openImage(files[0])} compact />
                        {loaded && <p className="break-all text-sm">{loaded.file.name} · {loaded.image.width} × {loaded.image.height} px</p>}
                    </>
                )}

                {mode === "remove-white-background" && (
                    <>
                        <Range id={`${id}-tolerance`} label="Threshold" value={background.tolerance} max={128} hint="How far from the background colour a pixel may be and still be removed." onChange={(tolerance) => { setBackground((b) => ({ ...b, tolerance })); reset(); }} />
                        <Range id={`${id}-softness`} label="Edge softness (alpha ramp)" value={background.softness} max={128} hint="Pixels just past the threshold fade in, keeping anti-aliased edges smooth." onChange={(softness) => { setBackground((b) => ({ ...b, softness })); reset(); }} />
                        <Color id={`${id}-bg`} label="Background colour" value={background.color} onChange={(color) => { setBackground((b) => ({ ...b, color })); reset(); }} />
                        <Label className="flex items-center gap-2 font-normal">
                            <Checkbox checked={background.edgesOnly} onCheckedChange={(v) => { setBackground((b) => ({ ...b, edgesOnly: v === true })); reset(); }} />
                            Only remove background touching the edges (keeps white inside shapes)
                        </Label>
                    </>
                )}

                {mode === "add-text-to-image" && <TextControls id={id} value={text} onChange={(next) => { setText(next); reset(); }} />}

                {mode === "sprite-sheet-generator" && (
                    <>
                        <div className="grid grid-cols-2 gap-3">
                            <NumberField id={`${id}-columns`} label="Columns (0 = auto)" value={sprite.columns} min={0} max={MAX_SPRITES} onChange={(columns) => { setSprite((s) => ({ ...s, columns })); reset(); }} />
                            <NumberField id={`${id}-padding`} label="Padding (px)" value={sprite.padding} min={0} max={64} onChange={(padding) => { setSprite((s) => ({ ...s, padding })); reset(); }} />
                        </div>
                        <Label className="flex items-center gap-2 font-normal">
                            <Checkbox checked={sprite.uniform} onCheckedChange={(v) => { setSprite((s) => ({ ...s, uniform: v === true })); reset(); }} />
                            Same-size cells (frames centred) for animation
                        </Label>
                    </>
                )}

                {mode === "placeholder-image" && (
                    <>
                        <div className="grid grid-cols-2 gap-3">
                            <NumberField id={`${id}-w`} label="Width (px)" value={placeholder.width} min={1} max={8000} onChange={(width) => { setPlaceholder((p) => ({ ...p, width })); reset(); }} />
                            <NumberField id={`${id}-h`} label="Height (px)" value={placeholder.height} min={1} max={8000} onChange={(height) => { setPlaceholder((p) => ({ ...p, height })); reset(); }} />
                            <Color id={`${id}-pbg`} label="Background" value={placeholder.background} onChange={(background) => { setPlaceholder((p) => ({ ...p, background })); reset(); }} />
                            <Color id={`${id}-pfg`} label="Text colour" value={placeholder.foreground} onChange={(foreground) => { setPlaceholder((p) => ({ ...p, foreground })); reset(); }} />
                        </div>
                        <div className="grid gap-1.5">
                            <Label htmlFor={`${id}-ptext`}>Label</Label>
                            <Input id={`${id}-ptext`} value={placeholder.text} maxLength={80} placeholder={`${placeholder.width} × ${placeholder.height}`} onChange={(e) => { setPlaceholder((p) => ({ ...p, text: e.target.value })); reset(); }} />
                        </div>
                    </>
                )}

                <div className="grid gap-1.5">
                    <Label htmlFor={`${id}-format`}>Output format</Label>
                    <Select value={formats.includes(format) ? format : formats[0]} onValueChange={(value) => { setFormat(value as RasterFormat | "svg"); reset(); }}>
                        <SelectTrigger id={`${id}-format`} className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            {formats.map((f) => <SelectItem key={f} value={f}>{f === "svg" ? "SVG" : FORMAT_INFO[f].label}</SelectItem>)}
                        </SelectContent>
                    </Select>
                </div>
                <Button type="submit" className="self-start" disabled={busy || !canRun}>
                    {busy ? <Loader2 className="animate-spin" /> : <Play />}{busy ? "Working…" : ACTIONS[mode]}
                </Button>
            </fieldset>

            <section aria-label="Preview and result" className="flex min-w-0 flex-col gap-3">
                <h2 className="text-sm font-semibold">{output ? "Result" : "Preview"}</h2>
                {error && <Alert role="alert" variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
                {output ? (
                    <OutputView output={output} transparent={mode !== "placeholder-image"} />
                ) : mode === "add-text-to-image" && loaded ? (
                    <TextPreview image={loaded.image} options={text} />
                ) : mode === "placeholder-image" ? (
                    <PlaceholderPreview options={placeholder} />
                ) : loaded ? (
                    <BlobPreview blob={loaded.file} label="Original" />
                ) : (
                    <p className="text-sm text-muted-foreground">{mode === "sprite-sheet-generator" ? "Add frames in the order they should play." : "Choose an image to start."}</p>
                )}
            </section>
        </form>
    );
}

// ------------------------------------------------------------------ controls

function Range({ id, label, value, max, hint, onChange }: { id: string; label: string; value: number; max: number; hint?: string; onChange: (value: number) => void }) {
    return (
        <div className="grid gap-2">
            <div className="flex justify-between gap-2">
                <Label htmlFor={id}>{label}</Label>
                <span className="font-mono text-xs text-muted-foreground">{value}</span>
            </div>
            <Slider id={id} min={0} max={max} step={1} value={[value]} onValueChange={([v]) => onChange(v)} aria-label={label} />
            {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
    );
}

function NumberField({ id, label, value, min, max, onChange }: { id: string; label: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
    return (
        <div className="grid gap-1.5">
            <Label htmlFor={id}>{label}</Label>
            <Input
                id={id}
                type="number"
                inputMode="numeric"
                min={min}
                max={max}
                value={Number.isFinite(value) ? value : ""}
                onChange={(e) => onChange(e.target.value === "" ? NaN : Math.round(Number(e.target.value)))}
            />
        </div>
    );
}

function Color({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (value: string) => void }) {
    return (
        <div className="grid gap-1.5">
            <Label htmlFor={id}>{label}</Label>
            <div className="flex items-center gap-2">
                <input id={id} type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-8 w-10 cursor-pointer rounded-md border bg-transparent p-0.5" />
                <span className="font-mono text-xs">{value}</span>
            </div>
        </div>
    );
}

function TextControls({ id, value, onChange }: { id: string; value: TextOptions; onChange: (value: TextOptions) => void }) {
    const set = (patch: Partial<TextOptions>) => onChange({ ...value, ...patch });
    return (
        <>
            <div className="grid gap-1.5">
                <Label htmlFor={`${id}-text`}>Text</Label>
                <Textarea id={`${id}-text`} value={value.text} maxLength={500} onChange={(e) => set({ text: e.target.value })} className="min-h-20" />
            </div>
            <Range id={`${id}-size`} label="Size (% of the shorter side)" value={value.size} max={30} onChange={(size) => set({ size: Math.max(1, size) })} />
            <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                    <Label htmlFor={`${id}-anchor`}>Position</Label>
                    <Select value={value.anchor} onValueChange={(anchor) => set({ anchor: anchor as TextAnchor })}>
                        <SelectTrigger id={`${id}-anchor`} className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>{TEXT_ANCHORS.map((a) => <SelectItem key={a} value={a}>{ANCHOR_LABELS[a]}</SelectItem>)}</SelectContent>
                    </Select>
                </div>
                <div className="grid gap-1.5">
                    <Label htmlFor={`${id}-font`}>Font</Label>
                    <Select value={value.font} onValueChange={(font) => set({ font: font as TextFont })}>
                        <SelectTrigger id={`${id}-font`} className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>{(Object.keys(TEXT_FONTS) as TextFont[]).map((f) => <SelectItem key={f} value={f}>{FONT_LABELS[f]}</SelectItem>)}</SelectContent>
                    </Select>
                </div>
                <Color id={`${id}-color`} label="Text colour" value={value.color} onChange={(color) => set({ color })} />
                <Color id={`${id}-outline-color`} label="Outline colour" value={value.outlineColor} onChange={(outlineColor) => set({ outlineColor })} />
            </div>
            <Range id={`${id}-outline`} label="Outline (% of text size)" value={value.outline} max={30} onChange={(outline) => set({ outline })} />
            <Range id={`${id}-margin`} label="Margin (% of the shorter side)" value={value.margin} max={30} onChange={(margin) => set({ margin })} />
            <Label className="flex items-center gap-2 font-normal">
                <Checkbox checked={value.bold} onCheckedChange={(v) => set({ bold: v === true })} />
                Bold
            </Label>
        </>
    );
}

function SpriteList({ id, sprites, onChange }: { id: string; sprites: Sprite[]; onChange: (sprites: Sprite[]) => void }) {
    const move = (index: number, by: number) => {
        const next = [...sprites];
        const [item] = next.splice(index, 1);
        next.splice(index + by, 0, item);
        onChange(next);
    };
    return (
        <>
            <ImageDrop
                id={`${id}-frames`}
                label="Drop frames"
                hint={`Up to ${MAX_SPRITES} images · kept in the order added`}
                onFiles={(files) => onChange([...sprites, ...files.map((file) => ({ id: nextSprite++, file }))].slice(0, MAX_SPRITES))}
                compact
            />
            {sprites.length > 0 && (
                <ol className="flex max-h-72 flex-col gap-1 overflow-auto rounded-md border p-1" aria-label="Frame order">
                    {sprites.map((s, i) => (
                        <li key={s.id} className="flex items-center gap-2 px-1 text-sm">
                            <span className="w-8 shrink-0 font-mono text-xs text-muted-foreground">{i + 1}</span>
                            <span className="min-w-0 flex-1 truncate">{s.file.name}</span>
                            <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move ${s.file.name} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
                            <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move ${s.file.name} down`} disabled={i === sprites.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
                            <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove ${s.file.name}`} onClick={() => onChange(sprites.filter((x) => x.id !== s.id))}><Trash2 /></Button>
                        </li>
                    ))}
                </ol>
            )}
        </>
    );
}

// ------------------------------------------------------------------ previews

function Frame({ children, transparent = true }: { children: React.ReactNode; transparent?: boolean }) {
    return <div className={cn("flex min-h-48 items-center justify-center overflow-hidden rounded-md border p-2", transparent && checkerboard)}>{children}</div>;
}

function BlobPreview({ blob, label }: { blob: Blob; label: string }) {
    const url = useObjectUrl(blob);
    return (
        <Frame>
            {/* eslint-disable-next-line @next/next/no-img-element -- local object URL */}
            {url && <img src={url} alt={label} className="max-h-[60vh] min-h-40 max-w-full object-contain [image-rendering:pixelated]" />}
        </Frame>
    );
}

function OutputView({ output, transparent }: { output: Output; transparent: boolean }) {
    const url = useObjectUrl(output.blob);
    return (
        <div className="flex flex-col gap-3">
            <Frame transparent={transparent}>
                {/* eslint-disable-next-line @next/next/no-img-element -- local object URL */}
                {url && <img src={url} alt="Result" className="max-h-[60vh] min-h-40 max-w-full object-contain [image-rendering:pixelated]" data-testid="quick-image-output" />}
            </Frame>
            <p className="flex items-start gap-2 text-sm"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" /><span className="break-all">{output.name} · {output.width} × {output.height} px · {formatBytes(output.blob.size)} · reopened and checked</span></p>
            {output.note && <p aria-live="polite" className="text-xs text-muted-foreground">{output.note}</p>}
            <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => downloadBlob(output.blob, output.name)}><Download />Download</Button>
                {output.extra && (
                    <Button type="button" variant="outline" size="sm" onClick={() => downloadBlob(output.extra!.blob, output.extra!.name)}><Download />{output.extra.label}</Button>
                )}
            </div>
        </div>
    );
}

/** Live caption preview at screen size; the export redraws at full resolution with the same layout maths. */
function TextPreview({ image, options }: { image: DecodedImage; options: TextOptions }) {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const canvas = ref.current;
        if (!canvas) return;
        const scale = Math.min(1, 900 / Math.max(image.width, image.height));
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image.source, 0, 0, canvas.width, canvas.height);
        if (options.text.trim()) drawText(ctx, textLayout(canvas.width, canvas.height, options, canvasTextMeasure(options)), options);
    }, [image, options]);
    return (
        <Frame>
            <canvas ref={ref} className="max-h-[60vh] max-w-full" aria-label="Text preview" />
        </Frame>
    );
}

function PlaceholderPreview({ options }: { options: PlaceholderOptions }) {
    const svg = useMemo(() => {
        try {
            return placeholderSvg(options);
        } catch {
            return null;
        }
    }, [options]);
    const blob = useMemo(() => (svg ? new Blob([svg], { type: "image/svg+xml" }) : null), [svg]);
    const url = useObjectUrl(blob);
    if (!svg) return <p className="text-sm text-destructive">Use whole-pixel sizes from 1 to 8,000 (up to 40 megapixels).</p>;
    return (
        <Frame transparent={false}>
            {/* eslint-disable-next-line @next/next/no-img-element -- local object URL */}
            {url && <img src={url} alt="Placeholder preview" className="max-h-[60vh] max-w-full object-contain" />}
        </Frame>
    );
}

// ------------------------------------------------------------------ Base64

function CopyField({ label, value, rows = 3 }: { label: string; value: string; rows?: number }) {
    const id = useId();
    const [copied, setCopied] = useState(false);
    return (
        <div className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
                <Label htmlFor={id}>{label}</Label>
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void navigator.clipboard.writeText(value).then(() => {
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1500);
                    })}
                >
                    {copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy"}
                </Button>
            </div>
            <Textarea id={id} readOnly value={value} rows={rows} className="max-h-48 font-mono text-xs break-all" onFocus={(e) => e.currentTarget.select()} />
        </div>
    );
}

function Base64View({ file, result }: { file: File; result: Base64Result }) {
    const name = baseName(file.name);
    return (
        <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
            <div className="flex min-w-0 flex-col gap-3">
                <BlobPreview blob={file} label={file.name} />
                <dl className="grid grid-cols-2 gap-3 rounded-md border p-3" aria-label="Encoding details">
                    <Stat label="Type" value={result.mime} />
                    <Stat label="Pixels" value={result.size ? `${result.size.width} × ${result.size.height}` : "—"} />
                    <Stat label="File" value={formatBytes(result.bytes)} />
                    <Stat label="Data URL" value={`${formatBytes(result.dataUrl.length)} (+${(((result.base64.length - result.bytes) / result.bytes) * 100).toFixed(0)}%)`} />
                </dl>
                <p className="flex items-start gap-2 text-xs text-muted-foreground"><CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-primary" />The original bytes are encoded unchanged. The text was decoded back and matched byte for byte{result.size ? ", and the data URL opened as an image" : ""}.</p>
                <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => downloadBlob(new Blob([result.dataUrl], { type: "text/plain" }), `${name}-data-url.txt`)}><Download />Download as text</Button>
            </div>
            <div className="flex min-w-0 flex-col gap-4">
                <CopyField label="Data URL" value={result.dataUrl} rows={5} />
                <CopyField label="Base64 only" value={result.base64} />
                <CopyField label="HTML" value={result.snippets.html} rows={2} />
                <CopyField label="CSS" value={result.snippets.css} rows={2} />
                <CopyField label="Markdown" value={result.snippets.markdown} rows={2} />
            </div>
        </div>
    );
}
