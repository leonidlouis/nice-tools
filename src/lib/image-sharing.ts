import { decodeImage, encodeCanvas, sniffKind, verifyImage, type RasterFormat } from './image-engine';

export type MetadataCategory = 'EXIF' | 'XMP' | 'IPTC' | 'Color profile' | 'Text and comments' | 'Other embedded data';
export type ImageMetadata = { format: RasterFormat; categories: MetadataCategory[] };
export type VerifiedImage = ImageMetadata & { blob: Blob; verdict: 'cleaned' | 'already-clean'; width: number; height: number };

const pngDisplayChunks = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'sBIT', 'bKGD', 'pHYs', 'cICP']);
const webpDisplayChunks = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH']);

function textAt(bytes: Uint8Array, offset: number, length: number) {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

function* pngChunks(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset);
    const type = textAt(bytes, offset + 4, 4);
    const end = offset + 12 + length;
    if (end > bytes.length || (offset === 8 && type !== 'IHDR')) break;
    yield { type, offset, end, length };
    if (type === 'IEND' && length === 0) return;
    offset = end;
  }
  throw new Error('The PNG is incomplete or damaged.');
}

function inspectPng(bytes: Uint8Array, categories: Set<MetadataCategory>) {
  for (const { type, offset, end, length } of pngChunks(bytes)) {
    if (type === 'acTL') throw new Error('Animated PNG is outside the supported sharing formats.');
    if (type === 'eXIf') categories.add('EXIF');
    else if (type === 'iCCP') categories.add('Color profile');
    else if (['tEXt', 'zTXt', 'iTXt'].includes(type)) {
      categories.add(textAt(bytes, offset + 8, Math.min(18, length)) === 'XML:com.adobe.xmp\0' ? 'XMP' : 'Text and comments');
    } else if (!pngDisplayChunks.has(type)) categories.add('Other embedded data');
    if (type === 'IEND' && end !== bytes.length) categories.add('Other embedded data');
  }
}

function inspectWebp(bytes: Uint8Array, categories: Set<MetadataCategory>) {
  if (bytes.length < 20) throw new Error('The WebP is incomplete.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const limit = view.getUint32(4, true) + 8;
  if (limit > bytes.length || limit < 20) throw new Error('The WebP is incomplete or damaged.');
  if (limit !== bytes.length) categories.add('Other embedded data');
  let offset = 12;
  while (offset + 8 <= limit) {
    const type = textAt(bytes, offset, 4);
    const length = view.getUint32(offset + 4, true);
    const end = offset + 8 + length + (length % 2);
    if (end > limit) throw new Error('The WebP has a damaged chunk.');
    if (type === 'ANIM' || type === 'ANMF') throw new Error('Animated WebP is outside the supported sharing formats.');
    if (type === 'EXIF') categories.add('EXIF');
    else if (type === 'XMP ') categories.add('XMP');
    else if (type === 'ICCP') categories.add('Color profile');
    else if (!webpDisplayChunks.has(type)) categories.add('Other embedded data');
    offset = end;
  }
  if (offset !== limit) throw new Error('The WebP has an incomplete chunk.');
}

function inspectJpeg(bytes: Uint8Array, categories: Set<MetadataCategory>) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  let inScan = false;
  while (offset < bytes.length) {
    if (inScan) offset = bytes.indexOf(0xff, offset);
    if (offset < 0 || bytes[offset] !== 0xff) break;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (inScan && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue;
    if (marker === 0xd9) {
      if (offset !== bytes.length) categories.add('Other embedded data');
      return;
    }
    if (offset + 2 > bytes.length) break;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > bytes.length) break;
    const payload = offset + 2;
    if (marker === 0xe1) {
      if (textAt(bytes, payload, 6) === 'Exif\0\0') categories.add('EXIF');
      else if (textAt(bytes, payload, Math.min(length - 2, 23)) === 'http://ns.adobe.com/xap') categories.add('XMP');
      else categories.add('Other embedded data');
    } else if (marker === 0xe2 && textAt(bytes, payload, 12) === 'ICC_PROFILE\0') categories.add('Color profile');
    else if (marker === 0xed) categories.add('IPTC');
    else if (marker === 0xfe) categories.add('Text and comments');
    else if (marker >= 0xe0 && marker <= 0xef) {
      const jfif = marker === 0xe0 && length === 16 && textAt(bytes, payload, 5) === 'JFIF\0';
      const adobe = marker === 0xee && length === 14 && textAt(bytes, payload, 5) === 'Adobe';
      if (!jfif && !adobe) categories.add('Other embedded data');
    }
    inScan = marker === 0xda;
    offset += length;
  }
  throw new Error('The JPEG is incomplete or damaged.');
}

export async function inspectImageMetadata(file: Blob): Promise<ImageMetadata> {
  if (file.size > 32 * 1024 * 1024) throw new Error('Choose an image of 32 MB or less.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const format = sniffKind(bytes);
  const categories = new Set<MetadataCategory>();
  if (format === 'png') inspectPng(bytes, categories);
  else if (format === 'webp') inspectWebp(bytes, categories);
  else if (format === 'jpeg') inspectJpeg(bytes, categories);
  else throw new Error('Choose a JPEG, PNG, or WebP image.');
  return { format, categories: [...categories].sort() };
}

export async function verifyRasterMetadata(blob: Blob): Promise<Blob> {
  const metadata = await inspectImageMetadata(blob);
  if (!metadata.categories.length) return blob;
  // Some browsers put a color profile in a freshly encoded PNG.
  if (metadata.format === 'png') {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const parts = [bytes.subarray(0, 8)];
    for (const { type, offset, end } of pngChunks(bytes)) {
      if (pngDisplayChunks.has(type)) parts.push(bytes.subarray(offset, end));
    }
    const clean = new Blob(parts, { type: 'image/png' });
    if (!(await inspectImageMetadata(clean)).categories.length) return clean;
  }
  throw new Error('The exported bytes failed metadata verification.');
}

export async function verifyShareImage(file: File): Promise<VerifiedImage> {
  const report = await inspectImageMetadata(file);
  const image = await decodeImage(file);
  try {
    if (image.width * image.height > 32_000_000 || Math.max(image.width, image.height) > 8192) {
      throw new Error('Choose an image under 32 megapixels with both sides at most 8,192 pixels.');
    }
    let blob: Blob = file;
    if (report.categories.length) {
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('The image canvas could not be created.');
      context.drawImage(image.source, 0, 0);
      try {
        blob = await verifyRasterMetadata(await encodeCanvas(canvas, report.format, 95));
      } finally {
        canvas.width = canvas.height = 0;
      }
    }
    const [metadata, size] = await Promise.all([inspectImageMetadata(blob), verifyImage(blob, report.format)]);
    if (metadata.categories.length || metadata.format !== report.format || size.width !== image.width || size.height !== image.height) {
      throw new Error('The exported bytes failed verification.');
    }
    return { ...report, ...size, blob, verdict: report.categories.length ? 'cleaned' : 'already-clean' };
  } finally {
    image.close();
  }
}
