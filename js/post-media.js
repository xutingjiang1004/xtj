'use strict';
(function(root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.XtjPostMedia = api;
})(typeof window !== 'undefined' ? window : globalThis, function() {
  var MAX_POST_IMAGES = 18;
  var MAX_POST_FILE_BYTES = 50 * 1024 * 1024;
  function mediaUrl(post, value, position) {
    if (typeof window === 'undefined' || !post.id || !/^[0-9a-f-]{36}$/i.test(String(post.id)) || !window.XTJ_CONFIG) return value;
    try {
      var url = new URL(value), origin = new URL(window.XTJ_CONFIG.SUPABASE_URL).origin;
      if (url.origin !== origin || !url.pathname.startsWith('/storage/v1/object/public/uploads/posts/')) return value;
      return (window.API_BASE || '').replace(/\/$/, '') + '/api/post/' + encodeURIComponent(post.id) + '/media/' + position;
    } catch (_) { return value; }
  }
  // ★ 2026-11-02：上传时另存了一份 480px 缩略图，地址按 position 存在帖子的 meta.thumbs 里。
  // 信息流列表用缩略图，点开查看器仍用原图；旧帖没有缩略图就回退到原来的做法。
  function storedThumb(post, position) {
    try {
      var meta = post && post._contentMeta;
      if (!meta && post && typeof post.content === 'string' && post.content.trim().charAt(0) === '{') {
        try {
          var parsed = JSON.parse(post.content);
          if (parsed && typeof parsed === 'object') meta = parsed.meta || parsed;
        } catch (_) {}
      }
      var list = meta && Array.isArray(meta.thumbs) ? meta.thumbs : null;
      if (!list) return '';
      var value = list[position];
      if (typeof value !== 'string') return '';
      var trimmed = value.trim();
      return /^(?:https?:\/\/|\/(?!\/))/i.test(trimmed) ? trimmed : '';
    } catch (_) { return ''; }
  }
  function getPostMediaItems(post) {
    post = post || {};
    var list = Array.isArray(post.media_items) ? post.media_items : post.attachments;
    if (Array.isArray(list) && list.length) {
      return list.map(function(item, origIndex) { return { item: item, origIndex: origIndex }; })
        .filter(function(entry) { return entry.item && typeof entry.item.media_url === 'string' && entry.item.media_url; })
        .map(function(entry) {
          var item = entry.item;
          var position = Number.isInteger(item.position) ? item.position : entry.origIndex;
          var display = mediaUrl(post, item.media_url, position);
          var thumb = storedThumb(post, position);
          return Object.assign({}, item, { width: item.width || (!item.id && (post.media_width || post.width || (post._contentMeta && post._contentMeta.w))) || null,
          height: item.height || (!item.id && (post.media_height || post.height || (post._contentMeta && post._contentMeta.h))) || null,
          media_url: display,
          preview_url: thumb || (typeof window !== 'undefined' && window.xtjMediaPreviewUrl ? window.xtjMediaPreviewUrl(display) : display),
          position: position }); })
        .sort(function(a, b) { return a.position - b.position; });
    }
    if (!post.media_url) return [];
    var meta = post._contentMeta || {};
    var original = mediaUrl(post, post.media_url, 0);
    var thumb = storedThumb(post, 0);
    return [{ media_url: original, preview_url: thumb || (typeof window !== 'undefined' && window.xtjMediaPreviewUrl ? window.xtjMediaPreviewUrl(original) : original), media_type: /^(video|audio)$/.test(post.media_type) ? post.media_type : 'image', position: 0,
      width: post.media_width || post.width || meta.w || null, height: post.media_height || post.height || meta.h || null,
      file_size: meta.fileSize || null }];
  }
  function gridColumns(count) { return count === 1 ? 1 : (count === 2 || count === 4 ? 2 : 3); }
  var EXT_TYPE = { '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.png':'image/png', '.gif':'image/gif', '.webp':'image/webp', '.avif':'image/avif', '.bmp':'image/bmp', '.mp4':'video/mp4', '.webm':'video/webm', '.mov':'video/quicktime', '.m4v':'video/mp4', '.mp3':'audio/mpeg', '.m4a':'audio/mp4', '.wav':'audio/wav', '.aac':'audio/aac', '.ogg':'audio/ogg' };
  function effectiveType(file) {
    var type = String(file && file.type || '').toLowerCase();
    if (type) return type;
    var ext = (String(file && file.name || '').match(/(\.[a-z0-9]+)$/i) || ['', ''])[1].toLowerCase();
    return EXT_TYPE[ext] || '';
  }
  function validateSelection(files) {
    var list = Array.from(files || []);
    if (!list.length) return list;
    if (list.some(function(f) { var type = effectiveType(f); return !f || !/^(image|video|audio)\//.test(type) || /\.(svgz?|html?|xml|swf)$/i.test(f.name || '') || /^image\/svg\+xml/i.test(type); })) throw new Error('仅支持图片、视频或音频，不支持可执行文件');
    if (list.some(function(f) { return /^image\/(heic|heif|tiff?)$/i.test(effectiveType(f)) || /\.(heic|heif|tiff?)$/i.test(f.name || ''); })) throw new Error('暂不支持 HEIC/HEIF/TIFF 图片，请转换为 JPG 或 PNG 后再上传');
    if (list.some(function(f) { return f.size > MAX_POST_FILE_BYTES; })) throw new Error('每个文件不能超过50MB');
    var images = list.every(function(f) { return effectiveType(f).startsWith('image/'); });
    if (!images && list.length > 1) throw new Error('视频或音频只能选择一个，不能与图片混合');
    if (images && list.length > MAX_POST_IMAGES) throw new Error('最多选择' + MAX_POST_IMAGES + '张图片');
    return list;
  }
  // Stop assigning new work after the first failure, but await every in-flight
  // upload before the caller cleans paths. Late uploads cannot recreate orphans.
  async function mapUploads(files, upload, concurrency) {
    var result = new Array(files.length), next = 0, failure = null;
    async function worker() {
      while (!failure && next < files.length) {
        var index = next++;
        try { result[index] = await upload(files[index], index); }
        catch (error) { if (!failure) failure = error; }
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency || 3, files.length) }, worker));
    if (failure) throw failure;
    return result;
  }
  return { MAX_POST_IMAGES: MAX_POST_IMAGES, MAX_POST_FILE_BYTES: MAX_POST_FILE_BYTES, getPostMediaItems: getPostMediaItems,
    gridColumns: gridColumns, validateSelection: validateSelection, mapUploads: mapUploads, effectiveType: effectiveType };
});
