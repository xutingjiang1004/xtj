'use strict';

// Exports pure-text AI conversations in standard chat-finetuning JSONL format:
// {"messages":[{"role":"user","content":"..."},{"role":"assistant","content":"..."}]}

var DATA_IMAGE_RE = /data:image\/[a-z0-9.+-]+;base64,/i;
var MD_IMAGE_RE = /!\[[^\]]*\]\([^)]+\)/;
var IMAGE_PLACEHOLDER_RE = /【用户上传图片|【图片\s*OCR|\[图片:|\[图片数据\]/;
var MD_IMAGE_GLOBAL_RE = /!\[[^\]]*\]\([^)]+\)/g;
var DATA_IMAGE_URL_GLOBAL_RE = /data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi;
var FILE_BLOCK_GLOBAL_RE = /【用户上传文件:[\s\S]*?【文件结束】/g;

function safeContentString(row) {
  return typeof (row && row.content) === 'string' ? row.content : '';
}

function unwrapAssistantContent(rawContent, role) {
  var text = String(rawContent || '');
  if (role === 'assistant' && text.charAt(0) === '{') {
    try {
      var parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && typeof parsed.reply === 'string') {
        return parsed.reply;
      }
    } catch (_) {}
  }
  return text;
}

function hasImageContent(row, meta) {
  var m = meta && typeof meta === 'object' ? meta : {};
  if (Array.isArray(m.vision_urls) && m.vision_urls.length > 0) return true;
  if (Array.isArray(m.site_cards) && m.site_cards.some(function(c) {
    return c && (c.type === 'image_ocr' || c.type === 'photo');
  })) return true;
  var content = unwrapAssistantContent(safeContentString(row), m.role || 'user');
  if (DATA_IMAGE_RE.test(content)) return true;
  if (MD_IMAGE_RE.test(content)) return true;
  if (IMAGE_PLACEHOLDER_RE.test(content)) return true;
  return false;
}

function extractPureText(row, meta) {
  var m = meta && typeof meta === 'object' ? meta : {};
  var text = unwrapAssistantContent(safeContentString(row), m.role || 'user');
  text = text.replace(FILE_BLOCK_GLOBAL_RE, '');
  text = text.replace(MD_IMAGE_GLOBAL_RE, '');
  text = text.replace(DATA_IMAGE_URL_GLOBAL_RE, '');
  // Collapse excessive blank lines left after removing embedded images/file blocks.
  text = text.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return text;
}

function shouldSkipRow(row, meta) {
  if (!row || typeof row !== 'object') return true;
  if (row.is_deleted === true) return true;
  var m = meta && typeof meta === 'object' ? meta : {};
  if (m.deleted === true) return true;
  if (m.system_hidden === true) return true;
  if (String(row.actor_key || '').indexOf('ai_hidden_') === 0) return true;
  if (m.interrupted === true || m.complete === false) return true;
  if (m.autonomous === true) return true;
  if (m.scheduled_task_id) return true;
  if (m.type === 'tavily_research') return true;
  return false;
}

function roleWeight(role) {
  return role === 'assistant' ? 2 : 1;
}

function sortGroupItems(items) {
  items.sort(function(a, b) {
    var ta = String((a.row && a.row.created_at) || '');
    var tb = String((b.row && b.row.created_at) || '');
    if (ta !== tb) return ta.localeCompare(tb);
    var sa = typeof a.meta.seq === 'number' ? a.meta.seq : 0;
    var sb = typeof b.meta.seq === 'number' ? b.meta.seq : 0;
    if (sa !== sb) return sa - sb;
    var wa = roleWeight(a.role);
    var wb = roleWeight(b.role);
    if (wa !== wb) return wa - wb;
    var ia = String((a.row && a.row.id) || '');
    var ib = String((b.row && b.row.id) || '');
    return ia.localeCompare(ib);
  });
}

function buildTrainingJsonl(rows, options) {
  var opts = options || {};
  var parseMeta = typeof opts.parseMeta === 'function' ? opts.parseMeta : function() { return { role: 'user' }; };
  var resolveConvId = typeof opts.resolveConvId === 'function' ? opts.resolveConvId : function(r, m) {
    return (m && m.convId) ? String(m.convId) : '';
  };

  var groups = Object.create(null);
  var groupOrder = [];
  var list = Array.isArray(rows) ? rows : [];

  for (var i = 0; i < list.length; i++) {
    var row = list[i];
    var meta = parseMeta(row) || { role: 'user' };
    if (shouldSkipRow(row, meta)) continue;
    var convId = String(resolveConvId(row, meta) || '').trim() || 'legacy';
    if (convId.indexOf('HIDDEN-') === 0) continue;
    var role = meta.role === 'assistant' ? 'assistant' : 'user';
    var key = String(row.user_name || '') + '\0' + convId;
    if (!groups[key]) {
      groups[key] = { convId: convId, items: [] };
      groupOrder.push(key);
    }
    groups[key].items.push({ row: row, meta: meta, role: role });
  }

  var lines = [];
  var exportedTurns = 0;
  var skippedImageTurns = 0;

  for (var g = 0; g < groupOrder.length; g++) {
    var group = groups[groupOrder[g]];
    sortGroupItems(group.items);
    var convMessages = [];
    var pendingUser = null;
    var skipNextAssistant = false;
    var isLegacy = group.convId === 'legacy';

    for (var j = 0; j < group.items.length; j++) {
      var item = group.items[j];
      if (item.role === 'user') {
        if (hasImageContent(item.row, item.meta)) {
          skippedImageTurns++;
          pendingUser = null;
          skipNextAssistant = true;
          continue;
        }
        var userText = extractPureText(item.row, item.meta);
        if (!userText) {
          pendingUser = null;
          skipNextAssistant = true;
          continue;
        }
        pendingUser = userText;
        skipNextAssistant = false;
      } else {
        if (skipNextAssistant) {
          skipNextAssistant = false;
          continue;
        }
        var hasImg = hasImageContent(item.row, item.meta);
        var asstText = extractPureText(item.row, item.meta);
        if (!pendingUser) {
          if (item.meta.continuation === true && !hasImg && asstText && convMessages.length > 0 && convMessages[convMessages.length - 1].role === 'assistant') {
            convMessages[convMessages.length - 1].content += '\n\n' + asstText;
          }
          continue;
        }
        if (hasImg && !asstText) {
          skippedImageTurns++;
          pendingUser = null;
          continue;
        }
        if (!asstText) {
          pendingUser = null;
          continue;
        }
        if (isLegacy) {
          lines.push(JSON.stringify({
            messages: [
              { role: 'user', content: pendingUser },
              { role: 'assistant', content: asstText }
            ]
          }));
        } else {
          convMessages.push({ role: 'user', content: pendingUser });
          convMessages.push({ role: 'assistant', content: asstText });
        }
        exportedTurns++;
        pendingUser = null;
      }
    }

    if (!isLegacy && convMessages.length >= 2 && convMessages.length % 2 === 0) {
      lines.push(JSON.stringify({ messages: convMessages }));
    }
  }

  return {
    jsonl: lines.length ? (lines.join('\n') + '\n') : '',
    conversationCount: lines.length,
    turnCount: exportedTurns,
    skippedImageTurns: skippedImageTurns
  };
}

module.exports = {
  hasImageContent: hasImageContent,
  extractPureText: extractPureText,
  shouldSkipRow: shouldSkipRow,
  buildTrainingJsonl: buildTrainingJsonl
};
