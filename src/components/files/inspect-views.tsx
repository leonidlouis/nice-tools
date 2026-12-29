"use client";

import { useId, useRef, useState } from "react";
import { ArrowLeftRight, CircleCheck, FolderOpen } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { stage, stageBar } from "@/components/workbench";
import {
    compareFiles, compareText, detectFileType, findDuplicates, inspectFile, inspectFolder, summarizeFiles,
} from "@/lib/file-tools";
import { summarizeDiff } from "@/lib/line-diff";
import { cn } from "@/lib/utils";
import { HexView } from "./hex-view";
import { LineDiffView } from "./line-diff-view";
import { ErrorNote, errorText, FileDrop, formatBytes, formatDate, Stats, TableFrame, td, th } from "./shared";

type FileType = Awaited<ReturnType<typeof detectFileType>>;
const ROW_LIMIT = 1000;

/** Runs an async job for the latest input only; older results are dropped. */
function useLatest() {
    const run = useRef(0);
    return () => {
        const token = ++run.current;
        return () => token === run.current;
    };
}

/** Extensions that normally carry each detected content type. */
const EXTENSIONS: Record<string, string[]> = {
    "image/png": ["png", "apng"], "image/jpeg": ["jpg", "jpeg", "jpe", "jfif"], "image/gif": ["gif"], "image/webp": ["webp"],
    "image/bmp": ["bmp", "dib"], "image/avif": ["avif"], "image/heic": ["heic", "heif"], "image/svg+xml": ["svg"],
    "image/tiff": ["tif", "tiff", "dng"], "image/x-icon": ["ico", "cur"], "audio/wav": ["wav"], "video/x-msvideo": ["avi"],
    "video/quicktime": ["mov", "qt"], "video/mp4": ["mp4", "m4v"], "audio/mp4": ["m4a"], "application/pdf": ["pdf"],
    "application/zip": ["zip", "docx", "xlsx", "pptx", "odt", "ods", "odp", "epub", "jar", "apk", "ipa"],
    "application/gzip": ["gz", "tgz"], "application/x-7z-compressed": ["7z"], "application/vnd.rar": ["rar"],
    "application/x-tar": ["tar"], "audio/flac": ["flac"], "audio/mpeg": ["mp3"], "application/ogg": ["ogg", "oga", "ogv", "opus"],
    "application/vnd.sqlite3": ["sqlite", "sqlite3", "db"], "font/woff": ["woff"], "font/woff2": ["woff2"],
    "text/plain": ["txt", "md", "csv", "tsv", "json", "xml", "html", "htm", "css", "js", "mjs", "ts", "tsx", "jsx", "yml", "yaml", "toml", "ini", "log", "py", "sh", "sql"],
};

function typeLabel(type: FileType) {
    return type ? `${type.label} (${type.mime})` : "Unknown binary";
}

function SingleFile({ id, file, onFile, label, children }: {
    id: string;
    file: File | null;
    onFile: (file: File) => void;
    label: string;
    children?: React.ReactNode;
}) {
    return (
        <div className="flex flex-col gap-4">
            <FileDrop id={id} file={file} label={label} hint="Any file type · read on this device" onFiles={([first]) => first && onFile(first)} />
            {children}
        </div>
    );
}

export function FileInspector() {
    const id = useId();
    const latest = useLatest();
    const [file, setFile] = useState<File | null>(null);
    const [info, setInfo] = useState<Awaited<ReturnType<typeof inspectFile>> | null>(null);
    const [error, setError] = useState("");

    async function choose(next: File) {
        const current = latest();
        setFile(next);
        setInfo(null);
        setError("");
        try {
            const result = await inspectFile(next);
            if (current()) setInfo(result);
        } catch (cause) {
            if (current()) setError(errorText(cause, "The file could not be read."));
        }
    }

    const declaredMismatch = info?.detectedType && info.declaredType && info.declaredType !== info.detectedType.mime;
    return (
        <SingleFile id={id} file={file} onFile={choose} label="Drop a file to inspect">
            <ErrorNote message={error} />
            {info && file && (
                <>
                    <Stats items={[
                        ["Name", info.name],
                        ["Size", `${formatBytes(info.size)} (${info.size.toLocaleString()} bytes)`],
                        ["Modified", formatDate(info.lastModified)],
                        ["Extension", info.extension ? `.${info.extension}` : "None"],
                        ["Browser type", info.declaredType || "Not provided"],
                        ["Detected content", typeLabel(info.detectedType)],
                    ]} />
                    {declaredMismatch && <Badge variant="destructive" className="h-auto whitespace-normal">The browser type differs from the detected content.</Badge>}
                    <h2 className="text-sm font-medium">Bytes</h2>
                    <HexView key={`${file.name}-${file.size}-${file.lastModified}`} file={file} />
                </>
            )}
        </SingleFile>
    );
}

export function HexViewer() {
    const id = useId();
    const [file, setFile] = useState<File | null>(null);
    return (
        <SingleFile id={id} file={file} onFile={setFile} label="Drop a file to view as hex">
            {file && <HexView key={`${file.name}-${file.size}-${file.lastModified}`} file={file} />}
        </SingleFile>
    );
}

export function FileTypeDetector() {
    const id = useId();
    const latest = useLatest();
    const [rows, setRows] = useState<{ file: File; type: FileType; error?: string }[]>([]);

    async function choose(files: File[]) {
        const current = latest();
        const results = await Promise.all(files.map(async (file) => {
            try {
                return { file, type: await detectFileType(file) };
            } catch (cause) {
                return { file, type: null, error: errorText(cause, "Could not be read.") };
            }
        }));
        if (current()) setRows(results);
    }

    return (
        <div className="flex flex-col gap-4">
            <FileDrop id={id} multiple label="Drop files to identify" hint="Checks the leading bytes, not the file name" onFiles={choose} />
            {rows.length > 0 && (
                <TableFrame caption="Detected file types">
                    <thead><tr><th className={th}>File</th><th className={th}>Extension</th><th className={th}>Detected content</th><th className={th}>Match</th></tr></thead>
                    <tbody>
                        {rows.map(({ file, type, error }, index) => {
                            const ext = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase() : "";
                            const expected = type && EXTENSIONS[type.mime];
                            return (
                                <tr key={index}>
                                    <td className={`${td} break-all font-mono`}>{file.name}</td>
                                    <td className={`${td} font-mono`}>{ext ? `.${ext}` : "—"}</td>
                                    <td className={td}>{error ?? typeLabel(type)}</td>
                                    <td className={td}>{!expected || !ext ? <Badge variant="outline">Unknown</Badge> : expected.includes(ext) ? <Badge variant="secondary">Matches</Badge> : <Badge variant="destructive">Check name</Badge>}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                </TableFrame>
            )}
        </div>
    );
}

export function FileSizeAnalyzer() {
    const id = useId();
    const [files, setFiles] = useState<File[]>([]);
    const summary = files.length ? summarizeFiles(files) : null;
    return (
        <div className="flex flex-col gap-4">
            <FileDrop id={id} multiple label="Drop files to measure" hint="Totals by extension and the largest files" onFiles={setFiles} />
            {summary && (
                <>
                    <Stats items={[["Files", files.length.toLocaleString()], ["Total size", formatBytes(summary.totalBytes)], ["Extensions", summary.types.length]]} />
                    <h2 className="text-sm font-medium">By extension</h2>
                    <ul className="flex flex-col gap-1.5">
                        {summary.types.map((type) => {
                            const share = summary.totalBytes ? type.bytes / summary.totalBytes : 0;
                            return (
                                <li key={type.extension} className="grid grid-cols-[5rem_1fr_auto] items-center gap-2 text-xs">
                                    <span className="truncate font-mono">{type.extension ? `.${type.extension}` : "none"}</span>
                                    <span className="h-2 bg-muted" aria-hidden><span className="block h-full bg-primary" style={{ width: `${share * 100}%` }} /></span>
                                    <span className="font-mono text-muted-foreground">{formatBytes(type.bytes)} · {type.count} · {(share * 100).toFixed(1)}%</span>
                                </li>
                            );
                        })}
                    </ul>
                    <h2 className="text-sm font-medium">Largest files</h2>
                    <TableFrame caption="Files by size">
                        <thead><tr><th className={th}>File</th><th className={`${th} text-right`}>Size</th></tr></thead>
                        <tbody>
                            {summary.files.slice(0, ROW_LIMIT).map((file, index) => (
                                <tr key={index}><td className={`${td} break-all font-mono`}>{file.name}</td><td className={`${td} text-right font-mono`}>{formatBytes(file.size)}</td></tr>
                            ))}
                        </tbody>
                    </TableFrame>
                </>
            )}
        </div>
    );
}

type Comparison = Awaited<ReturnType<typeof compareFiles>> & Awaited<ReturnType<typeof compareText>>;

function describeDifference(first: File, second: File, offset: number) {
    if (offset < Math.min(first.size, second.size)) return `First difference at byte ${offset.toLocaleString()} (0x${offset.toString(16).toUpperCase()})`;
    const [shorter, longer] = first.size < second.size ? [first, second] : [second, first];
    return `Same up to byte ${offset.toLocaleString()}, where ${shorter.name} ends. ${longer.name} has ${(longer.size - shorter.size).toLocaleString()} more bytes`;
}

export function FileCompare() {
    const id = useId();
    const latest = useLatest();
    const [first, setFirst] = useState<File | null>(null);
    const [second, setSecond] = useState<File | null>(null);
    const [result, setResult] = useState<Comparison | null>(null);
    const [view, setView] = useState<"text" | "bytes">("text");
    const [error, setError] = useState("");

    async function choose(nextFirst: File | null, nextSecond: File | null) {
        const current = latest();
        setFirst(nextFirst);
        setSecond(nextSecond);
        setResult(null);
        setError("");
        if (!nextFirst || !nextSecond) return;
        try {
            const bytes = await compareFiles(nextFirst, nextSecond);
            const text = bytes.equal ? { lines: null, note: null } : await compareText(nextFirst, nextSecond);
            if (current()) setResult({ ...bytes, ...text });
        } catch (cause) {
            if (current()) setError(errorText(cause, "The files could not be compared."));
        }
    }

    const lines = view === "text" ? result?.lines : null;
    const difference = result?.firstDifference ?? null;
    const sameText = lines?.every((line) => line.kind === "same");
    return (
        <div className="flex flex-col gap-4">
            <div className="grid items-center gap-3 md:grid-cols-[1fr_auto_1fr]">
                <FileDrop id={`${id}-first`} file={first} label="Drop the first file" hint="Text or any other file" onFiles={([file]) => file && choose(file, second)} />
                {first || second
                    ? <Button variant="outline" size="sm" className="justify-self-center" onClick={() => choose(second, first)}><ArrowLeftRight className="max-md:rotate-90" /> Swap</Button>
                    : <span className="max-md:hidden" />}
                <FileDrop id={`${id}-second`} file={second} label="Drop the second file" hint="Text or any other file" onFiles={([file]) => file && choose(first, file)} />
            </div>
            <ErrorNote message={error} />
            {first && second && !result && !error && <p role="status" className="text-xs text-muted-foreground">Comparing…</p>}
            {result?.equal && first && (
                <p role="status" className="flex items-center gap-3 rounded-lg border-[1.5px] border-frame bg-card p-4 text-sm shadow-plate-sm">
                    <CircleCheck className="size-6 shrink-0 text-success" aria-hidden />
                    <span><strong className="block font-heading text-base">These files are identical</strong> All {first.size.toLocaleString()} bytes match.</span>
                </p>
            )}
            {result && difference !== null && first && second && (
                <>
                    <div className={cn(stage, "dark overflow-hidden")}>
                        <div className={cn(stageBar, !lines && "border-b-0")}>
                            <p role="status" className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">{lines ? summarizeDiff(lines) : describeDifference(first, second, difference)}</p>
                            {result.lines && (
                                <ToggleGroup type="single" value={view} onValueChange={(next) => { if (next) setView(next as typeof view); }} variant="outline" spacing={1} aria-label="Compare as">
                                    <ToggleGroupItem value="text">Text</ToggleGroupItem>
                                    <ToggleGroupItem value="bytes">Bytes</ToggleGroupItem>
                                </ToggleGroup>
                            )}
                        </div>
                        {lines && (sameText
                            ? <p className="p-4 text-sm">The text is the same. Only invisible bytes differ, such as line endings (Windows or Unix) or a byte order mark. Switch to Bytes to see where.</p>
                            : <LineDiffView lines={lines} />)}
                    </div>
                    {result.note && <p className="text-xs text-muted-foreground">{result.note}</p>}
                    {!lines && (
                        <div className="grid gap-4 lg:grid-cols-2">
                            {[first, second].map((file, index) => (
                                <div key={index} className="flex min-w-0 flex-col gap-2">
                                    <h2 className="truncate text-sm font-medium">{file.name}</h2>
                                    <HexView key={`${difference}-${file.name}-${file.size}-${file.lastModified}`} file={file} highlight={difference} />
                                </div>
                            ))}
                        </div>
                    )}
                </>
            )}
        </div>
    );
}

export function DuplicateFiles() {
    const id = useId();
    const latest = useLatest();
    const [count, setCount] = useState(0);
    const [groups, setGroups] = useState<Awaited<ReturnType<typeof findDuplicates>> | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function choose(files: File[]) {
        const current = latest();
        setCount(files.length);
        setGroups(null);
        setError("");
        setBusy(true);
        try {
            const result = await findDuplicates(files);
            if (current()) setGroups(result);
        } catch (cause) {
            if (current()) setError(errorText(cause, "The files could not be compared."));
        } finally {
            if (current()) setBusy(false);
        }
    }

    const reclaimable = groups?.reduce((sum, group) => sum + group.reclaimableBytes, 0) ?? 0;
    return (
        <div className="flex flex-col gap-4">
            <FileDrop id={id} multiple label="Drop files to find duplicates" hint="Same-size files are compared by SHA-256" onFiles={choose} />
            <ErrorNote message={error} />
            {busy && <p role="status" className="text-xs text-muted-foreground">Hashing {count.toLocaleString()} files…</p>}
            {groups && (
                <>
                    <Stats items={[["Files checked", count.toLocaleString()], ["Duplicate groups", groups.length], ["Reclaimable", formatBytes(reclaimable)]]} />
                    {groups.length === 0 ? <p role="status" className="text-sm text-muted-foreground">No duplicate contents found.</p> : (
                        <ol className="flex flex-col gap-3">
                            {groups.map((group) => (
                                <li key={group.digest} className="flex flex-col gap-1.5 rounded-md border bg-card p-3 text-xs">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <Badge variant="secondary">{group.files.length} copies</Badge>
                                        <span>{formatBytes(group.files[0].size)} each · {formatBytes(group.reclaimableBytes)} reclaimable</span>
                                    </div>
                                    <code className="break-all text-[11px] text-muted-foreground">SHA-256 {group.digest}</code>
                                    <ul className="list-inside list-disc font-mono">
                                        {group.files.map((file, index) => <li key={index} className="break-all">{file.webkitRelativePath || file.name}</li>)}
                                    </ul>
                                </li>
                            ))}
                        </ol>
                    )}
                </>
            )}
        </div>
    );
}

export function FolderInspector() {
    const id = useId();
    const [files, setFiles] = useState<File[]>([]);
    const report = files.length ? inspectFolder(files) : null;
    const root = files[0]?.webkitRelativePath.split("/")[0];

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-col items-center justify-center gap-3 rounded-md border-2 border-dashed p-8 text-center">
                <FolderOpen className="size-8 text-muted-foreground" aria-hidden />
                <p className="text-sm text-muted-foreground">Pick a folder to list its files and folder sizes. Nothing leaves this device.</p>
                <Button asChild>
                    <label htmlFor={id} className="cursor-pointer">Choose folder</label>
                </Button>
                <input
                    id={id}
                    type="file"
                    className="sr-only"
                    // Native directory picker; React does not type this attribute.
                    {...{ webkitdirectory: "", directory: "" }}
                    multiple
                    onChange={(event) => {
                        setFiles(Array.from(event.target.files ?? []));
                        event.target.value = "";
                    }}
                />
            </div>
            {report && (
                <>
                    <Stats items={[["Folder", root || "Selected"], ["Files", report.fileCount.toLocaleString()], ["Subfolders", Math.max(0, report.folderCount - 1).toLocaleString()], ["Total size", formatBytes(report.totalBytes)]]} />
                    <TableFrame caption="Folder contents">
                        <thead><tr><th className={th}>Path</th><th className={`${th} text-right`}>Size</th></tr></thead>
                        <tbody>
                            {report.entries.slice(0, ROW_LIMIT).map((entry) => (
                                <tr key={`${entry.kind}:${entry.path}`} className={entry.kind === "folder" ? "bg-muted/40 font-medium" : undefined}>
                                    <td className={`${td} break-all font-mono`} style={{ paddingLeft: `${0.5 + entry.depth}rem` }}>
                                        {entry.path.slice(entry.path.lastIndexOf("/") + 1)}{entry.kind === "folder" ? "/" : ""}
                                    </td>
                                    <td className={`${td} text-right font-mono`}>{formatBytes(entry.bytes)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </TableFrame>
                    {report.entries.length > ROW_LIMIT && <p className="text-xs text-muted-foreground">Showing the first {ROW_LIMIT.toLocaleString()} of {report.entries.length.toLocaleString()} entries.</p>}
                </>
            )}
        </div>
    );
}
