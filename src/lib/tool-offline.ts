type WorkerResponse = { ok: boolean; ready?: boolean };
type WorkerCommand = { type: 'prepare'; path: string; assets: string[] } | { type: 'status'; path: string } | { type: 'clear' };

async function call(command: WorkerCommand, register = false) {
  if (!('serviceWorker' in navigator)) return { ok: false };
  if (register) await navigator.serviceWorker.register('/offline-worker.js');
  const worker = register
    ? (await navigator.serviceWorker.ready).active
    : (await navigator.serviceWorker.getRegistration())?.active;
  if (!worker) return { ok: !register, ready: false };
  const channel = new MessageChannel();
  return new Promise<WorkerResponse>(resolve => {
    const timer = setTimeout(() => { channel.port1.close(); resolve({ ok: false }); }, 90_000);
    channel.port1.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(data);
    };
    worker.postMessage(command, [channel.port2]);
  });
}

export function prepareOffline(path: string) {
  const assets = performance.getEntriesByType('resource').map(entry => entry.name);
  return call({ type: 'prepare', path, assets }, true);
}

export function offlineStatus(path: string) {
  return call({ type: 'status', path });
}

export function clearOffline() {
  return call({ type: 'clear' });
}
