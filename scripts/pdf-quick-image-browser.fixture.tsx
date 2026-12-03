// Browser half of pdf-quick-image-browser.test.mjs. Mounts the real PdfLayoutWorkspace and
// QuickImageWorkspace, drives them through their file inputs and buttons, and hands every
// download back to Node so it can be reopened independently.
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import type { ReactElement } from "react";
import { degrees, PDFDocument, StandardFonts } from "pdf-lib";
import { PdfLayoutWorkspace } from "../src/components/pdf/pdf-layout-workspace";
import { QuickImageWorkspace } from "../src/components/image/quick-image-workspace";

declare global {
    interface Window {
        wave5Test: Promise<unknown>;
    }
}

// ------------------------------------------------------------------ harness

const downloads: { name: string; blob: Promise<Blob> }[] = [];
const click = HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (this.download) {
        downloads.push({ name: this.download, blob: fetch(this.href).then((r) => r.blob()) });
        return;
    }
    click.call(this);
};

async function waitFor<T>(what: string, probe: () => T | null | undefined | false, timeout = 20_000): Promise<T> {
    const start = performance.now();
    for (;;) {
        const value = probe();
        if (value) return value;
        if (performance.now() - start > timeout) throw new Error(`Timed out waiting for ${what}. Page text: ${document.body.innerText.slice(0, 600)}`);
        await new Promise((r) => setTimeout(r, 25));
    }
}

function mount(element: ReactElement) {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    flushSync(() => root.render(element));
    return {
        host,
        close() {
            root.unmount();
            host.remove();
        },
    };
}

function chooseFiles(host: HTMLElement, files: File[]) {
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    const transfer = new DataTransfer();
    for (const file of files) transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
}

function type(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
    const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
}

const byLabel = (host: HTMLElement, text: string) => {
    const label = [...host.querySelectorAll("label")].find((l) => l.textContent?.trim() === text);
    return label?.htmlFor ? (host.querySelector(`[id="${label.htmlFor}"]`) as HTMLInputElement | null) : null;
};
const button = (host: HTMLElement, text: string) =>
    [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text && !b.disabled) ?? null;

async function nextDownload(what: string) {
    const count = downloads.length;
    return {
        after: async () => {
            const entry = await waitFor(`${what} download`, () => downloads[count]);
            return { name: entry.name, blob: await entry.blob };
        },
    };
}

async function clickAndDownload(host: HTMLElement, label: string, what: string) {
    const pending = await nextDownload(what);
    (await waitFor(`${label} button`, () => button(host, label))).click();
    return pending.after();
}

async function b64(blob: Blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
}

async function pixels(blob: Blob) {
    const bitmap = await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
}
const px = (img: ImageData, x: number, y: number) => Array.from(img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));

async function png(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void, name: string) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    draw(canvas.getContext("2d")!);
    const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), "image/png"));
    return new File([blob], name, { type: "image/png" });
}

// ------------------------------------------------------------------ fixtures

async function samplePdf() {
    const doc = await PDFDocument.create();
    doc.setTitle("Browser layout fixture");
    doc.setAuthor("Wave 5 test");
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const a4 = doc.addPage([595.28, 841.89]);
    a4.drawText("Alpha page one", { x: 72, y: 760, size: 18, font });
    a4.drawRectangle({ x: 72, y: 500, width: 300, height: 200, borderWidth: 4 });
    const letter = doc.addPage([612, 792]);
    letter.drawText("Bravo rotated", { x: 60, y: 600, size: 14, font, rotate: degrees(-90) });
    letter.setRotation(degrees(90));
    await doc.attach(new TextEncoder().encode("attached notes"), "notes.txt", { mimeType: "text/plain", description: "Notes" });
    return new File([(await doc.save()).slice()], "sample.pdf", { type: "application/pdf" });
}

// ------------------------------------------------------------------ PDF workspaces

async function pdfInspector(file: File) {
    const view = mount(<PdfLayoutWorkspace slug="pdf-inspector" />);
    try {
        chooseFiles(view.host, [file]);
        await waitFor("inspector report", () => view.host.querySelector('[aria-label="Fonts"]'));
        const tables = Object.fromEntries(
            [...view.host.querySelectorAll("table")].map((t) => [t.getAttribute("aria-label"), [...t.querySelectorAll("tbody tr")].map((r) => [...r.children].map((c) => c.textContent))]),
        );
        const report = await clickAndDownload(view.host, "Download report", "inspector JSON");
        return { tables, summary: view.host.querySelector('[aria-label="Summary"]')?.textContent, report: JSON.parse(await report.blob.text()), name: report.name };
    } finally {
        view.close();
    }
}

async function pdfSmallModes(file: File) {
    const out: Record<string, unknown> = {};
    for (const slug of ["pdf-size-analyzer", "pdf-page-counter", "pdf-page-dimensions", "pdf-version"]) {
        const view = mount(<PdfLayoutWorkspace slug={slug} />);
        try {
            chooseFiles(view.host, [file]);
            const marker = { "pdf-size-analyzer": "Largest streams", "pdf-page-counter": "Page count", "pdf-page-dimensions": "Page dimensions", "pdf-version": "Version details" }[slug]!;
            await waitFor(`${slug} result`, () => view.host.querySelector(`[aria-label="${marker}"]`));
            out[slug] = view.host.querySelector(`[aria-label="${marker}"]`)!.textContent;
            if (slug === "pdf-page-dimensions") {
                const csv = await clickAndDownload(view.host, "Download CSV", "dimensions CSV");
                out.csv = await csv.blob.text();
            }
        } finally {
            view.close();
        }
    }
    return out;
}

async function pdfLayout(file: File, slug: string, edit: (host: HTMLElement) => void, action: string) {
    const view = mount(<PdfLayoutWorkspace slug={slug} />);
    try {
        chooseFiles(view.host, [file]);
        await waitFor(`${slug} preview`, () => view.host.querySelector('[data-testid="pdf-preview"] img'));
        edit(view.host);
        const geometry = await waitFor(`${slug} geometry`, () => view.host.querySelector('[aria-label="Page geometry"]')?.textContent);
        (await waitFor(`${slug} run`, () => button(view.host, action))).click();
        const download = await clickAndDownload(view.host, "Download PDF", `${slug} PDF`);
        const summary = view.host.querySelector('[aria-live="polite"]')?.textContent;
        return { name: download.name, pdf: await b64(download.blob), geometry, summary };
    } finally {
        view.close();
    }
}

// ------------------------------------------------------------------ quick image workspaces

async function removeBackground() {
    // White 60×40 with a black 20×10 block and one light-grey anti-aliased edge pixel.
    const file = await png(60, 40, (ctx) => {
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, 60, 40);
        ctx.fillStyle = "#000";
        ctx.fillRect(20, 15, 20, 10);
        ctx.fillStyle = "#e0e0e0";
        ctx.fillRect(40, 15, 1, 1);
    }, "signature.png");
    const view = mount(<QuickImageWorkspace slug="remove-white-background" />);
    try {
        chooseFiles(view.host, [file]);
        await waitFor("image loaded", () => view.host.textContent?.includes("60 × 40 px"));
        const out = await (async () => {
            (await waitFor("run", () => button(view.host, "Remove background"))).click();
            return clickAndDownload(view.host, "Download", "transparent PNG");
        })();
        const img = await pixels(out.blob);
        return { name: out.name, size: [img.width, img.height], corner: px(img, 0, 0), ink: px(img, 25, 20), edge: px(img, 40, 15), note: view.host.querySelector('[aria-live="polite"]')?.textContent };
    } finally {
        view.close();
    }
}

async function addText() {
    const file = await png(400, 200, (ctx) => {
        ctx.fillStyle = "#1d4ed8";
        ctx.fillRect(0, 0, 400, 200);
    }, "banner.png");
    const view = mount(<QuickImageWorkspace slug="add-text-to-image" />);
    try {
        chooseFiles(view.host, [file]);
        await waitFor("text preview", () => view.host.querySelector('canvas[aria-label="Text preview"]'));
        type(byLabel(view.host, "Text") as unknown as HTMLTextAreaElement, "Launch day");
        (await waitFor("run", () => button(view.host, "Add text"))).click();
        const out = await clickAndDownload(view.host, "Download", "captioned PNG");
        const img = await pixels(out.blob);
        // Default anchor is bottom centre: count white text pixels in the bottom and top halves.
        let bottom = 0;
        let top = 0;
        for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
            const [r, g, b] = px(img, x, y);
            if (r > 240 && g > 240 && b > 240) {
                if (y >= img.height / 2) bottom++;
                else top++;
            }
        }
        return { name: out.name, size: [img.width, img.height], bottom, top, corner: px(img, 0, 0) };
    } finally {
        view.close();
    }
}

async function spriteSheet() {
    const colors = ["#ff0000", "#00ff00", "#0000ff"];
    const files = await Promise.all(colors.map((color, i) => png(16 + i * 8, 16, (ctx) => {
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 16 + i * 8, 16);
    }, `frame-${i + 1}.png`)));
    const view = mount(<QuickImageWorkspace slug="sprite-sheet-generator" />);
    try {
        chooseFiles(view.host, files);
        await waitFor("frame list", () => view.host.querySelectorAll('[aria-label="Frame order"] li').length === 3);
        // Reorder: move frame-1 down, giving frame-2, frame-1, frame-3.
        (await waitFor("move button", () => view.host.querySelector<HTMLButtonElement>('button[aria-label="Move frame-1.png down"]'))).click();
        await waitFor("reordered", () => view.host.querySelector('[aria-label="Frame order"] li')?.textContent?.includes("frame-2.png"));
        const columns = byLabel(view.host, "Columns (0 = auto)")!;
        type(columns, "3");
        (await waitFor("run", () => button(view.host, "Build sprite sheet"))).click();
        const sheet = await clickAndDownload(view.host, "Download", "sprite sheet");
        const atlas = await clickAndDownload(view.host, "Atlas JSON", "atlas");
        const json = JSON.parse(await atlas.blob.text());
        const img = await pixels(sheet.blob);
        const centres = json.frames.map((f: { frame: { x: number; y: number; w: number; h: number } }) => px(img, f.frame.x + (f.frame.w >> 1), f.frame.y + (f.frame.h >> 1)));
        return { names: [sheet.name, atlas.name], size: [img.width, img.height], atlas: json, centres, gap: px(img, 0, 0) };
    } finally {
        view.close();
    }
}

async function placeholder() {
    const view = mount(<QuickImageWorkspace slug="placeholder-image" />);
    try {
        type(byLabel(view.host, "Width (px)")!, "320");
        type(byLabel(view.host, "Height (px)")!, "180");
        await waitFor("preview", () => view.host.querySelector('img[alt="Placeholder preview"]'));
        (await waitFor("run", () => button(view.host, "Export placeholder"))).click();
        const out = await clickAndDownload(view.host, "Download", "placeholder");
        const img = await pixels(out.blob);
        let ink = 0;
        for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (px(img, x, y)[0] < 120) ink++;
        return { name: out.name, size: [img.width, img.height], corner: px(img, 0, 0), ink };
    } finally {
        view.close();
    }
}

async function base64() {
    const file = await png(3, 2, (ctx) => {
        ctx.fillStyle = "#ff8800";
        ctx.fillRect(0, 0, 3, 2);
    }, "dot.png");
    const view = mount(<QuickImageWorkspace slug="image-to-base64" />);
    try {
        chooseFiles(view.host, [file]);
        const field = await waitFor("data URL", () => byLabel(view.host, "Data URL") as unknown as HTMLTextAreaElement | null);
        const dataUrl = field.value;
        const decoded = await pixels(await (await fetch(dataUrl)).blob());
        const text = await clickAndDownload(view.host, "Download as text", "data URL text");
        return {
            dataUrl,
            original: await b64(file),
            html: (byLabel(view.host, "HTML") as unknown as HTMLTextAreaElement).value,
            size: [decoded.width, decoded.height],
            pixel: px(decoded, 1, 1),
            textMatches: (await text.blob.text()) === dataUrl,
            details: view.host.querySelector('[aria-label="Encoding details"]')?.textContent,
        };
    } finally {
        view.close();
    }
}

async function run() {
    const file = await samplePdf();
    const out: Record<string, unknown> = { source: await b64(file) };
    out.inspector = await pdfInspector(file);
    out.small = await pdfSmallModes(file);
    out.crop = await pdfLayout(file, "pdf-crop", (host) => {
        type(byLabel(host, "Cut top (mm)")!, "20");
        type(byLabel(host, "Cut right (mm)")!, "0");
        type(byLabel(host, "Cut bottom (mm)")!, "0");
        type(byLabel(host, "Cut left (mm)")!, "5");
    }, "Crop pages");
    out.resize = await pdfLayout(file, "pdf-resize", () => {}, "Resize pages");
    out.margins = await pdfLayout(file, "pdf-margins", (host) => type(byLabel(host, "Pages to change")!, "2"), "Add margins");
    out.background = await removeBackground();
    out.text = await addText();
    out.sprite = await spriteSheet();
    out.placeholder = await placeholder();
    out.base64 = await base64();
    return out;
}

window.wave5Test = run().catch((error: unknown) => ({ error: error instanceof Error ? `${error.message}\n${error.stack}` : String(error) }));
