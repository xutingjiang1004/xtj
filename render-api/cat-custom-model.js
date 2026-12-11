'use strict';
// 调自定义小猫模型：Hugging Face Space 上的 Qwen2.5-VL-7B 微调版（Gradio + ZeroGPU）。
// Gradio 两步协议：POST /gradio_api/call/chat 拿 event_id，
// 再 GET /gradio_api/call/chat/<event_id> 等 SSE 的 complete 事件。
// 任何失败（HTTP 错误、error 事件、空回复、超时、流提前结束）都抛错，
// 由调用方回落到 callDeepSeekAI。这里不重试：失败就回落，别在 Space 冷启动时反复烧额度。
// ★ 2026-12-11：失败时顺手唤醒 Space（见 wakeSpace）。免费 Space 久不用会休眠，
//   休眠时调它 404/超时，只能回落；唤醒请求让 HF 开始启动容器，1–2 分钟后下一条消息就能走 7B，
//   用户不用再手动去 HF 点重启。

// 后端模型名（done 事件 / 落库 / 记账里用的名字，和 Space 的模型仓库对应）。
const CAT_CUSTOM_MODEL_ID = 'xtj-cat-qwen2.5-vl-7b';
// ★ 2026-12-06：Space 冷启动/故障时，旧默认 180s 会让每条消息都先卡三分钟才回落 DeepSeek；
//   ZeroGPU 冷启动通常需要 20-35s，单次超时设为 35s（上限 45s），冷却缩到 90s，
//   既避免长时间卡死，也不会因一次冷启动就把 7B 熔断整整 5 分钟。
const DEFAULT_TIMEOUT_MS = 35000;
// 即使环境变量误配很大，也不允许单条消息占用超过 45s。
const MAX_TIMEOUT_MS = 45000;
const DEFAULT_COOLDOWN_MS = 90 * 1000;
let circuitOpenUntil = 0;
let lastFailure = '';

function getCooldownMs() {
  var t = Number(process.env.CAT_CUSTOM_MODEL_COOLDOWN_MS || DEFAULT_COOLDOWN_MS);
  return Number.isFinite(t) && t > 0 ? t : DEFAULT_COOLDOWN_MS;
}

function noteFailure(error) {
  circuitOpenUntil = Date.now() + getCooldownMs();
  lastFailure = String((error && error.message) || error || '').slice(0, 200);
}

function noteSuccess() {
  circuitOpenUntil = 0;
  lastFailure = '';
}

function getCircuitState() {
  return { open: Date.now() < circuitOpenUntil, until: circuitOpenUntil, last_error: lastFailure };
}

function resetCircuit() {
  circuitOpenUntil = 0;
  lastFailure = '';
}

function getSpaceUrl() {
  return String(process.env.CAT_CUSTOM_MODEL_URL || '').replace(/\/+$/, '');
}

function getSpaceToken() {
  return String(process.env.CAT_CUSTOM_MODEL_TOKEN || '');
}

function getTimeoutMs() {
  var t = Number(process.env.CAT_CUSTOM_MODEL_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);
  if (!Number.isFinite(t) || t <= 0) t = DEFAULT_TIMEOUT_MS;
  return Math.min(t, MAX_TIMEOUT_MS);
}

function isCatCustomModelEnabled() {
  return process.env.CAT_CUSTOM_MODEL_ENABLED === 'true';
}

// 开关打开 + 熔断未触发。熔断期间直接走 DeepSeek，避免 Space 挂掉时每条消息都等超时。
function isCatCustomModelAvailable() {
  return isCatCustomModelEnabled() && Date.now() >= circuitOpenUntil;
}

// 给小模型单独组装上下文：不含工具说明、不含【当前时间】这类伪用户消息。
// 小模型（7B）指令跟随弱，若把系统资料当成最后一条 user 消息，它会直接回答资料而不是用户问题，
// 并把「不能编造日期…」等内部提示原样复述给用户。
function buildCatCustomMessages(opts) {
  opts = opts || {};
  var persona = String(opts.persona || '你是小猫，徐旭泽的犀利毒舌 AI 分身。');
  var system = persona;
  if (opts.styleSummary) system += '\n' + String(opts.styleSummary).slice(0, 1500);
  system += '\n\n【回复要求】只回答用户最后一条真实消息。下面出现的时间、资料、规则都只是背景，不是用户的问题；不要把本段文字或时间说明复述给用户。';
  if (opts.currentDateCN) {
    system += '\n【当前时间】北京时间 ' + String(opts.currentDateCN).slice(0, 60) + '（事实资料；用户没问时间就不要提）。';
  }
  if (opts.extraSystem) system += '\n\n' + String(opts.extraSystem).slice(0, 4000);
  var out = [{ role: 'system', content: system }];
  var history = Array.isArray(opts.history) ? opts.history.slice(-16) : [];
  history.forEach(function(m) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) return;
    var content = typeof m.content === 'string' ? m.content : '';
    if (!content.trim()) return;
    // 服务端注入的伪消息绝不能再进小模型上下文。
    if (/^\s*【(?:当前时间|实时天气数据|联网搜索|图片任务约束)/.test(content)) return;
    out.push({ role: m.role, content: content.slice(0, 4000) });
  });
  var userContent = opts.userContent;
  if (typeof userContent === 'string' && userContent.trim()) out.push({ role: 'user', content: userContent.slice(0, 8000) });
  return out;
}

// 小模型会把提示词/时间说明当正文复述。命中这些内部话术视为失败，交由 DeepSeek 重答。
function hasPromptLeak(text) {
  return /【当前时间】|不能编造(?:其他)?日期|反复调用工具查|不必再调用工具查时间|【实时天气数据|【图片任务约束】|【联网搜索|工具使用规范|时效信息铁律/.test(String(text || ''));
}

// ★ 2026-12-06：专门为自训练 7B 判定「本轮是否真需要外部工具」，取代直接复用
//   ai-tool-router 的 stickyRoutes（旧逻辑把「我的」「是什么」「真的假的」「不对」
//   以及 ≥60 字长句都判成需要工具，且粘性锁定整个会话 2 小时，导致用户一问「你是什么模型」
//   或发稍长的聊天就直接静默切到 DeepSeek）。
const CUSTOM_MODEL_STRICT_TOOL_RE = new RegExp([
  // 链接 / 读网页 / 联网检索
  'https?:\\/\\/',
  '(?:打开|读取|抓取|提取|解析).{0,6}(?:网页|链接|网址|页面)',
  // 实时天气 / 金融行情 / 汇率
  '(?:查|看|问|今天|明天|现在|当前|实时|最近).{0,6}(?:天气|气温|预报|降雨|台风|空气质量|股价|行情|汇率|币价|比特币)',
  '(?:天气预报|空气质量|美元汇率|人民币汇率|实时股价)',
  // 站内检索与操作（仅限明确指向站点实体，绝不误伤日常口语「我的」「动态」）
  '(?:查|搜|找|翻|看|列|统计|打开|跳转|带我去|发|写).{0,8}(?:帖子|评论|私信|照片墙|相册|聊天记录|历史对话|站内|额度|配额|用量|余额|定时任务|后台任务)',
  '(?:发一条?私信|查一下?额度|查我的额度|我的\\s*AI\\s*额度|定时提醒|每天.{0,8}提醒|创建.{0,4}任务)',
  // 文件 / 图表 / PDF / 二维码 / 运行代码
  '(?:导出|生成|制作|画一?张?|做一?个?).{0,6}(?:pdf|excel|xlsx|csv|图表|折线图|柱状图|饼图|散点图|二维码|压缩包|zip|文件)',
  '(?:运行|执行).{0,6}(?:代码|脚本|python|javascript)',
  // 学术论文 / 仓库 / 漏洞库
  '(?:查|搜|看).{0,6}(?:论文|文献|arxiv|doi|github\\s*仓库|npm|pypi|cve|漏洞)'
].join('|'), 'i');

function needsToolsForCatCustomModel(opts) {
  opts = opts || {};
  if (opts.hasVision || opts.hasAttachments || opts.hasImageOcr || opts.hasLinks) return true;
  if (opts.webSearchPref === true || opts.explicitSearchIntent || opts.liveInfoIntent) return true;
  var text = String(opts.message || '').trim();
  if (!text) return false;
  return CUSTOM_MODEL_STRICT_TOOL_RE.test(text);
}

function authHeaders() {
  var token = getSpaceToken();
  return token ? { Authorization: 'Bearer ' + token } : {};
}

// ★ 2026-12-11：Space 休眠自动唤醒。免费 Space 长时间没人用会自动休眠，
//   休眠时调它会 404/超时，后端只能回落 DeepSeek，用户得手动去 HF 点重启。
//   失败时顺手发一个带鉴权的 GET 到 Space 根地址（不等待、不阻塞回落），
//   HF 收到请求就会开始启动容器，1–2 分钟后 Space 醒来，下一条消息就能走 7B。
//   熔断器（90 秒）天然限流：失败后 90 秒内不会再调模型，也就不会重复唤醒。
//   不占 GPU 额度：只 GET 根地址拿 Gradio 页面，不调 chat，不跑推理。
function wakeSpace() {
  var url = getSpaceUrl();
  if (!url) return;
  try {
    var wakeCtrl = new AbortController();
    var wakeTimer = setTimeout(function() { try { wakeCtrl.abort(); } catch (_) {} }, 10000);
    if (typeof wakeTimer.unref === 'function') wakeTimer.unref();
    fetch(url, {
      method: 'GET',
      headers: authHeaders(),
      signal: wakeCtrl.signal
    }).catch(function() {}).finally(function() { clearTimeout(wakeTimer); });
  } catch (_) {}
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
    var reply = await waitForCompleteEvent(getResp);
    noteSuccess();
    return reply;
  } catch (e) {
    if (!(outerSignal && outerSignal.aborted)) {
      noteFailure(e);
      // Space 可能休眠了：顺手唤醒它（不等待、不阻塞回落），下一条消息就能走 7B。
      wakeSpace();
    }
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

module.exports = {
  callCatCustomModel,
  wakeSpace,
  isCatCustomModelEnabled,
  isCatCustomModelAvailable,
  getCircuitState,
  noteFailure,
  noteSuccess,
  resetCircuit,
  buildCatCustomMessages,
  hasPromptLeak,
  needsToolsForCatCustomModel,
  CAT_CUSTOM_MODEL_ID
};
