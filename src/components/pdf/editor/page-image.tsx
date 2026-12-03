"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { viewSize, type Rotation } from "@/lib/pdf/editor-pages";
import { pageImage, type PdfSource } from "./sources";

/** Size of a source page in points as shown with the extra rotation. */
export function shownSize(source: PdfSource, index: number, rotation: Rotation) {
    const page = source.pages[index];
    return viewSize(page.box, page.rotate + rotation);
}

/**
 * A rendered page shown with an extra clockwise rotation. The render is made
 * once at the page's own rotation and turned with CSS, so rotating is instant.
 * Children are laid over the page in the rotated view.
 */
export function PageImage({ source, index, rotation, width, renderSize, lazy = true, children }: {
    source: PdfSource;
    index: number;
    rotation: Rotation;
    /** Displayed width in CSS pixels. */
    width: number;
    /** Longest side of the render in CSS pixels. */
    renderSize: number;
    lazy?: boolean;
    children?: ReactNode;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(!lazy);
    const [loaded, setLoaded] = useState<{ key: string; url: string } | null>(null);
    const [failed, setFailed] = useState(false);
    const key = `${source.key}:${index}:${renderSize}`;
    const url = loaded?.key === key ? loaded.url : null;

    useEffect(() => {
        if (visible || !ref.current) return;
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting)) setVisible(true);
        }, { rootMargin: "400px" });
        observer.observe(ref.current);
        return () => observer.disconnect();
    }, [visible]);

    useEffect(() => {
        if (!visible) return;
        let live = true;
        pageImage(source, index, renderSize).then(
            (u) => live && setLoaded({ key, url: u }),
            () => live && setFailed(true),
        );
        return () => {
            live = false;
        };
    }, [visible, source, index, renderSize, key]);

    const own = source.pages[index];
    const base = viewSize(own.box, own.rotate);
    const shown = viewSize(own.box, own.rotate + rotation);
    const k = width / shown.width;
    const height = shown.height * k;

    return (
        <div ref={ref} className="relative overflow-hidden bg-white shadow-sm ring-1 ring-border" style={{ width, height }}>
            {url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    src={url}
                    alt=""
                    draggable={false}
                    className="pointer-events-none absolute top-1/2 left-1/2 max-w-none select-none"
                    style={{
                        width: base.width * k,
                        height: base.height * k,
                        transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
                    }}
                />
            ) : (
                <div className="absolute inset-0 grid place-items-center text-xs text-neutral-400">
                    {failed ? "Preview unavailable" : <Loader2 className="size-4 animate-spin" />}
                </div>
            )}
            {children}
        </div>
    );
}
