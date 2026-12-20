/**
 * Requested UX features only:
 * - Fluency: unified skeleton helper, tab prefetch, image lazy polish, toast grades, send/loading feedback
 * - Site: chat typing + long-press, settings (cache/export), announcement pulse, photo confetti hook
 * Does not touch mobile dock bar / capsule animations.
 */
(function () {
  'use strict';
  if (window.__xtjUxFeaturesV1) return;
  window.__xtjUxFeaturesV1 = true;

  // Finish a partially clipped header after scrolling stops. It still scrolls
  // away normally; this never creates a sticky layer or locks the feed.
  function bindMobileHeader() {
    var panel = document.getElementById('panelPosts');
    var nav = panel && panel.querySelector('.posts-nav');
    if (!nav) return;
    var timer = 0;
    var touching = false;
    function settle() {
      timer = 0;
      if (touching || !panel.classList.contains('active') ||
          window.matchMedia('(min-width: 768px) and (min-height: 480px)').matches ||
          (document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) ||
          document.querySelector('.post-tools-menu:not(.is-closing), #postFilterPanel.active, #aiToolsMenu.open')) return;
      // WebKit's asynchronous scroller can expose the previous visual rect
      // during scrollend. Layout offsets + scrollTop use the same coordinates.
      var top = nav.offsetTop - panel.scrollTop;
      var height = nav.offsetHeight;
      if (top >= 0 || top + height <= 0) return;
      // 2026-12-14：平滑归位取代硬跳 scrollTop，消除松手 160ms 后页面突然“咯噔”跳一下的顿挫感；
      // 同时把程序化滚动守卫窗口放宽到 420ms，避免平滑归位误触发 Dock 收缩。
      var targetTop = top + height >= height / 2 ? 0 : nav.offsetTop + height + 1;
      var reduceMotion = document.documentElement.getAttribute('data-xtj-motion') === 'off' ||
        (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      window.__xtjProgrammaticScrollUntil = Date.now() + (reduceMotion ? 260 : 420);
      if (!reduceMotion && typeof panel.scrollTo === 'function') {
        try { panel.scrollTo({ top: targetTop, behavior: 'smooth' }); } catch (_) { panel.scrollTop = targetTop; }
      } else {
        panel.scrollTop = targetTop;
      }
    }
    function schedule() {
      window.clearTimeout(timer);
      timer = window.setTimeout(settle, 160);
    }
    panel.addEventListener('scroll', schedule, { passive: true });
    panel.addEventListener('scrollend', function () { window.clearTimeout(timer); settle(); }, { passive: true });
    panel.addEventListener('touchstart', function () { touching = true; window.clearTimeout(timer); }, { passive: true });
    panel.addEventListener('touchend', function () { touching = false; schedule(); }, { passive: true });
    panel.addEventListener('touchcancel', function () { touching = false; schedule(); }, { passive: true });
    window.addEventListener('pagehide', function () { window.clearTimeout(timer); });
  }

  function isDock(el) {
    return !!(el && el.closest && el.closest('#dockBar, .dock-bar, .dock-tab'));
  }

  // ---------- Fluency 1: skeleton helper ----------
  window.xtjSkeletonHtml = function (variant, count) {
    variant = String(variant || 'feed');
    count = Math.max(1, Math.min(Number(count) || 3, 6));
    var rows = '';
    for (var i = 0; i < count; i++) {
      if (variant === 'chat' || variant === 'chat-list') {
        rows +=
          '<div class="xtj-sk-row xtj-sk-chat"><div class="xtj-sk-avatar"></div><div class="xtj-sk-lines"><i class="xtj-sk-line med"></i><i class="xtj-sk-line short"></i></div></div>';
      } else if (variant === 'ai') {
        rows +=
          '<div class="xtj-sk-row xtj-sk-ai"><div class="xtj-sk-lines"><i class="xtj-sk-line long"></i><i class="xtj-sk-line med"></i><i class="xtj-sk-line short"></i></div></div>';
      } else {
        rows +=
          '<div class="xtj-sk-row xtj-sk-feed"><div class="xtj-sk-avatar"></div><div class="xtj-sk-lines"><i class="xtj-sk-line med"></i><i class="xtj-sk-line long"></i><i class="xtj-sk-line short"></i></div><div class="xtj-sk-media"></div></div>';
      }
    }
    return '<div class="xtj-sk-pack" data-variant="' + variant + '" aria-busy="true" aria-label="加载中">' + rows + '</div>';
  };

  // Patch getXtjLoadingHtml if present so feed/chat/ai share one skeleton language
  function patchLoadingHtml() {
    var orig = window.getXtjLoadingHtml;
    if (typeof orig !== 'function' || orig.__xtjSkPatched) return;
    window.getXtjLoadingHtml = function (title, subtitle, type) {
      var t = String(type || '');
      if (t.indexOf('chat') !== -1) return window.xtjSkeletonHtml('chat', 4);
      if (t.indexOf('ai') !== -1) return window.xtjSkeletonHtml('ai', 3);
      if (t.indexOf('feed') !== -1 || t.indexOf('photo') !== -1) return window.xtjSkeletonHtml('feed', 3);
      try {
        return orig.apply(this, arguments);
      } catch (e) {
        return window.xtjSkeletonHtml('feed', 2);
      }
    };
    window.getXtjLoadingHtml.__xtjSkPatched = true;
  }

  // ---------- Fluency 1: tab content prefetch (desktop nav, not dock) ----------
  function prefetchTab(tab) {
    try {
      if (tab === 'chat' && typeof window.loadDockChatList === 'function') {
        window.loadDockChatList();
      } else if (tab === 'ai') {
        if (typeof window.__xtjEnsureAiAgentLoaded === 'function') window.__xtjEnsureAiAgentLoaded().catch(function () {});
        if (typeof window.__xtjPrefetchAiDataOnBoot === 'function') window.__xtjPrefetchAiDataOnBoot();
      } else if (tab === 'photo' || tab === 'posts') {
        if (typeof window.prefetchStatData === 'function') window.prefetchStatData();
      } else if (tab === 'profile') {
        if (typeof window.loadProfileActivity === 'function') {
          try {
            window.loadProfileActivity();
          } catch (e) {}
        }
      }
    } catch (e) {}
  }

  function bindDesktopPrefetch() {
    document.querySelectorAll('.desktop-nav-item[data-desktop-tab], .desktop-nav-item[data-desktop-action]').forEach(function (btn) {
      if (btn.__xtjPrefetchBound) return;
      btn.__xtjPrefetchBound = true;
      var once = function () {
        var tab = btn.getAttribute('data-desktop-tab');
        var action = btn.getAttribute('data-desktop-action');
        if (action === 'ai-chat') tab = 'ai';
        if (tab === 'ai' || tab === 'photo' || tab === 'chat' || tab === 'posts' || tab === 'profile') prefetchTab(tab);
      };
      btn.addEventListener('pointerenter', once, { passive: true });
      btn.addEventListener('focus', once, { passive: true });
    });
  }

  // ---------- Fluency 1: image lazy polish ----------
  function polishImages(root) {
    var scope = root || document;
    var imgs = scope.querySelectorAll
      ? scope.querySelectorAll('#feed img:not([loading]), .post img:not([loading]), .photo-wall img:not([loading]), .chat-messages img:not([loading])')
      : [];
    Array.prototype.forEach.call(imgs, function (img) {
      if (!img.getAttribute('loading')) img.setAttribute('loading', 'lazy');
      if (!img.getAttribute('decoding')) img.setAttribute('decoding', 'async');
      img.classList.add('xtj-img-soft');
    });
  }

  // ---------- Fluency 2: toast grades ----------
  function patchToast() {
    var orig = window.showToast;
    if (typeof orig !== 'function' || orig.__xtjToastPatched) return;
    window.showToast = function (message, type) {
      type = type || 'info';
      if (type === true) type = 'error';
      var container = document.getElementById('toastContainer');
      if (!container) return orig.apply(this, arguments);
      var msgStr = message == null ? '' : String(message);
      if (typeof window.__xtjUiTextRepair === 'function') {
        try { var repaired = window.__xtjUiTextRepair(msgStr); if (repaired != null) msgStr = String(repaired); } catch (e) {}
      }
      // Same text already on screen: do not stack a duplicate (this patch used to bypass the original de-dupe).
      var visible = container.querySelectorAll('.toast');
      for (var vi = 0; vi < visible.length; vi++) {
        if (visible[vi].textContent === msgStr && !visible[vi].__xtjLeaving) return;
      }
      // At most three at once: drop the oldest.
      while (visible.length >= 3) { visible[0].remove(); visible = container.querySelectorAll('.toast'); }
      var toast = document.createElement('div');
      var cls = 'toast toast-' + String(type).replace(/[^a-z]/g, '');
      if (type === 'error') cls += ' toast-error';
      if (type === 'success') cls += ' toast-success';
      if (type === 'warn' || type === 'warning') cls += ' toast-warn';
      if (type === 'info') cls += ' toast-info';
      toast.className = cls;
      toast.textContent = msgStr;
      container.appendChild(toast);
      var hold = type === 'error' ? 4000 : type === 'success' ? 2200 : 2500;
      hold = Math.min(7000, Math.max(hold, 1400 + msgStr.length * 90));
      setTimeout(function () {
        toast.__xtjLeaving = true;
        toast.style.animation = 'toastFade 0.16s ease-out forwards';
        setTimeout(function () {
          if (toast.parentNode) toast.remove();
        }, 160);
      }, hold);
    };
    window.showToast.__xtjToastPatched = true;
  }

  // ---------- Fluency 2: like particle hook ----------
  // ---------- Fluency 2/3: button press scale (not dock) ----------
  function bindButtonPress() {
    if (window.__xtjBtnPressBound) return;
    window.__xtjBtnPressBound = true;
    var pressed = new Map();
    function clearAllPresses() { pressed.forEach(function(btn) { btn.classList.remove('xtj-pressing'); }); pressed.clear(); }
    document.addEventListener(
      'pointerdown',
      function (e) {
        var t = e.target;
        if (!t || isDock(t)) return;
        var btn = t.closest && t.closest('button:not(.dock-tab), .btn, .action-btn, .send-btn, .ai-chat-send, .dt-action-btn, .desktop-nav-item');
        if (!btn || isDock(btn)) return;
        if (window.__xtjPerfProfile === 'lite') return;
        // 2026-12-06：减动效时不再加按压类（原来无视 prefers-reduced-motion / data-xtj-motion="off"）
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        var _motionMode = document.documentElement && document.documentElement.getAttribute('data-xtj-motion');
        if (_motionMode === 'off') return;
        var previous = pressed.get(e.pointerId);
        if (previous) previous.classList.remove('xtj-pressing');
        pressed.set(e.pointerId, btn);
        btn.classList.add('xtj-pressing');
      },
      true
    );
    function clearPress(e) {
      var btn = pressed.get(e.pointerId);
      if (btn) btn.classList.remove('xtj-pressing');
      pressed.delete(e.pointerId);
    }
    document.addEventListener('pointerup', clearPress, true);
    document.addEventListener('pointercancel', clearPress, true);
    window.addEventListener('blur', clearAllPresses);
    window.addEventListener('pagehide', clearAllPresses);
  }

  // 发送按钮轻量 is-sending 反馈（已清理长期 hidden 的死节点 #dockChatTyping）。
  function setChatSending(on) {
    var sendBtn = document.getElementById('dockChatSendBtn');
    if (sendBtn) {
      try { sendBtn.classList.toggle('is-sending', !!on); } catch (e) {}
    }
  }

  function patchChatSend() {
    // 函数名保留（boot() 的调用点不动）：现在只负责把真实状态的入口挂到 window 上。
    window.__xtjNotifyChatSending = setChatSending;
  }

  // ---------- Site 4 settings ----------
  async function clearLocalCache() {
    try {
      var keys = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k) continue;
        // keep auth keys（M63：xtj_user_session 等会话/身份键此前被 ^xtj_user$ 精确匹配漏保而误删，导致用户被登出）
        // ★ 2026-09-22：xtj_device_id 必须保活 —— 它是"本机 30 天免登录"的锚点，
        //   一旦被清理，下次登录会生成一个新 ID，等于设备身份丢失。
        if (/^xtj_user$|^xtj_user_session$|^xtj_admin_session$|^xtj_username$|^xtj_user_name$|^xtj_user_id$|^xtj_pw_hash$|^xtj_device_id$|^xtj_pending_refresh_request$|^xtj_media_save_data$|^xtj_.*token|^xtj_theme|^xtj-notif/.test(k)) continue;
        if (k.indexOf('xtj_') === 0 || k.indexOf('xtj-') === 0) keys.push(k);
      }
      keys.forEach(function (k) {
        try {
          localStorage.removeItem(k);
        } catch (e) {}
      });
      if (window.xtjClearOriginalMediaCache) await window.xtjClearOriginalMediaCache();
      if (typeof window.showToast === 'function') window.showToast('已清理本地缓存', 'success');
    } catch (e) {
      if (typeof window.showToast === 'function') window.showToast('清理失败', 'error');
    }
  }

  async function exportMyData() {
    var button=document.getElementById('xtjExportDataBtn'),owner=window.currentUser;
    if(!owner){if(window.openAuthModal)window.openAuthModal('login');return;}
    if(!button)return; // 判空：按钮可能尚未渲染
    if(button.disabled)return;
    button.disabled=true;
    try {
      var categories=['profile','posts','photos','likes','comments','photo_views','ai_history','activity','messages','chat_contacts','chat_preferences','locations'];
      var payload={format:'xtj-personal-data-v2',user:owner,exported_at:new Date().toISOString(),data:{},counts:{},attachments:[]},snapshot='',account=null;
      for(var kind of categories){
        var cursor='',seen=new Set();payload.data[kind]=[];
        do {
          if(window.currentUser!==owner)throw new Error('账号已切换，导出已停止');
          button.textContent='读取记录 '+(categories.indexOf(kind)+1)+'/'+categories.length;
          var response=await window.xtjProtectedFetch('/api/user/export?kind='+kind+(snapshot?'&snapshot='+encodeURIComponent(snapshot):'')+(cursor?'&after='+encodeURIComponent(cursor):''),{background:true,timeoutMs:45000});
          var body=await response.json();if(!response.ok||!body.ok)throw new Error(body.error||'导出失败，请重试');
          if(window.currentUser!==owner)throw new Error('账号已切换，导出已停止');
          snapshot=body.snapshot;account=body.account||account;
          // 用循环替代 push.apply，避免大数组作参数导致栈溢出
          var items = Array.isArray(body.items) ? body.items : [];
          for (var ii = 0; ii < items.length; ii++) payload.data[kind].push(items[ii]);
          if(!body.has_more)break;
          if(!body.next_cursor||seen.has(body.next_cursor))throw new Error('导出分页异常，请重试');
          cursor=body.next_cursor;seen.add(cursor);
        } while(true);
        payload.counts[kind]=payload.data[kind].length;
      }
      payload.account=account;payload.snapshot_at=snapshot;
      var seenUrls=new Set();
      function files(value,record){
        if(!value||typeof value!=='object')return;
        for(var key of Object.keys(value)){
          var item=value[key];
          if(typeof item==='string'&&/^(url|imageUrl|original_url|media_url|avatar_url|cover_url|background_url)$/.test(key)){
              if(window.xtjUploadDisplayUrl)item=window.xtjUploadDisplayUrl(item);
              if(/^\/api\/(?:uploads\/media\?|post\/[^/]+\/media\/)/.test(item))item=new URL(item,window.location.origin).href;
              value[key]=item;
            if(/^\/api\/photo\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/media$/i.test(item)) {
              item=new URL(item,window.location.origin).href;value[key]=item;
            }
            if(/^https:\/\//i.test(item)&&!seenUrls.has(item)) {
              seenUrls.add(item);payload.attachments.push({record_id:record.id,url:item,storage_path:value.storage_path||null,expires: /\/object\/sign\//.test(item)?'临时签名地址，过期后可重新导出':null});
            }
          }else if(item&&typeof item==='object')files(item,record);
        }
      }
      Object.values(payload.data).forEach(function(rows){rows.forEach(function(row){files(row,row);});});
      files(payload.account,{id:'account-settings'});
      var blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=url;a.download='xtj-export-'+owner+'-'+Date.now()+'.json';document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(url);a.remove();},1000);
      if(window.showToast)window.showToast('个人记录已完整导出，包含原始附件清单','success');
    } catch(e){if(window.showToast)window.showToast(e.message||'导出失败，请重试','error');}
    finally {button.disabled=false;button.textContent='导出';}
  }

  // ---------- AI memory manager (My page → AI 记忆) ----------
  // 查看小猫记住了什么：列表、单条删除（点两次确认）、手动添加、清空全部、使用记忆开关。
  var aiMemoryDialog = null;
  function openAiMemoryManager(trigger) {
    if (aiMemoryDialog) return;
    var owner = window.currentUser || '';
    if (!owner) { if (window.showToast) window.showToast('请先登录后再管理 AI 记忆', 'error'); return; }
    var epoch = typeof window.__xtjGetAuthEpoch === 'function' ? window.__xtjGetAuthEpoch() : 0;
    var opener = trigger || document.activeElement;
    var state = { items: [], enabled: true, limit: 50, ready: false, failed: false, busy: false };
    var overlay = document.createElement('div');
    overlay.className = 'xtj-memory-overlay';
    overlay.innerHTML =
      '<div class="xtj-memory-dialog" id="xtjMemoryDialog" role="dialog" aria-modal="true" aria-labelledby="xtjMemoryTitle">' +
      '<div class="xtj-memory-head"><h3 id="xtjMemoryTitle">AI 记忆</h3><button type="button" class="xtj-memory-close" aria-label="关闭">×</button></div>' +
      '<p class="xtj-memory-sub">小猫在和你聊天时记住的内容，只用来让回答更贴合你。你可以随时删除，或关闭记忆。</p>' +
      '<div class="xtj-memory-switch"><span id="xtjMemoryToggleLabel">使用记忆</span><button type="button" class="xtj-memory-toggle" id="xtjMemoryToggle" role="switch" aria-checked="true" aria-labelledby="xtjMemoryToggleLabel"><span class="xtj-memory-thumb"></span></button></div>' +
      '<div class="xtj-memory-count" aria-live="polite"></div>' +
      '<div class="xtj-memory-body"></div>' +
      '<div class="xtj-memory-add"><input type="text" maxlength="300" placeholder="添加一条记忆，如：我喜欢简短的回答" aria-label="添加记忆"><button type="button" class="is-primary">添加</button></div>' +
      '<div class="xtj-memory-foot"><button type="button" class="xtj-memory-clear">清空全部记忆</button></div>' +
      '</div>';
    var dialog = overlay.firstChild;
    var body = dialog.querySelector('.xtj-memory-body'), count = dialog.querySelector('.xtj-memory-count');
    var toggle = dialog.querySelector('#xtjMemoryToggle'), input = dialog.querySelector('.xtj-memory-add input');
    var addBtn = dialog.querySelector('.xtj-memory-add button'), clearAll = dialog.querySelector('.xtj-memory-clear');
    var closeBtn = dialog.querySelector('.xtj-memory-close');
    function same() { return (window.currentUser || '') === owner && (typeof window.__xtjGetAuthEpoch !== 'function' || window.__xtjGetAuthEpoch() === epoch); }
    function toast(message, kind) { if (window.showToast) window.showToast(message, kind || 'info'); }
    function request(path, options) {
      options = options || {};
      var init = { method: options.method || 'GET', authOwner: owner, authEpoch: epoch, timeoutMs: 15000 };
      if (options.body) { init.headers = { 'Content-Type': 'application/json' }; init.body = JSON.stringify(options.body); }
      return window.xtjProtectedFetch(path, init).then(function (response) {
        return response.json().catch(function () { return {}; }).then(function (data) { return { ok: response.ok && data && data.ok !== false, data: data || {} }; });
      });
    }
    function kindLabel(kind) { return kind === 'preference' ? '偏好' : kind === 'instruction' ? '要求' : '信息'; }
    function dateLabel(value) {
      var d = new Date(value); if (isNaN(d.getTime())) return '';
      return (d.getMonth() + 1) + '月' + d.getDate() + '日';
    }
    var toggleBusy = false;
    function render() {
      toggle.setAttribute('aria-checked', String(state.enabled));
      toggle.disabled = !state.ready || toggleBusy;
      count.textContent = state.ready ? state.items.length + ' / ' + state.limit : '';
      clearAll.hidden = !state.items.length; addBtn.disabled = state.busy || !state.ready; input.disabled = !state.ready;
      body.textContent = '';
      if (!state.ready) {
        var status = document.createElement('div'); status.className = 'xtj-memory-empty';
        status.textContent = state.failed ? '记忆暂时无法读取' : '正在读取…'; body.appendChild(status);
        if (state.failed) { var retry = document.createElement('button'); retry.type = 'button'; retry.className = 'xtj-memory-retry'; retry.textContent = '重试'; retry.addEventListener('click', load); body.appendChild(retry); }
        return;
      }
      if (!state.items.length) {
        var empty = document.createElement('div'); empty.className = 'xtj-memory-empty';
        empty.textContent = state.enabled ? '还没有记忆。在聊天里对小猫说「记住…」，它就会记在这里。' : '记忆已关闭，小猫不会使用也不会保存新的记忆。';
        body.appendChild(empty); return;
      }
      var list = document.createElement('ul'); list.className = 'xtj-memory-list';
      state.items.forEach(function (item) {
        var li = document.createElement('li'); li.className = 'xtj-memory-item';
        var text = document.createElement('div'); text.className = 'xtj-memory-text'; text.textContent = item.content;
        var meta = document.createElement('div'); meta.className = 'xtj-memory-meta'; meta.textContent = kindLabel(item.kind) + (dateLabel(item.updated_at) ? ' · ' + dateLabel(item.updated_at) : '');
        var info = document.createElement('div'); info.className = 'xtj-memory-info'; info.appendChild(text); info.appendChild(meta);
        var del = document.createElement('button'); del.type = 'button'; del.className = 'xtj-memory-del'; del.textContent = '删除'; del.setAttribute('aria-label', '删除这条记忆：' + item.content.slice(0, 20));
        var timer = 0;
        del.addEventListener('click', function () {
          if (!del.classList.contains('is-confirm')) {
            del.classList.add('is-confirm'); del.textContent = '确认删除';
            timer = setTimeout(function () { del.classList.remove('is-confirm'); del.textContent = '删除'; }, 3000); return;
          }
          clearTimeout(timer); del.disabled = true;
          request('/api/user/ai-memory/' + encodeURIComponent(item.id), { method: 'DELETE' }).then(function (result) {
            if (!same() || !aiMemoryDialog) return;
            if (!result.ok) { del.disabled = false; toast(result.data.error || '删除失败，请重试', 'error'); return; }
            state.items = state.items.filter(function (x) { return x.id !== item.id; }); render(); toast('已删除', 'success');
          }).catch(function () { if (!same() || !aiMemoryDialog) return; del.disabled = false; toast('网络异常，删除未完成', 'error'); });
        });
        li.appendChild(info); li.appendChild(del); list.appendChild(li);
      });
      body.appendChild(list);
    }
    function load() {
      state.ready = false; state.failed = false; render();
      request('/api/user/ai-memory').then(function (result) {
        if (!same() || !aiMemoryDialog) return;
        if (!result.ok) { state.failed = true; render(); return; }
        state.items = result.data.items || []; state.enabled = result.data.enabled !== false; state.limit = result.data.limit || 50; state.ready = true; render();
      }).catch(function () { if (aiMemoryDialog && same()) { state.failed = true; render(); } });
    }
    function onAuthChanged() {
      if (!same()) close();
    }
    function close() {
      if (!aiMemoryDialog) return;
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('xtj:auth-changed', onAuthChanged);
      window.removeEventListener('xtj-auth-changed', onAuthChanged);
      overlay.remove(); aiMemoryDialog = null; document.body.classList.remove('xtj-memory-open');
      try { if (same() && opener && opener.focus && opener.isConnected) opener.focus(); } catch (_) {}
    }
    function onKey(event) {
      if (event.key === 'Escape') {
        if (document.querySelector('#ppConfirmOverlay.active, .xtj-prompt-overlay')) return;
        event.stopPropagation(); event.preventDefault(); close(); return;
      }
      if (event.key !== 'Tab') return;
      var focusable = Array.prototype.filter.call(dialog.querySelectorAll('button, input'), function (node) { return !node.disabled && !node.hidden && node.offsetParent !== null; });
      if (!focusable.length) return;
      var first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    function add() {
      var value = String(input.value || '').trim();
      if (!value) { input.focus(); return; }
      state.busy = true; render();
      request('/api/user/ai-memory', { method: 'POST', body: { content: value, kind: 'fact' } }).then(function (result) {
        state.busy = false;
        if (!same() || !aiMemoryDialog) return;
        if (!result.ok) { render(); toast(result.data.error || '添加失败，请重试', 'error'); return; }
        input.value = ''; toast(result.data.duplicate ? '已经记过这一条了' : '已添加', 'success'); load();
      }).catch(function () { state.busy = false; if (!same() || !aiMemoryDialog) return; render(); toast('网络异常，添加未完成', 'error'); });
    }
    toggle.addEventListener('click', function () {
      if (!state.ready || toggleBusy) return;
      var next = !state.enabled; state.enabled = next; toggleBusy = true; render();
      request('/api/profile/settings', { method: 'PATCH', body: { ai_memory_enabled: next } }).then(function (result) {
        toggleBusy = false;
        if (!same() || !aiMemoryDialog) return;
        if (!result.ok) { state.enabled = !next; render(); toast(result.data.error || '设置未保存，请重试', 'error'); return; }
        render();
        toast(next ? '已开启记忆' : '已关闭记忆，小猫不会再使用或保存记忆', 'success');
      }).catch(function () { toggleBusy = false; state.enabled = !next; if (!same() || !aiMemoryDialog) return; render(); toast('网络异常，设置未保存', 'error'); });
    });
    addBtn.addEventListener('click', add);
    input.addEventListener('keydown', function (event) { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); add(); } });
    clearAll.addEventListener('click', function () {
      var ask = typeof window.xtjConfirm === 'function' ? window.xtjConfirm('清空全部记忆', '确定清空小猫记住的全部内容吗？删除后不可恢复。', '清空') : Promise.resolve(false);
      ask.then(function (yes) {
        if (!yes || !same() || !aiMemoryDialog) return;
        request('/api/user/ai-memory', { method: 'DELETE', body: { confirm: true } }).then(function (result) {
          if (!same() || !aiMemoryDialog) return;
          if (!result.ok) { toast(result.data.error || '清空失败，请重试', 'error'); return; }
          state.items = []; render(); toast('已清空全部记忆', 'success');
        }).catch(function () { if (!same() || !aiMemoryDialog) return; toast('网络异常，清空未完成', 'error'); });
      });
    });
    closeBtn.addEventListener('click', close);
    overlay.addEventListener('mousedown', function (event) { if (event.target === overlay) close(); });
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('xtj:auth-changed', onAuthChanged);
    window.addEventListener('xtj-auth-changed', onAuthChanged);
    aiMemoryDialog = overlay; document.body.appendChild(overlay); document.body.classList.add('xtj-memory-open');
    render(); load();
    setTimeout(function () { try { closeBtn.focus(); } catch (_) {} }, 0);
  }
  window.xtjOpenAiMemory = openAiMemoryManager;

  function injectProfileSettings() {
    var box = document.querySelector('#panelProfile .profile-general-settings');
    if (!box || box.querySelector('#xtjClearCacheBtn')) return;

    function row(label, innerHtml) {
      var div = document.createElement('div');
      div.className = 'profile-setting-item';
      div.innerHTML =
        '<div class="profile-setting-label"><span class="profile-setting-text">' +
        label +
        '</span></div><div class="profile-setting-control">' +
        innerHtml +
        '</div>';
      return div;
    }

    var cacheRow = row('清理本机缓存', '<button type="button" class="btn btn-ghost profile-mini-btn" id="xtjClearCacheBtn">清理</button>');
    var exportRow = row('导出我的数据', '<button type="button" class="btn btn-ghost profile-mini-btn" id="xtjExportDataBtn">导出</button>');
    var memoryRow = row('AI 记忆', '<button type="button" class="btn btn-ghost profile-mini-btn" id="xtjAiMemoryBtn" aria-haspopup="dialog">管理</button>');
    var saveDataRow = row('减少原图预加载', '<button type="button" class="btn btn-ghost profile-mini-btn" id="xtjMediaSaveDataBtn" aria-pressed="true">已开启</button>');
    var target = document.querySelector('#panelProfile .profile-general-settings') || box;
    var about = target.lastElementChild;
    target.insertBefore(cacheRow,about);
    target.insertBefore(exportRow,about);
    target.insertBefore(memoryRow,about);
    target.insertBefore(saveDataRow,about);
    var hapticsRow = row('操作震动', '<button type="button" class="btn btn-ghost profile-mini-btn" id="xtjHapticsBtn" aria-label="操作震动" aria-pressed="false">暂不支持</button>');
    target.insertBefore(hapticsRow,about);
    var hapticsBtn = document.getElementById('xtjHapticsBtn');
    function syncHaptics() {
      var haptics = window.XTJHaptics, supported = !!(haptics && haptics.supported()), enabled = supported && haptics.enabled();
      var mode = haptics && typeof haptics.mode === 'function' ? haptics.mode() : (supported ? 'vibrate' : 'none');
      hapticsBtn.disabled = !supported;
      hapticsBtn.setAttribute('aria-pressed', String(enabled));
      var text = supported ? (enabled ? '已开启' : '已关闭') : '暂不支持';
      if (haptics && typeof haptics.setButtonText === 'function') haptics.setButtonText(hapticsBtn, text);
      else hapticsBtn.textContent = text;
      hapticsBtn.setAttribute('aria-label', supported ? '操作震动' : '操作震动，当前浏览器不支持');
      hapticsBtn.title = !supported
        ? '当前浏览器暂不支持网页震动反馈，保留原有按压动画。'
        : (mode === 'ios-switch'
          ? '仅当前设备生效；iPhone 浏览器通过系统开关触感在点按按钮与开关时触发震动（需在 iOS 设置开启「系统触感反馈」）。'
          : '仅当前设备生效；默认遵循减少动态效果设置，可手动开启。系统设置可能抑制震动。');
      if (mode === 'ios-switch' && haptics && typeof haptics.attach === 'function') {
        haptics.attach(hapticsBtn, { alwaysOnIos: true });
      }
    }
    syncHaptics();
    hapticsBtn.addEventListener('click', function(e) {
      var haptics = window.XTJHaptics;
      if (!haptics || !haptics.supported()) return;
      var next = !haptics.enabled();
      if (!next && e && typeof e.preventDefault === 'function') e.preventDefault();
      haptics.setEnabled(next);
      if (haptics.enabled()) haptics.play('selection');
    });
    window.addEventListener('xtj-haptics-change', syncHaptics);
    var hapticsMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    if (hapticsMotion && hapticsMotion.addEventListener) hapticsMotion.addEventListener('change', syncHaptics);
    var saveDataBtn = document.getElementById('xtjMediaSaveDataBtn');
    function syncSaveData() {
      var enabled = window.xtjMediaSaveData ? window.xtjMediaSaveData() : true;
      var text = enabled ? '已开启' : '已关闭';
      saveDataBtn.setAttribute('aria-pressed', String(enabled));
      if (window.XTJHaptics && typeof window.XTJHaptics.setButtonText === 'function') window.XTJHaptics.setButtonText(saveDataBtn, text);
      else saveDataBtn.textContent = text;
      saveDataBtn.title = '开启后仅按需加载当前原图；列表保留高质量预览，原文件不变。';
      if (window.XTJHaptics && typeof window.XTJHaptics.attach === 'function') window.XTJHaptics.attach(saveDataBtn);
    }
    syncSaveData();
    saveDataBtn.addEventListener('click', function () {
      try { localStorage.setItem('xtj_media_save_data', window.xtjMediaSaveData && window.xtjMediaSaveData() ? 'off' : 'on'); } catch (_) {}
      syncSaveData();
      if (window.XTJHaptics) window.XTJHaptics.play('selection');
    });
    var clearBtn = document.getElementById('xtjClearCacheBtn');
    if (clearBtn) clearBtn.addEventListener('click', clearLocalCache);
    var exportBtn = document.getElementById('xtjExportDataBtn');
    if (exportBtn) exportBtn.addEventListener('click', exportMyData);
    var memoryBtn = document.getElementById('xtjAiMemoryBtn');
    if (memoryBtn) memoryBtn.addEventListener('click', function () { openAiMemoryManager(memoryBtn); });
  }

  // ---------- Site 4 announcement pulse ----------
  function enhanceAnnouncement() {
    var badge = document.getElementById('announcementBadge');
    if (badge && badge.style.display !== 'none' && (badge.textContent || '') !== '0') {
      badge.classList.add('xtj-ann-pulse');
    }
    var btn = document.getElementById('announcementBtn');
    if (btn) btn.classList.add('xtj-ann-btn');
  }

  // ---------- Site 3 photo confetti API ----------
  window.__xtjPhotoUploadCelebrate = function () {
    if (window.__xtjPerfProfile === 'lite') return;
    try {
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    } catch (e) {}
    var layer = document.createElement('div');
    layer.className = 'xtj-confetti-layer';
    layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);
    var colors = ['#40a774', '#52b6a0', '#ffd166', '#ef476f', '#118ab2', '#06d6a0'];
    for (var i = 0; i < 28; i++) {
      var p = document.createElement('i');
      p.style.cssText =
        'left:' +
        Math.random() * 100 +
        'vw;background:' +
        colors[i % colors.length] +
        ';animation-delay:' +
        Math.random() * 0.25 +
        's;animation-duration:' +
        (0.9 + Math.random() * 0.8) +
        's';
      layer.appendChild(p);
    }
    setTimeout(function () {
      if (layer.parentNode) layer.remove();
    }, 1800);
  };

  // ---------- Photo wall spacing class ----------
  function polishPhotoWall() {
    var wall = document.getElementById('photoWall') || document.querySelector('.photo-wall-grid, #photoWallGrid, .pw-grid');
    // 幂等保护：class 已存在时不再 add，避免产生新 mutation 触发 observer 再处理
    if (wall && !wall.classList.contains('xtj-photo-grid-polish')) wall.classList.add('xtj-photo-grid-polish');
    // also polish common photo containers
    document.querySelectorAll('.photo-item, .pw-item, .photo-wall-item').forEach(function (n) {
      if (!n.classList.contains('xtj-photo-item-polish')) n.classList.add('xtj-photo-item-polish');
    });
  }

  // ★ 2026-09-23 移除：照片墙预览里那两个「设为头像 / 问小猫描述」浮动按钮。
  //   它们锚定在预览底部，位置与 6 个导航按钮的工具栏（y≈772）几乎完全重叠，
  //   看起来像"工具栏背后多出来的两个按钮"，且点了也只是弹提示/跳转，属多余入口。
  //   原始实现见 git 历史（函数 ensurePhotoPreviewActions + .xtj-photo-preview-actions）。

  function boot() {
    patchLoadingHtml();
    patchToast();
    bindMobileHeader();
    bindButtonPress();
    bindDesktopPrefetch();
    polishImages(document);
    injectProfileSettings();
    enhanceAnnouncement();
    patchChatSend();
    polishPhotoWall();
    var activeObservers = [];
    try {
      // 2026-12-07（帖子 P1-2）：不再监听整个 document.body 的 class/style 变更。
      //  现在只观察照片墙容器的子节点增删（无需 attributes/style），多个 mutation 用一帧 rAF 合并处理一次。
      var PHOTO_ROOTS = '#photoWallContainer, #photoGrid, #photoWall, .photo-wall-grid, #photoWallGrid, .pw-grid';
      var roots = Array.prototype.filter.call(document.querySelectorAll(PHOTO_ROOTS), function (el) { return !!el; });
      var polishFrame = 0;
      var moBody = new MutationObserver(function () {
        if (polishFrame) return;
        polishFrame = (window.requestAnimationFrame || setTimeout)(function () {
          polishFrame = 0;
          try {
            moBody.disconnect();
            polishPhotoWall();
          } finally {
            roots.forEach(function (root) {
              if (root.isConnected) moBody.observe(root, { childList: true, subtree: true });
            });
            if (!roots.length && document.body) moBody.observe(document.body, { childList: true, subtree: true });
          }
        }, 16);
      });
      roots.forEach(function (root) {
        moBody.observe(root, { childList: true, subtree: true });
      });
      // 兜底：照片墙容器是异步插入时才出现，body 只听 childList（不听属性/style）。
      if (!roots.length && document.body) moBody.observe(document.body, { childList: true, subtree: true });
      activeObservers.push(moBody);
    } catch (eObs) {}

    // observe feed mutations for new images
    try {
      var feed = document.getElementById('feed');
      if (feed && typeof MutationObserver === 'function') {
        var feedFrame = 0;
        var feedMo = new MutationObserver(function () {
          if (feedFrame) return;
          feedFrame = (window.requestAnimationFrame || setTimeout)(function () { feedFrame = 0; polishImages(feed); }, 16);
        });
        feedMo.observe(feed, { childList: true, subtree: true });
        activeObservers.push(feedMo);
      }
      var chat = document.getElementById('dockChatMessages');
      if (chat && typeof MutationObserver === 'function') {
        var chatFrame = 0;
        var chatMo = new MutationObserver(function () {
          if (chatFrame) return;
          chatFrame = (window.requestAnimationFrame || setTimeout)(function () {
            chatFrame = 0;
            try {
              chat.querySelectorAll('.msg-read-status:not(.is-read)').forEach(function (n) {
                if ((n.textContent || '').indexOf('已读') >= 0) n.classList.add('is-read');
              });
            } catch (e2) {}
          }, 16);
        });
        chatMo.observe(chat, { childList: true, subtree: true, characterData: true });
        activeObservers.push(chatMo);
      }
    } catch (e) {}
    if (activeObservers.length && typeof window.addEventListener === 'function') {
      window.addEventListener('pagehide', function (ev) {
        if (ev && ev.persisted) return;
        activeObservers.forEach(function (mo) { try { mo.disconnect(); } catch (_) {} });
      }, { once: true });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
