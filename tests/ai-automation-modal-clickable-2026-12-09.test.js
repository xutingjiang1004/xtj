/**
 * 回归测试（2026-12-09）：小猫AI「自动化」弹窗点任何按钮都无响应 / 像整页卡死。
 *
 * 根因：焦点管理器 core-parts/07-final-overrides.js 的 visible() 对带
 *   data-xtj-ai-modal 的弹窗以 is-ready 类判定"是否可见"；不可见就给它设
 *   inert=true，导致内部所有按钮点不了，且 body MutationObserver 反复刷新
 *   这个状态，表现为"整个页面卡死"。openAutomationPanel 漏加 is-ready，
 *   而其它同类弹窗都加了。
 *
 * 本测试用真实浏览器 fixture 打开自动化弹窗，验证：
 *   1. modal 带 is-ready、inert=false；
 *   2. 点「新建定时任务」能展开表单（按钮可点击、事件生效）；
 *   3. 点关闭 × 能关闭弹窗。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { aiPolishFixture } = require('./helpers/ai-polish-fixture');

test('automation modal is interactive: is-ready set, not inert, buttons work', { timeout: 60000 }, async t => {
  const f = await aiPolishFixture({});
  t.after(() => f.close());
  const p = f.page;

  await p.evaluate(() => __xtjOpenAiChat());
  await p.waitForSelector('#aiChatMsgInput');

  // 打开加号面板 → 点自动化
  await p.locator('.ai-plus-btn').click();
  await p.locator('#aiPlusPanelShell [data-action="automation"]').click();
  await p.locator('#aiAutomationModal').waitFor();
  await p.waitForFunction(() => document.getElementById('aiAutomationModal').classList.contains('is-ready'));

  const state = await p.evaluate(() => {
    const m = document.getElementById('aiAutomationModal');
    return {
      isReady: m.classList.contains('is-ready'),
      inert: m.inert,
      ariaHidden: m.getAttribute('aria-hidden'),
      buttonsInert: Array.from(m.querySelectorAll('button')).some(b => !!b.closest('[inert]')),
    };
  });
  assert.equal(state.isReady, true, 'modal must carry is-ready');
  assert.equal(state.inert, false, 'modal must NOT be inert (else every button is unclickable)');
  assert.equal(state.buttonsInert, false, 'no button inside the modal may be under an inert ancestor');

  // 点「新建定时任务」→ 表单从 hidden 变可见，证明点击事件真的生效
  const beforeHidden = await p.locator('#aiAutoForm').evaluate(el => el.hidden);
  await p.locator('#aiAutoNewBtn').click();
  const afterHidden = await p.locator('#aiAutoForm').evaluate(el => el.hidden);
  assert.equal(beforeHidden, true, 'form starts hidden');
  assert.equal(afterHidden, false, 'clicking 新建定时任务 must reveal the form');

  // 点关闭 × → 弹窗移除，证明关闭按钮可点击
  await p.locator('#aiAutomationModal .ai-auto-close').click();
  await p.waitForFunction(() => !document.getElementById('aiAutomationModal'));
  assert.equal(await p.locator('#aiAutomationModal').count(), 0, 'close button must dismiss the modal');
  assert.deepEqual(f.errors, [], 'no page errors');
});
