/* iOS App 端交互。仅在 html.xtj-ios-surface 下启用，桌面网页直接返回。 */
(function () {
  'use strict';
  var root = document.documentElement;
  if (!root.classList.contains('xtj-ios-surface')) return;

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
    if (!document.getElementById('xtjIosLaunch') && (root.classList.contains('xtj-standalone') || root.classList.contains('xtj-ios-app'))) {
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

  function closeSheet() {
    var scrim = document.getElementById('xtjIosSheetScrim');
    var sheet = document.getElementById('xtjIosSheet');
    if (scrim) scrim.classList.remove('is-open');
    if (sheet) sheet.classList.remove('is-open');
    setTimeout(function () {
      if (scrim && scrim.parentNode) scrim.parentNode.removeChild(scrim);
      if (sheet && sheet.parentNode) sheet.parentNode.removeChild(sheet);
    }, 280);
  }

  function openPhotoSheet(input) {
    if (!input) return;
    closeSheet();
    var scrim = document.createElement('div');
    scrim.id = 'xtjIosSheetScrim';
    scrim.className = 'xtj-ios-sheet-scrim';
    var sheet = document.createElement('div');
    sheet.id = 'xtjIosSheet';
    sheet.className = 'xtj-ios-sheet';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-label', '选择照片');
    function add(label, capture) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      btn.addEventListener('click', function () {
        if (capture) input.setAttribute('capture', 'environment');
        else input.removeAttribute('capture');
        closeSheet();
        setTimeout(function () { input.click(); }, 40);
      });
      sheet.appendChild(btn);
    }
    add('拍照', true);
    add('照片图库', false);
    var cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'xtj-ios-sheet-cancel';
    cancel.textContent = '取消';
    cancel.addEventListener('click', closeSheet);
    sheet.appendChild(cancel);
    scrim.addEventListener('click', closeSheet);
    document.body.appendChild(scrim);
    document.body.appendChild(sheet);
    requestAnimationFrame(function () {
      scrim.classList.add('is-open');
      sheet.classList.add('is-open');
    });
    haptic('impact');
  }

  function bindPhotoPicker() {
    document.addEventListener('click', function (event) {
      var target = event.target;
      if (!target || !target.closest) return;
      var trigger = target.closest('#photoUploadBtn, #pwUploadReselectBtn, #pwUploadAddMoreBtn, .publish-footer .file-label.compose-tool, #dockChatImgBtn, #aiAttachBtn, label[for="fileInp"], label[for="photoFileInput"]');
      if (!trigger) return;
      var input = document.getElementById('photoFileInput') || document.getElementById('fileInp');
      if (trigger.id === 'dockChatImgBtn') input = document.getElementById('dockChatFileInp') || input;
      if (!input) return;
      event.preventDefault();
      event.stopPropagation();
      openPhotoSheet(input);
    }, true);
  }

  function messageText(node) {
    if (!node) return '';
    var bubble = node.querySelector('.ai-bubble, .ai-msg-content, .msg-bubble') || node;
    return String(bubble.innerText || bubble.textContent || '').trim();
  }

  function closeMenu() {
    var menu = document.getElementById('xtjIosMsgMenu');
    if (menu && menu.parentNode) menu.parentNode.removeChild(menu);
  }

  function openMessageMenu(node, x, y) {
    closeMenu();
    var text = messageText(node);
    if (!text) return;
    var menu = document.createElement('div');
    menu.id = 'xtjIosMsgMenu';
    menu.className = 'xtj-ios-menu';
    menu.setAttribute('role', 'menu');
    function item(label, run) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      btn.addEventListener('click', function () { closeMenu(); run(); });
      menu.appendChild(btn);
    }
    item('复制', function () {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(function () {});
      haptic('selection');
    });
    if (node.classList.contains('assistant') || node.closest('.ai-msg.assistant')) {
      item('重新生成', function () {
        var regen = node.querySelector('.ai-msg-act-regen, [data-ai-action="regen"]');
        if (regen) regen.click();
        else node.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: x, clientY: y }));
      });
    }
    item('分享', function () {
      if (navigator.share) navigator.share({ text: text }).catch(function () {});
      else if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(function () {});
    });
    document.body.appendChild(menu);
    var rect = menu.getBoundingClientRect();
    var left = Math.max(12, Math.min(x - 20, window.innerWidth - rect.width - 12));
    var top = Math.max(12, Math.min(y - 8, window.innerHeight - rect.height - 12));
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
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
      if (!event.target.closest || !event.target.closest('#xtjIosMsgMenu')) closeMenu();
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
