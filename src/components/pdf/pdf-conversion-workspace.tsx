'use client';

import { useId, useState } from 'react';
import { Download, Loader2, Play } from 'lucide-react';
import { DropZone } from '@/components/drop-zone';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { downloadBlob } from '@/lib/download';
import { baseName, formatBytes, type RasterFormat } from '@/lib/image-engine';
import type { PdfDownload } from '@/lib/pdf/conversion';
import type { QpdfOperation } from '@/lib/pdf/qpdf';
import { onChassisButton, panel, stage, stageBar } from '@/components/workbench';

const rasterModes: Readonly<Partial<Record<string, RasterFormat>>> = {
  'pdf-to-images': 'png',
  'pdf-screenshot': 'png',
  'pdf-to-png': 'png',
  'pdf-to-jpg': 'jpeg',
  'pdf-to-webp': 'webp',
};

type Result = { output?: PdfDownload; text?: string; summary?: string };

export function PdfConversionWorkspace({ slug }: { slug: string }) {
  const id = useId();
  const [files, setFiles] = useState<File[]>([]);
  const [input, setInput] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [range, setRange] = useState(slug === 'pdf-screenshot' ? '1' : '');
  const [dpi, setDpi] = useState('144');
  const [format, setFormat] = useState<RasterFormat>(rasterModes[slug] ?? 'png');
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const textSource = slug === 'text-to-pdf' || slug === 'markdown-to-pdf';
  const imageSource = slug === 'images-to-pdf';
  const needsPassword = slug === 'pdf-unlock' || slug === 'pdf-change-password';
  const needsNewPassword = slug === 'pdf-protect' || slug === 'pdf-change-password';
  const extractsText = slug === 'pdf-to-text' || slug === 'pdf-word-counter';
  const isRaster = Boolean(rasterModes[slug]);
  const selectsPages = isRaster || extractsText || slug === 'pdf-images';

  async function run() {
    setError('');
    setResult(null);
    setBusy(true);
    try {
      const conversion = await import('@/lib/pdf/conversion');
      if (textSource) {
        setResult({ output: await conversion.textToPdf(input, slug === 'markdown-to-pdf') });
        return;
      }
      if (imageSource) {
        setResult({ output: await conversion.imagesToPdf(files) });
        return;
      }
      const file = files[0];
      if (!file) throw new Error('Choose a PDF file first.');

      let operation: QpdfOperation | undefined;
      if (slug === 'pdf-compress') operation = { kind: 'compress' };
      if (slug === 'pdf-remove-metadata') operation = { kind: 'remove-metadata' };
      if (slug === 'pdf-protect') operation = { kind: 'protect', newPassword };
      if (slug === 'pdf-unlock') operation = { kind: 'unlock', password };
      if (slug === 'pdf-change-password') operation = { kind: 'change-password', password, newPassword };
      if (operation) {
        const { rewritePdf } = await import('@/lib/pdf/qpdf');
        const bytes = await rewritePdf(file, operation);
        setResult({
          output: conversion.pdfDownload(`${baseName(file.name)}-${operation.kind}.pdf`, bytes),
          summary: operation.kind === 'compress'
            ? `${formatBytes(file.size)} original · ${formatBytes(bytes.byteLength)} output${bytes.byteLength >= file.size ? ' · No size reduction' : ''}`
            : undefined,
        });
        setPassword('');
        setNewPassword('');
        return;
      }

      const { openPdf } = await import('@/lib/pdf/reader');
      const pdf = await openPdf(file);
      try {
        if (isRaster) {
          const pages = range.trim() || (slug === 'pdf-screenshot' ? '1' : 'all');
          setResult({ output: await conversion.renderPdfImages(pdf, file.name, pages, Number(dpi), format) });
        } else if (extractsText) {
          const { text, words, emptyPages } = await conversion.extractPdfText(pdf, range);
          setResult({
            output: text ? conversion.textDownload(`${baseName(file.name)}.txt`, text) : undefined,
            text: text || undefined,
            summary: `${words.toLocaleString()} words${emptyPages ? ` · ${emptyPages} pages without a text layer` : ''}`,
          });
        } else if (slug === 'pdf-images') {
          setResult({ output: await conversion.extractPdfImages(pdf, file.name, range) });
        }
      } finally {
        await pdf.loadingTask.destroy();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The export failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="grid min-w-0 items-start gap-6 lg:grid-cols-2" onSubmit={event => { event.preventDefault(); void run(); }}>
      <fieldset disabled={busy} className={`flex min-w-0 flex-col gap-4 ${panel}`}>
        {textSource ? (
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-text`}>{slug === 'markdown-to-pdf' ? 'Markdown' : 'Text'}</Label>
            <Textarea id={`${id}-text`} value={input} onChange={event => setInput(event.target.value)} className="min-h-56 font-mono" />
            <p className="text-xs text-muted-foreground">Exports selectable Latin text and common punctuation.</p>
          </div>
        ) : (
          <>
            <DropZone
              inputId={`${id}-files`}
              disabled={busy}
              accept={imageSource ? 'image/*,.heic,.heif' : '.pdf,application/pdf'}
              validator={() => true}
              multiple={imageSource}
              instructionText={imageSource ? 'Choose images' : 'Choose a PDF'}
              descriptionText={imageSource ? 'Images appear in the order selected.' : 'Up to 100 MB'}
              className="min-h-32"
              onFilesAdded={selection => { setFiles(imageSource ? selection : selection.slice(0, 1)); setResult(null); }}
            />
            {!!files.length && <ul className="space-y-1 text-sm">{files.map((file, index) => <li key={index} className="break-all">{file.name}</li>)}</ul>}
          </>
        )}
        {selectsPages && (
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-pages`}>{slug === 'pdf-screenshot' ? 'Page' : 'Pages'}</Label>
            <Input id={`${id}-pages`} value={range} onChange={event => setRange(event.target.value)} placeholder="All pages or 1, 3-5" />
          </div>
        )}
        {isRaster && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-dpi`}>Resolution (DPI)</Label>
              <Input id={`${id}-dpi`} type="number" min="36" max="300" value={dpi} onChange={event => setDpi(event.target.value)} />
            </div>
            {slug === 'pdf-to-images' && (
              <div className="grid gap-1.5">
                <Label htmlFor={`${id}-format`}>Output format</Label>
                <Select value={format} disabled={busy} onValueChange={value => { if (value === 'png' || value === 'jpeg' || value === 'webp') setFormat(value); }}>
                  <SelectTrigger id={`${id}-format`} className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="png">PNG</SelectItem>
                    <SelectItem value="jpeg">JPEG</SelectItem>
                    <SelectItem value="webp">WebP</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        )}
        {needsPassword && (
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-password`}>Current PDF password</Label>
            <Input id={`${id}-password`} type="password" autoComplete="off" value={password} onChange={event => setPassword(event.target.value)} />
          </div>
        )}
        {needsNewPassword && (
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-new-password`}>New PDF password</Label>
            <Input id={`${id}-new-password`} type="password" autoComplete="new-password" required value={newPassword} onChange={event => setNewPassword(event.target.value)} />
          </div>
        )}
        <Button type="submit" className="self-start" disabled={busy || (textSource ? !input.trim() : !files.length)}>
          {busy ? <Loader2 className="animate-spin" /> : <Play />}{busy ? 'Processing PDF…' : 'Run'}
        </Button>
      </fieldset>

      <section aria-label="Result" className={`flex min-w-0 flex-col overflow-hidden ${stage}`}>
        <div className={stageBar}>
          <h2 className="text-sm font-bold">Result</h2>
          <Button variant="outline" size="sm" className={onChassisButton} disabled={!result?.output || busy} onClick={() => {
            if (result?.output) downloadBlob(result.output.blob, result.output.name);
          }}><Download />Download</Button>
        </div>
        <div className="dark flex min-h-40 flex-col gap-3 p-4 text-foreground">
          <p aria-live="polite" className="text-xs text-muted-foreground empty:sr-only">{result?.summary ?? ''}</p>
          {error && <Alert role="alert" variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          {result?.text && <Textarea aria-label="Extracted text" readOnly value={result.text} className="min-h-64 font-mono text-xs" />}
          {result?.output && <p className="break-all font-mono text-sm">{result.output.name} · {formatBytes(result.output.blob.size)}</p>}
          {!result && !error && <p className="text-sm text-muted-foreground">Your export will appear here.</p>}
        </div>
      </section>
    </form>
  );
}
