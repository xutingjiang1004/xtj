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
        post('xtjNativeMenu', { title: '帖子', items: items, anchor: anchorFrom(lastPostToolsTrigger || document.querySelector('.post-tools-trigger[aria-expanded="true"]')) });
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
        if (event.stopImmediatePropagation) event.stopImmediatePropagation();
        var aiMenu = document.getElementById('aiToolsMenu');
        if (aiMenu) aiMenu.hidden = true;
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
      var items = collectPostToolsMenu();
      if (items && items.length) {
        openingNativeMenu = false;
        post('xtjNativeMenu', {
          title: '帖子',
          items: items,
          anchor: anchorFrom(trigger)
        });
        return;
      }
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

  function typingTarget(el) {
    if (!el || !el.tagName) return false;
    var tag = el.tagName;
    if (tag === 'TEXTAREA' || el.isContentEditable) return true;
    if (tag !== 'INPUT') return false;
    var type = String(el.type || 'text').toLowerCase();
    return type !== 'button' && type !== 'submit' && type !== 'checkbox' && type !== 'radio' && type !== 'file' && type !== 'hidden' && type !== 'range';
  }

  function overlayHidesTabBar() {
    if (root.classList.contains('xtj-keyboard-open')) return true;
    if (typingTarget(document.activeElement)) return true;
    var viewer = document.getElementById('imgViewer');
    if (viewer && (viewer.classList.contains('active') || viewer.getAttribute('aria-hidden') === 'false')) return true;
    var preview = document.getElementById('photoPreviewOverlay');
    if (preview && preview.classList.contains('active')) return true;
    var blocking = document.querySelector('#loginModal.active, #registerModal.active, #postDetailModal.active, #profileDetailModal.active, #userProfileModal.active, #profileActivityModal.active, #statModal.active, #imgViewer.active, #photoPreviewOverlay.active, .chat-flash-viewer, .xtj-prompt-overlay, .grp-sheet.open, #pwUploadSheet[aria-hidden="false"]');
    if (blocking) return true;
    return false;
  }

  function publishDockState() {
    root.setAttribute('data-xtj-tab', currentDockTab());
    post('xtjDockState', {
      tab: currentDockTab(),
      chatBadge: badgeCount('navChatBadge'),
      profileBadge: badgeCount('navReportBadge'),
      hidden: overlayHidesTabBar()
    });
    syncToastPlacement();
  }

  function toastVisibleFloor() {
    var view = visibleAuthViewport();
    return view.top + view.height;
  }

  function clearToastPlacement(toast) {
    if (!toast) return;
    if (toast.getAttribute('data-xtj-toast-placed') !== '1') return;
    toast.removeAttribute('data-xtj-toast-placed');
    if (toast.style.getPropertyPriority('top') === 'important') toast.style.removeProperty('top');
    if (toast.style.getPropertyPriority('bottom') === 'important') toast.style.removeProperty('bottom');
  }

  function placeToastAt(toast, top) {
    var next = Math.round(top) + 'px';
    if (toast.getAttribute('data-xtj-toast-placed') === '1' && toast.style.getPropertyValue('top') === next) return;
    toast.setAttribute('data-xtj-toast-placed', '1');
    toast.style.setProperty('top', next, 'important');
    toast.style.setProperty('bottom', 'auto', 'important');
  }

  function syncToastPlacement() {
    var toast = document.getElementById('toastContainer');
    if (!toast) return;
    // 加号面板自己摆提示条，避免和面板定位互相覆盖。
    if (plusPanelIsOpen()) return;
    var top = null;
    var modal = authModalOpen();
    var box = modal && modal.querySelector('.modal-box');
    if (box) {
      var rect = box.getBoundingClientRect();
      var floor = toastVisibleFloor();
      if (floor - rect.bottom >= 60) top = rect.bottom + 10;
      else top = safeAreaTop() + 8;
    } else if (currentDockTab() === 'posts' && postsPanelActive()) {
      var nav = document.querySelector('#panelPosts .posts-nav');
      var publish = document.getElementById('publishBox');
      var headerBottom = nav ? nav.getBoundingClientRect().bottom : safeAreaTop() + 56;
      if (publish) {
        var publishRect = publish.getBoundingClientRect();
        if (publishRect.height > 20 && publishRect.bottom > headerBottom + 4 && publishRect.top < window.innerHeight - 48) {
          top = publishRect.bottom + 8;
        } else {
          top = headerBottom + 8;
        }
      }
    }
    if (top == null) {
      clearToastPlacement(toast);
      return;
    }
    placeToastAt(toast, top);
  }

  function bindToastPlacement() {
    syncToastPlacement();
    var panel = document.getElementById('panelPosts');
    if (panel && !panel.__xtjToastScroll) {
      panel.__xtjToastScroll = true;
      panel.addEventListener('scroll', syncToastPlacement, { passive: true });
    }
    window.addEventListener('resize', syncToastPlacement);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', syncToastPlacement);
      window.visualViewport.addEventListener('scroll', syncToastPlacement);
    }
    ['loginModal', 'registerModal'].forEach(function (id) {
      var modal = document.getElementById(id);
      if (!modal || modal.__xtjToastWatch) return;
      modal.__xtjToastWatch = true;
      new MutationObserver(syncToastPlacement).observe(modal, { attributes: true, attributeFilter: ['class', 'aria-hidden'] });
    });
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      var host = document.getElementById('toastContainer');
      var posts = document.getElementById('panelPosts');
      if (posts && !posts.__xtjToastScroll) {
        posts.__xtjToastScroll = true;
        posts.addEventListener('scroll', syncToastPlacement, { passive: true });
      }
      if (host && !host.__xtjToastWatch) {
        host.__xtjToastWatch = true;
        new MutationObserver(function () {
          syncToastPlacement();
          requestAnimationFrame(syncToastPlacement);
        }).observe(host, { childList: true, subtree: true });
        syncToastPlacement();
      }
      if ((host && posts) || tries > 40) clearInterval(timer);
    }, 200);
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
    document.addEventListener('xtj:visual-viewport-change', publishDockState);
    document.addEventListener('focusin', publishDockState);
    document.addEventListener('focusout', function () { setTimeout(publishDockState, 80); });
    publishDockState();
  }

  function promoteInjectedCss() {
    var style = document.getElementById('xtj-native-injected-css');
    if (!style) return;
    var host = document.head || document.documentElement;
    if (host.lastElementChild !== style) host.appendChild(style);
  }

  function watchInjectedCss() {
    promoteInjectedCss();
    var host = document.head || document.documentElement;
    if (!host || host.__xtjCssWatch) return;
    host.__xtjCssWatch = true;
    new MutationObserver(function () { promoteInjectedCss(); }).observe(host, { childList: true });
  }

  function filterPanelOpen() {
    var panel = document.getElementById('postFilterPanel');
    if (!panel || panel.hasAttribute('data-closing')) return null;
    if (panel.style.display === 'none') return null;
    if (window.getComputedStyle(panel).display === 'none') return null;
    return panel;
  }

  function syncFilterGlassPlate() {
    var panel = filterPanelOpen();
    var plate = document.getElementById('xtj-filter-glass-plate');
    if (!panel) {
      if (plate) plate.hidden = true;
      return;
    }
    if (!plate) {
      plate = document.createElement('div');
      plate.id = 'xtj-filter-glass-plate';
      plate.setAttribute('aria-hidden', 'true');
    }
    // 面板在带 transform 的页面层里。模糊层必须和面板做兄弟，不能挂到 body，否则会盖住文字。
    if (panel.parentNode && plate.parentNode !== panel.parentNode) {
      panel.parentNode.insertBefore(plate, panel);
    }
    var rect = panel.getBoundingClientRect();
    plate.hidden = false;
    plate.style.left = Math.round(rect.left) + 'px';
    plate.style.top = Math.round(rect.top) + 'px';
    plate.style.width = Math.round(rect.width) + 'px';
    plate.style.height = Math.round(rect.height) + 'px';
  }

  function settleOpenFilterPanel() {
    var panel = filterPanelOpen();
    var btn = document.getElementById('filterToggleBtn');
    if (!panel || !btn || !document.body) return;
    // #panelPosts 带着 transform，滚动后里面的 fixed 面板会跟着页面层移出屏幕。
    // 面板改挂到 body，再按搜索按钮的屏幕位置放回顶栏下方。
    if (panel.parentNode !== document.body) document.body.appendChild(panel);
    if (window.xtjMorph && typeof window.xtjMorph.abort === 'function') {
      try { window.xtjMorph.abort(panel); } catch (_) {}
    }
    var rect = btn.getBoundingClientRect();
    var vw = window.innerWidth;
    var vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
    var top = Math.round(rect.bottom + 10);
    setImportantStyle(panel, 'position', 'fixed');
    setImportantStyle(panel, 'left', '12px');
    setImportantStyle(panel, 'top', top + 'px');
    setImportantStyle(panel, 'width', Math.max(240, Math.round(vw - 24)) + 'px');
    setImportantStyle(panel, 'max-height', Math.max(220, Math.round(vh - 104 - top)) + 'px');
    setImportantStyle(panel, 'transform', 'none');
    setImportantStyle(panel, 'opacity', '1');
    if (panel.style.getPropertyValue('height')) panel.style.removeProperty('height');
  }

  function setImportantStyle(el, prop, value) {
    if (!el) return;
    if (el.style.getPropertyValue(prop) === value && el.style.getPropertyPriority(prop) === 'important') return;
    el.style.setProperty(prop, value, 'important');
  }

  var revealingFilter = false;

  function revealFilterPanel() {
    if (revealingFilter) return;
    var panel = document.getElementById('postFilterPanel');
    if (!panel || panel.hasAttribute('data-closing') || panel.style.display === 'none' || window.getComputedStyle(panel).display === 'none') {
      syncFilterGlassPlate();
      return;
    }
    revealingFilter = true;
    try {
      revealFilterPanelNow(panel);
    } finally {
      revealingFilter = false;
    }
  }

  function revealFilterPanelNow(panel) {
    settleOpenFilterPanel();
    setImportantStyle(panel, 'opacity', '1');
    setImportantStyle(panel, 'visibility', 'visible');
    setImportantStyle(panel, 'backdrop-filter', 'none');
    setImportantStyle(panel, '-webkit-backdrop-filter', 'none');
    Array.prototype.forEach.call(panel.children, function (child) {
      if (!child || child.nodeType !== 1) return;
      if (child.classList && child.classList.contains('xtj-lg-surface-canvas')) return;
      if (child.getAttribute('aria-hidden') === 'true' && (String(child.style.zIndex) === '2147483000' || child.style.pointerEvents === 'none')) {
        child.remove();
        return;
      }
      setImportantStyle(child, 'opacity', '1');
      setImportantStyle(child, 'visibility', 'visible');
    });
    syncFilterGlassPlate();
  }

  function plusPanelIsOpen() {
    var shell = document.getElementById('aiPlusPanelShell');
    return !!(shell && shell.classList.contains('open') && !shell.classList.contains('is-closing'));
  }

  function placeOpenPlusPanel() {
    var shell = document.getElementById('aiPlusPanelShell');
    var toast = document.getElementById('toastContainer');
    var bar = document.getElementById('aiChatInputBar') || document.querySelector('#panelAiChat .ai-chat-input-bar');
    // 输入条容器顶部比看得见的输入胶囊高出一截。面板要贴在胶囊上方，不能停在容器顶上。
    var pill = document.querySelector('#panelAiChat .ai-dm-composer-pill');
    var anchor = pill || bar;
    var header = document.querySelector('#panelAiChat .ai-chat-header');
    if (toast) {
      toast.style.setProperty('top', 'calc(env(safe-area-inset-top, 0px) + 124px)', 'important');
      toast.style.setProperty('bottom', 'auto', 'important');
      toast.style.setProperty('z-index', '100400', 'important');
    }
    if (!shell || !anchor) return;
    var barTop = anchor.getBoundingClientRect().top;
    if (!(barTop > 80)) return;
    var headerBottom = header ? header.getBoundingClientRect().bottom : 72;
    var toastBottom = headerBottom;
    if (toast && toast.getBoundingClientRect().height > 8) {
      toastBottom = Math.max(toastBottom, toast.getBoundingClientRect().bottom);
    }
    var gap = 8;
    var bottom = Math.max(8, Math.round(window.innerHeight - barTop + gap));
    var maxH = Math.max(180, Math.round(barTop - Math.max(headerBottom, toastBottom) - gap - 8));
    // 页面定位会重写 bottom，并清掉 important。值没变时不要反复写，避免和样式观察互相触发。
    if (shell.style.getPropertyValue('bottom') !== bottom + 'px' || shell.style.getPropertyPriority('bottom') !== 'important') {
      shell.style.setProperty('bottom', bottom + 'px', 'important');
    }
    if (shell.style.getPropertyValue('max-height') !== maxH + 'px' || shell.style.getPropertyPriority('max-height') !== 'important') {
      shell.style.setProperty('max-height', maxH + 'px', 'important');
    }
    var content = shell.querySelector('.ai-plus-panel-content');
    var head = shell.querySelector('.ai-dm-sheet-head');
    if (content) {
      var headH = head ? Math.round(head.getBoundingClientRect().height) : 0;
      var contentMax = Math.max(120, maxH - headH);
      if (content.style.getPropertyValue('max-height') !== contentMax + 'px' || content.style.getPropertyPriority('max-height') !== 'important') {
        content.style.setProperty('max-height', contentMax + 'px', 'important');
      }
      content.style.setProperty('overflow-y', 'auto', 'important');
      content.style.setProperty('min-height', '0', 'important');
    }
  }

  function syncPlusPanelFlag() {
    var open = plusPanelIsOpen();
    root.classList.toggle('xtj-plus-open', open);
    var toast = document.getElementById('toastContainer');
    var shell = document.getElementById('aiPlusPanelShell');
    // 加号面板贴在输入条上方。提示条留在顶栏下面，避免盖住面板选项，也不在面板和输入条之间留出大块空白。
    if (open) {
      placeOpenPlusPanel();
      requestAnimationFrame(placeOpenPlusPanel);
      setTimeout(placeOpenPlusPanel, 160);
      setTimeout(placeOpenPlusPanel, 360);
    } else {
      if (toast && toast.style.getPropertyPriority('top') === 'important') {
        toast.style.removeProperty('top');
        toast.style.removeProperty('bottom');
        toast.style.removeProperty('z-index');
      }
      if (shell && shell.style.getPropertyPriority('bottom') === 'important') {
        shell.style.removeProperty('bottom');
        shell.style.removeProperty('max-height');
      }
      var closedContent = shell && shell.querySelector('.ai-plus-panel-content');
      if (closedContent && closedContent.style.getPropertyPriority('max-height') === 'important') {
        closedContent.style.removeProperty('max-height');
        closedContent.style.removeProperty('overflow-y');
        closedContent.style.removeProperty('min-height');
      }
      syncToastPlacement();
    }
  }

  function reassertOpenPlusPanel() {
    if (!plusPanelIsOpen()) return;
    placeOpenPlusPanel();
  }

  function watchPlusPanelStyles() {
    var shell = document.getElementById('aiPlusPanelShell');
    if (!shell) return;
    if (!shell.__xtjPlusStyleWatch) {
      shell.__xtjPlusStyleWatch = true;
      // 页面定位会直接改 bottom / max-height，并清掉 important。样式一被改写就重新贴回顶栏下方。
      new MutationObserver(reassertOpenPlusPanel).observe(shell, {
        attributes: true,
        attributeFilter: ['style', 'class']
      });
    }
    var content = shell.querySelector('.ai-plus-panel-content');
    if (!content || content.__xtjPlusStyleWatch) return;
    content.__xtjPlusStyleWatch = true;
    new MutationObserver(reassertOpenPlusPanel).observe(content, {
      attributes: true,
      attributeFilter: ['style']
    });
    content.addEventListener('scroll', function () {
      requestAnimationFrame(reassertOpenPlusPanel);
    }, { passive: true });
  }

  function bindPlusPanelFlag() {
    syncPlusPanelFlag();
    if (!document.body) {
      setTimeout(bindPlusPanelFlag, 400);
      return;
    }
    if (document.body.__xtjPlusWatch) return;
    document.body.__xtjPlusWatch = true;
    watchPlusPanelStyles();
    new MutationObserver(function () {
      watchPlusPanelStyles();
      syncPlusPanelFlag();
    }).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class']
    });
    document.addEventListener('click', function () {
      setTimeout(syncPlusPanelFlag, 0);
      setTimeout(syncPlusPanelFlag, 80);
      setTimeout(syncPlusPanelFlag, 200);
    }, true);
    window.addEventListener('resize', function () {
      requestAnimationFrame(reassertOpenPlusPanel);
      setTimeout(reassertOpenPlusPanel, 40);
    }, { passive: true });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', function () {
        requestAnimationFrame(reassertOpenPlusPanel);
        setTimeout(reassertOpenPlusPanel, 40);
      }, { passive: true });
    }
  }

  function bindFilterPanelGuard() {
    var swallowClick = false;
    document.addEventListener('pointerdown', function (event) {
      var panel = filterPanelOpen();
      var btn = document.getElementById('filterToggleBtn');
      if (!panel) return;
      if (panel.contains(event.target) || (btn && btn.contains(event.target))) return;
      swallowClick = true;
      event.preventDefault();
      event.stopPropagation();
      if (event.stopImmediatePropagation) event.stopImmediatePropagation();
      if (typeof window.closePostFilterPanel === 'function') window.closePostFilterPanel(false);
    }, true);
    document.addEventListener('click', function (event) {
      if (!swallowClick) return;
      swallowClick = false;
      event.preventDefault();
      event.stopPropagation();
      if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    }, true);
    var panel = document.getElementById('postFilterPanel');
    if (panel) {
      new MutationObserver(function () {
        revealFilterPanel();
        setTimeout(revealFilterPanel, 80);
        setTimeout(revealFilterPanel, 480);
        setTimeout(revealFilterPanel, 900);
      }).observe(panel, { attributes: true, attributeFilter: ['style', 'class', 'data-closing'] });
    }
    window.addEventListener('resize', function () {
      settleOpenFilterPanel();
      syncFilterGlassPlate();
    });
    window.addEventListener('scroll', function () {
      settleOpenFilterPanel();
      syncFilterGlassPlate();
    }, { passive: true, capture: true });
  }

  function textEntry(el) {
    if (!el || (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA')) return false;
    if (el.tagName === 'TEXTAREA') return true;
    var type = String(el.getAttribute('type') || 'text').toLowerCase();
    return type === 'text' || type === 'search' || type === 'password' || type === 'email' || type === 'tel' || type === 'url' || type === 'number';
  }

  function syncEmptyInputTone(el) {
    if (!textEntry(el)) return;
    var dark = root.getAttribute('data-theme') === 'dark';
    var muted = dark ? 'rgba(226, 232, 236, 0.62)' : 'rgba(23, 49, 58, 0.55)';
    var bright = dark ? '#f4f7f6' : '#17313a';
    // WKWebView 聚焦空输入框时，占位字会改用正文颜色画出来。空着的时候先把字色收成占位色，一开始输入再恢复。
    if (!el.value && document.activeElement === el) {
      if (el.getAttribute('data-xtj-empty-tone') !== '1') {
        el.setAttribute('data-xtj-empty-tone', '1');
        el.setAttribute('data-xtj-prev-color', el.style.getPropertyValue('color'));
        el.setAttribute('data-xtj-prev-fill', el.style.getPropertyValue('-webkit-text-fill-color'));
        el.setAttribute('data-xtj-prev-caret', el.style.getPropertyValue('caret-color'));
      }
      el.style.setProperty('color', muted, 'important');
      el.style.setProperty('-webkit-text-fill-color', muted, 'important');
      el.style.setProperty('caret-color', bright, 'important');
      return;
    }
    if (el.getAttribute('data-xtj-empty-tone') !== '1') return;
    el.removeAttribute('data-xtj-empty-tone');
    [['color', 'data-xtj-prev-color'], ['-webkit-text-fill-color', 'data-xtj-prev-fill'], ['caret-color', 'data-xtj-prev-caret']].forEach(function (pair) {
      var prev = el.getAttribute(pair[1]) || '';
      el.removeAttribute(pair[1]);
      if (prev) el.style.setProperty(pair[0], prev);
      else el.style.removeProperty(pair[0]);
    });
  }

  function bindEmptyInputTone() {
    function refresh(event) {
      if (event && event.target) syncEmptyInputTone(event.target);
      if (document.activeElement) syncEmptyInputTone(document.activeElement);
    }
    document.addEventListener('focusin', refresh, true);
    document.addEventListener('focusout', function (event) {
      setTimeout(function () { syncEmptyInputTone(event.target); }, 0);
    }, true);
    document.addEventListener('input', refresh, true);
  }

  function syncVisibleHeight() {
    var vv = window.visualViewport;
    var height = vv ? Math.round(vv.height) : window.innerHeight;
    if (height > 0) root.style.setProperty('--xtj-ios-visible-height', height + 'px');
    fitAuthModalToKeyboard();
  }

  var nativeKeyboardOverlap = 0;
  var nativeWindowHeight = 0;
  var stableLayoutHeight = 0;
  var fittingAuthModal = false;
  var authModalFitKeys = ['top', 'bottom', 'height', 'max-height', 'align-items', 'padding-top', 'padding-bottom', 'box-sizing'];

  window.xtjNativeKeyboard = function (overlap, windowHeight) {
    nativeKeyboardOverlap = Math.max(0, Number(overlap) || 0);
    if (Number(windowHeight) > 0) nativeWindowHeight = Number(windowHeight);
    fitAuthModalToKeyboard();
  };

  function safeAreaTop() {
    var probe = document.getElementById('xtj-safe-probe');
    if (!probe) {
      probe = document.createElement('div');
      probe.id = 'xtj-safe-probe';
      probe.setAttribute('aria-hidden', 'true');
      probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:env(safe-area-inset-top,0px);pointer-events:none;visibility:hidden;';
      (document.body || document.documentElement).appendChild(probe);
    }
    return probe.getBoundingClientRect().height || 0;
  }

  function authModalOpen() {
    return document.querySelector('#loginModal.active, #registerModal.active');
  }

  function authLayoutHeight() {
    var vv = window.visualViewport;
    var layout = Math.max(window.innerHeight || 0, stableLayoutHeight || 0, nativeWindowHeight || 0);
    if (vv) layout = Math.max(layout, Math.round(vv.height + vv.offsetTop));
    return layout;
  }

  function rememberStableLayoutHeight() {
    if (nativeKeyboardOverlap > 80) return;
    if (window.innerHeight > 400) stableLayoutHeight = Math.max(stableLayoutHeight, window.innerHeight);
  }

  function visibleAuthViewport() {
    var vv = window.visualViewport;
    var layout = authLayoutHeight();
    var top = vv ? Math.max(0, Math.round(vv.offsetTop)) : 0;
    var height = vv ? Math.round(vv.height) : layout;
    if (nativeKeyboardOverlap > 80) {
      // 键盘弹出后页面可能上滚。卡片 top 跟着可视区域走，高度仍按整窗减键盘，
      // 不再用已经变矮的 innerHeight 重复扣减。
      height = Math.min(height || layout, Math.round(layout - nativeKeyboardOverlap));
    }
    return { top: top, height: Math.max(180, height) };
  }

  function keyboardCoversAuthModal() {
    if (!authModalOpen()) return false;
    if (nativeKeyboardOverlap > 80) return true;
    if (root.classList.contains('xtj-keyboard-open')) return true;
    var vv = window.visualViewport;
    if (!vv) return false;
    var gap = window.innerHeight - vv.height - vv.offsetTop;
    return gap > 80 && textEntry(document.activeElement);
  }

  function clearAuthModalFit(modal) {
    if (!modal) return;
    authModalFitKeys.forEach(function (key) {
      if (modal.style.getPropertyPriority(key) === 'important') modal.style.removeProperty(key);
    });
    var box = modal.querySelector('.modal-box');
    if (!box) return;
    ['max-height', 'overflow', 'overflow-y'].forEach(function (key) {
      if (box.style.getPropertyPriority(key) === 'important') box.style.removeProperty(key);
    });
    var form = box.querySelector('.auth-form');
    if (form) form.scrollTop = 0;
  }

  function keepAuthFieldVisible(form, box) {
    if (!form || !box) return;
    if (form.scrollHeight <= form.clientHeight + 2) {
      form.scrollTop = 0;
      return;
    }
    var active = document.activeElement;
    var title = form.querySelector('.af-title');
    var submit = form.querySelector('.af-btn');
    var formRect = form.getBoundingClientRect();
    var titleBottom = title ? title.getBoundingClientRect().bottom : formRect.top;
    if (active && form.contains(active) && active.getBoundingClientRect) {
      var field = active.getBoundingClientRect();
      if (field.top < titleBottom + 6) form.scrollTop -= titleBottom + 6 - field.top;
      if (field.bottom > formRect.bottom - 8) form.scrollTop += field.bottom - formRect.bottom + 8;
    }
    var anchor = form.querySelector('.af-link') || submit;
    if (anchor) {
      var anchorBottom = anchor.getBoundingClientRect().bottom;
      var boxBottom = box.getBoundingClientRect().bottom;
      if (anchorBottom > boxBottom - 8) form.scrollTop += anchorBottom - boxBottom + 10;
      if (active && form.contains(active)) {
        var focused = active.getBoundingClientRect();
        if (focused.top < titleBottom + 6) form.scrollTop -= titleBottom + 6 - focused.top;
      }
    }
  }

  function fitAuthModalToKeyboard() {
    if (fittingAuthModal) return;
    fittingAuthModal = true;
    try {
      rememberStableLayoutHeight();
      var modal = authModalOpen();
      var open = keyboardCoversAuthModal();
      root.classList.toggle('xtj-ios-keyboard', open);
      if (!open) {
        clearAuthModalFit(document.getElementById('loginModal'));
        clearAuthModalFit(document.getElementById('registerModal'));
        return;
      }
      if (window.scrollY > 1) window.scrollTo(0, 0);
      var view = visibleAuthViewport();
      var topPad = Math.round(safeAreaTop() + 8);
      root.style.setProperty('--xtj-ios-kb-top', view.top + 'px');
      root.style.setProperty('--xtj-ios-kb-height', view.height + 'px');
      modal.style.setProperty('top', view.top + 'px', 'important');
      modal.style.setProperty('bottom', 'auto', 'important');
      modal.style.setProperty('height', view.height + 'px', 'important');
      modal.style.setProperty('max-height', view.height + 'px', 'important');
      modal.style.setProperty('align-items', 'flex-start', 'important');
      modal.style.setProperty('padding-top', topPad + 'px', 'important');
      modal.style.setProperty('padding-bottom', '8px', 'important');
      modal.style.setProperty('box-sizing', 'border-box', 'important');
      var box = modal.querySelector('.modal-box');
      if (!box) return;
      var maxH = Math.max(180, view.height - topPad - 8);
      box.style.setProperty('max-height', maxH + 'px', 'important');
      box.style.setProperty('overflow', 'hidden', 'important');
      keepAuthFieldVisible(box.querySelector('.auth-form'), box);
      syncToastPlacement();
    } finally {
      fittingAuthModal = false;
    }
  }

  function bindAuthModalKeyboard() {
    window.addEventListener('resize', fitAuthModalToKeyboard);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', fitAuthModalToKeyboard);
      window.visualViewport.addEventListener('scroll', fitAuthModalToKeyboard);
    }
    document.addEventListener('focusin', function () {
      setTimeout(fitAuthModalToKeyboard, 40);
      setTimeout(fitAuthModalToKeyboard, 180);
      setTimeout(fitAuthModalToKeyboard, 360);
    }, true);
    document.addEventListener('focusout', function () { setTimeout(fitAuthModalToKeyboard, 80); }, true);
    document.addEventListener('xtj:visual-viewport-change', fitAuthModalToKeyboard);
    ['loginModal', 'registerModal'].forEach(function (id) {
      var modal = document.getElementById(id);
      if (!modal) return;
      new MutationObserver(fitAuthModalToKeyboard).observe(modal, { attributes: true, attributeFilter: ['class', 'aria-hidden'] });
    });
  }

  function boot() {
    watchInjectedCss();
    wrapHaptics();
    ensureOffline();
    syncTheme();
    syncVisibleHeight();
    window.addEventListener('resize', syncVisibleHeight);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', syncVisibleHeight);
      window.visualViewport.addEventListener('scroll', syncVisibleHeight);
    }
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
    bindFilterPanelGuard();
    bindPlusPanelFlag();
    bindEmptyInputTone();
    bindAuthModalKeyboard();
    bindToastPlacement();
    bindPublishGlassPlate();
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
    window.addEventListener('load', promoteInjectedCss);
    setTimeout(promoteInjectedCss, 800);
    setTimeout(promoteInjectedCss, 2400);
  }

  function syncPublishGlassPlate() {
    var box = document.getElementById('publishBox');
    if (!box || !box.parentNode) return;
    var plate = document.getElementById('xtj-publish-glass-plate');
    if (!plate) {
      plate = document.createElement('div');
      plate.id = 'xtj-publish-glass-plate';
      plate.setAttribute('aria-hidden', 'true');
    }
    if (plate.nextSibling !== box) box.parentNode.insertBefore(plate, box);
    var hidden = box.offsetWidth < 8 || box.offsetHeight < 8 || window.getComputedStyle(box).display === 'none';
    plate.hidden = hidden;
    if (hidden) return;
    plate.style.left = box.offsetLeft + 'px';
    plate.style.top = box.offsetTop + 'px';
    plate.style.width = box.offsetWidth + 'px';
    plate.style.height = box.offsetHeight + 'px';
  }

  function ensurePublishInputSize() {
    var input = document.getElementById('postInp');
    if (!input) return;
    // 线上样式是后加载的。field-sizing: content 会在冷启动时把空输入框收成一条缝，滑动后才恢复。
    if (input.rows < 3) input.rows = 3;
    input.style.setProperty('field-sizing', 'fixed', 'important');
    input.style.setProperty('min-height', '68px', 'important');
    input.style.setProperty('height', '68px', 'important');
    if (postsPanelActive() && input.getBoundingClientRect().height < 40) {
      void input.offsetHeight;
    }
  }

  var postsFeedTouched = false;

  function keepPublishBoxBelowHeader() {
    // 首屏帖子渲染会按旧锚点回写 scrollTop。App 顶栏已经占住安全区，这一下会把发布框推进顶栏后面。
    if (postsFeedTouched || !postsPanelActive()) return;
    var panel = document.getElementById('panelPosts');
    var nav = document.querySelector('#panelPosts .posts-nav');
    var box = document.getElementById('publishBox');
    if (!panel || !nav || !box || panel.scrollTop <= 0) return;
    var overlap = nav.getBoundingClientRect().bottom - box.getBoundingClientRect().top;
    if (overlap > 4) panel.scrollTop = 0;
  }

  function syncPublishPlaceholderHint() {
    var box = document.getElementById('publishBox');
    var input = document.getElementById('postInp');
    if (!box || !input || !box.parentNode) return;
    ensurePublishInputSize();
    var hint = document.getElementById('xtj-publish-placeholder');
    if (!hint) {
      hint = document.createElement('div');
      hint.id = 'xtj-publish-placeholder';
      hint.setAttribute('aria-hidden', 'true');
    }
    if (hint.parentNode !== box) box.appendChild(hint);
    var text = input.getAttribute('placeholder') || '分享一点新鲜事...';
    if (hint.textContent !== text) hint.textContent = text;
    var empty = !String(input.value || '').length;
    var hidden = !postsPanelActive() || box.offsetWidth < 8 || box.offsetHeight < 8 || !empty;
    hint.hidden = hidden;
    if (hidden) return;
    var style = window.getComputedStyle(input);
    var padLeft = parseFloat(style.paddingLeft) || 0;
    var padTop = parseFloat(style.paddingTop) || 0;
    var padRight = parseFloat(style.paddingRight) || 0;
    var boxRect = box.getBoundingClientRect();
    var inputRect = input.getBoundingClientRect();
    hint.style.setProperty('position', 'absolute', 'important');
    hint.style.left = Math.round(inputRect.left - boxRect.left + padLeft) + 'px';
    hint.style.top = Math.round(inputRect.top - boxRect.top + padTop) + 'px';
    hint.style.width = Math.max(0, Math.round(input.clientWidth - padLeft - padRight)) + 'px';
    hint.style.fontSize = style.fontSize;
    hint.style.lineHeight = style.lineHeight;
    hint.style.fontFamily = style.fontFamily;
  }

  function repaintPublishPlaceholder() {
    ensurePublishInputSize();
    syncPublishPlaceholderHint();
    var input = document.getElementById('postInp');
    if (!input || input.value) return;
    // WKWebView 冷启动时发布框占位字有时不画，滚动或重排后才出现。主动触发一次重排。
    input.style.setProperty('opacity', '0.99', 'important');
    void input.offsetHeight;
    input.style.removeProperty('opacity');
    var placeholder = input.getAttribute('placeholder') || '';
    if (!placeholder) return;
    input.setAttribute('placeholder', placeholder + '\u200b');
    input.setAttribute('placeholder', placeholder);
  }

  var publishNudgeUntil = 0;
  var postsWereActive = false;
  var publishNudgeTimer = 0;

  function postsPanelActive() {
    var panel = document.getElementById('panelPosts');
    return !!(panel && panel.classList.contains('active'));
  }

  function nudgePostsScroll() {
    if (Date.now() > publishNudgeUntil) return;
    var panel = document.getElementById('panelPosts');
    if (!panel || !panel.classList.contains('active') || panel.scrollTop > 2) return;
    var y = panel.scrollTop || 0;
    panel.scrollTop = y + 1;
    panel.scrollTop = y;
  }

  function armPublishNudge() {
    // 切回帖子页或键盘收起后，占位字仍可能不画。重新开一段短窗口强制重排。
    publishNudgeUntil = Date.now() + 3000;
    if (publishNudgeTimer) return;
    var tries = 0;
    publishNudgeTimer = setInterval(function () {
      tries += 1;
      syncPublishGlassPlate();
      repaintPublishPlaceholder();
      nudgePostsScroll();
      if (tries >= 12 || Date.now() > publishNudgeUntil) {
        clearInterval(publishNudgeTimer);
        publishNudgeTimer = 0;
      }
    }, 250);
  }

  function refreshPublishSurface() {
    ensurePublishInputSize();
    keepPublishBoxBelowHeader();
    syncPublishGlassPlate();
    syncPublishPlaceholderHint();
    var active = postsPanelActive();
    if (active && !postsWereActive) armPublishNudge();
    postsWereActive = active;
    repaintPublishPlaceholder();
    nudgePostsScroll();
  }

  function bindPublishGlassPlate() {
    publishNudgeUntil = Date.now() + 8000;
    refreshPublishSurface();
    window.addEventListener('resize', refreshPublishSurface);
    window.addEventListener('load', refreshPublishSurface);
    window.addEventListener('pageshow', function () {
      if (postsPanelActive()) armPublishNudge();
      refreshPublishSurface();
    });
    document.addEventListener('focusout', function () {
      setTimeout(function () {
        if (postsPanelActive()) armPublishNudge();
      }, 80);
    }, true);
    document.addEventListener('input', function (event) {
      if (event.target && event.target.id === 'postInp') syncPublishPlaceholderHint();
    }, true);
    document.addEventListener('touchstart', function (event) {
      var panel = document.getElementById('panelPosts');
      if (panel && event.target && panel.contains(event.target)) postsFeedTouched = true;
    }, true);
    document.addEventListener('load', function (event) {
      var target = event.target;
      if (target && (target.tagName === 'LINK' || target.tagName === 'STYLE')) refreshPublishSurface();
    }, true);
    var box = document.getElementById('publishBox');
    if (box && window.ResizeObserver) {
      new ResizeObserver(refreshPublishSurface).observe(box);
    }
    var input = document.getElementById('postInp');
    if (input && window.ResizeObserver) {
      new ResizeObserver(function () {
        if (input.getBoundingClientRect().height < 40) refreshPublishSurface();
      }).observe(input);
    }
    var head = document.head || document.documentElement;
    if (head) {
      new MutationObserver(function () { refreshPublishSurface(); }).observe(head, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['media', 'href']
      });
    }
    var panel = document.getElementById('panelPosts');
    if (panel) {
      new MutationObserver(refreshPublishSurface).observe(panel, { attributes: true, attributeFilter: ['class'] });
      panel.addEventListener('scroll', keepPublishBoxBelowHeader, { passive: true });
    }
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      refreshPublishSurface();
      if (tries >= 24) clearInterval(timer);
    }, 250);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}());
