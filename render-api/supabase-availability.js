'use strict';
const QUOTA_CODE = 'egress_quota_exceeded';
const QUOTA_MESSAGE = '网站数据服务流量额度已用完，服务暂时受限，请等待恢复';
function createSupabaseAvailability({ fetchImpl = (...args) => fetch(...args), now = () => Date.now() } = {}) {
  let restrictedAt = 0, sequence = 0, observed = 0;
  function restricted() { return restrictedAt > 0 && now() - restrictedAt < 60000; }
  async function transport(...args) {
    // Short-circuit both foreground and background SDK calls during a known
    // quota restriction. Do not extend the cooldown on these synthetic replies:
    // the first real request after it expires must be able to observe recovery.
    if (restricted()) return new Response(JSON.stringify({ message: 'exceed_egress_quota', code: QUOTA_CODE }),
      { status: 402, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    const order = ++sequence, response = await fetchImpl(...args);
    let limited = false;
    if (response.status === 402) {
      try { limited = /exceed_egress_quota/.test(await response.clone().text()); } catch (_) {}
    }
    if (order >= observed && (limited || response.ok)) {
      observed = order; restrictedAt = limited ? now() : 0;
    }
    return response;
  }
  // 覆盖所有直接读写数据库的接口。故意不含 /api/agent：AI 流程的 5xx 多半来自上游模型而不是 Supabase，
  // 在额度受限的 60 秒窗口里把它们统一说成「额度用完」会误导排查。
  function middleware(req, res, next) {
    if (!/^(?:\/api\/(?:users?|profile|photos?|post|feed|uploads|admin|dm|chat|groups|report|my-reports|comments|likes|stats|avatar|oss|announcements|location)(?:\/|$)|\/health$|\/admin(?:\/|$))/.test(req.path)) return next();
    const json = res.json;
    res.json = function (body) {
      const upstreamLimited = body && /exceed_egress_quota|egress_quota_exceeded/.test(String(body.code || '') + ' ' + String(body.error || ''));
      if (upstreamLimited || (restricted() && (res.statusCode >= 500 || (res.statusCode === 400 && body && body.code === 'database_error')))) {
        res.status(402).set('X-XTJ-Service-Status', QUOTA_CODE).set('Cache-Control', 'no-store');
        body = Object.assign({}, body, { ok: false, code: QUOTA_CODE, error: QUOTA_MESSAGE, retryable: false });
      }
      return json.call(this, body);
    };
    next();
  }
  return { transport, middleware, restricted, message: QUOTA_MESSAGE };
}
module.exports = { createSupabaseAvailability, QUOTA_CODE, QUOTA_MESSAGE };
