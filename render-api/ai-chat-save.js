'use strict';
const { normalizeFollowups } = require('./ai-assistant-output');

async function saveDeepThinkChatTurn(options) {
  const { db, userName, convId, message, content, marker, buildMeta, userExtra, assistantExtra, usage, searchMeta, durationMs } = options;
  if (!userName || !convId || !message || !content) return false;
  const stamp = Date.now(), identity = { chat_mode: 'deep_think', client_request_id: options.requestId || '' };
  const rows = [
    { user_name: userName, content: message, media_type: marker,
      media_url: buildMeta('user', convId, null, null, 1, null, 0, { ...userExtra, ...identity }),
      actor_key: 'ai_msg_conv_' + convId + '_user_' + userName + '_' + stamp },
    { user_name: userName, content, media_type: marker,
      media_url: buildMeta('assistant', convId, usage || null, '', 2, searchMeta || null, durationMs || 0, { ...assistantExtra, ...identity }),
      actor_key: 'ai_msg_conv_' + convId + '_agent_' + userName + '_' + (stamp + 1) }
  ];
  try { const result = await db.from('posts').insert(rows); return !!result && !result.error; }
  catch (_) { return false; }
}

// Inputs are prepared by the authenticated chat route, never a client-supplied row.
async function saveCustomChatTurn(options) {
  const { db, userName, convId, message, content, reasoning, model, thinkingMode,
    webSearch, processEvents, cards, visionUrls, buildMeta, marker, thinkingElapsedMs } = options;
  if (!userName || !convId || !content) return false;
  const now = Date.now();
  const rawSentAt = Number(options.clientSentAt);
  const turnStamp = Number.isFinite(rawSentAt) && rawSentAt > now - 86400000 && rawSentAt <= now + 60000 ? Math.floor(rawSentAt) : now;
  const identity = options.requestId ? { client_request_id: options.requestId } : {};
  const userExtra = { ...identity, chat_mode: 'normal', web_search: webSearch === true, vision_urls: visionUrls };
  if (typeof options.attachmentContext === 'string' && options.attachmentContext.trim()) userExtra.attachment_context = options.attachmentContext.slice(0, 60000);
  const assistantExtra = { chat_mode: 'normal', web_search: webSearch === true,
    ...identity, followups: normalizeFollowups(options.followups, message),context_memory:options.contextMemory,context_budget:options.contextBudget, process_events: processEvents, site_cards: (cards || []).slice(0, 32) };
  // ★ A-M2：内部续写请求（continuation）不把模板句存为用户轮次，只存助手回复。
  const rows = [
    { user_name: userName, content: String(content).slice(0, 500000), media_type: marker,
      media_url: buildMeta('assistant', convId, {...options.usage,model, thinking_mode: thinkingMode},
        thinkingMode === 'off' ? '' : String(reasoning || '').slice(0, 400000), 2, null, thinkingElapsedMs, assistantExtra),
      actor_key: 'ai_msg_conv_' + convId + '_agent_' + userName + '_' + (now + 1),
      created_at: new Date(turnStamp + 1).toISOString() }
  ];
  if (!options.continuation) rows.unshift(
    { user_name: userName, content: String(message).slice(0, 60000), media_type: marker,
      media_url: buildMeta('user', convId, null, null, 1, null, 0, userExtra),
      actor_key: 'ai_msg_conv_' + convId + '_user_' + userName + '_' + now,
      created_at: new Date(turnStamp).toISOString() }
  );
  try {
    const result = await db.from('posts').insert(rows);
    return !!result && !result.error;
  } catch (_) { return false; }
}
// Disconnected authenticated turns remain usable history, even without an answer.
async function saveInterruptedChatTurn(options) {
  const { db, userName, convId, message, buildMeta, marker } = options;
  if (!userName || !convId || !message || typeof message !== 'string') return false;
  const stamp = Number.isFinite(options.startedAt) ? options.startedAt : Date.now();
  const turnId = String(options.requestId || stamp).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
  const extra = { chat_mode: options.chatMode === 'deep_think' ? 'deep_think' : 'normal', interrupted: true, complete: false,
    finish_reason: options.finishReason || 'cancelled', client_request_id: turnId,context_memory:options.contextMemory,context_budget:options.contextBudget };
  if (options.chatMode === 'deep_think') Object.assign(extra, { deep_think: true, thinking_log: options.thinkingLog || [], agent_count: options.agentCount || 0 });
  // ★ A-M2：内部续写请求中断时也不把模板句存为用户轮次；无任何可存内容时不落库。
  const rows = [];
  if (!options.continuation) rows.push({ user_name: userName, content: message.slice(0, 60000), media_type: marker,
    media_url: buildMeta('user', convId, null, null, 1, null, 0,
      Object.assign({}, extra, { vision_urls: options.visionUrls || [],
        ...(typeof options.attachmentContext === 'string' && options.attachmentContext ? { attachment_context: options.attachmentContext.slice(0,60000) } : {}) })),
    actor_key: 'ai_msg_conv_' + convId + '_interrupted_' + userName + '_' + turnId + '_user',
    created_at: new Date(stamp).toISOString() });
  const content = String(options.content || '').slice(0, 500000);
  const reasoning = String(options.reasoning || '').slice(0, 400000);
  if (content || reasoning || (options.processEvents || []).length) rows.push({
    user_name: userName, content, media_type: marker,
    media_url: buildMeta('assistant', convId, { model: options.model, thinking_mode: options.thinkingMode },
      reasoning, 2, null, options.thinkingElapsedMs || 0,
      Object.assign({}, extra, { process_events: options.processEvents || [], site_cards: (options.cards || []).slice(0, 32) })),
    actor_key: 'ai_msg_conv_' + convId + '_interrupted_' + userName + '_' + turnId + '_assistant',
    created_at: new Date(stamp + 1).toISOString()
  });
  if (!rows.length) return false;
  try {
    const result = await db.from('posts').insert(rows);
    return !!result && (!result.error || result.error.code === '23505');
  } catch (_) { return false; }
}
module.exports = { saveCustomChatTurn, saveInterruptedChatTurn, saveDeepThinkChatTurn };
