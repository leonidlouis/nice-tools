'use client';

import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { Download, Loader2, Trash2 } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { DropZone } from '@/components/drop-zone';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { downloadBlob } from '@/lib/download';
import { baseName } from '@/lib/image-engine';
import type { Redaction } from '@/lib/pdf/redaction';
import { panel, stage } from '@/components/workbench';

type Point = { x: number; y: number };
type Settings = { x: string; y: string; width: string; height: string };
const emptySettings: Settings = { x: '10', y: '10', width: '20', height: '10' };
const labels = { x: 'Left (%)', y: 'Top (%)', width: 'Width (%)', height: 'Height (%)' } as const;
const axes = ['x', 'y', 'width', 'height'] as const;

function pointerPosition(event: PointerEvent<HTMLDivElement>): Point {
  const bounds = event.currentTarget.getBoundingClientRect();
  const clamp = (value: number) => Math.max(0, Math.min(1, value));
  return { x: clamp((event.clientX - bounds.x) / bounds.width), y: clamp((event.clientY - bounds.y) / bounds.height) };
}

function rectangle(page: number, start: Point, end: Point): Redaction {
  return { page, x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), width: Math.abs(start.x - end.x), height: Math.abs(start.y - end.y) };
}

export function PdfRedactionWorkspace() {
  const id = useId();
  const [source, setSource] = useState<{ name: string; pdf: PDFDocumentProxy } | null>(null);
  const [page, setPage] = useState(1);
  const [preview, setPreview] = useState<{ url: string; page: number; pdf: PDFDocumentProxy } | null>(null);
  const [masks, setMasks] = useState<Redaction[]>([]);
  const [draft, setDraft] = useState<Redaction | null>(null);
  const [settings, setSettings] = useState(emptySettings);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [output, setOutput] = useState<Blob | null>(null);
  const start = useRef<Point | null>(null);

  useEffect(() => () => { if (source) void source.pdf.loadingTask.destroy(); }, [source]);
  useEffect(() => {
    if (!source) return;
    let active = true;
    let url: string | undefined;
    void (async () => {
      const { renderPdfPage } = await import('@/lib/pdf/reader');
      const pdfPage = await source.pdf.getPage(page);
      const viewport = pdfPage.getViewport({ scale: 1 });
      const canvas = await renderPdfPage(pdfPage, Math.min(1.4, 1000 / Math.max(viewport.width, viewport.height)));
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve));
      if (active && blob) {
        url = URL.createObjectURL(blob);
        setPreview({ url, page, pdf: source.pdf });
      }
    })().catch(() => { if (active) setError('The selected page could not be displayed.'); });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [source, page]);

  async function open(file: File) {
    setBusy(true);
    setError('');
    setOutput(null);
    try {
      const { openPdf } = await import('@/lib/pdf/reader');
      const pdf = await openPdf(file);
      if (pdf.numPages > 50) {
        await pdf.loadingTask.destroy();
        throw new Error('Choose a PDF with up to 50 pages.');
      }
      setSource({ name: file.name, pdf });
      setMasks([]);
      setPage(1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'This PDF could not be opened.');
    } finally {
      setBusy(false);
    }
  }

  function add(mask: Redaction) {
    if (mask.x + mask.width > 1.0000001 || mask.y + mask.height > 1.0000001 ||
        !axes.every(axis => Number.isFinite(mask[axis]) && mask[axis] >= 0) || mask.width <= 0 || mask.height <= 0) {
      setError('The rectangle must have a positive size and fit inside the page.');
      return;
    }
    setMasks(previous => [...previous, mask]);
    setOutput(null);
    setError('');
  }

  async function redact() {
    if (!source || !masks.length) return;
    setBusy(true);
    setError('');
    setOutput(null);
    try {
      const { redactPdf } = await import('@/lib/pdf/redaction');
      const bytes = await redactPdf(source.pdf, masks);
      setOutput(new Blob([bytes.slice()], { type: 'application/pdf' }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The PDF could not be redacted.');
    } finally {
      setBusy(false);
    }
  }

  const visible = preview?.page === page && preview.pdf === source?.pdf ? preview : null;
  const pageMasks = masks.filter(mask => mask.page === page);

  return (
    <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
      <div className={`flex min-w-0 flex-col gap-4 ${panel}`}>
        <DropZone
          inputId={`${id}-file`} accept=".pdf,application/pdf" validator={() => true} multiple={false}
          instructionText="Choose a PDF" descriptionText="Up to 50 pages and 100 MB" className="min-h-32" disabled={busy}
          onFilesAdded={files => { if (files[0]) void open(files[0]); }}
        />
        {source && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="basis-full break-all text-sm">{source.name}</span>
              <Button variant="outline" size="sm" disabled={page <= 1 || busy} onClick={() => setPage(page - 1)}>Previous page</Button>
              <span className="text-sm">Page {page} of {source.pdf.numPages}</span>
              <Button variant="outline" size="sm" disabled={page >= source.pdf.numPages || busy} onClick={() => setPage(page + 1)}>Next page</Button>
            </div>
            <form className="grid gap-2" onSubmit={event => {
              event.preventDefault();
              add({ page, x: Number(settings.x) / 100, y: Number(settings.y) / 100, width: Number(settings.width) / 100, height: Number(settings.height) / 100 });
            }}>
              <div className="grid grid-cols-2 gap-2">
                {axes.map(axis => (
                  <div className="grid gap-1.5" key={axis}>
                    <Label htmlFor={`${id}-${axis}`}>{labels[axis]}</Label>
                    <Input id={`${id}-${axis}`} disabled={busy} min="0" max="100" step="0.1" type="number" required value={settings[axis]}
                      onChange={event => setSettings(previous => ({ ...previous, [axis]: event.target.value }))} />
                  </div>
                ))}
              </div>
              <Button type="submit" variant="outline" disabled={busy} className="justify-self-start">Add rectangle</Button>
            </form>
            {!!masks.length && (
              <ul aria-label="Redaction rectangles" className="space-y-1 text-xs">
                {masks.map((mask, index) => (
                  <li key={index} className="flex items-center justify-between gap-2 border-b py-1">
                    <span>Page {mask.page} · {Math.round(mask.x * 100)}%, {Math.round(mask.y * 100)}%</span>
                    <Button variant="ghost" size="icon-sm" aria-label={`Remove rectangle ${index + 1}`} disabled={busy}
                      onClick={() => { setMasks(current => current.filter((_, i) => i !== index)); setOutput(null); }}><Trash2 /></Button>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">The export converts every page to an image and removes selectable text, annotations, attachments, and document metadata.</p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy || !masks.length} onClick={() => void redact()}>
                {busy && <Loader2 className="animate-spin" />}Redact and verify
              </Button>
              {output && <Button variant="outline" onClick={() => downloadBlob(output, `${baseName(source.name)}-redacted.pdf`)}><Download />Download verified PDF</Button>}
            </div>
          </>
        )}
        {error && <Alert role="alert" variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        <p aria-live="polite" className="text-xs text-muted-foreground empty:sr-only">{output ? 'Verified that the exported PDF has no text layer or embedded attachments.' : ''}</p>
      </div>

      <section aria-label="PDF preview" className={`min-w-0 space-y-3 p-3 sm:p-4 ${stage}`}>
        <p className="text-xs text-on-chassis-muted">Drag on the page or enter a rectangle using percentages.</p>
        {visible && (
          <div className="relative mx-auto w-fit max-w-full touch-none cursor-crosshair select-none bg-white"
            onPointerDown={event => {
              if (busy || event.button !== 0) return;
              start.current = pointerPosition(event);
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={event => {
              if (start.current) setDraft(rectangle(page, start.current, pointerPosition(event)));
            }}
            onPointerUp={event => {
              if (!start.current) return;
              const mask = rectangle(page, start.current, pointerPosition(event));
              if (mask.width > 0.002 && mask.height > 0.002) add(mask);
              start.current = null;
              setDraft(null);
            }}
            onPointerCancel={() => { start.current = null; setDraft(null); }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={visible.url} alt={`PDF page ${page}`} draggable={false} className="block max-h-[44rem] w-auto max-w-full object-contain" />
            {[...pageMasks, ...(draft ? [draft] : [])].map((mask, index) => (
              <div key={index} aria-hidden className="pointer-events-none absolute bg-black" style={{
                left: `${mask.x * 100}%`, top: `${mask.y * 100}%`, width: `${mask.width * 100}%`, height: `${mask.height * 100}%`,
              }} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
