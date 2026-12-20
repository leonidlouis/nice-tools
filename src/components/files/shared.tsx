"use client";

import { AlertCircle } from "lucide-react";
import { DropZone } from "@/components/drop-zone";
import { Alert, AlertDescription } from "@/components/ui/alert";

export { formatBytes } from "@/lib/image-engine";

/** Any-file picker: the engines report unsupported content themselves. */
export function FileDrop({ id, onFiles, multiple = false, accept, label, hint }: {
    id: string;
    onFiles: (files: File[]) => void;
    multiple?: boolean;
    accept?: string;
    label: string;
    hint: string;
}) {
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
