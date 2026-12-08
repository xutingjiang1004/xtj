(function () {
  'use strict';

  var HOTFIX_MARKER = '__xtjPhotoPreviewHotfixInstalled';
  if (window[HOTFIX_MARKER]) return;
  window[HOTFIX_MARKER] = true;
  window.__xtjPreviewHotfixV1 = true;
  window.__xtjDisableEmbeddedPhotoPreviewHotfix = true;
  window.__xtjPhotoInfoAnimationFixInstalledV10 = true;

  var original = {
    openPhotoPreview: window.openPhotoPreview,
    closePhotoPreview: window.closePhotoPreview,
    prevPhoto: window.ppPrevPhoto,
    nextPhoto: window.ppNextPhoto,
    shareCurrentPhoto: window.shareCurrentPhoto,
    deletePhotoFromPreview: window.deletePhotoFromPreview,
    deleteCurrentPhoto: window.deleteCurrentPhoto,
    rotatePhoto: window.ppRotatePhoto,
    showPhotoInfo: window.showPhotoInfo,
    closePhotoInfo: window.closePhotoInfo,
    closeImageViewer: window.closeImageViewer
  };

  var state = {
    scale: 1,
    tx: 0,
    ty: 0,
    rotation: 0,
    mode: 'idle',
    pointers: new Map(),
    activePointerId: null,
    pointerType: '',
    mouseDown: false,
    moved: false,
    startX: 0,
    startY: 0,
    startTx: 0,
    startTy: 0,
    startScale: 1,
    pinchStartDistance: 0,
    pinchAnchorX: 0,
    pinchAnchorY: 0,
    dragAxis: '',
    lastTapAt: 0,
    lastTapX: 0,
    lastTapY: 0,
    ignoreNativeDblClickUntil: 0,
    suppressTapUntil: 0,
    closeFallbackTimer: 0,
    singleTapCloseTimer: 0,
    longPressTimer: 0,
    forceClosing: false,
    callingOriginalClose: false,
    infoOpen: false,
    previewReturnFocus: null,
    infoReturnFocus: null,
    moveRaf: 0,
    pendingMove: null,
    viewportWidthCache: 0,
    viewportHeightCache: 0
  };

  function cancelPendingMoveFrame() {
    if (state.moveRaf) {
      cancelAnimationFrame(state.moveRaf);
      state.moveRaf = 0;
    }
    state.pendingMove = null;
  }

  function flushPendingMoveFrame() {
    var pending = state.pendingMove;
    state.pendingMove = null;
    state.moveRaf = 0;
    if (!pending) return;
    if (pending.kind === 'pinch') {
      updatePinch();
    } else if (pending.kind === 'refresh-single') {
      refreshSinglePointerStart();
    } else if (pending.kind === 'pan-or-tap') {
      updatePanOrTapCandidate(pending.point);
    } else if (pending.kind === 'pan') {
      updatePan(pending.point);
    } else if (pending.kind === 'swipe-dismiss') {
      updateSwipeDismiss(pending.point);
    } else if (pending.kind === 'mouse-move') {
      if (Math.abs(pending.point.x - state.startX) + Math.abs(pending.point.y - state.startY) > 8) {
        state.moved = true;
      }
    }
  }

  function schedulePointerMoveVisual(kind, point) {
    state.pendingMove = { kind: kind, point: point };
    if (state.moveRaf) return;
    state.moveRaf = requestAnimationFrame(flushPendingMoveFrame);
  }

  function flushPendingMoveBeforePointerEnd() {
    if (!state.pendingMove) return;
    if (state.moveRaf) {
      cancelAnimationFrame(state.moveRaf);
      state.moveRaf = 0;
    }
    flushPendingMoveFrame();
  }

  function overlay() {
    return document.getElementById('photoPreviewOverlay');
  }

  function wrapper() {
    return document.getElementById('ppImageWrapper');
  }

  function slideTrack() {
    return document.getElementById('ppSlideTrack');
  }

  function previewImage() {
    return document.getElementById('photoPreviewImage');
  }

  function infoModal() {
    return document.getElementById('ppInfoModal');
  }

  function infoBody() {
    return document.getElementById('ppInfoModalBody');
  }

  function closeLegacyViewer() {
    var viewer = document.getElementById('imgViewer');
    if (!viewer || !viewer.classList.contains('active')) return;
    if (typeof original.closeImageViewer === 'function') {
      try {
        original.closeImageViewer();
      } catch (_) {}
      return;
    }
    viewer.classList.remove('active');
  }

  function installFinalStyle() {
    if (document.documentElement) {
      document.documentElement.classList.add('xtj-photo-preview-ready');
    }
  }

  function viewportWidth() {
    if (state.viewportWidthCache) return state.viewportWidthCache;
    var wrap = wrapper();
    return wrap && wrap.clientWidth ? wrap.clientWidth : window.innerWidth;
  }

  function viewportHeight() {
    if (state.viewportHeightCache) return state.viewportHeightCache;
    var wrap = wrapper();
    return wrap && wrap.clientHeight ? wrap.clientHeight : window.innerHeight;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function isCommentsPanelOpen() {
    var panel = document.getElementById('ppCommentsPanel');
    return !!(panel && !panel.hidden);
  }

  function isModalOpen() {
    var modal = infoModal();
    return !!(modal && modal.classList.contains('active')) || isCommentsPanelOpen();
  }

  function isControl(target) {
    return !!(target && target.closest && target.closest(
      '.pp-story,' +
      '.pp-comments-panel,' +
      '.photo-preview-close,' +
      '.pp-nav-arrow,' +
      '.pp-zoom-btn,' +
      '.pp-info-btn,' +
      '.pp-share-btn,' +
      '.pp-rotate-btn,' +
      '.pp-delete-btn,' +
      '.pp-original-btn,' +
      '.pp-error-retry,' +
      '.pp-info-modal-close,' +
      '.pp-info-modal,' +
      '.pp-info-modal-content,' +
      '.pp-download-confirm-overlay,' +
      '.pp-download-confirm-content,' +
      '.pp-download-overlay,' +
      '.pp-download-cancel-btn'
    ));
  }

  function photoList() {
    if (Array.isArray(window.__xtjPreviewExplicitPhotos) && window.__xtjPreviewExplicitPhotos.length) {
      return window.__xtjPreviewExplicitPhotos;
    }
    if (Array.isArray(window.pwCurrentSortedPhotos) && window.pwCurrentSortedPhotos.length) {
      return window.pwCurrentSortedPhotos;
    }
    if (Array.isArray(window.photoWallData) && window.photoWallData.length) {
      return window.photoWallData;
    }
    return [];
  }

  function activePhoto() {
    return window.photoPreviewCurrent || null;
  }

  function photoUsername(photo) {
    if (!photo) return '';
    return String(photo.username || photo.user_name || photo.userName || '').trim();
  }

  function syncBoundaryNavArrows() {
    var list = photoList();
    var idx = currentPhotoIndex();
    var total = Array.isArray(list) ? list.length : 0;
    var prevBtn = document.getElementById('ppPrevBtn');
    var nextBtn = document.getElementById('ppNextBtn');
    var atFirst = total <= 1 || idx <= 0;
    var atLast = total <= 1 || idx >= total - 1;
    if (prevBtn) prevBtn.classList.toggle('pp-nav-edge', atFirst);
    if (nextBtn) nextBtn.classList.toggle('pp-nav-edge', atLast);
  }

  function syncPreviewMeta(photo) {
    if (photo && photo.__xtjSource && typeof window.syncPostPhotoPreviewChrome === 'function') window.syncPostPhotoPreviewChrome(photo);
    photo = photo || activePhoto();
    syncBoundaryNavArrows();
    var deleteBtn = document.getElementById('ppDeleteBtn');
    if (photo && !photo.__xtjSource) {
      ['ppPrevBtn', 'ppNextBtn', 'ppShareBtn'].forEach(function (btnId) {
        var b = document.getElementById(btnId);
        if (b) b.style.removeProperty('display');
      });
      if (deleteBtn && deleteBtn.__xtjPostDeleteBound) {
        deleteBtn.__xtjPostDeleteBound = false;
        deleteBtn.onclick = function() { window.deletePhotoFromPreview(); };
        deleteBtn.title = '删除'; deleteBtn.setAttribute('aria-label', '删除');
        deleteBtn.style.removeProperty('display');
      }
      if (deleteBtn) {
        var canDel = !!(window.canDeletePhotoWallPhoto ? window.canDeletePhotoWallPhoto(photo) : (window.currentUser && (photo.username === window.currentUser || (window.isAdmin && window.isAdmin()))));
        deleteBtn.hidden = !canDel;
        deleteBtn.style.removeProperty('display');
      }
    }
    if (photo && window.renderPhotoStory) { window.renderPhotoStory(photo); return; }
    var userEl = document.getElementById('photoPreviewUser');
    var timeEl = document.getElementById('photoPreviewTime');
    var viewsEl = document.getElementById('photoPreviewViewsCount');
    // ★ 2026-09-25 修复：聊天图片没有"浏览量"概念，页脚却一直显示 👁 0，看着像数据丢了。
    //   同理，作者未知时不再硬写「未知用户」制造"信息缺失"的观感。
    var isChatPhotoMeta = !!(photo && String(photo.__xtjSource || '') === 'chat');
    var viewsWrap = document.getElementById('photoPreviewViews');
    if (viewsWrap) viewsWrap.style.display = isChatPhotoMeta ? 'none' : '';
    if (userEl) userEl.textContent = photo ? (photoUsername(photo) || (isChatPhotoMeta ? '' : '未知用户')) : '';
    if (timeEl) {
      timeEl.textContent = photo && photo.timestamp
        ? new Date(photo.timestamp).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
        : '';
    }
    if (viewsEl) viewsEl.textContent = photo && photo.views != null ? String(photo.views) : '0';
  }

  function currentPhotoIndex() {
    var current = activePhoto(), list = photoList();
    if (!current || !list.length) return -1;
    var currentId = current.id == null ? '' : String(current.id);
    if (currentId) {
      for (var idx = 0; idx < list.length; idx++) {
        if (list[idx] && list[idx].id != null && String(list[idx].id) === currentId) return idx;
      }
    }
    var currentUrl = String(current.imageUrl || '');
    if (currentUrl) {
      for (var fallback = 0; fallback < list.length; fallback++) {
        if (list[fallback] && String(list[fallback].imageUrl || '') === currentUrl) return fallback;
      }
    }
    return -1;
  }

  function withPreviewGuardDisabled(fn, ctx, args) {
    if (typeof fn !== 'function') return;
    var prevHotfix = window.__xtjPhotoPreviewHotfixInstalled;
    var prevLegacy = window.__xtjPreviewHotfixV1;
    window.__xtjPhotoPreviewHotfixInstalled = false;
    window.__xtjPreviewHotfixV1 = prevLegacy;
    try {
      return fn.apply(ctx || window, args || []);
    } finally {
      window.__xtjPhotoPreviewHotfixInstalled = prevHotfix;
      window.__xtjPreviewHotfixV1 = prevLegacy;
    }
  }

  function clearCloseFallbackTimer() {
    if (state.closeFallbackTimer) {
      clearTimeout(state.closeFallbackTimer);
      state.closeFallbackTimer = 0;
    }
  }

  function scheduleCloseFallback(delay) {
    clearCloseFallbackTimer();
    state.closeFallbackTimer = window.setTimeout(function () {
      state.closeFallbackTimer = 0;
      var root = overlay();
      if (root && root.classList.contains('active')) {
        forceClosePhotoPreview();
      }
    }, delay || 520);
  }

  function toggleTimedClass(node, className, delay) {
    if (!node) return;
    if (!node._xtjMotionTimers) node._xtjMotionTimers = Object.create(null);
    if (node._xtjMotionTimers[className]) {
      clearTimeout(node._xtjMotionTimers[className]);
      node._xtjMotionTimers[className] = 0;
    }
    node.classList.add(className);
    node._xtjMotionTimers[className] = window.setTimeout(function () {
      node._xtjMotionTimers[className] = 0;
      if (node) node.classList.remove(className);
    }, delay || 240);
  }

  // The picture's position/scale and the slide track offset change on every frame of a gesture. Written on the
  // overlay root they invalidate the style of every control inside it; written on the element that reads them,
  // only that element is recalculated. The overlay opacity stays on the root, which is what reads it.
  var imageVarHost = null;
  var IMAGE_VARS = { '--pp-img-x': 1, '--pp-img-y': 1, '--pp-scale': 1, '--pp-rotate': 1 };
  function setPreviewVars(patch) {
    var root = overlay();
    if (!root || !patch) return;
    var img = previewImage(), track = slideTrack();
    // Slots swap ids when a neighbour is promoted: never leave this picture's zoom on a node that was the centre before.
    if (imageVarHost && imageVarHost !== img) Object.keys(IMAGE_VARS).forEach(function(key) { imageVarHost.style.removeProperty(key); });
    imageVarHost = img;
    Object.keys(patch).forEach(function(key) {
      var host = IMAGE_VARS[key] ? img : key === '--pp-track-x' ? track : root;
      (host || root).style.setProperty(key, String(patch[key]));
    });
  }
  function clearPreviewVars() {
    var root = overlay(), previousHost = imageVarHost;
    imageVarHost = null;
    [root, previewImage(), slideTrack(), previousHost].forEach(function(node) {
      if (!node) return;
      // 2026-12-06 复检修正：补上 --pp-backdrop-alpha，否则下拉后遮罩会一直停在半透明。
      ['--pp-overlay-opacity', '--pp-backdrop-alpha', '--pp-track-x', '--pp-img-x', '--pp-img-y', '--pp-scale', '--pp-rotate'].forEach(function(key) { node.style.removeProperty(key); });
    });
  }

  // While a finger or pointer is moving the photo, the overlay is flagged so CSS can promote the moving layers and drop
  // the backdrop blur that would otherwise be recomputed over a changing picture on every frame.
  function setGesturing(on) {
    var root = overlay();
    if (root && root.classList.contains('pp-gesturing') !== on) root.classList.toggle('pp-gesturing', on);
  }

  function applyImageTransform(animate) {
    var img = previewImage();
    var root = overlay();
    if (!img || !root) return;
    // 清掉可能残留的 inline transform，确保下方的 CSS 变量变换真正生效
    if (img.style.transform) img.style.transform = '';
    if (animate) toggleTimedClass(root, 'pp-animate-image', 240);
    else root.classList.remove('pp-animate-image');
    setPreviewVars({
      '--pp-img-x': state.tx + 'px',
      '--pp-img-y': state.ty + 'px',
      '--pp-scale': state.scale,
      '--pp-rotate': state.rotation + 'deg'
    });
    img.classList.toggle('zoomed', state.scale > 1.01);
  }

  function centerTrackOffset(extraX) {
    return -viewportWidth() + (extraX || 0);
  }

  function syncTrackTransform(extraX, animate) {
    var track = slideTrack();
    var root = overlay();
    if (!track || !root) return;
    var offset = centerTrackOffset(extraX);
    if (animate) toggleTimedClass(root, 'pp-animate-track', 240);
    else root.classList.remove('pp-animate-track');
    setPreviewVars({ '--pp-track-x': offset + 'px' });
    // The legacy navigator owns an inline transform; update it for gestures too.
    track.style.transition = animate ? 'transform 220ms ease-out' : 'none';
    track.style.transform = 'translateX(' + offset + 'px)';
  }

  function clearDismissVisual(animate) {
    var root = overlay();
    if (root) {
      if (animate) toggleTimedClass(root, 'pp-animate-root', 240);
      else root.classList.remove('pp-animate-root');
      // 清除可能被旧路径或中断手势残留的内联 opacity/transition，确保完全由 --pp-overlay-opacity 控制
      root.style.opacity = '';
      root.style.transition = '';
      setPreviewVars({ '--pp-overlay-opacity': 1, '--pp-backdrop-alpha': 1 });
    }
    applyImageTransform(animate);
  }

  function resetPreviewState(options) {
    var opts = options || {};
    cancelPanMomentum();
    clearInteractionState();
    state.scale = 1;
    state.tx = 0;
    state.ty = 0;
    if (opts.resetRotation !== false) state.rotation = 0;
    if (!opts.keepSuppressTap) {
      state.suppressTapUntil = 0;
      state.lastTapAt = 0;
      state.lastTapX = 0;
      state.lastTapY = 0;
    }
    if (state.singleTapCloseTimer) { clearTimeout(state.singleTapCloseTimer); state.singleTapCloseTimer = 0; }
    if (state.longPressTimer) { clearTimeout(state.longPressTimer); state.longPressTimer = 0; }
    clearDismissVisual(!!opts.animate);
    if (!opts.keepTrack) syncTrackTransform(0, !!opts.animate);
    applyImageTransform(!!opts.animate);
  }

  function rubberBand(delta, dim) {
    var limit = Math.max(120, (dim || 360) * 0.55);
    return delta / (1 + Math.abs(delta) / limit);
  }

  function panBounds() {
    var img = previewImage();
    var vw = viewportWidth();
    var vh = viewportHeight();
    var scale = Math.max(state.scale || 1, 1);
    if (scale <= 1.01 || !img) return { maxX: 0, maxY: 0 };
    var baseW = parseFloat(img.style.width) || img.clientWidth || vw;
    var baseH = parseFloat(img.style.height) || img.clientHeight || vh;
    var rotated = ((state.rotation % 180) + 180) % 180 === 90;
    var visW = (rotated ? baseH : baseW) * scale;
    var visH = (rotated ? baseW : baseH) * scale;
    return {
      maxX: Math.max(0, (visW - vw) / 2),
      maxY: Math.max(0, (visH - vh) / 2)
    };
  }

  function clampPan() {
    var bounds = panBounds();
    if (bounds.maxX === 0 && bounds.maxY === 0 && Math.max(state.scale || 1, 1) <= 1.01) {
      state.tx = 0;
      state.ty = 0;
      return;
    }
    state.tx = clamp(state.tx, -bounds.maxX, bounds.maxX);
    state.ty = clamp(state.ty, -bounds.maxY, bounds.maxY);
  }

  function cancelPanMomentum() {
    if (state.panMomentumRaf) {
      cancelAnimationFrame(state.panMomentumRaf);
      state.panMomentumRaf = 0;
    }
  }

  function startPanMomentum(vx, vy) {
    cancelPanMomentum();
    if (reducedMotion() || state.scale <= 1.01) {
      reboundScaleIfNeeded(true);
      return;
    }
    var bounds = panBounds();
    var outOfBounds = Math.abs(state.tx) > bounds.maxX + 0.5 || Math.abs(state.ty) > bounds.maxY + 0.5;
    if (outOfBounds || Math.hypot(vx, vy) < 0.14) {
      reboundScaleIfNeeded(true);
      return;
    }
    var curVx = clamp(vx, -2.8, 2.8);
    var curVy = clamp(vy, -2.8, 2.8);
    var lastAt = performance.now();
    var vw = viewportWidth();
    var vh = viewportHeight();
    var maxOverX = Math.min(36, vw * 0.1);
    var maxOverY = Math.min(36, vh * 0.1);
    setGesturing(true);
    function step(now) {
      state.panMomentumRaf = 0;
      if (state.pointers.size || state.mouseDown || state.scale <= 1.01 || motionClosing) {
        return;
      }
      var dt = Math.min(32, Math.max(4, now - lastAt));
      lastAt = now;
      var decay = Math.pow(0.92, dt / 16.667);
      curVx *= decay;
      curVy *= decay;
      var nextTx = state.tx + curVx * dt;
      var nextTy = state.ty + curVy * dt;
      if (Math.abs(nextTx) > bounds.maxX) {
        curVx *= 0.42;
        var signX = nextTx > 0 ? 1 : -1;
        nextTx = signX * Math.min(bounds.maxX + maxOverX, Math.abs(nextTx));
      }
      if (Math.abs(nextTy) > bounds.maxY) {
        curVy *= 0.42;
        var signY = nextTy > 0 ? 1 : -1;
        nextTy = signY * Math.min(bounds.maxY + maxOverY, Math.abs(nextTy));
      }
      state.tx = nextTx;
      state.ty = nextTy;
      applyImageTransform(false);
      var hitOver = Math.abs(state.tx) > bounds.maxX + 0.5 || Math.abs(state.ty) > bounds.maxY + 0.5;
      if (Math.hypot(curVx, curVy) < 0.045 || (hitOver && Math.hypot(curVx, curVy) < 0.18)) {
        setGesturing(false);
        reboundScaleIfNeeded(true);
        return;
      }
      state.panMomentumRaf = requestAnimationFrame(step);
    }
    state.panMomentumRaf = requestAnimationFrame(step);
  }

  function overlayTopOffset() {
    var root = overlay();
    if (!root || !document.documentElement.classList.contains('xtj-ios-viewport')) return 0;
    try { return root.getBoundingClientRect().top || 0; } catch (_) { return 0; }
  }

  function reboundScaleIfNeeded(animate) {
    if (state.scale < 1) {
      resetPreviewState({ animate: animate, resetRotation: false, keepSuppressTap: true });
      return;
    }
    if (state.scale <= 1.01) {
      state.scale = 1;
      state.tx = 0;
      state.ty = 0;
    } else {
      clampPan();
    }
    applyImageTransform(animate);
  }

  function zoomAt(clientX, clientY, nextScale, animate) {
    cancelPanMomentum();
    var oldScale = Math.max(state.scale || 1, 0.0001);
    var width = viewportWidth();
    var height = viewportHeight();
    var topOff = overlayTopOffset();
    var pointX = clientX == null ? width / 2 : clientX;
    var pointY = clientY == null ? height / 2 : (clientY - topOff);
    var anchorX = (pointX - width / 2 - state.tx) / oldScale;
    var anchorY = (pointY - height / 2 - state.ty) / oldScale;
    state.scale = clamp(nextScale, 1, 5);
    state.tx = pointX - width / 2 - anchorX * state.scale;
    state.ty = pointY - height / 2 - anchorY * state.scale;
    reboundScaleIfNeeded(animate);
  }

  function toggleZoomAt(point) {
    var nextScale = state.scale > 1.01 ? 1 : 2;
    zoomAt(point.x, point.y, nextScale, true);
    state.lastTapAt = 0;
    state.lastTapX = 0;
    state.lastTapY = 0;
    state.suppressTapUntil = Date.now() + 350;
  }

  function maybeHandleTouchDoubleTap(point) {
    var now = Date.now();
    if (now < state.suppressTapUntil) return;
    if (now - state.lastTapAt < 280 && Math.abs(point.x - state.lastTapX) < 24 && Math.abs(point.y - state.lastTapY) < 24) {
      // H-32: 双击（缩放）取消单次单击的延迟关闭
      if (state.singleTapCloseTimer) { clearTimeout(state.singleTapCloseTimer); state.singleTapCloseTimer = 0; }
      state.ignoreNativeDblClickUntil = now + 520;
      // ★ 修复：双击命中后重置 lastTapAt 与坐标，防止随后的 dblclick 事件
      // 在关闭定时器已被取消的间隙再次进入单击判定（先关后开 / 关不掉）。
      state.lastTapAt = 0;
      state.lastTapX = 0;
      state.lastTapY = 0;
      toggleZoomAt(point);
      return;
    }
    // ★ 修复：非双击命中的新点击先取消旧定时器再启动新定时器，
    // 避免"第一次点击的关闭定时器在第二次点击后才触发"导致的时序竞争。
    if (state.singleTapCloseTimer) { clearTimeout(state.singleTapCloseTimer); state.singleTapCloseTimer = 0; }
    state.lastTapAt = now;
    state.lastTapX = point.x;
    state.lastTapY = point.y;

  }

  function beginPan(point) {
    cancelPanMomentum();
    state.mode = 'pan';
    state.dragAxis = '';
    state.startX = point.x;
    state.startY = point.y;
    state.startTx = state.tx;
    state.startTy = state.ty;
    state.lastPanX = point.x;
    state.lastPanY = point.y;
    state.lastPanAt = performance.now();
    state.panVx = 0;
    state.panVy = 0;
    state.moved = false;
  }

  function beginPanOrTap(point) {
    cancelPanMomentum();
    state.mode = 'pan-or-tap';
    state.dragAxis = '';
    state.startX = point.x;
    state.startY = point.y;
    state.startTx = state.tx;
    state.startTy = state.ty;
    state.lastPanX = point.x;
    state.lastPanY = point.y;
    state.lastPanAt = performance.now();
    state.panVx = 0;
    state.panVy = 0;
    state.moved = false;
  }

  function beginSwipeDismiss(point) {
    cancelPanMomentum();
    state.mode = 'swipe-dismiss';
    state.dragAxis = '';
    state.startX = point.x;
    state.startY = point.y;
    state.startTx = 0;
    state.startTy = 0;
    state.lastSwipeX = point.x;
    state.lastSwipeAt = performance.now();
    state.swipeVx = 0;
    state.moved = false;
    syncTrackTransform(0, false);
    clearDismissVisual(false);
  }

  function refreshSinglePointerStart() {
    var remaining = Array.from(state.pointers.values())[0];
    if (!remaining) return;
    // A remaining finger belongs to the pinch, never to a new dismiss gesture.
    beginPan(remaining);
  }

  function beginPinch() {
    cancelPanMomentum();
    var points = Array.from(state.pointers.values());
    if (points.length < 2) return;
    var width = viewportWidth();
    var height = viewportHeight();
    var topOff = overlayTopOffset();
    var centerX = (points[0].x + points[1].x) / 2;
    var centerY = (points[0].y + points[1].y) / 2 - topOff;
    var distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) || 1;
    state.mode = 'pinch';
    state.dragAxis = '';
    state.startScale = Math.max(state.scale || 1, 1);
    state.pinchStartDistance = distance;
    state.pinchAnchorX = (centerX - width / 2 - state.tx) / state.startScale;
    state.pinchAnchorY = (centerY - height / 2 - state.ty) / state.startScale;
    state.moved = true;
    state.suppressTapUntil = Date.now() + 350;
    clearDismissVisual(false);
    syncTrackTransform(0, false);
  }

  function updatePinch() {
    var points = Array.from(state.pointers.values());
    if (points.length < 2) return;
    var width = viewportWidth();
    var height = viewportHeight();
    var topOff = overlayTopOffset();
    var centerX = (points[0].x + points[1].x) / 2;
    var centerY = (points[0].y + points[1].y) / 2 - topOff;
    var distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) || 1;
    var rawScale = state.startScale * (distance / Math.max(state.pinchStartDistance, 1));
    state.scale = clamp(rawScale, 0.85, 5);
    state.tx = centerX - width / 2 - state.pinchAnchorX * state.scale;
    state.ty = centerY - height / 2 - state.pinchAnchorY * state.scale;
    setGesturing(true);
    applyImageTransform(false);
  }

  function updatePan(point) {
    var now = performance.now();
    var dt = now - (state.lastPanAt || now);
    if (dt > 0 && dt < 120) {
      var instVx = (point.x - (state.lastPanX != null ? state.lastPanX : point.x)) / dt;
      var instVy = (point.y - (state.lastPanY != null ? state.lastPanY : point.y)) / dt;
      state.panVx = state.panVx ? (instVx * 0.65 + state.panVx * 0.35) : instVx;
      state.panVy = state.panVy ? (instVy * 0.65 + state.panVy * 0.35) : instVy;
    }
    state.lastPanX = point.x;
    state.lastPanY = point.y;
    state.lastPanAt = now;
    var rawTx = state.startTx + (point.x - state.startX);
    var rawTy = state.startTy + (point.y - state.startY);
    var bounds = panBounds();
    var vw = viewportWidth();
    var vh = viewportHeight();
    if (rawTx > bounds.maxX) state.tx = bounds.maxX + rubberBand(rawTx - bounds.maxX, vw * 0.45);
    else if (rawTx < -bounds.maxX) state.tx = -bounds.maxX + rubberBand(rawTx + bounds.maxX, vw * 0.45);
    else state.tx = rawTx;
    if (rawTy > bounds.maxY) state.ty = bounds.maxY + rubberBand(rawTy - bounds.maxY, vh * 0.45);
    else if (rawTy < -bounds.maxY) state.ty = -bounds.maxY + rubberBand(rawTy + bounds.maxY, vh * 0.45);
    else state.ty = rawTy;
    if (Math.abs(point.x - state.startX) + Math.abs(point.y - state.startY) > 8) {
      state.moved = true;
    }
    setGesturing(true);
    applyImageTransform(false);
  }

  function updatePanOrTapCandidate(point) {
    var dx = point.x - state.startX;
    var dy = point.y - state.startY;
    if (Math.abs(dx) + Math.abs(dy) <= 8) return;
    state.moved = true;
    state.mode = 'pan';
    updatePan(point);
  }

  function updateSwipeDismiss(point) {
    var dx = point.x - state.startX;
    var dy = point.y - state.startY;
    if (Math.abs(dx) + Math.abs(dy) > 8) state.moved = true;
    if (!state.dragAxis) {
      if (dy > 12 && dy > Math.abs(dx) * 1.2) {
        state.dragAxis = 'dismiss';
      } else if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        state.dragAxis = 'swipe';
      } else {
        return;
      }
    }

    if (state.dragAxis === 'dismiss') {
      var root = overlay();
      // 2026-12-06 照片墙 P0-5：
      // 1) 只让纯黑遮罩变透明（--pp-backdrop-alpha），照片本体保持不透明；
      // 2) 上拖不再把照片放大超过 100%（原来缺 Math.min(1,…) 上限）；
      // 3) 横向也跟手（二维跟随，原来锁死 X=0）；
      // 4) 记录末次位移时间，用于松手时的速度甩出判定。
      var backdropAlpha = Math.max(0.35, 1 - dy / viewportHeight());
      var scale = Math.min(1, Math.max(0.82, 1 - dy / 900));
      state.lastMoveY = point.y;
      state.lastMoveAt = Date.now();
      if (root) {
        setGesturing(true);
        root.classList.remove('pp-animate-root', 'pp-animate-image');
        setPreviewVars({
          '--pp-backdrop-alpha': backdropAlpha,
          '--pp-img-x': Math.round(dx * 0.35) + 'px',
          '--pp-img-y': dy + 'px',
          '--pp-scale': scale,
          '--pp-rotate': state.rotation + 'deg'
        });
      }
      return;
    }

    if (state.dragAxis === 'swipe') {
      var nowS = performance.now();
      var dtS = nowS - (state.lastSwipeAt || nowS);
      if (dtS > 0 && dtS < 120) {
        var instVxS = (point.x - (state.lastSwipeX != null ? state.lastSwipeX : point.x)) / dtS;
        state.swipeVx = state.swipeVx ? (instVxS * 0.65 + state.swipeVx * 0.35) : instVxS;
      }
      state.lastSwipeX = point.x;
      state.lastSwipeAt = nowS;
      var currentIndex = currentPhotoIndex();
      var list = photoList();
      var vw = viewportWidth();
      var extraX = dx;
      if (currentIndex === 0 && dx > 0) extraX = rubberBand(dx, vw);
      if (currentIndex === list.length - 1 && dx < 0) extraX = rubberBand(dx, vw);
      setGesturing(true);
      syncTrackTransform(extraX, false);
    }
  }

  function handleTouchGestureEnd(point) {
    var dx = point.x - state.startX;
    var dy = point.y - state.startY;
    var distance = Math.abs(dx) + Math.abs(dy);

    if (state.mode === 'nav-wait') {
      if(Math.abs(dx)>70 && Math.abs(dx)>Math.abs(dy))requestNavigation(dx<0?'next':'prev');
      clearInteractionState();requestAnimationFrame(pumpNavigation);return;
    }

    if (state.mode === 'pinch') {
      state.suppressTapUntil = Date.now() + 350;
      reboundScaleIfNeeded(true);
      clearInteractionState();
      return;
    }

    if (state.mode === 'pan') {
      state.suppressTapUntil = Date.now() + 350;
      var releaseVx = (performance.now() - (state.lastPanAt || 0) < 90) ? (state.panVx || 0) : 0;
      var releaseVy = (performance.now() - (state.lastPanAt || 0) < 90) ? (state.panVy || 0) : 0;
      clearInteractionState();
      startPanMomentum(releaseVx, releaseVy);
      return;
    }

    if (state.mode === 'pan-or-tap') {
      if (!state.moved) {
        maybeHandleTouchDoubleTap(point);
      } else {
        reboundScaleIfNeeded(true);
      }
      clearInteractionState();
      return;
    }

    if (state.mode === 'swipe-dismiss') {
      if (state.dragAxis === 'dismiss') {
        state.suppressTapUntil = Date.now() + 350;
        // 2026-12-06 照片墙 P0-5：加速度阈值（轻甩即关），不再必须拖满 140px。
        var _vy = state.lastMoveAt ? (point.y - state.lastMoveY) / Math.max(1, Date.now() - state.lastMoveAt) : 0;
        var _flick = _vy > 0.55 && dy > 40;
        if ((dy > 110 && dy > Math.abs(dx) * 1.15) || _flick) {
          // 关闭动画已经接手当前下拉姿态；这里立刻 clearInteractionState() 会把位移/缩放/遮罩
          // 透明度一把清零 → 关闭首帧照片跳回原位。改为等关闭动画播完再清。
          window.closePhotoPreview();
          window.setTimeout(clearInteractionState, 280);
          return;
        }
        clearDismissVisual(true);
        syncTrackTransform(0, true);
        clearInteractionState();
        return;
      }

      if (state.dragAxis === 'swipe') {
        state.suppressTapUntil = Date.now() + 350;
        var vwSwipe = viewportWidth();
        var recentVx = (performance.now() - (state.lastSwipeAt || 0) < 110) ? (state.swipeVx || 0) : 0;
        var flickHit = Math.abs(recentVx) > 0.42 && Math.abs(dx) > 22 && (recentVx * dx > 0);
        var distHit = Math.abs(dx) > Math.min(72, vwSwipe * 0.2) && Math.abs(dx) > Math.abs(dy);
        if (flickHit || distHit) {
          window.__xtjPreviewSwipeHint = { dx: dx, vx: recentVx, vw: vwSwipe, at: Date.now() };
          if (dx < 0 && typeof window.ppNextPhoto === 'function') {
            window.ppNextPhoto();
          } else if (dx > 0 && typeof window.ppPrevPhoto === 'function') {
            window.ppPrevPhoto();
          } else {
            syncTrackTransform(0, true);
          }
        } else {
          syncTrackTransform(0, true);
        }
        clearInteractionState();
        return;
      }

      syncTrackTransform(0, true);
      clearDismissVisual(true);
      if (distance > 8) {
        state.suppressTapUntil = Date.now() + 350;
      }
      if (!state.moved) {
        maybeHandleTouchDoubleTap(point);
      }
      clearInteractionState();
    }
  }

  function clearInteractionState() {
    state.mode = 'idle';
    state.pointers.clear();
    state.activePointerId = null;
    state.pointerType = '';
    state.mouseDown = false;
    state.moved = false;
    state.dragAxis = '';
    state.startX = 0;
    state.startY = 0;
    state.startTx = state.tx;
    state.startTy = state.ty;
    state.startScale = state.scale;
    state.pinchStartDistance = 0;
    state.pinchAnchorX = 0;
    state.pinchAnchorY = 0;
    state.viewportWidthCache = 0;
    state.viewportHeightCache = 0;
    setGesturing(false);
    clearDismissVisual(true);
    cancelPendingMoveFrame();
  }

  function releasePointerCapture(surface, pointerId) {
    if (!surface || pointerId == null) return;
    try {
      surface.releasePointerCapture(pointerId);
    } catch (_) {}
  }

  function cleanupLegacyControls(root) {
    root = root || overlay();
    if (!root) return;
    root.querySelectorAll('#ppCompactBtn,.pp-compact-btn').forEach(function (button) {
      button.remove();
    });
    var rotateSvg = root.querySelector('#ppRotateBtn svg');
    if (rotateSvg) {
      rotateSvg.innerHTML = '<path d="M20 11a8 8 0 1 0 2.35 5.65"></path><path d="M20 4v7h-7"></path>';
    }
  }

  function ensurePreviewToolbar(root) {
    root = root || overlay();
    if (!root) return null;
    var toolbar = root.querySelector('.pp-preview-toolbar');
    if (!toolbar) {
      toolbar = document.createElement('div');
      toolbar.className = 'pp-preview-toolbar';
      root.appendChild(toolbar);
    }
    [
      'ppDeleteBtn',
      'ppInfoBtn',
      'ppShareBtn',
      'ppRotateBtn'
    ].forEach(function (id) {
      var button = root.querySelector('#' + id);
      if (button && button.parentNode !== toolbar) {
        toolbar.appendChild(button);
      }
    });
    // ★ 第二轮修复（预-3）：工具栏四个按钮也用 inline !important 钉住横排
    //   布局（position:relative + inset:auto）。photo-preview.css 未加载
    //   时，style.css 的旧绝对定位规则会把它们散到四个角（左下/右下/居中/
    //   右上）；样式表正常时这里的值与表内规则一致，无可见变化。
    ['ppDeleteBtn', 'ppInfoBtn', 'ppShareBtn', 'ppRotateBtn'].forEach(function (id) {
      var tbBtn = toolbar.querySelector('#' + id);
      if (!tbBtn) return;
      ['position:relative', 'left:auto', 'right:auto', 'top:auto', 'bottom:auto',
        'width:44px', 'height:44px', 'min-width:44px', 'min-height:44px', 'margin:0',
        'transform:none'
      ].forEach(function (rule) { var i = rule.indexOf(':'); tbBtn.style.setProperty(rule.slice(0, i), rule.slice(i + 1), 'important'); });
    });
    // 2026-10-31：用户要求把放大／缩小图标放回来（此前为避免「不明按钮」被隐藏）。
    //   现在它们是右侧的一对 + / −，叠在底部工具栏上方，不再被塞进工具栏，也不会遮住左下角的作者信息。
    //   必须用 setProperty(..., 'important')：style.css 里还有带 !important 的旧定位规则。
    [['ppZoomInBtn', 126], ['ppZoomOutBtn', 74]].forEach(function (entry) {
      var zoomBtn = root.querySelector('#' + entry[0]);
      if (!zoomBtn) return;
      if (zoomBtn.parentNode !== root) root.appendChild(zoomBtn);
      zoomBtn.removeAttribute('aria-hidden');
      zoomBtn.removeAttribute('tabindex');
      ['display:flex', 'position:absolute', 'left:auto', 'top:auto', 'margin:0', 'padding:0',
        'width:44px', 'height:44px', 'min-width:44px', 'min-height:44px', 'border-radius:50%',
        'align-items:center', 'justify-content:center', 'z-index:46', 'pointer-events:auto',
        'right:max(14px, env(safe-area-inset-right, 0px))',
        'bottom:calc(' + entry[1] + 'px + env(safe-area-inset-bottom, 0px))'
      ].forEach(function (rule) { var i = rule.indexOf(':'); zoomBtn.style.setProperty(rule.slice(0, i), rule.slice(i + 1), 'important'); });
    });
    // ★ 修复：内联固定工具栏/关闭钮/指示器位置——新样式表（photo-preview.css）未加载或
    // 加载失败时，style.css 里的旧版规则会把工具栏挤到错误位置（贴底被裁、关闭钮错位）。
    //
    // ★ 2026-09-25：style.css 后段出现了一组带 !important 的覆盖规则
    //   （#photoPreviewOverlay .pp-preview-toolbar / .photo-preview-close / .pp-dots，
    //    见 style.css 约 14040 行起）。普通内联样式**压不过 !important**，
    //   所以这里统一改用 setProperty(..., 'important')，确保这套定位在任何
    //   样式表加载顺序下都稳定生效。
    function setImportant(node, prop, value) {
      if (node) node.style.setProperty(prop, value, 'important');
    }
    setImportant(toolbar, 'position', 'absolute');
    setImportant(toolbar, 'left', 'auto');
    setImportant(toolbar, 'right', 'max(14px, env(safe-area-inset-right, 0px))');
    setImportant(toolbar, 'top', 'auto');
    setImportant(toolbar, 'margin', '0');
    setImportant(toolbar, 'bottom', 'calc(18px + env(safe-area-inset-bottom, 0px))');
    setImportant(toolbar, 'transform', 'none');
    setImportant(toolbar, 'z-index', '24');
    setImportant(toolbar, 'display', 'flex');
    setImportant(toolbar, 'align-items', 'center');
    setImportant(toolbar, 'justify-content', 'center');
    setImportant(toolbar, 'gap', '2px');
    setImportant(toolbar, 'padding', '0');
    setImportant(toolbar, 'border-radius', '0');
    setImportant(toolbar, 'background', 'transparent');
    setImportant(toolbar, 'border', '0');
    setImportant(toolbar, 'box-shadow', 'none');
    setImportant(toolbar, 'backdrop-filter', 'none');
    setImportant(toolbar, '-webkit-backdrop-filter', 'none');
    var closeBtn = root.querySelector('.photo-preview-close');
    if (closeBtn) {
      setImportant(closeBtn, 'position', 'absolute');
      setImportant(closeBtn, 'top', 'calc(max(16px, env(safe-area-inset-top, 0px)))');
      setImportant(closeBtn, 'right', 'calc(12px + env(safe-area-inset-right, 0px))');
      setImportant(closeBtn, 'left', 'auto');
      setImportant(closeBtn, 'bottom', 'auto');
      setImportant(closeBtn, 'transform', 'none');
      setImportant(closeBtn, 'z-index', '46');
      setImportant(closeBtn, 'margin', '0');
      setImportant(closeBtn, 'display', 'grid');
      setImportant(closeBtn, 'place-items', 'center');
      setImportant(closeBtn, 'pointer-events', 'auto');
    }
    var dots = root.querySelector('.pp-dots');
    if (dots) {
      setImportant(dots, 'position', 'absolute');
      setImportant(dots, 'top', 'calc(14px + env(safe-area-inset-top, 0px))');
      setImportant(dots, 'bottom', 'auto');
      setImportant(dots, 'left', '50%');
      setImportant(dots, 'transform', 'translateX(-50%)');
      setImportant(dots, 'z-index', '11');
      setImportant(dots, 'pointer-events', 'none');
    }
    // ★ 首帧竞态修复：photo-preview.min.css 是按需动态注入的（index.html 只在 meta 登记），
    //   在它到位之前，style.css 旧版 .photo-preview-info 的居中胶囊布局 + ppInfoEnter
    //   动画会先渲染，打开瞬间出现"帖子卡片式居中小浮层"，约 200-650ms 后才跳到左下角。
    //   这里给信息条写一套与 photo-preview.css .pp-story 一致的终态 inline !important，
    //   使异步 CSS 未加载时也直接呈左下角终态，消除首帧跳变。样式表到位后这些值与之相同，无可见变化。
    var info = root.querySelector('.photo-preview-info');
    if (info) {
      setImportant(info, 'position', 'absolute');
      setImportant(info, 'left', 'max(16px, env(safe-area-inset-left, 0px))');
      setImportant(info, 'right', 'max(16px, env(safe-area-inset-right, 0px))');
      setImportant(info, 'bottom', 'calc(18px + env(safe-area-inset-bottom, 0px))');
      setImportant(info, 'top', 'auto');
      setImportant(info, 'width', 'auto');
      setImportant(info, 'max-width', 'none');
      setImportant(info, 'transform', 'none');
      setImportant(info, 'animation', 'none');
      setImportant(info, 'transition', 'none');
      setImportant(info, 'opacity', '1');
      setImportant(info, 'display', 'flex');
      setImportant(info, 'flex-direction', 'column');
      setImportant(info, 'align-items', 'flex-start');
      setImportant(info, 'gap', '8px');
      setImportant(info, 'padding', '0');
      setImportant(info, 'border', '0');
      setImportant(info, 'border-radius', '0');
      setImportant(info, 'background', 'transparent');
      setImportant(info, 'box-shadow', 'none');
      setImportant(info, 'backdrop-filter', 'none');
      setImportant(info, '-webkit-backdrop-filter', 'none');
      setImportant(info, 'text-align', 'left');
      setImportant(info, 'z-index', '23');
      setImportant(info, 'pointer-events', 'none');
      // 信息条整体不吃事件，但内部按钮（点赞/评论/展开）必须可点，
      // 与 photo-preview.css 的 .pp-story button{pointer-events:auto} 保持一致。
      info.querySelectorAll('button').forEach(function (btn) {
        setImportant(btn, 'pointer-events', 'auto');
      });
    }
    return toolbar;
  }

  // 2026-11-27 首帧头像大方块修复：story.js 的 .pp-story-avatar 与其中异步
  // 插入的头像 <img> 尺寸约束原本只在异步注入的 photo-preview.min.css，
  // 首次打开、首次点照片时该 CSS 尚未到位，无尺寸属性的 <img> 会按原图固有
  // 尺寸渲染成左下角大方块。这里用 inline !important 把 36x36 钉死，且用
  // MutationObserver 兜住 story.js 的任何异步插入；样式表到位后值与之一致。
  function pinStoryAvatar(root) {
    root = root || overlay();
    if (!root) return;
    var avatar = root.querySelector('.pp-story-avatar') || root.querySelector('#ppStoryAvatar');
    if (!avatar) return;
    var a = avatar.style;
    a.setProperty('width', '36px', 'important');
    a.setProperty('height', '36px', 'important');
    a.setProperty('min-width', '36px', 'important');
    a.setProperty('min-height', '36px', 'important');
    a.setProperty('border-radius', '50%', 'important');
    a.setProperty('overflow', 'hidden', 'important');
    a.setProperty('display', 'grid', 'important');
    a.setProperty('place-items', 'center', 'important');
    var img = avatar.querySelector('img');
    if (img) {
      var s = img.style;
      s.setProperty('width', '100%', 'important');
      s.setProperty('height', '100%', 'important');
      s.setProperty('object-fit', 'cover', 'important');
      s.setProperty('display', 'block', 'important');
    }
  }

  function installStoryAvatarPin() {
    var root = overlay();
    if (!root) return;
    pinStoryAvatar(root);
    if (!window.MutationObserver) return;
    var lastImgNode = null;
    var observer = new MutationObserver(function () {
      var avatar = root.querySelector('.pp-story-avatar') || root.querySelector('#ppStoryAvatar');
      if (!avatar) return;
      var img = avatar.querySelector('img') || null;
      if (img !== lastImgNode) {
        pinStoryAvatar(root);
        lastImgNode = img;
      }
    });
    observer.observe(root, { childList: true, subtree: true });
  }

  function formatFileSize(size) {
    if (!size && size !== 0) return '--';
    if (size >= 1048576) return (size / 1048576).toFixed(2) + ' MB';
    if (size >= 1024) return (size / 1024).toFixed(1) + ' KB';
    return String(size) + ' B';
  }

  function escapeValue(value) {
    if (window.escapeHtml) return window.escapeHtml(String(value == null ? '' : value));
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function infoRow(label, value) {
    var display = (value === 0 || value === '0') ? '0' : (value || '--');
    return '<div class="pp-info-row"><span class="pp-info-label">' + escapeValue(label) + '</span><span class="pp-info-value">' + escapeValue(display) + '</span></div>';
  }

  function buildPhotoInfoHtml(photo) {
    if (!photo) return '<div class="pp-info-section"><div class="pp-info-section-title">照片信息</div>' + infoRow('状态', '暂无数据') + '</div>';
    // ★ 2026-09-25 修复（"照片详情点开什么都没有"）：原实现无条件输出四行，缺数据时
    //   用 '--' / '未知用户' 占位 —— 而聊天图片此前不带任何元数据，于是整个面板
    //   全是空占位。现在改为：有值才出行；聊天/头像封面图不显示"浏览"；
    //   一个字段都没有时给明确空态，而不是四个破折号。
    var srcKind = String(photo.__xtjSource || '');
    var isChatPhoto = srcKind === 'chat';
    var isProfilePhoto = srcKind === 'profile';
    var parts = [];
    var who = photoUsername(photo);
    if (who) parts.push(infoRow('作者', who));
    if (photo.timestamp) {
      var tsDate = new Date(photo.timestamp);
      if (!isNaN(tsDate.getTime())) parts.push(infoRow('时间', tsDate.toLocaleString('zh-CN')));
    }
    if (!isChatPhoto && !isProfilePhoto && photo.views != null) parts.push(infoRow('浏览', photo.views));
    if (photo.fileSize) parts.push(infoRow('大小', formatFileSize(photo.fileSize)));
    if (photo.originalSize && Number(photo.originalSize) > 0 && Number(photo.originalSize) !== Number(photo.fileSize || 0)) {
      parts.push(infoRow('原始大小', formatFileSize(photo.originalSize)));
    }
    if (isChatPhoto) parts.push(infoRow('来源', '聊天图片'));
    else if (isProfilePhoto) parts.push(infoRow('来源', '个人资料图片'));
    if (!parts.length) parts.push(infoRow('状态', '这张图片没有可显示的元数据'));
    var html = '<div class="pp-info-section"><div class="pp-info-section-title">照片信息</div>' + parts.join('') + '</div>';
    // G-L4: 删死 EXIF 块——服务端 inspectPhotoOriginal 只存 { orientation }，
    // make/model/fNumber/exposureTime/iso/focalLength 永不存在，这些行
    // 永远不显示。
    return html;
  }

  async function fetchPhotoFileSize(photo) {
    if (!photo) return null;
    if (Number.isFinite(Number(photo.fileSize)) && Number(photo.fileSize) > 0) return Number(photo.fileSize);
    if (!photo.imageUrl) return null;
    var controller = new AbortController();
    var timer = setTimeout(function(){ controller.abort(); }, 10000);
    try {
      var size = null, response;
      try {
        response = await fetch(photo.imageUrl, { method:'HEAD', mode:'cors', credentials:'same-origin', signal:controller.signal });
        if (response.ok) size = Number(response.headers.get('content-length')) || null;
      } catch (error) { if (controller.signal.aborted) return null; }
      if (!Number.isSafeInteger(size) || size <= 0) {
        // G-L7: HEAD 拿不到长度就返回 null，不再发 Range: bytes=0-0 的
        // 第二次请求。原图代理对 HEAD 会透传存储的 content-length，
        // HEAD 无长度本就极少走到；Range 一旦被忽略，服务端会下发完整
        // 原图、客户端 cancel() 也只能中途截断，浪费流量（Supabase
        // 流量已用完）。详情面板对 null 显示“--”，下次打开再试 HEAD。
        return null;
      }
      if (!Number.isSafeInteger(size) || size <= 0) return null;
      photo.fileSize = size;
      return size;
    } catch (_) { return null; } finally { clearTimeout(timer); }
  }

  function bindInfoModal() {
    var modal = infoModal();
    if (!modal || modal.__xtjInfoBound) return;
    modal.__xtjInfoBound = true;
    modal.addEventListener('click', function (event) {
      if (event.target === modal) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        window.closePhotoInfo();
      }
    }, true);
    var closeBtn = modal.querySelector('.pp-info-modal-close');
    if (closeBtn && !closeBtn.__xtjInfoCloseBound) {
      closeBtn.__xtjInfoCloseBound = true;
      closeBtn.addEventListener('pointerdown', function (event) {
        event.stopPropagation();
        event.stopImmediatePropagation();
      }, true);
      closeBtn.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        window.closePhotoInfo();
      }, true);
    }
    var content = modal.querySelector('.pp-info-modal-content');
    if (content) {
      content.addEventListener('click', function (event) {
        event.stopPropagation();
      });
      content.addEventListener('pointerdown', function (event) {
        event.stopPropagation();
      });
    }
    modal.addEventListener('keydown', function (event) {
      if (!state.infoOpen) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        window.closePhotoInfo();
        return;
      }
      if (event.key !== 'Tab') return;
      var focusable = Array.prototype.filter.call(modal.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'), function (node) {
        return !node.disabled && node.getAttribute('aria-hidden') !== 'true' && node.offsetParent !== null;
      });
      if (!focusable.length) {
        event.preventDefault();
        if (content) content.focus();
        return;
      }
      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
  }

  function closePhotoInfoInternal(silent) {
    var modal = infoModal();
    var root = overlay();
    state.infoOpen = false;
    if (root) {
      root.classList.remove('pp-info-open');
      if (root.classList.contains('active') && !root.classList.contains('pp-transition-closing')) {
        root.style.opacity = '';
        root.style.transition = '';
        setPreviewVars({ '--pp-overlay-opacity': 1, '--pp-backdrop-alpha': 1 });
      }
    }
    if (!modal) return;
    modal.setAttribute('aria-hidden', 'true');
    if (modal.__xtjInfoCloseTimer) {
      clearTimeout(modal.__xtjInfoCloseTimer);
      modal.__xtjInfoCloseTimer = 0;
    }
    var content = modal.querySelector('.pp-info-modal-content');
    var body = infoBody();
    // 「照片详情」卡片缩回被点的 ⓘ 按钮（共用 xtjMorph）：缩回结束的那一刻再隐藏，不再叠一层自带的淡出。
    var morph = window.xtjMorph;
    if (silent && morph && content) morph.abort(content);
    var closeTarget = !silent && content && morph && morph.motionOk() && modal.classList.contains('active') ? morph.rectOfElement(document.querySelector('#photoPreviewOverlay .pp-info-btn')) : null;
    if (closeTarget) {
      modal.style.pointerEvents = 'none';
      var finishInfoClose = function () {
        modal.classList.remove('active'); modal.classList.remove('closing');
        modal.style.display = 'none'; modal.style.pointerEvents = '';
        if (body) body.innerHTML = '';
        if (state.infoReturnFocus && document.contains(state.infoReturnFocus)) state.infoReturnFocus.focus();
        state.infoReturnFocus = null;
      };
      if (morph.close(content, { rect: closeTarget, cover: false, hide: finishInfoClose })) return;
      modal.style.pointerEvents = '';
    }
    var closeOrigin = '';
    modal.classList.remove('active');
    modal.classList.add('closing');
    modal.style.pointerEvents = 'none';
    if (!content) {
      modal.style.display = 'none';
      modal.classList.remove('closing');
      modal.style.pointerEvents = '';
      if (!silent && body) body.innerHTML = '';
      if (!silent && state.infoReturnFocus && document.contains(state.infoReturnFocus)) state.infoReturnFocus.focus();
      state.infoReturnFocus = null;
      return;
    }
    modal.__xtjInfoCloseTimer = window.setTimeout(function () {
      modal.__xtjInfoCloseTimer = 0;
      modal.style.display = 'none';
      modal.classList.remove('closing');
      modal.style.pointerEvents = '';
      if (!silent && body) body.innerHTML = '';
      if (!silent && state.infoReturnFocus && document.contains(state.infoReturnFocus)) state.infoReturnFocus.focus();
      state.infoReturnFocus = null;
    }, 240);
  }

  function showPhotoInfoInternal() {
    if(!infoModal()&&overlay()){
      var created=document.createElement('div');created.id='ppInfoModal';created.className='pp-info-modal';created.setAttribute('role','dialog');created.setAttribute('aria-modal','true');created.setAttribute('aria-label','照片详情');
      created.innerHTML='<div class="pp-info-modal-content" tabindex="-1"><div class="pp-info-modal-header"><span class="pp-info-modal-title">照片详情</span><button type="button" class="pp-info-modal-close" aria-label="关闭照片信息">×</button></div><div class="pp-info-modal-body" id="ppInfoModalBody"></div></div>';
      overlay().appendChild(created);
    }
    var photo = activePhoto();
    var modal = infoModal();
    var body = infoBody();
    var root = overlay();
    if (!modal || !body || !photo) return;
    state.infoReturnFocus = document.activeElement;
    bindInfoModal();
    if (modal.__xtjInfoCloseTimer) {
      clearTimeout(modal.__xtjInfoCloseTimer);
      modal.__xtjInfoCloseTimer = 0;
    }
    var content = modal.querySelector('.pp-info-modal-content');
    if (window.xtjMorph && content) window.xtjMorph.abort(content);
    body.innerHTML = buildPhotoInfoHtml(photo);
    modal.classList.remove('closing');
    // 从被点的 ⓘ 按钮长出来（共用 xtjMorph）；没有动画时仍走原来的淡入。
    var openFrom = window.xtjMorph && content && window.xtjMorph.motionOk() ? window.xtjMorph.rectOfElement(document.querySelector('#photoPreviewOverlay .pp-info-btn')) : null;
    if (!openFrom) modal.classList.add('pp-info-prep');
    // ★ 2026-09-23 改为**全屏居中**：此前把面板锚定在 ⓘ 按钮正上方
    //   （right = innerWidth − 按钮右边距，bottom = innerHeight − 按钮顶部 + 14），
    //   而 ⓘ 按钮在工具栏里偏左，结果面板被推到屏幕左侧、还压住照片主体。
    //   现在按维护者要求居中（.pp-info-modal 在 style.css 里本就是 inset:0 + flex 居中，
    //   这里用行内样式显式再写一遍，避免历史行内残留把它们覆盖掉）。
    try {
      modal.style.position = 'fixed';
      modal.style.inset = '0';
      modal.style.left = '0';
      modal.style.top = '0';
      modal.style.right = '0';
      modal.style.bottom = '0';
      modal.style.alignItems = 'center';
      modal.style.justifyContent = 'center';
      modal.style.zIndex = '72';
      modal.style.maxWidth = '100%';
    } catch (eAnchor) {}
    modal.style.display = 'flex';
    modal.setAttribute('aria-hidden', 'false');
    modal.style.pointerEvents = 'auto';
    state.infoOpen = true;
    if (root) root.classList.add('pp-info-open');
    if (openFrom) {
      modal.classList.add('active');
      void modal.offsetWidth;
      if (window.xtjMorph.open(content, { rect: openFrom, cover: false })) {
        var closeBtnNow = modal.querySelector('.pp-info-modal-close');
        if (closeBtnNow) closeBtnNow.focus({ preventScroll: true }); else content.focus({ preventScroll: true });
        if (!photo.fileSize) fetchPhotoFileSize(photo).then(function (size) {
          if (!size) return;
          if (!state.infoOpen || activePhoto() !== photo) return;
          var latestBody = infoBody();
          if (latestBody) latestBody.innerHTML = buildPhotoInfoHtml(photo);
        });
        return;
      }
      modal.classList.remove('active');
      modal.classList.add('pp-info-prep');
    }
    requestAnimationFrame(function () {
      if (!state.infoOpen) return;
      requestAnimationFrame(function () {
        if (!state.infoOpen) return;
        modal.classList.remove('pp-info-prep');
        modal.classList.add('active');
        var closeBtn = modal.querySelector('.pp-info-modal-close');
        if (closeBtn) closeBtn.focus();
        else if (content) content.focus();
      });
    });
    if (!photo.fileSize) {
      fetchPhotoFileSize(photo).then(function (size) {
        if (!size) return;
        if (!state.infoOpen || activePhoto() !== photo) return;
        var latestBody = infoBody();
        if (latestBody) latestBody.innerHTML = buildPhotoInfoHtml(photo);
      });
    }
  }

  function forceClosePhotoPreview() {
    var root = overlay();
    if (state.forceClosing) return;
    state.forceClosing = true;
    // Hide before cancelling fill-forwards animations, so cleanup cannot reveal
    // the opaque fullscreen preview for a final frame.
    if (root) {
      root.classList.remove('active');
      root.style.opacity = '';
      root.style.transition = '';
    }
    clearCloseFallbackTimer();
    // ★ 关闭预览时清除单击延迟关闭定时器，避免关闭后再次触发二次 close
    if (state.singleTapCloseTimer) { clearTimeout(state.singleTapCloseTimer); state.singleTapCloseTimer = 0; }
    // ★ 修复 A2：关闭时移除键盘导航监听，避免每次打开预览重复注册
    if (state.__keydownHandler) {
      try { document.removeEventListener('keydown', state.__keydownHandler, true); } catch (_) {}
      state.__keydownHandler = null;
    }
    try {
      closePhotoInfoInternal(true);
      if (state.activePointerId != null) {
        releasePointerCapture(root || wrapper(), state.activePointerId);
      }
      cancelPreviewMotion();
      cancelNavigation();
      clearInteractionState();
      clearImageError();
      if (typeof window.__ppCancelProgress === 'function') { try { window.__ppCancelProgress(); } catch (_) {} }
      var origBtn = document.getElementById('ppOriginalBtn');
      if (origBtn) origBtn.hidden = true;
    // H-32: 关闭预览时隐藏下载确认弹窗与进行中的下载遮罩，防止全屏遮罩残留或切号串写磁盘
      try {
        var dm = document.getElementById('ppDownloadConfirmModal');
        if (dm) { dm.classList.remove('show'); dm.style.display = 'none'; }
        var dlOv = document.getElementById('ppDownloadOverlay');
        if (dlOv && dlOv.style.display !== 'none') {
          if (typeof window.ppCancelDownload === 'function') window.ppCancelDownload();
          dlOv.style.display = 'none';
        }
      } catch (_) {}
      delete window.__xtjPreviewExplicitPhotos;
      window.__xtjPhotoPreviewContext = null;
      window.photoPreviewCurrent = null;
      state.scale = 1;
      state.tx = 0;
      state.ty = 0;
      state.rotation = 0;

      if (!state.callingOriginalClose && typeof original.closePhotoPreview === 'function') {
        state.callingOriginalClose = true;
        try {
          withPreviewGuardDisabled(original.closePhotoPreview, window, [true]);
        } catch (_) {}
        state.callingOriginalClose = false;
      }

      if (root && typeof root._cleanupPreview === 'function' && !root.__xtjCleanupRunning) {
        root.__xtjCleanupRunning = true;
        try {
          root._cleanupPreview();
        } catch (_) {}
        root.__xtjCleanupRunning = false;
      }

      if (root) {
        root.classList.remove('active', 'closing', 'pp-closing', 'pp-hotfix-closing', 'pp-hotfix-basic-close', 'pp-post-mode', 'pp-info-open');
        root.classList.remove('pp-animate-root', 'pp-animate-track', 'pp-animate-image');
        root.style.pointerEvents = '';
        ['ppPrevBtn', 'ppNextBtn', 'ppShareBtn', 'ppDeleteBtn'].forEach(function (btnId) {
          var b = document.getElementById(btnId);
          if (b) b.style.removeProperty('display');
        });
        root.querySelectorAll('.pp-slide-img').forEach(function (slideImg) {
          slideImg.style.removeProperty('display');
          slideImg.style.removeProperty('width');
          slideImg.style.removeProperty('height');
          slideImg.style.removeProperty('max-width');
          slideImg.style.removeProperty('max-height');
          slideImg.style.removeProperty('aspect-ratio');
          delete slideImg.__ppFitSig;
        });
        clearPreviewVars();
        root.setAttribute('aria-hidden', 'true');
        root.inert = true;
      }

      if (window.__xtjSyncFocusSurfaces) window.__xtjSyncFocusSurfaces();

      if (state.previewReturnFocus && document.contains(state.previewReturnFocus)) state.previewReturnFocus.focus();
      state.previewReturnFocus = null;

      var img = previewImage();
      if (img) {
        img.style.opacity = '';
        img.style.borderRadius = '';
        img.style.transformOrigin = '';
        // 修复(P1-38)：入场动画(220ms)被打断时会残留 inline transform，导致下次打开错位
        img.style.transform = '';
        img.classList.remove('zoomed', 'pp-placeholder');
      }

      var track = slideTrack();
      if (track) track.classList.remove('snapping');

      var wrap = wrapper();
      if (wrap) wrap.classList.remove('pp-wrap-animating');

      if (root && root._openOriginImg) {
        root._openOriginImg.style.transition = '';
        root._openOriginImg.style.opacity = '';
      }

      document.body.classList.remove('photo-previewing');
      if (typeof window.syncHeaderModalBodyLock === 'function') {
        window.syncHeaderModalBodyLock();
      } else if (!document.querySelector('.modal-overlay.active, .pw-upload-sheet.active, .ai-site-search-panel.active')) {
        document.body.style.overflow = '';
      }
    } finally {
      state.forceClosing = false;
    }
  }

  function showDownloadConfirmModal() {
    // H-32: hotfix 模式拦截指针事件后，原 preview.js 的长按下载不可达，
    // 这里在 hotfix 内自建下载确认弹窗（复用原 ppCancelDownload/ppConfirmDownload）。
    var root = overlay();
    if (!root || isModalOpen()) return;
    var photo = activePhoto();
    if (!photo || !photo.imageUrl) {
      if (window.showToast) window.showToast('没有可下载的照片');
      return;
    }
    var modal = document.getElementById('ppDownloadConfirmModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'ppDownloadConfirmModal';
      modal.className = 'pp-download-confirm-overlay';
      modal.innerHTML = '<div class="pp-download-confirm-content"><div class="pp-download-confirm-title">是否要下载该图片？</div><div class="pp-download-confirm-buttons"><button class="pp-download-confirm-btn pp-cancel-btn" onclick="window.ppCancelDownload()">取消</button><button class="pp-download-confirm-btn pp-confirm-btn" onclick="window.ppConfirmDownload()">确认</button></div></div>';
      root.appendChild(modal);
    }
    modal.style.display = 'flex';
    modal.offsetHeight;
    modal.classList.add('show');
  }

  function bindCloseButton(root) {
    root = root || overlay();
    if (!root) return;
    var closeBtn = root.querySelector('.photo-preview-close');
    if (!closeBtn || closeBtn.__xtjCloseBound) return;
    closeBtn.__xtjCloseBound = true;
    closeBtn.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      window.closePhotoPreview();
    }, true);
  }

  function bindInfoButton(root) {
    root = root || overlay();
    if (!root) return;
    var infoBtn = root.querySelector('#ppInfoBtn');
    if (!infoBtn || infoBtn.__xtjInfoBtnBound) return;
    infoBtn.__xtjInfoBtnBound = true;
    infoBtn.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (isModalOpen()) {
        window.closePhotoInfo();
      } else {
        window.showPhotoInfo();
      }
    }, true);
  }

  function installUnifiedPointerHandlers() {
    var root = overlay();
    var surface = root || wrapper();
    if (!root || !surface || surface.__xtjUnifiedPreviewHandlersInstalled) return;
    surface.__xtjUnifiedPreviewHandlersInstalled = true;
    if (window.__xtjPreviewWindowHandlersInstalled) return;
    window.__xtjPreviewWindowHandlersInstalled = true;

    surface.addEventListener('pointerdown', function (event) {
      if (isControl(event.target)) return;
      // H-32: 新的指针交互取消尚未触发的单击关闭定时器
      if (state.singleTapCloseTimer) { clearTimeout(state.singleTapCloseTimer); state.singleTapCloseTimer = 0; }
      if (isModalOpen()) {
        if (isCommentsPanelOpen() && !(event.target && event.target.closest && event.target.closest('.pp-comments-panel'))) {
          var closeCmt = document.getElementById('ppCommentsClose');
          if (closeCmt) closeCmt.click();
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }

      if(motionClosing){event.preventDefault();event.stopImmediatePropagation();return;}
      cancelPanMomentum();
      cancelPreviewMotion();
      var isTouchLike = event.pointerType === 'touch';
      var isMouse = event.pointerType === 'mouse';
      if (isMouse && event.button !== 0) return;

      state.pointerType = event.pointerType || (isTouchLike ? 'touch' : 'mouse');
      state.activePointerId = event.pointerId;
      state.moved = false;
      state.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (state.pointers.size === 1) {
        state.viewportWidthCache = 0;
        state.viewportHeightCache = 0;
        state.viewportWidthCache = viewportWidth();
        state.viewportHeightCache = viewportHeight();
      }

      if (isTouchLike) {
        if (state.pointers.size >= 2) {
          // H-32: 双指缩放取消长按
          if (state.longPressTimer) { clearTimeout(state.longPressTimer); state.longPressTimer = 0; }
          beginPinch();
        } else if (state.scale > 1.01) {
          beginPanOrTap({ x: event.clientX, y: event.clientY });
        } else if (navBusy) {
          state.mode='nav-wait';state.startX=event.clientX;state.startY=event.clientY;
        } else {
          beginSwipeDismiss({ x: event.clientX, y: event.clientY });
          // H-32: 长按（550ms 未移动）触发下载确认弹窗，与原 preview.js 行为一致
          if (state.longPressTimer) { clearTimeout(state.longPressTimer); state.longPressTimer = 0; }
          state.longPressTimer = setTimeout(function () {
            state.longPressTimer = 0;
            if (state.moved || state.pointers.size !== 1 || isModalOpen() || state.scale > 1.01) return;
            showDownloadConfirmModal();
          }, 550);
        }
      } else {
        state.mouseDown = true;
        if (state.scale > 1.01) {
          beginPan({ x: event.clientX, y: event.clientY });
        } else {
          state.mode = 'mouse-idle';
          state.startX = event.clientX;
          state.startY = event.clientY;
        }
      }

      try {
        surface.setPointerCapture(event.pointerId);
      } catch (_) {}

      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);

    surface.addEventListener('pointermove', function (event) {
      if (isModalOpen()) return;
      var isTrackingPointer = (event.pointerType === 'touch' && state.pointers.has(event.pointerId)) || (event.pointerType !== 'touch' && state.mouseDown);
      if (!isTrackingPointer && isControl(event.target)) return;
      if (state.activePointerId == null && event.pointerType !== 'touch') return;
      if (event.pointerType === 'touch' && !state.pointers.has(event.pointerId)) return;
      if (event.pointerType !== 'touch' && !state.mouseDown) return;

      // H-32: 移动超过阈值即取消长按下载
      if (state.longPressTimer &&
        Math.abs(event.clientX - state.startX) + Math.abs(event.clientY - state.startY) > 8) {
        clearTimeout(state.longPressTimer);
        state.longPressTimer = 0;
      }

      if (event.pointerType === 'touch') {
        state.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (state.pointers.size >= 2) {
          if (state.mode !== 'pinch') beginPinch();
          schedulePointerMoveVisual('pinch');
        } else if (state.mode === 'pinch') {
          schedulePointerMoveVisual('refresh-single');
        } else if (state.mode === 'nav-wait') {
          // 2026-12-07 照片墙 P1-1：允许在导航动画未结束时随时接手打断，
          // 消除 nav-wait 僵直；直接以当前手指位置开始跟手滑动。
          if (Math.abs(event.clientX - state.startX) + Math.abs(event.clientY - state.startY) > 8) {
            cancelNavigation();
            beginSwipeDismiss({ x: event.clientX, y: event.clientY });
            schedulePointerMoveVisual('swipe-dismiss', { x: event.clientX, y: event.clientY });
          }
        } else if (state.mode === 'pan-or-tap') {
          schedulePointerMoveVisual('pan-or-tap', { x: event.clientX, y: event.clientY });
        } else if (state.scale > 1.01 || state.mode === 'pan') {
          schedulePointerMoveVisual('pan', { x: event.clientX, y: event.clientY });
        } else {
          schedulePointerMoveVisual('swipe-dismiss', { x: event.clientX, y: event.clientY });
        }
      } else {
        if (state.mode === 'pan' && state.scale > 1.01) {
          schedulePointerMoveVisual('pan', { x: event.clientX, y: event.clientY });
        } else {
          schedulePointerMoveVisual('mouse-move', { x: event.clientX, y: event.clientY });
        }
      }

      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);

    function finishPointer(event) {
      if(isControl(event.target)&&!state.pointers.has(event.pointerId))return;
      flushPendingMoveBeforePointerEnd();
      if (state.longPressTimer) { clearTimeout(state.longPressTimer); state.longPressTimer = 0; }
      if (event.pointerType === 'touch') {
        if (!state.pointers.has(event.pointerId)){event.preventDefault();event.stopImmediatePropagation();return;}
        state.pointers.delete(event.pointerId);
        releasePointerCapture(surface, event.pointerId);

        if (state.mode === 'pinch') {
          if (state.pointers.size >= 2) {
            beginPinch();
            event.preventDefault();
            event.stopImmediatePropagation();
            return;
          }
          if (state.pointers.size === 1) {
            state.suppressTapUntil = Date.now() + 350;
            // 2026-12-07 照片墙 P1-2：双指缩到 <1 后松开一指，原来直接 beginPan
            // 会让 clampPan 在 scale<=1.01 时把 tx/ty 一把归零 → 瞬移到 (0,0)。
            // 先把缩放平滑回弹到 1，再让剩余手指接管平移。
            if (state.scale < 1) reboundScaleIfNeeded(true);
            refreshSinglePointerStart();
            event.preventDefault();
            event.stopImmediatePropagation();
            return;
          }
        } else if (state.pointers.size === 1 && (state.mode === 'pan' || state.mode === 'pan-or-tap' || state.mode === 'swipe-dismiss')) {
          state.suppressTapUntil = Date.now() + 350;
          refreshSinglePointerStart();
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        } else if (state.pointers.size > 0) {
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }

        handleTouchGestureEnd({ x: event.clientX, y: event.clientY });
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }

      if (state.activePointerId !== event.pointerId && event.pointerType === 'mouse') return;
      releasePointerCapture(surface, event.pointerId);
      state.mouseDown = false;
      state.activePointerId = null;

      if (state.mode === 'pan' && state.scale > 1.01) {
        state.suppressTapUntil = Date.now() + 350;
        reboundScaleIfNeeded(true);
      } else if (!state.moved && state.scale <= 1.01 && !isModalOpen() && state.mode === 'mouse-idle') {
        // H-32: 鼠标单击（无拖动、未缩放）关闭预览，双击缩放仍在
        // maybeHandleTouchDoubleTap 的 280ms 窗口内优先生效。
        maybeHandleTouchDoubleTap({ x: event.clientX, y: event.clientY });
      }
      clearInteractionState();
      event.preventDefault();
      event.stopImmediatePropagation();
    }

    surface.addEventListener('pointerup', finishPointer, true);
    surface.addEventListener('pointercancel', function (event) {
      cancelPendingMoveFrame();
      releasePointerCapture(surface, event.pointerId);
      clearInteractionState();
      if(!navBusy)syncTrackTransform(0,true);
      clearDismissVisual(true);
      reboundScaleIfNeeded(true);
      requestAnimationFrame(pumpNavigation);
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);

    surface.addEventListener('click', function (event) {
      if (isControl(event.target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);

    surface.addEventListener('dblclick', function (event) {
      if (isControl(event.target) || isModalOpen()) return;
      if (Date.now() < state.ignoreNativeDblClickUntil) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      toggleZoomAt({ x: event.clientX, y: event.clientY });
    }, true);

    surface.addEventListener('wheel', function (event) {
      var root = overlay();
      if (!root || !root.classList.contains('active')) return;
      if (isControl(event.target) || isModalOpen()) return;
      var commentsPanel = document.getElementById('ppCommentsPanel');
      if (commentsPanel && !commentsPanel.hidden && commentsPanel.contains(event.target)) return;
      if (!event.deltaY) return;
      event.preventDefault();
      // 2026-12-06 照片墙 P0-8：原来每次 wheel 固定乘 1.18，Mac 触控板轻推一毫米直接拉满 5 倍。
      // 改成按 deltaY 连续指数缩放，跟手且可控。
      // 复检修正：Firefox 的 wheel 是 deltaMode=1（按行，deltaY≈±3），直接套指数几乎缩不动 →
      // 先归一化成像素量级再算。
      var _dy = event.deltaY;
      if (event.deltaMode === 1) _dy *= 40;
      else if (event.deltaMode === 2) _dy *= 800;
      var step = Math.exp(-_dy * 0.0025);
      zoomAt(event.clientX, event.clientY, (state.scale || 1) * step, false);
    }, { passive: false });

    window.addEventListener('mouseup', function () {
      var r = overlay();
      if (!r || !r.classList.contains('active')) return;
      // 2026-12-06 照片墙 P0-8：原来不判 state.mouseDown，点关闭/切换按钮都会触发一次
      // 240ms 的重设动画。只在真的按下拖过时才收尾。
      if (!state.mouseDown) return;
      state.mouseDown = false;
      if (state.mode === 'pan' && state.scale > 1.01) reboundScaleIfNeeded(true);
      clearInteractionState();
    }, true);

    window.addEventListener('mouseleave', function () {
      var r = overlay();
      if (!r || !r.classList.contains('active')) return;
      state.mouseDown = false;
      clearInteractionState();
    }, true);

    window.addEventListener('blur', function () {
      var r = overlay();
      if (!r || !r.classList.contains('active')) return;
      state.mouseDown = false;
      clearInteractionState();
    }, true);

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) return;
      var r = overlay();
      if (!r || !r.classList.contains('active')) return;
      state.mouseDown = false;
      clearInteractionState();
    }, true);

    // P4: orientationchange 时清理交互状态并重置缩放/位移，避免旋转后视觉错位
    window.addEventListener('orientationchange', function () {
      state.mouseDown = false;
      clearInteractionState();
      var root = overlay();
      if (root && root.classList.contains('active')) {
        // 重置缩放/位移状态（保留旋转角度），适配新视口尺寸
        resetPreviewState({ animate: false, resetRotation: false, keepSuppressTap: true });
      }
    }, true);

    // ★ 修复 A2：预览键盘导航（捕获阶段，避免被页面其他监听吞掉）
    ensurePreviewKeydownHandler();
  }

  // ★ 修复 A2：注册/恢复预览键盘导航监听。
  // 每次打开预览时调用（forceClosePhotoPreview 关闭时会移除，防止累积重复监听）。
  function ensurePreviewKeydownHandler() {
    if (state.__keydownHandler) return;
    var keydownHandler = function (event) {
      var root = overlay();
      if (!root || !root.classList.contains('active')) return;
      var focusedSurface = window.__xtjGetFocusSurface && window.__xtjGetFocusSurface();
      if (focusedSurface && !root.contains(focusedSurface)) return;
      // 输入框/文本域内不劫持方向键
      var tag = event.target && event.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (event.target && event.target.isContentEditable)) return;
      var commentsPanel = document.getElementById('ppCommentsPanel');
      if (commentsPanel && !commentsPanel.hidden && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) return;
      var dlConfirm = document.getElementById('ppDownloadConfirmModal');
      var dlConfirmOpen = !!(dlConfirm && (dlConfirm.classList.contains('show') || dlConfirm.style.display === 'flex'));
      if ((isModalOpen() || dlConfirmOpen) && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (dlConfirmOpen && typeof window.ppCancelDownload === 'function') window.ppCancelDownload();
        else if (isModalOpen()) window.closePhotoInfo();
        else window.closePhotoPreview();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        if (typeof window.ppPrevPhoto === 'function') window.ppPrevPhoto();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        if (typeof window.ppNextPhoto === 'function') window.ppNextPhoto();
      }
    };
    document.addEventListener('keydown', keydownHandler, true);
    state.__keydownHandler = keydownHandler;
  }

  // 错误 UI 与 preview.js 原 3 次重试逻辑协调：
  // preview.js 的 D() 对图片加载失败会自动重试（500/1000/1500ms 退避，最多 3 次）。
  // 若错误 UI 立即显示，瞬时失败会直接盖住重试中的图片（且旧实现里 img.onload
  // 属性处理器会被 preview.js 的 cleanup() 置空，导致重试成功后错误 UI 残留）。
  // 因此这里：1) 用 addEventListener（preview.js 只清理属性处理器，不移除监听）；
  // 2) 错误 UI 延迟到重试窗口之后才显示；3) 任意成功加载立即清除错误 UI。
  var errorUiTimer = 0;
  var ERROR_UI_DELAY_MS = 3600;
  // ★ 04 M-01：error 事件的 3.6s 延迟分开展示——1.5s 先出“加载较慢”弱提示，
  //   3.6s 再出错误 UI（3.6s 不能再短：要等 preview.js 的 3 次重试 500/1000/1500ms 跑完）。
  var slowHintTimer = 0;
  function showSlowHint() {
    var img = previewImage();
    if (!img || !img.isConnected || img.id !== 'photoPreviewImage') return;
    if (img.complete && img.naturalWidth > 0) return;
    var loader = img.__xtjLoadingElement;
    if (!loader) return;
    var label = loader.querySelector('.pp-loading-text');
    if (label) label.textContent = '加载较慢，请稍候…';
    loader.hidden = false;
  }
  function resetSlowHint() {
    if (slowHintTimer) { clearTimeout(slowHintTimer); slowHintTimer = 0; }
    var img = previewImage();
    var loader = img && img.__xtjLoadingElement;
    if (loader) { var label = loader.querySelector('.pp-loading-text'); if (label) label.textContent = '加载中…'; }
  }

  function clearErrorUiTimer() {
    if (errorUiTimer) { clearTimeout(errorUiTimer); errorUiTimer = 0; }
  }

  function installImageErrorHandler() {
    var img = previewImage();
    if (!img) return;
    if (img._ppHotfixErrorBound) return;
    img._ppHotfixErrorBound = true;
    function showImageError() {
        if (!img || !img.isConnected || img.id !== 'photoPreviewImage') return;
        // 延迟窗口内已成功加载则不需要错误 UI
        if (img.complete && img.naturalWidth > 0) { clearImageError(); return; }
        var root = overlay();
        if (!root || !root.classList.contains('active')) return;
        if (typeof window.__ppCancelProgress === 'function') { try { window.__ppCancelProgress(); } catch (_) {} }
        if (root.classList.contains('pp-img-error')) return;
        root.classList.add('pp-img-error');
        if (typeof window.__ppSyncOriginalBtn === 'function') { try { window.__ppSyncOriginalBtn(); } catch (_) {} }
        var slot = img.parentElement;
        if (!slot) return;
        var existing = root.querySelector('.pp-error-placeholder');
        if (existing) return;
        img.style.display = 'none';
        var placeholder = document.createElement('div');
        placeholder.className = 'pp-error-placeholder';
        var retry = document.createElement('button');
        retry.type = 'button'; retry.className = 'pp-error-retry';
        retry.textContent = '图片加载失败 · 重试';
        retry.addEventListener('pointerdown', function(event) { event.stopPropagation(); });
        retry.addEventListener('click', function(event) {
          event.preventDefault(); event.stopPropagation();
          clearImageError();
          if (typeof window.retryPhotoPreviewImage === 'function') window.retryPhotoPreviewImage();
        });
        placeholder.appendChild(retry);
        slot.appendChild(placeholder);
    }
    img.addEventListener('xtj:image-timeout', function () { clearErrorUiTimer(); resetSlowHint(); showImageError(); });
    img.addEventListener('xtj:image-slow', function () { showSlowHint(); });
    img.addEventListener('xtj:image-request', clearImageError);
    img.addEventListener('error', function () {
      if (img.id !== 'photoPreviewImage') return;
      clearErrorUiTimer();
      // ★ 04 M-01：error 后 1.5s 先出弱提示，3.6s 再出错误 UI（分开展示）。
      if (slowHintTimer) clearTimeout(slowHintTimer);
      slowHintTimer = window.setTimeout(function () { slowHintTimer = 0; showSlowHint(); }, 1500);
      errorUiTimer = window.setTimeout(function () {
        errorUiTimer = 0;
        showImageError();
      }, ERROR_UI_DELAY_MS);
    });
    img.addEventListener('load', function () {
      if (img.id !== 'photoPreviewImage') return;
      clearErrorUiTimer();
      resetSlowHint();
      clearImageError();
    });
  }

  function clearImageError() {
    clearErrorUiTimer();
    resetSlowHint();
    var root = overlay();
    var img = previewImage();
    if (root) {
      root.classList.remove('pp-img-error');
      var ph = root.querySelector('.pp-error-placeholder');
      if (ph) ph.remove();
      // ★ 修复 B6：前后邻图槽位（ppPrevImg/ppNextImg）加载失败时也会挂 pp-placeholder，
      // 此前 clearImageError 只清理主图占位符，邻图失败块残留到切换时才闪烁。
      ['ppPrevImg', 'ppNextImg'].forEach(function(id) {
        var sideImg = document.getElementById(id);
        if (!sideImg) return;
        sideImg.style.display = '';
        sideImg.classList.remove('pp-placeholder');
        var sidePh = sideImg.parentNode && sideImg.parentNode.querySelector('.pp-error-placeholder');
        if (sidePh) sidePh.remove();
      });
    }
    if (img) {
      img.style.display = '';
      img.onerror = null;
      img.onload = null;
    }
  }

  // Fit is recomputed only when the source, its natural size or the viewport changed; the style observer fires on every
  // pan/zoom frame and the layout reads below made each of those frames a forced reflow.
  var fitTick = 0;
  function syncPreviewImageFit(img) {
    var root=overlay(); if (!root || !img || !img.naturalWidth || !img.naturalHeight) return;
    // ★ 第二轮修复（预-4）：旋转 90°/270° 后图片视觉宽高互换，但签名里
    //   没有旋转角，缓存会跳过必要的重算，横图转竖后溢出视口。签名加
    //   入旋转角，fit 用互换后的尺寸算（仅对主图生效，邻图不旋转）。
    var _isMain = img.id === 'photoPreviewImage';
    var _rot = _isMain ? (((state.rotation%180)+180)%180) : 0;
    var fitSig=(img.currentSrc||img.src)+'|'+img.naturalWidth+'x'+img.naturalHeight+'|'+fitTick+'|'+_rot;
    if (img.__ppFitSig===fitSig && img.style.getPropertyValue('width') && img.style.getPropertyValue('height')) return;
    img.__ppFitSig=fitSig;
    var _rotated=_rot===90;
    var fit=Math.min(root.clientWidth/(_rotated?img.naturalHeight:img.naturalWidth),root.clientHeight/(_rotated?img.naturalWidth:img.naturalHeight));
    var width=(img.naturalWidth*fit)+'px',height=(img.naturalHeight*fit)+'px';
    if(img.style.width!==width)img.style.setProperty('width',width,'important');
    if(img.style.height!==height)img.style.setProperty('height',height,'important');
    if(_rotated){
      img.style.setProperty('max-width','none','important');
      img.style.setProperty('max-height','none','important');
    }else{
      img.style.removeProperty('max-width');
      img.style.removeProperty('max-height');
    }
    if(img.style.aspectRatio!=='auto')img.style.setProperty('aspect-ratio','auto','important');
  }
  function installPreviewLoadFeedback() {
    var root=overlay(); if (!root) return;
    root.querySelectorAll('.pp-slide-img').forEach(function(img){
      var slot=img.parentElement; if (!slot || img.__xtjLoadFeedback) return;
      img.__xtjLoadFeedback=true;
      var loader=document.createElement('div'); loader.className='pp-image-loading';
      img.__xtjLoadingElement=loader;
      loader.setAttribute('aria-hidden','true');
      // ★ 04 H-03：轻量加载反馈用转圈 + “加载中”文字（不用用户不喜欢的光扫骨架）。
      loader.innerHTML='<span class="pp-spinner" aria-hidden="true"></span><span class="pp-loading-text">加载中…</span>';
      slot.appendChild(loader);
      var delayed = 0;
      loader.hidden = true;
      function sync(){
        clearTimeout(delayed);
        syncPreviewImageFit(img);
        // Loading is source readiness, never a transition's temporary opacity.
        var ready=img.complete&&img.naturalWidth>0;
        if (ready) { loader.hidden=true; var _lt=loader.querySelector('.pp-loading-text'); if (_lt) _lt.textContent='加载中…'; return; }
        // ★ 04 H-03：图片未就绪时 250ms 后显示加载反馈（快开不闪、慢网不黑屏）；
        //   load/error 后隐藏。缩略图分支同样走这里（同一张 img）。
        if (loader.hidden) {
          delayed=setTimeout(function(){ if (!(img.complete&&img.naturalWidth>0)) loader.hidden=false; }, 250);
        }
      }
      img.addEventListener('load',sync); img.addEventListener('error',function(){clearTimeout(delayed);loader.hidden=true;});
      // 2026-12-06 照片墙 P0-4：去掉 style 监听 —— 双指缩放/平移/下拉每帧都在写 4 个 CSS 变量，
      // 120Hz 手势期间每秒触发 120 次回调去操作一个已废弃的 loading 节点。只监听 src。
      new MutationObserver(sync).observe(img,{attributes:true,attributeFilter:['src']});
      sync();
    });
  }
  window.addEventListener('resize',function(){fitTick++;var root=overlay();if(root&&root.classList.contains('active'))root.querySelectorAll('.pp-slide-img').forEach(syncPreviewImageFit);});
  window.addEventListener('xtj:visual-viewport-change',function(){fitTick++;var root=overlay();if(root&&root.classList.contains('active'))root.querySelectorAll('.pp-slide-img').forEach(syncPreviewImageFit);});

  function afterOpen() {
    clearCloseFallbackTimer();
    closeLegacyViewer();
    closePhotoInfoInternal(true);
    state.scale = 1;
    state.tx = 0;
    state.ty = 0;
    state.rotation = 0;
    state.suppressTapUntil = 0;
    state.lastTapAt = 0;
    state.lastTapX = 0;
    state.lastTapY = 0;
    state.ignoreNativeDblClickUntil = 0;
    if (state.singleTapCloseTimer) { clearTimeout(state.singleTapCloseTimer); state.singleTapCloseTimer = 0; }
    if (state.longPressTimer) { clearTimeout(state.longPressTimer); state.longPressTimer = 0; }
    clearInteractionState();
    cleanupLegacyControls();
    ensurePreviewToolbar();
    pinStoryAvatar(root || overlay());
    bindCloseButton();
    bindInfoButton();
    bindInfoModal();
    installUnifiedPointerHandlers();
    clearImageError();
    installImageErrorHandler();
    installPreviewLoadFeedback();
    syncPreviewMeta(activePhoto());
    applyImageTransform(false);
    syncTrackTransform(0, false);
    clearDismissVisual(false);
    var root = overlay();
    if (root) { root.inert = false; root.setAttribute('aria-hidden', 'false'); }
    if (window.__xtjSyncFocusSurfaces) window.__xtjSyncFocusSurfaces();
    var closeBtn = root && root.querySelector('.photo-preview-close');
    if (closeBtn) closeBtn.focus();
  }

  function resolvePhotoArray(arg1) {
    if (Array.isArray(arg1)) return arg1.slice();
    if (arg1 && Array.isArray(arg1.photos)) return arg1.photos.slice();
    return null;
  }

  function resolveFallbackPhotoArray() {
    if (typeof window.getCurrentRenderablePhotoWallPhotos === 'function') {
      var derived = window.getCurrentRenderablePhotoWallPhotos();
      if (Array.isArray(derived) && derived.length) return derived.slice();
    }
    var list = photoList();
    return Array.isArray(list) && list.length ? list.slice() : null;
  }

  function openWithExplicitPhotos(index, photos, options) {
    var originEl = options && options.originEl && options.originEl.getBoundingClientRect
      ? options.originEl
      : null;
    var originRect = null;
    if (originEl) {
      try {
        var rect = originEl.getBoundingClientRect();
        if (rect && rect.width > 0 && rect.height > 0) {
          originRect = {
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
            right: rect.right,
            bottom: rect.bottom
          };
        }
      } catch (_) {}
    }
    var prevSorted = window.pwCurrentSortedPhotos;
    var prevWall = window.photoWallData;
    window.__xtjPreviewExplicitPhotos = photos.slice();
    try {
      // ★ 不再临时改写全局数组（会污染 Realtime 回调），直接以参数传入
      return withPreviewGuardDisabled(original.openPhotoPreview, window, [index, photos.slice()]);
    } finally {
      var root = overlay();
      if (root && originEl && originRect) {
        root._xtjOriginImg = originEl;
        root._xtjOriginRect = originRect;
        root._openOriginImg = originEl;
        root._openOrigin = originRect;
      }
      if (typeof prevSorted === 'undefined') delete window.pwCurrentSortedPhotos;
      else window.pwCurrentSortedPhotos = prevSorted;
      if (typeof prevWall === 'undefined') delete window.photoWallData;
      else window.photoWallData = prevWall;
    }
  }

  function wrapOpenPreview() {
    if (typeof original.openPhotoPreview !== 'function') return;
    if (window.openPhotoPreview && window.openPhotoPreview.__xtjHotfixWrapped) return;
    window.openPhotoPreview = function (index, options) {
      closeLegacyViewer();
      state.previewReturnFocus = document.activeElement;
      var explicitPhotos = resolvePhotoArray(options);
      if (!explicitPhotos || !explicitPhotos.length) {
        explicitPhotos = resolveFallbackPhotoArray();
      }
      if (!explicitPhotos || !explicitPhotos.length) {
        if (window.showToast) window.showToast('照片数据加载中，请稍后重试');
        return;
      }
      if (!window.currentUser && explicitPhotos.some(function(photo) { return photo.__xtjSource !== 'post' && photo.__xtjSource !== 'profile'; })) {
        if (window.showToast) window.showToast('请登录后查看照片墙');
        return;
      }
      var safeIndex = Number(index || 0);
      if (safeIndex < 0) safeIndex = 0;
      if (safeIndex >= explicitPhotos.length) safeIndex = explicitPhotos.length - 1;
      resetPreviewState({ resetRotation: true, animate: false, keepSuppressTap: true });
      clearImageError();
      // ★ 修复 A2：每次打开预览确保键盘导航监听存在（关闭时会被移除）
      ensurePreviewKeydownHandler();
      var wasActive=overlay()&&overlay().classList.contains('active');
      cancelPreviewMotion();cancelNavigation();
      var result = openWithExplicitPhotos(safeIndex, explicitPhotos, options || null);
      afterOpen();
      if(!wasActive)animatePreviewOpen();
      return result;
    };
    window.openPhotoPreview.__xtjHotfixWrapped = true;
  }

  var navBusy=false, navQueue=[], navTimer=0;
  function cancelNavigation(){navBusy=false;navQueue=[];if(navTimer)clearTimeout(navTimer);navTimer=0;}
  function pumpNavigation(){
    var root=overlay();if(navBusy||state.pointers.size||!root||!root.classList.contains('active')||root.classList.contains('pp-transition-closing'))return;
    var kind=navQueue.shift();if(!kind)return;
    var index=currentPhotoIndex(),list=photoList();
    if((kind==='next'&&index>=list.length-1)||(kind==='prev'&&index<=0)){syncTrackTransform(0,true);requestAnimationFrame(pumpNavigation);return;}
    cancelPreviewMotion();closePhotoInfoInternal(true);
    resetPreviewState({resetRotation:true,animate:false,keepSuppressTap:true,keepTrack:true});
    // Detach a slow initial-open callback before it can restore the old index.
    if(root._cleanupOpenListeners)root._cleanupOpenListeners(true);
    root._openLoadGen=(root._openLoadGen||0)+1;
    navBusy=true;
    withPreviewGuardDisabled(kind==='next'?original.nextPhoto:original.prevPhoto,window,[]);
    if(navBusy)navTimer=setTimeout(function(){navTimer=0;navBusy=false;syncTrackTransform(0,false);requestAnimationFrame(pumpNavigation);},650);
  }
  function requestNavigation(kind){
    if(navQueue.length<8)navQueue.push(kind);
    pumpNavigation();
  }
  window.addEventListener('xtj:photo-changed',function(){
    if(navTimer)clearTimeout(navTimer);navTimer=0;navBusy=false;
    syncPreviewMeta(activePhoto());clearImageError();installImageErrorHandler();installPreviewLoadFeedback();requestAnimationFrame(pumpNavigation);
  });
  function wrapNavigation(kind){return function(){if(window.XTJHaptics)window.XTJHaptics.play('selection');requestNavigation(kind);};}

  var motionEpoch=0,motionAnimations=[],motionClosing=false;
  function reducedMotion(){return document.documentElement.getAttribute('data-xtj-motion')==='off'||(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches);}
  function cancelPreviewMotion(){
    motionEpoch++;motionAnimations.forEach(function(animation){animation.cancel();});motionAnimations=[];motionClosing=false;
    if(typeof restoreMotionOrigin==='function')restoreMotionOrigin();
    var root=overlay();if(root){root.classList.remove('pp-transition-closing','pp-motion-active');root.style.opacity='';root.style.transition='';}
  }
  function originForCurrent(){
    var photo=activePhoto(),grid=document.getElementById('photoGrid'),root=overlay(),node=null;
    // 2026-12-06 P0-6：两边都缺 id 时 String(undefined)===String(undefined) 会假命中第一张卡，
    // 飞入起点跑到别的照片上。必须两边都有值才比对。
    if(photo&&grid&&photo.id!=null){var cards=grid.querySelectorAll('.photo-wall-item');for(var k=0;k<cards.length;k++){var cid=cards[k].getAttribute('data-photo-id');if(cid!=null&&String(cid)===String(photo.id)){node=cards[k].querySelector('img');break;}}}
    if(photo&&photo.__xtjSource==='post'){
      var detail=document.getElementById('postDetailModal'),scope=detail&&detail.classList.contains('active')?detail:document.getElementById('feed');
      var candidates=scope?scope.querySelectorAll('img[data-post-id][data-post-media-index]'):[];
      for(var j=0;j<candidates.length;j++){var pid=candidates[j].getAttribute('data-post-id');if(pid!=null&&photo.__xtjPostId!=null&&String(pid)===String(photo.__xtjPostId)&&Number(candidates[j].getAttribute('data-post-media-index'))===photo.__xtjMediaIndex){node=candidates[j];break;}}
    }
    if(!node&&root&&root._openOriginImg&&photo&&photo.id!=null&&root._motionOriginId!=null&&String(photo.id)===String(root._motionOriginId))node=root._openOriginImg;
    if(!node||!node.isConnected)return null;
    var rect=node.getBoundingClientRect(),screen=overlay().getBoundingClientRect();
    if(!rect.width||!rect.height||rect.bottom<=screen.top||rect.top>=screen.bottom||rect.right<=screen.left||rect.left>=screen.right)return null;
    return {node:node,rect:rect};
  }
  // 2026-12-06 P0-6：共享元素几何。改用 Math.max + clip-path —— 让全屏图「铺满」缩略图方框、
  // 再把溢出部分裁掉，飞出去是方框→全屏的舒展；原来 Math.min 是「整张图缩进方框里」，
  // 横/竖图会像被压扁的纸条。任何测量拿不到（0/NaN）就退回原来的纯 transform 行为，绝不产出坏动画。
  function motionFrame(origin){
    var root=overlay(),img=previewImage(),wrap=wrapper(),screen=root.getBoundingClientRect();
    var width=img&&img.naturalWidth,height=img&&img.naturalHeight;
    if(!width&&origin){width=origin.node.naturalWidth;height=origin.node.naturalHeight;}
    var photo=activePhoto();width=width||(photo&&photo.width)||screen.width;height=height||(photo&&photo.height)||screen.height;
    var fit=Math.min(screen.width/width,screen.height/height),imageWidth=width*fit,imageHeight=height*fit;
    var rect=origin.rect;
    var tx=rect.left+rect.width/2-screen.left-screen.width/2,ty=rect.top+rect.height/2-screen.top-screen.height/2;
    var minScale=Math.min(rect.width/imageWidth,rect.height/imageHeight);
    var maxScale=Math.max(rect.width/imageWidth,rect.height/imageHeight);
    var boxW=wrap?wrap.clientWidth:0,boxH=wrap?wrap.clientHeight:0;
    var clip=null;
    if(boxW>0&&boxH>0&&isFinite(maxScale)&&maxScale>0){
      // clip-path 作用在变换前的局部坐标系：可见窗口 = 缩略图方框 / maxScale，居中裁切
      var visW=rect.width/maxScale,visH=rect.height/maxScale;
      var insetX=Math.max(0,(boxW-visW)/2),insetY=Math.max(0,(boxH-visH)/2);
      if(isFinite(insetX)&&isFinite(insetY)){
        clip='inset('+insetY+'px '+insetX+'px '+insetY+'px '+insetX+'px round '+(14/maxScale)+'px)';
      }
    }
    var scale=clip?maxScale:minScale;
    return {transform:'translate('+tx+'px,'+ty+'px) scale('+scale+')',clip:clip||'inset(0px)'};
  }
  function motionTransform(origin){return motionFrame(origin).transform;}
  // 飞行期间把原缩略图藏起来，否则背后会露出重影；任何收尾路径都要还原。
  var motionHiddenOrigin=null;
  function hideMotionOrigin(node){if(!node)return;if(motionHiddenOrigin&&motionHiddenOrigin!==node)motionHiddenOrigin.style.visibility='';motionHiddenOrigin=node;node.style.visibility='hidden';}
  function restoreMotionOrigin(){if(motionHiddenOrigin){motionHiddenOrigin.style.visibility='';motionHiddenOrigin=null;}}
  function animatePreviewOpen(){
    var root=overlay(),wrap=wrapper();if(!root||!wrap||!wrap.animate||reducedMotion())return;
    root._motionOriginId=activePhoto()&&activePhoto().id;
    var origin=originForCurrent(),frame=origin?motionFrame(origin):null;
    var token=motionEpoch;root.classList.add('pp-motion-active');
    if(origin&&origin.node)hideMotionOrigin(origin.node);
    var fromKey=frame?{transform:frame.transform,clipPath:frame.clip}:{transform:'none',clipPath:'inset(0px)'};
    motionAnimations=[wrap.animate([fromKey,{transform:'none',clipPath:'inset(0px)'}],{duration:240,easing:'cubic-bezier(.22,1,.36,1)'}),root.animate([{opacity:0},{opacity:1}],{duration:180,easing:'ease-out'})];
    Promise.all(motionAnimations.map(function(a){return a.finished;})).then(function(){if(token===motionEpoch){motionAnimations=[];root.classList.remove('pp-motion-active');restoreMotionOrigin();}}).catch(function(){if(token===motionEpoch)restoreMotionOrigin();});
  }
  function animatePreviewClose(){
    var root=overlay(),wrap=wrapper();if(!root||!root.classList.contains('active')||motionClosing)return;
    cancelPanMomentum();cancelPreviewMotion();cancelNavigation();motionClosing=true;closePhotoInfoInternal(true);
    try {
      // Stop navigation before measuring the current photograph's return target.
      var track=slideTrack();if(track&&track._ppAnimationCleanup)track._ppAnimationCleanup();
      syncTrackTransform(0,false);
      var origin=originForCurrent(),toFrame=origin?motionFrame(origin):null;
      var toKey=toFrame?{transform:toFrame.transform,clipPath:toFrame.clip}:{transform:'scale(.98)',clipPath:'inset(0px)'};
      var curImg=previewImage();
      var from=curImg?getComputedStyle(curImg).transform:'none';
      state.scale=1;state.tx=0;state.ty=0;state.rotation=0;applyImageTransform(false);
      var closeImg=previewImage();if(closeImg)syncPreviewImageFit(closeImg);
      if(reducedMotion()||!wrap||!wrap.animate){forceClosePhotoPreview();return;}
      root.classList.add('pp-transition-closing','pp-motion-active');var token=motionEpoch;
      motionAnimations=[wrap.animate([{transform:from,opacity:1,clipPath:'inset(0px)'},{transform:toKey.transform,opacity:.3,clipPath:toKey.clip}],{duration:240,easing:'cubic-bezier(.4,0,.2,1)',fill:'forwards'}),root.animate([{opacity:getComputedStyle(root).opacity},{opacity:0}],{duration:240,easing:'ease-in',fill:'forwards'})];
      // S1(2026-11-06): animation.finished 在动画被取消、页面隐藏或进 bfcache 时会 reject，
      // 原来的空 catch 会让 overlay 永久停在 pp-transition-closing 半关闭态（全屏遮罩锁死页面）。
      // 注册一次 520ms 强制收尾兜底；forceClosePhotoPreview 内部会清掉这个定时器。
      scheduleCloseFallback(520);
      Promise.all(motionAnimations.map(function(animation){return animation.finished;})).then(function(){if(token===motionEpoch)forceClosePhotoPreview();}).catch(function(){if(motionClosing&&token===motionEpoch)forceClosePhotoPreview();});
    } catch (_) {
      forceClosePhotoPreview();
    }
  }

  window.showPhotoInfo = function () {
    showPhotoInfoInternal();
  };

  window.closePhotoInfo = function () {
    closePhotoInfoInternal(false);
  };

  window.closePhotoPreview = function () {animatePreviewClose();};

  window.shareCurrentPhoto = function () {
    return withPreviewGuardDisabled(original.shareCurrentPhoto, this, arguments);
  };

  window.deletePhotoFromPreview = function () {
    if (window.XTJHaptics) window.XTJHaptics.play('selection');
    closePhotoInfoInternal(true);
    resetPreviewState({ resetRotation: true, animate: false, keepSuppressTap: true });
    var result = withPreviewGuardDisabled(original.deletePhotoFromPreview, this, arguments);
    return result;
  };

  window.deleteCurrentPhoto = function () {
    if (typeof original.deleteCurrentPhoto === 'function') {
      return original.deleteCurrentPhoto.apply(this, arguments);
    }
    return window.deletePhotoFromPreview.apply(this, arguments);
  };

  window.ppPrevPhoto = wrapNavigation('prev');
  window.ppNextPhoto = wrapNavigation('next');

  window.zoomIn = function () {
    if (window.XTJHaptics) window.XTJHaptics.play('selection');
    state.suppressTapUntil = Date.now() + 350;
    zoomAt(viewportWidth() / 2, viewportHeight() / 2, state.scale > 1.01 ? state.scale + 0.5 : 2, true);
  };

  window.zoomOut = function () {
    if (window.XTJHaptics) window.XTJHaptics.play('selection');
    state.suppressTapUntil = Date.now() + 350;
    if (state.scale <= 1.25) {
      resetPreviewState({ animate: true, resetRotation: false, keepSuppressTap: true });
      return;
    }
    zoomAt(viewportWidth() / 2, viewportHeight() / 2, state.scale - 0.5, true);
  };

  window.ppRotatePhoto = function () {
    // 2026-12-07 照片墙 P1-2：累加角度不取模，修复第 4 次旋转 270°→0° 反向倒转 270°。
    // CSS transform 可直接吃 >360deg 的累加值；syncPreviewImageFit 内部的 %180 判断不受影响。
    state.rotation = (state.rotation || 0) + 90;
    if (window.XTJHaptics) window.XTJHaptics.play('selection');
    // ★ 第二轮修复（预-4）：旋转后立即按新角度重算 fit，并按新尺寸夹紧缩放偏移，
    //   否则缓存签名不变或平移越界会导致图片溢出视口。
    var _rotImg = previewImage();
    if (_rotImg) syncPreviewImageFit(_rotImg);
    if (state.scale > 1.01) clampPan();
    applyImageTransform(true);
    if (window.showToast) window.showToast('已旋转');
  };

  function boot() {
    installFinalStyle();
    cleanupLegacyControls();
    ensurePreviewToolbar();
    installStoryAvatarPin();
    bindCloseButton();
    bindInfoButton();
    bindInfoModal();
    installUnifiedPointerHandlers();
    wrapOpenPreview();
    closeLegacyViewer();
  }

  window.forceClosePhotoPreview = forceClosePhotoPreview;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
