// Browser side of image-composition.test.mjs: builds real images, runs every
// composition mode through the engine and reads the exported files back.
import { decodeImage, readKind, releaseEncoders, zipFiles, type DecodedImage } from "../src/lib/image-engine";
import {
    applyEffect,
    drawSheetItem,
    encodeVerified,
    readPixels,
    renderCombine,
    sheetLayout,
    startSheetPage,
    splitImage,
    type Verified,
} from "../src/lib/image-composition";

declare global {
    interface Window {
        compositionTest: Promise<unknown>;
    }
}

/** A PNG with four colored quadrants and, optionally, a transparent band at the bottom. */
async function fixture(width: number, height: number, name: string, transparentBand = false): Promise<File> {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;
    const colors = ["#ff0000", "#00ff00", "#0000ff", "#ffff00"];
    colors.forEach((c, i) => {
        ctx.fillStyle = c;
        const [hw, hh] = [Math.floor(width / 2), Math.floor(height / 2)];
        ctx.fillRect((i % 2) * hw, Math.floor(i / 2) * hh, i % 2 ? width - hw : hw, Math.floor(i / 2) ? height - hh : hh);
    });
    for (let x = 0; x < width; x += 4) {
        ctx.fillStyle = x % 8 ? "#ffffff" : "#000000";
        ctx.fillRect(x, Math.floor(height / 4), 4, Math.floor(height / 4));
    }
    if (transparentBand) ctx.clearRect(0, height - 10, width, 10);
    const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), "image/png"));
    return new File([blob], name, { type: "image/png" });
}

const at = (img: ImageData, x: number, y: number) => Array.from(img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));
const b64 = async (blob: Blob) => {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
};
const summary = async (v: Verified) => ({ format: v.format, kind: await readKind(v.blob), width: v.width, height: v.height, size: v.blob.size });

async function run() {
    const out: Record<string, unknown> = {};
    const photo = await decodeImage(await fixture(301, 200, "photo.png"));
    const alpha = await decodeImage(await fixture(120, 80, "alpha.png", true));
    const opened: DecodedImage[] = [photo, alpha];
    try {
        // Split 301×200 into 3×4 → widths 75/76, heights 67/66.
        const tiles = await splitImage(photo, "photo.png", 3, 4, "png", 90, "#ffffff");
        out.split = tiles.map((t) => ({ name: t.name, width: t.width, height: t.height }));
        out.splitZip = await b64(await zipFiles(tiles.map((t) => ({ path: t.name, data: t.blob }))));
        const firstTile = await readPixels(tiles[0].blob);
        const lastTile = await readPixels(tiles[tiles.length - 1].blob);
        out.splitPixels = { first: at(firstTile, 0, 0), last: at(lastTile, lastTile.width - 1, lastTile.height - 1) };

        const combined = await renderCombine([photo, alpha], { direction: "horizontal", columns: 2, gap: 10, match: true, background: "#ffffff" }, "png", 90);
        out.combine = await summary(combined);
        const grid = await renderCombine([photo, alpha, photo], { direction: "grid", columns: 2, gap: 4, match: false, background: "#000000" }, "jpeg", 85);
        out.combineGrid = await summary(grid);
        // Oversized layouts scale down to the limits instead of failing.
        const big = { ...photo, width: 12000, height: 4000 } as DecodedImage;
        const huge = await renderCombine([big, big], { direction: "horizontal", columns: 2, gap: 0, match: false, background: "#ffffff" }, "png", 90);
        out.combineHuge = await summary(huge);

        const layout = sheetLayout(13, { paper: "a4", landscape: false, dpi: 150, columns: 4, captions: true });
        const page = startSheetPage(layout);
        for (let index = 0; index < Math.min(13, layout.perPage); index++) drawSheetItem(page.ctx, layout, index % 2 ? alpha : photo, `image-${index}.png`, index);
        const sheet = await encodeVerified(page.canvas, "png", 90);
        const sheetPixels = await readPixels(sheet.blob);
        out.sheet = { ...(await summary(sheet)), pages: layout.pages, perPage: layout.perPage, corner: at(sheetPixels, 2, 2) };

        const wm = await applyEffect(photo, { mode: "image-watermark", watermark: { text: "© Sample", position: "bottom-right", opacity: 60, size: 10, color: "#ffffff" } }, "webp", 85);
        out.watermark = await summary(wm);
        const tiled = await applyEffect(photo, { mode: "image-watermark", watermark: { text: "DRAFT", position: "tile", opacity: 30, size: 6, color: "#000000" } }, "png", 90);
        out.watermarkTile = await summary(tiled);
        try {
            await applyEffect(photo, { mode: "image-watermark", watermark: { text: "   ", position: "center", opacity: 50, size: 10, color: "#000000" } }, "png", 90);
        } catch (e) {
            out.watermarkEmpty = (e as Error).message;
        }

        const border = await applyEffect(alpha, { mode: "image-border", width: 12, color: "#123456" }, "png", 90);
        const borderPixels = await readPixels(border.blob);
        out.border = { ...(await summary(border)), edge: at(borderPixels, 0, 0), inner: at(borderPixels, 12, 12), transparentBand: at(borderPixels, 60, 12 + 75) };
        const borderJpeg = await applyEffect(alpha, { mode: "image-border", width: 5, color: "#ff00ff" }, "jpeg", 90);
        out.borderJpeg = await summary(borderJpeg);

        const rounded = await applyEffect(photo, { mode: "rounded-corners", radius: 20 }, "jpeg", 90);
        const roundedPixels = await readPixels(rounded.blob);
        out.rounded = { ...(await summary(rounded)), corner: at(roundedPixels, 0, 0), edgeMid: at(roundedPixels, 150, 0), center: at(roundedPixels, 150, 100) };

        const circle = await applyEffect(photo, { mode: "circle-crop" }, "png", 90);
        const circlePixels = await readPixels(circle.blob);
        out.circle = { ...(await summary(circle)), corner: at(circlePixels, 0, 0), center: at(circlePixels, 100, 100), rim: at(circlePixels, 100, 1) };

        const moved = await applyEffect(photo, { mode: "circle-crop", circle: { cx: 260, cy: 160, size: 60 } }, "png", 90);
        const movedPixels = await readPixels(moved.blob);
        out.circleMoved = { width: moved.width, corner: at(movedPixels, 0, 0), center: at(movedPixels, 30, 30) };

        const redact = await applyEffect(alpha, { mode: "image-redact", regions: [{ x: 10, y: 60, width: 30, height: 20 }, { x: 100, y: 0, width: 999, height: 5 }], color: "#000000" }, "png", 90);
        const redactPixels = await readPixels(redact.blob);
        out.redact = { ...(await summary(redact)), inTransparent: at(redactPixels, 20, 75), clamped: at(redactPixels, 119, 4), outside: at(redactPixels, 50, 75) };

        const pixelate = await applyEffect(photo, { mode: "image-pixelate", regions: [{ x: 0, y: 40, width: 160, height: 30 }], block: 16 }, "png", 90);
        const before = await readPixels(await fixture(301, 200, "photo.png"));
        const after = await readPixels(pixelate.blob);
        let changed = 0;
        for (let i = 0; i < after.data.length; i++) if (after.data[i] !== before.data[i]) changed++;
        out.pixelate = { ...(await summary(pixelate)), changed, block: [at(after, 0, 50), at(after, 15, 50)], outside: [at(after, 200, 150), at(before, 200, 150)] };
    } finally {
        opened.forEach((i) => i.close());
        releaseEncoders();
    }
    return out;
}

window.compositionTest = run().catch((e) => ({ error: String(e?.stack ?? e) }));
