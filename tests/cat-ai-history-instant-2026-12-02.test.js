'use strict';
// 2026-12-02 小猫 AI 历史会话「秒开 + 点得进去」回归测试
// 症状：点「历史对话」拉取列表慢到像卡死；点会话条目一直进不去继续聊天。
// 根因：列表渲染等两次串行网络请求 + 内存列表关闭即清空；openBtn 静默吞点击；
//       .ai-conv-meta 容器盖住铺满整行的点击按钮；切会话 await 长超时历史请求。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const agent = fs.readFileSync(path.join(ROOT, 'js/ai-agent.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'css/ai-agent.css'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

function between(src, start, end) {
  const a = src.indexOf(start);
  assert.notEqual(a, -1, '源码中找不到片段: ' + start);
  const b = src.indexOf(end, a + start.length);
  assert.ok(b > a, '源码中找不到结束片段: ' + end);
  return src.slice(a, b);
}
// 注释里会引用被修复掉的旧代码字符串，断言必须只看真实代码行
function codeOnly(src) {
  return src.split('\n').filter(function(line) { return !line.trim().startsWith('//'); }).join('\n');
}

const fetchConv = between(agent, 'async function fetchConversations(append) {', '\n  var conversationMetadata');
// 深研究面板也有一个同名的 histBtn.addEventListener，用本次注释标记精确定位主聊天面板
const histClick = between(agent, '// ★ 2026-12-02（历史对话秒开）', 'header.appendChild(histBtn);');
const openBtn = between(agent, "openBtn.addEventListener('click', function() {", 'section.appendChild(item);');
const switchConv = between(agent, 'async function switchConversation(cid) {', 'function showChatMessages()');
const cacheBlock = between(agent, 'var AI_CONV_LIST_CACHE_KEY', 'async function fetchConversations(append) {');
const bgRefresh = between(agent, 'function refreshConversationsInBackground(force) {', 'async function fetchConversations(append) {');

test('1. 会话列表有按账号隔离的持久化缓存', () => {
  assert.match(cacheBlock, /AI_CONV_LIST_CACHE_KEY\s*=\s*'xtj_ai_conv_list_cache_v1'/);
  assert.match(cacheBlock, /scopedStorageGet\(AI_CONV_LIST_CACHE_KEY\)/);
  assert.match(cacheBlock, /scopedStorageSet\(AI_CONV_LIST_CACHE_KEY/);
  // owner + epoch 双校验，防止重登后串出旧账号列表
  assert.match(cacheBlock, /parsed\.owner !== \(window\.currentUser \|\| ''\)/);
  assert.match(cacheBlock, /parsed\.epoch !== readAiAuthEpoch\(\)/);
});

test('2. 缓存仅用于立即渲染，不冒充「新鲜」', () => {
  assert.match(cacheBlock, /function hydrateConversationsFromCache\(\)/);
  assert.match(cacheBlock, /if \(S\.conversations && S\.conversations\.length\) return true;/);
  assert.match(cacheBlock, /S\._conversationsFreshUntil = 0;/);
});

test('3. fetchConversations 不再 await 标题 metadata（主列表不被次要请求拖慢）', () => {
  assert.doesNotMatch(fetchConv, /await refreshConversationMetadata/);
  assert.match(fetchConv, /refreshConversationMetadata\(ids, current\)\.then\(/);
  // 回来后只就地改标题文本，不整页重建，避免动画重播 / 点击瞬间 DOM 被替换
  assert.match(fetchConv, /querySelector\('\.ai-conv-title'\)/);
  assert.match(fetchConv, /titleEl\.textContent = override;/);
  assert.doesNotMatch(fetchConv, /renderConversationListStyled\(S\.conversationsEl\);\s*\}\)\.catch/);
});

test('4. fetchConversations 成功后写缓存并放宽新鲜期到 60s', () => {
  assert.match(fetchConv, /Date\.now\(\) \+ 60000/);
  assert.match(fetchConv, /writeConversationListCache\(\);/);
});

test('5. 内存列表变化（新建/删除会话）同步刷新持久化缓存', () => {
  const invalidate = between(agent, 'function invalidateConversationListCache() {', '// 后台静默刷新会话列表');
  assert.match(invalidate, /S\._conversationsFreshUntil = 0;/);
  assert.match(invalidate, /writeConversationListCache\(\);/);
});

test('6. 后台静默刷新：不禁用按钮、不改文案，并自动补齐更早会话', () => {
  assert.match(bgRefresh, /function refreshConversationsInBackground\(force\)/);
  assert.doesNotMatch(bgRefresh, /\.disabled\s*=\s*true/);
  assert.doesNotMatch(bgRefresh, /textContent\s*=\s*'加载中'/);
  // 「立马全部显示」：第一页后后台逐页续拉，用户全程可点
  assert.match(bgRefresh, /extraPages < 5/);
  assert.match(bgRefresh, /return step\(true\);/);
  assert.match(bgRefresh, /function repaint\(\)/);
  // 仅无缓存可显示时给失败重试入口
  assert.match(bgRefresh, /if \(S\.conversations\.length\) return;/);
  assert.match(bgRefresh, /class: 'ai-history-retry'/);
});

test('7. 点击「历史对话」先渲染缓存再后台刷新，不等网络', () => {
  assert.match(histClick, /hydrateConversationsFromCache\(\);/);
  assert.match(histClick, /openConversationListPage\(\);/);
  assert.match(histClick, /refreshConversationsInBackground\(false\);/);
  // 点击顺序：hydrate 必须在 open 之前
  assert.ok(histClick.indexOf('hydrateConversationsFromCache()') < histClick.indexOf('openConversationListPage()'));
  assert.doesNotMatch(codeOnly(histClick), /histBtn\.disabled\s*=\s*true/);
  assert.doesNotMatch(codeOnly(histClick), /textContent\s*=\s*'加载中'/);
  // 并发锁不再用来吞掉用户点击
  assert.doesNotMatch(codeOnly(histClick), /if \(S\._historyBusy\) return;/);
});

test('8. 会话条目点击不再被 S.sending 静默吞掉', () => {
  assert.match(openBtn, /var cid = item\.getAttribute\('data-conv-id'\);/);
  assert.match(openBtn, /switchConversation\(cid\);/);
  assert.doesNotMatch(codeOnly(openBtn), /if \(S\.sending\)\s*return;/);
});

test('9. 切换会话：复位 sending、缓存立即呈现、历史不再 await', () => {
  assert.match(switchConv, /S\.sending = false;/);
  assert.match(switchConv, /paintCachedHistory\(S\.messagesEl, switchCache\.messages\)/);
  assert.match(switchConv, /buildHistoryLoadingState\(\)/);
  assert.match(switchConv, /loadHistory\(S\.messagesEl, null\)\.catch\(/);
  assert.doesNotMatch(switchConv, /await loadHistory\(S\.messagesEl, null\)/);
});

test('10. CSS 修复 meta 容器吃掉整行点击', () => {
  assert.match(css, /\.ai-conv-meta \{ pointer-events: none; \}/);
  assert.match(css, /\.ai-conv-meta \.ai-conv-export \{ pointer-events: auto; \}/);
  // 原有穿透规则仍保留
  assert.match(css, /\.ai-conv-title, \.ai-conv-time, \.ai-conv-preview, \.ai-conv-count \{ pointer-events: none; \}/);
});

test('11. 打开面板时的后台预拉取仍保留（负责填充缓存）', () => {
  assert.match(agent, /fetchConversations\(\)\.catch\(function\(e\) \{/);
});

test('12. 本测试已登记到 scripts.test（P1-9 门禁）', () => {
  assert.ok(
    String(pkg.scripts.test).includes('cat-ai-history-instant-2026-12-02.test.js'),
    '新测试必须登记到 package.json 的 scripts.test'
  );
});
