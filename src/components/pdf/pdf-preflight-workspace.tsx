'use client';

import { useId, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, CircleAlert, Download, Info, Loader2 } from 'lucide-react';
import { DropZone } from '@/components/drop-zone';
import { Stat } from '@/components/image/shared';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { downloadBlob } from '@/lib/download';
import { baseName, formatBytes } from '@/lib/image-engine';
import { checkPrintFacts, type PreflightOptions, type PrintFacts, type PrintFinding } from '@/lib/pdf/preflight';
import { panel } from '@/components/workbench';

type Severity = PrintFinding['severity'];
type Loaded = { file: File; facts: PrintFacts };

const MAX_BLEED_MM = 25;
const SCOPE = 'Checks page geometry, bleed boxes, font embedding and output intent. Ask your printer to confirm artwork bleed, colour and PDF/X compliance.';
const SEVERITIES: { key: Severity; label: string; icon: typeof CircleAlert; tone: string }[] = [
  { key: 'error', label: 'Errors', icon: CircleAlert, tone: 'text-destructive' },
  { key: 'warning', label: 'Warnings', icon: AlertTriangle, tone: 'text-fam-sec' },
  { key: 'info', label: 'Notes', icon: Info, tone: 'text-muted-foreground' },
];

const message = (cause: unknown, fallback: string) => (cause instanceof Error && cause.message) || fallback;
const mm = (value: number) => `${Number(value.toFixed(1))}`;
const pageList = (pages: number[]) => (pages.length ? `${pages.length === 1 ? 'Page' : 'Pages'} ${compactPages(pages)}` : 'Document');

/** "1, 3–5, 9" from a sorted or unsorted page list. */
function compactPages(pages: number[]) {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const runs: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    let end = i;
    while (end + 1 < sorted.length && sorted[end + 1] === sorted[end] + 1) end++;
    runs.push(end > i ? `${sorted[i]}–${sorted[end]}` : `${sorted[i]}`);
    i = end;
  }
  return runs.join(', ');
}

/** Print preflight for one PDF: trim, bleed, fonts and output intent, read on this device. */
export function PdfPreflightWorkspace({ slug }: { slug: string }) {
  const id = useId();
  const request = useRef(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [bleed, setBleed] = useState('0');
  const [requireOutputIntent, setRequireOutputIntent] = useState(false);

  const options = useMemo((): PreflightOptions | string => {
    const requiredBleedMm = Number(bleed);
    if (bleed.trim() === '' || !Number.isFinite(requiredBleedMm) || requiredBleedMm < 0 || requiredBleedMm > MAX_BLEED_MM) {
      return `Enter a required bleed from 0 to ${MAX_BLEED_MM} mm.`;
    }
    return { requiredBleedMm, requireOutputIntent };
  }, [bleed, requireOutputIntent]);

  const findings = useMemo(
    () => (loaded && typeof options !== 'string' ? checkPrintFacts(loaded.facts, options) : null),
    [loaded, options],
  );

  async function open(file: File) {
    const ticket = ++request.current;
    setBusy(true);
    setError('');
    setLoaded(null);
    try {
      const { readPrintFacts } = await import('@/lib/pdf/preflight');
      const facts = await readPrintFacts(file);
      if (ticket === request.current) setLoaded({ file, facts });
    } catch (cause) {
      if (ticket === request.current) setError(message(cause, 'This PDF could not be read.'));
    } finally {
      if (ticket === request.current) setBusy(false);
    }
  }

  function downloadReport() {
    if (!loaded || !findings || typeof options === 'string') return;
    const report = {
      tool: slug,
      generatedAt: new Date().toISOString(),
      file: { name: loaded.file.name, bytes: loaded.file.size },
      scope: SCOPE,
      certification: 'none',
      options,
      summary: Object.fromEntries(SEVERITIES.map(({ key }) => [key, findings.filter(f => f.severity === key).length])),
      findings,
      facts: loaded.facts,
    };
    const blob = new Blob([`${JSON.stringify(report, null, 2)}\n`], { type: 'application/json' });
    downloadBlob(blob, `${baseName(loaded.file.name)}-preflight.json`);
  }

  const facts = loaded?.facts;
  const counts = findings ? SEVERITIES.map(({ key }) => findings.filter(f => f.severity === key).length) : null;
  const blocking = findings?.some(f => f.severity !== 'info');

  return (
    <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <div className={`flex min-w-0 flex-col gap-4 ${panel}`}>
        <DropZone
          inputId={`${id}-file`}
          disabled={busy}
          accept=".pdf,application/pdf"
          validator={() => true}
          multiple={false}
          instructionText="Choose a PDF"
          descriptionText="One PDF · read on this device"
          className="min-h-32"
          onFilesAdded={files => { if (files[0]) void open(files[0]); }}
        />
        {loaded && (
          <p className="break-all text-sm" data-testid="pdf-preflight-file">
            {loaded.file.name} · {formatBytes(loaded.file.size)} · {loaded.facts.pages.length} {loaded.facts.pages.length === 1 ? 'page' : 'pages'}
          </p>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-bleed`}>Required bleed (mm)</Label>
          <Input
            id={`${id}-bleed`}
            type="number"
            min="0"
            max={MAX_BLEED_MM}
            step="any"
            inputMode="decimal"
            value={bleed}
            aria-invalid={typeof options === 'string'}
            onChange={event => setBleed(event.target.value)}
            className="max-w-40"
          />
          {typeof options === 'string' && <p role="status" className="text-xs text-destructive">{options}</p>}
        </div>
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${id}-intent`}
            checked={requireOutputIntent}
            onCheckedChange={value => setRequireOutputIntent(value === true)}
          />
          <Label htmlFor={`${id}-intent`}>Require an output intent</Label>
        </div>
        <p className="text-xs text-muted-foreground" data-testid="pdf-preflight-scope">{SCOPE}</p>
      </div>

      <section aria-label="Preflight report" className={`flex min-w-0 flex-col gap-4 ${panel}`}>
        <h2 className="text-sm font-semibold">Preflight report</h2>
        {busy && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Reading the PDF…</p>}
        {error && <Alert role="alert" variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        {!loaded && !busy && !error && <p className="text-sm text-muted-foreground">Choose a PDF to check its pages, bleed, fonts and output intent.</p>}

        {facts && (
          <>
            <dl className="grid grid-cols-3 gap-3 sm:grid-cols-5" aria-label="Preflight summary" data-testid="pdf-preflight-summary">
              <Stat label="Pages" value={facts.pages.length} />
              <Stat label="Fonts" value={facts.fonts.length} />
              {SEVERITIES.map(({ key, label }, index) => <Stat key={key} label={label} value={counts ? counts[index] : '–'} />)}
            </dl>

            {findings && (
              <div className="flex flex-col gap-3" data-testid="pdf-preflight-findings" aria-live="polite">
                {!blocking ? (
                  <p className="flex items-start gap-2 rounded-md border bg-surface-alt p-3 text-sm" data-testid="pdf-preflight-clean">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                    <span>No errors or warnings within these checks.</span>
                  </p>
                ) : null}
                {SEVERITIES.map(({ key, label, icon: Icon, tone }) => {
                  const group = findings.filter(f => f.severity === key);
                  if (!group.length) return null;
                  return (
                    <div key={key} className="flex flex-col gap-1.5" data-testid={`pdf-preflight-${key}`}>
                      <h3 className={`flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide ${tone}`}>
                        <Icon className="size-3.5" />{label} ({group.length})
                      </h3>
                      <ul className="flex flex-col divide-y rounded-md border">
                        {group.map((finding, index) => (
                          <li key={`${finding.code}-${index}`} className="flex flex-col gap-0.5 px-3 py-2 text-sm" data-code={finding.code}>
                            <span>{finding.message}</span>
                            <span className="text-xs text-muted-foreground">{pageList(finding.pages)} · <code>{finding.code}</code></span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
                <Button type="button" variant="outline" size="sm" className="self-start" onClick={downloadReport}>
                  <Download />Download JSON report
                </Button>
              </div>
            )}

            <details className="rounded-md border text-xs" open={facts.pages.length <= 12}>
              <summary className="cursor-pointer px-3 py-2 font-medium">Pages and trim sizes</summary>
              <div className="max-h-72 overflow-auto border-t">
                <table className="w-full text-left" data-testid="pdf-preflight-pages">
                  <thead className="sticky top-0 bg-card text-muted-foreground">
                    <tr>
                      <th className="px-3 py-1 font-medium">Page</th>
                      <th className="px-3 py-1 font-medium">Trim (mm)</th>
                      <th className="px-3 py-1 font-medium">Bleed T/R/B/L (mm)</th>
                      <th className="px-3 py-1 font-medium">Boxes</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono">
                    {facts.pages.map(page => (
                      <tr key={page.number} className="border-t">
                        <td className="px-3 py-1">{page.number}</td>
                        <td className="px-3 py-1">{mm(page.trimWidthMm)} × {mm(page.trimHeightMm)}{page.rotation ? ` · ${page.rotation}°` : ''}</td>
                        <td className="px-3 py-1">{[page.bleedMm.top, page.bleedMm.right, page.bleedMm.bottom, page.bleedMm.left].map(mm).join(' / ')}</td>
                        <td className="px-3 py-1 font-sans">
                          {page.explicitTrim ? 'TrimBox' : 'no TrimBox'} · {page.explicitBleed ? 'BleedBox' : 'no BleedBox'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>

            <details className="rounded-md border text-xs" open>
              <summary className="cursor-pointer px-3 py-2 font-medium">Fonts ({facts.fonts.length})</summary>
              {facts.fonts.length ? (
                <ul className="max-h-72 divide-y overflow-auto border-t" data-testid="pdf-preflight-fonts">
                  {facts.fonts.map((font, index) => (
                    <li key={`${font.name}-${index}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
                      <span className="min-w-0 break-all font-mono">{font.name || '(unnamed)'} <span className="text-muted-foreground">· {font.type}</span></span>
                      <span className="flex items-center gap-1.5">
                        <Badge variant={font.embedded ? 'secondary' : 'destructive'}>{font.embedded ? (font.subset ? 'Embedded subset' : 'Embedded') : 'Not embedded'}</Badge>
                        <span className="text-muted-foreground">{pageList(font.pages)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="border-t px-3 py-2 text-muted-foreground">No fonts found. The pages may be images or outlined text.</p>
              )}
            </details>

            <div className="flex flex-col gap-1 text-xs" data-testid="pdf-preflight-intents">
              <h3 className="font-medium">Output intent</h3>
              {facts.outputIntents.length ? (
                <ul className="flex flex-col gap-0.5">
                  {facts.outputIntents.map((intent, index) => (
                    <li key={index} className="font-mono">
                      {intent.subtype} · {intent.name || '(unnamed)'} · {intent.embeddedProfile ? 'ICC profile embedded' : 'no embedded ICC profile'}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">None declared.</p>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
