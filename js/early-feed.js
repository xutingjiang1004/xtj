/**
 * Early feed bootstrap — loads in parallel with the heavy core.js chain.
 * Does not depend on XTJ_CONFIG / supabase / loadFeed.
 * Paints a minimal readable list if core is still loading after data arrives.
 */
(function () {
  'use strict';
  if (window.__xtjEarlyFeedBooted) return;
  window.__xtjEarlyFeedBooted = true;

  var FEED_LIMIT = 20;
  var TIMEOUT_MS = 12000;
  var state = {
    status: 'loading', // loading | ok | error
    data: null,
    error: null,
    painted: false,
    bootUser: '',
  };
  window.__xtjEarlyFeed = state;

  // ★ 2026-09-13 修复（S-1）：bfcache 安全网。
  // 本模块有 4 处游离的 setTimeout 延迟回调（0ms / 2500ms / 300ms / 8000ms），
  // 它们会按 stillSkeleton 判断决定是否 paintMinimal / showError。进入 bfcache 时
  // 这些计时器不会随页面卸载而取消，返回后若 DOM 已被浏览器恢复为真实内容、
  // 或仍处于骨架态，回调可能在错误的时机写入 innerHTML，造成"返回后 feed 闪回
  // 骨架/错误页"。这里用一个 pagehide 标记让所有延迟回调在页面离开后直接跳过。
  //
  // 用标记而非逐个 clearTimeout：这些回调分散在 3 个函数中，逐个持有句柄容易漏；
  // 且 0ms 回调可能在标记置位前已入队，标记判断能覆盖这种边界。
  var pageHidden = false;
  window.addEventListener('pagehide', function () { pageHidden = true; });
  window.addEventListener('pageshow', function (e) {
    // 从 bfcache 恢复时复位，让页面重新可见后的正常流程不受影响
    if (e && e.persisted) pageHidden = false;
  });

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;'); // L 级加固：单引号同样转义，防止拼接进单引号属性时逃逸
  }

  function postText(content) {
    var raw = String(content == null ? '' : content);
    try {
      var j = JSON.parse(raw);
      if (j && (j.__type === '__xtj_post_v2__' || j.text != null)) {
        return String(j.text || '');
      }
    } catch (e) {}
    return raw;
  }

  // E-H3: 超长正文折叠。只针对 UI 本来发不出的帖子：正文超 2000 字（前端发帖
  // 上限，后端放 50000 字）或超 30 行。列表默认只显示 8 行 +「展开全文」，
  // 点开看全文、能再收起；2000 字以内的正常帖子原样输出，渲染零变化。
  // 展开按钮复用 .post-all-comments 的文字按钮样式，不新增 CSS。
  function foldPostContent(innerHtml, plainText) {
    var text = String(plainText || '');
    var lines = (text.match(/\n/g) || []).length + 1;
    if (text.length <= 2000 && lines <= 30) {
      return '<div class="content">' + innerHtml + '</div>';
    }
    return '<div class="content" data-xtj-folded="1" style="display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:8;overflow:hidden">' + innerHtml + '</div>' +
      '<button type="button" class="post-all-comments post-content-toggle" onclick="window.__xtjTogglePostContent && window.__xtjTogglePostContent(this)">展开全文</button>';
  }
  window.__xtjFoldPostContent = foldPostContent;
  window.__xtjTogglePostContent = function (btn) {
    var c = btn && btn.previousElementSibling;
    if (!c) return;
    if (c.getAttribute('data-xtj-folded') === '1') {
      c.style.display = '';
      c.style.webkitBoxOrient = '';
      c.style.webkitLineClamp = '';
      c.style.overflow = '';
      c.setAttribute('data-xtj-folded', '0');
      btn.textContent = '收起';
    } else {
      // ★ 2026-12-06 帖子板块 P1-6：收起前先量好头部偏移和当前 scrollTop。
      // 展开的长帖能占好几屏，收起时正文被砍回 8 行；如果帖子头部早就滚出了视口，
      // 用户会瞬间失去「我刚才在看哪一条」的上下文。必须在改样式之前量。
      var foldHead = measureFoldHead(c);
      c.style.display = '-webkit-box';
      c.style.webkitBoxOrient = 'vertical';
      c.style.webkitLineClamp = '8';
      c.style.overflow = 'hidden';
      c.setAttribute('data-xtj-folded', '1');
      btn.textContent = '展开全文';
      if (foldHead) scrollFoldHeadIntoView(foldHead);
    }
  };

  // ---- 长帖收起时的阅读位置保护（P1-6） ----
  // 找不到可滚动祖先时退回文档根；两者都用 scrollTop 写，
  // 不用 scrollIntoView / scrollTo({behavior}) —— 那条路会触发 Dock 的「用户下滑」收缩判定。
  function findFoldScroller(node) {
    var el = node && node.parentElement;
    while (el) {
      var oy = '';
      try { oy = (window.getComputedStyle(el).overflowY) || ''; } catch (_e) {}
      if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') && el.scrollHeight > el.clientHeight + 2) return el;
      el = el.parentElement;
    }
    return document.scrollingElement || document.documentElement || null;
  }
  function measureFoldHead(content) {
    try {
      var post = content && content.closest ? content.closest('.post') : null;
      if (!post || !post.getBoundingClientRect) return null;
      var scroller = findFoldScroller(content);
      if (!scroller || !scroller.getBoundingClientRect) return null;
      var root = scroller === document.scrollingElement || scroller === document.documentElement || scroller === document.body;
      return {
        scroller: scroller,
        delta: post.getBoundingClientRect().top - (root ? 0 : scroller.getBoundingClientRect().top),
        start: scroller.scrollTop
      };
    } catch (_e) { return null; }
  }
  var foldScrollRaf = 0;
  function foldMotionOff() {
    try {
      return document.documentElement.getAttribute('data-xtj-motion') === 'off' ||
        !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (_e) { return false; }
  }
  function scrollFoldHeadIntoView(info) {
    // delta >= 0：帖子头部还在视口里，本来就看得见，什么都不用动。
    if (!(info.delta < -1)) return;
    var scroller = info.scroller, start = info.start;
    var target = Math.max(0, Math.round(start + info.delta));
    var duration = 320, began = 0;
    // 程序化滚动：写 scrollTop 会触发 scroll 事件，Dock 的收缩逻辑会把它当成用户下滑。
    // 复用现有做法打一个窗口标记，Dock 侧据此忽略（每帧续期，覆盖整段动画）。
    window.__xtjProgrammaticScrollUntil = Date.now() + duration + 260;
    function stop() {
      if (foldScrollRaf) {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(foldScrollRaf); else clearTimeout(foldScrollRaf);
        foldScrollRaf = 0;
      }
      window.removeEventListener('touchstart', stop, true);
      window.removeEventListener('wheel', stop, true);
    }
    if (foldMotionOff() || typeof requestAnimationFrame !== 'function') { scroller.scrollTop = target; return; }
    stop();
    window.addEventListener('touchstart', stop, true);
    window.addEventListener('wheel', stop, true);
    function step(now) {
      if (!began) began = now;
      var p = Math.min(1, (now - began) / duration);
      scroller.scrollTop = Math.round(start + (target - start) * (1 - Math.pow(1 - p, 3)));
      window.__xtjProgrammaticScrollUntil = Date.now() + 260;
      if (p < 1) { foldScrollRaf = requestAnimationFrame(step); return; }
      foldScrollRaf = 0;
      scroller.scrollTop = target;
      stop();
    }
    foldScrollRaf = requestAnimationFrame(step);
  }

  function feedEl() {
    return document.getElementById('feed');
  }

  function stillSkeleton(el) {
    if (!el) return false;
    if (el.querySelector('.post')) return false;
    return !!(
      el.querySelector('.xtj-loading-skeleton, .xtj-skeleton-card, .xtj-magic-loading') ||
      /内容加载中|xtj-loading-skeleton/.test(el.innerHTML || '')
    );
  }

  // Reuse the photo wall's own garden so both places stay visually consistent.
  // The SVG is part of the page, never data returned by a user or an API.
  window.xtjFeedLoadingHtml = function (message, compact) {
    var garden = document.getElementById('pwUploadGarden');
    if (!garden || !garden.querySelector('svg')) return '';
    return '<div class="feed-garden-loading' + (compact ? ' feed-garden-loading--compact' : ' xtj-loading-skeleton') +
      '" role="status" aria-live="polite"><div class="pw-garden is-growing" aria-hidden="true">' +
      garden.innerHTML + '</div><span>' + esc(message || '正在加载帖子') + '</span></div>';
  };
  if (typeof document.addEventListener === 'function') document.addEventListener('DOMContentLoaded', function () {
    var el = feedEl();
    if (!el || !stillSkeleton(el)) return;
    // 首屏秒显：命中本账号已校验缓存时在 DOMContentLoaded 直接画出上次首屏帖子，
    // 不再干等 2.5s 才展示缓存或一直盯着加载动画（不影响 __xtjEarlyFeedPromise 时序）。
    try {
      var instantSaved = sameBootViewer() ? readFeedCache() : null;
      if (instantSaved && Array.isArray(instantSaved.posts) && instantSaved.posts.length) {
        if (paintMinimal(instantSaved)) return;
      }
    } catch (_) {}
    var garden = window.xtjFeedLoadingHtml('正在加载帖子');
    if (garden) el.innerHTML = garden;
    // Free-tier hosts sleep; say so instead of an unexplained spinner, and offer a retry later.
    setTimeout(function () {
      var box = feedEl();
      if (!box || !stillSkeleton(box)) return;
      var wrap = box.querySelector('.feed-garden-loading');
      if (!wrap || wrap.querySelector('.xtj-slow-hint')) return;
      var hint = document.createElement('small');
      hint.className = 'xtj-slow-hint';
      hint.style.cssText = 'display:block;margin-top:6px;opacity:.75';
      hint.textContent = '服务器可能刚被唤醒，通常需要 20–40 秒，请稍候';
      wrap.appendChild(hint);
    }, 6000);
    setTimeout(function () {
      var box = feedEl();
      if (!box || !stillSkeleton(box)) return;
      var wrap = box.querySelector('.feed-garden-loading');
      if (!wrap || wrap.querySelector('.xtj-slow-retry')) return;
      var retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'xtj-slow-retry';
      retry.style.cssText = 'display:block;margin:10px auto 0;background:none;border:none;color:inherit;text-decoration:underline;cursor:pointer;font:inherit;padding:8px 12px';
      retry.textContent = '重新加载';
      retry.addEventListener('click', function () { window.location.reload(); });
      wrap.appendChild(retry);
    }, 15000);
  }, { once: true });

  function showError(error) {
    var el = feedEl();
    if (!el || el.querySelector('.post')) return;
    var retryable = !error || error.retryable !== false;
    var msg = error && error.publicMessage || (error && error.name === 'AbortError' ? '帖子加载超时，请重新加载' : '帖子暂时加载失败，请稍后重试');
    el.innerHTML =
      '<div class="loading" id="xtjEarlyFeedError" role="' + (retryable ? 'button' : 'status') + '"' + (retryable ? ' tabindex="0"' : '') + ' style="color:#ff3b60;padding:24px;text-align:center;line-height:1.6;">' +
      esc(msg) + (retryable ? '<br><small style="opacity:.75;color:inherit">点击重新加载</small>' : '') + '</div>';
    var node = document.getElementById('xtjEarlyFeedError');
    if (retryable && node && !node.__bound) {
      node.__bound = true;
      node.onclick = function () {
        window.location.reload();
      };
      node.onkeydown = function (event) {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); node.onclick(); }
      };
    }
  }

  function readCachedAvatarMap() {
    var map = Object.create(null);
    try {
      var raw = JSON.parse(localStorage.getItem('xtj_avatars_v2') || 'null');
      var data = raw && raw.data && typeof raw.data === 'object' ? raw.data : null;
      if (!data) return map;
      Object.keys(data).forEach(function (user) {
        var entry = data[user];
        var url = entry && typeof entry.url === 'string' ? entry.url.trim() : '';
        if (url && /^(https?:\/\/|\/)/i.test(url)) map[user] = url;
      });
    } catch (_) {}
    return map;
  }

  function paintMinimal(data) {
    var el = feedEl();
    if (!el) return false;
    // Core already rendered real feed — do not clobber.
    if (el.querySelector('.post') && !stillSkeleton(el)) {
      state.painted = true;
      return true;
    }
    if (typeof window.loadFeed === 'function' && window.__xtjCoreFeedReady) {
      return false;
    }
    var posts = (data && data.posts) || [];
    if (!posts.length) {
      el.innerHTML = '<div class="loading">快来发布第一条动态吧~</div>';
      state.painted = true;
      return true;
    }
    var avatarMap = readCachedAvatarMap();
    var html = posts
      .map(function (p) {
        var rawUser = String(p.user_name || '用户');
        var name = esc(rawUser);
        var rawText = postText(p.content);
        var text = esc(rawText).replace(/\n/g, '<br>');
        var time = '';
        try {
          time = p.created_at ? new Date(p.created_at).toLocaleString() : '';
        } catch (e) {}
        var mediaSpace = '';
        if (window.XtjPostMedia) {
          var items = window.XtjPostMedia.getPostMediaItems(p);
          if (items.length && items[0].media_type === 'image') {
            mediaSpace = '<div class="media post-media-grid' + (items.length === 1 ? ' post-media-grid--single' : '') + '" aria-hidden="true" style="--post-grid-columns:' + window.XtjPostMedia.gridColumns(items.length) + '">' +
              items.slice(0, 9).map(function(item) {
                var w = Number(item.width), h = Number(item.height);
                var ratio = w > 0 && h > 0 && w <= 20000 && h <= 20000 ? w + ' / ' + h : '4 / 3';
                // E-L5: 尺寸宽高比下限 200/520，单图至少 200px 宽；真实比例不变。
                var sizeAspect = Math.max(w > 0 && h > 0 ? w / h : 4 / 3, 200 / 520);
                return '<span class="post-media-cell" style="--post-image-ratio:' + ratio + ';--post-single-max-width:' + (sizeAspect * 520) + 'px;--post-single-viewport-width:' + (sizeAspect * 65) + 'vh"></span>';
              }).join('') + '</div>';
          }
        }
        var avatarUrl = avatarMap[rawUser] || '';
        var avatarInner = avatarUrl
          ? '<img src="' + esc(avatarUrl) + '" alt="" loading="eager" decoding="async" style="width:100%;height:100%;object-fit:cover;border-radius:inherit;display:block">'
          : esc((Array.from(rawUser)[0] || '用').toUpperCase());
        return (
          '<div class="post post-feed-item visible" data-post-id="' +
          esc(p.id) +
          '" data-early="1">' +
          '<div class="post-header"><span class="avatar">' +
          avatarInner +
          '</span><div class="user-info"><span class="user-name">' +
          name +
          '</span><span class="post-time">' +
          esc(time) +
          '</span></div></div>' +
          foldPostContent(text || '&nbsp;', rawText) + mediaSpace + '</div>'
        );
      })
      .join('');
    el.innerHTML = html;
    state.painted = true;
    try {
      var sp = document.getElementById('sPosts');
      if (sp && typeof data.total_post_count === 'number') sp.textContent = String(data.total_post_count);
      else if (sp) sp.textContent = String(posts.length);
    } catch (e2) {}
    return true;
  }

  var resolveEarly;
  var rejectEarly;
  window.__xtjEarlyFeedPromise = new Promise(function (resolve, reject) {
    resolveEarly = resolve;
    rejectEarly = reject;
  });

  // Authenticated boot can bypass the anonymous promise. Mark its rejection
  // handled while preserving the original rejection for callers that await it.
  window.__xtjEarlyFeedPromise.catch(function () {});

  // Cookie credentials travel with this request, so a returning account can
  // paint its own first page without waiting for the access-token refresh.
  // Core reuses the payload only when this same account name is still current.
  try { state.bootUser = String((window.currentUser || '') || localStorage.getItem('xtj_user') || '').trim(); } catch (_) {}

  function finishOk(data) {
    state.status = 'ok';
    state.data = data;
    // Start only the first public album while core prepares the full cards.
    // The normal media endpoint still checks current visibility; never preload
    // a raw Storage URL or a whole feed of large originals.
    try {
      var first = data.posts && data.posts[0];
      var restoredTab = localStorage.getItem('xtj_current_tab');
      if (restoredTab && restoredTab !== 'posts') first = null;
      if (first && window.XtjPostMedia) window.XtjPostMedia.getPostMediaItems(first).slice(0,3).forEach(function (item) {
        var url = new URL(item.media_url, location.href);
        if (item.media_type !== 'image' || url.origin !== location.origin || !/^\/api\/post\/[0-9a-f-]{36}\/media\/\d+$/.test(url.pathname)) return;
        if (!url.searchParams.has('preview')) url.searchParams.set('preview', '1');
        var link = document.createElement('link');
        link.rel = 'preload'; link.as = 'image'; link.href = url.href; link.fetchPriority = 'high';
        document.head.appendChild(link);
      });
    } catch (_) {}
    try {
      resolveEarly(data);
    } catch (e) {}
    try {
      window.dispatchEvent(new CustomEvent('xtj:early-feed', { detail: data }));
    } catch (e2) {}
    // Paint soon if core is slow; core can replace with full cards later.
    setTimeout(function () {
      if (pageHidden) return; // S-1：页面已进入 bfcache/卸载，不得再改写 DOM
      if (state.status !== 'ok' || state.data !== data) return;
      if (stillSkeleton(feedEl()) || !feedEl() || !feedEl().querySelector('.post')) {
        paintMinimal(data);
      }
    }, 0);
    // Second chance after core should have loaded
    setTimeout(function () {
      if (pageHidden) return; // S-1
      if (state.status !== 'ok' || state.data !== data) return;
      var el = feedEl();
      if (stillSkeleton(el) || (el && !el.querySelector('.post') && !String(el.textContent || '').trim() && !window.__xtjCoreFeedReady)) paintMinimal(data);
    }, 2500);
  }

  function finishErr(err) {
    state.status = 'error';
    state.error = err;
    try {
      rejectEarly(err);
    } catch (e) {}
    setTimeout(function () {
      if (pageHidden) return; // S-1
      if (window.__xtjCoreFeedReady && feedEl() && feedEl().querySelector('.post')) return;
      if (state.status !== 'error' || state.error !== err) return;
      if (stillSkeleton(feedEl())) {
        showError(err);
      }
    }, 300);
    setTimeout(function () {
      if (pageHidden) return; // S-1
      if (window.__xtjCoreFeedReady && feedEl() && feedEl().querySelector('.post')) return;
      if (state.status !== 'error' || state.error !== err) return;
      if (stillSkeleton(feedEl())) {
        showError(err);
      }
    }, 8000);
  }

  // The last good first page stays on this device. A sleeping free-tier server can need
  // 20-40 s to answer; after a short wait the visitor sees the previous posts instead of an
  // empty "timed out" message, and the real answer replaces them when it arrives. Only the
  // same account (or the same signed-out viewer) can ever read this copy.
  var FEED_CACHE_KEY = 'xtj_feed_cache_v1';
  var FEED_CORE_CACHE_KEY = 'xtj_feed_cache_v8';
  var FEED_CACHE_MAX_AGE = 7 * 86400000;
  var FEED_CACHE_MAX_CHARS = 700000;
  var FEED_SLOW_MS = 2500;
  var FEED_PATIENT_TIMEOUT_MS = 45000;
  var FEED_RETRY_DELAYS = [8000, 15000, 30000, 60000];
  var servedStale = false;

  function readFeedCache() {
    try {
      var saved = JSON.parse(localStorage.getItem(FEED_CACHE_KEY) || 'null');
      if (saved && saved.user === state.bootUser && saved.data && Array.isArray(saved.data.posts) && (Date.now() - Number(saved.t) <= FEED_CACHE_MAX_AGE)) {
        return saved.data;
      }
    } catch (_) {}
    // 回退读 core 写入的同账号 v8 快照（已登录用户的裸 early-feed 不写 v1，
    // 此前导致已登录用户冷启动永远命中不了本地首屏缓存）。
    try {
      var v8 = JSON.parse(localStorage.getItem(FEED_CORE_CACHE_KEY) || 'null');
      if (v8 && Object.prototype.hasOwnProperty.call(v8, 'owner') && String(v8.owner) === String(state.bootUser || '') &&
          v8.data && Array.isArray(v8.data.posts) && v8.data.posts.length &&
          (Date.now() - Number(v8.timestamp || 0) <= FEED_CACHE_MAX_AGE)) {
        return { ok: true, posts: v8.data.posts, comments: v8.data.comments || [], likes: v8.data.likes || [] };
      }
    } catch (_) {}
    return null;
  }
  function writeFeedCache(data) {
    try {
      // ★ 2026-12-02（P0 跨账号缓存隔离）：仅当服务端显式返回的 viewer_id 与本地 bootUser 一致时
      //   才写入该用户命名空间缓存；若 Cookie 鉴权身份与本地状态不一致，立刻清缓存拒写，
      //   防止将他人的私密/好友可见帖子写入游客或另一账号的本地缓存。
      var expectedUser = String(state.bootUser || '').trim();
      if (data && typeof data.viewer_id === 'string' && String(data.viewer_id).trim() !== expectedUser) {
        localStorage.removeItem(FEED_CACHE_KEY);
        return false;
      }
      var raw = JSON.stringify({ t: Date.now(), user: expectedUser, data: data });
      if (raw.length <= FEED_CACHE_MAX_CHARS) localStorage.setItem(FEED_CACHE_KEY, raw);
      else localStorage.removeItem(FEED_CACHE_KEY);
      return true;
    } catch (_) { return false; }
  }
  // E-H4: 写操作（删帖/置顶/改可见性/发布）成功后 core 只清 v8 缓存，
  // v1（7 天）不受影响，下次回访服务器慢时旧帖子会再画出来。
  // core 的失效入口调这个函数顺带清 v1；7 天离线兜底本身不动。
  window.__xtjClearEarlyFeedCache = function () {
    try { localStorage.removeItem(FEED_CACHE_KEY); } catch (_) {}
  };
  function serveStale(cached) {
    servedStale = true;
    state.stale = true;
    finishOk(cached);
  }
  // FIX CACHE-02: 真实数据到达时若用户正在输入/已滚动/页面隐藏，原实现直接 return
  // 且没有任何补偿，首屏会永久停在旧缓存。改为条件满足后补刷新（最多重试 40 次）。
  var coreRefreshNeeded = false, coreRefreshTimer = 0, coreRefreshScheduled = false, coreRefreshAttempts = 0;
  function scheduleCoreRefreshRetry() {
    if (coreRefreshScheduled || coreRefreshAttempts >= 40) return;
    coreRefreshScheduled = true;
    clearTimeout(coreRefreshTimer);
    coreRefreshTimer = setTimeout(function () {
      coreRefreshScheduled = false;
      coreRefreshAttempts++;
      if (coreRefreshNeeded) refreshCoreFeed();
    }, 1200);
  }
  function sameBootViewer() {
    var cur = '';
    if (typeof window.currentUser === 'string' && window.currentUser) {
      cur = window.currentUser;
    } else if (window._xtjAuthState === 'unauthenticated') {
      cur = '';
    } else {
      try { cur = localStorage.getItem('xtj_user') || ''; } catch (_) {}
    }
    return String(cur || '').trim() === String(state.bootUser || '').trim();
  }
  function refreshCoreFeed() {
    if (!sameBootViewer()) { coreRefreshNeeded = false; return; }
    // Never yank the page while the visitor is typing or reading further down.
    coreRefreshNeeded = true;
    var active = document.activeElement;
    var panelPosts = document.getElementById('panelPosts');
    var scrollTop = Math.max(window.scrollY || 0, (panelPosts && panelPosts.scrollTop) || 0);
    if (pageHidden || (active && /^(TEXTAREA|INPUT)$/.test(active.tagName)) || scrollTop > 160) {
      scheduleCoreRefreshRetry();
      return;
    }
    clearTimeout(coreRefreshTimer); coreRefreshScheduled = false;
    var refreshed = false;
    try { if (typeof window.loadFeed === 'function' && window.__xtjCoreFeedReady) { window.loadFeed(true); refreshed = true; } } catch (_) {}
    if (refreshed) { coreRefreshNeeded = false; coreRefreshAttempts = 0; }
    else scheduleCoreRefreshRetry();
  }

  function requestFeed(attempt) {
    try {
      var url = (window.location && window.location.origin ? window.location.origin : '') + '/api/feed?page=0&limit=' + FEED_LIMIT;
      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      // FIX CACHE-04: 无缓存的新设备首访也要给免费实例冷启动（20–40s）留够时间，
      // 否则 12s 一到就整页报错，自动重试与 45s patient 窗口完全用不上。
      var patient = servedStale || !!readFeedCache() || attempt === 0;
      var timer = setTimeout(function () {
        try {
          if (ctrl) ctrl.abort();
        } catch (e) {}
      }, patient ? FEED_PATIENT_TIMEOUT_MS : TIMEOUT_MS);

      fetch(url, {
        method: 'GET',
        credentials: 'include',
        headers: { Accept: 'application/json' },
        signal: ctrl ? ctrl.signal : undefined,
      })
        .then(async function (res) {
          var json = await res.json().catch(function () { return null; });
          if (window.xtjObserveServiceResponse) window.xtjObserveServiceResponse(res, json);
          if (!res.ok || !json || !json.ok) {
            var error = new Error('feed_failed');
            error.status = res.status; error.code = json && json.code || '';
            error.retryable = !(json && json.retryable === false);
            error.publicMessage = json && typeof json.error === 'string' ? json.error : '';
            throw error;
          }
          return json;
        })
        .then(function (json) {
          clearTimeout(timer);
          if (!sameBootViewer()) return;
          if (!json || !json.ok) throw new Error((json && json.error) || 'feed_not_ok');
          // ★ 2026-12-09 首屏秒显修复：
          //   early-feed 是裸 fetch（只带 cookie、不带 Authorization），而 /api/feed 的
          //   optionalAuth 只读 Bearer header；access token 存在内存里、靠 refresh 端点
          //   异步刷新（Render 冷启动可达 ~13s）。于是已登录用户首屏请求必然被当访客：
          //   viewer_id='' + guest_limited=true + 最新 10 条公开帖。旧逻辑在这里用
          //   viewer_id !== bootUser 直接丢弃 → 首屏一直空白，直到 core 拿到刷新后的
          //   token 重新请求才出帖（实测 13s）。
          //   修复：guest_limited 且 viewer 为空时，允许把这份公开帖用于「首屏即时预热」，
          //   但绝不写账号缓存（防止把访客页当成该账号的首页缓存）；core 侧已有
          //   earlyIsGuestPage() 保护，会拒绝用它替换登录用户的真实信息流，仍走带令牌
          //   的正式请求，所以不会漏掉自己的私密帖，也不会串号。
          var viewedId = typeof json.viewer_id === 'string' ? String(json.viewer_id).trim() : '';
          var bootUser = String(state.bootUser || '').trim();
          var isGuestPremature = !!json.guest_limited && !viewedId && !!bootUser;
          if (viewedId && viewedId !== bootUser) {
            // 真正的账号错配（服务端识别到的用户 ≠ 本地账号）：照旧丢弃并清缓存，防串号。
            try { localStorage.removeItem(FEED_CACHE_KEY); } catch (_) {}
            return;
          }
          if (isGuestPremature) {
            // 已登录但 access token 尚未刷新完成：只做首屏视觉预热，不写缓存、不触发 stale 替换。
            if (!servedStale) finishOk(json);
            return;
          }
          writeFeedCache(json);
          if (servedStale) {
            servedStale = false;
            state.stale = false;
            state.data = json;
            refreshCoreFeed();
            return;
          }
          finishOk(json);
        })
        .catch(function (err) {
          clearTimeout(timer);
          if (!sameBootViewer()) { finishErr(err || new Error('feed_failed')); return; }
          var cached = state.status === 'loading' && err && err.status !== 401 && err.status !== 403 ? readFeedCache() : null;
          if (cached) serveStale(cached);
          if (servedStale) {
            if (attempt < FEED_RETRY_DELAYS.length) setTimeout(function () { if (!pageHidden && servedStale && sameBootViewer()) requestFeed(attempt + 1); }, FEED_RETRY_DELAYS[attempt]);
            return;
          }
          finishErr(err || new Error('feed_failed'));
        });
    } catch (bootErr) {
      finishErr(bootErr);
    }
  }

  // Kick off immediately — do not wait for DOMContentLoaded / core.js
  setTimeout(function () {
    if (pageHidden || state.status !== 'loading') return;
    var cached = readFeedCache();
    if (cached) serveStale(cached);
  }, FEED_SLOW_MS);
  requestFeed(0);
})();
