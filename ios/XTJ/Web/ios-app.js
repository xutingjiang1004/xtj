/* 仅原生 iOS App。Safari / 添加到主屏幕 / 安卓不会执行。底部导航由原生 iOS 27 标签栏接管。 */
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

  function thinkingModeOff() {
    try { return localStorage.getItem('xtj_ai_thinking_mode') === 'off'; } catch (_) { return false; }
  }

  function wrapHaptics() {
    var api = window.XTJHaptics;
    if (!api || api.__xtjNativeWrapped) return;
    var original = typeof api.play === 'function' ? api.play.bind(api) : null;
    var lastReplyPulseAt = 0;
    api.play = function (kind, options) {
      var enabled = true;
      try { enabled = typeof api.enabled === 'function' ? api.enabled() : true; } catch (_) {}
      if (!enabled) return false;
      var milestone = !!(options && options.milestone);
      var now = Date.now();
      // 关闭思考时，正文整段出现。页面会连发「开始回复」和「回复完成」两次触感，手机上只留一次。
      if (kind === 'success' && milestone && thinkingModeOff() && now - lastReplyPulseAt < 400) return true;
      if (kind === 'selection' && milestone) lastReplyPulseAt = now;
      var nativeKind = kind || 'selection';
      if (post('xtjHaptic', { kind: nativeKind, milestone: milestone })) return true;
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

  var lastMenuAnchorEl = null;
  var lastPostToolsTrigger = null;

  function requestNativePick(input) {
    if (!nativePickAllowed(input) || !bridge('xtjPhotoPick')) return false;
    var anchorEl = lastMenuAnchorEl;
    var inputRect = input.getBoundingClientRect ? input.getBoundingClientRect() : null;
    if ((!anchorEl || !anchorEl.getBoundingClientRect) && inputRect && inputRect.width > 2) anchorEl = input;
    post('xtjPhotoPick', {
      inputId: input.id,
      multiple: !!input.multiple,
      accept: input.getAttribute('accept') || '',
      source: input.hasAttribute('capture') ? 'camera' : '',
      anchor: anchorFrom(anchorEl || input)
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
  function finishNativePostMenu() {
    pendingMenu = null;
    root.classList.remove('xtj-ios-native-menu');
    if (typeof window.closePostToolsMenu === 'function') window.closePostToolsMenu(true);
  }

  window.xtjNativeMenuPick = function (id) {
    if (!pendingMenu) return;
    var item = pendingMenu[id];
    pendingMenu = null;
    root.classList.remove('xtj-ios-native-menu');
    if (item && typeof item === 'function') item();
    else if (item && typeof item.click === 'function') item.click();
    if (typeof window.closePostToolsMenu === 'function') window.closePostToolsMenu(true);
    if (typeof window.closeDockChatConversationMenu === 'function') window.closeDockChatConversationMenu(true);
  };

  window.xtjNativeMenuCancel = function () {
    finishNativePostMenu();
  };

  var openingNativeMenu = false;
  function collectPostToolsMenu() {
    var menu = document.querySelector('.post-tools-menu');
    if (!menu) return null;
    menu.style.setProperty('display', 'none', 'important');
    var buttons = menu.querySelectorAll('[role="menuitem"]');
    if (!buttons.length) return null;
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
    return items;
  }

  function presentNativePostMenu() {
    var tries = 0;
    (function waitForMenu() {
      var items = collectPostToolsMenu();
      if (items && items.length) {
        openingNativeMenu = false;
        setTimeout(function () {
          post('xtjNativeMenu', { title: '帖子', items: items, anchor: anchorFrom(lastPostToolsTrigger || document.querySelector('.post-tools-trigger[aria-expanded="true"]')) });
        }, 280);
        return;
      }
      tries += 1;
      if (tries < 25) {
        setTimeout(waitForMenu, 32);
        return;
      }
      openingNativeMenu = false;
      root.classList.remove('xtj-ios-native-menu');
    }());
  }

  function anchorFrom(el) {
    if (!el || !el.getBoundingClientRect) return null;
    var rect = el.getBoundingClientRect();
    return {
      x: rect.left,
      y: rect.top,
      width: Math.max(1, rect.width),
      height: Math.max(1, rect.height)
    };
  }

  function presentNativeItems(title, items, anchorEl) {
    if (!items || !items.length || !bridge('xtjNativeMenu')) return false;
    pendingMenu = {};
    var payload = [];
    for (var i = 0; i < items.length; i++) {
      pendingMenu[items[i].id] = items[i].run;
      payload.push({ id: items[i].id, title: items[i].title, destructive: !!items[i].destructive });
    }
    post('xtjNativeMenu', { title: title || '', items: payload, anchor: anchorFrom(anchorEl) });
    return true;
  }

  function bindNativeAppMenus() {
    document.addEventListener('click', function (event) {
      var hit = event.target && event.target.closest && event.target.closest('button, label, a, [role="button"], input[type="file"]');
      if (hit) lastMenuAnchorEl = hit;
    }, true);
    document.addEventListener('click', function (event) {
      var moreBtn = event.target && event.target.closest && event.target.closest('.ai-chat-more-btn');
      if (moreBtn && bridge('xtjNativeMenu') && !openingNativeMenu) {
        event.preventDefault();
        event.stopPropagation();
        openingNativeMenu = true;
        moreBtn.click();
        openingNativeMenu = false;
        setTimeout(function () {
          var buttons = document.querySelectorAll('.ai-chat-more-menu button, .ai-chat-more-menu [role="menuitem"]');
          var items = [];
          for (var i = 0; i < buttons.length; i++) {
            (function (btn) {
              items.push({
                id: btn.getAttribute('data-ai-action') || ('more-' + i),
                title: (btn.textContent || '').trim(),
                destructive: /删除/.test(btn.textContent || ''),
                run: function () { btn.click(); }
              });
            }(buttons[i]));
          }
          var menu = document.querySelector('.ai-chat-more-menu');
          if (menu) menu.hidden = true;
          presentNativeItems('', items, moreBtn);
        }, 40);
        return;
      }
      var aiTrigger = event.target && event.target.closest && event.target.closest('#aiToolsBtn, .ai-tools-trigger');
      if (aiTrigger && bridge('xtjNativeMenu')) {
        event.preventDefault();
        event.stopPropagation();
        presentNativeItems('AI 工具', [
          { id: 'chat', title: '小猫AI', run: function () { var btn = document.querySelector('#aiToolsMenu [data-ai-tool="chat"]'); if (btn) btn.click(); } },
          { id: 'research', title: '深入研究', run: function () { var btn = document.querySelector('#aiToolsMenu [data-ai-tool="research"]'); if (btn) btn.click(); } },
          { id: 'search', title: '站内搜索', run: function () { var btn = document.querySelector('#aiToolsMenu [data-ai-tool="search"]'); if (btn) btn.click(); } }
        ], aiTrigger);
        return;
      }
      var imageRow = event.target && event.target.closest && event.target.closest('[data-image-kind]');
      if (imageRow && bridge('xtjNativeMenu')) {
        setTimeout(function () {
          var menu = document.getElementById('profileImageMenu');
          if (menu && menu.open) menu.close();
          var clearBtn = menu && menu.querySelector('[data-profile-image-action="clear"]');
          var items = [{
            id: 'choose',
            title: '更换照片',
            run: function () {
              var btn = document.querySelector('#profileImageMenu [data-profile-image-action="choose"]');
              if (btn) btn.click();
            }
          }];
          if (clearBtn && !clearBtn.hidden) {
            items.push({
              id: 'clear',
              title: '移除图片',
              destructive: true,
              run: function () { clearBtn.click(); }
            });
          }
          var titleEl = imageRow.querySelector('span');
          presentNativeItems((titleEl && titleEl.textContent) || '更换照片', items, imageRow);
        }, 0);
        return;
      }
      var conversation = event.target && event.target.closest && event.target.closest('#dockChatConversationBtn');
      if (conversation && bridge('xtjNativeMenu') && !openingNativeMenu) {
        event.preventDefault();
        event.stopPropagation();
        openingNativeMenu = true;
        conversation.click();
        openingNativeMenu = false;
        setTimeout(function () {
          var buttons = document.querySelectorAll('#dockChatConversationMenuActions [data-chat-conversation-action]');
          var items = [];
          for (var i = 0; i < buttons.length; i++) {
            (function (btn) {
              items.push({
                id: btn.getAttribute('data-chat-conversation-action') || ('item-' + i),
                title: (btn.textContent || '').replace('›', '').trim(),
                destructive: btn.classList.contains('is-destructive'),
                run: function () { btn.click(); }
              });
            }(buttons[i]));
          }
          if (typeof window.closeDockChatConversationMenu === 'function') window.closeDockChatConversationMenu(true);
          presentNativeItems('会话设置', items, conversation);
        }, 80);
      }
    }, true);
  }

  function wrapNativeConfirm() {
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      if (typeof window.xtjConfirm === 'function' && !window.xtjConfirm.__xtjNativeConfirm && bridge('xtjNativeConfirm')) {
        var original = window.xtjConfirm;
        var wrapped = function (title, message, okText) {
          return new Promise(function (resolve) {
            window.__xtjNativeConfirmResolve = resolve;
            if (!post('xtjNativeConfirm', { title: title || '确认操作', message: message || '', okText: okText || '确认' })) {
              resolve(original(title, message, okText));
            }
          });
        };
        wrapped.__xtjNativeConfirm = true;
        window.xtjConfirm = wrapped;
        clearInterval(timer);
      }
      if (tries > 40) clearInterval(timer);
    }, 150);
  }

  window.xtjNativeConfirmDone = function (ok) {
    var resolve = window.__xtjNativeConfirmResolve;
    window.__xtjNativeConfirmResolve = null;
    if (typeof resolve === 'function') resolve(!!ok);
  };

  function bindPostToolsMenu() {
    document.addEventListener('click', function (event) {
      var trigger = event.target && event.target.closest && event.target.closest('.post-tools-trigger');
      if (!trigger || !bridge('xtjNativeMenu') || openingNativeMenu) return;
      event.preventDefault();
      event.stopPropagation();
      openingNativeMenu = true;
      lastPostToolsTrigger = trigger;
      root.classList.add('xtj-ios-native-menu');
      trigger.click();
      presentNativePostMenu();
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

  var blobByUrl = {};
  function rememberBlobUrls() {
    var urlApi = window.URL || window.webkitURL;
    if (!urlApi || typeof urlApi.createObjectURL !== 'function' || urlApi.createObjectURL.__xtjNativeSave) return;
    var originalCreate = urlApi.createObjectURL.bind(urlApi);
    var originalRevoke = typeof urlApi.revokeObjectURL === 'function' ? urlApi.revokeObjectURL.bind(urlApi) : null;
    var wrappedCreate = function (obj) {
      var url = originalCreate(obj);
      if (url && obj) blobByUrl[url] = obj;
      return url;
    };
    wrappedCreate.__xtjNativeSave = true;
    urlApi.createObjectURL = wrappedCreate;
    if (originalRevoke) {
      urlApi.revokeObjectURL = function (url) {
        if (url) delete blobByUrl[url];
        return originalRevoke(url);
      };
    }
  }

  function dataUrlToBlob(href) {
    var comma = href.indexOf(',');
    if (comma < 0) throw new Error('bad data url');
    var header = href.slice(0, comma);
    var payload = href.slice(comma + 1);
    var mime = 'application/octet-stream';
    var mimeMatch = header.match(/^data:([^;,]+)/i);
    if (mimeMatch && mimeMatch[1]) mime = mimeMatch[1];
    var binary = /;base64/i.test(header) ? atob(payload) : decodeURIComponent(payload);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  function readHrefBlob(href) {
    if (href.indexOf('blob:') === 0 && blobByUrl[href]) {
      return Promise.resolve(blobByUrl[href]);
    }
    if (href.indexOf('data:') === 0) {
      try { return Promise.resolve(dataUrlToBlob(href)); } catch (err) { return Promise.reject(err); }
    }
    return fetch(href, { credentials: 'include' }).then(function (res) {
      if (!res || !res.ok) throw new Error('fetch failed');
      return res.blob();
    }).catch(function () {
      return new Promise(function (resolve, reject) {
        try {
          var xhr = new XMLHttpRequest();
          xhr.open('GET', href);
          xhr.responseType = 'blob';
          xhr.onload = function () {
            if (xhr.response) resolve(xhr.response);
            else reject(new Error('empty blob'));
          };
          xhr.onerror = reject;
          xhr.send();
        } catch (err) {
          reject(err);
        }
      });
    });
  }

  function bindDownloads() {
    function handleAnchor(link, event) {
      if (!link || !bridge('xtjSaveImage')) return false;
      var href = link.getAttribute('href') || '';
      if (!href) return false;
      var downloadName = link.getAttribute('download') || '';
      var maybeImage = href.indexOf('blob:') === 0 || href.indexOf('data:image') === 0 || href.indexOf('/media') >= 0 || /\.(png|jpe?g|gif|webp|heic|heif|bmp)(\?|$)/i.test(downloadName + ' ' + href);
      if (!maybeImage) return false;
      if (event) {
        event.preventDefault();
        event.stopPropagation();
      }
      readHrefBlob(href).then(function (blob) {
        if (blob && blob.type && blob.type.indexOf('image/') !== 0 && blob.type !== 'application/octet-stream' && blob.type !== '') {
          return false;
        }
        return saveBlob(blob);
      }).catch(function () {
        if (href.indexOf('blob:') !== 0) post('xtjSaveImage', { url: href });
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

  function openChatActions(target) {
    var row = target && target.closest ? (target.closest('.chat-msg-row') || target) : target;
    if (!row) return false;
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window }));
    return !!document.querySelector('.dm-action-overlay');
  }

  window.xtjOpenChatActionsAt = function (x, y) {
    var el = document.elementFromPoint(Number(x) || 0, Number(y) || 0);
    if (!el || !el.closest || !el.closest('.chat-msg, .chat-msg-row')) return false;
    return openChatActions(el);
  };

  function bindChatLongPress() {
    var timer = 0;
    var startX = 0;
    var startY = 0;
    var row = null;
    function clear() {
      if (timer) {
        clearTimeout(timer);
        timer = 0;
      }
      row = null;
    }
    document.addEventListener('touchstart', function (event) {
      var target = event.target && event.target.closest && event.target.closest('.chat-msg');
      if (!target || !event.touches || event.touches.length !== 1) {
        clear();
        return;
      }
      row = target;
      startX = event.touches[0].clientX;
      startY = event.touches[0].clientY;
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () {
        timer = 0;
        if (!row || document.querySelector('.dm-action-overlay')) return;
        if (bridge('xtjNativeMenu') && openChatActions(row)) {
          setTimeout(function () {
            var buttons = document.querySelectorAll('.dm-action-overlay .dm-action-item');
            var items = [];
            for (var i = 0; i < buttons.length; i++) {
              (function (btn) {
                items.push({
                  id: btn.getAttribute('data-dm-action') || ('item-' + i),
                  title: ((btn.querySelector('.dm-action-label') || btn).textContent || '').trim(),
                  destructive: (btn.getAttribute('data-dm-action') || '') === 'delete',
                  run: function () { btn.click(); }
                });
              }(buttons[i]));
            }
            var overlay = document.querySelector('.dm-action-overlay');
            if (overlay) overlay.style.setProperty('display', 'none', 'important');
            presentNativeItems('消息操作', items, row);
          }, 40);
        } else {
          openChatActions(row);
        }
      }, 520);
    }, true);
    document.addEventListener('touchmove', function (event) {
      if (!timer || !event.touches || !event.touches[0]) return;
      if (Math.abs(event.touches[0].clientX - startX) > 10 || Math.abs(event.touches[0].clientY - startY) > 10) clear();
    }, true);
    document.addEventListener('touchend', clear, true);
  }

  function keepComposerFocus() {
    var heldButton = null;
    function composerFor(button) {
      if (!button) return null;
      if (button.id === 'aiChatSendBtn' || (button.closest && button.closest('#aiChatSendBtn'))) {
        return document.getElementById('aiChatMsgInput');
      }
      if (button.id === 'dockChatSendBtn' || (button.closest && button.closest('#dockChatSendBtn'))) {
        return document.getElementById('dockChatInput');
      }
      return null;
    }
    function restore(input) {
      if (!input) return;
      try { input.focus({ preventScroll: true }); } catch (_) {
        try { input.focus(); } catch (__) {}
      }
    }
    function hold(event) {
      var target = event.target;
      var button = target && target.closest && target.closest('#aiChatSendBtn, #dockChatSendBtn');
      var input = composerFor(button);
      if (!button || !input) {
        heldButton = null;
        return;
      }
      if (document.activeElement !== input && document.activeElement !== button) {
        heldButton = null;
        return;
      }
      heldButton = button;
      if (event.cancelable) event.preventDefault();
      restore(input);
    }
    var lastSendAt = 0;
    document.addEventListener('touchstart', hold, { capture: true, passive: false });
    document.addEventListener('pointerdown', hold, true);
    document.addEventListener('touchend', function () {
      var button = heldButton;
      heldButton = null;
      if (!button) return;
      restore(composerFor(button));
      try { button.click(); } catch (_) {}
      restore(composerFor(button));
    }, true);
    document.addEventListener('click', function (event) {
      var target = event.target;
      var button = target && target.closest && target.closest('#aiChatSendBtn, #dockChatSendBtn');
      if (!button) return;
      var now = Date.now();
      if (now - lastSendAt < 450) {
        event.preventDefault();
        event.stopImmediatePropagation();
        restore(composerFor(button));
        return;
      }
      lastSendAt = now;
      restore(composerFor(button));
    }, true);
  }

  function bindShare() {
    var photoShareUntil = 0;
    function sharePayload(text, url) {
      return post('xtjShare', { text: text || '', url: url || '' });
    }
    function isSiteShareLink(value) {
      return typeof value === 'string' && /\/share\/(posts|photos)\/[A-Za-z0-9_-]+/.test(value);
    }
    function presentCopiedShareLink(value) {
      if (Date.now() >= photoShareUntil || !isSiteShareLink(value)) return;
      photoShareUntil = 0;
      sharePayload('分享照片', value);
    }
    document.addEventListener('click', function (event) {
      var photoShare = event.target && event.target.closest && event.target.closest('.pp-share-btn, #ppShareBtn');
      if (photoShare && bridge('xtjShare')) {
        photoShareUntil = Date.now() + 8000;
        return;
      }
      var shareBtn = event.target && event.target.closest && event.target.closest('[data-post-tool="share"]');
      if (!shareBtn || !bridge('xtjShare')) return;
      var postId = shareBtn.getAttribute('data-post-id') || '';
      var url = postId ? (location.origin + '/share/posts/' + encodeURIComponent(postId)) : location.href;
      if (sharePayload(document.title || 'xtj', url)) {
        event.preventDefault();
        event.stopPropagation();
      }
    }, true);
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function' && !navigator.clipboard.writeText.__xtjNativeShare) {
      var originalWrite = navigator.clipboard.writeText.bind(navigator.clipboard);
      var wrappedWrite = function (text) {
        presentCopiedShareLink(text);
        return originalWrite(text);
      };
      wrappedWrite.__xtjNativeShare = true;
      try { navigator.clipboard.writeText = wrappedWrite; } catch (_) {}
    }
    if (navigator.clipboard && typeof navigator.clipboard.write === 'function' && !navigator.clipboard.write.__xtjNativeShare) {
      var originalClipboardWrite = navigator.clipboard.write.bind(navigator.clipboard);
      var wrappedClipboardWrite = function (items) {
        try {
          var item = items && items[0];
          if (item && typeof item.getType === 'function') {
            item.getType('text/plain').then(function (blob) {
              return blob && typeof blob.text === 'function' ? blob.text() : '';
            }).then(presentCopiedShareLink).catch(function () {});
          }
        } catch (_) {}
        return originalClipboardWrite(items);
      };
      wrappedClipboardWrite.__xtjNativeShare = true;
      try { navigator.clipboard.write = wrappedClipboardWrite; } catch (_) {}
    }
    if (bridge('xtjShare')) {
      var nativeShare = function (data) {
        data = data || {};
        var text = data.text || data.title || '';
        var url = data.url || '';
        if (!text && !url) return Promise.reject(new TypeError('Share data missing'));
        if (sharePayload(text, url)) return Promise.resolve();
        return Promise.reject(new Error('share unavailable'));
      };
      try { navigator.share = nativeShare; } catch (_) {}
    }
  }

  function badgeCount(id) {
    var el = document.getElementById(id);
    if (!el) return 0;
    var shown = el.classList.contains('show') || ((el.textContent || '').trim() && getComputedStyle(el).display !== 'none');
    if (!shown) return 0;
    var text = String(el.textContent || '').trim();
    if (!text || text === '0') return 0;
    if (text.indexOf('+') >= 0) return 99;
    var n = parseInt(text, 10);
    return isFinite(n) ? Math.max(0, n) : 0;
  }

  function currentDockTab() {
    if (window.__xtjAiChatActive) return 'ai-chat';
    var active = document.querySelector('.dock-tab.active');
    return (active && active.getAttribute('data-tab')) || 'posts';
  }

  function overlayHidesTabBar() {
    if (root.classList.contains('xtj-keyboard-open')) return true;
    var viewer = document.getElementById('imgViewer');
    if (viewer && (viewer.classList.contains('active') || viewer.getAttribute('aria-hidden') === 'false')) return true;
    var preview = document.getElementById('photoPreviewOverlay');
    if (preview && preview.classList.contains('active')) return true;
    var blocking = document.querySelector('#loginModal.active, #registerModal.active, #postDetailModal.active, #imgViewer.active, #photoPreviewOverlay.active, .chat-flash-viewer, .xtj-prompt-overlay');
    if (blocking) return true;
    return false;
  }

  function publishDockState() {
    post('xtjDockState', {
      tab: currentDockTab(),
      chatBadge: badgeCount('navChatBadge'),
      profileBadge: badgeCount('navReportBadge'),
      hidden: overlayHidesTabBar()
    });
  }

  function activeTabScroller() {
    var tab = currentDockTab();
    if (tab === 'posts') return document.getElementById('panelPosts');
    if (tab === 'chat') return document.getElementById('panelChat') || document.querySelector('#panelChat .chat-thread, #dockChatMessages');
    if (tab === 'ai-chat') return document.querySelector('#panelAiChat .ai-chat-messages, #aiChatMessages, #panelAiChat');
    if (tab === 'ai') return document.getElementById('panelAi') || document.getElementById('photoGrid');
    if (tab === 'profile') return document.querySelector('#panelProfile .dock-profile-container, #panelProfile');
    return document.scrollingElement;
  }

  function bindTabScroll() {
    var report = function (event) {
      var active = activeTabScroller();
      var el = event && event.target && event.target !== document ? event.target : active;
      if (!active) return;
      if (el !== active && !(el && active.contains && active.contains(el) && el.scrollHeight > el.clientHeight + 24)) return;
      if (el !== active) el = active;
      post('xtjTabScroll', {
        y: el.scrollTop || 0,
        h: el.scrollHeight || 0,
        v: el.clientHeight || window.innerHeight || 0
      });
    };
    document.addEventListener('scroll', report, { capture: true, passive: true });
  }

  function bindNativeDock() {
    window.xtjNativeSelectTab = function (tab, reselect) {
      tab = String(tab || '');
      if (!tab) return;
      var tries = 0;
      (function run() {
        if (typeof window.switchDockTab === 'function') {
          window.switchDockTab(tab, reselect ? false : true, { animate: true, source: 'dock-click' });
          publishDockState();
          return;
        }
        tries += 1;
        if (tries < 40) setTimeout(run, 100);
      }());
    };
    window.xtjNativeDockReserve = function (px) {
      var n = Math.max(0, parseInt(px, 10) || 0);
      root.style.setProperty('--xtj-dock-reserve', n + 'px');
      root.style.setProperty('--dock-reserve', n + 'px');
    };
    window.xtjNativeComposerReserve = function (px) {
      var n = Math.max(0, parseInt(px, 10) || 0);
      root.style.setProperty('--xtj-ios-composer-reserve', n + 'px');
    };
    var hookTries = 0;
    var hookTimer = setInterval(function () {
      hookTries += 1;
      if (typeof window.switchDockTab === 'function' && !window.switchDockTab.__xtjNativeDock) {
        var original = window.switchDockTab;
        var wrapped = function () {
          var result = original.apply(this, arguments);
          publishDockState();
          return result;
        };
        wrapped.__xtjNativeDock = true;
        window.switchDockTab = wrapped;
      }
      publishDockState();
      if (hookTries > 40) clearInterval(hookTimer);
    }, 150);
    var dockBar = document.getElementById('dockBar');
    if (dockBar) {
      new MutationObserver(publishDockState).observe(dockBar, {
        subtree: true,
        attributes: true,
        childList: true,
        characterData: true,
        attributeFilter: ['class', 'style']
      });
    }
    new MutationObserver(publishDockState).observe(root, { attributes: true, attributeFilter: ['class'] });
    if (document.body) {
      new MutationObserver(publishDockState).observe(document.body, {
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'aria-hidden', 'hidden', 'style']
      });
    }
    bindTabScroll();
    bindComposerGlass();
    document.addEventListener('xtj:visual-viewport-change', publishDockState);
    document.addEventListener('focusin', publishDockState);
    document.addEventListener('focusout', function () { setTimeout(publishDockState, 80); });
    publishDockState();
  }

  function rectPayload(el) {
    if (!el) return null;
    var style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return null;
    var rect = el.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return null;
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  }

  function visibleComposer() {
    var aiRoot = document.getElementById('aiChatRoot');
    var aiPanel = document.getElementById('panelAiChat');
    var aiPlus = document.getElementById('aiPlusBtn');
    var aiField = document.querySelector('#panelAiChat .ai-chat-input-field') || document.getElementById('aiChatMsgInput');
    var aiSlot = document.querySelector('#panelAiChat .ai-dm-act-slot');
    if (aiPanel && aiRoot && aiPlus && aiField && aiPanel.classList.contains('active') && !aiPanel.classList.contains('hidden')) {
      return { plus: aiPlus, field: aiField, fieldExtra: aiSlot };
    }
    var chatPanel = document.getElementById('panelChat');
    var chatDetail = document.getElementById('dockChatDetailView');
    var chatPlus = document.getElementById('dockChatImgBtn');
    if (chatPlus && !chatPlus.__xtjPlusIcon) {
      chatPlus.__xtjPlusIcon = true;
      chatPlus.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
      chatPlus.setAttribute('aria-label', '添加');
    }
    var chatField = document.querySelector('#dockChatDetailView .chat-input-wrap') || document.getElementById('dockChatInput');
    if (chatPanel && chatPanel.classList.contains('active') && chatDetail && chatPlus && chatField && !chatDetail.classList.contains('hidden')) {
      return { plus: chatPlus, field: chatField };
    }
    return null;
  }

  function publishComposerGlass() {
    var composer = visibleComposer();
    var plus = composer ? rectPayload(composer.plus) : null;
    var field = composer ? rectPayload(composer.field) : null;
    if (field && composer && composer.fieldExtra) {
      var extra = rectPayload(composer.fieldExtra);
      if (extra) {
        var left = Math.min(field.left, extra.left);
        var top = Math.min(field.top, extra.top);
        var right = Math.max(field.left + field.width, extra.left + extra.width);
        var bottom = Math.max(field.top + field.height, extra.top + extra.height);
        field = { left: left, top: top, width: right - left, height: bottom - top };
      }
    }
    var visible = !!(plus && field);
    root.classList.toggle('xtj-composer-glass', visible);
    post('xtjComposerGlass', {
      visible: visible,
      plus: plus || {},
      field: field || {}
    });
  }

  function bindComposerGlass() {
    var tick = function () { publishComposerGlass(); };
    window.addEventListener('resize', tick);
    window.addEventListener('scroll', tick, true);
    document.addEventListener('xtj:visual-viewport-change', tick);
    document.addEventListener('focusin', tick);
    document.addEventListener('focusout', function () { setTimeout(tick, 80); });
    setInterval(tick, 120);
    tick();
  }

  function boot() {
    wrapHaptics();
    ensureOffline();
    syncTheme();
    rememberBlobUrls();
    bindPhotoPicker();
    bindPostToolsMenu();
    bindNativeAppMenus();
    wrapNativeConfirm();
    bindDownloads();
    bindChatLongPress();
    keepComposerFocus();
    bindShare();
    bindNativeDock();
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
