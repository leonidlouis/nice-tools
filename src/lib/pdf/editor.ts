/**
 * Writes edited PDFs with pdf-lib. Pages keep their original content streams;
 * everything the editor adds is drawn as vector content (or a real /Text
 * annotation for notes), so text stays selectable and nothing is rasterized.
 *
 * Load this module with a dynamic import from the browser; it pulls in pdf-lib.
 */
import {
    BlendMode,
    LineCapStyle,
    PDFArray,
    PDFCheckBox,
    PDFDict,
    PDFDocument,
    PDFDropdown,
    PDFHexString,
    PDFName,
    PDFNumber,
    PDFOptionList,
    PDFRadioGroup,
    PDFRef,
    PDFStream,
    PDFTextField,
    StandardFonts,
    concatTransformationMatrix,
    degrees,
    drawObject,
    popGraphicsState,
    pushGraphicsState,
    rgb,
    type PDFFont,
    type PDFImage,
    type PDFPage,
} from "pdf-lib";
import {
    fillTemplate,
    normalizeRotation,
    pageSet,
    viewSize,
    viewToUser,
    type Color,
    type EditPlan,
    type Overlay,
    type PageBox,
    type Stamp,
} from "./editor-pages";

export class PdfEditError extends Error {}

async function load(bytes: Uint8Array) {
    try {
        return await PDFDocument.load(bytes, { updateMetadata: false });
    } catch (e) {
        if (e instanceof Error && /encrypt/i.test(e.message)) {
            throw new PdfEditError("This PDF is encrypted. Remove its password with PDF unlock first, then edit it here.");
        }
        throw new PdfEditError(`This file could not be read as a PDF${e instanceof Error ? ` (${e.message})` : ""}.`);
    }
}

function boxOf(page: PDFPage): PageBox {
    const crop = page.getCropBox();
    return { x: crop.x, y: crop.y, width: crop.width, height: crop.height };
}

const color = (c: Color) => rgb(c.r, c.g, c.b);

/** Wraps existing page content in q/Q so a leftover transform cannot shift our drawing. */
function isolate(doc: PDFDocument, page: PDFPage, done: Set<PDFPage>) {
    if (done.has(page)) return;
    done.add(page);
    page.node.normalize();
    const contents = page.node.Contents();
    if (!(contents instanceof PDFArray) || contents.size() === 0) return;
    const start = doc.context.register(doc.context.flateStream("q\n"));
    const end = doc.context.register(doc.context.flateStream("\nQ\n"));
    page.node.wrapContentStreams(start, end);
}

/** Drops characters the standard font cannot encode instead of failing the save. */
function encodable(font: PDFFont, text: string) {
    const set = new Set(font.getCharacterSet());
    return [...text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"')]
        .map((ch) => (ch === "\n" || set.has(ch.codePointAt(0)!) ? ch : "?"))
        .join("");
}

/** Bottom-left origin for a box of size w×h centered on a user-space point, rotated θ CCW. */
function origin(cx: number, cy: number, w: number, h: number, theta: number): [number, number] {
    const t = (theta * Math.PI) / 180;
    const dx = -w / 2;
    const dy = -h / 2;
    return [cx + dx * Math.cos(t) - dy * Math.sin(t), cy + dx * Math.sin(t) + dy * Math.cos(t)];
}

/** Draws one line of text with its baseline-left at a user point, rotated θ CCW. */
function textLines(page: PDFPage, font: PDFFont, box: PageBox, rotation: number, x: number, y: number, text: string, size: number, c: Color, opacity: number) {
    text.split("\n").forEach((line, i) => {
        const [ux, uy] = viewToUser(box, rotation, x, y + size * (0.78 + i * 1.2));
        page.drawText(encodable(font, line), { x: ux, y: uy, size, font, color: color(c), opacity, rotate: degrees(rotation) });
    });
}

function userRect(box: PageBox, rotation: number, x: number, y: number, w: number, h: number) {
    const [ax, ay] = viewToUser(box, rotation, x, y);
    const [bx, by] = viewToUser(box, rotation, x + w, y + h);
    return { x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay) };
}

type Fonts = { regular: () => Promise<PDFFont> };

async function drawOverlay(doc: PDFDocument, page: PDFPage, o: Overlay, fonts: Fonts, images: Map<string, PDFImage>) {
    const box = boxOf(page);
    const R = o.viewRotation;
    switch (o.kind) {
        case "text":
            textLines(page, await fonts.regular(), box, R, o.x, o.y, o.text, o.size, o.color, o.opacity);
            return;
        case "highlight":
        case "rect":
        case "ellipse": {
            const r = userRect(box, R, o.x, o.y, o.width, o.height);
            if (o.kind === "ellipse") {
                page.drawEllipse({
                    x: r.x + r.width / 2, y: r.y + r.height / 2, xScale: r.width / 2, yScale: r.height / 2,
                    color: o.fill ? color(o.color) : undefined, borderColor: color(o.color), borderWidth: 1.5,
                    opacity: o.opacity, borderOpacity: o.opacity,
                });
            } else if (o.kind === "highlight") {
                page.drawRectangle({ ...r, color: color(o.color), opacity: o.opacity, blendMode: BlendMode.Multiply });
            } else {
                page.drawRectangle({
                    ...r, color: o.fill ? color(o.color) : undefined, borderColor: color(o.color), borderWidth: 1.5,
                    opacity: o.opacity, borderOpacity: o.opacity,
                });
            }
            return;
        }
        case "line": {
            const [x1, y1] = viewToUser(box, R, o.x1, o.y1);
            const [x2, y2] = viewToUser(box, R, o.x2, o.y2);
            page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: o.thickness, color: color(o.color), opacity: o.opacity, lineCap: LineCapStyle.Round });
            return;
        }
        case "ink": {
            if (o.points.length < 2) return;
            // drawSvgPath flips y, so feed it negated user-space y values.
            const path = o.points
                .map(([vx, vy], i) => {
                    const [ux, uy] = viewToUser(box, R, vx, vy);
                    return `${i ? "L" : "M"}${ux.toFixed(2)} ${(-uy).toFixed(2)}`;
                })
                .join(" ");
            page.drawSvgPath(path, { x: 0, y: 0, borderColor: color(o.color), borderWidth: o.thickness, borderOpacity: o.opacity, borderLineCap: LineCapStyle.Round });
            return;
        }
        case "image": {
            const image = images.get(o.image);
            if (!image) return;
            const [cx, cy] = viewToUser(box, R, o.x + o.width / 2, o.y + o.height / 2);
            const [x, y] = origin(cx, cy, o.width, o.height, R);
            page.drawImage(image, { x, y, width: o.width, height: o.height, rotate: degrees(R), opacity: o.opacity });
            return;
        }
        case "note": {
            const [ux, uy] = viewToUser(box, R, o.x, o.y);
            const annot = doc.context.obj({
                Type: "Annot",
                Subtype: "Text",
                Rect: [ux, uy - 20, ux + 20, uy],
                Contents: PDFHexString.fromText(o.text),
                C: [o.color.r, o.color.g, o.color.b],
                Name: "Comment",
                F: 4,
                M: PDFHexString.fromText(new Date().toISOString()),
            });
            page.node.addAnnot(doc.context.register(annot));
            return;
        }
    }
}

function stampCenter(stamp: Stamp, view: { width: number; height: number }, w: number) {
    const m = stamp.margin;
    const h = stamp.size;
    const [vertical, horizontal] = stamp.position === "middle-center" ? ["middle", "center"] : stamp.position.split("-");
    const x = horizontal === "left" ? m + w / 2 : horizontal === "right" ? view.width - m - w / 2 : view.width / 2;
    const y = vertical === "top" ? m + h / 2 : vertical === "bottom" ? view.height - m - h / 2 : view.height / 2;
    return [x, y] as const;
}

function drawStamp(page: PDFPage, font: PDFFont, stamp: Stamp, text: string) {
    const box = boxOf(page);
    const T = normalizeRotation(page.getRotation().angle);
    const view = viewSize(box, T);
    const safe = encodable(font, text).replace(/\n/g, " ");
    const w = font.widthOfTextAtSize(safe, stamp.size);
    const [vx, vy] = stampCenter(stamp, view, w);
    const [cx, cy] = viewToUser(box, T, vx, vy);
    const theta = T + stamp.angle;
    // Baseline sits about 35% of the size below the visual center of Helvetica capitals.
    const [x, y] = origin(cx, cy, w, stamp.size * 0.7, theta);
    page.drawText(safe, { x, y, size: stamp.size, font, color: color(stamp.color), opacity: stamp.opacity, rotate: degrees(theta) });
}

function setField(field: ReturnType<ReturnType<PDFDocument["getForm"]>["getFields"]>[number], value: string | boolean | string[]) {
    if (field instanceof PDFTextField) field.setText(String(value));
    else if (field instanceof PDFCheckBox) {
        if (value === true || value === "true") field.check();
        else field.uncheck();
    } else if (field instanceof PDFDropdown) {
        const v = Array.isArray(value) ? value : [String(value)];
        if (v.length && v[0]) field.select(v[0]);
        else field.clear();
    } else if (field instanceof PDFOptionList) {
        const v = Array.isArray(value) ? value : [String(value)].filter(Boolean);
        if (v.length) field.select(v);
        else field.clear();
    } else if (field instanceof PDFRadioGroup) {
        if (value) field.select(String(value));
        else field.clear();
    }
}

export type FormField =
    | { name: string; type: "text"; value: string; multiline: boolean; readOnly: boolean }
    | { name: string; type: "checkbox"; value: boolean; readOnly: boolean }
    | { name: string; type: "dropdown" | "radio"; value: string; options: string[]; readOnly: boolean }
    | { name: string; type: "list"; value: string[]; options: string[]; readOnly: boolean };

/** Lists the AcroForm fields pdf-lib can fill. Signature and button fields are skipped. */
export async function readFormFields(bytes: Uint8Array): Promise<FormField[]> {
    const doc = await load(bytes);
    const out: FormField[] = [];
    for (const f of doc.getForm().getFields()) {
        const base = { name: f.getName(), readOnly: f.isReadOnly() };
        try {
            if (f instanceof PDFTextField) out.push({ ...base, type: "text", value: f.getText() ?? "", multiline: f.isMultiline() });
            else if (f instanceof PDFCheckBox) out.push({ ...base, type: "checkbox", value: f.isChecked() });
            else if (f instanceof PDFDropdown) out.push({ ...base, type: "dropdown", value: f.getSelected()[0] ?? "", options: f.getOptions() });
            else if (f instanceof PDFRadioGroup) out.push({ ...base, type: "radio", value: f.getSelected() ?? "", options: f.getOptions() });
            else if (f instanceof PDFOptionList) out.push({ ...base, type: "list", value: f.getSelected(), options: f.getOptions() });
        } catch {
            // A malformed field should not hide the rest of the form.
        }
    }
    return out;
}

/** Number of annotations other than links, popups and form widgets on each page. */
export async function countAnnotations(bytes: Uint8Array): Promise<number> {
    const doc = await load(bytes);
    let n = 0;
    for (const page of doc.getPages()) {
        const annots = page.node.Annots();
        if (!annots) continue;
        for (let i = 0; i < annots.size(); i++) {
            const dict = annots.lookupMaybe(i, PDFDict);
            const sub = dict?.lookupMaybe(PDFName.of("Subtype"), PDFName)?.asString();
            if (sub && !["/Link", "/Popup", "/Widget"].includes(sub)) n++;
        }
    }
    return n;
}

function num(dict: PDFDict, key: string, i: number, fallback: number) {
    const arr = dict.lookupMaybe(PDFName.of(key), PDFArray);
    const v = arr?.lookupMaybe(i, PDFNumber);
    return v ? v.asNumber() : fallback;
}

/**
 * Draws every visible annotation's normal appearance into the page content and
 * removes the annotation. Links stay because they have no visible appearance.
 */
function flattenAnnotations(doc: PDFDocument, page: PDFPage, isolated: Set<PDFPage>) {
    const annots = page.node.Annots();
    if (!annots) return;
    const keep: (PDFRef | PDFDict)[] = [];
    for (let i = 0; i < annots.size(); i++) {
        const raw = annots.get(i);
        const dict = annots.lookupMaybe(i, PDFDict);
        if (!dict) continue;
        const sub = dict.lookupMaybe(PDFName.of("Subtype"), PDFName)?.asString();
        if (sub === "/Link") {
            keep.push(raw as PDFRef);
            continue;
        }
        if (sub === "/Popup") continue;
        const flags = dict.lookupMaybe(PDFName.of("F"), PDFNumber)?.asNumber() ?? 0;
        if (flags & (2 | 32)) continue; // Hidden or NoView.
        const ap = dict.lookupMaybe(PDFName.of("AP"), PDFDict);
        let normal = ap?.get(PDFName.of("N"));
        let stream = normal ? doc.context.lookup(normal) : undefined;
        if (stream instanceof PDFDict) {
            // Appearance states (checkboxes, radios): pick the current one.
            const state = dict.lookupMaybe(PDFName.of("AS"), PDFName);
            normal = state ? stream.get(state) : undefined;
            stream = normal ? doc.context.lookup(normal) : undefined;
        }
        if (!(stream instanceof PDFStream) || !normal) continue;
        const ref = normal instanceof PDFRef ? normal : doc.context.register(stream);
        stream.dict.set(PDFName.of("Type"), PDFName.of("XObject"));
        stream.dict.set(PDFName.of("Subtype"), PDFName.of("Form"));
        const sd = stream.dict;
        // Transformed bounding box of the appearance, then fit it into /Rect.
        const [a, b, c, d, e, f] = [0, 1, 2, 3, 4, 5].map((k) => num(sd, "Matrix", k, [1, 0, 0, 1, 0, 0][k]));
        const bb = [num(sd, "BBox", 0, 0), num(sd, "BBox", 1, 0), num(sd, "BBox", 2, 0), num(sd, "BBox", 3, 0)];
        const corners = [[bb[0], bb[1]], [bb[2], bb[1]], [bb[0], bb[3]], [bb[2], bb[3]]].map(([x, y]) => [a * x + c * y + e, b * x + d * y + f]);
        const minX = Math.min(...corners.map((p) => p[0]));
        const maxX = Math.max(...corners.map((p) => p[0]));
        const minY = Math.min(...corners.map((p) => p[1]));
        const maxY = Math.max(...corners.map((p) => p[1]));
        const r = [num(dict, "Rect", 0, 0), num(dict, "Rect", 1, 0), num(dict, "Rect", 2, 0), num(dict, "Rect", 3, 0)];
        const rx = Math.min(r[0], r[2]);
        const ry = Math.min(r[1], r[3]);
        const sx = maxX > minX ? Math.abs(r[2] - r[0]) / (maxX - minX) : 1;
        const sy = maxY > minY ? Math.abs(r[3] - r[1]) / (maxY - minY) : 1;
        isolate(doc, page, isolated);
        const name = page.node.newXObject("Annot", ref);
        page.pushOperators(
            pushGraphicsState(),
            concatTransformationMatrix(sx, 0, 0, sy, rx - minX * sx, ry - minY * sy),
            drawObject(name),
            popGraphicsState(),
        );
    }
    if (keep.length) page.node.set(PDFName.of("Annots"), doc.context.obj(keep));
    else page.node.delete(PDFName.of("Annots"));
}

/**
 * Builds the output PDF. The first source is edited in place so its outline,
 * metadata and form stay attached; pages from other sources are copied in.
 */
export async function buildPdf(sources: Uint8Array[], plan: EditPlan): Promise<Uint8Array> {
    if (!plan.pages.length) throw new PdfEditError("The output has no pages.");
    const doc = await load(sources[0]);
    const others = new Map<number, PDFDocument>();

    if (plan.formValues && Object.keys(plan.formValues).length) {
        const form = doc.getForm();
        for (const [name, value] of Object.entries(plan.formValues)) {
            const field = form.getFieldMaybe(name);
            if (field && !field.isReadOnly()) setField(field, value);
        }
    }
    if (plan.flattenForms) {
        try {
            doc.getForm().flatten();
        } catch (e) {
            throw new PdfEditError(`The form could not be flattened${e instanceof Error ? ` (${e.message})` : ""}.`);
        }
    }

    const original = doc.getPages();
    const used = new Set<number>();
    const pages: PDFPage[] = [];
    for (const item of plan.pages) {
        if (item.source === 0) {
            if (item.index >= original.length) throw new PdfEditError(`Page ${item.index + 1} does not exist.`);
            if (!used.has(item.index)) {
                used.add(item.index);
                pages.push(original[item.index]);
            } else {
                const [copy] = await doc.copyPages(doc, [item.index]);
                pages.push(copy);
            }
        } else {
            let src = others.get(item.source);
            if (!src) {
                const bytes = sources[item.source];
                if (!bytes) throw new PdfEditError("A source file is missing.");
                src = await load(bytes);
                others.set(item.source, src);
            }
            if (item.index >= src.getPageCount()) throw new PdfEditError(`Page ${item.index + 1} does not exist.`);
            const [copy] = await doc.copyPages(src, [item.index]);
            pages.push(copy);
        }
    }

    for (let i = doc.getPageCount() - 1; i >= 0; i--) doc.removePage(i);
    pages.forEach((page) => doc.addPage(page));

    let font: PDFFont | undefined;
    const fonts: Fonts = { regular: async () => (font ??= await doc.embedFont(StandardFonts.Helvetica)) };
    const embedded = new Map<string, PDFImage>();
    for (const [key, asset] of Object.entries(plan.images)) {
        const needed = Object.values(plan.overlays).some((list) => list.some((o) => o.kind === "image" && o.image === key));
        if (needed) embedded.set(key, asset.type === "png" ? await doc.embedPng(asset.bytes) : await doc.embedJpg(asset.bytes));
    }

    const isolated = new Set<PDFPage>();
    plan.pages.forEach((item, i) => {
        const page = pages[i];
        if (item.rotation) page.setRotation(degrees(normalizeRotation(page.getRotation().angle + item.rotation)));
    });

    for (let i = 0; i < pages.length; i++) {
        const list = plan.overlays[plan.pages[i].id] ?? [];
        if (!list.length) continue;
        isolate(doc, pages[i], isolated);
        for (const overlay of list) await drawOverlay(doc, pages[i], overlay, fonts, embedded);
    }

    const date = plan.date ?? new Date().toLocaleDateString();
    for (const stamp of plan.stamps) {
        if (!stamp.text.trim()) continue;
        const set = pageSet(stamp.pages, pages.length);
        if (!set.ok) throw new PdfEditError(`${stamp.kind}: ${set.error}`);
        const f = await fonts.regular();
        const total = stamp.start - 1 + set.pages.length;
        set.pages.forEach((p, k) => {
            const text = fillTemplate(stamp.text, { n: stamp.start + k, total, date, file: plan.fileName ?? "" });
            isolate(doc, pages[p], isolated);
            drawStamp(pages[p], f, stamp, text);
        });
    }

    if (plan.flattenAnnotations) {
        for (const page of pages) flattenAnnotations(doc, page, isolated);
    }

    return doc.save();
}

/** Builds one output per group of page items, for split tools. */
export async function buildMany(sources: Uint8Array[], plan: EditPlan, groups: number[][]): Promise<Uint8Array[]> {
    const out: Uint8Array[] = [];
    for (const group of groups) out.push(await buildPdf(sources, { ...plan, pages: group.map((i) => plan.pages[i]) }));
    return out;
}

/** Image formats pdf-lib can embed directly. */
export function imageType(bytes: Uint8Array): "png" | "jpg" | null {
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return "jpg";
    return null;
}
