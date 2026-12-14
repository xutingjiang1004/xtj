(function(){
  'use strict';

  var FALLBACK_IMG = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"%3E%3Crect fill="%23f0f0f0" width="400" height="400"/%3E%3Cpath fill="%23c9d5cf" d="M86 285h228L248 198l-42 55-31-39-89 71Z"/%3E%3Ccircle cx="132" cy="128" r="28" fill="%23bccbc4"/%3E%3C/svg%3E';
  // P6: 加载超时后的内置占位图（"加载失败 / 点击重试"），点击卡片可重试原 URL（自动适配深浅色模式）
  var ERROR_IMG = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"%3E%3Crect fill="%23f0f0f0" width="400" height="400"/%3E%3Cg text-anchor="middle" font-family="sans-serif"%3E%3Ctext x="200" y="190" font-size="26" fill="%23c0392b"%3E%E5%8A%A0%E8%BD%BD%E5%A4%B1%E8%B4%A5%3C/text%3E%3Ctext x="200" y="230" font-size="16" fill="%2395a5a0"%3E%E7%82%B9%E5%87%BB%E9%87%8D%E8%AF%95%3C/text%3E%3C/g%3E%3C/svg%3E';
  var ERROR_IMG_DARK = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"%3E%3Crect fill="%231a2420" width="400" height="400"/%3E%3Cg text-anchor="middle" font-family="sans-serif"%3E%3Ctext x="200" y="190" font-size="26" fill="%23ef8a7d"%3E%E5%8A%A0%E8%BD%BD%E5%A4%B1%E8%B4%A5%3C/text%3E%3Ctext x="200" y="230" font-size="16" fill="%238aa399"%3E%E7%82%B9%E5%87%BB%E9%87%8D%E8%AF%95%3C/text%3E%3C/g%3E%3C/svg%3E';
  function getErrorImg(){
    try { return document.documentElement && document.documentElement.getAttribute('data-theme') === 'dark' ? ERROR_IMG_DARK : ERROR_IMG; } catch (_) { return ERROR_IMG; }
  }
  // 2026-11-27：照片墙改为「全部显示」。旧的 500 张 DOM 分批上限已放宽到
  // 实际不可达——用户明确要求不要「第 N 批 / 下一批」、拉到底自动全部加载。
  // 服务端分页（loadMorePhotos）+ 哨兵自动续拉 + 增量追加 负责加载更多；
  // 保留本常量与下方 max 分支的结构（兼容既有加载/取消逻辑与契约），但常量
  // 设为极大值后这些分支恒不触发，photoBatchStart 恒为 0，索引不会错位。
  var MAX_DOM_PHOTOS = 1000000000;
  // G-M2: “下一批”翻页单次时间预算。稀疏分组逐页试探时，旧循环固定 30 次、
  // 单页 10 秒超时，最坏 300 秒才停；改为 20 秒预算（加一页在途时间，
  // 最坏约 30 秒），到点即停并提示继续查找。
  var BATCH_LOAD_TIME_BUDGET_MS = 20000;
  var photoBatchStart = 0;
  var recentPhotos=new Map(),recentBytes=0,recentOwner=String(window.currentUser || "");
  function retireRecentPhoto(id){
    var entry=recentPhotos.get(id);if(!entry)return;
    recentPhotos.delete(id);recentBytes-=entry.bytes;clearTimeout(entry.timer);
    if(entry.image){entry.image.onload=entry.image.onerror=null;entry.image.removeAttribute('src');}
    if(entry.remote && typeof document!=='undefined' && document.querySelectorAll){
      var previewUrl=window.xtjMediaPreviewUrl?window.xtjMediaPreviewUrl(entry.remote):entry.remote;
      Array.from(document.querySelectorAll('img[data-recent-upload-id]')).forEach(function(img){
        if(img.getAttribute('data-recent-upload-id')!==id)return;
        img.removeAttribute('data-recent-upload-id');
        if(img.getAttribute('src')===entry.url)img.src=previewUrl||entry.remote;
      });
    }
    URL.revokeObjectURL(entry.url);
  }
  window.registerRecentlyUploadedPhoto=function(photo,file){
    if(!photo||!file||!photo.id||!file.size)return;
    var id=String(photo.id);retireRecentPhoto(id);
    while(recentPhotos.size>=8||recentBytes+file.size>100*1024*1024){var oldest=recentPhotos.keys().next().value;if(!oldest)break;retireRecentPhoto(oldest);}
    var entry={url:URL.createObjectURL(file),bytes:file.size,remote:photo.imageUrl};
    recentPhotos.set(id,entry);recentBytes+=file.size;
    entry.timer=setTimeout(function(){retireRecentPhoto(id);},180000);
    if(window.xtjSeedOriginalMedia)window.xtjSeedOriginalMedia(entry.remote,file).then(function(stored){
      if(!stored||recentPhotos.get(id)!==entry)return;
      var images=Array.from(document.querySelectorAll('img[data-recent-upload-id]')).filter(function(img){return img.getAttribute('data-recent-upload-id')===id;});
      images.forEach(function(img){img.src=entry.remote;img.removeAttribute('data-recent-upload-id');});
      Promise.all(images.map(function(img){return img.decode?img.decode().catch(function(){}):Promise.resolve();})).then(function(){if(recentPhotos.get(id)===entry)retireRecentPhoto(id);});
    }).catch(function(){});
  };
  if(typeof window.addEventListener==='function'){
    window.addEventListener('auth-ready',function(){var owner=String(window.currentUser || '');if(owner!==recentOwner){Array.from(recentPhotos.keys()).forEach(retireRecentPhoto);recentOwner=owner;}});
    window.addEventListener('pagehide',function(event){if(!event.persisted)Array.from(recentPhotos.keys()).forEach(retireRecentPhoto);});
  }


  function esc(value){
    if (window.escapeHtml) return window.escapeHtml(String(value == null ? '' : value));
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isRenderablePhoto(photo){
    if (!photo) return false;
    if (photo.mediaKind === 'video' || /^video\//i.test(photo.mimeType || '')) return false;
    return !!(photo.thumbUrl || photo.thumb || photo.imageUrl);
  }

  function getRenderablePhotoWallPhotos(list){
    return (Array.isArray(list) ? list : []).filter(isRenderablePhoto);
  }

  function formatPhotoTime(ts){
    var diff = Date.now() - (ts || Date.now());
    if (diff < 60000) return '刚刚';
    if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
    if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
    var d = new Date(ts || Date.now());
    if (isNaN(d.getTime())) d = new Date();
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function sortPhotoWallData(list, key){
    var photos = getRenderablePhotoWallPhotos(list).slice();
    if(window.__xtjComparePhotoWallOrder)return photos.sort(function(a,b){return window.__xtjComparePhotoWallOrder(a,b,key);});
    switch (key) {
      case 'date_asc':
        photos.sort(function(a, b){ return (a.timestamp || 0) - (b.timestamp || 0); });
        break;
      case 'name':
        // G-L6: 兜底排序也用中文拼音序，与 data.js comparePhotoOrder 一致。
        photos.sort(function(a, b){ return String(a.username || a.id || '').localeCompare(String(b.username || b.id || ''), 'zh-CN'); });
        break;
      case 'size':
        photos.sort(function(a, b){ return (b.fileSize || 0) - (a.fileSize || 0); });
        break;
      case 'views':
        photos.sort(function(a, b){ return (b.views || 0) - (a.views || 0); });
        break;
      default:
        photos.sort(function(a, b){ return (b.timestamp || 0) - (a.timestamp || 0); });
    }
    return photos;
  }

  function icon(type, extra){
    var cls = 'ui-icon' + (extra ? ' ' + extra : '');
    if (type === 'empty') {
      return '<span class="' + cls + '" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h4l2-2h4l2 2h4a2 2 0 0 1 2 2v8a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V9a2 2 0 0 1 2-2Z"></path><circle cx="12" cy="13" r="4"></circle></svg></span>';
    }
    if (type === 'upload') {
      return '<span class="' + cls + '" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18a4 4 0 0 1-.6-7.95A5.5 5.5 0 0 1 17 8.5a3.5 3.5 0 1 1 .5 6.96H15"></path><path d="M12 11v9"></path><path d="m8.5 14.5 3.5-3.5 3.5 3.5"></path></svg></span>';
    }
    return '';
  }

  function emptyHtml(){
    return '<div class="photo-wall-empty"><div class="photo-wall-empty-icon">' + icon('empty', 'photo-wall-empty-svg') + '</div><div>还没有照片</div><div class="photo-wall-empty-cta" role="button" tabindex="0" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();this.click();}" data-xtj-trigger-upload>' + icon('upload') + '<span>成为第一个分享照片的人</span></div></div>';
  }

  function applyPhotoWallAspect(img){
    var card = img && img.closest ? img.closest('.photo-wall-item') : null;
    if (!card || !img || !img.naturalWidth || !img.naturalHeight) return;
    var ratio = img.naturalWidth / img.naturalHeight;
    ratio = Math.max(3 / 4, Math.min(4 / 3, ratio));
    card.style.setProperty('--pw-aspect', String(Math.round(1000 * ratio)) + ' / 1000');
  }

  function safeUrl(value){
    return String(value || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\\/g, '&#92;').replace(/\n/g, '&#10;').replace(/\r/g, '&#13;');
  }

  function findPhotoById(id, list){
    var key = String(id == null ? '' : id);
    var photos = Array.isArray(list) ? list : [];
    for (var i = 0; i < photos.length; i++) {
      var photo = photos[i];
      if (photo && String(photo.id == null ? '' : photo.id) === key) return photo;
    }
    return null;
  }

  function getCurrentRenderablePhotoWallPhotos(triggerEl){
    if (Array.isArray(window.pwCurrentSortedPhotos) && window.pwCurrentSortedPhotos.length) {
      return getRenderablePhotoWallPhotos(window.pwCurrentSortedPhotos).slice();
    }

    var source = getRenderablePhotoWallPhotos(window.photoWallData || []);
    var grid = document.getElementById('photoGrid');
    if (grid) {
      var cards = grid.querySelectorAll('.photo-wall-item[data-photo-id]');
      if (cards && cards.length) {
        var ordered = [];
        for (var i = 0; i < cards.length; i++) {
          var match = findPhotoById(cards[i].getAttribute('data-photo-id'), source);
          if (match) ordered.push(match);
        }
        if (ordered.length) return ordered;
      }
    }

    if (triggerEl && triggerEl.closest) {
      var card = triggerEl.closest('.photo-wall-item[data-photo-id]');
      var fallback = card ? findPhotoById(card.getAttribute('data-photo-id'), source) : null;
      if (fallback) return [fallback];
    }

    return source.slice();
  }

  function openPhotoWallPreviewAt(index, triggerEl){
    if (!window.currentUser) { if (window.showToast) window.showToast('请登录后查看照片墙'); return; }
    var list = getCurrentRenderablePhotoWallPhotos(triggerEl);
    var nextIndex = Number(index || 0);
    if (triggerEl) {
      var card = triggerEl.closest ? triggerEl.closest('.photo-wall-item[data-photo-id]') : null;
      var clickedId = card ? card.getAttribute('data-photo-id') : null;
      if (clickedId && list && list.length) {
        var foundIndex = -1;
        for (var fi = 0; fi < list.length; fi++) {
          if (String(list[fi].id) === String(clickedId) || String(list[fi].cloudId) === String(clickedId)) {
            foundIndex = fi;
            break;
          }
        }
        if (foundIndex >= 0) nextIndex = foundIndex;
      }
    }
    if ((!list || !list.length) && triggerEl && triggerEl.closest) {
      var card = triggerEl.closest('.photo-wall-item[data-photo-id]');
      var fallback = card ? findPhotoById(card.getAttribute('data-photo-id'), window.photoWallData || []) : null;
      if (fallback) {
        list = [fallback];
        nextIndex = 0;
      }
    }
    if (!list || !list.length) {
      if (typeof window.showToast === 'function') window.showToast('照片数据加载中，请稍后重试');
      return;
    }
    if (typeof window.openPhotoPreview !== 'function') return;
    if (nextIndex < 0) nextIndex = 0;
    if (nextIndex >= list.length) nextIndex = list.length - 1;
    window.openPhotoPreview(nextIndex, { photos: list.map(function(photo){var recent=recentPhotos.get(String(photo.id));return recent?Object.assign({},photo,{thumbUrl:recent.url}):photo;}) });
  }

  function photoCardHtml(photos, startIndex){
    var html = '';
    var base = startIndex || 0;
    for (var i = 0; i < photos.length; i++) {
      var p = photos[i];
      if (!isRenderablePhoto(p)) continue;
      var realUrl = p.thumbUrl || p.thumb || (window.xtjMediaPreviewUrl ? window.xtjMediaPreviewUrl(p.imageUrl) : p.imageUrl) || '';
      var username = p.username || '未知用户';
      var time = formatPhotoTime(p.timestamp);
      var index = base + i;
      var delay = Math.min(index * 30, 300);
      // 2026-11-27：恢复上个月「统一方形填充」预览，不再内联 --pw-aspect。
      // 旧版用照片真实宽高比（clamp 3/4~4/3）决定每张卡首帧高度，导致
      // 高低不齐、大小不一；现在卡片高度恒由 CSS aspect-ratio:1/1 决定，
      // 图片 object-fit:cover 铺满裁剪，整墙回到整齐方格。
      // G-L5: 键盘 Enter/空格直接点卡片本身（打开预览），不再经过 img。
      // 图片加载失败时 img.onclick 已被改成重试加载并 stopPropagation，
      // 旧写法 (img||card).click() 会让键盘 Enter 变成重试，与鼠标点
      // 卡片其他区域（打开预览）不一致；图片重试仍可鼠标点图本身触发。
      html += '<div class="photo-wall-item pw-stagger-enter" role="button" tabindex="0" aria-label="' + esc(username + '的照片，' + time + (p.caption ? '，' + p.caption : '')) + '" data-photo-id="' + esc(String(p.id)) + '" style="animation-delay:' + delay + 'ms" onclick="openPhotoWallPreviewAt(' + index + ', this)" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();this.click();}">';
      var recent=recentPhotos.get(String(p.id));
      html += recent ? '<img src="' + safeUrl(recent.url) + '" alt="photo" class="pw-blur-done" data-recent-upload-id="' + esc(String(p.id)) + '" loading="eager" decoding="async">' : '<img src="' + esc(FALLBACK_IMG) + '" alt="photo" class="pw-blur-in" data-src="' + safeUrl(realUrl) + '" loading="lazy" decoding="async">';
      html += '<span class="pw-skeleton" aria-hidden="true"></span>';
      html += '<div class="pw-item-info"><div class="pw-item-name">' + esc(username) + '</div><div class="pw-item-meta"><span>' + esc(time) + '</span><span>浏览 <b class="pw-view-count">' + esc(p.views || 0) + '</b></span></div></div></div>';
    }
    return html;
  }

  // G-L2: 相册日期 key 统一用 UTC。服务端 created_at 是 UTC；旧实现用本地
  // getFullYear/getMonth/getDate，跨时区/夏令时同一张照片会进不同日期组。
  // albumTitle 与 doLoadMore 的日期 key 必须用同一口径，否则标题与分组
  // 对不上、翻页时新页照片匹配不到当前分组。
  function photoDateKey(d){
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  }

  // "10 月 31 日 · 周五" (the year is added only for earlier years); the ISO date stays the group key.
  function albumTitle(d){
    var week = ['周日','周一','周二','周三','周四','周五','周六'][d.getUTCDay()];
    var year = d.getUTCFullYear() === new Date().getUTCFullYear() ? '' : d.getUTCFullYear() + ' 年 ';
    return year + (d.getUTCMonth() + 1) + ' 月 ' + d.getUTCDate() + ' 日 · ' + week;
  }

  function groupByDate(photos){
    var groups = [];
    var map = {};
    photos.forEach(function(photo){
      if (!photo) return;
      var d = new Date(photo.timestamp || Date.now());
      if (isNaN(d.getTime())) d = new Date();
      var key = photoDateKey(d);
      if (!map[key]) {
        map[key] = { key:key, title:albumTitle(d), photos:[] };
        groups.push(map[key]);
      }
      map[key].photos.push(photo);
    });
    return groups;
  }

  function albumHtml(groups){
    if (!groups.length) return emptyHtml();
    return groups.map(function(group){
      var first = group.photos[0];
      var cover = first && (first.thumbUrl || first.thumb || (window.xtjMediaPreviewUrl ? window.xtjMediaPreviewUrl(first.imageUrl) : first.imageUrl)) || FALLBACK_IMG;
      return '<button type="button" class="pw-album-card" aria-label="' + esc(group.title) + '，' + group.photos.length + ' 张照片" onclick="openPhotoAlbumGroup(\'' + esc(group.key) + '\')" onkeydown="if((event.key===\'Enter\'||event.key===\' \')&&this.querySelector(\'img.pw-load-error\')){event.preventDefault();this.querySelector(\'img\').click();}"><span class="pw-album-cover-frame"><img class="pw-album-cover pw-blur-in" loading="lazy" decoding="async" src="' + esc(FALLBACK_IMG) + '" data-src="' + safeUrl(cover) + '" alt=""></span><div class="pw-album-title">' + esc(group.title) + '</div><div class="pw-album-count">' + group.photos.length + ' 张照片</div></button>';
    }).join('');
  }

  function revealCards(container){
    requestAnimationFrame(function(){
      var cards = container.querySelectorAll('.photo-wall-item.pw-stagger-enter');
      for (var i = 0; i < cards.length; i++) {
        if (i >= 12) cards[i].style.animationDelay = '0ms';
      }
      requestAnimationFrame(function(){
        for (var j = 0; j < cards.length; j++) {
          cards[j].classList.add('pw-stagger-done');
          cards[j].classList.remove('pw-stagger-enter');
        }
      });
    });
  }

  var imgObserver = null;
  var pendingImgs = [];
  var activeLoads = 0;
  var MAX_LOADS = 4;
  var slowImages = new Set();
  // ★ 每次 render 的 generation ID，用于防止旧加载任务修改新页面；
  //   _pwImageGeneration 在 observeImages 重置并发池时独立递增，防止视图切换后旧图回调扣减新视图 activeLoads。
  var _pwRenderGeneration = 0;
  var _pwImageGeneration = 0;

  function finishImg(img){
    if (!img) return;
    function reveal(){
      img._pwQueued = false;
      img.classList.remove('pw-blur-in');
      img.classList.add('pw-blur-done');
      img.classList.remove('pw-load-timeout');
      var _sk = img.nextElementSibling;
      if (_sk && _sk.classList && _sk.classList.contains('pw-skeleton')) _sk.style.display = 'none';
      if (imgObserver) imgObserver.unobserve(img);
    }
    if (typeof img.decode === 'function' && img.complete && img.naturalWidth > 0 && !img._pwDecoded) {
      img._pwDecoded = true;
      img.decode().then(reveal, reveal);
      return;
    }
    reveal();
  }

  // P6: 点击加载失败的占位图，重新加载原 URL
  function retryImageLoad(img){
    if (!img || !img.isConnected) return;
    var url = img.getAttribute('data-src');
    if (!url) return;
    slowImages.delete(img);
    img.onload = img.onerror = null;
    img.removeAttribute('src');
    img._pwLoadFailed = false;
    img._pwQueued = false;
    img.classList.remove('pw-load-error', 'pw-load-timeout', 'pw-blur-done');
    img.classList.add('pw-blur-in');
    // ★ 第二轮修复（影-2）：重试时把 finishImg 藏掉的骨架还给 CSS 控制，
    //   重载期间重新显示占位。
    var _skRetry = img.nextElementSibling;
    if (_skRetry && _skRetry.classList && _skRetry.classList.contains('pw-skeleton')) _skRetry.style.display = '';
    img.style.cursor = '';
    img.onclick = null;
    try {
      var retryUrl = new URL(url, window.location && window.location.origin ? window.location.origin : 'https://localhost');
      retryUrl.searchParams.set('xtj_retry', String(Date.now()));
      img.setAttribute('data-src', retryUrl.origin === (window.location && window.location.origin) ? (retryUrl.pathname + retryUrl.search) : retryUrl.href);
    } catch (_) {}
    queueImage(img);
    pumpImages();
  }

  function pumpImages(){
    // Inactive Dock panels retain their layout with opacity:0, so their
    // images can still intersect the viewport. Do not start hidden work.
    var panel = document.getElementById('panelAi');
    if (panel && !panel.classList.contains('active')) return;
    // G-M1: 慢图不再计入阻塞条件。超时的图 30 秒后已 settle、释放了
    // activeLoads 槽位，只是在后台继续下载等最终 load/error；旧条件
    // slowImages.size >= MAX_LOADS 会在槽位全空时仍堵死整条队列，
    // 后面已进视口的图片只能停在骨架上。并发仍由 activeLoads <= 4 限流。
    // slowImages 只保留追踪用途：超时后迟到加载/失败时移出、重渲染时清理。
    if (activeLoads >= MAX_LOADS || !pendingImgs.length) return;
    var item = pendingImgs.shift();
    if (!item || !item.target) return pumpImages();
    var img = item.target;
    // ★ 检查 img 是否还在 DOM 中，且属于当前图片代次
    if (!img.isConnected || img._pwGeneration !== _pwImageGeneration) {
      // 释放计数
      if (img._pwActiveLoad && img._pwActiveLoad === _pwImageGeneration) {
        activeLoads = Math.max(0, activeLoads - 1);
        img._pwActiveLoad = 0;
      }
      img._pwQueued = false;
      return pumpImages();
    }
    var url = img.getAttribute('data-src');
    if (!url) {
      finishImg(img);
      return pumpImages();
    }
    activeLoads += 1;
    img._pwActiveLoad = _pwImageGeneration;
    var loadGeneration = _pwImageGeneration, loadToken = {};
    img._pwLoadToken = loadToken;
    var settled = false, requestStarted = false;
    var fallbackTimer = null;
    function settleImage(failed, timedOut){
      if (settled) return;
      settled = true;
      clearTimeout(fallbackTimer);
      if (loadGeneration !== _pwImageGeneration || img._pwLoadToken !== loadToken) { pumpImages(); return; }
      if (img._pwActiveLoad === _pwImageGeneration) {
        activeLoads = Math.max(0, activeLoads - 1);
        img._pwActiveLoad = 0;
      }
      img.onload = null;
      img.onerror = null;
      var current = img.isConnected && img._pwGeneration === _pwImageGeneration;
      if (current) {
        finishImg(img);
        if (failed) {
          // Preserve the original for both HTTP failures and timeouts. The
          // placeholder must not count as success or consume a loading slot.
          img._pwLoadFailed = true;
          img.classList.add('pw-load-error');
          if (timedOut) img.classList.add('pw-load-timeout');
          if (timedOut) {
            slowImages.add(img);
            // A slow original can still finish. Do not replace its src and
            // cancel the download just because the retry hint became visible.
            img.onload = function(){
              if (loadGeneration !== _pwImageGeneration || img._pwLoadToken !== loadToken) return;
              slowImages.delete(img);
              if (!img.isConnected || img.getAttribute('src') !== url || !img.naturalWidth) { pumpImages(); return; }
              img.onload = img.onerror = null; img._pwLoadFailed = false;
              img.classList.remove('pw-load-error', 'pw-load-timeout');
              img.removeAttribute('data-src'); img.onclick = null; img.style.cursor = ''; finishImg(img); pumpImages();
            };
            img.onerror = function(){
              if (loadGeneration !== _pwImageGeneration || img._pwLoadToken !== loadToken) return;
              slowImages.delete(img); img.onload = img.onerror = null;
              if (img.isConnected) img.src = getErrorImg();
              pumpImages();
            };
          } else img.src = getErrorImg();
          img.style.cursor = 'pointer';
          img.onclick = function(ev){
            if (ev && ev.stopPropagation) ev.stopPropagation();
            retryImageLoad(img);
          };
        } else {
          img.removeAttribute('data-src');
          img.onclick = null;
          img.style.cursor = '';
        }
      }
      pumpImages();
    }
    var autoRetried = false;
    img.onload = function(){
      // 占位图自身加载完成不进入正常结算流程
      if (!requestStarted || img._pwLoadFailed) return;
      settleImage(false);
    };
    img.onerror = function(){
      if (!requestStarted || img._pwLoadFailed) return;
      if (!autoRetried && img.isConnected && loadGeneration === _pwImageGeneration && img._pwLoadToken === loadToken) {
        autoRetried = true;
        var kickRetry = function(){
          if (settled || !img.isConnected || loadGeneration !== _pwImageGeneration || img._pwLoadToken !== loadToken) return;
          var retrySrc = url;
          try {
            var u = new URL(url, window.location && window.location.origin ? window.location.origin : 'https://localhost');
            u.searchParams.set('xtj_retry', String(Date.now()));
            retrySrc = u.origin === (window.location && window.location.origin) ? (u.pathname + u.search) : u.href;
          } catch (_) {}
          img.src = retrySrc;
        };
        setTimeout(function(){
          if (settled || !img.isConnected || loadGeneration !== _pwImageGeneration || img._pwLoadToken !== loadToken) return;
          if (window.xtjEnsureMediaSession) {
            Promise.resolve(window.xtjEnsureMediaSession(url, { force: true })).then(kickRetry, kickRetry);
          } else {
            kickRetry();
          }
        }, 450);
        return;
      }
      settleImage(true);
    };
    function requestOriginal(){
      if (!img.isConnected || loadGeneration !== _pwImageGeneration || img._pwLoadToken !== loadToken) { settleImage(true); return; }
      requestStarted = true;
      fallbackTimer = setTimeout(function(){ settleImage(true, true); }, 30000);
      // 队列已由 IntersectionObserver 控流；离屏卡片若保持 loading="lazy"，
      // 浏览器不会发出请求，会占满 4 个槽位死等 30 秒超时。
      try { img.loading = 'eager'; } catch (_) {}
      img.src = url;
      if (img.complete) settleImage(img.naturalWidth === 0);
    }
    if (window.xtjEnsureMediaSession) {
      Promise.resolve(window.xtjEnsureMediaSession(url)).then(function(ready){ if (ready) requestOriginal(); else settleImage(true); }).catch(function(){ settleImage(true); });
    } else {
      requestOriginal();
    }
    pumpImages();
  }

  function queueImage(img){
    if (!img || img._pwQueued || !img.getAttribute('data-src')) return;
    img._pwQueued = true;
    img._pwGeneration = _pwImageGeneration;
    pendingImgs.push({ target:img });
  }

  function loadVisiblePhotoWallImages(container, limit){
    container = container || document.getElementById('photoGrid');
    if (!container) return;
    var images = container.querySelectorAll('.photo-wall-item img[data-src]');
    // ★ 修复：原实现先 `Math.min(images.length, limit)` 截断数组、再逐个判视口，
    //   等于永远只检查列表前 6 张。当首屏可视图片不足 6 张时，
    //   第 7 张之后的图片即使滚到视口内也**永远不会被预热**（懒加载退化）。
    //   改为：遍历全部候选，仅在"命中视口"时才消耗预算。
    var budget = Number(limit) || 6;
    var viewportLimit = Math.max(window.innerHeight * 1.5, 900);
    var queued = 0;
    for (var i = 0; i < images.length && queued < budget; i++) {
      var img = images[i];
      if (img._pwQueued || !img.getAttribute('data-src')) continue;
      var rect = img.getBoundingClientRect();
      if (rect.top > viewportLimit || rect.bottom < -120) continue;
      queueImage(img);
      queued++;
    }
    pumpImages();
  }

  function observeImages(container){
    // ★ 清理旧加载任务并递增图片代次，防止旧视图在途回调扣减新视图并发数
    _pwImageGeneration++;
    pendingImgs = [];
    slowImages.forEach(function(img){
      img.onload = img.onerror = null;
      if (!img.isConnected) img.removeAttribute('src');
    });
    slowImages.clear();
    // 清空旧 generation 的 activeLoads 计数
    activeLoads = 0;
    // 清空旧图片的加载状态
    try {
      var allImgs = container.querySelectorAll('img');
      for (var i = 0; i < allImgs.length; i++) {
        var img = allImgs[i];
        img._pwQueued = false;
        img._pwActiveLoad = 0;
        img._pwObserved = false;
        img._pwGeneration = _pwImageGeneration;
        if (img.onload) img.onload = null;
        if (img.onerror) img.onerror = null;
      }
    } catch(e) {}
    if (imgObserver) imgObserver.disconnect();
    if (window.IntersectionObserver) {
      imgObserver = new IntersectionObserver(function(entries){
        entries.forEach(function(entry){
          if (entry.isIntersecting) queueImage(entry.target);
        });
        pumpImages();
      }, { rootMargin:'160px 0px', threshold:0.05 });
      container.querySelectorAll('.pw-blur-in').forEach(function(img){
        img._pwObserved = true;
        imgObserver.observe(img);
      });
    } else {
      container.querySelectorAll('.pw-blur-in').forEach(function(img){
        img._pwObserved = true;
        queueImage(img);
      });
      pumpImages();
    }
  }

  var loadMoreObserver = null;
  var loadingMore = false;
  var loadMoreGeneration = 0;
  var loadMoreScope = '';
  // ★ 修复：防级联防抖——渲染重建哨兵后若仍在视口（例如分组视图下新页照片
  // 都不属于当前分组，网格高度不变），300ms 内不自动加载，改为点击触发，
  // 避免"IO 立即回调 → 再翻页 → 再重建 → 再回调"的无限翻页循环。
  var _lastMoreLoadAt = 0;

  function currentPhotoWallList(sortedPhotos){
    var sorted = sortedPhotos || sortPhotoWallData(window.photoWallData || [], window.pwSortKey || 'date_desc');
    if (!window.pwAlbumView) return sorted;
    if (!window.pwAlbumGroupKey) return [];
    var group = groupByDate(sorted).find(function(item){ return item.key === window.pwAlbumGroupKey; });
    return group ? group.photos : [];
  }

  function photoBatchNavHtml(list){
    // 2026-11-27：彻底移除「第 N 批 / 上一批 / 下一批」UI。照片墙现在一次性
    // 渲染全部已加载照片，滚动到底由加载哨兵自动续拉（服务端分页），不再
    // 把 500 张的 DOM 保护预算暴露成分批交互。保留函数签名与空返回，兼容调用点。
    return '';
  }

  function currentPhotoWallViewKey(){
    return [window.pwAlbumView ? 'album' : 'flat', window.pwAlbumGroupKey || '', window.pwSortKey || 'date_desc'].join('|');
  }

  function showPreviousPhotoBatch(){
    if (photoBatchStart <= 0) return;
    photoBatchStart = Math.max(0, photoBatchStart - MAX_DOM_PHOTOS);
    renderSorted(sortPhotoWallData(window.photoWallData || [], window.pwSortKey || 'date_desc'), true);
  }

  // G-M2: 取消本次“下一批”翻页加载。只让循环在当前在途页跑完后退出
  // （不中断在途请求），并把哨兵文案改回可点击重试；loadingMore 立即
  // 释放，避免取消后卡死。切视图/登出等仍走原有的 current() 失效路径。
  function cancelBatchLoad(){
    loadMoreGeneration++;
    loadingMore = false;
    resetSentinelText(document.getElementById('photoGrid'), '已取消加载，点击继续查找', true);
  }

  async function showNextPhotoBatch(){
    if (loadingMore) return;
    var generation = ++loadMoreGeneration;
    var owner = window.currentUser, epoch = window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0;
    var start = photoBatchStart;
    var viewKey = currentPhotoWallViewKey();
    function current(){return generation === loadMoreGeneration && photoBatchStart === start && viewKey === currentPhotoWallViewKey() && owner === window.currentUser && epoch === (window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0);}
    var sorted = sortPhotoWallData(window.photoWallData || [], window.pwSortKey || 'date_desc');
    var viewPhotos = currentPhotoWallList(sorted);
    if (viewPhotos.length > start + MAX_DOM_PHOTOS) {
      photoBatchStart = start + MAX_DOM_PHOTOS;
      renderSorted(sorted, true);
      return;
    }
    if (typeof window.hasMorePhotos !== 'function' || !window.hasMorePhotos() || typeof window.loadMorePhotos !== 'function') return;
    loadingMore = true;
    var batchStartAt = Date.now();
    resetSentinelText(document.getElementById('photoGrid'), '正在加载下一批…（点击取消）', false);
    // G-M2: 加载中哨兵可点取消（resetSentinelText 刚把 onclick 置空，这里补上）。
    var batchGrid = document.getElementById('photoGrid');
    var batchSent = batchGrid && batchGrid.querySelector('.pw-load-more-sentinel');
    if (batchSent) {
      batchSent.onclick = cancelBatchLoad;
      batchSent.setAttribute('role', 'button');
      batchSent.setAttribute('tabindex', '0');
    }
    try {
      // An album detail may need several server pages before its date appears.
      // Bound each click so sparse groups cannot keep the UI busy indefinitely.
      // G-M2: 30 次上限之外再加时间预算，到点即停（见 BATCH_LOAD_TIME_BUDGET_MS）。
      for (var attempt = 0; attempt < 30 && Date.now() - batchStartAt < BATCH_LOAD_TIME_BUDGET_MS; attempt++) {
        await window.loadMorePhotos();
        if (!current()) return;
        sorted = sortPhotoWallData(window.photoWallData || [], window.pwSortKey || 'date_desc');
        viewPhotos = currentPhotoWallList(sorted);
        if (viewPhotos.length > start + MAX_DOM_PHOTOS || !window.hasMorePhotos()) break;
      }
      if (!current()) return;
      // Only advance when there is at least one photo in the requested batch.
      // A final server page may contain only filtered videos/deleted rows, so
      // `viewPhotos.length > start` alone can land on a blank batch.
      if (viewPhotos.length > start + MAX_DOM_PHOTOS) {
        photoBatchStart = start + MAX_DOM_PHOTOS;
        renderSorted(sorted, true);
      } else {
        var stillHasMore = typeof window.hasMorePhotos === 'function' && window.hasMorePhotos();
        renderSorted(sorted, true);
        resetSentinelText(document.getElementById('photoGrid'), stillHasMore ? '当前相册暂无更多照片，点击继续查找' : '没有更多照片', stillHasMore);
      }
    } catch (err) {
      if (!current()) return;
      resetSentinelText(document.getElementById('photoGrid'), err && err.retryable === false ? err.message : '加载失败，点击重试', !(err && err.retryable === false));
    } finally {
      if (generation === loadMoreGeneration) loadingMore = false;
    }
  }

  function installLoadMoreSentinel(grid){
    if (loadMoreObserver) loadMoreObserver.disconnect();
    var oldSentinel = grid.querySelector('.pw-load-more-sentinel');
    if (oldSentinel) oldSentinel.remove();
    if (!window.hasMorePhotos || !window.loadMorePhotos || !window.hasMorePhotos()) return;
    var sentinel = document.createElement('div');
    sentinel.className = 'pw-load-more-sentinel';
    sentinel.innerHTML = '<div class="pw-load-more-indicator">加载更多...</div>';
    grid.appendChild(sentinel);

    function setSentinelText(text, retryable){
      var ind = sentinel.querySelector('.pw-load-more-indicator');
      if (ind) ind.textContent = text;
      sentinel.classList.toggle('pw-load-more-error', !!retryable);
      sentinel.onclick = retryable ? doLoadMore : null;
      if (retryable) {
        sentinel.setAttribute('role', 'button');
        sentinel.setAttribute('tabindex', '0');
      } else {
        sentinel.removeAttribute('role');
        sentinel.removeAttribute('tabindex');
      }
    }

    // Keep the focusable sentinel usable without a pointer and in browsers
    // where IntersectionObserver is unavailable.
    sentinel.onkeydown = function(event){
      if (!event || (event.key !== 'Enter' && event.key !== ' ')) return;
      if (typeof sentinel.onclick !== 'function') return;
      if (event.preventDefault) event.preventDefault();
      sentinel.onclick(event);
    };

    function doLoadMore(){
      if (loadingMore || sentinel.isConnected === false) return;
      var generation = ++loadMoreGeneration, viewKey = currentPhotoWallViewKey(), batchStart = photoBatchStart;
      var owner = window.currentUser, epoch = window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0;
      function current(){return sentinel.isConnected !== false && generation === loadMoreGeneration && photoBatchStart === batchStart && viewKey === currentPhotoWallViewKey() && owner === window.currentUser && epoch === (window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0);}
      var sortedBefore = sortPhotoWallData(window.photoWallData || [], window.pwSortKey || 'date_desc');
      var visibleBefore = currentPhotoWallList(sortedBefore);
      if (visibleBefore.length > photoBatchStart + MAX_DOM_PHOTOS) {
        photoBatchStart += MAX_DOM_PHOTOS;
        renderSorted(sortedBefore, true);
        return;
      }
      loadingMore = true;
      setSentinelText('加载中...', false);
      Promise.resolve(window.loadMorePhotos()).then(function(more){
        if (!current()) return;
        if (more && more.length) {
          // ★ 修复：判断"新加载的照片里是否包含当前分组日期的照片"。
          // 之前用 groupByDate(more) 判断——groupByDate 把新页照片按各自日期分组，
          // 其组 key 几乎不可能等于当前 pwAlbumGroupKey（除非新页恰好全是同一天），
          // 导致永远命中"当前分组暂无更多照片"，分组页加载更多永久中断。
          // 正确做法：逐张检查 more 的日期 key 是否等于当前分组 key。
          if (window.pwAlbumGroupKey) {
            var hasGroupPhoto = false;
            for (var mi = 0; mi < more.length; mi++) {
              var mp = more[mi];
              if (!mp) continue;
              var md = new Date(mp.timestamp || Date.now());
              if (isNaN(md.getTime())) md = new Date();
              var mKey = photoDateKey(md);
              if (mKey === window.pwAlbumGroupKey) { hasGroupPhoto = true; break; }
            }
            if (!hasGroupPhoto) {
              // 新页没有当前分组的照片：不销毁哨兵，提示后等待用户继续滚动/点击，
              // 若服务端还有更多（hasMorePhotos 仍为 true），后续加载仍可能带出本组照片。
              var hasNextGroupPage = !!(window.hasMorePhotos && window.hasMorePhotos());
              setSentinelText(hasNextGroupPage ? '当前页没有本组照片，点击继续加载' : '当前分组暂无更多照片', hasNextGroupPage);
              if (loadMoreObserver) loadMoreObserver.disconnect();
              return;
            }
          }
          // P6: 增量追加新卡片（不动旧节点/不重放 stagger/不重建观察器）
          appendPhotoWallMore();
        } else {
          var hasNextPage = !!(window.hasMorePhotos && window.hasMorePhotos());
          setSentinelText(hasNextPage ? '当前页没有可显示照片，点击继续加载' : '暂无更多', hasNextPage);
          if (loadMoreObserver) loadMoreObserver.disconnect();
          if (!hasNextPage && !(window.photoWallData || []).length) renderSorted([], true);
        }
      }).catch(function(err){
        if (!current()) return;
        var isAbort = !!(err && (err.name === 'AbortError' || /abort/i.test(String(err && err.code || '')) || /abort/i.test(String(err && err.message || ''))));
        if (isAbort) {
          // 被刷新/视图切换/新请求取代：静默恢复，不误报"加载失败"
          var canContinue = !!(window.hasMorePhotos && window.hasMorePhotos());
          setSentinelText(canContinue ? '点击继续加载' : '暂无更多', canContinue);
        } else {
          // ★ 修复：真实失败给出可点击重试入口（此前只有一行"加载失败"文案，
          // 且哨兵若仍在视口 IO 不会再次触发，用户无法恢复加载）
          setSentinelText(err && err.retryable === false ? err.message : '加载失败，点击重试', !(err && err.retryable === false));
          if (err && err.retryable === false && loadMoreObserver) loadMoreObserver.disconnect();
        }
      }).finally(function(){
        _lastMoreLoadAt = Date.now();
        if (generation === loadMoreGeneration) loadingMore = false;
      });
    }

    sentinel.onclick = doLoadMore;
    sentinel.setAttribute('role', 'button');
    sentinel.setAttribute('tabindex', '0');
    if (window.IntersectionObserver) loadMoreObserver = new IntersectionObserver(function(entries){
      for (var i = 0; i < entries.length; i++) {
        if (!entries[i].isIntersecting || loadingMore) continue;
        // ★ 已达 DOM 上限且服务端仍有更多时：只保留「点击继续加载」入口，
        //   不让 IO 自动触发 —— 否则会形成 触发→封顶 return→再触发 的空转循环。
        if (domPhotoLimitReached() && window.hasMorePhotos()) {
          var currentList = currentPhotoWallList(sortPhotoWallData(window.photoWallData || [], window.pwSortKey || 'date_desc'));
          setSentinelText(currentList.length > photoBatchStart + MAX_DOM_PHOTOS ? '已加载下一批，点击查看' : '已达当前渲染上限，点击继续加载', true);
          continue;
        }
        if (!window.hasMorePhotos()) {
          setSentinelText('暂无更多', false);
          continue;
        }
        var now = Date.now();
        // ★ 审计修复：300ms 防抖窗口内的触发改为"点击加载更多"（retryable=true）。
        //   旧代码传 false 使 setSentinelText 把 onclick 置 null —— 文案提示可点，
        //   实际点击无响应；哨兵持续在视口内时翻页停滞。
        if (now - _lastMoreLoadAt < 300) { setSentinelText('点击加载更多', true); continue; }
        _lastMoreLoadAt = now;
        doLoadMore();
      }
    }, { rootMargin:'400px 0px' });
    if (loadMoreObserver) loadMoreObserver.observe(sentinel);
    else setSentinelText('点击加载更多', true);
    // ★ 暴露给外部（resetSentinelText / appendPhotoWallMore 封顶分支）使用，
    //   避免它们改了文案却点不动（onclick 只在闭包内的 setSentinelText 里绑定）。
    window.__xtjPhotoWallLoadMore = doLoadMore;
  }

  // ★ 判断 DOM 卡片数是否已达渲染上限。
  //   与 hasMorePhotos()（服务端游标）区分：前者是"前端渲染预算用尽"，
  //   后者是"服务端确实没有更多数据"。二者同时为 true 时，
  //   说明仍有数据但已停止追加，必须给用户保留手动入口。
  function domPhotoLimitReached(){
    var grid = document.getElementById('photoGrid');
    if (!grid) return false;
    return collectDomPhotoIds(grid).length >= MAX_DOM_PHOTOS;
  }

  // ★ P6: loadMore 增量追加 — 只 append 本次新增的照片卡片，
  // 不动已渲染节点、不重放 stagger 动画、不重建 IntersectionObserver。
  function collectDomPhotoIds(grid){
    var ids = [];
    var cards = grid.querySelectorAll('.photo-wall-item[data-photo-id]');
    for (var i = 0; i < cards.length; i++) {
      var id = cards[i].getAttribute('data-photo-id');
      if (id != null) ids.push(id);
    }
    return ids;
  }

  // 校验 DOM 中已有卡片与排序列表前缀一致；不一致（如非日期排序下新项插入中间）
  // 时增量追加不安全，回退全量重建。
  function sortedPrefixMatches(list, domIds){
    if (domIds.length > list.length) return false;
    for (var i = 0; i < domIds.length; i++) {
      var item = list[photoBatchStart + i];
      var id = item ? String(item.id == null ? '' : item.id) : '';
      if (id !== domIds[i]) return false;
    }
    return true;
  }

  function refreshBatchNavigation(grid, list){
    var oldNav = grid.querySelector('.pw-batch-nav');
    if (oldNav) oldNav.remove();
    var navHtml = photoBatchNavHtml(list);
    if (!navHtml) return;
    var sentinel = grid.querySelector('.pw-load-more-sentinel');
    if (sentinel && sentinel.parentNode === grid) sentinel.insertAdjacentHTML('beforebegin', navHtml);
    else grid.insertAdjacentHTML('beforeend', navHtml);
  }

  function refreshLoadMoreSentinel(grid){
    var sentinel = grid.querySelector('.pw-load-more-sentinel');
    if (!sentinel) return;
    if (typeof window.hasMorePhotos !== 'function' || !window.hasMorePhotos()) {
      if (loadMoreObserver) loadMoreObserver.disconnect();
      sentinel.remove();
      return;
    }
    // G-L3: 已达 500 张 DOM 上限且服务端仍有更多时，直接写明触顶状态并
    // 保留点击入口；否则用户滚到底只看到通用的“加载更多…”，要等哨兵
    // 进视口、IO 回调触发后才出现明确入口，容易误以为墙到底了。
    if (domPhotoLimitReached()) {
      resetSentinelText(grid, '已达当前渲染上限，点击继续加载', true);
      return;
    }
    resetSentinelText(grid, window.IntersectionObserver ? '加载更多...' : '点击加载更多', !window.IntersectionObserver);
    if (loadMoreObserver) {
      try { loadMoreObserver.observe(sentinel); } catch (_) {}
    }
  }

  // ★ 修复：原实现只改文案与 class，**不设置 onclick**，
  //   而真正让哨兵可点击的是 renderSorted 闭包内 setSentinelText 的
  //   `sentinel.onclick = retryable ? doLoadMore : null`。
  //   因此外部调用者传 retryable=true 时用户仍然点不动（图形上像按钮，
  //   实际无响应）。这里补上点击绑定，并复用闭包暴露的 doLoadMore。
  function resetSentinelText(grid, text, retryable){
    var sent = grid && grid.querySelector('.pw-load-more-sentinel');
    if (!sent) return;
    var ind = sent.querySelector('.pw-load-more-indicator');
    if (ind) ind.textContent = text;
    sent.classList.toggle('pw-load-more-error', !!retryable);
    var keyboardClickable = retryable || (!window.IntersectionObserver && typeof window.hasMorePhotos === 'function' && window.hasMorePhotos());
    if (keyboardClickable) {
      // 优先复用当前 observer 对应的 doLoadMore（renderSorted 内每次重建）
      var handler = (typeof window.__xtjPhotoWallLoadMore === 'function')
        ? window.__xtjPhotoWallLoadMore
        : null;
      sent.onclick = handler;
      sent.setAttribute('role', 'button');
      sent.setAttribute('tabindex', '0');
    } else {
      sent.onclick = null;
      sent.removeAttribute('role');
      sent.removeAttribute('tabindex');
    }
  }

  function observeAppendedImages(grid){
    if (!grid) return;
    var imgs = grid.querySelectorAll('.photo-wall-item img.pw-blur-in[data-src]');
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      if (img._pwObserved) continue;
      img._pwObserved = true;
      if (imgObserver) imgObserver.observe(img);
      else queueImage(img);
    }
    pumpImages();
  }

  function appendNewPhotoCards(grid, list, domIds){
    var existingCount = domIds.length;
    var newOnes = list.slice(photoBatchStart + existingCount, photoBatchStart + MAX_DOM_PHOTOS);
    if (!newOnes.length) {
      // ★ 2026-11-27：即使没有新卡片，也要把签名同步到当前完整列表，
      //   否则后续轻量重渲染因 __xtjPwSig 与重算签名不一致而全量重建。
      grid.__xtjPwSig = computeRenderSignature(list, window.currentUser, photoBatchStart);
      refreshBatchNavigation(grid, list);
      refreshLoadMoreSentinel(grid);
      syncAlbumDetailCount(list);
      return;
    }
    var html = photoCardHtml(newOnes, photoBatchStart + existingCount);
    var anchor = grid.querySelector('.pw-batch-nav') || grid.querySelector('.pw-load-more-sentinel');
    if (anchor && anchor.parentNode === grid) {
      anchor.insertAdjacentHTML('beforebegin', html);
    } else {
      grid.insertAdjacentHTML('beforeend', html);
    }
    // 不重放 stagger 动画：立即结算新增卡片（移除 enter 类，避免插入即播放动画）
    var newCards = grid.querySelectorAll('.photo-wall-item.pw-stagger-enter');
    for (var k = 0; k < newCards.length; k++) {
      newCards[k].classList.add('pw-stagger-done');
      newCards[k].classList.remove('pw-stagger-enter');
    }
    observeAppendedImages(grid);
    // ★ 2026-11-27（往上翻重新加载）：增量追加后必须同步渲染签名到"完整列表"。
    //   旧实现只追加 DOM、不改 __xtjPwSig；此后任何轻量重渲染
    //   （resume / realtime / 浏览数对账 / 切回）重算签名时，因 photos.length
    //   变了、签名不再相等 → renderSorted 走 grid.innerHTML= 全量重建 →
    //   所有已加载图片退回 pw-blur-in 骨架重新下载，往上翻就全部重载。
    //   这里用同一套签名字段重算并写回，让后续重渲染直接命中"数据没变跳过"。
    grid.__xtjPwSig = computeRenderSignature(list, window.currentUser, photoBatchStart);
    refreshBatchNavigation(grid, list);
    refreshLoadMoreSentinel(grid);
    syncAlbumDetailCount(list);
  }

  function syncAlbumDetailCount(list){
    if (!window.pwAlbumGroupKey) return;
    var count = document.querySelector('#photoGrid .pw-album-toolbar-meta span');
    if (count) count.textContent = (list ? list.length : 0) + ' 张照片';
  }

  function appendPhotoWallMore(){
    var grid = document.getElementById('photoGrid');
    if (!grid) return;
    var domIds = collectDomPhotoIds(grid);
    var key = window.pwSortKey || 'date_desc';
    var sortedAll = sortPhotoWallData(window.photoWallData || [], key);
    var visible = currentPhotoWallList(sortedAll);
    // Once the current DOM batch is full, newly fetched rows open the next
    // batch. Smaller batches stay in place and are simply refreshed.
    if (domIds.length >= MAX_DOM_PHOTOS && visible.length > photoBatchStart + MAX_DOM_PHOTOS) {
      photoBatchStart += MAX_DOM_PHOTOS;
      renderSorted(sortedAll, true);
      return;
    }
    if (!window.pwAlbumView) {
      window.pwCurrentSortedPhotos = sortedAll.slice();
      if (!sortedPrefixMatches(sortedAll, domIds)) { renderSorted(sortedAll, true); return; }
      appendNewPhotoCards(grid, sortedAll, domIds);
      return;
    }
    if (window.pwAlbumGroupKey) {
      window.pwCurrentSortedPhotos = visible.slice();
      if (!sortedPrefixMatches(visible, domIds)) { renderSorted(sortedAll, true); return; }
      appendNewPhotoCards(grid, visible, domIds);
      return;
    }
    // The album overview contains date-group cards, not photo cards.
    renderSorted(sortedAll, true);
  }

  function photoWallErrorHtml(error) {
    var err = error || window.photoWallLoadError;
    var message = err && err.message || '照片墙加载失败，请稍后重试';
    return '<div class="photo-wall-empty"><div>' + esc(message) + '</div>' +
      (err && err.retryable === false ? '' : '<button type="button" onclick="window.initPhotoWall(true)">重新加载</button>') + '</div>';
  }

  // 2026-11-27：统一渲染签名算法。renderSorted 用它判断是否可跳过重建；
  // appendNewPhotoCards 增量追加后用同一算法写回 __xtjPwSig，避免下一次
  // 轻量重渲染签名失配触发全量重建、图片全部重载。浏览数不计入（定点更新）。
  function computeRenderSignature(list, owner, batchStart){
    var photos = Array.isArray(list) ? list : [];
    var viewMode = window.pwAlbumView ? ('album:' + String(window.pwAlbumGroupKey || '')) : 'flat';
    return viewMode + '|' + (owner || '') + '|' + (batchStart || 0) + '|' + photos.length + '|' + photos.map(function(p) {
      return (p && (p.cloudId || p.id)) + ':' + (p.thumbUrl || p.imageUrl || '') + ':' + (p.username || '') + ':' + (p.caption || '') + ':' + (p.timestamp || '') + ':' + (p.width || '') + 'x' + (p.height || '') + ':' + (recentPhotos.has(String(p.id)) ? 'R' : '');
    }).join(',');
  }

  function renderSorted(photos, preserveBatch){
    // Invalidate previous views while allowing this page's own pruning refresh
    // to keep its pending batch navigation alive.
    var scope = JSON.stringify([window.currentUser || '', window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0, currentPhotoWallViewKey()]);
    if (scope !== loadMoreScope) loadMoreGeneration++;
    loadMoreScope = scope;
    loadingMore = false;
    if (!window.currentUser) {
      window.pwCurrentSortedPhotos = [];
      var lockedGrid = document.getElementById('photoGrid');
      if (lockedGrid) lockedGrid.__xtjPwSig = '';
      if (window.renderPhotoWallLockedState) window.renderPhotoWallLockedState();
      else if (lockedGrid) lockedGrid.innerHTML = '<div class="photo-wall-empty"><div>请登录查看所有照片</div><button type="button" class="photo-wall-empty-cta" onclick="openAuthModal(\'login\')">立即登录</button></div>';
      return;
    }
    if (window.setPhotoWallLockedState) window.setPhotoWallLockedState(false);
    if(window.preloadPhotoStoryAvatars)window.preloadPhotoStoryAvatars(photos);
    var grid = document.getElementById('photoGrid');
    if (!grid) return;
    if (!preserveBatch) photoBatchStart = 0;
    else photoBatchStart = Math.min(photoBatchStart, Math.max(0, Math.floor((currentPhotoWallList(photos).length - 1) / MAX_DOM_PHOTOS) * MAX_DOM_PHOTOS));
    var toggle = document.getElementById('pwAlbumToggle');
    if (toggle) {toggle.classList.toggle('active', !!window.pwAlbumView);toggle.setAttribute('aria-pressed',String(!!window.pwAlbumView));}
    grid.classList.toggle('pw-album-overview',!!window.pwAlbumView&&!window.pwAlbumGroupKey);
    if (!photos.length && window.photoWallLoadError) {
      window.pwCurrentSortedPhotos = [];
      grid.__xtjPwSig = '';
      grid.innerHTML = photoWallErrorHtml();
      return;
    }

    if (!window.pwAlbumView) {
      window.pwCurrentSortedPhotos = photos.slice();
      if (!photos.length) {
        grid.__xtjPwSig = '';
        var syncWrap = document.getElementById('pwSyncStatus') || document.getElementById('photoSyncStatus');
        var isError = syncWrap && syncWrap.classList.contains('is-error');
        var hasNextPage = !!(window.hasMorePhotos && window.hasMorePhotos());
        grid.innerHTML = isError ? photoWallErrorHtml() : hasNextPage
          ? '<div class="photo-wall-empty">当前页没有可显示照片，可继续加载</div>' : emptyHtml();
        if (!isError && hasNextPage) installLoadMoreSentinel(grid);
        return;
      }
      // 2026-11-27：一次性渲染全部已加载照片，不再按 MAX_DOM_PHOTOS 切片
      // 分批（用户要求「照片墙全部显示，不要第 N 批 / 下一批」）。服务端分页
      // 仍由加载哨兵自动续拉，新页走 appendPhotoWallMore 增量追加。
      var _renderSlice = photos;
      // ★ 第二轮修复（重-1）：切回照片墙时数据没变就别重建网格。旧逻辑每次
      //   innerHTML 全量重写，图片重新走骨架+淡入、流量重新烧。签名覆盖
      //   本页卡片的 id/图址/作者/文案/时间/宽高与最近上传态；浏览数不计入
      //   （它由 updatePhotoViewDisplays 定点更新，不走重建）。
      var _renderSig = computeRenderSignature(_renderSlice, window.currentUser, photoBatchStart);
      if (grid.__xtjPwSig === _renderSig && grid.querySelector('.photo-wall-item[data-photo-id]')) {
        var _wantMoreSentinel = !!(window.hasMorePhotos && window.loadMorePhotos && window.hasMorePhotos());
        var _existingSentinel = grid.querySelector('.pw-load-more-sentinel');
        if (_wantMoreSentinel !== !!_existingSentinel) installLoadMoreSentinel(grid);
      }
      if (grid.__xtjPwSig === _renderSig && grid.querySelector('.photo-wall-item[data-photo-id]')) return;
      grid.__xtjPwSig = _renderSig;
      grid.innerHTML = photoCardHtml(_renderSlice, photoBatchStart) + photoBatchNavHtml(photos);
      revealCards(grid);
      observeImages(grid);
      installLoadMoreSentinel(grid);
      return;
    }

    var groups = groupByDate(photos);
    var albumOverviewSig = 'albums|' + (window.pwSortKey || 'date_desc') + '|' + groups.map(function(g){
      var cover = g.photos && g.photos[0];
      return g.key + ':' + g.photos.length + ':' + (cover ? (cover.cloudId || cover.id || '') : '');
    }).join(',');
    if (!window.pwAlbumGroupKey) {
      window.pwCurrentSortedPhotos = photos.slice();
      if (grid.__xtjPwSig === albumOverviewSig && grid.querySelector('.pw-album-card')) {
        var _wantOvSentinel = !!(window.hasMorePhotos && window.loadMorePhotos && window.hasMorePhotos());
        var _existingOvSentinel = grid.querySelector('.pw-load-more-sentinel');
        if (_wantOvSentinel !== !!_existingOvSentinel) installLoadMoreSentinel(grid);
        return;
      }
      grid.__xtjPwSig = albumOverviewSig;
      grid.innerHTML = albumHtml(groups);
      observeImages(grid);
      // H-33: 相册分组视图也要安装加载哨兵，否则分页失效，只能看到首屏/缓存上限
      installLoadMoreSentinel(grid);
      return;
    }

    var group = groups.find(function(item){ return item.key === window.pwAlbumGroupKey; });
    if (!group) {
      window.pwAlbumGroupKey = '';
      loadMoreGeneration++;
      loadMoreScope = currentPhotoWallViewKey();
      grid.classList.add('pw-album-overview');
      window.pwCurrentSortedPhotos = photos.slice();
      grid.__xtjPwSig = '';
      grid.innerHTML = albumHtml(groups);
      observeImages(grid);
      // H-33: 同上，回到相册视图后重新挂载哨兵
      installLoadMoreSentinel(grid);
      return;
    }

    window.pwCurrentSortedPhotos = group.photos.slice();
    var _albumSig = computeRenderSignature(group.photos, window.currentUser, photoBatchStart);
    if (grid.__xtjPwSig === _albumSig && grid.querySelector('.pw-album-toolbar') && grid.querySelector('.photo-wall-item[data-photo-id]')) {
      var _wantAlbumSentinel = !!(window.hasMorePhotos && window.loadMorePhotos && window.hasMorePhotos());
      var _existingAlbumSentinel = grid.querySelector('.pw-load-more-sentinel');
      if (_wantAlbumSentinel !== !!_existingAlbumSentinel) installLoadMoreSentinel(grid);
      return;
    }
    grid.__xtjPwSig = _albumSig;
    // 2026-11-27：相册详情同样全量渲染本组已加载照片，不再按 500 分片。
    grid.innerHTML = '<div class="pw-album-toolbar"><button type="button" class="pw-album-back-btn" aria-label="返回相册" onclick="openPhotoAlbumGroup(\'\')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg><span>相册</span></button><div class="pw-album-toolbar-meta"><strong>' + esc(group.title) + '</strong><span>' + group.photos.length + ' 张照片</span></div></div>' + photoCardHtml(group.photos, photoBatchStart) + photoBatchNavHtml(group.photos);
    revealCards(grid);
    observeImages(grid);
    // H-33: 相册分组详情页同样需要哨兵，滚动到底继续加载更多照片
    installLoadMoreSentinel(grid);
  }

  var rendering = false;
  var pendingRender = false;
  var pendingForce = false;
  var _renderPromise = null;

  async function renderPhotoWall(options){
    if (!window.currentUser) { renderSorted([]); return; }
    var _force = !!(options && options.force);
    if (rendering) {
      // ★ 第二轮修复（重-2）：在途渲染已覆盖本次请求时不再排队第二遍。
      //   旧逻辑任何并发调用都置 pendingRender，第二遍先写 loading 占位
      //   再重建——切回慢加载时 100ms 兜底与首轮重叠，同一份数据被建两次、
      //   在途下载被抛弃。只有 force 请求才需要第二遍。
      if (_force) { pendingForce = true; pendingRender = true; }
      return _renderPromise;
    }
    pendingForce = _force;
    rendering = true;
    _renderPromise = Promise.resolve().then(async function() {
      try {
        do {
          pendingRender = false;
          var force = pendingForce; pendingForce = false;
          var currentGen = ++_pwRenderGeneration;
          var grid = document.getElementById('photoGrid');
          if (!grid) return;
          var hasExistingCards = !!(grid.querySelector('.photo-wall-item[data-photo-id]') || grid.querySelector('.pw-album-card'));
          if (!hasExistingCards) {
            var garden = document.getElementById('pwUploadGarden');
            grid.innerHTML = '<div class="pw-wall-loading" role="status"><div class="pw-garden is-growing" aria-hidden="true">' +
              (garden ? garden.innerHTML : '') + '</div><span>照片正在慢慢铺开</span></div>';
          }
          try {
            if (typeof window.loadPhotoWallData === 'function') await window.loadPhotoWallData(force);
            if (currentGen === _pwRenderGeneration) renderSorted(sortPhotoWallData(window.photoWallData || [], window.pwSortKey || 'date_desc'));
          } catch (err) {
            console.error('[PhotoWall] render failed', err);
            if (currentGen === _pwRenderGeneration) grid.innerHTML = photoWallErrorHtml(err);
          }
        } while (pendingRender);
      } finally {
        rendering = false; _renderPromise = null;
      }
    });
    return _renderPromise;
  }

  function renderPhotoWallWithoutReload(options){
    if(window.preloadPhotoStoryAvatars)window.preloadPhotoStoryAvatars(window.photoWallData||[]);
    if(window.preloadPhotoStorySocial)window.preloadPhotoStorySocial(window.photoWallData||[]);
    var key = window.pwSortKey || 'date_desc';
    renderSorted(sortPhotoWallData(window.photoWallData || [], key), !!(options && options.preserveBatch));
  }

  window.pwAlbumView = window.pwAlbumView || false;
  window.pwAlbumGroupKey = window.pwAlbumGroupKey || '';
  window.getRenderablePhotoWallPhotos = getRenderablePhotoWallPhotos;
  window.formatPhotoTime = formatPhotoTime;
  window.sortPhotoWallData = sortPhotoWallData;
  window.applyPhotoWallAspect = applyPhotoWallAspect;
  window.loadVisiblePhotoWallImages = loadVisiblePhotoWallImages;
  window.getCurrentRenderablePhotoWallPhotos = getCurrentRenderablePhotoWallPhotos;
  window.openPhotoWallPreviewAt = openPhotoWallPreviewAt;
  window.__xtjClearRecentPhotoOriginals = function(){ Array.from(recentPhotos.keys()).forEach(retireRecentPhoto); };
  window.renderPhotoWall = renderPhotoWall;
  window.renderPhotoWallWithoutReload = renderPhotoWallWithoutReload;
  window.showPreviousPhotoBatch = showPreviousPhotoBatch;
  window.showNextPhotoBatch = showNextPhotoBatch;
  window.__xtjCancelPhotoWallBatchLoad = cancelBatchLoad;
  var albumAnimation=null,albumMotionSequence=0;
  function changeAlbumView(change){
    var grid=document.getElementById('photoGrid'),sequence=++albumMotionSequence;
    if(albumAnimation){albumAnimation.cancel();albumAnimation=null;}
    change();renderPhotoWallWithoutReload();
    if(!grid||!grid.animate||document.documentElement.dataset.xtjMotion==='off'||window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    albumAnimation=grid.animate([{opacity:.2,transform:'translateY(8px)'},{opacity:1,transform:'translateY(0)'}],{duration:220,easing:'cubic-bezier(.2,.8,.2,1)'});
    albumAnimation.finished.then(function(){if(sequence===albumMotionSequence)albumAnimation=null;}).catch(function(){});
  }
  window.openPhotoAlbumGroup = function(key){
    changeAlbumView(function(){window.pwAlbumGroupKey=key||'';});
  };
  window.toggleAlbumView = function(){
    changeAlbumView(function(){window.pwAlbumView=!window.pwAlbumView;window.pwAlbumGroupKey='';});
  };
  window.switchPhotoWallView = function(){
    var sel = document.getElementById('pwAlbumSort');
    window.pwSortKey = sel ? sel.value : (window.pwSortKey || 'date_desc');
    if(window.setPhotoWallSort)window.setPhotoWallSort(window.pwSortKey);
    else renderPhotoWallWithoutReload();
  };
  window.bindPhotoWallScroll = function(){
    var header = document.querySelector('.photo-wall-header');
    if (header) header.classList.remove('pw-header-hidden');
  };
  window.updateAmbientBackground = function(url){
    // L8 修复：url 参数此前被忽略。改为安全版本——仅调整渐变强度作为预览切换的视觉反馈；
    // 不使用 background url()（用户可控 URL 含 ) 或引号会破坏 CSS 值，有注入风险）。
    var bg = document.getElementById('ppAmbientBg');
    if (!bg) return;
    if (url) {
      bg.style.background = 'radial-gradient(ellipse at center, rgba(100,160,140,.30) 0%, rgba(100,160,140,.08) 55%, transparent 80%)';
    } else {
      bg.style.background = 'radial-gradient(ellipse at center, rgba(100,160,140,.22) 0%, rgba(100,160,140,.06) 50%, transparent 80%)';
    }
  };
})();
