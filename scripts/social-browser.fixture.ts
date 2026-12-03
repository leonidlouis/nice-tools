// Browser half of social-browser.test.mjs: renders social images in real canvases and reads the files back.
import { decodeImage, encodeCanvas } from "../src/lib/image-engine";
import { exportSocial, PALETTES, renderSocial, SOCIAL_PRESETS, socialPreset, textBox, type SocialDesign } from "../src/lib/social-image";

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
const head = async (blob: Blob) => Array.from(new Uint8Array(await blob.slice(0, 32).arrayBuffer()));

/** 400×100 PNG in four 100 px stripes: red, green, blue, yellow. */
async function stripes() {
    const c = document.createElement("canvas");
    c.width = 400;
    c.height = 100;
    const ctx = c.getContext("2d")!;
    ["#ff0000", "#00ff00", "#0000ff", "#ffff00"].forEach((color, i) => {
        ctx.fillStyle = color;
        ctx.fillRect(i * 100, 0, 100, 100);
    });
    return new File([await encodeCanvas(c, "png", 100)], "stripes.png", { type: "image/png" });
}

const base = (id: string): SocialDesign => ({ preset: socialPreset(id), fit: "cover", focus: { x: 0.5, y: 0.5 }, zoom: 1, background: "#000000", overlay: null, circle: false });

async function run() {
    const image = await decodeImage(await stripes());
    const out: Record<string, unknown> = {};

    // Every preset exports at its exact size.
    out.sizes = [];
    for (const preset of SOCIAL_PRESETS) {
        const file = await exportSocial(renderSocial(image, { ...base(preset.id) }), preset, "png", 100);
        (out.sizes as unknown[]).push({ id: preset.id, want: [preset.width, preset.height], got: [file.width, file.height], name: file.name, head: await head(file.blob) });
    }

    // Focal point picks the stripe that stays in a square crop.
    const focal: Record<string, number[]> = {};
    for (const x of [0, 0.375, 1]) {
        const file = await exportSocial(renderSocial(image, { ...base("x-avatar"), focus: { x, y: 0.5 } }), socialPreset("x-avatar"), "png", 100);
        focal[x] = px(await pixels(file.blob), 200, 200);
    }
    out.focal = focal;

    // Contain on a tall story aligns the image to the top and fills the rest with the background.
    const story = await pixels((await exportSocial(renderSocial(image, { ...base("instagram-story"), fit: "contain", focus: { x: 0.5, y: 0 }, background: "#123456" }), socialPreset("instagram-story"), "png", 100)).blob);
    out.story = { top: px(story, 540, 100), bottom: px(story, 540, 1800) };

    // Profile circle: transparent corners, opaque middle.
    const round = await pixels((await exportSocial(renderSocial(image, { ...base("profile-1024"), circle: true }), socialPreset("profile-1024"), "png", 100, "-circle")).blob);
    out.circle = { corner: px(round, 2, 2), centre: px(round, 512, 512), edgeInside: px(round, 512, 6) };

    // Text-only OG image as JPEG: ink only inside the text box, background elsewhere.
    const og = socialPreset("og-image");
    const palette = PALETTES[1];
    const ogFile = await exportSocial(
        renderSocial(null, { ...base("og-image"), background: palette.background, overlay: { headline: "Ship small changes 🚀 日本語", body: "Line one\nLine two", palette, position: "center", align: "left", scrim: true } }),
        og, "jpeg", 92,
    );
    const ogPx = await pixels(ogFile.blob);
    const box = textBox(og);
    let ink = 0, outside = 0;
    for (let y = 0; y < ogPx.height; y++) for (let x = 0; x < ogPx.width; x++) {
        const [r, g, b] = px(ogPx, x, y);
        const dark = r + g + b < 300;
        if (!dark) continue;
        const inBox = x >= box.x - 2 && x <= box.x + box.width + 2 && y >= box.y - 40 && y <= box.y + box.height + 2;
        if (inBox) ink++;
        else outside++;
    }
    out.og = { width: ogFile.width, height: ogFile.height, name: ogFile.name, head: await head(ogFile.blob), ink, outside, corner: px(ogPx, 3, 3) };

    // 4K thumbnail as WebP.
    const thumb = await exportSocial(renderSocial(image, base("youtube-thumbnail")), socialPreset("youtube-thumbnail"), "webp", 85);
    out.thumb = { width: thumb.width, height: thumb.height, head: await head(thumb.blob) };
    image.close();
    return out;
}

declare global {
    interface Window { socialTest: Promise<unknown> }
}

window.socialTest = run().catch((e) => ({ error: e instanceof Error ? `${e.message}\n${e.stack}` : String(e) }));
