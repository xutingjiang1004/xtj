'use strict';

// 2026-12-15 P0 回归：工具上下文对象被误当成 AbortSignal 传进搜索链路。
//
// 线上症状（Render 日志 + 前端思考过程面板）：
//   [SEARCH-PROVIDER-FAIL] DeepSeek externalSignal.addEventListener is not a function
//   [SEARCH-PROVIDER-FAIL] Tavily   externalSignal.addEventListener is not a function
//   ... 每个 provider 都是同一句；tavily_search 另报
//   “The "signals[0]" argument must be an instance of AbortSignal”
//   结果：search_web / tavily_search / read_web_page 全部失败。
//
// 根因：callDeepSeekViaResponses 调用 tool_executor 时第二个参数是**工具上下文对象**
//   { userName, searchConsumed, signal }，而 Chat 路径传的是 AbortSignal。
//   /chat/stream 与深研子智能体的内联 executor 都把它直接当 signal 用，
//   于是 context.signal 变成普通对象，搜索链路里 AbortSignal.any / addEventListener 立刻抛错。
//
// 本测试锁住三层防线：
//   1. 搜索链路自身只接受真正的 AbortSignal，坏对象一律忽略（不再整条链路全挂）；
//   2. 两个内联 tool_executor 能从上下文对象里取出真正的 signal；
//   3. 共享 buildToolExecutor 同样做归一化。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { withSearchProviderTimeout } = require('../render-api/search-providers');
const searchProvidersSrc = fs.readFileSync(path.join(__dirname, '..', 'render-api', 'search-providers.js'), 'utf8');
const serverSrc = fs.readFileSync(path.join(__dirname, '..', 'render-api', 'server.js'), 'utf8');
const deepseekWebSrc = fs.readFileSync(path.join(__dirname, '..', 'render-api', 'deepseek-web.js'), 'utf8');

test('withSearchProviderTimeout：普通对象当 signal 传入时不抛错，provider 照常执行', async () => {
  const bogus = { userName: 'x', searchConsumed: 0, signal: { aborted: false } };
  const result = await withSearchProviderTimeout(async function(signal) {
    return { sawSignal: !!signal };
  }, 500, bogus);
  assert.equal(result.sawSignal, true);
});

test('withSearchProviderTimeout：真 AbortSignal 仍能取消', async () => {
  const ctrl = new AbortController();
  const pending = withSearchProviderTimeout(function() {
    return new Promise(function() {}); // 永不完成，只能靠 abort 结束
  }, 5000, ctrl.signal);
  ctrl.abort();
  await assert.rejects(pending, function(err) { return err && err.name === 'AbortError'; });
});

test('providerSignal：只有形似 AbortSignal 的对象才会进 AbortSignal.any', () => {
  assert.match(searchProvidersSrc, /function isAbortSignalLike\(s\)/);
  assert.match(searchProvidersSrc, /isAbortSignalLike\(options\.signal\) \? options\.signal : null/);
  assert.match(searchProvidersSrc, /isAbortSignalLike\(externalSignal\) \? externalSignal : null/);
});

test('两个内联 tool_executor 能从上下文对象里取真正的 signal', () => {
  // /chat/stream 主链路
  assert.match(
    serverSrc,
    /tool_executor: async function\(toolCall, toolSignal\) \{[\s\S]{0,900}?typeof toolSignal\.addEventListener === 'function'[\s\S]{0,400}?typeof toolSignal\.signal\.addEventListener === 'function'/,
    '主聊天流 executor 必须兼容 AbortSignal 与上下文对象两种入参'
  );
  // 深研子智能体
  assert.match(
    serverSrc,
    /tool_executor: async function\(toolCall, toolSignal\) \{[\s\S]{0,400}?typeof toolSignal\.addEventListener === 'function'[\s\S]{0,300}?typeof toolSignal\.signal\.addEventListener === 'function'/,
    '深研子智能体 executor 同样必须兼容两种入参'
  );
  assert.match(serverSrc, /quotaCtx\.signal = signal\.signal;/, '共享 buildToolExecutor 也要归一化');
});

test('deepseek-web：坏 signal 在入口被丢弃，不会炸在 addEventListener 上', () => {
  assert.match(
    deepseekWebSrc,
    /if \(options\.signal != null && typeof options\.signal\.addEventListener !== 'function'\) options\.signal = null;/
  );
});
