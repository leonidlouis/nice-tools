"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
    ArrowDown,
    ArrowDownUp,
    ArrowUp,
    CheckSquare,
    Copy,
    Download,
    FilePlus2,
    Loader2,
    RotateCcw,
    RotateCw,
    ScanSearch,
    Trash2,
    Undo2,
    X,
} from "lucide-react";
import { DropZone } from "@/components/drop-zone";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { downloadBlob } from "@/lib/download";
import { cn } from "@/lib/utils";
import {
    applyOrder,
    fillTemplate,
    interleave,
    move,
    newId,
    normalizeRotation,
    pageSet,
    parseRange,
    splitGroups,
    type EditPlan,
    type Overlay,
    type PageItem,
    type Stamp,
} from "@/lib/pdf/editor-pages";
import type { FormField } from "@/lib/pdf/editor";
import { MODES, type Mode } from "./editor/modes";
import { PageEditor, Range, type EditorImage, type StampPreview } from "./editor/page-editor";
import { PageGrid, type GridActions } from "./editor/page-grid";
import { PageImage, shownSize } from "./editor/page-image";
import { PdfViewer } from "./editor/pdf-viewer";
import { SignaturePad, type SignatureImage } from "./editor/signature-pad";
import { FormPanel, type FormValues } from "./editor/form-panel";
import { StampPanel, makeStamp } from "./editor/stamp-panel";
import { closeSource, isPdf, loadSource, pageInk, pdfError, type PdfSource } from "./editor/sources";
import { panel } from "@/components/workbench";

type Snapshot = { pages: PageItem[]; overlays: Record<string, Overlay[]> };
type Saved = { name: string; size: number; count: number; at: number };
type DateFormat = "locale" | "iso" | "long";

const pagesOf = (source: PdfSource, sourceIndex: number): PageItem[] =>
    source.pages.map((_, index) => ({ id: newId(), source: sourceIndex, index, rotation: 0 }));

const baseName = (name: string) => name.replace(/\.pdf$/i, "") || "document";

const formatSize = (n: number) => (n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(2)} MB`);

function formatDate(iso: string, format: DateFormat) {
    const d = new Date(`${iso}T12:00:00`);
    if (Number.isNaN(d.getTime())) return iso;
    if (format === "iso") return iso;
    return format === "long" ? d.toLocaleDateString(undefined, { dateStyle: "long" }) : d.toLocaleDateString();
}

function todayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Read, organize and write on PDFs in the browser. PDF.js renders previews and
 * pdf-lib writes the output, keeping the original page content as vectors.
 */
export function PdfEditorWorkspace({ slug }: { slug: string }) {
    const mode: Mode = MODES[slug] ?? MODES["pdf-organizer"];
    const id = useId();
    const [sources, setSources] = useState<PdfSource[]>([]);
    const [snap, setSnap] = useState<Snapshot>({ pages: [], overlays: {} });
    const [history, setHistory] = useState<Snapshot[]>([]);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const anchor = useRef<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [saved, setSaved] = useState<Saved | null>(null);
    const [saves, setSaves] = useState(0);

    const [stamps, setStamps] = useState<Stamp[]>(() => (mode.initialStamps ?? []).map(makeStamp));
    const [dateIso, setDateIso] = useState(todayIso);
    const [dateFormat, setDateFormat] = useState<DateFormat>("long");
    const [images, setImages] = useState<Record<string, SignatureImage>>({});
    const [padOpen, setPadOpen] = useState(false);
    const [editId, setEditId] = useState<string | null>(null);
    const [tab, setTab] = useState("pages");

    const [rangeText, setRangeText] = useState("");
    const [orderText, setOrderText] = useState("");
    const [splitMode, setSplitMode] = useState<"every" | "ranges">("every");
    const [splitEvery, setSplitEvery] = useState(1);
    const [splitRanges, setSplitRanges] = useState("");
    const [copies, setCopies] = useState(1);
    const [parity, setParity] = useState<"odd" | "even">("odd");
    const [reverseB, setReverseB] = useState(false);
    const [ink, setInk] = useState<Record<string, number>>({});
    const [threshold, setThreshold] = useState(0.3);
    const [keep, setKeep] = useState<Record<string, boolean>>({});
    const [scanning, setScanning] = useState(false);
    const [fields, setFields] = useState<FormField[] | null>(null);
    const [formValues, setFormValues] = useState<FormValues>({});
    const [flattenForms, setFlattenForms] = useState(mode.panel === "flatten");
    const [flattenAnnots, setFlattenAnnots] = useState(mode.panel === "flatten");
    const [annotCount, setAnnotCount] = useState<number | null>(null);

    const pages = snap.pages;
    const overlays = snap.overlays;
    const sourcesRef = useRef(sources);
    sourcesRef.current = sources;
    useEffect(() => () => sourcesRef.current.forEach(closeSource), []);

    /** Applies a change; `continued` folds it into the previous undo step (e.g. while dragging). */
    const commit = (next: Partial<Snapshot>, continued = false) => {
        if (!continued) setHistory((h) => [...h.slice(-49), snap]);
        setSnap({ ...snap, ...next });
        setSaved(null);
    };

    const undo = () => {
        const prev = history.at(-1);
        if (!prev) return;
        setHistory(history.slice(0, -1));
        setSnap(prev);
    };

    // ---- Loading ------------------------------------------------------------

    const addFiles = async (files: File[]) => {
        setError(null);
        setLoading(true);
        const replace = !mode.multi;
        const wanted = replace ? files.slice(0, 1) : mode.panel === "interleave" ? files.slice(0, Math.max(0, 2 - sources.length)) : files;
        const loaded: PdfSource[] = [];
        for (const file of wanted) {
            try {
                loaded.push(await loadSource(file));
            } catch (e) {
                setError(`${file.name}: ${pdfError(e)}`);
            }
        }
        setLoading(false);
        if (!loaded.length) return;
        const base = replace ? [] : sources;
        if (replace) sources.forEach(closeSource);
        const nextSources = [...base, ...loaded];
        let nextPages = [...(replace ? [] : pages), ...loaded.flatMap((s, i) => pagesOf(s, base.length + i))];
        if (mode.panel === "reverse") nextPages = nextPages.reverse();
        setSources(nextSources);
        setSnap({ pages: nextPages, overlays: replace ? {} : overlays });
        setHistory(replace ? [] : [...history, snap]);
        setSelected(new Set());
        setSaved(null);
        if (replace) {
            setInk({});
            setKeep({});
            setEditId(nextPages[0]?.id ?? null);
            setFormValues({});
            setFields(null);
            setAnnotCount(null);
        } else if (!editId) setEditId(nextPages[0]?.id ?? null);
        const first = nextSources[0];
        if (replace || base.length === 0) {
            if (mode.panel === "editor" || mode.panel === "flatten") {
                import("@/lib/pdf/editor")
                    .then(async (lib) => {
                        setFields(await lib.readFormFields(first.bytes));
                        if (mode.panel === "flatten") setAnnotCount(await lib.countAnnotations(first.bytes));
                    })
                    .catch((e) => {
                        setFields([]);
                        setError(pdfError(e));
                    });
            }
        }
    };

    const reset = () => {
        sources.forEach(closeSource);
        setSources([]);
        setSnap({ pages: [], overlays: {} });
        setHistory([]);
        setSelected(new Set());
        setSaved(null);
        setError(null);
        setInk({});
        setKeep({});
        setFields(null);
        setEditId(null);
    };

    // ---- Blank page scan ----------------------------------------------------

    useEffect(() => {
        if (mode.panel !== "blank" || !sources.length || scanning) return;
        const todo = pages.filter((p) => ink[`${p.source}:${p.index}`] === undefined);
        if (!todo.length) return;
        let live = true;
        setScanning(true);
        (async () => {
            const found: Record<string, number> = {};
            for (const p of todo) {
                if (!live) break;
                try {
                    found[`${p.source}:${p.index}`] = await pageInk(sources[p.source], p.index);
                } catch {
                    found[`${p.source}:${p.index}`] = 1;
                }
            }
            if (live) setInk((prev) => ({ ...prev, ...found }));
            setScanning(false);
        })();
        return () => {
            live = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mode.panel, sources, pages]);

    const isBlank = (p: PageItem) => {
        const r = ink[`${p.source}:${p.index}`];
        if (keep[p.id] !== undefined) return !keep[p.id];
        return r !== undefined && r * 100 <= threshold;
    };

    // ---- Derived output -----------------------------------------------------

    const output: PageItem[] = useMemo(() => {
        switch (mode.panel) {
            case "extract":
                return pages.filter((p) => selected.has(p.id));
            case "delete":
                return pages.filter((p) => !selected.has(p.id));
            case "odd-even":
                return pages.filter((_, i) => (i % 2 === 0) === (parity === "odd"));
            case "blank":
                return pages.filter((p) => !isBlank(p));
            case "interleave": {
                if (sources.length < 2) return [];
                const a = pages.filter((p) => p.source === 0);
                const b = pages.filter((p) => p.source === 1);
                return interleave(a, reverseB ? b.slice().reverse() : b);
            }
            default:
                return pages;
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mode.panel, pages, selected, parity, ink, keep, threshold, sources.length, reverseB]);

    const splitPlan = useMemo(() => {
        if (mode.panel !== "split") return null;
        return splitGroups(pages.length, splitMode === "every" ? { every: splitEvery } : { ranges: splitRanges });
    }, [mode.panel, pages.length, splitMode, splitEvery, splitRanges]);

    const dateText = formatDate(dateIso, dateFormat);
    const usesDate = stamps.some((s) => s.text.includes("{date}"));
    const fileName = sources[0]?.name ?? "document.pdf";

    // ---- Page operations ----------------------------------------------------

    const select = (pid: string, how: "single" | "toggle" | "range") => {
        const next = new Set(how === "single" ? [] : selected);
        if (how === "range" && anchor.current) {
            const a = pages.findIndex((p) => p.id === anchor.current);
            const b = pages.findIndex((p) => p.id === pid);
            if (a >= 0 && b >= 0) for (let i = Math.min(a, b); i <= Math.max(a, b); i++) next.add(pages[i].id);
        } else if (how === "toggle" || mode.panel === "extract" || mode.panel === "delete" || mode.panel === "rotate" || mode.panel === "duplicate") {
            // Tools that act on a set of pages toggle on plain click.
            if (selected.has(pid)) next.delete(pid);
            else next.add(pid);
            if (how === "single") selected.forEach((s) => s !== pid && next.add(s));
        } else if (!(how === "single" && selected.size === 1 && selected.has(pid))) {
            next.add(pid);
        }
        anchor.current = pid;
        setSelected(next);
    };

    const target = (ids?: string[]) => (ids ?? (selected.size ? [...selected] : pages.map((p) => p.id)));

    const rotate = (by: number, ids?: string[]) => {
        const set = new Set(target(ids));
        commit({ pages: pages.map((p) => (set.has(p.id) ? { ...p, rotation: normalizeRotation(p.rotation + by) } : p)) });
    };

    const duplicate = (ids?: string[], n = 1) => {
        const set = new Set(target(ids));
        const next: PageItem[] = [];
        const nextOverlays = { ...overlays };
        for (const p of pages) {
            next.push(p);
            if (!set.has(p.id)) continue;
            for (let k = 0; k < n; k++) {
                const copy = { ...p, id: newId() };
                if (overlays[p.id]) nextOverlays[copy.id] = overlays[p.id].map((o) => ({ ...o, id: newId("o") }));
                next.push(copy);
            }
        }
        commit({ pages: next, overlays: nextOverlays });
    };

    const remove = (ids?: string[]) => {
        const set = new Set(ids ?? [...selected]);
        if (!set.size) return;
        commit({ pages: pages.filter((p) => !set.has(p.id)) });
        setSelected(new Set([...selected].filter((s) => !set.has(s))));
    };

    const moveSelected = (to: "start" | "end") => {
        const chosen = pages.filter((p) => selected.has(p.id));
        const rest = pages.filter((p) => !selected.has(p.id));
        commit({ pages: to === "start" ? [...chosen, ...rest] : [...rest, ...chosen] });
    };

    const gridActions: GridActions = {
        move: mode.grid?.includes("move") ? (from, to) => commit({ pages: move(pages, from, to) }) : undefined,
        rotate: mode.grid?.includes("rotate") ? (pid, by) => rotate(by, [pid]) : undefined,
        duplicate: mode.grid?.includes("duplicate") ? (pid) => duplicate([pid]) : undefined,
        remove: mode.grid?.includes("remove") ? (pid) => remove([pid]) : undefined,
        edit: mode.grid?.includes("edit")
            ? (pid) => {
                setEditId(pid);
                setTab("edit");
            }
            : undefined,
    };

    const rangeResult = rangeText.trim() ? parseRange(rangeText, pages.length) : null;
    const applyRange = () => {
        if (!rangeResult?.ok) return;
        setSelected(new Set(rangeResult.pages.map((i) => pages[i].id)));
    };
    const orderResult = orderText.trim() ? applyOrder(pages, orderText) : null;

    // ---- Saving -------------------------------------------------------------

    const save = async () => {
        setError(null);
        setBusy(true);
        try {
            const lib = await import("@/lib/pdf/editor");
            const plan: EditPlan = {
                pages: output,
                overlays,
                stamps: mode.stampKinds ? stamps : [],
                images: Object.fromEntries(Object.entries(images).map(([k, v]) => [k, { bytes: v.bytes, type: "png" as const }])),
                formValues: mode.panel === "editor" ? formValues : undefined,
                flattenForms: mode.panel === "editor" || mode.panel === "flatten" ? flattenForms : undefined,
                flattenAnnotations: mode.panel === "flatten" ? flattenAnnots : undefined,
                fileName,
                date: dateText,
            };
            const bytesList = sources.map((s) => s.bytes);
            const stem = baseName(fileName);
            if (mode.panel === "split") {
                if (!splitPlan?.ok) throw new Error(splitPlan?.error ?? "Choose how to split.");
                const parts = await lib.buildMany(bytesList, plan, splitPlan.groups);
                const JSZip = (await import("jszip")).default;
                const zip = new JSZip();
                const width = String(parts.length).length;
                parts.forEach((bytes, i) => zip.file(`${stem}-part-${String(i + 1).padStart(width, "0")}.pdf`, bytes));
                const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
                const name = `${stem}-split.zip`;
                downloadBlob(blob, name);
                setSaved({ name, size: blob.size, count: parts.length, at: Date.now() });
            } else {
                const bytes = await lib.buildPdf(bytesList, plan);
                const suffix = mode.panel === "odd-even" ? parity : mode.suffix;
                const name = `${stem}-${suffix}.pdf`;
                const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
                downloadBlob(blob, name);
                setSaved({ name, size: blob.size, count: output.length, at: Date.now() });
            }
            setSaves((n) => n + 1);
        } catch (e) {
            setError(pdfError(e));
        } finally {
            setBusy(false);
        }
    };

    // ---- Images (signatures) ------------------------------------------------

    const editorImages: Record<string, EditorImage> = useMemo(
        () => Object.fromEntries(Object.entries(images).map(([k, v]) => [k, { url: v.url, aspect: v.aspect, label: v.label }])),
        [images],
    );

    // ---- Render -------------------------------------------------------------

    const accept = ".pdf,application/pdf";
    const hasFiles = sources.length > 0;
    const interleaveReady = mode.panel !== "interleave" || sources.length === 2;

    if (!hasFiles) {
        return (
            <div className="flex flex-col gap-4">
                <DropZone
                    onFilesAdded={(f) => void addFiles(f)}
                    accept={accept}
                    validator={isPdf}
                    multiple={!!mode.multi}
                    disabled={loading}
                    inputId={`${id}-pdf`}
                    instructionText={loading ? "Opening…" : mode.panel === "interleave" ? "Drop two PDFs" : mode.multi ? "Drop PDFs" : "Drop a PDF"}
                    descriptionText="Files are read and written on this device. Nothing is uploaded."
                />
                {error && <ErrorAlert message={error} />}
            </div>
        );
    }

    const editItem = pages.find((p) => p.id === editId) ?? pages[0];
    const stampPreview = (item: PageItem): StampPreview[] => {
        const index = output.findIndex((p) => p.id === item.id);
        if (index < 0) return [];
        return stamps.flatMap((stamp) => {
            const set = pageSet(stamp.pages, output.length);
            if (!set.ok || !stamp.text.trim()) return [];
            const k = set.pages.indexOf(index);
            if (k < 0) return [];
            const text = fillTemplate(stamp.text, { n: stamp.start + k, total: stamp.start - 1 + set.pages.length, date: dateText, file: fileName });
            return [{ stamp, text }];
        });
    };

    const pageEditor = (tools = mode.tools ?? [], readOnly = false) =>
        editItem && sources[editItem.source] ? (
            <div className="flex flex-col gap-3">
                <PageStrip pages={pages} sources={sources} current={editItem.id} onPick={setEditId} overlays={overlays} />
                <PageEditor
                    key={editItem.id}
                    source={sources[editItem.source]}
                    item={editItem}
                    overlays={overlays[editItem.id] ?? []}
                    onChange={(next, continued) => commit({ overlays: { ...overlays, [editItem.id]: next } }, continued)}
                    tools={tools}
                    readOnly={readOnly}
                    images={editorImages}
                    onAddImage={() => setPadOpen(true)}
                    stamps={stampPreview(editItem)}
                />
            </div>
        ) : null;

    const fileBar = (
        <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-0 truncate font-medium">
                {sources.length === 1 ? sources[0].name : `${sources.length} files`}
            </span>
            <Badge variant="secondary">
                {pages.length} page{pages.length === 1 ? "" : "s"}
            </Badge>
            <div className="ml-auto flex flex-wrap gap-2">
                {mode.multi && (mode.panel !== "interleave" || sources.length < 2) && (
                    <label className="inline-flex">
                        <input
                            type="file"
                            accept={accept}
                            multiple
                            className="peer sr-only"
                            onChange={(e) => {
                                const files = Array.from(e.target.files ?? []).filter(isPdf);
                                e.target.value = "";
                                if (files.length) void addFiles(files);
                            }}
                        />
                        <span className={cn(buttonVariants({ variant: "outline", size: "sm" }), "cursor-pointer peer-focus-visible:ring-2", loading && "opacity-50")}>
                            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <FilePlus2 className="size-3.5" />}
                            Add PDF
                        </span>
                    </label>
                )}
                {mode.panel !== "viewer" && (
                    <Button variant="outline" size="sm" onClick={undo} disabled={!history.length}>
                        <Undo2 />
                        Undo
                    </Button>
                )}
                <Button variant="ghost" size="sm" onClick={reset}>
                    <X />
                    Close
                </Button>
            </div>
        </div>
    );

    if (mode.panel === "viewer") {
        return (
            <div className="flex flex-col gap-4">
                {fileBar}
                <PdfViewer key={sources[0].key} source={sources[0]} />
            </div>
        );
    }

    const selectionTools = (
        <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-range`}>Select pages</Label>
                <div className="flex gap-2">
                    <Input
                        id={`${id}-range`}
                        className="w-44"
                        placeholder="e.g. 1-3, 7, 10-"
                        value={rangeText}
                        aria-invalid={rangeResult ? !rangeResult.ok : undefined}
                        onChange={(e) => setRangeText(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && applyRange()}
                    />
                    <Button variant="outline" size="default" disabled={!rangeResult?.ok} onClick={applyRange}>
                        Select
                    </Button>
                </div>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setSelected(new Set(pages.map((p) => p.id)))}>
                <CheckSquare />
                All
            </Button>
            <Button variant="ghost" size="sm" disabled={!selected.size} onClick={() => setSelected(new Set())}>
                None
            </Button>
            {rangeResult && !rangeResult.ok && <p className="w-full text-xs text-destructive">{rangeResult.error}</p>}
        </div>
    );

    const organizeTools = (
        <div className="flex flex-col gap-3">
            {selectionTools}
            <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => rotate(-90)}>
                    <RotateCcw />
                    Rotate left
                </Button>
                <Button variant="outline" size="sm" onClick={() => rotate(90)}>
                    <RotateCw />
                    Rotate right
                </Button>
                <Button variant="outline" size="sm" disabled={!selected.size} onClick={() => duplicate()}>
                    <Copy />
                    Duplicate
                </Button>
                <Button variant="outline" size="sm" disabled={!selected.size} onClick={() => moveSelected("start")}>
                    <ArrowUp />
                    To start
                </Button>
                <Button variant="outline" size="sm" disabled={!selected.size} onClick={() => moveSelected("end")}>
                    <ArrowDown />
                    To end
                </Button>
                <Button variant="outline" size="sm" onClick={() => commit({ pages: pages.slice().reverse() })}>
                    <ArrowDownUp />
                    Reverse
                </Button>
                <Button variant="destructive" size="sm" disabled={!selected.size || selected.size === pages.length} onClick={() => remove()}>
                    <Trash2 />
                    Delete
                </Button>
            </div>
            <p className="text-xs text-muted-foreground">
                {selected.size ? `${selected.size} selected. ` : "Rotate applies to every page when none are selected. "}
                Drag thumbnails to reorder; shift-click selects a run.
            </p>
            {orderControl()}
        </div>
    );

    function orderControl() {
        return (
            <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-order`}>Set the full order</Label>
                <div className="flex flex-wrap gap-2">
                    <Input
                        id={`${id}-order`}
                        className="w-64"
                        placeholder={pages.length > 2 ? `e.g. ${pages.length}, 1-${pages.length - 1}` : "e.g. 2, 1"}
                        value={orderText}
                        aria-invalid={orderResult ? !orderResult.ok : undefined}
                        onChange={(e) => setOrderText(e.target.value)}
                    />
                    <Button
                        variant="outline"
                        disabled={!orderResult?.ok}
                        onClick={() => {
                            if (!orderResult?.ok) return;
                            commit({ pages: orderResult.items });
                            setOrderText("");
                        }}
                    >
                        Apply order
                    </Button>
                </div>
                {orderResult && !orderResult.ok && <p className="text-xs text-destructive">{orderResult.error}</p>}
            </div>
        );
    }

    const grid = (extra?: Partial<Parameters<typeof PageGrid>[0]>) => (
        <PageGrid
            items={pages}
            sources={sources}
            selected={selected}
            onSelect={select}
            actions={gridActions}
            showSource={sources.length > 1}
            badge={(item) => (overlays[item.id]?.length ? <Badge variant="outline">{overlays[item.id].length} edits</Badge> : null)}
            {...extra}
        />
    );

    let controls: React.ReactNode = null;
    let body: React.ReactNode = grid();

    switch (mode.panel) {
        case "merge":
            controls = (
                <ol className="flex flex-col gap-1" aria-label="Files in merge order">
                    {sources.map((s, i) => {
                        const count = pages.filter((p) => p.source === i).length;
                        if (!count) return null;
                        const rank = [...new Set(pages.map((p) => p.source))];
                        const at = rank.indexOf(i);
                        const reorder = (dir: -1 | 1) => {
                            const order = move(rank, at, at + dir);
                            commit({ pages: order.flatMap((src) => pages.filter((p) => p.source === src)) });
                        };
                        return (
                            <li key={s.key} className="flex items-center gap-2 rounded-md border px-2 py-1 text-sm" style={{ order: at }}>
                                <span className="w-5 text-xs text-muted-foreground">{String.fromCharCode(65 + (i % 26))}</span>
                                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                                <span className="text-xs text-muted-foreground">{count} p.</span>
                                <Button variant="ghost" size="icon-xs" aria-label={`Move ${s.name} up`} disabled={at === 0} onClick={() => reorder(-1)}>
                                    <ArrowUp />
                                </Button>
                                <Button variant="ghost" size="icon-xs" aria-label={`Move ${s.name} down`} disabled={at === rank.length - 1} onClick={() => reorder(1)}>
                                    <ArrowDown />
                                </Button>
                                <Button variant="ghost" size="icon-xs" aria-label={`Remove ${s.name}`} onClick={() => commit({ pages: pages.filter((p) => p.source !== i) })}>
                                    <X />
                                </Button>
                            </li>
                        );
                    })}
                </ol>
            );
            break;
        case "split":
            controls = (
                <div className="flex flex-wrap items-end gap-3">
                    <ToggleGroup type="single" value={splitMode} onValueChange={(v) => v && setSplitMode(v as "every" | "ranges")} variant="outline" aria-label="Split by">
                        <ToggleGroupItem value="every">Every N pages</ToggleGroupItem>
                        <ToggleGroupItem value="ranges">Custom ranges</ToggleGroupItem>
                    </ToggleGroup>
                    {splitMode === "every" ? (
                        <div className="flex flex-col gap-1.5">
                            <Label htmlFor={`${id}-every`}>Pages per file</Label>
                            <Input id={`${id}-every`} type="number" min={1} max={pages.length} className="w-24" value={splitEvery} onChange={(e) => setSplitEvery(Math.max(1, Math.floor(Number(e.target.value) || 1)))} />
                        </div>
                    ) : (
                        <div className="flex flex-col gap-1.5">
                            <Label htmlFor={`${id}-ranges`}>Ranges, one file each</Label>
                            <Input id={`${id}-ranges`} className="w-64" placeholder="e.g. 1-3, 4-8, 9-" value={splitRanges} onChange={(e) => setSplitRanges(e.target.value)} />
                        </div>
                    )}
                    <p className={cn("w-full text-xs", splitPlan?.ok ? "text-muted-foreground" : "text-destructive")}>
                        {splitPlan?.ok
                            ? `${splitPlan.groups.length} file${splitPlan.groups.length === 1 ? "" : "s"}: ` +
                            splitPlan.groups.slice(0, 12).map((g) => (g.length > 1 ? `${g[0] + 1}–${g.at(-1)! + 1}` : `${g[0] + 1}`)).join(", ") +
                            (splitPlan.groups.length > 12 ? "…" : "") + ". Downloads as a ZIP."
                            : splitPlan?.error}
                    </p>
                </div>
            );
            body = grid({ onSelect: undefined });
            break;
        case "extract":
        case "delete":
            controls = (
                <div className="flex flex-col gap-2">
                    {selectionTools}
                    <p className="text-xs text-muted-foreground">
                        {mode.panel === "extract"
                            ? `${output.length} of ${pages.length} pages will be exported, in this order.`
                            : `${selected.size} page${selected.size === 1 ? "" : "s"} marked for deletion; ${output.length} will remain.`}{" "}
                        Click thumbnails to toggle.
                    </p>
                </div>
            );
            body = grid({ dimmed: (p) => !output.includes(p) });
            break;
        case "reorder":
            controls = (
                <div className="flex flex-col gap-3">
                    {orderControl()}
                    <div className="flex gap-2">
                        <Button variant="outline" size="sm" onClick={() => commit({ pages: pages.slice().reverse() })}>
                            <ArrowDownUp />
                            Reverse
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => commit({ pages: pages.slice().sort((a, b) => a.source - b.source || a.index - b.index) })}>
                            Original order
                        </Button>
                    </div>
                </div>
            );
            break;
        case "rotate":
            controls = (
                <div className="flex flex-col gap-3">
                    {selectionTools}
                    <div className="flex flex-wrap gap-2">
                        <Button variant="outline" size="sm" onClick={() => rotate(-90)}>
                            <RotateCcw />
                            Left 90°
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => rotate(90)}>
                            <RotateCw />
                            Right 90°
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => rotate(180)}>
                            180°
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => commit({ pages: pages.map((p) => ({ ...p, rotation: 0 })) })}>
                            Reset
                        </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">{selected.size ? `Rotating ${selected.size} selected page${selected.size === 1 ? "" : "s"}.` : "Rotating every page. Select pages to limit it."}</p>
                </div>
            );
            break;
        case "duplicate":
            controls = (
                <div className="flex flex-col gap-3">
                    {selectionTools}
                    <div className="flex flex-wrap items-end gap-2">
                        <div className="flex flex-col gap-1.5">
                            <Label htmlFor={`${id}-copies`}>Copies</Label>
                            <Input id={`${id}-copies`} type="number" min={1} max={20} className="w-20" value={copies} onChange={(e) => setCopies(Math.max(1, Math.min(20, Math.floor(Number(e.target.value) || 1))))} />
                        </div>
                        <Button variant="outline" disabled={!selected.size} onClick={() => duplicate(undefined, copies)}>
                            <Copy />
                            Duplicate selected
                        </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">Copies go right after each original. Drag them anywhere afterwards.</p>
                </div>
            );
            break;
        case "reverse":
            controls = (
                <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => commit({ pages: pages.slice().reverse() })}>
                        <ArrowDownUp />
                        Reverse again
                    </Button>
                    <p className="text-xs text-muted-foreground">Pages are shown in the reversed order that will be saved.</p>
                </div>
            );
            body = grid({ onSelect: undefined });
            break;
        case "organize":
            controls = organizeTools;
            break;
        case "blank": {
            const blanks = pages.filter(isBlank).length;
            controls = (
                <div className="flex flex-col gap-3">
                    <div className="max-w-sm">
                        <Range label="Count a page as blank below this much ink" value={threshold} min={0} max={3} step={0.05} onChange={setThreshold} unit="%" />
                    </div>
                    <p className="flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
                        {scanning ? <Loader2 className="size-3.5 animate-spin" /> : <ScanSearch className="size-3.5" />}
                        {scanning
                            ? `Rendering pages to measure ink (${Object.keys(ink).length}/${pages.length})…`
                            : `${blanks} blank page${blanks === 1 ? "" : "s"} found by rendering each page. Click a thumbnail to keep or remove it.`}
                    </p>
                </div>
            );
            body = grid({
                onSelect: (pid) => {
                    const item = pages.find((p) => p.id === pid)!;
                    setKeep({ ...keep, [pid]: isBlank(item) });
                },
                dimmed: isBlank,
                badge: (p) => {
                    const r = ink[`${p.source}:${p.index}`];
                    return r === undefined ? null : (
                        <Badge variant={isBlank(p) ? "destructive" : "outline"}>{isBlank(p) ? "Blank" : `${(r * 100).toFixed(r < 0.01 ? 2 : 1)}% ink`}</Badge>
                    );
                },
            });
            break;
        }
        case "odd-even":
            controls = (
                <div className="flex items-center gap-3">
                    <ToggleGroup type="single" value={parity} onValueChange={(v) => v && setParity(v as "odd" | "even")} variant="outline" aria-label="Pages to keep">
                        <ToggleGroupItem value="odd">Odd pages</ToggleGroupItem>
                        <ToggleGroupItem value="even">Even pages</ToggleGroupItem>
                    </ToggleGroup>
                    <span className="text-xs text-muted-foreground">{output.length} pages will be exported.</span>
                </div>
            );
            body = grid({ onSelect: undefined, dimmed: (p) => !output.includes(p) });
            break;
        case "interleave":
            controls = (
                <div className="flex flex-col gap-2 text-sm">
                    {sources.length < 2 ? (
                        <p className="text-muted-foreground">Add the second PDF (for example the back sides of a duplex scan).</p>
                    ) : (
                        <>
                            <p>
                                <span className="text-muted-foreground">A:</span> {sources[0].name} ({sources[0].pages.length} p.) ·{" "}
                                <span className="text-muted-foreground">B:</span> {sources[1].name} ({sources[1].pages.length} p.)
                            </p>
                            <div className="flex items-center gap-2">
                                <Switch id={`${id}-revb`} checked={reverseB} onCheckedChange={setReverseB} />
                                <Label htmlFor={`${id}-revb`}>Reverse B (back sides scanned last page first)</Label>
                            </div>
                        </>
                    )}
                </div>
            );
            body = <PageGrid items={output} sources={sources} selected={new Set()} showSource />;
            break;
        case "annotate":
        case "sign":
            controls = null;
            body = pageEditor();
            break;
        case "stamp":
            controls = null;
            body = (
                <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
                    <div className="flex flex-col gap-4">
                        <StampPanel stamps={stamps} onChange={setStamps} kinds={mode.stampKinds ?? []} pageCount={output.length} single={mode.singleStamp} />
                        {usesDate && <DateControls id={id} iso={dateIso} onIso={setDateIso} format={dateFormat} onFormat={setDateFormat} />}
                    </div>
                    {pageEditor([], true)}
                </div>
            );
            break;
        case "flatten":
            controls = (
                <div className="flex flex-col gap-3 text-sm">
                    <p className="text-muted-foreground">
                        {fields === null
                            ? "Reading the document…"
                            : `${fields.length} form field${fields.length === 1 ? "" : "s"} and ${annotCount ?? "…"} annotation${annotCount === 1 ? "" : "s"} found.`}
                    </p>
                    <div className="flex items-center gap-2">
                        <Switch id={`${id}-ff`} checked={flattenForms} onCheckedChange={setFlattenForms} />
                        <Label htmlFor={`${id}-ff`}>Flatten form fields into page content</Label>
                    </div>
                    <div className="flex items-center gap-2">
                        <Switch id={`${id}-fa`} checked={flattenAnnots} onCheckedChange={setFlattenAnnots} />
                        <Label htmlFor={`${id}-fa`}>Flatten comments, highlights and stamps (links stay clickable)</Label>
                    </div>
                </div>
            );
            body = grid({ onSelect: undefined });
            break;
        case "editor":
        case "studio":
            controls = null;
            body = (
                <Tabs value={tab} onValueChange={setTab}>
                    <TabsList>
                        <TabsTrigger value="pages">Pages</TabsTrigger>
                        <TabsTrigger value="edit">{mode.panel === "studio" ? "Annotate & sign" : "Edit page"}</TabsTrigger>
                        <TabsTrigger value="stamps">{mode.panel === "studio" ? "Watermark & stamps" : "Header & footer"}</TabsTrigger>
                        {mode.panel === "editor" && <TabsTrigger value="form">Form{fields?.length ? ` (${fields.length})` : ""}</TabsTrigger>}
                    </TabsList>
                    <TabsContent value="pages" className="flex flex-col gap-4 pt-2">
                        <div className={panel}>{organizeTools}</div>
                        {grid()}
                    </TabsContent>
                    <TabsContent value="edit" className="pt-2">
                        {pageEditor()}
                    </TabsContent>
                    <TabsContent value="stamps" className="pt-2">
                        <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
                            <div className="flex flex-col gap-4">
                                <StampPanel stamps={stamps} onChange={setStamps} kinds={mode.stampKinds ?? []} pageCount={output.length} />
                                {usesDate && <DateControls id={id} iso={dateIso} onIso={setDateIso} format={dateFormat} onFormat={setDateFormat} />}
                            </div>
                            {pageEditor([], true)}
                        </div>
                    </TabsContent>
                    {mode.panel === "editor" && (
                        <TabsContent value="form" className="pt-2">
                            <FormPanel fields={fields} values={formValues} onChange={setFormValues} flatten={flattenForms} onFlattenChange={setFlattenForms} />
                        </TabsContent>
                    )}
                </Tabs>
            );
            break;
    }

    const canSave = !busy && interleaveReady && (mode.panel === "split" ? !!splitPlan?.ok && pages.length > 0 : output.length > 0);

    return (
        <div className="flex flex-col gap-4">
            {fileBar}
            {controls && <div className={panel}>{controls}</div>}
            {error && <ErrorAlert message={error} />}
            {body}
            <div className="flex flex-wrap items-center gap-3 border-t bg-background/95 py-3 backdrop-blur sm:sticky sm:bottom-0 sm:z-10">
                <Button onClick={() => void save()} disabled={!canSave}>
                    {busy ? <Loader2 className="animate-spin" /> : <Download />}
                    {mode.action}
                </Button>
                <span className="text-xs text-muted-foreground" aria-live="polite">
                    {saved
                        ? `Saved ${saved.name} · ${saved.count} ${mode.panel === "split" ? "files" : "pages"} · ${formatSize(saved.size)}${saves > 1 ? ` · version ${saves}` : ""}. Keep editing and save again any time.`
                        : mode.panel === "split"
                            ? ""
                            : `${output.length} page${output.length === 1 ? "" : "s"} in the output.`}
                </span>
            </div>
            <SignaturePad
                open={padOpen}
                onOpenChange={setPadOpen}
                onDone={(img) => setImages((prev) => ({ ...prev, [newId("img")]: img }))}
            />
        </div>
    );
}

function ErrorAlert({ message }: { message: string }) {
    return (
        <Alert variant="destructive">
            <AlertDescription>{message}</AlertDescription>
        </Alert>
    );
}

function DateControls({ id, iso, onIso, format, onFormat }: {
    id: string;
    iso: string;
    onIso: (v: string) => void;
    format: DateFormat;
    onFormat: (v: DateFormat) => void;
}) {
    return (
        <div className="grid grid-cols-2 gap-3 rounded-md border bg-card p-3">
            <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-date`}>Date</Label>
                <Input id={`${id}-date`} type="date" value={iso} onChange={(e) => onIso(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-datefmt`}>Format</Label>
                <Select value={format} onValueChange={(v) => onFormat(v as DateFormat)}>
                    <SelectTrigger id={`${id}-datefmt`} className="w-full">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="long">{formatDate(iso, "long")}</SelectItem>
                        <SelectItem value="locale">{formatDate(iso, "locale")}</SelectItem>
                        <SelectItem value="iso">{iso}</SelectItem>
                    </SelectContent>
                </Select>
            </div>
        </div>
    );
}

/** Small page picker above the page editor. */
function PageStrip({ pages, sources, current, onPick, overlays }: {
    pages: PageItem[];
    sources: PdfSource[];
    current: string;
    onPick: (id: string) => void;
    overlays: Record<string, Overlay[]>;
}) {
    if (pages.length < 2) return null;
    return (
        <nav aria-label="Choose a page to edit" className="flex gap-2 overflow-x-auto pb-1">
            {pages.map((p, i) => {
                const source = sources[p.source];
                if (!source) return null;
                const size = shownSize(source, p.index, p.rotation);
                const k = 64 / Math.max(size.width, size.height);
                return (
                    <button
                        key={p.id}
                        type="button"
                        aria-current={p.id === current ? "page" : undefined}
                        onClick={() => onPick(p.id)}
                        className={cn("flex shrink-0 flex-col items-center gap-1 rounded-md border-[1.5px] p-1 text-[10px] tabular-nums", p.id === current ? "border-primary" : "border-transparent hover:bg-muted")}
                    >
                        <PageImage source={source} index={p.index} rotation={p.rotation} width={size.width * k} renderSize={120} />
                        {i + 1}
                        {overlays[p.id]?.length ? "•" : ""}
                    </button>
                );
            })}
        </nav>
    );
}
