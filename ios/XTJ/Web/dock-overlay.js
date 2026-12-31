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

  function tabButtons(tab) {
    return document.querySelectorAll('.dock-tab[data-tab="' + tab + '"]');
  }

  function clearTabAnimation(tab) {
    if (timers[tab]) {
      clearTimeout(timers[tab]);
      delete timers[tab];
    }
    var cls = animClassMap[tab];
    if (!cls) return;
    tabButtons(tab).forEach(function (el) {
      el.classList.remove(cls);
    });
  }

  function triggerTabAnimation(tab) {
    var cls = animClassMap[tab];
    var els = tabButtons(tab);
    if (!cls || !els.length) return;
    var current = ++generation;
    Object.keys(animClassMap).forEach(clearTabAnimation);
    try {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    } catch (_) {}
    requestAnimationFrame(function () {
      if (current !== generation) return;
      els.forEach(function (el) {
        el.classList.remove(cls);
        void el.offsetWidth;
        el.classList.add(cls);
      });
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

  function lensClip() {
    return document.getElementById('dockLensClip');
  }

  function lensBar() {
    return document.getElementById('dockBarLens');
  }

  function ensureLensLayer() {
    if (lensClip() && lensBar()) return;
    var source = document.getElementById('dockBar');
    if (!source) return;
    var clip = document.createElement('div');
    clip.id = 'dockLensClip';
    var clone = source.cloneNode(true);
    clone.id = 'dockBarLens';
    clone.setAttribute('aria-hidden', 'true');
    clone.querySelectorAll('[id]').forEach(function (node) {
      var oldId = node.getAttribute('id');
      if (!oldId) return;
      var nextId = oldId + 'Lens';
      node.setAttribute('id', nextId);
      clone.querySelectorAll('[stroke="url(#' + oldId + ')"], [fill="url(#' + oldId + ')"]').forEach(function (ref) {
        if (ref.getAttribute('stroke') === 'url(#' + oldId + ')') ref.setAttribute('stroke', 'url(#' + nextId + ')');
        if (ref.getAttribute('fill') === 'url(#' + oldId + ')') ref.setAttribute('fill', 'url(#' + nextId + ')');
      });
    });
    clip.appendChild(clone);
    document.body.appendChild(clip);
    var box = (root.getAttribute('data-xtj-slot-box') || '');
    if (box) {
      source.querySelectorAll('.dock-tab').forEach(function (tab) {
        var copy = clone.querySelector('.dock-tab[data-tab="' + tab.getAttribute('data-tab') + '"]');
        if (!copy) return;
        copy.style.left = tab.style.left;
        copy.style.top = tab.style.top;
        copy.style.width = tab.style.width;
        copy.style.height = tab.style.height;
      });
    }
  }

  function applyLens(lens) {
    ensureLensLayer();
    var clip = lensClip();
    var bar = lensBar();
    if (!clip || !bar || !lens) return;
    var left = Number(lens.left) || 0;
    var top = Number(lens.top) || 0;
    var width = Math.max(1, Number(lens.width) || 0);
    var height = Math.max(1, Number(lens.height) || 0);
    var cx = left + width / 2;
    var cy = top + height / 2;
    var rx = width / 2;
    var ry = height / 2;
    clip.style.display = '';
    clip.style.clipPath = 'ellipse(' + rx + 'px ' + ry + 'px at ' + cx + 'px ' + cy + 'px)';
    clip.style.webkitClipPath = clip.style.clipPath;
    var scale = 1;
    bar.style.transform = 'none';
    bar.querySelectorAll('.dock-tab').forEach(function (tab) {
      tab.style.transformOrigin = 'center center';
      tab.style.transform = 'scale(' + scale + ')';
    });
    var base = document.getElementById('dockBar');
    if (base) {
      var hole = 'radial-gradient(ellipse ' + rx + 'px ' + ry + 'px at ' + cx + 'px ' + cy + 'px, transparent 97%, #000 100%)';
      base.style.webkitMaskImage = hole;
      base.style.maskImage = hole;
    }
  }

  window.xtjDockOverlayLens = function (lens) {
    applyLens(lens || {});
  };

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

  window.xtjDockOverlayPulse = function (tab) {
    tab = String(tab || '');
    if (!tab) return;
    setActive(tab);
    triggerTabAnimation(tab);
  };

  window.xtjDockOverlayApply = function (state) {
    state = state || {};
    if (state.theme === 'dark' || state.theme === 'light') {
      root.setAttribute('data-theme', state.theme);
    }
    if (state.tab) setActive(String(state.tab));
    setBadge('navChatBadge', state.chatBadge);
    setBadge('navReportBadge', state.profileBadge);
    root.classList.toggle('xtj-tab-shrunk', !!state.shrunk);
    if (state.slots && state.slots.length) placeSlots(state.slots, !!state.shrunk);
    reportHitRect();
  };

  function placeSlots(slots, shrunk) {
    var left = Infinity;
    var top = Infinity;
    var right = -Infinity;
    var bottom = -Infinity;
    var scale = shrunk ? 0.84 : 1;
    var capsuleLeft = Infinity;
    var capsuleRight = -Infinity;
    var capsuleBottom = -Infinity;
    for (var s = 0; s < slots.length; s++) {
      var probe = slots[s] || {};
      var px = Number(probe.left) || 0;
      var pw = Math.max(1, Number(probe.width) || 0);
      var py = Number(probe.top) || 0;
      var ph = Math.max(1, Number(probe.height) || 0);
      capsuleLeft = Math.min(capsuleLeft, px);
      capsuleRight = Math.max(capsuleRight, px + pw);
      capsuleBottom = Math.max(capsuleBottom, py + ph);
    }
    var cx = isFinite(capsuleLeft) ? (capsuleLeft + capsuleRight) / 2 : (window.innerWidth || 402) / 2;
    var anchorBottom = isFinite(capsuleBottom) ? capsuleBottom : (window.innerHeight || 220);
    for (var i = 0; i < slots.length; i++) {
      var slot = slots[i] || {};
      var tabName = String(slot.tab || '');
      var buttons = document.querySelectorAll('.dock-tab[data-tab="' + tabName + '"]');
      if (!buttons.length) continue;
      buttons.forEach(function (button) {
        var x = Number(slot.left) || 0;
        var y = Number(slot.top) || 0;
        var w = Math.max(1, Number(slot.width) || 0);
        var h = Math.max(1, Number(slot.height) || 0);
        if (shrunk) {
          var midX = cx + (x + w / 2 - cx) * scale;
          var midY = anchorBottom + (y + h / 2 - anchorBottom) * scale + 8;
          w *= scale;
          h *= scale;
          x = midX - w / 2;
          y = midY - h / 2;
        }
        button.style.left = x + 'px';
        button.style.top = y + 'px';
        button.style.width = w + 'px';
        button.style.height = h + 'px';
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x + w);
        bottom = Math.max(bottom, y + h);
      });
    }
    if (isFinite(left) && isFinite(top)) {
      root.setAttribute('data-xtj-slot-box', [left, top, right - left, bottom - top].join(','));
    }
  }

  function reportHitRect() {
    var box = (root.getAttribute('data-xtj-slot-box') || '').split(',').map(Number);
    if (box.length === 4 && box[2] > 1 && box[3] > 1) {
      post('xtjDockOverlay', {
        kind: 'rect',
        left: box[0],
        top: box[1],
        width: box[2],
        height: box[3]
      });
      return;
    }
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
  ensureLensLayer();
  reportHitRect();
  post('xtjDockOverlay', { kind: 'ready' });
}());
