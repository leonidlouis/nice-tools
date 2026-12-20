"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Archive, CheckCircle2, FileDown, FileUp, Loader2, Play, Save, Trash2, X } from "lucide-react";
import { FORMAT_INFO, formatBytes, type RasterFormat } from "@/lib/image-engine";
import {
    clearRecipes,
    DEFAULT_RECIPE,
    exportRecipes,
    importRecipes,
    loadRecipes,
    recipeZip,
    runWebImagesRecipe,
    storeRecipes,
    type RecipeResult,
    type SavedRecipe,
    type WebImagesSettings,
} from "@/lib/recipes";
import { downloadBlob } from "@/lib/download";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { ImageDrop } from "@/components/image/shared";
import { panel } from "@/components/workbench";

export function WebImagesRecipe() {
    const [saved, setSaved] = useState<SavedRecipe[]>([]);
    const [draft, setDraft] = useState<SavedRecipe>(DEFAULT_RECIPE);
    const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
    const [files, setFiles] = useState<File[]>([]);
    const [results, setResults] = useState<RecipeResult[]>([]);
    const [running, setRunning] = useState(false);
    // The manifest describes the settings the batch actually ran with, not later edits.
    const [ranWith, setRanWith] = useState<{ name: string; settings: WebImagesSettings } | null>(null);
    const importRef = useRef<HTMLInputElement>(null);
    const ids = { name: useId(), width: useId(), height: useId(), format: useId(), quality: useId(), svg: useId(), metadata: useId(), saved: useId() };

    // Restore saved recipe settings (never files) after reload.
    useEffect(() => {
        const stored = loadRecipes();
        setSaved(stored.recipes);
        const active = stored.recipes.find((r) => r.id === stored.activeId);
        if (active) setDraft(active);
    }, []);

    const persist = (recipes: SavedRecipe[], activeId: string | null, message: string) => {
        setSaved(recipes);
        setNotice(storeRecipes({ recipes, activeId }) ? { kind: "ok", text: message } : { kind: "error", text: "Browser storage is unavailable or full, so this was not saved." });
    };

    const set = (patch: Partial<WebImagesSettings>) => setDraft((d) => ({ ...d, settings: { ...d.settings, ...patch } }));

    const save = (asNew: boolean) => {
        const name = draft.name.trim() || DEFAULT_RECIPE.name;
        const recipe = { ...draft, name, id: asNew || !draft.id ? crypto.randomUUID() : draft.id };
        const exists = saved.some((r) => r.id === recipe.id);
        setDraft(recipe);
        persist(exists ? saved.map((r) => (r.id === recipe.id ? recipe : r)) : [...saved, recipe], recipe.id, `Saved “${name}”.`);
    };

    const select = (id: string) => {
        const recipe = saved.find((r) => r.id === id);
        if (!recipe) return;
        setDraft(recipe);
        persist(saved, id, `Loaded “${recipe.name}”.`);
    };

    const remove = () => {
        if (!draft.id) return;
        persist(saved.filter((r) => r.id !== draft.id), null, `Removed “${draft.name}”.`);
        setDraft({ ...draft, id: "" });
    };

    const clearAll = () => {
        clearRecipes();
        setSaved([]);
        setDraft(DEFAULT_RECIPE);
        setNotice({ kind: "ok", text: "Cleared all saved recipes from this browser." });
    };

    const onImport = async (file: File | undefined) => {
        if (!file) return;
        try {
            const imported = importRecipes(await file.text());
            setDraft(imported[0]);
            persist([...saved, ...imported], imported[0].id, `Imported ${imported.length} recipe${imported.length === 1 ? "" : "s"}.`);
        } catch (e) {
            setNotice({ kind: "error", text: e instanceof Error ? e.message : "Import failed." });
        }
    };

    const run = async () => {
        const snapshot = { name: draft.name.trim() || DEFAULT_RECIPE.name, settings: draft.settings };
        setRanWith(snapshot);
        setRunning(true);
        setResults([]);
        try {
            await runWebImagesRecipe(files, snapshot.settings, (r) => setResults((list) => [...list, r]));
        } finally {
            setRunning(false);
        }
    };

    const ok = results.filter((r) => r.status === "ok").length;
    const failed = results.length - ok;
    const s = draft.settings;

    return (
        <div className="grid gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
            <aside aria-label="Recipe settings" className={`flex flex-col gap-4 lg:sticky lg:top-16 lg:self-start ${panel}`}>
                {saved.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor={ids.saved}>Saved recipes</Label>
                        <Select value={saved.some((r) => r.id === draft.id) ? draft.id : ""} onValueChange={select}>
                            <SelectTrigger id={ids.saved} className="w-full">
                                <SelectValue placeholder="Choose a saved recipe" />
                            </SelectTrigger>
                            <SelectContent>
                                {saved.map((r) => (
                                    <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                )}
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor={ids.name}>Recipe name</Label>
                    <Input id={ids.name} value={draft.name} maxLength={80} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                </div>
                <fieldset className="flex flex-col gap-2">
                    <legend className="mb-2 text-xs font-medium">1 · Resize rasters to fit (never enlarges)</legend>
                    <div className="grid grid-cols-2 gap-2">
                        <Dim id={ids.width} label="Max width" value={s.maxWidth} onValue={(maxWidth) => set({ maxWidth })} />
                        <Dim id={ids.height} label="Max height" value={s.maxHeight} onValue={(maxHeight) => set({ maxHeight })} />
                    </div>
                </fieldset>
                <fieldset className="flex flex-col gap-3">
                    <legend className="mb-2 text-xs font-medium">2 · Export rasters</legend>
                    <Select value={s.format} onValueChange={(format) => set({ format: format as RasterFormat })}>
                        <SelectTrigger id={ids.format} aria-label="Raster format" className="w-full">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {(Object.keys(FORMAT_INFO) as RasterFormat[]).map((f) => (
                                <SelectItem key={f} value={f}>{FORMAT_INFO[f].label}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    {s.format !== "png" && (
                        <div className="flex flex-col gap-2">
                            <div className="flex justify-between">
                                <Label id={ids.quality}>Quality</Label>
                                <span className="font-mono text-xs">{s.quality}</span>
                            </div>
                            <Slider aria-labelledby={ids.quality} min={1} max={100} step={1} value={[s.quality]} onValueChange={([quality]) => set({ quality })} />
                        </div>
                    )}
                </fieldset>
                <fieldset>
                    <legend className="mb-2 text-xs font-medium">3 · SVG files</legend>
                    <div className="flex items-center gap-2">
                        <Checkbox id={ids.svg} checked={s.optimizeSvg} onCheckedChange={(c) => set({ optimizeSvg: c === true })} />
                        <Label htmlFor={ids.svg}>Sanitize and optimize with SVGO</Label>
                    </div>
                </fieldset>

                <div className="flex items-center gap-2">
                    <Checkbox id={ids.metadata} checked={s.verifyMetadata} onCheckedChange={(c) => set({ verifyMetadata: c === true })} />
                    <Label htmlFor={ids.metadata}>Verify metadata removal for raster exports</Label>
                </div>

                <div className="flex flex-wrap gap-2 border-t pt-4">
                    <Button size="sm" onClick={() => save(false)}><Save /> {draft.id ? "Save" : "Save recipe"}</Button>
                    {draft.id && <Button size="sm" variant="outline" onClick={() => save(true)}>Save as new</Button>}
                    {draft.id && <Button size="sm" variant="ghost" onClick={remove}><Trash2 /> Remove</Button>}
                </div>
                <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" disabled={saved.length === 0} onClick={() => downloadBlob(new Blob([exportRecipes(saved)], { type: "application/json" }), "nice-tools-recipes.json")}>
                        <FileDown /> Export settings
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => importRef.current?.click()}>
                        <FileUp /> Import settings
                    </Button>
                    <input ref={importRef} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { void onImport(e.target.files?.[0]); e.target.value = ""; }} />
                    {saved.length > 0 && (
                        <Button size="sm" variant="ghost" onClick={clearAll}><Trash2 /> Clear saved data</Button>
                    )}
                </div>
                <p role="status" className={`min-h-4 text-xs ${notice?.kind === "error" ? "text-destructive" : "text-muted-foreground"}`}>
                    {notice?.text ?? "Only settings are saved in this browser. Files are never stored."}
                </p>
            </aside>

            <div className="flex min-w-0 flex-col gap-4">
                <ImageDrop id="recipe-input" onFiles={(f) => { setFiles((cur) => [...cur, ...f]); setResults([]); }} hint="Mix JPEG, PNG, WebP, AVIF, HEIC and SVG · runs one file at a time on this device" compact={files.length > 0} />

                {files.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                        <Button onClick={run} disabled={running}>
                            {running ? <Loader2 className="animate-spin" /> : <Play />}
                            {running ? `Running ${results.length + 1} of ${files.length}…` : `Run “${draft.name || DEFAULT_RECIPE.name}” on ${files.length} file${files.length === 1 ? "" : "s"}`}
                        </Button>
                        <Button variant="outline" disabled={running || !ranWith || ok === 0 || results.length !== files.length} onClick={async () => ranWith && downloadBlob(await recipeZip(ranWith.name, ranWith.settings, results), "web-images.zip")}>
                            <Archive /> Download ZIP
                        </Button>
                        <Button variant="ghost" size="sm" disabled={running} onClick={() => { setFiles([]); setResults([]); }}>
                            <Trash2 /> Clear files
                        </Button>
                    </div>
                )}

                {results.length > 0 && !running && (
                    <Alert variant={failed ? "destructive" : "default"} role="status">
                        <AlertDescription>
                            {ok} of {results.length} file{results.length === 1 ? "" : "s"} processed{failed ? `, ${failed} failed — the ZIP manifest lists every file and its error` : ""}.
                        </AlertDescription>
                    </Alert>
                )}

                {files.length > 0 && (
                    <ul className="divide-y rounded-md border bg-card" aria-label="Batch files">
                        {files.map((file, i) => {
                            const r = results[i];
                            return (
                                <li key={i} className="flex items-center gap-3 px-3 py-2 text-xs">
                                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                        <span className="truncate font-medium">{file.name}</span>
                                        <span className="text-muted-foreground">
                                            {formatBytes(file.size)}
                                            {r?.status === "ok" && ` → ${r.output} · ${r.width}×${r.height} · ${formatBytes(r.blob!.size)}`}
                                        </span>
                                        {r?.error && <span className="text-destructive">{r.error}</span>}
                                        {r?.metadataVerified && <span className="text-success">Metadata removal verified</span>}
                                    </div>
                                    {r?.status === "ok" && <CheckCircle2 className="size-4 text-success" aria-label="Done" />}
                                    {r?.status === "error" && <AlertCircle className="size-4 text-destructive" aria-label="Failed" />}
                                    {running && !r && i === results.length && <Loader2 className="size-4 animate-spin" aria-label="Processing" />}
                                    {!running && (
                                        <Button variant="ghost" size="icon-sm" aria-label={`Remove ${file.name}`} onClick={() => { setFiles((l) => l.filter((_, j) => j !== i)); setResults([]); }}>
                                            <X />
                                        </Button>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>
        </div>
    );
}

function Dim({ id, label, value, onValue }: { id: string; label: string; value: number | null; onValue: (v: number | null) => void }) {
    return (
        <div className="flex flex-col gap-1">
            <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
            <Input
                id={id}
                type="number"
                min={1}
                max={20000}
                placeholder="none"
                value={value ?? ""}
                onChange={(e) => {
                    const n = Math.round(Number(e.target.value));
                    onValue(e.target.value === "" || !(n > 0) ? null : Math.min(n, 20000));
                }}
            />
        </div>
    );
}
