"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { DropZone } from "@/components/drop-zone";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
    loadBrotli,
    featureLabel,
    FONT_LIMIT_BYTES,
    fontFaceCss,
    FORMAT_SUPPORT,
    inspectFont,
    sampleCodePoints,
    sniffFont,
    toggleableFeatures,
    weightName,
    WIDTH_PERCENT,
    type FontReport,
} from "@/lib/design-wave-4-font";
import { num } from "@/lib/design-wave-4";
import { formatBytes } from "@/lib/image-engine";
import { cn } from "@/lib/utils";
import { CodeOutput, Group, Notice, NumberControl, SwitchControl, ToolLayout } from "./shared";

type Loaded = { file: File; report: FontReport; family: string; previewError?: string };

let nextFace = 1;

export function FontInspectorTool() {
    const dropId = useId();
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Remove the previous FontFace when a new file replaces it.
    useEffect(() => {
        if (!loaded) return;
        const faces = [...document.fonts].filter((f) => f.family.replace(/"/g, "") === loaded.family);
        return () => faces.forEach((f) => document.fonts.delete(f));
    }, [loaded]);

    const open = async (files: File[]) => {
        const file = files[0];
        if (!file) return;
        setBusy(true);
        setError(null);
        try {
            if (file.size > FONT_LIMIT_BYTES) throw new Error(`Fonts up to ${FONT_LIMIT_BYTES / 1024 / 1024} MB can be inspected.`);
            const bytes = new Uint8Array(await file.arrayBuffer());
            const report = await inspectFont(bytes, { brotli: sniffFont(bytes) === "woff2" ? await loadBrotli() : null });
            const family = `nice-inspect-${nextFace++}`;
            let previewError: string | undefined;
            try {
                const face = new FontFace(family, bytes.slice().buffer);
                await face.load();
                document.fonts.add(face);
            } catch {
                previewError = "This browser could not load the font for a live preview. The table details below come straight from the file.";
            }
            setLoaded({ file, report, family, previewError });
        } catch (e) {
            setLoaded(null);
            setError(e instanceof Error ? e.message : "This font could not be read.");
        } finally {
            setBusy(false);
        }
    };

    return (
        <ToolLayout
            controls={
                <>
                    <DropZone
                        inputId={dropId}
                        onFilesAdded={(files) => void open(files)}
                        multiple={false}
                        accept=".ttf,.otf,.ttc,.otc,.woff,.woff2,font/*,application/font-woff,application/x-font-ttf"
                        validator={() => true}
                        instructionText={loaded ? "Drop another font to replace it" : "Drop a font file"}
                        descriptionText="TTF, OTF, TTC, WOFF or WOFF2 · read on this device"
                        className={loaded ? "min-h-[120px]" : "min-h-[160px] sm:min-h-[200px]"}
                    />
                    {busy && (
                        <p className="flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
                            <Loader2 className="size-3.5 animate-spin" /> Reading tables…
                        </p>
                    )}
                    {error && <Notice tone="error">{error}</Notice>}
                    <Group title="Format support">
                        <dl className="grid gap-2 text-xs">
                            {FORMAT_SUPPORT.map((f) => (
                                <div key={f.format} className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2">
                                    <dt className="font-medium">{f.format}</dt>
                                    <dd className="text-muted-foreground">{f.support}</dd>
                                </div>
                            ))}
                        </dl>
                    </Group>
                </>
            }
            preview={loaded ? <FontDetails key={loaded.family} loaded={loaded} /> : <p className="text-sm text-muted-foreground">Choose a font file to see its names, metrics, character coverage, variable axes and OpenType features.</p>}
        />
    );
}

function FontDetails({ loaded }: { loaded: Loaded }) {
    const { report, file, family } = loaded;
    const [text, setText] = useState("Sphinx of black quartz, judge my vow. 0123456789");
    const [size, setSize] = useState(40);
    const [axes, setAxes] = useState<Record<string, number>>(() => Object.fromEntries(report.axes.map((a) => [a.tag, a.default])));
    const [features, setFeatures] = useState<Record<string, boolean>>({});
    const glyphs = useMemo(() => sampleCodePoints(report.ranges, 192), [report.ranges]);
    const variation = report.axes.map((a) => `"${a.tag}" ${num(axes[a.tag] ?? a.default, 2)}`).join(", ");
    const featureSettings = Object.entries(features)
        .map(([tag, on]) => `"${tag}" ${on ? 1 : 0}`)
        .join(", ");
    const previewStyle = { fontFamily: `"${family}", system-ui`, fontVariationSettings: variation || undefined, fontFeatureSettings: featureSettings || undefined };
    const upm = report.unitsPerEm;
    const metricRows = Object.entries(report.metrics).map(([k, v]) => [k.replace(/([A-Z])/g, " $1").toLowerCase(), `${v}${upm ? ` (${num(v / upm, 3)} em)` : ""}`]);
    const facts: [string, string][] = [
        ["File", `${file.name} · ${formatBytes(report.fileSize)}`],
        ["Format", report.formatLabel],
        ["Outlines", report.outlines ?? "—"],
        ["Family", report.family || "—"],
        ["Style", report.subfamily || "—"],
        ["Full name", report.fullName || "—"],
        ["PostScript name", report.postScriptName || "—"],
        ["Version", report.version || "—"],
        ["Glyphs", report.glyphCount?.toLocaleString() ?? "—"],
        ["Characters mapped", report.detail === "full" ? report.characters.toLocaleString() : "—"],
        ["Units per em", upm ? String(upm) : "—"],
        ["Weight", report.weightClass ? `${report.weightClass} ${weightName(report.weightClass)}` : "—"],
        ["Width", report.widthClass ? `${WIDTH_PERCENT[report.widthClass - 1] ?? "?"}% (class ${report.widthClass})` : "—"],
        ["Italic angle", report.italicAngle !== null ? `${num(report.italicAngle, 2)}°` : "—"],
        ["Monospaced", report.monospace === null ? "—" : report.monospace ? "Yes" : "No"],
        ["Style flags", report.styleFlags.join(", ") || "—"],
        ["Embedding", report.embedding ?? "—"],
        ["Vendor", report.vendor ?? "—"],
        ["Created", report.created ?? "—"],
        ["Modified", report.modified ?? "—"],
    ];
    const json = JSON.stringify({ ...report, ranges: report.ranges.length > 200 ? `${report.ranges.length} ranges` : report.ranges }, null, 2);
    return (
        <>
            <div className="flex flex-wrap gap-1.5">
                <Badge variant="secondary">{report.formatLabel}</Badge>
                {report.axes.length > 0 && <Badge>Variable · {report.axes.length} axes</Badge>}
                {report.color.length > 0 && <Badge variant="outline">Color ({report.color.join(", ")})</Badge>}
                {report.fontCount > 1 && <Badge variant="outline">{report.fontCount} fonts</Badge>}
                <Badge variant="outline">{report.detail === "full" ? "Full table details" : "Directory only"}</Badge>
            </div>
            {report.notes.map((n) => (
                <Notice key={n} tone="warning">
                    {n}
                </Notice>
            ))}
            {loaded.previewError ? (
                <Notice tone="warning">{loaded.previewError}</Notice>
            ) : (
                <Group title="Live preview">
                    <Textarea aria-label="Preview text" value={text} onChange={(e) => setText(e.target.value)} className="min-h-16 text-sm" />
                    <NumberControl label="Size" unit="px" value={size} min={8} max={160} onChange={setSize} />
                    <p className="min-h-16 leading-tight break-words" style={{ ...previewStyle, fontSize: size }}>
                        {text}
                    </p>
                    {report.axes.map((a) => (
                        <NumberControl key={a.tag} label={`${a.name} (${a.tag})${a.hidden ? " · hidden" : ""}`} value={axes[a.tag] ?? a.default} min={a.min} max={a.max} step={a.max - a.min > 20 ? 1 : 0.1} onChange={(v) => setAxes((s) => ({ ...s, [a.tag]: v }))} />
                    ))}
                    {toggleableFeatures(report.features).length > 0 && (
                        <div className="grid gap-2 sm:grid-cols-2">
                            {toggleableFeatures(report.features).map((tag) => (
                                <SwitchControl
                                    key={tag}
                                    label={`${tag} · ${featureLabel(tag)}`}
                                    checked={features[tag] ?? ["kern", "liga", "calt"].includes(tag)}
                                    onChange={(on) => setFeatures((s) => ({ ...s, [tag]: on }))}
                                />
                            ))}
                        </div>
                    )}
                </Group>
            )}
            <dl className="grid gap-x-4 gap-y-2 rounded-md border p-3 text-xs sm:grid-cols-2">
                {facts.map(([k, v]) => (
                    <div key={k} className="grid grid-cols-[8rem_minmax(0,1fr)] gap-2">
                        <dt className="text-muted-foreground">{k}</dt>
                        <dd className="break-words">{v}</dd>
                    </div>
                ))}
            </dl>
            {report.axes.length > 0 && (
                <Group title="Variable axes">
                    <Table head={["Axis", "Min", "Default", "Max"]} rows={report.axes.map((a) => [`${a.name} (${a.tag})`, num(a.min, 2), num(a.default, 2), num(a.max, 2)])} />
                    {report.instances.length > 0 && <p className="text-xs text-muted-foreground">Named instances: {report.instances.join(", ")}</p>}
                </Group>
            )}
            {report.blocks.length > 0 && (
                <Group title="Character coverage">
                    <Table head={["Unicode block", "Covered", "Range"]} rows={report.blocks.map((b) => [b.name, `${b.covered} of ${b.end - b.start + 1}`, `U+${hex(b.start)}–${hex(b.end)}`])} />
                </Group>
            )}
            {!loaded.previewError && glyphs.length > 0 && (
                <Group title={`Glyphs (first ${glyphs.length})`}>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(2.5rem,1fr))] border-t border-l" style={previewStyle}>
                        {glyphs.map((c) => (
                            <span key={c} title={`U+${hex(c)}`} className="flex aspect-square items-center justify-center border-r border-b text-xl">
                                {String.fromCodePoint(c)}
                            </span>
                        ))}
                    </div>
                </Group>
            )}
            {report.features.length > 0 && (
                <Group title={`OpenType features (${report.features.length})`}>
                    <ul className="flex flex-wrap gap-1.5">
                        {report.features.map((f) => (
                            <li key={f}>
                                <Badge variant="outline" title={featureLabel(f)}>
                                    {f}
                                </Badge>
                            </li>
                        ))}
                    </ul>
                </Group>
            )}
            {metricRows.length > 0 && (
                <Group title="Vertical metrics">
                    <Table head={["Metric", "Font units"]} rows={metricRows} />
                </Group>
            )}
            {report.names.length > 0 && (
                <Group title="Name table">
                    <Table head={["ID", "Name", "Value"]} rows={report.names.map((n) => [String(n.id), n.label, n.value])} />
                </Group>
            )}
            <Group title={`Tables (${report.tables.length})`}>
                <Table
                    head={["Tag", "Size", ...(report.format === "woff" ? ["Compressed"] : []), ...(report.format === "woff2" ? ["Transformed"] : [])]}
                    rows={report.tables.map((t) => [t.tag, formatBytes(t.length), ...(report.format === "woff" ? [formatBytes(t.compressedLength ?? t.length)] : []), ...(report.format === "woff2" ? [t.transformed ? "Yes" : "No"] : [])])}
                />
            </Group>
            <CodeOutput code={fontFaceCss(report, file.name)} filename={`${report.postScriptName || "font"}-font-face.css`} title="@font-face" />
            <CodeOutput code={json} filename={`${report.postScriptName || "font"}-report.json`} title="Report (JSON)" mime="application/json" />
        </>
    );
}

const hex = (n: number) => n.toString(16).toUpperCase().padStart(4, "0");

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
    return (
        <div className="max-h-80 overflow-auto">
            <table className="w-full text-xs">
                <thead className="sticky top-0 bg-background">
                    <tr className="border-b text-left text-muted-foreground">
                        {head.map((h) => (
                            <th key={h} className="py-1 pr-3 font-normal">
                                {h}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {rows.map((r, i) => (
                        <tr key={i} className="border-b last:border-0">
                            {r.map((c, k) => (
                                <td key={k} className={cn("py-1 pr-3 align-top break-words", k > 0 && "font-mono")}>
                                    {c}
                                </td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
