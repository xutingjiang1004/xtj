'use strict';
const { AsyncLocalStorage, AsyncResource } = require('node:async_hooks');
const { assertSafeWebUrl } = require('./web-fetch');
const turnUsage = new AsyncLocalStorage();
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const PRICE_VERSION = 'deepseek-web-2026-10';

function abortError() { return Object.assign(new Error('Web request cancelled'), { name: 'AbortError' }); }
function checkAbort(signal) { if (signal && signal.aborted) throw abortError(); }
// One rolling-window limiter per endpoint, shared by all keys in this process.
// The provider also enforces account-wide limits across application replicas.
function createLimiter(limit = 5, windowMs = 1000) {
  let starts = [], active = 0, timer = null;
  const queue = [];
  function pump() {
    if (timer) { clearTimeout(timer); timer = null; }
    starts = starts.filter(at => Date.now() - at < windowMs);
    while (queue.length && active < limit && starts.length < limit) {
      const job = queue.shift();
      job.signal?.removeEventListener('abort', job.abort);
      if (job.signal?.aborted) { job.reject(abortError()); continue; }
      starts.push(Date.now()); active++;
      Promise.resolve().then(job.fn).then(job.resolve, job.reject).finally(() => { active--; pump(); });
    }
    if (queue.length && starts.length >= limit) timer = setTimeout(pump, Math.max(1, windowMs - (Date.now() - starts[0])));
  }
  return (fn, signal) => new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    if (queue.length >= 50) return reject(new Error('Web service busy'));
    const job = { fn:AsyncResource.bind(fn), signal, resolve, reject, abort: null };
    job.abort = () => { const index = queue.indexOf(job); if (index >= 0) queue.splice(index, 1); reject(abortError()); pump(); };
    signal?.addEventListener('abort', job.abort, { once: true }); queue.push(job); pump();
  });
}
const limiters = { search: createLimiter(), fetch: createLimiter() };
function credentials(options = {}) {
  if (process.env.DEEPSEEK_WEB_ENABLED === 'false') return '';
  // A caller-supplied key is used only for an authenticated official endpoint.
  if (options.deepseekKey) return options.deepseekKey;
  return process.env.DEEPSEEK_WEB_API_KEY || process.env.DEEPSEEK_API_KEY || '';
}
function middleware(req, res, next) {
  if (!/^\/api\/agent\//.test(req.path || req.url || '')) return next();
  turnUsage.run({ search: 0, fetch: 0, successful: 0, empty: 0, failed: 0, unknown: 0 }, () => {
    const original = res.json;
    res.json = function(body) { if (body && body.usage) body = { ...body, usage: enrichUsage(body.usage) }; return original.call(this, body); };
    next();
  });
}
function record(kind, outcome, options, detail = {}) {
  const targets = new Set([turnUsage.getStore(), options.context && (options.context.webUsage ||= { search: 0, fetch: 0, successful: 0, empty: 0, failed: 0, unknown: 0 })]);
  for (const target of targets) if (target) { target[kind]++; target[outcome]++; }
  console.info('[DEEPSEEK-WEB-REQUEST]',JSON.stringify({endpoint:kind,outcome:outcome,price_version:PRICE_VERSION,...detail}));
}
function enrichUsage(usage, context) {
  const web = context?.webUsage || turnUsage.getStore();
  if (!web || !(web.search + web.fetch)) return usage;
  const cost = Math.round(web.successful * 0.005 * 1e6) / 1e6;
  return { ...(usage || {}), web_usage: { ...web, estimated_cost: cost, currency: 'CNY', price_version: PRICE_VERSION, estimated: true } };
}
async function readJson(response) {
  if (Number(response.headers?.get('content-length')) > MAX_BODY_BYTES) throw new Error('Web response too large');
  if (!response.body?.getReader) return response.json();
  const reader = response.body.getReader(), parts = []; let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength; if (size > MAX_BODY_BYTES) throw new Error('Web response too large'); parts.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  } finally { await reader.cancel().catch(() => {}); }
}
// ★ 2026-12-06：冷却从 5 分钟缩短到 90 秒。此前官方源一次 401/402（例如临时欠费或
//   上游抖动）就会让整个搜索链路整整 5 分钟只能走已失效的 Tavily + 免费源，
//   用户看到的就是「工具调用多了/过一会儿搜索就全挂」。
const TOOL_UNAVAILABLE_COOLDOWN_MS = 90 * 1000;
const TOOL_DEGRADED_COOLDOWN_MS = 45 * 1000;
const DEGRADED_FAIL_THRESHOLD = 2;
const toolUnavailableUntil = { search: 0, fetch: 0 };
const consecutiveFailures = { search: 0, fetch: 0 };
function resetCircuit() { toolUnavailableUntil.search = 0; toolUnavailableUntil.fetch = 0; consecutiveFailures.search = 0; consecutiveFailures.fetch = 0; }
function tripCircuit(kind, ms) { toolUnavailableUntil[kind] = Date.now() + ms; }
// ★ 2026-12-06：连续失败达阈值就短冷却，避免每次都白烧一整个单源预算。
function noteFailure(kind) {
  consecutiveFailures[kind] = (consecutiveFailures[kind] || 0) + 1;
  if (consecutiveFailures[kind] >= DEGRADED_FAIL_THRESHOLD) tripCircuit(kind, TOOL_DEGRADED_COOLDOWN_MS);
}
async function request(kind, body, options = {}) {
  // ★ 2026-12-15：调用方可能把工具上下文对象误当 signal 传进来，直接做可选链调用会抛
  //   「options.signal?.addEventListener is not a function」。这里只保留真正的 AbortSignal。
  if (options.signal != null && typeof options.signal.addEventListener !== 'function') options.signal = null;
  const key = credentials(options); if (!key) throw new Error('DeepSeek web not configured');
  const usingDefaultKey = !options.deepseekKey;
  if (usingDefaultKey && toolUnavailableUntil[kind] > Date.now()) {
    throw Object.assign(new Error('DeepSeek web endpoint temporarily skipped'), { code: 'DEEPSEEK_WEB_CIRCUIT_OPEN', http_status: null });
  }
  checkAbort(options.signal);
  return limiters[kind](async () => {
    checkAbort(options.signal);
    const budget = turnUsage.getStore() || (options.context && (options.context.webUsage ||= {search:0,fetch:0,successful:0,empty:0,failed:0,unknown:0}));
    if(budget){
      // ★ 2026-12-06（用户要求：不要在我已有额度之外再限制工具次数）：
      //   单轮网页预算从 60 次 / ¥0.2 放宽到 200 次 / ¥0.5。原值在深入研究、
      //   多轮工具调用时很容易触发 "DeepSeek web turn budget reached"，
      //   之后同一轮的搜索/读取全部立刻失败，表现为「工具调用多了就服务不可用」。
      const maxRequests=Math.max(1,Math.min(200,Math.floor(Number(process.env.DEEPSEEK_WEB_MAX_REQUESTS_PER_TURN))||200));
      const configuredCost=Number(process.env.DEEPSEEK_WEB_MAX_COST_CNY ?? .5);
      const maxCost=Number.isFinite(configuredCost)&&configuredCost>=0?configuredCost:.5;
      if((budget.started||0)>=maxRequests || ((budget.started||0)+1)*5000>Math.round(maxCost*1e6))throw new Error('DeepSeek web turn budget reached');
      budget.started=(budget.started||0)+1;
    }
    const controller = new AbortController(); let sent = false, received = false, accepted = false, recorded = false, httpStatus = null;
    const abort = () => controller.abort();
    options.signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, 12000);
    try {
      checkAbort(options.signal); sent = true;
      const response = await fetch('https://api.deepseek.com/v1/tools/' + kind, {
        method: 'POST', redirect: 'error', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: controller.signal
      });
      received = true;
      httpStatus = response.status;
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        if (usingDefaultKey) {
          // ★ 2026-12-06：401/403/404/402 属于「这个 Key 用不了」，长冷却；
          //   其余（400/429/5xx）属于「这一下不行」，连续两次才短冷却。
          if (httpStatus === 401 || httpStatus === 403 || httpStatus === 404 || httpStatus === 402) tripCircuit(kind, TOOL_UNAVAILABLE_COOLDOWN_MS);
          else noteFailure(kind);
        }
        throw new Error('DeepSeek web status ' + response.status);
      }
      accepted = true;
      if (usingDefaultKey) { toolUnavailableUntil[kind] = 0; consecutiveFailures[kind] = 0; }
      const data = await readJson(response);
      const nonempty = kind === 'search' ? Array.isArray(data.results) && data.results.length > 0 : !!String(data.content || '').trim();
      record(kind, nonempty ? 'successful' : 'empty', options); recorded = true;
      checkAbort(options.signal); return data;
    } catch (error) {
      const code = controller.signal.aborted ? 'DEEPSEEK_WEB_ABORTED' : httpStatus && !accepted ? 'DEEPSEEK_WEB_HTTP_' + httpStatus : received ? 'DEEPSEEK_WEB_INVALID_RESPONSE' : 'DEEPSEEK_WEB_NETWORK';
      if (sent && !recorded) record(kind, accepted || !received || controller.signal.aborted ? 'unknown' : 'failed', options, {code,http_status:httpStatus});
      if (options.signal?.aborted) throw abortError();
      // ★ 2026-12-06：内部 12s 超时 / 网络错误同样计入连续失败。
      //   必须排除「已收到 HTTP 状态码」的失败：那种失败在上面 !response.ok 分支已经计过一次，
      //   这里再计一次会让单次 503 直接达到阈值触发冷却，把官方源整个跳过
      //   （officialOnly 模式必须真的去调官方源，见 tests/deepseek-web-runtime.test.js）。
      if (usingDefaultKey && !accepted && !httpStatus) noteFailure(kind);
      throw Object.assign(new Error('DeepSeek web request failed'),{code,http_status:httpStatus});
    } finally { clearTimeout(timer); options.signal?.removeEventListener('abort', abort); }
  }, options.signal);
}
async function search(query, count, options = {}) {
  const points = Array.from(String(query || '').trim());
  if (!points.length || points.length > 128) throw new Error('Search query must contain 1–128 characters');
  const body = { query: points.join(''), count: Math.max(1, Math.min(50, Math.floor(count) || 10)), need_content: !!options.need_content };
  // ★ 2026-12-02：官方 /v1/tools/search 支持 ori_question（用户原始问题，≤128 字符，
  //   提升查询理解）与 localization（客户端 IP，本地化搜索结果）。均为可选，向后兼容。
  const ori = Array.from(String(options.ori_question || '').trim());
  if (ori.length >= 1 && ori.length <= 128) body.ori_question = ori.join('');
  const localization = String(options.localization || '').trim();
  if (localization && localization.length <= 128) body.localization = localization;
  const data = await request('search', body, options);
  return { results: (data.results || []).slice(0, body.count).map(row => ({
    title: String(row.title || '').slice(0, 200), url: String(row.url || '').slice(0, 8192),
    snippet: String(row.snippet || '').slice(0, 500), summary: String(row.summary || '').slice(0, 2000),
    content: options.need_content ? String(row.content || '').slice(0, 12000) : '',
    source: String(row.site_name || 'deepseek').slice(0, 100), published_at: row.date || '',
    // ★ 保留官方排序/权威度/站点图标元数据，供前端卡片展示站点图标并按权威度/相关度排序。
    rerank_score: (row.rerank_score !== null && row.rerank_score !== undefined && row.rerank_score !== '' && typeof row.rerank_score !== 'boolean' && Number.isFinite(Number(row.rerank_score))) ? Number(row.rerank_score) : null,
    authority: (row.authority !== null && row.authority !== undefined && row.authority !== '' && typeof row.authority !== 'boolean' && Number.isFinite(Number(row.authority))) ? Number(row.authority) : null,
    site_icon: (typeof row.site_icon === 'string' && /^https?:\/\//i.test(row.site_icon.trim())) ? row.site_icon.trim().slice(0, 2048) : null
  })).filter(row => /^https?:\/\//i.test(row.url)), error: null };
}
async function fetchPage(url, options = {}) {
  if (String(url).length > 8192) throw new Error('URL too long');
  checkAbort(options.signal); await assertSafeWebUrl(url); checkAbort(options.signal);
  const data = await request('fetch', { url }, options);
  const content = String(data.content || '');
  if (!content.trim()) throw new Error('Empty web page');
  return { url, title: String(data.title || '').slice(0, 300), content: content.slice(0, 24000), bytes: Buffer.byteLength(content), truncated: content.length > 24000, content_type: 'text/markdown', via_deepseek: true };
}
module.exports = {
  search: async (...args) => require('./ai-request-features').search(() => search(...args)),
  fetchPage: async (...args) => { require('./ai-request-features').assertNetwork(); return fetchPage(...args); },
  credentials, middleware, enrichUsage, createLimiter, resetCircuit
};
