'use strict';
// DeepSeek 官方余额查询（小猫 AI）。
// 官方接口：GET https://api.deepseek.com/user/balance（Bearer Auth）
// 返回：{ is_available, balance_infos: [{ currency, total_balance, granted_balance, topped_up_balance }] }
//
// 提供两条路由：
//   1) GET  /api/admin/deepseek/balance —— 管理员查询站点官方 Key 余额，带 45s 短期缓存防刷；
//   2) POST /api/agent/deepseek/balance —— 登录用户用自己配置的 Key（BYOK）查询个人余额。
// 用户 Key 只在内存里透传给官方，绝不落盘、不写日志、不进响应。
// 任何失败都返回明确中文错误，前端据此降级隐藏余额卡片，不影响任何现有链路。

const BALANCE_URL = 'https://api.deepseek.com/user/balance';
const DEFAULT_CACHE_MS = 45000;
const KEY_MAX = 512;

function settings(env) {
  const siteKey = String((env && env.DEEPSEEK_API_KEY) || '').trim();
  const enabled = !!siteKey && String((env && env.DEEPSEEK_BALANCE_ENABLED) || '') !== 'false';
  return { siteKey, enabled };
}

/** 把官方 balance_infos 规范化为前端易用的结构；余额是字符串，这里保留原值并转数值。 */
function normalizeBalance(payload) {
  const data = payload && typeof payload === 'object' ? payload : {};
  const infos = Array.isArray(data.balance_infos) ? data.balance_infos : [];
  const rows = infos.slice(0, 8).map(function (item) {
    const currency = String((item && item.currency) || '').slice(0, 12);
    return {
      currency,
      total_balance: String((item && item.total_balance) ?? ''),
      granted_balance: String((item && item.granted_balance) ?? ''),
      topped_up_balance: String((item && item.topped_up_balance) ?? '')
    };
  });
  return {
    is_available: data.is_available === true,
    balance_infos: rows
  };
}

function upsteamMessage(status) {
  switch (status) {
    case 401:
    case 403: return 'API Key 无效或没有权限，请检查后重试';
    case 429: return '查询过于频繁，请稍后再试';
    case 503: return '余额服务暂时不可用，请稍后重试';
    default: return '余额查询失败，请稍后重试';
  }
}

async function fetchBalance(key, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, timeoutMs || 12000);
  try {
    const resp = await fetchImpl(BALANCE_URL, {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
      signal: controller.signal
    });
    let payload = null;
    try { payload = await resp.json(); } catch (_) {}
    if (!resp.ok) {
      const err = new Error(upsteamMessage(resp.status));
      err.http_status = resp.status;
      throw err;
    }
    return normalizeBalance(payload);
  } finally {
    clearTimeout(timer);
  }
}

function createDeepSeekBalance({
  express, authenticateUser, adminAuth, rateLimit,
  env = process.env, fetchImpl = fetch, timeoutMs = 12000, cacheMs = DEFAULT_CACHE_MS
}) {
  const router = express.Router();
  let cache = { at: 0, value: null };

  // 管理员：站点官方 Key 余额。adminAuth 必备，缺失时一律 403（fail-closed）。
  const guard = typeof adminAuth === 'function' ? adminAuth : function (req, res) {
    return res.status(403).json({ ok: false, error: '需要管理员账号' });
  };

  router.get('/admin/deepseek/balance', guard, function (req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const s = settings(env);
    if (!s.enabled) return res.status(503).json({ ok: false, code: 'balance_unconfigured', error: '站点余额查询未配置' });
    const ttl = Math.max(0, Number(cacheMs) || DEFAULT_CACHE_MS);
    if (cache.value && Date.now() - cache.at < ttl) {
      return res.json(Object.assign({ ok: true, cached: true }, cache.value));
    }
    fetchBalance(s.siteKey, fetchImpl, timeoutMs).then(function (value) {
      cache = { at: Date.now(), value: value };
      return res.json(Object.assign({ ok: true, cached: false }, value));
    }).catch(function (err) {
      return res.status(err.http_status && err.http_status >= 400 && err.http_status < 600 ? err.http_status : 502).json({
        ok: false,
        code: err.http_status === 429 ? 'balance_busy' : 'balance_failed',
        error: (err && err.message) || '余额查询失败，请稍后重试',
        retryable: true
      });
    });
  });

  // BYOK 用户：用自己配置的 Key 查询个人余额。必须登录 + 限流。
  // 注意：小猫 AI 前端 API_BASE = origin + '/api/agent'，故此处用完整路径 /api/agent/...；
  // 管理后台 API_BASE = origin，故上方用 /admin/...。两条路由由 app.use(router) 裸挂载。
  router.post('/api/agent/deepseek/balance', authenticateUser, rateLimit(60000, 6), express.json({ limit: '8kb' }), function (req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const key = String((req.body && req.body.api_key) || '').trim();
    if (!key || key.length > KEY_MAX || !/^sk-[A-Za-z0-9_-]{6,}$/.test(key)) {
      return res.status(400).json({ ok: false, code: 'invalid_key', error: '请填写有效的 DeepSeek API Key' });
    }
    // Key 只用于这一次上游请求，不缓存、不落日志。
    fetchBalance(key, fetchImpl, timeoutMs).then(function (value) {
      return res.json(Object.assign({ ok: true }, value));
    }).catch(function (err) {
      return res.status(err.http_status && err.http_status >= 400 && err.http_status < 600 ? err.http_status : 502).json({
        ok: false,
        code: err.http_status === 401 || err.http_status === 403 ? 'invalid_key' : (err.http_status === 429 ? 'balance_busy' : 'balance_failed'),
        error: (err && err.message) || '余额查询失败，请稍后重试',
        retryable: err.http_status !== 401 && err.http_status !== 403
      });
    });
  });

  return router;
}

module.exports = {
  createDeepSeekBalance,
  normalizeBalance,
  fetchBalance,
  settings,
  BALANCE_URL
};
