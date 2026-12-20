'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { CheckCircle2, Download, Loader2, Play } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { DropZone } from '@/components/drop-zone';
import { Stat } from '@/components/image/shared';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { downloadBlob } from '@/lib/download';
import { baseName, formatBytes } from '@/lib/image-engine';
import {
  isPdfLayoutSlug,
  MM,
  PAPER_SIZES,
  planPage,
  ptToIn,
  ptToMm,
  sizeGroups,
  type LayoutOptions,
  type PageInfo,
  type PaperId,
  type PdfLayoutSlug,
  type PdfReport,
  type SizeCategory,
} from '@/lib/pdf/layout-tools';
import { panel, stage } from '@/components/workbench';

type Source = { file: File; bytes: Uint8Array; pdf: PDFDocumentProxy; pages: PageInfo[]; report: PdfReport | null };
type Output = { blob: Blob; name: string; summary: string };
type Side = 'top' | 'right' | 'bottom' | 'left';

const SIDES: Side[] = ['top', 'right', 'bottom', 'left'];
const LAYOUT: Partial<Record<PdfLayoutSlug, { action: string; suffix: string }>> = {
  'pdf-crop': { action: 'Crop pages', suffix: 'cropped' },
  'pdf-resize': { action: 'Resize pages', suffix: 'resized' },
  'pdf-margins': { action: 'Add margins', suffix: 'margins' },
};
const CATEGORY_LABELS: Record<SizeCategory, string> = {
  'page-content': 'Page content (text and vector drawing)',
  images: 'Images',
  fonts: 'Embedded fonts',
  forms: 'Reused drawings (form XObjects)',
  attachments: 'Attachments',
  metadata: 'XMP metadata',
  'other-streams': 'Other streams',
  structure: 'Structure, objects and cross-reference',
};

const dims = (w: number, h: number) => `${ptToMm(w).toFixed(1)} × ${ptToMm(h).toFixed(1)} mm`;
const message = (cause: unknown, fallback: string) => (cause instanceof Error ? cause.message : fallback);

export function PdfLayoutWorkspace({ slug }: { slug: string }) {
  const mode: PdfLayoutSlug = isPdfLayoutSlug(slug) ? slug : 'pdf-inspector';
  const layout = LAYOUT[mode];
  const id = useId();
  const [source, setSource] = useState<Source | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [output, setOutput] = useState<Output | null>(null);
  const [margins, setMargins] = useState<Record<Side, string>>(() => {
    const value = mode === 'pdf-margins' ? '15' : '10';
    return { top: value, right: value, bottom: value, left: value };
  });
  const [paper, setPaper] = useState<PaperId | 'custom'>('a4');
  const [custom, setCustom] = useState({ width: '210', height: '297' });
  const [matchOrientation, setMatchOrientation] = useState(true);
  const [keepSize, setKeepSize] = useState(false);
  const [range, setRange] = useState('');
  const [previewPage, setPreviewPage] = useState(1);
  const [preview, setPreview] = useState<{ url: string; page: number; pdf: PDFDocumentProxy } | null>(null);

  useEffect(() => () => { if (source) void source.pdf.loadingTask.destroy(); }, [source]);

  // Page preview for the layout tools.
  useEffect(() => {
    if (!source || !layout) return;
    let active = true;
    let url: string | undefined;
    void (async () => {
      const { renderPdfPage } = await import('@/lib/pdf/reader');
      const page = await source.pdf.getPage(previewPage);
      const viewport = page.getViewport({ scale: 1 });
      const canvas = await renderPdfPage(page, Math.min(1.5, 900 / Math.max(viewport.width, viewport.height)));
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
      canvas.width = canvas.height = 0;
      page.cleanup();
      if (active && blob) {
        url = URL.createObjectURL(blob);
        setPreview({ url, page: previewPage, pdf: source.pdf });
      }
    })().catch(() => { if (active) setError('The selected page could not be displayed.'); });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [source, previewPage, layout]);

  const options = useMemo((): LayoutOptions | string => {
    const values = Object.fromEntries(SIDES.map((side) => [side, Number(margins[side]) * MM])) as Record<Side, number>;
    if (mode === 'pdf-resize') {
      const size = paper === 'custom'
        ? { width: Number(custom.width) * MM, height: Number(custom.height) * MM }
        : PAPER_SIZES[paper];
      if (!(size.width > 0 && size.height > 0)) return 'Enter a paper width and height in millimetres.';
      return { kind: 'resize', width: size.width, height: size.height, matchOrientation };
    }
    if (SIDES.some((side) => margins[side].trim() === '' || !Number.isFinite(values[side]))) return 'Enter each margin in millimetres.';
    return mode === 'pdf-crop' ? { kind: 'crop', margins: values } : { kind: 'margins', margins: values, keepSize };
  }, [mode, margins, paper, custom, matchOrientation, keepSize]);

  const shownPage = source?.pages[previewPage - 1];
  const plan = useMemo(() => {
    if (!shownPage || typeof options === 'string') return { error: typeof options === 'string' ? options : '' };
    try {
      return { plan: planPage(shownPage, options) };
    } catch (cause) {
      return { error: message(cause, 'These settings do not fit the page.') };
    }
  }, [shownPage, options]);

  async function open(file: File) {
    setBusy(true);
    setError('');
    setOutput(null);
    setSource(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { openPdf } = await import('@/lib/pdf/reader');
      const pdf = await openPdf(bytes).catch((cause: unknown) => {
        if (cause instanceof Error && cause.name === 'PasswordException') throw new Error('This PDF is password-protected. Unlock it first, then try again.');
        throw new Error('This file could not be opened as a PDF.');
      });
      try {
        const { inspectPdf } = await import('@/lib/pdf/layout-tools');
        const report = await inspectPdf(bytes, pdf);
        setSource({ file, bytes, pdf, pages: report.pages, report: layout ? null : report });
        setPreviewPage(1);
      } catch (cause) {
        await pdf.loadingTask.destroy();
        throw cause;
      }
    } catch (cause) {
      setError(message(cause, 'This PDF could not be read.'));
    } finally {
      setBusy(false);
    }
  }

  async function run() {
    if (!source || !layout || typeof options === 'string') return;
    setBusy(true);
    setError('');
    setOutput(null);
    try {
      const { exportLayout } = await import('@/lib/pdf/layout-tools');
      const result = await exportLayout(source.bytes, source.pdf, options, range);
      const changed = [...result.plans.values()];
      const sizes = new Set(changed.map((p) => dims(p.width, p.height)));
      const notes = [
        `${changed.length} of ${source.pages.length} pages changed`,
        sizes.size === 1 ? [...sizes][0] : `${sizes.size} page sizes`,
        `${formatBytes(result.bytes.byteLength)}`,
        'reopened and checked',
      ];
      if (result.rasterized.length) notes.push(`${result.rasterized.length} pages drawn as images because their content could not be redrawn as vectors`);
      if (result.droppedAnnotations) notes.push(`${result.droppedAnnotations} links or annotations on redrawn pages were not kept`);
      setOutput({
        blob: new Blob([result.bytes.slice()], { type: 'application/pdf' }),
        name: `${baseName(source.file.name)}-${layout.suffix}.pdf`,
        summary: notes.join(' · '),
      });
    } catch (cause) {
      setError(message(cause, 'The PDF could not be laid out.'));
    } finally {
      setBusy(false);
    }
  }

  const drop = (
    <DropZone
      inputId={`${id}-file`}
      disabled={busy}
      accept=".pdf,application/pdf"
      validator={() => true}
      multiple={false}
      instructionText="Choose a PDF"
      descriptionText="Up to 100 MB · read on this device"
      className="min-h-32"
      onFilesAdded={(files) => { if (files[0]) void open(files[0]); }}
    />
  );
  const fileLine = source && (
    <p className="break-all text-sm">{source.file.name} · {formatBytes(source.file.size)} · {source.pages.length} {source.pages.length === 1 ? 'page' : 'pages'}</p>
  );
  const status = (
    <>
      {busy && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Reading the PDF…</p>}
      {error && <Alert role="alert" variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    </>
  );

  if (!layout) {
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <div className={`flex flex-col gap-3 ${panel}`}>{drop}{fileLine}{status}</div>
        {source?.report && <Report mode={mode} report={source.report} name={baseName(source.file.name)} />}
      </div>
    );
  }

  const visible = preview && preview.pdf === source?.pdf && preview.page === previewPage ? preview.url : null;
  const numberInput = (key: string, label: string, value: string, set: (value: string) => void) => (
    <div key={key} className="grid gap-1.5">
      <Label htmlFor={`${id}-${key}`}>{label}</Label>
      <Input id={`${id}-${key}`} type="number" min="0" step="any" inputMode="decimal" value={value} onChange={(e) => { set(e.target.value); setOutput(null); }} />
    </div>
  );

  return (
    <form className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]" onSubmit={(event) => { event.preventDefault(); void run(); }}>
      <fieldset disabled={busy} className={`flex min-w-0 flex-col gap-4 ${panel}`}>
        {drop}
        {fileLine}
        {mode === 'pdf-resize' ? (
          <>
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-paper`}>Paper size</Label>
              <Select value={paper} disabled={busy} onValueChange={(value) => { setPaper(value as PaperId | 'custom'); setOutput(null); }}>
                <SelectTrigger id={`${id}-paper`} className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(PAPER_SIZES) as PaperId[]).map((key) => (
                    <SelectItem key={key} value={key}>{PAPER_SIZES[key].label} · {dims(PAPER_SIZES[key].width, PAPER_SIZES[key].height)}</SelectItem>
                  ))}
                  <SelectItem value="custom">Custom size</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {paper === 'custom' && (
              <div className="grid grid-cols-2 gap-3">
                {numberInput('width', 'Width (mm)', custom.width, (width) => setCustom((c) => ({ ...c, width })))}
                {numberInput('height', 'Height (mm)', custom.height, (height) => setCustom((c) => ({ ...c, height })))}
              </div>
            )}
            <Label className="flex items-center gap-2 font-normal">
              <Checkbox checked={matchOrientation} onCheckedChange={(v) => { setMatchOrientation(v === true); setOutput(null); }} />
              Turn the paper to match each page&apos;s orientation
            </Label>
            <p className="text-xs text-muted-foreground">Each page is scaled to fit the paper and centred. Text and drawings stay vector.</p>
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              {SIDES.map((side) => numberInput(side, `${mode === 'pdf-crop' ? 'Cut' : 'Add'} ${side} (mm)`, margins[side], (value) => setMargins((m) => ({ ...m, [side]: value }))))}
            </div>
            {mode === 'pdf-margins' && (
              <Label className="flex items-center gap-2 font-normal">
                <Checkbox checked={keepSize} onCheckedChange={(v) => { setKeepSize(v === true); setOutput(null); }} />
                Keep the page size and shrink the content to fit inside the margins
              </Label>
            )}
            <p className="text-xs text-muted-foreground">
              {mode === 'pdf-crop'
                ? 'Sides are measured as the page is shown, including rotated pages. Cropping changes the page boxes, so text, links and form fields are kept.'
                : 'Margins are white space measured as the page is shown. Text and drawings stay vector.'}
            </p>
          </>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-range`}>Pages to change</Label>
          <Input id={`${id}-range`} value={range} onChange={(e) => { setRange(e.target.value); setOutput(null); }} placeholder="All pages or 1, 3-5" />
        </div>
        <Button type="submit" className="self-start" disabled={busy || !source || Boolean(plan.error)}>
          {busy ? <Loader2 className="animate-spin" /> : <Play />}{busy ? 'Working…' : layout.action}
        </Button>
      </fieldset>

      <section aria-label="Preview and result" className={`flex min-w-0 flex-col gap-3 ${panel}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Print preview</h2>
          {source && source.pages.length > 1 && (
            <div className="flex items-center gap-2">
              <Label htmlFor={`${id}-preview`} className="text-xs font-normal">Page</Label>
              <Input
                id={`${id}-preview`}
                type="number"
                min="1"
                max={source.pages.length}
                className="h-8 w-20"
                value={previewPage}
                onChange={(e) => {
                  const n = Math.round(Number(e.target.value));
                  if (n >= 1 && n <= source.pages.length) setPreviewPage(n);
                }}
              />
            </div>
          )}
        </div>
        {status}
        {shownPage && plan.plan && (
          <>
            <PagePreview mode={mode} url={visible} page={shownPage} plan={plan.plan} />
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="Page geometry">
              <Stat label="Page now" value={dims(shownPage.width, shownPage.height)} />
              <Stat label="After" value={dims(plan.plan.width, plan.plan.height)} />
              <Stat label="Content scale" value={`${(plan.plan.scale * 100).toFixed(1)}%`} />
            </dl>
          </>
        )}
        {shownPage && plan.error && <p role="status" className="text-sm text-destructive">{plan.error}</p>}
        {!source && !busy && <p className="text-sm text-muted-foreground">Choose a PDF to preview the new page geometry.</p>}
        {output && (
          <div className="flex flex-col gap-2 rounded-md border bg-surface-alt p-3">
            <p className="flex items-start gap-2 text-sm"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /><span className="break-all">{output.name}</span></p>
            <p aria-live="polite" className="text-xs text-muted-foreground">{output.summary}</p>
            <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => downloadBlob(output.blob, output.name)}><Download />Download PDF</Button>
          </div>
        )}
      </section>
    </form>
  );
}

function pct(value: number, total: number) {
  return `${(value / total) * 100}%`;
}

/** Shows the kept area for crops, or the new sheet with the page placed on it. */
function PagePreview({ mode, url, page, plan }: { mode: PdfLayoutSlug; url: string | null; page: PageInfo; plan: ReturnType<typeof planPage> }) {
  if (mode === 'pdf-crop') {
    const { clip } = plan;
    return (
      <div className={`flex justify-center p-4 ${stage}`}>
      <div className="relative w-full max-w-md overflow-hidden bg-white" style={{ aspectRatio: `${page.width} / ${page.height}` }} data-testid="pdf-preview">
        {/* eslint-disable-next-line @next/next/no-img-element -- local object URL */}
        {url && <img src={url} alt={`Page ${page.number}`} className="absolute inset-0 size-full" />}
        <div
          aria-label="Area kept"
          className="absolute border-2 border-primary shadow-[0_0_0_9999px_rgb(0_0_0/0.45)]"
          style={{ left: pct(clip.x, page.width), top: pct(clip.y, page.height), width: pct(clip.width, page.width), height: pct(clip.height, page.height) }}
        />
      </div>
      </div>
    );
  }
  const { content } = plan;
  return (
    <div className={`flex justify-center p-4 ${stage}`}>
      <div className="relative w-full max-w-md overflow-hidden bg-white" style={{ aspectRatio: `${plan.width} / ${plan.height}` }} data-testid="pdf-preview">
        <div
          className="absolute outline outline-1 outline-primary/60"
          style={{ left: pct(content.x, plan.width), top: pct(content.y, plan.height), width: pct(content.width, plan.width), height: pct(content.height, plan.height) }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- local object URL */}
          {url && <img src={url} alt={`Page ${page.number}`} className="size-full" />}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ inspection report

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Table({ head, rows, label }: { head: string[]; rows: React.ReactNode[][]; label: string }) {
  return (
    <div className="max-h-[28rem] overflow-auto rounded-md border bg-card">
      <table className="w-full text-left text-xs" aria-label={label}>
        <thead className="sticky top-0 bg-surface-alt">
          <tr>{head.map((h) => <th key={h} scope="col" className="px-2 py-1.5 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-t">{row.map((cell, k) => <td key={k} className="px-2 py-1.5 align-top font-mono break-all">{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const yes = (value: boolean) => (value ? 'Yes' : 'No');

function Report({ mode, report, name }: { mode: PdfLayoutSlug; report: PdfReport; name: string }) {
  const groups = sizeGroups(report.pages);
  const summary = (
    <dl className="grid grid-cols-2 gap-3 rounded-md border bg-card p-3 sm:grid-cols-4" aria-label="Summary">
      <Stat label="File size" value={formatBytes(report.fileSize)} />
      <Stat label="PDF version" value={report.version ?? 'Unknown'} />
      <Stat label="Pages" value={report.pageCount.toLocaleString()} />
      <Stat label="Encrypted" value={yes(report.encrypted)} />
    </dl>
  );
  const pageGroups = (
    <Table
      label="Page sizes"
      head={['Size', 'Millimetres', 'Paper', 'Pages']}
      rows={groups.map((g) => [`${g.width.toFixed(1)} × ${g.height.toFixed(1)} pt`, dims(g.width, g.height), g.paper ?? 'Custom', compactPages(g.pages)])}
    />
  );
  const size = (
    <div className="flex flex-col gap-2" aria-label="Size breakdown">
      {report.size.map((s) => (
        <div key={s.category} className="grid gap-1">
          <div className="flex justify-between gap-2 text-xs"><span>{CATEGORY_LABELS[s.category]}</span><span className="font-mono">{formatBytes(s.bytes)} · {((s.bytes / report.fileSize) * 100).toFixed(1)}%</span></div>
          <div className="h-2 overflow-hidden rounded-sm bg-muted"><div className="h-full bg-primary" style={{ width: `${(s.bytes / report.fileSize) * 100}%` }} /></div>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">Stream sizes are the compressed bytes stored in the file. Objects inside compressed object streams count as structure.</p>
    </div>
  );

  if (mode === 'pdf-page-counter') {
    return (
      <div className="flex flex-col gap-4">
        <p className="font-heading text-4xl font-bold" aria-label="Page count">{report.pageCount.toLocaleString()} <span className="text-base font-normal text-muted-foreground">{report.pageCount === 1 ? 'page' : 'pages'}</span></p>
        <Section title="Pages by size">{pageGroups}</Section>
      </div>
    );
  }

  if (mode === 'pdf-page-dimensions') {
    const csv = ['page,width_pt,height_pt,width_mm,height_mm,width_in,height_in,rotation,paper',
      ...report.pages.map((p) => [p.number, p.width.toFixed(2), p.height.toFixed(2), ptToMm(p.width).toFixed(2), ptToMm(p.height).toFixed(2), ptToIn(p.width).toFixed(3), ptToIn(p.height).toFixed(3), p.rotation, p.paper ?? ''].join(','))].join('\n');
    return (
      <Section title="Page dimensions">
        <div className="flex justify-end">
          <Button variant="outline" size="sm" onClick={() => downloadBlob(new Blob([csv], { type: 'text/csv' }), `${name}-page-sizes.csv`)}><Download />Download CSV</Button>
        </div>
        <Table
          label="Page dimensions"
          head={['Page', 'Points', 'Millimetres', 'Inches', 'Rotation', 'Paper']}
          rows={report.pages.map((p) => [p.number, `${p.width.toFixed(1)} × ${p.height.toFixed(1)}`, dims(p.width, p.height), `${ptToIn(p.width).toFixed(2)} × ${ptToIn(p.height).toFixed(2)}`, `${p.rotation}°`, p.paper ?? 'Custom'])}
        />
        <p className="text-xs text-muted-foreground">Sizes are the visible page (crop box) as shown, after rotation. 72 points = 1 inch = 25.4 mm.</p>
      </Section>
    );
  }

  const versionDetails = (
    <dl className="grid grid-cols-2 gap-3 rounded-md border bg-card p-3 sm:grid-cols-3" aria-label="Version details">
      <Stat label="Effective version" value={report.version ?? 'Unknown'} />
      <Stat label="Header" value={report.headerVersion ? `%PDF-${report.headerVersion}` : 'Missing'} />
      <Stat label="Catalog override" value={report.catalogVersion ?? 'None'} />
      <Stat label="Incremental updates" value={report.incrementalUpdates} />
      <Stat label="Linearized (fast web view)" value={yes(report.linearized)} />
      <Stat label="Tagged" value={yes(report.tagged)} />
      <Stat label="Form fields" value={yes(report.hasForm)} />
      <Stat label="XFA form" value={yes(report.hasXfa)} />
      <Stat label="Encrypted" value={yes(report.encrypted)} />
    </dl>
  );

  if (mode === 'pdf-version') return <Section title="PDF version">{versionDetails}</Section>;

  if (mode === 'pdf-size-analyzer') {
    return (
      <div className="flex flex-col gap-6">
        {summary}
        <Section title="Where the bytes go">{size}</Section>
        <Section title="Largest streams">
          <Table label="Largest streams" head={['Object', 'Kind', 'Size']} rows={report.largestStreams.map((s) => [s.object, CATEGORY_LABELS[s.category], formatBytes(s.bytes)])} />
        </Section>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={() => downloadBlob(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }), `${name}-report.json`)}><Download />Download report</Button>
      </div>
      {summary}
      <Section title="Document metadata">
        {report.metadata.length
          ? <Table label="Document metadata" head={['Field', 'Value']} rows={report.metadata.map((m) => [m.key, m.value])} />
          : <p className="text-sm text-muted-foreground">No document information fields.</p>}
        <p className="text-xs text-muted-foreground">XMP metadata stream: {report.xmpMetadata ? 'present' : 'none'}.</p>
      </Section>
      <Section title="Version and features">{versionDetails}</Section>
      <Section title="Pages by size">{pageGroups}</Section>
      <Section title={`Fonts (${report.fonts.length})`}>
        {report.fonts.length
          ? <Table label="Fonts" head={['Font', 'Type', 'Embedded', 'Pages']} rows={report.fonts.map((f) => [f.name, f.type, f.embedded ? (f.subset ? 'Subset' : 'Full') : 'No', compactPages(f.pages)])} />
          : <p className="text-sm text-muted-foreground">No fonts are used (the pages may be scanned images).</p>}
      </Section>
      <Section title={`Attachments (${report.attachments.length})`}>
        {report.attachments.length
          ? <Table label="Attachments" head={['File', 'Size', 'Description']} rows={report.attachments.map((a) => [a.name, formatBytes(a.size), a.description || '—'])} />
          : <p className="text-sm text-muted-foreground">No embedded files.</p>}
      </Section>
      <Section title="Size breakdown">{size}</Section>
    </div>
  );
}

/** 1, 2, 3, 5 → "1–3, 5" */
function compactPages(pages: readonly number[]) {
  const parts: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++;
    parts.push(j > i ? `${pages[i]}–${pages[j]}` : String(pages[i]));
    i = j;
  }
  return parts.join(', ');
}
