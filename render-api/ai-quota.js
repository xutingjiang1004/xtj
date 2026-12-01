/**
 * AI token quota + Pro membership helpers.
 *
 * 实际限额采用「5 小时滚动窗口 + 北京时区每周（周一 00:00）重置」双窗口：
 *   Free: 每 5 小时 1M token / 每周 10M token
 *   Pro : 在此基础上 ×10 → 每 5 小时 10M token / 每周 100M token
 * 下方 FREE_TOKEN_LIMIT / PRO_TOKEN_LIMIT 是 legacy「每日」额度，只用于旧 RPC
 * 兜底与邀请码默认文案，不参与双窗口判定；两者刻意解耦，改动窗口额度不影响旧契约。
 * 搜索额度仅约束第三方搜索（Tavily/Serper 等）；额度用尽后仍可用模型内置 web_search。
 * 计费倍率（2026-12-01 起）：普通模型 2×、V4 Pro 6×；每次工具调用额外计扣
 * TOOL_CALL_TOKEN_COST token。所有折算一律向上取整，遵循「可多扣、不可少扣」。
 *
 * Stripe is intentionally NOT wired here — only membership storage + stubs.
 */
'use strict';

var FREE_TOKEN_LIMIT = Math.max(1000, parseInt(process.env.AI_FREE_TOKEN_DAILY || '100000', 10) || 100000);
var PRO_TOKEN_LIMIT = Math.max(FREE_TOKEN_LIMIT, parseInt(process.env.AI_PRO_TOKEN_DAILY || '1000000', 10) || 1000000);
var configuredSearchLimit = parseInt(process.env.AI_FREE_SEARCH_DAILY, 10);
var FREE_SEARCH_LIMIT = Number.isFinite(configuredSearchLimit) ? Math.max(0, configuredSearchLimit) : 10;
// 双窗口额度（2026-11-28 调整）：与 legacy 日额度解耦，独立可配。
// 免费 5h 1M / 周 10M；Pro 各 ×10 → 5h 10M / 周 100M。
var FREE_5H_TOKEN_LIMIT = Math.max(1000, parseInt(process.env.AI_FREE_TOKEN_5H || '1000000', 10) || 1000000);
var FREE_WEEK_TOKEN_LIMIT = Math.max(FREE_5H_TOKEN_LIMIT, parseInt(process.env.AI_FREE_TOKEN_WEEKLY || '10000000', 10) || 10000000);
var PRO_5H_TOKEN_LIMIT = Math.max(FREE_5H_TOKEN_LIMIT, parseInt(process.env.AI_PRO_TOKEN_5H || '10000000', 10) || 10000000);
var PRO_WEEK_TOKEN_LIMIT = Math.max(PRO_5H_TOKEN_LIMIT, parseInt(process.env.AI_PRO_TOKEN_WEEKLY || '100000000', 10) || 100000000);
// 2026-12-01 用户要求：所有费率与模型倍率整体按「消耗两倍」计算，宁多扣不少扣。
// 内置两个模型原为「普通 1× / V4 Pro 3×」，现统一翻倍为「普通 2× / V4 Pro 6×」。
var BASE_MODEL_MULTIPLIER = Math.max(1, Number(process.env.AI_BASE_MODEL_MULTIPLIER) || 2);
var V4_PRO_TOKEN_MULTIPLIER = Math.max(BASE_MODEL_MULTIPLIER, Number(process.env.AI_PRO_MODEL_MULTIPLIER) || 6);
// 2026-12-01 用户要求：工具调用也计入额度扣费。每次工具调用额外计扣固定 token，
// 用于覆盖工具往返带来的额外模型上下文与第三方调用成本（不额外计入 ¥ 模型估算）。
var configuredToolCallCost = parseInt(process.env.AI_TOOL_CALL_TOKEN_COST, 10);
var TOOL_CALL_TOKEN_COST = Number.isFinite(configuredToolCallCost) ? Math.max(0, configuredToolCallCost) : 1000;

function getModelTokenMultiplier(model) {
  return /pro/i.test(String(model || '')) ? V4_PRO_TOKEN_MULTIPLIER : BASE_MODEL_MULTIPLIER;
}

function limits() {
  return {
    free_token_limit: FREE_TOKEN_LIMIT,
    pro_token_limit: PRO_TOKEN_LIMIT,
    free_5h_token_limit: FREE_5H_TOKEN_LIMIT,
    free_week_token_limit: FREE_WEEK_TOKEN_LIMIT,
    pro_5h_token_limit: PRO_5H_TOKEN_LIMIT,
    pro_week_token_limit: PRO_WEEK_TOKEN_LIMIT,
    base_model_multiplier: BASE_MODEL_MULTIPLIER,
    v4_pro_multiplier: V4_PRO_TOKEN_MULTIPLIER,
    tool_call_token_cost: TOOL_CALL_TOKEN_COST,
    free_search_limit: FREE_SEARCH_LIMIT
  };
}

/**
 * Billable tokens: input + thinking/reasoning + output.
 * Prefer provider totals; never undercount when partial fields exist.
 */
function computeBillableTokens(usage, opts) {
  usage = usage && typeof usage === 'object' ? usage : {};
  opts = opts || {};
  var prompt = Math.max(0, Math.floor(Number(usage.prompt_tokens) || Number(usage.input_tokens) || 0));
  var completion = Math.max(0, Math.floor(Number(usage.completion_tokens) || Number(usage.output_tokens) || 0));
  // Details are a subset of completion/output, not an extra billable category.
  // Keep the legacy independent top-level reasoning field supported
  var total = Math.max(0, Math.floor(Number(usage.total_tokens) || 0));
  var reasoningIncluded = usage.reasoning_included_in_completion === true || (total > 0 && prompt + completion === total);
  var reasoning = reasoningIncluded ? 0 : Math.max(0, Math.floor(Number(usage.reasoning_tokens) || 0));
  var sumParts = prompt + completion + reasoning;
  if (total > 0 || sumParts > 0) {
  var mult = getModelTokenMultiplier(opts.model || usage.model);
    // mark their flattened reasoning as a subset for providers omitting total.
    var rawTokens = total > 0 ? Math.max(total, !reasoningIncluded ? sumParts : prompt + completion) : sumParts;
    return Math.ceil(rawTokens * mult);
  }

  // Fallback only when provider omitted usage entirely (should be rare).
  var msg = String(opts.message || '');
  var content = String(opts.content || '');
  var reasoningText = String(opts.reasoning || '');
  var combined = msg + content + reasoningText;
  var len = combined.length;
  var cjk = (combined.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
  var est = Math.ceil(cjk * 0.85 + (len - cjk) / 4);
  return Math.ceil(Math.max(1, est) * getModelTokenMultiplier(opts.model || usage.model));
}

// 2026-12-01：每次工具调用额外计扣固定 token。工具调用次数由 server.js 随 usage
// 以 tool_call_count 透传（deepSeekPricing.estimate 会展开保留该字段），也允许调用方
// 通过 options.tool_call_count 显式指定。宁多勿少：次数向下取整后乘以固定单价。
function computeToolCallTokens(usage, opts) {
  var raw = (opts && opts.tool_call_count != null) ? opts.tool_call_count : (usage && usage.tool_call_count);
  var count = Math.max(0, Math.floor(Number(raw) || 0));
  return count * TOOL_CALL_TOKEN_COST;
}

// 一次对话最终计入双窗口额度的 token = 模型 billable token + 工具调用附加 token。
function computeTotalBillableTokens(usage, opts) {
  return Math.max(1, Math.ceil(computeBillableTokens(usage, opts) + computeToolCallTokens(usage, opts)));
}

function normalizeQuotaPayload(raw) {
  if (!raw || typeof raw !== 'object') {
    return {
      ok: false,
      reason: 'quota_unavailable',
      plan: 'free',
      is_pro: false,
      tokens_used: 0,
      tokens_limit: FREE_5H_TOKEN_LIMIT,
      tokens_remaining: 0,
      tokens_unlimited: false,
      tokens_percent: 100,
      search_used: 0,
      search_limit: FREE_SEARCH_LIMIT,
      search_remaining: 0,
      search_unlimited: false,
      window_5h_used: 0,
      window_5h_limit: FREE_5H_TOKEN_LIMIT,
      window_5h_remaining: 0,
      window_week_used: 0,
      window_week_limit: FREE_WEEK_TOKEN_LIMIT,
      window_week_remaining: 0,
      can_chat: false,
      can_search: false
    };
  }
  var isPro = raw.is_pro === true || raw.plan === 'pro';
  var tokensUsed = Math.max(0, Number(raw.tokens_used) || 0);
  // tokens_limit: -1 = 无限（与 search 语义一致）；0+ = 上限
  var tokensLimit = raw.tokens_limit == null
    ? (isPro ? PRO_TOKEN_LIMIT : FREE_TOKEN_LIMIT)
    : Number(raw.tokens_limit);
  var searchUsed = Math.max(0, Number(raw.search_used) || 0);
  // 自定义搜索额度：Pro 也可能不是无限（邀请码可配每日 N 次）
  var searchLimit = raw.search_limit == null
    ? (isPro ? -1 : FREE_SEARCH_LIMIT)
    : Number(raw.search_limit);
  var tokensUnlimited = tokensLimit < 0;
  var tokensRemaining = tokensUnlimited ? -1 : Math.max(0, tokensLimit - tokensUsed);
  var searchRemaining = searchLimit < 0 ? -1 : Math.max(0, searchLimit - searchUsed);
  var percent = !tokensUnlimited && tokensLimit > 0 ? Math.min(100, Math.round((tokensUsed * 1000) / tokensLimit) / 10) : 0;
  var searchUnlimited = searchLimit < 0;
  var canSearch = searchUnlimited || searchUsed < searchLimit;
  var canChat = tokensUnlimited || tokensUsed < tokensLimit;
  // 优先采用服务端 RPC 的权威字段
  if (typeof raw.can_search === 'boolean') canSearch = raw.can_search;
  if (typeof raw.can_chat === 'boolean') canChat = raw.can_chat;
  if (typeof raw.search_unlimited === 'boolean') searchUnlimited = raw.search_unlimited;
  if (typeof raw.tokens_unlimited === 'boolean') tokensUnlimited = raw.tokens_unlimited;
  return {
    ok: raw.ok !== false,
    user_name: raw.user_name || null,
    day_key: raw.day_key || null,
    plan: isPro ? 'pro' : 'free',
    is_pro: isPro,
    pro_expires_at: raw.pro_expires_at || null,
    tokens_used: tokensUsed,
    tokens_limit: tokensLimit,
    tokens_remaining: tokensRemaining,
    tokens_unlimited: tokensUnlimited,
    tokens_percent: typeof raw.tokens_percent === 'number' ? Number(raw.tokens_percent) : percent,
    search_used: searchUsed,
    search_limit: searchLimit,
    search_remaining: searchRemaining,
    search_unlimited: searchUnlimited,
    can_chat: canChat,
    can_search: canSearch,
    // 消费结果透传（recordUsage 后前端可知道实际扣了多少，尤其被 045/048 截断时）
    consumed_tokens: typeof raw.consumed_tokens === 'number' ? Number(raw.consumed_tokens) : null,
    consumed_search: typeof raw.consumed_search === 'number' ? Number(raw.consumed_search) : null,
    limits: limits(),
    subject_key: raw.subject_key || null,
    is_guest: raw.is_guest === true,
    week_key: raw.week_key || null,
    window_5h_used: raw.window_5h_used != null ? Math.max(0, Number(raw.window_5h_used) || 0) : null,
    window_5h_limit: raw.window_5h_limit != null ? Number(raw.window_5h_limit) : null,
    window_5h_remaining: raw.window_5h_remaining != null ? Number(raw.window_5h_remaining) : null,
    window_5h_percent: raw.window_5h_limit != null
      ? (Number(raw.window_5h_limit) < 0 ? 0 : (Number(raw.window_5h_limit) === 0 ? 100 : Math.min(100, Math.round((Math.max(0, Number(raw.window_5h_used) || 0) * 1000) / Number(raw.window_5h_limit)) / 10)))
      : (typeof raw.window_5h_percent === 'number' ? Math.min(100, Math.max(0, Number(raw.window_5h_percent))) : null),
    window_5h_reset_at: raw.window_5h_reset_at || null,
    window_week_used: raw.window_week_used != null ? Math.max(0, Number(raw.window_week_used) || 0) : null,
    window_week_limit: raw.window_week_limit != null ? Number(raw.window_week_limit) : null,
    window_week_remaining: raw.window_week_remaining != null ? Number(raw.window_week_remaining) : (tokensUnlimited ? -1 : null),
    window_week_percent: raw.window_week_limit != null
      ? (Number(raw.window_week_limit) < 0 ? 0 : (Number(raw.window_week_limit) === 0 ? 100 : Math.min(100, Math.round((Math.max(0, Number(raw.window_week_used) || 0) * 1000) / Number(raw.window_week_limit)) / 10)))
      : (typeof raw.window_week_percent === 'number' ? Math.min(100, Math.max(0, Number(raw.window_week_percent))) : null),
    window_week_reset_at: raw.window_week_reset_at || null,
    exhausted_window: raw.exhausted_window || null
  };
}

function getTokenQuotaErrorMessage(reason, quota) {
  if (reason === 'token_limit_week') return '本周 AI 额度已用完，开通 Pro 可获得更高每周额度';
  if (reason === 'token_limit_5h' || reason === 'token_limit') return '当前 5 小时 AI 额度已用完，请稍后再试或开通 Pro 获得更高额度';
  if (reason === 'search_limit') return '今日第三方网页搜索次数已达上限，仍可用模型内置搜索；开通 Pro 可无限第三方搜索';
  if (reason === 'quota_unavailable') return '额度服务暂不可用，请稍后重试';
  if (reason === 'no_user') return '请先登录后再使用小猫 AI';
  if (reason === 'hourly_limit') return '小猫太忙了，休息一下';
  if (reason === 'daily_limit') return '今日请求次数已达上限';
  return '今日小猫聊天额度已达上限';
}

// 归一化自定义日额度（setPro 的 token_limit_daily / search_limit_daily）：
// 非有限值（NaN / ±Infinity / 非数字字符串）回退 null（使用默认额度），
// 防止把 NaN 透传入库污染 ai_user_membership（审计 🟡：旧实现 Math.max(-1, NaN) = NaN）。
// ★ 第三轮审计修复（🟠 静默失败）：入参必须显式校验，不能"尽力而为"地解析。
//   旧实现有三个问题，均会导致**静默写错额度**（管理员以为设成功了）：
//   1) Number('') === 0、Number('  ') === 0、Number(false) === 0 → 空字符串/布尔
//      false 被解析成 0；而 0 在 054 迁移的语义里是「禁用」（token 额度 0 = 一天
//      都用不了），等于把用户锁死而不是回退默认。
//   2) Number(true) === 1 → 布尔 true 变成"每天 1 token"。
//   3) Number('0x10') === 16、Number('1e5') === 100000 → 非十进制字面量被当合法数字。
//   现改为：仅接受 number 类型或**纯十进制数字字符串**；其余一律 null（用默认额度）。
//   保留 0 与 -1 两个语义值：search 的 0 = 禁用搜索、-1 = 无限（054 迁移语义）。
function normalizeDailyLimit(value) {
  if (value === null || value === undefined) return null;
  var num;
  if (typeof value === 'number') {
    num = value;
  } else if (typeof value === 'string') {
    var trimmed = value.trim();
    // 仅接受十进制整数/小数（可选正负号）；拒绝 ''、'0x10'、'1e5'、'1_000' 等
    if (!/^[+-]?\d+(\.\d+)?$/.test(trimmed)) return null;
    num = Number(trimmed);
  } else {
    // boolean / object / array / function 等一律拒绝
    return null;
  }
  if (!Number.isFinite(num)) return null;
  return Math.max(-1, Math.floor(num));
}

function createAiQuota(supabase) {
  if (!supabase) throw new Error('ai-quota requires supabase client');

  // 审计 🟠 TOCTOU 缓解（check/consume）：check_ai_token_quota 与 consume_ai_token_usage
  // 是两次独立 RPC，并发下 N 个请求可全部通过 check 再各自 consume，放大免费日额度。
  // 进程内按用户串行化（Map<userName, Promise>）只能缓解单进程内的竞态；
  // 真正修复依赖 DB 端把扣减原子化（consume_ai_token_usage 内以
  // UPDATE ... WHERE remaining >= cost RETURNING 原子扣减，超出本模块可见范围）。
  // 多进程部署仍需 RPC 侧原子性，本互斥不构成安全边界。
  var quotaChains = Object.create(null); // userName -> pending tail Promise
  function runQuotaSerialized(userName, task) {
    var key = String(userName || '').trim().toLowerCase();
    var prev = quotaChains[key] || Promise.resolve();
    var next = prev.then(task, task);
    quotaChains[key] = next;
    // Settled chains need no retention. Never expire an in-flight chain: a
    // delayed database call still owns its serialization slot.
    function release() { if (quotaChains[key] === next) delete quotaChains[key]; }
    next.then(release, release);
    return next;
  }

  // ★ 配额判定兜底（051）：RPC get_ai_user_quota 的旧实现里自定义额度
  //   search_limit_daily / token_limit_daily 仅对 pro 生效（若生产库尚未执行
  //   051 迁移，free 用户会被静默回退默认值，导致"设 2 次实际 10 次/无限"）。
  //   此处直接读 ai_user_membership 自定义列覆盖 RPC 结果，不依赖迁移执行；
  //   迁移执行后 RPC 结果已正确，覆盖逻辑幂等（自定义值一致，重算结果相同）。
  async function applyMembershipOverride(quota, userName) {
    if (!quota || typeof quota !== 'object' || !userName) return quota;
    try {
      var memRes = await supabase
        .from('ai_user_membership')
        .select('plan, pro_expires_at, search_limit_daily, token_limit_daily')
        .eq('user_name', String(userName).trim().toLowerCase())
        .maybeSingle();
      if (memRes.error || !memRes.data) return quota;
      var row = memRes.data;
      // Expired Pro rows keep their historical custom columns. The RPC already
      // falls back to free/default limits when pro_expires_at has passed; do not
      // re-open those custom limits (including -1 = unlimited) here.
      var plan = String(row.plan || '').toLowerCase();
      var proExpires = row.pro_expires_at ? Date.parse(row.pro_expires_at) : NaN;
      var proActive = !row.pro_expires_at || (Number.isFinite(proExpires) && proExpires > Date.now());
      if (plan === 'pro' && !proActive) return quota;
      var patched = Object.assign({}, quota);
      var customSearch = row.search_limit_daily;
      if (customSearch !== null && customSearch !== undefined) {
        var sLimit = Number(customSearch);
        if (Number.isFinite(sLimit)) {
          var sUsed = Math.max(0, Number(quota.search_used) || 0);
          patched.search_limit = sLimit;
          patched.search_remaining = sLimit < 0 ? -1 : Math.max(0, sLimit - sUsed);
          patched.search_unlimited = sLimit < 0;
          patched.can_search = sLimit < 0 || sUsed < sLimit;
        }
      }
      var customToken = row.token_limit_daily;
      if (customToken !== null && customToken !== undefined) {
        var tLimit = Number(customToken);
        if (Number.isFinite(tLimit)) {
          var tUsed = Math.max(0, Number(quota.tokens_used) || 0);
          patched.tokens_limit = tLimit;
          patched.tokens_remaining = tLimit < 0 ? -1 : Math.max(0, tLimit - tUsed);
          patched.can_chat = tLimit < 0 || tUsed < tLimit;
          patched.tokens_percent = tLimit <= 0 ? 100 : Math.min(100, Math.round((tUsed * 1000) / tLimit) / 10);
        }
      }
      return patched;
    } catch (e) {
      console.warn('[AI-QUOTA] membership override failed, fallback to RPC:', e && e.message);
      return quota;
    }
  }
  var missingWindowRpcUntil = 0;
  var MISSING_RPC_CACHE_MS = 300000;
  var missingMemWindowColsUntil = 0;
  var missingWindowsTableUntil = 0;

  function isMissingRpcError(err) {
    var m = String(err && err.message || '');
    return /get_ai_window_quota|consume_ai_window_usage|does not exist|Could not find the function/i.test(m);
  }
  function isMissingSchemaError(err) {
    var m = String(err && err.message || '');
    return /does not exist|schema cache|Could not find the table|column .*does not exist/i.test(m);
  }
  function getShanghaiDayAndWeekKeys(nowMs) {
    var sh = new Date((nowMs || Date.now()) + 8 * 3600000);
    var dayKey = sh.toISOString().slice(0, 10);
    // ISO Monday-based week start in Asia/Shanghai (matching PG date_trunc('week', ...))
    var dow = sh.getUTCDay(); // 0=Sun..6=Sat
    var offsetToMon = dow === 0 ? 6 : (dow - 1);
    var mondayMs = Date.UTC(sh.getUTCFullYear(), sh.getUTCMonth(), sh.getUTCDate() - offsetToMon);
    var weekKey = new Date(mondayMs).toISOString().slice(0, 10);
    var weekResetAt = new Date(mondayMs + 7 * 86400000 - 8 * 3600000).toISOString();
    return { dayKey: dayKey, weekKey: weekKey, weekResetAt: weekResetAt };
  }
  async function getQuotaBySubject(subjectKey, userName, overrideLimits) {
    var key = String(subjectKey || '').trim().toLowerCase();
    var u = String(userName || '').trim();
    var lim5h = (overrideLimits && overrideLimits.free5h) || FREE_5H_TOKEN_LIMIT;
    var limWk = (overrideLimits && overrideLimits.freeWeek) || FREE_WEEK_TOKEN_LIMIT;
    if (Date.now() < missingWindowRpcUntil) {
      if (u) return await getLegacyQuota(u);
      return normalizeQuotaPayload({ ok: true, subject_key: key, is_guest: true, plan: 'free', is_pro: false, window_5h_used: 0, window_5h_limit: lim5h, window_5h_remaining: lim5h, window_week_used: 0, window_week_limit: limWk, window_week_remaining: limWk, tokens_used: 0, tokens_limit: lim5h, tokens_remaining: lim5h, search_used: 0, search_limit: FREE_SEARCH_LIMIT, search_remaining: FREE_SEARCH_LIMIT, can_chat: true, can_search: true });
    }
    try {
      var result = await supabase.rpc('get_ai_window_quota', {
        p_subject_key: key,
        p_user_name: u || null,
        p_free_5h_limit: lim5h,
        p_free_week_limit: limWk,
        p_pro_5h_limit: PRO_5H_TOKEN_LIMIT,
        p_pro_week_limit: PRO_WEEK_TOKEN_LIMIT,
        p_free_search_limit: FREE_SEARCH_LIMIT
      });
      if (result.error && isMissingRpcError(result.error)) {
        missingWindowRpcUntil = Date.now() + MISSING_RPC_CACHE_MS;
        if (u) return await getLegacyQuota(u);
        return normalizeQuotaPayload({ ok: true, subject_key: key, is_guest: true, plan: 'free', is_pro: false, window_5h_used: 0, window_5h_limit: lim5h, window_5h_remaining: lim5h, window_week_used: 0, window_week_limit: limWk, window_week_remaining: limWk, tokens_used: 0, tokens_limit: lim5h, tokens_remaining: lim5h, search_used: 0, search_limit: FREE_SEARCH_LIMIT, search_remaining: FREE_SEARCH_LIMIT, can_chat: true, can_search: true });
      }
      if (result.error || !result.data) {
        console.error('[AI-QUOTA] window get unavailable:', result.error && result.error.message);
        return normalizeQuotaPayload({ ok: false, reason: 'quota_unavailable' });
      }
      return normalizeQuotaPayload(result.data);
    } catch (e) {
      console.error('[AI-QUOTA] window get exception:', e && e.message);
      return normalizeQuotaPayload({ ok: false, reason: 'quota_unavailable' });
    }
  }

  // Batch quota lookup for admin tables (e.g. invite-redemptions): replaces N+1 RPC storms
  // (30–90 DB calls) with at most 3 parallel .in() queries.
  async function getQuotaBatch(userNames) {
    var out = Object.create(null);
    var cleaned = [];
    var seen = Object.create(null);
    (Array.isArray(userNames) ? userNames : []).forEach(function(n) {
      var k = String(n || '').trim().toLowerCase();
      if (k && !seen[k]) { seen[k] = true; cleaned.push(k); }
    });
    if (!cleaned.length) return out;
    var nowMs = Date.now();
    var shKeys = getShanghaiDayAndWeekKeys(nowMs);
    var subjectKeys = cleaned.map(function(u) { return 'user:' + u; });
    try {
      var memSelect = nowMs < missingMemWindowColsUntil
        ? 'user_name, plan, pro_expires_at, token_limit_daily, search_limit_daily'
        : 'user_name, plan, pro_expires_at, token_limit_daily, search_limit_daily, token_limit_5h, token_limit_week';
      var memP = supabase.from('ai_user_membership').select(memSelect).in('user_name', cleaned);
      var dailyP = supabase.from('ai_user_quota_daily')
        .select('user_name, tokens_used, search_used')
        .eq('day_key', shKeys.dayKey)
        .in('user_name', cleaned);
      var winP = nowMs < missingWindowsTableUntil
        ? Promise.resolve({ data: null, error: { message: 'table_cached_missing' } })
        : supabase.from('ai_quota_windows')
            .select('subject_key, tokens_5h_used, window_5h_reset_at, tokens_week_used, week_key')
            .in('subject_key', subjectKeys);

      var [memRes, dailyRes, winRes] = await Promise.all([memP, dailyP, winP]);
      if (memRes && memRes.error && isMissingSchemaError(memRes.error) && memSelect.indexOf('token_limit_5h') !== -1) {
        missingMemWindowColsUntil = Date.now() + MISSING_RPC_CACHE_MS;
        memRes = await supabase.from('ai_user_membership')
          .select('user_name, plan, pro_expires_at, token_limit_daily, search_limit_daily')
          .in('user_name', cleaned);
      }
      if (winRes && winRes.error && isMissingSchemaError(winRes.error)) {
        missingWindowsTableUntil = Date.now() + MISSING_RPC_CACHE_MS;
      }
      if ((memRes && memRes.error) || (dailyRes && dailyRes.error)) {
        throw Error((memRes && memRes.error && memRes.error.message) || (dailyRes && dailyRes.error && dailyRes.error.message) || 'batch_query_failed');
      }

      var memMap = Object.create(null);
      (memRes && Array.isArray(memRes.data) ? memRes.data : []).forEach(function(r) {
        var u = String((r && r.user_name) || '').trim().toLowerCase();
        if (u) memMap[u] = r;
      });
      var dailyMap = Object.create(null);
      (dailyRes && Array.isArray(dailyRes.data) ? dailyRes.data : []).forEach(function(r) {
        var u = String((r && r.user_name) || '').trim().toLowerCase();
        if (u) dailyMap[u] = r;
      });
      var winMap = Object.create(null);
      var hasWinTable = !(winRes && winRes.error);
      if (hasWinTable && Array.isArray(winRes.data)) {
        winRes.data.forEach(function(r) {
          var sk = String((r && r.subject_key) || '').trim().toLowerCase();
          if (sk) winMap[sk] = r;
        });
      }

      cleaned.forEach(function(u) {
        var mem = memMap[u] || null;
        var daily = dailyMap[u] || null;
        var win = winMap['user:' + u] || null;
        var proExpMs = mem && mem.pro_expires_at ? Date.parse(mem.pro_expires_at) : NaN;
        var isPro = !!(mem && String(mem.plan || '').toLowerCase() === 'pro' && (!mem.pro_expires_at || (Number.isFinite(proExpMs) && proExpMs > nowMs)));
        var customDaily = (mem && mem.token_limit_daily != null && (isPro || String(mem.plan || '').toLowerCase() !== 'pro')) ? Number(mem.token_limit_daily) : null;
        var custom5h = (mem && mem.token_limit_5h != null && (isPro || String(mem.plan || '').toLowerCase() !== 'pro')) ? Number(mem.token_limit_5h) : null;
        var customWeek = (mem && mem.token_limit_week != null && (isPro || String(mem.plan || '').toLowerCase() !== 'pro')) ? Number(mem.token_limit_week) : null;
        var customSearch = (mem && mem.search_limit_daily != null && (isPro || String(mem.plan || '').toLowerCase() !== 'pro')) ? Number(mem.search_limit_daily) : null;

        var lim5h = isPro ? PRO_5H_TOKEN_LIMIT : FREE_5H_TOKEN_LIMIT;
        var limWeek = isPro ? PRO_WEEK_TOKEN_LIMIT : FREE_WEEK_TOKEN_LIMIT;
        if (customDaily !== null && Number.isFinite(customDaily)) {
          if (customDaily === -1) { lim5h = -1; limWeek = -1; }
          else if (customDaily === 0) { lim5h = 0; limWeek = 0; }
          else { lim5h = customDaily; limWeek = customDaily * 10; }
        }
        if (custom5h !== null && Number.isFinite(custom5h)) lim5h = custom5h;
        if (customWeek !== null && Number.isFinite(customWeek)) limWeek = customWeek;

        var searchLimit = customSearch !== null && Number.isFinite(customSearch)
          ? customSearch
          : (isPro ? -1 : FREE_SEARCH_LIMIT);
        var searchUsed = Math.max(0, Number(daily && daily.search_used) || 0);

        var used5h = 0;
        var reset5h = null;
        var usedWeek = 0;
        if (hasWinTable && win) {
          var r5Ms = win.window_5h_reset_at ? Date.parse(win.window_5h_reset_at) : NaN;
          if (Number.isFinite(r5Ms) && r5Ms > nowMs) {
            used5h = Math.max(0, Number(win.tokens_5h_used) || 0);
            reset5h = win.window_5h_reset_at;
          }
          if (String(win.week_key || '').slice(0, 10) === shKeys.weekKey) {
            usedWeek = Math.max(0, Number(win.tokens_week_used) || 0);
          }
        } else if (!hasWinTable && daily) {
          used5h = Math.max(0, Number(daily.tokens_used) || 0);
          usedWeek = used5h;
        }

        var can5h = lim5h < 0 || used5h < lim5h;
        var canWeek = limWeek < 0 || usedWeek < limWeek;
        var canChat = can5h && canWeek;
        var canSearch = searchLimit < 0 || searchUsed < searchLimit;
        var exhausted = !canWeek ? 'week' : (!can5h ? '5h' : null);

        out[u] = normalizeQuotaPayload({
          ok: true,
          user_name: u,
          subject_key: 'user:' + u,
          day_key: shKeys.dayKey,
          week_key: shKeys.weekKey,
          plan: isPro ? 'pro' : 'free',
          is_pro: isPro,
          pro_expires_at: mem ? (mem.pro_expires_at || null) : null,
          tokens_used: used5h,
          tokens_limit: lim5h,
          window_5h_used: used5h,
          window_5h_limit: lim5h,
          window_5h_remaining: lim5h < 0 ? -1 : Math.max(0, lim5h - used5h),
          window_5h_reset_at: reset5h,
          window_week_used: usedWeek,
          window_week_limit: limWeek,
          window_week_remaining: limWeek < 0 ? -1 : Math.max(0, limWeek - usedWeek),
          window_week_reset_at: shKeys.weekResetAt,
          search_used: searchUsed,
          search_limit: searchLimit,
          search_remaining: searchLimit < 0 ? -1 : Math.max(0, searchLimit - searchUsed),
          search_unlimited: searchLimit < 0,
          can_chat: canChat,
          can_search: canSearch,
          exhausted_window: exhausted
        });
      });
      return out;
    } catch (e) {
      console.warn('[AI-QUOTA] batch lookup failed, falling back to single lookup:', e && e.message);
      await Promise.all(cleaned.map(async function(u) {
        try { out[u] = await getQuota(u); }
        catch (_) { out[u] = normalizeQuotaPayload(null); }
      }));
      return out;
    }
  }
  async function checkBeforeChatBySubject(subjectKey, userName, needSearch, overrideLimits) {
    var key = String(subjectKey || '').trim().toLowerCase();
    return runQuotaSerialized(key, async function() {
      var q = await getQuotaBySubject(key, userName, overrideLimits);
      if (!q || q.ok === false) return { allowed: false, reason: 'quota_unavailable', quota: normalizeQuotaPayload(null) };
      var allowed = q.can_chat !== false;
      if (allowed && !!needSearch && q.can_search === false) allowed = false;
      var reason = null;
      if (!allowed) {
        if (q.can_search === false && !!needSearch) reason = 'search_limit';
        else if (q.exhausted_window === 'week') reason = 'token_limit_week';
        else reason = 'token_limit_5h';
      }
      return { allowed: allowed, reason: reason, quota: q };
    });
  }
  async function recordUsageBySubject(subjectKey, userName, usage, options) {
    var key = String(subjectKey || '').trim().toLowerCase();
    var u = String(userName || '').trim();
    options = options || {};
    var billable = computeTotalBillableTokens(usage, options);
    var searchCount = Math.max(0, Math.floor(Number(options.search_count) || 0));
    if (options.did_search && searchCount < 1) searchCount = 1;
    if (options && options.search_already_claimed === true) searchCount = 0;
    if (billable <= 0 && searchCount <= 0) billable = 1;
    var prompt = Math.max(0, Math.floor(Number(usage && usage.prompt_tokens) || Number(usage && usage.input_tokens) || 0));
    var completion = Math.max(0, Math.floor(Number(usage && usage.completion_tokens) || Number(usage && usage.output_tokens) || 0));
    var reasoning = Math.max(0, Math.floor(Number(usage && usage.reasoning_tokens) || Number(usage && usage.completion_tokens_details && usage.completion_tokens_details.reasoning_tokens) || 0));
    var lim5h = (options.overrideLimits && options.overrideLimits.free5h) || FREE_5H_TOKEN_LIMIT;
    var limWk = (options.overrideLimits && options.overrideLimits.freeWeek) || FREE_WEEK_TOKEN_LIMIT;
    return runQuotaSerialized(key, async function() {
      try {
        var result = await supabase.rpc('consume_ai_window_usage', {
          p_subject_key: key,
          p_user_name: u || null,
          p_tokens: billable,
          p_search_count: searchCount,
          p_prompt_tokens: prompt,
          p_completion_tokens: completion,
          p_reasoning_tokens: reasoning,
          p_model: options.model || null,
          p_source: options.source || 'chat',
          p_conversation_id: options.conversation_id || null,
          p_free_5h_limit: lim5h,
          p_free_week_limit: limWk,
          p_pro_5h_limit: PRO_5H_TOKEN_LIMIT,
          p_pro_week_limit: PRO_WEEK_TOKEN_LIMIT,
          p_free_search_limit: FREE_SEARCH_LIMIT
        });
        if (result.error && isMissingRpcError(result.error)) {
          if (u) return await recordLegacyUsage(u, usage, options, billable, searchCount, prompt, completion, reasoning);
          return normalizeQuotaPayload({ ok: true, subject_key: key, is_guest: true, can_chat: true, can_search: true });
        }
        if (result.error || !result.data) {
          console.error('[AI-QUOTA] window consume unavailable:', result.error && result.error.message);
          return normalizeQuotaPayload({ ok: false, reason: 'quota_unavailable' });
        }
        return normalizeQuotaPayload(result.data);
      } catch (e) {
        console.error('[AI-QUOTA] window consume exception:', e && e.message);
        return normalizeQuotaPayload({ ok: false, reason: 'quota_unavailable' });
      }
    });
  }
  
  async function getLegacyQuota(userName) {
    try {
      var result = await supabase.rpc('get_ai_user_quota', {
        p_user_name: String(userName || ''),
        p_free_token_limit: FREE_TOKEN_LIMIT,
        p_pro_token_limit: PRO_TOKEN_LIMIT,
        p_free_search_limit: FREE_SEARCH_LIMIT
      });
      if (result.error || !result.data) {
        console.error('[AI-QUOTA] get unavailable:', result.error && result.error.message);
        return normalizeQuotaPayload({ ok: false, reason: 'quota_unavailable' });
      }
      return await applyMembershipOverride(normalizeQuotaPayload(result.data), userName);
    } catch (e) {
      console.error('[AI-QUOTA] get exception:', e && e.message);
      return normalizeQuotaPayload({ ok: false, reason: 'quota_unavailable' });
    }
  }

  async function checkBeforeChat(userName, needSearch) {
    return runQuotaSerialized(userName, async function() {
      try {
        var result = await supabase.rpc('check_ai_token_quota', {
          p_user_name: String(userName || ''),
          p_need_search: !!needSearch,
          p_free_token_limit: FREE_TOKEN_LIMIT,
          p_pro_token_limit: PRO_TOKEN_LIMIT,
          p_free_search_limit: FREE_SEARCH_LIMIT
        });
        if (result.error || !result.data) {
          console.error('[AI-QUOTA] check unavailable:', result.error && result.error.message);
          return { allowed: false, reason: 'quota_unavailable', quota: normalizeQuotaPayload(null) };
        }
        var data = result.data;
        // 051 兜底：以覆盖了自定义额度后的 patched 结果为准判定是否可用，
        // 而不是裸信 RPC 的 data.allowed。RPC check_ai_token_quota 的旧实现
        // 对免费用户可能忽略 membership 里由邀请码写入的自定义无限/调额
        // （token_limit_daily=-1），导致"换了新无限码仍被判不足"。覆盖后
        // qPatched.can_chat 已正确反映当前 membership 档位，据此重判 allowed。
        var qPatched = await applyMembershipOverride(normalizeQuotaPayload(data.quota || data), userName);
        // can_chat 权威判定：false 一律拒绝；true（含无限与足额）放行。
        var allowed = qPatched.can_chat !== false;
        if (allowed && !!needSearch && qPatched.can_search === false) {
          allowed = false;
        }
        return {
          allowed: allowed,
          reason: (allowed ? null : (qPatched.can_search === false && !!needSearch ? 'search_limit' : (data.reason || 'token_limit'))),
          quota: qPatched
        };
      } catch (e) {
        console.error('[AI-QUOTA] check exception:', e && e.message);
        return { allowed: false, reason: 'quota_unavailable', quota: normalizeQuotaPayload(null) };
      }
    });
  }
  function getQuota(userName) { return getQuotaBySubject('user:' + String(userName || '').trim().toLowerCase(), userName); }
  function checkBeforeChat(userName, needSearch) { return checkBeforeChatBySubject('user:' + String(userName || '').trim().toLowerCase(), userName, needSearch); }
  function recordUsage(userName, usage, options) { return recordUsageBySubject('user:' + String(userName || '').trim().toLowerCase(), userName, usage, options); }
  
    async function recordLegacyUsage(userName, usage, options, billable, searchCount, prompt, completion, reasoning) {
    options = options || {};
    var billable = computeTotalBillableTokens(usage, options);
    var searchCount = Math.max(0, Math.floor(Number(options.search_count) || 0));
    // One chat turn that actually searched counts as 1 search credit.
    if (options.did_search && searchCount < 1) searchCount = 1;
    if (options && options.search_already_claimed === true) searchCount = 0;
    if (billable <= 0 && searchCount <= 0) {
      // 审计 🟠：零扣费路径兜底——即使 provider 完全没返回 usage 且无文本可估算，
      // 也至少计 1 token，避免"只读额度不消费"让请求永远绕开扣费。
      billable = 1;
    }
    var prompt = Math.max(0, Math.floor(Number(usage && usage.prompt_tokens) || Number(usage && usage.input_tokens) || 0));
    var completion = Math.max(0, Math.floor(Number(usage && usage.completion_tokens) || Number(usage && usage.output_tokens) || 0));
    var reasoning = Math.max(0, Math.floor(
      Number(usage && usage.reasoning_tokens) ||
      Number(usage && usage.completion_tokens_details && usage.completion_tokens_details.reasoning_tokens) ||
      0
    ));
    // 扣减 RPC 按用户串行化（与 checkBeforeChat 共用同一互斥链），缓解 check→consume
    // TOCTOU 并发放大；原子性仍依赖 DB RPC（见 createAiQuota 顶部注释）。
    return runQuotaSerialized(userName, async function() {
      try {
        var result = await supabase.rpc('consume_ai_token_usage', {
          p_user_name: String(userName || ''),
          p_tokens: billable,
          p_search_count: searchCount,
          p_conversation_id: options.conversation_id || null,
          p_prompt_tokens: prompt,
          p_completion_tokens: completion,
          p_reasoning_tokens: reasoning,
          p_model: options.model || null,
          p_source: options.source || 'chat',
          p_free_token_limit: FREE_TOKEN_LIMIT,
          p_pro_token_limit: PRO_TOKEN_LIMIT,
          p_free_search_limit: FREE_SEARCH_LIMIT
        });
        if (result.error || !result.data) {
          console.error('[AI-QUOTA] consume unavailable:', result.error && result.error.message);
          return normalizeQuotaPayload({ ok: false, reason: 'quota_unavailable' });
        }
        return await applyMembershipOverride(normalizeQuotaPayload(result.data), userName);
      } catch (e) {
        console.error('[AI-QUOTA] consume exception:', e && e.message);
        return normalizeQuotaPayload({ ok: false, reason: 'quota_unavailable' });
      }
    });
  }

  // ⚠️ 权限说明（审计 🟡）：本函数直接写 ai_user_membership（含 is_pro 与自定义额度
  // expires_at / token_limit_daily / search_limit_daily），模块内**不做任何角色校验**。
  // 调用方必须已通过管理员校验（requireAdmin）或来自受信任的 Stripe webhook /
  // 邀请码发放流程；禁止在未做权限判断的普通用户路由中调用本函数。
  async function setPro(userName, active, meta) {
    meta = meta || {};
    // 审计要求：记录 setPro 调用，便于发现非管理/webhook 入口的提权调用
    console.warn('[AI-QUOTA] setPro invoked (caller must be admin or trusted webhook-gated):', String(userName || ''), 'active=' + !!active);
    try {
      // 049 起 set_ai_user_pro 支持自定义额度列与 env limits，一次 RPC 原子完成，
      // 不再需要二次 UPDATE（此前二次写入还可能因大小写不一致匹配不到行）。
      var result = await supabase.rpc('set_ai_user_pro', {
        p_user_name: String(userName || ''),
        p_active: !!active,
        p_expires_at: meta.expires_at || null,
        p_stripe_customer_id: meta.stripe_customer_id || null,
        p_stripe_subscription_id: meta.stripe_subscription_id || null,
        p_free_token_limit: FREE_TOKEN_LIMIT,
        p_pro_token_limit: PRO_TOKEN_LIMIT,
        p_free_search_limit: FREE_SEARCH_LIMIT,
        p_token_limit_daily: meta.token_limit_daily !== undefined
          ? normalizeDailyLimit(meta.token_limit_daily)
          : null,
        p_search_limit_daily: meta.search_limit_daily !== undefined
          ? normalizeDailyLimit(meta.search_limit_daily)
          : null
      });
      if (result.error || !result.data) {
        console.error('[AI-QUOTA] setPro unavailable:', result.error && result.error.message);
        return { ok: false, reason: 'quota_unavailable' };
      }
      return normalizeQuotaPayload(result.data);
    } catch (e) {
      console.error('[AI-QUOTA] setPro exception:', e && e.message);
      return { ok: false, reason: 'quota_unavailable' };
    }
  }

  return {
    limits: limits,
    computeBillableTokens: computeBillableTokens,
    normalizeQuotaPayload: normalizeQuotaPayload,
    getQuota: getQuota,
    getQuotaBatch: getQuotaBatch,
    checkBeforeChat: checkBeforeChat,
    recordUsage: recordUsage,
getQuotaBySubject: getQuotaBySubject,
checkBeforeChatBySubject: checkBeforeChatBySubject,
recordUsageBySubject: recordUsageBySubject,
    setPro: setPro
  };
}

module.exports = {
  FREE_TOKEN_LIMIT: FREE_TOKEN_LIMIT,
  PRO_TOKEN_LIMIT: PRO_TOKEN_LIMIT,
  FREE_SEARCH_LIMIT: FREE_SEARCH_LIMIT,
  FREE_5H_TOKEN_LIMIT: FREE_5H_TOKEN_LIMIT,
  FREE_WEEK_TOKEN_LIMIT: FREE_WEEK_TOKEN_LIMIT,
  PRO_5H_TOKEN_LIMIT: PRO_5H_TOKEN_LIMIT,
  PRO_WEEK_TOKEN_LIMIT: PRO_WEEK_TOKEN_LIMIT,
  BASE_MODEL_MULTIPLIER: BASE_MODEL_MULTIPLIER,
  V4_PRO_TOKEN_MULTIPLIER: V4_PRO_TOKEN_MULTIPLIER,
  TOOL_CALL_TOKEN_COST: TOOL_CALL_TOKEN_COST,
  getModelTokenMultiplier: getModelTokenMultiplier,
  limits: limits,
  computeBillableTokens: computeBillableTokens,
  computeToolCallTokens: computeToolCallTokens,
  computeTotalBillableTokens: computeTotalBillableTokens,
  normalizeQuotaPayload: normalizeQuotaPayload,
  getTokenQuotaErrorMessage: getTokenQuotaErrorMessage,
  createAiQuota: createAiQuota
};
