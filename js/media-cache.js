(function () {
  'use strict';
  window.xtjMediaSaveData = function () {
    try {
      // FIX CACHE-05: 用户显式选择优先于系统省流量。旧写法用 || 时，系统 saveData
      // 为 true 会让按钮永远关不掉（每次点击都写回 'off' 却仍是开启态）。
      var pref = localStorage.getItem('xtj_media_save_data');
      // 默认开启减少原图预加载（与历史行为一致）；用户显式 'off' 必须生效，
      // 不再被系统 saveData 覆盖。'on' 与未设置都返回 true。
      return pref !== 'off';
    } catch (_) { return true; }
  };
  window.xtjMediaPreviewUrl = function (value) {
    try {
      var url = new URL(value, location.href);
      if (url.origin !== location.origin || !/^\/api\/(?:photo\/(?:[0-9a-f-]{36}|shared\/[A-Za-z0-9_-]+\/[0-9a-f-]{36})\/media|post\/[0-9a-f-]{36}\/media\/\d+)$/.test(url.pathname)) return value;
      url.searchParams.set('preview', '1'); return url.href;
    } catch (_) { return value; }
  };
  window.xtjObserveServiceResponse = function (response, payload) {
    var status = response && response.headers && typeof response.headers.get === 'function' ? response.headers.get('X-XTJ-Service-Status') : '';
    if (status === 'egress_quota_exceeded' || payload && payload.code === 'egress_quota_exceeded') window.__xtjServiceRestrictedUntil = Date.now() + 60000;
  };
  function clearLocalFeedCachesSync() {
    try {
      localStorage.removeItem('xtj_feed_cache_v1');
      Object.keys(localStorage).forEach(function (key) { if (key.indexOf('xtj_author_posts_v1:') === 0) localStorage.removeItem(key); });
    } catch (_) {}
  }
  var hasSw = ('serviceWorker' in navigator) && window.isSecureContext;
  var registering = hasSw
    ? navigator.serviceWorker.register('/chat-notifications-sw.js', { scope: '/', updateViaCache: 'none' }).catch(function () { return null; })
    : Promise.resolve(null);
  if (hasSw) {
    window.xtjSeedOriginalMedia = async function (url, blob) {
      var registration = await registering;
      var worker = navigator.serviceWorker.controller || registration && registration.active;
      if (!worker) return false;
      return new Promise(function (resolve) {
        var channel = new MessageChannel(), timer = setTimeout(done, 30000), settled = false;
        function done(ok) { if (settled) return; settled = true; clearTimeout(timer); channel.port1.close(); resolve(ok === true); }
        channel.port1.onmessage = function (event) { done(event.data && event.data.ok); };
        try { worker.postMessage({ type: 'XTJ_SEED_ORIGINAL_MEDIA', url: url, blob: blob }, [channel.port2]); }
        catch (_) { channel.port2.close(); done(false); }
      });
    };
  }
  window.xtjClearOriginalMediaCache = async function () {
    // 立即同步清理 localStorage 缓存，防止等待 SW 期间切号/刷新读到上一账号帖子。
    clearLocalFeedCachesSync();
    if (hasSw) {
      var registration = await registering;
      var worker = navigator.serviceWorker.controller || registration && registration.active;
      if (worker) await new Promise(function (resolve) {
        var channel = new MessageChannel(), timer = setTimeout(done, 3000), settled = false;
        function done() { if (settled) return; settled = true; clearTimeout(timer); channel.port1.close(); resolve(); }
        channel.port1.onmessage = done;
        try { worker.postMessage({ type: 'XTJ_CLEAR_ORIGINAL_MEDIA' }, [channel.port2]); }
        catch (_) { channel.port2.close(); done(); }
      });
    }
    if ('caches' in window) { await caches.delete('xtj-original-media-v1').catch(function () {}); await caches.delete('xtj-signed-media-v1').catch(function () {}); }
  };
  if (hasSw) {
    navigator.serviceWorker.addEventListener('message', function (event) {
      if (event.data && event.data.type === 'XTJ_SERVICE_RESTRICTED') window.__xtjServiceRestrictedUntil = Date.now() + 60000;
    });
  }
})();
