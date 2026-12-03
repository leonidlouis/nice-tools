// Browser side of design-wave-4.test.mjs: paints every CSS background model
// next to its real CSS, exports PNGs through the same code the tools use and
// reads them back.
import { backgroundStyle, cssPattern, CSS_PATTERNS, gradientLayer, meshBackground, randomMesh, type Background } from "../src/lib/design-wave-4";
import {
    context2d,
    diffPixels,
    drawCodeCard,
    exportPng,
    makeCanvas,
    noiseCanvas,
    paintBackground,
    patternCanvas,
    sceneSvg,
    simulatePixels,
    svgCanvas,
    svgPatternTile,
    SVG_PATTERNS,
} from "../src/lib/design-wave-4-graphics";
import { inspectFont, loadBrotli } from "../src/lib/design-wave-4-font";

declare global {
    interface Window {
        designTest: Promise<unknown>;
        parity: { name: string; y: number }[];
        compareParity: (index: number, png: string) => Promise<{ changedShare: number; meanDifference: number }>;
    }
}

const W = 240;
const H = 160;

const toBase64 = async (blob: Blob) => {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let text = "";
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(text);
};
const pixel = (canvas: HTMLCanvasElement, x: number, y: number) => [...context2d(canvas).getImageData(x, y, 1, 1).data];

const backgrounds: { name: string; bg: Background }[] = [
    { name: "linear", bg: { color: "#ffffff", layers: [gradientLayer({ kind: "linear", angle: 135, shape: "circle", at: [50, 50], stops: [{ color: "#0f766e", at: 0 }, { color: "#f59e0b", at: 60 }, { color: "#2dd4bf", at: 100 }] })] } },
    { name: "radial-ellipse", bg: { color: "#ffffff", layers: [gradientLayer({ kind: "radial", angle: 0, shape: "ellipse", at: [30, 40], stops: [{ color: "#ec4899", at: 0 }, { color: "#1e293b", at: 100 }] })] } },
    { name: "radial-circle", bg: { color: "#ffffff", layers: [gradientLayer({ kind: "radial", angle: 0, shape: "circle", at: [70, 20], stops: [{ color: "#fde68a", at: 0 }, { color: "#7c3aed", at: 100 }] })] } },
    { name: "conic", bg: { color: "#ffffff", layers: [gradientLayer({ kind: "conic", angle: 30, shape: "circle", at: [40, 60], stops: [{ color: "#ef4444", at: 0 }, { color: "#3b82f6", at: 50 }, { color: "#ef4444", at: 100 }] })] } },
    { name: "mesh", bg: meshBackground("#0f172a", randomMesh(3, ["#f472b6", "#38bdf8", "#a78bfa", "#34d399"], 4)) },
    ...CSS_PATTERNS.map((p) => ({ name: `pattern-${p.value}`, bg: cssPattern({ kind: p.value, size: 24, foreground: "#0d9488", background: "#fef3c7", thickness: 4, opacity: 1 }) })),
];

async function run() {
    // Real CSS on the left, the canvas painter's PNG export on the right.
    document.body.style.margin = "0";
    window.parity = [];
    const painted: HTMLCanvasElement[] = [];
    backgrounds.forEach(({ name, bg }, i) => {
        const div = document.createElement("div");
        Object.assign(div.style, { position: "absolute", left: "0px", top: `${i * (H + 10)}px`, width: `${W}px`, height: `${H}px` }, backgroundStyle(bg));
        document.body.appendChild(div);
        const canvas = makeCanvas(W, H);
        paintBackground(context2d(canvas), bg, W, H);
        painted.push(canvas);
        window.parity.push({ name, y: i * (H + 10) });
    });
    window.compareParity = async (index, png) => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
        const shot = makeCanvas(W, H);
        context2d(shot).drawImage(bitmap, 0, 0);
        const a = context2d(shot).getImageData(0, 0, W, H).data;
        const b = context2d(painted[index]).getImageData(0, 0, W, H).data;
        const d = diffPixels(a, b, 24);
        return { changedShare: d.changedShare, meanDifference: d.meanDifference };
    };

    const out: Record<string, unknown> = {};

    const big = makeCanvas(1600, 900);
    paintBackground(context2d(big), backgrounds[0].bg, 1600, 900);
    const gradientPng = await exportPng(big);
    out.gradient = { width: gradientPng.width, height: gradientPng.height, bytes: gradientPng.blob.size, head: await toBase64(gradientPng.blob.slice(0, 33)) };

    const noiseSettings = { size: 128, seed: 42, kind: "fractal" as const, scale: 4, octaves: 3, contrast: 1.2, color: "mono" as const, background: null, opacity: 0.3 };
    const noiseA = await exportPng(noiseCanvas(noiseSettings));
    const noiseB = await exportPng(noiseCanvas(noiseSettings));
    const noiseC = await exportPng(noiseCanvas({ ...noiseSettings, seed: 43 }));
    out.noise = { width: noiseA.width, sameBytes: (await toBase64(noiseA.blob)) === (await toBase64(noiseB.blob)), differentSeed: (await toBase64(noiseA.blob)) !== (await toBase64(noiseC.blob)), png: await toBase64(noiseA.blob) };

    const patterns: Record<string, unknown> = {};
    for (const p of SVG_PATTERNS) {
        const tile = svgPatternTile({ kind: p.value, size: 20, stroke: 2, foreground: "#0d9488", background: "#fef3c7", opacity: 1, rotate: 0 });
        const canvas = await patternCanvas(tile, 300, 200);
        const png = await exportPng(canvas);
        // A pixel guaranteed to be background for every pattern would be fragile; count colors instead.
        const data = context2d(canvas).getImageData(0, 0, 300, 200).data;
        let fg = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i] < 100 && data[i + 1] > 120) fg++;
        patterns[p.value] = { width: png.width, height: png.height, foreground: fg / (300 * 200) };
    }
    out.patterns = patterns;

    const scene = await exportPng(await svgCanvas(sceneSvg({ kind: "low-poly", width: 800, height: 450, seed: 9, background: "#0b1416", from: "#0d9488", to: "#f59e0b", layers: 4, complexity: 8 }), 800, 450));
    out.scene = { width: scene.width, height: scene.height };

    const mono = getComputedStyle(document.body).fontFamily;
    await document.fonts.ready;
    const card = drawCodeCard({ code: "const answer = 42\n// note\nfunction hi() { return 'hi' }", language: "typescript", theme: "lagoon", fontSize: 16, padding: 40, lineNumbers: true, windowChrome: true, title: "a.ts", background: backgrounds[0].bg, radius: 12, scale: 2, tabSize: 2, fontFamily: `ui-monospace, Menlo, monospace, ${mono}` });
    const cardPng = await exportPng(card);
    const cardData = context2d(card).getImageData(0, 0, card.width, card.height).data;
    let keyword = 0;
    let comment = 0;
    for (let i = 0; i < cardData.length; i += 4) {
        const [r, g, b] = [cardData[i], cardData[i + 1], cardData[i + 2]];
        if (Math.abs(r - 0x5e) < 6 && Math.abs(g - 0xea) < 6 && Math.abs(b - 0xd4) < 6) keyword++;
        if (Math.abs(r - 0x5f) < 4 && Math.abs(g - 0x7a) < 4 && Math.abs(b - 0x7d) < 4) comment++;
    }
    out.card = { width: cardPng.width, height: cardPng.height, keyword, comment, corner: pixel(card, 2, 2), cardBody: pixel(card, card.width / 2, card.height - 100) };
    let tooLong = "";
    try {
        drawCodeCard({ ...{ code: "x".repeat(500), language: "typescript", theme: "lagoon", fontSize: 16, padding: 40, lineNumbers: true, windowChrome: true, title: "", background: null, radius: 12, scale: 1, tabSize: 2, fontFamily: "monospace" } });
    } catch (e) {
        tooLong = (e as Error).message;
    }
    out.cardLimit = tooLong;

    const photo = makeCanvas(64, 32);
    const pctx = context2d(photo);
    pctx.fillStyle = "#d62728";
    pctx.fillRect(0, 0, 32, 32);
    pctx.fillStyle = "#2ca02c";
    pctx.fillRect(32, 0, 32, 32);
    const original = pctx.getImageData(0, 0, 64, 32).data;
    const simulated = simulatePixels(original.slice(), "deutan", 1);
    const left = [...simulated.slice(0, 3)];
    const right = [...simulated.slice(32 * 4, 32 * 4 + 3)];
    out.vision = { left, right, stats: diffPixels(original, simulated, 6) };

    const woff2 = new Uint8Array(await (await fetch("/geist-latin.woff2")).arrayBuffer());
    const native = (() => {
        try {
            new DecompressionStream("brotli" as CompressionFormat);
            return true;
        } catch {
            return false;
        }
    })();
    const report = await inspectFont(woff2, { brotli: await loadBrotli() });
    const face = new FontFace("fixture-geist", woff2);
    await face.load();
    out.font = { nativeBrotli: native, detail: report.detail, family: report.family, axes: report.axes.map((a) => a.tag), loaded: face.status };
    return out;
}

window.designTest = run().catch((e) => ({ error: e instanceof Error ? `${e.message}\n${e.stack}` : String(e) }));
