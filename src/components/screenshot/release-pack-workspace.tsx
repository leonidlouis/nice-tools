"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, Archive, ArrowDown, ArrowUp, CheckCircle2, Loader2, Package, RotateCcw, Save, Trash2, X } from "lucide-react";
import { DropZone } from "@/components/drop-zone";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import { downloadBlob } from "@/lib/download";
import { formatBytes } from "@/lib/image-engine";
import { validateMediaFile } from "@/lib/media-formats";
import { CLIP_LIMITS } from "@/lib/clip-types";
import {
    buildReleasePack,
    DEFAULT_RELEASE_PACK,
    MAX_RELEASE_SCREENSHOTS,
    parseReleasePackSettings,
    RELEASE_PACK_STORAGE_KEY,
    RELEASE_TARGETS,
    type ReleasePackSettings,
} from "@/lib/release-pack";
import { panel } from "@/components/workbench";

type Shot = { id: string; file: File; url: string; caption: string };
type Clip = { file: File; url: string; duration: number | null };
type Result = { blob: Blob; name: string; files: string[]; warnings: string[] };

const IMAGE_ACCEPT = "image/*,.svg,.heic,.heif,.avif,.bmp";
const isImage = (file: File) => file.type.startsWith("image/") || /\.(svg|heic|heif|avif|bmp|png|jpe?g|webp|gif)$/i.test(file.name);
const isVideo = (file: File) => file.type.startsWith("video/") || /\.(mp4|mov|webm|mkv|m4v)$/i.test(file.name);
const message = (e: unknown, fallback: string) => (e instanceof Error && e.message) || fallback;
const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const DEFAULT_CLIP_SECONDS = 10;

function readSaved(): string | null {
    try {
        return localStorage.getItem(RELEASE_PACK_STORAGE_KEY);
    } catch {
        return null;
    }
}

/** Release Pack: a few screenshots (plus an optional demo clip) become one ZIP of listing, hero and social assets. */
export function ReleasePackWorkspace({ slug }: { slug: string }) {
    const [settings, setSettings] = useState<ReleasePackSettings>(DEFAULT_RELEASE_PACK);
    const [hasSaved, setHasSaved] = useState(false);
    const [settingsNote, setSettingsNote] = useState("");
    const [shots, setShots] = useState<Shot[]>([]);
    const [clip, setClip] = useState<Clip | null>(null);
    const [clipSeconds, setClipSeconds] = useState(DEFAULT_CLIP_SECONDS);
    const [notice, setNotice] = useState("");
    const [status, setStatus] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [result, setResult] = useState<Result | null>(null);
    // Mirrors of state that unmount cleanup needs to see.
    const urls = useRef(new Set<string>());
    const controller = useRef<AbortController | null>(null);
    const nameId = useId();
    const colorId = useId();

    // Storage only exists in the browser: check for saved settings after mount.
    useEffect(() => {
        setHasSaved(readSaved() !== null);
    }, []);

    // Closing the tool cancels any build and frees every preview URL.
    useEffect(() => {
        const held = urls.current;
        return () => {
            const active = controller.current;
            controller.current = null;
            active?.abort();
            held.forEach((url) => URL.revokeObjectURL(url));
            held.clear();
        };
    }, []);

    const track = (file: File) => {
        const url = URL.createObjectURL(file);
        urls.current.add(url);
        return url;
    };
    const release = (url: string) => {
        URL.revokeObjectURL(url);
        urls.current.delete(url);
    };

    const change = (patch: Partial<ReleasePackSettings>) => {
        setSettings((s) => ({ ...s, ...patch }));
        setSettingsNote("");
        setResult(null);
    };

    function saveSettings() {
        try {
            localStorage.setItem(RELEASE_PACK_STORAGE_KEY, JSON.stringify(settings));
            setHasSaved(true);
            setSettingsNote("Name, color and sizes saved in this browser.");
        } catch {
            setSettingsNote("This browser did not allow settings to be saved.");
        }
    }

    function restoreSettings() {
        const raw = readSaved();
        if (raw === null) {
            setHasSaved(false);
            setSettingsNote("No saved settings found in this browser.");
            return;
        }
        setSettings(parseReleasePackSettings(raw));
        setResult(null);
        setSettingsNote("Saved settings restored.");
    }

    function addShots(files: File[]) {
        const images = files.filter(isImage);
        const room = MAX_RELEASE_SCREENSHOTS - shots.length;
        const added = images.slice(0, Math.max(0, room));
        const notes: string[] = [];
        if (images.length < files.length) notes.push(`${plural(files.length - images.length, "file")} skipped because ${files.length - images.length === 1 ? "it is" : "they are"} not an image.`);
        if (images.length > added.length) notes.push(`A release pack holds up to ${MAX_RELEASE_SCREENSHOTS} screenshots; ${images.length - added.length} not added.`);
        setNotice(notes.join(" "));
        if (!added.length) return;
        const nextShots = added.map((file) => ({ id: crypto.randomUUID(), file, url: track(file), caption: "" }));
        setShots((list) => [...list, ...nextShots]);
        setResult(null);
    }

    function updateShot(id: string, caption: string) {
        setShots((list) => list.map((s) => (s.id === id ? { ...s, caption } : s)));
        setResult(null);
    }

    function moveShot(index: number, delta: number) {
        setShots((list) => {
            const next = [...list];
            const [item] = next.splice(index, 1);
            next.splice(index + delta, 0, item);
            return next;
        });
        setResult(null);
    }

    function removeShot(shot: Shot) {
        release(shot.url);
        setShots((list) => list.filter((s) => s.id !== shot.id));
        setNotice("");
        setResult(null);
    }

    function attachClip(files: File[]) {
        const file = files.find(isVideo);
        if (!file) {
            setNotice("Choose a video file for the demo clip.");
            return;
        }
        try {
            validateMediaFile(file);
        } catch (e) {
            setNotice(message(e, "This video cannot be used."));
            return;
        }
        if (clip) release(clip.url);
        setClip({ file, url: track(file), duration: null });
        setNotice("");
        setResult(null);
    }

    function removeClip() {
        if (clip) release(clip.url);
        setClip(null);
        setResult(null);
    }

    const clipMax = clip?.duration ? Math.max(1, Math.min(CLIP_LIMITS.animatedSeconds, Math.floor(clip.duration))) : CLIP_LIMITS.animatedSeconds;
    const seconds = Math.min(clipSeconds, clipMax);
    const canBuild = shots.length > 0 && settings.targets.length > 0 && !busy;

    async function build() {
        const current = new AbortController();
        controller.current = current;
        setBusy(true);
        setError("");
        setResult(null);
        setStatus("Preparing release pack…");
        try {
            const out = await buildReleasePack({
                settings,
                screenshots: shots.map(({ file, caption }) => ({ file, caption })),
                clip: clip ? { file: clip.file, seconds } : undefined,
                signal: current.signal,
                onProgress: (text) => {
                    if (controller.current === current) setStatus(text);
                },
            });
            if (controller.current === current) setResult(out);
        } catch (e) {
            if (controller.current === current) setError(isAbort(e) || current.signal.aborted ? "Release pack cancelled." : message(e, "The release pack could not be built."));
        } finally {
            if (controller.current === current) {
                controller.current = null;
                setBusy(false);
                setStatus("");
            }
        }
    }

    return (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]" data-tool={slug}>
            <div className="flex min-w-0 flex-col gap-4">
                <DropZone
                    inputId="release-pack-screenshots"
                    onFilesAdded={addShots}
                    accept={IMAGE_ACCEPT}
                    validator={() => true}
                    disabled={busy || shots.length >= MAX_RELEASE_SCREENSHOTS}
                    instructionText={shots.length >= MAX_RELEASE_SCREENSHOTS ? "Screenshot limit reached" : "Drop screenshots"}
                    descriptionText={`${shots.length}/${MAX_RELEASE_SCREENSHOTS} screenshots · PNG, JPEG, WebP and more · stays on this device`}
                    className={shots.length ? "min-h-[120px]" : "min-h-[160px] sm:min-h-[200px]"}
                />
                {notice && (
                    <Alert>
                        <AlertDescription>{notice}</AlertDescription>
                    </Alert>
                )}

                {shots.length > 0 && (
                    <ol className="flex flex-col divide-y rounded-md border bg-card" aria-label="Release screenshots in order">
                        {shots.map((shot, index) => (
                            <ShotRow
                                key={shot.id}
                                shot={shot}
                                index={index}
                                count={shots.length}
                                disabled={busy}
                                onCaption={(caption) => updateShot(shot.id, caption)}
                                onMove={(delta) => moveShot(index, delta)}
                                onRemove={() => removeShot(shot)}
                            />
                        ))}
                    </ol>
                )}

                <section className="flex flex-col gap-3 rounded-md border bg-card p-3" aria-labelledby="release-pack-clip-heading">
                    <h3 id="release-pack-clip-heading" className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Demo clip (optional)
                    </h3>
                    {clip ? (
                        <div className="flex flex-col gap-3">
                            <div className="flex items-start gap-3">
                                <video
                                    src={clip.url}
                                    muted
                                    playsInline
                                    controls
                                    preload="metadata"
                                    aria-label={`Preview of ${clip.file.name}`}
                                    className="h-24 w-40 shrink-0 rounded-md border bg-muted object-contain"
                                    onLoadedMetadata={(e) => {
                                        const duration = e.currentTarget.duration;
                                        if (Number.isFinite(duration)) setClip((c) => (c && c.url === clip.url ? { ...c, duration } : c));
                                    }}
                                />
                                <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-xs">
                                    <span className="truncate font-medium">{clip.file.name}</span>
                                    <span className="text-muted-foreground">
                                        {formatBytes(clip.file.size)}
                                        {clip.duration ? ` · ${clip.duration.toFixed(1)} s` : ""}
                                    </span>
                                </div>
                                <Button variant="ghost" size="icon-sm" aria-label="Remove demo clip" disabled={busy} onClick={removeClip}>
                                    <X />
                                </Button>
                            </div>
                            <ClipLength seconds={seconds} max={clipMax} disabled={busy} onValue={(v) => { setClipSeconds(v); setResult(null); }} />
                            <p className="text-xs text-muted-foreground">Uses the first {seconds} s. If a clip format cannot be made in this browser, the pack still downloads with the images.</p>
                        </div>
                    ) : (
                        <DropZone
                            inputId="release-pack-clip"
                            onFilesAdded={attachClip}
                            accept="video/*,.mov,.mkv,.m4v"
                            validator={() => true}
                            multiple={false}
                            disabled={busy}
                            instructionText="Drop a demo clip"
                            descriptionText={`MP4, WebM or MOV · first ${CLIP_LIMITS.animatedSeconds} s at most`}
                            className="min-h-[100px]"
                        />
                    )}
                </section>

                {result && (
                    <section className="flex flex-col gap-2 rounded-md border bg-card p-3" aria-label="Release pack contents">
                        <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            {result.name} · {plural(result.files.length, "file")} · {formatBytes(result.blob.size)}
                        </h3>
                        <ul className="flex flex-col gap-1 font-mono text-xs">
                            {result.files.map((f) => (
                                <li key={f} className="flex items-center gap-2">
                                    <CheckCircle2 className="size-3.5 shrink-0 text-success" aria-hidden />
                                    <span className="min-w-0 flex-1 truncate">{f}</span>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
            </div>

            <aside className={`flex flex-col gap-5 lg:sticky lg:top-16 lg:self-start ${panel}`} aria-label="Release pack settings">
                <fieldset className="flex flex-col gap-4" disabled={busy}>
                    <legend className="mb-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Release</legend>
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor={nameId}>Release name</Label>
                        <Input id={nameId} value={settings.name} maxLength={80} placeholder="My App 2.0" onChange={(e) => change({ name: e.target.value })} />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                        <Label htmlFor={colorId}>Background color</Label>
                        <input
                            id={colorId}
                            type="color"
                            value={settings.background}
                            onChange={(e) => change({ background: e.target.value })}
                            className="h-8 w-12 cursor-pointer rounded-md border bg-transparent"
                        />
                    </div>
                </fieldset>

                <fieldset className="flex flex-col gap-3 border-t pt-4" disabled={busy}>
                    <legend className="mb-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Assets</legend>
                    {RELEASE_TARGETS.map((target) => (
                        <TargetField
                            key={target.id}
                            label={target.label}
                            detail={`${target.width}×${target.height}`}
                            checked={settings.targets.includes(target.id)}
                            onChecked={(on) =>
                                change({ targets: RELEASE_TARGETS.map((t) => t.id).filter((id) => (id === target.id ? on : settings.targets.includes(id))) })
                            }
                        />
                    ))}
                    {settings.targets.length === 0 && <p className="text-xs text-fam-sec">Choose at least one asset size.</p>}
                </fieldset>

                <div className="flex flex-col gap-2 border-t pt-4">
                    <div className="flex flex-wrap gap-2">
                        <Button variant="outline" size="sm" onClick={saveSettings} disabled={busy}>
                            <Save /> Save settings
                        </Button>
                        <Button variant="outline" size="sm" onClick={restoreSettings} disabled={busy || !hasSaved}>
                            <RotateCcw /> Restore saved
                        </Button>
                    </div>
                    <p className="text-xs text-muted-foreground" aria-live="polite">
                        {settingsNote || "Saves the name, color and sizes in this browser. Screenshots and clips are never saved."}
                    </p>
                </div>

                <div className="flex flex-col gap-2 border-t pt-4">
                    <div className="flex flex-wrap gap-2">
                        <Button className="flex-1" onClick={() => void build()} disabled={!canBuild}>
                            {busy ? <Loader2 className="animate-spin" /> : <Package />}
                            {busy ? "Building…" : "Build release pack"}
                        </Button>
                        {busy && (
                            <Button variant="outline" onClick={() => controller.current?.abort()}>
                                <X /> Cancel
                            </Button>
                        )}
                    </div>
                    <div role="status" aria-live="polite" className="text-xs text-muted-foreground empty:hidden">
                        {busy && (
                            <span className="flex items-center gap-2">
                                <Loader2 className="size-3 animate-spin" aria-hidden />
                                {status}
                            </span>
                        )}
                    </div>
                    {error && (
                        <Alert variant="destructive" role="alert">
                            <AlertDescription>{error}</AlertDescription>
                        </Alert>
                    )}
                    {result && result.warnings.length > 0 && (
                        <Alert role="alert">
                            <AlertTriangle />
                            <AlertDescription>
                                <p>Some optional files were skipped. The ZIP has everything that succeeded and a manifest.</p>
                                <ul className="mt-1 list-disc pl-4">
                                    {result.warnings.map((w) => (
                                        <li key={w}>{w}</li>
                                    ))}
                                </ul>
                            </AlertDescription>
                        </Alert>
                    )}
                    <Button variant="outline" onClick={() => result && downloadBlob(result.blob, result.name)} disabled={!result || busy}>
                        <Archive /> Download Release Pack ZIP
                    </Button>
                    {shots.length === 0 && <p className="text-xs text-muted-foreground">Add at least one screenshot to build a pack.</p>}
                    {shots.length > 0 && (
                        <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            onClick={() => {
                                shots.forEach((s) => release(s.url));
                                setShots([]);
                                setNotice("");
                                setResult(null);
                            }}
                        >
                            <Trash2 /> Clear screenshots
                        </Button>
                    )}
                </div>
            </aside>
        </div>
    );
}

function ShotRow({
    shot,
    index,
    count,
    disabled,
    onCaption,
    onMove,
    onRemove,
}: {
    shot: Shot;
    index: number;
    count: number;
    disabled: boolean;
    onCaption: (caption: string) => void;
    onMove: (delta: number) => void;
    onRemove: () => void;
}) {
    const id = useId();
    const n = index + 1;
    return (
        <li className="flex gap-3 px-3 py-2 text-xs">
            <span className="w-6 shrink-0 pt-1 font-mono text-muted-foreground">{String(n).padStart(2, "0")}</span>
            {/* eslint-disable-next-line @next/next/no-img-element -- local object URL */}
            <img src={shot.url} alt={`Screenshot ${n}: ${shot.file.name}`} className="h-20 w-14 shrink-0 rounded-md border bg-muted object-contain" />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate text-muted-foreground">{shot.file.name}</span>
                <Label htmlFor={id} className="sr-only">
                    Caption for screenshot {n}
                </Label>
                <Textarea
                    id={id}
                    value={shot.caption}
                    maxLength={120}
                    rows={2}
                    placeholder="Caption (optional)"
                    disabled={disabled}
                    onChange={(e) => onCaption(e.target.value)}
                    className="min-h-0 text-xs"
                />
            </div>
            <div className="flex shrink-0 flex-col">
                <Button variant="ghost" size="icon-sm" aria-label={`Move screenshot ${n} up`} disabled={disabled || index === 0} onClick={() => onMove(-1)}>
                    <ArrowUp />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label={`Move screenshot ${n} down`} disabled={disabled || index === count - 1} onClick={() => onMove(1)}>
                    <ArrowDown />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label={`Remove screenshot ${n}`} disabled={disabled} onClick={onRemove}>
                    <X />
                </Button>
            </div>
        </li>
    );
}

function TargetField({ label, detail, checked, onChecked }: { label: string; detail: string; checked: boolean; onChecked: (checked: boolean) => void }) {
    const id = useId();
    return (
        <div className="flex items-center gap-2">
            <Checkbox id={id} checked={checked} onCheckedChange={(v) => onChecked(v === true)} />
            <Label htmlFor={id} className="flex-1">
                {label}
            </Label>
            <span className="font-mono text-xs text-muted-foreground">{detail}</span>
        </div>
    );
}

function ClipLength({ seconds, max, disabled, onValue }: { seconds: number; max: number; disabled: boolean; onValue: (v: number) => void }) {
    const id = useId();
    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
                <Label id={id}>Clip length</Label>
                <span className="font-mono text-xs">{seconds} s</span>
            </div>
            <Slider aria-labelledby={id} min={1} max={max} step={1} value={[seconds]} disabled={disabled} onValueChange={([v]) => onValue(v)} />
        </div>
    );
}
