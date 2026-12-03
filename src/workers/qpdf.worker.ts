/// <reference lib="webworker" />
import type { QpdfOperation, QpdfRequest, QpdfResponse } from '../lib/pdf/qpdf';

declare const Module: (options: {
  locateFile: () => string;
}) => Promise<{
  callMain: (args: string[]) => number;
  FS: { writeFile: (path: string, bytes: Uint8Array) => void; readFile: (path: string) => Uint8Array };
}>;

const scope: DedicatedWorkerGlobalScope = self as unknown as DedicatedWorkerGlobalScope;

function qpdfArgs(operation: QpdfOperation): string[] {
  switch (operation.kind) {
    case 'compress':
      return ['--object-streams=generate', '--recompress-flate', '--compression-level=9'];
    case 'remove-metadata':
      return ['--remove-metadata', '--remove-info'];
    case 'unlock':
      return [`--password=${operation.password}`, '--decrypt'];
    case 'change-password':
    case 'protect':
      return [
        ...('password' in operation ? [`--password=${operation.password}`] : []),
        '--encrypt',
        `--user-password=${operation.newPassword}`,
        `--owner-password=${crypto.randomUUID()}`,
        '--bits=256',
        '--',
      ];
  }
}

scope.onmessage = async ({ data: { input, operation } }: MessageEvent<QpdfRequest>) => {
  try {
    const assets = '/wasm/pdf/';
    scope.importScripts(`${assets}qpdf.js`);
    const processor = await Module({ locateFile: () => `${assets}qpdf.wasm` });
    processor.FS.writeFile('/input.pdf', new Uint8Array(input));
    const status = processor.callMain(['/input.pdf', ...qpdfArgs(operation), '/output.pdf']);
    if (status !== 0) {
      throw new Error('This PDF could not be processed.');
    }
    const output = processor.FS.readFile('/output.pdf').slice();
    scope.postMessage({ output } satisfies QpdfResponse, [output.buffer]);
  } catch {
    const message = 'password' in operation
      ? 'The PDF could not be opened. Check the file and its password.'
      : 'This PDF could not be processed. Check that it is valid and unlocked.';
    scope.postMessage({ error: message } satisfies QpdfResponse);
  }
};
