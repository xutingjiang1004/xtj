/* 原生 iOS 壳交互。手机 Safari、添加到主屏幕和桌面网页直接返回。 */
(function () {
  'use strict';
  var root = document.documentElement;
  if (!root.classList.contains('xtj-ios-app')) return;
  if (window.__xtjIosAppBooted) return;

  var ptr = { startY: 0, pulling: false, armed: false, busy: false };
  var swipe = { x: 0, y: 0, active: false };
  var launchHidden = false;

  function haptic(kind) {
    try {
      if (window.XTJHaptics && typeof window.XTJHaptics.play === 'function') {
        window.XTJHaptics.play(kind || 'selection');
      }
    } catch (_) {}
  }

  function activePanel() {
    return document.querySelector('.dock-panel.active') || document.getElementById('panelPosts');
  }

  function scrollRoot(panel) {
    if (!panel) return null;
    if (panel.scrollHeight > panel.clientHeight + 4) return panel;
    var inner = panel.querySelector('.ai-chat-messages, #dockChatMessages, .chat-list, .photo-wall-container');
    return inner || panel;
  }

  function ensureChrome() {
    if (!document.getElementById('xtjIosOffline')) {
      var offline = document.createElement('div');
      offline.id = 'xtjIosOffline';
      offline.className = 'xtj-ios-offline';
      offline.setAttribute('role', 'status');
      offline.textContent = '网络不可用，恢复后会自动重试';
      document.body.appendChild(offline);
    }
    if (!document.getElementById('xtjIosLaunch') && root.classList.contains('xtj-ios-app')) {
      var launch = document.createElement('div');
      launch.id = 'xtjIosLaunch';
      launch.className = 'xtj-ios-launch';
      launch.innerHTML = '<img src="img/icon-180.png" alt="">';
      document.body.appendChild(launch);
    }
    if (!document.getElementById('xtjIosPtr')) {
      var indicator = document.createElement('div');
      indicator.id = 'xtjIosPtr';
      indicator.className = 'xtj-ios-ptr';
      indicator.innerHTML = '<div class="xtj-ios-ptr-spinner" aria-hidden="true"></div>';
      document.body.appendChild(indicator);
    }
  }

  function hideLaunch() {
    if (launchHidden) return;
    launchHidden = true;
    var launch = document.getElementById('xtjIosLaunch');
    if (!launch) return;
    launch.classList.add('is-done');
    setTimeout(function () { if (launch.parentNode) launch.parentNode.removeChild(launch); }, 320);
  }

  function syncOffline() {
    root.classList.toggle('xtj-ios-offline', navigator.onLine === false);
  }

  function syncThemeColor() {
    var dark = root.getAttribute('data-theme') === 'dark';
    var color = dark ? '#0b1311' : '#eef7f3';
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', color);
    try {
      var bridge = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.xtjStatusBar;
      if (bridge) bridge.postMessage({ dark: dark });
    } catch (_) {}
  }

  function setTitleCollapsed(scroller) {
    var top = scroller ? scroller.scrollTop : 0;
    root.classList.toggle('xtj-ios-title-collapsed', top > 28);
  }

  function refreshCurrent() {
    var panel = activePanel();
    var id = panel && panel.id;
    if (id === 'panelPosts' && typeof window.loadFeed === 'function') return window.loadFeed(true);
    if (id === 'panelAi' && typeof window.loadPhotoWallData === 'function') return window.loadPhotoWallData(true);
    if (id === 'panelChat' && typeof window.loadDockChatList === 'function') return window.loadDockChatList();
    if (id === 'panelProfile') {
      var btn = document.getElementById('profileSettingsRetry');
      if (btn) btn.click();
    }
    return Promise.resolve();
  }

  function showPtr(on) {
    var el = document.getElementById('xtjIosPtr');
    if (el) el.classList.toggle('is-visible', !!on);
  }

  function bindPullRefresh() {
    document.addEventListener('touchstart', function (event) {
      if (ptr.busy || !event.touches || !event.touches[0]) return;
      var scroller = scrollRoot(activePanel());
      if (!scroller || scroller.scrollTop > 2) return;
      ptr.startY = event.touches[0].clientY;
      ptr.pulling = true;
      ptr.armed = false;
    }, { passive: true });

    document.addEventListener('touchmove', function (event) {
      if (!ptr.pulling || !event.touches || !event.touches[0]) return;
      var dy = event.touches[0].clientY - ptr.startY;
      ptr.armed = dy > 72;
      showPtr(dy > 18);
    }, { passive: true });

    document.addEventListener('touchend', function () {
      if (!ptr.pulling) return;
      ptr.pulling = false;
      if (!ptr.armed) { showPtr(false); return; }
      ptr.busy = true;
      haptic('impact');
      Promise.resolve().then(refreshCurrent).catch(function () {}).then(function () {
        ptr.busy = false;
        showPtr(false);
      });
    }, { passive: true });
  }

  function canSwipeBack() {
    var detail = document.getElementById('dockChatDetailView');
    if (detail && !detail.classList.contains('hidden')) return 'chat';
    var preview = document.getElementById('photoPreviewOverlay');
    if (preview && !preview.classList.contains('hidden') && preview.offsetParent !== null) return 'photo';
    var post = document.querySelector('.post-detail-modal:not(.hidden), #postDetailModal:not(.hidden)');
    if (post) return 'post';
    var drawer = document.querySelector('.ai-conv-page-card.ai-dm-drawer.is-open, #aiConvPage:not(.hidden)');
    if (drawer) return 'drawer';
    return '';
  }

  function runBack(kind) {
    if (kind === 'chat' && typeof window.dockChatGoBack === 'function') window.dockChatGoBack();
    else if (kind === 'photo' && typeof window.closePhotoPreview === 'function') window.closePhotoPreview();
    else if (kind === 'post') {
      var close = document.querySelector('.post-detail-close, #postDetailClose, .post-detail-modal .back-btn');
      if (close) close.click();
    } else if (kind === 'drawer') {
      var drawerClose = document.querySelector('.ai-conv-page-close, .ai-dm-drawer-close');
      if (drawerClose) drawerClose.click();
    }
  }

  function bindSwipeBack() {
    document.addEventListener('touchstart', function (event) {
      if (!event.touches || !event.touches[0]) return;
      var touch = event.touches[0];
      swipe.active = touch.clientX <= 28 && !!canSwipeBack();
      swipe.x = touch.clientX;
      swipe.y = touch.clientY;
    }, { passive: true });
    document.addEventListener('touchend', function (event) {
      if (!swipe.active) return;
      swipe.active = false;
      var touch = event.changedTouches && event.changedTouches[0];
      if (!touch) return;
      var dx = touch.clientX - swipe.x;
      var dy = Math.abs(touch.clientY - swipe.y);
      if (dx > 72 && dy < 48) {
        var kind = canSwipeBack();
        if (!kind) return;
        haptic('selection');
        var panel = activePanel();
        if (panel) {
          panel.classList.add('xtj-ios-push-out');
          setTimeout(function () { panel.classList.remove('xtj-ios-push-out'); }, 320);
        }
        runBack(kind);
      }
    }, { passive: true });
  }

  // 白名单内的现有媒体/附件入口才交给原生 confirmationDialog；新增入口默认走系统网页选文件，
  // 可用 data-xtj-native-picker="on" 显式接入或 "off" 退出，window.XTJ_IOS_NATIVE_PICKER === false 可全局关闭。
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

  function postNativePick(input) {
    var picker = nativeBridge('xtjPhotoPick');
    if (!picker || !nativePickAllowed(input)) return false;
    try {
      var payload = {
        inputId: input.id,
        multiple: !!input.multiple,
        accept: input.getAttribute('accept') || ''
      };
      if (input.hasAttribute('capture')) payload.source = 'camera';
      picker.postMessage(payload);
      haptic('impact');
      return true;
    } catch (_) {
      return false;
    }
  }

  function nativeBridge(name) {
    try {
      return window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers[name];
    } catch (_) {
      return null;
    }
  }

  var DOCK_TABS = { posts: true, chat: true, 'ai-chat': true, ai: true, profile: true };
  var scrollChrome = { lastTop: 0, collapsed: false };

  function currentTab() {
    var active = document.querySelector('.dock-tab.active');
    var tab = active && active.getAttribute('data-tab');
    return DOCK_TABS[tab] ? tab : '';
  }

  function overlayClosed(node) {
    if (!node || !node.classList) return false;
    if (node.classList.contains('modal-overlay') || node.classList.contains('announcement-modal-overlay') || node.classList.contains('report-modal-overlay') || node.classList.contains('post-edit-overlay') || node.classList.contains('post-vis-overlay') || node.classList.contains('post-share-overlay')) {
      return !node.classList.contains('active');
    }
    return false;
  }

  function nodeVisible(node) {
    if (!node || node.nodeType !== 1) return false;
    var current = node;
    while (current && current.nodeType === 1) {
      if (current.hidden || current.getAttribute('aria-hidden') === 'true' || current.hasAttribute('inert')) return false;
      if (current.classList.contains('hidden')) return false;
      if (overlayClosed(current)) return false;
      current = current.parentElement;
    }
    if (node.classList.contains('grp-sheet')) return node.classList.contains('open');
    if (node.id === 'aiSiteSearchPanel') return node.classList.contains('active') && !node.classList.contains('hidden');
    var style = window.getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    var rect = node.getBoundingClientRect();
    return rect.width > 2 && rect.height > 2;
  }

  var MODAL_SELECTOR = '[aria-modal="true"], dialog[open], [role="dialog"], .modal-overlay, .announcement-modal-overlay, .report-modal-overlay, .pw-upload-sheet, .chat-social-sheet, .ai-dm-sheet, #aiPlusPanelShell, #aiSelectPopup, #xtjIosMsgMenu, .pp-confirm-overlay, .photo-preview-overlay, .pp-info-modal, #imgViewer, .pp-download-confirm-overlay, .xtj-prompt-overlay, #postShareOverlay, #postVisibilityModal, #postComposerVisPickerModal, #postEditModal, #aiSiteSearchPanel, .grp-sheet, .grp-viewer, [data-xtj-ai-modal], #panelAiChat .ai-process-sheet.is-open, #aiToolsMenu, #dockChatConversationMenu, .ai-chat-more-menu, .ai-study-sheet, #aiArtifactModal, .ai-auto-modal, .ai-invite-modal, .ai-rs-overlay.is-open, .ai-compare-modal';

  function webModalOpen() {
    var nodes = document.querySelectorAll(MODAL_SELECTOR);
    for (var i = 0; i < nodes.length; i++) {
      if (nodeVisible(nodes[i])) return true;
    }
    return false;
  }

  function reportNativeTab() {
    var bridge = nativeBridge('xtjNativeChrome');
    if (!bridge) return;
    try {
      var payload = {
        modal: webModalOpen(),
        collapsed: scrollChrome.collapsed
      };
      var tab = currentTab();
      if (tab) payload.tab = tab;
      bridge.postMessage(payload);
    } catch (_) {}
  }

  function bindNativeTabBar() {
    if (!root.classList.contains('xtj-native-tabbar') && !(window.__xtjNativeApp && window.__xtjNativeApp.nativeTabBar)) return;
    root.classList.add('xtj-native-tabbar');
    function pinDockReserve() {
      root.style.setProperty('--xtj-dock-reserve', '68px');
      root.style.setProperty('--dock-reserve', '68px');
    }
    pinDockReserve();
    window.addEventListener('xtj:visual-viewport-change', pinDockReserve);
    window.xtjNativeSelectTab = function (tab) {
      if (!DOCK_TABS[tab]) return currentTab();
      if (typeof window.switchDockTab === 'function') {
        window.switchDockTab(tab, true, { source: 'native-tab', animate: false });
      }
      reportNativeTab();
      return currentTab();
    };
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
        for (var f = 0; f < files.length; f++) transfer.items.add(files[f]);
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      } catch (_) {
        pendingPhotos = { inputId: '', partial: {}, files: {} };
        return false;
      }
    };
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      if (typeof window.switchDockTab === 'function' && !window.switchDockTab.__xtjNativeWrapped) {
        var original = window.switchDockTab;
        var wrapped = function () {
          var result = original.apply(this, arguments);
          reportNativeTab();
          return result;
        };
        wrapped.__xtjNativeWrapped = true;
        window.switchDockTab = wrapped;
        reportNativeTab();
        clearInterval(timer);
      } else if (tries > 40) {
        reportNativeTab();
        clearInterval(timer);
      }
    }, 120);
    var modalThrottle = { lastAt: 0, timer: 0, settleTimer: 0 };
    function runModalReport() {
      if (modalThrottle.timer) { clearTimeout(modalThrottle.timer); modalThrottle.timer = 0; }
      modalThrottle.lastAt = Date.now();
      reportNativeTab();
    }
    function scheduleModalReport() {
      var elapsed = Date.now() - modalThrottle.lastAt;
      if (!modalThrottle.timer) {
        if (elapsed >= 180) runModalReport();
        else modalThrottle.timer = setTimeout(runModalReport, 180 - elapsed);
      }
      if (modalThrottle.settleTimer) clearTimeout(modalThrottle.settleTimer);
      modalThrottle.settleTimer = setTimeout(function () {
        modalThrottle.settleTimer = 0;
        runModalReport();
      }, 420);
    }
    function elementTouchesModal(node) {
      if (!node || node.nodeType !== 1 || !node.matches) return false;
      if (node.matches(MODAL_SELECTOR)) return true;
      if (node.closest && node.closest(MODAL_SELECTOR)) return true;
      return !!(node.querySelector && node.querySelector(MODAL_SELECTOR));
    }
    function mutationsTouchModal(records) {
      for (var r = 0; r < records.length; r++) {
        var record = records[r];
        var target = record.target;
        if (target === document.body || target === document.documentElement) {
          if (record.type === 'attributes' && record.attributeName !== 'style') return true;
        } else if (target && target.nodeType === 1 && target.matches && (target.matches(MODAL_SELECTOR) || (target.closest && target.closest(MODAL_SELECTOR)))) {
          return true;
        }
        if (record.type === 'childList') {
          var added = record.addedNodes || [];
          var removed = record.removedNodes || [];
          for (var a = 0; a < added.length; a++) if (elementTouchesModal(added[a])) return true;
          for (var d = 0; d < removed.length; d++) if (elementTouchesModal(removed[d])) return true;
        }
      }
      return false;
    }
    new MutationObserver(function (records) {
      if (mutationsTouchModal(records)) scheduleModalReport();
    }).observe(document.documentElement, { attributes: true, childList: true, subtree: true, attributeFilter: ['class', 'aria-hidden', 'hidden', 'inert', 'style', 'open', 'role', 'aria-modal'] });
    document.addEventListener('transitionend', function (event) {
      var target = event.target;
      if (target && target.nodeType === 1 && target.closest && target.closest(MODAL_SELECTOR)) scheduleModalReport();
    }, true);
    document.addEventListener('scroll', function (event) {
      var target = event.target;
      if (!target || target === document) target = scrollRoot(activePanel());
      var top = target && typeof target.scrollTop === 'number' ? target.scrollTop : 0;
      var next = scrollChrome.collapsed;
      if (top > scrollChrome.lastTop + 8 && top > 36) next = true;
      if (top < scrollChrome.lastTop - 8 || top < 12) next = false;
      scrollChrome.lastTop = top;
      if (next !== scrollChrome.collapsed) {
        scrollChrome.collapsed = next;
        reportNativeTab();
      }
    }, true);
  }

  function requestNativePick(input) {
    return postNativePick(input);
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

  function messageText(node) {
    if (!node) return '';
    var bubble = node.querySelector('.ai-bubble, .ai-msg-content, .msg-bubble') || node;
    return String(bubble.innerText || bubble.textContent || '').trim();
  }

  var ICONS = {
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="8" y="8" width="11" height="11" rx="2"/><path d="M5 16V5h11"/></svg>',
    regen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v6h-6"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v12"/><path d="m8 7 4-4 4 4"/><path d="M5 13v6h14v-6"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 5v14M5 12h14"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19.8 14.1A8.4 8.4 0 0 1 9.9 4.2a8.4 8.4 0 1 0 9.9 9.9Z"/></svg>',
    spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3.5 13.7 9l5.3 1.7-5.3 1.7L12 18l-1.7-5.6L5 10.7 10.3 9 12 3.5Z"/></svg>',
    photo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="m5 17 4.5-4 3.2 3 2.3-2.1 4 3.1"/></svg>',
    pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>',
    album: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H10l2 2h6.5A2.5 2.5 0 0 1 21 9.5v7A2.5 2.5 0 0 1 18.5 19h-13A2.5 2.5 0 0 1 3 16.5v-9Z"/></svg>',
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>'
  };

  function closeMenu(immediate) {
    var menu = document.getElementById('xtjIosMsgMenu');
    if (!menu) return;
    if (immediate || menu.classList.contains('is-closing')) {
      if (menu.parentNode) menu.parentNode.removeChild(menu);
      return;
    }
    menu.classList.add('is-closing');
    setTimeout(function () {
      if (menu.parentNode) menu.parentNode.removeChild(menu);
    }, 170);
  }

  function menuOpen() {
    var menu = document.getElementById('xtjIosMsgMenu');
    return !!(menu && !menu.classList.contains('is-closing'));
  }

  function addMenuItem(menu, label, icon, run) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'menuitem');
    var text = document.createElement('span');
    text.textContent = label;
    var mark = document.createElement('span');
    mark.className = 'xtj-ios-menu-icon';
    mark.setAttribute('aria-hidden', 'true');
    mark.innerHTML = icon || '';
    btn.appendChild(text);
    btn.appendChild(mark);
    btn.addEventListener('click', function () { closeMenu(); run(); });
    menu.appendChild(btn);
  }

  function placeMenu(menu, anchor, x, y) {
    document.body.appendChild(menu);
    var rect = menu.getBoundingClientRect();
    var left;
    var top;
    if (anchor && anchor.getBoundingClientRect) {
      var box = anchor.getBoundingClientRect();
      left = Math.max(12, Math.min(box.right - rect.width, window.innerWidth - rect.width - 12));
      top = Math.max(12, Math.min(box.bottom + 8, window.innerHeight - rect.height - 12));
      menu.style.transformOrigin = 'top right';
    } else {
      left = Math.max(12, Math.min(x - 20, window.innerWidth - rect.width - 12));
      top = Math.max(12, Math.min(y - 8, window.innerHeight - rect.height - 12));
    }
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
  }

  function openMessageMenu(node, x, y) {
    closeMenu();
    var text = messageText(node);
    if (!text) return;
    var menu = document.createElement('div');
    menu.id = 'xtjIosMsgMenu';
    menu.className = 'xtj-ios-menu';
    menu.setAttribute('role', 'menu');
    addMenuItem(menu, '复制', ICONS.copy, function () {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(function () {});
      haptic('selection');
    });
    if (node.classList.contains('assistant') || node.closest('.ai-msg.assistant')) {
      addMenuItem(menu, '重新生成', ICONS.regen, function () {
        var regen = node.querySelector('.ai-msg-act-regen, [data-ai-action="regen"]');
        if (regen) regen.click();
        else node.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: x, clientY: y }));
      });
    }
    addMenuItem(menu, '分享', ICONS.share, function () {
      if (navigator.share) navigator.share({ text: text }).catch(function () {});
      else if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(function () {});
    });
    placeMenu(menu, null, x, y);
    haptic('impact');
  }

  function bindMessageMenu() {
    var timer = 0;
    var start = null;
    document.addEventListener('touchstart', function (event) {
      var node = event.target && event.target.closest && event.target.closest('.ai-msg, .chat-msg, .msg-row');
      if (!node || !event.touches || !event.touches[0]) return;
      start = { node: node, x: event.touches[0].clientX, y: event.touches[0].clientY };
      timer = setTimeout(function () {
        if (start) openMessageMenu(start.node, start.x, start.y);
      }, 420);
    }, { passive: true });
    function cancel() { clearTimeout(timer); start = null; }
    document.addEventListener('touchmove', cancel, { passive: true });
    document.addEventListener('touchend', cancel, { passive: true });
    document.addEventListener('scroll', closeMenu, true);
    document.addEventListener('click', function (event) {
      if (!event.target.closest) return;
      if (event.target.closest('#xtjIosMsgMenu')) return;
      closeMenu();
    });
  }

  function bindScrollChrome() {
    document.addEventListener('scroll', function (event) {
      var target = event.target;
      if (!target || target === document) target = activePanel();
      setTitleCollapsed(scrollRoot(activePanel()) || target);
    }, true);
  }

  function boot() {
    if (window.__xtjIosAppBooted) return;
    window.__xtjIosAppBooted = true;
    bindNativeTabBar();
    ensureChrome();
    syncOffline();
    syncThemeColor();
    bindPullRefresh();
    bindSwipeBack();
    bindPhotoPicker();
    bindMessageMenu();
    bindScrollChrome();
    setTimeout(hideLaunch, 700);
    window.addEventListener('online', syncOffline);
    window.addEventListener('offline', syncOffline);
    window.addEventListener('pageshow', hideLaunch);
    if (window.matchMedia) {
      try {
        window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncThemeColor);
      } catch (_) {}
    }
    var themeObserver = new MutationObserver(syncThemeColor);
    themeObserver.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}());
