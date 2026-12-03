import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';

const assets = '/wasm/pdf/';

export async function openPdf(file: Blob | Uint8Array, password?: string): Promise<PDFDocumentProxy> {
  if ((file instanceof Blob ? file.size : file.byteLength) > 100 * 1024 * 1024) {
    throw new Error('Choose a PDF of 100 MB or less.');
  }

  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = `${assets}pdf.worker.mjs`;
  const task = pdfjs.getDocument({
    data: file instanceof Blob ? await file.arrayBuffer() : file.slice(),
    password,
    cMapUrl: `${assets}cmaps/`,
    cMapPacked: true,
    iccUrl: `${assets}iccs/`,
    standardFontDataUrl: `${assets}standard_fonts/`,
    wasmUrl: `${assets}wasm/`,
    enableXfa: false,
    stopAtErrors: true,
    canvasMaxAreaInBytes: 128 * 1024 * 1024,
  });
  try {
    return await task.promise;
  } catch (error) {
    await task.destroy();
    throw error;
  }
}

export async function renderPdfPage(page: PDFPageProxy, scale: number): Promise<HTMLCanvasElement> {
  const viewport = page.getViewport({ scale });
  const width = Math.ceil(viewport.width);
  const height = Math.ceil(viewport.height);
  if (width < 1 || height < 1 || width > 8192 || height > 8192 || width * height > 32_000_000) {
    throw new Error('This page is too large to render. Choose a lower resolution.');
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  await page.render({ canvas, viewport, background: '#fff' }).promise;
  return canvas;
}
