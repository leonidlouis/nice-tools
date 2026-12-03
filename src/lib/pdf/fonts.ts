import type { PDFDict as PDFDictT, PDFDocument } from 'pdf-lib';

export type FontInfo = { name: string; type: string; embedded: boolean; subset: boolean; pages: number[] };

export async function readPdfFonts(doc: PDFDocument) {
  const { PDFName, PDFDict, PDFArray, PDFRef, PDFStream } = await import('pdf-lib');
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
      if (file && doc.context.lookup(file) instanceof PDFStream) {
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
      if (font.pages.at(-1) !== pageNumber) font.pages.push(pageNumber);
    }
    const xobjects = resources.lookupMaybe(PDFName.of('XObject'), PDFDict);
    for (const [, value] of xobjects?.entries() ?? []) {
      const stream = doc.context.lookup(value);
      if (!(stream instanceof PDFStream) || name(stream.dict.get(PDFName.of('Subtype'))) !== 'Form') continue;
      if (visited.has(stream)) continue;
      visited.add(stream);
      walk(stream.dict.lookupMaybe(PDFName.of('Resources'), PDFDict), pageNumber, depth + 1);
    }
  };
  doc.getPages().forEach((page, index) => {
    visited.clear();
    walk(page.node.Resources(), index + 1, 0);
  });
  return { fonts: [...fonts.values()], fontFiles };
}
