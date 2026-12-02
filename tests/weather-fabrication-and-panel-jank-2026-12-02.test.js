'use strict';
// 2026-12-02 两项修复的回归契约：
//   A) 天气查询失败时服务端必须注入"不得编造"的强制提示（用户截图实证：问福州天气先编 18.4℃/98%）；
//   B) 加号面板开合动画期间降级输入栏毛玻璃 + 额度刷新移出动画关键帧（用户反馈：打开/关闭掉帧卡顿）。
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
  // 定位 weatherResult 注入块
  const i = serverSrc.indexOf('if (weatherResult) {');
  assert.ok(i > 0, '必须存在 weatherResult 注入块');
  const block = serverSrc.slice(i, i + 1400);
  // 必须有 else 分支，且仅在 isWeatherQuery 时触发
  assert.match(block, /else if \(isWeatherQuery && !aborted\)/, '天气查询失败必须走兜底分支');
  // 兜底文案必须同时覆盖：禁止编造具体数值 + 不得声称已查询 + 如实说明无法获取
  assert.match(block, /绝对禁止编造或凭记忆说出/, '必须明确禁止编造');
  assert.match(block, /不得声称/, '必须禁止声称已查询/已联网');
  assert.match(block, /没能获取到实时天气数据/, '必须如实说明无法获取');
  // role 必须是 system（紧邻用户问题、优先级高于被长上下文稀释的通用铁律）
  assert.match(block, /messages\.push\(\{ role: 'system'/);
});

test('天气反瞎编提示不能误伤非天气查询', () => {
  const i = serverSrc.indexOf('if (weatherResult) {');
  const block = serverSrc.slice(i, i + 1400);
  // 兜底分支必须由 isWeatherQuery 守卫，普通问题不注入
  assert.match(block, /else if \(isWeatherQuery && !aborted\)/);
});

// ---------- B. 面板开合掉帧 ----------
test('存在输入栏毛玻璃临时降级 helper 与 CSS 规则', () => {
  assert.match(agentSrc, /function suspendComposerBlur\(/, '必须有毛玻璃降级 helper');
  assert.match(agentSrc, /classList\.add\('is-panel-morphing'\)/, 'helper 必须加降级 class');
  assert.match(agentSrc, /classList\.remove\('is-panel-morphing'\)/, '动画结束必须移除降级 class');
  assert.match(agentCss, /\.ai-chat-input-bar\.is-panel-morphing[\s\S]{0,120}backdrop-filter:\s*none\s*!important/,
    'CSS 必须在降级期间关闭 backdrop-filter');
});

test('open/close 都在动画降级毛玻璃，关闭时取消挂起的额度刷新', () => {
  const open = agentSrc.slice(agentSrc.indexOf('function openPanel()'), agentSrc.indexOf('function closePanel('));
  assert.match(open, /suspendComposerBlur\(/, '打开面板必须降级毛玻璃');
  const close = agentSrc.slice(agentSrc.indexOf('function closePanel('), agentSrc.indexOf('function closePanel(') + 900);
  assert.match(close, /suspendComposerBlur\(/, '关闭面板必须降级毛玻璃');
  assert.match(close, /_quotaRefreshTimer/, '关闭时必须取消挂起的额度刷新');
});

test('额度刷新移出动画关键帧（独立定时器延迟，不复用 closeTimer）', () => {
  const open = agentSrc.slice(agentSrc.indexOf('function openPanel()'), agentSrc.indexOf('function closePanel('));
  // openPanel 里不得再有裸的 fetchAiQuota(true) 同步调用
  assert.doesNotMatch(open, /^\s*fetchAiQuota\(true\);/m, '不得在动画关键帧同步发起强制额度刷新');
  // 必须用独立定时器延迟
  assert.match(open, /_quotaRefreshTimer = setTimeout/, '必须用独立定时器延迟额度刷新');
  assert.match(open, /fetchAiQuota\(true\)/, '动画结束后仍要拉取最新额度');
});

test('min 资源同步包含两项修复', () => {
  assert.match(agentMin, /is-panel-morphing/, 'ai-agent.min.js 必须含毛玻璃降级');
  assert.match(cssMin, /is-panel-morphing[\s\S]{0,120}backdrop-filter:none!important/, 'ai-agent.min.css 必须含降级规则');
  // index.html 引用的 min.js 指纹必须是最新 build 产物
  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const m = indexHtml.match(/meta name="xtj-module-ai-script" content="js\/ai-agent\.min\.js\?v=([a-f0-9]+)"/);
  assert.ok(m, 'index.html 必须含 ai-agent.min.js 指纹');
  assert.match(m[1], /^[a-f0-9]{10}$/, '指纹必须为构建生成的 10 位哈希');
});
