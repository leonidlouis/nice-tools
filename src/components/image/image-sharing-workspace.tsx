'use client';

import { useId, useState } from 'react';
import { Archive, Download, Loader2, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { DropZone } from '@/components/drop-zone';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { downloadBlob } from '@/lib/download';
import { baseName, FORMAT_INFO, NameAllocator, zipFiles } from '@/lib/image-engine';
import type { ImageMetadata, VerifiedImage } from '@/lib/image-sharing';

type Row = {
  file: File;
  selected: boolean;
  metadata?: ImageMetadata;
  tags?: [string, string][];
  result?: VerifiedImage;
  output?: string;
  error?: string;
};

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'The file could not be processed.';
}

export function ImageSharingWorkspace({ slug }: { slug: string }) {
  const id = useId();
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState('');
  const inspectOnly = slug === 'image-metadata' || slug === 'exif-viewer';
  const shareCheck = slug === 'share-check';
  const verified = rows.filter(row => row.result);

  async function inspect(files: File[]) {
    setBusy(true);
    setLimit(files.length > 20 ? 'Only the first 20 files are included.' : '');
    setRows([]);
    try {
      const { inspectImageMetadata } = await import('@/lib/image-sharing');
      for (const file of files.slice(0, 20)) {
        try {
          const metadata = await inspectImageMetadata(file);
          let tags: Row['tags'];
          if (inspectOnly) {
            const { load } = await import('exifreader');
            const values = await load(await file.arrayBuffer(), { expanded: true, async: true });
            const groups = slug === 'exif-viewer' ? [values.exif, values.gps] : [values.exif, values.gps, values.iptc, values.pngText];
            tags = groups.flatMap(group => Object.entries(group ?? {})).flatMap(([name, tag]) => {
              if (typeof tag === 'number') return [[name, String(tag)]];
              if (typeof tag?.description === 'string') return [[name, tag.description.slice(0, 300)]];
              return [];
            });
          }
          setRows(previous => [...previous, { file, selected: true, metadata, tags }]);
        } catch (error) {
          setRows(previous => [...previous, { file, selected: false, error: errorText(error) }]);
        }
      }
    } catch (error) {
      setLimit(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function clean() {
    setBusy(true);
    const names = new NameAllocator();
    try {
      const { verifyShareImage } = await import('@/lib/image-sharing');
      for (const [index, row] of rows.entries()) {
        let next: Row = { ...row, result: undefined, output: undefined };
        if (row.selected && row.metadata) {
          try {
            const result = await verifyShareImage(row.file);
            const output = names.take(baseName(row.file.name), FORMAT_INFO[result.format].ext);
            next = { ...next, result, output, error: undefined };
          } catch (error) {
            next = { ...next, error: errorText(error) };
          }
        }
        setRows(previous => previous.map((current, i) => index === i ? next : current));
      }
    } catch (error) {
      setLimit(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function saveZip() {
    setBusy(true);
    try {
      const entries = verified.flatMap(row => row.result && row.output ? [{ path: row.output, data: row.result.blob }] : []);
      const report = rows.map(row => ({
        file: row.file.name,
        output: row.output,
        categories: row.metadata?.categories ?? [],
        verdict: row.result?.verdict ?? (row.error ? 'failed' : 'skipped'),
      }));
      downloadBlob(await zipFiles([...entries, { path: 'report.json', data: JSON.stringify(report, null, 2) }]), 'verified-images.zip');
    } catch {
      setLimit('The ZIP could not be assembled. Download the images individually.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
      <div className="flex min-w-0 flex-col gap-4">
        <DropZone inputId={id} accept=".jpeg,.jpg,.png,.webp" validator={() => true} multiple={shareCheck}
          instructionText={shareCheck ? 'Choose images to check' : 'Choose an image'}
          descriptionText="JPEG, PNG, or WebP · up to 32 MB each" className="min-h-36" disabled={busy}
          onFilesAdded={files => void inspect(shareCheck ? files : files.slice(0, 1))} />
        {!inspectOnly && (
          <>
            <p className="text-xs text-muted-foreground">Selected images with embedded metadata are re-encoded to retain their visual orientation. The exported bytes are checked before download.</p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy || !rows.some(row => row.selected && row.metadata)} onClick={() => void clean()}>
                {busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />}Clean and verify
              </Button>
              {shareCheck && <Button variant="outline" disabled={busy || !verified.length} onClick={() => void saveZip()}><Archive />Download verified ZIP</Button>}
            </div>
          </>
        )}
        {shareCheck && <Link href="/tools/pdf-redact" prefetch={false} className="self-start text-xs text-primary underline underline-offset-2">Redact and verify a PDF</Link>}
        {limit && <Alert><AlertDescription>{limit}</AlertDescription></Alert>}
      </div>

      <section aria-label="Result" className="min-w-0 space-y-3" aria-busy={busy}>
        <h2 className="text-sm font-semibold">{inspectOnly ? 'Metadata fields' : 'Files to share'}</h2>
        <p className="text-xs text-muted-foreground empty:sr-only" aria-live="polite">
          {busy ? 'Working…' : verified.length ? `${verified.length} verified ${verified.length === 1 ? 'file' : 'files'}.` : ''}
        </p>
        {!rows.length && !busy && <p className="text-sm text-muted-foreground">Choose {shareCheck ? 'images' : 'an image'} to see embedded metadata.</p>}
        {!!rows.length && (
          <ul className="divide-y border">
            {rows.map((row, index) => (
              <li key={index} className="flex min-w-0 items-start gap-3 p-3 text-sm">
                {shareCheck && <Checkbox checked={row.selected} disabled={busy || !row.metadata}
                  aria-label={`Include ${row.file.name}`} className="mt-1"
                  onCheckedChange={checked => setRows(previous => previous.map((current, i) => i === index
                    ? { ...current, selected: checked === true, result: undefined, output: undefined } : current))} />}
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="break-all font-medium">{row.file.name}</p>
                  {row.metadata && <p className="text-xs text-muted-foreground">{FORMAT_INFO[row.metadata.format].label} · {row.metadata.categories.join(', ') || 'No supported metadata found'}</p>}
                  {row.result && <p className="text-xs text-primary">{row.result.verdict === 'cleaned' ? 'Cleaned and verified' : 'Already clean and verified'}</p>}
                  {row.error && <p className="text-xs text-destructive">{row.error}</p>}
                  {!!row.tags?.length && (
                    <details className="pt-2">
                      <summary className="cursor-pointer">View {row.tags.length} metadata fields</summary>
                      <dl className="divide-y pt-2 text-xs">
                        {row.tags.map(([name, value], tagIndex) => (
                          <div key={tagIndex} className="grid grid-cols-2 gap-2 py-1"><dt className="break-all font-medium">{name}</dt><dd className="break-all">{value}</dd></div>
                        ))}
                      </dl>
                    </details>
                  )}
                </div>
                {row.result && row.output && (
                  <Button variant="outline" size="icon-sm" aria-label={`Download ${row.output}`} disabled={busy}
                    onClick={() => { if (row.result && row.output) downloadBlob(row.result.blob, row.output); }}><Download /></Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
