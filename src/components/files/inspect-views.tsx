"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, FolderOpen } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    compareFiles, detectFileType, findDuplicates, HEX_PAGE_SIZE, inspectFile, inspectFolder, readHex, summarizeFiles,
} from "@/lib/file-tools";
import { ErrorNote, errorText, FileDrop, formatBytes, formatDate, Stats, TableFrame, td, th } from "./shared";

type HexPage = Awaited<ReturnType<typeof readHex>>;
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

function HexView({ file, start = 0, highlight }: { file: File; start?: number; highlight?: number }) {
    const id = useId();
    const [offset, setOffset] = useState(start);
    const [draft, setDraft] = useState(String(start));
    const [page, setPage] = useState<HexPage | null>(null);
    const [error, setError] = useState("");

    useEffect(() => {
        let live = true;
        readHex(file, offset).then(
            (result) => { if (live) { setPage(result); setError(""); } },
            (cause) => { if (live) setError(errorText(cause, "The bytes could not be read.")); },
        );
        return () => { live = false; };
    }, [file, offset]);

    function go(next: number) {
        setOffset(next);
        setDraft(String(next));
    }

    function jump(event: React.FormEvent) {
        event.preventDefault();
        const text = draft.trim();
        const value = /^0x[0-9a-f]+$/i.test(text) ? parseInt(text, 16) : /^\d+$/.test(text) ? Number(text) : NaN;
        if (!Number.isSafeInteger(value) || value < 0 || value > file.size) {
            setError(`Enter a byte offset from 0 to ${file.size}, in decimal or 0x hex.`);
            return;
        }
        go(value - (value % 16));
    }

    return (
        <div className="flex min-w-0 flex-col gap-2">
            <form onSubmit={jump} className="flex flex-wrap items-end gap-2">
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${id}-offset`}>Byte offset</Label>
                    <Input id={`${id}-offset`} value={draft} onChange={(e) => setDraft(e.target.value)} className="w-36 font-mono" spellCheck={false} />
                </div>
                <Button type="submit" variant="outline">Go</Button>
                <Button type="button" variant="outline" size="icon" aria-label="Previous page" disabled={offset === 0} onClick={() => go(Math.max(0, offset - HEX_PAGE_SIZE))}>
                    <ChevronLeft />
                </Button>
                <Button type="button" variant="outline" size="icon" aria-label="Next page" disabled={page?.nextOffset == null} onClick={() => page?.nextOffset != null && go(page.nextOffset)}>
                    <ChevronRight />
                </Button>
            </form>
            <ErrorNote message={error} />
            {page && (
                <pre aria-label={`Bytes from offset ${page.offset}`} className="overflow-x-auto rounded-md border-[1.5px] border-frame bg-chassis p-3 font-mono text-[11px] leading-5 text-on-chassis">
                    {page.rows.length === 0 ? "No bytes at this offset." : page.rows.map((row) => {
                        const marked = highlight !== undefined && highlight >= row.offset && highlight < row.offset + 16;
                        return (
                            <div key={row.offset} className={marked ? "bg-destructive/15" : undefined}>
                                <span className="text-muted-foreground">{row.offset.toString(16).toUpperCase().padStart(8, "0")}</span>
                                {"  "}{row.hex.padEnd(47, " ")}{"  "}{row.ascii}
                            </div>
                        );
                    })}
                </pre>
            )}
        </div>
    );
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
            <FileDrop id={id} label={label} hint="Any file type · read on this device" onFiles={([first]) => first && onFile(first)} />
            {file && <p className="truncate text-xs text-muted-foreground">Selected: <span className="font-mono text-foreground">{file.name}</span></p>}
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
                    <h2 className="text-sm font-medium">First bytes</h2>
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
            {file && (
                <>
                    <p className="text-xs text-muted-foreground">{file.size.toLocaleString()} bytes · {HEX_PAGE_SIZE} bytes per page</p>
                    <HexView key={`${file.name}-${file.size}-${file.lastModified}`} file={file} />
                </>
            )}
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

export function FileCompare() {
    const id = useId();
    const latest = useLatest();
    const [first, setFirst] = useState<File | null>(null);
    const [second, setSecond] = useState<File | null>(null);
    const [result, setResult] = useState<Awaited<ReturnType<typeof compareFiles>> | null>(null);
    const [error, setError] = useState("");

    async function choose(nextFirst: File | null, nextSecond: File | null) {
        const current = latest();
        setFirst(nextFirst);
        setSecond(nextSecond);
        setResult(null);
        setError("");
        if (!nextFirst || !nextSecond) return;
        try {
            const outcome = await compareFiles(nextFirst, nextSecond);
            if (current()) setResult(outcome);
        } catch (cause) {
            if (current()) setError(errorText(cause, "The files could not be compared."));
        }
    }

    const diff = result?.firstDifference ?? null;
    const start = diff === null ? 0 : Math.max(0, diff - (diff % 16) - 64);
    return (
        <div className="flex flex-col gap-4">
            <div className="grid gap-4 md:grid-cols-2">
                {([["first", first, (f: File) => choose(f, second)], ["second", second, (f: File) => choose(first, f)]] as const).map(([name, file, onFile]) => (
                    <div key={name} className="flex min-w-0 flex-col gap-2">
                        <FileDrop id={`${id}-${name}`} label={`Drop the ${name} file`} hint="Compared byte by byte" onFiles={([f]) => f && onFile(f)} />
                        <p className="truncate text-xs text-muted-foreground">{file ? <><span className="font-mono text-foreground">{file.name}</span> · {formatBytes(file.size)}</> : "No file yet"}</p>
                    </div>
                ))}
            </div>
            <ErrorNote message={error} />
            {result && first && second && (
                <>
                    <p role="status" className="rounded-md border bg-card p-3 text-sm">
                        {result.equal
                            ? <><Badge variant="secondary">Identical</Badge> Both files contain the same {first.size.toLocaleString()} bytes.</>
                            : <><Badge variant="destructive">Different</Badge> First difference at byte {diff!.toLocaleString()} (0x{diff!.toString(16).toUpperCase()}){first.size !== second.size && ` · sizes ${first.size.toLocaleString()} vs ${second.size.toLocaleString()} bytes`}.</>}
                    </p>
                    {!result.equal && (
                        <div className="grid gap-4 xl:grid-cols-2">
                            {[first, second].map((file, index) => (
                                <div key={index} className="flex min-w-0 flex-col gap-2">
                                    <h2 className="truncate text-sm font-medium">{file.name}</h2>
                                    <HexView key={`${diff}-${file.name}-${file.size}-${file.lastModified}`} file={file} start={start} highlight={diff ?? undefined} />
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
