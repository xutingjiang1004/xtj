'use strict';

const { randomUUID } = require('node:crypto');

const SENSITIVE_READS = new Set([
  '/admin/users', '/admin/user-data', '/admin/user-profile', '/admin/user-location-history',
  '/admin/login-events', '/admin/stats/online', '/admin/users-with-email',
  '/admin/email-history', '/admin/email-recipient-history',
  '/admin/data', '/admin/stats/users', '/admin/ai-agent/config', '/admin/ai-agent/effective-prompt',
  '/admin/ai-agent/invite-codes', '/admin/ai-agent/invite-redemptions', '/admin/ai-agent/pro-users',
  '/admin/ai-agent/users', '/admin/ai-agent/conversations', '/admin/ai-agent/conversation',
  '/admin/ai-agent/export-training'
]);

function operationPath(req) {
  const path = String(req.originalUrl || req.url || '').split('?')[0].replace(/\/$/, '').toLowerCase();
  // Keep route shapes, never invitation codes, query strings, bodies or credentials.
  return path.replace(/(\/admin\/ai-agent\/invite-codes)\/[^/]+$/, '$1/:code')
    .replace(/(\/admin\/user)\/(?!resolve-location$|resolve-ip$)[^/]+$/, '$1/:userName')
    .replace(/(\/admin\/(?:post|photo|comment|announcement|ban|mute|blacklist|report|email-job))\/[^/]+/, '$1/:id')
    .slice(0, 160);
}

// readFailOpen（2026-11-29）：敏感「只读」查询（查看用户对话记录等）的审计写入失败时，
//   降级放行而不 503。审计服务（posts 表写入）抖动不应让管理员完全无法查看数据；
//   写操作仍严格 fail-closed（未留痕不得执行），安全语义不变。
// 2026-12-01 性能优化：readFailOpen=true 的只读查询改用更短超时（<=1200ms）+ 30s 故障冷却，
//   且响应阶段改为后台异步落完成态（不阻塞 res.json 也不给只读查询挂误导性的 audit_pending 警告）；
//   所有写操作及 readFailOpen=false 默认模式保持原同步 fail-closed 语义不变。
function createAdminAuditTrail({ supabase, marker = '__admin_audit__', timeoutMs = 5000, readFailOpen = false }) {
  var readAuditCooldownUntil = 0;
  var READ_AUDIT_COOLDOWN_MS = 30000;
  async function confirmed(build, limitMs) {
    const effectiveTimeout = limitMs && limitMs > 0 ? limitMs : timeoutMs;
    const controller = new AbortController();
    let timer;
    try {
      const query = build();
      const exec = (query && typeof query.abortSignal === 'function')
        ? query.abortSignal(controller.signal)
        : query;
      const result = await Promise.race([exec, new Promise((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(Error('audit_timeout')); }, effectiveTimeout);
      })]);
      if (!result || result.error || !result.data || !result.data.id) throw Error('audit_not_persisted');
      return result.data;
    } finally { clearTimeout(timer); }
  }

  async function middleware(req, res, next) {
    const route = operationPath(req), method = String(req.method || 'GET').toUpperCase();
    // Session revocation must remain available when audit storage is down.
    if (route === '/admin/logout') return next();
    if (['GET', 'HEAD', 'OPTIONS'].includes(method) && !SENSITIVE_READS.has(route)) return next();
    const operator = req.adminName || req.userName;
    if (!operator) return res.status(403).json({ ok: false, code: 'admin_required', error: '需要管理员身份' });
    const id = randomUUID();
    const rawPath = String(req.originalUrl || req.url || '').split('?')[0];
    const resource = rawPath.match(/\/admin\/(?:post|photo|comment|announcement|ban|mute|blacklist|report|email-job)\/([\da-f-]+)(?:\/|$)/i);
    const resourceId = resource && /^(?:\d{1,20}|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})$/i.test(resource[1]) ? resource[1] : '';
    let target = req.query && req.query.user_name || req.body && req.body.user_name;
    if (!target) {
      const account = rawPath.match(/\/admin\/user\/([^/]+)\/?$/i);
      try { if (account) target = decodeURIComponent(account[1]); } catch (_) {}
    }
    const targetName = typeof target === 'string' && /^[\u4e00-\u9fa5a-zA-Z0-9_]{2,20}$/.test(target) ? target : '';
    const intent = {
      action: method.toLowerCase() + ':' + route,
      operator,
      detail: 'method=' + method + '; route=' + route + (resourceId ? '; resource_id=' + resourceId : '') + (targetName ? '; target_user=' + targetName : ''),
      timestamp: new Date().toISOString(),
      request_id: id,
      status: 'started',
      outcome: 'unconfirmed'
    };
    var isReadOnly = ['GET', 'HEAD', 'OPTIONS'].includes(method);
    if (readFailOpen && isReadOnly && Date.now() < readAuditCooldownUntil) {
      return next();
    }
    var insertTimeoutMs = (readFailOpen && isReadOnly) ? Math.min(timeoutMs, 1200) : timeoutMs;
    try {
      // A durable intent must exist BEFORE an action or sensitive read starts.
      // A crash leaves an explicitly unconfirmed operation instead of no record.
      await confirmed(() => supabase.from('posts').insert([{
        id, user_name: operator, media_type: marker, media_url: intent.action,
        content: JSON.stringify(intent), actor_key: 'audit_request:' + id, visibility: 'private'
      }]).select('id').single(), insertTimeoutMs);
    } catch (_) {
      // 只读查询降级放行：查看类操作不改动任何数据，审计写入故障不应阻断管理员查看。
      // 写操作（POST/PUT/DELETE）保持 fail-closed：未落审计留痕不得执行。
      if (readFailOpen && isReadOnly) {
        readAuditCooldownUntil = Date.now() + READ_AUDIT_COOLDOWN_MS;
        try { console.warn('[ADMIN-AUDIT] read fail-open (audit storage unavailable, cooldown 30s): ' + method + ' ' + route); } catch (e) {}
        return next();
      }
      return res.status(503).json({ ok: false, code: 'admin_audit_unavailable',
        error: '审计服务暂不可用，操作尚未执行，请稍后重试', retryable: true });
    }

    let finishing = false;
    async function finish(status, body) {
      const httpStatus = res.statusCode || 200;
      const failed = httpStatus >= 400 || body && body.ok === false;
      const outcome = status === 'interrupted' ? 'unconfirmed' : body && body.partial ? 'partial' : failed ? 'failed' : 'succeeded';
      const record = { ...intent, status, outcome, http_status: httpStatus, completed_at: new Date().toISOString() };
      // Store a bounded error CODE, never an upstream error/body or private content.
      if (body && typeof body.code === 'string' && /^[a-z0-9_-]{1,80}$/i.test(body.code)) record.result_code = body.code;
      await confirmed(() => supabase.from('posts').update({ content: JSON.stringify(record) })
        .eq('id', id).eq('media_type', marker).select('id').single(), insertTimeoutMs);
    }

    const sendJson = res.json.bind(res);
    res.json = function(body) {
      if (finishing) return sendJson(body);
      finishing = true;
      if (readFailOpen && isReadOnly) {
        // 只读查询在已落入开始留痕后立即返回响应，后台异步写回完成态，
        // 避免二次 posts UPDATE 拖慢响应或给无害读请求挂上 audit_pending 告警。
        finish('completed', body).catch(() => {
          readAuditCooldownUntil = Date.now() + READ_AUDIT_COOLDOWN_MS;
        });
        return sendJson(body);
      }
      return finish('completed', body).then(() => sendJson(body), () => {
        // The business action may already have committed. Preserve its result
        // and the durable intent; never encourage a second execution.
        const safeBody = (body && typeof body === 'object' && !Array.isArray(body)) ? body : { data: body };
        return sendJson({ ...safeBody, audit_pending: true, audit_request_id: id,
          audit_warning: '操作结果已返回，审计结果尚未确认，请勿重复执行，可在操作审计中核对' });
      });
    };
    res.once('finish', () => {
      if (finishing) return;
      finishing = true;
      finish('completed', { ok: (res.statusCode || 200) < 400 }).catch(() => {
        if (readFailOpen && isReadOnly) readAuditCooldownUntil = Date.now() + READ_AUDIT_COOLDOWN_MS;
      });
    });
    res.once('close', () => {
      if (finishing) return;
      finishing = true;
      finish('interrupted').catch(() => {});
    });
    return next();
  }
  return { middleware };
}

module.exports = { createAdminAuditTrail, operationPath };
