'use strict';
// 第二轮审计 点-2 回归：前端绝对超时不得短于服务端允许值。
// 上一轮把前端三处绝对超时从 1800000ms 砍到 300000ms，而服务端
// callDeepSeek 的 TOTAL_TIMEOUT_MS 与 deep-stream 的默认/上限一直是
// 1800000ms，导致超过 5 分钟的正常长思考被前端提前掐断。
// 本测试锁住前后端超时一致：前端三处绝对超时、服务端 TOTAL_TIMEOUT_MS、
// deep-stream 的 timeout_ms 默认/上限必须同为 1800000ms。
// ★ 2026-12-08（审计 02 L1）：第三遍复查确认清单再次要求聊天链路收紧到
//   5 分钟（前端 sharedCtrl + 请求体、服务端 TOTAL_TIMEOUT_MS），推翻点-2。
//   深入研究页自身的 dtFetchTimeoutTimer 与 custom-chat 的 timeout_ms
//   默认/上限仍为 1800000ms（深研总预算 10 分钟），不在本次收紧范围内。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const agentSrc = fs.readFileSync(path.join(root, 'js', 'ai-agent.js'), 'utf8');
const serverSrc = fs.readFileSync(path.join(root, 'render-api', 'server.js'), 'utf8');

test('审计 02 L1: 聊天链路两处绝对超时均为 300000ms，深研页仍为 1800000ms', () => {
  assert.ok(/timeoutMs:\s*300000/.test(agentSrc), 'sharedCtrl timeoutMs 应为 300000');
  assert.ok(/timeout_ms:\s*300000/.test(agentSrc), '请求体 timeout_ms 应为 300000');
  const dtIdx = agentSrc.indexOf('dtFetchTimeoutTimer = setTimeout(');
  assert.ok(dtIdx >= 0, '应有 dtFetchTimeoutTimer');
  assert.ok(agentSrc.slice(dtIdx, dtIdx + 400).includes('}, 1800000);'), '深页绝对超时应为 1800000');
});

test('审计 02 L1: 服务端 TOTAL_TIMEOUT_MS 为 300000ms，deep-stream 上限仍为 1800000ms', () => {
  assert.ok(/var TOTAL_TIMEOUT_MS = 300000/.test(serverSrc), '服务端 TOTAL_TIMEOUT_MS 应为 300000');
  assert.ok(/Math\.min\(Number\(body\.timeout_ms\) \|\| 1800000, 1800000\)/.test(serverSrc),
    'deep-stream 的 timeout_ms 默认/上限应为 1800000');
});

test('01 L3 返工: idle 看门狗常规档比绝对超时严格、深研档与上限对齐，且心跳不刷新', () => {
  const m = agentSrc.match(/var idleThreshold = _receivedAny \? \(_deepStream \? (\d+) : (\d+)\) : (\d+);/);
  assert.ok(m, '应有 idleThreshold 定义');
  assert.equal(m[1], '1800000', '深研档 idle 应与深研绝对上限 1800000 对齐（01 L3）');
  assert.equal(m[2], '300000', '收到数据后普通聊天 idle 应为 300000');
  assert.equal(m[3], '120000', '首包前 idle 应为 120000');
  assert.ok(!agentSrc.includes('_longThinking'), '思考档（high/max）不再单独放宽：_longThinking 应已移除');
  assert.ok(Number(m[2]) < 1800000 && Number(m[3]) < 1800000, '常规 idle 阈值必须小于绝对超时');
  assert.ok(/if \(evt\.type !== 'heartbeat'\) \{\s*_lastDataTime = Date\.now\(\);/.test(agentSrc),
    '心跳事件不得刷新 _lastDataTime');
});
