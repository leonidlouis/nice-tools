"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { gradientLayer, type Background } from "@/lib/design-wave-4";
import { CODE_LANGUAGES, CODE_THEMES, codeHtml, drawCodeCard, exportPng, type CodeCardSettings, type CodeLanguage } from "@/lib/design-wave-4-graphics";
import { CodeOutput, Notice, NumberControl, PngExport, Segmented, SelectControl, SwitchControl, TextControl, ToolLayout, useCopy } from "./shared";

const SAMPLE = `// Debounce any function
export function debounce<T extends unknown[]>(fn: (...args: T) => void, wait = 200) {
  let timer: ReturnType<typeof setTimeout> | undefined
  return (...args: T) => {
    clearTimeout(timer)
    timer = setTimeout(() => fn(...args), wait)
  }
}`;

const BACKGROUNDS: Record<string, Background | null> = {
    Lagoon: { color: "#0f766e", layers: [gradientLayer({ kind: "linear", angle: 135, shape: "circle", at: [50, 50], stops: [{ color: "#2dd4bf", at: 0 }, { color: "#0f766e", at: 100 }] })] },
    Sunset: { color: "#f97316", layers: [gradientLayer({ kind: "linear", angle: 135, shape: "circle", at: [50, 50], stops: [{ color: "#fb923c", at: 0 }, { color: "#ec4899", at: 55 }, { color: "#8b5cf6", at: 100 }] })] },
    Slate: { color: "#1e293b", layers: [gradientLayer({ kind: "radial", angle: 0, shape: "ellipse", at: [30, 20], stops: [{ color: "#475569", at: 0 }, { color: "#0f172a", at: 100 }] })] },
    Paper: { color: "#e7e5e4", layers: [] },
    None: null,
};

/** The page's monospace stack (Geist Mono via next/font), read from a styled probe element. */
function useMonoFamily() {
    const [family, setFamily] = useState<string | null>(null);
    useEffect(() => {
        const probe = document.createElement("span");
        probe.className = "font-mono";
        document.body.appendChild(probe);
        const stack = getComputedStyle(probe).fontFamily || "ui-monospace, monospace";
        probe.remove();
        let cancelled = false;
        void document.fonts.load(`16px ${stack}`).finally(() => !cancelled && setFamily(stack));
        return () => {
            cancelled = true;
        };
    }, []);
    return family;
}

export function CodeImageTool() {
    const family = useMonoFamily();
    const [code, setCode] = useState(SAMPLE);
    const [language, setLanguage] = useState<CodeLanguage>("typescript");
    const [theme, setTheme] = useState("lagoon");
    const [background, setBackground] = useState("Lagoon");
    const [opts, setOpts] = useState({ fontSize: 15, padding: 56, radius: 12, lineNumbers: true, windowChrome: true, title: "debounce.ts", tabSize: 2 });
    const [scale, setScale] = useState("2");
    const { copied, copy } = useCopy();
    const [clipboard, setClipboard] = useState<string | null>(null);
    const preview = useRef<HTMLCanvasElement>(null);

    const settings = useMemo<CodeCardSettings | null>(
        () => (family ? { code, language, theme, background: BACKGROUNDS[background], scale: Number(scale), fontFamily: family, ...opts } : null),
        [family, code, language, theme, background, opts, scale],
    );
    const drawn = useMemo(() => {
        if (!settings) return { canvas: null, error: null };
        try {
            return { canvas: drawCodeCard({ ...settings, scale: 2 }), error: null };
        } catch (e) {
            return { canvas: null, error: e instanceof Error ? e.message : "The card could not be drawn." };
        }
    }, [settings]);

    useEffect(() => {
        const target = preview.current;
        if (!target || !drawn.canvas) return;
        target.width = drawn.canvas.width;
        target.height = drawn.canvas.height;
        target.getContext("2d")!.drawImage(drawn.canvas, 0, 0);
    }, [drawn.canvas]);

    const render = async () => {
        if (!settings) throw new Error("Fonts are still loading.");
        return exportPng(drawCodeCard(settings));
    };
    const stem = (opts.title.trim() || "code").replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "-");

    return (
        <ToolLayout
            controls={
                <>
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor="code-input" className="text-xs text-muted-foreground">
                            Code
                        </label>
                        <Textarea id="code-input" value={code} onChange={(e) => setCode(e.target.value)} spellCheck={false} className="min-h-48 font-mono text-xs" />
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <SelectControl label="Language" value={language} options={CODE_LANGUAGES} onChange={setLanguage} />
                        <SelectControl label="Theme" value={theme} options={Object.entries(CODE_THEMES).map(([value, t]) => ({ value, label: t.label }))} onChange={setTheme} />
                        <SelectControl label="Background" value={background} options={Object.keys(BACKGROUNDS).map((value) => ({ value, label: value === "None" ? "None (transparent)" : value }))} onChange={setBackground} />
                        <TextControl label="Window title" value={opts.title} onChange={(title) => setOpts((o) => ({ ...o, title }))} />
                    </div>
                    <NumberControl label="Font size" unit="px" value={opts.fontSize} min={10} max={28} onChange={(fontSize) => setOpts((o) => ({ ...o, fontSize }))} />
                    {background !== "None" && <NumberControl label="Padding" unit="px" value={opts.padding} min={0} max={160} onChange={(padding) => setOpts((o) => ({ ...o, padding }))} />}
                    <NumberControl label="Corner radius" unit="px" value={opts.radius} min={0} max={32} onChange={(radius) => setOpts((o) => ({ ...o, radius }))} />
                    <SwitchControl label="Line numbers" checked={opts.lineNumbers} onChange={(lineNumbers) => setOpts((o) => ({ ...o, lineNumbers }))} />
                    <SwitchControl label="Window controls" checked={opts.windowChrome} onChange={(windowChrome) => setOpts((o) => ({ ...o, windowChrome }))} />
                    <Segmented
                        label="Tab width"
                        value={String(opts.tabSize)}
                        options={[
                            { value: "2", label: "2 spaces" },
                            { value: "4", label: "4 spaces" },
                        ]}
                        onChange={(v) => setOpts((o) => ({ ...o, tabSize: Number(v) }))}
                    />
                </>
            }
            preview={
                <>
                    {!family && <Notice>Loading the code font…</Notice>}
                    {drawn.error && <Notice tone="error">{drawn.error}</Notice>}
                    <div className="flex min-h-40 items-center justify-center overflow-auto rounded-md border bg-[length:16px_16px] bg-[linear-gradient(45deg,var(--muted)_25%,transparent_25%),linear-gradient(-45deg,var(--muted)_25%,transparent_25%),linear-gradient(45deg,transparent_75%,var(--muted)_75%),linear-gradient(-45deg,transparent_75%,var(--muted)_75%)] bg-[position:0_0,0_8px,8px_-8px,-8px_0] p-2">
                        {drawn.canvas && (
                            <canvas
                                ref={preview}
                                role="img"
                                aria-label={`Code card preview: ${opts.title || "code"}`}
                                className="h-auto max-w-full"
                                style={{ width: drawn.canvas.width / 2 }}
                            />
                        )}
                    </div>
                    <div className="flex flex-wrap items-end gap-3">
                        <div className="w-40">
                            <Segmented
                                label="Export scale"
                                value={scale}
                                options={[
                                    { value: "1", label: "1×" },
                                    { value: "2", label: "2×" },
                                    { value: "3", label: "3×" },
                                ]}
                                onChange={setScale}
                            />
                        </div>
                        <PngExport filename={`${stem}@${scale}x.png`} render={render} />
                        <Button
                            variant="outline"
                            disabled={!settings || typeof ClipboardItem === "undefined"}
                            onClick={async () => {
                                try {
                                    const png = await render();
                                    await navigator.clipboard.write([new ClipboardItem({ "image/png": png.blob })]);
                                    setClipboard("Image copied.");
                                } catch {
                                    setClipboard("This browser blocked copying images; download the PNG instead.");
                                }
                                setTimeout(() => setClipboard(null), 2500);
                            }}
                        >
                            <Copy />
                            Copy image
                        </Button>
                        <Button variant="outline" onClick={() => void copy(codeHtml({ code, language, theme }), "html")}>
                            {copied === "html" ? <Check /> : <Copy />}
                            Copy as HTML
                        </Button>
                    </div>
                    <p className="text-xs text-muted-foreground empty:hidden" aria-live="polite">
                        {clipboard ?? ""}
                    </p>
                    <div className="flex items-center gap-2">
                        <Badge variant="outline">{CODE_LANGUAGES.find((l) => l.value === language)!.label}</Badge>
                        <span className="text-xs text-muted-foreground">Highlighting runs on this device with a lightweight tokenizer; unusual syntax may stay uncolored.</span>
                    </div>
                    <CodeOutput title="HTML snippet" code={codeHtml({ code, language, theme })} mime="text/html" filename={`${stem}.html`} />
                </>
            }
        />
    );
}
