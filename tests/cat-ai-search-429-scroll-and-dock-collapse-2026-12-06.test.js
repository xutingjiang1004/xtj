'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const { createBodyBudget, withBodyBudget } = require('../render-api/body-budget');
const deepseekWeb = require('../render-api/deepseek-web');
const searchProviders = require('../render-api/search-providers');
const webFetch = require('../render-api/web-fetch');
const { postBrowserFixture, wireAiChat } = require('./helpers/post-browser-fixture');

function makeReqRes(headers) {
  const req = new EventEmitter();
  req.headers = headers || {};
  const res = new EventEmitter();
  res.headers = {};
  res.statusCode = 200;
  res.set = function (k, v) { this.headers[k] = v; };
  res.setHeader = function (k, v) { this.headers[k] = v; };
  res.status = function (code) { this.statusCode = code; return this; };
  res.json = function (payload) { this.body = payload; return this; };
  return { req, res };
}

test('1. body-budget: withBodyBudget releases reservation immediately after JSON parse so 3+ concurrent chunked HTTP/2 SSE turns never 429', () => {
  const parser = (req, res, next) => {
    req.body = { message: 'hello' };
    next();
  };
  const mw = withBodyBudget(parser, { maxBytes: 160 * 1024 * 1024, parserLimit: 80 * 1024 * 1024 });

  const openStreams = [];
  for (let i = 0; i < 5; i++) {
    // Simulate HTTP/2 / chunked request with NO Content-Length header
    const pair = makeReqRes({});
    let passed = false;
    mw(pair.req, pair.res, () => { passed = true; });
    assert.equal(passed, true, `concurrent SSE turn #${i + 1} must not be rejected by ai_body_busy`);
    assert.equal(pair.res.statusCode, 200);
    // Keep SSE response open (no finish/close yet) while next turn arrives
    openStreams.push(pair);
  }
  assert.equal(mw.reserved(), 0, 'budget must return to 0 immediately after JSON body parse');

  // Cleanup open mock streams
  for (const pair of openStreams) pair.res.emit('finish');
});

test('2. deepseek-web: /v1/tools 404 trips 5-minute circuit breaker on default key without tripping on custom key', async (t) => {
  const origFetch = global.fetch;
  const origKey = process.env.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_API_KEY = 'sk-test-default-key';
  deepseekWeb.resetCircuit();
  t.after(() => {
    global.fetch = origFetch;
    if (origKey === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = origKey;
    deepseekWeb.resetCircuit();
  });

  let calls = 0;
  global.fetch = async () => {
    calls++;
    return new Response('Not Found', { status: 404 });
  };

  await assert.rejects(
    () => deepseekWeb.search('贵州专升本需要过四级吗', 5, {}),
    (err) => err && err.code === 'DEEPSEEK_WEB_HTTP_404'
  );
  assert.equal(calls, 1);

  await assert.rejects(
    () => deepseekWeb.search('贵州专升本需要过四级吗', 5, {}),
    (err) => err && err.code === 'DEEPSEEK_WEB_CIRCUIT_OPEN'
  );
  assert.equal(calls, 1, 'second call must short-circuit without burning another HTTP request');

  // Custom BYOK key still attempts its own call even while global circuit is open
  await assert.rejects(
    () => deepseekWeb.search('测试查询', 5, { deepseekKey: 'sk-custom-user-key' }),
    (err) => err && err.code === 'DEEPSEEK_WEB_HTTP_404'
  );
  assert.equal(calls, 2);
});

test('3. search-providers: DDG/Yahoo/Sogou parsers, Wikipedia full-text fallback, and BingHtml parallel zero-key recovery', async (t) => {
  // Parser unit checks
  const ddgHtml = `
    <div class="result">
      <a class="result__a" href="/l/?uddg=https%3A%2F%2Fzsb.gzeea.cn%2Fpolicy2026&amp;rut=abc">2026年贵州专升本报考条件官方说明</a>
      <a class="result__snippet">贵州专升本考试不要求必须通过大学英语四级，满足应届专科毕业条件即可报考。</a>
    </div>
  `;
  const ddgItems = searchProviders.parseDuckDuckGoHtmlItems(ddgHtml, 5);
  assert.equal(ddgItems.length, 1);
  assert.equal(ddgItems[0].url, 'https://zsb.gzeea.cn/policy2026');
  assert.match(ddgItems[0].title, /贵州专升本/);
  assert.match(ddgItems[0].snippet, /不要求必须通过大学英语四级/);

  const yahooHtml = `
    <div class="dd algo">
      <h3 class="title"><a href="https://r.search.yahoo.com/_ylt=1/RV=2/RE=3/RO=10/RU=https%3a%2f%2fedu.guizhou.gov.cn%2Fzsb/RK=2/RS=x">贵州省教育厅专升本政策问答</a></h3>
      <div class="compText"><p>贵州普通专升本公共课考英语或数学，未将英语四级作为报名硬性门槛。</p></div>
    </div>
  `;
  const yahooItems = searchProviders.parseYahooHtmlItems(yahooHtml, 5);
  assert.equal(yahooItems.length, 1);
  assert.equal(yahooItems[0].url, 'https://edu.guizhou.gov.cn/zsb');

  const sogouHtml = `
    <div class="vrResult">
      <h3 class="vr-title"><a href="https://www.gaokao.cn/zsb/gz.html">贵州专升本需要过英语四级吗？最新报考要求</a></h3>
      <p class="star-wiki">贵州省普通专升本报名条件不包含英语四级证书要求。</p>
    </div>
  `;
  const sogouItems = searchProviders.parseSogouMobileItems(sogouHtml, 5);
  assert.equal(sogouItems.length, 1);
  assert.equal(sogouItems[0].url, 'https://www.gaokao.cn/zsb/gz.html');

  // Parallel zero-key recovery when Bing returns blocked/empty HTML while DDG/Yahoo return real results
  const origFetch = global.fetch;
  t.after(() => { global.fetch = origFetch; });
  global.fetch = async (url) => {
    const u = String(url || '');
    if (u.includes('bing.com/search')) {
      return new Response('<html><body>captcha blocked</body></html>', { status: 200 });
    }
    if (u.includes('duckduckgo.com')) {
      return new Response(ddgHtml, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    if (u.includes('search.yahoo.com')) {
      return new Response(yahooHtml, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    if (u.includes('m.sogou.com')) {
      return new Response(sogouHtml, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    if (u.includes('wikipedia.org/w/api.php') && u.includes('list=search')) {
      return new Response(JSON.stringify({
        query: {
          search: [{ title: '普通高校专升本考试', snippet: '<span class="searchmatch">专升本</span>考试由各省教育考试院组织实施' }]
        }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (u.includes('wikipedia.org/w/api.php') && u.includes('opensearch')) {
      return new Response(JSON.stringify(['query', [], [], []]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('', { status: 404 });
  };

  searchProviders._searchCache.clear();
  const bingRecovered = await searchProviders.searchWeb('贵州专升本需要过四级吗', 5, { freeOnly: true });
  assert.equal(bingRecovered.used_provider, 'BingHtml', 'must preserve BingHtml provider slot name');
  assert.ok(bingRecovered.results.length >= 2, 'must recover multiple relevant web results via parallel fallback');
  assert.ok(bingRecovered.results.some((r) => r.url === 'https://zsb.gzeea.cn/policy2026'));

  const wikiFullText = await searchProviders.searchFreeKnowledgeFallback('贵州专升本需要过四级吗', 3, {});
  assert.ok(wikiFullText.results.length >= 1, 'Wikipedia list=search full-text fallback should return results when opensearch is empty');
  assert.match(wikiFullText.results[0].url, /zh\.wikipedia\.org\/wiki\//);
  assert.ok(!wikiFullText.results[0].snippet.includes('<span'), 'searchmatch HTML tags must be stripped');
});

test('4. web-fetch: Jina Reader uses unencoded https:// URL path and MediaWiki extracts helper exists', () => {
  const src = fs.readFileSync(path.join(ROOT, 'render-api/web-fetch.js'), 'utf8');
  assert.equal(typeof webFetch.fetchViaWikipediaApi, 'function');
  assert.ok(
    src.includes("'https://r.jina.ai/' + parsedTarget.href"),
    'fetchViaJinaReader must pass raw validated target href to r.jina.ai instead of encodeURIComponent(targetUrl)'
  );
  assert.ok(
    !src.includes("'https://r.jina.ai/' + encodeURIComponent(targetUrl)"),
    'must not encode https:// into https%3A%2F%2F for r.jina.ai'
  );
});

test('5. Cat AI scroll anti-flicker & stream reveal: <24 tracked bubbles stay mounted, .ai-settled-done locks, and CSS has no opacity:0 flash', () => {
  const readingSrc = fs.readFileSync(path.join(ROOT, 'js/ai-core/reading-tools.js'), 'utf8');
  const streamSrc = fs.readFileSync(path.join(ROOT, 'js/ai-core/stream-renderer.js'), 'utf8');
  const aiCss = fs.readFileSync(path.join(ROOT, 'css/ai-agent.css'), 'utf8');
  const aiAgentSrc = fs.readFileSync(path.join(ROOT, 'js/ai-agent.js'), 'utf8');

  assert.match(readingSrc, /MIN_TRACK_VIRTUALIZE_COUNT\s*=\s*24/);
  assert.match(readingSrc, /suppressRemountAnimations/);
  assert.ok(!readingSrc.includes("contentVisibility = 'auto'"), 'must not set Safari-flickering contentVisibility: auto on report blocks');

  assert.match(streamSrc, /function animateStreamBlock\(/);
  assert.match(streamSrc, /scheduleSettledDone/);
  assert.match(aiAgentSrc, /function animateStreamBlock\(/);
  assert.match(aiAgentSrc, /scheduleSettledDone/);
  assert.match(aiAgentSrc, /clearEnteringSoon/);
  assert.match(aiAgentSrc, /var _retry429 = 0/);

  assert.match(aiCss, /\.ai-settled\.ai-settled-done > :not\(\.ai-ink\)\s*\{\s*animation:\s*none;/);
  assert.match(aiCss, /@keyframes aiSettledIn\s*\{\s*from\s*\{\s*opacity:\s*\.82;/);
});

test('6. Mobile Bottom Dock Scroll-Collapse (390x844): folds to right showing active tab, single tap expands without scrolling to top, scroll-up expands, Cat AI & desktop untouched', { timeout: 60000 }, async () => {
  const f = await postBrowserFixture({ viewport: { width: 390, height: 844 }, counts: [14], publicPosts: true });
  const p = f.page;
  try {
    // Ensure #panelPosts has plenty of vertical scroll room
    await p.evaluate(() => {
      const panel = document.getElementById('panelPosts');
      const spacer = document.createElement('div');
      spacer.id = 'testScrollSpacer';
      spacer.style.height = '2400px';
      panel.appendChild(spacer);
    });

    // Initial expanded state
    const initial = await p.evaluate(() => {
      const bar = document.getElementById('dockBar');
      const barStyle = getComputedStyle(bar);
      const posts = bar.querySelector('.dock-tab[data-tab="posts"]');
      const profile = bar.querySelector('.dock-tab[data-tab="profile"]');
      return {
        collapsed: bar.classList.contains('is-scroll-collapsed'),
        barBg: barStyle.backgroundColor,
        barPointerEvents: barStyle.pointerEvents,
        postsRect: posts.getBoundingClientRect().toJSON(),
        profileRect: profile.getBoundingClientRect().toJSON()
      };
    });
    assert.equal(initial.collapsed, false);
    assert.equal(initial.barPointerEvents, 'none', 'outer dockBar must stay click-through');
    assert.ok(initial.postsRect.left + 80 < initial.profileRect.left, 'posts starts on the left while profile is on the right');

    // Scroll DOWN on Posts -> mobile Dock collapses onto right slot showing active Posts button
    await p.evaluate(() => {
      const panel = document.getElementById('panelPosts');
      panel.scrollTop = 260;
      panel.dispatchEvent(new Event('scroll'));
    });
    await p.waitForFunction(() => document.getElementById('dockBar').classList.contains('is-scroll-collapsed'));
    // Wait for spring transition to settle
    await p.waitForTimeout(520);

    const collapsedPosts = await p.evaluate(() => {
      const bar = document.getElementById('dockBar');
      const active = bar.querySelector('.dock-tab.active');
      const chat = bar.querySelector('.dock-tab[data-tab="chat"]');
      const profile = bar.querySelector('.dock-tab[data-tab="profile"]');
      const indicator = document.getElementById('dockIndicator');
      const activeRect = active.getBoundingClientRect();
      const indRect = indicator.getBoundingClientRect();
      return {
        activeTab: active.dataset.tab,
        activeOpacity: Number(getComputedStyle(active).opacity),
        activePointerEvents: getComputedStyle(active).pointerEvents,
        chatOpacity: Number(getComputedStyle(chat).opacity),
        chatPointerEvents: getComputedStyle(chat).pointerEvents,
        profileOpacity: Number(getComputedStyle(profile).opacity),
        activeCenterX: activeRect.left + activeRect.width / 2,
        indicatorCenterX: indRect.left + indRect.width / 2,
        anchorCenterX: profile.offsetLeft + profile.offsetWidth / 2 + bar.getBoundingClientRect().left,
        scrollTop: document.getElementById('panelPosts').scrollTop
      };
    });

    assert.equal(collapsedPosts.activeTab, 'posts');
    assert.equal(collapsedPosts.activeOpacity, 1, 'active posts button stays opaque when collapsed');
    assert.equal(collapsedPosts.activePointerEvents, 'auto', 'active collapsed pill remains tappable');
    assert.equal(collapsedPosts.chatOpacity, 0, 'inactive tabs fold & fade out');
    assert.equal(collapsedPosts.chatPointerEvents, 'none', 'inactive folded tabs stay click-through');
    assert.equal(collapsedPosts.profileOpacity, 0, 'rightmost inactive profile tab fades beneath active posts tab');
    assert.ok(Math.abs(collapsedPosts.activeCenterX - collapsedPosts.anchorCenterX) < 6, 'active posts button sits on the rightmost slot');
    assert.ok(Math.abs(collapsedPosts.indicatorCenterX - collapsedPosts.anchorCenterX) < 6, 'liquid glass dockIndicator wraps the collapsed right button');

    // User A1: Single tap on the collapsed pill expands full 5-tab Dock WITHOUT jumping scroll back to 0!
    await p.locator('#dockBar .dock-tab.active').click();
    await p.waitForFunction(() => !document.getElementById('dockBar').classList.contains('is-scroll-collapsed'));
    await p.waitForTimeout(580);
    const afterTapExpand = await p.evaluate(() => ({
      collapsed: document.getElementById('dockBar').classList.contains('is-scroll-collapsed'),
      expanding: document.getElementById('dockBar').classList.contains('is-scroll-expanding'),
      scrollTop: document.getElementById('panelPosts').scrollTop,
      chatOpacity: Number(getComputedStyle(document.querySelector('#dockBar [data-tab="chat"]')).opacity)
    }));
    assert.equal(afterTapExpand.collapsed, false);
    assert.equal(afterTapExpand.expanding, false, 'temporary is-scroll-expanding class cleans up cleanly');
    assert.equal(afterTapExpand.chatOpacity, 1, 'all 5 tabs fanned back out');
    assert.ok(afterTapExpand.scrollTop >= 240, 'tapping collapsed pill must expand first without jumping page back to top');

    // Scroll down again to collapse, then scroll UP to auto-expand
    await p.evaluate(() => {
      const panel = document.getElementById('panelPosts');
      panel.scrollTop = 520;
      panel.dispatchEvent(new Event('scroll'));
    });
    await p.waitForFunction(() => document.getElementById('dockBar').classList.contains('is-scroll-collapsed'));
    await p.waitForTimeout(260);
    await p.evaluate(() => {
      const panel = document.getElementById('panelPosts');
      panel.scrollTop = 430;
      panel.dispatchEvent(new Event('scroll'));
    });
    await p.waitForFunction(() => !document.getElementById('dockBar').classList.contains('is-scroll-collapsed'));

    // Photo Wall (ai) collapses displaying the active lotus (ai) tab at the right slot
    await p.locator('#dockBar [data-tab="ai"]').click();
    await p.waitForFunction(() => document.getElementById('panelAi').classList.contains('active'));
    await p.waitForTimeout(260);
    await p.evaluate(() => {
      const panelAi = document.getElementById('panelAi');
      const spacer = document.createElement('div');
      spacer.style.height = '2400px';
      panelAi.appendChild(spacer);
      panelAi.scrollTop = 260;
      panelAi.dispatchEvent(new Event('scroll'));
    });
    await p.waitForFunction(() => document.getElementById('dockBar').classList.contains('is-scroll-collapsed'));
    await p.waitForTimeout(520);
    const collapsedAi = await p.evaluate(() => {
      const bar = document.getElementById('dockBar');
      const active = bar.querySelector('.dock-tab.active');
      const profile = bar.querySelector('.dock-tab[data-tab="profile"]');
      return {
        activeTab: active.dataset.tab,
        activeCenterX: active.getBoundingClientRect().left + active.getBoundingClientRect().width / 2,
        anchorCenterX: profile.offsetLeft + profile.offsetWidth / 2 + bar.getBoundingClientRect().left
      };
    });
    assert.equal(collapsedAi.activeTab, 'ai');
    assert.ok(Math.abs(collapsedAi.activeCenterX - collapsedAi.anchorCenterX) < 6, 'lotus (ai) button glides to rightmost slot when collapsed on Photo Wall');

    // User A2: Opening Cat AI immediately expands Dock and keeps it uncollapsed
    await wireAiChat(p);
    await p.waitForFunction(() => !!window.__xtjAiChatActive);
    const inAiChat = await p.evaluate(() => {
      const bar = document.getElementById('dockBar');
      const triedCollapse = typeof window.setDockScrollCollapsed === 'function' ? window.setDockScrollCollapsed(true) : false;
      return {
        collapsed: bar.classList.contains('is-scroll-collapsed'),
        triedCollapse
      };
    });
    assert.equal(inAiChat.collapsed, false, 'Dock must stay uncollapsed inside Cat AI');
    assert.equal(inAiChat.triedCollapse, false, 'setDockScrollCollapsed(true) must refuse while inside Cat AI');

    assert.deepEqual(f.errors, []);
  } finally {
    await f.close();
  }
});
