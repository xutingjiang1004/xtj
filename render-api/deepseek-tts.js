'use strict';
// 文字转语音（小猫AI「朗读」按钮）。DeepSeek 官方 TTS：
//   POST https://api.deepseek.com/v1/tools/tts
//   body: { text, voice_id: stella|tide, format: wav|pcm, filter_markdown }
// 官方原生 format=wav 直接返回 audio/wav 流，这里流式透传，不再全量读 PCM 再拼 44 字节头，
// 降低首字延迟与内存峰值。克隆的 wavHeader 仅保留给旧单测兼容（默认路径不再使用）。
// 无密钥 / 上游失败时返回明确错误，前端自动退回浏览器语音合成，功能不会消失。
const TTS_URL = 'https://api.deepseek.com/v1/tools/tts';
const SAMPLE_RATE = 24000;
// 官方：最多 10,000 计费字符 / 64 KiB 请求体。中文按 2 字符计，留足余量取 9000 计费字符。
const MAX_BILLED_CHARS = 9000;
const MAX_TEXT = MAX_BILLED_CHARS; // 兼容旧导出（旧值 2000）
const MAX_BODY_BYTES = 64 * 1024;
const VOICES = ['stella', 'tide'];

function billedLength(text) {
  // 官方计费：中文字符算 2，其余算 1。
  let n = 0;
  for (const ch of String(text || '')) n += /[\u3400-\u9fff\uf900-\ufaff]/.test(ch) ? 2 : 1;
  return n;
}

function wavHeader(pcmBytes) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcmBytes, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcmBytes, 40);
  return header;
}

function settings(env) {
  const key = String((env && env.DEEPSEEK_API_KEY) || '').trim();
  const enabled = !!key && String((env && env.DEEPSEEK_TTS_ENABLED) || '') !== 'false';
  return { key, enabled };
}

function normalizeVoice(value) {
  const voice = String(value || '').trim().toLowerCase();
  return VOICES.indexOf(voice) >= 0 ? voice : VOICES[0];
}

// 去掉 Markdown 记号对朗读没有意义的部分（代码块、表格、链接地址），保留可读文字。
function speakableText(value, maxBilled) {
  let text = String(value == null ? '' : value);
  text = text.replace(/```[\s\S]*?```/g, ' ').replace(/`([^`]*)`/g, '$1');
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  text = text.replace(/^\s*\|.*\|\s*$/gm, ' ').replace(/[#>*_~]+/g, ' ');
  text = text.replace(/\s+/g, ' ').trim();
  const limit = maxBilled || MAX_BILLED_CHARS;
  // 按计费字符裁剪（中文占 2）。
  let out = '', billed = 0;
  for (const ch of text) {
    const w = /[\u3400-\u9fff\uf900-\ufaff]/.test(ch) ? 2 : 1;
    if (billed + w > limit) break;
    out += ch; billed += w;
  }
  return out;
}

function upstreamError(status) {
  switch (status) {
    case 400: return { code: 'tts_content_risk', error: '内容未通过审核，无法朗读', status: 400 };
    case 413: return { code: 'tts_too_large', error: '文本过长，请分段朗读', status: 413 };
    case 429: return { code: 'tts_busy', error: '朗读请求过多，请稍后再试', status: 429 };
    case 503: return { code: 'tts_unavailable', error: '朗读服务繁忙，请稍后再试', status: 503 };
    case 504: return { code: 'tts_timeout', error: '朗读超时，请重试', status: 504 };
    default: return { code: 'tts_failed', error: '朗读服务暂时不可用', status: 502 };
  }
}

function createDeepSeekTts({ express, guestAiAuth, rateLimit, env = process.env, fetchImpl = fetch, timeoutMs = 60000 }) {
  const router = express.Router();
  router.get('/status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, available: settings(env).enabled, voices: VOICES, sample_rate: SAMPLE_RATE, format: 'wav' });
  });
  router.post('/', guestAiAuth, rateLimit(60000, 10), express.json({ limit: '64kb' }), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const s = settings(env);
    if (!s.enabled) return res.status(503).json({ ok: false, code: 'tts_unconfigured', error: '语音朗读服务未配置' });
    const text = speakableText(req.body && req.body.text);
    if (!text) return res.status(400).json({ ok: false, code: 'empty_text', error: '没有可朗读的文字' });
    if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) {
      return res.status(400).json({ ok: false, code: 'text_too_long', error: '文本过长，请分段朗读' });
    }
    const voice = normalizeVoice(req.body && req.body.voice);
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timer = setTimeout(abort, timeoutMs);
    res.once('close', abort);
    try {
      const upstream = await fetchImpl(TTS_URL, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + s.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice_id: voice, format: 'wav', filter_markdown: true }),
        signal: controller.signal
      });
      if (!upstream.ok) {
        try { if (upstream.body && typeof upstream.body.cancel === 'function') upstream.body.cancel().catch(() => {}); } catch (_) {}
        const mapped = upstreamError(upstream.status);
        console.warn('[TTS] upstream status ' + upstream.status);
        return res.status(mapped.status).json({ ok: false, code: mapped.code, error: mapped.error, retryable: upstream.status !== 400 });
      }
      // 官方 format=wav 直接流式透传：拿到首个非空音频块后再写 audio/wav 响应头，
      // 避免空流或失败时把 JSON 错误体标成 audio/wav；写入遵循背压。
      if (!upstream.body || !upstream.body.getReader) {
        const buf = Buffer.from(await upstream.arrayBuffer());
        if (!buf.length) return res.status(502).json({ ok: false, code: 'tts_empty', error: '朗读服务没有返回音频', retryable: true });
        res.setHeader('Content-Type', 'audio/wav');
        res.setHeader('Cache-Control', 'no-store');
        return res.end(buf);
      }
      const reader = upstream.body.getReader();
      let bytes = 0;
      let headersWritten = false;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.length) {
            if (res.destroyed || res.writableEnded) break;
            if (!headersWritten) {
              res.setHeader('Content-Type', 'audio/wav');
              res.setHeader('Cache-Control', 'no-store');
              headersWritten = true;
            }
            bytes += value.length;
            const ok = res.write(Buffer.from(value));
            if (!ok) {
              await new Promise((resolve) => {
                const finish = () => {
                  res.removeListener('drain', finish);
                  res.removeListener('close', finish);
                  res.removeListener('error', finish);
                  resolve();
                };
                res.once('drain', finish);
                res.once('close', finish);
                res.once('error', finish);
              });
              if (res.destroyed || res.writableEnded) break;
            }
          }
        }
      } finally {
        try { Promise.resolve(reader.cancel()).catch(() => {}); } catch (_) {}
      }
      if (!bytes) {
        if (!res.headersSent && !res.writableEnded) {
          return res.status(502).json({ ok: false, code: 'tts_empty', error: '朗读服务没有返回音频', retryable: true });
        }
        return;
      }
      if (!res.destroyed && !res.writableEnded) return res.end();
      return;
    } catch (error) {
      if (res.headersSent || res.writableEnded) { try { res.destroy(); } catch (_) {} return; }
      const timedOut = controller.signal.aborted;
      const mapped = timedOut ? { code: 'tts_timeout', error: '朗读超时，请重试' } : { code: 'tts_failed', error: '朗读服务暂时不可用' };
      res.status(timedOut ? 504 : 502).json({ ok: false, code: mapped.code, error: mapped.error, retryable: true });
    } finally { clearTimeout(timer); res.removeListener('close', abort); }
  });
  return router;
}

module.exports = { createDeepSeekTts, wavHeader, speakableText, normalizeVoice, settings, upstreamError, SAMPLE_RATE, MAX_TEXT, MAX_BILLED_CHARS, VOICES };
