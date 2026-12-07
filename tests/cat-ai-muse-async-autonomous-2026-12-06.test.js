'use strict';
/**
 * 2026-12-06 小猫 AI Muse 升级回归测试：
 * 1. 绝不打断手机键盘输入（发送中/流式输出中/done 收尾均不得 blur #aiChatMsgInput）
 * 2. 不打断并发连续发送（发完第一条立刻发第二条，各发各的、乱序完成互不干扰；空输入时停止键仍在顶层可一键停止全部活跃轮次）
 * 3. 关闭思考日常短闲聊自然多气泡弹出 + 完整复制文本保留
 * 4. Muse 自主回复（POST /api/agent/chat/proactive + 开关 + 气泡徽标）与自动跟踪实时推送（schedule_task 绑定 conversation_id + syncBackgroundMessages 实时入屏）
 * 5. 顶栏状态词覆盖跟踪/记忆/计算/行情工具，且源码零残留强制 input.blur()
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { aiPolishFixture } = require('./helpers/ai-polish-fixture');

test('source contracts: zero forced input.blur in ai-agent.js and server proactive/tracking wiring intact', () => {
  const agentSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'ai-agent.js'), 'utf8');
  const agentCodeOnly = agentSrc.replace(/^\s*\/\/.*$/gm, '');
  const serverSrc = fs.readFileSync(path.join(__dirname, '..', 'render-api', 'server.js'), 'utf8');

  assert.equal(/\binput\.blur\s*\(/.test(agentCodeOnly), false, 'js/ai-agent.js must not execute input.blur()');
  assert.ok(agentSrc.includes("if (n === 'schedule_task') return '设置自动跟踪中…';"), 'header live status covers schedule_task');
  assert.ok(agentSrc.includes("if (n === 'save_memory') return '记住这件事…';"), 'header live status covers save_memory');

  assert.ok(serverSrc.includes("app.post('/api/agent/chat/proactive'"), 'server exposes POST /api/agent/chat/proactive');
  assert.ok(serverSrc.includes('already_followed_up'), 'proactive endpoint enforces anti-loop guard');
  assert.ok(serverSrc.includes('PROACTIVE_COOLDOWN_MS'), 'proactive endpoint enforces server-side cooldown');
  assert.ok(serverSrc.includes('var stConvId = stRow.conversation_id || (context && context.conversationId'), 'schedule_task binds active conversation_id');
  assert.ok(serverSrc.includes('autonomous: m.autonomous === true'), '/api/agent/chat/history returns autonomous flag');
  assert.ok(serverSrc.includes('scheduled_task_id: m.scheduled_task_id || null'), '/api/agent/chat/history returns scheduled_task_id');
});

test('touch mobile typing is NEVER blurred when sending or when AI finishes replying', { timeout: 45000 }, async () => {
  const f = await aiPolishFixture({ theme: 'light', viewport: { width: 390, height: 844 } });
  const p = f.page;
  try {
    // Emulate touch mobile keyboard typing state and listen for any blur event on #aiChatMsgInput
    await p.evaluate(() => {
      window._blurCount = 0;
      const inp = document.getElementById('aiChatMsgInput');
      inp.addEventListener('blur', () => { window._blurCount++; });
    });

    await p.locator('#aiChatMsgInput').fill('第一条消息');
    await p.locator('#aiChatSendBtn').click();
    await p.waitForFunction(() => aiPolish.streams.length === 1);

    // User immediately keeps typing Message 2 while AI is still replying to Message 1
    await p.evaluate(() => {
      const inp = document.getElementById('aiChatMsgInput');
      inp.focus();
      window._blurCount = 0;
    });
    await p.locator('#aiChatMsgInput').type('我正在打第二条', { delay: 10 });

    // AI completes Turn 1 mid-typing!
    await p.evaluate(() => {
      aiPolishEmit({ type: 'content', text: '第一条的回复完成了。' });
      aiPolishEmit({ type: 'done', content: '第一条的回复完成了。', complete: true, saved: true, conversation_id: 'POLISH01' });
      aiPolish.streams[0].controller.close();
    });
    await p.waitForFunction(() => !document.querySelector('.ai-msg.generating'));

    const typingState = await p.evaluate(() => {
      const inp = document.getElementById('aiChatMsgInput');
      return {
        activeId: document.activeElement && document.activeElement.id,
        value: inp.value,
        blurCount: window._blurCount
      };
    });
    assert.equal(typingState.activeId, 'aiChatMsgInput', 'AI reply completion must NEVER steal focus from #aiChatMsgInput');
    assert.equal(typingState.value, '我正在打第二条', 'draft being typed must stay intact');
    assert.equal(typingState.blurCount, 0, 'blur must never be triggered on #aiChatMsgInput when AI finishes');
    assert.deepEqual(f.errors, []);
  } finally {
    await f.close();
  }
});

test('concurrent non-interrupting sending: Message 2 does not abort Turn 1, both finish out-of-order, and Stop cancels all when empty', { timeout: 45000 }, async () => {
  const f = await aiPolishFixture({ theme: 'dark', viewport: { width: 390, height: 844 } });
  const p = f.page;
  try {
    // 1. Send Message 1
    await p.locator('#aiChatMsgInput').fill('帮我查一下今天天气');
    await p.locator('#aiChatSendBtn').click();
    await p.waitForFunction(() => aiPolish.streams.length === 1);

    // When input is empty during streaming, Pause button stays hidden and Send button remains visible (2026-12-07 user decision)
    const emptyLayer = await p.evaluate(() => ({
      pauseDisplay: getComputedStyle(document.getElementById('aiChatPauseBtn')).display,
      sendPtr: getComputedStyle(document.getElementById('aiChatSendBtn')).pointerEvents,
      sendOpacity: Number(getComputedStyle(document.getElementById('aiChatSendBtn')).opacity),
      isSending: document.querySelector('.ai-dm-composer-pill').classList.contains('is-sending'),
      hasInput: document.querySelector('.ai-dm-composer-pill').classList.contains('has-input')
    }));
    assert.equal(emptyLayer.pauseDisplay, 'none');
    assert.equal(emptyLayer.isSending, true);
    assert.equal(emptyLayer.sendPtr, 'auto');
    assert.ok(emptyLayer.sendOpacity > 0.4, 'Send button stays visible during reply instead of Pause');
    assert.equal(emptyLayer.hasInput, false);

    // 2. Immediately type Message 2: Send button lights up full opacity so 1 tap sends without interrupting Turn 1
    await p.locator('#aiChatMsgInput').fill('顺便给我讲个冷笑话');
    const filledLayer = await p.evaluate(() => ({
      hasInput: document.querySelector('.ai-dm-composer-pill').classList.contains('has-input'),
      pauseDisplay: getComputedStyle(document.getElementById('aiChatPauseBtn')).display,
      sendOpacity: Number(getComputedStyle(document.getElementById('aiChatSendBtn')).opacity),
      sendPtr: getComputedStyle(document.getElementById('aiChatSendBtn')).pointerEvents
    }));
    assert.equal(filledLayer.hasInput, true);
    assert.equal(filledLayer.pauseDisplay, 'none');
    assert.ok(filledLayer.sendOpacity > 0.8, 'Send button reaches full opacity when typing, got ' + filledLayer.sendOpacity);
    assert.equal(filledLayer.sendPtr, 'auto');

    await p.locator('#aiChatSendBtn').click();
    await p.waitForFunction(() => aiPolish.streams.length === 2);

    // Assert Turn 1 was NOT aborted and BOTH streams are generating concurrently
    const midState = await p.evaluate(() => ({
      turn1Aborted: !!(aiPolish.streams[0].signal && aiPolish.streams[0].signal.aborted) || aiPolish.streams[0].cancelled,
      turn2Aborted: !!(aiPolish.streams[1].signal && aiPolish.streams[1].signal.aborted) || aiPolish.streams[1].cancelled,
      generatingCount: document.querySelectorAll('.ai-msg.generating').length,
      sameConv: aiPolish.streams[0].body.conversation_id === aiPolish.streams[1].body.conversation_id
    }));
    assert.equal(midState.turn1Aborted, false, 'sending Message 2 must NOT abort Turn 1');
    assert.equal(midState.turn2Aborted, false);
    assert.equal(midState.generatingCount, 2, 'both Turn 1 and Turn 2 generate concurrently');
    assert.equal(midState.sameConv, true, 'both rapid turns share the same conversation_id');

    // Finish Turn 2 FIRST (out-of-order), verify Turn 1 STILL stays generating and composer stays in sending state
    await p.evaluate(() => {
      const enc = new TextEncoder();
      aiPolish.streams[1].controller.enqueue(enc.encode('data: ' + JSON.stringify({ type: 'content', text: '企鹅为什么不吃西瓜？' }) + '\n\n'));
      aiPolish.streams[1].controller.enqueue(enc.encode('data: ' + JSON.stringify({ type: 'done', content: '企鹅为什么不吃西瓜？', complete: true, saved: true, conversation_id: 'POLISH01' }) + '\n\n'));
      aiPolish.streams[1].controller.close();
    });
    await p.waitForFunction(() => document.querySelectorAll('.ai-msg.generating').length === 1);
    const afterTurn2 = await p.evaluate(() => ({
      pauseHidden: getComputedStyle(document.getElementById('aiChatPauseBtn')).display === 'none',
      isSending: document.querySelector('.ai-dm-composer-pill').classList.contains('is-sending'),
      turn1StillAlive: !(aiPolish.streams[0].signal && aiPolish.streams[0].signal.aborted)
    }));
    assert.equal(afterTurn2.pauseHidden, true, 'Pause button remains hidden while Turn 1 is still running');
    assert.equal(afterTurn2.isSending, true, 'Composer retains sending state while Turn 1 is still running');
    assert.equal(afterTurn2.turn1StillAlive, true);

    // Finish Turn 1 and verify both answers landed cleanly in their own bubbles
    await p.evaluate(() => {
      const enc = new TextEncoder();
      aiPolish.streams[0].controller.enqueue(enc.encode('data: ' + JSON.stringify({ type: 'content', text: '今天晴转多云，22°C。' }) + '\n\n'));
      aiPolish.streams[0].controller.enqueue(enc.encode('data: ' + JSON.stringify({ type: 'done', content: '今天晴转多云，22°C。', complete: true, saved: true, conversation_id: 'POLISH01' }) + '\n\n'));
      aiPolish.streams[0].controller.close();
    });
    await p.waitForFunction(() => !document.querySelector('.ai-msg.generating'));

    const bubbles = await p.evaluate(() =>
      Array.from(document.querySelectorAll('.ai-msg.assistant .ai-msg-bubble')).map(b => b.textContent.trim())
    );
    assert.deepEqual(bubbles, ['今天晴转多云，22°C。', '企鹅为什么不吃西瓜？']);

    // Verify programmatic abort still cancels ALL concurrent streams cleanly
    await p.locator('#aiChatMsgInput').fill('并发停止测试A');
    await p.locator('#aiChatSendBtn').click();
    await p.waitForFunction(() => aiPolish.streams.length === 3);
    await p.locator('#aiChatMsgInput').fill('并发停止测试B');
    await p.locator('#aiChatSendBtn').click();
    await p.waitForFunction(() => aiPolish.streams.length === 4);
    await p.evaluate(() => document.getElementById('aiChatPauseBtn').click());
    await p.waitForFunction(() => aiPolish.streams[2].signal.aborted && aiPolish.streams[3].signal.aborted && !document.querySelector('.ai-msg.generating'));
    assert.deepEqual(f.errors, []);
  } finally {
    await f.close();
  }
});

test('Muse multi-bubble cadence, autonomous proactive reply, and live background tracking push work cleanly', { timeout: 45000 }, async () => {
  const f = await aiPolishFixture({ theme: 'light', viewport: { width: 390, height: 844 } });
  const p = f.page;
  try {
    // 1. Verify + menu has autonomous toggle BEFORE Pro (preserving Pro-last contract)
    await p.locator('#aiPlusBtn').click();
    await p.waitForSelector('#aiPlusPanelShell.open');
    const toggleCheck = await p.evaluate(() => {
      const sec = document.querySelector('.ai-dm-group--secondary');
      const rows = Array.from(sec.querySelectorAll(':scope > .ai-panel-row'));
      const autoBtn = document.getElementById('aiAutonomousToggle');
      return {
        hasAutoBtn: !!autoBtn,
        checked: autoBtn ? autoBtn.getAttribute('aria-checked') : '',
        lastId: rows.length ? rows[rows.length - 1].id : ''
      };
    });
    assert.equal(toggleCheck.hasAutoBtn, true);
    assert.equal(toggleCheck.checked, 'true', 'autonomous mode defaults to ON');
    assert.equal(toggleCheck.lastId, 'aiProOpenBtn', '开通 Pro stays last in secondary group');

    // Switch thinking to off to test Muse multi-bubble casual cadence
    await p.locator('[data-action="open-think"]').click();
    await p.locator('#aiSelectPopup button', { hasText: '关闭' }).first().click();

    // Install mock responses for /chat/proactive and background-synced /chat/history
    await p.evaluate(() => {
      const origFetch = window.fetch;
      window._bgTrackedReady = false;
      window.fetch = async (url, init) => {
        const u = new URL(url, location.href);
        if (u.pathname.endsWith('/chat/proactive')) {
          return new Response(JSON.stringify({
            ok: true,
            should_reply: true,
            message: {
              id: 'pro_901',
              role: 'assistant',
              content: '对了，刚才说要盯的发布会我记着呢，有新动静我就发给你。',
              created_at: new Date().toISOString(),
              conversation_id: 'POLISH01',
              autonomous: true,
              proactive_trigger: 'idle'
            }
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (u.pathname.endsWith('/chat/history') && window._bgTrackedReady) {
          return new Response(JSON.stringify({
            ok: true,
            conversation_id: 'POLISH01',
            has_more: false,
            messages: [
              {
                id: 'sched_501',
                role: 'assistant',
                content: '自动跟踪播报：目标新闻刚刚发布了最新进展。',
                created_at: new Date(Date.now() + 5000).toISOString(),
                conversation_id: 'POLISH01',
                scheduled_task_id: 'task_42',
                scheduled_title: '发布会盯盘'
              }
            ]
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return origFetch(url, init);
      };
    });

    // 2. Casual 2-paragraph thinking-off reply cascades into 2 Muse bubbles while keeping fullCopyText
    await p.locator('#aiChatMsgInput').fill('帮我盯着明天的发布会');
    await p.locator('#aiChatSendBtn').click();
    await p.waitForFunction(() => aiPolish.streams.length === 1);
    await p.evaluate(() => {
      const reply = '好呀，我已经记下了～\n\n一有发布会的新动态我就第一时间发给你。';
      aiPolishEmit({ type: 'content', text: reply });
      aiPolishEmit({ type: 'done', content: reply, thinking_mode: 'off', complete: true, saved: true, conversation_id: 'POLISH01' });
      aiPolish.streams[0].controller.close();
    });
    await p.waitForFunction(() => document.querySelectorAll('.ai-msg.assistant .ai-msg-bubble').length === 2);
    const cascadeCheck = await p.evaluate(() => {
      const msg = document.querySelector('.ai-msg.assistant');
      const bs = Array.from(msg.querySelectorAll('.ai-msg-bubble')).map(b => b.textContent.trim());
      return { bubbles: bs, fullCopyText: msg.dataset.fullCopyText || '' };
    });
    assert.deepEqual(cascadeCheck.bubbles, ['好呀，我已经记下了～', '一有发布会的新动态我就第一时间发给你。']);
    assert.match(cascadeCheck.fullCopyText, /好呀，我已经记下了～[\s\S]+一有发布会的新动态/);

    // 3. Trigger Muse autonomous follow-up check -> renders autonomous bubble with badge without stealing focus
    await p.evaluate(() => document.getElementById('aiChatMsgInput').focus());
    const didPro = await p.evaluate(() => window.__xtjAiAgent.triggerAutonomousCheck('idle'));
    assert.equal(didPro, true, 'autonomous follow-up succeeded');
    const proState = await p.evaluate(() => {
      const badges = Array.from(document.querySelectorAll('.ai-msg.assistant .ai-msg-muse-badge')).map(n => n.textContent.trim());
      return {
        badges,
        activeId: document.activeElement && document.activeElement.id,
        allText: document.getElementById('panelAiChat').textContent
      };
    });
    assert.ok(proState.badges.includes('自主回复'), 'autonomous reply renders 自主回复 badge');
    assert.match(proState.allText, /刚才说要盯的发布会我记着呢/);
    assert.equal(proState.activeId, 'aiChatMsgInput', 'autonomous reply does not steal composer focus');

    // 4. Trigger live background sync -> scheduled tracking update pops directly into chat with 自动跟踪 badge
    await p.evaluate(() => { window._bgTrackedReady = true; });
    const addedCount = await p.evaluate(() => window.__xtjAiAgent.syncBackgroundMessages());
    assert.equal(addedCount, 1, 'live background sync appends 1 newly completed tracked update');
    const trackedState = await p.evaluate(() => {
      const trackedBadge = document.querySelector('.ai-msg.assistant .ai-msg-muse-badge.is-tracked');
      return {
        badgeText: trackedBadge ? trackedBadge.textContent.trim() : '',
        allText: document.getElementById('panelAiChat').textContent
      };
    });
    assert.match(trackedState.badgeText, /自动跟踪.*发布会盯盘/);
    assert.match(trackedState.allText, /目标新闻刚刚发布了最新进展/);
    assert.deepEqual(f.errors, []);
  } finally {
    await f.close();
  }
});
