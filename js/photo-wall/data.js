(function(){
  'use strict';

  var MARKER = '__photo_wall__';
  var CACHE_KEY = 'xtj_photos';
  var CACHE_OWNER_KEY = 'xtj_photos_owner';
  var DELETED_KEY = 'xtj_photos_deleted';
  // G-M4: 删除墓碑按时间 + 容量双重淘汰。旧实现只留最新 500 条纯 id，
  // 删图超过 500 后最旧的墓碑被丢弃，滞后快照里的已删照片会“复活”。
  // 改为 [{id, at}] 带时间戳保存：30 天过期 + 最多 2000 条。服务端
  // RPC/分页已过滤 is_deleted，墓碑只是防滞后快照的补偿，30 天足够
  // 覆盖一次全量同步的间隔；旧格式纯字符串数组迁移时按写入时计。
  var DELETED_TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  var DELETED_TOMBSTONE_MAX = 2000;
  var SYNC_KEY = 'xtj_photo_sync_data';
  var PAGE_SIZE = 60;

  window.PHOTO_WALL_MARKER = window.PHOTO_WALL_MARKER || MARKER;
  window.photoWallData = Array.isArray(window.photoWallData) ? window.photoWallData : [];
  window.pwCurrentSortedPhotos = Array.isArray(window.pwCurrentSortedPhotos) ? window.pwCurrentSortedPhotos : [];

  var page = 0;
  var more = true;
  var firstPageLoaded = false;
  var loading = false;
  var realtimeChannel = null;
  var bc = null;
  // P4: 拆分缓存时间戳 — TTL 只依据 lastSuccessfulLoadedAt，
  // lastAttemptAt 每次尝试都更新，lastFailureAt 仅失败时更新。
  var lastSuccessfulLoadedAt = 0;
  var lastAttemptAt = 0;
  var lastFailureAt = 0;
  // ★ 第二轮修复（重-4）：列表缓存 20s 太短，切走几十秒回来必定重新拉
  //   列表。实时订阅 + BroadcastChannel 本就会即时推送新增/删除，列表
  //   拉取只是兜底。
  // ★ 2026-11-27：放宽到 10 分钟，减少反复切板块时的列表请求（省流量）。
  //   新鲜度由实时订阅 + 下面独立的 RESUME_SYNC_TTL_MS（从后台回来强制同步）
  //   保证，两者解耦：普通切 tab 省请求，离线回来仍能及时同步新增/删除。
  var LOAD_CACHE_TTL_MS = 600000;
  // 从后台/别的 App 回来时，若距上次成功拉取超过这个阈值就强制同步一次，
  // 防止离线期间错过删除/新增事件。独立于列表 TTL，不随其放宽而变长。
  var RESUME_SYNC_TTL_MS = 60000;
  var photoLoadGeneration = 0;
  var activePhotoLoadController = null;
  var loadMoreController = null;
  var loadMorePromise = null;
  var photoPaginationRevision = 0;
  var photoPaginationDirty = false;
  var photoPageBoundary = null;
  var photoOrderBoundary = null, photoNextCursor = null, photoLoadedSort = 'date_desc', photoSortNeedsReset = false;
  var photoPageSeenIds = new Set();
  var photoSnapshotKnownIds = new Set();
  // P5: 分页绑定状态 — 按 page 跟踪 requestId、AbortController、generation
  var _fetchPhotoPageState = {};
  var pendingDeletedPhotoIds = new Set();
  var cacheOwner = String(window.currentUser || '');
  var cacheEpoch = window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0;

  function resetPhotoWallAccess() {
    var nextOwner = String(window.currentUser || '');
    var previousOwner = '';
    try { previousOwner = String(readJson(CACHE_OWNER_KEY, '') || ''); } catch (_) {}
    // 墓碑按账号保留。换号或退出才清掉，避免上一账号的删除记录藏住当前账号仍能看到的照片。
    // 同一账号的登录代次变化不清，否则刚删的照片会从滞后的接口快照里冒回来。
    if (previousOwner && previousOwner !== nextOwner) {
      try { window.safeStorage.remove(DELETED_KEY); } catch (_) {}
    }
    if (window.__xtjResetPhotoWallInitialization) window.__xtjResetPhotoWallInitialization();
    photoLoadGeneration++;
    if (activePhotoLoadController) activePhotoLoadController.abort();
    if (loadMoreController) loadMoreController.abort();
    abortPhotoPageRequests();
    unsubscribePhotoWallRealtime();
    pendingDeletedPhotoIds.clear();
    photoPageBoundary = null;
    photoOrderBoundary = null; photoNextCursor = null; photoLoadedSort = window.pwSortKey || 'date_desc'; photoSortNeedsReset = false;
    photoPageSeenIds.clear();
    photoSnapshotKnownIds.clear();
    photoPaginationRevision++;
    photoPaginationDirty = false;
    loading = false; firstPageLoaded = false; page = 0; more = true;
    lastSuccessfulLoadedAt = 0; loadMorePromise = null;
    window.photoWallData = []; window.pwCurrentSortedPhotos = [];
    window.photoWallLoadError = null;
    window.photoPreviewCurrent = null; window.__xtjPreviewExplicitPhotos = [];
    try { window.safeStorage.remove(CACHE_KEY); window.safeStorage.remove(CACHE_OWNER_KEY); } catch (_) {}
    if (window.forceClosePhotoPreview) window.forceClosePhotoPreview();
    else if (window.closePhotoPreview) window.closePhotoPreview();
    if (window.__xtjResetPhotoUploadState) window.__xtjResetPhotoUploadState();
    if (window.__xtjClearRecentPhotoOriginals) window.__xtjClearRecentPhotoOriginals();
    var grid = byId('photoGrid');
    if (!window.currentUser && window.renderPhotoWallLockedState) window.renderPhotoWallLockedState();
    else if (grid) grid.innerHTML = window.currentUser ? '' : '<div class="photo-wall-empty"><div>请登录查看所有照片</div><button type="button" class="photo-wall-empty-cta" onclick="openAuthModal(\'login\')">立即登录</button></div>';
  }
  window.__xtjResetPhotoWallAccess = resetPhotoWallAccess;
  window.addEventListener('auth-ready', function () {
    var owner = String(window.currentUser || ''), epoch = window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0;
    var changed = owner !== cacheOwner || epoch !== cacheEpoch;
    if (changed) resetPhotoWallAccess();
    cacheOwner = owner; cacheEpoch = epoch;
    // Signing in from the locked wall keeps this panel open. Resume it here
    // rather than leaving the guest prompt until the user switches tabs.
    var panel = byId('panelAi');
    if (changed && owner && panel && panel.classList.contains('active') && window.initPhotoWall) window.initPhotoWall();
  });

  function byId(id){ return document.getElementById(id); }

  // P6: 拼接 URL 时统一去除 API_BASE 尾斜杠，避免 //api 偶发 404（与 upload-ui.js 一致）
  function apiUrl(path) {
    var base = (typeof window.API_BASE === 'string' && window.API_BASE)
      ? window.API_BASE.replace(/\/$/, '')
      : '';
    return base + path;
  }

  function toast(message){
    if (typeof window.showToast === 'function') window.showToast(message);
    else console.log('[PhotoWall]', message);
  }

  function readJson(key, fallback){
    try {
      var raw = window.safeStorage.get(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeJson(key, value){
    try { window.safeStorage.set(key, JSON.stringify(value)); } catch (_) {}
  }

  function readDeletedTombstones(){
    var list = readJson(DELETED_KEY, []);
    if (!Array.isArray(list)) return [];
    var now = Date.now();
    var out = [];
    list.forEach(function(entry){
      if (typeof entry === 'string') {
        if (entry) out.push({ id: entry, at: now });
      } else if (entry && entry.id != null) {
        out.push({ id: String(entry.id), at: Number(entry.at) || 0 });
      }
    });
    return out;
  }

  // G-M4: 先按时间淘汰（未知时间戳的不淘汰，宁可多留），再按容量取最新。
  function pruneDeletedTombstones(list, now){
    var fresh = list.filter(function(entry){ return !entry.at || now - entry.at <= DELETED_TOMBSTONE_TTL_MS; });
    if (fresh.length > DELETED_TOMBSTONE_MAX) fresh = fresh.slice(-DELETED_TOMBSTONE_MAX);
    return fresh;
  }

  function getDeletedIds(){
    return pruneDeletedTombstones(readDeletedTombstones(), Date.now()).map(function(entry){ return entry.id; });
  }

  function addDeletedPhotoId(id){
    if (id == null) return;
    var now = Date.now();
    var list = pruneDeletedTombstones(readDeletedTombstones(), now);
    var key = String(id);
    if (list.some(function(entry){ return entry.id === key; })) return;
    list.push({ id: key, at: now });
    writeJson(DELETED_KEY, pruneDeletedTombstones(list, now));
  }

  function addPendingDeletedPhotoId(id){
    if (id != null) pendingDeletedPhotoIds.add(String(id));
  }

  function removePendingDeletedPhotoId(id){
    if (id != null) pendingDeletedPhotoIds.delete(String(id));
  }

  function isDeletedOrPendingPhoto(item){
    if (item == null) return false;
    var id = typeof item === 'object' ? item.id : item;
    var cloudId = typeof item === 'object' ? item.cloudId : null;
    if (id == null && cloudId == null) return false;
    var deleted = getDeletedIds();
    var idStr = id != null ? String(id) : null;
    var cloudIdStr = cloudId != null ? String(cloudId) : null;
    return (idStr != null && deleted.indexOf(idStr) >= 0) ||
      (cloudIdStr != null && deleted.indexOf(cloudIdStr) >= 0) ||
      (idStr != null && pendingDeletedPhotoIds.has(idStr)) ||
      (cloudIdStr != null && pendingDeletedPhotoIds.has(cloudIdStr));
  }

  function setPhotoWallSyncStatus(state, label){
    var wrap = byId('pwSyncStatus');
    var text = byId('pwSyncLabel');
    if (!wrap || !text) return;
    wrap.classList.remove('is-idle', 'is-synced', 'is-syncing', 'is-offline', 'is-error');
    wrap.classList.add('is-' + (state || 'idle'));
    text.textContent = label || '已同步';
    var retry=byId('pwSyncRetry');
    if(!retry){retry=document.createElement('button');retry.id='pwSyncRetry';retry.type='button';retry.textContent='重新加载';retry.onclick=function(){loadPhotoWallData(true);};wrap.appendChild(retry);}
    retry.hidden=state!=='error'||!!(window.photoWallLoadError&&window.photoWallLoadError.retryable===false);
    wrap.setAttribute('role',state==='error'?'alert':'status');
  }

  function saveLocalPhotoWallData(){
    if (!window.currentUser) { resetPhotoWallAccess(); return; }
    var list = (Array.isArray(window.photoWallData) ? window.photoWallData : [])
      .filter(function(item){
        return item && item.imageUrl && item.imageUrl.indexOf('data:') !== 0 && item.mediaKind !== 'video' && !/^video\//i.test(item.mimeType || '');
      })
      .slice(0, 180);
    writeJson(CACHE_KEY, list);
    writeJson(CACHE_OWNER_KEY, String(window.currentUser));
    writeJson('xtj_photos_sort', window.pwSortKey || 'date_desc');
  }

  function loadLocalPhotoWallData(){
    if (!window.currentUser || readJson(CACHE_OWNER_KEY, '') !== String(window.currentUser)) return [];
    if ((window.pwSortKey || 'date_desc') !== readJson('xtj_photos_sort', 'date_desc')) return [];
    var list = readJson(CACHE_KEY, []);
    return Array.isArray(list) ? list.filter(function(item){
      return item && item.id && item.imageUrl && item.mediaKind !== 'video' && !/^video\//i.test(item.mimeType || '');
    }).map(function(item){
      var original=originalPhotoUrl(item.imageUrl,parseContent(item.content));
      return Object.assign({},item,{imageUrl:original,thumbUrl:window.xtjMediaPreviewUrl?window.xtjMediaPreviewUrl(original):'',thumb:''});
    }) : [];
  }

  function parseContent(raw){
    if (!raw) return {};
    if (typeof raw === 'object') return raw;
    if (typeof raw !== 'string') return {};
    try { return JSON.parse(raw); } catch (_) { return {}; }
  }

  function isPhotoWallVideoMeta(meta, mime){
    var kind = String(meta && (meta.mediaKind || meta.kind) || '').toLowerCase();
    var type = String(mime || meta && meta.mimeType || '').toLowerCase();
    return kind === 'video' || /^video\//.test(type);
  }

  // ★ 安全修复：照片墙 URL 协议白名单。
  //   imageUrl 会被写入 <img src>、CSS url()，以及预览层"下载"兜底分支的 <a href>
  //   （该分支会立即 click()）—— 若为 javascript:/vbscript: 伪协议即为存储型 XSS。
  //   这里在数据源头收口：只放行 http(s)、站内相对路径、blob: 与图片类 data URL。
  function sanitizePhotoWallUrl(raw){
    var s = String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f]+/g, '').trim();
    if (!s || /^\\/.test(s)) return '';
    if (/^https?:\/\//i.test(s)) return s;
    if (/^blob:/i.test(s)) return s;
    if (/^data:/i.test(s)) return /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,/i.test(s) ? s : '';
    if (/^[\/\\]{2}/.test(s)) return '';         // 协议相对 URL（//evil.com 或 /\evil.com）
    if (/^\/(?![\/\\])/.test(s)) return s;       // 站内绝对路径
    if (/^\.\.?\//.test(s)) return s;            // ./ 或 ../ 相对路径
    if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return ''; // 其余带协议的一律拒绝
    return s;                                    // 无协议的裸相对路径
  }

  function originalPhotoUrl(url, meta){
    var storagePath=meta && (meta.storagePath || meta.storage_path);
    var config=window.XTJ_CONFIG;
    if (!url || !config || !config.SUPABASE_URL || typeof storagePath!=='string' ||
        !/^photos\/(?!thumbs\/|rotated\/)/.test(storagePath) ||
        /[\\%\u0000-\u001f\u007f]/.test(storagePath) ||
        storagePath.split('/').some(function(part){return !part || part==='.' || part==='..';})) return url;
    try {
      var source=new URL(url), origin=new URL(config.SUPABASE_URL).origin;
      if (source.origin===origin && /^\/storage\/v1\/(object\/public|render\/image\/public)\/uploads\//.test(source.pathname)) {
        return origin+'/storage/v1/object/public/uploads/'+storagePath.split('/').map(encodeURIComponent).join('/');
      }
    } catch (_) {}
    return url;
  }

  function normalizePhotoWallRow(row){
    row = row || {};
    var meta = parseContent(row.content);
    // 软删除标记：保留 imageUrl（管理端可见缩略图），前端 RLS 过滤 is_deleted
    if (row.is_deleted === true || row.media_url === '__deleted__' || meta.__pw_del__ === true) {
      return { id: row.id, cloudId: row.id, imageUrl: null, deleted: true, is_deleted: true };
    }
    var url = originalPhotoUrl(sanitizePhotoWallUrl(row.media_url || meta.imageUrl || meta.url || ''),meta);
    var mime = meta.mimeType || row.mime_type || '';
    if (isPhotoWallVideoMeta(meta, mime)) {
      return {
        id: row.id || meta.id || ('filtered_' + Date.now() + '_' + Math.random().toString(36).slice(2)),
        cloudId: row.id || meta.cloudId || null,
        imageUrl: null,
        mediaKind: 'video',
        mimeType: mime,
        filtered: true,
        content: row.content || ''
      };
    }
    return {
      id: row.id || meta.id || ('local_' + Date.now() + '_' + Math.random().toString(36).slice(2)),
      cloudId: row.id || meta.cloudId || null,
      username: row.user_name || meta.username || '未知用户',
      sort_name: row.user_name || '',
      caption: typeof meta.caption === 'string' ? meta.caption : '',
      width: meta.width || null, height: meta.height || null,
      imageUrl: url,
      thumbUrl: window.xtjMediaPreviewUrl ? window.xtjMediaPreviewUrl(url) : '',
      thumb: '',
      mediaKind: 'image',
      mimeType: mime,
      duration: meta.duration || null,
      timestamp: row.created_at ? Date.parse(row.created_at) : (meta.timestamp || Date.now()),
      created_at: row.created_at || meta.created_at || null,
      views: typeof row.views === 'number' ? row.views : (Number(meta.views || 0) || 0),
      actor_key: row.actor_key || meta.actor_key || window.deviceId || '',
      fileSize: meta.fileSize || null,
      originalSize: meta.originalSize || null,
      exif: meta.exif || null,
      content: row.content || ''
    };
  }

  function mergePhotoLists(primary, fallback){
    var deleted = getDeletedIds();
    var map = new Map();
    function add(item){
      if (!item || !item.id || !item.imageUrl || item.imageUrl === '__deleted__') return;
      if (item.mediaKind === 'video' || /^video\//i.test(item.mimeType || '')) return;
      // A hard delete may reach Realtime/BroadcastChannel before a CDN or API
      // snapshot has converged. Tombstones must therefore reject stale cloud
      // rows as well as cached rows; UUIDs are never reused for uploads.
      var identity = item.cloudId != null ? String(item.cloudId) : String(item.id);
      if (deleted.indexOf(identity) >= 0 || deleted.indexOf(String(item.id)) >= 0 || isDeletedOrPendingPhoto(item)) return;
      if (!map.has(identity)) map.set(identity, item);
    }
    (Array.isArray(primary) ? primary : []).forEach(add);
    (Array.isArray(fallback) ? fallback : []).forEach(add);
    return Array.from(map.values()).sort(function(a, b){ return comparePhotoOrder(a,b,window.pwSortKey || 'date_desc'); });
  }
  function comparePhotoOrder(a,b,key){
    function stamp(photo){var s=String(photo.created_at||'');var m=s.match(/^(.*:\d{2})(?:\.(\d+))?(?:Z|\+00:00)$/);var ts=Number(photo.timestamp);return m?m[1]+'.'+String(m[2]||'').padEnd(6,'0'):new Date(Number.isFinite(ts)?ts:0).toISOString();}
    var ascending=key==='date_asc'||key==='name',direction=ascending?1:-1,primary=0;
    if(key==='name'){
      // G-L6: 按用户排序用中文拼音序。旧实现按码点逐字比较，中文用户名
      // 按 Unicode 码点排（与用户预期的拼音/首字母序不符）；与服务端
      // server.js 已有的 user_name localeCompare(..., 'zh-CN') 保持一致。
      // 服务端 RPC 仍用 COLLATE "C"（改它需迁移，见需决定清单），客户端
      // 全量重排后展示序是拼音序。
      var x=String(a.sort_name!=null?a.sort_name:a.username||''),y=String(b.sort_name!=null?b.sort_name:b.username||'');
      primary=x.localeCompare(y,'zh-CN');
    }else if(key==='size')primary=(Number(a.fileSize)||0)-(Number(b.fileSize)||0);
    else if(key==='views')primary=(Number(a.views)||0)-(Number(b.views)||0);
    if(!primary)primary=stamp(a).localeCompare(stamp(b));
    if(!primary)primary=String(a.cloudId||a.id).localeCompare(String(b.cloudId||b.id));
    return primary*direction;
  }
  function compareServerPageOrder(a,b,key){
    function stamp(photo){var s=String(photo.created_at||'');var m=s.match(/^(.*:\d{2})(?:\.(\d+))?(?:Z|\+00:00)$/);var ts=Number(photo.timestamp);return m?m[1]+'.'+String(m[2]||'').padEnd(6,'0'):new Date(Number.isFinite(ts)?ts:0).toISOString();}
    var ascending=key==='date_asc'||key==='name',direction=ascending?1:-1,primary=0;
    if(key==='name'){
      var x=String(a.sort_name!=null?a.sort_name:a.username||''),y=String(b.sort_name!=null?b.sort_name:b.username||'');
      primary=x===y?0:(x<y?-1:1);
    }else if(key==='size')primary=(Number(a.fileSize)||0)-(Number(b.fileSize)||0);
    else if(key==='views')primary=(Number(a.views)||0)-(Number(b.views)||0);
    if(!primary)primary=stamp(a).localeCompare(stamp(b));
    if(!primary){var idA=String(a.cloudId||a.id),idB=String(b.cloudId||b.id);primary=idA===idB?0:(idA<idB?-1:1);}
    return primary*direction;
  }
  window.__xtjComparePhotoWallOrder=comparePhotoOrder;
  window.setPhotoWallSort=function(key){
    if(['date_desc','date_asc','name','size','views'].indexOf(key)<0)return Promise.resolve(window.photoWallData);
    window.pwSortKey=key;photoSortNeedsReset=photoLoadedSort!==key;photoNextCursor=null;photoOrderBoundary=null;
    if(Array.isArray(window.photoWallData)&&window.photoWallData.length&&typeof window.renderPhotoWallWithoutReload==='function'){
      try{window.renderPhotoWallWithoutReload();}catch(_){}
    }
    lastSuccessfulLoadedAt=0;return loadPhotoWallData(true);
  };

  function createPhotoAbortError(){
    var error = new Error('photo page request aborted');
    error.name = 'AbortError';
    return error;
  }

  function abortPhotoPageRequests(){
    if (activePhotoLoadController) {
      try { activePhotoLoadController.abort(); } catch (e) {}
    }
    if (loadMoreController) {
      try { loadMoreController.abort(); } catch (e) {}
    }
    Object.keys(_fetchPhotoPageState).forEach(function(key){
      var state = _fetchPhotoPageState[key];
      if (state && state.controller) {
        try { state.controller.abort(); } catch (e) {}
      }
    });
  }

  async function fetchPhotoPage(pageIndex, timeoutMs, externalSignal, requestId, requestGeneration){
    var owner = String(window.currentUser || ''), epoch = window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0;
    if (!owner) return [];
    var page = pageIndex;
    var limit = PAGE_SIZE;
    var sortKey = window.pwSortKey || 'date_desc', cursor = page > 0 ? photoNextCursor : null;
    // P5: 分页绑定 — 管理每个 page 的请求
    var stateKey = 'page_' + page;
    var prevState = _fetchPhotoPageState[stateKey];
    if (requestId && prevState && prevState.requestId !== requestId) {
      // 新请求不同 requestId，中止旧请求
      if (prevState.controller) {
        try { prevState.controller.abort(); } catch (e) {}
      }
    }
    var requestState = null;
    if (requestId) {
      requestState = { requestId: requestId, controller: null, generation: (prevState ? prevState.generation + 1 : 1) };
      _fetchPhotoPageState[stateKey] = requestState;
    }
    var currentGen = requestState ? requestState.generation : 0;

    var controller = new AbortController();
    if (requestId) {
      requestState.controller = controller;
    }
    var timeout = timeoutMs || 10000;
    var timedOut = false;
    var timer = setTimeout(function() { timedOut=true; controller.abort(); }, timeout);
    var onAbort = function() { controller.abort(); };
    function isCurrentRequest(){
      var stateIsCurrent = !requestState || (_fetchPhotoPageState[stateKey] === requestState && requestState.generation === currentGen);
      var loadIsCurrent = requestGeneration == null || requestGeneration === photoLoadGeneration;
      return stateIsCurrent && loadIsCurrent && sortKey === (window.pwSortKey || 'date_desc') && !controller.signal.aborted && owner === String(window.currentUser || '') && epoch === (window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0);
    }
    try {
      if (externalSignal) {
        if (externalSignal.aborted) throw createPhotoAbortError();
        externalSignal.addEventListener('abort', onAbort);
      }
      // getUserAuthHeaders() 在令牌暂时取不到时返回 null；null 作为 fetch 的 headers 会直接抛 TypeError，公开照片也加载不出来。
      var headers = (window.getUserAuthHeaders ? await window.getUserAuthHeaders() : null) || {};
      if (!isCurrentRequest()) throw createPhotoAbortError();
      var resp = await fetch(apiUrl('/api/photos/public?page=' + page + '&limit=' + limit + '&sort=' + encodeURIComponent(sortKey) + (cursor ? '&cursor=' + encodeURIComponent(JSON.stringify(cursor)) : '')), { credentials: 'include', headers:headers, signal: controller.signal });
      // P5: 如果 generation 已变化（被新请求替代），丢弃结果
      if (!isCurrentRequest()) throw createPhotoAbortError();
      var result = await resp.json();
      // 响应体解析期间也可能发生 force refresh，旧结果不得再返回给调用方。
      if (!isCurrentRequest()) throw createPhotoAbortError();
      if (typeof window.xtjObserveServiceResponse === 'function') window.xtjObserveServiceResponse(resp, result);
      if (!resp.ok || !result.ok) {
        var error = new Error(result.error || '照片墙加载失败，请稍后重试');
        error.status = resp.status; error.code = result.code || '';
        error.retryable = result.retryable !== false; error.data = result;
        throw error;
      }
      var rows=result.data||[];
      Object.defineProperty(rows,'__page',{value:{sort:result.sort,has_more:result.has_more,next_cursor:result.next_cursor||null}});
      return rows;
    } catch(error) {
      if(timedOut && !(externalSignal && externalSignal.aborted))throw Object.assign(new Error('照片加载超时，请重试'),{name:'TimeoutError',retryable:true});
      throw error;
    } finally {
      clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener('abort', onAbort);
      if (requestState && _fetchPhotoPageState[stateKey] === requestState) {
        // 请求完成且未被新请求顶替：删除条目，避免翻页时 _fetchPhotoPageState 无限膨胀
        delete _fetchPhotoPageState[stateKey];
      }
    }
  }

  async function loadPhotoWallData(force){
    if (!window.currentUser) { resetPhotoWallAccess(); return []; }
    var owner = String(window.currentUser), epoch = window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0;
    if (owner !== cacheOwner || epoch !== cacheEpoch) {
      if (window.photoWallData.length) resetPhotoWallAccess();
      cacheOwner = owner; cacheEpoch = epoch;
    }
    if (loading && !force) return window.photoWallData;
    // P4: 缓存 TTL 只依据 lastSuccessfulLoadedAt（失败不刷新 TTL）
    if (!force && Array.isArray(window.photoWallData) && window.photoWallData.length && lastSuccessfulLoadedAt && Date.now() - lastSuccessfulLoadedAt < LOAD_CACHE_TTL_MS) return window.photoWallData;

    // P4: 每次尝试都更新 lastAttemptAt
    lastAttemptAt = Date.now();

    photoLoadGeneration++;
    var currentGen = photoLoadGeneration;

    abortPhotoPageRequests();
    // 旧分页 Promise 已被作废；它的 finally 会通过 identity check 保持新请求不受影响。
    loadMorePromise = null;
    loadMoreController = null;
    activePhotoLoadController = new AbortController();
    var loadController = activePhotoLoadController;
    var signal = loadController.signal;

    loading = true;
    var local = [];
    var hasCache = false;
    try {
      setPhotoWallSyncStatus('syncing', '同步照片中');

      // stale-while-revalidate: 立即展示本地缓存
      local = loadLocalPhotoWallData();
      hasCache = local.length > 0;
      if (hasCache && (!Array.isArray(window.photoWallData) || window.photoWallData.length === 0)) {
        window.photoWallData = mergePhotoLists(local, []);
        window.photoWallDataLoadedAt = Date.now();
        if (typeof window.renderPhotoWallWithoutReload === 'function') {
          window.renderPhotoWallWithoutReload();
        } else if (typeof window.renderPhotoWall === 'function') {
          window.renderPhotoWall();
        }
      }

      // 首次请求 25s，已有缓存时首轮 10s；若遇 Render 冷启动超时/5xx 自动静默重试 1 次（18s 宽限），大幅减少误报「照片加载失败」
      var knownIdsAtRequest = new Set((window.photoWallData || []).filter(Boolean).map(function(item){
        return String(item.cloudId || item.id);
      }));
      var paginationRevisionAtRequest = photoPaginationRevision;
      var resetSortedPages = photoSortNeedsReset;
      var requestId = 'load_' + photoLoadGeneration + '_' + Date.now();
      var rows;
      try {
        rows = await fetchPhotoPage(0, hasCache ? 10000 : 25000, signal, requestId, currentGen);
      } catch (firstErr) {
        var isAbort = firstErr && firstErr.name === 'AbortError';
        var canRetry = !isAbort && firstErr && firstErr.retryable !== false && firstErr.status !== 401 && firstErr.status !== 403 && currentGen === photoLoadGeneration && !(signal && signal.aborted);
        if (!canRetry) throw firstErr;
        await new Promise(function(resolve) { setTimeout(resolve, 800); });
        if (currentGen !== photoLoadGeneration || (signal && signal.aborted)) return window.photoWallData;
        rows = await fetchPhotoPage(0, hasCache ? 18000 : 25000, signal, requestId + '_r1', currentGen);
      }
      if (currentGen !== photoLoadGeneration) return window.photoWallData; // Aborted by newer request
      
      firstPageLoaded = true;
      page = 0;
      more = rows.__page && typeof rows.__page.has_more === 'boolean' ? rows.__page.has_more : rows.length >= PAGE_SIZE;
      photoNextCursor = rows.__page && rows.__page.next_cursor || null;
      photoLoadedSort = window.pwSortKey || 'date_desc'; photoSortNeedsReset = false;
      photoPaginationDirty = paginationRevisionAtRequest !== photoPaginationRevision;
      // 用 normalizePhotoWallRow 同口径采集"已删除"墓碑（is_deleted / __deleted__ / __pw_del__），
      // 否则 is_deleted 软删行的 id 不会进入墓碑集合，导致它从本地缓存被合并"复活"。
      var deletedRows = rows.filter(function(row){ return !!(row && row.id != null && normalizePhotoWallRow(row).deleted); });
      deletedRows.forEach(function(row){ addDeletedPhotoId(row.id); });
      var cloud = rows.map(normalizePhotoWallRow).filter(function(item){ return item && item.imageUrl; });
      // 过滤本地已删除的ID：云端快照可能滞后于本地删除操作
      var tombstoneIds = getDeletedIds();
      cloud = cloud.filter(function(item){
        if (!item) return false;
        var identity = item.cloudId != null ? String(item.cloudId) : String(item.id || '');
        return tombstoneIds.indexOf(identity) < 0 && tombstoneIds.indexOf(String(item.id || '')) < 0 && !isDeletedOrPendingPhoto(item);
      });
      // Reconcile memory even if metadata could not be written to storage.
      // A complete page is authoritative for old rows, but not for uploads
      // confirmed after this request started. For a full first page, keep
      // older pages and timestamp ties beyond its unambiguous coverage.
      var currentPhotos = (window.photoWallData || []).filter(Boolean);
      var cloudIds = new Set(rows.filter(Boolean).map(function(row){ return String(row.id); }));
      var visibleCloudIds = new Set(cloud.map(function(item){ return String(item.cloudId || item.id); }));
      var dates = rows.map(function(row){ return Date.parse(row && row.created_at || ''); });
      var boundary = more && dates.every(Number.isFinite) ? Math.min.apply(Math, dates) : null;
      photoPageBoundary = boundary;
      photoOrderBoundary = rows.__page && rows.__page.sort && rows.length ? normalizePhotoWallRow(rows[rows.length-1]) : null;
      photoPageSeenIds = new Set(visibleCloudIds);
      photoSnapshotKnownIds = knownIdsAtRequest;
      var retained = currentPhotos.filter(function(item){
        var key = String(item.cloudId || item.id);
        if (!knownIdsAtRequest.has(key)) return true;
        if (resetSortedPages) return false;
        if (!more) return false;
        if (cloudIds.has(key)) return visibleCloudIds.has(key);
        if (photoOrderBoundary) return compareServerPageOrder(item,photoOrderBoundary,photoLoadedSort)>0;
        return boundary == null || !Number.isFinite(item.timestamp) || item.timestamp <= boundary;
      });
      window.photoWallData = mergePhotoLists(cloud, retained);
      closeRemovedPhotoPreview(knownIdsAtRequest);
      saveLocalPhotoWallData();
      // P4: 仅成功时更新 lastSuccessfulLoadedAt
      lastSuccessfulLoadedAt = Date.now();
      window.photoWallDataLoadedAt = lastSuccessfulLoadedAt;
      window.photoWallLoadError = null;
      setPhotoWallSyncStatus('synced', '已同步');
      subscribePhotoWallRealtime();
      // 无闪烁刷新：云端数据加载完成后更新UI
      if (typeof window.renderPhotoWallWithoutReload === 'function') {
        window.renderPhotoWallWithoutReload();
      } else if (typeof window.renderPhotoWall === 'function') {
        window.renderPhotoWall();
      }
      return window.photoWallData;
    } catch (err) {
      if (currentGen !== photoLoadGeneration) return window.photoWallData;
      var isAbort = err && err.name === 'AbortError';
      if (!isAbort) {
        console.error('[PhotoWall] load failed', err);
      }
      // 保留缓存，不清空
      if (!Array.isArray(window.photoWallData) || window.photoWallData.length === 0) {
        window.photoWallData = mergePhotoLists(local, []);
      }
      // P4: 失败时更新 lastFailureAt（不更新 lastSuccessfulLoadedAt，TTL 不刷新）
      lastFailureAt = Date.now();
      window.photoWallDataLoadedAt = lastFailureAt;
      if (!isAbort) {
        window.photoWallLoadError = err;
        if(photoLoadedSort!==(window.pwSortKey||'date_desc')){
          window.pwSortKey=photoLoadedSort;photoSortNeedsReset=false;
          var select=byId('pwAlbumSort');if(select)select.value=photoLoadedSort;
          // The previous cursor was discarded by the sort change; refresh its
          // first page before loading any more of the retained order.
          photoPaginationDirty=true;
        }
        setPhotoWallSyncStatus('error', (err.retryable === false ? (err.message || '服务暂不可用，请等待恢复') : '照片加载失败')+(window.photoWallData.length?'，当前显示缓存照片':'，请稍后重试'));
      }
      // ★ 修复：断网且无缓存时，UI 会停留在「还没有照片」（空态），
      //   而不是「同步失败 + 重新加载」。原因是 render.js 的空态分支靠
      //   `pwSyncStatus.classList.contains('is-error')` 决定是否显示重试按钮，
      //   而本函数在 hasCache 分支（:302）会**先**渲染一次（那时 is-error 还没设），
      //   失败后只改 class 不再重渲染 → 视图停在旧状态。
      //   这里在设置完 is-error 后补一次幂等重渲染，让错误态必然呈现。
      if (!isAbort) {
        try {
          if (typeof window.renderPhotoWallWithoutReload === 'function') {
            window.renderPhotoWallWithoutReload();
          } else if (typeof window.renderPhotoWall === 'function') {
            window.renderPhotoWall();
          }
        } catch (renderErr) {
          console.warn('[PhotoWall] render after failure skipped', renderErr);
        }
      }
      return window.photoWallData;
    } finally {
      if (currentGen === photoLoadGeneration) {
        loading = false;
      }
      if (activePhotoLoadController === loadController) {
        activePhotoLoadController = null;
      }
    }
  }

  function loadMorePhotos(){
    if (loadMorePromise) return loadMorePromise;
    if (loading || !firstPageLoaded || !more) return Promise.resolve([]);

    // A deletion changes every subsequent offset. If its background refresh
    // failed, repair page zero before continuing rather than skipping a row.
    if (photoPaginationDirty) {
      var owner = String(window.currentUser || ''), epoch = window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0;
      var repairPromise;
      repairPromise = loadPhotoWallData(true).then(function(){
        if (owner !== String(window.currentUser || '') || epoch !== (window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0)) throw createPhotoAbortError();
        if (photoPaginationDirty) throw window.photoWallLoadError || createPhotoAbortError();
        if (loadMorePromise === repairPromise) loadMorePromise = null;
        return loadMorePhotos();
      }).finally(function(){ if (loadMorePromise === repairPromise) loadMorePromise = null; });
      loadMorePromise = repairPromise;
      return repairPromise;
    }

    var requestGeneration = photoLoadGeneration;
    var paginationRevision = photoPaginationRevision;
    var upperBoundary = photoPageBoundary;
    var upperOrderBoundary = photoOrderBoundary;
    var knownIdsAtRequest = new Set((window.photoWallData || []).filter(Boolean).map(function(item){ return String(item.cloudId || item.id); }));
    var nextPage = page + 1;
    var controller = new AbortController();
    var requestId = 'more_' + nextPage + '_' + Date.now();
    loadMoreController = controller;
    var requestPromise;
    requestPromise = (async function(){
      try {
        var rows = await fetchPhotoPage(nextPage, 10000, controller.signal, requestId, requestGeneration);
        if (requestGeneration !== photoLoadGeneration || paginationRevision !== photoPaginationRevision || controller.signal.aborted) {
          throw createPhotoAbortError();
        }
        rows.filter(function(row){ return row && row.id != null && normalizePhotoWallRow(row).deleted; }).forEach(function(row){ addDeletedPhotoId(row.id); });
        var items = rows.map(normalizePhotoWallRow).filter(function(item){ return item && item.imageUrl && !isDeletedOrPendingPhoto(item); });
        // page、more 和列表只在请求成功且仍属于当前 generation 时一起提交。
        if (requestGeneration !== photoLoadGeneration || controller.signal.aborted) {
          throw createPhotoAbortError();
        }
        var nextMore = rows.__page && typeof rows.__page.has_more === 'boolean' ? rows.__page.has_more : rows.length >= PAGE_SIZE;
        var lowerOrderBoundary = rows.__page && rows.__page.sort && rows.length ? normalizePhotoWallRow(rows[rows.length-1]) : null;
        var rawIds = new Set(rows.filter(Boolean).map(function(row){ return String(row.id); }));
        var visibleIds = new Set(items.map(function(item){ return String(item.cloudId || item.id); }));
        var dates = rows.map(function(row){ return Date.parse(row && row.created_at || ''); });
        var lowerBoundary = dates.length && dates.every(Number.isFinite) ? Math.min.apply(Math, dates) : null;
        rawIds.forEach(function(key){ photoPageSeenIds.delete(key); });
        visibleIds.forEach(function(key){ photoPageSeenIds.add(key); });
        var currentPhotos = (window.photoWallData || []).filter(Boolean);
        var retained = currentPhotos.filter(function(item){
          var key = String(item.cloudId || item.id);
          if (!knownIdsAtRequest.has(key)) return true;
          if (rawIds.has(key)) return visibleIds.has(key);
          if (photoPageSeenIds.has(key) || !photoSnapshotKnownIds.has(key)) return true;
          if (upperOrderBoundary && lowerOrderBoundary) {
            if (compareServerPageOrder(item,upperOrderBoundary,photoLoadedSort)<=0) return true;
            return nextMore && compareServerPageOrder(item,lowerOrderBoundary,photoLoadedSort)>0;
          }
          if (upperBoundary == null || !Number.isFinite(item.timestamp) || item.timestamp > upperBoundary) return true;
          return nextMore && (lowerBoundary == null || item.timestamp <= lowerBoundary);
        });
        var pruned = retained.length < currentPhotos.length;
        window.photoWallData = mergePhotoLists(items, retained);
        photoPageBoundary = lowerBoundary;
        photoOrderBoundary = lowerOrderBoundary; photoNextCursor = rows.__page && rows.__page.next_cursor || null;
        closeRemovedPhotoPreview(knownIdsAtRequest);
        page = nextPage;
        more = nextMore;
        saveLocalPhotoWallData();
        if (pruned && window.renderPhotoWallWithoutReload) window.renderPhotoWallWithoutReload({ preserveBatch: true });
        // P4: 仅成功时更新 lastSuccessfulLoadedAt
        lastSuccessfulLoadedAt = Date.now();
        window.photoWallDataLoadedAt = lastSuccessfulLoadedAt;
        return items;
      } catch (err) {
        console.warn('[PhotoWall] load more failed', err);
        // 不回滚 page：失败路径从未提交 page，避免并发/刷新导致页码被旧请求污染。
        throw err;
      } finally {
        if (loadMoreController === controller) loadMoreController = null;
        if (loadMorePromise === requestPromise) loadMorePromise = null;
      }
    })();
    loadMorePromise = requestPromise;
    return requestPromise;
  }

  function closeRemovedPhotoPreview(knownIds){
    var preview = window.photoPreviewCurrent;
    if (!preview || !preview.cloudId || !knownIds.has(String(preview.cloudId))) return;
    if ((window.photoWallData || []).some(function(item){ return item && String(item.cloudId || item.id) === String(preview.cloudId); })) return;
    if (window.forceClosePhotoPreview) window.forceClosePhotoPreview();
    else if (window.closePhotoPreview) window.closePhotoPreview();
  }

  function hasMorePhotos(){ return !!(firstPageLoaded && more); }

  function broadcastSync(type, payload){
    var message = Object.assign({ type: type, ts: Date.now() }, payload || {});
    try { window.safeStorage.set(SYNC_KEY, JSON.stringify(message)); } catch (_) {}
    if (bc) {
      try { bc.postMessage(message); } catch (_) {}
    }
  }

  function removePhotoLocal(id, shouldRender){
    if (id == null) return false;
    var key = String(id);
    var before = window.photoWallData.length;
    window.photoWallData = window.photoWallData.filter(function(item){
      return String(item.id) !== key && String(item.cloudId || '') !== key;
    });
    if (Array.isArray(window.pwCurrentSortedPhotos)) {
      window.pwCurrentSortedPhotos = window.pwCurrentSortedPhotos.filter(function(item){
        return item && String(item.id) !== key && String(item.cloudId || '') !== key;
      });
    }
    if (before !== window.photoWallData.length) {
      photoPaginationRevision++;
      photoPaginationDirty = true;
      if (loadMoreController) loadMoreController.abort();
    }
    saveLocalPhotoWallData();

    var removedDom = false;
    var grid = typeof document !== 'undefined' && document.getElementById ? document.getElementById('photoGrid') : null;
    if (grid) grid.__xtjPwSig = '';
    if (typeof document !== 'undefined' && document.querySelectorAll) {
      var els = document.querySelectorAll('.photo-wall-item[data-photo-id]');
      for (var i = 0; i < els.length; i++) {
        if (els[i].getAttribute('data-photo-id') === key) {
          if (els[i].parentNode) {
            els[i].parentNode.removeChild(els[i]);
            removedDom = true;
          }
        }
      }
    }
    var remainingCards = grid && grid.querySelectorAll ? grid.querySelectorAll('.photo-wall-item[data-photo-id]').length : -1;
    if (removedDom && grid && window.pwAlbumView && window.pwAlbumGroupKey && remainingCards > 0) {
      var albumCountEl = grid.querySelector('.pw-album-toolbar-meta span');
      if (albumCountEl) albumCountEl.textContent = remainingCards + ' 张照片';
    }
    if ((remainingCards === 0 || (shouldRender !== false && !removedDom)) && before !== window.photoWallData.length && typeof window.renderPhotoWallWithoutReload === 'function') {
      window.renderPhotoWallWithoutReload();
    }
    return before !== window.photoWallData.length;
  }

  async function deleteCloudPhoto(item){
    if (!item || !(item.cloudId || item.id)) return false;
    var id = item.cloudId || item.id;
    var owner = window.currentUser || '', authEpoch = window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0;
    function assertIdentity(){
      if (owner !== (window.currentUser || '') || authEpoch !== (window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0)) throw new Error('identity_changed');
    }
    var authHeaders = typeof window.getUserAuthHeaders === 'function' ? await window.getUserAuthHeaders() : {};
    assertIdentity();
    var controller = new AbortController();
    var timeoutId = setTimeout(function() { controller.abort(); }, 20000);
    try {
      var response = await fetch(apiUrl('/api/photo/delete'), {
        method:'POST', credentials:'include', headers:Object.assign({ 'Content-Type':'application/json' }, authHeaders || {}),
        body:JSON.stringify({ photoId:id }), signal:controller.signal
      });
      if (response.status === 401 && typeof window.refreshUserToken === 'function') {
        var refreshed = await window.refreshUserToken(true);
        assertIdentity();
        if (refreshed) {
          authHeaders = typeof window.getUserAuthHeaders === 'function' ? await window.getUserAuthHeaders() : {};
          assertIdentity();
          response = await fetch(apiUrl('/api/photo/delete'), {
            method:'POST', credentials:'include', headers:Object.assign({ 'Content-Type':'application/json' }, authHeaders || {}),
            body:JSON.stringify({ photoId:id }), signal:controller.signal
          });
        }
      }
      var result = await response.json().catch(function() { return {}; });
      assertIdentity();
      if (!response.ok || !result.ok) throw new Error(result.error || 'cloud_delete_failed');
      return result;
    } catch (err) {
      assertIdentity();
      // A timed out response body is ambiguous too: query without repeating the deletion.
      if (err.name === 'AbortError') {
        var statusController = new AbortController();
        var statusTimeoutId = setTimeout(function() { statusController.abort(); }, 12000);
        try {
          var statusResponse = await fetch(apiUrl('/api/photo/delete-status?photo_id=' + encodeURIComponent(id)), {
            method:'GET', credentials:'include', headers:Object.assign({}, authHeaders || {}), signal:statusController.signal
          });
          var statusResult = await statusResponse.json().catch(function() { return {}; });
          assertIdentity();
          if (statusResponse.ok && statusResult.status === 'deleted') return { ok:true, already_deleted:true };
          throw new Error('delete_status_uncertain');
        } finally { clearTimeout(statusTimeoutId); }
      }
      throw err;
    } finally { clearTimeout(timeoutId); }
  }

  function canDeletePhotoWallPhoto(item) {
    var current = String(window.currentUser || '');
    return !!(item && current && (item.username === current ||
      (typeof window.isAdmin === 'function' && window.isAdmin())));
  }
  window.canDeletePhotoWallPhoto = canDeletePhotoWallPhoto;

  async function deletePhotoWallPhoto(item, opts){
    opts = opts || {};
    if (!item) return { ok:false, error:'missing_photo' };
    var current = window.currentUser || '';
    var deleteEpoch = window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0;
    // L3 修复：管理员判断统一走 window.isAdmin()（由后端 /admin/verify 结果驱动），
    // 移除硬编码用户名 'xxz' 的前端后门式提权通道（后端 /api/photo/delete 仍独立校验权限）
    if (!canDeletePhotoWallPhoto(item)) {
      toast('无权删除这张照片');
      return { ok:false, error:'unauthorized' };
    }
    var id = item.id || item.cloudId;
    addPendingDeletedPhotoId(item.id);
    addPendingDeletedPhotoId(item.cloudId);
    // 立即从本地 UI 移除 + 缓存清除（不等云端返回）
    removePhotoLocal(id, opts.render !== false);
    var deleteResult = null;
    try { deleteResult = await deleteCloudPhoto(item); } catch (err) { console.warn('[PhotoWall] cloud delete failed', err); }
    if (current !== (window.currentUser || '') || deleteEpoch !== (window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0)) {
      return { ok: false, error: 'identity_changed' };
    }
    if (!deleteResult) {
      removePendingDeletedPhotoId(item.id);
      removePendingDeletedPhotoId(item.cloudId);
      // ★ 修复：原"撤销本地移除"调用的是 removePhotoLocal（移除而非恢复），
      // 且只有 opts.render !== false 才重渲染；预览弹窗删除传 {render:false}，
      // 导致云端删除失败后 DOM 卡片消失但数据仍在，UI 与数据不一致。
      // 数据已在下行恢复（mergePhotoLists），无条件重渲染让卡片立即回到网格。
      // ★ 二次修复：mergePhotoLists 只接受**已 normalize** 的项（内部按 imageUrl
      // 判定有效性）。若调用方把原始数据库行直接传进来（字段是 media_url 而非
      // imageUrl），该项会被静默丢弃 —— 照片从墙上消失但云端其实还在，
      // 用户必须刷新才能看到。此处先 normalize 再合并，保证任何入参形态都能恢复。
      var restoredItem = normalizePhotoWallRow(item);
      if (!restoredItem || !restoredItem.imageUrl) restoredItem = item;
      window.photoWallData = mergePhotoLists([restoredItem].concat(window.photoWallData || []), []);
      saveLocalPhotoWallData();
      // P4: 云端删除失败 — 更新 lastFailureAt（不更新 lastSuccessfulLoadedAt）
      lastFailureAt = Date.now();
      window.photoWallDataLoadedAt = lastFailureAt;
      if (typeof window.renderPhotoWallWithoutReload === 'function') window.renderPhotoWallWithoutReload();
      // 云端删除失败，但本地已移除 —— 下次同步时会重新出现
      setPhotoWallSyncStatus('error', '删除同步失败');
      toast('云端删除失败，请稍后重试');
      return { ok:false, error:'cloud_delete_failed' };
    }
    // 云端删除成功后才标记为已删除并刷新成功时间戳，防止浏览器崩溃或回滚后永久丢失照片
    removePendingDeletedPhotoId(item.id);
    removePendingDeletedPhotoId(item.cloudId);
    addDeletedPhotoId(id);
    lastSuccessfulLoadedAt = Date.now();
    window.photoWallDataLoadedAt = lastSuccessfulLoadedAt;
    if (window.XTJHaptics) window.XTJHaptics.play('success');
    broadcastSync('photo_deleted', { photoId: id });
    // The delete response is authoritative. A slow wall refresh must not keep
    // the preview's delete button locked after the photo is already removed.
    Promise.resolve().then(function(){ return loadPhotoWallData(true); }).catch(function(){});
    if (deleteResult.cleanup_pending) {
      setPhotoWallSyncStatus('syncing', '列表已同步，文件清理中');
      toast('照片已从全站移除，原文件正在清理');
    } else {
      setPhotoWallSyncStatus('synced', '已同步');
    }
    return { ok:true, cleanup_pending:!!deleteResult.cleanup_pending, already_deleted:!!deleteResult.already_deleted };
  }

  function extractStoragePath(url){
    if (!url) return null;
    try {
      var parsed = new URL(url);
      var match = parsed.pathname.match(/\/object\/public\/uploads\/(.*)$/) || parsed.pathname.match(/\/uploads\/(.*)$/);
      return match && match[1] ? decodeURIComponent(match[1]) : null;
    } catch (_) { return null; }
  }

  function updatePhotoViewDisplays(item){
    if (!item || item.id == null) return;
    var count = Number(item.views || 0);
    var header = byId('photoPreviewViewsCount');
    if (header && window.photoPreviewCurrent && String(window.photoPreviewCurrent.id) === String(item.id)) header.textContent = count;
    var safeId = (window.CSS && typeof window.CSS.escape === 'function') ? window.CSS.escape(String(item.id)) : String(item.id).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/]/g, '\\]');
    var card = document.querySelector('.photo-wall-item[data-photo-id="' + safeId + '"] .pw-view-count');
    if (card) card.textContent = count;
  }

  var countedPhotoViewers = new Set();
  async function syncPhotoViewCount(item){
    var owner = window.currentUser || '', authEpoch = window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0;
    if (!item || !item.cloudId || !owner) return;
    var key = owner + ':' + item.cloudId;
    if (countedPhotoViewers.has(key)) return;
    var controller = new AbortController(), timer = setTimeout(function(){controller.abort();},10000);
    try {
      var options = { method:'POST', headers:{'Content-Type':'application/json'}, credentials:'include',
        body:JSON.stringify({photo_id:item.cloudId}), signal:controller.signal, background:true, authOwner:owner, authEpoch:authEpoch };
      var response;
      if (window.xtjProtectedFetch) response=await window.xtjProtectedFetch('/api/photo/view',options);
      else { options.headers=Object.assign({},options.headers,await Promise.resolve(window.getUserAuthHeaders ? window.getUserAuthHeaders() : {}));if(owner!==(window.currentUser||'')||authEpoch!==(window.__xtjGetAuthEpoch?window.__xtjGetAuthEpoch():0))return;response=await fetch(apiUrl('/api/photo/view'),options); }
      var result=response ? await response.json().catch(function(){return{};}) : {};
      if (!response || !response.ok || result.ok!==true || !Number.isFinite(result.views) || owner!==(window.currentUser||'') || authEpoch!==(window.__xtjGetAuthEpoch?window.__xtjGetAuthEpoch():0)) return;
      countedPhotoViewers.add(key);if(countedPhotoViewers.size>1000)countedPhotoViewers.delete(countedPhotoViewers.values().next().value);
      item.views=Math.max(Number(item.views)||0,result.views);updatePhotoViewDisplays(item);
    } catch (_) {} finally { clearTimeout(timer); }
  }

  function handleExternalSync(message){
    if (!message || typeof message !== 'object' || typeof message.type !== 'string') return;
    if (message.type !== 'photo_deleted' && message.type !== 'photo_added') return;
    // photoId 兼容 string / number / uuid 对象字符串化
    if (message.type === 'photo_deleted') {
      var deletedId = message.photoId == null ? '' : String(message.photoId);
      if (!deletedId) return;
      addDeletedPhotoId(deletedId);
      removePhotoLocal(deletedId, true);
      setTimeout(function(){
        loadPhotoWallData(true).then(function(){
          if (typeof window.renderPhotoWallWithoutReload === 'function') window.renderPhotoWallWithoutReload();
        });
      }, 120);
    }
    if (message.type === 'photo_added') {
      setTimeout(function(){
        loadPhotoWallData(true).then(function(){
          if (typeof window.renderPhotoWallWithoutReload === 'function') window.renderPhotoWallWithoutReload();
        });
      }, 400);
    }
  }

  function unsubscribePhotoWallRealtime(){
    if (realtimeChannel) {
      try { realtimeChannel.unsubscribe(); } catch(e) {}
      realtimeChannel = null;
    }
  }
  window.addEventListener('beforeunload', unsubscribePhotoWallRealtime);
  window.addEventListener('pagehide', unsubscribePhotoWallRealtime);

  function subscribePhotoWallRealtime(){
    if (!window.currentUser) return;
    if (!window.sb) return;
    if (realtimeChannel) {
      var state = realtimeChannel.state;
      if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT' || state === 'CLOSED') {
        unsubscribePhotoWallRealtime();
      } else {
        return;
      }
    }
    try {
      realtimeChannel = window.sb.channel('photo-wall-realtime')
        .on('postgres_changes', { event:'*', schema:'public', table:'posts', filter:'media_type=eq.' + (window.PHOTO_WALL_MARKER || MARKER) }, function(payload){
          if (!payload) return;
          if (payload.eventType === 'DELETE') {
            if (payload.old && payload.old.id != null) handleExternalSync({ type:'photo_deleted', photoId: payload.old.id });
            return;
          }
          if (payload.eventType === 'UPDATE' && payload.new) {
            var updated = normalizePhotoWallRow(payload.new);
            if (!updated.imageUrl) {
              handleExternalSync({ type:'photo_deleted', photoId: payload.new.id });
              return;
            }
            var existing = (window.photoWallData || []).find(function(p){
              return p && (String(p.cloudId || p.id) === String(payload.new.id));
            });
            if (existing && existing.imageUrl === updated.imageUrl && existing.caption === updated.caption) {
              if (Number.isFinite(updated.views) && updated.views !== existing.views) {
                existing.views = updated.views;
                updatePhotoViewDisplays(existing);
              }
              return;
            }
          }
          loadPhotoWallData(true).then(function(){
            if (typeof window.renderPhotoWallWithoutReload === 'function') window.renderPhotoWallWithoutReload();
          });
        })
        .subscribe(function(status){
          if (status !== 'SUBSCRIBED') return;
          var wrap = byId('pwSyncStatus');
          // 列表刷新失败后的错误态不能被频道连上这一下盖成「已同步」。
          if (window.photoWallLoadError || (wrap && wrap.classList.contains('is-error'))) return;
          setPhotoWallSyncStatus('synced', '已同步');
        });
    } catch (err) {
      console.warn('[PhotoWall] realtime subscribe failed', err);
      realtimeChannel = null;
    }
  }

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      bc = new BroadcastChannel('xtj_photo_sync');
      bc.onmessage = function(event){ handleExternalSync(event.data); };
      // 有 BroadcastChannel 时不重复监听 storage 事件
    } catch (_) { bc = null; }
  }

  if (!bc) {
    window.addEventListener('storage', function(event){
      if (event.key !== SYNC_KEY || !event.newValue) return;
      try { handleExternalSync(JSON.parse(event.newValue)); } catch (_) {}
    });
  }

  // Tab 聚焦/切回时自动重新同步（防止离线期间错过删除事件）
  var _lastVisibilitySync = 0;
  function reconcilePhotoWallAfterResume(){
    if (!navigator.onLine || !window.currentUser) return;
    var wallPanel = byId('panelAi');
    if (wallPanel && !wallPanel.classList.contains('active')) return;
    var now = Date.now();
    if (now - _lastVisibilitySync < 5000) return; // 5秒内不重复
    _lastVisibilitySync = now;
    subscribePhotoWallRealtime();
    // ★ 修复（切回浪费流量）：从后台/别的 App 回来不必每次都 force 重拉。
    //   列表有实时订阅 + BroadcastChannel 兜底，只有距上次成功拉取超过同步窗口
    //   或本地根本没有数据时才需要重新拉；否则直接复用内存数据、只补懒加载泵。
    // ★ 2026-11-27：与列表 TTL 解耦——用独立的 RESUME_SYNC_TTL_MS，这样列表
    //   TTL 放宽到 10 分钟省请求，但离线回来超过同步窗口仍会强制同步一次，
    //   不会因 TTL 变长而错过离线期间的删除/新增。
    var needFresh = !Array.isArray(window.photoWallData) || !window.photoWallData.length ||
      !lastSuccessfulLoadedAt || (now - lastSuccessfulLoadedAt >= RESUME_SYNC_TTL_MS);
    if (!needFresh) {
      if (typeof window.loadVisiblePhotoWallImages === 'function') {
        window.loadVisiblePhotoWallImages(document.getElementById('photoGrid'), 6);
      }
      return Promise.resolve();
    }
    return loadPhotoWallData(true).then(function(){
      if (typeof window.renderPhotoWallWithoutReload === 'function') window.renderPhotoWallWithoutReload();
    });
  }
  document.addEventListener('visibilitychange', function(){
    if (!document.hidden) reconcilePhotoWallAfterResume();
  });
  window.addEventListener('online', reconcilePhotoWallAfterResume);
  window.addEventListener('pageshow', reconcilePhotoWallAfterResume);

  window.setPhotoWallSyncStatus = setPhotoWallSyncStatus;
  window.addDeletedPhotoId = addDeletedPhotoId;
  window.__xtjGetDeletedPhotoIds = getDeletedIds;
  window.pendingDeletedPhotoIds = pendingDeletedPhotoIds;
  window.saveLocalPhotoWallData = saveLocalPhotoWallData;
  window.normalizePhotoWallRow = normalizePhotoWallRow;
  window.extractStoragePath = extractStoragePath;
  window.updatePhotoViewDisplays = updatePhotoViewDisplays;
  window.broadcastSync = broadcastSync;
  window.loadPhotoWallData = loadPhotoWallData;
  window.loadMorePhotos = loadMorePhotos;
  window.hasMorePhotos = hasMorePhotos;
  window.deletePhotoWallPhoto = deletePhotoWallPhoto;
  window.syncPhotoViewCount = syncPhotoViewCount;
})();
