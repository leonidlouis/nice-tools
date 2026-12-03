// Browser side of screenshot-kit.test.mjs: builds real screenshots, runs the kit,
// every frame mode and both stitch directions, and reads the exported files back.
import { decodeImage, releaseEncoders, zipFiles, type DecodedImage } from "../src/lib/image-engine";
import { readPixels } from "../src/lib/image-composition";
import {
    canvasMeasure,
    DEFAULT_STYLE,
    exportKit,
    exportStitch,
    FRAME_KINDS,
    parseSettings,
    planLayout,
    serializeSettings,
    TARGET_PRESETS,
    defaultSettings,
    type KitSource,
    type KitStyle,
} from "../src/lib/screenshot-kit";

declare global {
    interface Window {
        screenshotTest: Promise<unknown>;
    }
}

/** A flat screenshot: one color with a darker header band. */
async function fixture(width: number, height: number, fill: string, name: string): Promise<File> {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#111111";
    ctx.fillRect(0, 0, width, Math.round(height / 10));
    const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), "image/png"));
    return new File([blob], name, { type: "image/png" });
}

const b64 = async (blob: Blob) => {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
};
const at = (img: ImageData, x: number, y: number) => Array.from(img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));
const source = (name: string, caption: string, image: DecodedImage): KitSource => ({ name, caption, image: image.source, width: image.width, height: image.height });

const LONG_CAPTION =
    "Plan the week in one place, share boards with your team and keep every release note next to the screenshot that shows it, without leaving the app";

async function run() {
    const out: Record<string, unknown> = {};
    const phone = await decodeImage(await fixture(390, 844, "#22c55e", "Home Screen.png"));
    const desktop = await decodeImage(await fixture(1280, 800, "#3b82f6", "dashboard.png"));
    const replacement = await decodeImage(await fixture(400, 860, "#f97316", "home-v2.png"));
    const opened = [phone, desktop, replacement];
    try {
        // Release kit: two sources × three targets, solid background so padding is checkable.
        const settings = defaultSettings("screenshot-studio");
        const style: KitStyle = { ...settings.style, frame: "phone", background: "#ffffff", backgroundEnd: "#ffffff", captionColor: "#000000", shadow: false };
        const targets = TARGET_PRESETS.filter((t) => ["phone-listing", "site-hero", "social-square"].includes(t.id));
        const kit = { style, targets, format: "png" as const, quality: 90 };
        const first = await exportKit([source("home", LONG_CAPTION, phone), source("dashboard", "Everything at a glance", desktop)], kit);
        out.kit = first.map((o) => ({ name: o.name, width: o.width, height: o.height, source: o.source, target: o.target?.id }));
        out.kitZip = await b64(await zipFiles(first.map((o) => ({ path: o.name, data: o.blob }))));

        // The long caption wraps inside the padding: measured lines fit and the edge columns stay background.
        const measure = canvasMeasure();
        const plan = planLayout(phone, style, LONG_CAPTION, targets[2], measure);
        const pixels = await readPixels(first[2].blob);
        let edgeInk = 0;
        const top = Math.floor(plan.caption.y);
        const bottom = Math.ceil(plan.caption.y + plan.caption.height);
        for (let y = top; y < bottom; y++) {
            for (const x of [...Array(plan.padding).keys(), ...Array.from({ length: plan.padding }, (_, i) => plan.width - 1 - i)]) {
                const [r, g, b] = at(pixels, x, y);
                if (r < 250 || g < 250 || b < 250) edgeInk++;
            }
        }
        let captionInk = 0;
        for (let y = top; y < bottom; y++) for (let x = plan.padding; x < plan.width - plan.padding; x += 3) if (at(pixels, x, y)[0] < 128) captionInk++;
        out.wrap = {
            lines: plan.caption.lines.length,
            widest: Math.max(...plan.caption.lines.map((l) => measure(l, plan.caption.fontSize))),
            maxWidth: plan.caption.maxWidth,
            captionTop: plan.caption.y,
            captionBottom: plan.caption.y + plan.caption.height,
            frameTop: plan.frame.y,
            frameBottom: plan.frame.y + plan.frame.height,
            height: plan.height,
            padding: plan.padding,
            edgeInk,
            captionInk,
        };

        // Save settings with slots, reload, replace slot 1's file, swap order, export again.
        const saved = serializeSettings({
            ...settings,
            style,
            targets,
            slots: [
                { id: "a", name: "home", caption: LONG_CAPTION },
                { id: "b", name: "dashboard", caption: "Everything at a glance" },
            ],
        });
        const reloaded = parseSettings(saved, "screenshot-studio");
        const files: Record<string, DecodedImage> = { a: replacement, b: desktop };
        const order = [...reloaded.slots].reverse();
        const second = await exportKit(
            order.map((slot) => source(slot.name, slot.caption, files[slot.id])),
            { ...reloaded, quality: 90 },
        );
        out.reload = {
            stored: saved.length,
            storedHasPixels: /data:|base64/.test(saved),
            style: reloaded.style,
            names: second.map((o) => o.name),
            sizes: second.map((o) => [o.width, o.height]),
        };

        // Each frame at natural size (no targets), with a caption.
        const frames: Record<string, unknown> = {};
        for (const frame of FRAME_KINDS) {
            const [o] = await exportKit([source("shot", "Caption", desktop)], { style: { ...DEFAULT_STYLE, frame }, targets: [], format: "png", quality: 90 });
            const expected = planLayout(desktop, { ...DEFAULT_STYLE, frame }, "Caption", null, measure);
            frames[frame] = { name: o.name, width: o.width, height: o.height, expected: [expected.width, expected.height] };
        }
        out.frames = frames;
        const [jpeg] = await exportKit([source("shot", "", phone)], { style: { ...DEFAULT_STYLE, frame: "browser" }, targets: [targets[1]], format: "jpeg", quality: 80 });
        out.jpeg = { name: jpeg.name, width: jpeg.width, height: jpeg.height, format: jpeg.format };

        // Stitch both ways with a gap.
        const pair = [phone, desktop].map((i) => ({ image: i.source, width: i.width, height: i.height }));
        const vertical = await exportStitch(pair, "vertical", { stitch: { gap: 20, match: true }, format: "png", quality: 90, background: "#ffffff" });
        const horizontal = await exportStitch(pair, "horizontal", { stitch: { gap: 0, match: false }, format: "png", quality: 90, background: "#ffffff" });
        out.stitch = { vertical: [vertical.width, vertical.height], horizontal: [horizontal.width, horizontal.height] };
    } finally {
        opened.forEach((i) => i.close());
        releaseEncoders();
    }
    return out;
}

window.screenshotTest = run().catch((e) => ({ error: String(e?.stack ?? e) }));
