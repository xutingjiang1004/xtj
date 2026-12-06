'use strict';
// ★ 2026-12-06：正文只留答案（下方不再挂「已联网/搜索来源」）、长按菜单新增「思考过程」面板、
//   头像下方状态行（正在思考中/正在搜索中/工具调用中）、全屏弹窗的 × 不被挡且版式不裁切、
//   关闭思考时带搜索意图也真联网（三档语义）。
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { aiPolishFixture } = require('./helpers/ai-polish-fixture');
const { postBrowserFixture } = require('./helpers/post-browser-fixture');
const root = path.join(__dirname, '..');

const ITEMS = [
  { title: '来源一', url: 'https://example.com/a', snippet: '摘要一' },
  { title: '来源二', url: 'https://example.com/b', snippet: '摘要二' }
];

async function sendAndStream(p, options = {}) {
  await p.locator('#aiChatMsgInput').fill(options.text || '搜一下最新消息');
  await p.locator('#aiChatSendBtn').click();
  await p.waitForFunction(() => aiPolish.streams.length === 1);
  const emit = event => p.evaluate(e => aiPolishEmit(e), event);
  await emit({ type: 'reasoning_start' });
  await emit({ type: 'reasoning', text: '先搜索。' });
  await emit({ type: 'tool_calls', tools: [{ id: 's1', name: 'search_web', args: { query: '最新消息' } }] });
  await emit({ type: 'tool_result', call_id: 's1', tool_name: 'search_web', success: true, count: 2, items: ITEMS });
  await emit({ type: 'search', count: 2, query: '最新消息', results: ITEMS });
  await emit({ type: 'sources', items: ITEMS });
  await emit({ type: 'content', text: '已经查到了。' });
  await emit({ type: 'done', content: '已经查到了。', complete: true, saved: true, conversation_id: 'CLEAN01', thinking_mode: options.thinkingMode || 'low', thinking_elapsed_ms: 1200 });
  await p.waitForFunction(() => { const n = document.querySelector('.ai-msg.assistant'); return n && !n.classList.contains('generating') && n._msgRef; });
}

async function setThinkingMode(p, label) {
  await p.locator('#aiPlusBtn').click();
  await p.waitForSelector('#aiPlusPanelShell.open');
  await p.locator('[data-action="open-think"]').click();
  await p.locator('#aiSelectPopup button', { hasText: label }).first().click();
  await p.keyboard.press('Escape');
}

test('全屏弹窗：个人动态的标题与 × 完整落在视口内，底部不被裁，点击 × 能关闭且无残留缩放', { timeout: 60000 }, async () => {
  const f = await postBrowserFixture({ viewport: { width: 393, height: 852 }, counts: [3] });
  try {
    const { page } = f;
    await page.route('**/api/profile/posts/**', route => {
      const author = decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-1));
      return route.fulfill({ json: { ok: true, author, posts: f.posts.filter(p => p.user_name === author), has_more: false, next_cursor: null } });
    });
    await page.evaluate(() => openUserProfile('alice'));
    await page.waitForSelector('#authorPostsList .author-post-row');
    await page.waitForFunction(() => document.getElementById('userProfileModal').getAnimations({ subtree: true }).every(a => a.playState === 'finished' || a.playState === 'idle'));
    const geo = await page.evaluate(() => {
      const vh = window.innerHeight;
      const box = document.querySelector('#userProfileModal .user-profile-card-modal').getBoundingClientRect();
      const head = document.querySelector('#userProfileModal .upc-header').getBoundingClientRect();
      const close = document.querySelector('#userProfileModal .upc-header button').getBoundingClientRect();
      return { vh, boxBottom: box.bottom, headTop: head.top, close: { top: close.top, bottom: close.bottom, width: close.width, height: close.height } };
    });
    assert.ok(geo.headTop >= 0, '标题栏不能被挤出屏幕顶部: ' + geo.headTop);
    assert.ok(geo.close.top >= 0 && geo.close.bottom <= geo.vh, '× 必须完整可见: ' + JSON.stringify(geo.close));
    assert.ok(geo.boxBottom <= geo.vh + 0.5, '弹窗底部不能被裁: ' + geo.boxBottom + ' / ' + geo.vh);
    assert.ok(geo.close.width >= 44 && geo.close.height >= 44, '× 触控区不小于 44px');
    await page.locator('#userProfileModal .upc-header button').click();
    await page.waitForFunction(() => !document.getElementById('userProfileModal').classList.contains('active'));
    const scale = await page.evaluate(() => {
      const t = getComputedStyle(document.querySelector('#userProfileModal .user-profile-card-modal')).transform;
      const m = /^matrix\(([^)]+)\)$/.exec(t);
      if (!m) return { a: 1, d: 1 };
      const parts = m[1].split(',').map(Number);
      return { a: parts[0], d: parts[3] };
    });
    assert.equal(scale.a, 1, '关闭后不应残留横向缩放');
    assert.equal(scale.d, 1, '关闭后不应残留纵向缩放');
    assert.deepEqual(f.errors, []);
  } finally { await f.close(); }
});

test('正文下方不再显示「已联网」与来源列表，气泡上方的过程行保留，来源仍随消息保存', { timeout: 60000 }, async t => {
  const f = await aiPolishFixture(); t.after(() => f.close());
  const p = f.page;
  await sendAndStream(p);
  const state = await p.evaluate(() => {
    const n = document.querySelector('.ai-msg.assistant');
    const bubble = n.querySelector('.ai-msg-bubble');
    const below = el => !!(bubble.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
    return {
      hasSources: !!n.querySelector('.ai-sources'),
      barBelow: Array.from(n.querySelectorAll('.ai-search-status')).some(below),
      aboveRows: n.querySelectorAll('.ai-tool-step').length,
      savedSources: (n._msgRef.search_results || []).length
    };
  });
  assert.equal(state.hasSources, false, '正文下方不再插入来源列表');
  assert.equal(state.barBelow, false, '正文下方不再挂「已联网搜索」状态条');
  assert.ok(state.aboveRows >= 1, '气泡上方的过程行保留');
  assert.ok(state.savedSources >= 2, '来源仍随消息保存，供「思考过程」面板使用');
  assert.deepEqual(f.errors, []);
});

test('历史消息回看时正文下方同样不显示搜索状态条', { timeout: 60000 }, async t => {
  const history = [{
    id: 'a1', role: 'assistant', content: '历史回答。', created_at: '2026-12-06T08:00:00Z',
    search_count: 2, search_query: '最新消息', search_results: ITEMS, search_expires_at: Date.now() + 86400000
  }];
  const f = await aiPolishFixture({ history }); t.after(() => f.close());
  const p = f.page;
  await p.waitForSelector('.ai-msg.assistant');
  const state = await p.evaluate(() => {
    const n = document.querySelector('.ai-msg.assistant');
    const bubble = n.querySelector('.ai-msg-bubble');
    const below = el => !!(bubble.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
    return {
      barBelow: Array.from(n.querySelectorAll('.ai-search-status')).some(below),
      hasSources: !!n.querySelector('.ai-sources')
    };
  });
  assert.equal(state.barBelow, false, '历史消息正文下方不显示搜索状态条');
  assert.equal(state.hasSources, false, '历史消息正文下方不显示来源列表');
  assert.deepEqual(f.errors, []);
});

test('长按菜单新增「思考过程」：面板展示思考原文 / 搜索来源 / 工具调用，并带关闭按钮', { timeout: 60000 }, async t => {
  const f = await aiPolishFixture(); t.after(() => f.close());
  const p = f.page;
  await sendAndStream(p);
  await p.locator('.ai-msg.assistant .ai-msg-bubble').last().click({ button: 'right' });
  await p.locator('.ai-reply-menu-item.ai-msg-act-process').click();
  await p.waitForSelector('.ai-process-sheet.is-open');
  const sheet = await p.evaluate(() => {
    const s = document.querySelector('.ai-process-sheet');
    const sections = Array.from(s.querySelectorAll('.ai-process-sec')).map(sec => sec.querySelector('.ai-process-sec-title').textContent.trim());
    const thinkEl = s.querySelector('.ai-process-sec .ai-process-think');
    return {
      sections,
      think: thinkEl ? thinkEl.textContent : '',
      sources: Array.from(s.querySelectorAll('.ai-process-source')).map(a => a.getAttribute('href')).sort(),
      tools: s.querySelectorAll('.ai-tool-step').length,
      hasClose: !!s.querySelector('[data-action="close-process"]')
    };
  });
  assert.deepEqual(sheet.sections, ['思考过程', '搜索来源', '工具调用']);
  assert.match(sheet.think, /先搜索/);
  assert.deepEqual(sheet.sources, ['https://example.com/a', 'https://example.com/b']);
  assert.ok(sheet.tools >= 1, '工具调用区展示工具步骤');
  assert.equal(sheet.hasClose, true, '面板自带关闭按钮');
  await p.locator('.ai-process-sheet [data-action="close-process"]').click();
  await p.waitForFunction(() => !document.querySelector('.ai-process-sheet'));
  assert.deepEqual(f.errors, []);
});

test('头像下方状态行：开启思考时写「正在思考中」，工具与搜索各有状态，轮末清空', { timeout: 60000 }, async t => {
  const f = await aiPolishFixture(); t.after(() => f.close());
  const p = f.page;
  await setThinkingMode(p, '轻度');
  await p.locator('#aiChatMsgInput').fill('帮我查一下');
  await p.locator('#aiChatSendBtn').click();
  await p.waitForFunction(() => aiPolish.streams.length === 1);
  await p.evaluate(() => aiPolishEmit({ type: 'reasoning_start' }));
  await p.waitForFunction(() => document.getElementById('aiChatHeaderStatus')?.textContent.trim() === '正在思考中');
  await p.evaluate(() => aiPolishEmit({ type: 'tool_calls', tools: [{ id: 't1', name: 'search_web', args: { query: 'x' } }] }));
  await p.waitForFunction(() => document.getElementById('aiChatHeaderStatus')?.textContent.trim() === '正在搜索中');
  await p.evaluate(items => aiPolishEmit({ type: 'tool_result', call_id: 't1', tool_name: 'search_web', success: true, count: 1, items }), ITEMS.slice(0, 1));
  await p.evaluate(() => aiPolishEmit({ type: 'tool_calls', tools: [{ id: 't2', name: 'run_code', args: { code: 'print(1)' } }] }));
  await p.waitForFunction(() => document.getElementById('aiChatHeaderStatus')?.textContent.trim() === '工具调用中');
  await p.evaluate(() => {
    aiPolishEmit({ type: 'tool_result', call_id: 't2', tool_name: 'run_code', success: true, summary: '1' });
    aiPolishEmit({ type: 'content', text: '好了。' });
    aiPolishEmit({ type: 'done', content: '好了。', complete: true, saved: true, conversation_id: 'STATUS01', thinking_mode: 'low', thinking_elapsed_ms: 900 });
    aiPolish.streams[0].controller.close();
  });
  await p.waitForFunction(() => {
    const name = document.getElementById('aiChatHeaderName');
    const st = document.getElementById('aiChatHeaderStatus');
    return name && name.textContent.trim() === '小猫' && st && !st.textContent.trim() && !st.classList.contains('is-live-status');
  });
  assert.deepEqual(f.errors, []);
});

test('头像下方状态行：关闭思考时工具与搜索同样会写状态（不再只在思考开时写）', { timeout: 60000 }, async t => {
  const f = await aiPolishFixture(); t.after(() => f.close());
  const p = f.page;
  await setThinkingMode(p, '关闭');
  await p.locator('#aiChatMsgInput').fill('帮我查一下');
  await p.locator('#aiChatSendBtn').click();
  await p.waitForFunction(() => aiPolish.streams.length === 1);
  await p.evaluate(() => aiPolishEmit({ type: 'tool_calls', tools: [{ id: 't1', name: 'search_web', args: { query: 'x' } }] }));
  await p.waitForFunction(() => document.getElementById('aiChatHeaderStatus')?.textContent.trim() === '正在搜索中');
  await p.evaluate(() => {
    aiPolishEmit({ type: 'content', text: '好了。' });
    aiPolishEmit({ type: 'done', content: '好了。', complete: true, saved: true, conversation_id: 'STATUS02', thinking_mode: 'off' });
    aiPolish.streams[0].controller.close();
  });
  await p.waitForFunction(() => !document.getElementById('aiChatHeaderStatus')?.textContent.trim());
  assert.deepEqual(f.errors, []);
});

test('服务端：联网三档语义——关闭思考带意图也强制检索并注入，仅当前资料不搜，全网深搜先提取关键词', () => {
  const server = fs.readFileSync(path.join(root, 'render-api', 'server.js'), 'utf8');
  assert.match(server, /var networkMode = \(req\.aiRequestScope && req\.aiRequestScope\.policy && req\.aiRequestScope\.policy\.mode\)/);
  assert.match(server, /var proactiveSearch = allowSearch && !blockAutoSearchForOcr && networkMode !== 'off'/);
  assert.match(server, /var webSearchEnabled = \(webSearchPref === true\) && networkMode !== 'off';/);
  assert.match(server, /var forceInjectedSearch = !nativeWebActive && \(webSearchEnabled \|\| \(!useThinking && proactiveSearch\)\);/);
  assert.match(server, /enabled: forceInjectedSearch/);
  assert.match(server, /await deriveSearchQueryForDeepSearch\(requiredSearchQuery\)/);
  assert.match(server, /var shouldServerSearch = useThinking && networkMode !== 'off'/);
  assert.match(server, /multiAgentEnabled && allowSearch && networkMode !== 'off'/);
});

test('全屏弹窗安全区：遮罩留出安全区内边距，盒子高度封顶到遮罩内容区', () => {
  const style = fs.readFileSync(path.join(root, 'css', 'style.css'), 'utf8');
  const author = fs.readFileSync(path.join(root, 'css', 'author-posts.css'), 'utf8');
  assert.match(style, /\.modal-overlay \{[^}]*box-sizing: border-box;[^}]*padding: max\(12px, env\(safe-area-inset-top\)\)/s);
  assert.match(author, /#userProfileModal \.user-profile-card-modal \{ width:calc\(100vw - 20px\)!important; height:calc\(100dvh - 24px\); max-height:100%; \}/);
  assert.doesNotMatch(author, /--xtj-viewport-height/);
});

test('状态行不被服务状态轮询覆盖：updateAiStatus 写入独立 id', () => {
  const agent = fs.readFileSync(path.join(root, 'js', 'ai-agent.js'), 'utf8');
  const fn = /function updateAiStatus\(\) \{[\s\S]*?\n  \}/.exec(agent);
  assert.ok(fn, 'updateAiStatus 应存在');
  assert.ok(!fn[0].includes("getElementById('aiChatHeaderStatus')"), '不能与实时状态行共用 id');
  assert.match(fn[0], /getElementById\('aiChatServiceStatus'\)/);
});
