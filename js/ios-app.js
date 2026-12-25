/* 原生 iOS 壳交互。手机 Safari、添加到主屏幕和桌面网页直接返回。 */
(function () {
  'use strict';
  var root = document.documentElement;
  if (!root.classList.contains('xtj-ios-app')) return;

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
      if (event.target.closest('#xtjIosMsgMenu, .xtj-ios-nav-btn')) return;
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

  function makeNavButton(id, label, icon, onClick) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = id;
    btn.className = 'xtj-ios-nav-btn';
    btn.setAttribute('aria-label', label);
    btn.innerHTML = icon;
    btn.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      onClick(btn);
    });
    return btn;
  }

  function ensureNavActions(host, plusId, moreId, onPlus, onMore) {
    if (!host || host.querySelector('.xtj-ios-nav-actions')) return;
    var wrap = document.createElement('div');
    wrap.className = 'xtj-ios-nav-actions';
    wrap.appendChild(makeNavButton(plusId, '新建', ICONS.plus, onPlus));
    wrap.appendChild(makeNavButton(moreId, '更多', ICONS.more, onMore));
    var auth = host.querySelector('.nav-auth');
    if (auth) host.insertBefore(wrap, auth);
    else host.appendChild(wrap);
  }

  function openPlusMenu(anchor) {
    if (menuOpen()) { closeMenu(); return; }
    closeMenu(true);
    var menu = document.createElement('div');
    menu.id = 'xtjIosMsgMenu';
    menu.className = 'xtj-ios-menu';
    menu.setAttribute('role', 'menu');
    addMenuItem(menu, '发动态', ICONS.pen, function () {
      if (typeof window.switchDockTab === 'function') window.switchDockTab('posts', true, { source: 'ios-nav', animate: false });
      var input = document.getElementById('postInp');
      if (input) {
        input.focus();
        input.scrollIntoView({ block: 'center' });
      }
    });
    addMenuItem(menu, '上传照片', ICONS.photo, function () {
      if (typeof window.switchDockTab === 'function') window.switchDockTab('ai', true, { source: 'ios-nav', animate: false });
      var upload = document.getElementById('photoUploadBtn');
      if (upload) setTimeout(function () { upload.click(); }, 40);
    });
    addMenuItem(menu, '问小猫', ICONS.chat, function () {
      if (typeof window.switchDockTab === 'function') window.switchDockTab('ai-chat', true, { source: 'ios-nav', animate: false });
    });
    placeMenu(menu, anchor);
    haptic('impact');
  }

  function openMoreMenu(anchor) {
    if (menuOpen()) { closeMenu(); return; }
    closeMenu(true);
    var menu = document.createElement('div');
    menu.id = 'xtjIosMsgMenu';
    menu.className = 'xtj-ios-menu';
    menu.setAttribute('role', 'menu');
    var panel = activePanel();
    var id = panel && panel.id;
    var aiHeader = anchor && anchor.closest && anchor.closest('.ai-chat-header');
    var photoHeader = anchor && anchor.closest && anchor.closest('.photo-wall-header');
    var chatHeader = anchor && anchor.closest && anchor.closest('.chat-header');
    var profileHeader = anchor && anchor.closest && anchor.closest('.profile-header');
    if (photoHeader || (id === 'panelAi' && !aiHeader && !chatHeader && !profileHeader)) {
      addMenuItem(menu, '相册视图', ICONS.album, function () {
        var toggle = document.getElementById('pwAlbumToggle');
        if (toggle) toggle.click();
      });
      addMenuItem(menu, '按日期排序', ICONS.search, function () {
        var sort = document.getElementById('pwAlbumSort');
        if (sort) {
          sort.value = sort.value === 'date_asc' ? 'date_desc' : 'date_asc';
          if (typeof window.switchPhotoWallView === 'function') window.switchPhotoWallView();
        }
      });
    } else if (aiHeader || id === 'panelAiChat' || window.__xtjAiChatActive) {
      addMenuItem(menu, '历史对话', ICONS.chat, function () {
        var hist = document.querySelector('.ai-chat-hist-btn');
        if (hist) hist.click();
      });
      addMenuItem(menu, '新对话', ICONS.plus, function () {
        var neu = document.querySelector('.ai-chat-new-btn, #aiChatNewBtn');
        if (neu) neu.click();
      });
    } else if (chatHeader || id === 'panelChat') {
      addMenuItem(menu, '联系人与好友', ICONS.chat, function () {
        var social = document.getElementById('dockChatSocialBtn');
        if (social) social.click();
      });
      addMenuItem(menu, '搜索用户与聊天记录', ICONS.search, function () {
        var search = document.getElementById('chatSearchButton');
        if (search) search.click();
      });
      addMenuItem(menu, '聊天记录与附件', ICONS.chat, function () {
        var media = document.getElementById('chatMediaButton');
        if (media) media.click();
      });
    } else if (profileHeader || id === 'panelProfile') {
      addMenuItem(menu, '公告', ICONS.bell, function () {
        if (typeof window.openAnnouncementModal === 'function') window.openAnnouncementModal();
      });
    } else {
      addMenuItem(menu, '搜索与筛选', ICONS.search, function () {
        var filter = document.getElementById('filterToggleBtn');
        if (filter) filter.click();
        else if (typeof window.toggleFilterPanel === 'function') window.toggleFilterPanel();
      });
      addMenuItem(menu, '公告', ICONS.bell, function () {
        if (typeof window.openAnnouncementModal === 'function') window.openAnnouncementModal();
      });
      addMenuItem(menu, 'AI 工具', ICONS.spark, function () {
        var tools = document.getElementById('aiToolsBtn');
        if (tools) tools.click();
      });
    }
    addMenuItem(menu, '切换主题', ICONS.moon, function () {
      var theme = document.getElementById('themeToggle');
      if (theme) theme.click();
    });
    placeMenu(menu, anchor);
    haptic('impact');
  }

  var nativeChromeBound = false;

  function bindNativeChrome() {
    var photoLabel = document.querySelector('#dockBar .dock-tab[data-tab="ai"] .dt-label');
    if (photoLabel) photoLabel.textContent = '照片';
    ensureNavActions(document.querySelector('#panelPosts .posts-nav'), 'xtjIosPostsPlus', 'xtjIosPostsMore', openPlusMenu, openMoreMenu);
    ensureNavActions(document.querySelector('#panelChat .chat-header'), 'xtjIosChatPlus', 'xtjIosChatMore', openPlusMenu, openMoreMenu);
    ensureNavActions(document.querySelector('#panelProfile .profile-header'), 'xtjIosProfilePlus', 'xtjIosProfileMore', openPlusMenu, openMoreMenu);
    ensureNavActions(document.querySelector('#panelAi .photo-wall-header'), 'xtjIosPhotoPlus', 'xtjIosPhotoMore', function () {
      var upload = document.getElementById('photoUploadBtn');
      if (upload) upload.click();
    }, openMoreMenu);
    var aiHeader = document.querySelector('.ai-chat-header');
    if (aiHeader) {
      ensureNavActions(aiHeader, 'xtjIosAiPlus', 'xtjIosAiMore', function () {
        var neu = document.querySelector('.ai-chat-new-btn, #aiChatNewBtn');
        if (neu) neu.click();
      }, openMoreMenu);
    }
    var dock = document.getElementById('dockBar');
    if (dock && !nativeChromeBound) {
      var keepOpen = function () {
        dock.classList.remove('is-scroll-collapsed', 'is-scroll-expanding');
      };
      keepOpen();
      new MutationObserver(keepOpen).observe(dock, { attributes: true, attributeFilter: ['class'] });
      var aiPanel = document.getElementById('panelAiChat');
      if (aiPanel) new MutationObserver(bindNativeChrome).observe(aiPanel, { childList: true, subtree: true });
      nativeChromeBound = true;
    }
    if (typeof window.switchDockTab === 'function' && !window.switchDockTab.__xtjIosNative) {
      var original = window.switchDockTab;
      var wrapped = function (tab, skipReturn, options) {
        closeMenu(true);
        options = options || {};
        options.animate = false;
        return original.call(this, tab, skipReturn, options);
      };
      wrapped.__xtjIosNative = true;
      window.switchDockTab = wrapped;
    }
  }

  function releaseNativeDockRail() {
    if (!root.classList.contains('xtj-ios-native')) return;
    var dock = document.getElementById('dockBar');
    if (dock && dock.__xtjSelectionRail && typeof dock.__xtjSelectionRail.dispose === 'function') {
      dock.__xtjSelectionRail.dispose();
    }
  }

  function boot() {
    releaseNativeDockRail();
    setTimeout(releaseNativeDockRail, 500);
    ensureChrome();
    syncOffline();
    syncThemeColor();
    bindPullRefresh();
    bindSwipeBack();
    bindPhotoPicker();
    bindMessageMenu();
    bindScrollChrome();
    bindNativeChrome();
    setTimeout(bindNativeChrome, 400);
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
