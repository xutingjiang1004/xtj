'use strict';
/**
 * 2026-12-05 修复回归：后端 /api/dm/send 对并发的同一 client_message_id 返回
 * 409 { code: 'dm_send_in_progress', retryable: true }（上一个请求仍 inflight、马上会写库）。
 * 旧前端 sendDmRequestWithRecovery 只对网络异常重试，把 HTTP 409 当确定失败 →
 * 用户看到"发送失败：这条消息正在发送，请稍后重试（长按该条可重发）"红色气泡（用户截图实证）。
 * 修复：409 dm_send_in_progress 也走等待重试；幂等键相同，前一个请求落库后重发命中幂等成功。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { postBrowserFixture } = require('./helpers/post-browser-fixture');

async function setup(t) {
  const f = await postBrowserFixture({ counts: [1], publicPosts: true });
  t.after(() => f.close());
  const p = f.page;
  p.setDefaultTimeout(15000);
  await p.waitForFunction(() => window._xtjAuthState === 'authenticated');
  await p.route('**/api/chat/**', route => route.fulfill({ json: { ok: true, friends: [], items: [], users: [],
    relationship: { status: 'friends', can_message: true }, state: { status: 'ok', draft_revision: 0 } } }));
  const stored = [];
  const state = { sends: 0 };
  await p.route('**/api/dm/messages?**', route => route.fulfill({ json: { ok: true, data: stored.slice(), has_more: false } }));
  await p.route('**/api/dm/send', async route => {
    state.sends++;
    const body = route.request().postDataJSON();
    const message = { id: '00000000-0000-4000-8000-0000000000' + state.sends, user_name: 'alice', media_type: '__dm__',
      media_url: 'bob', content: body.content, created_at: new Date().toISOString() };
    if (state.sends === 1) {
      // 第一次：上一个同幂等键请求仍 inflight —— 409 retryable
      return route.fulfill({ status: 409, json: { error: '这条消息正在发送，请稍候', code: 'dm_send_in_progress', retryable: true } });
    }
    // 重试：前一个请求已落库，幂等命中成功
    stored.push(message);
    return route.fulfill({ json: { ok: true, message, idempotent: true } });
  });
  await p.evaluate(() => openChat('bob'));
  return { p, f, state };
}

test('409 dm_send_in_progress is retried instead of showing a failed bubble', { timeout: 40000 }, async t => {
  const { p, f, state } = await setup(t);
  await p.locator('#dockChatInput').fill('稍后重试');
  await p.evaluate(() => { sendDockChatMessage(); });
  await p.waitForFunction(() => document.querySelector('#dockChatMessages [data-message-id]') && !document.querySelector('#dockChatMessages .pending'), null, { timeout: 20000 });
  assert.equal(state.sends, 2, '409 must trigger exactly one retry');
  assert.equal(await p.locator('#dockChatMessages .chat-msg', { hasText: '稍后重试' }).count(), 1);
  assert.equal(await p.evaluate(() => document.body.textContent.includes('发送失败')), false, 'no failed bubble after 409 retry');
  assert.deepEqual(f.errors.filter(e => !/ERR_|Failed to load resource|409/i.test(e)), []);
});
