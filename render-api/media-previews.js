'use strict';
const crypto = require('node:crypto');
const { mediaTraffic } = require('./media-traffic');
const VARIANT = 'hd1080-q80-v1', MAX_SOURCE = 50 * 1024 * 1024;
function cleanTag(value) { return String(value || '').replace(/^W\//, '').replace(/^"|"$/g, ''); }
function sourceInfo(data) {
  const meta = data && data.metadata || {};
  return { tag: cleanTag(data && (data.etag || data.eTag) || meta.eTag || meta.etag || data && data.version),
    size: Number((data && data.size) ?? meta.size), type: String(data && (data.contentType || data.content_type) || meta.mimetype || '') };
}
function previewTag(bucket, path, tag, variant = '') {
  return '"xtj-' + crypto.createHash('sha256').update(VARIANT + variant + '\0' + bucket + '\0' + path + '\0' + tag).digest('hex') + '"';
}
// G-H3: 落盘缩略图的确定性路径，与 render-api/photo-create.js 的
// getPhotoDerivativePaths().thumbnailPath 用同一派生规则（sha256(原图路径)），
// 删除/去重清理已按该规则引用它。原图本身永不改写，只落盘这一份派生预览。
function photoThumbPath(storagePath) {
  return 'photos/thumbs/' + crypto.createHash('sha256').update(String(storagePath || '')).digest('hex') + '.webp';
}
// 缩略图与列表大图分开出图：个人动态只要 96px，没必要排进 1080px 的队列，
// 更没必要让微信去抓 1.2MB 的原图。
const WIDTHS = [240, 480, 1080];
function wantedWidth(value) {
  const width = parseInt(value, 10);
  return WIDTHS.includes(width) ? width : 1080;
}
function wantedFormat(value) {
  const format = String(value || '').toLowerCase();
  return format === 'jpeg' || format === 'jpg' ? 'jpeg' : 'webp';
}
function variantKey(width, format) {
  return (width === 1080 ? '' : ':w' + width) + (format === 'webp' ? '' : ':jpeg');
}
function matches(value, tag) { return String(value || '').split(',').some(v => v.trim().replace(/^W\//, '') === tag); }

function createMediaPreviews({ supabase, sharp, fetchImpl = fetch, traffic = mediaTraffic, now = () => Date.now(), maxBytes = 24 * 1024 * 1024, isRestricted = () => false } = {}) {
  const cache = new Map(), pending = new Map(), recent = new Map();
  let bytes = 0, working = false;
  const queue = [];
  function put(key, body) {
    if (body.length > maxBytes) return;
    if (cache.has(key)) bytes -= cache.get(key).length;
    cache.delete(key); cache.set(key, body); bytes += body.length;
    while (bytes > maxBytes) { const first = cache.keys().next().value; bytes -= cache.get(first).length; cache.delete(first); }
  }
  function get(key) { const body = cache.get(key); if (body) { cache.delete(key); cache.set(key, body); } return body; }
  async function info(bucket, path) {
    const r = await supabase.storage.from(bucket).info(path);
    if (!r || r.error || !r.data) throw Error('preview_source_unavailable');
    const data = sourceInfo(r.data);
    if (!data.tag || !Number.isSafeInteger(data.size) || data.size <= 0 || data.size > MAX_SOURCE || !/^image\/(?!svg)[a-z0-9.+-]+$/i.test(data.type)) throw Error('preview_source_unsupported');
    return data;
  }
  function schedule(work, signal) {
    if (signal?.aborted) return Promise.reject(signal.reason);
    // 原来是 16，一页帖子图片就能把队列占满，随后个人动态页的缩略图请求
    // 直接被拒（preview_busy → 图片破图），点重试还是同一个结果。
    // 排队上限放宽到 64，让请求等前面的编码结束，而不是当场失败。
    if (queue.length >= 64) return Promise.reject(Error('preview_busy'));
    return new Promise((resolve, reject) => {
      const item = { work, resolve, reject, at: now(), stop: null };
      const remove = error => {
        const index = queue.indexOf(item);
        if (index < 0) return;
        queue.splice(index, 1); item.stop(); reject(error);
      };
      const aborted = () => remove(signal.reason);
      const timer = setTimeout(() => remove(Error('preview_busy')), 30000);
      item.stop = () => { clearTimeout(timer); signal?.removeEventListener('abort', aborted); };
      signal?.addEventListener('abort', aborted, { once: true });
      queue.push(item); pump();
    });
  }
  async function pump() {
    if (working || !queue.length) return;
    working = true;
    const item = queue.shift();
    item.stop();
    try {
      if (now() - item.at > 30000 || isRestricted()) throw Error('preview_busy');
      item.resolve(await item.work());
    } catch (error) { item.reject(error); }
    finally { working = false; void pump(); }
  }
  async function encode(input, width = 1080, format = 'webp') {
    // An independent display copy. Originals are never rewritten or replaced.
    // 2026-10-28：列表统一用 1080px / q80 —— 之前 1920/q90 单张约 540-740KB，
    // 一页 3 张就 2MB，既拖慢首屏，也让免费实例的串行编码长期占满进程。
    // 点开大图仍走原图字节（不带 preview 参数），分辨率与画质不受此影响。
    // 2026-11-02：缩略图（w=240）与微信封面（format=jpeg）单独出图，
    // 微信抓取端对 webp 支持不稳定，直接用 webp 会抓不到封面。
    // One decoder at a time bounds free-instance memory.
    const resized = sharp(input, { animated: false, limitInputPixels: 64 * 1024 * 1024 })
      .rotate().resize({ width, height: width, fit: 'inside', withoutEnlargement: true });
    if (format === 'jpeg') {
      return resized.jpeg({ quality: width <= 480 ? 78 : 84, mozjpeg: true }).timeout({ seconds: 15 }).toBuffer();
    }
    return resized.webp({ quality: width <= 240 ? 72 : width <= 480 ? 76 : 80, alphaQuality: 100, effort: 4 }).timeout({ seconds: 15 }).toBuffer();
  }
  async function download(bucket, path, expected, signal) {
    signal.throwIfAborted();
    const signed = await supabase.storage.from(bucket).createSignedUrl(path, 60);
    signal.throwIfAborted();
    if (!signed || signed.error || !signed.data?.signedUrl) throw Error('preview_source_unavailable');
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 30000);
    const aborted = () => controller.abort(signal.reason);
    signal.addEventListener('abort', aborted, { once: true });
    let reader;
    try {
      traffic.request(bucket, path);
      const response = await fetchImpl(signed.data.signedUrl, { redirect: 'error', signal: controller.signal });
      if (response.status !== 200 || !response.body) { if (response.body) await response.body.cancel(); throw Error('preview_source_unavailable'); }
      const actual = cleanTag(response.headers.get('etag'));
      if (actual && actual !== expected.tag) { await response.body.cancel(); throw Error('preview_source_changed'); }
      reader = response.body.getReader(); const chunks = []; let total = 0;
      while (true) {
        const part = await reader.read(); if (part.done) break;
        total += part.value.byteLength; traffic.read(bucket, path, part.value.byteLength);
        if (total > MAX_SOURCE || total > expected.size) throw Error('preview_source_too_large');
        chunks.push(Buffer.from(part.value));
      }
      if (total !== expected.size) throw Error('preview_source_changed');
      return Buffer.concat(chunks, total);
    } finally { clearTimeout(timer); signal.removeEventListener('abort', aborted); if (reader) { await reader.cancel().catch(() => {}); reader.releaseLock(); } }
  }
  // G-H3: 读上传时落盘的缩略图。任何异常（不存在、类型不对、超限、客户端无
  // download 方法）都返回 null，调用方回退实时编码，绝不因此失败请求。
  async function readPersistedThumb(bucket, path, signal) {
    signal.throwIfAborted();
    const store = supabase.storage.from(bucket);
    if (!store || typeof store.download !== 'function') return null;
    const result = await store.download(photoThumbPath(path));
    if (!result || result.error || !result.data) return null;
    const blob = result.data;
    if (blob.type && !/^image\//i.test(blob.type)) return null;
    const buf = Buffer.from(await blob.arrayBuffer());
    if (buf.length <= 0 || buf.length > maxBytes) return null;
    return buf;
  }
  // G-H3: 把编码好的 1080/webp 副本落盘。尽力而为：失败就当没写过，
  // 预览路由会在首次访问时实时编码并重建，绝不阻塞上传响应。
  async function persistThumb(bucket, path, buffer) {
    try {
      const store = supabase.storage.from(bucket);
      if (!store || typeof store.upload !== 'function') return;
      await store.upload(photoThumbPath(path), buffer, { contentType: 'image/webp', upsert: true });
    } catch (_) { /* best-effort only */ }
  }
  function untilAborted(promise, signal) {
    return new Promise((resolve, reject) => {
      const aborted = () => { signal.removeEventListener('abort', aborted); reject(signal.reason); };
      promise.then(value => { signal.removeEventListener('abort', aborted); resolve(value); }, error => { signal.removeEventListener('abort', aborted); reject(error); });
      if (signal.aborted) aborted();
      else signal.addEventListener('abort', aborted, { once: true });
    });
  }
  async function body(bucket, path, source, signal, width = 1080, format = 'webp') {
    signal.throwIfAborted();
    const variant = variantKey(width, format);
    const key = previewTag(bucket, path, source.tag, variant), saved = get(key);
    if (saved) { traffic.previewHit(); return saved; }
    let entry = pending.get(key);
    if (!entry) {
      entry = { controller: new AbortController(), clients: 0, finished: false };
      entry.promise = schedule(async () => {
        // A previous client may have left during encoding. Reuse the finished
        // display copy instead of downloading its original again for a retry.
        const ready = get(key);
        if (ready) { traffic.previewHit(); return ready; }
        // G-H3: 先读上传时落盘的缩略图（photos/thumbs/<sha256>.webp，1080/webp）。
        // 冷启动/进程重启后不再重新下载原图再编码；读不到或不合规则就回退实时编码。
        // 只用于默认档（1080/webp），240/480/jpeg 仍实时编码。原图路径唯一、
        // upsert:false，同一路径的原图字节不会被替换，落盘件不会过期。
        if (width === 1080 && format === 'webp') {
          try {
            const persisted = await readPersistedThumb(bucket, path, entry.controller.signal);
            if (persisted) { put(key, persisted); traffic.previewHit(); return persisted; }
          } catch (_) { /* fall through to live encode */ }
        }
        const input = await download(bucket, path, source, entry.controller.signal);
        entry.controller.signal.throwIfAborted();
        const result = await encode(input, width, format);
        // libvips work already in progress is bounded by its timeout. Retain
        // its finished copy even if the last client disconnected meanwhile;
        // every later use still checks current permissions and source version.
        put(key, result); traffic.generated(); return result;
      }, entry.controller.signal).finally(() => {
        entry.finished = true;
        if (pending.get(key) === entry) pending.delete(key);
      });
      pending.set(key, entry);
    }
    entry.clients++;
    try { return await untilAborted(entry.promise, signal); }
    finally {
      if (!--entry.clients && !entry.finished) {
        entry.controller.abort(Error('preview_cancelled'));
        if (pending.get(key) === entry) pending.delete(key);
      }
    }
  }
  return {
    async stream(req, res, { bucket, path }) {
      if (res.destroyed) return;
      const width = wantedWidth(req.query && req.query.w);
      const format = wantedFormat(req.query && req.query.format);
      const mime = format === 'jpeg' ? 'image/jpeg' : 'image/webp';
      const controller = new AbortController(), closed = () => controller.abort(Error('preview_cancelled'));
      res.on('close', closed);
      try {
        if (traffic.identify) traffic.identify(bucket,path,req.params && req.params.id);
        const source = await info(bucket, path), etag = previewTag(bucket, path, source.tag, variantKey(width, format));
        if (controller.signal.aborted) return;
        // ★ 2026-11-02：与原图代理保持一致，私有缓存 7 天。预览档由原图确定性派生，
        //   ETag 里带源文件 tag，源文件内容变了 ETag 就会变，缓存不会拿到过期副本。
        res.set({ 'Cache-Control': 'private, max-age=604800, must-revalidate', ETag: etag, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-XTJ-Media-Variant': VARIANT + variantKey(width, format) });
        // A deterministic validator survives server restarts. Fresh permission
        // checks happen in the caller, and fresh source metadata is checked above.
        if (matches(req.headers['if-none-match'], etag)) { traffic.revalidated(); return res.status(304).end(); }
        if (req.method === 'HEAD') return res.status(200).type(mime).end();
        const result = await body(bucket, path, source, controller.signal, width, format);
        if (req.destroyed || res.destroyed) return;
        return res.status(200).set('Content-Length', String(result.length)).type(mime).end(result);
      } catch (error) { if (!controller.signal.aborted) throw error; }
      finally { res.removeListener('close', closed); }
    },
    async rememberUpload({ bucket, path, owner, input, metadata }) {
      const tag = crypto.createHash('md5').update(input).digest('hex'), swap = metadata.orientation >= 5 && metadata.orientation <= 8;
      recent.set(bucket + '\0' + path, { owner, at: now(), tag, info: { fileSize: input.length,
        width: swap ? metadata.height : metadata.width, height: swap ? metadata.width : metadata.height,
        exif: metadata.orientation ? { orientation: metadata.orientation } : null,
        sha256: crypto.createHash('sha256').update(input).digest('hex') } });
      while (recent.size > 128) recent.delete(recent.keys().next().value);
      // Do not retain the original buffer or background-decode an unbounded
      // number of uploads. The upload caller awaits this bounded operation.
      if (working || queue.length) return;
      // The display copy is an optimisation: encoding it must not hold the upload response. The queue is bounded and a
      // failed or skipped encode is rebuilt on first view (the preview route already handles a miss).
      // G-H3: 编码好的副本同时落盘到 photos/thumbs/，进程重启/冷启动后直接读
      // 落盘件，不再重新下载原图再编码；落盘失败也不影响本次上传与内存缓存。
      schedule(async () => {
        const encoded = await encode(input);
        put(previewTag(bucket, path, tag), encoded);
        await persistThumb(bucket, path, encoded);
      }).catch(() => {});
    },
    async inspectedUpload(bucket, path, owner) {
      const item = recent.get(bucket + '\0' + path);
      if (!item || item.owner !== owner || now() - item.at > 300000) return null;
      let current;
      try { current = await info(bucket, path); }
      catch (error) {
        // Incomplete Storage /object/info/ fields (e.g. missing etag/mimetype on fresh upload):
        // return null so photo-create falls back to inspectPhotoOriginal instead of aborting with 503.
        if (error && error.message === 'preview_source_unsupported') return null;
        error.transient = true;
        throw error;
      }
      return current.tag === item.tag && current.size === item.info.fileSize ? { ...item.info } : null;
    },
    inspect: () => ({ bytes, entries: cache.size, pending: pending.size, queued: queue.length })
  };
}
module.exports = { createMediaPreviews, previewTag, photoThumbPath, sourceInfo, VARIANT };
