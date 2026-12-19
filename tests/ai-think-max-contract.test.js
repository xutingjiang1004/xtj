'use strict';

// 思考Max 契约测试：验证「思考Max」开关的前后端接线一致性。
//   未开启思考Max：上下文限制在 256 条，超过自动压缩（便宜/更快但略笨）。
//   开启思考Max：不自动压缩，尽量榨干模型上下文与性能（thinking_max=true）。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const serverSource = fs.readFileSync(path.join(ROOT, 'render-api', 'server.js'), 'utf8');
const agentSource = fs.readFileSync(path.join(ROOT, 'js', 'ai-agent.js'), 'utf8');
// switchDockTab 跨 05/06 两个 part 文件（2026 修复拆分边界后），契约逻辑读两者拼合
const corePartsSource = fs.readFileSync(path.join(ROOT, 'js', 'core-parts', '05-feed-stats.js'), 'utf8')
  + fs.readFileSync(path.join(ROOT, 'js', 'core-parts', '06-chat-and-nav.js'), 'utf8');
const htmlSource = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

test('后端：默认上下文上限为 256，思考Max 时放大上限', () => {
  assert.match(serverSource, /const AI_CHAT_HISTORY_LIMIT = 256;/);
  assert.match(serverSource, /const AI_CHAT_HISTORY_LIMIT_MAX = 2048;/);
  assert.match(serverSource, /const AI_CHAT_HISTORY_MSG_MAX_CHARS_MAX = 32000;/);
});

test('后端：两条主聊天路由都通过 aiChatHistoryBudget 按 thinking_max 决定上下文', () => {
  // 两条 /chat/stream 构建历史消息处都用 helper，不再直接 slice 固定 20 条
  const uses = (serverSource.match(/aiChatHistoryBudget\(ctx, _ctxMaxSite\d\);/g) || []).length;
  assert.ok(uses >= 2, 'expected at least 2 chat routes to use aiChatHistoryBudget, got ' + uses);
  assert.match(serverSource, /_ctxMaxSite\d = !!!?\(req\.body && req\.body\.thinking_max === true\)/);
  assert.match(serverSource, /thinking_max === true/);
});

test('后端：aiChatHistoryBudget 实现限量 + 自动压缩 + 保底最近一条 + 保留 vision_urls', () => {
  // helper 返回新数组但保留原对象，多模态 vision_urls 不被剥落
  assert.match(serverSource, /function aiChatHistoryBudget\(ctx, maxMode\)/);
  assert.match(serverSource, /histRaw\.slice\(-limit\)/);
  assert.match(serverSource, /保底保留最近一条/);
});

test('前端：普通聊天默认工具与长上下文，同时保留上下文边界', () => {
  assert.match(agentSource, /workMode: true/);
  assert.match(agentSource, /S\.thinkMax = true;/);
  assert.match(agentSource, /var CONTEXT_LIMIT_NORMAL = 256;/);
  assert.match(agentSource, /var CONTEXT_LIMIT_MAX = 2048;/);
});

test('前端：工具融合普通聊天，加号菜单保留思考和强制搜索', () => {
  assert.doesNotMatch(agentSource, /data-action="work-mode"/);
  assert.match(agentSource, /data-action="open-think"/);
  assert.match(agentSource, /data-action="search"/);
});

test('前端：请求体保留思考标记，新工作窗口管理优先，旧客户端沿用思考档位历史上限', () => {
  assert.equal((agentSource.match(/thinking_max: sendSettings\.thinkMax === true/g) || []).length, 2);
  assert.equal((agentSource.match(/work_mode: sendSettings\.workMode === true/g) || []).length, 2);
  assert.match(agentSource, /var _ctxCap = sendSettings\.contextManaged\?256:sendSettings\.thinkMax \? CONTEXT_LIMIT_MAX : CONTEXT_LIMIT_NORMAL;/);
  assert.match(agentSource, /buildAiConversationHistory\(_ctxCap, _ctxChars, userMsg, attachmentPayload,sendSettings\.contextManaged\)/);
});

test('前端：任务模式开关按用户选择生效，不再每次配置刷新强制重置', () => {
  assert.doesNotMatch(agentSource, /S\.workMode = true;/);
  assert.match(agentSource, /S\.workMode = S\.workMode === false \? true : false;/);
  assert.match(agentSource, /work_mode: sendSettings\.workMode === true/);
});

test('移动端：dock 小猫AI 可切换，并提供独立返回按钮', () => {
  // index.html dock 含 data-tab="ai-chat"，位于 chat 与 ai(照片墙) 之间（第三个）
  const dockTabs = ['posts', 'chat', 'ai-chat', 'ai', 'profile'];
  let prev = -1;
  for (const t of dockTabs) {
    const at = htmlSource.indexOf('data-tab="' + t + '"');
    assert.ok(at > prev, 'dock tab 顺序错误或缺失: ' + t);
    prev = at;
  }
  // 核心切换逻辑：ai-chat 打开 dock 模式；离开时关闭小猫AI 浮层
  assert.match(corePartsSource, /if \(tab === 'ai-chat'\)/);
  assert.match(corePartsSource, /__xtjOpenAiChatFromDock \|\| window\.__xtjOpenAiChat/);
  assert.match(corePartsSource, /__xtjCloseAiChat/);
  // ai-agent dock 模式隐藏返回按钮
  assert.match(agentSource, /ai-chat-dock/);
  assert.match(agentSource, /function openAiChat\(opts\)/);
  assert.match(agentSource, /__xtjOpenAiChatFromDock = function/);
  assert.match(agentSource, /backBtn\.addEventListener\('click'/);
});

test('移动端：小猫AI 作为首页打开时无多余左上返回按钮但仍可经 dock 切换（CSS 上移）', () => {
  assert.match(agentSource, /ai-chat-root ai-idle' \+ \(S\._dockMode \? ' ai-chat-dock' : ''\)/);
  assert.match(agentSource, /S\._dockMode = !!!?\(opts && opts\.dock\)/);
  assert.match(agentSource, /_dockMode = false/); // 关闭时复位 dock 标记
});
