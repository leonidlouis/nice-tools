"use client";

import { useId } from "react";
import { FlipHorizontal2, FlipVertical2 } from "lucide-react";
import { clampCrop, FORMAT_INFO, type ImageSettings, type OutputFormat } from "@/lib/image-engine";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export type Control = "format" | "quality" | "resize" | "crop" | "rotate" | "flip";

type Props = {
    controls: readonly Control[];
    settings: ImageSettings;
    onChange: (patch: Partial<ImageSettings>) => void;
    /** Size of the selected source, used for crop presets. */
    source?: { width: number; height: number };
};

export function ImageControls({ controls, settings, onChange, source }: Props) {
    const has = (c: Control) => controls.includes(c);
    const lossy = settings.format === "jpeg" || settings.format === "webp" || settings.format === "original";

    return (
        <div className="flex flex-col gap-5">
            {has("format") && <FormatControl settings={settings} onChange={onChange} />}
            {(has("quality") || has("format")) && lossy && <QualityControl settings={settings} onChange={onChange} />}
            {settings.format === "jpeg" && <BackgroundControl settings={settings} onChange={onChange} />}
            {has("resize") && <ResizeControl settings={settings} onChange={onChange} />}
            {has("crop") && <CropControl settings={settings} onChange={onChange} source={source} />}
            {has("rotate") && <RotateControl settings={settings} onChange={onChange} />}
            {has("flip") && <FlipControl settings={settings} onChange={onChange} />}
        </div>
    );
}

type Part = { settings: ImageSettings; onChange: Props["onChange"] };

function FormatControl({ settings, onChange }: Part) {
    const id = useId();
    return (
        <div className="flex flex-col gap-1.5">
            <Label htmlFor={id}>Output format</Label>
            <Select value={settings.format} onValueChange={(v) => onChange({ format: v as OutputFormat })}>
                <SelectTrigger id={id} className="w-full">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="original">Same as input (PNG for GIF, BMP, AVIF, HEIC)</SelectItem>
                    {(Object.keys(FORMAT_INFO) as (keyof typeof FORMAT_INFO)[]).map((f) => (
                        <SelectItem key={f} value={f}>
                            {FORMAT_INFO[f].label}
                            {FORMAT_INFO[f].alpha ? " · keeps transparency" : " · no transparency"}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );
}

function QualityControl({ settings, onChange }: Part) {
    const id = useId();
    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
                <Label id={id}>Quality (JPEG, WebP)</Label>
                <span className="font-mono text-xs">{settings.quality}</span>
            </div>
            <Slider
                aria-labelledby={id}
                min={1}
                max={100}
                step={1}
                value={[settings.quality]}
                onValueChange={([q]) => onChange({ quality: q })}
            />
        </div>
    );
}

function BackgroundControl({ settings, onChange }: Part) {
    const id = useId();
    return (
        <div className="flex items-center justify-between gap-2">
            <Label htmlFor={id}>Background for transparent pixels</Label>
            <input
                id={id}
                type="color"
                value={settings.background}
                onChange={(e) => onChange({ background: e.target.value })}
                className="h-8 w-12 cursor-pointer border bg-transparent"
            />
        </div>
    );
}

function NumberField({ label, value, onValue, placeholder }: { label: string; value: number | null; onValue: (v: number | null) => void; placeholder?: string }) {
    const id = useId();
    return (
        <div className="flex flex-col gap-1">
            <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
            <Input
                id={id}
                type="number"
                inputMode="numeric"
                min={0}
                value={value ?? ""}
                placeholder={placeholder}
                onChange={(e) => {
                    const n = e.target.value === "" ? null : Math.max(0, Math.round(Number(e.target.value)));
                    onValue(n === null || Number.isNaN(n) ? null : n);
                }}
            />
        </div>
    );
}

function ResizeControl({ settings, onChange }: Part) {
    const id = useId();
    return (
        <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-xs font-medium">Resize (keeps proportions)</legend>
            <div className="grid grid-cols-2 gap-2">
                <NumberField label="Width px" value={settings.width} placeholder="auto" onValue={(width) => onChange({ width: width || null })} />
                <NumberField label="Height px" value={settings.height} placeholder="auto" onValue={(height) => onChange({ height: height || null })} />
            </div>
            <p className="text-xs text-muted-foreground">Set one side to scale proportionally, or both to fit inside that box.</p>
            <div className="flex items-center gap-2">
                <Checkbox id={id} checked={!settings.upscale} onCheckedChange={(c) => onChange({ upscale: c !== true })} />
                <Label htmlFor={id}>Never enlarge smaller images</Label>
            </div>
        </fieldset>
    );
}

const ASPECTS = [
    { label: "1:1", ratio: 1 },
    { label: "4:3", ratio: 4 / 3 },
    { label: "16:9", ratio: 16 / 9 },
    { label: "9:16", ratio: 9 / 16 },
];

function CropControl({ settings, onChange, source }: Part & { source?: { width: number; height: number } }) {
    const crop = source ? clampCrop(settings.crop, source.width, source.height) : settings.crop;
    const set = (patch: Partial<NonNullable<ImageSettings["crop"]>>) => {
        const base = crop ?? { x: 0, y: 0, width: source?.width ?? 1, height: source?.height ?? 1 };
        onChange({ crop: { ...base, ...patch } });
    };
    const centered = (ratio: number) => {
        if (!source) return;
        let width = source.width;
        let height = Math.round(width / ratio);
        if (height > source.height) {
            height = source.height;
            width = Math.round(height * ratio);
        }
        onChange({ crop: { x: Math.round((source.width - width) / 2), y: Math.round((source.height - height) / 2), width, height } });
    };

    return (
        <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-xs font-medium">Crop (source pixels)</legend>
            <div className="grid grid-cols-2 gap-2">
                <NumberField label="Start X" value={crop?.x ?? 0} onValue={(x) => set({ x: x ?? 0 })} />
                <NumberField label="Start Y" value={crop?.y ?? 0} onValue={(y) => set({ y: y ?? 0 })} />
                <NumberField label="Width" value={crop?.width ?? null} placeholder="full" onValue={(width) => set({ width: width || 1 })} />
                <NumberField label="Height" value={crop?.height ?? null} placeholder="full" onValue={(height) => set({ height: height || 1 })} />
            </div>
            <div className="flex flex-wrap gap-1">
                {ASPECTS.map((a) => (
                    <Button key={a.label} variant="outline" size="xs" disabled={!source} onClick={() => centered(a.ratio)}>
                        {a.label}
                    </Button>
                ))}
                <Button variant="ghost" size="xs" onClick={() => onChange({ crop: null })}>
                    Full image
                </Button>
            </div>
            <p className="text-xs text-muted-foreground">Values outside an image are clamped to its edges.</p>
        </fieldset>
    );
}

function RotateControl({ settings, onChange }: Part) {
    return (
        <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium">Rotate clockwise</span>
            <ToggleGroup
                type="single"
                variant="outline"
                value={String(settings.rotate)}
                onValueChange={(v) => v && onChange({ rotate: Number(v) as ImageSettings["rotate"] })}
                aria-label="Rotation"
            >
                {[0, 90, 180, 270].map((deg) => (
                    <ToggleGroupItem key={deg} value={String(deg)} aria-label={`${deg} degrees`}>
                        {deg}°
                    </ToggleGroupItem>
                ))}
            </ToggleGroup>
        </div>
    );
}

function FlipControl({ settings, onChange }: Part) {
    const value = [settings.flipH && "h", settings.flipV && "v"].filter(Boolean) as string[];
    return (
        <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium">Flip</span>
            <ToggleGroup
                type="multiple"
                variant="outline"
                value={value}
                onValueChange={(v) => onChange({ flipH: v.includes("h"), flipV: v.includes("v") })}
                aria-label="Flip"
            >
                <ToggleGroupItem value="h" aria-label="Flip horizontally">
                    <FlipHorizontal2 /> Horizontal
                </ToggleGroupItem>
                <ToggleGroupItem value="v" aria-label="Flip vertically">
                    <FlipVertical2 /> Vertical
                </ToggleGroupItem>
            </ToggleGroup>
        </div>
    );
}
