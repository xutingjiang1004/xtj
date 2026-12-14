'use strict';
(function() {
  var entries = [], selectionVersion = 0, drag = null;
  // ★ 2026-12-06 帖子板块 P1-5：拖幽灵走合成层。
  //   旧实现每个 pointermove 都写 left/top，浏览器必须重排 + 重绘整块预览区，
  //   多图时明显掉帧。现在只记坐标，rAF 里一次性写 translate3d，命中测试也合并到同一帧。
  function dragMotionOn() {
    try {
      return document.documentElement.getAttribute('data-xtj-motion') !== 'off' &&
        !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (_) { return true; }
  }
  function ghostTransform(x, y, tail) {
    return 'translate3d(' + x + 'px,' + y + 'px,0)' + tail;
  }
  function scheduleDragFrame() {
    return typeof requestAnimationFrame === 'function' ? requestAnimationFrame(flushDragFrame) : setTimeout(flushDragFrame, 16);
  }
  function cancelDragFrame(id) {
    if (!id) return;
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id); else clearTimeout(id);
  }
  function flushDragFrame() {
    if (!drag) return;
    drag.frame = 0;
    if (drag.ghost) drag.ghost.style.transform = ghostTransform(drag.px, drag.py, drag.tail);
    var hit = document.elementFromPoint(drag.px, drag.py);
    var target = hit && hit.closest('#postMediaPreviewGrid .post-media-preview-thumb');
    if (!target || target === drag.node) return;
    var to = entries.findIndex(function (item) { return item.node === target; });
    reorder(entries.indexOf(drag.entry), to);
  }
  function finishDrag() {
    if (!drag) return;
    // 收尾必须同步补上最后一帧：pointerup 紧跟 pointermove 时 rAF 还没跑，
    // 不补这次命中测试就会丢掉最后一次换位，发布顺序直接错乱。
    cancelDragFrame(drag.frame); drag.frame = 0;
    flushDragFrame();
    clearTimeout(drag.timer);
    drag.node.classList.remove('is-dragging');
    if (drag.ghost) drag.ghost.remove();
    try { drag.node.releasePointerCapture(drag.pointerId); } catch (_) {}
    drag = null;
    var grid = document.getElementById('postMediaPreviewGrid');
    if (grid) entries.forEach(function (entry) { if (entry.node) grid.appendChild(entry.node); });
  }
  function reorder(from, to) {
    if (busy() || from === to || from < 0 || to < 0 || from >= entries.length || to >= entries.length) return false;
    entries.splice(to, 0, entries.splice(from, 1)[0]); selectionVersion++;
    var grid = document.getElementById('postMediaPreviewGrid');
    entries.forEach(function (entry, index) {
      if (!entry.node || !grid) return;
      entry.node.style.order = index;
      if (!drag) grid.appendChild(entry.node);
      entry.node.setAttribute('aria-label', '第' + (index + 1) + '张图片，可拖拽排序');
      var img = entry.node.querySelector('img');
      if (img) img.alt = '待发布图片 ' + (index + 1);
      entry.node.querySelector('.post-media-remove').setAttribute('aria-label', '移除第' + (index + 1) + '个附件');
    });
    return true;
  }
  function bindReorder(node, entry) {
    node.tabIndex = 0; node.setAttribute('role', 'group');
    node.setAttribute('aria-label', '第' + (entries.indexOf(entry) + 1) + '张图片，可拖拽排序');
    node.addEventListener('keydown', function (event) {
      if (!event.altKey || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      var offset = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
      reorder(entries.indexOf(entry), entries.indexOf(entry) + offset); node.focus();
    });
    node.addEventListener('pointerdown', function (event) {
      if (busy() || entries.length < 2 || event.button !== 0 || event.target.closest('button')) return;
      finishDrag();
      drag = { node: node, entry: entry, pointerId: event.pointerId, x: event.clientX, y: event.clientY, ghost: null, px: event.clientX, py: event.clientY, frame: 0, tail: '' };
      node.setPointerCapture(event.pointerId);
    });
    node.addEventListener('pointermove', function (event) {
      if (!drag || drag.node !== node || drag.pointerId !== event.pointerId) return;
      if (busy()) { finishDrag(); return; }
      if (!drag.ghost && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 8) return;
      event.preventDefault();
      if (!drag.ghost) {
        var rect = node.getBoundingClientRect();
        var ghostImg = node.querySelector('img');
        drag.ghost = ghostImg ? ghostImg.cloneNode() : document.createElement('div');
        drag.ghost.className = 'post-media-drag-ghost';
        drag.ghost.setAttribute('aria-hidden', 'true'); drag.ghost.removeAttribute('alt');
        drag.ghost.style.width = rect.width + 'px'; drag.ghost.style.height = rect.height + 'px';
        // 幽灵钉在视口原点，位移全部交给 transform：改 left/top 触发重排，改 transform 只走合成层。
        drag.ghost.style.left = '0px'; drag.ghost.style.top = '0px';
        drag.ghost.style.willChange = 'transform';
        // CSS 里那份 translate(-50%,-50%) scale(1.04) 会被内联 transform 顶掉，这里原样补回；
        // 缩放属于装饰性动效，「减少动态效果」下只保留居中。
        drag.tail = dragMotionOn() ? ' translate(-50%,-50%) scale(1.04)' : ' translate(-50%,-50%)';
        drag.ghost.style.transform = ghostTransform(event.clientX, event.clientY, drag.tail);
        document.body.appendChild(drag.ghost); node.classList.add('is-dragging');
      }
      drag.px = event.clientX; drag.py = event.clientY;
      if (!drag.frame) drag.frame = scheduleDragFrame();
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (name) {
      node.addEventListener(name, function (event) { if (drag && drag.pointerId === event.pointerId) finishDrag(); });
    });
  }
  // Publishing borrows the decoded original until the Feed's server URL is ready.
  // Clearing the draft must not revoke a URL still used by that transition.
  function discard(entry) {
    entry.discarded = true;
    if (!entry.retained) URL.revokeObjectURL(entry.url);
    if (entry.posterUrl) { try { URL.revokeObjectURL(entry.posterUrl); } catch (_) {} entry.posterUrl = ''; }
    if (entry.thumbUrl) { try { URL.revokeObjectURL(entry.thumbUrl); } catch (_) {} entry.thumbUrl = ''; }
  }
  // 选视频时先截一帧当封面：发帖预览、信息流、微信分享卡片都靠它，
  // 否则浏览器只给一块黑底 + 播放键，分享出去也只能退回发布者头像。
  function capturePoster(entry, done) {
    var video = document.createElement('video');
    var settled = false, drawing = false, tries = 0;
    var timer = setTimeout(function () { finish(null); }, 25000);
    function finish(blob) {
      if (settled) return; settled = true;
      clearTimeout(timer);
      video.removeAttribute('src'); try { video.load(); } catch (_) {}
      done(blob || null);
    }
    function draw() {
      if (drawing || settled) return;
      var w = video.videoWidth, h = video.videoHeight;
      // readyState < 2 时 drawImage 画出来是一张纯黑图，iOS 上尤其常见。宁可多等一会儿。
      if (!w || !h || video.readyState < 2) { retry(); return; }
      drawing = true;
      // 720 档在 3x 屏上被放大到 1380 物理像素，封面看着发虚；提到 1080 才够。
      var scale = Math.min(1, 1080 / Math.max(w, h));
      var canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      try { canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height); } catch (_) { return finish(null); }
      canvas.toBlob(function (blob) { finish(blob); }, 'image/jpeg', 0.85);
    }
    function retry() {
      if (settled || drawing) return;
      // iPhone 上解码慢，8 次 × 250ms 只有 2 秒就放弃了，poster_url 直接为空。
      // 放宽到 50 次 × 400ms（20 秒），配合下面 25 秒的总超时。
      if (tries++ >= 50) { finish(null); return; }
      setTimeout(draw, 400);
    }
    function grabFrame() {
      if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(function () { draw(); });
      setTimeout(draw, 120);
    }
    video.muted = true;
    video.defaultMuted = true;
    video.setAttribute('muted', '');
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.preload = 'auto';
    video.addEventListener('loadedmetadata', function () {
      var target = Math.min(0.1, (video.duration || 1) / 10);
      if (target > 0) { try { video.currentTime = target; } catch (_) {} }
      // iOS Safari 既不预加载也不解码，只有真的 play() 一下才会渲染出画面。
      // muted + playsinline 下允许自动播放，截到帧立刻暂停，用户看不到闪动。
      try {
        var played = video.play();
        if (played && played.then) {
          played.then(function () {
            grabFrame();
            setTimeout(function () { try { video.pause(); } catch (_) {} }, 400);
          }, function () { retry(); grabFrame(); });
        } else {
          setTimeout(function () { grabFrame(); try { video.pause(); } catch (_) {} }, 200);
        }
      } catch (_) { retry(); grabFrame(); }
    });
    // canplay 是 iPhone 上最可靠的信号：即使 play() 被系统拒绝或迟迟不 resolve，
    // 只要这一帧解出来了就能画。之前只听 loadeddata/seeked，漏掉这条就永远截不到。
    video.addEventListener('canplay', function () { if (!settled) grabFrame(); });
    video.addEventListener('loadeddata', function () { setTimeout(draw, 80); });
    video.addEventListener('seeked', function () { setTimeout(draw, 80); });
    video.addEventListener('error', function () { finish(null); });
    video.src = entry.url;
    try { video.load(); } catch (_) {}
  }
  // 缩略图：信息流里一格只有 100–200 CSS px，却要拉 1MB 以上的原图，
  // 手机首屏和存储出站流量都被它吃光。选片时在本地压一张 480px 的 JPEG，
  // 原图照常上传（点开看原图），缩略图另存一份给列表用。
  var THUMB_MAX_EDGE = 480;
  function captureThumb(entry, done) {
    var img = new Image();
    var settled = false;
    var timer = setTimeout(function () { finish(null); }, 10000);
    function finish(blob) {
      if (settled) return; settled = true;
      clearTimeout(timer);
      img.onload = img.onerror = null;
      try { img.src = ''; } catch (_) {}
      done(blob || null);
    }
    img.onload = function () {
      try {
        var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        if (!w || !h) return finish(null);
        var scale = Math.min(1, THUMB_MAX_EDGE / Math.max(w, h));
        var canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        if (canvas.toBlob) canvas.toBlob(function (blob) { finish(blob); }, 'image/jpeg', 0.72);
        else finish(null);
      } catch (_) { finish(null); }
    };
    img.onerror = function () { finish(null); };
    try { img.src = entry.url; } catch (_) { finish(null); }
  }
  function retainImage(file) {
    var entry = entries.find(function(e) { return e.file === file; });
    if (!entry || !file.type.startsWith('image/')) return null;
    entry.retained++;
    var released = false;
    return { url: entry.url, release: function() {
      if (released) return; released = true;
      entry.retained--;
      if (entry.discarded && !entry.retained) URL.revokeObjectURL(entry.url);
    } };
  }
  function busy() { var b = document.getElementById('pubBtn'); return b && b.disabled; }
  function toast(message) { if (typeof window.showToast === 'function') window.showToast(message); }
  function render() {
    finishDrag();
    var wrap = document.getElementById('postMediaPreview'), grid = document.getElementById('postMediaPreviewGrid'), count = document.getElementById('postMediaPreviewCount');
    if (!wrap || !grid) return;
    var mediaApi = window.XtjPostMedia;
    // Auth cleanup may reset an empty draft before the media module is ready.
    // Keep an existing preview intact until its helper is available.
    if (!mediaApi && entries.length) return;
    grid.replaceChildren();
    grid.style.setProperty('--post-grid-columns', mediaApi ? mediaApi.gridColumns(entries.length) : 1);
    entries.forEach(function(entry, index) {
      var node = document.createElement('div'); node.className = 'post-media-preview-thumb';
      entry.node = node;
      var fileType = window.XtjPostMedia && window.XtjPostMedia.effectiveType ? window.XtjPostMedia.effectiveType(entry.file) : String(entry.file.type || '');
      var isVideo = fileType.startsWith('video/'), isAudio = fileType.startsWith('audio/');
      var media = document.createElement(isVideo ? 'video' : (isAudio ? 'audio' : 'img'));
      media.src = entry.url;
      // 预览用的是本地 blob，不消耗网络，直接让浏览器解出画面；
      // 以前用 metadata，iOS 下永远停在黑底。
      if (isVideo) { media.muted = true; media.playsInline = true; media.setAttribute('playsinline', ''); media.preload = 'auto'; if (entry.posterUrl) media.poster = entry.posterUrl; else node.classList.add('is-video-pending'); }
      if (isAudio) { media.controls = true; media.preload = 'metadata'; node.classList.add('is-audio'); }
      if (!isVideo && !isAudio) { media.alt = '待发布图片 ' + (index + 1); media.decoding = 'sync'; }
      var remove = document.createElement('button'); remove.type = 'button'; remove.className = 'post-media-remove'; remove.textContent = '×';
      remove.setAttribute('aria-label', '移除第' + (index + 1) + '个附件');
      remove.addEventListener('click', function() { if (busy()) return; discard(entry); entries.splice(entries.indexOf(entry), 1); selectionVersion++; render(); });
      node.append(media, remove); grid.appendChild(node);
      if (!isVideo && !isAudio) {
        media.draggable = false;
        node.classList.add('is-sortable');
        bindReorder(node, entry);
        var tapDown = null;
        media.addEventListener('pointerdown', function(ev) {
          if (ev.button !== 0) return;
          tapDown = { x: ev.clientX, y: ev.clientY };
        }, { passive: true });
        media.addEventListener('click', function(ev) {
          if (busy()) return;
          if (tapDown && Math.hypot(ev.clientX - tapDown.x, ev.clientY - tapDown.y) >= 8) { tapDown = null; return; }
          tapDown = null;
          if (typeof window.openImageViewer === 'function') window.openImageViewer(entry.url);
          else if (typeof window.openPhotoPreview === 'function') {
            var imgItems = entries.filter(function(it) {
              var t = window.XtjPostMedia && window.XtjPostMedia.effectiveType ? window.XtjPostMedia.effectiveType(it.file) : String(it.file.type || '');
              return t.startsWith('image/');
            });
            var idx = Math.max(0, imgItems.indexOf(entry));
            window.openPhotoPreview(idx, { photos: imgItems.map(function(it, i) { return { id: 'draft_' + i, imageUrl: it.url, thumbUrl: it.url, username: window.currentUser || '我', timestamp: Date.now() }; }) });
          }
        });
      }
    });
    var firstType = entries[0] && window.XtjPostMedia && window.XtjPostMedia.effectiveType ? window.XtjPostMedia.effectiveType(entries[0].file) : (entries[0] ? String(entries[0].file.type || '') : '');
    if (count) count.textContent = entries.length && firstType.startsWith('image/')
      ? '已选择 ' + entries.length + ' / ' + mediaApi.MAX_POST_IMAGES + ' 张图片（点图可预览，拖图可排序）' : '已选择 ' + entries.length + ' 个文件';
    wrap.style.display = entries.length ? '' : 'none'; wrap.classList.toggle('is-active', !!entries.length);
    try { window.dispatchEvent(new CustomEvent('xtj:composer-media-change', { detail: { count: entries.length } })); } catch (_) {}
  }
  function clear() { entries.forEach(discard); entries = []; selectionVersion++; render(); }
  function append(files) {
    if (busy()) { toast('正在发布，请稍后再修改附件'); return false; }
    var added = Array.from(files || []);
    try { window.XtjPostMedia.validateSelection(entries.map(function(e) { return e.file; }).concat(added)); }
    catch (error) { toast(error.message); return false; }
    var created = [];
    try {
      added.forEach(function(file) {
        var resolveReady;
        var readyPromise = new Promise(function(resolve) { resolveReady = resolve; });
        created.push({ file: file, url: URL.createObjectURL(file), retained: 0, discarded: false, readyPromise: readyPromise, resolveReady: resolveReady });
      });
    }
    catch (error) { created.forEach(function(e) { URL.revokeObjectURL(e.url); }); toast('无法预览附件，请重新选择'); return false; }
    entries = entries.concat(created); selectionVersion++; render();
    created.forEach(function (entry) {
      var type = window.XtjPostMedia && window.XtjPostMedia.effectiveType ? window.XtjPostMedia.effectiveType(entry.file) : String(entry.file.type || '');
      if (type.startsWith('image/')) {
        captureThumb(entry, function (blob) {
          if (!blob || entry.discarded) { if (entry.resolveReady) entry.resolveReady(); return; }
          try {
            entry.thumbFile = new File([blob], 'thumb-' + Date.now() + '.jpg', { type: 'image/jpeg' });
            entry.thumbUrl = URL.createObjectURL(blob);
          } catch (_) { if (entry.resolveReady) entry.resolveReady(); return; }
          if (entry.resolveReady) entry.resolveReady();
        });
        return;
      }
      if (!type.startsWith('video/')) {
        if (entry.resolveReady) entry.resolveReady();
        return;
      }
      capturePoster(entry, function (blob) {
        if (!blob || entry.discarded) { if (entry.resolveReady) entry.resolveReady(); return; }
        try {
          entry.posterFile = new File([blob], 'poster-' + Date.now() + '.jpg', { type: 'image/jpeg' });
          entry.posterUrl = URL.createObjectURL(blob);
        } catch (_) { if (entry.resolveReady) entry.resolveReady(); return; }
        var thumb = entry.node && entry.node.querySelector('video');
        if (thumb) { thumb.poster = entry.posterUrl; entry.node.classList.remove('is-video-pending'); }
        else { render(); }
        if (entry.resolveReady) entry.resolveReady();
      });
    });
    return true;
  }
  window.XtjPostComposerMedia = { getFiles: function() { finishDrag(); return entries.map(function(e) { return e.file; }); }, clear: clear, append: append, reorder: reorder,
    getVersion: function() { return selectionVersion; }, retainImage: retainImage,
    getPreviewItems: function() {
      return entries.map(function(e) {
        var t = window.XtjPostMedia && window.XtjPostMedia.effectiveType ? window.XtjPostMedia.effectiveType(e.file) : String(e.file.type || '');
        return { file: e.file, url: e.url, posterUrl: e.posterUrl || '', type: t };
      });
    },
    ready: function() { return Promise.all(entries.map(function(e) { return e.readyPromise || Promise.resolve(); })); },
    // 视频封面（第一帧）在选片时就截好，发布时作为图片附件一起上传。
    posterFile: function(file) { var entry = entries.find(function(e) { return e.file === file; }); return entry && entry.posterFile ? entry.posterFile : null; },
    // 图片缩略图（480px JPEG）：发布时另存一份给信息流列表用，原图仍照常上传。
    thumbFile: function(file) { var entry = entries.find(function(e) { return e.file === file; }); return entry && entry.thumbFile ? entry.thumbFile : null; },
    imageDimensions: function(file) {
      var entry = entries.find(function(e) { return e.file === file; });
      var img = entry && entry.node && entry.node.querySelector('img');
      return img && img.complete && img.naturalWidth > 0 ? {width: img.naturalWidth, height: img.naturalHeight} : null;
    } };
  window.resetPostPreview = clear;
  Object.defineProperty(window, 'selectedPostMedia', { configurable: true, get: function() { return entries.map(function(e) { return e.file; }); } });
  function boot() {
    var input = document.getElementById('fileInp');
    if (!input || input.__xtjPostSelectionBound) return;
    input.__xtjPostSelectionBound = true; input.multiple = true;
    input.addEventListener('change', function() { append(input.files); input.value = ''; });
    var owner = window.currentUser || '';
    window.addEventListener('auth-ready', function() { var next = window.currentUser || ''; if (owner && owner !== next) clear(); owner = next; });
    window.addEventListener('pagehide', function(e) { if (!e.persisted) clear(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
