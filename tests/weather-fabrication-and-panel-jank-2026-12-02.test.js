'use strict';
// 2026-12-02 回归契约（第二轮修订）。
//   A) 天气查询失败时服务端必须注入"不得编造"的强制提示（用户截图实证：问福州天气先编 18.4℃/98%）。
//   B) 【防回归】2026-12-02 首版曾错误地把"掉帧"归因为输入栏毛玻璃，动画期间用
//      .is-panel-morphing 关掉 backdrop-filter，并把唯一可靠的 fetchAiQuota(true)
//      改成可被 closePanel 取消的 300ms 延迟定时器，结果导致：
//        - 用户明确反对的"毛玻璃被关掉"；
//        - 面板里"5小时 / 本周 / 网页搜索"永远停在"加载中…"。
//      该错误修复已完整回滚。此处固化为防回归契约：毛玻璃常驻不可关、
//      额度强制刷新必须同步发起且不可被延迟/取消。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const serverSrc = fs.readFileSync(path.join(root, 'render-api', 'server.js'), 'utf8');
const agentSrc = fs.readFileSync(path.join(root, 'js', 'ai-agent.js'), 'utf8');
const agentCss = fs.readFileSync(path.join(root, 'css', 'ai-agent.css'), 'utf8');
const agentMin = fs.readFileSync(path.join(root, 'js', 'ai-agent.min.js'), 'utf8');
const cssMin = fs.readFileSync(path.join(root, 'css', 'ai-agent.min.css'), 'utf8');

// ---------- A. 天气反瞎编 ----------
test('天气查询失败时注入强制"禁止编造"提示（user 消息之后紧邻）', () => {
  const i = serverSrc.indexOf('if (weatherResult) {');
  assert.ok(i > 0, '必须存在 weatherResult 注入块');
  const block = serverSrc.slice(i, i + 1400);
  assert.match(block, /else if \(isWeatherQuery && !aborted\)/, '天气查询失败必须走兜底分支');
  assert.match(block, /绝对禁止编造或凭记忆说出/, '必须明确禁止编造');
  assert.match(block, /不得声称/, '必须禁止声称已查询/已联网');
  assert.match(block, /没能获取到实时天气数据/, '必须如实说明无法获取');
  assert.match(block, /messages\.push\(\{ role: 'system'/);
});

test('天气反瞎编提示不能误伤非天气查询', () => {
  const i = serverSrc.indexOf('if (weatherResult) {');
  const block = serverSrc.slice(i, i + 1400);
  assert.match(block, /else if \(isWeatherQuery && !aborted\)/);
});

// ---------- B. 防回归：毛玻璃常驻、额度立即加载 ----------
test('输入栏毛玻璃常驻，源码与 min.css 均不得被移除', () => {
  assert.match(agentCss, /backdrop-filter:\s*blur\(32px\)\s*saturate\(190%\)/, '源码必须保留常驻毛玻璃');
  assert.match(cssMin, /blur\(32px\)/, 'min.css 必须保留常驻毛玻璃');
});

test('禁止再出现"动画期间关闭毛玻璃"的 helper / class（首版错误修复已回滚）', () => {
  assert.doesNotMatch(agentSrc, /is-panel-morphing/, 'ai-agent.js 不得再出现降级 class');
  assert.doesNotMatch(agentSrc, /suspendComposerBlur/, 'ai-agent.js 不得再出现毛玻璃降级 helper');
  assert.doesNotMatch(agentCss, /is-panel-morphing/, 'ai-agent.css 不得再出现降级规则');
  assert.doesNotMatch(agentMin, /is-panel-morphing/, 'ai-agent.min.js 不得含降级逻辑');
  assert.doesNotMatch(cssMin, /is-panel-morphing/, 'ai-agent.min.css 不得含降级规则');
});

test('openPanel 必须同步发起强制额度刷新 fetchAiQuota(true)', () => {
  const open = agentSrc.slice(agentSrc.indexOf('function openPanel()'), agentSrc.indexOf('function closePanel('));
  assert.match(open, /^\s*fetchAiQuota\(true\);/m, 'openPanel 必须立即同步拉取最新额度');
  assert.doesNotMatch(open, /_quotaRefreshTimer/, '不得用延迟定时器替代强制刷新');
  assert.doesNotMatch(open, /setTimeout\([\s\S]{0,120}fetchAiQuota/, '不得把额度刷新延后到动画结束');
});

test('closePanel 不得取消挂起的额度刷新（否则面板永远"加载中…"）', () => {
  const close = agentSrc.slice(agentSrc.indexOf('function closePanel('), agentSrc.indexOf('function closePanel(') + 900);
  assert.doesNotMatch(close, /_quotaRefreshTimer/, 'closePanel 不得取消额度刷新');
  assert.doesNotMatch(agentSrc, /_quotaRefreshTimer/, '整个 ai-agent.js 不得残留延迟刷新定时器');
});

test('min 资源与 index.html 指纹同步（build 产物不含降级逻辑）', () => {
  assert.doesNotMatch(agentMin, /is-panel-morphing/);
  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const m = indexHtml.match(/meta name="xtj-module-ai-script" content="js\/ai-agent\.min\.js\?v=([a-f0-9]+)"/);
  assert.ok(m, 'index.html 必须含 ai-agent.min.js 指纹');
  assert.match(m[1], /^[a-f0-9]{10}$/, '指纹必须为构建生成的 10 位哈希');
});
