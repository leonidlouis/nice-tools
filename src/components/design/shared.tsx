"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, Copy, Dices, Download, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { downloadBlob } from "@/lib/download";
import { exportTokens, isColor, randomSeed, toHexColor, TOKEN_FORMATS, VIEWPORTS, type TokenFormat, type TokenSet } from "@/lib/design-wave-4";
import { formatBytes } from "@/lib/image-engine";
import { cn } from "@/lib/utils";
import { panel, stage } from "@/components/workbench";

// ------------------------------------------------------------------ layout

/** Controls in a framed panel on the left, preview and code on the dark stage; stacks on phones. */
export function ToolLayout({ controls, preview }: { controls: ReactNode; preview: ReactNode }) {
    return (
        <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
            <div className={cn(panel, "flex min-w-0 flex-col gap-4")}>{controls}</div>
            <section aria-label="Preview and code" className={cn(stage, "min-w-0 p-3 sm:p-4")}>
                <div className="dark flex min-w-0 flex-col gap-4 text-foreground">{preview}</div>
            </section>
        </div>
    );
}

export function Group({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
    return (
        <fieldset className="flex min-w-0 flex-col gap-3 rounded-md border p-3">
            <legend className="flex w-full items-center justify-between gap-2 px-1 text-xs font-medium">
                <span>{title}</span>
                {actions}
            </legend>
            {children}
        </fieldset>
    );
}

export function Notice({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "warning" | "error" }) {
    if (tone === "error") {
        return (
            <Alert variant="destructive" role="alert">
                <AlertDescription>{children}</AlertDescription>
            </Alert>
        );
    }
    return <p className={cn("text-xs", tone === "warning" ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>{children}</p>;
}

// ------------------------------------------------------------------ inputs

export function NumberControl({
    label,
    value,
    onChange,
    min,
    max,
    step = 1,
    unit,
    slider = true,
}: {
    label: string;
    value: number;
    onChange: (value: number) => void;
    min: number;
    max: number;
    step?: number;
    unit?: string;
    slider?: boolean;
}) {
    const id = useId();
    const [draft, setDraft] = useState<string | null>(null);
    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor={id} className="text-xs text-muted-foreground">
                {label}
                {unit ? ` (${unit})` : ""}
            </Label>
            <div className="flex items-center gap-3">
                {slider && (
                    <Slider
                        aria-label={label}
                        min={min}
                        max={max}
                        step={step}
                        value={[Math.min(max, Math.max(min, value))]}
                        onValueChange={([v]) => onChange(v)}
                        className="flex-1"
                    />
                )}
                <Input
                    id={id}
                    type="number"
                    inputMode="decimal"
                    min={min}
                    max={max}
                    step={step}
                    value={draft ?? String(value)}
                    className={slider ? "w-20 shrink-0" : "w-full"}
                    onChange={(e) => {
                        setDraft(e.target.value);
                        const n = Number(e.target.value);
                        if (e.target.value.trim() !== "" && Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
                    }}
                    onBlur={() => setDraft(null)}
                />
            </div>
        </div>
    );
}

/** Native color picker plus a text field that accepts any CSS color. */
export function ColorControl({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
    const id = useId();
    const [draft, setDraft] = useState<string | null>(null);
    const invalid = draft !== null && !isColor(draft);
    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor={id} className="text-xs text-muted-foreground">
                {label}
            </Label>
            <div className="flex items-center gap-2">
                <input
                    type="color"
                    aria-label={`${label} picker`}
                    value={toHexColor(value)}
                    onChange={(e) => {
                        setDraft(null);
                        onChange(e.target.value);
                    }}
                    className="h-8 w-10 shrink-0 cursor-pointer rounded-md border bg-transparent p-0.5"
                />
                <Input
                    id={id}
                    value={draft ?? value}
                    aria-invalid={invalid || undefined}
                    spellCheck={false}
                    className="font-mono"
                    onChange={(e) => {
                        setDraft(e.target.value);
                        if (isColor(e.target.value)) onChange(e.target.value.trim());
                    }}
                    onBlur={() => setDraft(null)}
                />
            </div>
        </div>
    );
}

export function SelectControl<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void }) {
    const id = useId();
    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor={id} className="text-xs text-muted-foreground">
                {label}
            </Label>
            <Select value={value} onValueChange={(v) => onChange(v as T)}>
                <SelectTrigger id={id} className="w-full">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {options.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                            {o.label}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );
}

export function SwitchControl({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
    const id = useId();
    return (
        <div className="flex items-center justify-between gap-3">
            <Label htmlFor={id} className="text-xs">
                {label}
            </Label>
            <Switch id={id} checked={checked} onCheckedChange={onChange} />
        </div>
    );
}

export function TextControl({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string }) {
    const id = useId();
    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor={id} className="text-xs text-muted-foreground">
                {label}
            </Label>
            <Input id={id} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
        </div>
    );
}

export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void }) {
    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">{label}</span>
            <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                value={value}
                onValueChange={(v) => v && onChange(v as T)}
                aria-label={label}
                className="flex w-full flex-wrap"
            >
                {options.map((o) => (
                    <ToggleGroupItem key={o.value} value={o.value} className="flex-1">
                        {o.label}
                    </ToggleGroupItem>
                ))}
            </ToggleGroup>
        </div>
    );
}

export function SeedControl({ seed, onSeed }: { seed: number; onSeed: (seed: number) => void }) {
    return (
        <div className="flex items-end gap-2">
            <div className="flex-1">
                <NumberControl label="Seed" value={seed} min={0} max={999999} onChange={(v) => onSeed(Math.round(v))} slider={false} />
            </div>
            <Button variant="outline" onClick={() => onSeed(randomSeed())}>
                <Dices />
                Shuffle
            </Button>
        </div>
    );
}

// ------------------------------------------------------------------ output

export function useCopy() {
    const [copied, setCopied] = useState<string | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    useEffect(() => () => clearTimeout(timer.current), []);
    const copy = async (text: string, key = "default") => {
        await navigator.clipboard.writeText(text);
        setCopied(key);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(null), 1500);
    };
    return { copied, copy };
}

export function CodeOutput({ title = "CSS", code, filename, mime = "text/css" }: { title?: string; code: string; filename?: string; mime?: string }) {
    const { copied, copy } = useCopy();
    return (
        <div className="flex min-w-0 flex-col overflow-hidden rounded-md border">
            <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-3 py-1.5">
                <h3 className="text-xs font-medium">{title}</h3>
                <div className="flex gap-1">
                    <Button variant="ghost" size="sm" onClick={() => void copy(code)}>
                        {copied ? <Check /> : <Copy />}
                        {copied ? "Copied" : "Copy"}
                    </Button>
                    {filename && (
                        <Button variant="ghost" size="sm" onClick={() => downloadBlob(new Blob([code], { type: `${mime};charset=utf-8` }), filename)}>
                            <Download />
                            Download
                        </Button>
                    )}
                </div>
            </div>
            <pre className="max-h-80 overflow-auto p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all" tabIndex={0} aria-label={`${title} code`}>
                {code}
            </pre>
        </div>
    );
}

/** Design tokens in every supported format, copyable or downloadable. */
export function TokenOutput({ sets, name }: { sets: readonly TokenSet[]; name: string }) {
    const [format, setFormat] = useState<TokenFormat>("css");
    const info = TOKEN_FORMATS.find((f) => f.value === format)!;
    return (
        <div className="flex min-w-0 flex-col gap-2">
            <SelectControl label="Token format" value={format} options={TOKEN_FORMATS} onChange={setFormat} />
            <CodeOutput title={info.label} code={exportTokens(sets, format)} filename={`${name}.${info.ext}`} mime={info.mime} />
        </div>
    );
}

/** Export button for canvas output: encodes, re-reads the PNG header, then saves. */
export function PngExport({ render, filename, label = "Download PNG" }: { render: () => Promise<{ blob: Blob; width: number; height: number }>; filename: string; label?: string }) {
    const [state, setState] = useState<{ busy: boolean; done?: string; error?: string }>({ busy: false });
    return (
        <div className="flex flex-wrap items-center gap-3">
            <Button
                disabled={state.busy}
                onClick={async () => {
                    setState({ busy: true });
                    try {
                        const out = await render();
                        downloadBlob(out.blob, filename);
                        setState({ busy: false, done: `${filename} · ${out.width}×${out.height} px · ${formatBytes(out.blob.size)}` });
                    } catch (e) {
                        setState({ busy: false, error: e instanceof Error ? e.message : "The image could not be exported." });
                    }
                }}
            >
                {state.busy ? <Loader2 className="animate-spin" /> : <Download />}
                {label}
            </Button>
            <span className="text-xs text-muted-foreground" aria-live="polite">
                {state.done ? `Saved ${state.done}` : ""}
            </span>
            {state.error && <Notice tone="error">{state.error}</Notice>}
        </div>
    );
}

// ------------------------------------------------------------------ previews

export type Surface = "light" | "dark" | "checker";
export const SURFACES: readonly { value: Surface; label: string }[] = [
    { value: "light", label: "Light" },
    { value: "dark", label: "Dark" },
    { value: "checker", label: "Transparent" },
];

export const surfaceClass: Record<Surface, string> = {
    light: "bg-white text-neutral-900",
    dark: "bg-neutral-900 text-neutral-50",
    checker:
        "bg-white text-neutral-900 bg-[length:16px_16px] bg-[linear-gradient(45deg,#e5e5e5_25%,transparent_25%),linear-gradient(-45deg,#e5e5e5_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#e5e5e5_75%),linear-gradient(-45deg,transparent_75%,#e5e5e5_75%)] bg-[position:0_0,0_8px,8px_-8px,-8px_0]",
};

export function PreviewBox({ surface = "light", children, className, label = "Preview" }: { surface?: Surface; children: ReactNode; className?: string; label?: string }) {
    return (
        <div role="img" aria-label={label} className={cn("relative flex min-h-56 items-center justify-center overflow-hidden rounded-sm p-6 sm:min-h-72", surfaceClass[surface], className)}>
            {children}
        </div>
    );
}

/**
 * A real viewport: an iframe sized to `width` CSS px so vw units and media
 * queries resolve against it, scaled down to fit the column.
 */
export function ViewportFrame({ width, height, css, body, title }: { width: number; height: number; css: string; body: string; title: string }) {
    const outer = useRef<HTMLDivElement>(null);
    const [available, setAvailable] = useState(0);
    useEffect(() => {
        const el = outer.current;
        if (!el) return;
        const observer = new ResizeObserver(([entry]) => setAvailable(entry.contentRect.width));
        observer.observe(el);
        return () => observer.disconnect();
    }, []);
    const scale = available ? Math.min(1, available / width) : 1;
    const doc = `<!doctype html><html><head><meta charset="utf-8"><style>*,*::before,*::after{box-sizing:border-box}html{color-scheme:light}body{margin:0;padding:24px;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#18181b;background:#fff}${css}</style></head><body>${body}</body></html>`;
    return (
        <div ref={outer} className="min-w-0 overflow-hidden rounded-sm bg-white" style={{ height: height * scale }}>
            <iframe
                title={title}
                sandbox=""
                srcDoc={doc}
                style={{ width, height, transform: `scale(${scale})`, transformOrigin: "0 0", border: 0, display: "block", background: "#fff" }}
            />
        </div>
    );
}

export function ViewportPicker({ value, onChange }: { value: number; onChange: (width: number) => void }) {
    return (
        <div className="flex flex-col gap-2">
            <Segmented
                label="Viewport"
                value={String(VIEWPORTS.some((v) => v.width === value) ? value : "")}
                options={VIEWPORTS.map((v) => ({ value: String(v.width), label: `${v.label} ${v.width}` }))}
                onChange={(v) => onChange(Number(v))}
            />
            <NumberControl label="Viewport width" unit="px" value={value} min={280} max={2560} onChange={(v) => onChange(Math.round(v))} />
        </div>
    );
}

export const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
