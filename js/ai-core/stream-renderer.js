// ==================== AI Core: Stream Renderer ====================
// Extracted from createSmoothTextRenderer in ai-agent.js.
// Provides text buffering, rAF-scheduled DOM updates, and cursor management.
// Designed for both Cat AI (rich markdown) and Code workspace (plain text).
(function () {
  'use strict';

  var CORE = window.XtjAiCore = window.XtjAiCore || {};

  // 逐字入场：把这一帧新到达的纯文本包进 <span class="ai-ink">，由 CSS 做 160ms 的
  // 透明度与颜色过渡（css/ai-agent.css 的 .ai-ink）。只动纯文本节点：不改 Markdown
  // 结构，不碰代码、链接和已经包过的文字，思考流也不包。
  var INK_MAX_PER_FRAME = 8;   // 每帧最多包 8 个 span，更早到达的那几段直接以正文色显示
  var INK_MAX_LIVE = 240;      // 单个渲染器同时存活的 span 上限，超出后把最早的拆回文本节点
  var INK_MAX_QUEUE = 32;

  function unwrapInkSpan(span) {
    var parent = span && span.parentNode;
    if (!parent) return;
    while (span.firstChild) parent.insertBefore(span.firstChild, span);
    parent.removeChild(span);
    if (parent.normalize) parent.normalize();
  }
  function unwrapInkSpans(root) {
    if (!root || !root.querySelectorAll) return;
    var spans = root.querySelectorAll('span.ai-ink');
    for (var i = 0; i < spans.length; i++) unwrapInkSpan(spans[i]);
  }

  function createInkReveal(target, options) {
    options = options || {};
    // 思考流整段直接写入：包 span 只会多一层重排，不再逐字入场。
    if (!target || options.inkReveal === true) return null;
    if (target.matches && target.matches('.ai-reasoning-segment')) return null;
    var pending = [], spans = [], wrappedThisFrame = 0, frameEnabled = true;

    function motionOff() {
      try {
        if (options.reducedMotion === true) return true;
        if (document.hidden) return true;
        if (document.documentElement.getAttribute('data-xtj-motion') === 'off') return true;
        return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      } catch (_) { return true; }
    }
    function usable(node) {
      if (!node || node.nodeType !== 3 || node.isConnected === false) return false;
      if (!target.contains(node)) return false;
      var parent = node.parentElement;
      if (!parent) return false;
      // 代码、链接、光标和已包过的 span 里不再套一层：结构不变，也不重复入场。
      return !parent.closest('a,pre,code,kbd,samp,.ai-ink,.ai-stream-cursor');
    }
    function record(node, start, end) {
      if (!node || node.nodeType !== 3 || !(end > start)) return;
      if (pending.length >= INK_MAX_QUEUE) pending.shift();
      pending.push({ node: node, start: start, end: end });
    }
    function inserted(node) {
      if (!node) return;
      if (node.nodeType === 3) { record(node, 0, node.data.length); return; }
      if (node.nodeType !== 1) return;
      if (node.matches && node.matches('a,pre,code,kbd,samp,.ai-ink')) return;
      Array.from(node.childNodes).forEach(inserted);
    }
    function wrap(change) {
      var node = change.node;
      if (!usable(node)) return false;
      var start = Math.max(0, Math.min(change.start, node.length));
      var end = Math.max(0, Math.min(change.end, node.length));
      if (end <= start) return false;
      // 不把代理对从中间切开。
      if (start > 0 && /[\uDC00-\uDFFF]/.test(node.data.charAt(start))) start--;
      if (end < node.length && /[\uDC00-\uDFFF]/.test(node.data.charAt(end))) end++;
      if (end <= start) return false;
      var parent = node.parentNode;
      var span = document.createElement('span');
      span.className = 'ai-ink';
      try {
        var tail = start > 0 ? node.splitText(start) : node;
        var after = end - start < tail.length ? tail.splitText(end - start) : null;
        parent.insertBefore(span, tail);
        span.appendChild(tail);
        // span 后面必须留一个文本节点：后续追加落在它里面，顺序才不会跑到 span 前面。
        if (!after) parent.insertBefore(document.createTextNode(''), span.nextSibling);
        spans.push(span);
        return true;
      } catch (_) { return false; }
    }
    function commit() {
      var changes = pending; pending = [];
      wrappedThisFrame = 0;
      if (!frameEnabled || !changes.length || motionOff()) return 0;
      // 从最新的一段往回包：同一节点上的偏移在拆分之后仍然有效。
      var floor = Math.max(0, changes.length - INK_MAX_PER_FRAME);
      for (var i = changes.length - 1; i >= floor && wrappedThisFrame < INK_MAX_PER_FRAME; i--) {
        if (wrap(changes[i])) wrappedThisFrame++;
      }
      while (spans.length > INK_MAX_LIVE) unwrapInkSpan(spans.shift());
      return wrappedThisFrame;
    }
    function clear() {
      pending = [];
      wrappedThisFrame = 0;
      while (spans.length) unwrapInkSpan(spans.pop());
      unwrapInkSpans(target);
    }
    return {
      // enabled === false：这一帧不包（drain 收尾阶段直接以正文色落地）。
      begin: function (enabled) { pending = []; wrappedThisFrame = 0; frameEnabled = enabled !== false; },
      record: record,
      inserted: inserted,
      commit: commit,
      clear: clear
    };
  }
  CORE.InkReveal = { create: createInkReveal };

  // ★ 惰性读取 Markdown：脚本加载顺序不可控时优雅降级为纯文本，而非模块加载期崩溃
  function getMarkdown() {
    return CORE.Markdown;
  }
  function renderRich(content) {
    var md = getMarkdown();
    if (md && typeof md.render === 'function') {
      return md.render(content);
    }
    // 降级：纯文本节点（不注入 HTML）
    var div = document.createElement('div');
    div.textContent = content;
    return div.innerHTML;
  }

  function decodeBasicEntities(s) {
    return String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  }
  function streamContentTail(target) {
    var node = target && target.lastElementChild;
    if (node && node.classList && node.classList.contains('ai-stream-cursor')) node = node.previousElementSibling;
    return node;
  }
  function streamEditTarget(el) {
    if (!el) return null;
    if (el.tagName === 'UL' || el.tagName === 'OL') {
      var li = el.lastElementChild;
      return li && li.tagName === 'LI' ? li : el;
    }
    if (el.tagName === 'PRE') {
      var code = el.querySelector('code');
      return code || el;
    }
    return el;
  }
  function lastTextNode(el) {
    var node = el;
    while (node && node.nodeType === 1) node = node.lastChild;
    return node && node.nodeType === 3 ? node : null;
  }
  var BLOCK_REVEAL_TAGS = { P: 1, LI: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, BLOCKQUOTE: 1, PRE: 1, TABLE: 1, HR: 1 };
  // ★ 2026-12-08（审计 02 L16）：快速流式时多块并行 260ms 入场动画，低端机
  //   会闪烁/掉帧。节流：距上一次入场动画不足 400ms 时跳过本次动画。
  var _lastStreamBlockAnimateAt = 0;
  function animateStreamBlock(el) {
    if (!el || el.nodeType !== 1 || !BLOCK_REVEAL_TAGS[el.tagName]) return;
    if (typeof el.animate !== 'function') return;
    try {
      if (document.hidden || document.documentElement.getAttribute('data-xtj-motion') === 'off' || document.documentElement.getAttribute('data-xtj-motion') === 'weak') return;
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      var _nowAnimate = Date.now();
      if (_nowAnimate - _lastStreamBlockAnimateAt < 400) return;
      _lastStreamBlockAnimateAt = _nowAnimate;
      el.animate(
        [
          { opacity: 0, transform: 'translate3d(0, 6px, 0)' },
          { opacity: 1, transform: 'translate3d(0, 0, 0)' }
        ],
        { duration: 260, easing: 'cubic-bezier(.16, 1, .3, 1)', fill: 'none' }
      );
    } catch (_) {}
  }
  function scheduleSettledDone(targetEl) {
    if (!targetEl || !targetEl.classList) return;
    try {
      if (targetEl.__xtjSettleDoneTimer) clearTimeout(targetEl.__xtjSettleDoneTimer);
      targetEl.classList.remove('ai-settled-done');
      targetEl.__xtjSettleDoneTimer = setTimeout(function () {
        targetEl.__xtjSettleDoneTimer = 0;
        try {
          if (targetEl.classList && targetEl.classList.contains('ai-settled')) {
            targetEl.classList.add('ai-settled-done');
          }
        } catch (_) {}
      }, 720);
    } catch (_) {}
  }
  function clearSettledClasses(targetEl) {
    if (!targetEl || !targetEl.classList) return;
    try {
      if (targetEl.__xtjSettleDoneTimer) { clearTimeout(targetEl.__xtjSettleDoneTimer); targetEl.__xtjSettleDoneTimer = 0; }
      targetEl.classList.remove('ai-settled', 'ai-settled-done');
    } catch (_) {}
  }

  // Already-rendered Markdown grows by a text suffix or one new list item.
  // Extend that node directly so a long answer is not parsed again each frame.
  function tryExtendStreamHtml(target, prev, next, ink) {
    if (!prev || !next || next.length <= prev.length) return false;
    var i = 0, max = prev.length;
    while (i < max && prev.charCodeAt(i) === next.charCodeAt(i)) i++;
    var j = 0;
    while (j < max - i && prev.charCodeAt(max - 1 - j) === next.charCodeAt(next.length - 1 - j)) j++;
    // 仅当 prev 被完整拆成前缀+后缀（纯插入，未发生原地改写）且后缀全为闭合标签时才走快路径
    if (!j || i + j !== max || max < 4) return false;
    var suffix = next.slice(next.length - j);
    if (!/^(?:<\/[a-z0-9]+>)+$/i.test(suffix)) return false;
    var delta = next.slice(i, next.length - j);
    if (!delta) return false;
    var tail = streamContentTail(target);
    if (!tail) return false;
    if (delta.charAt(0) === '<') {
      if ((tail.tagName !== 'UL' && tail.tagName !== 'OL') || !/^<li>[\s\S]*<\/li>$/.test(delta)) return false;
      if (suffix.toLowerCase() !== '</' + tail.tagName.toLowerCase() + '>') return false;
      var holder = document.createElement('div');
      holder.innerHTML = delta;
      if (!holder.firstChild || holder.childNodes.length !== 1 || holder.firstChild.tagName !== 'LI') return false;
      var item = holder.firstChild;
      tail.appendChild(item);
      if (ink) { ink.inserted(item); animateStreamBlock(item); }
      return true;
    }
    if (/</.test(delta)) return false;
    var added = decodeBasicEntities(delta);
    if (!added) return false;
    var edit = streamEditTarget(tail);
    if (!edit) return false;
    var firstClose = /^<\/([a-z0-9]+)>/i.exec(suffix);
    if (!firstClose) return false;
    var expectedTag = firstClose[1].toLowerCase();
    if (next.charAt(i - 1) === '>') {
      if (expectedTag !== edit.tagName.toLowerCase()) return false;
      var openTag = /<([a-z0-9]+)(?:\s[^>]*)?>$/i.exec(next.slice(0, i));
      if (openTag && openTag[1].toLowerCase() !== edit.tagName.toLowerCase()) return false;
      var created = document.createTextNode(added);
      edit.appendChild(created);
      if (ink) ink.record(created, 0, created.length);
      return true;
    }
    var textNode = lastTextNode(edit);
    if (!textNode) return false;
    if (!textNode.parentNode || !textNode.parentNode.tagName || textNode.parentNode.tagName.toLowerCase() !== expectedTag) return false;
    var start = textNode.length;
    textNode.appendData(added);
    if (ink) ink.record(textNode, start, textNode.length);
    return true;
  }

  /* Rich Markdown uses the parser + node diff path because unfinished inline
     syntax can change meaning as the answer grows. It preserves stable nodes,
     but parsing/traversal can still scale with the open block. Plain prose is
     appended directly by the bounded fast path in createStreamRenderer.
     A pure suffix or a new list item extends the existing nodes instead. */
  function patchInnerHTML(targetEl, html, ink) {
    if (!targetEl) return;
    // ★ 第二轮修复（点-6）：同 ai-agent.js，内容没变直接跳过全量 diff。
    if (targetEl.__xtjStreamHtml === html) return;
    if (targetEl.__xtjStreamHtml && tryExtendStreamHtml(targetEl, targetEl.__xtjStreamHtml, html, ink)) {
      targetEl.__xtjStreamHtml = html;
      return;
    }
    function isInkNode(n) { return !!n && n.nodeType === 1 && n.classList.contains('ai-ink'); }
    // 逐字入场的 span 把同一段文字拆成「文本 + span + 文本」：对比前先并成一段，
    // 追加落在这一段最后一个文本节点上，span 才不会被下一帧拆掉。没有 span 时保持原样。
    function collapseInkRuns(list) {
      var hasInk = false;
      for (var k = 0; k < list.length; k++) if (isInkNode(list[k])) { hasInk = true; break; }
      if (!hasInk) return null;
      var out = [], i = 0;
      while (i < list.length) {
        var n = list[i];
        if (n.nodeType === 3 || isInkNode(n)) {
          var nodes = [n], text = n.textContent;
          while (i + 1 < list.length && (list[i + 1].nodeType === 3 || isInkNode(list[i + 1]))) {
            n = list[++i]; nodes.push(n); text += n.textContent;
          }
          out.push({ run: true, nodes: nodes, text: text });
        } else out.push({ run: false, node: n });
        i++;
      }
      return out;
    }
    function runAnchor(run) {
      for (var i = run.nodes.length - 1; i >= 0; i--) {
        var n = run.nodes[i];
        if (n.nodeType === 3) return n;
        var t = lastTextNode(n);
        if (t) return t;
      }
      return null;
    }
    function dropEntry(parent, entry) {
      if (entry.run) entry.nodes.forEach(function(n) { if (n.parentNode === parent) parent.removeChild(n); });
      else if (entry.node.parentNode === parent) entry.node.remove();
    }
    function children(parent, wanted, depth) {
      var raw = Array.from(parent.childNodes).filter(function(n) { return !(n.nodeType === 1 && n.classList.contains('ai-stream-cursor')); });
      var collapsed = collapseInkRuns(raw);
      var old = collapsed || raw;
      var pos = 0;
      Array.from(wanted.childNodes).forEach(function(want) {
        var entry = old[pos++];
        if (!entry) {
          var added = want.cloneNode(true);
          parent.insertBefore(added, parent.querySelector(':scope > .ai-stream-cursor'));
          if (ink) {
            ink.inserted(added);
            if (depth <= 1 && added.nodeType === 1) animateStreamBlock(added);
          }
          return;
        }
        if (collapsed && entry.run) {
          if (want.nodeType === 3 && entry.text === want.data) return;
          var anchor = want.nodeType === 3 ? runAnchor(entry) : null;
          if (anchor && want.data.indexOf(entry.text) === 0) {
            var from = anchor.length;
            anchor.appendData(want.data.slice(entry.text.length));
            if (ink) ink.record(anchor, from, anchor.length);
            return;
          }
          var first = entry.nodes[0];
          if (first.parentNode === parent) { parent.insertBefore(want.cloneNode(true), first); dropEntry(parent, entry); }
          return;
        }
        var have = collapsed ? entry.node : entry;
        if (have.nodeType === want.nodeType && (want.nodeType === 3 ? have.data === want.data : have.isEqualNode(want))) return;
        if (have.nodeType === 3 && want.nodeType === 3) {
          var before = have.data;
          if (want.data.indexOf(before) === 0) { have.appendData(want.data.slice(before.length)); if (ink) ink.record(have, before.length, have.length); }
          else have.data = want.data;
          return;
        }
        var same = have.nodeType === 1 && want.nodeType === 1 && have.tagName === want.tagName && depth < 32 && have.attributes.length === want.attributes.length;
        if (same) same = Array.from(want.attributes).every(function(a) { return have.getAttribute(a.name) === a.value; });
        if (same) children(have, want, depth + 1);
        else parent.replaceChild(want.cloneNode(true), have);
      });
      for (; pos < old.length; pos++) { if (collapsed) dropEntry(parent, old[pos]); else if (old[pos].parentNode === parent) old[pos].remove(); }
    }
    try {
      var holder = document.createElement('div'); holder.innerHTML = html;
      children(targetEl, holder, 0);
    } catch (_) {
      // C-7：回退不再直接写原始 innerHTML。优先再过一次 sanitize 后写；
      // ★ 2026-12-08（审计 02 L16）：sanitize 也失败时保留已有内容并打一条
      //   可见标记（此前是 textContent 自赋值的空操作，异常后残留旧的未完成
      //   内容且无任何提示）。绝不把未消毒的 html 写进去。
      var _md = getMarkdown();
      if (_md && typeof _md.sanitize === 'function') {
        try { targetEl.innerHTML = _md.sanitize(html); }
        catch (eSan) {
          try { console.warn('[stream-renderer] patchInnerHTML 回退失败，保留旧内容'); } catch (_) {}
          try { targetEl.setAttribute('data-stream-render-error', '1'); } catch (_) {}
        }
      } else {
        try { console.warn('[stream-renderer] patchInnerHTML 异常且无 sanitizer，保留旧内容'); } catch (_) {}
        try { targetEl.setAttribute('data-stream-render-error', '1'); } catch (_) {}
      }
    }
    targetEl.__xtjStreamHtml = html;
  }

  // Closed blocks stay in the caller's block cache. This only bounds the open
  // tail: a long list re-renders the current line, and a long paragraph
  // re-renders its plain suffix, once the result has matched a full render.
  function createTailAccelerator(render) {
    var listKey = '', listHtml = '', listVerified = '', frozenHead = '', frozenHtml = '';
    function reset() { listKey = ''; listHtml = ''; listVerified = ''; frozenHead = ''; frozenHtml = ''; }
    function joinHtml(base, extra) {
      if (!extra) return base || '';
      if (!base) return extra;
      var openBase = /^<(\w+)>/.exec(base), openExtra = /^<(\w+)>/.exec(extra);
      if (!openBase || !openExtra || openBase[1] !== openExtra[1]) return null;
      var tag = openBase[1], close = '</' + tag + '>';
      if (base.slice(-close.length) !== close || extra.slice(-close.length) !== close) return null;
      if (tag === 'ul' || tag === 'ol') return base.slice(0, -close.length) + extra.slice(tag.length + 2);
      if (tag === 'p') return base.slice(0, -4) + extra.slice(3, -4) + '</p>';
      return null;
    }
    function plainSuffix(text) { return !!text && text.indexOf('\n') < 0 && !/[*_`#\[\]|<>]/.test(text); }
    function renderTail(tail) {
      if (!tail) return '';
      if (tail.length < 240 || /```|\||<|>/.test(tail) || /\n[ \t]*\n/.test(tail)) return render(tail);
      if (/^(?:[-*+] |\d+\. )/m.test(tail) && tail.indexOf('\n') > 0) {
        var end = tail.lastIndexOf('\n'), complete = tail.slice(0, end), partial = tail.slice(end + 1);
        var lines = complete.split('\n'), ok = true;
        for (var li = 0; li < lines.length; li++) if (lines[li] && !/^(?:[-*+] |\d+\. )/.test(lines[li])) ok = false;
        if (!ok) return render(tail);
        if (!listKey || complete.indexOf(listKey) !== 0) { listKey = ''; listHtml = ''; listVerified = ''; }
        if (complete !== listKey) {
          var built = '';
          if (listKey && listHtml && complete.indexOf(listKey + '\n') === 0) {
            built = listHtml;
            var extraLines = complete.slice(listKey.length + 1).split('\n');
            for (var ei = 0; ei < extraLines.length; ei++) {
              built = joinHtml(built, render(extraLines[ei]));
              if (!built) break;
            }
          } else built = render(complete);
          if (!built) { listKey = ''; listHtml = ''; listVerified = ''; return render(tail); }
          listHtml = built; listKey = complete;
        }
        var listed = partial ? joinHtml(listHtml, render(partial)) : listHtml;
        if (!listed) { listKey = ''; listHtml = ''; listVerified = ''; return render(tail); }
        if (listVerified !== complete) {
          if (listed !== render(tail)) { listKey = ''; listHtml = ''; listVerified = ''; return render(tail); }
          listVerified = complete;
        }
        return listed;
      }
      if (tail.indexOf('\n') >= 0 || /^(?:[-*+] |\d+\. )/.test(tail)) return render(tail);
      var restLen = frozenHead && tail.indexOf(frozenHead) === 0 ? tail.length - frozenHead.length : tail.length;
      if (!frozenHead || tail.indexOf(frozenHead) !== 0 || !plainSuffix(tail.slice(frozenHead.length)) || restLen > 220) {
        var cut = tail.length - 120;
        if (cut < 40) return render(tail);
        if (/[\uDC00-\uDFFF]/.test(tail.charAt(cut))) cut++;
        var head = tail.slice(0, cut), rest = tail.slice(cut);
        if (!plainSuffix(rest)) return render(tail);
        var headHtml = frozenHtml && frozenHead && head.indexOf(frozenHead) === 0 ? joinHtml(frozenHtml, render(head.slice(frozenHead.length))) : render(head);
        var joined = headHtml && joinHtml(headHtml, render(rest));
        if (!joined || joined !== render(tail)) return render(tail);
        frozenHead = head; frozenHtml = headHtml;
        return joined;
      }
      return joinHtml(frozenHtml, render(tail.slice(frozenHead.length))) || render(tail);
    }
    return { reset: reset, render: renderTail };
  }

  function createStreamRenderer(targetEl, options) {
    options = options || {};
    var reducedMotion = (function () {
      try { return document.documentElement.getAttribute('data-xtj-motion') === 'off' || window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
    })();
    var ink = CORE.InkReveal.create(targetEl, { inkReveal: options.inkReveal, reducedMotion: reducedMotion });
    // 新一轮流式开始：上一轮留在气泡上的段落错峰入场不该重播。
    clearSettledClasses(targetEl);
    var prefix = '', markup = '', cacheVerified = false, cacheDisabled = false, blockCache = new Map();
    var tailAccel = createTailAccelerator(renderRich);
    var cachedMarkdown = getMarkdown() && getMarkdown().render;
    function renderStreamMarkdown(text) {
      var currentMarkdown = getMarkdown() && getMarkdown().render;
      if (currentMarkdown !== cachedMarkdown) {
        cachedMarkdown = currentMarkdown; prefix = ''; markup = ''; cacheVerified = false; cacheDisabled = false; blockCache.clear(); tailAccel.reset();
      }
      if (cacheDisabled) return renderRich(text);
      if (prefix && text.indexOf(prefix) !== 0) { prefix = ''; markup = ''; cacheVerified = false; blockCache.clear(); tailAccel.reset(); }
      var tail = text.slice(prefix.length), breaks = /\n[ \t]*\n+/g, match, committed = 0;
      while ((match = breaks.exec(tail))) {
        var block = tail.slice(committed, match.index);
        if (/```|\||<|>|^[ \t]*(?:[-*+] |\d+\. )/m.test(block)) break;
        var rest = block.replace(/`[^`\n]*`/g, '').replace(/!?\[[^\]\n]*\]\([^\)\n]*\)/g, '')
          .replace(/\*\*[^*]+\*\*/g, '').replace(/\*[^*]+\*/g, '')
          .replace(/__[^_]+__/g, '').replace(/_[^_]+_/g, '');
        if (/[`*_[\]]/.test(rest)) break;
        var html = blockCache.get(block);
        if (html === undefined) {
          html = renderRich(block);
          if (blockCache.size < 64 && block.length <= 8192) blockCache.set(block, html);
        }
        markup += (markup && html ? '\n' : '') + html;
        committed = breaks.lastIndex;
      }
      if (committed) prefix += tail.slice(0, committed);
      var tailHtml = tailAccel.render(tail.slice(committed));
      var result = markup + (markup && tailHtml ? '\n' : '') + tailHtml;
      if (!cacheVerified && prefix) {
        var full = renderRich(text);
        if (result !== full) { cacheDisabled = true; prefix = ''; markup = ''; blockCache.clear(); tailAccel.reset(); return full; }
        cacheVerified = true;
      }
      return result;
    }
    var pending = '';
    var pendingFirstReceivedAt = 0, pendingLastReceivedAt = 0;
    var measureStream = typeof options.onStreamMetrics === 'function';
    var rendered = '';
    var lastParagraphBoundary = -1;
    var plainMarkdownMode = !options.plainStream;
    var plainMarkdownParagraph = null, plainMarkdownTextNode = null;
    var plainMarkdownNodeLimit = 768;
    var rafId = 0;
    var cancelled = false;
    var finished = false;
    var drainState = null;
    function settleDrain(ok) {
      var state = drainState; drainState = null;
      if (!state) return;
      if (state.signal) state.signal.removeEventListener('abort', state.abort);
      if (state.onVis && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        try { document.removeEventListener('visibilitychange', state.onVis); } catch (_) {}
      }
      state.resolve(ok);
    }
    var paused = false;
    var streamClass = options.streamClass || 'ai-streaming-soft';
    var requestFrame = window.requestAnimationFrame ? window.requestAnimationFrame.bind(window) : function (cb) { return setTimeout(cb, 16); };
    var cancelFrame = window.cancelAnimationFrame ? window.cancelAnimationFrame.bind(window) : clearTimeout;
    // plainStream mode: reuse single text node to avoid per-frame reflow
    var plainTextNode = null;
    var plainTextBuffer = '';
    // Cursor element
    var cursor = null;

    function ensureCursor() {
      if (finished || cancelled) return;
      if (cursor && cursor.parentNode === targetEl) return;
      cursor = null;
      try {
        cursor = document.createElement('span');
        cursor.className = 'ai-stream-cursor';
        cursor.setAttribute('aria-hidden', 'true');
        if (options.plainStream && plainTextNode && plainTextNode.parentNode === targetEl) {
          if (plainTextNode.nextSibling) targetEl.insertBefore(cursor, plainTextNode.nextSibling);
          else targetEl.appendChild(cursor);
        } else {
          targetEl.appendChild(cursor);
        }
      } catch (e) {}
    }
    function removeCursor() {
      try { if (cursor && cursor.parentNode) cursor.parentNode.removeChild(cursor); } catch (e) {}
      cursor = null;
    }

    function clearFrame() {
      if (!rafId) return;
      try { cancelFrame(rafId); } catch (e) {}
      rafId = 0;
    }

    function ensurePlainTextNode() {
      if (plainTextNode && plainTextNode.parentNode === targetEl) return plainTextNode;
      plainTextNode = document.createTextNode('');
      targetEl.insertBefore(plainTextNode, cursor || null);
      return plainTextNode;
    }

    function appendPlainMarkdown(next) {
      if (!plainMarkdownMode || /[\r\n`*_{}\[\]<>!|#\\+\-]/.test(next) || /\d+\./.test(next) ||
          (/\.$/.test(plainMarkdownTextNode && plainMarkdownTextNode.data || '') && /^\s/.test(next))) {
        plainMarkdownMode = false;
        return false;
      }
      if (!plainMarkdownParagraph || plainMarkdownParagraph.parentNode !== targetEl) {
        plainMarkdownParagraph = document.createElement('p');
        targetEl.insertBefore(plainMarkdownParagraph, cursor || null);
        if (ink && !drainState) animateStreamBlock(plainMarkdownParagraph);
        plainMarkdownTextNode = null;
      }
      var rest = next;
      while (rest) {
        if (!plainMarkdownTextNode || plainMarkdownTextNode.length >= plainMarkdownNodeLimit) {
          plainMarkdownTextNode = document.createTextNode('');
          plainMarkdownParagraph.appendChild(plainMarkdownTextNode);
        }
        var count = Math.min(rest.length, plainMarkdownNodeLimit - plainMarkdownTextNode.length);
        if (count < rest.length && count > 0 && /[\uD800-\uDBFF]/.test(rest.charAt(count - 1)) && /[\uDC00-\uDFFF]/.test(rest.charAt(count))) count--;
        if (!count && plainMarkdownTextNode.length) { plainMarkdownTextNode = null; continue; }
        if (!count) count = Math.min(rest.length, 2);
        var part = rest.slice(0, count), start = plainMarkdownTextNode.length;
        plainMarkdownTextNode.appendData(part);
        if (ink) ink.record(plainMarkdownTextNode, start, plainMarkdownTextNode.length);
        rest = rest.slice(count);
      }
      return true;
    }

    function resumePlainMarkdownTail() {
      if (options.plainStream) return;
      var boundary = lastParagraphBoundary;
      if (boundary < 0) return;
      var tail = rendered.slice(boundary + 2);
      if (!tail || tail !== tail.trim() || /[\r\n`*_{}\[\]<>!|#\\+\-]/.test(tail) || /\d+\./.test(tail)) return;
      var paragraph = cursor && cursor.parentNode === targetEl ? cursor.previousElementSibling : targetEl.lastElementChild;
      if (!paragraph || paragraph.tagName !== 'P' || paragraph.textContent !== tail) return;
      // 逐字入场的 span 还留在段落里：只要其余都是文本节点，就接着往最后一个文本节点追加。
      var kids = Array.from(paragraph.childNodes), anchor = null;
      for (var i = 0; i < kids.length; i++) {
        var kid = kids[i];
        if (kid.nodeType === 3) { anchor = kid; continue; }
        if (kid.nodeType === 1 && kid.classList.contains('ai-ink')) {
          var inner = lastTextNode(kid);
          if (inner) anchor = inner;
          continue;
        }
        return;
      }
      if (!anchor) return;
      plainMarkdownParagraph = paragraph;
      plainMarkdownTextNode = anchor;
      plainMarkdownMode = true;
    }

    function takeSmoothChunk(text, opts) {
      opts = opts || {};
      var maxChunk = opts.maxChunk || 16;
      if (!text) return '';
      // Try to break at a natural boundary
      var breakChars = ['\n', '。', '！', '？', '，', '.', '!', '?', ',', ';', '；', ' '];
      if (text.length <= maxChunk) return text;
      if (/[\uD800-\uDBFF]/.test(text.charAt(maxChunk - 1)) && /[\uDC00-\uDFFF]/.test(text.charAt(maxChunk))) maxChunk++;
      var chunk = text.slice(0, maxChunk);
      for (var i = 0; i < breakChars.length; i++) {
        var idx = chunk.lastIndexOf(breakChars[i]);
        if (idx > maxChunk * 0.4) {
          return text.slice(0, idx + 1);
        }
      }
      return chunk;
    }

    function emitText() {
      if (cancelled || !targetEl) return;
      if (!pending) {
        if (streamClass) targetEl.classList.remove(streamClass);
        return;
      }
      if (streamClass) targetEl.classList.add(streamClass);
      // Coalesce arrivals into one DOM patch per display frame. The network,
      // rather than an additional typing timer, determines the display pace.
      var renderStartedAt = measureStream ? (window.performance && performance.now ? performance.now() : Date.now()) : 0;
      var next = pending;
      pending = '';
      var firstReceivedAt = pendingFirstReceivedAt, lastReceivedAt = pendingLastReceivedAt;
      pendingFirstReceivedAt = pendingLastReceivedAt = 0;
      if (!next) return;
      var priorLength = rendered.length;
      rendered += next;
      var nextBoundary = next.lastIndexOf('\n\n');
      if (nextBoundary >= 0) lastParagraphBoundary = priorLength + nextBoundary;
      else if (priorLength && next.charAt(0) === '\n' && rendered.charAt(priorLength - 1) === '\n') lastParagraphBoundary = priorLength - 1;
      // drain 收尾阶段直接以正文色落地，不再逐字入场。
      if (ink) ink.begin(!drainState);
      if (options.plainStream) {
        plainTextBuffer += next;
        var node = ensurePlainTextNode();
        var oldLength = node.length;
        try { node.appendData(next); if (ink) ink.record(node, oldLength, node.length); } catch (e) { node.textContent = plainTextBuffer; }
      } else {
        // The display scheduler already bounds patches to a frame. Wall-clock
        // precision or clock corrections must not suppress an accepted frame.
        if (!appendPlainMarkdown(next)) {
          patchInnerHTML(targetEl, renderStreamMarkdown(rendered), ink);
          resumePlainMarkdownTail();
        } else delete targetEl.__xtjStreamHtml;
      }
      var inkWrapped = ink ? ink.commit() : 0;
      // 包过 span 之后，缓存的文本节点已经落到 span 后面：丢掉引用，下一帧在末尾新建节点。
      if (inkWrapped) { plainMarkdownTextNode = null; plainTextNode = null; }
      ensureCursor();
      if (typeof options.onRender === 'function') {
        try { options.onRender(rendered); } catch (e2) {}
      }
      if (measureStream) {
        var renderedAt = window.performance && performance.now ? performance.now() : Date.now();
        try { options.onStreamMetrics({ receivedAt: firstReceivedAt, lastReceivedAt: lastReceivedAt, renderedAt: renderedAt,
          renderMs: renderedAt - renderStartedAt, packetChars: next.length, outputChars: rendered.length }); } catch (_) {}
      }
      if (!pending) {
        // Leave the streaming class in place between frames. Adding and
        // removing it on every packet dirties style just as the scroller reads layout.
        if (finished && streamClass) targetEl.classList.remove(streamClass);
        if (finished && typeof options.onDone === 'function') {
          try { options.onDone(); } catch (e) {}
        }
      }
    }

    function tick() {
      rafId = 0;
      if (cancelled || paused) return;
      emitText();
      if (pending) schedule();
      else if (drainState) api.finish(drainState.finalText);
    }

    function schedule() {
      if (cancelled || !pending || rafId || paused) return;
      if (reducedMotion) {
        emitText(true);
        return;
      }
      rafId = requestFrame(tick);
    }

    var api = {
      append: function (text, receivedAt) {
        if (cancelled || !targetEl || !text || finished) return;
        if (measureStream) {
          var stamp = Number(receivedAt) || (window.performance && performance.now ? performance.now() : Date.now());
          if (!pending) pendingFirstReceivedAt = stamp;
          pendingLastReceivedAt = stamp;
        }
        pending += String(text);
        if (!paused) schedule();
      },
      flush: function () {
        if (cancelled || !targetEl) return;
        clearFrame();
        emitText(true);
        if (drainState) api.finish(drainState.finalText);
      },
      pause: function () {
        paused = true;
        clearFrame();
      },
      resume: function () {
        if (!paused) return;
        paused = false;
        if (pending) schedule();
      },
      isPaused: function () { return paused; },
      getRendered: function () { return rendered; },
      drain: function(finalText, signal) {
        if (cancelled || !targetEl || signal&&signal.aborted) return Promise.resolve(false);
        if (drainState) return drainState.promise;
        if (finished) return Promise.resolve(true);
        var final = typeof finalText === 'string' && finalText.length ? finalText : rendered + pending;
        // A sanitized replacement must take effect immediately. Only an unseen
        // suffix can follow the existing stream without replaying old text.
        // 后台标签页 rAF 会被挂起（0Hz），此时立即结算，避免阻断落库与锁释放。
        var isHidden = typeof document !== 'undefined' && !!document.hidden;
        if (isHidden || final.indexOf(rendered) !== 0 || reducedMotion || !final || final.length-rendered.length>8192) {
          api.finish(final); return Promise.resolve(true);
        }
        pending = final.slice(rendered.length); paused = false;
        if (!pending) { api.finish(final); return Promise.resolve(true); }
        var state = { finalText: final, signal: signal, resolve: null, abort: function() { api.stop(); }, onVis: null };
        state.promise = new Promise(function(resolve) { state.resolve = resolve; });
        drainState = state;
        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
          state.onVis = function() {
            if (document.hidden && drainState === state) api.finish(state.finalText);
          };
          document.addEventListener('visibilitychange', state.onVis);
        }
        if (signal) {
          if (signal.aborted) { api.stop(); return state.promise; }
          signal.addEventListener('abort', state.abort, { once: true });
        }
        schedule(); return state.promise;
      },
      finish: function (finalText) {
        if (cancelled || finished || !targetEl) return;
        var hasFinal = (typeof finalText === 'string' && finalText.length > 0);
        // M60：未提供 finalText 时先刷新未刷出的缓冲，避免流式尾部内容被丢弃
        // （此处的 emitText 在 finished 置位前执行，不会重复触发 onDone）。
        if (!hasFinal && pending) {
          clearFrame();
          emitText(true);
        }
        clearFrame();
        finished = true;
        paused = false;
        if (hasFinal) rendered = finalText;
        pending = '';
        removeCursor();
        // 收尾：最终写入不包 span，先把流式期间包过的拆回文本节点。
        if (ink) ink.clear(); else unwrapInkSpans(targetEl);
        if (!rendered || rendered.trim().length === 0) {
          rendered = 'AI 暂无回复，请重试。';
          targetEl.classList.add('ai-empty-fallback');
        }
        // C-5 修复：plainStream 模式保持纯文本输出（与流式阶段一致），
        // 不统一走 Markdown.render，避免纯文本流在结束时突变为 HTML 渲染
        // 导致 XSS 面扩大与样式跳变
        if (options.plainStream) {
          // ★ 2026-12-08（审计 02 L16）：就地复用已有文本节点，不先清空再
          //   整体重写——此前先 textContent='' 再写回会引起滚动跳动/光标闪烁。
          //   拆 span 后可能留多个文本节点：只在多于一个时合并，单个节点直接改值。
          var pNode = ensurePlainTextNode();
          try {
            if (targetEl.childNodes.length > 1) {
              var _merged = '';
              Array.prototype.forEach.call(targetEl.childNodes, function(n) { if (n.nodeType === 3) _merged += n.data; });
              pNode.data = _merged || rendered;
              Array.prototype.slice.call(targetEl.childNodes).forEach(function(n) { if (n !== pNode && n.nodeType === 3) n.remove(); });
              if (pNode.data !== rendered) pNode.data = rendered;
            } else {
              pNode.data = rendered;
            }
          } catch (e3) { try { pNode.textContent = rendered; } catch (_) {} }
        } else {
          patchInnerHTML(targetEl, renderRich(rendered));
        }
        targetEl.classList.remove(streamClass);
        // 流式结束：段落柔和收束并自动锁定 .ai-settled-done，避免滑动重挂时重播闪烁。
        try { targetEl.classList.add('ai-settled'); scheduleSettledDone(targetEl); } catch (_) {}
        if (typeof options.onRender === 'function') {
          try { options.onRender(rendered); } catch (e) {}
        }
        if (typeof options.onDone === 'function') {
          try { options.onDone(); } catch (e) {}
        }
        settleDrain(true);
      },
      stop: function () {
        if (cancelled) return;
        clearFrame();
        if (pending) emitText(true);
        // 停止也把 span 拆回文本节点：留下的部分回复按正文色显示。
        if (ink) ink.clear(); else unwrapInkSpans(targetEl);
        // ★ 停止时补移除光标并复位状态，避免流式结束光标残留
        finished = true;
        removeCursor();
        if (streamClass && targetEl) targetEl.classList.remove(streamClass);
        settleDrain(false);
      },
      cancel: function () {
        if (cancelled) return;
        cancelled = true;
        if (ink) ink.clear(); else unwrapInkSpans(targetEl);
        settleDrain(false);
        clearFrame();
        removeCursor();
        pending = '';
        if (!finished) {
          try { if (targetEl) { delete targetEl.__xtjStreamHtml; targetEl.innerHTML = ''; } } catch (e) {}
        }
        if (streamClass && targetEl) targetEl.classList.remove(streamClass);
        // ★ 保留 targetEl 引用（cancelled 标志已使 append/flush/finish 短路）
      },
      // ★ 新增：供调用方感知取消/重建实例
      isCancelled: function () { return cancelled; },
      reset: function () {
        if (ink) ink.clear();
        settleDrain(false);
        clearFrame();
        cancelled = false;
        finished = false;
        paused = false;
        pending = '';
        rendered = '';
        prefix = '';
        markup = '';
        cacheVerified = false;
        cacheDisabled = false;
        blockCache.clear();
        tailAccel.reset();
        pendingFirstReceivedAt = pendingLastReceivedAt = 0;
        lastParagraphBoundary = -1;
        plainMarkdownMode = !options.plainStream;
        plainMarkdownParagraph = plainMarkdownTextNode = null;
        plainTextBuffer = '';
        removeCursor();
        if (targetEl) { delete targetEl.__xtjStreamHtml; targetEl.classList.remove('ai-empty-fallback'); clearSettledClasses(targetEl); targetEl.replaceChildren(); }
        plainTextNode = null;
        if (streamClass && targetEl) targetEl.classList.remove(streamClass);
      }
    };
    return api;
  }

  // ── Public API ─────────────────────────────────────────────────────────
  CORE.StreamRenderer = {
    create: createStreamRenderer
  };

})();
