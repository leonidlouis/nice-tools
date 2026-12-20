'use client';

import { useId, useState, type ReactNode } from 'react';
import { Download, FileText, Loader2, Plus, Trash2 } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { downloadBlob } from '@/lib/download';
import {
  calculateDocument, createBusinessPdf, CURRENCIES, DOCUMENT_KINDS, formatMoney, isBusinessKind,
  type BusinessDocument, type BusinessKind, type Currency, type LineItem,
} from '@/lib/business-document';
import { panel } from '@/components/workbench';

type Item = LineItem & { id: string };
type Details = Omit<BusinessDocument, 'kind' | 'items'>;
const initialDetails: Details = { currency: 'USD', from: '', to: '', number: '', issued: '', date: '', terms: '', discount: '0', tax: '0' };
const initialLine = { description: '', quantity: '1', rate: '' };

function Field({ label, field }: { label: string; field: (id: string) => ReactNode }) {
  const id = useId();
  return <div className="grid min-w-0 gap-1.5"><Label htmlFor={id}>{label}</Label>{field(id)}</div>;
}

function isCurrency(value: string): value is Currency {
  return CURRENCIES.some(currency => currency === value);
}

export function BusinessDocumentWorkspace({ slug }: { slug: string }) {
  return <DocumentWorkspace kind={isBusinessKind(slug) ? slug : 'invoice-generator'} />;
}

function DocumentWorkspace({ kind }: { kind: BusinessKind }) {
  const [details, setDetails] = useState<Details>(initialDetails);
  const [items, setItems] = useState<Item[]>([{ ...initialLine, id: 'first' }]);
  const [output, setOutput] = useState<{ blob: Blob; pages: number } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const config = DOCUMENT_KINDS[kind];
  const draft = { ...details, items, kind };
  const money = (value: bigint) => formatMoney(value, details.currency);
  let preview: ReturnType<typeof calculateDocument> | null = null;
  let inputError = '';
  try {
    preview = calculateDocument(draft);
  } catch (cause) {
    inputError = cause instanceof Error ? cause.message : 'Check the amounts above.';
  }

  function changeDetails(next: Partial<Details>) {
    setDetails(current => ({ ...current, ...next }));
    setOutput(null);
    setError('');
  }

  function changeItems(next: Item[]) {
    setItems(next);
    setOutput(null);
    setError('');
  }

  function updateItem(id: string, patch: Partial<LineItem>) {
    changeItems(items.map(item => item.id === id ? { ...item, ...patch } : item));
  }

  async function create() {
    setError('');
    setBusy(true);
    try {
      setOutput(await createBusinessPdf(draft));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The PDF could not be generated.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <form className={`min-w-0 ${panel}`} onSubmit={event => { event.preventDefault(); void create(); }}>
        <fieldset disabled={busy} className="flex min-w-0 flex-col gap-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={config.from} field={id => <Textarea id={id} required maxLength={700} value={details.from} onChange={event => changeDetails({ from: event.target.value })} placeholder="Name and contact details" />} />
            <Field label={config.to} field={id => <Textarea id={id} required maxLength={700} value={details.to} onChange={event => changeDetails({ to: event.target.value })} placeholder="Name and contact details" />} />
            <Field label="Document number" field={id => <Input id={id} maxLength={40} value={details.number} onChange={event => changeDetails({ number: event.target.value })} />} />
            <Field label="Currency" field={id => (
              <Select value={details.currency} disabled={busy} onValueChange={value => { if (isCurrency(value)) changeDetails({ currency: value }); }}>
                <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{CURRENCIES.map(currency => <SelectItem key={currency} value={currency}>{currency}</SelectItem>)}</SelectContent>
              </Select>
            )} />
            <Field label="Issue date" field={id => <Input id={id} type="date" value={details.issued} onChange={event => changeDetails({ issued: event.target.value })} />} />
            <Field label={config.date} field={id => <Input id={id} type="date" value={details.date} onChange={event => changeDetails({ date: event.target.value })} />} />
          </div>

          <section aria-label="Line items" className="min-w-0 space-y-3 border-t pt-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Line items</h2>
              <Button variant="outline" size="sm" disabled={items.length >= 100} onClick={() => changeItems([...items, { ...initialLine, id: crypto.randomUUID() }])}><Plus />Add item</Button>
            </div>
            <ul className="space-y-3">
              {items.map((item, index) => (
                <li className="grid grid-cols-[1fr_1fr_auto] items-end gap-2 rounded-md border bg-surface-alt p-3 sm:grid-cols-[minmax(0,1fr)_5rem_6rem_auto]" key={item.id}>
                  <div className="col-span-full sm:col-span-1">
                    <Field label={`Item ${index + 1}`} field={id => (
                      <Input id={id} maxLength={500} value={item.description} placeholder="Description"
                        onChange={event => updateItem(item.id, { description: event.target.value })} />
                    )} />
                  </div>
                  <Field label={config.quantity} field={id => <Input id={id} type="number" min="0" step="0.001" value={item.quantity} onChange={event => updateItem(item.id, { quantity: event.target.value })} />} />
                  <Field label="Rate" field={id => <Input id={id} type="number" min="0" step="any" value={item.rate} onChange={event => updateItem(item.id, { rate: event.target.value })} />} />
                  <Button variant="ghost" size="icon" disabled={items.length === 1} aria-label={`Remove item ${index + 1}`}
                    onClick={() => changeItems(items.filter(row => row.id !== item.id))}><Trash2 /></Button>
                </li>
              ))}
            </ul>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Discount (%)" field={id => <Input id={id} type="number" min="0" max="100" step="0.01" value={details.discount} onChange={event => changeDetails({ discount: event.target.value })} />} />
              <Field label="Tax (%)" field={id => <Input id={id} type="number" min="0" max="100" step="0.01" value={details.tax} onChange={event => changeDetails({ tax: event.target.value })} />} />
            </div>
          </section>

          <Field label="Notes and terms" field={id => <Textarea id={id} maxLength={2000} value={details.terms} onChange={event => changeDetails({ terms: event.target.value })} />} />
          <Button type="submit" className="self-start" disabled={busy || !preview?.lines.length}>
            {busy ? <Loader2 className="animate-spin" /> : <FileText />}{busy ? 'Creating PDF…' : 'Create PDF'}
          </Button>
        </fieldset>
      </form>

      <section aria-label="Document totals" className={`flex min-w-0 flex-col gap-4 lg:sticky lg:top-16 ${panel}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-heading text-lg font-bold">{config.title}</h2>
            {details.number && <p className="break-all text-xs text-muted-foreground">{details.number}</p>}
          </div>
          <Button variant="outline" size="sm" disabled={!output} onClick={() => {
            if (output) downloadBlob(output.blob, `${config.title.toLowerCase().replaceAll(' ', '-')}.pdf`);
          }}><Download />Download PDF</Button>
        </div>
        {(inputError || error) && <Alert role="alert" variant="destructive"><AlertDescription>{inputError || error}</AlertDescription></Alert>}
        {preview && (
          <>
            {!!preview.lines.length && <ul className="divide-y border-y">
              {preview.lines.map((line, index) => <li key={index} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-2 text-sm">
                <span className="break-words">{line.description}</span><span className="font-mono text-xs">{money(line.amount)}</span>
              </li>)}
            </ul>}
            <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-sm">
              <dt>Subtotal</dt><dd>{money(preview.subtotal)}</dd>
              <dt>Discount</dt><dd>{preview.discount > BigInt(0) ? '−' : ''}{money(preview.discount)}</dd>
              <dt>Tax on discounted subtotal</dt><dd>{money(preview.tax)}</dd>
              <dt className="font-semibold">{kind === 'receipt-generator' ? 'Total paid' : 'Total'}</dt><dd className="font-semibold">{money(preview.total)}</dd>
            </dl>
          </>
        )}
        <p aria-live="polite" className="text-xs text-muted-foreground empty:sr-only">{output ? `${output.pages} ${output.pages === 1 ? 'page' : 'pages'} ready to download.` : ''}</p>
      </section>
    </div>
  );
}
