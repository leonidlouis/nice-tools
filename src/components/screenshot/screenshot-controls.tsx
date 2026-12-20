"use client";

import { useId, useState } from "react";
import { Plus, X } from "lucide-react";
import { FORMAT_INFO, type RasterFormat } from "@/lib/image-engine";
import {
    FRAME_KINDS,
    FRAME_LABELS,
    KIT_LIMITS,
    normalizeTargets,
    TARGET_PRESETS,
    targetSide,
    type FrameKind,
    type KitSettings,
    type KitStyle,
    type Target,
} from "@/lib/screenshot-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

type Change = (patch: Partial<KitSettings>) => void;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <fieldset className="flex flex-col gap-4 border-t pt-4 first:border-t-0 first:pt-0">
            <legend className="mb-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{title}</legend>
            {children}
        </fieldset>
    );
}

function Range({ label, value, min, max, unit = "", onValue }: { label: string; value: number; min: number; max: number; unit?: string; onValue: (v: number) => void }) {
    const id = useId();
    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
                <Label id={id}>{label}</Label>
                <span className="font-mono text-xs">
                    {value}
                    {unit}
                </span>
            </div>
            <Slider aria-labelledby={id} min={min} max={max} step={1} value={[value]} onValueChange={([v]) => onValue(v)} />
        </div>
    );
}

function ColorField({ label, value, onValue }: { label: string; value: string; onValue: (v: string) => void }) {
    const id = useId();
    return (
        <div className="flex items-center justify-between gap-2">
            <Label htmlFor={id}>{label}</Label>
            <input id={id} type="color" value={value} onChange={(e) => onValue(e.target.value)} className="h-8 w-12 cursor-pointer rounded-md border bg-transparent" />
        </div>
    );
}

function SwitchField({ label, checked, onChecked }: { label: string; checked: boolean; onChecked: (v: boolean) => void }) {
    const id = useId();
    return (
        <div className="flex items-center justify-between gap-2">
            <Label htmlFor={id}>{label}</Label>
            <Switch id={id} checked={checked} onCheckedChange={onChecked} />
        </div>
    );
}

export function FormatControls({ settings, onChange }: { settings: KitSettings; onChange: Change }) {
    const id = useId();
    return (
        <Section title="File">
            <div className="flex flex-col gap-1.5">
                <Label htmlFor={id}>Format</Label>
                <Select value={settings.format} onValueChange={(v) => onChange({ format: v as RasterFormat })}>
                    <SelectTrigger id={id} className="w-full">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {(Object.keys(FORMAT_INFO) as RasterFormat[]).map((f) => (
                            <SelectItem key={f} value={f}>
                                {FORMAT_INFO[f].label}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>
            {settings.format !== "png" && <Range label="Quality" value={settings.quality} min={1} max={100} onValue={(quality) => onChange({ quality })} />}
        </Section>
    );
}

export function StyleControls({ settings, onChange }: { settings: KitSettings; onChange: Change }) {
    const frameId = useId();
    const style = settings.style;
    const set = (patch: Partial<KitStyle>) => onChange({ style: { ...style, ...patch } });
    return (
        <>
            <Section title="Frame">
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor={frameId}>Frame</Label>
                    <Select value={style.frame} onValueChange={(v) => set({ frame: v as FrameKind })}>
                        <SelectTrigger id={frameId} className="w-full">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {FRAME_KINDS.map((f) => (
                                <SelectItem key={f} value={f}>
                                    {FRAME_LABELS[f]}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                {style.frame === "none" && <Range label="Corner radius" value={style.radius} min={0} max={20} unit="%" onValue={(radius) => set({ radius })} />}
                <SwitchField label="Shadow" checked={style.shadow} onChecked={(shadow) => set({ shadow })} />
            </Section>
            <Section title="Background">
                <ColorField label="Top color" value={style.background} onValue={(background) => set({ background })} />
                <ColorField label="Bottom color" value={style.backgroundEnd} onValue={(backgroundEnd) => set({ backgroundEnd })} />
                <Range label="Padding" value={style.padding} min={0} max={25} unit="%" onValue={(padding) => set({ padding })} />
            </Section>
            <Section title="Captions">
                <ColorField label="Text color" value={style.captionColor} onValue={(captionColor) => set({ captionColor })} />
                <Range label="Text size" value={style.captionSize} min={2} max={12} unit="%" onValue={(captionSize) => set({ captionSize })} />
                <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">Position</span>
                    <ToggleGroup
                        type="single"
                        variant="outline"
                        size="sm"
                        value={style.captionPosition}
                        onValueChange={(v) => v && set({ captionPosition: v as KitStyle["captionPosition"] })}
                        aria-label="Caption position"
                    >
                        <ToggleGroupItem value="top">Above</ToggleGroupItem>
                        <ToggleGroupItem value="bottom">Below</ToggleGroupItem>
                    </ToggleGroup>
                </div>
            </Section>
        </>
    );
}

export function StitchControls({ settings, onChange, direction }: { settings: KitSettings; onChange: Change; direction: "vertical" | "horizontal" }) {
    const stitch = settings.stitch;
    return (
        <Section title="Layout">
            <Range label="Gap and edge" value={stitch.gap} min={0} max={200} unit=" px" onValue={(gap) => onChange({ stitch: { ...stitch, gap } })} />
            <SwitchField
                label={direction === "vertical" ? "Scale to the same width" : "Scale to the same height"}
                checked={stitch.match}
                onChecked={(match) => onChange({ stitch: { ...stitch, match } })}
            />
            <ColorField label="Background" value={settings.style.background} onValue={(background) => onChange({ style: { ...settings.style, background } })} />
        </Section>
    );
}

export function TargetControls({ targets, onChange }: { targets: Target[]; onChange: (targets: Target[]) => void }) {
    const presetId = useId();
    const [width, setWidth] = useState("");
    const [height, setHeight] = useState("");
    const full = targets.length >= KIT_LIMITS.maxTargets;
    const has = (w: number, h: number) => targets.some((t) => t.width === w && t.height === h);
    const presets = TARGET_PRESETS.filter((p) => !has(p.width, p.height));
    const w = targetSide(Number(width));
    const h = targetSide(Number(height));
    const add = (target: Target) => onChange(normalizeTargets([...targets, target]));

    return (
        <Section title="Export sizes">
            {targets.length === 0 ? (
                <p className="text-xs text-muted-foreground">No sizes chosen: each screenshot exports at its own framed size.</p>
            ) : (
                <ul className="flex flex-col divide-y border text-xs" aria-label="Export sizes">
                    {targets.map((t) => (
                        <li key={`${t.width}x${t.height}`} className="flex items-center gap-2 px-2 py-1.5">
                            <span className="min-w-0 flex-1 truncate">{t.label}</span>
                            <span className="font-mono">
                                {t.width}×{t.height}
                            </span>
                            <Button variant="ghost" size="icon-sm" aria-label={`Remove ${t.label} ${t.width}×${t.height}`} onClick={() => onChange(targets.filter((x) => x !== t))}>
                                <X />
                            </Button>
                        </li>
                    ))}
                </ul>
            )}
            <div className="flex flex-col gap-1.5">
                <Label htmlFor={presetId}>Add a preset</Label>
                <Select value="" onValueChange={(v) => add(TARGET_PRESETS.find((p) => p.id === v)!)} disabled={full || presets.length === 0}>
                    <SelectTrigger id={presetId} className="w-full">
                        <SelectValue placeholder={full ? `Up to ${KIT_LIMITS.maxTargets} sizes` : "Choose a size"} />
                    </SelectTrigger>
                    <SelectContent>
                        {presets.map((p) => (
                            <SelectItem key={p.id} value={p.id}>
                                {p.label} · {p.width}×{p.height}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>
            <form
                className="flex items-end gap-2"
                onSubmit={(e) => {
                    e.preventDefault();
                    if (!w || !h) return;
                    add({ id: `custom-${w}x${h}`, label: "Custom size", width: w, height: h });
                    setWidth("");
                    setHeight("");
                }}
            >
                <SizeInput label="Width" value={width} onValue={setWidth} />
                <SizeInput label="Height" value={height} onValue={setHeight} />
                <Button type="submit" variant="outline" size="icon" aria-label="Add custom size" disabled={full || !w || !h || has(w, h)}>
                    <Plus />
                </Button>
            </form>
            {(width || height) && (!w || !h) && (
                <p className="text-xs text-muted-foreground">
                    Use whole pixels from {KIT_LIMITS.minTargetSide} to {KIT_LIMITS.maxTargetSide.toLocaleString("en-US")}.
                </p>
            )}
        </Section>
    );
}

function SizeInput({ label, value, onValue }: { label: string; value: string; onValue: (v: string) => void }) {
    const id = useId();
    return (
        <div className="flex min-w-0 flex-1 flex-col gap-1">
            <Label htmlFor={id} className="text-xs text-muted-foreground">
                {label}
            </Label>
            <Input id={id} type="number" inputMode="numeric" min={KIT_LIMITS.minTargetSide} max={KIT_LIMITS.maxTargetSide} value={value} onChange={(e) => onValue(e.target.value)} />
        </div>
    );
}
