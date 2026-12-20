'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Download, Loader2, Play } from 'lucide-react';
import { DropZone } from '@/components/drop-zone';
import { Stat } from '@/components/image/shared';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { downloadBlob } from '@/lib/download';
import { baseName, formatBytes } from '@/lib/image-engine';
import { planImposition, type ImpositionOptions } from '@/lib/pdf/imposition';
import { ptToMm } from '@/lib/pdf/layout-tools';
import { panel, stage } from '@/components/workbench';

type Paper = ImpositionOptions['paper'];
type Grid = '2' | '4' | '6' | '9';
type Orientation = 'portrait' | 'landscape';
type Source = { file: File; pages: number };
type Output = { blob: Blob; name: string; summary: string; preview: string | null };

const PAPERS: Record<Paper, string> = { a4: 'A4', letter: 'US Letter', a3: 'A3', legal: 'US Legal' };
const GRIDS: Grid[] = ['2', '4', '6', '9'];

const message = (cause: unknown, fallback: string) => (cause instanceof Error && cause.message) || fallback;
const pct = (value: number, total: number) => `${(value / total) * 100}%`;
const dims = (w: number, h: number) => `${ptToMm(w).toFixed(0)} × ${ptToMm(h).toFixed(0)} mm`;

function sideLabel(booklet: boolean, index: number) {
  return booklet ? `Sheet ${Math.floor(index / 2) + 1} ${index % 2 ? 'back' : 'front'}` : `Page ${index + 1}`;
}

const slotText = (slots: (number | null)[]) => slots.map(page => page ?? '–').join(' · ');

/** Renders the first page of an exported PDF to an object URL. */
async function renderFirstPage(blob: Blob) {
  const { openPdf, renderPdfPage } = await import('@/lib/pdf/reader');
  const pdf = await openPdf(blob);
  try {
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 1 });
    const canvas = await renderPdfPage(page, Math.min(2, 1000 / Math.max(viewport.width, viewport.height)));
    const image = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve));
    canvas.width = canvas.height = 0;
    page.cleanup();
    return image ? URL.createObjectURL(image) : null;
  } finally {
    await pdf.loadingTask.destroy();
  }
}

/** N-up sheets or a folded booklet from one PDF, made on this device. */
export function PdfImpositionWorkspace({ slug }: { slug: string }) {
  const booklet = slug.includes('booklet');
  const id = useId();
  const [source, setSource] = useState<Source | null>(null);
  const [busy, setBusy] = useState<'' | 'reading' | 'exporting'>('');
  const [error, setError] = useState('');
  const [output, setOutput] = useState<Output | null>(null);
  const [paper, setPaper] = useState<Paper>('a4');
  const [grid, setGrid] = useState<Grid>('4');
  const [orientation, setOrientation] = useState<Orientation>('portrait');
  const [margin, setMargin] = useState('10');
  const [gap, setGap] = useState('5');
  const [side, setSide] = useState(0);

  useEffect(() => () => { if (output?.preview) URL.revokeObjectURL(output.preview); }, [output]);

  const options = useMemo((): ImpositionOptions | string => {
    const marginMm = Number(margin);
    const gapMm = Number(gap);
    if (margin.trim() === '' || !(marginMm >= 0)) return 'Enter the sheet margin in millimetres.';
    if (gap.trim() === '' || !(gapMm >= 0)) return 'Enter the gap between pages in millimetres.';
    const common = { paper, marginMm, gapMm };
    return booklet ? { kind: 'booklet', ...common } : { kind: 'n-up', grid, orientation, ...common };
  }, [booklet, paper, grid, orientation, margin, gap]);

  const plan = useMemo(() => {
    if (!source) return null;
    if (typeof options === 'string') return { error: options };
    try {
      return { plan: planImposition(source.pages, options) };
    } catch (cause) {
      return { error: message(cause, 'These settings do not fit the paper.') };
    }
  }, [source, options]);
  const layout = plan && 'plan' in plan ? plan.plan : null;
  const shown = layout ? Math.min(side, layout.sides.length - 1) : 0;

  function change<T>(set: (value: T) => void) {
    return (value: T) => { set(value); setOutput(null); };
  }

  async function open(file: File) {
    setBusy('reading');
    setError('');
    setOutput(null);
    setSource(null);
    setSide(0);
    try {
      const { openPdf } = await import('@/lib/pdf/reader');
      const pdf = await openPdf(file).catch((cause: unknown) => {
        if (cause instanceof Error && cause.name === 'PasswordException') throw new Error('This PDF is password-protected. Unlock it first, then try again.');
        throw new Error(message(cause, 'This file could not be opened as a PDF.'));
      });
      const pages = pdf.numPages;
      await pdf.loadingTask.destroy();
      setSource({ file, pages });
    } catch (cause) {
      setError(message(cause, 'This PDF could not be read.'));
    } finally {
      setBusy('');
    }
  }

  async function run() {
    if (!source || !layout || typeof options === 'string') return;
    setBusy('exporting');
    setError('');
    setOutput(null);
    try {
      const { imposePdf } = await import('@/lib/pdf/imposition');
      const result = await imposePdf(source.file, options);
      const preview = await renderFirstPage(result.blob).catch(() => null);
      const notes = [
        booklet ? `${result.sides / 2} ${result.sides === 2 ? 'sheet' : 'sheets'} printed on both sides` : `${result.sides} ${result.sides === 1 ? 'page' : 'pages'}`,
        `${PAPERS[paper]} ${dims(layout.width, layout.height)}`,
        result.blankSlots ? `${result.blankSlots} blank ${result.blankSlots === 1 ? 'slot' : 'slots'}` : 'no blank slots',
        formatBytes(result.blob.size),
      ];
      setOutput({
        blob: result.blob,
        name: `${baseName(source.file.name)}-${booklet ? 'booklet' : `${grid}-up`}.pdf`,
        summary: notes.join(' · '),
        preview,
      });
    } catch (cause) {
      setError(message(cause, 'The PDF could not be imposed.'));
    } finally {
      setBusy('');
    }
  }

  const numberInput = (key: string, label: string, value: string, set: (value: string) => void) => (
    <div className="grid gap-1.5">
      <Label htmlFor={`${id}-${key}`}>{label}</Label>
      <Input id={`${id}-${key}`} type="number" min="0" max="50" step="any" inputMode="decimal" value={value} onChange={event => change(set)(event.target.value)} />
    </div>
  );

  return (
    <form className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]" onSubmit={event => { event.preventDefault(); void run(); }}>
      <fieldset disabled={!!busy} className={`flex min-w-0 flex-col gap-4 ${panel}`}>
        <DropZone
          inputId={`${id}-file`}
          disabled={!!busy}
          accept=".pdf,application/pdf"
          validator={() => true}
          multiple={false}
          instructionText="Choose a PDF"
          descriptionText="Up to 100 MB and 500 pages · read on this device"
          className="min-h-32"
          onFilesAdded={files => { if (files[0]) void open(files[0]); }}
        />
        {source && (
          <p className="break-all text-sm">{source.file.name} · {formatBytes(source.file.size)} · {source.pages} {source.pages === 1 ? 'page' : 'pages'}</p>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-paper`}>{booklet ? 'Sheet size (unfolded)' : 'Sheet size'}</Label>
          <Select value={paper} disabled={!!busy} onValueChange={value => change(setPaper)(value as Paper)}>
            <SelectTrigger id={`${id}-paper`} className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(PAPERS) as Paper[]).map(key => <SelectItem key={key} value={key}>{PAPERS[key]}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {!booklet && (
          <>
            <div className="grid gap-1.5">
              <span className="text-sm font-medium">Pages per sheet</span>
              <ToggleGroup type="single" variant="outline" value={grid} onValueChange={value => value && change(setGrid)(value as Grid)} aria-label="Pages per sheet">
                {GRIDS.map(value => <ToggleGroupItem key={value} value={value}>{value}</ToggleGroupItem>)}
              </ToggleGroup>
            </div>
            <div className="grid gap-1.5">
              <span className="text-sm font-medium">Sheet orientation</span>
              <ToggleGroup type="single" variant="outline" value={orientation} onValueChange={value => value && change(setOrientation)(value as Orientation)} aria-label="Sheet orientation">
                <ToggleGroupItem value="portrait">Portrait</ToggleGroupItem>
                <ToggleGroupItem value="landscape">Landscape</ToggleGroupItem>
              </ToggleGroup>
            </div>
          </>
        )}
        <div className="grid grid-cols-2 gap-3">
          {numberInput('margin', 'Sheet margin (mm)', margin, setMargin)}
          {numberInput('gap', 'Gap between pages (mm)', gap, setGap)}
        </div>
        <div className="grid gap-1 text-xs text-muted-foreground">
          {booklet ? (
            <>
              <p>Pages are reordered so the printed stack folds in half into a booklet. Blank pages pad the end to a multiple of four.</p>
              <p>Print on both sides with <strong className="font-medium text-foreground">flip on short edge</strong>, then fold the stack in the middle.</p>
            </>
          ) : (
            <p>Pages are placed left to right, then top to bottom, each scaled to fit its cell and centred.</p>
          )}
          <p>Text and drawings stay vector. Links, form fields and comments are not carried into the new sheets.</p>
        </div>
        <Button type="submit" className="self-start" disabled={!!busy || !layout}>
          {busy === 'exporting' ? <Loader2 className="animate-spin" /> : <Play />}
          {busy === 'exporting' ? 'Working…' : booklet ? 'Make booklet' : `Make ${grid}-up PDF`}
        </Button>
      </fieldset>

      <section aria-label="Layout plan and result" className={`flex min-w-0 flex-col gap-3 ${panel}`}>
        <h2 className="text-sm font-semibold">Layout plan</h2>
        {busy === 'reading' && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Reading the PDF…</p>}
        {error && <Alert role="alert" variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        {plan && 'error' in plan && <p role="status" className="text-sm text-destructive">{plan.error}</p>}
        {!source && !busy && <p className="text-sm text-muted-foreground">Choose a PDF to see where each page lands.</p>}
        {layout && (
          <>
            <div className="flex items-center justify-between gap-2">
              <Button type="button" variant="outline" size="icon-sm" aria-label="Previous side" disabled={shown === 0} onClick={() => setSide(shown - 1)}><ChevronLeft /></Button>
              <p className="text-sm font-medium" aria-live="polite">{sideLabel(booklet, shown)} <span className="text-muted-foreground">of {layout.sides.length} {booklet ? 'sides' : 'pages'}</span></p>
              <Button type="button" variant="outline" size="icon-sm" aria-label="Next side" disabled={shown >= layout.sides.length - 1} onClick={() => setSide(shown + 1)}><ChevronRight /></Button>
            </div>
            <SheetPlan layout={layout} slots={layout.sides[shown]} label={sideLabel(booklet, shown)} />
            <dl className="grid grid-cols-3 gap-3" aria-label="Plan summary">
              <Stat label="Source pages" value={source!.pages} />
              <Stat label={booklet ? 'Sheets' : 'Output pages'} value={booklet ? layout.sides.length / 2 : layout.sides.length} />
              <Stat label="Blank slots" value={layout.sides.flat().filter(page => page === null).length} />
            </dl>
            <details className="rounded-md border text-xs">
              <summary className="cursor-pointer px-3 py-2 font-medium">Page order on every {booklet ? 'side' : 'page'}</summary>
              <ol className="max-h-64 overflow-auto border-t">
                {layout.sides.map((slots, index) => (
                  <li key={index}>
                    <button type="button" onClick={() => setSide(index)}
                      className={`flex w-full justify-between gap-3 px-3 py-1 text-left hover:bg-muted ${index === shown ? 'bg-muted font-medium' : ''}`}>
                      <span>{sideLabel(booklet, index)}</span><span className="font-mono">{slotText(slots)}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </details>
          </>
        )}
        {output && (
          <div className="flex flex-col gap-2 rounded-md border bg-surface-alt p-3">
            <p className="flex items-start gap-2 text-sm"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /><span className="break-all">{output.name}</span></p>
            <p aria-live="polite" className="text-xs text-muted-foreground">{output.summary}</p>
            {output.preview && (
              // eslint-disable-next-line @next/next/no-img-element -- local object URL
              <img src={output.preview} alt="First sheet of the exported PDF" className="mx-auto max-h-96 w-auto border border-frame bg-white" />
            )}
            <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => downloadBlob(output.blob, output.name)}><Download />Download PDF</Button>
          </div>
        )}
      </section>
    </form>
  );
}

/** One side of the output, drawn to scale with the page number in each slot. */
function SheetPlan({ layout, slots, label }: { layout: ReturnType<typeof planImposition>; slots: (number | null)[]; label: string }) {
  const { width, height, columns, margin, gap, cellWidth, cellHeight } = layout;
  return (
    <div className={`flex justify-center p-4 ${stage}`}>
      <div
        role="img"
        aria-label={`${label}: ${slots.map(page => (page === null ? 'blank' : `page ${page}`)).join(', ')}`}
        className="relative w-full max-w-md bg-white"
        style={{ aspectRatio: `${width} / ${height}` }}
        data-testid="imposition-plan"
      >
        {slots.map((page, index) => {
          const column = index % columns;
          const row = Math.floor(index / columns);
          return (
            <div
              key={index}
              className={`absolute flex items-center justify-center border font-mono text-sm ${page === null ? 'border-dashed border-zinc-300 text-zinc-400' : 'border-primary/60 bg-primary/10 text-zinc-900'}`}
              style={{
                left: pct(margin + column * (cellWidth + gap), width),
                top: pct(margin + row * (cellHeight + gap), height),
                width: pct(cellWidth, width),
                height: pct(cellHeight, height),
              }}
            >
              {page ?? 'blank'}
            </div>
          );
        })}
      </div>
    </div>
  );
}
