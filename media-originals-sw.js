'use strict';
importScripts('/media-digest.js');
// Persistent original bytes are never an authorization cache. Every reuse must
// receive a fresh 304 from the server after its current permission checks.
const ORIGINAL_CACHE = 'xtj-original-media-v1';
const ORIGINAL_MAX_BYTES = 256 * 1024 * 1024;
const ORIGINAL_MAX_FILE_BYTES = 64 * 1024 * 1024;
const ORIGINAL_MAX_AGE = 30 * 86400000;
let originalGeneration = 0, originalWrites = Promise.resolve();
let originalSeeds = Promise.resolve(), originalSeedPending = 0;
let originalSeedController = null;
function originalKey(request) {
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || request.headers.has('range')) return null;
  if (!/^\/api\/(?:photo\/(?:[0-9a-f-]{36}|shared\/[A-Za-z0-9_-]{60,6000}\/[0-9a-f-]{36})\/media|post\/[0-9a-f-]{36}\/media\/(?:0|[1-9]\d?))$/i.test(url.pathname)) return null;
  // Retry nonces must not create another copy of the same original. Do not
  // intercept requests carrying any other query parameter or credentials.
  if ([...url.searchParams.keys()].some(key => !['xtj_retry','preview'].includes(key)) || (url.searchParams.has('preview') && url.searchParams.get('preview') !== '1')) return null;
  const preview = url.searchParams.get('preview');
  url.search = ''; if (preview) url.searchParams.set('preview', '1'); return new Request(url.href);
}
function originalWrite(work) {
  originalWrites = originalWrites.catch(() => {}).then(work);
  return originalWrites;
}
async function trimOriginals(cache) {
  const entries = [];
  for (const key of await cache.keys()) {
    const saved = await cache.match(key);
    entries.push({ key, size: Number(saved.headers.get('X-XTJ-Cached-Bytes')) || 0, at: Number(saved.headers.get('X-XTJ-Cached-At')) || 0 });
  }
  entries.sort((a, b) => a.at - b.at);
  let bytes = entries.reduce((sum, entry) => sum + entry.size, 0);
  for (const entry of entries) {
    if (Date.now() - entry.at <= ORIGINAL_MAX_AGE && bytes <= ORIGINAL_MAX_BYTES) break;
    await cache.delete(entry.key); bytes -= entry.size;
  }
}
async function originalResponse(event, key) {
  const generation = originalGeneration;
  let cache, saved;
  try {
    cache = await caches.open(ORIGINAL_CACHE); saved = await cache.match(key);
    if (saved && Date.now() - Number(saved.headers.get('X-XTJ-Cached-At')) > ORIGINAL_MAX_AGE) saved = null;
  } catch (_) {} // Storage being full/disabled must not prevent ordinary loads.
  const headers = new Headers(event.request.headers);
  if (saved && saved.headers.get('ETag')) headers.set('If-None-Match', saved.headers.get('ETag'));
  // The browser's no-cors image request needs same-origin mode to carry the
  // conditional header. Cookies stay on the existing same-origin request.
  // On the first worker visit, retain the browser's existing HTTP-cache bytes
  // while forcing a current server validation; installation must not cause a
  // one-time redownload of originals already stored by the browser.
  let response;
  try {
    response = await fetch(new Request(event.request, { mode: 'same-origin', headers, cache: saved ? 'no-store' : 'no-cache', redirect: 'error' }));
  } catch (_) {
    // FIX CACHE-03: OSS 直传帖的 /api/post/:id/media/:n 在鉴权后 302 到 OSS。
    // redirect:'error' 会让这类图片整体失败；把请求交回浏览器按原样跟随重定向，
    // 同时不把重定向响应当成可缓存的鉴权结果。
    if (generation !== originalGeneration) return new Response('', { status: 401 });
    return fetch(event.request);
  }
  if (generation !== originalGeneration) return new Response('', { status: 401 });
  if (response.headers.get('X-XTJ-Service-Status') === 'egress_quota_exceeded') {
    event.waitUntil(self.clients.matchAll({ type: 'window' }).then(clients => clients.forEach(client => client.postMessage({ type: 'XTJ_SERVICE_RESTRICTED' }))));
  }
  if (response.status === 304 && saved) {
    const reusedHeaders = new Headers(saved.headers);
    reusedHeaders.set('Cache-Control', 'private, no-cache, must-revalidate');
    reusedHeaders.set('X-XTJ-Media-Cache', 'revalidated');
    reusedHeaders.set('X-XTJ-Cached-At', String(Date.now()));
    const reused = new Response(saved.body, { status: 200, headers: reusedHeaders });
    const copy = reused.clone();
    event.waitUntil(originalWrite(() => generation === originalGeneration ? cache.put(key, copy) : null).catch(() => {}));
    return reused;
  }
  // Fail closed on offline, 401, 403, 404, quota limits and server errors. Never
  // return an old body as an offline or stale-while-revalidate fallback.
  if ([401, 403, 404].includes(response.status) && cache) event.waitUntil(originalWrite(() => cache.delete(key)).catch(() => {}));
  const bytes = Number(response.headers.get('Content-Length'));
  if (cache && response.status === 200 && response.headers.get('ETag') && /^image\//i.test(response.headers.get('Content-Type') || '') && bytes > 0 && bytes <= ORIGINAL_MAX_FILE_BYTES) {
    const storedHeaders = new Headers(response.headers);
    storedHeaders.delete('Vary'); storedHeaders.delete('Content-Encoding');
    storedHeaders.set('X-XTJ-Cached-At', String(Date.now())); storedHeaders.set('X-XTJ-Cached-Bytes', String(bytes));
    const copy = new Response(response.clone().body, { status: 200, headers: storedHeaders });
    event.waitUntil(originalWrite(async () => {
      if (generation !== originalGeneration) return;
      await cache.put(key, copy); await trimOriginals(cache);
    }).catch(() => {}));
  }
  return response;
}
// Private Storage images (chat attachments, profile images) are shown through
// signed links. The signature changes every time the server signs the object,
// so the browser's HTTP cache never recognised the same picture and downloaded
// it again on every chat open. Key the device copy by bucket and object path
// instead. Object names carry a timestamp/random part and are never reused, and
// the cache can only be read by a page that already holds a valid signed link.
const SIGNED_CACHE = 'xtj-signed-media-v1';
const SIGNED_MAX_BYTES = 160 * 1024 * 1024;
const SIGNED_MAX_FILE_BYTES = 24 * 1024 * 1024;
const SIGNED_MAX_AGE = 30 * 86400000;
let signedWrites = Promise.resolve(), signedCorsBrokenUntil = 0;
const SIGNED_CORS_COOLDOWN = 60000; // 单次瞬时断网只熔断 60 秒，不再永久关闭缓存
// FIX CACHE-06: 退出登录清理必须让在途的签名图写入作废，否则缓存会被重新创建。
let signedGeneration = 0;
function signedKey(request) {
  if (request.method !== 'GET' || request.destination !== 'image' || request.headers.has('range')) return null;
  let url;
  try { url = new URL(request.url); } catch (_) { return null; }
  if (url.protocol !== 'https:' || !/\.supabase\.co$/i.test(url.hostname)) return null;
  if (!url.searchParams.get('token')) return null;
  const match = url.pathname.match(/^\/storage\/v1\/object\/sign\/([^/]+)\/(.+)$/);
  if (!match || !/^(?:dm-private|uploads|photo-wall)$/.test(match[1])) return null;
  return new Request(self.location.origin + '/__xtj_signed__/' + match[1] + '/' + match[2]);
}
async function trimSigned(cache) {
  const entries = [];
  for (const key of await cache.keys()) {
    const saved = await cache.match(key);
    if (saved) entries.push({ key, size: Number(saved.headers.get('X-XTJ-Cached-Bytes')) || 0, at: Number(saved.headers.get('X-XTJ-Cached-At')) || 0 });
  }
  entries.sort((a, b) => a.at - b.at);
  let bytes = entries.reduce((sum, entry) => sum + entry.size, 0);
  for (const entry of entries) {
    if (Date.now() - entry.at <= SIGNED_MAX_AGE && bytes <= SIGNED_MAX_BYTES) break;
    await cache.delete(entry.key); bytes -= entry.size;
  }
}
async function signedResponse(event, key) {
  const generation = signedGeneration;
  try {
    const cache = await caches.open(SIGNED_CACHE), saved = await cache.match(key);
    if (generation !== signedGeneration) return new Response('', { status: 401 });
    if (saved && Date.now() - Number(saved.headers.get('X-XTJ-Cached-At')) <= SIGNED_MAX_AGE) return saved;
  } catch (_) {} // Full or disabled storage must not stop pictures from loading.
  if (Date.now() < signedCorsBrokenUntil) return fetch(event.request);
  let response;
  try { response = await fetch(event.request.url, { mode: 'cors', credentials: 'omit' }); }
  catch (err) {
    if (generation !== signedGeneration) return new Response('', { status: 401 });
    if (!err || err.name !== 'AbortError') signedCorsBrokenUntil = Date.now() + SIGNED_CORS_COOLDOWN;
    return fetch(event.request);
  }
  if (generation !== signedGeneration) return new Response('', { status: 401 });
  // 请求成功即重置熔断，冷却期内恢复也立即重新启用缓存
  signedCorsBrokenUntil = 0;
  const bytes = Number(response.headers.get('Content-Length'));
  if (response.status === 200 && /^image\//i.test(response.headers.get('Content-Type') || '') && bytes > 0 && bytes <= SIGNED_MAX_FILE_BYTES) {
    const headers = new Headers(response.headers);
    headers.delete('Content-Encoding');
    headers.set('X-XTJ-Cached-At', String(Date.now())); headers.set('X-XTJ-Cached-Bytes', String(bytes));
    const copy = new Response(response.clone().body, { status: 200, headers });
    event.waitUntil((signedWrites = signedWrites.catch(() => {}).then(async () => {
      if (generation !== signedGeneration) return;
      const cache = await caches.open(SIGNED_CACHE); await cache.put(key, copy); await trimSigned(cache);
    })).catch(() => {}));
  }
  return response;
}
self.addEventListener('fetch', event => {
  const key = originalKey(event.request);
  if (key) { event.respondWith(originalResponse(event, key)); return; }
  const signed = signedKey(event.request);
  if (signed) event.respondWith(signedResponse(event, signed));
});
self.addEventListener('message', event => {
  const source = event.source;
  if (!source?.url || new URL(source.url).origin !== self.location.origin) return;
  if (event.data?.type === 'XTJ_CLEAR_ORIGINAL_MEDIA') {
    originalGeneration++;
    signedGeneration++;
    signedCorsBrokenUntil = 0; // 清缓存时一并重置 CORS 熔断
    if (originalSeedController) originalSeedController.abort();
    // FIX CACHE-06: 删除排到所有在途写入之后，避免 clear 先删、随后 put 把上一账号的私有图重新写回。
    event.waitUntil(originalWrite(() => caches.delete(ORIGINAL_CACHE)).catch(() => {})
      .then(() => (signedWrites = signedWrites.catch(() => {}).then(() => caches.delete(SIGNED_CACHE))).catch(() => {}))
      .then(() => event.ports?.[0]?.postMessage({ ok: true })));
  }
  if (event.data?.type === 'XTJ_SEED_ORIGINAL_MEDIA') {
    const generation = originalGeneration;
    if (originalSeedPending >= 24) { event.ports?.[0]?.postMessage({ ok:false }); return; }
    originalSeedPending++;
    const seed = originalSeeds.catch(() => {}).then(async () => {
      if (generation !== originalGeneration) return false;
      const blob = event.data.blob;
      if (!(blob instanceof Blob) || !blob.size || blob.size > ORIGINAL_MAX_FILE_BYTES) return false;
      const key = originalKey(new Request(new URL(event.data.url, self.location.origin)));
      if (!key || new URL(key.url).search) return false;
      // A new HEAD checks current ownership, deletion and the exact stored
      // version without transferring the original body back to its uploader.
      const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 15000);
      originalSeedController = controller;
      let head;
      try {
        head = await fetch(new Request(key, { method: 'HEAD', credentials: 'include', cache: 'no-store', redirect: 'error', signal: controller.signal }));
      } finally {
        clearTimeout(timer);
        if (originalSeedController === controller) originalSeedController = null;
      }
      if (generation !== originalGeneration || controller.signal.aborted) return false;
      if (!head.ok || Number(head.headers.get('Content-Length')) !== blob.size || !/^image\//i.test(head.headers.get('Content-Type') || '')) return false;
      if (!await XtjMediaDigest.matches(blob, head.headers.get('ETag'))) return false;
      const headers = new Headers(head.headers);
      headers.set('Cache-Control', 'private, no-cache, must-revalidate');
      headers.set('X-XTJ-Cached-At', String(Date.now())); headers.set('X-XTJ-Cached-Bytes', String(blob.size));
      headers.delete('Content-Encoding'); headers.delete('Vary');
      return originalWrite(async () => {
        if (generation !== originalGeneration) return false;
        const cache = await caches.open(ORIGINAL_CACHE);
        await cache.put(key, new Response(blob, { headers })); await trimOriginals(cache); return true;
      });
    }).catch(() => false);
    originalSeeds = seed;
    event.waitUntil(seed.then(ok => event.ports?.[0]?.postMessage({ ok })).finally(() => { originalSeedPending--; }));
  }
});
