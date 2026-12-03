import { normalizeRotation, viewSize, type PageBox } from './editor-pages';
import { readPdfFonts, type FontInfo } from './fonts';
import { ptToMm } from './layout-tools';

export type PrintFacts = {
  pages: {
    number: number;
    trimWidthMm: number;
    trimHeightMm: number;
    rotation: number;
    explicitTrim: boolean;
    explicitBleed: boolean;
    bleedMm: { top: number; right: number; bottom: number; left: number };
    boxesOutsideMedia: string[];
    trimOutsideBleed: boolean;
  }[];
  fonts: FontInfo[];
  outputIntents: { subtype: string; name: string; embeddedProfile: boolean }[];
};

export type PreflightOptions = { requiredBleedMm: number; requireOutputIntent: boolean };
export type PrintFinding = { code: string; severity: 'error' | 'warning' | 'info'; message: string; pages: number[] };

const BOX_TOLERANCE_MM = 0.01;
const right = (box: PageBox) => box.x + box.width;
const top = (box: PageBox) => box.y + box.height;
const validBox = (box: PageBox) => [box.x, box.y, box.width, box.height].every(Number.isFinite) && box.width > 0 && box.height > 0;
const edgesMm = (outer: PageBox, inner: PageBox) =>
  [top(outer) - top(inner), right(outer) - right(inner), inner.y - outer.y, inner.x - outer.x].map(ptToMm);

export async function readPrintFacts(file: File): Promise<PrintFacts> {
  if (!file.size || file.size > 100 * 1024 * 1024) throw new Error('Choose a PDF between 1 byte and 100 MB.');
  const { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFStream, PDFString } = await import('pdf-lib');
  const doc = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false }).catch((cause: unknown) => {
    if (cause instanceof Error && /encrypt/i.test(cause.message)) throw new Error('Unlock the password-protected PDF before running preflight.');
    throw new Error('This PDF could not be read.');
  });
  if (doc.getPageCount() < 1 || doc.getPageCount() > 500) throw new Error('Choose a PDF with 1 to 500 pages.');

  const pages = doc.getPages().map((page, index) => {
    const media = page.getMediaBox();
    const trim = page.getTrimBox();
    const bleed = page.getBleedBox();
    const rotation = normalizeRotation(page.getRotation().angle);
    const scale = page.node.lookupMaybe(PDFName.of('UserUnit'), PDFNumber)?.asNumber() ?? 1;
    const unit = Number.isFinite(scale) && scale > 0 ? scale : 1;
    const trimSize = viewSize(trim, rotation);
    const edges = edgesMm(bleed, trim).map(edge => edge * unit);
    const offset = rotation / 90;
    const edgeAt = (index: number) => edges[(index - offset + 4) % 4];
    const boxesOutsideMedia = Object.entries({ MediaBox: media, CropBox: page.getCropBox(), BleedBox: bleed, TrimBox: trim })
      .filter(([, box]) => !validBox(box) || edgesMm(media, box).some(edge => edge * unit < -BOX_TOLERANCE_MM))
      .map(([box]) => box);
    return {
      number: index + 1,
      trimWidthMm: ptToMm(trimSize.width * unit),
      trimHeightMm: ptToMm(trimSize.height * unit),
      rotation,
      explicitTrim: page.node.has(PDFName.of('TrimBox')),
      explicitBleed: page.node.has(PDFName.of('BleedBox')),
      bleedMm: { top: edgeAt(0), right: edgeAt(1), bottom: edgeAt(2), left: edgeAt(3) },
      boxesOutsideMedia,
      trimOutsideBleed: edges.some(edge => edge < -BOX_TOLERANCE_MM),
    };
  });
  const text = (value: unknown) => value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : '';
  const intents = doc.catalog.lookupMaybe(PDFName.of('OutputIntents'), PDFArray);
  const outputIntents = intents?.asArray().flatMap(ref => {
    const intent = doc.context.lookup(ref);
    if (!(intent instanceof PDFDict)) return [];
    const subtype = intent.lookup(PDFName.of('S'));
    const name = text(intent.lookup(PDFName.of('OutputConditionIdentifier'))) || text(intent.lookup(PDFName.of('Info')));
    return [{
      subtype: subtype instanceof PDFName ? subtype.decodeText() : '',
      name: name || 'Unnamed output intent',
      embeddedProfile: intent.lookup(PDFName.of('DestOutputProfile')) instanceof PDFStream,
    }];
  }) ?? [];

  const { fonts } = await readPdfFonts(doc);
  return { pages, fonts: fonts.sort((a, b) => a.name.localeCompare(b.name)), outputIntents };
}

export function checkPrintFacts(facts: PrintFacts, options: PreflightOptions): PrintFinding[] {
  if (!Number.isFinite(options.requiredBleedMm) || options.requiredBleedMm < 0 || options.requiredBleedMm > 25) {
    throw new Error('Enter a required bleed between 0 and 25 mm.');
  }
  const { pages, fonts, outputIntents } = facts;
  const findings: PrintFinding[] = [];
  const checkPages = (code: string, severity: PrintFinding['severity'], message: string, predicate: (page: PrintFacts['pages'][number]) => boolean) => {
    const affected = pages.filter(predicate).map(page => page.number);
    if (affected.length) findings.push({ code, severity, message, pages: affected });
  };
  checkPages('page-box-geometry', 'error', 'A page box has invalid dimensions or extends outside the media box.', page => page.boxesOutsideMedia.length > 0);
  checkPages('trim-outside-bleed', 'error', 'The trim box extends outside the bleed box.', page => page.trimOutsideBleed);
  checkPages('missing-trim-box', 'info', 'No explicit trim box is set. The crop box supplies the trim size.', page => !page.explicitTrim);
  if (options.requiredBleedMm > 0) {
    checkPages('missing-bleed-box', 'warning', 'No explicit bleed box is set.', page => !page.explicitBleed);
    checkPages('insufficient-bleed', 'warning', `The bleed box gives less than ${options.requiredBleedMm} mm of bleed on at least one side.`,
      page => page.explicitBleed && Object.values(page.bleedMm).some(edge => edge + BOX_TOLERANCE_MM < options.requiredBleedMm));
  }
  const first = pages[0];
  if (first) {
    const sides = (page: typeof first) => [Math.min(page.trimWidthMm, page.trimHeightMm), Math.max(page.trimWidthMm, page.trimHeightMm)];
    const [short, long] = sides(first);
    checkPages('mixed-trim-sizes', 'warning', 'These pages have a different trim size from page 1.', page => {
      const [w, h] = sides(page);
      return Math.abs(w - short) > 0.5 || Math.abs(h - long) > 0.5;
    });
  }
  for (const font of fonts) {
    if (!font.embedded) findings.push({
      code: 'font-not-embedded', severity: 'warning', message: `${font.name} is referenced without an embedded font program.`, pages: font.pages,
    });
  }
  if (!outputIntents.length) findings.push({
    code: 'missing-output-intent', severity: options.requireOutputIntent ? 'error' : 'info',
    message: 'The document declares no output intent.', pages: [],
  });
  else if (!outputIntents.some(intent => intent.embeddedProfile)) findings.push({
    code: 'missing-output-profile', severity: 'warning',
    message: 'The declared output intents have no embedded ICC profile.', pages: [],
  });
  return findings;
}
