"use client";

import { useId, useMemo, useRef, useState } from "react";
import { Download, FolderPlus, Loader2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { downloadBlob } from "@/lib/download";
import { createZip, openZip, planRename, planZip, ZIP_INPUT_LIMIT } from "@/lib/file-tools";
import { ErrorNote, errorText, FileDrop, formatBytes, formatDate, Stats, TableFrame, td, th } from "./shared";

type OpenedZip = Awaited<ReturnType<typeof openZip>>;
type ZipEntry = OpenedZip["entries"][number];
type Plan = { path: string; file: File; issue: string | null }[];

function IssueBadge({ issue }: { issue: string | null }) {
    return issue ? <Badge variant="destructive" className="h-auto whitespace-normal">{issue}</Badge> : <Badge variant="secondary">OK</Badge>;
}

/** Shared ZIP opener; `selectable` adds the extract-selected controls. */
function ZipReader({ selectable }: { selectable: boolean }) {
    const id = useId();
    const run = useRef(0);
    const [name, setName] = useState("");
    const [zip, setZip] = useState<OpenedZip | null>(null);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [filter, setFilter] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);

    async function choose([file]: File[]) {
        if (!file) return;
        const token = ++run.current;
        setName(file.name);
        setZip(null);
        setSelected(new Set());
        setError("");
        setBusy(true);
        try {
            const opened = await openZip(file);
            if (token === run.current) setZip(opened);
        } catch (cause) {
            if (token === run.current) setError(errorText(cause, "The ZIP could not be opened."));
        } finally {
            if (token === run.current) setBusy(false);
        }
    }

    const entries = zip?.entries ?? [];
    const query = filter.trim().toLowerCase();
    const visible = query ? entries.filter((entry) => entry.path.toLowerCase().includes(query)) : entries;
    const extractable = (entry: ZipEntry) => !entry.directory && !entry.issue;
    const visibleExtractable = visible.filter(extractable);
    const allVisibleSelected = visibleExtractable.length > 0 && visibleExtractable.every((entry) => selected.has(entry.id));
    const selectedBytes = entries.filter((entry) => selected.has(entry.id)).reduce((sum, entry) => sum + entry.size, 0);
    const files = entries.filter((entry) => !entry.directory);
    const totalBytes = files.reduce((sum, entry) => sum + entry.size, 0);
    const compressedBytes = files.reduce((sum, entry) => sum + entry.compressedSize, 0);
    const issues = entries.filter((entry) => entry.issue).length;

    function toggle(entryId: string, on: boolean) {
        setSelected((previous) => {
            const next = new Set(previous);
            if (on) next.add(entryId);
            else next.delete(entryId);
            return next;
        });
    }

    function toggleVisible(on: boolean) {
        setSelected((previous) => {
            const next = new Set(previous);
            for (const entry of visibleExtractable) {
                if (on) next.add(entry.id);
                else next.delete(entry.id);
            }
            return next;
        });
    }

    async function extract() {
        if (!zip) return;
        setError("");
        setBusy(true);
        try {
            const { blob, filename } = await zip.extract([...selected]);
            downloadBlob(blob, filename);
        } catch (cause) {
            setError(errorText(cause, "The files could not be extracted."));
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="flex flex-col gap-4">
            <FileDrop id={id} accept=".zip,application/zip" label="Drop a ZIP archive" hint={`Up to ${formatBytes(ZIP_INPUT_LIMIT)} · opened on this device`} onFiles={choose} />
            <ErrorNote message={error} />
            {busy && !zip && <p role="status" className="text-xs text-muted-foreground">Opening {name}…</p>}
            {zip && (
                <>
                    <Stats items={[
                        ["Archive", name],
                        ["Files", files.length.toLocaleString()],
                        ["Folders", (entries.length - files.length).toLocaleString()],
                        ["Uncompressed", formatBytes(totalBytes)],
                        ["Compressed", `${formatBytes(compressedBytes)}${totalBytes ? ` · ${Math.round((compressedBytes / totalBytes) * 100)}%` : ""}`],
                        ["Path issues", issues ? `${issues} entries` : "None"],
                    ]} />
                    <div className="flex flex-wrap items-end gap-3">
                        <div className="flex min-w-48 flex-1 flex-col gap-1.5">
                            <Label htmlFor={`${id}-filter`}>Filter entries</Label>
                            <Input id={`${id}-filter`} value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Path contains…" />
                        </div>
                        {selectable && (
                            <Button onClick={extract} disabled={busy || selected.size === 0}>
                                {busy ? <Loader2 className="animate-spin" /> : <Download />}
                                Extract {selected.size ? `${selected.size} (${formatBytes(selectedBytes)})` : "selected"}
                            </Button>
                        )}
                    </div>
                    <TableFrame caption="ZIP entries">
                        <thead>
                            <tr>
                                {selectable && (
                                    <th className={`${th} w-8`}>
                                        <Checkbox aria-label="Select all shown files" checked={allVisibleSelected} disabled={!visibleExtractable.length} onCheckedChange={(value) => toggleVisible(value === true)} />
                                    </th>
                                )}
                                <th className={th}>Path</th>
                                <th className={`${th} text-right`}>Size</th>
                                <th className={`${th} text-right`}>Packed</th>
                                <th className={th}>Modified</th>
                                <th className={th}>Status</th>
                            </tr>
                        </thead>
                        <tbody>
                            {visible.map((entry) => (
                                <tr key={entry.id} className={entry.directory ? "text-muted-foreground" : undefined}>
                                    {selectable && (
                                        <td className={td}>
                                            {!entry.directory && (
                                                <Checkbox aria-label={`Select ${entry.path}`} checked={selected.has(entry.id)} disabled={!extractable(entry)} onCheckedChange={(value) => toggle(entry.id, value === true)} />
                                            )}
                                        </td>
                                    )}
                                    <td className={`${td} break-all font-mono`}>{entry.path}</td>
                                    <td className={`${td} text-right font-mono`}>{entry.directory ? "—" : formatBytes(entry.size)}</td>
                                    <td className={`${td} text-right font-mono`}>{entry.directory ? "—" : formatBytes(entry.compressedSize)}</td>
                                    <td className={`${td} whitespace-nowrap`}>{formatDate(entry.lastModified)}</td>
                                    <td className={td}>{entry.directory && !entry.issue ? <Badge variant="outline">Folder</Badge> : <IssueBadge issue={entry.issue} />}</td>
                                </tr>
                            ))}
                        </tbody>
                    </TableFrame>
                    {visible.length === 0 && <p className="text-xs text-muted-foreground">No entries match the filter.</p>}
                </>
            )}
        </div>
    );
}

export function ZipBrowser() {
    return <ZipReader selectable={false} />;
}

export function ZipTool() {
    return <ZipReader selectable />;
}

function PlanTable({ plan, onRemove, showSource }: { plan: Plan; onRemove: (index: number) => void; showSource: boolean }) {
    return (
        <TableFrame caption="Planned ZIP contents">
            <thead>
                <tr>
                    {showSource && <th className={th}>Original</th>}
                    <th className={th}>{showSource ? "New name" : "Path in ZIP"}</th>
                    <th className={`${th} text-right`}>Size</th>
                    <th className={th}>Status</th>
                    <th className={`${th} w-8`}><span className="sr-only">Remove</span></th>
                </tr>
            </thead>
            <tbody>
                {plan.map((entry, index) => (
                    <tr key={index} className={entry.issue ? "bg-destructive/5" : undefined}>
                        {showSource && <td className={`${td} break-all font-mono`}>{entry.file.name}</td>}
                        <td className={`${td} break-all font-mono`}>{entry.path || "—"}</td>
                        <td className={`${td} text-right font-mono`}>{formatBytes(entry.file.size)}</td>
                        <td className={td}><IssueBadge issue={entry.issue} /></td>
                        <td className={td}>
                            <Button variant="ghost" size="icon-xs" aria-label={`Remove ${entry.file.name}`} onClick={() => onRemove(index)}><X /></Button>
                        </td>
                    </tr>
                ))}
            </tbody>
        </TableFrame>
    );
}

function useFileList() {
    const [files, setFiles] = useState<File[]>([]);
    return {
        files,
        add: (next: File[]) => setFiles((previous) => [...previous, ...next]),
        remove: (index: number) => setFiles((previous) => previous.filter((_, i) => i !== index)),
        clear: () => setFiles([]),
    };
}

function BuildZip({ plan, filename, label, onClear }: { plan: Plan; filename: string; label: string; onClear: () => void }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const issues = plan.filter((entry) => entry.issue).length;
    const total = plan.reduce((sum, entry) => sum + entry.file.size, 0);

    async function build() {
        setError("");
        setBusy(true);
        try {
            downloadBlob(await createZip(plan), filename);
        } catch (cause) {
            setError(errorText(cause, "The ZIP could not be created."));
        } finally {
            setBusy(false);
        }
    }

    return (
        <>
            <div className="flex flex-wrap items-center gap-2">
                <Button onClick={build} disabled={busy || !plan.length || issues > 0}>
                    {busy ? <Loader2 className="animate-spin" /> : <Download />}
                    {label}
                </Button>
                <Button variant="outline" onClick={onClear} disabled={busy}>Clear</Button>
                <span role="status" className="text-xs text-muted-foreground">
                    {plan.length.toLocaleString()} files · {formatBytes(total)}
                    {issues > 0 && <span className="text-destructive"> · {issues} to fix before download</span>}
                </span>
            </div>
            <ErrorNote message={error} />
        </>
    );
}

export function ZipCreate() {
    const id = useId();
    const list = useFileList();
    const plan = useMemo(() => planZip(list.files), [list.files]);

    return (
        <div className="flex flex-col gap-4">
            <FileDrop id={id} multiple label="Drop files to bundle" hint={`Up to ${formatBytes(ZIP_INPUT_LIMIT)} in total · stored without recompression`} onFiles={list.add} />
            <div>
                <Button asChild variant="outline" size="sm">
                    <label htmlFor={`${id}-folder`} className="cursor-pointer"><FolderPlus /> Add a folder</label>
                </Button>
                <input
                    id={`${id}-folder`}
                    type="file"
                    className="sr-only"
                    {...{ webkitdirectory: "", directory: "" }}
                    multiple
                    onChange={(event) => {
                        list.add(Array.from(event.target.files ?? []));
                        event.target.value = "";
                    }}
                />
            </div>
            {plan.length > 0 && (
                <>
                    <BuildZip plan={plan} filename="archive.zip" label="Download ZIP" onClear={list.clear} />
                    <PlanTable plan={plan} onRemove={list.remove} showSource={false} />
                </>
            )}
        </div>
    );
}

export function BatchRename() {
    const id = useId();
    const list = useFileList();
    const [pattern, setPattern] = useState("file-{n:3}{ext}");
    const [start, setStart] = useState("1");
    const startNumber = /^\d+$/.test(start.trim()) ? Number(start) : NaN;
    const plan = useMemo(() => planRename(list.files, { pattern, start: startNumber }), [list.files, pattern, startNumber]);
    const collisions = plan.filter((entry) => entry.issue).length;

    return (
        <div className="flex flex-col gap-4">
            <FileDrop id={id} multiple label="Drop files to rename" hint="Renamed copies are bundled into a ZIP" onFiles={list.add} />
            <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${id}-pattern`}>Name pattern</Label>
                    <Input id={`${id}-pattern`} value={pattern} onChange={(event) => setPattern(event.target.value)} className="font-mono" spellCheck={false} aria-describedby={`${id}-tokens`} />
                </div>
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${id}-start`}>Start at</Label>
                    <Input id={`${id}-start`} value={start} onChange={(event) => setStart(event.target.value)} inputMode="numeric" className="font-mono" />
                </div>
            </div>
            <p id={`${id}-tokens`} className="text-xs text-muted-foreground">
                Tokens: <code>{"{name}"}</code> original name, <code>{"{ext}"}</code> extension with dot, <code>{"{n}"}</code> number, <code>{"{n:3}"}</code> zero-padded to 3 digits (1–9).
            </p>
            {plan.length > 0 && (
                <>
                    {collisions > 0 && <ErrorNote message={`${collisions} ${collisions === 1 ? "file has" : "files have"} a name problem. Adjust the pattern or remove files.`} />}
                    <BuildZip plan={plan} filename="renamed-files.zip" label="Download renamed ZIP" onClear={list.clear} />
                    <PlanTable plan={plan} onRemove={list.remove} showSource />
                </>
            )}
        </div>
    );
}
