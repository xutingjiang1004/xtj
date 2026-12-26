(function () {
  'use strict';
  var root = document.documentElement;
  var animClassMap = { posts: 'anim-post', chat: 'anim-chat', ai: 'anim-ai', 'ai-chat': 'anim-brain', profile: 'anim-profile' };
  var animDurations = { posts: 900, chat: 900, ai: 900, 'ai-chat': 900, profile: 900 };
  var timers = {};
  var generation = 0;

  function post(name, payload) {
    try {
      var handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers[name];
      if (!handler) return false;
      handler.postMessage(payload || {});
      return true;
    } catch (_) {
      return false;
    }
  }

  function clearTabAnimation(tab) {
    if (timers[tab]) {
      clearTimeout(timers[tab]);
      delete timers[tab];
    }
    var el = document.querySelector('.dock-tab[data-tab="' + tab + '"]');
    if (el) el.classList.remove(animClassMap[tab]);
  }

  function triggerTabAnimation(tab) {
    var cls = animClassMap[tab];
    var el = document.querySelector('.dock-tab[data-tab="' + tab + '"]');
    if (!cls || !el) return;
    var current = ++generation;
    Object.keys(animClassMap).forEach(clearTabAnimation);
    try {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    } catch (_) {}
    requestAnimationFrame(function () {
      if (current !== generation) return;
      el.classList.remove(cls);
      void el.offsetWidth;
      el.classList.add(cls);
      timers[tab] = setTimeout(function () {
        if (current === generation) clearTabAnimation(tab);
      }, (animDurations[tab] || 900) + 50);
    });
  }

  function setActive(tab) {
    document.querySelectorAll('.dock-tab').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === tab);
    });
  }

  function setBadge(id, count) {
    var el = document.getElementById(id);
    if (!el) return;
    var n = Math.max(0, parseInt(count, 10) || 0);
    if (n <= 0) {
      el.textContent = '';
      el.classList.remove('show');
      return;
    }
    el.textContent = n > 99 ? '99+' : String(n);
    el.classList.add('show');
  }

  window.xtjDockOverlayApply = function (state) {
    state = state || {};
    if (state.theme === 'dark' || state.theme === 'light') {
      root.setAttribute('data-theme', state.theme);
    }
    if (state.tab) setActive(String(state.tab));
    setBadge('navChatBadge', state.chatBadge);
    setBadge('navReportBadge', state.profileBadge);
    if (state.left != null) root.style.setProperty('--xtj-overlay-left', Number(state.left) + 'px');
    if (state.width != null) root.style.setProperty('--xtj-overlay-width', Number(state.width) + 'px');
    if (state.bottom != null) root.style.setProperty('--xtj-overlay-bottom', Number(state.bottom) + 'px');
    if (state.height != null) root.style.setProperty('--xtj-overlay-height', Number(state.height) + 'px');
    reportHitRect();
  };

  function reportHitRect() {
    var bar = document.getElementById('dockBar');
    if (!bar) return;
    var rect = bar.getBoundingClientRect();
    post('xtjDockOverlay', {
      kind: 'rect',
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height
    });
  }

  document.getElementById('dockBar').addEventListener('click', function (event) {
    var button = event.target.closest('.dock-tab');
    if (!button) return;
    var tab = button.getAttribute('data-tab') || '';
    if (!tab) return;
    setActive(tab);
    triggerTabAnimation(tab);
    post('xtjDockOverlay', { kind: 'select', tab: tab });
  });

  window.addEventListener('resize', reportHitRect);
  reportHitRect();
  post('xtjDockOverlay', { kind: 'ready' });
}());
