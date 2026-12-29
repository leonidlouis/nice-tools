/* global self, caches */
const cacheName = 'nice-tools-offline-v1';
const origin = self.location.origin;
const assetPaths = ['/_next/static/', '/wasm/', '/workers/', '/ffmpeg/'];

function localAsset(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value, origin);
    return url.origin === origin && !url.search && assetPaths.some(path => url.pathname.startsWith(path)) ? url : null;
  } catch {
    return null;
  }
}

function localPage(path) {
  if (typeof path !== 'string' || !/^\/(?:[a-z0-9-]+\/)*[a-z0-9-]+$/.test(path)) return null;
  return new URL(path, origin);
}

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => {
      const cached = await caches.match(url.pathname, { cacheName });
      if (cached) return cached;
      // Copies prepared before tools moved from /tools/x to /x, and bookmarks to the old address, still open.
      const other = url.pathname.startsWith('/tools/') ? url.pathname.slice(6) : `/tools${url.pathname}`;
      if (await caches.match(other, { cacheName })) return Response.redirect(other);
      return new Response(
        '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Connection needed · Nice Tools</title><main><h1>Connection needed</h1><p>Open this tool online and prepare it to use it offline.</p><a href="/">Nice Tools</a></main></html>',
        { status: 503, headers: { 'Content-Type': 'text/html;charset=utf-8' } },
      );
    }));
  } else if (localAsset(url.href)) {
    event.respondWith((async () => {
      if (url.pathname.startsWith('/_next/static/')) {
        const cached = await caches.match(request, { cacheName });
        if (cached) return cached;
      }
      return fetch(request).catch(async error => {
        const cached = await caches.match(request, { cacheName });
        if (cached) return cached;
        throw error;
      });
    })());
  }
});

self.addEventListener('message', event => {
  const reply = event.ports[0];
  if (!reply) return;
  event.waitUntil((async () => {
    try {
      const { type, path, assets } = event.data ?? {};
      if (type === 'clear') {
        await caches.delete(cacheName);
        reply.postMessage({ ok: true });
        return;
      }
      const page = localPage(path);
      if (!page) throw new Error('Choose a public tool page.');
      if (type === 'status') {
        reply.postMessage({ ok: true, ready: Boolean(await caches.match(page, { cacheName })) });
        return;
      }
      if (type !== 'prepare' || !Array.isArray(assets)) throw new Error('The offline request was invalid.');
      const resources = [...new Set(assets.flatMap(value => localAsset(value)?.href ?? []))];
      if (resources.length > 512) throw new Error('Open this tool in a fresh tab to prepare it.');
      const cache = await caches.open(cacheName);
      const pending = [...resources];
      await Promise.all(Array.from({ length: 4 }, async () => {
        for (let href; (href = pending.shift());) {
          const immutable = href.startsWith(`${origin}/_next/static/`);
          if (immutable && await cache.match(href)) continue;
          await cache.add(new Request(href, { cache: immutable ? 'force-cache' : 'reload' }));
        }
      }));
      await cache.add(new Request(page.href, { cache: 'reload' }));
      reply.postMessage({ ok: true, ready: true });
    } catch {
      reply.postMessage({ ok: false });
    }
  })());
});
