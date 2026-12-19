'use strict';
// DeepSeek Chatbot 官方配套参数的纯函数集合（易单测、无副作用）：
//   1) 会话标题：官方 title:{enabled:true} 免费，首轮开启；各协议返回位置不同；
//   2) 内容安全拒答：Responses / Chat Completions 的 refusal 判定；
//   3) safety_tokens：安全审核 token 纳入用量统计；
//   4) latest_reminder：用户元信息标记（Responses 不支持，仅 Chat Completions）。
// 参考：api-docs.deepseek.com/guides/{conversation_title,safety,latest_reminder,responses_api}

const REFUSAL_TEXT = '抱歉，这个问题我无法回答，换个话题试试吧。';

/**
 * 从 Responses API 的最终 response 对象或流式结束事件里提取标题。
 * 官方：非流式顶层 response.title；流式最终 response.completed 事件的 response.title。
 * @returns {string} 标题（已裁剪），无标题返回 ''
 */
function extractResponseTitle(payload) {
  if (!payload || typeof payload !== 'object') return '';
  const candidates = [
    payload.title,
    payload.response && payload.response.title,
    payload.delta && payload.delta.title
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim().slice(0, 120);
  }
  return '';
}

/**
 * 从 Chat Completions 的非流式 message / 流式最后一个 chunk 提取标题。
 * 官方：message.title；流式最后一个 chunk 的 delta.title。
 */
function extractChatTitle(payload) {
  if (!payload || typeof payload !== 'object') return '';
  const choices = Array.isArray(payload.choices) ? payload.choices : [];
  for (const ch of choices) {
    const msg = ch && ch.message;
    const delta = ch && ch.delta;
    if (msg && typeof msg.title === 'string' && msg.title.trim()) return msg.title.trim().slice(0, 120);
    if (delta && typeof delta.title === 'string' && delta.title.trim()) return delta.title.trim().slice(0, 120);
  }
  return '';
}

/**
 * 判定 Responses API 是否因内容安全拒答。
 * 官方：status==='incomplete' 且 incomplete_details.reason==='content_filter'；
 *   或 output 里 message 的 content 含 type==='refusal'。
 */
function isResponsesRefusal(response) {
  if (!response || typeof response !== 'object') return false;
  const reason = String((response.incomplete_details && response.incomplete_details.reason) || '').toLowerCase();
  if (reason === 'content_filter') return true;
  const output = Array.isArray(response.output) ? response.output : [];
  for (const item of output) {
    if (!item || !Array.isArray(item.content)) continue;
    if (item.content.some(part => part && (part.type === 'refusal' || (typeof part.refusal === 'string' && part.refusal)))) return true;
  }
  return false;
}

/** 判定 Chat Completions 是否因内容安全拒答。官方：finish_reason==='content_filter' 或 message.refusal。 */
function isChatRefusal(payload) {
  if (!payload || typeof payload !== 'object') return false;
  const choices = Array.isArray(payload.choices) ? payload.choices : [];
  for (const ch of choices) {
    if (!ch) continue;
    if (String(ch.finish_reason || '').toLowerCase() === 'content_filter') return true;
    const msg = ch.message || ch.delta;
    if (msg && (typeof msg.refusal === 'string' ? !!msg.refusal : !!msg.refusal)) return true;
  }
  return false;
}

/**
 * 提取安全审核 token 数（纳入用量监控）。
 * 官方：Responses / Messages → usage.output_tokens_details.safety_tokens；
 *   Chat Completions → usage.completion_tokens_details.safety_tokens。
 */
function extractSafetyTokens(usage) {
  if (!usage || typeof usage !== 'object') return 0;
  const candidates = [
    usage.output_tokens_details && usage.output_tokens_details.safety_tokens,
    usage.completion_tokens_details && usage.completion_tokens_details.safety_tokens,
    usage.safety_tokens
  ];
  for (const c of candidates) {
    const n = Number(c);
    if (Number.isFinite(n) && n > 0) return Math.floor(n);
  }
  return 0;
}

/**
 * 生成 latest_reminder 消息。官方格式：<date>,<weekday>,<location>,<platform>,<language>
 * 仅 Chat Completions / Messages 支持，Responses 不支持。
 * @returns {{role:'latest_reminder',content:string}|null}
 */
function buildLatestReminder(opts) {
  opts = opts || {};
  const shanghaiNow = new Date(Date.now() + 8 * 3600000);
  const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const WEEKDAYS_CN = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  const explicitDate = /^\d{4}-\d{2}-\d{2}$/.test(opts.date) ? opts.date : '';
  const explicitDateObj = explicitDate ? new Date(explicitDate + 'T00:00:00Z') : null;
  const hasExplicitDate = !!(explicitDateObj && !isNaN(explicitDateObj.getTime()));
  const date = hasExplicitDate ? explicitDate : shanghaiNow.toISOString().slice(0, 10);
  const location = String(opts.location || '').replace(/,/g, '，').slice(0, 60);
  const platform = opts.platform === 'App' ? 'App' : 'Web';
  const language = String(opts.language || '中文').slice(0, 20);
  // ★ 2026-12-12：DeepSeek 2026-12 起严格校验 latest_reminder —— weekday 必须与 language 一致：
  //   language=中文 却写英文 'Saturday' 会被拒（400: weekday 'Saturday' does not match ... expected '星期六'）。
  //   按语言选择对应星期名，且显式 weekday 也跟随语言（传入英文时中文场景转中文）。
  const isChinese = /中文|zh|chinese/i.test(language);
  const idx = hasExplicitDate ? explicitDateObj.getUTCDay() : shanghaiNow.getUTCDay();
  let weekday = String(opts.weekday || '').trim().slice(0, 20);
  if (weekday) {
    // 显式传入时：判断是不是英文星期，按语言归一化。
    const enIdx = WEEKDAYS_EN.indexOf(weekday);
    if (enIdx >= 0 && isChinese) weekday = WEEKDAYS_CN[enIdx];
    else if (!isChinese && /^星期/.test(weekday) && WEEKDAYS_CN.indexOf(weekday) >= 0) weekday = WEEKDAYS_EN[WEEKDAYS_CN.indexOf(weekday)];
  } else {
    weekday = isChinese ? (WEEKDAYS_CN[idx] || '星期一') : (WEEKDAYS_EN[idx] || 'Monday');
  }
  return { role: 'latest_reminder', content: `${date},${weekday},${location},${platform},${language}` };
}

module.exports = {
  REFUSAL_TEXT,
  extractResponseTitle,
  extractChatTitle,
  isResponsesRefusal,
  isChatRefusal,
  extractSafetyTokens,
  buildLatestReminder
};
