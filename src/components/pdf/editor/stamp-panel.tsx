"use client";

import { useId } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { colorToHex, hexToColor, newId, pageSet, type Stamp, type StampPosition } from "@/lib/pdf/editor-pages";
import { Range } from "./page-editor";

const POSITIONS: { value: StampPosition; label: string }[] = [
    { value: "top-left", label: "Top left" },
    { value: "top-center", label: "Top center" },
    { value: "top-right", label: "Top right" },
    { value: "middle-center", label: "Center" },
    { value: "bottom-left", label: "Bottom left" },
    { value: "bottom-center", label: "Bottom center" },
    { value: "bottom-right", label: "Bottom right" },
];

const LABELS: Record<Stamp["kind"], string> = {
    watermark: "Watermark",
    "page-number": "Page numbers",
    header: "Header",
    footer: "Footer",
    date: "Date",
};

export function makeStamp(kind: Stamp["kind"]): Stamp {
    const common = { id: newId("s"), color: { r: 0.15, g: 0.15, b: 0.15 }, opacity: 1, angle: 0, pages: "", start: 1, margin: 28, size: 10 };
    switch (kind) {
        case "watermark":
            return { ...common, kind, text: "CONFIDENTIAL", position: "middle-center", size: 54, color: { r: 0.8, g: 0.1, b: 0.1 }, opacity: 0.18, angle: 45 };
        case "page-number":
            return { ...common, kind, text: "{n} / {total}", position: "bottom-center" };
        case "header":
            return { ...common, kind, text: "{file}", position: "top-center" };
        case "footer":
            return { ...common, kind, text: "Page {n} of {total}", position: "bottom-right" };
        case "date":
            return { ...common, kind, text: "{date}", position: "top-right" };
    }
}

/** Editors for text stamped on every selected output page. */
export function StampPanel({ stamps, onChange, kinds, pageCount, single }: {
    stamps: Stamp[];
    onChange: (next: Stamp[]) => void;
    kinds: Stamp["kind"][];
    pageCount: number;
    /** Tool pages that edit exactly one stamp of a fixed kind. */
    single?: boolean;
}) {
    const update = (id: string, patch: Partial<Stamp>) => onChange(stamps.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    return (
        <div className="flex flex-col gap-4">
            {stamps.map((stamp) => (
                <StampEditor
                    key={stamp.id}
                    stamp={stamp}
                    pageCount={pageCount}
                    onChange={(patch) => update(stamp.id, patch)}
                    onRemove={single ? undefined : () => onChange(stamps.filter((s) => s.id !== stamp.id))}
                />
            ))}
            {!single && (
                <div className="flex flex-wrap gap-2">
                    {kinds.map((kind) => (
                        <Button key={kind} variant="outline" size="sm" onClick={() => onChange([...stamps, makeStamp(kind)])}>
                            <Plus />
                            {LABELS[kind]}
                        </Button>
                    ))}
                </div>
            )}
        </div>
    );
}

function StampEditor({ stamp, pageCount, onChange, onRemove }: {
    stamp: Stamp;
    pageCount: number;
    onChange: (patch: Partial<Stamp>) => void;
    onRemove?: () => void;
}) {
    const id = useId();
    const range = pageSet(stamp.pages, pageCount);
    const numbered = stamp.kind === "page-number" || stamp.text.includes("{n}");
    return (
        <fieldset className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
            <legend className="flex items-center gap-2 px-1 text-xs font-medium">
                {LABELS[stamp.kind]}
                {onRemove && (
                    <Button variant="ghost" size="icon-xs" aria-label={`Remove ${LABELS[stamp.kind].toLowerCase()}`} onClick={onRemove}>
                        <Trash2 />
                    </Button>
                )}
            </legend>
            <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label htmlFor={`${id}-text`}>Text</Label>
                <Input id={`${id}-text`} value={stamp.text} onChange={(e) => onChange({ text: e.target.value })} />
                <p className="text-xs text-muted-foreground">
                    Use <code>{"{n}"}</code> for the page number, <code>{"{total}"}</code>, <code>{"{date}"}</code> and <code>{"{file}"}</code>.
                </p>
            </div>
            <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-pos`}>Position</Label>
                <Select value={stamp.position} onValueChange={(v) => onChange({ position: v as StampPosition })}>
                    <SelectTrigger id={`${id}-pos`} className="w-full">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {POSITIONS.map((p) => (
                            <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>
            <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-pages`}>Pages</Label>
                <Input
                    id={`${id}-pages`}
                    value={stamp.pages}
                    placeholder={`All (1–${pageCount})`}
                    aria-invalid={!range.ok}
                    onChange={(e) => onChange({ pages: e.target.value })}
                />
                {!range.ok && <p className="text-xs text-destructive">{range.error}</p>}
            </div>
            {numbered && (
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${id}-start`}>First number</Label>
                    <Input id={`${id}-start`} type="number" min={0} value={stamp.start} onChange={(e) => onChange({ start: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
                </div>
            )}
            <div className="flex items-center gap-2">
                <Label htmlFor={`${id}-color`}>Color</Label>
                <input id={`${id}-color`} type="color" value={colorToHex(stamp.color)} onChange={(e) => onChange({ color: hexToColor(e.target.value) })} className="h-7 w-10 rounded-md border bg-transparent" />
            </div>
            <Range label="Size" value={stamp.size} min={6} max={120} onChange={(size) => onChange({ size })} unit="pt" />
            <Range label="Opacity" value={Math.round(stamp.opacity * 100)} min={5} max={100} onChange={(v) => onChange({ opacity: v / 100 })} unit="%" />
            {stamp.kind === "watermark" && <Range label="Angle" value={stamp.angle} min={-90} max={90} step={5} onChange={(angle) => onChange({ angle })} unit="°" />}
            {stamp.position !== "middle-center" && <Range label="Margin" value={stamp.margin} min={0} max={120} onChange={(margin) => onChange({ margin })} unit="pt" />}
        </fieldset>
    );
}
