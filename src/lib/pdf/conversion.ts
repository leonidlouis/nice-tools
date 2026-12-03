import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { PDFFont } from 'pdf-lib';
import { baseName, decodeImage, encodeCanvas, FORMAT_INFO, zipFiles, type RasterFormat } from '../image-engine';
import { parseRange } from './editor-pages';
import { renderPdfPage } from './reader';

export type PdfDownload = { name: string; blob: Blob };

export function pdfDownload(name: string, bytes: Uint8Array): PdfDownload {
  return { name, blob: new Blob([bytes.slice()], { type: 'application/pdf' }) };
}

export function textDownload(name: string, text: string): PdfDownload {
  return { name, blob: new Blob([text], { type: 'text/plain;charset=utf-8' }) };
}

function selectedPages(document: PDFDocumentProxy, range: string) {
  const selection = parseRange(range || 'all', document.numPages);
  if (!selection.ok) throw new Error(selection.error);
  if (selection.pages.length > 50) throw new Error('Select up to 50 pages for each export.');
  return selection.pages.map(index => index + 1);
}

async function pack(name: string, entries: PdfDownload[]) {
  if (entries.length === 1) return entries[0];
  return { name: `${name}.zip`, blob: await zipFiles(entries.map(entry => ({ path: entry.name, data: entry.blob }))) };
}

export async function renderPdfImages(pdf: PDFDocumentProxy, fileName: string, range: string, dpi: number, format: RasterFormat) {
  if (!Number.isInteger(dpi) || dpi < 36 || dpi > 300) throw new Error('Choose a resolution from 36 to 300 DPI.');
  const name = baseName(fileName);
  const entries: PdfDownload[] = [];
  for (const [index, number] of selectedPages(pdf, range).entries()) {
    const page = await pdf.getPage(number);
    const canvas = await renderPdfPage(page, dpi / 72);
    try {
      entries.push({
        name: `${name}-${index + 1}-page-${number}.${FORMAT_INFO[format].ext}`,
        blob: await encodeCanvas(canvas, format, 90),
      });
    } finally {
      canvas.width = canvas.height = 0;
      page.cleanup();
    }
  }
  return pack(`${name}-pages`, entries);
}

export async function extractPdfText(pdf: PDFDocumentProxy, range: string) {
  const pages: string[] = [];
  for (const number of selectedPages(pdf, range)) {
    const page = await pdf.getPage(number);
    const { items } = await page.getTextContent();
    pages.push(items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('').trim());
    page.cleanup();
  }
  return {
    text: pages.join('\n\n').trim(),
    emptyPages: pages.filter(page => !page).length,
    words: pages.join(' ').match(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}\p{N}]+)*/gu)?.length ?? 0,
  };
}

export async function extractPdfImages(pdf: PDFDocumentProxy, fileName: string, range: string) {
  const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const entries: PdfDownload[] = [];
  const name = baseName(fileName);
  const seen = new Set<string>();
  for (const number of new Set(selectedPages(pdf, range))) {
    const page = await pdf.getPage(number);
    const { fnArray, argsArray } = await page.getOperatorList({});
    for (let index = 0; index < fnArray.length; index++) {
      const op = fnArray[index];
      const data: unknown = argsArray[index]?.[0];
      let image: unknown = data;
      if (op === OPS.paintImageXObject || op === OPS.paintImageXObjectRepeat) {
        if (typeof data !== 'string') continue;
        const global = data.startsWith('g_');
        const key = global ? data : `${number}:${data}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const objects = global ? page.commonObjs : page.objs;
        image = await new Promise<unknown>((resolve, reject) => objects.get(data, resolve, reject));
      } else if (op !== OPS.paintInlineImageXObject) {
        continue;
      }
      const canvas = await embeddedImageCanvas(image);
      if (!canvas) continue;
      entries.push({ name: `${name}-image-${entries.length + 1}.png`, blob: await encodeCanvas(canvas, 'png', 100) });
      canvas.width = canvas.height = 0;
      if (entries.length > 100) throw new Error('Select a smaller page range to extract up to 100 images.');
    }
    page.cleanup();
  }
  if (!entries.length) throw new Error('No supported embedded images were found in these pages.');
  return pack(`${name}-images`, entries);
}

async function embeddedImageCanvas(image: unknown) {
  if (typeof image !== 'object' || image === null || !('width' in image) || !('height' in image)) return;
  const { width, height } = image;
  if (typeof width !== 'number' || typeof height !== 'number' || width < 1 || height < 1 ||
      width > 8192 || height > 8192 || width * height > 32_000_000) return;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return;
  if ('bitmap' in image && image.bitmap instanceof ImageBitmap) {
    context.drawImage(image.bitmap, 0, 0);
    return canvas;
  }
  if (!('data' in image) || !('kind' in image) || !(image.data instanceof Uint8Array || image.data instanceof Uint8ClampedArray)) return;
  const { ImageKind } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pixels = context.createImageData(width, height);
  if (image.kind === ImageKind.RGBA_32BPP) {
    pixels.data.set(image.data);
  } else if (image.kind === ImageKind.RGB_24BPP) {
    for (let index = 0; index < width * height; index++) {
      pixels.data.set(image.data.subarray(index * 3, index * 3 + 3), index * 4);
      pixels.data[index * 4 + 3] = 255;
    }
  } else if (image.kind === ImageKind.GRAYSCALE_1BPP) {
    const stride = Math.ceil(width / 8);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const value = (image.data[y * stride + Math.floor(x / 8)] & (0x80 >> (x % 8))) ? 255 : 0;
        pixels.data.set([value, value, value, 255], (y * width + x) * 4);
      }
    }
  } else {
    return;
  }
  context.putImageData(pixels, 0, 0);
  return canvas;
}

export async function imagesToPdf(files: readonly File[]) {
  if (!files.length || files.length > 50) throw new Error('Choose 1 to 50 images.');
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  for (const file of files) {
    const image = await decodeImage(file);
    try {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 4096 / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('The image canvas could not be created.');
      context.drawImage(image.source, 0, 0, canvas.width, canvas.height);
      const embedded = await pdf.embedPng(canvas.toDataURL('image/png'));
      const width = canvas.width * 0.75;
      const height = canvas.height * 0.75;
      pdf.addPage([width, height]).drawImage(embedded, { x: 0, y: 0, width, height });
      canvas.width = canvas.height = 0;
    } finally {
      image.close();
    }
  }
  return pdfDownload('images.pdf', await pdf.save());
}

type TextBlock = { text: string; size: number; kind: 'body' | 'heading' | 'code' };

async function textBlocks(input: string, markdown: boolean): Promise<TextBlock[]> {
  if (!markdown) return [{ text: input, size: 11, kind: 'body' }];
  const { renderMarkdown } = await import('../markdown-tool-actions');
  const template = document.createElement('template');
  template.innerHTML = renderMarkdown(input).html;
  return Array.from(template.content.children, element => {
    const text = element.textContent?.trim() ?? '';
    if (/^H[1-6]$/.test(element.tagName)) return { text, size: 22 - 2 * Number(element.tagName[1]), kind: 'heading' };
    if (element.tagName === 'PRE') return { text, size: 10, kind: 'code' };
    if (element instanceof HTMLOListElement || element instanceof HTMLUListElement) {
      const lines = Array.from(element.children, (item, index) => `${element.tagName === 'OL' ? `${index + 1}.` : '•'} ${item.textContent?.trim() ?? ''}`);
      return { text: lines.join('\n'), size: 11, kind: 'body' };
    }
    if (element instanceof HTMLTableElement) {
      return { text: Array.from(element.rows, row => Array.from(row.cells, cell => cell.textContent?.trim()).join(' | ')).join('\n'), size: 10, kind: 'code' };
    }
    return { text, size: 11, kind: 'body' };
  });
}

function wrapLine(line: string, font: PDFFont, size: number, width: number) {
  const lines: string[] = [];
  let run = '';
  for (const word of line.match(/\S+\s*|\s+/gu) ?? []) {
    if (font.widthOfTextAtSize(run + word, size) > width && run.trim()) {
      lines.push(run.trimEnd());
      run = '';
    }
    if (font.widthOfTextAtSize(word, size) <= width) {
      run += word;
      continue;
    }
    for (const character of word) {
      if (font.widthOfTextAtSize(run + character, size) > width) {
        lines.push(run.trimEnd());
        run = '';
      }
      run += character;
    }
  }
  lines.push(run.trimEnd());
  return lines;
}

export async function textToPdf(input: string, markdown: boolean) {
  if (!input.trim()) throw new Error('Enter text to export.');
  if (input.length > 100_000) throw new Error('Enter up to 100,000 characters.');
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const fonts = {
    body: await pdf.embedFont(StandardFonts.Helvetica),
    heading: await pdf.embedFont(StandardFonts.HelveticaBold),
    code: await pdf.embedFont(StandardFonts.Courier),
  };
  const size: [number, number] = [595.28, 841.89];
  const margin = 50;
  let page = pdf.addPage(size);
  let y = size[1] - margin;
  for (const block of await textBlocks(input, markdown)) {
    const { text, kind, size: fontSize } = block;
    const font = fonts[kind];
    const lineHeight = fontSize * 1.4;
    const physicalLines = text.replace(/\t/g, '    ').split(/\r?\n/);
    try {
      for (const line of physicalLines.flatMap(line => wrapLine(line, font, fontSize, size[0] - margin * 2))) {
        if (y < margin) {
          page = pdf.addPage(size);
          y = size[1] - margin;
        }
        if (line) page.drawText(line, { x: margin, y, font, size: fontSize });
        y -= lineHeight;
      }
    } catch {
      throw new Error('This PDF font supports Latin text and common punctuation. Replace unsupported characters to export.');
    }
    y -= lineHeight / 2;
  }
  return pdfDownload(markdown ? 'markdown.pdf' : 'text.pdf', await pdf.save());
}
