'use strict';
/**
 * 2026-12-03 小猫 AI 提速、+ 菜单防掉帧、深入研究修复与 Agent 能力升级回归测试
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

const root = path.resolve(__dirname, '..');
const serverSrc = fs.readFileSync(path.join(root, 'render-api', 'server.js'), 'utf8');
const agentSrc = fs.readFileSync(path.join(root, 'js', 'ai-agent.js'), 'utf8');
const assistCss = fs.readFileSync(path.join(root, 'css', 'ai-assistant-features.css'), 'utf8');
const agentCss = fs.readFileSync(path.join(root, 'css', 'ai-agent.css'), 'utf8');
const agentTools = require('../render-api/ai-agent-tools');
const features = require('../render-api/ai-request-features');
const toolRouter = require('../render-api/ai-tool-router');

function loadCallDeepSeek(fetchImpl) {
  const start = serverSrc.indexOf('async function callDeepSeek(messages, options)');
  const end = serverSrc.indexOf('// ===================== M:', start);
  const sandbox = {
    deepSeekPricing: require('../render-api/deepseek-pricing'),
    aiTaskPolicy: require('../render-api/ai-task-policy'),
    fetch: fetchImpl,
    AbortController, DOMException, TextDecoder, process, setTimeout, clearTimeout,
    console: { log() {}, warn() {}, error() {} }
  };
  vm.createContext(sandbox);
  const deps = [
    "var DEEPSEEK_API_KEY = 'test-key';",
    "var DEEPSEEK_API_URL = 'https://api.deepseek.test/chat/completions';",
    "var DEEPSEEK_MODEL_REASONER = 'deepseek-flash';",
    'var DEEPSEEK_TIMEOUT_MS = 5000;',
    'var DEEPSEEK_INPUT_PRICE_PER_1M = 1;',
    'var DEEPSEEK_OUTPUT_PRICE_PER_1M = 2;',
    'var DEEPSEEK_CACHE_HIT_PRICE_PER_1M = 0.02;',
    "var DEEPSEEK_CURRENCY = 'CNY';",
    'function getPreferredDeepSeekModel(m) { return m; }',
    'function normalizeDeepSeekUsageModel(m, f) { return m || f; }',
    'function modelFacingToolResult(r, max) { return r ? JSON.stringify(r).slice(0, Number(max) || 24000) : "{}"; }',
    'async function executeToolCall() { return { ok: true }; }'
  ].join('\n');
  vm.runInContext(deps + '\n' + serverSrc.slice(start, end) + '\nglobalThis.callDeepSeekForTest = callDeepSeek;', sandbox);
  return sandbox.callDeepSeekForTest;
}

test('Chat Completions 在挂载 tools 时也能实时逐包流式推送正文，同时拦截拆分 DSML', async () => {
  let controller;
  const body = new ReadableStream({ start(c) { controller = c; } });
  const encoder = new TextEncoder();
  const chunks = [];
  const callDeepSeek = loadCallDeepSeek(async () => ({ ok: true, body }));
  const pending = callDeepSeek([{ role: 'user', content: '解释量子隧穿' }], {
    model: 'deepseek-v4-pro',
    tools: [{ type: 'function', function: { name: 'lookup', parameters: { type: 'object' } } }],
    onContentChunk: t => chunks.push(t)
  });
  controller.enqueue(encoder.encode('data: ' + JSON.stringify({ choices: [{ delta: { content: '第一句实时到达。' } }] }) + '\n\n'));
  await new Promise(r => setImmediate(r));
  assert.equal(chunks.join(''), '第一句实时到达。', '挂 tools 时普通正文必须立刻流式推送，不能等到整轮结束');
  controller.enqueue(encoder.encode('data: ' + JSON.stringify({ choices: [{ delta: { content: '第二句补充。' }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n'));
  controller.close();
  const result = await pending;
  assert.equal(result.content, '第一句实时到达。第二句补充。');
  assert.equal(chunks.join(''), result.content);
});

test('普通聊天带 work_mode:true + tool_routing:"auto" 时启用工具精简路由，裸 work_mode:true 仍保持全量兼容', async () => {
  const run = async (body) => {
    const mw = features.makeMiddleware({ getAiConfig: async () => ({}), writeSse() {} });
    const req = Object.assign(new EventEmitter(), {
      path: '/api/agent/chat/stream', body, userName: 'alice', accountId: '11111111-1111-4111-8111-111111111111'
    });
    const res = Object.assign(new EventEmitter(), { writableEnded: false, destroyed: false });
    let route;
    await new Promise((resolve, reject) => {
      mw(req, res, () => { try { route = features.current().toolRoute; resolve(); } catch (e) { reject(e); } });
    });
    res.emit('finish');
    return route;
  };
  assert.equal(await run({ message: '你好呀', work_mode: true }), undefined);
  const autoRoute = await run({ message: '你好呀', work_mode: true, tool_routing: 'auto' });
  assert.ok(autoRoute instanceof Set && autoRoute.has('core') && !autoRoute.has('site'));
  const canvasRoute = await run({ message: '帮我做一个交互式番茄钟网页', work_mode: true, tool_routing: 'auto' });
  assert.ok(canvasRoute instanceof Set && canvasRoute.has('agent'));
});

test('render_artifact 校验参数、剥离 <base>、并产出 artifact 卡片且纳入工具路由器', async () => {
  const tools = agentTools.createAgentTools({});
  assert.ok(agentTools.TOOL_NAMES.includes('render_artifact'));
  assert.ok(agentTools.META_TOOL_NAMES.includes('render_artifact'));
  assert.ok(toolRouter.GROUPS.agent.includes('render_artifact'));

  const okHtml = await tools.execute('render_artifact', {
    title: '番茄钟', kind: 'html', description: '交互式倒计时',
    code: '<html><head><base href="https://evil.example"></head><body><h1>Hi</h1></body></html>', height: 480
  }, { userName: 'alice' });
  assert.ok(!okHtml.error);
  assert.equal(okHtml.cards[0].type, 'artifact');
  assert.equal(okHtml.cards[0].data.height, 480);
  assert.doesNotMatch(okHtml.cards[0].data.code, /<base\b/i);

  const badSvg = await tools.execute('render_artifact', { title: '图', kind: 'svg', code: '<div>not svg</div>' }, { userName: 'alice' });
  assert.match(badSvg.error, /<svg>/i);

  const tooBig = await tools.execute('render_artifact', { title: '大', kind: 'markdown', code: 'a'.repeat(120001) }, { userName: 'alice' });
  assert.match(tooBig.error, /过长/);
});

test('+ 菜单脱离毛玻璃输入栏挂载、保留输入栏常驻毛玻璃且不延迟额度拉取', () => {
  assert.match(agentSrc, /root\.appendChild\(panelShell\);/, 'panelShell 必须挂在 root 下，脱离 .ai-chat-input-bar 毛玻璃层');
  assert.doesNotMatch(agentSrc, /inputBar\.appendChild\(panelShell\);/, '不得再把 panelShell 放进毛玻璃 inputBar 内');
  assert.match(assistCss, /#panelAiChat #aiPlusPanelShell\s*\{[^}]*contain:\s*layout style paint/s);
  assert.match(agentCss, /backdrop-filter:\s*blur\(32px\)\s*saturate\(190%\)/);
  const open = agentSrc.slice(agentSrc.indexOf('function openPanel()'), agentSrc.indexOf('function closePanel('));
  assert.match(open, /^\s*fetchAiQuota\(true\);/m);
  assert.match(open, /panelShell\.classList\.add\('is-opening', 'open'\)/);
});

test('深入研究修复：子智能体采集 tool_executor 来源、gapRes 走 researchCallParams、游客历史返回 items[]', () => {
  const subStart = serverSrc.indexOf('async function runResearchSubAgent');
  const subBody = serverSrc.slice(subStart, subStart + 16000);
  assert.match(subBody, /web_tools:\s*subModel === DEEPSEEK_RESPONSES_MODEL \? \['search', 'read_url'\] : null/);
  assert.match(subBody, /tool_executor:\s*async function\(toolCall, toolSignal\)/);
  assert.match(subBody, /addCollectedSource/);

  const flowStart = serverSrc.indexOf('async function runSelfResearchFlow');
  const flowBody = serverSrc.slice(flowStart, flowStart + 25000);
  assert.match(flowBody, /researchCallParams\([\s\S]{0,200}总指挥 · 查漏补缺/);
  assert.match(flowBody, /_frontierSaveChain/);

  const histStart = serverSrc.indexOf("app.get('/api/agent/research/history'");
  const histHead = serverSrc.slice(histStart, histStart + 600);
  assert.match(histHead, /items:\s*\[\],\s*records:\s*\[\]/);
  assert.match(agentSrc, /Array\.isArray\(data\.records\)/);
});

test('前端任务看板原地更新与安全沙箱 HTML 画布（零同源权限 + 严格 CSP）', () => {
  assert.match(agentSrc, /\.ai-tool-card--task_plan\[data-plan-id="/);
  assert.match(agentSrc, /existingBoard\._updateTaskBoard/);
  assert.match(agentSrc, /sandbox:\s*'allow-scripts'/);
  assert.doesNotMatch(agentSrc, /allow-same-origin/);
  assert.match(agentSrc, /connect-src \\?'none\\?'/);
  assert.match(agentSrc, /tool_routing:\s*'auto'/);
});
