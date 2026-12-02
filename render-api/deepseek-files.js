'use strict';
// 文件解析（小猫AI）：把浏览器上传的 PDF / Word / PPT / 表格 / 电子书 / 纯文本
// 交给 DeepSeek Files API 解析，拿到 file_id；聊天时以 input_file 引用，
// 模型能看到版面、图表与扫描件文字，比本地纯文本抽取强得多。
//
// 设计要点：
//  - API Key 只在服务端，前端永远拿不到；
//  - purpose 字段必须排在 file 之前（官方硬性要求，顺序错了直接 400）；
//  - 图片不走这里：现有视觉链路（内联 image_url + OCR）已经可用，不动它；
//  - 任何失败都返回明确的中文提示，前端静默回落本地解析，聊天不会失败。
//
// ★ 2026-11-16（审计 P0 U-S9 / U-S10）：全站共用一个 DeepSeek 账号，
//   file_id 是账号级全局标识。上传成功后立刻登记归属者；删除接口不再对游客
//   开放，且只有该文件归属者本人可删；聊天/研究链路由 server.js 剥离非本人
//   file_id。未登记或身份不符一律拒绝（fail-closed）。

const fileOwnership = require('./ai-file-ownership').shared;

const FILES_URL = 'https://api.deepseek.com/files';
const MAX_BYTES = 32 * 1024 * 1024;       // 单文件上限（官方 100MiB，这里控制内存与代理超时）
const BODY_LIMIT = '50mb';                 // base64 约为原始大小的 4/3
const DEFAULT_TIMEOUT_MS = 120000;         // 上传 + 解析，官方解析上限 120s
// ★ 2026-12-02：官方 expires_after，避免文件永久堆积触达账号 25GiB / 10,000 文件配额。
//   官方范围 3600~2592000 秒（1 小时~30 天）；默认 30 天，可通过 env 关闭（设为 0）。
const DEFAULT_EXPIRES_SECONDS = 30 * 24 * 3600;
function expiresAfterSeconds(env) {
  const raw = env && env.DEEPSEEK_FILES_EXPIRES_SECONDS;
  if (raw == null || raw === '') return DEFAULT_EXPIRES_SECONDS;
  if (String(raw) === '0' || String(raw).toLowerCase() === 'never') return 0;
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n)) return DEFAULT_EXPIRES_SECONDS;
  return Math.max(3600, Math.min(2592000, n));
}

const LAYOUT_EXTS = new Set(['pdf', 'doc', 'docx', 'ppt', 'pptx']);
const USER_DATA_EXTS = new Set([
  'txt', 'md', 'markdown', 'csv', 'json', 'jsonl', 'xml', 'yaml', 'yml', 'log',
  'js', 'jsx', 'ts', 'tsx', 'py', 'java', 'c', 'cpp', 'h', 'hpp', 'cs', 'go',
  'rs', 'rb', 'php', 'swift', 'kt', 'sql', 'sh', 'css', 'html', 'htm', 'ini',
  'toml', 'tex', 'rtf', 'srt', 'vtt', 'xlsx', 'xls', 'epub', 'mobi'
]);
const DATA_URL_RE = /^data:([^,;\s]+);base64,([A-Za-z0-9+/=\s]+)$/;

function extOf(name) {
  const dot = String(name || '').lastIndexOf('.');
  return dot > 0 ? String(name).slice(dot + 1).toLowerCase() : '';
}

/** 返回 { purpose } 或 null（不支持 / 图片走原视觉链路） */
function purposeFor(name) {
  const ext = extOf(name);
  if (LAYOUT_EXTS.has(ext)) return { purpose: 'rich_layout_recognition' };
  if (USER_DATA_EXTS.has(ext)) return { purpose: 'user_data' };
  return null;
}

/** 文件名只保留安全字符，避免路径穿越与控制字符进入 multipart 头 */
function safeFilename(name) {
  const raw = String(name || 'file').replace(/[\r\n\t]/g, '_');
  const base = raw.split(/[\\/]/).pop() || 'file';
  const cleaned = base.replace(/[^a-zA-Z0-9._\-\u4e00-\u9fa5\u3040-\u30ff]/g, '_').slice(0, 180);
  return cleaned || 'file';
}

function decodeDataUrl(value) {
  const m = DATA_URL_RE.exec(String(value || '').trim());
  if (!m) return null;
  const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  if (!buf.length || buf.length > MAX_BYTES) return null;
  return { buffer: buf, mime: m[1] };
}

function settings(env) {
  const key = String((env && env.DEEPSEEK_API_KEY) || '').trim();
  const enabled = !!key && String((env && env.DEEPSEEK_FILES_ENABLED) || '') !== 'false';
  return { key, enabled };
}

function upstreamMessage(status, detail) {
  switch (status) {
    case 400: return '这个文件的格式不支持或已加密，请换一个文件试试';
    case 408: return '文件上传超时，请压缩后重试';
    case 413: return '文件过大（单个最多 32MB）';
    case 429: return '同时解析的文件太多，请稍后再试';
    case 500: return '文件解析结果不完整，请重试或拆分后上传';
    case 503: return '文件解析服务繁忙，请稍后再试';
    case 504: return '文件解析超时，可能页数过多，请拆分后上传';
    default: return '文件解析失败，请稍后重试' + (detail ? '：' + String(detail).slice(0, 120) : '');
  }
}

function createDeepSeekFiles({
  express, guestAiAuth, rateLimit, adminAuth,
  env = process.env, fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS
}) {
  const router = express.Router();
  // ★ 2026-11-16（U-S9）：删除接口只允许管理员调用。未注入 adminAuth 时
  //   一律 403（fail-closed），避免像原先那样挂 guestAiAuth 把全站文件暴露给游客。
  const deleteGuard = typeof adminAuth === 'function' ? adminAuth : function (req, res) {
    return res.status(403).json({ ok: false, error: '无权删除该文件' });
  };

  router.get('/status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const s = settings(env);
    res.json({ ok: true, available: s.enabled, max_bytes: MAX_BYTES, supported: ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'xlsx', 'xls', 'txt', 'md', 'csv', 'json', 'epub', 'mobi'] });
  });

  // 上传并解析：body = { name, type, data_url }。返回 file_id 供聊天时引用。
  router.post('/upload', guestAiAuth, rateLimit(60000, 12), express.json({ limit: BODY_LIMIT }), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const s = settings(env);
    if (!s.enabled) return res.status(503).json({ ok: false, code: 'files_unconfigured', error: '文件解析服务未配置' });

    const body = req.body || {};
    const filename = safeFilename(body.name);
    const pick = purposeFor(filename);
    if (!pick) return res.status(400).json({ ok: false, code: 'unsupported_file', error: '这种文件暂不支持在线解析，图片可直接发送' });

    const decoded = decodeDataUrl(body.data_url);
    if (!decoded) return res.status(400).json({ ok: false, code: 'invalid_file_data', error: '文件数据无效或超过 32MB' });

    // ★ 官方要求：purpose 必须在 file 之前，否则返回 400。
    //   仅允许已鉴权管理员显式切换 text_recognition/rich_layout_recognition，避免匿名或普通请求篡改计费档位。
    if (req.adminName && LAYOUT_EXTS.has(extOf(filename)) && (body.purpose === 'text_recognition' || body.purpose === 'rich_layout_recognition')) {
      pick.purpose = body.purpose;
    }
    const form = new FormData();
    form.append('purpose', pick.purpose);
    form.append('file', new Blob([decoded.buffer], { type: decoded.mime || 'application/octet-stream' }), filename);
    // 官方 expires_after[anchor]=created_at + expires_after[seconds]，两者必须同时出现。
    const expires = expiresAfterSeconds(env);
    if (expires >= 3600 && expires <= 2592000) {
      form.append('expires_after[anchor]', 'created_at');
      form.append('expires_after[seconds]', String(expires));
    }

    let resp;
    try {
      resp = await fetchImpl(FILES_URL, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + s.key },
        body: form,
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch (err) {
      const aborted = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
      return res.status(aborted ? 504 : 502).json({
        ok: false,
        code: aborted ? 'parse_timeout' : 'upstream_unreachable',
        error: aborted ? '文件解析超时，可能页数过多，请拆分后上传' : '无法连接文件解析服务，请稍后重试'
      });
    }

    let payload = null;
    let rawText = '';
    try { rawText = await resp.text(); } catch (_) {}
    try { payload = JSON.parse(rawText); } catch (_) {}

    if (!resp.ok) {
      const detail = payload && payload.error && payload.error.message ? String(payload.error.message) : rawText;
      console.error('[DEEPSEEK-FILES] upload failed', resp.status, String(detail).slice(0, 200));
      return res.status(resp.status >= 400 && resp.status < 600 ? resp.status : 502).json({
        ok: false,
        code: 'file_' + resp.status,
        error: upstreamMessage(resp.status, '')
      });
    }

    const fileId = payload && payload.id ? String(payload.id) : '';
    if (!/^file-api-[A-Za-z0-9_-]+$/.test(fileId)) {
      console.error('[DEEPSEEK-FILES] unexpected upload response', rawText.slice(0, 200));
      return res.status(502).json({ ok: false, code: 'bad_upload_response', error: '文件解析服务返回异常，请稍后重试' });
    }

    // ★ 2026-11-16（U-S10）：登记 file_id 归属，后续聊天/研究引用时校验。
    //   登记失败不影响本次上传（前端仍可用，只是引用侧会拒绝，属安全降级）。
    fileOwnership.register(fileId, req);

    return res.json({
      ok: true,
      file_id: fileId,
      purpose: pick.purpose,
      filename,
      bytes: decoded.buffer.length,
      expires_after_seconds: expires >= 3600 ? expires : null
    });
  });

  // ★ 2026-12-02：管理员文件巡检 —— 列出账号下已解析文件（官方 GET /files）。
  //   query: limit(1-1000) / after(游标) / order(asc|desc) / purpose。
  router.get('/list', deleteGuard, rateLimit(60000, 20), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const s = settings(env);
    if (!s.enabled) return res.status(503).json({ ok: false, code: 'files_unconfigured', error: '文件解析服务未配置' });
    const q = new URLSearchParams();
    const limit = Math.max(1, Math.min(1000, Math.floor(Number(req.query.limit) || 100)));
    q.set('limit', String(limit));
    if (req.query.after && /^file-api-[A-Za-z0-9_-]+$/.test(String(req.query.after))) q.set('after', String(req.query.after));
    if (req.query.order === 'asc' || req.query.order === 'desc') q.set('order', req.query.order);
    if (['user_data', 'text_recognition', 'rich_layout_recognition'].indexOf(req.query.purpose) >= 0) q.set('purpose', String(req.query.purpose));
    try {
      const resp = await fetchImpl(FILES_URL + '?' + q.toString(), {
        method: 'GET', headers: { Authorization: 'Bearer ' + s.key }, signal: AbortSignal.timeout(15000)
      });
      const payload = await resp.json().catch(() => null);
      if (!resp.ok || !payload || typeof payload !== 'object') return res.status(502).json({ ok: false, code: 'files_list_failed', error: '文件列表查询失败，请稍后重试' });
      const data = Array.isArray(payload.data) ? payload.data : [];
      return res.json({
        ok: true,
        files: data.map(function (f) {
          return { id: f.id, filename: f.filename, bytes: f.bytes, purpose: f.purpose, created_at: f.created_at, expires_at: f.expires_at || null };
        }),
        first_id: payload.first_id || null,
        last_id: payload.last_id || null,
        has_more: payload.has_more === true
      });
    } catch (_) {
      return res.status(502).json({ ok: false, error: '文件列表查询失败，请稍后重试' });
    }
  });

  // ★ 2026-12-02：查询单个文件元信息（官方 GET /files/{file_id}）。
  router.get('/:fileId/meta', deleteGuard, rateLimit(60000, 20), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const s = settings(env);
    if (!s.enabled) return res.status(503).json({ ok: false, code: 'files_unconfigured', error: '文件解析服务未配置' });
    const fileId = String(req.params.fileId || '');
    if (!/^file-api-[A-Za-z0-9_-]+$/.test(fileId)) return res.status(400).json({ ok: false, error: '文件标识无效' });
    try {
      const resp = await fetchImpl(FILES_URL + '/' + encodeURIComponent(fileId), {
        method: 'GET', headers: { Authorization: 'Bearer ' + s.key }, signal: AbortSignal.timeout(15000)
      });
      const payload = await resp.json().catch(() => null);
      if (!resp.ok || !payload || typeof payload !== 'object') return res.status(502).json({ ok: false, code: 'files_meta_failed', error: '文件信息查询失败' });
      return res.json({ ok: true, file: { id: payload.id, filename: payload.filename, bytes: payload.bytes, purpose: payload.purpose, created_at: payload.created_at, expires_at: payload.expires_at || null } });
    } catch (_) {
      return res.status(502).json({ ok: false, error: '文件信息查询失败' });
    }
  });

  // 运维用：删除某个已解析文件。前端不会主动调用（会话历史里的 file_id 需要长期可用）。
  // ★ 2026-11-16（U-S9）：改挂管理员鉴权（deleteGuard），游客/普通用户一律挡在门外。
  //   归属由管理员身份统一把关：文件的上传者通常不是管理员，且进程重启后登记会
  //   丢失，若在删除侧再做 file_id 归属比对会让运维清理彻底失效。归属校验用于
  //   「引用」路径（见 ai-file-ownership.js），两者职责分开。
  router.delete('/:fileId', deleteGuard, rateLimit(60000, 10), async (req, res) => {
    const s = settings(env);
    if (!s.enabled) return res.status(503).json({ ok: false, code: 'files_unconfigured', error: '文件解析服务未配置' });
    const fileId = String(req.params.fileId || '');
    if (!/^file-api-[A-Za-z0-9_-]+$/.test(fileId)) return res.status(400).json({ ok: false, error: '文件标识无效' });
    try {
      const resp = await fetchImpl(FILES_URL + '/' + encodeURIComponent(fileId), {
        method: 'DELETE',
        headers: { Authorization: 'Bearer ' + s.key },
        signal: AbortSignal.timeout(15000)
      });
      try { if (resp.body && typeof resp.body.cancel === 'function') resp.body.cancel().catch(() => {}); } catch (_) {}
      if (resp.ok) fileOwnership.forget(fileId);
      return res.json({ ok: resp.ok, deleted: resp.ok });
    } catch (_) {
      return res.status(502).json({ ok: false, error: '删除失败，请稍后重试' });
    }
  });

  return router;
}

module.exports = {
  createDeepSeekFiles,
  purposeFor,
  safeFilename,
  decodeDataUrl,
  upstreamMessage,
  expiresAfterSeconds,
  DEFAULT_EXPIRES_SECONDS,
  FILES_URL,
  MAX_BYTES,
  BODY_LIMIT
};
