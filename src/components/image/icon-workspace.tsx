"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Archive, CheckCircle2, Download, Loader2 } from "lucide-react";
import { decodeImage, formatBytes, kindLabel, releaseEncoders, type DecodedImage } from "@/lib/image-engine";
import {
    appIconFiles,
    buildAppIconZip,
    buildFaviconZip,
    buildIco,
    DEFAULT_ICO_SIZES,
    FAVICON_FILES,
    ICO_SIZES,
    iconText,
    imageArt,
    MAX_ICON_SOURCE_BYTES,
    MAX_ICON_SOURCE_PIXELS,
    parseIco,
    renderIcon,
    textArt,
    type AppPlatform,
    type IconArt,
    type IconStyle,
    type PlannedFile,
    type TextIcon,
    type ZipManifestEntry,
} from "@/lib/icon-exports";
import { downloadBlob } from "@/lib/download";
import { cn } from "@/lib/utils";
import { ErrorNote, TableFrame, td, th } from "@/components/files/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { checkerboard, ImageDrop } from "./shared";
import { panel } from "@/components/workbench";

type Kind = "favicon" | "text" | "ico" | "app";

const MODES: Record<string, { kind: Kind; style: IconStyle }> = {
    "favicon-generator": { kind: "favicon", style: { padding: 0, background: null, radius: 0 } },
    "text-favicon": { kind: "text", style: { padding: 0.18, background: "#4f46e5", radius: 0.22 } },
    "image-to-ico": { kind: "ico", style: { padding: 0, background: null, radius: 0 } },
    "app-icon-generator": { kind: "app", style: { padding: 0.1, background: "#ffffff", radius: 0.18 } },
};

type Source = { file: File; image: DecodedImage };
type Result = { key: string; blob: Blob; name: string; listing: ZipManifestEntry[] };

export function IconWorkspace({ slug }: { slug: string }) {
    const mode = MODES[slug];
    if (!mode) throw new Error(`No icon workspace for ${slug}.`);
    const { kind } = mode;
    const id = useId();
    const [source, setSource] = useState<Source | null>(null);
    const [style, setStyle] = useState<IconStyle>(mode.style);
    const [lastBackground, setLastBackground] = useState(mode.style.background ?? "#ffffff");
    const [text, setText] = useState<TextIcon>({ text: "NT", color: "#ffffff", font: "sans", bold: true });
    const [sizes, setSizes] = useState<number[]>(DEFAULT_ICO_SIZES);
    const [platforms, setPlatforms] = useState<AppPlatform[]>(["ios", "android"]);
    const [meta, setMeta] = useState({ name: "", themeColor: "#ffffff" });
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<Result | null>(null);

    useEffect(() => () => source?.image.close(), [source]);

    const art: IconArt | null = useMemo(
        () => (kind === "text" ? (iconText(text.text) ? textArt(text) : null) : source ? imageArt(source.image) : null),
        [kind, text, source],
    );
    const key = JSON.stringify({ style, text: kind === "text" ? text : null, sizes, platforms, meta, file: source?.file.name, at: source?.file.lastModified });

    const open = async (files: File[]) => {
        const file = files[0];
        if (!file) return;
        setError("");
        if (file.size > MAX_ICON_SOURCE_BYTES) return setError(`This file is ${formatBytes(file.size)}. Icon sources can be up to ${formatBytes(MAX_ICON_SOURCE_BYTES)}.`);
        try {
            const image = await decodeImage(file);
            if (image.width * image.height > MAX_ICON_SOURCE_PIXELS) {
                image.close();
                throw new Error(`This image is ${image.width}×${image.height}. Icon sources can be up to ${(MAX_ICON_SOURCE_PIXELS / 1e6).toFixed(0)} megapixels.`);
            }
            setSource({ file, image });
        } catch (e) {
            setError(e instanceof Error ? e.message : "This image could not be opened.");
        }
    };

    const generate = async () => {
        if (!art) return;
        setBusy(true);
        setError("");
        try {
            if (kind === "ico") {
                const blob = await buildIco(art, [...sizes].sort((a, b) => a - b), style);
                const entries = parseIco(new Uint8Array(await blob.arrayBuffer()));
                const listing = entries.map((e) => ({ path: `${e.width}×${e.height} PNG page`, width: e.width, height: e.height, bytes: e.size }));
                setResult({ key, blob, name: `${stem(source)}.ico`, listing });
            } else if (kind === "app") {
                const { zip, listing } = await buildAppIconZip(art, style, platforms);
                setResult({ key, blob: zip, name: `${stem(source)}-app-icons.zip`, listing });
            } else {
                const themeColor = meta.themeColor;
                const { zip, listing } = await buildFaviconZip(art, style, { name: meta.name.trim() || (kind === "text" ? iconText(text.text) : stem(source)), themeColor });
                setResult({ key, blob: zip, name: "favicons.zip", listing });
            }
        } catch (e) {
            setError(e instanceof Error ? e.message : "The icons could not be created.");
        } finally {
            releaseEncoders();
            setBusy(false);
        }
    };

    const previews: PlannedFile[] =
        kind === "ico"
            ? [...sizes].sort((a, b) => a - b).map((size) => ({ path: `${size} px`, size }))
            : kind === "app"
              ? appIconFiles(platforms).filter((f) => /icon-1024|xxxhdpi/.test(f.path))
              : FAVICON_FILES.filter((f) => f.size !== 512);
    const current = result?.key === key ? result : null;
    const ready = !!art && (kind !== "ico" || sizes.length > 0) && (kind !== "app" || platforms.length > 0);
    const patch = (p: Partial<IconStyle>) => setStyle((s) => ({ ...s, ...p }));

    return (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="flex min-w-0 flex-col gap-4">
                {kind !== "text" && (
                    <ImageDrop
                        id={`${slug}-input`}
                        onFiles={open}
                        multiple={false}
                        label="Drop a square logo or image"
                        hint="PNG, SVG, JPEG, WebP, AVIF or HEIC · read on this device"
                        compact={!!source}
                    />
                )}
                <ErrorNote message={error} />
                {source && (
                    <p className="text-xs text-muted-foreground">
                        {source.file.name} · {kindLabel(source.image.kind)} · {source.image.width}×{source.image.height}
                        {source.image.kind === "svg" && " · sanitized SVG, redrawn at each icon size"}
                        {source.image.kind === "heic" && " · HEIC converted on this device"}
                        {source.image.width !== source.image.height && " · not square, so it is centered with empty space"}
                    </p>
                )}

                {art ? (
                    <div className={cn("flex flex-wrap items-end gap-4 border p-4", checkerboard)} aria-label="Icon previews">
                        {previews.map((f) => (
                            <figure key={f.path} className="flex flex-col items-center gap-1">
                                <IconPreview art={art} file={f} style={style} />
                                <figcaption className="bg-background/80 px-1 font-mono text-[10px]">
                                    {f.size}×{f.size}
                                    {f.opaque && style.background === null ? " · white fill" : ""}
                                </figcaption>
                            </figure>
                        ))}
                    </div>
                ) : (
                    <p className="rounded-md border bg-card p-6 text-center text-xs text-muted-foreground">
                        {kind === "text" ? "Type one to three characters to see the icon." : "Add an image to preview each icon size."}
                    </p>
                )}

                {current && (
                    <div className="flex flex-col gap-2">
                        <p className="flex items-center gap-2 text-xs" role="status">
                            <CheckCircle2 className="size-4 text-primary" />
                            Every image was reopened and matches its size · {current.name} · {formatBytes(current.blob.size)}
                        </p>
                        <TableFrame caption="Generated files">
                            <thead>
                                <tr>
                                    <th className={th}>File</th>
                                    <th className={th}>Pixels</th>
                                    <th className={cn(th, "text-right")}>Size</th>
                                </tr>
                            </thead>
                            <tbody>
                                {current.listing.map((e) => (
                                    <tr key={e.path}>
                                        <td className={cn(td, "font-mono")}>{e.path}</td>
                                        <td className={td}>{e.width ? `${e.width}×${e.height}` : "—"}</td>
                                        <td className={cn(td, "text-right")}>{formatBytes(e.bytes)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </TableFrame>
                    </div>
                )}
            </div>

            <aside className={cn(panel, "flex flex-col gap-5 lg:sticky lg:top-16 lg:self-start")}>
                {kind === "text" && <TextControls value={text} onChange={setText} />}

                <Range label="Padding" value={Math.round(style.padding * 100)} max={40} unit="%" onChange={(v) => patch({ padding: v / 100 })} />
                <Range label="Corner radius" value={Math.round(style.radius * 100)} max={50} unit="%" onChange={(v) => patch({ radius: v / 100 })} />
                {kind === "app" && <p className="-mt-3 text-xs text-muted-foreground">iOS and Play Store icons stay square and opaque; the stores apply their own mask.</p>}

                <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                        <Label htmlFor={`${id}-transparent`}>Transparent background</Label>
                        <Switch
                            id={`${id}-transparent`}
                            checked={style.background === null}
                            onCheckedChange={(on) => patch({ background: on ? null : lastBackground })}
                        />
                    </div>
                    {style.background !== null && (
                        <ColorField
                            label="Background"
                            value={style.background}
                            onChange={(v) => {
                                setLastBackground(v);
                                patch({ background: v });
                            }}
                        />
                    )}
                </div>

                {kind === "ico" && (
                    <fieldset className="flex flex-col gap-2">
                        <legend className="mb-2 text-xs font-medium">Sizes in the ICO</legend>
                        <div className="grid grid-cols-3 gap-2">
                            {ICO_SIZES.map((s) => (
                                <label key={s} className="flex items-center gap-2 text-xs">
                                    <Checkbox
                                        checked={sizes.includes(s)}
                                        onCheckedChange={(c) => setSizes((list) => (c === true ? [...list, s] : list.filter((x) => x !== s)))}
                                    />
                                    {s}
                                </label>
                            ))}
                        </div>
                    </fieldset>
                )}

                {kind === "app" && (
                    <fieldset className="flex flex-col gap-2">
                        <legend className="mb-2 text-xs font-medium">Platforms</legend>
                        {(
                            [
                                ["ios", "iOS (AppIcon.appiconset with Contents.json)"],
                                ["android", "Android (mipmap densities and Play Store)"],
                            ] as const
                        ).map(([p, label]) => (
                            <label key={p} className="flex items-center gap-2 text-xs">
                                <Checkbox
                                    checked={platforms.includes(p)}
                                    onCheckedChange={(c) => setPlatforms((list) => (c === true ? [...list, p] : list.filter((x) => x !== p)))}
                                />
                                {label}
                            </label>
                        ))}
                    </fieldset>
                )}

                {(kind === "favicon" || kind === "text") && (
                    <fieldset className="flex flex-col gap-2">
                        <legend className="mb-2 text-xs font-medium">Web manifest</legend>
                        <Label htmlFor={`${id}-name`} className="text-xs text-muted-foreground">Site name</Label>
                        <Input id={`${id}-name`} value={meta.name} placeholder="My site" onChange={(e) => setMeta((m) => ({ ...m, name: e.target.value }))} />
                        <ColorField label="Theme color" value={meta.themeColor} onChange={(v) => setMeta((m) => ({ ...m, themeColor: v }))} />
                    </fieldset>
                )}

                <div className="flex flex-col gap-2 border-t pt-4">
                    <Button onClick={generate} disabled={!ready || busy}>
                        {busy ? <Loader2 className="animate-spin" /> : kind === "ico" ? <Download /> : <Archive />}
                        {busy ? "Creating…" : kind === "ico" ? "Create ICO" : "Create ZIP"}
                    </Button>
                    <Button variant="outline" disabled={!current} onClick={() => current && downloadBlob(current.blob, current.name)}>
                        <Download /> Download {current ? current.name : ""}
                    </Button>
                </div>
            </aside>
        </div>
    );
}

function stem(source: Source | null) {
    return source ? source.file.name.replace(/\.[^.]+$/, "").replace(/[^\w.-]+/g, "-") || "icon" : "icon";
}

/** Draws one planned icon at its real pixel size; small sizes are also shown enlarged. */
function IconPreview({ art, file, style }: { art: IconArt; file: PlannedFile; style: IconStyle }) {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const canvas = ref.current;
        if (!canvas) return;
        const icon = renderIcon(art, file.size, style, file);
        canvas.width = file.size;
        canvas.height = file.size;
        canvas.getContext("2d")!.drawImage(icon, 0, 0);
    }, [art, file, style]);
    const shown = Math.min(Math.max(file.size, 64), 128);
    return (
        <canvas
            ref={ref}
            role="img"
            aria-label={`${file.size} pixel preview`}
            style={{ width: shown, height: shown }}
            className={file.size < shown ? "[image-rendering:pixelated]" : undefined}
        />
    );
}

function Range({ label, value, max, unit, onChange }: { label: string; value: number; max: number; unit: string; onChange: (v: number) => void }) {
    const id = useId();
    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
                <Label id={id}>{label}</Label>
                <span className="font-mono text-xs">{value}{unit}</span>
            </div>
            <Slider aria-labelledby={id} min={0} max={max} step={1} value={[value]} onValueChange={([v]) => onChange(v)} />
        </div>
    );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
    const id = useId();
    return (
        <div className="flex items-center justify-between gap-2">
            <Label htmlFor={id} className="text-xs">{label}</Label>
            <input id={id} type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-8 w-12 cursor-pointer rounded-md border bg-transparent" />
        </div>
    );
}

function TextControls({ value, onChange }: { value: TextIcon; onChange: (v: TextIcon) => void }) {
    const id = useId();
    return (
        <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 text-xs font-medium">Text</legend>
            <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-text`}>Initials (up to 3 characters)</Label>
                <Input id={`${id}-text`} value={value.text} maxLength={12} onChange={(e) => onChange({ ...value, text: iconText(e.target.value) })} />
            </div>
            <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-font`}>Font</Label>
                <Select value={value.font} onValueChange={(font) => onChange({ ...value, font: font as TextIcon["font"] })}>
                    <SelectTrigger id={`${id}-font`} className="w-full">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="sans">Sans serif (system)</SelectItem>
                        <SelectItem value="serif">Serif (system)</SelectItem>
                        <SelectItem value="mono">Monospace (system)</SelectItem>
                    </SelectContent>
                </Select>
            </div>
            <div className="flex items-center justify-between">
                <Label htmlFor={`${id}-bold`}>Bold</Label>
                <Switch id={`${id}-bold`} checked={value.bold} onCheckedChange={(bold) => onChange({ ...value, bold })} />
            </div>
            <ColorField label="Text color" value={value.color} onChange={(color) => onChange({ ...value, color })} />
        </fieldset>
    );
}
