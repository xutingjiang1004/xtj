'use strict';
// 自定义模型 Gradio 客户端测试（mock 全局 fetch，不联网）。
// 跑法：node --test tests/cat-custom-model-runtime.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const mod = require('../render-api/cat-custom-model');

const BASE = 'https://xutingjiang1004-xtj-cat-vl.hf.space';

// 把字符串分片拼成一条 SSE 流（模拟网络分片到达）。
function sseResponse(chunks) {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    start(c) { for (const ch of chunks) c.enqueue(enc.encode(ch)); c.close(); }
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

// mock 一个能走通 Gradio 两步协议的 fetch：POST 返回 event_id，GET 返回 SSE。
// opts.postStatus：让 POST 返回指定错误码；chunks：GET 返回的 SSE 分片。
function gradioMock(chunks, opts) {
  opts = opts || {};
  return async (url, init) => {
    if (init.method === 'POST') {
      if (opts.postStatus && opts.postStatus >= 400) return new Response('err', { status: opts.postStatus });
      return new Response(JSON.stringify({ event_id: 'evt-1' }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return sseResponse(chunks);
  };
}

function mockFetch(handler) {
  const orig = global.fetch;
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push({ url: String(url), init: init || {} });
    return handler(String(url), init || {}, calls);
  };
  return { calls, restore() { global.fetch = orig; } };
}

// 临时改环境变量，跑完恢复（模块每次调用时才读环境变量，所以这样隔离是安全的）。
async function withEnv(patch, fn) {
  const saved = {};
  for (const k of Object.keys(patch)) {
    saved[k] = process.env[k];
    if (patch[k] === undefined) delete process.env[k];
    else process.env[k] = patch[k];
  }
  try { return await fn(); } finally {
    for (const k of Object.keys(patch)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

const ENV = { CAT_CUSTOM_MODEL_URL: BASE, CAT_CUSTOM_MODEL_TOKEN: 'tok-1', CAT_CUSTOM_MODEL_TIMEOUT_MS: undefined };

test('成功：POST 拿 event_id，GET 等 complete，返回回复', async () => {
  await withEnv(ENV, async () => {
    const m = mockFetch(gradioMock(['event: complete\ndata: ["小猫来了"]\n\n']));
    try {
      const reply = await mod.callCatCustomModel([{ role: 'user', content: '你好' }]);
      assert.equal(reply, '小猫来了');
      assert.equal(m.calls.length, 2);
      assert.equal(m.calls[0].url, BASE + '/gradio_api/call/chat');
      assert.equal(m.calls[0].init.method, 'POST');
      assert.equal(m.calls[0].init.headers.Authorization, 'Bearer tok-1');
      const body = JSON.parse(m.calls[0].init.body);
      assert.deepEqual(JSON.parse(body.data[0]), [{ role: 'user', content: '你好' }]);
      assert.equal(m.calls[1].url, BASE + '/gradio_api/call/chat/evt-1');
      assert.equal(m.calls[1].init.headers.Authorization, 'Bearer tok-1');
    } finally { m.restore(); }
  });
});

test('complete 的 data 是对象形态 { data: [...] } 也能取到回复', async () => {
  await withEnv(ENV, async () => {
    const m = mockFetch(gradioMock(['event: complete\ndata: {"data":["对象形态"]}\n\n']));
    try {
      assert.equal(await mod.callCatCustomModel([{ role: 'user', content: 'hi' }]), '对象形态');
    } finally { m.restore(); }
  });
});

test('complete 的 data 是对象形态 { output: { data: [...] } } 也能取到回复', async () => {
  await withEnv(ENV, async () => {
    const m = mockFetch(gradioMock(['event: complete\ndata: {"output":{"data":["输出形态"]}}\n\n']));
    try {
      assert.equal(await mod.callCatCustomModel([{ role: 'user', content: 'hi' }]), '输出形态');
    } finally { m.restore(); }
  });
});

test('分片到达：事件名和 data 被拦腰切断也能拼出来，generating 事件忽略', async () => {
  await withEnv(ENV, async () => {
    const m = mockFetch(gradioMock([
      'event: generating\ndata: [null]\n\n',
      'event: comp',
      'lete\ndata: ["分',
      '片到达"]\n\n'
    ]));
    try {
      assert.equal(await mod.callCatCustomModel([{ role: 'user', content: 'hi' }]), '分片到达');
    } finally { m.restore(); }
  });
});

test('POST 返回 500：抛错（调用方回落 DeepSeek）', async () => {
  await withEnv(ENV, async () => {
    const m = mockFetch(gradioMock([], { postStatus: 500 }));
    try {
      await assert.rejects(mod.callCatCustomModel([{ role: 'user', content: 'hi' }]), /HTTP 500/);
    } finally { m.restore(); }
  });
});

test('error 事件：抛错', async () => {
  await withEnv(ENV, async () => {
    const m = mockFetch(gradioMock(['event: error\ndata: "quota exceeded"\n\n']));
    try {
      await assert.rejects(mod.callCatCustomModel([{ role: 'user', content: 'hi' }]), /error 事件/);
    } finally { m.restore(); }
  });
});

test('空回复：抛错', async () => {
  await withEnv(ENV, async () => {
    const m = mockFetch(gradioMock(['event: complete\ndata: ["   "]\n\n']));
    try {
      await assert.rejects(mod.callCatCustomModel([{ role: 'user', content: 'hi' }]), /空回复/);
    } finally { m.restore(); }
  });
});

test('超时：fetch 一直不返回，到时抛超时错', async () => {
  await withEnv({ CAT_CUSTOM_MODEL_URL: BASE, CAT_CUSTOM_MODEL_TOKEN: 'tok-1', CAT_CUSTOM_MODEL_TIMEOUT_MS: '200' }, async () => {
    const orig = global.fetch;
    // 模拟真实 fetch 的 abort 行为：signal 触发时以 AbortError 拒绝。
    global.fetch = (url, init) => new Promise((resolve, reject) => {
      const sig = init && init.signal;
      if (sig) sig.addEventListener('abort', () => { const e = new Error('The operation was aborted.'); e.name = 'AbortError'; reject(e); }, { once: true });
    });
    try {
      await assert.rejects(mod.callCatCustomModel([{ role: 'user', content: 'hi' }]), /超时/);
    } finally { global.fetch = orig; }
  });
});

test('没配 URL：直接抛错，而且一次 fetch 都不发', async () => {
  await withEnv({ CAT_CUSTOM_MODEL_URL: undefined, CAT_CUSTOM_MODEL_TOKEN: undefined }, async () => {
    const orig = global.fetch;
    let called = 0;
    global.fetch = async () => { called++; throw new Error('should not fetch'); };
    try {
      await assert.rejects(mod.callCatCustomModel([{ role: 'user', content: 'hi' }]), /未配置/);
      assert.equal(called, 0);
    } finally { global.fetch = orig; }
  });
});

test('URL 末尾斜杠会被去掉；没配 token 就不带 Authorization；开关只认 true', async () => {
  await withEnv({ CAT_CUSTOM_MODEL_ENABLED: 'true' }, async () => { assert.equal(mod.isCatCustomModelEnabled(), true); });
  await withEnv({ CAT_CUSTOM_MODEL_ENABLED: '1' }, async () => { assert.equal(mod.isCatCustomModelEnabled(), false); });
  await withEnv({ CAT_CUSTOM_MODEL_ENABLED: 'TRUE' }, async () => { assert.equal(mod.isCatCustomModelEnabled(), false); });
  await withEnv({ CAT_CUSTOM_MODEL_ENABLED: undefined }, async () => { assert.equal(mod.isCatCustomModelEnabled(), false); });
  await withEnv({ CAT_CUSTOM_MODEL_URL: BASE + '///', CAT_CUSTOM_MODEL_TOKEN: undefined }, async () => {
    const m = mockFetch(gradioMock(['event: complete\ndata: ["ok"]\n\n']));
    try {
      assert.equal(await mod.callCatCustomModel([{ role: 'user', content: 'hi' }]), 'ok');
      assert.equal(m.calls[0].url, BASE + '/gradio_api/call/chat');
      assert.equal(m.calls[0].init.headers.Authorization, undefined);
      assert.equal(m.calls[1].url, BASE + '/gradio_api/call/chat/evt-1');
    } finally { m.restore(); }
  });
});

test('小模型上下文：不含工具说明/伪时间 user 消息，最后一条必须是用户问题', () => {
  const msgs = mod.buildCatCustomMessages({
    persona: '你是小猫。',
    styleSummary: '犀利',
    currentDateCN: '2026-12-06 10:00',
    history: [
      { role: 'user', content: '你是谁' },
      { role: 'assistant', content: '我是小猫。' },
      { role: 'system', content: '【当前时间】北京时间：2026-12-05' },
      { role: 'user', content: '【当前时间】北京时间：2026-12-05' }
    ],
    userContent: '?'
  });
  assert.equal(msgs[0].role, 'system');
  assert.match(msgs[0].content, /只回答用户最后一条真实消息/);
  assert.match(msgs[0].content, /2026-12-06/);
  assert.equal(msgs[msgs.length - 1].role, 'user');
  assert.equal(msgs[msgs.length - 1].content, '?');
  assert.ok(!msgs.some(m => m.role === 'user' && /【当前时间】/.test(m.content)));
  assert.ok(msgs.length <= 4);
});

test('提示词泄露识别：内部话术命中，正常回复不命中', () => {
  assert.equal(mod.hasPromptLeak('assistant 不能编造日期，也不会反复调用工具查。'), true);
  assert.equal(mod.hasPromptLeak('【当前时间】北京时间：2026-12-05'), true);
  assert.equal(mod.hasPromptLeak('今天福州 20 度，挺舒服。'), false);
});

test('熔断：失败后不再选中自定义模型，成功后恢复', async () => {
  await withEnv({ CAT_CUSTOM_MODEL_ENABLED: 'true', CAT_CUSTOM_MODEL_COOLDOWN_MS: '5000' }, async () => {
    mod.resetCircuit();
    assert.equal(mod.isCatCustomModelAvailable(), true);
    mod.noteFailure(new Error('space down'));
    assert.equal(mod.isCatCustomModelAvailable(), false);
    assert.equal(mod.getCircuitState().open, true);
    mod.noteSuccess();
    assert.equal(mod.isCatCustomModelAvailable(), true);
  });
});

test('服务端时间/天气资料必须以 system 追加，不能伪装成新的 user 提问', () => {
  const server = fs.readFileSync('render-api/server.js', 'utf8');
  assert.match(server, /messages\.push\(\{ role: 'system', content: timeContext \}\)/);
  assert.match(server, /messages\.push\(\{ role: 'system', content: weatherResult \}\)/);
  assert.doesNotMatch(server, /messages\.push\(\{ role: 'user', content: timeContext \}\)/);
  assert.doesNotMatch(server, /messages\.push\(\{ role: 'user', content: weatherResult \}\)/);
  assert.match(server, /catCustomModel\.buildCatCustomMessages\(/);
});

test('needsToolsForCatCustomModel 不误伤普通聊天与长句，只放行真实工具任务回退 DeepSeek', () => {
  assert.equal(mod.needsToolsForCatCustomModel({ message: '你是什么模型？' }), false);
  assert.equal(mod.needsToolsForCatCustomModel({ message: '我怀疑你是假的，真的假的？' }), false);
  assert.equal(mod.needsToolsForCatCustomModel({ message: '我的心情有点差，讲个笑话吧' }), false);
  assert.equal(mod.needsToolsForCatCustomModel({ message: '不对啊，你刚才说的那个观点我觉得很有意思，咱们继续顺着这个话题多聊几句吧，顺便说说你对这件事的看法。' }), false);
  assert.equal(mod.needsToolsForCatCustomModel({ message: '帮我查一下今天福州天气' }), true);
  assert.equal(mod.needsToolsForCatCustomModel({ message: '查一下我的帖子和评论' }), true);
  assert.equal(mod.needsToolsForCatCustomModel({ message: '帮我打开 https://example.com 看看' }), true);
  assert.equal(mod.needsToolsForCatCustomModel({ message: '你好', hasAttachments: true }), true);
  assert.equal(mod.needsToolsForCatCustomModel({ message: '你好', webSearchPref: true }), true);
});

// ★ 2026-12-08（审计 02 M4）：429 识别为额度耗尽，记到次日午夜，当天不再发请求。
test('M4: POST 返回 429 → 额度耗尽，当天直接回落不再请求', async () => {
  await withEnv(ENV, async () => {
    mod.resetCircuit();
    const m = mockFetch(gradioMock([], { postStatus: 429 }));
    try {
      await assert.rejects(mod.callCatCustomModel([{ role: 'user', content: 'hi' }]), (e) => e.code === 'quota_exhausted');
      assert.equal(mod.isCatCustomQuotaExhausted(), true);
      assert.equal(mod.isCatCustomModelAvailable(), false);
      const callsBefore = m.calls.length;
      await assert.rejects(mod.callCatCustomModel([{ role: 'user', content: 'hi' }]), (e) => e.code === 'quota_exhausted');
      assert.equal(m.calls.length, callsBefore, '额度耗尽后不应再发请求');
    } finally { m.restore(); mod.resetCircuit(); }
  });
});

// ★ 2026-12-08（审计 02 M3）：冷启动类失败（503）唤醒重试一次，再失败只短冷却。
test('M3: POST 返回 503 → 重试一次后抛错（共 2 次 POST）', async () => {
  await withEnv(ENV, async () => {
    mod.resetCircuit();
    const m = mockFetch(gradioMock([], { postStatus: 503 }));
    try {
      await assert.rejects(mod.callCatCustomModel([{ role: 'user', content: 'hi' }]), /HTTP 503/);
      assert.equal(m.calls.filter((c) => c.init.method === 'POST').length, 2, '冷启动失败应唤醒重试一次');
      assert.equal(mod.getCircuitState().open, true, '重试失败后应进入短冷却');
    } finally { m.restore(); mod.resetCircuit(); }
  });
});

// ★ 2026-12-08（审计 02 M5）：脏内容连续 2 次触发熔断，单次不触发。
test('M5: 脏内容连续 2 次触发熔断', async () => {
  await withEnv({ CAT_CUSTOM_MODEL_ENABLED: 'true', CAT_CUSTOM_MODEL_COOLDOWN_MS: '5000' }, async () => {
    mod.resetCircuit();
    assert.equal(mod.noteDirtyContent(), false, '第 1 次脏内容不熔断');
    assert.equal(mod.isCatCustomModelAvailable(), true);
    assert.equal(mod.noteDirtyContent(), true, '第 2 次脏内容触发熔断');
    assert.equal(mod.isCatCustomModelAvailable(), false);
    mod.resetCircuit();
  });
});
