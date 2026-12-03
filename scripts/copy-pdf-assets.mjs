import { cp, mkdir } from 'node:fs/promises';

const pdfAssets = 'public/wasm/pdf';
await mkdir(pdfAssets, { recursive: true });

const assets = [
  ['pdfjs-dist/legacy/build/pdf.worker.min.mjs', 'pdf.worker.mjs'],
  ['pdfjs-dist/cmaps', 'cmaps'],
  ['pdfjs-dist/iccs', 'iccs'],
  ['pdfjs-dist/standard_fonts', 'standard_fonts'],
  ['pdfjs-dist/wasm', 'wasm'],
  ['@neslinesli93/qpdf-wasm/dist/qpdf.js', 'qpdf.js'],
  ['@neslinesli93/qpdf-wasm/dist/qpdf.wasm', 'qpdf.wasm'],
];

await Promise.all(assets.map(([source, destination]) =>
  cp(`node_modules/${source}`, `${pdfAssets}/${destination}`, { recursive: true }),
));
