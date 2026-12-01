'use strict';
// 2026-12-01 小猫 AI 计费口径调整回归测试：
// 1. 用户要求「所有费率以及倍率全部改成消耗为两倍，可多扣不可少扣」：
//    普通模型 1×→2×、V4 Pro 3×→6×；DeepSeek 默认单价整体 ×2。
// 2. 工具调用纳入额度扣费：每次工具调用额外计扣固定 token。
// 3. 免费用户第三方网页搜索仍为默认 10 次/天。
// 4. 更新日志与产品决定文档记录本次口径，便于其他 AI 续接。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const quota = require(path.join(root, 'render-api', 'ai-quota.js'));
const price = require(path.join(root, 'render-api', 'deepseek-pricing.js'));

const quotaSrc = read('render-api/ai-quota.js');
const pricingSrc = read('render-api/deepseek-pricing.js');
const agentSrc = read('js/ai-agent.js');
const toolsSrc = read('render-api/ai-agent-tools.js');

// ---------- 1. 模型倍率翻倍 ----------
test('1a. 普通模型 2×、V4 Pro 6×', () => {
  assert.equal(quota.getModelTokenMultiplier('deepseek-flash'), 2);
  assert.equal(quota.getModelTokenMultiplier('deepseek-v4-pro'), 6);
  assert.equal(quota.BASE_MODEL_MULTIPLIER, 2);
  assert.equal(quota.V4_PRO_TOKEN_MULTIPLIER, 6);
});

test('1b. computeBillableTokens 按新倍率折算且向上取整', () => {
  const usage = { prompt_tokens: 1200, completion_tokens: 800, total_tokens: 2000 };
  assert.equal(quota.computeBillableTokens(usage, { model: 'deepseek-flash' }), 4000);
  assert.equal(quota.computeBillableTokens(usage, { model: 'deepseek-v4-pro' }), 12000);
  // 无 total 时按分项求和，仍乘倍率
  assert.equal(quota.computeBillableTokens({ prompt_tokens: 3, completion_tokens: 2 }, { model: 'flash' }), 10);
});

test('1c. limits 暴露新倍率与工具调用单价', () => {
  const lim = quota.limits();
  assert.equal(lim.base_model_multiplier, 2);
  assert.equal(lim.v4_pro_multiplier, 6);
  assert.equal(lim.tool_call_token_cost, 1000);
  assert.equal(lim.free_search_limit, 10);
});

// ---------- 2. 工具调用扣费 ----------
test('2a. 每次工具调用计扣 1000 token，次数向下取整且不为负', () => {
  assert.equal(quota.TOOL_CALL_TOKEN_COST, 1000);
  assert.equal(quota.computeToolCallTokens({ tool_call_count: 3 }, {}), 3000);
  assert.equal(quota.computeToolCallTokens({}, { tool_call_count: 2 }), 2000);
  assert.equal(quota.computeToolCallTokens({ tool_call_count: -5 }, {}), 0);
  assert.equal(quota.computeToolCallTokens({ tool_call_count: 2.9 }, {}), 2000);
  assert.equal(quota.computeToolCallTokens({}, {}), 0);
});

test('2b. 总扣费 = 模型 token + 工具调用 token，且至少 1', () => {
  const usage = { prompt_tokens: 1200, completion_tokens: 800, total_tokens: 2000, tool_call_count: 3 };
  assert.equal(quota.computeTotalBillableTokens(usage, { model: 'deepseek-flash' }), 7000);
  assert.equal(quota.computeTotalBillableTokens(usage, { model: 'deepseek-v4-pro' }), 15000);
  assert.equal(quota.computeTotalBillableTokens({ total_tokens: 2000 }, { model: 'flash' }), 4000);
});

test('2c. recordUsageBySubject 把工具调用计入 RPC p_tokens', async () => {
  const calls = [];
  const supabase = {
    rpc: async (name, params) => { calls.push({ name, params }); return { data: { ok: true }, error: null }; }
  };
  const api = quota.createAiQuota(supabase);
  const usage = { prompt_tokens: 1200, completion_tokens: 800, total_tokens: 2000, tool_call_count: 3 };
  await api.recordUsageBySubject('user:alice', 'alice', usage, { model: 'deepseek-flash', source: 'chat' });
  const consume = calls.find(c => c.name === 'consume_ai_window_usage');
  assert.ok(consume, '应调用窗口扣减 RPC');
  assert.equal(consume.params.p_tokens, 7000, '2000*2 + 3*1000');
});

test('2d. 两个扣费入口都改用 computeTotalBillableTokens', () => {
  const hits = quotaSrc.match(/var billable = computeTotalBillableTokens\(usage, options\);/g) || [];
  assert.equal(hits.length, 2, 'recordUsageBySubject 与 recordLegacyUsage 都要计入工具调用');
  assert.doesNotMatch(quotaSrc, /var billable = computeBillableTokens\(usage, options\);/, '不应残留旧的单算入口');
});

// ---------- 3. 费率翻倍 ----------
test('3a. 默认单价整体 ×2，PRICE_VERSION 标记为新口径', () => {
  assert.match(pricingSrc, /CNY:\s*\{ flash:\s*\[2,\s*\.04,\s*8\], pro:\s*\[9,\s*\.3,\s*27\] \}/);
  assert.match(pricingSrc, /USD:\s*\{ flash:\s*\[\.3,\s*\.006,\s*1\.2\], pro:\s*\[1\.32,\s*\.044,\s*3\.96\] \}/);
  assert.equal(price.PRICE_VERSION, 'deepseek-2026-12-01-2x');
});

test('3b. estimate 默认估算为旧口径两倍（保守上界，宁多勿少）', () => {
  const usage = { prompt_tokens: 1e6, completion_tokens: 1e6, prompt_cache_hit_tokens: 200000 };
  assert.equal(price.estimate(usage, 'deepseek-flash', '2026-10-19T00:59:59Z', {}).cost, 9.608);   // 旧 4.804
  assert.equal(price.estimate(usage, 'deepseek-flash', '2026-10-19T01:00:00Z', {}).cost, 19.216);  // 旧 9.608
  assert.equal(price.estimate(usage, 'deepseek-v4-pro', '2026-10-19T01:00:00Z', {}).cost, 68.52);  // 旧 34.26
  assert.equal(price.estimate({ prompt_tokens: 1e6, completion_tokens: 1e6 }, 'deepseek-flash', '2026-10-18T01:00:00Z', {}).cost, 10); // 旧 5
});

test('3c. 管理员显式 env 单价仍按原值生效，不被二次翻倍', () => {
  const usage = { prompt_tokens: 1e6, completion_tokens: 1e6 };
  const off = '2026-10-18T01:00:00Z';
  assert.equal(price.estimate(usage, 'deepseek-flash', off, { DEEPSEEK_INPUT_PRICE_PER_1M: '0', DEEPSEEK_OUTPUT_PRICE_PER_1M: '0' }).cost, 0);
  assert.equal(price.estimate(usage, 'deepseek-v4-pro', off, { DEEPSEEK_PRO_INPUT_PRICE_PER_1M: '2', DEEPSEEK_PRO_OUTPUT_PRICE_PER_1M: '3' }).cost, 5);
});

test('3d. 第三方搜索成本独立计价，不随模型费率翻倍', () => {
  assert.match(read('render-api/deepseek-web.js'), /web\.successful \* 0\.005/);
});

// ---------- 4. 展示、搜索次数与文档 ----------
test('4a. 前端额度卡显示 6× 且不再残留 3×', () => {
  assert.match(agentSrc, /V4 Pro 6×/);
  assert.doesNotMatch(agentSrc, /V4 Pro 3×/);
  assert.match(agentSrc, /普通模型 2×、V4 Pro 6×/);
});

test('4b. my_ai_quota 文案说明双档倍率与工具调用扣费', () => {
  assert.match(toolsSrc, /quota\.v4_pro_multiplier \|\| 6/);
  assert.match(toolsSrc, /quota\.base_model_multiplier \|\| 2/);
  assert.match(toolsSrc, /每次工具调用额外扣/);
});

test('4c. 免费用户第三方网页搜索默认 10 次/天', () => {
  assert.equal(quota.FREE_SEARCH_LIMIT, 10);
  assert.match(quotaSrc, /AI_FREE_SEARCH_DAILY/);
});

test('4d. 更新日志与产品决定文档记录本次计费口径', () => {
  const changelog = read('CHANGELOG.md');
  const decisions = read('docs/current-product-decisions.md');
  assert.match(changelog, /计费.*翻倍|消耗.*两倍/);
  assert.match(changelog, /V4 Pro 6×/);
  assert.match(changelog, /工具调用.*额度/);
  assert.match(decisions, /V4 Pro 6×/);
  assert.match(decisions, /工具调用/);
});
