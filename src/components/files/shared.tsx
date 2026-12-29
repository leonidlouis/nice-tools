"use client";

import { AlertCircle, FileIcon } from "lucide-react";
import { DropZone } from "@/components/drop-zone";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/lib/image-engine";

export { formatBytes };

/** Any-file picker: the engines report unsupported content themselves. Given a `file`, it shrinks to a row that names it. */
export function FileDrop({ id, file, onFiles, multiple = false, accept, label, hint }: {
    id: string;
    file?: File | null;
    onFiles: (files: File[]) => void;
    multiple?: boolean;
    accept?: string;
    label: string;
    hint: string;
}) {
    if (file) {
        return (
            <div
                role="group"
                aria-label={`Selected file: ${file.name}`}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                    event.preventDefault();
                    if (event.dataTransfer.files.length) onFiles(Array.from(event.dataTransfer.files));
                }}
                className="flex min-w-0 items-center gap-3 rounded-lg border-[1.5px] border-frame bg-card py-2 pr-2 pl-3 shadow-plate-sm"
            >
                <FileIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate font-mono text-xs" title={file.name}>{file.name}</span>
                <span className="shrink-0 font-mono text-xs text-muted-foreground">{formatBytes(file.size)}</span>
                <Button asChild variant="outline" size="sm" className="cursor-pointer has-focus-visible:ring-2 has-focus-visible:ring-ring">
                    <label>
                        Change
                        {/* Takes over the focus that the drop zone's input held. */}
                        <input
                            id={id}
                            type="file"
                            autoFocus
                            accept={accept}
                            aria-label={`Change ${file.name}`}
                            className="sr-only"
                            onChange={(event) => {
                                const files = Array.from(event.target.files ?? []);
                                event.target.value = "";
                                if (files.length) onFiles(files);
                            }}
                        />
                    </label>
                </Button>
            </div>
        );
    }
    return (
        <DropZone
            inputId={id}
            onFilesAdded={onFiles}
            multiple={multiple}
            accept={accept ?? ""}
            validator={() => true}
            instructionText={label}
            descriptionText={hint}
            className="min-h-[140px] sm:min-h-[170px]"
        />
    );
}

export function ErrorNote({ message }: { message: string }) {
    if (!message) return null;
    return (
        <Alert variant="destructive">
            <AlertCircle />
            <AlertDescription>{message}</AlertDescription>
        </Alert>
    );
}

export function Stats({ items }: { items: [label: string, value: React.ReactNode][] }) {
    return (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-md border bg-card p-3 sm:grid-cols-3">
            {items.map(([label, value]) => (
                <div key={label} className="flex min-w-0 flex-col">
                    <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</dt>
                    <dd className="break-all font-mono text-xs">{value}</dd>
                </div>
            ))}
        </dl>
    );
}

export function errorText(error: unknown, fallback: string) {
    return error instanceof Error ? error.message : fallback;
}

export function formatDate(time: number) {
    return Number.isFinite(time) && time > 0 ? new Date(time).toLocaleString() : "Unknown";
}

/** Bordered, horizontally scrollable table wrapper used by every list view. */
export function TableFrame({ children, caption }: { children: React.ReactNode; caption?: string }) {
    return (
        <div className="max-h-[32rem] overflow-auto rounded-md border bg-card">
            <table className="w-full border-collapse text-left text-xs">
                {caption && <caption className="sr-only">{caption}</caption>}
                {children}
            </table>
        </div>
    );
}

export const th = "sticky top-0 z-10 border-b bg-muted px-2 py-1.5 font-medium";
export const td = "border-b px-2 py-1.5 align-top";
