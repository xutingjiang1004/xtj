'use strict';

/**
 * Image → text channel for Cat AI.
 * DeepSeek chat APIs do not yet expose multimodal vision for this product path,
 * so we use OCR (OCR.space) as the understanding channel. Text is injected into
 * the model context; the UI can show an image_ocr result card.
 *
 * Env:
 *   OCR_SPACE_API_KEY  free key from https://ocr.space/ocrapi
 *                      未配置时直接返回明确错误，不再回落 demo key 静默撞限流
 */

var https = require('https');

var OCR_MAX_INPUT_BYTES = 6 * 1024 * 1024;
var OCR_TIMEOUT_MS = 20000;
var OCR_TEXT_MAX = 8000;

// ★ 2026-12-02：DeepSeek 官方独立 OCR 优先通道。
//   POST https://api.deepseek.com/v1/tools/ocr，multipart，purpose 必须排在 file 之前。
//   逐页识别结果里的 <｜ref｜>/<｜box｜> 坐标标记必须清洗，避免污染纯文本展示。
//   未配置 DEEPSEEK_API_KEY 或 DEEPSEEK_OCR_ENABLED=false 时自动只用 OCR.space（旧行为）。
var DEEPSEEK_OCR_URL = 'https://api.deepseek.com/v1/tools/ocr';

function deepseekOcrSettings(env) {
  env = env || process.env;
  var key = String(env.DEEPSEEK_API_KEY || '').trim();
  var enabled = !!key && String(env.DEEPSEEK_OCR_ENABLED || '') !== 'false';
  var purpose = String(env.DEEPSEEK_OCR_PURPOSE || 'text_recognition');
  if (purpose !== 'text_recognition' && purpose !== 'rich_layout_recognition') purpose = 'text_recognition';
  return { key: key, enabled: enabled, purpose: purpose };
}

/** 清洗官方逐页文本里的 <｜ref｜>xxx<｜/ref｜><｜box｜>[[...]]<｜/box｜> 坐标标记，只留纯文字。 */
function stripOcrMarkers(text) {
  return String(text == null ? '' : text)
    .replace(/<｜box｜>[\s\S]*?<｜\/box｜>/g, '')
    .replace(/<｜ref｜>([\s\S]*?)<｜\/ref｜>/g, '$1')
    .replace(/<｜[^｜]*｜>/g, '');
}

/** 用 fetch + FormData 调官方 OCR，返回 { text, provider, chars, page_count } 或 { error }。 */
async function deepseekOcr(buffer, mimeType, fileName, deps) {
  deps = deps || {};
  var s = deepseekOcrSettings(deps.env);
  if (!s.enabled) return { text: '', provider: 'none', error: 'DeepSeek OCR 未配置', chars: 0 };
  var fetchImpl = deps.fetchImpl || fetch;
  var controller = new AbortController();
  var timer = setTimeout(function () { controller.abort(); }, deps.timeoutMs || OCR_TIMEOUT_MS);
  try {
    var form = new FormData();
    // 官方硬性要求：purpose 必须在 file 之前。
    form.append('purpose', s.purpose);
    form.append('file', new Blob([buffer], { type: mimeType || 'image/jpeg' }), fileName || 'image.jpg');
    var resp = await fetchImpl(DEEPSEEK_OCR_URL, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + s.key },
      body: form,
      signal: controller.signal
    });
    var raw = await resp.text();
    var data = null;
    try { data = JSON.parse(raw.replace(/^\s+/, '')); } catch (_) {}
    if (!resp.ok || (data && data.error)) {
      var msg = data && data.error && data.error.message ? String(data.error.message) : ('HTTP ' + resp.status);
      return { text: '', provider: 'deepseek', error: 'DeepSeek OCR 失败：' + msg.slice(0, 160), chars: 0 };
    }
    var pages = (data && data.pages) || [];
    var chunks = [];
    for (var i = 0; i < pages.length; i++) {
      var t = stripOcrMarkers(pages[i] && pages[i].text);
      if (t && String(t).trim()) chunks.push(String(t).trim());
    }
    var text = normalizeOcrText(chunks.join('\n')).slice(0, OCR_TEXT_MAX);
    if (!text) return { text: '', provider: 'deepseek', error: '未识别到文字', chars: 0, page_count: pages.length };
    return { text: text, provider: 'deepseek', chars: text.length, page_count: pages.length, engine: s.purpose, finish_reasons: pages.map(function (p) { return p && p.finish_reason; }) };
  } catch (e) {
    return { text: '', provider: 'deepseek', error: (e && e.message) || 'DeepSeek OCR 请求失败', chars: 0 };
  } finally { clearTimeout(timer); }
}

/**
 * OCR 常把中文竖排/识别噪点拆成「一字一行」。合并单字行，避免前端卡版式崩坏。
 */
function normalizeOcrText(raw) {
  var text = String(raw || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!text.trim()) return '';
  var lines = text.split('\n');
  var out = [];
  var singleRun = [];
  function flushSingles() {
    if (!singleRun.length) return;
    // 连续单字行拼成一行（保留合理换行）
    out.push(singleRun.join(''));
    singleRun = [];
  }
  for (var i = 0; i < lines.length; i++) {
    var line = String(lines[i] || '').replace(/[ \t]+/g, ' ').trim();
    if (!line) {
      flushSingles();
      if (out.length && out[out.length - 1] !== '') out.push('');
      continue;
    }
    // 单字或极短（含标点）→ 视为竖排碎片
    if (line.length <= 2 && !/[a-zA-Z0-9]{2,}/.test(line)) {
      singleRun.push(line);
      continue;
    }
    flushSingles();
    out.push(line);
  }
  flushSingles();
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function httpsFormPost(hostname, pathName, formFields, timeoutMs) {
  return new Promise(function(resolve, reject) {
    var boundary = '----xtjocr' + Date.now().toString(16) + Math.random().toString(16).slice(2);
    var parts = [];
    Object.keys(formFields).forEach(function(key) {
      var value = formFields[key];
      parts.push(
        '--' + boundary + '\r\n' +
        'Content-Disposition: form-data; name="' + key + '"\r\n\r\n' +
        String(value) + '\r\n'
      );
    });
    parts.push('--' + boundary + '--\r\n');
    var body = Buffer.from(parts.join(''), 'utf8');

    var req = https.request({
      protocol: 'https:',
      hostname: hostname,
      port: 443,
      path: pathName,
      method: 'POST',
      headers: {
        'Content-Type': 'multipart/form-data; boundary=' + boundary,
        'Content-Length': body.length,
        Accept: 'application/json'
      },
      rejectUnauthorized: true
    }, function(res) {
      var chunks = [];
      var total = 0;
      // 超限后置位，拦截后续 data/end/error 回调，避免重复 reject 与监听残留
      var overLimit = false;
      res.on('data', function(chunk) {
        if (overLimit) return;
        total += chunk.length;
        if (total > 2 * 1024 * 1024) {
          overLimit = true;
          req.destroy();
          reject(new Error('OCR 响应过大'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', function() {
        if (overLimit) return;
        var raw = Buffer.concat(chunks).toString('utf8');
        resolve({ status: res.statusCode || 0, body: raw });
      });
      res.on('error', function(err) {
        if (overLimit) return;
        reject(err);
      });
    });
    req.setTimeout(timeoutMs || OCR_TIMEOUT_MS, function() {
      req.destroy(new Error('OCR 请求超时'));
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

/**
 * @param {Buffer} buffer
 * @param {string} mimeType
 * @param {string} [fileName]
 * @param {{ sharp?: function }} [deps]
 * @returns {Promise<{ text: string, provider: string, error?: string, chars: number }>}
 */
async function ocrImageBuffer(buffer, mimeType, fileName, deps) {
  deps = deps || {};
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { text: '', provider: 'none', error: '空图片', chars: 0 };
  }
  if (buffer.length > OCR_MAX_INPUT_BYTES) {
    return { text: '', provider: 'none', error: '图片超过 6MB，无法 OCR', chars: 0 };
  }

  var mime = String(mimeType || 'image/jpeg').split(';')[0].toLowerCase();
  if (mime.indexOf('image/') !== 0) {
    return { text: '', provider: 'none', error: '非图片类型', chars: 0 };
  }

  var workBuf = buffer;
  // Shrink large photos to keep OCR latency/payload reasonable (sharp is already a dep).
  try {
    var sharpLib = deps.sharp;
    if (!sharpLib) {
      try { sharpLib = require('sharp'); } catch (_) { sharpLib = null; }
    }
    if (sharpLib && buffer.length > 200 * 1024) {
      // 审计 🟢：pipeline 完成后显式 destroy()，避免 libvips 句柄/内存滞留 GC
      // ★ 与 photo-create.js 对齐：限制解码像素总量，防高维"解压炸弹"图片耗尽内存
      var shrinkImage = sharpLib(buffer, { animated: false, limitInputPixels: 100000000 });
      try {
        workBuf = await shrinkImage
          .rotate()
          .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 82 })
          .toBuffer();
        mime = 'image/jpeg';
      } finally {
        try { shrinkImage.destroy(); } catch (_) {}
      }
    }
  } catch (e) {
    workBuf = buffer;
  }

  // ★ 2026-12-02：优先走 DeepSeek 官方 OCR，成功直接返回；失败时仅在配置了 OCR.space Key 才回退。
  var envObj = deps.env || process.env;
  var ds = deepseekOcrSettings(envObj);
  var dsResult = null;
  if (ds.enabled) {
    dsResult = await deepseekOcr(workBuf, mime, fileName || 'image.jpg', { env: envObj, fetchImpl: deps.fetchImpl });
    if (dsResult && dsResult.text) return dsResult;
  }

  var dataUrl = 'data:' + mime + ';base64,' + workBuf.toString('base64');
  var apiKey = String(envObj.OCR_SPACE_API_KEY || envObj.OCRSPACE_API_KEY || '').trim();
  if (!apiKey) {
    if (dsResult) return dsResult;
    return { text: '', provider: 'none', error: 'OCR 服务未配置（未设置 OCR_SPACE_API_KEY）', chars: 0 };
  }

  try {
    var resp = await httpsFormPost('api.ocr.space', '/parse/image', {
      apikey: apiKey,
      language: 'chs',
      isOverlayRequired: 'false',
      OCREngine: '2',
      scale: 'true',
      detectOrientation: 'true',
      base64Image: dataUrl
    }, OCR_TIMEOUT_MS);

    if (!resp || resp.status < 200 || resp.status >= 300) {
      return {
        text: '',
        provider: 'ocr.space',
        error: 'OCR 服务 HTTP ' + (resp && resp.status || 0),
        chars: 0
      };
    }

    var data;
    try { data = JSON.parse(resp.body); } catch (_) {
      return { text: '', provider: 'ocr.space', error: 'OCR 响应解析失败', chars: 0 };
    }

    if (data && data.IsErroredOnProcessing) {
      var errMsg = Array.isArray(data.ErrorMessage) ? data.ErrorMessage.join('; ') : (data.ErrorMessage || data.ErrorDetails || 'OCR 处理失败');
      return { text: '', provider: 'ocr.space', error: String(errMsg).slice(0, 200), chars: 0 };
    }

    var parts = [];
    var results = (data && data.ParsedResults) || [];
    for (var i = 0; i < results.length; i++) {
      var t = results[i] && results[i].ParsedText;
      if (t && String(t).trim()) parts.push(String(t).trim());
    }
    var text = normalizeOcrText(parts.join('\n')).slice(0, OCR_TEXT_MAX);
    if (!text) {
      return {
        text: '',
        provider: 'ocr.space',
        error: '未识别到文字（可能是纯风景图或手写体过潦草）',
        chars: 0,
        file_name: fileName || ''
      };
    }
    return {
      text: text,
      provider: 'ocr.space',
      chars: text.length,
      file_name: fileName || '',
      engine: 'OCREngine2'
    };
  } catch (e) {
    return {
      text: '',
      provider: 'ocr.space',
      error: (e && e.message) || 'OCR 请求失败',
      chars: 0
    };
  }
}

module.exports = {
  ocrImageBuffer: ocrImageBuffer,
  normalizeOcrText: normalizeOcrText,
  stripOcrMarkers: stripOcrMarkers,
  deepseekOcr: deepseekOcr,
  deepseekOcrSettings: deepseekOcrSettings,
  DEEPSEEK_OCR_URL: DEEPSEEK_OCR_URL,
  OCR_MAX_INPUT_BYTES: OCR_MAX_INPUT_BYTES
};
