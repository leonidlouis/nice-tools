import { normalizeRotation } from './editor-pages';
import { MM, PAPER_SIZES, visibleBox } from './layout-tools';

export type ImpositionOptions = (
  | { kind: 'booklet' }
  | { kind: 'n-up'; grid: '2' | '4' | '6' | '9'; orientation: 'portrait' | 'landscape' }
) & { paper: 'a4' | 'letter' | 'a3' | 'legal'; marginMm: number; gapMm: number };

export function planImposition(pageCount: number, options: ImpositionOptions) {
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 500) {
    throw new Error('Choose a PDF with 1 to 500 pages.');
  }
  const paper = PAPER_SIZES[options.paper];
  const landscape = options.kind === 'booklet' || options.orientation === 'landscape';
  const { width, height } = landscape ? { width: paper.height, height: paper.width } : paper;
  const grids = { '2': [1, 2], '4': [2, 2], '6': [2, 3], '9': [3, 3] };
  const [portraitColumns, portraitRows] = grids[options.kind === 'booklet' ? '2' : options.grid];
  const columns = landscape ? portraitRows : portraitColumns;
  const rows = landscape ? portraitColumns : portraitRows;
  const margin = options.marginMm * MM;
  const gap = options.gapMm * MM;
  const cellWidth = (width - 2 * margin - (columns - 1) * gap) / columns;
  const cellHeight = (height - 2 * margin - (rows - 1) * gap) / rows;
  if (![margin, gap].every(value => Number.isFinite(value) && value >= 0) || cellWidth < 18 || cellHeight < 18) {
    throw new Error('Reduce the margins or spacing to leave room for the pages.');
  }

  const sides: (number | null)[][] = [];
  const slot = (page: number) => page <= pageCount ? page : null;
  if (options.kind === 'booklet') {
    const padded = Math.ceil(pageCount / 4) * 4;
    for (let offset = 0; offset < padded / 2; offset += 2) {
      sides.push([slot(padded - offset), slot(offset + 1)], [slot(offset + 2), slot(padded - offset - 1)]);
    }
  } else {
    const slots = columns * rows;
    for (let first = 1; first <= pageCount; first += slots) {
      sides.push(Array.from({ length: slots }, (_, index) => slot(first + index)));
    }
  }
  return { width, height, sides, columns, rows, margin, gap, cellWidth, cellHeight };
}

export async function imposePages(bytes: Uint8Array, options: ImpositionOptions) {
  const { PDFDocument, PDFName, degrees } = await import('pdf-lib');
  const source = await PDFDocument.load(bytes, { updateMetadata: false }).catch((cause: unknown) => {
    if (cause instanceof Error && /encrypt/i.test(cause.message)) {
      throw new Error('This PDF is password-protected. Unlock it first, then try again.');
    }
    throw new Error('This PDF could not be read for print layout.');
  });
  const plan = planImposition(source.getPageCount(), options);
  const out = await PDFDocument.create();
  for (const side of plan.sides) {
    const sheet = out.addPage([plan.width, plan.height]);
    for (const [index, number] of side.entries()) {
      if (number === null) continue;
      const page = source.getPage(number - 1);
      if (!page.node.Contents()) continue;
      page.node.delete(PDFName.of('Annots'));
      const box = visibleBox(page);
      const rotation = normalizeRotation(page.getRotation().angle);
      const turned = rotation === 90 || rotation === 270;
      const width = turned ? box.height : box.width;
      const height = turned ? box.width : box.height;
      const scale = Math.min(plan.cellWidth / width, plan.cellHeight / height);
      const w = width * scale;
      const h = height * scale;
      const col = index % plan.columns;
      const row = Math.floor(index / plan.columns);
      const left = plan.margin + col * (plan.cellWidth + plan.gap) + (plan.cellWidth - w) / 2;
      const bottom = plan.height - plan.margin - row * (plan.cellHeight + plan.gap) - (plan.cellHeight + h) / 2;
      const embedded = await out.embedPage(page, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height });
      sheet.drawPage(embedded, {
        x: rotation === 180 || rotation === 270 ? left + w : left,
        y: rotation === 90 || rotation === 180 ? bottom + h : bottom,
        xScale: scale,
        yScale: scale,
        rotate: degrees(-rotation),
      });
    }
  }
  return { bytes: await out.save(), plan };
}

export async function imposePdf(file: File, options: ImpositionOptions) {
  if (file.size > 100 * 1024 * 1024) throw new Error('Choose a PDF of 100 MB or less.');
  const { bytes, plan } = await imposePages(new Uint8Array(await file.arrayBuffer()), options);
  const { openPdf } = await import('./reader');
  const opened = await openPdf(bytes);
  try {
    if (opened.numPages !== plan.sides.length) throw new Error('The PDF has the wrong number of sheet sides.');
    for (let number = 1; number <= opened.numPages; number++) {
      const page = await opened.getPage(number);
      const { width, height } = page.getViewport({ scale: 1 });
      page.cleanup();
      if (Math.abs(width - plan.width) > 0.5 || Math.abs(height - plan.height) > 0.5) {
        throw new Error('An exported sheet has the wrong paper size.');
      }
    }
  } finally {
    await opened.loadingTask.destroy();
  }
  return {
    blob: new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }),
    sides: plan.sides.length,
    blankSlots: plan.sides.flat().filter(page => page === null).length,
  };
}
