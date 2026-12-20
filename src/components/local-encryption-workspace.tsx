'use client';

import { useId, useState } from 'react';
import { Check, Copy, Download, Loader2 } from 'lucide-react';
import { DropZone } from '@/components/drop-zone';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { downloadBlob } from '@/lib/download';
import { ENCRYPTION_LIMIT } from '@/lib/local-encryption';
import { onChassisButton, panel, stage, stageBar } from '@/components/workbench';

type Output = { name: string; blob: Blob; text?: string };
const textLimit = 1_000_000;
const ciphertextLimit = 4 * Math.ceil((3 * textLimit + 64) / 3) + 7;

export function LocalEncryptionWorkspace({ slug }: { slug: string }) {
  const id = useId();
  const [input, setInput] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [result, setResult] = useState<Output | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const isFile = slug.endsWith('-file');
  const decrypt = slug.startsWith('decrypt-');
  const label = decrypt ? 'Decrypt' : 'Encrypt';

  async function run() {
    setError('');
    setResult(null);
    setCopied(false);
    setBusy(true);
    try {
      const { encryptLocal, decryptLocal } = await import('@/lib/local-encryption');
      if (isFile && file) {
        if (file.size > ENCRYPTION_LIMIT + (decrypt ? 64 : 0)) throw new Error('Choose a file of 32 MB or less.');
        const bytes = await file.arrayBuffer();
        const output = decrypt ? await decryptLocal(bytes, password) : await encryptLocal(bytes, password);
        const name = decrypt ? file.name.replace(/\.ntenc$/i, '') || 'decrypted-file' : `${file.name}.ntenc`;
        setResult({ name, blob: new Blob([output], { type: 'application/octet-stream' }) });
      } else if (!isFile) {
        let text: string;
        if (decrypt) {
          const encoded = input.replace(/\s/g, '');
          if (encoded.length > ciphertextLimit) throw new Error('The encrypted text exceeds the supported size.');
          const bytes = Uint8Array.from(atob(encoded.replace(/^NTENC1:/, '')), character => character.charCodeAt(0));
          text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await decryptLocal(bytes.buffer, password));
        } else {
          if (input.length > textLimit) throw new Error('Enter up to 1,000,000 characters.');
          const { base64 } = await import('@/lib/encoding-tool-actions');
          text = `NTENC1:${base64(await encryptLocal(new TextEncoder().encode(input).buffer, password))}`;
        }
        setResult({ name: decrypt ? 'decrypted.txt' : 'encrypted.txt', text, blob: new Blob([text], { type: 'text/plain;charset=utf-8' }) });
      }
      setPassword('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The operation failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form autoComplete="off" className="grid min-w-0 items-start gap-6 lg:grid-cols-2" onSubmit={event => { event.preventDefault(); void run(); }}>
      <fieldset disabled={busy} className={`flex min-w-0 flex-col gap-4 ${panel}`}>
        {isFile ? (
          <>
            <DropZone inputId={`${id}-file`} accept={decrypt ? '.ntenc,application/octet-stream' : '*/*'} validator={() => true} multiple={false}
              instructionText="Choose a file" descriptionText="Up to 32 MB" className="min-h-36" disabled={busy}
              onFilesAdded={files => { setFile(files[0] ?? null); setResult(null); }} />
            {file && <p className="break-all text-sm">{file.name}</p>}
          </>
        ) : (
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-input`}>{decrypt ? 'Encrypted text' : 'Text'}</Label>
            <Textarea id={`${id}-input`} value={input} onChange={event => { setInput(event.target.value); setResult(null); }} className="min-h-48 font-mono" spellCheck={false} />
          </div>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-password`}>Password</Label>
          <Input id={`${id}-password`} type="password" value={password} autoComplete="off" required onChange={event => { setPassword(event.target.value); setResult(null); }} />
        </div>
        <Button type="submit" disabled={busy || !password || (isFile ? !file : !input)} className="self-start">
          {busy && <Loader2 className="animate-spin" />}{label}
        </Button>
        <p className="text-xs text-muted-foreground">AES-256-GCM · {decrypt ? 'Opens NTENC1 exports created in Nice Tools.' : 'Keep the password to reopen this NTENC1 export.'}</p>
      </fieldset>
      <section aria-label="Result" className={`flex min-w-0 flex-col overflow-hidden ${stage}`}>
        <div className={stageBar}>
          <h2 className="text-sm font-bold">Result</h2>
          <div className="flex gap-2">
            {!isFile && <Button variant="outline" size="sm" className={onChassisButton} disabled={result?.text === undefined} onClick={async () => {
              if (result?.text === undefined) return;
              try { await navigator.clipboard.writeText(result.text); setCopied(true); }
              catch { setError('Clipboard access is unavailable. Download the result to save a copy.'); }
            }}>{copied ? <Check /> : <Copy />}{copied ? 'Copied' : 'Copy'}</Button>}
            <Button variant="outline" size="sm" className={onChassisButton} disabled={!result} onClick={() => { if (result) downloadBlob(result.blob, result.name); }}><Download />Download</Button>
          </div>
        </div>
        <div className="dark flex min-h-40 flex-1 flex-col gap-3 p-4 text-foreground">
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        {!isFile && <Textarea readOnly aria-label="Output" placeholder="Output appears here." value={result?.text ?? ''} className="min-h-64 flex-1 font-mono" />}
        {isFile && <p className="break-all text-sm text-muted-foreground" aria-live="polite">{busy ? 'Processing…' : result ? result.name : 'Your export will appear here.'}</p>}
        </div>
      </section>
    </form>
  );
}
