// Browser half of photo-icon-browser.test.mjs: renders real canvases and reads the pixels back.
import JSZip from "jszip";
import { decodeImage, encodeCanvas, rasterize, verifyImage } from "../src/lib/image-engine";
import { applyAdjustments, NEUTRAL } from "../src/lib/photo-effects";
import { buildAppIconZip, buildFaviconZip, buildIco, imageArt, renderIcon, textArt, type IconStyle } from "../src/lib/icon-exports";

async function toBase64(blob: Blob) {
    const view = new Uint8Array(await blob.arrayBuffer());
    let s = "";
    for (let i = 0; i < view.length; i += 0x8000) s += String.fromCharCode(...view.subarray(i, i + 0x8000));
    return btoa(s);
}

async function pixels(blob: Blob) {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

const px = (img: ImageData, x: number, y: number) => Array.from(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));

/** A 120×80 PNG: red left half, blue right half, with a transparent top-left square. */
async function sourceFile() {
    const c = document.createElement("canvas");
    c.width = 120;
    c.height = 80;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#ff0000";
    ctx.fillRect(0, 0, 60, 80);
    ctx.fillStyle = "#0000ff";
    ctx.fillRect(60, 0, 60, 80);
    ctx.clearRect(0, 0, 10, 10);
    return new File([await encodeCanvas(c, "png", 100)], "logo.png", { type: "image/png" });
}

async function photo() {
    const image = await decodeImage(await sourceFile());
    const canvas = rasterize(image);
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const out = applyAdjustments(ctx.getImageData(0, 0, canvas.width, canvas.height), { ...NEUTRAL, grayscale: 100, vignette: 60 }, { seed: 1 });
    ctx.putImageData(new ImageData(new Uint8ClampedArray(out.data), out.width, out.height), 0, 0);
    const blob = await encodeCanvas(canvas, "png", 100);
    const size = await verifyImage(blob, "png");
    const back = await pixels(blob);
    image.close();
    return { ...size, centerLeft: px(back, 40, 40), centerRight: px(back, 80, 40), corner: px(back, 2, 2), farCorner: px(back, 119, 79) };
}

async function decodeZip(zip: Blob) {
    const archive = await JSZip.loadAsync(zip);
    const files: Record<string, { width: number; height: number; corner: number[]; center: number[]; opaque: boolean }> = {};
    for (const [path, entry] of Object.entries(archive.files)) {
        if (!path.endsWith(".png")) continue;
        const img = await pixels(await entry.async("blob"));
        let opaque = true;
        for (let i = 3; i < img.data.length; i += 4) if (img.data[i] !== 255) opaque = false;
        files[path] = { width: img.width, height: img.height, corner: px(img, 0, 0), center: px(img, img.width >> 1, img.height >> 1), opaque };
    }
    return files;
}

/** Ink coverage and bounding box of non-background pixels in a rendered text icon. */
function ink(canvas: HTMLCanvasElement) {
    const { data, width, height } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0, minX = width, minY = height, maxX = -1, maxY = -1;
    const mask: number[] = [];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const a = data[(y * width + x) * 4 + 3];
        mask.push(a > 128 ? 1 : 0);
        if (a > 128) {
            count++;
            minX = Math.min(minX, x); maxX = Math.max(maxX, x);
            minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        }
    }
    return { share: count / (width * height), box: [minX, minY, maxX, maxY], mask: mask.join("") };
}

async function icons() {
    const image = await decodeImage(await sourceFile());
    const art = imageArt(image);
    const style: IconStyle = { padding: 0.1, background: null, radius: 0 };

    const favicon = await buildFaviconZip(art, style, { name: "Logo", themeColor: "#112233" });
    const faviconPixels = await decodeZip(favicon.zip);

    const ico = await buildIco(art, [16, 32, 48, 256], style);

    const app = await buildAppIconZip(art, { padding: 0.1, background: null, radius: 0.18 }, ["ios", "android"]);
    const appPixels = await decodeZip(app.zip);

    const textStyle: IconStyle = { padding: 0.15, background: null, radius: 0 };
    const text = (t: string) => ink(renderIcon(textArt({ text: t, color: "#000000", font: "sans", bold: true }), 64, textStyle));
    const textFavicon = await buildFaviconZip(textArt({ text: "AB", color: "#ffffff", font: "sans", bold: true }), { padding: 0.15, background: "#4f46e5", radius: 0.2 }, { name: "AB", themeColor: "#4f46e5" });
    const textPixels = await decodeZip(textFavicon.zip);
    image.close();

    return {
        favicon: { zip: await toBase64(favicon.zip), pixels: faviconPixels, listing: favicon.listing },
        ico: await toBase64(ico),
        app: { zip: await toBase64(app.zip), pixels: appPixels },
        text: { AB: text("AB"), XY: text("XY"), I: text("I"), empty: text("  "), pixels: textPixels },
    };
}

declare global {
    interface Window { photoIconTest: Promise<unknown> }
}

window.photoIconTest = (async () => {
    try {
        return { photo: await photo(), icons: await icons() };
    } catch (e) {
        return { error: e instanceof Error ? `${e.message}\n${e.stack}` : String(e) };
    }
})();
