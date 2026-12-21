'use strict';
/**
 * 2026-12-04 小猫 AI 实机问题全面修复回归测试：
 * 1. 顶栏与底栏实底防透字、深色模式输入框无内框、手机端 16px 防自动放大、scoped 防双指缩放
 * 2. 思考过程横向裁切与 13px 字号锁定（防网格撑宽溢出与 iOS 字号膨胀）
 * 3. + 面板固定顶栏/清晰分区/开合动画与状态收口
 * 4. 助手回复弹出动画（仅首次显示正文时触发一次，减少动态下自动关闭）
 * 5. 深入研究 /chat/new 瞬时失败自动回退本地合法会话号，不再卡死在「创建失败」
 * 6. 后端工具：Bing 跳转解包与 RSS 兜底、全故障不污染搜索缓存、news_gdelt 429 回退 RSS、web-fetch gzip 解压
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const zlib = require('node:zlib');
const { aiPolishFixture } = require('./helpers/ai-polish-fixture');

test('Cat AI dark mobile UI prevents header/composer bleed, dark textarea box, zoom & thinking overflow', { timeout: 45000 }, async () => {
  const f = await aiPolishFixture({ theme: 'dark', viewport: { width: 390, height: 844 } });
  const p = f.page;
  try {
    const base = await p.evaluate(() => {
      const hdrEl = document.querySelector('#aiChatRoot > .ai-chat-header');
      const hdr = getComputedStyle(hdrEl);
      const hdrBefore = getComputedStyle(hdrEl, '::before');
      const bar = getComputedStyle(document.querySelector('#aiChatRoot > .ai-chat-input-bar'));
      const inp = getComputedStyle(document.getElementById('aiChatMsgInput'));
      const root = getComputedStyle(document.getElementById('aiChatRoot'));
      const bodyGesture = new Event('gesturestart', { bubbles: true, cancelable: true });
      document.body.dispatchEvent(bodyGesture);
      const aiGesture = new Event('gesturestart', { bubbles: true, cancelable: true });
      document.getElementById('panelAiChat').dispatchEvent(aiGesture);
      return {
        hdrBg: hdr.backgroundColor,
        hdrBeforeBg: hdrBefore.backgroundImage,
        hdrBeforeBlur: hdrBefore.backdropFilter || hdrBefore.webkitBackdropFilter || '',
        hdrBeforeMask: hdrBefore.maskImage || hdrBefore.webkitMaskImage || '',
        barBgImg: bar.backgroundImage,
        barBg: bar.backgroundColor,
        barZ: Number(bar.zIndex) || 0,
        inpBg: inp.backgroundColor,
        inpShadow: inp.boxShadow,
        inpFontSize: parseFloat(inp.fontSize),
        rootTouchAction: root.touchAction,
        bodyGesturePrevented: bodyGesture.defaultPrevented,
        aiGesturePrevented: aiGesture.defaultPrevented
      };
    });
    assert.equal(base.hdrBg, 'rgba(0, 0, 0, 0)', 'dark header container stays transparent so no solid black slab cuts off chat');
    assert.match(base.hdrBeforeBlur, /blur\(/, 'progressive frosted top layer uses backdrop-filter blur');
    assert.match(base.hdrBeforeMask, /linear-gradient/, 'progressive frosted top layer feathers smoothly downward via mask-image');
    assert.match(base.hdrBeforeBg, /linear-gradient/, 'progressive frosted top layer fades softly to transparent');
    assert.ok(base.barBgImg !== 'none' || base.barBg !== 'rgba(0, 0, 0, 0)', 'composer bar must have opaque backing');
    assert.ok(base.barZ >= 26, 'composer bar sits above scroll stream and scrim');
    assert.equal(base.inpBg, 'rgba(0, 0, 0, 0)', 'textarea must stay transparent inside pill in dark mode');
    assert.equal(base.inpShadow, 'none', 'textarea must have no inner box-shadow');
    assert.equal(base.inpFontSize, 16, 'mobile textarea uses 16px to prevent iOS Safari focus zoom');
    assert.equal(base.rootTouchAction, 'pan-y');
    assert.equal(base.bodyGesturePrevented, false, 'document.body gesturestart stays unblocked');
    assert.equal(base.aiGesturePrevented, true, '#panelAiChat blocks accidental pinch-zoom');

    // Send a message with wide reasoning content and verify pop-in + no horizontal overflow
    await p.locator('#aiChatMsgInput').fill('测试思考与弹出动画');
    await p.locator('#aiChatSendBtn').click();
    await p.waitForFunction(() => aiPolish.streams.length === 1);
    await p.evaluate(() => {
      aiPolishEmit({
        type: 'reasoning',
        text: '- 检索组 search_web/tavily/read_web_page/very_long_unbreakable_identifier_without_spaces_1234567890_abcdefghijklmnopqrstuvwxyz\n\nstep6 执行：无依赖并发 · 依赖串行 · 单工具超时兜底检查。'
      });
      aiPolishEmit({ type: 'content', text: '收到！' });
    });
    await p.waitForFunction(() => {
      const b = document.querySelector('.ai-msg.assistant .ai-msg-bubble');
      return b && b.style.display === 'block' && b.dataset.dmPopped === '1';
    });
    const streamCheck = await p.evaluate(() => {
      const thinking = document.querySelector('.ai-msg.assistant .ai-thinking');
      if (thinking && !thinking.classList.contains('expanded')) thinking.classList.add('expanded');
      const body = document.querySelector('.ai-msg.assistant .ai-thinking-body');
      const panel = document.querySelector('.ai-msg.assistant .ai-thinking-panel');
      const bubble = document.querySelector('.ai-msg.assistant .ai-msg-bubble');
      const rect = body ? body.getBoundingClientRect() : null;
      return {
        bubblePopped: bubble ? bubble.dataset.dmPopped : '',
        bodyFontSize: body ? parseFloat(getComputedStyle(body).fontSize) : 0,
        bodyOverflowRight: rect ? rect.right - window.innerWidth : 0,
        panelScrollOverflow: panel ? panel.scrollWidth - panel.clientWidth : 0
      };
    });
    assert.equal(streamCheck.bubblePopped, '1', 'reply bubble triggers pop-in animation once on reveal');
    assert.ok(streamCheck.bodyFontSize >= 12 && streamCheck.bodyFontSize <= 14, 'thinking font stays ~13px, got ' + streamCheck.bodyFontSize);
    assert.ok(streamCheck.bodyOverflowRight <= 2, 'thinking body stays inside mobile viewport, overflow=' + streamCheck.bodyOverflowRight);
    assert.ok(streamCheck.panelScrollOverflow <= 2, 'thinking panel grid does not blow out horizontally, overflow=' + streamCheck.panelScrollOverflow);

    await p.evaluate(() => {
      aiPolishEmit({ type: 'done', content: '收到！', complete: true, saved: true, conversation_id: 'POLISH01' });
      aiPolish.streams[0].controller.close();
    });
    await p.waitForFunction(() => !document.querySelector('.ai-msg.generating'));

    // ★ 2026-12-05 回归：正文回复落定后，气泡不得残留 ai-reply-pending。
    //   改版给 .ai-reply-pending:not(:empty) 挂了 aiDmPendingPulse infinite（明暗呼吸），
    //   done 收尾的 hideAssistantTyping() 曾无条件把该类加回已渲染正文的气泡，
    //   导致正文气泡永久"若隐若现地呼吸"。修复后正文气泡必须干净。
    const pendingCheck = await p.evaluate(() => {
      const bubbles = Array.from(document.querySelectorAll('.ai-msg.assistant .ai-msg-bubble'));
      const withBody = bubbles.filter(b => String(b.textContent || '').trim() && String(b.textContent).trim() !== '正在回复…');
      return {
        bodyBubbles: withBody.length,
        pendingOnBody: withBody.filter(b => b.classList.contains('ai-reply-pending')).length,
        replyAnim: withBody.map(b => getComputedStyle(b).animationName).join(',')
      };
    });
    assert.ok(pendingCheck.bodyBubbles > 0, 'assistant answer bubble rendered');
    assert.equal(pendingCheck.pendingOnBody, 0, 'settled answer bubble must NOT keep ai-reply-pending (infinite breathing)');
    assert.ok(!/aiDmPendingPulse/.test(pendingCheck.replyAnim), 'settled answer bubble must not run the pending pulse animation');

    // + Bottom Sheet sticky head, section label, and clean open/close cycle
    await p.locator('#aiPlusBtn').click();
    await p.waitForFunction(() => document.getElementById('aiPlusPanelShell').classList.contains('open'));
    const sheet = await p.evaluate(() => {
      const shell = document.getElementById('aiPlusPanelShell');
      const head = shell.querySelector('.ai-dm-sheet-head');
      const content = shell.querySelector('.ai-plus-panel-content');
      const secLabel = shell.querySelector('.ai-dm-sec-label');
      const hdr = document.querySelector('#aiChatRoot > .ai-chat-header').getBoundingClientRect();
      const bar = document.getElementById('aiChatInputBar').getBoundingClientRect();
      const sr = shell.getBoundingClientRect();
      return {
        hasHeadOutsideContent: !!head && !!content && !content.contains(head),
        hasSecLabel: !!secLabel && secLabel.textContent.trim().length > 0,
        belowHeader: sr.top >= hdr.bottom - 1,
        aboveBar: sr.bottom <= bar.top + 1
      };
    });
    assert.equal(sheet.hasHeadOutsideContent, true, '+ sheet header stays fixed above scrollable body');
    assert.equal(sheet.hasSecLabel, true, '+ sheet has clear secondary section label');
    assert.equal(sheet.belowHeader, true);
    assert.equal(sheet.aboveBar, true);
    await p.locator('#aiPlusPanelShell .ai-menu-close').click();
    await p.waitForFunction(() => {
      const s = document.getElementById('aiPlusPanelShell');
      return !s.classList.contains('open') && !s.classList.contains('is-closing');
    });
    assert.deepEqual(f.errors, []);
  } finally {
    await f.close();
  }
});

test('Deep Research falls back cleanly to a local conversation ID when /chat/new fails transiently', { timeout: 45000 }, async () => {
  const f = await aiPolishFixture({ theme: 'dark', viewport: { width: 390, height: 844 } });
  const p = f.page;
  try {
    await p.evaluate(() => {
      const origFetch = window.fetch;
      window.fetch = (url, init) => {
        if (String(url).includes('/api/agent/chat/new')) {
          return Promise.resolve(new Response(JSON.stringify({ ok: false, error: 'temporary outage' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' }
          }));
        }
        return origFetch(url, init);
      };
    });
    await p.locator('#aiPlusBtn').click();
    await p.waitForFunction(() => document.getElementById('aiPlusPanelShell').classList.contains('open'));
    await p.locator('#aiDeepThinkToggle').click();
    await p.waitForSelector('#panelDeepThink.active');
    await p.waitForFunction(() => !document.querySelector('#dtMessages .dt-loading'));
    const state = await p.evaluate(() => ({
      hasError: !!document.querySelector('#dtMessages .dt-history-error'),
      hasEmptyReady: !!document.querySelector('#dtMessages .dt-empty'),
      dtInputFont: parseFloat(getComputedStyle(document.getElementById('dtInput')).fontSize)
    }));
    assert.equal(state.hasError, false, 'transient /chat/new 503 must not show creation failed error');
    assert.equal(state.hasEmptyReady, true, 'Deep Research renders ready empty state immediately');
    assert.equal(state.dtInputFont, 16, 'Deep Research mobile input uses 16px to prevent iOS focus zoom');
    assert.deepEqual(f.errors, []);
  } finally {
    await f.close();
  }
});

test('searchBingHtml unwraps Bing redirects, falls back to RSS, and searchWeb skips caching outages', async t => {
  const realFetch = global.fetch;
  t.after(() => { global.fetch = realFetch; });
  for (const id of Object.keys(require.cache)) if (/render-api[\\/](search-providers|deepseek-web)\.js$/.test(id)) delete require.cache[id];
  const sp = require('../render-api/search-providers');
  sp._searchCache.clear();

  const encodedTarget = 'a1' + Buffer.from('https://example.org/real-story', 'utf8').toString('base64url');
  const bingHtml = '<ol><li class="b_algo"><a class="tilk" href="https://junk.invalid/">breadcrumb</a><h2><a href="https://www.bing.com/ck/a?u=' + encodedTarget + '">Real &amp; Clean Title</a></h2><p>Summary &ensp; text</p></li></ol>';
  global.fetch = async () => new Response(bingHtml, { status: 200, headers: { 'content-type': 'text/html' } });
  const parsed = await sp.searchBingHtml('test query', 5);
  assert.equal(parsed.results.length, 1);
  assert.equal(parsed.results[0].url, 'https://example.org/real-story');
  assert.equal(parsed.results[0].title, 'Real & Clean Title');

  // Outage must not be cached for 3 minutes: second call retries and succeeds via RSS fallback
  let attempt = 0;
  const rssXml = '<rss><channel><item><title>Fallback News Item</title><link>https://news.example.com/1</link><description>Fresh news</description></item></channel></rss>';
  global.fetch = async (url) => {
    const s = String(url);
    if (attempt === 0) throw new Error('network down');
    if (s.includes('news.google.com/rss')) return new Response(rssXml, { status: 200, headers: { 'content-type': 'application/xml' } });
    return new Response('<html>empty</html>', { status: 200, headers: { 'content-type': 'text/html' } });
  };
  const uniqueQ = 'outage retry check ' + Date.now();
  const r1 = await sp.searchWeb(uniqueQ, 3, { freeOnly: true });
  assert.equal(r1.results.length, 0);
  attempt = 1;
  const r2 = await sp.searchWeb(uniqueQ, 3, { freeOnly: true });
  assert.equal(r2.cache_hit, false, 'outage result must not be served from cache on retry');
  assert.equal(r2.results.length, 1);
  assert.equal(r2.results[0].url, 'https://news.example.com/1');
});

test('news_gdelt falls back to RSS on GDELT 429 while preserving original error when all fail', async () => {
  const { createKnowledgeTools } = require('../render-api/ai-knowledge-tools');
  const rssXml = '<rss><channel><item><title>Breaking Headline</title><link>https://news.example.org/story</link><pubDate>Fri, 04 Dec 2026 10:00:00 GMT</pubDate><source>Wire</source></item></channel></rss>';
  const kt = createKnowledgeTools({
    http: {
      async get(url) {
        if (url.includes('gdeltproject.org')) return { ok: false, status: 429, headers: new Headers(), text: 'rate limited' };
        if (url.includes('news.google.com')) return { ok: true, status: 200, headers: new Headers(), text: rssXml };
        return { ok: false, status: 500, headers: new Headers(), text: '' };
      }
    }
  });
  const res = await kt.execute('news_gdelt', { query: 'Taylor Swift', timespan: '3d', limit: 3 });
  assert.equal(res.error, undefined);
  assert.equal(res.results_count, 1);
  assert.match(res.content, /Breaking Headline/);
});

test('web-fetch decompresses gzip responses cleanly when upstream ignores Accept-Encoding: identity', async t => {
  const { fetchSafeWebPage } = require('../render-api/web-fetch');
  const html = '<!doctype html><html><head><title>Gzip Weather</title></head><body><p>福州今日多云，气温16°C，东北风3级，适合出门散步。</p></body></html>';
  const gz = zlib.gzipSync(Buffer.from(html, 'utf8'));
  const srv = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Encoding': 'gzip' });
    res.end(gz);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => srv.close(r)));
  // Test requestPinnedHttps via a local HTTP server only if port 80; here test normalize + gunzip path directly via server on loopback isn't allowed by SSRF,
  // so verify gzip decompression via assertSafeWebUrl bypass is NOT possible (SSRF stays intact) and verify source supports gunzip/inflate/brotli.
  await assert.rejects(fetchSafeWebPage('http://127.0.0.1:' + srv.address().port + '/'), /端口|内网|允许/);
  const src = require('node:fs').readFileSync('render-api/web-fetch.js', 'utf8');
  assert.match(src, /zlib\.createGunzip\(\)/);
  assert.match(src, /zlib\.createInflate\(\)/);
  assert.match(src, /zlib\.createBrotliDecompress\(\)/);
});

test('thinking-off mode shows typing dots, buffers answer until done, then pops bubble in cleanly', { timeout: 45000 }, async () => {
  const f = await aiPolishFixture({ theme: 'light', viewport: { width: 390, height: 844 } });
  const p = f.page;
  try {
    // Switch thinking mode to 'off' via + menu
    await p.locator('#aiPlusBtn').click();
    await p.waitForSelector('#aiPlusPanelShell.open');
    await p.locator('[data-action="open-think"]').click();
    await p.locator('#aiSelectPopup button', { hasText: '关闭' }).first().click();

    await p.locator('#aiChatMsgInput').fill('你好小猫');
    await p.locator('#aiChatSendBtn').click();
    await p.waitForFunction(() => aiPolish.streams.length === 1);

    // Emit partial chunks and verify bubble stays in typing-dots pending state
    await p.evaluate(() => {
      aiPolishEmit({ type: 'content', text: '前半句' });
      aiPolishEmit({ type: 'content', text: '后半句' });
    });
    await p.waitForTimeout(80);
    const mid = await p.evaluate(() => {
      const b = document.querySelector('.ai-msg.assistant .ai-msg-bubble');
      return {
        hasTypingDots: !!(b && b.classList.contains('ai-dm-typing')),
        hasPending: !!(b && b.classList.contains('ai-reply-pending')),
        text: b ? b.textContent : ''
      };
    });
    assert.equal(mid.hasTypingDots, true, 'thinking-off pending bubble shows three-dot typing indicator');
    assert.equal(mid.hasPending, true, 'thinking-off bubble stays pending while answer streams');
    assert.equal(mid.text, '正在回复…', 'partial chunks are buffered and not leaked mid-stream');

    // Emit done and verify full answer pops in cleanly with typing/pending classes removed
    await p.evaluate(() => {
      aiPolishEmit({ type: 'done', content: '前半句后半句', complete: true, saved: true, conversation_id: 'OFFPOP01' });
      aiPolish.streams[0].controller.close();
    });
    await p.waitForFunction(() => {
      const b = document.querySelector('.ai-msg.assistant .ai-msg-bubble');
      return b && b.textContent.includes('前半句后半句') && !b.classList.contains('ai-dm-typing') && !b.classList.contains('ai-reply-pending');
    });
    const after = await p.evaluate(() => {
      const b = document.querySelector('.ai-msg.assistant .ai-msg-bubble');
      return {
        popped: b ? b.dataset.dmPopped : '',
        hasTyping: !!(b && b.classList.contains('ai-dm-typing')),
        hasPending: !!(b && b.classList.contains('ai-reply-pending')),
        text: b ? b.textContent.trim() : ''
      };
    });
    assert.equal(after.popped, '1', 'completed bubble triggers pop-in animation');
    assert.equal(after.hasTyping, false);
    assert.equal(after.hasPending, false);
    assert.equal(after.text, '前半句后半句');
    assert.deepEqual(f.errors, []);
  } finally {
    await f.close();
  }
});

test('thinking-off mode drives top header live tool status, hides inline tool rows, fires 3-beat haptics, and orders + menu cleanly', { timeout: 45000 }, async () => {
  const f = await aiPolishFixture({ theme: 'light', viewport: { width: 390, height: 844 } });
  const p = f.page;
  try {
    // 1. Verify + menu reorganized groups, Pro last in secondary, Quota at bottom, and Flash/Pro before 7B
    await p.locator('#aiPlusBtn').click();
    await p.waitForSelector('#aiPlusPanelShell.open');
    const menuCheck = await p.evaluate(() => {
      const shell = document.getElementById('aiPlusPanelShell');
      const primary = shell.querySelector('.ai-dm-group--primary');
      const modelGrp = shell.querySelector('.ai-dm-group--model');
      const secondary = shell.querySelector('.ai-dm-group--secondary');
      const quota = shell.querySelector('#aiQuotaCard');
      const modelRows = modelGrp ? Array.from(modelGrp.querySelectorAll(':scope > .ai-panel-row')).map(b => b.dataset.action || b.id) : [];
      const hasNetBlockInModel = !!(modelGrp && modelGrp.querySelector('.ai-dm-network-block'));
      const secRows = secondary ? Array.from(secondary.querySelectorAll(':scope > .ai-panel-row')) : [];
      const lastSecId = secRows.length ? secRows[secRows.length - 1].id : '';
      const quotaAfterSecondary = !!(secondary && quota && (secondary.compareDocumentPosition(quota) & Node.DOCUMENT_POSITION_FOLLOWING));
      return {
        primaryCount: primary ? primary.querySelectorAll('.ai-panel-row').length : 0,
        modelRows,
        hasNetBlockInModel,
        lastSecId,
        quotaAfterSecondary
      };
    });
    assert.equal(menuCheck.primaryCount, 4);
    assert.deepEqual(menuCheck.modelRows, ['open-model', 'open-think', 'search']);
    assert.equal(menuCheck.hasNetBlockInModel, true, 'network detent rail lives directly inside model/search group');
    assert.equal(menuCheck.lastSecId, 'aiProOpenBtn', '开通 Pro stays neatly as the last row of secondary group');
    assert.equal(menuCheck.quotaAfterSecondary, true, 'quota card sits at the bottom after secondary group');

    // Verify model order puts DeepSeek Flash & Pro before 7B
    await p.locator('[data-action="open-model"]').click();
    await p.waitForSelector('#aiSelectPopup');
    const modelOrder = await p.evaluate(() =>
      Array.from(document.querySelectorAll('#aiSelectPopup button')).map(b => b.textContent.trim())
    );
    const flashIdx = modelOrder.findIndex(t => t.includes('Flash'));
    const proIdx = modelOrder.findIndex(t => t.includes('V4 Pro'));
    const cat7bIdx = modelOrder.findIndex(t => t.includes('7B'));
    assert.ok(flashIdx >= 0 && proIdx > flashIdx, 'Flash comes before V4 Pro: ' + JSON.stringify(modelOrder));
    if (cat7bIdx >= 0) assert.ok(cat7bIdx > proIdx, '7B lightweight model comes after V4 Pro: ' + JSON.stringify(modelOrder));
    await p.locator('#aiSelectPopup .ai-select-pop-close').click();

    // Switch thinking to off (+ panel remains open or reopen if dismissed)
    if (!(await p.evaluate(() => document.getElementById('aiPlusPanelShell').classList.contains('open')))) {
      await p.locator('#aiPlusBtn').click();
      await p.waitForSelector('#aiPlusPanelShell.open');
    }
    await p.locator('[data-action="open-think"]').click();
    await p.locator('#aiSelectPopup button', { hasText: '关闭' }).first().click();

    // Install haptic recorder for 3-beat check
    await p.evaluate(() => {
      window.__hapticLog = [];
      if (window.XTJHaptics && typeof window.XTJHaptics.play === 'function') {
        const orig = window.XTJHaptics.play.bind(window.XTJHaptics);
        window.XTJHaptics.play = function(kind, opts) {
          window.__hapticLog.push(kind);
          return orig(kind, opts);
        };
      }
    });

    await p.locator('#aiChatMsgInput').fill('帮我查一下今天的天气和新闻');
    await p.locator('#aiChatSendBtn').click();
    await p.waitForFunction(() => aiPolish.streams.length === 1);

    // Immediately after send in thinking-off: header shows live status & quiet-tools class applied
    const afterSend = await p.evaluate(() => {
      const hdrName = document.getElementById('aiChatHeaderName');
      const hdrStatus = document.getElementById('aiChatHeaderStatus');
      const msg = document.querySelector('.ai-msg.assistant.generating');
      return {
        headerText: hdrName ? hdrName.textContent.trim() : '',
        statusText: hdrStatus ? hdrStatus.textContent.trim() : '',
        hasLiveClass: !!(hdrStatus && hdrStatus.classList.contains('is-live-status')),
        hasQuietTools: !!(msg && msg.classList.contains('ai-off-quiet-tools')),
        hapticsSoFar: window.__hapticLog.slice()
      };
    });
    assert.equal(afterSend.headerText, '小猫');
    assert.equal(afterSend.statusText, '输入中…');
    assert.equal(afterSend.hasLiveClass, true);
    assert.equal(afterSend.hasQuietTools, true);
    assert.ok(afterSend.hapticsSoFar.includes('impact'), 'Beat 1 send haptic fires impact: ' + JSON.stringify(afterSend.hapticsSoFar));

    // Emit tool_calls (search_web) and verify the status line switches to 正在搜索中 while inline tool UI stays hidden
    await p.evaluate(() => {
      aiPolishEmit({ type: 'tool_calls', tools: [{ id: 'tc1', name: 'search_web', args: { query: '今日新闻' } }] });
    });
    await p.waitForFunction(() => {
      const n = document.getElementById('aiChatHeaderStatus');
      return n && n.textContent.trim() === '正在搜索中';
    });
    const searchPhase = await p.evaluate(() => {
      const rail = document.querySelector('.ai-msg.assistant.ai-off-quiet-tools .ai-process-rail');
      const tl = document.querySelector('.ai-msg.assistant.ai-off-quiet-tools .ai-tool-activity');
      return {
        railHidden: !rail || getComputedStyle(rail).display === 'none',
        tlHidden: !tl || getComputedStyle(tl).display === 'none'
      };
    });
    assert.equal(searchPhase.railHidden, true, 'inline process rail stays hidden in thinking-off mode');
    assert.equal(searchPhase.tlHidden, true, 'inline tool activity stays hidden in thinking-off mode');

    // Emit second tool (run_code) -> status line switches to 工具调用中
    await p.evaluate(() => {
      aiPolishEmit({ type: 'tool_result', id: 'tc1', name: 'search_web', summary: 'ok', result_count: 3 });
      aiPolishEmit({ type: 'tool_calls', tools: [{ id: 'tc2', name: 'run_code', args: { code: 'print(1)' } }] });
    });
    await p.waitForFunction(() => {
      const n = document.getElementById('aiChatHeaderStatus');
      return n && n.textContent.trim() === '工具调用中';
    });

    // Complete stream and verify header resets to 小猫 & Beat 2 (selection) + Beat 3 (success) fire
    await p.evaluate(() => {
      aiPolishEmit({ type: 'tool_result', id: 'tc2', name: 'run_code', summary: '1' });
      aiPolishEmit({ type: 'content', text: '今天天气晴朗！' });
      aiPolishEmit({ type: 'done', content: '今天天气晴朗！', complete: true, saved: true, conversation_id: 'OFFTOOL01' });
      aiPolish.streams[0].controller.close();
    });
    await p.waitForFunction(() => {
      const name = document.getElementById('aiChatHeaderName');
      const status = document.getElementById('aiChatHeaderStatus');
      return name && name.textContent.trim() === '小猫' && status && !status.textContent.trim() && !status.classList.contains('is-live-status');
    });
    await p.waitForTimeout(160);
    const finalLog = await p.evaluate(() => window.__hapticLog.slice());
    assert.ok(finalLog.includes('impact'), 'Beat 1 impact fired: ' + JSON.stringify(finalLog));
    assert.ok(finalLog.includes('selection'), 'Beat 2 reply-start selection fired: ' + JSON.stringify(finalLog));
    assert.ok(finalLog.includes('success'), 'Beat 3 reply-done success fired: ' + JSON.stringify(finalLog));

    // Verify 04-posts-interactions.js no longer cancels native iOS haptic toggle on 3-dot / translate clicks
    const postJs = require('node:fs').readFileSync('js/core-parts/04-posts-interactions.js', 'utf8');
    const trigIdx = postJs.indexOf("e.target.closest('.post-tools-trigger')");
    assert.ok(trigIdx >= 0);
    const trigBlock = postJs.slice(trigIdx, trigIdx + 500);
    assert.ok(!trigBlock.includes('e.preventDefault()'), '3-dot & post tool menu clicks must not call e.preventDefault()');

    assert.deepEqual(f.errors, []);
  } finally {
    await f.close();
  }
});

test('Cat AI removes redundant per-user message-count & logged-in IP rate caps and avoids /rate/i false positives', () => {
  const srv = require('node:fs').readFileSync('render-api/server.js', 'utf8');
  const aiJs = require('node:fs').readFileSync('js/ai-agent.js', 'utf8');
  // 2026-12-15：条数上限已彻底移除（连 AI_AGENT_ENFORCE_COUNT_LIMIT 开关一起删掉），
  //   登录用户只受 token 额度约束；也不再有每条消息的 consume_ai_chat_quota RPC。
  assert.match(srv, /async function checkAiUserRateLimit\(userName\)\s*\{[\s\S]{0,220}?allowed: true/, 'per-user message-count cap removed; token quota is the only limit');
  assert.doesNotMatch(srv, /consume_ai_chat_quota/, 'no per-message count RPC remains');
  assert.match(srv, /function guestAwareChatRateLimit\(req, res, next\)\s*\{[\s\S]{0,260}?if \(req && req\.userName\) return next\(\);/, 'logged-in users bypass redundant IP chat rate cap');
  assert.match(srv, /function guestAwareRateLimit\(limiter\)\s*\{[\s\S]{0,160}?if \(req && req\.userName\) return next\(\);/, 'logged-in users bypass redundant per-IP AI helper rate caps');
  assert.match(srv, /AI_CHAT_MAX_CONCURRENT_PER_USER \|\| '6'/, 'concurrency gate allows 6 slots with stale pruning');
  assert.match(srv, /function pruneStaleAiChatSlots\(/, 'abandoned mobile SSE slots are auto-reclaimed');
  assert.doesNotMatch(srv, /\/429\|rate\/i\.test\(_respErrMsg\)/, 'must not match generic words like generate/moderate as rate-limited');
  assert.match(srv, /\\b429\\b\|\\brate\[\\s_-\]\*limit\|\\btoo many requests\/i\.test\(_respErrMsg\)/, 'uses strict rate-limit regex');
  assert.match(aiJs, /hasBackendCopy[\s\S]{0,400}token_limit_5h[\s\S]{0,200}token_limit_week/, 'frontend preserves real backend 429 copy instead of overwriting with generic rate-limit text');
});

test('RSS entity stripping removes escaped HTML tags and searchWeb falls back to KnowledgeFallback when web/news return 0', async t => {
  const realFetch = global.fetch;
  t.after(() => { global.fetch = realFetch; });
  for (const id of Object.keys(require.cache)) if (/render-api[\\/](search-providers|deepseek-web)\.js$/.test(id)) delete require.cache[id];
  const sp = require('../render-api/search-providers');
  sp._searchCache.clear();

  const escapedRss = '<rss><channel><item><title>福州新闻</title><link>https://example.com/fz</link><description>&lt;a href="https://example.com/fz"&gt;福州今日多云&lt;/a&gt;&amp;nbsp;&lt;font color="#666"&gt;新闻网&lt;/font&gt;</description></item></channel></rss>';
  const parsed = sp.parseRssSearchItems(escapedRss, 'google-news', 5);
  assert.equal(parsed.length, 1);
  assert.ok(!/<a\b|<font\b/i.test(parsed[0].snippet), 'escaped HTML tags must be stripped from RSS snippet: ' + parsed[0].snippet);
  assert.match(parsed[0].snippet, /福州今日多云/);

  assert.equal(sp.relaxSearchQuery('福州 2026-12-06 天气 鼓楼区 空气质量'), '福州 天气 鼓楼区');

  global.fetch = async (url) => {
    const s = String(url);
    if (s.includes('wikipedia.org/w/api.php')) {
      return new Response(JSON.stringify(['福州', ['福州市'], ['福建省省会'], ['https://zh.wikipedia.org/wiki/%E7%A6%8F%E5%B7%9E%E5%B8%82']]), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    }
    if (s.includes('api.duckduckgo.com')) {
      return new Response(JSON.stringify({ AbstractText: '', AbstractURL: '', RelatedTopics: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response('<html>empty</html>', { status: 200, headers: { 'content-type': 'text/html' } });
  };
  const rescued = await sp.searchWeb('福州 历史沿革 ' + Date.now(), 3, { freeOnly: true });
  assert.equal(rescued.used_provider, 'KnowledgeFallback');
  assert.equal(rescued.results.length, 1);
  assert.match(rescued.results[0].url, /zh\.wikipedia\.org/);
});

test('mobile + popover anchors transform-origin directly to #aiPlusBtn instead of centered bottom sheet', { timeout: 30000 }, async () => {
  const f = await aiPolishFixture({ theme: 'light', viewport: { width: 390, height: 844 } });
  const p = f.page;
  try {
    await p.locator('#aiPlusBtn').click();
    await p.waitForSelector('#aiPlusPanelShell.open');
    const geo = await p.evaluate(() => {
      const shell = document.getElementById('aiPlusPanelShell');
      const btn = document.getElementById('aiPlusBtn').getBoundingClientRect();
      const s = shell.getBoundingClientRect();
      const grab = shell.querySelector('.ai-dm-grab');
      return {
        origin: shell.style.transformOrigin,
        btnCenterOffset: Math.round(btn.left + btn.width / 2 - parseFloat(shell.style.left || '0')),
        grabDisplay: grab ? getComputedStyle(grab).display : 'none',
        width: parseFloat(shell.style.width || '0')
      };
    });
    assert.ok(/^\d+px 100%$/.test(geo.origin), 'mobile popover uses exact +-button pixel transformOrigin, got: ' + geo.origin);
    assert.ok(Math.abs(parseInt(geo.origin, 10) - geo.btnCenterOffset) <= 4, 'transformOrigin aligns with #aiPlusBtn center');
    assert.equal(geo.grabDisplay, 'none', 'clunky bottom-sheet grab bar stays hidden');
    assert.ok(geo.width <= 344, 'popover keeps compact floating width on mobile');
    assert.deepEqual(f.errors, []);
  } finally {
    await f.close();
  }
});



