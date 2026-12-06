'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const core = fs.readFileSync(path.join(root, 'js', 'core.js'), 'utf8');
const style = fs.readFileSync(path.join(root, 'css', 'style.css'), 'utf8');
const uiShell = fs.readFileSync(path.join(root, 'css', 'ui-shell.css'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const server = fs.readFileSync(path.join(root, 'render-api', 'server.js'), 'utf8');
const aiAgent = fs.readFileSync(path.join(root, 'js', 'ai-agent.js'), 'utf8');
const aiHistoryIndexes = fs.readFileSync(path.join(root, 'supabase', 'migrations', '023_ai_history_query_indexes.sql'), 'utf8');

function between(source, start, end) {
  const startIndex = source.indexOf(start);
  assert.notEqual(startIndex, -1, `missing start marker: ${start}`);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.notEqual(endIndex, -1, `missing end marker: ${end}`);
  return source.slice(startIndex, endIndex);
}

test('protected requests attach Bearer auth and retry only once after 401', () => {
  const block = between(core, 'window.xtjProtectedFetch = async function', 'let avatarCache');
  assert.match(block, /normalizedAuthHeaders\(options, token\)/);
  assert.match(core, /headers\.set\('Authorization', 'Bearer ' \+ token\)/);
  assert.match(block, /if \(response\.status === 401\)[\s\S]*refreshUserToken\(true\)/);
  assert.match(block, /credentials:\s*'include'/);
});

test('feed refresh preserves visible posts while reconciliation is pending', () => {
  const loadFeed = between(core, 'loadFeed = async function(', 'window.loadFeed = loadFeed');
  const refreshSetup = between(loadFeed, 'if (forceRefresh)', 'bindPostFilterEvents');
  assert.match(loadFeed, /var hadLiveFeed = Array\.isArray\(feedAllPosts\) && feedAllPosts\.length > 0/);
  assert.doesNotMatch(refreshSetup, /feedAllPosts\s*=\s*\[\]/);
  assert.doesNotMatch(loadFeed, /if \(!chunk\.posts\.length && hadLiveFeed\)/);
  assert.match(loadFeed, /if \(stateVersionAtRequest === feedStateVersion\)\s*\{[\s\S]*?feedAllPosts = \[\]/);
  assert.match(loadFeed, /if \(!hadLiveFeed && feed\) feed\.innerHTML/);
});

test('AI tools prewarm, render immediately, and bound history requests', () => {
  const launcher = between(core, 'function bindTopAiToolsLauncher()', 'bindTopAiToolsLauncher();');
  const openChat = between(aiAgent, 'async function openAiChat(', 'function applyConfigToUI');
  const openResearch = between(aiAgent, 'async function openDeepThinkPage()', 'function closeDeepThinkPage');
  const history = between(aiAgent, 'async function loadHistory(messagesEl, before)', 'async function fetchConversations');
  // 顶栏 AI 工具使用自定义下拉（Win 原生 select 会空弹）；预热仍在 pointerenter / 点击时触发
  assert.match(launcher, /aiToolsMenu|data-ai-tool|setOpen/);
  assert.doesNotMatch(launcher, /showPicker|ai-tools-select-hit/);
  assert.match(launcher, /nav\.addEventListener\('pointerenter'/);
  assert.match(launcher, /ensureAiAgentLoaded/);
  assert.ok(openChat.indexOf("aiPanel.classList.add('active')") < openChat.indexOf('ensureUserAuthOrNotify('));
  assert.ok(openResearch.indexOf("panel.classList.add('active')") < openResearch.indexOf('ensureUserAuthOrNotify('));
  // 历史加载超时已放宽（弱网/Render 冷启动），断言与当前实现一致
  // 现为首次 10 秒、失败后退避重试一次 12 秒：仍然是有界的。
  assert.match(history, /timeoutMs:\s*(8000|10000|12000|15000|18000)/);
  assert.match(openResearch, /mode=deep_think/);
});

test('AI history prioritizes a small first payload, cache paint, and indexed queries', () => {
  const historyRoute = between(server, "app.get('/api/agent/chat/history'", '// =====================');
  assert.match(aiAgent, /var HISTORY_PAGE_SIZE = 10/);
  assert.match(aiAgent, /var latestKey = getAiHistoryCacheKey\(null(?:, mode)?\)/);
  assert.match(server, /supabase\.rpc\('list_ai_conversations'/);
  assert.match(historyRoute, /supabase\.rpc\('list_ai_conversations'|runListAiConversationsRpc\(/);
  assert.match(historyRoute, /queryAiHistoryPage\(supabase/);
  assert.match(fs.readFileSync(path.join(root, 'render-api/ai-history.js'), 'utf8'), /Math\.min\((?:safeL|l)imit \+ 24, 100\)/);
  assert.match(aiHistoryIndexes, /posts_ai_agent_history_user_created_idx/);
  assert.match(aiHistoryIndexes, /posts_ai_agent_history_user_actor_prefix_idx/);
  assert.match(aiHistoryIndexes, /actor_key text_pattern_ops/);
});

test('AI history keeps each conversation pair in one mode', () => {
  const historyRoute = between(server, "app.get('/api/agent/chat/history'", '// =====================');
  assert.match(server, /function getConversationStorageMode\(rows\)/);
  assert.match(historyRoute, /Filter only deleted rows\. Mode is resolved once/);
  assert.match(server, /await saveDeepThinkChatTurn\(/);
  const saver = fs.readFileSync(path.join(root, 'render-api', 'ai-chat-save.js'), 'utf8');
  assert.match(saver, /identity = \{ chat_mode: 'deep_think'/);
  assert.match(saver, /\.\.\.userExtra, \.\.\.identity/);
  assert.match(saver, /\.\.\.assistantExtra, \.\.\.identity/);
});

test('DM APIs authenticate and delegate visibility to the service transaction',()=>{
 const list=between(server,"app.get('/api/dm/list'","app.get('/api/dm/messages'");
 const messages=between(server,"app.get('/api/dm/messages'",'// =====================');
 assert.match(list,/authenticateUser/);assert.match(messages,/authenticateUser/);
 assert.match(list,/readVisibleDmPosts\(req.userName/);assert.match(messages,/p_peer: targetUser/);
});
test('atomic like endpoint validates exact types and returns canonical state', () => {
  const endpoint = between(server, "app.post('/api/post/like'", '// ===================== 照片墙接口');
  assert.match(endpoint, /authenticateUser/);
  assert.match(endpoint, /normalizePostId\(rawPostId\)/);
  assert.match(endpoint, /typeof liked !== 'boolean'/);
  assert.match(endpoint, /rpc\('xtj_set_post_like', \{ p_post_id: postId, p_owner: req.userName, p_liked: liked \}/);
  assert.match(endpoint, /res.json\(likeWrite.data\)/);
});

test('like UI is optimistic, coalesces rapid toggles, and keeps the control interactive', () => {
  const toggle = between(core, 'window.toggleLike = function', 'function createLikeBlossom');
  const flush = between(core, 'function flushPostLikeOperation', 'window.toggleLike = function');
  assert.match(toggle, /operation\.desired\s*=\s*nextLiked/);
  assert.match(toggle, /applyPostLikeIntent\(pid,\s*nextLiked,\s*btn\)/);
  assert.match(toggle, /if \(!operation\.running\) operation\.promise = flushPostLikeOperation/);
  assert.match(flush, /xtjProtectedFetch\('\/api\/post\/like'/);
  assert.match(flush, /JSON\.stringify\(\{ post_id:\s*normalizedPostId,\s*liked:\s*requestedLiked \}\)/);
  assert.match(flush, /operation\.desired !== operation\.confirmed/);
  assert.match(flush, /intentDelta = Number\(operation\.desired\) - Number\(requestedLiked\)/);
  assert.match(flush, /updatePostLikeCount\(postId, Math\.max\(0, Number\(likeResult\.like_count\) \+ intentDelta\)\)/);
  assert.match(core, /likeBtn\.disabled\s*=\s*false/);
  assert.doesNotMatch(toggle, /showToast\(nextLiked/);
});

test('like feedback uses a single removable cherry blossom without forced reflow', () => {
  const toggle = between(core, 'window.toggleLike = function', 'function createLikeBlossom');
  const applyIntent = between(core, 'function applyPostLikeIntent', 'function flushPostLikeOperation');
  const blossom = between(core, 'function createLikeBlossom', '// =====================');
  assert.match(toggle, /applyPostLikeIntent\(pid,\s*nextLiked,\s*btn\)/);
  assert.match(applyIntent, /if \(liked && sourceButton\) createLikeBlossom\(sourceButton\);/);
  assert.doesNotMatch(toggle, /xtjAnimateLikeToggle/);
  assert.match(blossom, /prefers-reduced-motion:\s*reduce/);
  assert.match(blossom, /like-blossom/);
  assert.match(blossom, /xtj-like-blossom-gradient-/);
  assert.match(blossom, /animationend/);
  assert.match(blossom, /btn\._likeBlossom/);
  assert.doesNotMatch(blossom, /offsetWidth|like-heart-anim/);
  assert.match(style, /\.actions \.like-blossom\s*\{[\s\S]*?z-index:\s*2;[\s\S]*?will-change:\s*transform, opacity;[\s\S]*?animation:\s*xtj-like-blossom/);
  assert.match(style, /@keyframes xtj-like-blossom[\s\S]*?transform:/);
  assert.doesNotMatch(style, /\.action-btn\.liked\s*\{[^}]*animation:/s);
  assert.doesNotMatch(core, /heart-particle|like-heart-anim|like-particle|createLikeParticles|animatePostLikeFeedback/);
  assert.doesNotMatch(style, /like-particle|likeParticleFly|like-feedback-add|like-feedback-remove|xtj-like-add|xtj-like-remove/);
});

test('header avatar keeps a fixed circular 24px footprint', () => {
  assert.match(style, /#authUI \.user-pill #myAvatar\s*\{[\s\S]*?inline-size:\s*24px !important;[\s\S]*?block-size:\s*24px !important;[\s\S]*?flex:\s*0 0 24px !important;[\s\S]*?aspect-ratio:\s*1 \/ 1;/);
  assert.match(style, /#authUI \.user-pill #myAvatar > img\s*\{[\s\S]*?object-fit:\s*cover !important;/);
});

test('iOS visual viewport reserves status-bar and Dock space without changing Dock structure', () => {
  assert.match(index, /viewport-fit=cover/);
  assert.match(core, /root\.classList\.add\('xtj-ios-viewport'\)/);
  assert.match(core, /--xtj-visual-bottom/);
  assert.match(core, /--xtj-dock-reserve/);
  assert.match(uiShell, /html\.xtj-ios-viewport \.dock-bar\s*\{[\s\S]*?bottom:\s*max\(var\(--xtj-visual-bottom\), env\(safe-area-inset-bottom, 0px\)\)/);
  assert.match(uiShell, /html\.xtj-ios-viewport \.dock-panel\s*\{[\s\S]*?padding-bottom:\s*calc\(var\(--xtj-dock-reserve\) \+ env\(safe-area-inset-bottom, 0px\)\)/);
  assert.match(uiShell, /#panelPosts \.posts-nav\.sticky-header\s*\{[\s\S]*?env\(safe-area-inset-top, 0px\)/);
});

test('pin request serializes a UUID string and a boolean', () => {
  const pin = between(core, "window.togglePostPin = async function(postId, btn)", 'window.togglePostVisibility');
  assert.match(pin, /xtjProtectedFetch\('\/api\/post\/pin'/);
  assert.match(pin, /JSON\.stringify\(\{ post_id:\s*normalizedPostId,\s*is_pinned:\s*(?:!!|Boolean\()nextPinned\)? \}\)/);
});

test('AI stays in the homepage tools center instead of the direct-message list', () => {
  const loader = between(core, 'function loadXtjModule(name)', 'function ensurePhotoWallLoaded');
  assert.match(loader, /delete xtjModulePromises\[moduleName\]/);
  const entry = between(core, 'function renderDockChatFixedEntry', 'async function loadDockChatMessages');
  assert.match(entry, /administrator contact remains a normal direct-message entry/);
  assert.doesNotMatch(entry, /__ai_agent__/);
  assert.match(core, /bindTopAiToolsLauncher/);
});

test('publishing exposes busy state and inserts the created post without full feed reload', () => {
  const publish = between(core, 'window.doPublish = async function', 'loadFeed = async function');
  assert.match(publish, /setAttribute\(['"]aria-busy['"],\s*['"]true['"]\)/);
  // The shared flight suppresses the old card movement so the target stays still.
  assert.match(publish, /insertPublishedPostIntoFeed\(insertRes\.data, !!publishMotion\)/);
  const insertion = between(core, 'function insertPublishedPostIntoFeed', 'window.doPublish = async function');
  assert.match(insertion, /insertBefore|prepend/);
  assert.match(publish, /await loadFeed\(true\)/, 'a failed local insertion retains a safe full-feed fallback');
  assert.match(publish, /if \(postPublishFlight === flight\)[\s\S]*restorePostPublishButton\(flight\)/);
  const restore = between(core, 'function restorePostPublishButton', 'function pendingPostMediaKey');
  assert.match(restore, /setAttribute\('aria-busy', 'false'\)/);
});
