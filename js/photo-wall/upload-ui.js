(function(){
  'use strict';

  var MARKER = '__photo_wall__';
  var state = {
    photoFiles: [],
    photoCaptions: new Map(),
    photoUrls: [],
    skippedFiles: [],
    uploading: false,
    retrying: false,
    cancelRequested: false,
    batchController: null,
    batchJobs: [],
    postPreviewUrls: [],
    failedJobs: [],
    resultJobs: [],
    identity: null
  };

  window.addEventListener('auth-ready',function(){
    if(state.resultJobs.some(function(job){return job.identity && !photoIdentityCurrent(job.identity);})){
      if(isBusy())cancelCurrentUpload();
      state.resultJobs.forEach(function(job){job.file=null;job.onProgress=null;});
      state.resultJobs=[];state.failedJobs=[];clearUploadResult();
    }
  });

  window.PHOTO_WALL_MARKER = window.PHOTO_WALL_MARKER || MARKER;

  var MAX_PHOTO_UPLOAD_BYTES = 50 * 1024 * 1024;
  var MAX_BATCH_COUNT = 12;
  var MAX_BATCH_BYTES = 120 * 1024 * 1024;
  var CONCURRENCY = 3;
  var PHOTO_UPLOAD_TIMEOUT_MS = 25000;
  // G-M7: pending/低频队列上限 50 → 200。旧上限下连续几批状态不确定的
  // 上传（超时/断网）会把最旧的记录静默丢弃，对应 Storage 孤儿文件再
  // 无人清理。注意这里不能按时间淘汰——pending 记录必须活到对账完成，
  // 7 天老化已有低频队列流程处理。彻底解法是放 IndexedDB/服务端对账
  // 表（需立项），200 条只是把漏清理窗口缩小 4 倍；单条约 0.5KB，
  // 200 条约 100KB，localStorage 足够。
  var PENDING_QUEUE_MAX = 200;

  // G-H3: 按整批总字节算并发上限（纯函数，挂 window 上供回归测试调用）。
  // 12 张手机原图一批可达 120MB：并发 3 时弱网下多路同时超时、集体进
  // pending 确认；总量大时降到 2 路、1 路，失败率更低。原图本身不压缩、
  // 不转码（产品决定：原图字节永不改写），只调并发。
  function batchWorkerLimit(jobs) {
    var totalBytes = 0, largeFiles = false;
    (jobs || []).forEach(function(job) {
      var size = job && job.file && job.file.size || 0;
      totalBytes += size;
      if (size > 20 * 1024 * 1024) largeFiles = true;
    });
    var limit = CONCURRENCY;
    if (totalBytes > 60 * 1024 * 1024) limit = 1;
    else if (totalBytes > 30 * 1024 * 1024) limit = 2;
    if (largeFiles) limit = Math.min(limit, 2);
    return Math.max(1, limit);
  }
  window.__xtjPhotoWallBatchWorkerLimit = batchWorkerLimit;

  function byId(id){ return document.getElementById(id); }

  function apiUrl(path) {
    var base = (typeof window.API_BASE === 'string' && window.API_BASE)
      ? window.API_BASE.replace(/\/$/, '')
      : '';
    return base + path;
  }

  function buildPhotoCreateHeaders(authHeaders) {
    return Object.assign({ 'Content-Type': 'application/json' }, authHeaders || {});
  }

  function toast(message){
    if (typeof window.showToast === 'function') window.showToast(message);
    else console.log('[XTJ]', message);
  }

  function getCurrentUser(){
    return window.currentUser || (function(){
      try { return localStorage.getItem('xtj_user') || ''; }
      catch (_) { return ''; }
    })();
  }

  function photoIdentity(){ return { owner: getCurrentUser(), epoch: window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0 }; }
  function photoIdentityCurrent(identity){ return !!identity && identity.owner === getCurrentUser() && identity.epoch === (window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0); }
  function assertPhotoIdentity(identity){ if (!photoIdentityCurrent(identity)) throw createPhotoUploadError('identity_changed'); }
  async function photoFetch(url, options){
    options = options || {};
    var identity = options.authIdentity || state.identity || photoIdentity();
    assertPhotoIdentity(identity);
    var controller = new AbortController(), signal = options.signal;
    var abort = function(){ controller.abort(); };
    if (signal) {
      if (signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once:true });
    }
    // Keep the deadline through JSON consumption, including retry/status calls.
    // Transmitting original bytes retains the existing ten minute upload limit.
    var timeout = /\/api\/photo\/upload(?:\?|$)/.test(url) ? 10 * 60 * 1000 : PHOTO_UPLOAD_TIMEOUT_MS;
    var timer = setTimeout(abort, timeout);
    var disposed = false;
    function dispose(){
      if (disposed) return;
      disposed = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', abort);
    }
    var baseOpts = Object.assign({ credentials: 'include' }, options, { signal: controller.signal });
    delete baseOpts.authIdentity;
    try {
      var response = await fetch(url, baseOpts);
      assertPhotoIdentity(identity);
      if (response.status === 401 && typeof window.refreshUserToken === 'function') {
        var renewed = await window.refreshUserToken(true).catch(function(){ return ''; });
        assertPhotoIdentity(identity);
        if (renewed) {
          try { if (response.body) response.body.cancel().catch(function(){}); } catch (_) {}
          var retryHeaders = Object.assign({}, baseOpts.headers || {}, { Authorization: 'Bearer ' + renewed });
          response = await fetch(url, Object.assign({}, baseOpts, { headers: retryHeaders }));
          assertPhotoIdentity(identity);
        }
      }
      return { ok:response.ok, status:response.status, headers:response.headers,
        dispose: dispose,
        json:async function(){
          try { var body = await response.json(); assertPhotoIdentity(identity); return body; }
          finally { dispose(); }
        } };
    } catch (error) { dispose(); throw error; }
  }
  // Merge against the latest durable snapshot. A status request must not erase
  // an upload that was added or updated while that request was in flight.
  function queueSnapshot(key){ return new Map(readJson(key,[]).map(function(entry){ return [entry.uploadId,JSON.stringify(entry)]; })); }
  function commitQueue(key, snapshot, remaining){
    var kept=new Map(remaining.map(function(entry){ return [entry.uploadId,entry]; }));
    var merged=readJson(key,[]).filter(function(entry){
      if(!snapshot.has(entry.uploadId)||snapshot.get(entry.uploadId)!==JSON.stringify(entry))return true;
      return kept.has(entry.uploadId);
    }).map(function(entry){return snapshot.has(entry.uploadId)&&snapshot.get(entry.uploadId)===JSON.stringify(entry)?kept.get(entry.uploadId):entry;});
    remaining.forEach(function(entry){if(!snapshot.has(entry.uploadId)&&!merged.some(function(item){return item.uploadId===entry.uploadId;}))merged.push(entry);});
    writeJson(key,merged.slice(-PENDING_QUEUE_MAX));
  }

  // G5 修复：除拒绝 SVG 外，仅允许位图 MIME 白名单（与后端 photo-create.js 一致）。
  // 防止伪造 file.type 上传 text/html、application/javascript 等可执行内容到公开可读的
  // Storage bucket（原图 URL 直接打开即存储型 XSS 载体）。
  // ★ 修复：原正则尾部带 `(?:[a-z0-9!#$&^_.+-]{0,126})?` 可选后缀段，
  //   实际比服务端宽松得多 —— 会放行 image/jpegmalware、image/jpegx 等伪造类型，
  //   以及服务端不接受的 image/tif。这些请求最终仍会被服务端 400 拒绝
  //   （render-api/photo-create.js 的 IMAGE_MIME_TYPE 是精确白名单），
  //   用户却只看到一次无意义的失败上传。此处与服务端完全对齐。
  var PHOTO_WALL_ALLOWED_IMAGE_MIME = /^image\/(?:jpeg|png|webp|gif|avif|heic|heif|bmp|tif|tiff|x-ms-bmp)$/i;
  var PHOTO_EXT_MIME = { '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.png':'image/png', '.webp':'image/webp', '.gif':'image/gif', '.avif':'image/avif', '.bmp':'image/bmp', '.heic':'image/heic', '.heif':'image/heif', '.tif':'image/tiff', '.tiff':'image/tiff' };
  function fileExtension(file){
    var match = String(file && file.name || '').match(/(\.[a-z0-9]{1,8})$/i);
    return match ? match[1].toLowerCase() : '';
  }
  function photoMime(file){
    var type = String(file && file.type || '').toLowerCase();
    if (type) return type;
    return PHOTO_EXT_MIME[fileExtension(file)] || '';
  }
  // HEIC/TIFF 在能解码的浏览器里会按原文件上传，换到不能解码的浏览器全屏就是破图。
  // 和帖子发布一样明确拒绝，不把原图悄悄转码。
  function needsPhotoConversion(file){
    var type = photoMime(file);
    var ext = fileExtension(file);
    return /^image\/(?:heic|heif|tiff?)$/i.test(type) || /^\.(?:heic|heif|tiff?)$/.test(ext);
  }
  function isImage(file){
    if (!file || needsPhotoConversion(file)) return false;
    return PHOTO_WALL_ALLOWED_IMAGE_MIME.test(photoMime(file));
  }
  function isVideo(file){ return !!(file && /^video\//i.test(file.type || '')); }
  function isMedia(file){ return isImage(file) || isVideo(file); }
  function isPhotoWallImage(file){ return isImage(file); }

  function genUploadId() {
    try {
      if (crypto && crypto.randomUUID) return crypto.randomUUID().replace(/-/g, '');
    } catch (_) {}
    // ★ 修复：退化分支原先返回 `Date.now() + '_' + rand`（**含下划线**）。
    //   而服务端（render-api/server.js 的存储路径解析）以**首个 `_`** 作为
    //   upload_id 的截断点，导致该环境下前端持有的 upload_id 与服务端解析出的
    //   不一致，进而使上传归属校验 / cleanup 归属校验失配
    //   （可能误判 photo_not_owned）。
    //   crypto.randomUUID 仅在安全上下文可用，Render(HTTPS) 下不触发，
    //   但内网 HTTP、被 CSP/扩展干扰的 WebView 会走到这里，故必须修正。
    //   改为不含下划线，与 randomUUID 分支（已 replace('-','')）形态一致。
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function createPhotoUploadError(code){
    var error = new Error(code || 'upload_failed');
    error.photoUploadCode = code || 'upload_failed';
    return error;
  }

  var SERVER_UPLOAD_REASONS = {
    photo_quota_exceeded: '上传已达每小时容量上限，请稍后再试',
    photo_upload_busy: '服务器正忙，请稍后重试',
    photo_decode_busy: '同时处理的照片过多，请稍后重试',
    INVALID_IMAGE: '无法识别为有效图片',
    file_too_large: '文件超过 50 MB 限制',
    PAYLOAD_TOO_LARGE: '文件超过 50 MB 限制',
    photo_not_owned: '上传编号冲突，请重新上传',
    photo_ownership_forbidden: '上传编号冲突，请重新上传',
    PHOTO_PROCESSING_RETRYABLE: '服务器图片校验繁忙，请点击重试',
    PHOTO_OWNERSHIP_CHECK_FAILED: '服务器校验超时，请点击重试',
    PHOTO_IDEMPOTENCY_LOOKUP_FAILED: '服务器查询繁忙，请点击重试',
    PHOTO_COMMIT_UNKNOWN: '记录保存超时，请点击重试确认',
    PHOTO_ALREADY_REFERENCED: '图片已被关联，请重新选择上传',
    IMAGE_PROCESSING_FAILED: '图片原文件校验失败，请换一张重试',
    INVALID_INPUT: '图片参数无效，请重新选择上传',
    CONFLICT: '该照片已存在，请刷新照片墙'
  };
  function photoUploadFailureReason(error, stage){
    var code = error && error.photoUploadCode;
    var status = Number(error && (error.status || error.statusCode)) || 0;
    var rawMessage = String(error && error.message || '').trim();
    var message = rawMessage.toLowerCase();
    if (code === 'identity_changed') return '账号已变化，上传已停止';
    if (code === 'cancelled') return '已取消';
    if (stage === 'pending' || code === 'timeout' || (error && error.name === 'AbortError')) return '正在确认上传结果，请稍候';
    // The server says exactly why it refused; show that instead of a generic line (a 403 is not always an expired login).
    var serverReason = SERVER_UPLOAD_REASONS[error && error.serverCode];
    if (serverReason) return serverReason;
    if (code === 'unsupported_type') return '文件类型不支持';
    if (code === 'file_too_large') return '文件超过 50 MB 限制';
    if (code === 'timeout' || /timeout|timed out/.test(message)) return '正在确认上传结果，请稍候';
    if (code === 'backend_unreachable' || stage === 'network') return '后端不可达';
    if (status === 401 || status === 403 || /jwt|token|unauthori[sz]ed|forbidden|登录/.test(message)) return '登录已过期';
    if (status === 429) return '请求过于频繁，请稍后重试';
    if (stage === 'storage') return '图片上传失败';
    if (stage === 'record') {
      if (rawMessage && /[\u4e00-\u9fff]/.test(rawMessage) && rawMessage.length <= 48 && rawMessage !== '创建照片记录失败') {
        return '图片已上传，但记录保存失败：' + rawMessage;
      }
      return '图片已上传，但记录保存失败';
    }
    return '上传失败';
  }

  function cleanupStorage(path, uploadId, options){
    if (!path) return Promise.resolve();
    options = options || {};
    var identity = options.identity || state.identity || photoIdentity();
    // Once /api/photo/create has been called, the response may be lost after
    // the server commits the database row.  Never delete Storage directly in
    // that ambiguous window; ask the authenticated backend to verify the
    // reference first and retain a durable pending record if that request
    // itself cannot be confirmed.
    if (options.serverOnly) {
      var pendingInfo = Object.assign({ uploadId: uploadId, path: path, owner: identity.owner }, options.pendingInfo || {});
      var rememberPending = function () {
        if (pendingInfo.uploadId && pendingInfo.path) savePendingPhotoUpload(pendingInfo);
      };
      return Promise.resolve().then(function () {
        var authHeaders = typeof window.getUserAuthHeaders === 'function' ? window.getUserAuthHeaders() : {};
        return Promise.resolve(authHeaders).then(function (resolvedHeaders) {
          var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
          var timeoutId = controller ? setTimeout(function () { controller.abort(); }, 10000) : null;
          return photoFetch(apiUrl('/api/photo/cleanup'), {
            method: 'POST',
            authIdentity: identity,
          headers: buildPhotoCreateHeaders(resolvedHeaders || {}),
            body: JSON.stringify({ path: path, upload_id: uploadId }),
            signal: controller ? controller.signal : undefined
          }).then(function (response) {
            return response.json().catch(function () { return {}; }).then(function (data) {
              if (response.ok && data && data.ok === true) return { ok: true, data: data };
              rememberPending();
              return { ok: false, status: response.status, data: data };
            });
          }).finally(function () {
            if (timeoutId) clearTimeout(timeoutId);
          });
        });
      }).catch(function (error) {
        rememberPending();
        console.error('[photo-upload] Backend cleanup could not be confirmed', error);
        return { ok: false, error: error };
      });
    }
    // 统一走后端 /api/photo/cleanup（含归属与路径校验），禁止前端 anon key 直删 Storage：
    // 直删会绕过服务端校验与审计，且若 bucket 删除策略未按 owner 收紧即为任意文件删除。
    // 后端要求 upload_id + 规范路径；缺少 upload_id 时无法通过后端校验，直接放弃删除并警告。
    if (!uploadId) {
      console.warn('[photo-upload] cleanup skipped: missing upload_id (cannot verify ownership)', path);
      return Promise.resolve({ ok: false, reason: 'missing_upload_id' });
    }
    return Promise.resolve().then(function () {
      var authHeaders = typeof window.getUserAuthHeaders === 'function' ? window.getUserAuthHeaders() : {};
      return Promise.resolve(authHeaders).then(function (resolvedHeaders) {
        var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        var timeoutId = controller ? setTimeout(function () { controller.abort(); }, 10000) : null;
        return photoFetch(apiUrl('/api/photo/cleanup'), {
          method: 'POST',
          authIdentity: identity,
          headers: buildPhotoCreateHeaders(resolvedHeaders || {}),
          body: JSON.stringify({ path: path, upload_id: uploadId }),
          signal: controller ? controller.signal : undefined
        }).then(function (response) {
          return response.json().catch(function () { return {}; }).then(function (data) {
            if (response.ok && data && data.ok === true) return { ok: true, data: data };
            // ★ fetch 请求失败（503/非 ok 响应）时保存 durable pending 记录，
            // 等待后续 reconcile 重试清理，避免 Storage 残留孤儿文件。
            if (uploadId && path) savePendingPhotoUpload({ uploadId: uploadId, path: path, owner: identity.owner });
            return { ok: false, status: response.status, data: data };
          });
        }).finally(function () {
          if (timeoutId) clearTimeout(timeoutId);
        });
      });
    }).catch(function (error) {
      // ★ 网络异常/超时也保存 durable pending 记录
      if (uploadId && path) savePendingPhotoUpload({ uploadId: uploadId, path: path, owner: identity.owner });
      console.error('[photo-upload] Backend cleanup could not be confirmed', error);
      return { ok: false, error: error };
    });
  }

  // ★ 保存 pending 上传状态（状态不确定时不删除 Storage，等待后续查询）
  // P4: upsert 语义 — 同 uploadId 的记录合并 path 到 allPaths（不丢失历史路径），
  // 更新 activePath / updatedAt / attempt；新记录则 allPaths 初始化为 [path]。
  function savePendingPhotoUpload(info) {
    try {
      info.owner = info.owner || (state.identity ? state.identity.owner : getCurrentUser());
      var pending = readJson('xtj_photo_upload_pending', []);
      var now = Date.now();
      var newPath = info.path || info.activePath;
      var existingIdx = -1;
      for (var i = 0; i < pending.length; i++) {
        var p = pending[i];
        if (p && p.uploadId === info.uploadId) { existingIdx = i; break; }
      }
      if (existingIdx >= 0) {
        // ★ upsert：合并新 path 到 allPaths（不丢失旧路径），更新 activePath / updatedAt
        var existing = pending[existingIdx];
        var allPaths = Array.isArray(existing.allPaths) ? existing.allPaths.slice() : (existing.path ? [existing.path] : []);
        if (newPath && allPaths.indexOf(newPath) < 0) allPaths.push(newPath);
        existing.allPaths = allPaths;
        if(info.owner)existing.owner=info.owner;
        existing.activePath = newPath || existing.activePath || existing.path;
        // 维持向后兼容：path 字段同步为 activePath
        existing.path = existing.activePath;
        existing.attempt = (typeof existing.attempt === 'number' ? existing.attempt : 0) + 1;
        existing.updatedAt = now;
        // 更新可选字段（如调用方提供则覆盖）
        if (info.publicUrl) existing.publicUrl = info.publicUrl;
        if (info.fileName) existing.fileName = info.fileName;
        if (info.fileSize != null) existing.fileSize = info.fileSize;
        if (info.mimeType) existing.mimeType = info.mimeType;
      } else {
        // ★ 新记录：allPaths 初始化为 [path]
        pending.push({
          uploadId: info.uploadId,
          owner: info.owner,
          path: newPath,
          activePath: newPath,
          allPaths: newPath ? [newPath] : [],
          publicUrl: info.publicUrl,
          fileName: info.fileName,
          fileSize: info.fileSize,
          mimeType: info.mimeType,
          createdAt: now,
          updatedAt: now,
          attempt: 0,
          // P4: track retry state for real expiry, backoff, and stale detection
          retryCount: 0,
          lastQueriedAt: 0,
          stale: false
        });
      }
      // G-M7: 保留最近 200 条（见 PENDING_QUEUE_MAX），不是 50 条。
      writeJson('xtj_photo_upload_pending', pending.slice(-PENDING_QUEUE_MAX));
    } catch(e) {}
  }

  // ★ 恢复 pending 上传状态
  var _reconcileLocks = {};
  window.reconcilePendingPhotoUploads = async function() {
    try {
      var identity=photoIdentity(), snapshot=queueSnapshot('xtj_photo_upload_pending');
      var pending = readJson('xtj_photo_upload_pending', []);
      if (!pending.length) return;
      var now = Date.now();
      var maxAge = 7 * 24 * 60 * 60 * 1000; // 7 天过期
      var remaining = [];
      var lowFreqSnapshot=queueSnapshot('xtj_photo_upload_lowfreq');
      var lowFreqQueue = readJson('xtj_photo_upload_lowfreq', []); // P5: 低频率重试队列
      var reconciled = 0;

      var maxRetryCount = 10; // P4: 最大重试次数
      var minRetryInterval = 30 * 1000; // P4: 最小重试间隔 30 秒
      // P5: 同一 uploadId 的清理锁，防止并发清理
      var _cleanupInProgress = window._photoCleanupInProgress = window._photoCleanupInProgress || {};

      for (var i = 0; i < pending.length; i++) {
        var entry = pending[i];
        if (!entry.uploadId) continue;
        if (!photoIdentityCurrent(identity)||(entry.owner&&entry.owner!==identity.owner)){remaining.push(entry);continue;}
        // P5: 超过 7 天过期的记录 — 移入低频率重试队列，不直接丢弃
        if ((now - entry.createdAt) > maxAge) {
          entry.stale = true;
          entry.movedToLowFreq = true;
          lowFreqQueue.push(entry);
          continue; // 不加入 remaining，但已加入 lowFreqQueue
        }
        // P4: 退避 — 距离上次查询不足最小间隔则跳过
        if (entry.lastQueriedAt && (now - entry.lastQueriedAt) < minRetryInterval) {
          remaining.push(entry);
          continue;
        }
        // P5: 超过最大重试次数 — 移入低频率重试队列，不再主动查询
        if ((entry.retryCount || 0) >= maxRetryCount) {
          entry.stale = true;
          entry.movedToLowFreq = true;
          lowFreqQueue.push(entry);
          continue; // 不加入 remaining
        }
        // 每个 uploadId 同时只能有一个 reconcile 请求（有并发请求时保留记录，不消耗重试次数）
        if (_reconcileLocks[entry.uploadId]) { remaining.push(entry); continue; }
        entry.lastQueriedAt = now;
        entry.retryCount = (entry.retryCount || 0) + 1;
        var reconcileToken = 'reconcile_' + Date.now() + '_' + Math.random().toString(36).slice(2);
        _reconcileLocks[entry.uploadId] = reconcileToken;

        try {
          var controller = new AbortController();
          var timeoutId = setTimeout(function() { controller.abort(); }, 15000);
          var authHeaders = typeof window.getUserAuthHeaders === 'function' ? await window.getUserAuthHeaders() : {};
          var resp = await photoFetch(apiUrl('/api/photo/status'), {
            method: 'POST',
            authIdentity: identity,
          headers: Object.assign({ 'Content-Type': 'application/json' }, authHeaders || {}),
            body: JSON.stringify({ upload_id: entry.uploadId }),
            signal: controller.signal
          });
          clearTimeout(timeoutId);
          var data = await resp.json().catch(function(){ return {}; });

          if (resp.ok && data.status === 'committed') {
            // 已提交，加入照片墙
            reconciled++;
            // 删除 pending 记录（不删除 Storage，因为文件已提交）
            continue; // 不加入 remaining
          } else if (resp.ok && (data.status === 'failed' || data.status === 'not_found')) {
            // P5: 清理时必须等待结果，且使用 _cleanupInProgress 锁防止并发
            var cleanupOk = !entry.path;
            if (entry.path && _cleanupInProgress[entry.uploadId]) {
              // Another reconcile invocation owns the cleanup request. Keep
              // this entry so that the concurrent invocation cannot make it
              // disappear from durable pending state.
              remaining.push(entry);
              continue;
            }
            if (entry.path && !_cleanupInProgress[entry.uploadId]) {
              var cleanupToken = 'cleanup_' + Date.now() + '_' + Math.random().toString(36).slice(2);
              _cleanupInProgress[entry.uploadId] = cleanupToken;
              try {
                var cleanupAuthHeaders = typeof window.getUserAuthHeaders === 'function' ? await window.getUserAuthHeaders() : {};
                var cleanupResp = await photoFetch(apiUrl('/api/photo/cleanup'), {
                  method: 'POST',
                  authIdentity: identity,
                  headers: Object.assign({ 'Content-Type': 'application/json' }, cleanupAuthHeaders || {}),
                  body: JSON.stringify({ path: entry.path, upload_id: entry.uploadId })
                });
                var cleanupData = await cleanupResp.json().catch(function(){ return {}; });
                if (!cleanupResp.ok || !cleanupData.ok) {
                  console.warn('[PhotoWall] cleanup failed for', entry.uploadId, cleanupData);
                } else {
                  cleanupOk = true;
                }
              } catch (e) {
                console.warn('[PhotoWall] cleanup error for', entry.uploadId, e);
              } finally {
                if (_cleanupInProgress[entry.uploadId] === cleanupToken) delete _cleanupInProgress[entry.uploadId];
                if (!cleanupOk) {
                  entry.lastQueriedAt = now;
                  remaining.push(entry);
                }
              }
            }
            continue; // 不加入 remaining
          } else if (resp.ok && data.status === 'processing') {
            // 仍在处理，保留记录
            remaining.push(entry);
          } else {
            // 网络错误或未知状态，保留记录
            remaining.push(entry);
          }
        } catch (err) {
          // 网络错误，保留记录，不删除 Storage
          remaining.push(entry);
        } finally {
          clearTimeout(timeoutId);
          if (_reconcileLocks[entry.uploadId] === reconcileToken) delete _reconcileLocks[entry.uploadId];
        }
      }

      // P5: 保存低频率重试队列，限制大小
      commitQueue('xtj_photo_upload_lowfreq',lowFreqSnapshot,lowFreqQueue);
      commitQueue('xtj_photo_upload_pending',snapshot,remaining);
      if (reconciled > 0 && typeof window.initPhotoWall === 'function') {
        window.initPhotoWall(true).catch(function() {});
      }
    } catch (e) {
      console.warn('[PhotoWall] reconcile pending uploads failed', e);
    }
  };

  // P5: 低频率重试队列检查 — 每 30 分钟处理一次
  var _lowFreqLocks = window._photoLowFreqLocks = window._photoLowFreqLocks || {};
  window.recheckLowFreqPhotoQueue = async function() {
    try {
      var identity=photoIdentity(), snapshot=queueSnapshot('xtj_photo_upload_lowfreq');
      var lowFreq = readJson('xtj_photo_upload_lowfreq', []);
      if (!lowFreq.length) return;
      var now = Date.now();
      var remaining = [];
      for (var i = 0; i < lowFreq.length; i++) {
        var entry = lowFreq[i];
        if (!entry || !entry.uploadId) continue;
        if (!photoIdentityCurrent(identity)||(entry.owner&&entry.owner!==identity.owner)){remaining.push(entry);continue;}
        if (entry.lastLowFreqCheckAt && (now - entry.lastLowFreqCheckAt) < 24 * 60 * 60 * 1000) {
          remaining.push(entry);
          continue;
        }
        if (_lowFreqLocks[entry.uploadId]) {
          remaining.push(entry);
          continue;
        }
        var lowFreqToken = 'lowfreq_' + Date.now() + '_' + Math.random().toString(36).slice(2);
        _lowFreqLocks[entry.uploadId] = lowFreqToken;
        entry.lastLowFreqCheckAt = now;
        var keepEntry = true;
        var refreshPhotoWall = false;
        var controller = null;
        var timeoutId = null;
        try {
          controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
          timeoutId = controller ? setTimeout(function() { controller.abort(); }, 15000) : null;
          var authHeaders = typeof window.getUserAuthHeaders === 'function' ? await window.getUserAuthHeaders() : {};
          var resp = await photoFetch(apiUrl('/api/photo/status'), {
            method: 'POST',
            authIdentity: identity,
          headers: Object.assign({ 'Content-Type': 'application/json' }, authHeaders || {}),
            body: JSON.stringify({ upload_id: entry.uploadId }),
            signal: controller ? controller.signal : undefined
          });
          var data = await resp.json().catch(function(){ return {}; });
          if (resp.ok && data && data.status === 'committed') {
            keepEntry = false;
            refreshPhotoWall = true;
          } else if (resp.ok && data && (data.status === 'failed' || data.status === 'not_found')) {
            if (!entry.path) {
              keepEntry = false;
            } else {
              var cleanupController = typeof AbortController !== 'undefined' ? new AbortController() : null;
              var cleanupTimeoutId = cleanupController ? setTimeout(function() { cleanupController.abort(); }, 15000) : null;
              try {
                var cleanupAuthHeaders = typeof window.getUserAuthHeaders === 'function' ? await window.getUserAuthHeaders() : {};
                var cleanupResp = await photoFetch(apiUrl('/api/photo/cleanup'), {
                  method: 'POST',
                  authIdentity: identity,
                  headers: Object.assign({ 'Content-Type': 'application/json' }, cleanupAuthHeaders || {}),
                  body: JSON.stringify({ path: entry.path, upload_id: entry.uploadId }),
                  signal: cleanupController ? cleanupController.signal : undefined
                });
                var cleanupData = await cleanupResp.json().catch(function(){ return {}; });
                if ((cleanupResp.ok && cleanupData && cleanupData.ok === true) || cleanupResp.status === 400 || cleanupResp.status === 403 || (entry.createdAt && (now - entry.createdAt) > 14 * 24 * 60 * 60 * 1000)) keepEntry = false;
              } finally {
                if (cleanupTimeoutId) clearTimeout(cleanupTimeoutId);
              }
            }
          } else if (resp.ok && data && data.status === 'processing') {
            keepEntry = true;
          }
        } catch (_) {
          keepEntry = true;
        } finally {
          if (timeoutId) clearTimeout(timeoutId);
          if (_lowFreqLocks[entry.uploadId] === lowFreqToken) delete _lowFreqLocks[entry.uploadId];
        }
        if (keepEntry) remaining.push(entry);
        if (refreshPhotoWall && typeof window.initPhotoWall === 'function') {
          window.initPhotoWall(true).catch(function() {});
        }
      }
      commitQueue('xtj_photo_upload_lowfreq',snapshot,remaining);
    } catch (e) {
      console.warn('[PhotoWall] recheckLowFreqPhotoQueue failed', e);
    }
  };
  // 每 30 分钟执行一次低频率重试；无登录态时跳过本次（避免以失效 token 空转）
  // ★ 2026-09-24 修复：原实现访客/登出态首个 tick 即 clearInterval 永久销毁轮询，
  //   同一页面之后登录的用户也不再处理 7 天过期清理队列；改为跳过本 tick。
  var _lowFreqIntervalId = setInterval(function() {
    if (!getCurrentUser()) {
      return;
    }
    window.recheckLowFreqPhotoQueue();
  }, 30 * 60 * 1000);

  // ★ 绑定 reconcile 触发时机
  (function() {
    // 页面启动
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function() {
        setTimeout(function() { window.reconcilePendingPhotoUploads(); }, 2000);
      }, { once: true });
    } else {
      setTimeout(function() { window.reconcilePendingPhotoUploads(); }, 2000);
    }
    // online / pageshow / visibilitychange
    window.addEventListener('online', function() { window.reconcilePendingPhotoUploads(); });
    window.addEventListener('pageshow', function() { window.reconcilePendingPhotoUploads(); });
    document.addEventListener('visibilitychange', function() {
      if (!document.hidden) window.reconcilePendingPhotoUploads();
    });
  })();

  function readJson(key, fallback) {
    try {
      var raw = window.safeStorage.get(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) { return fallback; }
  }

  function writeJson(key, value) {
    try { window.safeStorage.set(key, JSON.stringify(value)); } catch (_) {}
  }

  function uploadBatchPercent(processed, total){
    return total > 0 ? Math.round((processed / total) * 100) : 100;
  }

  var _uploadProgressRaf = 0;
  var _uploadProgressArgs = null;
  function flushUploadBatchProgress(){
    _uploadProgressRaf = 0;
    var a = _uploadProgressArgs;
    if (!a) return;
    _uploadProgressArgs = null;
    applyUploadBatchProgress(a[0], a[1], a[2], a[3], a[4]);
  }
  function updateUploadBatchProgress(processed, total, success, failed, prefix){
    var isTerminal = processed === total || state.cancelRequested;
    if (isTerminal || typeof requestAnimationFrame !== 'function') {
      if (_uploadProgressRaf) { cancelAnimationFrame(_uploadProgressRaf); _uploadProgressRaf = 0; }
      _uploadProgressArgs = null;
      applyUploadBatchProgress(processed, total, success, failed, prefix);
      return;
    }
    _uploadProgressArgs = [processed, total, success, failed, prefix];
    if (!_uploadProgressRaf) _uploadProgressRaf = requestAnimationFrame(flushUploadBatchProgress);
  }
  function applyUploadBatchProgress(processed, total, success, failed, prefix){
    var skipped = (state.skippedFiles || []).length;
    var pct = uploadBatchPercent(processed, total);
    var jobs = state.batchJobs || [];
    if (jobs.length === total) {
      var totalBytes = 0, doneBytes = 0;
      jobs.forEach(function(job){
        var bytes = Math.max(1, Number(job.file && job.file.size) || 1);
        totalBytes += bytes;
        doneBytes += bytes * (job.succeeded || job.status === 'failed' || job.status === 'cancelled' ? 1 : (job.progress || 0));
      });
      pct = totalBytes ? Math.round(doneBytes / totalBytes * 100) : pct;
    }
    var text = '已完成 ' + processed + ' / ' + total + ' 张';
    setProgress(text, pct);
    var active = jobs.filter(function(job){ return job.status === 'running'; });
    var phase = state.cancelRequested ? 'cancelling' :
      (processed === total ? (failed ? 'partial' : 'complete') :
        (active.some(function(job){ return job.phase === 'uploading'; }) ? 'uploading' :
          (active.some(function(job){ return job.phase === 'storing' || job.phase === 'saving'; }) ? 'saving' : 'preparing')));
    var overlay = byId('pwUploadProgressOverlay');
    if (overlay) overlay.dataset.phase = phase;
    var stageEl = byId('pwUploadProgressStage');
    if (stageEl) stageEl.textContent = ({ preparing:'正在上传照片…', uploading:'正在上传照片…',
      saving:'正在上传照片…', complete:'照片已上传', partial:'部分照片未完成', cancelling:'正在取消' })[phase];
    var bytesEl = byId('pwUploadProgressBytes');
    if (bytesEl) {
      var sent = 0, size = 0;
      jobs.forEach(function(job){ size += Number(job.file && job.file.size) || 0; sent += job.sentBytes || 0; });
      function formatBytes(bytes){ return bytes >= 1024 * 1024 ? (bytes / 1024 / 1024).toFixed(1) + ' MB' : Math.round(bytes / 1024) + ' KB'; }
      bytesEl.textContent = '已传 ' + formatBytes(sent) + ' / ' + formatBytes(size);
    }
    var processedEl = byId('pwUploadProgressProcessed');
    var okEl = byId('pwUploadProgressOk');
    var failEl = byId('pwUploadProgressFail');
    var skipEl = byId('pwUploadProgressSkip');
    var statsEl = byId('pwUploadProgressStats');
    if (statsEl && processedEl && okEl && failEl) {
      processedEl.textContent = String(processed);
      okEl.textContent = String(success);
      failEl.textContent = String(failed);
      if (skipEl) skipEl.textContent = String(skipped || 0);
      statsEl.hidden = false;
    }
  }

  function safeFileName(file, fallbackExt, uploadId){
    var name = String(file && file.name || 'media');
    var extMatch = name.match(/\.[a-z0-9]{1,8}$/i);
    var ext = extMatch ? extMatch[0].toLowerCase() : (fallbackExt || '');
    var base = extMatch ? name.slice(0, -ext.length) : name;
    if (base.normalize) base = base.normalize('NFKD');
    base = base.replace(/[^\w\-]+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48);
    if (!base) base = 'media';
    var ownerPrefix = String(uploadId || '').replace(/[^a-z0-9_\-]/gi, '').slice(0, 64);
    return (ownerPrefix ? ownerPrefix + '_' : '') + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '_' + base + ext;
  }

  function inferExt(file){
    var type = String(file && file.type || '').toLowerCase();
    if (type === 'image/png') return '.png';
    if (type === 'image/webp') return '.webp';
    if (type === 'image/gif') return '.gif';
    if (type.indexOf('jpeg') >= 0 || type === 'image/jpg') return '.jpg';
    return '';
  }

  // Send the untouched File through the authenticated upload API. XHR exposes
  // real transmitted bytes; server storage and record saving are separate stages.
  async function uploadPhotoToStorage(path, file, type, signal, onProgress, identity) {
    identity=identity||state.identity||photoIdentity();
    assertPhotoIdentity(identity);
    var authHeaders = (typeof window.getUserAuthHeaders === 'function') ? window.getUserAuthHeaders() : {};
    var headers = Object.assign({}, await Promise.resolve(authHeaders), { 'Content-Type': 'application/octet-stream' });
    assertPhotoIdentity(identity);
    var qs = 'path=' + encodeURIComponent(path) + '&mime_type=' + encodeURIComponent(type || 'image/jpeg');
    var url = apiUrl('/api/photo/upload') + '?' + qs;
    var resp;
    if (typeof XMLHttpRequest === 'function') {
      var sendUploadXhr = function(reqHeaders){
        return new Promise(function(resolve, reject){
          var xhr = new XMLHttpRequest(), settled = false;
          function finish(error, response){
            if (settled) return;
            settled = true;
            if (signal) signal.removeEventListener('abort', abort);
            xhr.upload.onprogress = xhr.upload.onload = null;
            xhr.onload = xhr.onerror = xhr.onabort = xhr.ontimeout = null;
            if (error) reject(error); else resolve(response);
          }
          function abort(){ xhr.abort(); finish(createPhotoUploadError('cancelled')); }
          xhr.open('POST', url, true);
          xhr.withCredentials = true;
          xhr.timeout = 10 * 60 * 1000;
          Object.keys(reqHeaders).forEach(function(key){ xhr.setRequestHeader(key, reqHeaders[key]); });
          xhr.upload.onprogress = function(event){
            if (!photoIdentityCurrent(identity)){ abort(); return; }
            if (!event.lengthComputable || settled) return;
            if (onProgress) onProgress(Math.min(file.size, event.loaded), event.loaded >= event.total);
          };
          xhr.upload.onload = function(){ if (!settled && onProgress) onProgress(file.size, true); };
          xhr.onload = function(){
            try { assertPhotoIdentity(identity); } catch(error) { finish(error); return; }
            var status = xhr.status, body = xhr.responseText;
            finish(null, { ok:status >= 200 && status < 300, status:status,
              json:function(){ return Promise.resolve().then(function(){ return JSON.parse(body); }); } });
          };
          xhr.onerror = function(){ finish(createPhotoUploadError('network_error')); };
          xhr.ontimeout = function(){ finish(createPhotoUploadError('timeout')); };
          xhr.onabort = function(){ finish(createPhotoUploadError('cancelled')); };
          if (signal && signal.aborted) { abort(); return; }
          if (signal) signal.addEventListener('abort', abort, { once:true });
          xhr.send(file);
        });
      };
      resp = await sendUploadXhr(headers);
      if (resp && resp.status === 401 && typeof window.refreshUserToken === 'function' && !(signal && signal.aborted)) {
        var refreshed = false;
        try { refreshed = !!(await window.refreshUserToken(true)); } catch (_) { refreshed = false; }
        assertPhotoIdentity(identity);
        if (refreshed) {
          var freshAuth = (typeof window.getUserAuthHeaders === 'function') ? await Promise.resolve(window.getUserAuthHeaders()) : {};
          assertPhotoIdentity(identity);
          headers = Object.assign({}, freshAuth, { 'Content-Type': 'application/octet-stream' });
          resp = await sendUploadXhr(headers);
        }
      }
    } else {
      resp = await photoFetch(url, { method:'POST', headers:headers, body:file, signal:signal || undefined, authIdentity:identity });
    }
    var data = await resp.json().catch(function () { return {}; });
    assertPhotoIdentity(identity);
    if (!resp.ok || !data.ok || !data.public_url) {
      var err = new Error((data && data.error) || '图片上传失败');
      err.status = resp.status;
      err.serverCode = data && data.code;
      err.photoUploadStage = 'storage';
      throw err;
    }
    if (onProgress) onProgress(file.size, true);
    return data.public_url;
  }

  function revoke(listName){
    var list = state[listName];
    if (!Array.isArray(list)) return;
    while (list.length) {
      try { URL.revokeObjectURL(list.pop()); } catch (_) {}
    }
  }

  function focusUploadButton(){
    var trigger = byId('photoUploadBtn');
    if (trigger && typeof trigger.focus === 'function') trigger.focus();
  }

  function closeSheet(options){
    if (options && typeof options.preventDefault === 'function') options = {};
    options = options || {};
    var sheet = byId('pwUploadSheet');
    if (!sheet) return;
    if (state.uploading && !options.force) return;
    if (!options.force && !sheet.classList.contains('active')) return;
    sheet.classList.remove('active');
    sheet.inert = true;
    sheet.setAttribute('aria-hidden', 'true');
    if (window.__xtjSyncFocusSurfaces) window.__xtjSyncFocusSurfaces();
    
    if (!options.force) {
      revoke('photoUrls');
      state.photoFiles = [];
      state.photoCaptions.clear();
      state.skippedFiles = [];
      var grid = byId('pwUploadSheetGrid');
      if (grid) grid.innerHTML = '';
      var input = byId('photoFileInput');
      if (input) input.value = '';
      var title = byId('pwUploadSheetTitle');
      if (title) title.textContent = '选择照片';
      var subtitle = byId('pwUploadSheetMeta');
      if (subtitle) subtitle.textContent = '最多 ' + MAX_BATCH_COUNT + ' 张图片，单张不超过 50MB';
      var skipMeta = byId('pwUploadSheetSkipped');
      if (skipMeta) { skipMeta.style.display = 'none'; skipMeta.textContent = ''; }
      if (!options.preserveResult) setUploadResult('', false);
    } else {
      // force 分支（如开始上传时）也要回收预览 URL，避免 Blob 内存泄漏
      revoke('photoUrls');
    }
    
    if (options.restoreFocus !== false) focusUploadButton();
  }

  function setUploadResult(message, s, detailMsg){
    var result = byId('pwUploadResult');
    if (!result) return;
    var titleEl = byId('pwUploadResultTitle');
    var detailEl = byId('pwUploadResultDetail');
    // 兼容布尔(旧)与状态串('success'/'partial'/'error'，新)：内部统一转成一次 setUploadResultState，
    // 避免调用方再单独调一次造成二次渲染/成功庆祝触发两次。
    var state = typeof s === 'boolean' ? (s ? 'error' : 'success') : (s || 'success');
    if (!titleEl || !detailEl) {
      result.textContent = message || '';
      result.hidden = !message;
      result.classList.toggle('is-error', state === 'error');
      if (result.dataset) result.dataset.state = !message ? 'idle' : (state === 'cancelled' || state === 'pending' ? 'partial' : state);
      return;
    }
    setUploadResultState(detailMsg || message, state);
  }

  function setUploadResultState(message, s){
    var result = byId('pwUploadResult');
    if (!result) return;
    var titleEl = byId('pwUploadResultTitle');
    var detailEl = byId('pwUploadResultDetail');
    var closeBtn = byId('pwUploadResultClose');
    var actionsEl = byId('pwUploadResultActions');
    var retryBtn = byId('pwUploadResultRetry');
    var text = String(message || '');
    if (!text) {
      result.hidden = true;
      result.dataset.state = 'idle';
      if (titleEl) titleEl.textContent = '';
      if (detailEl) detailEl.textContent = '';
      if (closeBtn) closeBtn.hidden = true;
      if (actionsEl) actionsEl.hidden = true;
      if (retryBtn) retryBtn.hidden = true;
      return;
    }
    result.hidden = false;
    s = s || 'success';
    // 取消沿用 partial 的警示色，但单独显示准确标题，避免零成功时宣称“部分上传成功”。
    result.dataset.state = s === 'cancelled' || s === 'pending' ? 'partial' : s;
    var titleMap = { success: '上传成功', partial: '部分完成', pending: '正在确认上传结果', cancelled: '上传已取消', error: '上传失败' };
    if (titleEl) titleEl.textContent = titleMap[s] || titleMap.success;
    var parts = text.split(/\n|[。;；]/).map(function(p){ return p.trim(); }).filter(Boolean);
    if (detailEl) detailEl.textContent = parts.length > 1 ? parts.join('\n') : text;
    if (actionsEl) actionsEl.hidden = (s === 'success');
    if (retryBtn) { retryBtn.hidden = !(s === 'partial' || s === 'error' || s === 'pending'); retryBtn.textContent = s === 'pending' ? '确认上传结果' : '重试失败项'; }
    if (closeBtn) closeBtn.hidden = false;
    if (s === 'error' || s === 'partial') {
      try {
        var firstLine = parts.length ? parts[0] : text;
        toast((titleMap[s] || '上传异常') + '：' + firstLine.slice(0, 60));
      } catch (_) {}
      try {
        if (typeof result.scrollIntoView === 'function') {
          result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      } catch (_) {}
    }
  }

  function clearUploadResult(){ setUploadResult(''); }

  function bindUploadResultActions(){
    var closeBtn = byId('pwUploadResultClose');
    if (closeBtn && !closeBtn.__xtjBound) {
      closeBtn.__xtjBound = true;
      closeBtn.addEventListener('click', function(){ clearUploadResult(); focusUploadButton(); });
    }
    var actionsEl = byId('pwUploadResultActions');
    if (actionsEl && !actionsEl.__xtjBound) {
      actionsEl.__xtjBound = true;
      actionsEl.addEventListener('click', function(event){
        var btn = event.target.closest && event.target.closest('[data-action]');
        if (!btn) return;
        var action = btn.dataset.action;
        if (action === 'refresh-photos') {
          try { window.dispatchEvent(new CustomEvent('xtj:photo-result-refresh', { bubbles: true })); } catch (_) {}
          if (typeof window.loadPhotoWallData === 'function') { try { window.loadPhotoWallData(true); } catch (_) {} }
        } else if (action === 'retry-failed') {
          retryFailedUploads();
        }
      });
    }
  }

  function classifyFiles(files, existingFiles){
    var accepted = [];
    var skipped = [];
    var existingList = Array.isArray(existingFiles) ? existingFiles : [];
    var existingCount = existingList.length;
    var existingSigs = new Set(existingList.map(function(f){ return f.name + '|' + f.size + '|' + f.lastModified; }));
    var totalBytes = existingList.reduce(function(sum, f){ return sum + (Number(f && f.size) || 0); }, 0);
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      if (needsPhotoConversion(f)) { skipped.push({ file: f, reason: '暂不支持 HEIC/HEIF/TIFF，请转换为 JPG 或 PNG' }); continue; }
      if (!isPhotoWallImage(f)) { skipped.push({ file: f, reason: '文件类型不支持' }); continue; }
      var size = Number(f.size) || 0;
      if (size > MAX_PHOTO_UPLOAD_BYTES) { skipped.push({ file: f, reason: '超过单张 50MB 限制' }); continue; }
      var sig = f.name + '|' + f.size + '|' + f.lastModified;
      if (existingSigs.has(sig)) continue;
      if (existingCount + accepted.length >= MAX_BATCH_COUNT) { skipped.push({ file: f, reason: '超过每批 12 张限制' }); continue; }
      if (totalBytes + size > MAX_BATCH_BYTES) { skipped.push({ file: f, reason: '超过每批 120MB 总大小' }); continue; }
      existingSigs.add(sig);
      accepted.push(f);
      totalBytes += size;
    }
    return { accepted: accepted, skipped: skipped };
  }

  function updateSelectedPhotos(){
    var files = state.photoFiles, skipped = state.skippedFiles;
    var meta = byId('pwUploadSheetMeta'), count = byId('pwUploadSheetCount'), start = byId('pwStartUploadBtn');
    var sizeMb = files.reduce(function(sum,file){ return sum + file.size; },0) / 1024 / 1024;
    if (meta) meta.textContent = files.length + ' 张 · ' + sizeMb.toFixed(1) + ' MB · 原图上传' +
      (skipped.length ? ' 已跳过 ' + skipped.length + ' 个不支持或超限文件。' : '');
    if (count) count.textContent = files.length + ' 张照片';
    if (start) start.disabled = !files.length;
    var grid = byId('pwUploadSheetGrid');
    if (grid) {
      Array.from(grid.querySelectorAll('.pw-upload-sheet-thumb')).forEach(function(item,index){
        var button = item.querySelector('.pw-upload-remove');
        if (button) button.setAttribute('aria-label','移除第 ' + (index+1) + ' 张照片：' + button.dataset.fileName);
      });
      if (!files.length) { var empty=document.createElement('p');empty.className='pw-upload-selection-empty';empty.textContent='还没有选择照片，点击重新选择添加。';grid.replaceChildren(empty); }
    }
  }

  // <sheet-thumbs> preview-only: nothing here touches the bytes that are uploaded.
  // Showing the selected originals directly makes the browser decode every full-size photo (a 12-photo batch of
  // phone shots is hundreds of MB of pixels) just to paint small squares. Decode one at a time at thumbnail size
  // instead; the original blob stays the fallback when the browser cannot downscale.
  var thumbQueues = [Promise.resolve(), Promise.resolve()];
  var thumbQueueIdx = 0;
  function setSheetUrl(file, img, url){
    var at = state.photoFiles.indexOf(file);
    if (at < 0) { try { URL.revokeObjectURL(url); } catch (_) {} return; }
    state.photoUrls[at] = url;
    img.src = url;
    img.style.opacity = '1';
  }
  function showSheetThumb(file, img){
    img.style.opacity = '0';
    img.style.transition = 'opacity 180ms ease';
    var lane = thumbQueueIdx++ % thumbQueues.length;
    thumbQueues[lane] = thumbQueues[lane].then(function(){
      if (state.photoFiles.indexOf(file) < 0) return;
      var fallback = function(){ setSheetUrl(file, img, URL.createObjectURL(file)); };
      if (typeof createImageBitmap !== 'function' || typeof document.createElement !== 'function') return fallback();
      return createImageBitmap(file, { resizeWidth: 480, resizeQuality: 'medium', imageOrientation: 'from-image' }).then(function(bitmap){
        var canvas = document.createElement('canvas');
        canvas.width = bitmap.width; canvas.height = bitmap.height;
        canvas.getContext('2d').drawImage(bitmap, 0, 0);
        if (bitmap.close) bitmap.close();
        return new Promise(function(resolve){ canvas.toBlob(resolve, 'image/webp', 0.8); });
      }).then(function(blob){
        if (!blob) return fallback();
        setSheetUrl(file, img, URL.createObjectURL(blob));
      }).catch(fallback);
    }).catch(function(){});
  }

  function appendSheetFileRow(grid, file){
    state.photoUrls.push('');
    var item = document.createElement('div');
    item.className = 'pw-upload-sheet-thumb';
    var img = document.createElement('img');
    img.alt = ''; img.decoding = 'async';
    img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;background:rgba(128,148,140,.12);';
    showSheetThumb(file, img);
    item.appendChild(img);
    var remove = document.createElement('button');
    remove.type='button';remove.className='pw-upload-remove';remove.dataset.fileName=file.name;
    remove.innerHTML='<span aria-hidden="true">×</span>';
    remove.addEventListener('click',function(event){
      event.preventDefault();event.stopPropagation();
      if (state.uploading) return;
      var selected=state.photoFiles.indexOf(file);
      if (selected<0) return;
      state.photoFiles.splice(selected,1);
      var oldUrl=state.photoUrls.splice(selected,1)[0];if (oldUrl) URL.revokeObjectURL(oldUrl);
      item.remove();updateSelectedPhotos();
      var buttons=grid.querySelectorAll('.pw-upload-remove');
      var next=buttons[Math.min(selected,buttons.length-1)] || byId('pwUploadReselectBtn');
      if (next) next.focus();
      if (!state.photoFiles.length) { var input=byId('photoFileInput');if(input) input.value=''; }
    });
    item.appendChild(remove);
    var caption = document.createElement('textarea');
    caption.className = 'pw-photo-caption'; caption.maxLength = 1000; caption.rows = 3;
    caption.placeholder = '写下这张照片的故事…';
    caption.setAttribute('aria-label', '照片说明：' + file.name);
    caption.addEventListener('input', function(){ state.photoCaptions.set(file, caption.value); });
    item.appendChild(caption);
    grid.appendChild(item);
  }

  // </sheet-thumbs>

  function openSheet(files, skipped, append){
    var sheet = byId('pwUploadSheet');
    var grid = byId('pwUploadSheetGrid');
    var title = byId('pwUploadSheetTitle');
    var meta = byId('pwUploadSheetMeta');
    var count = byId('pwUploadSheetCount');
    var skipMeta = byId('pwUploadSheetSkipped');
    if (!sheet || !grid) { toast('上传面板未加载，请刷新页面'); return; }
    if (append && sheet.classList.contains('active') && state.photoFiles.length) {
      var existing = new Set(state.photoFiles.map(function(f){ return f.name + '|' + f.size + '|' + f.lastModified; }));
      var added = 0;
      files.forEach(function(file){
        var sig = file.name + '|' + file.size + '|' + file.lastModified;
        if (existing.has(sig)) return;
        existing.add(sig);
        state.photoFiles.push(file);
        appendSheetFileRow(grid, file);
        added++;
      });
      if (skipped && skipped.length) state.skippedFiles = (state.skippedFiles || []).concat(skipped);
      updateSelectedPhotos();
      if (skipMeta && state.skippedFiles.length) {
        skipMeta.style.display = '';
        skipMeta.hidden = false;
        skipMeta.textContent = '跳过 ' + state.skippedFiles.length + ' 个：' + state.skippedFiles.slice(0, 3).map(function(s){ return (s.file && s.file.name ? s.file.name : '文件') + '（' + s.reason + '）'; }).join('；') + (state.skippedFiles.length > 3 ? '…' : '');
      }
      if (!added && !((skipped || []).length)) toast('这些照片已在列表中');
      return;
    }
    revoke('photoUrls');
    state.photoFiles = files.slice();
    state.photoCaptions = new Map();
    state.skippedFiles = (skipped || []).slice();
    grid.innerHTML = '';
    files.forEach(function(file){ appendSheetFileRow(grid, file); });
    if (title) title.textContent = '上传照片';
    updateSelectedPhotos();
    if (skipMeta) {
      if (skipped && skipped.length) {
        skipMeta.style.display = '';
        skipMeta.hidden = false;
        skipMeta.textContent = '跳过 ' + skipped.length + ' 个：' + skipped.slice(0, 3).map(function(s){ return (s.file && s.file.name ? s.file.name : '文件') + '（' + s.reason + '）'; }).join('；') + (skipped.length > 3 ? '…' : '');
      } else { skipMeta.style.display = 'none'; skipMeta.hidden = true; skipMeta.textContent = ''; }
    }
    sheet.classList.add('active');
    sheet.inert = false;
    sheet.setAttribute('aria-hidden', 'false');
    if (window.__xtjSyncFocusSurfaces) window.__xtjSyncFocusSurfaces();
    setUploadResult('');
    var firstControl = byId('pwUploadReselectBtn') || byId('pwStartUploadBtn') || byId('pwUploadSheetClose');
    if (firstControl && typeof firstControl.focus === 'function') firstControl.focus();
  }

  function setProgress(text, pct){
    var overlay = byId('pwUploadProgressOverlay');
    if (!overlay) return;
    var textEl = byId('pwUploadProgressText');
    var statusEl = byId('pwUploadProgressStatus');
    var trackEl = byId('pwUploadProgressTrack');
    var fillEl = byId('pwUploadProgressFill');
    var stageEl = byId('pwUploadProgressStage');
    var cancelBtn = byId('pwUploadProgressCancel');
    // ★ 修复：pwUploadProgressPct（统计行"进度 X%"）此前从未被更新，恒显示 0%
    var pctEl = byId('pwUploadProgressPct');
    var garden = byId('pwUploadGarden');
    if (garden) garden.classList.toggle('is-growing', !!text);
    if (!text) {
      overlay.style.display = 'none';
      overlay.classList.remove('upload-overlay-visible');
      overlay.setAttribute('aria-hidden', 'true');
      if (trackEl) trackEl.hidden = true;
      if (fillEl) fillEl.style.transform = 'scaleX(0)';
      if (cancelBtn) cancelBtn.hidden = true;
      if (pctEl) pctEl.textContent = '0%';
      return;
    }
    overlay.style.display = 'flex';
    overlay.classList.add('upload-overlay-visible');
    overlay.setAttribute('aria-hidden', 'false');
    if (textEl) textEl.textContent = text || '';
    if (statusEl) statusEl.textContent = '';
    if (pctEl) pctEl.textContent = (typeof pct === 'number') ? Math.round(pct) + '%' : '0%';
    if (trackEl) { trackEl.hidden = !(typeof pct === 'number'); trackEl.setAttribute('aria-valuenow', String(Math.round(pct || 0))); }
    if (fillEl && typeof pct === 'number') fillEl.style.transform = 'scaleX(' + Math.max(0, Math.min(1, pct / 100)) + ')';
    if (stageEl) {
      var r = (typeof pct === 'number') ? Math.round(pct) : -1;
      stageEl.textContent = state.cancelRequested ? '正在取消' : '正在上传照片…';
    }
    if (cancelBtn) cancelBtn.hidden = false;
  }

  function handlePhotoSelection(event){
    var input = event && event.target;
    var append = !!state.appendNextSelection;
    state.appendNextSelection = false;
    var files = input && input.files ? Array.prototype.slice.call(input.files) : [];
    var sheet = byId('pwUploadSheet');
    var existingForAppend = (append && sheet && sheet.classList.contains('active') && state.photoFiles.length) ? state.photoFiles : null;
    var c = classifyFiles(files, existingForAppend);
    if (!c.accepted.length) {
      if (c.skipped.length) {
        if (existingForAppend) openSheet([], c.skipped, true);
        toast('没有可上传的图片：' + c.skipped[0].reason);
      } else if (existingForAppend && files.length) {
        toast('这些照片已在列表中');
      } else {
        toast('请选择照片');
      }
      return;
    }
    openSheet(c.accepted, c.skipped, append);
  }

  // Original bytes are never resized or re-encoded. Check uncommon formats against
  // this browser before uploading, so unsupported HEIC/TIFF cannot become broken tiles.
  function preprocessImageFile(file, signal){
    if (/^image\/(jpeg|png|webp|gif|avif)$/i.test(file.type || '')) return Promise.resolve(file);
    if (signal && signal.aborted) return Promise.reject(createPhotoUploadError('cancelled'));
    return new Promise(function(resolve, reject){
      var url = URL.createObjectURL(file);
      var img = new Image();
      var settled = false;
      var timeoutId = setTimeout(function(){ finish(false); }, 10000);
      function onAbort(){ finish(false, true); }
      function finish(ok, cancelled){
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        if (signal) signal.removeEventListener('abort', onAbort);
        img.onload = null;
        img.onerror = null;
        img.removeAttribute('src');
        URL.revokeObjectURL(url);
        if (ok) resolve(file);
        else reject(createPhotoUploadError(cancelled ? 'cancelled' : 'unsupported_type'));
      }
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      img.onload = function(){ finish(img.naturalWidth > 0); };
      img.onerror = function(){ finish(false); };
      img.src = url;
    });
  }

  async function uploadOnePhotoWallFile(job, signal){
    var identity=job.identity||state.identity||photoIdentity();
    job.identity=identity;assertPhotoIdentity(identity);
    var file = job.file;
    var uploadId = job.uploadId;
    if (state.cancelRequested || (signal && signal.aborted)) throw createPhotoUploadError('cancelled');
    if (!isPhotoWallImage(file)) throw createPhotoUploadError('unsupported_type');
    if (!Number.isFinite(Number(file.size)) || Number(file.size) > MAX_PHOTO_UPLOAD_BYTES) throw createPhotoUploadError('file_too_large');
    var path = 'photos/' + safeFileName(file, inferExt(file), uploadId);
    var uploadFile = file;
    job.phase = 'preparing';
    if (job.onProgress) job.onProgress();
    var type = photoMime(file) || 'image/jpeg';
    uploadFile = await preprocessImageFile(file, signal);
    assertPhotoIdentity(identity);
    if (state.cancelRequested || (signal && signal.aborted)) throw createPhotoUploadError('cancelled');
    var publicUrl;
    try {
      job.storagePath = path;
      job.phase = 'uploading';
      if (job.onProgress) job.onProgress();
      publicUrl = await uploadPhotoToStorage(path, uploadFile, type, signal, function(bytes, sent){
        job.sentBytes = bytes;
        job.progress = .88 * (bytes / Math.max(1, uploadFile.size));
        job.phase = sent ? 'storing' : 'uploading';
        if (photoIdentityCurrent(identity)&&job.onProgress) job.onProgress();
      }, identity);
      job.progress = 0.94;
      job.phase = 'saving';
      if (job.onProgress) job.onProgress();
    } catch (storageError) {
      // The browser may abort after sending the body while the server is still
      // storing it. Reconcile this known path on resume instead of losing it.
      var uncertain = storageError.photoUploadCode === 'timeout' || storageError.photoUploadCode === 'network_error' || storageError.name === 'AbortError';
      if (uncertain || storageError.photoUploadCode === 'identity_changed' || state.cancelRequested || (signal && signal.aborted))
        savePendingPhotoUpload({uploadId:uploadId,path:path,fileName:file.name,fileSize:file.size,mimeType:type,owner:identity.owner});
      else
        job.storagePath = '';
      storageError.photoUploadStage = uncertain ? 'pending' : 'storage';
      if(uncertain)storageError._pendingRetry = true;
      throw storageError;
    }
    if (state.cancelRequested || (signal && signal.aborted)) {
      // 取消上传：必须走后端 /api/photo/cleanup 校验路径归属，禁止前端 anon key 直删 Storage
      var cancelClean = await cleanupStorage(path, uploadId, {identity:identity});
      if (cancelClean && cancelClean.ok) job.storagePath = '';
      throw createPhotoUploadError('cancelled');
    }
    var cleanupAfterCreateOptions = {
      identity: identity,
      serverOnly: true,
      pendingInfo: { uploadId: uploadId, path: path, publicUrl: publicUrl, fileName: file.name, fileSize: file.size, mimeType: type, owner: identity.owner }
    };
    var authHeaders = (typeof window.getUserAuthHeaders === 'function')
      ? window.getUserAuthHeaders()
      : null;
    var headers = await Promise.resolve(authHeaders);
    assertPhotoIdentity(identity);
    var controller = new AbortController();
    var timeoutTimer = setTimeout(function() { controller.abort(); }, PHOTO_UPLOAD_TIMEOUT_MS);
    var timedOut = false;
    var onAbort = function(){ controller.abort(); };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    var createRes;
    try {
      createRes = await photoFetch(apiUrl('/api/photo/create'), {
        method: 'POST',
        authIdentity: identity,
        headers: buildPhotoCreateHeaders(headers),
        body: JSON.stringify({
          media_url: publicUrl,
          upload_id: uploadId,
          file_size: uploadFile.size || file.size || 0,
          original_size: file.size || 0,
          mime_type: type,
          caption: job.caption || ''
        }),
        signal: controller.signal
      });
    } catch (fetchError) {
      clearTimeout(timeoutTimer);
      timedOut = fetchError.name === 'AbortError';
      if (state.cancelRequested || (signal && signal.aborted)) {
        var abortCreateClean = await cleanupStorage(path, uploadId, cleanupAfterCreateOptions);
        if (abortCreateClean && abortCreateClean.ok) job.storagePath = '';
        throw createPhotoUploadError('cancelled');
      }
      if (timedOut) {
        // 超时不确定：先查询服务端是否已提交记录
        fetchError.photoUploadCode = 'timeout';
        fetchError.photoUploadStage = 'uncertain';
        try {
          var statusController = typeof AbortController !== 'undefined' ? new AbortController() : null;
          var statusTimeout = statusController ? setTimeout(function() { statusController.abort(); }, 10000) : null;
          var statusData;
          try {
            var statusRes = await photoFetch(apiUrl('/api/photo/status'), {
              method: 'POST',
              authIdentity: identity,
              headers: buildPhotoCreateHeaders(headers),
              body: JSON.stringify({ upload_id: uploadId }),
              signal: statusController ? statusController.signal : undefined
            });
            statusData = await statusRes.json().catch(function(){ return {}; });
          } finally {
            // 无论 fetch / json 解析是否抛错，都统一清理 statusTimeout
            if (statusTimeout) clearTimeout(statusTimeout);
          }
          if (statusData && statusData.status === 'committed' && statusData.data) {
            // 服务端已提交，视为成功，不删除 Storage
            return statusData.data;
          }
          if (statusData && (statusData.status === 'not_found' || statusData.status === 'failed')) {
            // A timeout can race the server's create transaction: "not_found"
            // is not proof that the request will never commit. Keep the
            // object and let the authoritative status reconciliation decide
            // later; deleting here can create an orphaned committed record.
            savePendingPhotoUpload({ uploadId: uploadId, path: path, publicUrl: publicUrl, fileName: file.name, fileSize: file.size, mimeType: type, owner: identity.owner });
            fetchError.photoUploadStage = 'pending';
            fetchError._pendingRetry = true;
            fetchError._statusWasTerminal = true;
            throw fetchError;
          }
          // ★ 状态不确定（processing / 其他），不得删除 Storage
          // 保存 pending 状态，继续查询权威结果
          savePendingPhotoUpload({ uploadId: uploadId, path: path, publicUrl: publicUrl, fileName: file.name, fileSize: file.size, mimeType: type, owner: identity.owner });
          fetchError.photoUploadStage = 'pending';
          fetchError._pendingRetry = true;
          throw fetchError;
        } catch(statusErr) {
          // ★ 状态查询失败，不得删除 Storage
          // 保存 pending 状态，稍后重试
          if (statusErr !== fetchError) {
            fetchError._statusQueryError = statusErr;
          }
          if (!fetchError._pendingRetry) {
            savePendingPhotoUpload({ uploadId: uploadId, path: path, publicUrl: publicUrl, fileName: file.name, fileSize: file.size, mimeType: type, owner: identity.owner });
            fetchError.photoUploadStage = 'pending';
            fetchError._pendingRetry = true;
          }
          throw fetchError;
        }
      } else {
        fetchError.photoUploadCode = fetchError.photoUploadCode || 'backend_unreachable';
        // A connection failure is ambiguous: the server may have committed
        // the row before the response was lost. Preserve the object and let
        // status reconciliation decide; deleting here could destroy a valid
        // photo record.
        savePendingPhotoUpload({ uploadId: uploadId, path: path, publicUrl: publicUrl, fileName: file.name, fileSize: file.size, mimeType: type, owner: identity.owner });
        fetchError.photoUploadStage = 'pending';
        fetchError._pendingRetry = true;
        throw fetchError;
      }
    } finally {
      // 显式移除 abort 监听，避免批量 signal 上残留闭包监听
      if (signal) signal.removeEventListener('abort', onAbort);
    }
    clearTimeout(timeoutTimer);
    if (!createRes.ok) {
      if (state.cancelRequested) {
        if (typeof createRes.dispose === 'function') createRes.dispose();
        var cancelCreateClean = await cleanupStorage(path, uploadId, cleanupAfterCreateOptions);
        if (cancelCreateClean && cancelCreateClean.ok) job.storagePath = '';
        throw createPhotoUploadError('cancelled');
      }
      var errBody = {};
      try { errBody = await createRes.json(); } catch (_) { errBody = {}; }
      // 瞬态 502/503/504（Supabase/Render 临时抖动或图片信息校验暂不可用）先自动静默重试 1 次（同一幂等 upload_id），
      // 避免图片已经上传成功却立刻被删掉报错。
      var transientCreate = (createRes.status === 502 || createRes.status === 503 || createRes.status === 504) && errBody.retryable !== false;
      if (transientCreate && !(signal && signal.aborted) && photoIdentityCurrent(identity)) {
        await new Promise(function(resolve) { setTimeout(resolve, 900); });
        if (!state.cancelRequested && !(signal && signal.aborted) && photoIdentityCurrent(identity)) {
          try {
            var retryRes = await photoFetch(apiUrl('/api/photo/create'), {
              method: 'POST',
              authIdentity: identity,
              headers: buildPhotoCreateHeaders(headers),
              body: JSON.stringify({
                media_url: publicUrl,
                upload_id: uploadId,
                file_size: uploadFile.size || file.size || 0,
                original_size: file.size || 0,
                mime_type: type,
                caption: job.caption || ''
              }),
              signal: signal || undefined
            });
            if (retryRes && retryRes.ok) {
              createRes = retryRes;
              errBody = null;
            } else if (retryRes) {
              createRes = retryRes;
              try { errBody = await retryRes.json(); } catch (_) { errBody = {}; }
            }
          } catch (_) {}
        }
      }
      if (!createRes.ok) {
        var recordError = new Error((errBody && errBody.error) || '创建照片记录失败');
        recordError.status = createRes.status;
        recordError.serverCode = errBody && errBody.code;
        recordError.photoUploadStage = 'record';
        var recordClean = await cleanupStorage(path, uploadId, cleanupAfterCreateOptions);
        if (recordClean && recordClean.ok) job.storagePath = '';
        throw recordError;
      }
    }
    var createData;
    try { createData = await createRes.json(); } catch (parseError) {
      savePendingPhotoUpload(cleanupAfterCreateOptions.pendingInfo);
      parseError.photoUploadStage = 'pending';parseError._pendingRetry = true;
      throw parseError;
    }
    if (!createData || !createData.data) {
      savePendingPhotoUpload(cleanupAfterCreateOptions.pendingInfo);
      var unknownResult = createPhotoUploadError('record');unknownResult.photoUploadStage='pending';unknownResult._pendingRetry=true;
      throw unknownResult;
    }
    assertPhotoIdentity(identity);
    return createData.data;
  }

  function isBusy(){
    // 统一并发守卫：上传中或重试中都视为 busy
    return !!(state.uploading || state.retrying);
  }

  function cancelCurrentUpload(){
    if (!isBusy()) return;
    state.cancelRequested = true;
    if (state.batchController) { try { state.batchController.abort(); } catch (_) {} }
  }

  function runBatch(jobs, onProgress){
    var controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    state.batchController = controller;
    var signal = controller ? controller.signal : null;
    var identity=state.identity||photoIdentity();
    var identityTimer=setInterval(function(){if(!photoIdentityCurrent(identity))cancelCurrentUpload();},200);
    var total = jobs.length;
    var nextIdx = 0;
    var processed = 0;
    var ok = 0;
    var fail = 0;
    var cancelled = 0;
    function runOne(){
      if (state.cancelRequested || !photoIdentityCurrent(identity)) return Promise.resolve();
      if (nextIdx >= total) return Promise.resolve();
      var idx = nextIdx; nextIdx += 1;
      var job = jobs[idx];
      if (job.succeeded) {
        processed += 1; ok += 1;
        onProgress && onProgress(processed, ok, fail);
        return runOne();
      }
      job.status = 'running';
      job.progress = 0;
      job.sentBytes = 0;
      job.onProgress = function(){ onProgress && onProgress(processed, ok, fail); };
      return uploadOnePhotoWallFile(job, signal).then(function(row){
        processed += 1; ok += 1; job.status = 'success'; job.succeeded = true; job.result = row;
        onProgress && onProgress(processed, ok, fail);
      }, function(err){
        processed += 1;
        // P6: 用户取消不计失败、不进 failedJobs，只有真实错误才记失败
        var isCancel = state.cancelRequested || !!(signal && signal.aborted) || !!(err && err.photoUploadCode === 'cancelled');
        if (isCancel) {
          cancelled += 1; job.status = 'cancelled'; job.error = null;
        } else {
          fail += 1; job.status = err && err._pendingRetry ? 'confirming' : 'failed'; job.error = err;
        }
        onProgress && onProgress(processed, ok, fail);
      }).then(runOne, runOne);  // ★ 修复：补上 reject 回调，防止 onProgress 等回调抛错时整条 worker 链断掉，导致剩余文件永不上传
    }
    var workers = [];
    var workerLimit = batchWorkerLimit(jobs);
    for (var w = 0; w < Math.min(workerLimit, Math.max(1, total)); w++) workers.push(runOne());
    return Promise.all(workers).then(function(){ return { processed: processed, ok: ok, fail: fail, cancelled: cancelled, total: total }; }).finally(function(){clearInterval(identityTimer);});
  }

  function buildSummary(processed, total, ok, fail, cancelled, pending){
    var notStarted = Math.max(0, total - processed);
    var s = '已处理 ' + processed + '/' + total + ' 张：成功 ' + ok + ' 张，失败 ' + fail + ' 张';
    if (pending) s += '，待确认 ' + pending + ' 张';
    if (cancelled) s += '，取消中止 ' + cancelled + ' 张';
    if (notStarted) s += '，未开始 ' + notStarted + ' 张';
    var skipped = (state.skippedFiles || []).length;
    if (skipped) s += '，跳过 ' + skipped + ' 张';
    return s;
  }

  async function performUpload(jobs, summaryJobs){
    summaryJobs = summaryJobs || jobs;
    var identity=jobs[0]&&jobs[0].identity||summaryJobs[0]&&summaryJobs[0].identity||photoIdentity();
    assertPhotoIdentity(identity);state.identity=identity;
    jobs.forEach(function(job){job.identity=identity;});
    state.uploading = true;
    state.batchJobs = jobs;
    state.cancelRequested = false;
    var total = jobs.length;
    var processed = 0;
    var ok = 0;
    var fail = 0;
    var cancelled = 0;
    var failures = [];
    try {
      updateUploadBatchProgress(processed, total, ok, fail, '正在准备上传');
      var result = await runBatch(jobs, function(p, o, f){
        processed = p; ok = o; fail = f;
        updateUploadBatchProgress(p, total, o, f, '正在处理第 ' + p + ' 张');
      });
      processed = result.processed; ok = result.ok; fail = result.fail; cancelled = result.cancelled || 0;
      updateUploadBatchProgress(processed, total, ok, fail, state.cancelRequested ? '已取消' : '处理完成');
    } catch (batchErr) {
      // ★ 修复：原实现只有 try/finally，runBatch 抛错时异常直接冒泡出本函数，
      //   导致下方 `state.failedJobs = ...` 不执行 → 失败任务丢失、用户无法重试，
      //   而且整个批次静默中止、界面上只看到进度条消失、没有任何提示。
      //   这里吞掉异常并继续走正常收尾流程，把已失败的任务如实登记下来。
      console.error('[photo-upload] batch aborted', batchErr);
      updateUploadBatchProgress(processed, total, ok, fail, '上传中断，可重试失败项');
    } finally {
      setProgress('');
      // ★ 审计修复：uploading 标志不再在此处提前复位 —— 下方还有失败登记、
      //   loadPhotoWallData、渲染、结果面板等异步收尾（最长可达数十秒），
      //   期间 isBusy() 已放行新上传，旧批次的 failedJobs 回写/结果面板会
      //   覆盖新批次状态。改为在全部收尾结束后（finally）统一复位。
      state.batchController = null;
      // 取消按钮文案由实际取消完成（本 finally）驱动复位，不再固定 500ms
      var _cancelBtn = byId('pwUploadProgressCancel');
      if (_cancelBtn) { _cancelBtn.disabled = false; _cancelBtn.textContent = '取消上传'; }
    }
    if(!photoIdentityCurrent(identity)){
      jobs.forEach(function(job){job.file=null;job.onProgress=null;});
      state.failedJobs=[];state.resultJobs=[];state.batchJobs=[];state.uploading=false;state.identity=null;return;
    }
    // 收尾整体包裹 try/catch：任何一步抛错都必须保证 uploading 最终复位，
    // 避免标志永久卡死导致上传功能不可用。
    try {
    total = summaryJobs.length; processed = 0; ok = 0; fail = 0; cancelled = 0;
    var pending = 0;
    summaryJobs.forEach(function(j){
      if (j.succeeded) { ok++; processed++; }
      else if (j.status === 'confirming') { pending++; processed++; }
      else if (j.status === 'cancelled') { cancelled++; processed++; }
      else if (j.status === 'failed') { fail++; processed++; }
      if ((j.status === 'failed' || j.status === 'confirming') && j.error) {
        failures.push({
          name: String(j.file && j.file.name || '图片').slice(0, 80),
          reason: photoUploadFailureReason(j.error, j.error && j.error.photoUploadStage),
          job: j
        });
      }
    });
    state.failedJobs = failures.map(function(f){ return f.job; }).filter(Boolean);
    var refreshFailed = false;
    var insertedAny = false;

    // ★ 修复：先归一化回填（unshift）再渲染，避免"先渲染后回填"导致新照片不出现
    jobs.filter(function(j){ return j.succeeded && j.result; }).forEach(function(j){
      var row = j.result;
      if (row && typeof window.normalizePhotoWallRow === 'function') {
        try {
          var item = window.normalizePhotoWallRow(row);
          if (item && item.imageUrl) {
            if(typeof window.registerRecentlyUploadedPhoto==='function')window.registerRecentlyUploadedPhoto(item,j.file);
            window.photoWallData = Array.isArray(window.photoWallData) ? window.photoWallData : [];
            var newId = item.id || item.cloudId;
            var exists = window.photoWallData.some(function(p) { return (p.id && newId && String(p.id) === String(newId)) || (p.cloudId && newId && String(p.cloudId) === String(newId)); });
            if (!exists) { window.photoWallData.unshift(item); insertedAny = true; }
          }
        } catch (e) {}
      }
      if (window.broadcastSync && row && row.id) window.broadcastSync('photo_added', { photoId: row.id });
    });
    try {
      // 若确实新增了条目，渲染在回填之后补一次（刷新前已加载的数据也会一并显示）
      if (typeof window.renderPhotoWallWithoutReload === 'function') window.renderPhotoWallWithoutReload();
      else if (typeof window.renderPhotoWall === 'function') await window.renderPhotoWall();
    } catch (e) { refreshFailed = true; }
    if (ok && typeof window.touchUserSession === 'function') window.touchUserSession(false);
    var summary = buildSummary(processed, total, ok, fail, cancelled, pending);
    if (refreshFailed) summary += '。照片已上传，但列表刷新失败，请点击重试';
    var incomplete = processed < total;
    var cancellationOnly = ok === 0 && fail === 0 && pending === 0 && (cancelled > 0 || (state.cancelRequested && incomplete));
    var resultState = pending > 0 ? 'pending' : cancellationOnly ? 'cancelled' :
      (ok === 0 && fail > 0 && !incomplete && cancelled === 0 ? 'error' :
        (fail > 0 || incomplete || cancelled > 0 ? 'partial' : 'success'));
    var details = [];
    if (state.skippedFiles.length) {
      state.skippedFiles.slice(0, 3).forEach(function(s){ details.push((s.file && s.file.name ? s.file.name : '文件') + '（跳过：' + s.reason + '）'); });
    }
    failures.slice(0, 5).forEach(function(f){ details.push(f.name + '（' + f.reason + '）'); });
    var fullMsg = summary + (details.length ? '\n' + details.join('；') : '');
    // 单次渲染：setUploadResult 内部统一处理 dataset/title/detail/庆祝，
    // 避免旧写法(setUploadResult + setUploadResultState 连续调用)二次写入、成功庆祝触发两次。
    setUploadResult(summary, resultState, fullMsg);
    if (resultState === 'success' && ok > 0) {
      // A fully successful batch is confirmed by the top toast, not by a card under the grid. The card stays for
      // anything the user may need to act on or read (failures, skipped files, a refresh problem).
      toast(ok > 1 ? '上传成功，共 ' + ok + ' 张' : '上传成功');
      var resultCard = byId('pwUploadResult');
      if (resultCard && !state.skippedFiles.length && !refreshFailed) resultCard.hidden = true;
      if (window.XTJHaptics) window.XTJHaptics.play('success');
    }

    // Committed rows are rendered immediately; reconcile the wall in the background.
    if (ok && typeof window.loadPhotoWallData === 'function') {
      Promise.resolve().then(function(){ return window.loadPhotoWallData(true); }).then(function(){
        if (!state.uploading && typeof window.renderPhotoWallWithoutReload === 'function') window.renderPhotoWallWithoutReload();
      }).catch(function(){ /* Result stays available; the refresh action can retry. */ });
    }
    } catch (finErr) {
      console.error('[photo-upload] finalize error', finErr);
    } finally {
      // Release successful/cancelled originals; failed originals remain available for retry.
      jobs.forEach(function(job){
        job.onProgress = null;
        if (job.succeeded || job.status === 'cancelled') job.file = null;
      });
      state.batchJobs = [];
      state.uploading = false;
      state.identity=null;
    }
  }

  async function uploadPhotoWallFiles(){
    if (isBusy()) { toast('正在上传，请等待'); return; }
    var user = getCurrentUser();
    if (!user) { toast('请先登录'); return; }
    // ★ 上传不再强制依赖 window.sb：直连缺失时回退服务端上传（/api/photo/upload）
    if (!state.photoFiles.length) { toast('请选择照片'); return; }
    var jobs = state.photoFiles.map(function(f){
      return { file: f, caption: state.photoCaptions.get(f) || '', uploadId: genUploadId(), status: 'pending' };
    });
    state.batchJobs = jobs;
    state.resultJobs = jobs;
    state.failedJobs = [];
    closeSheet({ force: true, restoreFocus: false });
    try {
      await performUpload(jobs);
    } finally {
      // 无论上传成功/失败/异常，都清理选择状态，避免 Blob URL 泄漏与残留
      state.photoFiles = [];
      state.photoCaptions.clear();
      var input = byId('photoFileInput');
      if (input) input.value = '';
      revoke('photoUrls');
    }
  }

  async function retryFailedUploads(){
    // ★ 修复：并发守卫——即使双监听路径已移除，仍防止快速连点/跨路径并发
    if (isBusy()) { toast('正在上传，请等待'); return; }
    var identity=photoIdentity();
    state.retrying = true;
    try {
    var jobs = (state.failedJobs || []).filter(function(j){ return j && j.file && !j.succeeded && (!j.identity||photoIdentityCurrent(j.identity)); });
    jobs.forEach(function(job){job.identity=identity;});
    if (!jobs.length) { toast('没有可重试的失败项'); return; }
    state.skippedFiles = [];
    // H-30: 先查询服务端权威状态，再决定是否清理旧文件并重新上传。
    // 网络超时后记录可能已经提交；状态为 committed/processing 时绝不能重复使用同一 uploadId。
    var retryJobs = [];
    var pendingJobs = [];
    var settledJobs = [];
    for (var i = 0; i < jobs.length; i++) {
      if(!photoIdentityCurrent(identity))break;
      var j = jobs[i];
      var statusData = null;
      try {
        var statusHeaders = typeof window.getUserAuthHeaders === 'function' ? await window.getUserAuthHeaders() : {};
        var statusResp = await photoFetch(apiUrl('/api/photo/status'), {
          method: 'POST',
          authIdentity: identity,
          headers: Object.assign({ 'Content-Type': 'application/json' }, statusHeaders || {}),
          body: JSON.stringify({ upload_id: j.uploadId })
        });
        statusData = await statusResp.json().catch(function(){ return {}; });
        if (!statusResp.ok) throw new Error(statusData.error || '照片状态查询失败');
      } catch (statusError) {
        j.status = 'confirming';
        j.error = statusError;
        j.error.photoUploadStage = 'pending';
        pendingJobs.push(j);
        continue;
      }
      if (statusData.status === 'committed' && statusData.data) {
        j.status = 'success';
        j.succeeded = true;
        j.result = statusData.data;
        settledJobs.push(j);
        continue;
      }
      if (statusData.status === 'processing') {
        j.status = 'confirming';
        j.error = new Error('照片仍在服务端处理中');
        j.error.photoUploadStage = 'pending';
        pendingJobs.push(j);
        continue;
      }
      // ★ 修复：status 字段缺失（响应不完整）时不落入"暂不可确认"死分支，
      // 走下方重试流程（新 uploadId + previousUploadId 对账）
      if (!statusData || !statusData.status || (statusData.status !== 'failed' && statusData.status !== 'not_found')) {
        j.status = 'confirming';
        j.error = new Error('照片状态暂不可确认');
        j.error.photoUploadStage = 'pending';
        pendingJobs.push(j);
        continue;
      }
      if (j.storagePath) {
        try {
          var cleanupHeaders = typeof window.getUserAuthHeaders === 'function' ? await window.getUserAuthHeaders() : {};
          var cleanupResp = await photoFetch(apiUrl('/api/photo/cleanup'), {
            method: 'POST',
          authIdentity: identity,
          headers: Object.assign({ 'Content-Type': 'application/json' }, cleanupHeaders || {}),
            body: JSON.stringify({ path: j.storagePath, upload_id: j.uploadId })
          });
          var cleanupData = await cleanupResp.json().catch(function(){ return {}; });
          if (cleanupResp.status !== 404 && !cleanupData.not_found && (!cleanupResp.ok || !cleanupData.ok)) {
            throw new Error(cleanupData.error || '旧照片文件清理失败');
          }
          j.storagePath = '';
        } catch (cleanupError) {
          j.status = 'confirming';
          j.error = cleanupError;
          j.error.photoUploadStage = 'pending';
          pendingJobs.push(j);
          continue;
        }
      }
      j.status = 'pending';
      j.error = null;
      // ★ 修复：重试生成新 uploadId（保留 previousUploadId 供对账），
      // 避免复用同一 uploadId 触发服务端幂等冲突
      j.previousUploadId = j.uploadId;
      j.uploadId = genUploadId();
      retryJobs.push(j);
    }
    if(!photoIdentityCurrent(identity)){state.failedJobs=[];return;}
    var uploadJobs = settledJobs.concat(retryJobs);
    var summaryJobs = state.resultJobs.length && state.resultJobs.every(function(job){return !job.identity || job.identity.owner === identity.owner;}) ? state.resultJobs : jobs;
    state.resultJobs = summaryJobs;
    await performUpload(uploadJobs, summaryJobs);
    if (!uploadJobs.length && pendingJobs.length) toast('照片状态仍在确认中，请稍后重试');
    } finally {
      state.retrying = false;
    }
  }

  // ★ 空状态 CTA 事件委托（render.js 改为 data-xtj-trigger-upload，不再依赖全局函数）
  if (!document.__xtjUploadDelegateBound) {
    document.__xtjUploadDelegateBound = true;
    document.addEventListener('click', function (e) {
      var target = e && e.target;
      var trigger = target && target.closest ? target.closest('[data-xtj-trigger-upload]') : null;
      if (trigger) {
        e.preventDefault();
        e.stopPropagation();
        // ★ 修复：空墙 CTA 应打开文件选择器（此前误接 uploadPhotoWallFiles，它要求已选文件）
        triggerPhotoUpload();
      }
    });
  }

  function attachPhotoUploadUi(){
    var input = byId('photoFileInput');
    var closeBtn = byId('pwUploadSheetClose');
    var reselectBtn = byId('pwUploadReselectBtn');
    var startBtn = byId('pwStartUploadBtn');
    var cancelBtn = byId('pwUploadProgressCancel');
    var retryBtn = byId('pwUploadResultRetry');
    var sheet = byId('pwUploadSheet');
    if (input) { input.setAttribute('accept', 'image/*'); input.multiple = true; }
    if (input && !input.__xtjUploadBound) {
      input.__xtjUploadBound = true;
      input.addEventListener('change', handlePhotoSelection);
    }
    if (closeBtn && !closeBtn.__xtjUploadBound) {
      closeBtn.__xtjUploadBound = true;
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', closeSheet);
    }
    if (sheet && !sheet.__xtjUploadBound) {
      sheet.__xtjUploadBound = true;
      sheet.addEventListener('click', function(event){ if (event.target === sheet) closeSheet(); });
    }
    if (!document.__xtjEscapeBound) {
      document.__xtjEscapeBound = true;
      document.addEventListener('keydown', function(event){
        if (event.key !== 'Escape' || state.uploading) return;
        var activeSheet = byId('pwUploadSheet');
        if (activeSheet && activeSheet.classList.contains('active')) { event.preventDefault(); closeSheet(); }
      });
    }
    if (reselectBtn && !reselectBtn.__xtjUploadBound) {
      reselectBtn.__xtjUploadBound = true;
      reselectBtn.addEventListener('click', function(){ if (!input) return; state.appendNextSelection = false; input.setAttribute('accept', 'image/*'); input.value = ''; input.click(); });
    }
    var addMoreBtn = byId('pwUploadAddMoreBtn');
    if (addMoreBtn && !addMoreBtn.__xtjUploadBound) {
      addMoreBtn.__xtjUploadBound = true;
      addMoreBtn.addEventListener('click', function(){ if (!input || state.uploading) return; state.appendNextSelection = true; input.setAttribute('accept', 'image/*'); input.value = ''; input.click(); });
    }
    if (startBtn && !startBtn.__xtjUploadBound) {
      startBtn.__xtjUploadBound = true;
      startBtn.addEventListener('click', uploadPhotoWallFiles);
    }
    if (cancelBtn && !cancelBtn.__xtjCancelBound) {
      cancelBtn.__xtjCancelBound = true;
      cancelBtn.addEventListener('click', function(){
        cancelCurrentUpload();
        cancelBtn.disabled = true;
        cancelBtn.textContent = '正在取消...';

      });
    }
    // ★ 修复：不再在此处给 pwUploadResultRetry 绑定直接 click——该按钮同时受
    // bindUploadResultActions 的父容器 data-action 委托监听（596-609 行），
    // 双监听导致一次点击并发执行两次 retryFailedUploads，产生孤儿 Storage 文件
    // 与双倍流量。只保留父容器委托这一条路径。
  }

  function triggerPhotoUpload(){
    if (isBusy()) { toast('正在上传，请等待'); return; }
    var user = getCurrentUser();
    if (!user) { toast('请先登录'); return; }
    attachPhotoUploadUi();
    var input = byId('photoFileInput');
    if (!input) { toast('上传控件未加载，请刷新页面'); return; }
    input.setAttribute('accept', 'image/*');
    input.value = '';
    if (window.XTJHaptics) window.XTJHaptics.play('selection');
    input.click();
  }

  function resetPostPreview(){
    var wrap = byId('postMediaPreview');
    var grid = byId('postMediaPreviewGrid');
    var count = byId('postMediaPreviewCount');
    revoke('postPreviewUrls');
    if (grid) grid.innerHTML = '';
    if (count) count.textContent = '已选择 0 个文件';
    if (wrap) { wrap.classList.remove('is-active'); wrap.style.display = 'none'; }
  }

  function setPostPreview(files){
    var list = Array.prototype.slice.call(files || []).filter(isMedia);
    var wrap = byId('postMediaPreview');
    var grid = byId('postMediaPreviewGrid');
    var count = byId('postMediaPreviewCount');
    resetPostPreview();
    if (!list.length || !wrap || !grid) return;
    wrap.style.display = '';
    requestAnimationFrame(function(){ wrap.classList.add('is-active'); });
    list.slice(0, 6).forEach(function(file, index){
      var url = URL.createObjectURL(file);
      state.postPreviewUrls.push(url);
      var node = document.createElement('div');
      node.className = 'post-media-preview-thumb';
      if (isVideo(file)) {
        var vid = document.createElement('video');
        vid.src = url; vid.muted = true; vid.playsInline = true;
        node.appendChild(vid);
        var tag = document.createElement('span');
        tag.className = 'post-media-preview-tag'; tag.textContent = '视频';
        node.appendChild(tag);
      } else {
        var img2 = document.createElement('img');
        img2.src = url; img2.alt = ''; img2.decoding = 'async'; if (index > 3) img2.loading = 'lazy';
        img2.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;';
        node.appendChild(img2);
      }
      grid.appendChild(node);
    });
    if (count) count.textContent = '已选择 ' + list.length + ' 个文件';
  }

  function attachPostPreview(){
    if (window.XtjPostComposerMedia) return;
    var input = byId('fileInp');
    if (input && !input.__xtjPostPreviewBound) {
      input.__xtjPostPreviewBound = true;
      input.addEventListener('change', function(){ setPostPreview(input.files || []); });
    }
  }

  function boot(){ attachPhotoUploadUi(); attachPostPreview(); bindUploadResultActions(); }

  window.xtjUploadBtn = triggerPhotoUpload;
  window.triggerPhotoUpload = triggerPhotoUpload;
  window.attachPhotoUploadUi = attachPhotoUploadUi;
  window.handlePhotoUpload = handlePhotoSelection;
  window.triggerPhotoWallUpload = uploadPhotoWallFiles;
  window.cancelPhotoWallUpload = cancelCurrentUpload;
  window.retryFailedPhotoUploads = retryFailedUploads;
  if (!window.XtjPostComposerMedia) window.resetPostPreview = resetPostPreview;
  window.setPhotoUploadResult = setUploadResult;
  window.setPhotoUploadResultState = setUploadResultState;
  window.clearPhotoUploadResult = clearUploadResult;
  window.__xtjSavePendingPhotoUpload = savePendingPhotoUpload;
  window.__xtjResetPhotoUploadState = function () {
    if (isBusy()) cancelCurrentUpload();
    state.resultJobs.forEach(function (job) { job.file = null; job.onProgress = null; });
    state.failedJobs = [];
    state.resultJobs = [];
    state.batchJobs = [];
    state.identity = null;
    revoke('photoUrls');
    state.photoFiles = [];
    state.photoCaptions.clear();
    state.skippedFiles = [];
    var sheet = byId('pwUploadSheet');
    if (sheet) {
      sheet.classList.remove('active');
      sheet.inert = true;
      sheet.setAttribute('aria-hidden', 'true');
    }
    var grid = byId('pwUploadSheetGrid');
    if (grid) grid.innerHTML = '';
    var input = byId('photoFileInput');
    if (input) input.value = '';
    var skipMeta = byId('pwUploadSheetSkipped');
    if (skipMeta) { skipMeta.style.display = 'none'; skipMeta.textContent = ''; }
    setProgress('', 0);
    clearUploadResult();
    if (window.__xtjSyncFocusSurfaces) window.__xtjSyncFocusSurfaces();
  };
  window.cleanupPhotoWallTransientState = function () {
    if (!state.uploading) closeSheet({ restoreFocus: false, preserveResult: true });
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
