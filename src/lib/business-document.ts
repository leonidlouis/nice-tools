import type { PDFPage, PDFFont } from 'pdf-lib';

export const DOCUMENT_KINDS = {
  'invoice-generator': { title: 'Invoice', from: 'From', to: 'Bill to', quantity: 'Quantity', date: 'Due date' },
  'receipt-generator': { title: 'Receipt', from: 'Seller', to: 'Received from', quantity: 'Quantity', date: 'Payment date' },
  'quote-generator': { title: 'Quote', from: 'Prepared by', to: 'Prepared for', quantity: 'Quantity', date: 'Valid until' },
  'bill-generator': { title: 'Bill', from: 'Provider', to: 'Bill to', quantity: 'Quantity', date: 'Due date' },
  'invoice-hours': { title: 'Hourly invoice', from: 'From', to: 'Bill to', quantity: 'Hours', date: 'Due date' },
  'purchase-order': { title: 'Purchase order', from: 'Buyer', to: 'Supplier', quantity: 'Quantity', date: 'Deliver by' },
} as const;

export const CURRENCIES = ['USD', 'IDR', 'SGD', 'EUR', 'GBP', 'AUD', 'CAD', 'JPY', 'INR'] as const;
export type Currency = typeof CURRENCIES[number];
export type BusinessKind = keyof typeof DOCUMENT_KINDS;
export type LineItem = { description: string; quantity: string; rate: string };
export type BusinessDocument = {
  kind: BusinessKind;
  currency: Currency;
  number: string;
  issued: string;
  date: string;
  from: string;
  to: string;
  terms: string;
  discount: string;
  tax: string;
  items: readonly LineItem[];
};

export function isBusinessKind(slug: string): slug is BusinessKind {
  return Object.hasOwn(DOCUMENT_KINDS, slug);
}

function moneyFormatter(currency: Currency) {
  return new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'code' });
}

function fixed(value: string, places: number, label: string) {
  const match = /^(\d{0,10})(?:\.(\d*))?$/.exec(value.trim());
  if (!match || (!match[1] && !match[2]) || (match[2]?.length ?? 0) > places) {
    throw new Error(`${label} must be a positive number or zero with up to ${places} decimal places.`);
  }
  return BigInt(`${match[1] || '0'}${(match[2] ?? '').padEnd(places, '0')}`);
}

const round = (numerator: bigint, denominator: bigint) => (numerator + denominator / BigInt(2)) / denominator;
const percentScale = BigInt(10_000);

export function calculateDocument(document: BusinessDocument) {
  const places = moneyFormatter(document.currency).resolvedOptions().maximumFractionDigits ?? 2;
  const lines = document.items.filter(item => item.description.trim() || item.rate.trim()).map((item, index) => {
    const quantity = fixed(item.quantity, 3, `Line ${index + 1} quantity`);
    const rate = fixed(item.rate || '0', places, `Line ${index + 1} rate`);
    return { ...item, description: item.description.trim() || 'Item', rate, amount: round(quantity * rate, BigInt(1000)) };
  });
  const subtotal = lines.reduce((sum, line) => sum + line.amount, BigInt(0));
  const discountRate = fixed(document.discount || '0', 2, 'Discount');
  const taxRate = fixed(document.tax || '0', 2, 'Tax');
  if (discountRate > percentScale || taxRate > percentScale) throw new Error('Tax and discount must be between 0% and 100%.');
  const discount = round(subtotal * discountRate, percentScale);
  const tax = round((subtotal - discount) * taxRate, percentScale);
  return { lines, subtotal, discount, tax, total: subtotal - discount + tax };
}

export function formatMoney(value: bigint, currency: Currency) {
  const formatter = moneyFormatter(currency);
  const places = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  const scale = BigInt(10) ** BigInt(places);
  const fraction = String(value % scale).padStart(places, '0');
  return formatter.formatToParts(value / scale).map(part => part.type === 'fraction' ? fraction : part.value).join('').replace(/\u00a0/g, ' ');
}

type FontSize = { font: PDFFont; size: number };

function measure(text: string, { font, size }: FontSize) {
  try {
    return font.widthOfTextAtSize(text, size);
  } catch {
    const context = window.document.createElement('canvas').getContext('2d');
    if (!context) throw new Error('The document font could not be loaded.');
    context.font = `${size}px Arial, sans-serif`;
    return context.measureText(text).width;
  }
}

function wrap(text: string, width: number, style: FontSize) {
  const result: string[] = [];
  for (const line of text.split(/\r\n?|\n/g)) {
    let current = '';
    for (const word of line.match(/\S+\s*|\s+/g) ?? []) {
      if (current.trim() && measure(current + word, style) > width) {
        result.push(current.trimEnd());
        current = '';
      }
      if (measure(word, style) <= width) {
        current += word;
      } else {
        for (const character of word) {
          if (current && measure(current + character, style) > width) {
            result.push(current.trimEnd());
            current = '';
          }
          current += character;
        }
      }
    }
    result.push(current.trimEnd());
  }
  return result;
}

export async function createBusinessPdf(details: BusinessDocument) {
  if (!details.from.trim() || !details.to.trim()) throw new Error('Enter both parties before exporting.');
  const amounts = calculateDocument(details);
  if (!amounts.lines.length) throw new Error('Enter at least one line item.');

  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const kind = DOCUMENT_KINDS[details.kind];
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.10, 0.16, 0.17);
  const muted = rgb(0.34, 0.40, 0.41);
  const accent = rgb(0.02, 0.37, 0.35);
  const tint = rgb(0.91, 0.96, 0.95);
  const a4: [number, number] = [595.28, 841.89];
  const margin = 48;
  const right = a4[0] - margin;
  const bodyStyle: FontSize = { font: normal, size: 10 };
  let page: PDFPage = pdf.addPage(a4);
  let y = a4[1] - margin;

  async function line(text: string, x: number, baseline: number, style = bodyStyle, color = ink) {
    if (!text) return;
    const { font, size } = style;
    try {
      page.drawText(text, { x, y: baseline, font, size, color });
    } catch {
      const canvas = window.document.createElement('canvas');
      const width = Math.ceil(measure(text, style)) + 4;
      canvas.width = width * 3;
      canvas.height = Math.ceil(size * 5);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('The document font could not be rendered.');
      context.scale(3, 3);
      context.font = `${size}px Arial, sans-serif`;
      context.fillStyle = '#19292b';
      context.fillText(text, 0, size);
      const image = await pdf.embedPng(canvas.toDataURL());
      page.drawImage(image, { x, y: baseline - canvas.height / 3 + size, width, height: canvas.height / 3 });
    }
  }

  async function section(text: string, width = right - margin, style = bodyStyle) {
    for (const value of wrap(text, width, style)) {
      if (y < margin + 20) newPage();
      await line(value, margin, y, style);
      y -= 15;
    }
  }

  function newPage() {
    page = pdf.addPage(a4);
    y = a4[1] - margin;
  }

  async function column(text: string, end: number, baseline: number, style = bodyStyle, maxWidth = 98) {
    const scale = Math.min(1, maxWidth / measure(text, style));
    const fitted = { ...style, size: style.size * scale };
    await line(text, end - measure(text, fitted), baseline, fitted);
  }

  async function tableHeader() {
    const textStyle = { font: bold, size: 9 };
    page.drawRectangle({ x: margin - 6, y: y - 7, width: right - margin + 12, height: 22, color: tint });
    await line('Description', margin, y, textStyle, accent);
    await column(kind.quantity, 345, y, textStyle);
    await column('Rate', 435, y, textStyle);
    await column('Amount', right, y, textStyle);
    y -= 25;
  }

  pdf.setTitle(kind.title);
  await line(kind.title, margin, y, { font: bold, size: 29 }, accent);
  y -= 26;
  await section([details.number && `No. ${details.number}`, details.issued && `Issued ${details.issued}`, details.date && `${kind.date} ${details.date}`].filter(Boolean).join('   |   '));
  y -= 14;
  await section(kind.from, undefined, { font: bold, size: 11 });
  await section(details.from);
  y -= 8;
  await section(kind.to, undefined, { font: bold, size: 11 });
  await section(details.to);
  y -= 22;

  const money = (value: bigint) => formatMoney(value, details.currency);
  if (y < margin + 60) newPage();
  await tableHeader();
  for (const item of amounts.lines) {
    const description = wrap(item.description, 245, bodyStyle);
    if (y - description.length * 14 < margin + 20) {
      newPage();
      await tableHeader();
    }
    await column(item.quantity, 345, y, bodyStyle, 44);
    await column(money(item.rate), 435, y, bodyStyle, 82);
    await column(money(item.amount), right, y);
    for (const text of description) {
      if (y < margin + 20) {
        newPage();
        await tableHeader();
      }
      await line(text, margin, y);
      y -= 14;
    }
    page.drawLine({ start: { x: margin, y: y + 5 }, end: { x: right, y: y + 5 }, thickness: 0.4, color: tint });
    y -= 8;
  }

  if (y < margin + 100) newPage();
  y -= 12;
  const totals = [
    ['Subtotal', money(amounts.subtotal)],
    ['Discount', `${amounts.discount > BigInt(0) ? '-' : ''}${money(amounts.discount)}`],
    ['Tax', money(amounts.tax)],
    [details.kind === 'receipt-generator' ? 'Total paid' : 'Total', money(amounts.total)],
  ];
  for (const [index, [label, value]] of totals.entries()) {
    await line(label, 370, y, { font: index === 3 ? bold : normal, size: index === 3 ? 12 : 10 }, index === 3 ? accent : muted);
    await column(value, right, y, { font: index === 3 ? bold : normal, size: index === 3 ? 12 : 10 });
    y -= 18;
  }
  if (details.terms.trim()) {
    y -= 8;
    await section('Notes', undefined, { font: bold, size: 11 });
    await section(details.terms);
  }

  const pages = pdf.getPages();
  for (const [index, current] of pages.entries()) {
    current.drawText(`${index + 1} / ${pages.length}`, { x: right - 28, y: 25, size: 8, font: normal, color: muted });
  }
  const bytes = (await pdf.save()).slice();
  return { blob: new Blob([bytes], { type: 'application/pdf' }), pages: pages.length };
}
