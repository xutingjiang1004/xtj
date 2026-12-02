'use strict';
// 语音转文字（小猫AI 麦克风、聊天语音）。浏览器把录音发到这里，服务端转发给转写接口。
// 支持两种通道：
//   - DeepSeek 官方 ASR：POST https://api.deepseek.com/v1/tools/asr
//     multipart/form-data，字段 file，仅支持 16-bit PCM WAV / Ogg Opus，≤8MiB，≤120s。
//   - Groq Whisper（原通道）：兼容 webm/m4a/mp3 等浏览器常见录音格式。
// 通道选择：VOICE_TRANSCRIPTION_PROVIDER = deepseek | groq | auto（默认 auto：
//   DeepSeek 支持且格式匹配时走 DeepSeek，否则走 Groq；格式不匹配且不兼容时回退 Groq）。
// 录音只在内存里转发一次，不落盘、不写日志。没有配置密钥时返回「未配置」，浏览器退回本机识别。
const DEEPSEEK_ASR_URL = 'https://api.deepseek.com/v1/tools/asr';
const DEEPSEEK_MAX_BYTES = 8 * 1024 * 1024;
const TYPES = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a', 'audio/aac': 'aac', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'video/webm': 'webm', 'video/mp4': 'm4a' };
const MAX_BYTES = 12 * 1024 * 1024;
const DEFAULT_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const DEFAULT_MODEL = 'whisper-large-v3-turbo';
const HINT = '以下是普通话的句子，使用简体中文，夹杂的 English words 保持英文原文。';

function settings(env) {
  const provider = String((env && env.VOICE_TRANSCRIPTION_PROVIDER) || 'auto').trim().toLowerCase();
  const deepseekKey = String((env && env.DEEPSEEK_API_KEY) || '').trim();
  const deepseekEnabled = !!deepseekKey && String((env && env.DEEPSEEK_ASR_ENABLED) || '') !== 'false' && (provider === 'deepseek' || provider === 'auto');
  const key = String(env.VOICE_TRANSCRIPTION_API_KEY || env.CHAT_TRANSCRIPTION_API_KEY || '').trim();
  const url = String(env.VOICE_TRANSCRIPTION_URL || (env.VOICE_TRANSCRIPTION_API_KEY ? '' : env.CHAT_TRANSCRIPTION_URL) || DEFAULT_URL).trim();
  const model = String(env.VOICE_TRANSCRIPTION_MODEL || (env.VOICE_TRANSCRIPTION_API_KEY ? '' : env.CHAT_TRANSCRIPTION_MODEL) || DEFAULT_MODEL).trim();
  const groqEnabled = provider !== 'deepseek' && !!key && /^https:\/\//.test(url);
  return { provider, deepseekKey, deepseekEnabled, key, url, model, groqEnabled, enabled: deepseekEnabled || groqEnabled };
}
function describeConfig(env = process.env) {
  const s = settings(env);
  let host = ''; try { host = new URL(s.url).host; } catch (_) {}
  return '[VOICE-CONFIG] provider=' + s.provider + ' deepseek=' + (s.deepseekEnabled ? 'set' : 'off') + ' groq_key=' + (s.key ? 'set' : 'missing') + ' host=' + (host || 'invalid') + ' model=' + s.model + ' enabled=' + s.enabled;
}
function cleanTranscript(value) {
  let text = String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  text = text.replace(/<\|[^|>]*\|>/g, '').trim();
  if (/^(?:字幕|字幕由|請不吝點贊|请不吝点赞|谢谢观看|謝謝觀看|thanks for watching|thank you\.?)[\s\S]{0,24}$/i.test(text) && text.length <= 30) return '';
  return text.slice(0, 5000);
}
// DeepSeek 官方只接受 16-bit PCM WAV 或 Ogg Opus。
function deepseekAccepts(ext, mime) {
  return ext === 'wav' || (ext === 'ogg' && /ogg/.test(mime));
}
function asrError(status) {
  switch (status) {
    case 400: return { code: 'transcription_bad_format', error: '音频格式不支持，请重试', status: 400 };
    case 408: return { code: 'transcription_timeout', error: '上传超时，请重试', status: 408 };
    case 413: return { code: 'transcription_too_large', error: '录音过大，请缩短后重试', status: 413 };
    case 429: return { code: 'transcription_busy', error: '语音识别繁忙，请稍后再试', status: 429 };
    case 503: return { code: 'transcription_unavailable', error: '语音识别服务繁忙，请稍后再试', status: 503 };
    case 504: return { code: 'transcription_timeout', error: '语音识别超时，请重试', status: 504 };
    default: return { code: 'transcription_failed', error: '语音识别服务暂时不可用', status: 502 };
  }
}

function createVoiceTranscribe({ express, authenticateUser, rateLimit, env = process.env, fetchImpl = fetch, timeoutMs = 45000 }) {
  const router = express.Router();
  router.get('/status', authenticateUser, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const s = settings(env);
    res.json({ ok: true, available: s.enabled, provider: s.deepseekEnabled ? 'deepseek' : (s.groqEnabled ? 'groq' : 'none') });
  });
  router.post('/', authenticateUser, rateLimit(60000, 12), express.raw({ type: () => true, limit: MAX_BYTES }), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const s = settings(env);
    if (!s.enabled) return res.status(503).json({ ok: false, code: 'transcription_unconfigured', error: '服务端语音识别尚未配置' });
    const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const ext = TYPES[type];
    const body = Buffer.isBuffer(req.body) ? req.body : null;
    if (!ext) return res.status(415).json({ ok: false, code: 'unsupported_audio', error: '不支持的录音格式' });
    if (!body || !body.length) return res.status(400).json({ ok: false, code: 'empty_audio', error: '没有收到录音' });
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timer = setTimeout(abort, timeoutMs);
    res.once('close', abort);
    try {
      const useDeepseek = s.deepseekEnabled && deepseekAccepts(ext, type) && body.length <= DEEPSEEK_MAX_BYTES;
      const upstream = useDeepseek
        ? await (async () => {
            const form = new FormData();
            form.append('file', new Blob([body], { type }), 'voice.' + ext);
            return fetchImpl(DEEPSEEK_ASR_URL, { method: 'POST', headers: { Authorization: 'Bearer ' + s.deepseekKey }, body: form, signal: controller.signal });
          })()
        : await (async () => {
            if (!s.groqEnabled) {
              const err = new Error('当前录音格式需要 Groq 转写通道，但未配置');
              err.code = 'transcription_no_fallback';
              throw err;
            }
            const form = new FormData();
            form.append('model', s.model);
            form.append('response_format', 'json');
            form.append('temperature', '0');
            form.append('prompt', HINT);
            form.append('file', new Blob([body], { type }), 'voice.' + ext);
            return fetchImpl(s.url, { method: 'POST', headers: { Authorization: 'Bearer ' + s.key }, body: form, signal: controller.signal });
          })();
      if (!upstream.ok) {
        try { if (upstream.body && typeof upstream.body.cancel === 'function') upstream.body.cancel().catch(() => {}); } catch (_) {}
        const mapped = asrError(upstream.status);
        console.warn('[VOICE] upstream status ' + upstream.status + ' via ' + (useDeepseek ? 'deepseek' : 'groq'));
        return res.status(mapped.status).json({ ok: false, code: mapped.code, error: mapped.error, retryable: upstream.status !== 400 });
      }
      const data = await upstream.json().catch(() => null);
      // DeepSeek 返回 { text, duration_ms }；Groq 返回 { text }。
      const text = cleanTranscript(data && data.text);
      return res.json({ ok: true, text, provider: useDeepseek ? 'deepseek' : 'groq', duration_ms: Number(useDeepseek && data && data.duration_ms) || 0 });
    } catch (error) {
      if (res.headersSent || res.writableEnded) return;
      const timedOut = controller.signal.aborted;
      const noFallback = error && error.code === 'transcription_no_fallback';
      return res.status(timedOut ? 504 : (noFallback ? 415 : 502)).json({
        ok: false,
        code: timedOut ? 'transcription_timeout' : (noFallback ? 'unsupported_audio' : 'transcription_failed'),
        error: timedOut ? '语音识别超时，请重试' : (noFallback ? '当前录音格式暂不支持，请使用 WAV 或 OGG 录音' : '语音识别服务暂时不可用，请重试'),
        retryable: !noFallback
      });
    } finally { clearTimeout(timer); res.removeListener('close', abort); }
  });
  return router;
}

module.exports = { createVoiceTranscribe, cleanTranscript, describeConfig, settings, deepseekAccepts, asrError, DEEPSEEK_ASR_URL, MAX_BYTES, DEEPSEEK_MAX_BYTES };
