export type QpdfOperation =
  | { kind: 'compress' | 'remove-metadata' }
  | { kind: 'unlock'; password: string }
  | { kind: 'protect'; newPassword: string }
  | { kind: 'change-password'; password: string; newPassword: string };

export type QpdfRequest = { input: ArrayBuffer; operation: QpdfOperation };
export type QpdfResponse = { output: Uint8Array<ArrayBuffer> } | { error: string };

export async function rewritePdf(file: Blob, operation: QpdfOperation): Promise<Uint8Array<ArrayBuffer>> {
  if (file.size > 100 * 1024 * 1024) throw new Error('Choose a PDF of 100 MB or less.');
  if ('newPassword' in operation && (!operation.newPassword || new TextEncoder().encode(operation.newPassword).length > 127)) {
    throw new Error('Enter a new password of 1 to 127 UTF-8 bytes.');
  }
  if (('password' in operation && operation.password.includes('\0')) ||
      ('newPassword' in operation && operation.newPassword.includes('\0'))) {
    throw new Error('PDF passwords cannot contain a null character.');
  }
  const input = await file.arrayBuffer();
  const worker = new Worker('/workers/qpdf.worker.js');
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<QpdfResponse>) => {
        if ('error' in data) reject(new Error(data.error));
        else resolve(data.output);
      };
      worker.onerror = () => reject(new Error('The PDF processor could not start.'));
      worker.postMessage({ input, operation } satisfies QpdfRequest, [input]);
    });
  } finally {
    worker.terminate();
  }
}
