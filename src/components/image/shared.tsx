"use client";

import { useEffect, useState } from "react";
import { DropZone } from "@/components/drop-zone";

/** Object URL for a blob, revoked when the blob changes or the component unmounts. */
export function useObjectUrl(blob: Blob | null | undefined) {
    const [state, setState] = useState<{ blob: Blob; url: string } | null>(null);
    useEffect(() => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        // Object URLs are an external resource: create in the effect, revoke in its cleanup.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setState({ blob, url });
        return () => URL.revokeObjectURL(url);
    }, [blob]);
    return state && state.blob === blob ? state.url : null;
}

export const IMAGE_ACCEPT = "image/*,.svg,.heic,.heif,.avif,.bmp";

/** Image file picker. Accepts any file so unreadable inputs get a clear per-file error. */
export function ImageDrop({
    id,
    onFiles,
    multiple = true,
    accept = IMAGE_ACCEPT,
    label = multiple ? "Drop images" : "Drop an image",
    hint = "JPEG, PNG, WebP, GIF, BMP, AVIF, HEIC and SVG · processed on this device",
    compact = false,
}: {
    id: string;
    onFiles: (files: File[]) => void;
    multiple?: boolean;
    accept?: string;
    label?: string;
    hint?: string;
    compact?: boolean;
}) {
    return (
        <DropZone
            inputId={id}
            onFilesAdded={onFiles}
            multiple={multiple}
            accept={accept}
            validator={() => true}
            instructionText={label}
            descriptionText={hint}
            className={compact ? "min-h-[100px]" : "min-h-[180px] sm:min-h-[260px]"}
        />
    );
}

export const checkerboard =
    "bg-[length:16px_16px] bg-[linear-gradient(45deg,var(--muted)_25%,transparent_25%),linear-gradient(-45deg,var(--muted)_25%,transparent_25%),linear-gradient(45deg,transparent_75%,var(--muted)_75%),linear-gradient(-45deg,transparent_75%,var(--muted)_75%)] bg-[position:0_0,0_8px,8px_-8px,-8px_0]";

/** Transparency checkerboard for dark stages. */
export const checkerboardDark =
    "bg-[#242830] bg-[length:16px_16px] bg-[linear-gradient(45deg,#1b1e25_25%,transparent_25%),linear-gradient(-45deg,#1b1e25_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#1b1e25_75%),linear-gradient(-45deg,transparent_75%,#1b1e25_75%)] bg-[position:0_0,0_8px,8px_-8px,-8px_0]";

export function Stat({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <div className="flex flex-col">
            <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</dt>
            <dd className="font-mono text-xs">{value}</dd>
        </div>
    );
}
