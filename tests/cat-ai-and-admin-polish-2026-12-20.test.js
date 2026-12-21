'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const serverSrc = fs.readFileSync(path.join(root, 'render-api', 'server.js'), 'utf8');
const aiJsSrc = fs.readFileSync(path.join(root, 'js', 'ai-agent.js'), 'utf8');
const aiCssSrc = fs.readFileSync(path.join(root, 'css', 'ai-agent.css'), 'utf8');
const aiFeatCssSrc = fs.readFileSync(path.join(root, 'css', 'ai-assistant-features.css'), 'utf8');
const uiShellCssSrc = fs.readFileSync(path.join(root, 'css', 'ui-shell.css'), 'utf8');
const adminJsSrc = fs.readFileSync(path.join(root, 'js', 'admin', 'admin.js'), 'utf8');
const adminHtmlSrc = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');

const ipLoc = require(path.join(root, 'js', 'ip-location.js'));
const ipGeo = require(path.join(root, 'render-api', 'ip-geolocation.js'));
const { createAiMemory } = require(path.join(root, 'render-api', 'ai-memory.js'));
const { adminPostPayload } = require(path.join(root, 'render-api', 'admin-operations.js'));

function sliceBetween(src, start, end) {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'Missing anchor: ' + start + ' .. ' + end);
  return src.slice(a, b);
}

test('Cat AI thinking-OFF required search feeds grounding and weather fabrication guard', () => {
  assert.match(serverSrc, /var requiredSearchResult = await runRequiredSearch\(/);
  assert.match(serverSrc, /_requiredSearchGrounded = true;/);
  assert.match(serverSrc, /var _wGrounded = !!\(weatherResult \|\|\s*_requiredSearchGrounded \|\|/);
});

test('Cat AI backend prefix cache, capability cache, block-aligned history, Flash summary, and timeContext stability', async () => {
  // 1. Production capability cache & isolated dynamic turnSystemNotes
  assert.match(serverSrc, /callDeepSeekViaResponses\._capCache/);
  assert.match(serverSrc, /var turnSystemNotes = \[\];/);
  assert.match(serverSrc, /\[AI-CACHE\]/);

  // 2. 16-message block-aligned trimming for prefix cache stability
  const budgetSrc = sliceBetween(serverSrc, 'function aiChatHistoryBudget(', 'function loadAiContext(');
  assert.match(budgetSrc, /var BLOCK = 16;/);

  // 3. Summary updater uses Flash model and skips trivial short chats
  const summarySrc = sliceBetween(serverSrc, 'async function maybeUpdateConversationSummary(', 'function buildAiCorePrompt(');
  assert.match(summarySrc, /DEEPSEEK_MODEL_FLASH/);
  assert.match(summarySrc, /thinking_mode:\s*'off'/);
  assert.match(summarySrc, /<\s*4/);

  // 4. Stabilized timeContext (keeps Beijing prefix, omits minute clock on non-time queries)
  assert.match(serverSrc, /var timeContext = '\\n\\n【当前时间】北京时间：'/);
  assert.match(serverSrc, /_needsExactClock/);

  // 5. aiMemory deterministic sorting + opt-in TTL cache + write invalidation
  let reads = 0;
  const rows = [
    { id: 'b2', content: '喜欢深度咖啡', created_at: '2026-12-20T01:00:00Z', updated_at: '2026-12-20T01:00:00Z' },
    { id: 'a1', content: '坐标东京', created_at: '2026-12-20T01:00:00Z', updated_at: '2026-12-20T01:00:00Z' },
  ];
  const fakeDb = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        order() { return this; },
        limit() {
          reads++;
          return Promise.resolve({ data: rows.slice(), error: null });
        },
        upsert() {
          return { select() { return { single: () => Promise.resolve({ data: rows[0], error: null }) }; } };
        },
      };
    },
  };
  const mem = createAiMemory({ supabase: fakeDb, cacheTtlMs: 30000 });
  const first = await mem.contextMessage({ accountId: 'admin:test' });
  const second = await mem.contextMessage({ accountId: 'admin:test' });
  assert.equal(reads, 1, 'TTL cache should avoid duplicate DB load within 30s');
  assert.ok(first && first.content);
  assert.equal(second.content, first.content);
  assert.ok(first.content.indexOf('坐标东京') < first.content.indexOf('喜欢深度咖啡'), 'Memories with identical created_at must sort deterministically by id ASC');
  mem.invalidate('admin:test');
  await mem.contextMessage({ accountId: 'admin:test' });
  assert.equal(reads, 2, 'invalidate() must force next contextMessage to refresh from DB');
});

test('Cat AI frontend smooth streaming, flicker-free finish, progressive feathered header, and full haptics contracts', () => {
  // 1. Progressive feathered frosted header (no solid opaque slab, no 1px collapse)
  assert.doesNotMatch(aiFeatCssSrc, /#panelAiChat #aiChatRoot > \.ai-chat-header::before/);
  assert.match(uiShellCssSrc, /\.ai-chat-header::before\s*\{[\s\S]*height:\s*auto\s*!important;[\s\S]*backdrop-filter:\s*blur\(18px\)/);
  assert.match(uiShellCssSrc, /mask-image:\s*linear-gradient\(180deg/);
  assert.match(uiShellCssSrc, /prefers-reduced-transparency:\s*reduce/);
  assert.match(uiShellCssSrc, /#aiChatRoot\s*>\s*\.ai-chat-header\s*\{[\s\S]*background:\s*transparent/);

  // 2. Scoped .generating animation suppression & softened ink / block transitions
  assert.match(aiCssSrc, /\.ai-msg\.assistant\.generating \.ai-msg-bubble:not\(\.ai-dm-bubble-pop\):not\(\.ai-reply-pending\)/);
  assert.match(aiCssSrc, /@keyframes aiSettledIn/);

  // 3. Completion drain & turn-scoped haptics without bubble re-pop
  assert.match(aiJsSrc, /function finishDrainAfterInk\(/);
  assert.match(aiJsSrc, /function playTurnHaptic\(/);
  assert.match(aiJsSrc, /function triggerThinkingStartHaptic\(/);
  assert.match(aiJsSrc, /function triggerReplyStartHaptic\(/);
  assert.match(aiJsSrc, /assistantBubble\.classList\.remove\('ai-dm-bubble-pop',\s*'ai-flow-in'/);
});

test('IP geolocation parses short Chinese regions, normalizes Xinjiang/PRC, skips IPv4-only providers for IPv6, and retains ASN/proxy metadata', async () => {
  assert.equal(ipLoc.normalizeIpGeoName('Xinjiang Uyghur'), '新疆');
  const prcLoc = ipGeo.selectIpLocation([
    { provider: 'ip-api', country: '中华人民共和国', region: 'Xinjiang Uyghur', city: 'Urumqi' },
  ], '203.0.113.9');
  assert.equal(prcLoc.country, '中国');
  assert.equal(prcLoc.region, '新疆');

  const gx = ipGeo.parseBaiduGeoPayload({ status: '0', data: [{ location: '广西南宁市 联通' }] });
  assert.equal(gx.region, '广西');
  assert.equal(gx.city, '南宁');

  const nm = ipGeo.parseBaiduGeoPayload({ status: '0', data: [{ location: '内蒙古呼和浩特市 电信' }] });
  assert.equal(nm.region, '内蒙古');
  assert.equal(nm.city, '呼和浩特');

  const hk = ipGeo.parseBaiduGeoPayload({ status: '0', data: [{ location: '香港 电讯盈科' }] });
  assert.equal(hk.region, '香港');

  const combined = ipGeo.selectIpLocation([
    { provider: 'baidu-opendata', country: '中国', region: '广西', city: '南宁', isp: '中国联通' },
    { provider: 'pconline', country: '中国', region: '广西', city: '南宁', isp: '中国联通' },
    { provider: 'ipwho.is', country: 'China', region: 'Guangxi', city: 'Nanning', asn: 'AS4837', org: 'China Unicom', is_proxy: true, is_vpn: true },
  ], '203.0.113.8');
  assert.equal(combined.city, '南宁');
  assert.equal(combined.city_confidence, 'corroborated');
  assert.equal(combined.asn, 'AS4837');
  assert.equal(combined.isp, '中国联通');
  assert.equal(combined.is_proxy, true);
  assert.equal(combined.is_vpn, true);

  // IPv6 fast-path skips IPv4-only Baidu/Pconline endpoints
  const requestedUrls = [];
  const geocoder = ipGeo.createIpGeocoder({
    isPrivateOrReservedIp: (ip) => !ipLoc.isPublicIpAddress(ip),
    fetch: async (url) => {
      requestedUrls.push(String(url));
      return new Response(JSON.stringify({
        success: true,
        ip: '2001:4860:4860::8888',
        country: 'United States',
        country_code: 'US',
        region: 'California',
        city: 'Mountain View',
        connection: { asn: 15169, org: 'Google LLC', isp: 'Google LLC' },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  const ipv6Res = await geocoder.resolve('2001:4860:4860::8888', { forceRefresh: true });
  assert.equal(requestedUrls.some(u => u.includes('baidu.com') || u.includes('pconline.com.cn')), false, 'IPv6 lookup must skip IPv4-only Baidu/Pconline');
  assert.equal(ipv6Res.country, '美国');
  assert.match(String(ipv6Res.asn), /^(AS)?15169$/);
});

test('Backend admin security, pagination, presence, rate-limit cleanup, and frontend moderation expiry / stats accuracy', () => {
  // 1. adminPostPayload strips internal actor_key & encrypted IP fields
  const stripped = adminPostPayload({ id: 'p1', user_name: 'alice', actor_key: 'secret-actor', ip_lookup_ip_enc: 'enc-ip', media_url: '' }, 'https://storage.test');
  assert.equal('actor_key' in stripped, false);
  assert.equal('ip_lookup_ip_enc' in stripped, false);

  // 2. Backend routes & pagination contracts
  assert.match(serverSrc, /app\.get\('\/admin\/verify'[\s\S]{0,220}username:\s*req\.adminName/);
  assert.match(serverSrc, /async function fetchAdminPagedRows\(/);
  assert.match(serverSrc, /function fetchAdminAiMsgWindowRows\(/);
  assert.match(serverSrc, /var ADMIN_AI_MSG_WINDOW_CACHE_MAX = 4;/);
  assert.match(serverSrc, /POST_VIEW_MARKER[\s\S]{0,600}AI_AGENT_MESSAGE_MARKER/);
  assert.match(serverSrc, /locationCoordCache\.size\s*>\s*500/);
  assert.match(serverSrc, /Number\(parsed\.resetAt\)\s*>\s*nowMs/);
  assert.match(serverSrc, /if \(typeof invalidateAnonFeedCache === 'function'\) invalidateAnonFeedCache\(\);/);

  // 3. admin.html defers heavy IP city dictionary
  assert.match(adminHtmlSrc, /<script[^>]*defer[^>]*ip-city-data\.min\.js/);
  assert.match(adminHtmlSrc, /<script[^>]*defer[^>]*ip-location\.min\.js/);

  // 4. admin.js expiration-aware moderation & clean activity stats
  const pastIso = new Date(Date.now() - 60000).toISOString();
  const futureIso = new Date(Date.now() + 60000).toISOString();
  const ctx = vm.createContext({
    Date,
    Number,
    Array,
    Object,
    _userFlagsCache: null,
    _flagDataRefs: null,
    _userActivityCache: null,
    ADMIN: 'xxz',
    bansData: [
      { user_name: 'expiredUser', is_active: true, expires_at: pastIso },
      { user_name: 'activeUser', is_active: true, expires_at: futureIso },
    ],
    mutesData: [],
    blacklistData: [],
    allPosts: [
      { user_name: 'alice', is_deleted: false },
      { user_name: 'alice', is_deleted: true },
    ],
    allLikes: [{ user_name: 'alice' }],
    allComments: [
      { user_name: 'alice', content: '有效评论' },
      { user_name: 'alice', content: '__DELETED_BY_ADMIN__' },
    ],
    photosAdminData: [
      { user_name: 'alice', media_url: '/api/photo/1/media', is_deleted: false },
      { user_name: 'alice', media_url: '__deleted__', is_deleted: false },
    ],
  });
  vm.runInContext(sliceBetween(adminJsSrc, 'function getUserStateFlags', 'function buildUserTagMarkup'), ctx);
  assert.equal(ctx.isModerationActive({ is_active: true, expires_at: pastIso }), false);
  assert.equal(ctx.isModerationActive({ is_active: true, expires_at: futureIso }), true);
  assert.equal(ctx.getUserStateFlags('expiredUser').isBanned, false);
  assert.equal(ctx.getUserStateFlags('activeUser').isBanned, true);
  const st = ctx.getUserActivityStats('alice');
  assert.equal(st.posts, 1, 'Deleted posts must be excluded');
  assert.equal(st.comments, 1, 'Soft-deleted comments must be excluded');
  assert.equal(st.photos, 1, 'Active photos must be counted while tombstones excluded');

  // 5. Admin boot & avatar batching contracts
  assert.match(adminJsSrc, /var _ADMIN_INDEPENDENT_TAB_KEYS = \{/);
  assert.match(adminJsSrc, /function isAdminTabDataMissing\(tab\)/);
  assert.match(adminJsSrc, /\/api\/avatar\/batch/);
});

test('Admin full-tab browser audit fixes: dark-mode modals, mobile nav/profile/tables, badge, and data fallbacks', () => {
  const adminCssSrc = fs.readFileSync(path.join(root, 'css', 'admin.css'), 'utf8');

  // 1. No hardcoded opaque-white modal boxes or dark-incompatible input borders in admin.js
  assert.doesNotMatch(adminJsSrc, /background:rgba\(255,\s*255,\s*255,\s*0\.95\)/);
  assert.doesNotMatch(adminJsSrc, /border:1px solid rgba\(0,0,0,0\.2\)/);
  assert.match(adminCssSrc, /\.admin-modal-card\s*\{[\s\S]*background:\s*var\(--modal-bg\)/);
  assert.match(adminCssSrc, /\[data-theme="dark"\]\s*\{[\s\S]*--modal-bg:[\s\S]*--input-bg:[\s\S]*--input-border:[\s\S]*color-scheme:\s*dark;/);

  // 2. Login detail table wrapped in .table-wrap & Users table protects mobile/desktop columns
  assert.match(adminJsSrc, /<div class="table-wrap">' \+\s*'<table class="admin-login-detail-table"/);
  assert.match(adminCssSrc, /#tabUsers \.table-wrap table \{ min-width: 980px; \}/);
  assert.match(adminCssSrc, /\.table-wrap td\.col-region \{ min-width: 150px;/);

  // 3. Mobile nav drawer uses full viewport budget & 2-col grid so all 19 tabs + controls fit
  assert.match(adminCssSrc, /\.dash-header \.dh-right \{ display:none; grid-column:1\/-1; max-height:calc\(100dvh - 84px\); overflow-y:auto;/);
  assert.match(adminCssSrc, /\.dash-header\.admin-nav-open \.dh-right \{ display:grid; grid-template-columns:repeat\(2,minmax\(0,1fr\)\);/);

  // 4. Profile search bar wraps cleanly & empty/unknown device fields have readable fallbacks
  assert.match(adminCssSrc, /\.search-bar \{\s*display: flex; flex-wrap: wrap;/);
  assert.match(adminJsSrc, /devTypeRaw === 'unknown' \? '未知'/);

  // 5. AI invite code days fallback prevents literal 'undefined', behavior labels include login_success,
  //    security alerts handle medium + read flag, and report badge hides on reports tab
  assert.match(adminJsSrc, /var daysVal = c\.days != null \? c\.days : \(c\.duration_days != null/);
  assert.match(adminJsSrc, /'login_success': '登录成功'/);
  assert.match(adminJsSrc, /a\.level === 'warning' \|\| a\.level === 'medium'/);
  assert.match(adminJsSrc, /a\.is_read \|\| a\.read/);
  assert.match(adminJsSrc, /if \(pending > 0 && currentTab !== 'reports'\)/);
});
