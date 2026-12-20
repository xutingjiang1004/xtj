'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { aiPolishFixture } = require('./helpers/ai-polish-fixture');
const { postBrowserFixture } = require('./helpers/post-browser-fixture');

const root = path.resolve(__dirname, '..');
const lgSrc = fs.readFileSync(path.join(root, 'js', 'liquid-glass-engine.js'), 'utf8');
const aiSrc = fs.readFileSync(path.join(root, 'js', 'ai-agent.js'), 'utf8');
const serverSrc = fs.readFileSync(path.join(root, 'render-api', 'server.js'), 'utf8');
const bootSrc = fs.readFileSync(path.join(root, 'js', 'core-parts', '01-bootstrap.js'), 'utf8');
const chatNavSrc = fs.readFileSync(path.join(root, 'js', 'core-parts', '06-chat-and-nav.js'), 'utf8');
const groupsSrc = fs.readFileSync(path.join(root, 'js', 'chat-groups.js'), 'utf8');
const uiShellCss = fs.readFileSync(path.join(root, 'css', 'ui-shell.css'), 'utf8');
const styleCss = fs.readFileSync(path.join(root, 'css', 'style.css'), 'utf8');

test('Contracts: Cat AI work_mode backend & persistence, glass clear/deferral, async CSS activation, and chat in-place reconciliation', () => {
  // 1. Backend respects work_mode === false across custom-chat/stream and built-in chat/stream
  assert.match(serverSrc, /var customWorkMode = !\(body && body\.work_mode === false\);/);
  assert.match(serverSrc, /var TOOL_ROUNDS_MAX = customWorkMode \? aiTaskPolicy\.MAX_TOOL_ROUNDS : aiTaskPolicy\.NORMAL_CHAT_MAX_TOOL_ROUNDS;/);
  assert.match(serverSrc, /if \(!customWorkMode\)\s*\{\s*customTools = aiToolsForSearch\(body && body\.web_search === true\);/);
  assert.match(serverSrc, /【当前模式：普通对话（任务模式已关闭）】/);

  // 2. Frontend persists work_mode to localStorage
  assert.match(aiSrc, /xtj_ai_work_mode/);
  assert.match(aiSrc, /is-tab-warm/);
  assert.match(styleCss, /#panelAiChat\.ai-secondary-panel\.hidden\.is-tab-warm/);

  // 3. Liquid glass engine: full 2D lens clearRect (no black partial-damage tiles), no Cat AI message observer,
  //    animationend filtered to target, composer pill deferred during Dock travel, panelObserver skips primary panels
  assert.match(lgSrc, /v\.ctx\.clearRect\(0, 0, v\.canvas\.width, v\.canvas\.height\)/);
  assert.match(lgSrc, /if \(ev && ev\.target !== aiPanelAnimTarget\) return;/);
  assert.match(lgSrc, /if \(el\.id === 'aiChatMessagesArea' \|\| el\.id === 'aiChatDrawer'\) return true;/);
  assert.match(lgSrc, /if \(\(dockEl && dockEl\.hasAttribute\('data-glass-traveling'\)\) \|\| \(aiPanelEl && aiPanelEl\.classList\.contains\('is-entering'\)\)\)/);
  assert.match(lgSrc, /if \(target\.id === 'panelAiChat' \|\| \(target\.classList && target\.classList\.contains\('dock-panel'\)\)\) continue;/);
  assert.match(lgSrc, /function clearReady\(\)/);

  // 4. Async stylesheet activation fallback + defensive CSS alignment + chat row in-place patching
  assert.match(bootSrc, /function ensureAsyncStylesheetsActivated\(\)/);
  assert.match(groupsSrc, /function ensureGroupStylesheetActive\(\)/);
  assert.match(uiShellCss, /#panelChat \.grp-section-head\s*\{[^}]*display:\s*flex/);
  assert.match(uiShellCss, /#panelChat \.grp-create-btn\s*\{[^}]*margin-left:\s*auto/);
  assert.match(chatNavSrc, /function patchDockChatListItemInPlace\(/);
});

test('Browser: Cat AI compact top header, tight composer-to-Dock gap, clean + menu without graying Dock, Task Mode toggle & persistence, and warm tab switch', { timeout: 60000 }, async t => {
  const f = await aiPolishFixture({
    theme: 'light',
    viewport: { width: 390, height: 844 },
    ios: true,
    history: [
      { id: 'h1', role: 'user', content: '帮我规划两天轻松行程', created_at: '2026-12-20T09:00:00Z' },
      { id: 'h2', role: 'assistant', content: '第一天慢游鼓浪屿，第二天骑行环岛路并逛沙坡尾咖啡馆。', created_at: '2026-12-20T09:00:10Z' },
    ],
  });
  t.after(() => f.close());
  const p = f.page;

  await p.evaluate(() => {
    window.__XTJ_FORCE_WEBGL_GLASS = true;
    if (window.XTJLiquidGlass && typeof window.XTJLiquidGlass.scan === 'function') window.XTJLiquidGlass.scan();
  });
  await p.waitForTimeout(250);

  // 1. Compact header + subtle wash shadow + composer snugly above bottom Dock
  const layout = await p.evaluate(() => {
    const hdr = document.querySelector('#aiChatRoot > .ai-chat-header');
    const pill = document.querySelector('#aiChatRoot .ai-dm-composer-pill');
    const dock = document.getElementById('dockBar');
    const hr = hdr.getBoundingClientRect();
    const pr = pill.getBoundingClientRect();
    const dr = dock.getBoundingClientRect();
    return {
      headerHeight: Math.round(hr.height),
      headerShadow: getComputedStyle(hdr).boxShadow,
      gapPillToDock: Math.round(dr.top - pr.bottom),
      pillAboveDock: pr.bottom <= dr.top,
    };
  });
  assert.ok(layout.headerHeight <= 76, 'Cat AI header should be compact (<=76px), got ' + layout.headerHeight);
  assert.ok(!layout.headerShadow.includes('14px'), 'Cat AI header wash shadow should be tightened, got ' + layout.headerShadow);
  assert.equal(layout.pillAboveDock, true, 'Composer pill must stay strictly above Dock');
  assert.ok(layout.gapPillToDock >= 2 && layout.gapPillToDock <= 16, 'Composer pill should sit snugly near Dock (2-16px), got ' + layout.gapPillToDock);

  // 2. + menu open / close / reopen: scrim never covers bottom Dock & panel stays crisp
  await p.locator('#aiPlusBtn').click();
  await p.waitForTimeout(320);
  await p.locator('#aiPlusBtn').click();
  await p.waitForTimeout(260);
  await p.locator('#aiPlusBtn').click();
  await p.waitForTimeout(60);
  const plusOpen = await p.evaluate(() => {
    const shell = document.getElementById('aiPlusPanelShell');
    const scrim = document.querySelector('#panelAiChat .ai-dm-scrim');
    const dock = document.getElementById('dockBar');
    const sr = scrim.getBoundingClientRect();
    const dr = dock.getBoundingClientRect();
    const shStyle = getComputedStyle(shell);
    return {
      isOpen: shell.classList.contains('open'),
      scrimBottom: Math.round(sr.bottom),
      dockTop: Math.round(dr.top),
      scrimAboveDock: sr.bottom <= dr.top + 1,
      glassReady: shell.getAttribute('data-glass-ready'),
      bg: shStyle.backgroundColor,
    };
  });
  assert.equal(plusOpen.isOpen, true);
  assert.equal(plusOpen.scrimAboveDock, true, 'Mobile + menu scrim must stop above bottom Dock (scrimBottom=' + plusOpen.scrimBottom + ', dockTop=' + plusOpen.dockTop + ')');

  // 3. Task Mode toggle: default ON -> sends work_mode: true; toggle OFF -> localStorage='0' & sends work_mode: false
  const initialWorkMode = await p.evaluate(() => ({
    aria: document.getElementById('aiTaskModeToggle')?.getAttribute('aria-pressed'),
    on: document.getElementById('aiTaskModeSwitch')?.classList.contains('on'),
  }));
  assert.equal(initialWorkMode.aria, 'true');
  assert.equal(initialWorkMode.on, true);

  await p.locator('#aiPlusBtn').click();
  await p.waitForTimeout(150);
  await p.locator('#aiChatMsgInput').fill('测试任务模式开启');
  await p.locator('#aiChatSendBtn').click();
  await p.waitForFunction(() => aiPolish.streams.length === 1);
  await p.evaluate(() => {
    aiPolishEmit({ type: 'content', content: '开启已收到' });
    aiPolishEmit({ type: 'done', content: '开启已收到', complete: true, saved: true, conversation_id: 'POLISH01' });
    aiPolish.streams[0].controller.close();
  });
  await p.waitForFunction(() => !document.querySelector('.ai-msg.generating'));

  await p.locator('#aiPlusBtn').click();
  await p.waitForTimeout(240);
  await p.locator('#aiTaskModeToggle').click();
  await p.waitForTimeout(100);
  const offState = await p.evaluate(() => ({
    aria: document.getElementById('aiTaskModeToggle')?.getAttribute('aria-pressed'),
    on: document.getElementById('aiTaskModeSwitch')?.classList.contains('on'),
    stored: localStorage.getItem('xtj_ai_work_mode'),
  }));
  assert.equal(offState.aria, 'false');
  assert.equal(offState.on, false);
  assert.equal(offState.stored, '0');

  await p.locator('#aiPlusBtn').click();
  await p.waitForTimeout(150);
  await p.locator('#aiChatMsgInput').fill('测试任务模式关闭');
  await p.locator('#aiChatSendBtn').click();
  await p.waitForFunction(() => aiPolish.streams.length === 2);
  await p.evaluate(() => {
    aiPolishEmit({ type: 'content', content: '关闭已收到' });
    aiPolishEmit({ type: 'done', content: '关闭已收到', complete: true, saved: true, conversation_id: 'POLISH01' });
    aiPolish.streams[1].controller.close();
  });
  await p.waitForFunction(() => !document.querySelector('.ai-msg.generating'));

  const sentModes = await p.evaluate(() => aiPolish.streams.map(s => s.body && s.body.work_mode));
  assert.deepEqual(sentModes, [true, false]);

  // 4. Warm tab switch keeps #aiChatRoot mounted with .is-tab-warm when switching to Posts and back
  await p.evaluate(() => { window.__aiRootRef = document.getElementById('aiChatRoot'); });
  await p.locator('#dockBar .dock-tab[data-tab="posts"]').click();
  await p.waitForTimeout(250);
  const warmState = await p.evaluate(() => {
    const panel = document.getElementById('panelAiChat');
    return {
      hidden: panel.classList.contains('hidden'),
      warm: panel.classList.contains('is-tab-warm'),
      vis: getComputedStyle(panel).visibility,
      inert: panel.inert,
      sameRoot: document.getElementById('aiChatRoot') === window.__aiRootRef,
    };
  });
  assert.equal(warmState.hidden, true);
  assert.equal(warmState.warm, true);
  assert.equal(warmState.vis, 'hidden');
  assert.equal(warmState.inert, true);
  assert.equal(warmState.sameRoot, true);

  await p.locator('#dockBar .dock-tab[data-tab="ai-chat"]').click();
  await p.waitForTimeout(250);
  const restored = await p.evaluate(() => {
    const panel = document.getElementById('panelAiChat');
    return {
      active: panel.classList.contains('active'),
      hidden: panel.classList.contains('hidden'),
      warm: panel.classList.contains('is-tab-warm'),
      sameRoot: document.getElementById('aiChatRoot') === window.__aiRootRef,
    };
  });
  assert.equal(restored.active, true);
  assert.equal(restored.hidden, false);
  assert.equal(restored.warm, false);
  assert.equal(restored.sameRoot, true, 'Warm restore must reuse #aiChatRoot without rebuilding DOM');
  assert.deepEqual(f.errors, []);
});

test('Browser: Chat tab compact header/composer, async group CSS activation, and zero-flicker DM back navigation', { timeout: 60000 }, async t => {
  let bobRead = false;
  const f = await postBrowserFixture({
    counts: [1],
    publicPosts: true,
    viewport: { width: 390, height: 844 },
    ios: true,
    dmMessages: [
      { id: '11111111-1111-4111-8111-000000000001', user_name: 'bob', media_url: 'alice', media_type: 'dm', content: '晚上吃火锅吗', created_at: '2026-12-20T09:40:00Z', is_read: false, read_at: null },
      { id: '11111111-1111-4111-8111-000000000002', user_name: 'charlie', media_url: 'alice', media_type: 'dm', content: '胶片修好了', created_at: '2026-12-20T08:15:00Z', is_read: true, read_at: '2026-12-20T08:16:00Z' },
    ],
  });
  t.after(() => f.close());
  const p = f.page;

  await p.route('**/api/dm/list**', route => route.fulfill({
    json: {
      ok: true,
      data: [
        { id: '11111111-1111-4111-8111-000000000001', user_name: 'bob', media_url: 'alice', media_type: 'dm', content: '晚上吃火锅吗', created_at: '2026-12-20T09:40:00Z', is_read: bobRead, read_at: bobRead ? '2026-12-20T09:45:00Z' : null },
        { id: '11111111-1111-4111-8111-000000000002', user_name: 'charlie', media_url: 'alice', media_type: 'dm', content: '胶片修好了', created_at: '2026-12-20T08:15:00Z', is_read: true, read_at: '2026-12-20T08:16:00Z' },
      ],
      muted_peers: [],
    },
  }));
  await p.route('**/api/dm/messages**', route => {
    bobRead = true;
    return route.fulfill({
      json: {
        ok: true,
        data: [
          { id: '11111111-1111-4111-8111-000000000001', user_name: 'bob', media_url: 'alice', media_type: 'dm', content: '晚上吃火锅吗', created_at: '2026-12-20T09:40:00Z', is_read: true, read_at: '2026-12-20T09:45:00Z' },
        ],
        has_more: false,
      },
    });
  });
  await p.route('**/api/chat/**', route => route.fulfill({ json: { ok: true, friends: [], items: [], users: [], conversations: [], relationship: { status: 'friends', can_message: true }, state: { status: 'ok', draft_revision: 0 } } }));
  await p.route('**/api/groups', route => route.fulfill({
    json: {
      ok: true,
      groups: [{ id: 'grp-1', name: '周末群', member_count: 3, unread_count: 0, last_message_preview: '走起', last_message_at: '2026-12-20T09:30:00Z', my_role: 'owner' }],
    },
  }));

  // Simulate iOS Safari missed onload leaving chat-groups.min.css stuck on media="print"
  await p.evaluate(() => {
    const link = document.querySelector('link[href*="chat-groups"]');
    if (link) link.media = 'print';
  });

  await p.locator('#dockBar .dock-tab[data-tab="chat"]').click();
  await p.waitForSelector('#dockChatList .chat-list-item[data-chat-user="bob"]');
  await p.waitForSelector('#panelChat .grp-create-btn');
  await p.waitForTimeout(350);

  const listLayout = await p.evaluate(() => {
    const hdr = document.querySelector('#panelChat .chat-header').getBoundingClientRect();
    const link = document.querySelector('link[href*="chat-groups"]');
    const head = document.querySelector('#panelChat .grp-section-head');
    const title = head.firstElementChild.getBoundingClientRect();
    const btn = document.querySelector('#panelChat .grp-create-btn').getBoundingClientRect();
    return {
      headerTop: Math.round(hdr.top),
      headerHeight: Math.round(hdr.height),
      grpMedia: link ? link.media : null,
      headDisplay: getComputedStyle(head).display,
      gapX: Math.round(btn.left - title.right),
    };
  });
  assert.ok(listLayout.headerTop <= 12, 'Chat header should sit higher on mobile, got top=' + listLayout.headerTop);
  assert.ok(listLayout.headerHeight <= 56, 'Chat header should be compact, got height=' + listLayout.headerHeight);
  assert.equal(listLayout.grpMedia, 'all', 'chat-groups stylesheet must activate from print to all');
  assert.equal(listLayout.headDisplay, 'flex');
  assert.ok(listLayout.gapX >= 100, '+ 发起群聊 button must stay right-aligned away from 群聊 count, gap=' + listLayout.gapX);

  // Open bob DM and verify compact DM composer + zero-flicker back navigation
  await p.evaluate(() => {
    window.__bobRow = document.querySelector('#dockChatList .chat-list-item[data-chat-user="bob"]');
    window.__charlieRow = document.querySelector('#dockChatList .chat-list-item[data-chat-user="charlie"]');
  });
  await p.locator('#dockChatList .chat-list-item[data-chat-user="bob"]').click();
  await p.waitForSelector('#dockChatBackBtn:visible');
  await p.waitForTimeout(350);

  const dmLayout = await p.evaluate(() => {
    const input = document.querySelector('#panelChat .chat-input-area').getBoundingClientRect();
    const dock = document.getElementById('dockBar').getBoundingClientRect();
    return { gapInputToDock: Math.round(dock.top - input.bottom), aboveDock: input.bottom <= dock.top + 1 };
  });
  assert.equal(dmLayout.aboveDock, true, 'DM input area must sit above Dock');
  assert.ok(dmLayout.gapInputToDock >= -1 && dmLayout.gapInputToDock <= 14, 'DM input area should sit snugly near Dock, got ' + dmLayout.gapInputToDock);

  await p.evaluate(() => {
    const list = document.getElementById('dockChatList');
    window.__flickerObs = { detachedRows: 0, addedRows: 0, animStarts: 0 };
    const mo = new MutationObserver((records) => {
      for (const rec of records) {
        for (const n of rec.removedNodes) {
          if (n.nodeType === 1 && n.classList && n.classList.contains('chat-list-item')) window.__flickerObs.detachedRows++;
        }
        for (const n of rec.addedNodes) {
          if (n.nodeType === 1 && n.classList && n.classList.contains('chat-list-item')) window.__flickerObs.addedRows++;
        }
      }
    });
    mo.observe(list, { childList: true, subtree: true });
    list.addEventListener('animationstart', () => { window.__flickerObs.animStarts++; }, true);
    window.__flickerMo = mo;
  });

  await p.locator('#dockChatBackBtn').click();
  await p.waitForTimeout(650);

  const backResult = await p.evaluate(() => {
    window.__flickerMo && window.__flickerMo.disconnect();
    const bobAfter = document.querySelector('#dockChatList .chat-list-item[data-chat-user="bob"]');
    const charlieAfter = document.querySelector('#dockChatList .chat-list-item[data-chat-user="charlie"]');
    return {
      obs: window.__flickerObs,
      sameBobRow: bobAfter === window.__bobRow,
      sameCharlieRow: charlieAfter === window.__charlieRow,
      bobHasUnread: !!bobAfter.querySelector('.cli-badge'),
    };
  });
  assert.equal(backResult.obs.detachedRows, 0, 'Returning from DM must not detach existing conversation rows');
  assert.equal(backResult.obs.addedRows, 0, 'Returning from DM must not recreate existing conversation rows');
  assert.equal(backResult.obs.animStarts, 0, 'Returning from DM must not replay fade-in animations');
  assert.equal(backResult.sameBobRow, true);
  assert.equal(backResult.sameCharlieRow, true);
  assert.equal(backResult.bobHasUnread, false, 'Unread badge should clear in-place silently');
  assert.deepEqual(f.errors, []);
});
