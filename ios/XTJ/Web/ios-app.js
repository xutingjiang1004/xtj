/* 仅原生 iOS App。Safari / 添加到主屏幕 / 安卓不会执行。底部 Dock 保持网页原样。 */
(function () {
  'use strict';
  var root = document.documentElement;
  if (!root.classList.contains('xtj-ios-app')) return;
  if (window.__xtjIosAppBooted) return;
  window.__xtjIosAppBooted = true;

  function bridge(name) {
    try {
      return window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers[name];
    } catch (_) {
      return null;
    }
  }

  function post(name, payload) {
    var handler = bridge(name);
    if (!handler) return false;
    try {
      handler.postMessage(payload || {});
      return true;
    } catch (_) {
      return false;
    }
  }

  function wrapHaptics() {
    var api = window.XTJHaptics;
    if (!api || api.__xtjNativeWrapped) return;
    var original = typeof api.play === 'function' ? api.play.bind(api) : null;
    api.play = function (kind, options) {
      var enabled = true;
      try { enabled = typeof api.enabled === 'function' ? api.enabled() : true; } catch (_) {}
      if (!enabled) return false;
      var milestone = !!(options && options.milestone);
      if (post('xtjHaptic', { kind: kind || 'selection', milestone: milestone })) return true;
      return original ? original(kind, options) : false;
    };
    api.__xtjNativeWrapped = true;
  }

  function syncTheme() {
    var dark = root.getAttribute('data-theme') === 'dark';
    post('xtjStatusBar', { dark: dark });
  }

  function ensureOffline() {
    if (!document.getElementById('xtjIosOffline')) {
      var offline = document.createElement('div');
      offline.id = 'xtjIosOffline';
      offline.className = 'xtj-ios-offline';
      offline.setAttribute('role', 'status');
      offline.textContent = '网络不可用，恢复后会自动重试';
      document.body.appendChild(offline);
    }
    root.classList.toggle('xtj-ios-offline', navigator.onLine === false);
  }

  var NATIVE_PICK_INPUTS = {
    fileInp: true,
    photoFileInput: true,
    dockChatFileInp: true,
    aiChatFileInp: true,
    dtFileInp: true,
    avatarUploadInput: true,
    profileImageUpload: true,
    postEditFileInput: true,
    aiAvatarFileInput: true,
    grpCreateAvatarInput: true,
    groupImageInput: true,
    grpAvatarUploadInput: true
  };

  function nativePickAllowed(input) {
    if (!input || input.tagName !== 'INPUT' || input.type !== 'file' || !input.id || input.disabled) return false;
    if (window.XTJ_IOS_NATIVE_PICKER === false) return false;
    var mode = input.getAttribute('data-xtj-native-picker');
    if (mode === 'off') return false;
    if (mode === 'on') return true;
    return !!NATIVE_PICK_INPUTS[input.id];
  }

  function requestNativePick(input) {
    if (!nativePickAllowed(input) || !bridge('xtjPhotoPick')) return false;
    post('xtjPhotoPick', {
      inputId: input.id,
      multiple: !!input.multiple,
      accept: input.getAttribute('accept') || '',
      source: input.hasAttribute('capture') ? 'camera' : ''
    });
    return true;
  }

  function bindPhotoPicker() {
    var proto = window.HTMLInputElement && HTMLInputElement.prototype;
    if (proto && !proto.click.__xtjNativePick) {
      var originalClick = proto.click;
      var wrappedClick = function () {
        if (this && this.type === 'file' && requestNativePick(this)) return;
        return originalClick.apply(this, arguments);
      };
      wrappedClick.__xtjNativePick = true;
      proto.click = wrappedClick;
    }
    document.addEventListener('click', function (event) {
      var input = event.target;
      if (!input || input.tagName !== 'INPUT' || input.type !== 'file') return;
      if (!requestNativePick(input)) return;
      event.preventDefault();
      event.stopPropagation();
    }, true);
  }

  var pendingPhotos = { inputId: '', partial: {}, files: {} };
  function decodeBase64(raw) {
    var binary = atob(String(raw || ''));
    var bytes = new Uint8Array(binary.length);
    for (var j = 0; j < binary.length; j++) bytes[j] = binary.charCodeAt(j);
    return bytes;
  }

  window.xtjNativeDeliverPhotos = function (inputId, items, done) {
    try {
      if (!inputId || !items || !items.length) return false;
      if (pendingPhotos.inputId !== inputId) pendingPhotos = { inputId: inputId, partial: {}, files: {} };
      for (var i = 0; i < items.length; i++) {
        var item = items[i] || {};
        var idx = typeof item.index === 'number' ? item.index : i;
        var bytes = decodeBase64(item.data);
        var openPart = pendingPhotos.partial[idx];
        if (item.lastPart === false) {
          if (!openPart) openPart = pendingPhotos.partial[idx] = { name: item.name || ('file-' + (idx + 1)), type: item.type || 'application/octet-stream', chunks: [] };
          openPart.chunks.push(bytes);
        } else if (openPart) {
          openPart.chunks.push(bytes);
          pendingPhotos.files[idx] = new File(openPart.chunks, item.name || openPart.name, { type: item.type || openPart.type });
          delete pendingPhotos.partial[idx];
        } else {
          pendingPhotos.files[idx] = new File([bytes], item.name || ('file-' + (idx + 1)), { type: item.type || 'application/octet-stream' });
        }
      }
      if (done === false) return true;
      var input = document.getElementById(inputId);
      var keys = Object.keys(pendingPhotos.files).map(Number).sort(function (a, b) { return a - b; });
      var files = [];
      for (var k = 0; k < keys.length; k++) files.push(pendingPhotos.files[keys[k]]);
      pendingPhotos = { inputId: '', partial: {}, files: {} };
      if (!input || !files.length || typeof DataTransfer !== 'function') return false;
      var transfer = new DataTransfer();
      if (input.multiple && input.files && input.files.length) {
        for (var e = 0; e < input.files.length; e++) transfer.items.add(input.files[e]);
      }
      for (var f = 0; f < files.length; f++) transfer.items.add(files[f]);
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    } catch (_) {
      pendingPhotos = { inputId: '', partial: {}, files: {} };
      return false;
    }
  };

  var pendingMenu = null;
  window.xtjNativeMenuPick = function (id) {
    if (!pendingMenu) return;
    var item = pendingMenu[id];
    pendingMenu = null;
    if (item && typeof item.click === 'function') item.click();
  };

  var openingNativeMenu = false;
  function bindPostToolsMenu() {
    document.addEventListener('click', function (event) {
      var trigger = event.target && event.target.closest && event.target.closest('.post-tools-trigger');
      if (!trigger || !bridge('xtjNativeMenu') || openingNativeMenu) return;
      event.preventDefault();
      event.stopPropagation();
      openingNativeMenu = true;
      trigger.click();
      setTimeout(function () {
        openingNativeMenu = false;
        var menu = document.querySelector('.post-tools-menu');
        if (!menu) return;
        var buttons = menu.querySelectorAll('[role="menuitem"]');
        var items = [];
        pendingMenu = {};
        for (var i = 0; i < buttons.length; i++) {
          var btn = buttons[i];
          var id = btn.getAttribute('data-post-tool') || ('item-' + i);
          pendingMenu[id] = btn;
          items.push({
            id: id,
            title: (btn.textContent || '').trim() || id,
            destructive: btn.getAttribute('data-destructive') === '1'
          });
        }
        if (typeof window.closePostToolsMenu === 'function') window.closePostToolsMenu(true);
        post('xtjNativeMenu', { title: '帖子', items: items });
      }, 40);
    }, true);
  }

  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var result = String(reader.result || '');
        var comma = result.indexOf(',');
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  function saveBlob(blob) {
    if (!blob) return Promise.resolve(false);
    return blobToBase64(blob).then(function (data) {
      return post('xtjSaveImage', { data: data, type: blob.type || 'image/jpeg' });
    });
  }

  function bindDownloads() {
    function handleAnchor(link, event) {
      if (!link || !bridge('xtjSaveImage')) return false;
      var href = link.getAttribute('href') || '';
      if (!href) return false;
      if (event) {
        event.preventDefault();
        event.stopPropagation();
      }
      fetch(href).then(function (res) { return res.blob(); }).then(saveBlob).catch(function () {
        post('xtjSaveImage', { url: href });
      });
      return true;
    }
    document.addEventListener('click', function (event) {
      var link = event.target && event.target.closest && event.target.closest('a[download]');
      handleAnchor(link, event);
    }, true);
    var proto = window.HTMLAnchorElement && HTMLAnchorElement.prototype;
    if (proto && !proto.click.__xtjNativeSave) {
      var originalClick = proto.click;
      var wrappedClick = function () {
        if (this && this.hasAttribute && this.hasAttribute('download') && handleAnchor(this)) return;
        return originalClick.apply(this, arguments);
      };
      wrappedClick.__xtjNativeSave = true;
      proto.click = wrappedClick;
    }
  }

  function bindShare() {
    document.addEventListener('click', function (event) {
      var shareBtn = event.target && event.target.closest && event.target.closest('.pp-share-btn, [data-post-tool="share"]');
      if (!shareBtn || !bridge('xtjShare')) return;
    }, true);
  }

  function boot() {
    wrapHaptics();
    ensureOffline();
    syncTheme();
    bindPhotoPicker();
    bindPostToolsMenu();
    bindDownloads();
    bindShare();
    window.addEventListener('online', ensureOffline);
    window.addEventListener('offline', ensureOffline);
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      wrapHaptics();
      if (window.XTJHaptics && window.XTJHaptics.__xtjNativeWrapped) clearInterval(timer);
      if (tries > 40) clearInterval(timer);
    }, 150);
    new MutationObserver(syncTheme).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}());
