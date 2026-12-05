'use strict';
// 调自定义小猫模型：Hugging Face Space 上的 Qwen2.5-VL-7B 微调版（Gradio + ZeroGPU）。
// Gradio 两步协议：POST /gradio_api/call/chat 拿 event_id，
// 再 GET /gradio_api/call/chat/<event_id> 等 SSE 的 complete 事件。
// 任何失败（HTTP 错误、error 事件、空回复、超时、流提前结束）都抛错，
// 由调用方回落到 callDeepSeekAI。这里不重试：失败就回落，别在 Space 冷启动时反复烧额度。

// 后端模型名（done 事件 / 落库 / 记账里用的名字，和 Space 的模型仓库对应）。
const CAT_CUSTOM_MODEL_ID = 'xtj-cat-qwen2.5-vl-7b';
const DEFAULT_TIMEOUT_MS = 180000;

function getSpaceUrl() {
  return String(process.env.CAT_CUSTOM_MODEL_URL || '').replace(/\/+$/, '');
}

function getSpaceToken() {
  return String(process.env.CAT_CUSTOM_MODEL_TOKEN || '');
}

function getTimeoutMs() {
  var t = Number(process.env.CAT_CUSTOM_MODEL_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);
  return Number.isFinite(t) && t > 0 ? t : DEFAULT_TIMEOUT_MS;
}

function isCatCustomModelEnabled() {
  return process.env.CAT_CUSTOM_MODEL_ENABLED === 'true';
}

function authHeaders() {
  var token = getSpaceToken();
  return token ? { Authorization: 'Bearer ' + token } : {};
}

function extractReply(data) {
  // Gradio complete 事件的 data 有三种形态，都取第一个输出：
  //   ["reply"] / { data: ["reply"] } / { output: { data: ["reply"] } }
  if (typeof data === 'string') return data;
  if (Array.isArray(data)) return typeof data[0] === 'string' ? data[0] : '';
  if (data && typeof data === 'object') {
    if (Array.isArray(data.data) && typeof data.data[0] === 'string') return data.data[0];
    if (data.output && Array.isArray(data.output.data) && typeof data.output.data[0] === 'string') return data.output.data[0];
  }
  return '';
}

// 读 Gradio SSE 流，等 complete 事件；分片到达也没关系（按行增量解析）。
async function waitForCompleteEvent(resp) {
  var reader = resp.body && typeof resp.body.getReader === 'function' ? resp.body.getReader() : null;
  if (!reader) throw new Error('custom model SSE body 不可读');
  var decoder = new TextDecoder();
  var buf = '';
  var curEvent = '';
  var curData = [];

  function dispatch() {
    var type = (curEvent || 'message').trim();
    var raw = curData.join('\n');
    curEvent = '';
    curData = [];
    if (!raw.trim()) return null;
    var parsed = null;
    try { parsed = JSON.parse(raw); } catch (_) { parsed = raw; }
    return { type: type, data: parsed, raw: raw };
  }

  // 处理 buf 里所有完整行；收到 complete 就返回回复字符串，否则返回 null（继续等）。
  function pump() {
    var idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      var line = buf.slice(0, idx).replace(/\r$/, '');
      buf = buf.slice(idx + 1);
      if (!line.trim()) {
        var evt = dispatch();
        if (evt && evt.type === 'complete') {
          var reply = extractReply(evt.data);
          if (!reply.trim()) throw new Error('custom model 空回复');
          return reply;
        }
        if (evt && evt.type === 'error') {
          throw new Error('custom model error 事件：' + String(evt.raw).slice(0, 200));
        }
        // generating / progress 等事件忽略，继续等 complete。
        continue;
      }
      if (line.indexOf('event:') === 0) curEvent = line.slice(6).trim();
      else if (line.indexOf('data:') === 0) curData.push(line.slice(5).replace(/^ /, ''));
      // ':' 开头的注释行（心跳）忽略。
    }
    return null;
  }

  try {
    for (;;) {
      var step = await reader.read();
      if (step.done) break;
      buf += decoder.decode(step.value, { stream: true });
      var done = pump();
      if (typeof done === 'string') return done;
    }
    buf += decoder.decode();
    var tail = pump();
    if (typeof tail === 'string') return tail;
  } finally {
    try { await reader.cancel(); } catch (_) {}
  }
  throw new Error('custom model 流提前结束，未收到 complete');
}

async function callCatCustomModel(messages, opts) {
  var spaceUrl = getSpaceUrl();
  if (!spaceUrl) throw new Error('CAT_CUSTOM_MODEL_URL 未配置');
  var timeoutMs = getTimeoutMs();
  var ctrl = new AbortController();
  var timer = setTimeout(function() { try { ctrl.abort(); } catch (_) {} }, timeoutMs);
  var outerSignal = opts && opts.signal;
  function onOuterAbort() { try { ctrl.abort(); } catch (_) {} }
  if (outerSignal) {
    if (outerSignal.aborted) {
      clearTimeout(timer);
      throw new Error('custom model 请求已取消');
    }
    outerSignal.addEventListener('abort', onOuterAbort, { once: true });
  }
  try {
    var postResp = await fetch(spaceUrl + '/gradio_api/call/chat', {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' }, authHeaders()),
      body: JSON.stringify({ data: [JSON.stringify(messages)] }),
      signal: ctrl.signal
    });
    if (!postResp.ok) throw new Error('custom model HTTP ' + postResp.status);
    var postData = await postResp.json();
    var eventId = postData && (postData.event_id || (postData.data && postData.data.event_id));
    if (!eventId) throw new Error('custom model 未返回 event_id');
    var getResp = await fetch(spaceUrl + '/gradio_api/call/chat/' + encodeURIComponent(String(eventId)), {
      method: 'GET',
      headers: Object.assign({ Accept: 'text/event-stream' }, authHeaders()),
      signal: ctrl.signal
    });
    if (!getResp.ok) throw new Error('custom model HTTP ' + getResp.status);
    return await waitForCompleteEvent(getResp);
  } catch (e) {
    if (e && e.name === 'AbortError') {
      if (outerSignal && outerSignal.aborted) throw new Error('custom model 请求已取消');
      throw new Error('custom model 超时（' + timeoutMs + 'ms）');
    }
    throw e;
  } finally {
    clearTimeout(timer);
    if (outerSignal) {
      try { outerSignal.removeEventListener('abort', onOuterAbort); } catch (_) {}
    }
  }
}

module.exports = { callCatCustomModel, isCatCustomModelEnabled, CAT_CUSTOM_MODEL_ID };
