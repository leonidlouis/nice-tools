import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { PDFDict as PDFDictT, PDFDocument, PDFPage } from 'pdf-lib';
import { normalizeRotation, pageSet, viewSize, viewToUser, type PageBox } from './editor-pages';

// ------------------------------------------------------------------ modes

export const PDF_LAYOUT_SLUGS = [
  'pdf-inspector',
  'pdf-size-analyzer',
  'pdf-page-counter',
  'pdf-page-dimensions',
  'pdf-version',
  'pdf-crop',
  'pdf-resize',
  'pdf-margins',
] as const;
export type PdfLayoutSlug = (typeof PDF_LAYOUT_SLUGS)[number];
export const isPdfLayoutSlug = (slug: string): slug is PdfLayoutSlug => (PDF_LAYOUT_SLUGS as readonly string[]).includes(slug);

// ------------------------------------------------------------------ units and paper

export const MM = 72 / 25.4;
export const ptToMm = (pt: number) => pt / MM;
export const ptToIn = (pt: number) => pt / 72;

export const PAPER_SIZES = {
  a3: { label: 'A3', width: 297 * MM, height: 420 * MM },
  a4: { label: 'A4', width: 210 * MM, height: 297 * MM },
  a5: { label: 'A5', width: 148 * MM, height: 210 * MM },
  letter: { label: 'US Letter', width: 612, height: 792 },
  legal: { label: 'US Legal', width: 612, height: 1008 },
  tabloid: { label: 'Tabloid', width: 792, height: 1224 },
} as const;
export type PaperId = keyof typeof PAPER_SIZES;

/** Names a page size such as "A4 portrait" when it is within 2 pt of a common paper size. */
export function paperName(width: number, height: number): string | null {
  for (const paper of Object.values(PAPER_SIZES)) {
    const near = (a: number, b: number) => Math.abs(a - b) <= 2;
    if (near(width, paper.width) && near(height, paper.height)) return `${paper.label} portrait`;
    if (near(width, paper.height) && near(height, paper.width)) return `${paper.label} landscape`;
  }
  return null;
}

// ------------------------------------------------------------------ inspection

export type PageInfo = { number: number; width: number; height: number; rotation: number; paper: string | null; userUnit: number };
export type FontInfo = { name: string; type: string; embedded: boolean; subset: boolean; pages: number[] };
export type AttachmentInfo = { name: string; size: number; description: string };
export type SizeCategory = 'page-content' | 'images' | 'fonts' | 'forms' | 'attachments' | 'metadata' | 'other-streams' | 'structure';
export type StreamInfo = { object: string; category: SizeCategory; bytes: number };

export type PdfReport = {
  fileSize: number;
  headerVersion: string | null;
  catalogVersion: string | null;
  /** The higher of the header and catalog versions — what readers treat the file as. */
  version: string | null;
  incrementalUpdates: number;
  encrypted: boolean;
  linearized: boolean;
  hasForm: boolean;
  hasXfa: boolean;
  tagged: boolean;
  xmpMetadata: boolean;
  metadata: { key: string; value: string }[];
  pageCount: number;
  pages: PageInfo[];
  fonts: FontInfo[];
  attachments: AttachmentInfo[];
  size: { category: SizeCategory; bytes: number }[];
  largestStreams: StreamInfo[];
};

const INFO_KEYS = ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate'] as const;

function headerVersion(bytes: Uint8Array) {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  return /%PDF-(\d+\.\d+)/.exec(head)?.[1] ?? null;
}

/** Counts how often an ASCII marker occurs in the file. */
export function countMarker(bytes: Uint8Array, marker: string) {
  const pattern = Array.from(marker, (c) => c.charCodeAt(0));
  let count = 0;
  for (let i = bytes.indexOf(pattern[0]); i !== -1 && i <= bytes.length - pattern.length; i = bytes.indexOf(pattern[0], i + 1)) {
    if (pattern.every((byte, k) => bytes[i + k] === byte)) count++;
  }
  return count;
}

const newerVersion = (a: string | null, b: string | null) => {
  if (!a || !b) return a ?? b;
  return Number(a) >= Number(b) ? a : b;
};

/** PDF dates look like D:20240131120000+01'00'. Shown as an ISO-like string when they parse. */
export function formatPdfDate(value: string) {
  const m = /^D?:?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?([Zz+-])?(\d{2})?'?(\d{2})?/.exec(value.trim());
  if (!m) return value;
  const [, y, mo = '01', d = '01', h = '00', mi = '00', s = '00', tz, th, tm] = m;
  const zone = !tz ? '' : tz.toUpperCase() === 'Z' ? ' UTC' : ` ${tz}${th ?? '00'}:${tm ?? '00'}`;
  return `${y}-${mo}-${d} ${h}:${mi}:${s}${zone}`;
}

/**
 * Reads the facts behind the five inspection tools. PDF.js supplies the parsed view (pages,
 * metadata, attachments); pdf-lib walks the object graph for fonts and stream sizes.
 */
export async function inspectPdf(bytes: Uint8Array, pdf: PDFDocumentProxy): Promise<PdfReport> {
  const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRef, PDFStream } = await import('pdf-lib');
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false });

  const { info: rawInfo, metadata: xmp } = await pdf.getMetadata();
  const info = rawInfo as Record<string, unknown>;
  const metadata = INFO_KEYS.flatMap((key) => {
    const value = info[key];
    if (typeof value !== 'string' || !value.trim()) return [];
    return [{ key, value: key.endsWith('Date') ? formatPdfDate(value) : value.trim() }];
  });

  const pages: PageInfo[] = [];
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number);
    const { width, height } = page.getViewport({ scale: 1 });
    pages.push({ number, width, height, rotation: page.rotate, paper: paperName(width, height), userUnit: page.userUnit });
    page.cleanup();
  }

  const attachments: AttachmentInfo[] = [];
  for (const [id, a] of (await pdf.getAttachments()) ?? []) {
    const content = a.content ?? (await pdf.getAttachmentContent(id).catch(() => null));
    attachments.push({ name: a.filename, size: content?.byteLength ?? 0, description: a.description ?? '' });
  }

  // Fonts: each page's resources, including nested form XObjects.
  const name = (value: unknown) => (value instanceof PDFName ? value.decodeText() : '');
  const fonts = new Map<unknown, FontInfo>();
  const fontFiles = new Set<string>();
  const visited = new Set<unknown>();
  const describe = (dict: PDFDictT): FontInfo => {
    const type = name(dict.get(PDFName.of('Subtype')));
    let descriptorOwner = dict;
    if (type === 'Type0') {
      const descendants = dict.lookupMaybe(PDFName.of('DescendantFonts'), PDFArray);
      const first = descendants?.size() ? descendants.lookupMaybe(0, PDFDict) : undefined;
      if (first) descriptorOwner = first;
    }
    const descriptor = descriptorOwner.lookupMaybe(PDFName.of('FontDescriptor'), PDFDict);
    let embedded = type === 'Type3';
    for (const key of ['FontFile', 'FontFile2', 'FontFile3']) {
      const file = descriptor?.get(PDFName.of(key));
      if (file) {
        embedded = true;
        if (file instanceof PDFRef) fontFiles.add(file.toString());
      }
    }
    const base = name(dict.get(PDFName.of('BaseFont'))) || name(descriptor?.get(PDFName.of('FontName'))) || '(unnamed Type 3 font)';
    return { name: base.replace(/^[A-Z]{6}\+/, ''), type: type || 'Unknown', embedded, subset: /^[A-Z]{6}\+/.test(base), pages: [] };
  };
  const walk = (resources: PDFDictT | undefined, pageNumber: number, depth: number) => {
    if (!resources || depth > 8) return;
    const fontDict = resources.lookupMaybe(PDFName.of('Font'), PDFDict);
    for (const [, value] of fontDict?.entries() ?? []) {
      const dict = doc.context.lookupMaybe(value, PDFDict);
      if (!dict) continue;
      const key = value instanceof PDFRef ? value.toString() : dict;
      const font = fonts.get(key) ?? describe(dict);
      fonts.set(key, font);
      if (!font.pages.includes(pageNumber)) font.pages.push(pageNumber);
    }
    const xobjects = resources.lookupMaybe(PDFName.of('XObject'), PDFDict);
    for (const [, value] of xobjects?.entries() ?? []) {
      const stream = doc.context.lookup(value);
      if (!(stream instanceof PDFStream) || name(stream.dict.get(PDFName.of('Subtype'))) !== 'Form') continue;
      if (visited.has(stream)) continue;
      visited.add(stream);
      walk(stream.dict.lookupMaybe(PDFName.of('Resources'), PDFDict), pageNumber, depth + 1);
      visited.delete(stream);
    }
  };
  const contentRefs = new Set<string>();
  doc.getPages().forEach((page, index) => {
    walk(page.node.Resources(), index + 1, 0);
    const contents = page.node.get(PDFName.of('Contents'));
    const refs = contents instanceof PDFArray ? contents.asArray() : [contents];
    for (const ref of refs) if (ref instanceof PDFRef) contentRefs.add(ref.toString());
  });

  // Stream sizes are the encoded bytes stored in the file; everything else is structure.
  const totals = new Map<SizeCategory, number>();
  const streams: StreamInfo[] = [];
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFStream)) continue;
    const key = ref.toString();
    const type = name(object.dict.get(PDFName.of('Type')));
    const subtype = name(object.dict.get(PDFName.of('Subtype')));
    const category: SizeCategory =
      contentRefs.has(key) ? 'page-content'
      : subtype === 'Image' ? 'images'
      : fontFiles.has(key) || ['Type1C', 'CIDFontType0C', 'OpenType'].includes(subtype) ? 'fonts'
      : subtype === 'Form' ? 'forms'
      : type === 'EmbeddedFile' ? 'attachments'
      : type === 'Metadata' ? 'metadata'
      : 'other-streams';
    const size = object.getContentsSize();
    totals.set(category, (totals.get(category) ?? 0) + size);
    streams.push({ object: key.replace(/ R$/, ''), category, bytes: size });
  }
  const streamBytes = streams.reduce((sum, s) => sum + s.bytes, 0);
  totals.set('structure', Math.max(0, bytes.byteLength - streamBytes));

  const catalogVersion = name(doc.catalog.get(PDFName.of('Version'))) || null;
  const header = headerVersion(bytes);
  const markInfo = doc.catalog.lookupMaybe(PDFName.of('MarkInfo'), PDFDict);
  return {
    fileSize: bytes.byteLength,
    headerVersion: header,
    catalogVersion,
    version: newerVersion(header, catalogVersion),
    incrementalUpdates: Math.max(0, countMarker(bytes, '%%EOF') - 1),
    encrypted: doc.isEncrypted,
    linearized: info.IsLinearized === true,
    hasForm: info.IsAcroFormPresent === true,
    hasXfa: info.IsXFAPresent === true,
    tagged: markInfo?.get(PDFName.of('Marked'))?.toString() === 'true',
    xmpMetadata: Boolean(xmp),
    metadata,
    pageCount: pdf.numPages,
    pages,
    fonts: [...fonts.values()].sort((a, b) => a.name.localeCompare(b.name)),
    attachments,
    size: [...totals].map(([category, total]) => ({ category, bytes: total })).filter((s) => s.bytes > 0).sort((a, b) => b.bytes - a.bytes),
    largestStreams: streams.sort((a, b) => b.bytes - a.bytes).slice(0, 10),
  };
}

/** Groups pages by their shown size, e.g. "12 pages · A4 portrait". */
export function sizeGroups(pages: readonly PageInfo[]) {
  const groups = new Map<string, { width: number; height: number; paper: string | null; pages: number[] }>();
  for (const page of pages) {
    const key = `${Math.round(page.width)}x${Math.round(page.height)}`;
    const group = groups.get(key) ?? { width: page.width, height: page.height, paper: page.paper, pages: [] };
    group.pages.push(page.number);
    groups.set(key, group);
  }
  return [...groups.values()];
}

// ------------------------------------------------------------------ layout geometry

export type Rect = { x: number; y: number; width: number; height: number };
export type Margins = { top: number; right: number; bottom: number; left: number };

export type LayoutOptions =
  /** Cut this much off each shown edge. */
  | { kind: 'crop'; margins: Margins }
  /** Scale each page to fit a paper size, centred. */
  | { kind: 'resize'; width: number; height: number; matchOrientation: boolean }
  /** Add white space around each page; `keepSize` shrinks the content instead of growing the page. */
  | { kind: 'margins'; margins: Margins; keepSize: boolean };

/**
 * One output page in shown (rotated) orientation, top-left origin, points.
 * `clip` is the part of the source page kept; `content` is where it lands on the output page.
 */
export type PagePlan = { width: number; height: number; clip: Rect; content: Rect; scale: number };

const MIN_SIDE = 18;
const MAX_SIDE = 14400;

export function planPage(view: { width: number; height: number }, options: LayoutOptions): PagePlan {
  const full: Rect = { x: 0, y: 0, width: view.width, height: view.height };
  const margins = options.kind === 'resize' ? null : options.margins;
  if (margins && Object.values(margins).some((v) => !Number.isFinite(v) || v < 0)) throw new Error('Margins must be zero or more.');

  if (options.kind === 'crop') {
    const m = options.margins;
    const clip = { x: m.left, y: m.top, width: view.width - m.left - m.right, height: view.height - m.top - m.bottom };
    if (clip.width < MIN_SIDE || clip.height < MIN_SIDE) throw new Error('The crop leaves less than 18 pt (about 6 mm) of the page. Use smaller crop margins.');
    return { width: clip.width, height: clip.height, clip, content: { ...clip, x: 0, y: 0 }, scale: 1 };
  }

  let width: number, height: number, box: Rect;
  if (options.kind === 'resize') {
    ({ width, height } = options);
    if (options.matchOrientation && (width > height) !== (view.width > view.height) && view.width !== view.height) [width, height] = [height, width];
    box = { x: 0, y: 0, width, height };
  } else {
    const m = options.margins;
    if (options.keepSize) {
      ({ width, height } = view);
      box = { x: m.left, y: m.top, width: width - m.left - m.right, height: height - m.top - m.bottom };
      if (box.width < MIN_SIDE || box.height < MIN_SIDE) throw new Error('The margins leave less than 18 pt (about 6 mm) for the page content.');
    } else {
      width = view.width + m.left + m.right;
      height = view.height + m.top + m.bottom;
      box = { x: m.left, y: m.top, width: view.width, height: view.height };
    }
  }
  if (![width, height].every((v) => Number.isFinite(v) && v >= MIN_SIDE && v <= MAX_SIDE)) {
    throw new Error('Output pages must be between 18 pt and 14,400 pt (200 in) on each side.');
  }
  const scale = Math.min(box.width / view.width, box.height / view.height);
  const w = view.width * scale;
  const h = view.height * scale;
  return { width, height, clip: full, content: { x: box.x + (box.width - w) / 2, y: box.y + (box.height - h) / 2, width: w, height: h }, scale };
}

/** Converts a top-left view rectangle on a page box shown at `rotation` into a PDF user-space rectangle. */
export function viewRectToUser(box: PageBox, rotation: number, rect: Rect): PageBox {
  const [x1, y1] = viewToUser(box, rotation, rect.x, rect.y);
  const [x2, y2] = viewToUser(box, rotation, rect.x + rect.width, rect.y + rect.height);
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
}

/** The part of a page a reader shows: the crop box clipped to the media box. */
export function visibleBox(page: PDFPage): PageBox {
  const media = page.getMediaBox();
  const crop = page.getCropBox();
  const x = Math.max(media.x, crop.x);
  const y = Math.max(media.y, crop.y);
  const right = Math.min(media.x + media.width, crop.x + crop.width);
  const top = Math.min(media.y + media.height, crop.y + crop.height);
  return right - x > 0 && top - y > 0 ? { x, y, width: right - x, height: top - y } : media;
}

// ------------------------------------------------------------------ layout export

/** Draws a page region as an image when its content can't be carried as vectors. */
export type Rasterize = (pageIndex: number, clip: Rect, scale: number) => Promise<Uint8Array>;

export type LayoutResult = {
  bytes: Uint8Array;
  /** Output plan per changed page (0-based index). */
  plans: Map<number, PagePlan>;
  /** Pages redrawn as vectors (resize and margins). Crops only rewrite page boxes. */
  redrawn: number[];
  rasterized: number[];
  droppedAnnotations: number;
};

/**
 * Crop rewrites the page boxes in place, so text, vectors, links and form fields stay as they were.
 * Resize and margins redraw each page as a form XObject (vectors and text preserved) on a new page
 * with the same rotation. Pages whose content streams pdf-lib can't decode are drawn from `rasterize`.
 */
export async function layoutPdf(bytes: Uint8Array, options: LayoutOptions, range: string, rasterize?: Rasterize): Promise<LayoutResult> {
  const { PDFDocument, PDFName, PDFArray, PDFRawStream, decodePDFRawStream, degrees } = await import('pdf-lib');
  // pdf-lib must decode a page's content streams to redraw it; check first so other pages can fall back.
  const decodable = (page: PDFPage) => {
    const contents = page.node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => page.doc.context.lookup(ref)) : [contents];
    try {
      for (const stream of streams) if (stream instanceof PDFRawStream) decodePDFRawStream(stream).decode();
      return true;
    } catch {
      return false;
    }
  };
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (cause) {
    if (cause instanceof Error && /encrypt/i.test(cause.message)) throw new Error('This PDF is password-protected. Unlock it first, then try again.');
    throw new Error('This PDF could not be read for layout changes.');
  }
  const selection = pageSet(range, doc.getPageCount());
  if (!selection.ok) throw new Error(selection.error);
  if (selection.pages.length > 500) throw new Error('Choose up to 500 pages for each export.');

  const plans = new Map<number, PagePlan>();
  const redrawn: number[] = [];
  const rasterized: number[] = [];
  let droppedAnnotations = 0;
  for (const index of selection.pages) {
    const page = doc.getPage(index);
    const box = visibleBox(page);
    const rotation = normalizeRotation(page.getRotation().angle);
    const plan = planPage(viewSize(box, rotation), options);
    plans.set(index, plan);
    const clip = viewRectToUser(box, rotation, plan.clip);

    if (options.kind === 'crop') {
      const { x, y, width, height } = clip;
      page.setMediaBox(x, y, width, height);
      page.setCropBox(x, y, width, height);
      for (const key of ['BleedBox', 'TrimBox', 'ArtBox']) page.node.delete(PDFName.of(key));
      continue;
    }

    droppedAnnotations += page.node.lookupMaybe(PDFName.of('Annots'), PDFArray)?.size() ?? 0;
    if (decodable(page) || !rasterize) {
      const embedded = await doc.embedPage(page, { left: clip.x, bottom: clip.y, right: clip.x + clip.width, top: clip.y + clip.height });
      const out = viewSize({ x: 0, y: 0, width: plan.width, height: plan.height }, rotation);
      const target = viewRectToUser({ x: 0, y: 0, width: out.width, height: out.height }, rotation, plan.content);
      const next = doc.insertPage(index, [out.width, out.height]);
      next.drawPage(embedded, { x: target.x, y: target.y, xScale: plan.scale, yScale: plan.scale });
      next.setRotation(degrees(rotation));
      redrawn.push(index);
    } else {
      // The raster is already in shown orientation, so the new page is unrotated.
      const image = await doc.embedPng(await rasterize!(index, plan.clip, plan.scale));
      const next = doc.insertPage(index, [plan.width, plan.height]);
      const { x, y, width, height } = plan.content;
      next.drawImage(image, { x, y: plan.height - y - height, width, height });
      rasterized.push(index);
    }
    doc.removePage(index + 1);
  }
  return { bytes: await doc.save(), plans, redrawn, rasterized, droppedAnnotations };
}

async function pageText(pdf: PDFDocumentProxy, number: number) {
  const page = await pdf.getPage(number);
  const { items } = await page.getTextContent();
  page.cleanup();
  return items.map((item) => ('str' in item ? item.str : '')).join('').normalize('NFC').replace(/\s+/gu, '');
}

function retainsText(source: string, output: string) {
  // The reader can extract additional characters after the page bounds change.
  let position = -1;
  for (const character of source) {
    position = output.indexOf(character, position + 1);
    if (position < 0) return false;
  }
  return true;
}

/**
 * Checks an exported PDF reopened by PDF.js: same page count, every changed page at its planned
 * shown size, untouched pages at their old size, and redrawn pages still carrying their text.
 */
export async function verifyLayout(source: PDFDocumentProxy, output: PDFDocumentProxy, result: Pick<LayoutResult, 'plans' | 'redrawn'>) {
  if (output.numPages !== source.numPages) throw new Error(`The exported PDF has ${output.numPages} pages instead of ${source.numPages}.`);
  for (let number = 1; number <= output.numPages; number++) {
    const plan = result.plans.get(number - 1);
    const [before, after] = await Promise.all([source.getPage(number), output.getPage(number)]);
    const expected = plan ?? before.getViewport({ scale: 1 });
    const actual = after.getViewport({ scale: 1 });
    before.cleanup();
    after.cleanup();
    if (Math.abs(actual.width - expected.width) > 0.5 || Math.abs(actual.height - expected.height) > 0.5) {
      throw new Error(`Page ${number} exported at ${actual.width.toFixed(1)} × ${actual.height.toFixed(1)} pt instead of ${expected.width.toFixed(1)} × ${expected.height.toFixed(1)} pt.`);
    }
    if (result.redrawn.includes(number - 1) && !retainsText(await pageText(source, number), await pageText(output, number))) {
      throw new Error(`Page ${number} lost its text while being laid out.`);
    }
  }
}

/** Browser export: lay out, rasterize only pages that need it, then reopen and verify the file. */
export async function exportLayout(bytes: Uint8Array, source: PDFDocumentProxy, options: LayoutOptions, range: string) {
  const { openPdf, renderPdfPage } = await import('./reader');
  const rasterize: Rasterize = async (index, clip, scale) => {
    const page = await source.getPage(index + 1);
    const resolution = Math.min(3, Math.max(1, 2 * scale), 4096 / Math.max(clip.width, clip.height));
    const canvas = await renderPdfPage(page, resolution);
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(clip.width * resolution));
    out.height = Math.max(1, Math.round(clip.height * resolution));
    out.getContext('2d')!.drawImage(canvas, clip.x * resolution, clip.y * resolution, out.width, out.height, 0, 0, out.width, out.height);
    canvas.width = canvas.height = 0;
    page.cleanup();
    const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png'));
    out.width = out.height = 0;
    if (!blob) throw new Error('A PDF page could not be rendered.');
    return new Uint8Array(await blob.arrayBuffer());
  };
  const result = await layoutPdf(bytes, options, range, rasterize);
  const reopened = await openPdf(result.bytes);
  try {
    await verifyLayout(source, reopened, result);
  } finally {
    await reopened.loadingTask.destroy();
  }
  return result;
}
