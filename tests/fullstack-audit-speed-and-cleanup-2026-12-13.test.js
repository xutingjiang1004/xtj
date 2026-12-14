'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('1. Frontend instant site open: early-feed paints verified cache on DOMContentLoaded & logged-in boot skips guest early promise', () => {
  const indexHtml = read('index.html');
  assert.equal((indexHtml.match(/<meta\s+name="theme-color"/gi) || []).length, 2, 'only light/dark prefers-color-scheme theme-color metas remain');
  assert.doesNotMatch(indexHtml, /<meta\s+name="theme-color"\s+content="#059669"/i, 'duplicate unmedia theme-color meta removed');
  assert.match(indexHtml, /profile-settings\.min\.css[\s\S]*media="print"\s+onload="this\.media='all'"/, 'profile-settings CSS non-blocking');
  assert.match(indexHtml, /author-posts\.min\.css[\s\S]*media="print"\s+onload="this\.media='all'"/, 'author-posts CSS non-blocking');
  assert.match(indexHtml, /chat-groups\.min\.css[\s\S]*media="print"\s+onload="this\.media='all'"/, 'chat-groups CSS non-blocking');
  assert.match(indexHtml, /rel="prefetch"[^>]*ai-agent\.min\.js/, 'low-priority prefetch for ai-agent.min.js');

  const earlyFeed = read('js/early-feed.js');
  assert.match(earlyFeed, /xtj_feed_cache_v8/, 'early-feed falls back to owner-verified v8 feed snapshot');
  assert.match(earlyFeed, /xtj_avatars_v2/, 'early-feed paints cached avatars on cold paint');
  assert.doesNotMatch(earlyFeed, /function applyToCoreIfReady\b/, 'dead applyToCoreIfReady removed');

  const postsCore = read('js/core-parts/04-posts-interactions.js');
  assert.match(postsCore, /page === 0 && mayReuseEarlyFeed && !knownUser && start === 0 && !usedApi && window\.__xtjEarlyFeedPromise/, 'logged-in boot skips guest early feed promise');
  assert.match(postsCore, /xtj_feed_cache_v1/, 'persistFeedCacheSnapshotNow syncs v1 cache');
  assert.match(postsCore, /pagehide/, 'flushes pending feed cache snapshot on pagehide');

  const finalOverrides = read('js/core-parts/07-final-overrides.js');
  assert.match(finalOverrides, /allowStale:\s*true/, 'initialLoad uses stale-while-revalidate feed cache');
});

test('2. Cat AI instant open & history load: non-blocking launcher, event-driven auth wait, LRU cache & fingerprint dedupe', () => {
  const bootstrap = read('js/core-parts/01-bootstrap.js');
  assert.match(bootstrap, /function notifyStartupAuthSettled\b/, 'event-driven startup auth notification');
  assert.match(bootstrap, /prefetchAiDataOnBoot\(\)/, 'boot prefetches AI data upon auth');
  assert.match(bootstrap, /proceedToOpen\(\);/, 'Cat AI launcher opens shell immediately without blocking on token refresh');

  const aiAgent = read('js/ai-agent.js');
  assert.match(aiAgent, /function aiHistoryFingerprint\b/, 'aiHistoryFingerprint deduplicates identical cache vs server history renders');
  assert.match(aiAgent, /matchBootPrefetch\('conversations'\)/, 'hydrateConversationsFromCache reuses boot prefetched conversations');
  assert.doesNotMatch(aiAgent, /modelList\.innerHTML\s*=\s*opts\.map/, 'refreshModelCandidates uses safe DOM nodes instead of innerHTML');

  const ux = read('js/ux-features.js');
  assert.match(ux, /__xtjEnsureAiAgentLoaded/, 'desktop sidebar AI tab hover prefetches AI module');
  assert.doesNotMatch(ux, /function ensureTypingEl\b/, 'dead ensureTypingEl removed');
});

test('3. Backend ai-private-data: allows pre-stamped ai_account_id rows outside ALS context without TypeError', () => {
  const { bindPrivateAiData } = require('../render-api/ai-private-data');
  let captured = null;
  const fakeClient = {
    from() {
      return {
        insert(rows) {
          captured = rows;
          return Promise.resolve({ data: rows, error: null });
        }
      };
    }
  };
  const db = bindPrivateAiData(fakeClient);
  db.from('posts').insert([{ user_name: 'alice', ai_account_id: 'acc-1', media_type: '__ai_agent_msg__', content: 'hi' }]);
  assert.equal(captured[0].ai_account_id, 'acc-1');
  assert.throws(() => {
    db.from('posts').insert([{ user_name: 'alice', media_type: '__ai_agent_msg__', content: 'missing account id' }]);
  }, /ai_account_required/);
});

test('4. Backend avatar-image: returns 304 before calling sharp/storage render and uses readAvatarMediaUrl cache hook', async () => {
  const { registerAvatarImage, version } = require('../render-api/avatar-image');
  let routeHandler = null;
  let storageCalled = 0;
  let sharpCalled = 0;
  const mediaUrl = 'https://example.supabase.co/storage/v1/object/public/uploads/avatars/alice.png';
  const expectedEtag = '"' + version(mediaUrl) + '"';

  const app = { get(_path, _rl, handler) { routeHandler = handler; } };
  registerAvatarImage(app, {
    supabase: {
      from() { throw new Error('should use readAvatarMediaUrl hook instead of direct DB query'); },
      storage: { from() { storageCalled++; return { createSignedUrl: async () => ({ data: { signedUrl: 'https://x' } }) }; } }
    },
    supabaseUrl: 'https://example.supabase.co',
    sharp() { sharpCalled++; throw new Error('sharp must not run on 304'); },
    rateLimit: () => (_req, _res, next) => next(),
    readAvatarMediaUrl: async (u) => (u === 'alice' ? mediaUrl : null)
  });

  let statusCode = 200;
  const headers = {};
  const res = {
    set(h) { Object.assign(headers, h); return res; },
    status(c) { statusCode = c; return res; },
    end() { return res; },
    json() { return res; },
    send() { return res; }
  };
  await routeHandler({
    params: { userName: 'alice' },
    query: { v: version(mediaUrl) },
    headers: { 'if-none-match': 'W/' + expectedEtag }
  }, res);

  assert.equal(statusCode, 304);
  assert.equal(headers.ETag, expectedEtag);
  assert.equal(storageCalled, 0);
  assert.equal(sharpCalled, 0);
});

test('5. Backend deepseek-balance: maps upstream 401/403 to HTTP 400 invalid_key instead of 401', async () => {
  const { createDeepSeekBalance } = require('../render-api/deepseek-balance');
  let postHandler = null;
  const fakeExpress = {
    json: () => (_req, _res, next) => next(),
    Router() {
      return {
        get() {},
        post(_path, ...handlers) { postHandler = handlers[handlers.length - 1]; }
      };
    }
  };
  createDeepSeekBalance({
    express: fakeExpress,
    authenticateUser: (_req, _res, next) => next(),
    adminAuth: (_req, _res, next) => next(),
    rateLimit: () => (_req, _res, next) => next(),
    fetchImpl: async () => ({
      ok: false,
      status: 401,
      json: async () => ({ error: 'invalid' }),
      body: { cancel: async () => {} }
    })
  });
  let statusCode = 200;
  let body = null;
  const res = {
    setHeader() {},
    status(c) { statusCode = c; return res; },
    json(j) { body = j; return res; }
  };
  await new Promise((resolve) => {
    const origJson = res.json;
    res.json = (j) => { origJson(j); resolve(); return res; };
    postHandler({ body: { api_key: 'sk-invalid-key-1234567890' } }, res);
  });
  assert.equal(statusCode, 400);
  assert.equal(body.code, 'invalid_key');
});

test('6. Backend ai-history: trims page-0 over-fetch to safeLimit + 2 while keeping +24 on page > 0', async () => {
  const { queryAiHistoryPage } = require('../render-api/ai-history');
  const limits = [];
  let callIndex = 0;
  const makeClient = () => ({
    from() {
      let currentLimit = 0;
      const q = {
        select() { return q; },
        eq() { return q; },
        filter() { return q; },
        or() { return q; },
        lt() { return q; },
        order() { return q; },
        limit(n) {
          currentLimit = n;
          limits.push(n);
          return q;
        },
        then(resolve, reject) {
          const idx = callIndex++;
          const payload = idx === 0
            ? {
                data: Array.from({ length: currentLimit }, (_, i) => ({
                  id: '00000000-0000-4000-8000-' + String(i + 1).padStart(12, '0'),
                  created_at: '2026-12-13T00:00:00Z',
                  media_url: JSON.stringify({ role: 'user', deleted: true })
                })),
                error: null
              }
            : { data: [], error: null };
          return Promise.resolve(payload).then(resolve, reject);
        }
      };
      return q;
    }
  });
  await queryAiHistoryPage(makeClient(), {
    userName: 'alice',
    marker: '__ai_agent_msg__',
    convId: 'CONV-123456',
    limit: 20,
    parseMeta: (r) => JSON.parse(r.media_url || '{}')
  });
  assert.equal(limits[0], 22, 'page 0 should fetch safeLimit + 2');
  assert.equal(limits[1], 44, 'page 1 should fetch safeLimit + 24');
});

test('7. Backend server.js speed, security & dead-code contracts', () => {
  const server = read('render-api/server.js');
  // Speed optimizations
  assert.match(server, /const anonFeedPage0Cache = new Map\(\);/, 'anonymous page-0 feed cache present');
  assert.match(server, /const avatarMetaCache = new Map\(\);/, 'avatar metadata cache present');
  assert.match(server, /const activeSessionCache = new Map\(\);/, 'active media session cache present');
  assert.match(server, /var isReadOnlyMethod = reqMethod === 'GET' \|\| reqMethod === 'HEAD' \|\| reqMethod === 'OPTIONS';/, 'authenticateUser skips restrictions on read-only methods');
  assert.match(server, /var _refreshChecks = await Promise\.all\(\[/, '/api/user/refresh parallelizes DB checks');
  assert.match(server, /var _detailBatch = await Promise\.all\(\[/, 'GET /api/post/detail/:id parallelizes attachments & relations');
  assert.match(server, /var _chatPreload = await Promise\.all\(\[/, 'POST /api/agent/chat parallelizes preloads');
  assert.match(server, /var anonAuthorsCache = \{/, 'GET /api/feed/authors caches anonymous results');
  assert.match(server, /quotaByUser = await aiQuota\.getQuotaBatch\(names\)/, 'daily-usage uses batched getQuotaBatch');
  assert.match(server, /function getMeta\(row\)/, 'AI history memoizes media_url JSON parsing');
  // Security & correctness
  assert.match(server, /var verified = verifyGuestCookie\(raw\);/, 'guestSessionId validates signed cookie');
  assert.match(server, /var gateKey = \(req && req\.userName\) \? req\.userName : \('guest:' \+ \(guestSessionId\(req\) \|\| getRealIp\(req\)\)\);/, 'aiChatConcurrencyGate enforces per-guest concurrency');
  assert.match(server, /ai_account_id: stAccountId,/, 'scheduled tasks stamp ai_account_id on inserted messages');
  assert.match(server, /if \(extra\.autonomous === true\) obj\.autonomous = true;/, 'buildMsgMeta persists autonomous flag');
  assert.match(server, /const actorCandidates = DM_MEDIA_ACTOR_PREFIXES\.map/, 'dm/upload/abort checks all DM media prefixes including files');
  assert.match(server, /if \(acquiredTextInflightKey\) dmTextSendInflight\.delete\(acquiredTextInflightKey\);/, 'dm/send releases inflight lock in finally');
  assert.match(server, /deleted_by: actor \|\| ADMIN_USERNAME/, 'deactivateAccount records actual actor on tombstone');
  // Dead code cleanup
  assert.doesNotMatch(server, /function formatXlsxAsText\b/);
  assert.doesNotMatch(server, /function toResponsesFunctionTool\b/);
  assert.doesNotMatch(server, /function getPossibleDeviceModel\b/);
  assert.doesNotMatch(server, /async function addReportNotification\b/);
  assert.doesNotMatch(server, /function normalizeFallbackIpLocation\b/);
  assert.doesNotMatch(server, /function isPlainLoginObject\b/);
  assert.doesNotMatch(server, /function cleanLoginValue\b/);
  assert.doesNotMatch(server, /async function countEmailSentToday\b/);
});

test('8. Approved rate-limit and body-budget hardening on 5 authenticated routes & deepseek-files upload', () => {
  const server = read('render-api/server.js');
  assert.match(server, /app\.get\('\/api\/announcements\/read',\s*authenticateUser,\s*rateLimit\(/);
  assert.match(server, /app\.get\('\/api\/report\/notifications',\s*authenticateUser,\s*rateLimit\(/);
  assert.match(server, /app\.post\('\/api\/report\/notifications\/mark-read',\s*authenticateUser,\s*rateLimit\(/);
  assert.match(server, /app\.get\('\/api\/likes\/user\/:userName',\s*authenticateUser,\s*rateLimit\(/);
  assert.match(server, /app\.delete\('\/api\/likes\/user\/:userName\/post\/:postId',\s*authenticateUser,\s*rateLimit\(/);

  const dsFiles = read('render-api/deepseek-files.js');
  assert.match(dsFiles, /require\('\.\/body-budget'\)\.withBodyBudget\(express\.json\(\{\s*limit:\s*BODY_LIMIT\s*\}\)/);
  assert.match(dsFiles, /router\.post\('\/upload',\s*guestAiAuth,\s*rateLimit\(60000,\s*12\),\s*uploadJson,/);
});

test('9. Screenshot bug fixes: Dock glass chat bleed clip, Photo Wall load/upload UX & retry, Cat AI search fallback', () => {
  const lg = read('js/liquid-glass-engine.js');
  assert.match(lg, /var scrollerStopsAboveDock = false;/);
  assert.match(lg, /noClip:\s*\(!scrollerStopsAboveDock && scroller && scroller\.nodeType === 1\) \? scroller : null/);
  assert.match(lg, /elRect\.bottom < dockRect\.top - 8/);

  const html = read('index.html');
  const resultIdx = html.indexOf('id="pwUploadResult"');
  const gridIdx = html.indexOf('id="photoGrid"');
  assert.ok(resultIdx > 0 && gridIdx > 0 && resultIdx < gridIdx, '#pwUploadResult must appear above #photoGrid');

  const uploadUi = read('js/photo-wall/upload-ui.js');
  assert.match(uploadUi, /PHOTO_PROCESSING_RETRYABLE:/);
  assert.match(uploadUi, /transientCreate/);
  assert.match(uploadUi, /result\.scrollIntoView/);

  const pwData = read('js/photo-wall/data.js');
  assert.match(pwData, /hasCache \? 10000 : 25000/);
  assert.match(pwData, /hasCache \? 18000 : 25000/);

  const pwRender = read('js/photo-wall/render.js');
  assert.match(pwRender, /ERROR_IMG_DARK/);
  assert.match(pwRender, /xtjEnsureMediaSession\(url,\s*\{\s*force:\s*true\s*\}\)/);

  const previews = read('render-api/media-previews.js');
  assert.match(previews, /error\.message === 'preview_source_unsupported'\) return null;/);

  const searchProviders = read('render-api/search-providers.js');
  assert.match(searchProviders, /label:\s*'bing-web'/);
  assert.match(searchProviders, /fallbackResponded \? null : primaryError/);

  const server = read('render-api/server.js');
  assert.match(server, /douyin\\\.com\|iesdouyin\\\.com\|xiaohongshu\\\.com\|xhslink\\\.com/);
});

test('10. Liquid glass bottlenecks, 6 composer enhancements, 30-min re-edit, and permanent post edit with edited timestamp', () => {
  const lg = read('js/liquid-glass-engine.js');
  assert.doesNotMatch(lg, /part:\s*isDock/, 'Dock refraction must NOT enable partial upload (causes blank-canvas solid-white capsule on horizontal drag)');

  const feedStats = read('js/core-parts/05-feed-stats.js');
  assert.match(feedStats, /_dockFoldCacheKey/, 'updateDockFoldOffsets caches layout width key');
  assert.match(feedStats, /function scheduleDockScrollAction\(/, 'scroll-collapse state changes are rAF-batched');

  const ux = read('js/ux-features.js');
  assert.match(ux, /panel\.scrollTo\(\{\s*top:\s*targetTop,\s*behavior:/, 'mobile header settle uses smooth scrollTo');

  const html = read('index.html');
  assert.match(html, /id="postReeditBanner"/);
  assert.match(html, /id="postReeditBtn"/);
  assert.match(html, /id="postCharCount"/);
  assert.match(html, /value="allow_list"/);
  assert.match(html, /value="deny_list"/);
  assert.match(html, /id="postVisibilityUsersBtn"/);
  assert.match(html, /id="pubCancelBtn"/);

  const composerMedia = read('js/post-composer-media.js');
  assert.match(composerMedia, /xtj:composer-media-change/);
  assert.match(composerMedia, /getPreviewItems/);

  const interactions = read('js/core-parts/04-posts-interactions.js');
  assert.match(interactions, /POST_REEDIT_WINDOW_MS = 30 \* 60 \* 1000/);
  assert.match(interactions, /async function captureDeletedPostReeditSnapshot\(/);
  assert.match(interactions, /function showDeletedPostReeditBanner\(/);
  assert.match(interactions, /data-post-tool="edit"/);
  assert.match(interactions, /window\.openPostEditModal = function\(/);
  assert.match(interactions, /function buildPostEditedLine\(/);
  assert.match(interactions, /已编辑 · 编辑于 /);
  assert.match(interactions, /insertOptimisticPublishCard/);
  assert.match(interactions, /Promise\.all\(\[originalUploadTask,\s*thumbUploadTask,\s*dimsTask\]\)/);

  const chatNav = read('js/core-parts/06-chat-and-nav.js');
  assert.match(chatNav, /window\.__xtjBuildPostEditedLine/);

  const server = read('render-api/server.js');
  assert.match(server, /visibility_mode/);
  assert.match(server, /var editMedia = req\.body && req\.body\.edit_media === true;/);
  assert.match(server, /stampPostEditedAt/);
});

test('11. Screenshot round-2 fixes: Bing English bot-decoy rejection, fast conversation list, tool round cap, and 429 recovery', () => {
  const sp = read('render-api/search-providers.js');
  assert.match(sp, /speedtest\\\.net/);
  assert.match(sp, /!\/\[\\u3400-\\u9fff\]\/\.test\(textHaystack\)/);
  assert.doesNotMatch(sp, /if \(decoyItems && decoyItems\.length > 0\) return/);

  const policy = require('../render-api/ai-task-policy');
  assert.ok(policy.MAX_TOOL_ROUNDS >= 24, 'MAX_TOOL_ROUNDS raised to >= 24');

  const server = read('render-api/server.js');
  assert.match(server, /async function listAiConversationsFast\(/);
  assert.match(server, /var AI_CHAT_SLOT_STALE_MS = 45000;/);

  const ai = read('js/ai-agent.js');
  assert.match(ai, /for \(var _retry429 = 0; _retry429 < 3 && resp && resp\.status === 429; _retry429\+\+\)/);
  assert.match(ai, /正在加载聊天记录…/);
  assert.match(ai, /if \(S\._historyBusy && !force\) return;/);
});

test('12. Runtime: searchWeb rejects Bing Speedtest/GoogleWifi English decoy on Chinese query and recovers via DDG/RSS', async (t) => {
  const realFetch = global.fetch;
  t.after(() => { global.fetch = realFetch; });
  for (const id of Object.keys(require.cache)) {
    if (/render-api[\\/](search-providers|deepseek-web)\.js$/.test(id)) delete require.cache[id];
  }
  const sp = require('../render-api/search-providers');
  sp._searchCache.clear();
  const decoyHtml = '<ol>' +
    '<li class="b_algo"><h2><a href="https://www.speedtest.net/">Speedtest.net - Official Site</a></h2><p>Test your internet speed</p></li>' +
    '<li class="b_algo"><h2><a href="https://support.google.com/googlehome/answer/6246489?hl=en">Troubleshoot slow internet on Google Nest Wifi</a></h2><p>Fix slow Wi-Fi</p></li>' +
    '</ol>';
  const rssXml = '<?xml version="1.0"?><rss><channel>' +
    '<item><title>济州岛全年气温一览表</title><link>https://example.org/jeju-temp</link><description>济州岛年平均气温 16 度</description></item>' +
    '<item><title>济州岛降水与气候指南</title><link>https://example.org/jeju-rain</link><description>济州岛夏季多雨</description></item>' +
    '<item><title>韩国济州气候数据</title><link>https://example.org/jeju-climate</link><description>年降水量约 1500 毫米</description></item>' +
    '</channel></rss>';
  global.fetch = async (url) => {
    const s = String(url);
    if (s.includes('bing.com/search') && !s.includes('format=rss')) {
      return new Response(decoyHtml, { status: 200, headers: { 'content-type': 'text/html' } });
    }
    if (s.includes('format=rss')) {
      return new Response(rssXml, { status: 200, headers: { 'content-type': 'application/xml' } });
    }
    return new Response('', { status: 500 });
  };
  const out = await sp.searchWeb('济州岛 气候 全年平均气温 降水量', 5, { freeOnly: true });
  assert.ok(out.results.length >= 3, 'should recover >= 3 real Chinese results via fallback');
  assert.ok(out.results.every(r => !/speedtest\.net|googlehome/i.test(r.url)), 'decoy URLs must never leak');
  assert.match(out.results[0].title, /济州/);
});





