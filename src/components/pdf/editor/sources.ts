"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";
import { openPdf, renderPdfPage } from "@/lib/pdf/reader";
import { inkRatio, normalizeRotation, type PageBox, type Rotation } from "@/lib/pdf/editor-pages";

export type SourcePage = { box: PageBox; rotate: Rotation };

/** A PDF opened in the editor: bytes for pdf-lib, a PDF.js proxy for rendering. */
export type PdfSource = {
    key: string;
    name: string;
    bytes: Uint8Array;
    doc: PDFDocumentProxy;
    pages: SourcePage[];
};

export const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

let sourceCounter = 0;

export async function loadSource(file: File, password?: string): Promise<PdfSource> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const doc = await openPdf(bytes, password);
    try {
        const pages: SourcePage[] = [];
        for (let i = 1; i <= doc.numPages; i++) {
            const page = await doc.getPage(i);
            const [x1, y1, x2, y2] = page.view;
            pages.push({
                box: { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) },
                rotate: normalizeRotation(page.rotate),
            });
        }
        sourceCounter += 1;
        return { key: `s${sourceCounter}`, name: file.name, bytes, doc, pages };
    } catch (e) {
        await doc.loadingTask.destroy();
        throw e;
    }
}

export function closeSource(source: PdfSource) {
    void source.doc.loadingTask.destroy();
}

/** Readable message for PDF.js and pdf-lib failures. */
export function pdfError(e: unknown) {
    const name = e && typeof e === "object" && "name" in e ? String(e.name) : "";
    if (name === "PasswordException") return "This PDF needs a password. Unlock it with PDF unlock first.";
    if (name === "InvalidPDFException") return "This file is not a valid PDF.";
    return e instanceof Error ? e.message : "Something went wrong while reading the PDF.";
}

// Rendering is serialized so a long document does not start hundreds of renders at once.
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(job: () => Promise<T>): Promise<T> {
    const next = queue.then(job, job);
    queue = next.catch(() => undefined);
    return next;
}

/** iOS Safari does not draw canvases above this many pixels. */
const MAX_RENDER_PIXELS = 4096 * 4096;

const thumbs = new WeakMap<PDFDocumentProxy, Map<string, Promise<string>>>();

/** PNG data URL of a page at its own rotation, fitted to `size` CSS pixels. */
export function pageImage(source: PdfSource, index: number, size: number): Promise<string> {
    let cache = thumbs.get(source.doc);
    if (!cache) thumbs.set(source.doc, (cache = new Map()));
    const key = `${index}:${size}`;
    let hit = cache.get(key);
    if (!hit) {
        hit = enqueue(async () => {
            const page = await source.doc.getPage(index + 1);
            const base = page.getViewport({ scale: 1 });
            const dpr = typeof window === "undefined" ? 1 : Math.min(window.devicePixelRatio || 1, 2);
            const scale = Math.min(
                (size * dpr) / Math.max(base.width, base.height),
                8192 / Math.max(base.width, base.height) - 0.001,
                Math.sqrt(MAX_RENDER_PIXELS / (base.width * base.height)),
            );
            const canvas = await renderPdfPage(page, scale);
            const url = canvas.toDataURL("image/png");
            canvas.width = canvas.height = 0;
            return url;
        });
        hit.catch(() => cache.delete(key));
        cache.set(key, hit);
    }
    return hit;
}

/** Share of inked pixels on a small render of the page; used to find blank pages. */
export function pageInk(source: PdfSource, index: number): Promise<number> {
    return enqueue(async () => {
        const page = await source.doc.getPage(index + 1);
        const base = page.getViewport({ scale: 1 });
        const canvas = await renderPdfPage(page, 200 / Math.max(base.width, base.height));
        const data = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
        canvas.width = canvas.height = 0;
        return inkRatio(data);
    });
}
