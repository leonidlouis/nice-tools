import { openPdf, renderPdfPage } from './reader';
import type { PDFDocumentProxy } from 'pdfjs-dist';

export type Redaction = { page: number; x: number; y: number; width: number; height: number };

export async function redactPdf(source: PDFDocumentProxy, masks: readonly Redaction[]) {
  if (!masks.length) throw new Error('Draw at least one redaction rectangle.');
  if (source.numPages > 50) throw new Error('Redaction supports up to 50 pages per file.');
  if (masks.some(mask => !Number.isInteger(mask.page) || mask.page < 1 || mask.page > source.numPages ||
      !(mask.x >= 0 && mask.y >= 0 && mask.width > 0 && mask.height > 0 &&
        mask.x + mask.width <= 1.0000001 && mask.y + mask.height <= 1.0000001))) {
    throw new Error('Each redaction must cover part of an existing page and fit inside it.');
  }

  const { PDFDocument } = await import('pdf-lib');
  const output = await PDFDocument.create({ updateMetadata: false });
  for (let number = 1; number <= source.numPages; number++) {
    const page = await source.getPage(number);
    const size = page.getViewport({ scale: 1 });
    const canvas = await renderPdfPage(page, Math.min(2, 4096 / Math.max(size.width, size.height)));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('A PDF page could not be rendered.');
    context.fillStyle = '#000';
    for (const mask of masks.filter(mask => mask.page === number)) {
      const x = Math.floor(mask.x * canvas.width);
      const y = Math.floor(mask.y * canvas.height);
      const width = Math.ceil((mask.x + mask.width) * canvas.width) - x;
      const height = Math.ceil((mask.y + mask.height) * canvas.height) - y;
      context.fillRect(x, y, width, height);
    }
    const image = await output.embedPng(canvas.toDataURL('image/png'));
    output.addPage([size.width, size.height]).drawImage(image, { x: 0, y: 0, width: size.width, height: size.height });
    canvas.width = canvas.height = 0;
    page.cleanup();
  }

  const bytes = await output.save();
  await verifyRedactedPdf(bytes, source.numPages);
  return bytes;
}

async function verifyRedactedPdf(bytes: Uint8Array, expectedPages: number) {
  const reopened = await openPdf(bytes);
  try {
    const attachments = await reopened.getAttachments();
    const { metadata, info } = await reopened.getMetadata();
    const sourceMetadata = ['Title', 'Author', 'Subject', 'Creator', 'Keywords', 'CreationDate', 'ModDate'];
    if (reopened.numPages !== expectedPages || attachments || metadata || sourceMetadata.some(key => Reflect.has(info, key))) {
      throw new Error('The redacted PDF failed its metadata and attachment check.');
    }
    for (let number = 1; number <= reopened.numPages; number++) {
      const page = await reopened.getPage(number);
      const [{ items }, annotations] = await Promise.all([page.getTextContent(), page.getAnnotations()]);
      if (items.some(item => 'str' in item && item.str.length > 0) || annotations.length > 0) {
        throw new Error('The redacted PDF still contains text or annotations.');
      }
      page.cleanup();
    }
  } finally {
    await reopened.loadingTask.destroy();
  }
}
