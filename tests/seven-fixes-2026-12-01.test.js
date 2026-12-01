'use strict';
// Comprehensive regression suite for the 7 fixes delivered on 2026-12-01:
// 1. Admin AI management & invite codes reliability/speed (readFailOpen non-blocking + cooldown, failOpen DELETE/avatar, getQuotaBatch, shared usage cache)
// 2. Cat AI image-sending UX ("正在查看照片…" until thinking/reply arrives)
// 3. Post comment @小猫 image recognition (low thinking, high detail, skip blind web search on deictic questions, public-figure prompt clarity)
// 4. Chat "↓ N 条新消息" floating pill styling & positioning (beats global button reset, anchored to #dockChatDetailView)
// 5. Photo preview on-demand original (50% opacity #ppOriginalBtn, no auto-download, error/progress desync fixes)
// 6. Cat AI site ecosystem & quota integration (my_ai_quota, inspect_site_content, my_site_overview, direct /share/photos vision)
// 7. Post "..." tools menu closing cleanly before 个人动态 (#userProfileModal) opens

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const request = require('supertest');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..');
const { createAdminAuditTrail } = require('../render-api/admin-audit-trail');
const { createAiQuota } = require('../render-api/ai-quota');
const { createAgentTools } = require('../render-api/ai-agent-tools');
const { createAiSiteEcosystem, parseSiteShareUrl, extractSiteShareLinks } = require('../render-api/ai-site-ecosystem');
const { shareCodec } = require('../render-api/photo-access');
const router = require('../render-api/ai-tool-router');

// ─── 1. Admin AI audit readFailOpen cooldown & non-blocking completion + batch quota ───

test('1a. adminAuditTrail readFailOpen uses cooldown on failure and never blocks/warns GET completion', async () => {
  let insertCalls = 0;
  let updateCalls = 0;
  let failInsert = true;
  let failUpdate = false;
  const supabase = {
    from() {
      const q = {
        _op: 'select',
        insert() { q._op = 'insert'; insertCalls++; return q; },
        update() { q._op = 'update'; updateCalls++; return q; },
        eq() { return q; },
        select() { return q; },
        abortSignal() { return q; },
        single() {
          if (q._op === 'insert') return Promise.resolve(failInsert ? { error: Error('db_down'), data: null } : { error: null, data: { id: 'audit-1' } });
          return Promise.resolve(failUpdate ? { error: Error('update_down'), data: null } : { error: null, data: { id: 'audit-1' } });
        }
      };
      return q;
    }
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.adminName = 'xxz'; next(); });
  app.use(createAdminAuditTrail({ supabase, readFailOpen: true, timeoutMs: 200 }).middleware);
  app.get('/admin/ai-agent/config', (_req, res) => res.json({ ok: true, config: { name: '小猫' } }));
  app.post('/admin/ai-agent/config', (_req, res) => res.json({ ok: true }));

  // First GET fails insert -> fails open AND activates cooldown
  const r1 = await request(app).get('/admin/ai-agent/config').expect(200);
  assert.equal(r1.body.ok, true);
  assert.equal(insertCalls, 1);

  // Second GET within cooldown skips blocking DB insert completely
  const r2 = await request(app).get('/admin/ai-agent/config').expect(200);
  assert.equal(r2.body.ok, true);
  assert.equal(insertCalls, 1, 'second GET during cooldown should not hit failing audit DB');

  // Write (POST) is NEVER skipped by read cooldown and stays strictly fail-closed 503
  const w1 = await request(app).post('/admin/ai-agent/config').send({ name: 'test' }).expect(503);
  assert.equal(w1.body.code, 'admin_audit_unavailable');
  assert.equal(insertCalls, 2);

  // When insert succeeds but completion update fails on GET, response still has NO audit_pending warning
  failInsert = false;
  failUpdate = true;
  const app2 = express();
  app2.use((req, _res, next) => { req.adminName = 'xxz'; next(); });
  app2.use(createAdminAuditTrail({ supabase, readFailOpen: true, timeoutMs: 200 }).middleware);
  app2.get('/admin/ai-agent/users', (_req, res) => res.json({ ok: true, users: [] }));
  const r3 = await request(app2).get('/admin/ai-agent/users').expect(200);
  assert.equal(r3.body.ok, true);
  assert.equal(r3.body.audit_pending, undefined, 'read-only GET must not attach audit_pending');
});

test('1b. aiQuota.getQuotaBatch resolves many users in <= 3 batch queries instead of N+1 RPCs', async () => {
  let tableCalls = 0;
  let rpcCalls = 0;
  const supabase = {
    rpc() { rpcCalls++; return Promise.resolve({ data: null, error: Error('should not call single RPC') }); },
    from(table) {
      tableCalls++;
      const q = {
        select() { return q; },
        eq() { return q; },
        in() { return q; },
        then(resolve) {
          if (table === 'ai_user_membership') {
            return Promise.resolve({
              error: null,
              data: [{ user_name: 'alice', plan: 'pro', pro_expires_at: null, token_limit_daily: null, search_limit_daily: -1, token_limit_5h: 10000000, token_limit_week: 100000000 }]
            }).then(resolve);
          }
          if (table === 'ai_user_quota_daily') {
            return Promise.resolve({
              error: null,
              data: [{ user_name: 'alice', tokens_used: 5000, search_used: 3 }, { user_name: 'bob', tokens_used: 1200, search_used: 2 }]
            }).then(resolve);
          }
          if (table === 'ai_quota_windows') {
            return Promise.resolve({
              error: null,
              data: [{ subject_key: 'user:alice', tokens_5h_used: 25000, window_5h_reset_at: new Date(Date.now() + 3600000).toISOString(), tokens_week_used: 80000, week_key: new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10) }]
            }).then(resolve);
          }
          return Promise.resolve({ error: null, data: [] }).then(resolve);
        }
      };
      return q;
    }
  };
  const quota = createAiQuota(supabase);
  const res = await quota.getQuotaBatch(['Alice', 'bob', 'charlie', 'alice']);
  assert.equal(rpcCalls, 0, 'batch lookup must not trigger N+1 RPCs');
  assert.equal(tableCalls, 3, 'batch lookup should issue exactly 3 parallel table queries');
  assert.equal(res.alice.is_pro, true);
  assert.equal(res.alice.window_5h_used, 25000);
  assert.equal(res.alice.search_used, 3);
  assert.equal(res.alice.search_unlimited, true);
  assert.equal(res.bob.is_pro, false);
  assert.equal(res.bob.search_used, 2);
  assert.equal(res.charlie.ok, true);
});

test('1c. missed AI admin routes DELETE invite-codes and POST /api/admin/ai-agent/avatar both enable failOpen', () => {
  const server = fs.readFileSync(path.join(ROOT, 'render-api/server.js'), 'utf8');
  assert.match(server, /app\.delete\('\/admin\/ai-agent\/invite-codes\/:code',\s*verifyToken,\s*securityRateLimit\([^)]*failOpen:\s*true/);
  assert.match(server, /app\.post\('\/api\/admin\/ai-agent\/avatar',\s*verifyToken,\s*adminAuditTrail\.middleware,\s*securityRateLimit\([^)]*failOpen:\s*true/);
  // Conversations list must NOT select unused content column
  const convSlice = server.slice(server.indexOf("app.get('/admin/ai-agent/conversations'"), server.indexOf("app.get('/admin/ai-agent/conversation'"));
  assert.match(convSlice, /\.select\('id, user_name, media_url, created_at'/);
});

// ─── 2. Cat AI image-sending UX ("正在查看照片…") ───

test('2. Cat AI client & server display "正在查看照片…" when sending image attachments', () => {
  const client = fs.readFileSync(path.join(ROOT, 'js/ai-agent.js'), 'utf8');
  const server = fs.readFileSync(path.join(ROOT, 'render-api/server.js'), 'utf8');
  assert.match(client, /var hasImageAttachment = !!\(attachmentPayload && attachmentPayload\.some/);
  assert.match(client, /var initialThinkingStatus = hasImageAttachment \? '正在查看照片…' : '正在思考中'/);
  assert.match(client, /var initialReplyPlaceholder = hasImageAttachment \? '正在查看照片…' : '正在回复…'/);
  assert.match(client, /evt\.phase === 'viewing_image'/);
  assert.match(client, /&& hasDocAttachment/);
  assert.match(server, /message:\s*_hasEarlyImages \? '正在查看照片…' : '正在准备请求…'/);
  assert.match(server, /phase:\s*_hasEarlyImages \? 'viewing_image' : 'preparing'/);
});

// ─── 3. Post comment @小猫 image recognition & low thinking ───

test('3. Post @小猫 comments enable low thinking for images, detail:high, and skip blind deictic web search', () => {
  const server = fs.readFileSync(path.join(ROOT, 'render-api/server.js'), 'utf8');
  const catImg = fs.readFileSync(path.join(ROOT, 'render-api/cat-post-images.js'), 'utf8');
  assert.match(catImg, /detail:\s*'high'/);
  assert.match(server, /CAT_AI_IMAGE_DEICTIC_RE/);
  assert.match(server, /skipBlindImageWebSearch = hasCatImages/);
  assert.match(server, /callDeepSeekAI\(catCallOptions\(hasCatImages,\s*hasCatImages \? 'low' : 'off'\)\)/);
  assert.match(server, /公众人物、明星、知名角色/);
  assert.match(server, /max_tokens:\s*useLowThinking !== 'off' \? 2048 : 600/);
});

// ─── 4. Chat "↓ N 条新消息" floating pill CSS & dynamic bottom positioning ───

test('4. Chat jump-latest pill overrides global button reset and anchors to #dockChatDetailView', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css/style.css'), 'utf8');
  const chatJs = fs.readFileSync(path.join(ROOT, 'js/core-parts/06-chat-and-nav.js'), 'utf8');
  assert.match(css, /#panelChat #dockChatContainer #dockChatDetailView\s*\{\s*position:\s*relative;/);
  assert.match(css, /#panelChat #dockChatContainer #dockChatJumpLatest\.chat-jump-latest\s*\{[\s\S]*position:\s*absolute\s*!important;[\s\S]*width:\s*auto\s*!important;/);
  assert.match(css, /#panelChat #dockChatContainer #dockChatJumpLatest\.chat-jump-latest\[hidden\]\s*\{\s*display:\s*none\s*!important;/);
  assert.match(chatJs, /button\.style\.bottom = \(inputArea\.offsetHeight \+ 12\) \+ 'px'/);
});

// ─── 5. Photo preview on-demand original & load reliability ───

test('5. Photo preview uses flash-free 50% opacity #ppOriginalBtn, byte-volume sakura progress, and cancels on error/close', () => {
  const previewJs = fs.readFileSync(path.join(ROOT, 'js/photo-wall/preview.js'), 'utf8');
  const hotfixJs = fs.readFileSync(path.join(ROOT, 'js/photo-wall/preview-hotfix.js'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'css/photo-preview.css'), 'utf8');
  assert.match(css, /#photoPreviewOverlay #ppOriginalBtn\.pp-original-btn\s*\{[\s\S]*opacity:\s*0\.5\s*!important;/);
  assert.match(css, /#photoPreviewOverlay #ppOriginalBtn\.pp-original-btn\s*\{[\s\S]*transform:\s*none\s*!important;/);
  assert.doesNotMatch(css, /\.pp-load-label[\s\S]*clip-path:/);
  assert.match(previewJs, /id="ppOriginalBtn"/);
  assert.match(previewJs, /function formatOriginalProgressLabel\(/);
  assert.match(previewJs, /ppBar\.start\([^)]*immediate:\s*!0/);
  assert.doesNotMatch(previewJs, /原图加载中…/);
  assert.match(previewJs, /window\.ppLoadOriginal\s*=/);
  assert.match(previewJs, /window\.__ppCancelProgress\s*=/);
  assert.match(previewJs, /原图加载失败，请重试/);
  assert.match(hotfixJs, /\.pp-original-btn/);
  assert.match(hotfixJs, /window\.__ppCancelProgress/);
  assert.match(hotfixJs, /ERROR_UI_DELAY_MS = 3600/);
});

// ─── 6. Cat AI site ecosystem & quota integration ───

test('6a. my_ai_quota returns accurate dual-window limits, search counts, and personal spending', async () => {
  const tools = createAgentTools({
    getQuota: async (ctx) => ({
      ok: true,
      user_name: ctx.userName,
      plan: 'pro',
      is_pro: true,
      pro_expires_at: '2027-01-01T00:00:00Z',
      window_5h_used: 250000,
      window_5h_limit: 10000000,
      window_5h_remaining: 9750000,
      window_5h_reset_at: new Date(Date.now() + 2 * 3600000).toISOString(),
      window_week_used: 1500000,
      window_week_limit: 100000000,
      window_week_remaining: 98500000,
      window_week_reset_at: new Date(Date.now() + 48 * 3600000).toISOString(),
      search_used: 4,
      search_limit: -1,
      search_remaining: -1,
      search_unlimited: true,
      can_chat: true,
      can_search: true,
      v4_pro_multiplier: 6,
      base_model_multiplier: 2,
      tool_call_token_cost: 1000
    }),
    getMyAiSpending: async (userName, days) => {
      assert.equal(userName, 'xxz');
      return { window_days: days, today_calls: 6, today_tokens: 45000, today_cost: 0.0325, total_calls: 42, total_tokens: 380000, total_cost: 0.412, total_web_cost_cny: 0.08 };
    }
  });
  const res = await tools.execute('my_ai_quota', { days: 30 }, { userName: 'xxz' });
  assert.ok(!res.error, res.error);
  assert.match(res.content, /Pro 会员/);
  assert.match(res.content, /5 小时滚动窗口：已用 250k \/ 10M/);
  assert.match(res.content, /本周窗口.*已用 1\.5M \/ 100M/);
  assert.match(res.content, /今日第三方联网搜索：已用 4 次 \/ 无限/);
  assert.match(res.content, /今日 ¥0\.0325/);
  assert.equal(res.cards[0].type, 'rich_card');
  assert.equal(res.cards[0].data.variant, 'stats');
});

test('6b. ai-site-ecosystem decodes authorized /share/photos/:token, produces vision JPEG data URL, and enforces permissions', async () => {
  const secret = 'test-share-secret-2026';
  const codec = shareCodec(secret);
  const photoId = '11111111-1111-4111-8111-111111111111';
  const privatePostId = '22222222-2222-4222-8222-222222222222';
  const jpegBuf = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#219d72' } }).jpeg().toBuffer();
  const row = {
    id: photoId, user_name: 'xxz', media_type: '__photo_wall__',
    media_url: 'https://proj.supabase.co/storage/v1/object/public/photo-wall/photos/sample.jpg',
    content: JSON.stringify({ caption: '夕阳下的猫', width: 800, height: 600 }),
    visibility: 'public', views: 5, is_deleted: false, created_at: '2026-12-01T10:00:00Z'
  };
  const privPost = {
    id: privatePostId, user_name: 'bob', media_type: 'text', media_url: '',
    content: 'bob 的私密日记', visibility: 'private', is_deleted: false, created_at: '2026-12-01T10:00:00Z'
  };
  const token = codec.issue([row], 'xxz');
  const shareUrl = 'https://xtj.onrender.com/share/photos/' + token;
  assert.equal(parseSiteShareUrl(shareUrl).kind, 'share_photos');
  assert.equal(extractSiteShareLinks('帮我看看这张图 ' + shareUrl).length, 1);

  const supabase = {
    from() {
      const q = {
        _ids: null, _id: null,
        select() { return q; },
        in(_col, vals) { q._ids = vals; return q; },
        eq(col, val) { if (col === 'id') q._id = val; return q; },
        order() { return q; },
        limit() { return q; },
        maybeSingle() {
          if (q._id === privatePostId) return Promise.resolve({ data: privPost, error: null });
          if (q._id === photoId) return Promise.resolve({ data: row, error: null });
          return Promise.resolve({ data: null, error: null });
        },
        then(resolve) {
          if (q._ids && q._ids.includes(photoId)) return Promise.resolve({ data: [row], error: null }).then(resolve);
          return Promise.resolve({ data: [], error: null }).then(resolve);
        }
      };
      return q;
    },
    storage: {
      from() {
        return {
          download: async () => ({ data: new Blob([jpegBuf], { type: 'image/jpeg' }), error: null })
        };
      }
    }
  };
  const eco = createAiSiteEcosystem({
    supabase,
    sharp,
    photoAccess: { codec },
    supabaseUrl: 'https://proj.supabase.co',
    describeImages: async (parts) => {
      assert.equal(parts.length, 1);
      assert.match(parts[0].image_url.url, /^data:image\/jpeg;base64,/);
      return '一只橘猫在夕阳下打盹';
    }
  });

  // Direct stream vision context resolution
  const direct = await eco.resolveSiteShareContext('看看这张图 ' + shareUrl, 'alice');
  assert.equal(direct.visionImageUrls.length, 1);
  assert.match(direct.visionImageUrls[0], /^data:image\/jpeg;base64,/);
  assert.equal(direct.matchedUrls.has(shareUrl), true);
  assert.match(direct.messagesInject[0].content, /夕阳下的猫/);

  // Tool inspection with vision description
  const inspected = await eco.inspectSiteContent({ url: shareUrl, question: '图里有什么' }, { userName: 'alice' });
  assert.ok(!inspected.error, inspected.error);
  assert.match(inspected.content, /一只橘猫在夕阳下打盹/);

  // Strict privacy enforcement: alice MUST NOT read bob's private post!
  const denied = await eco.inspectSiteContent({ kind: 'post', id: privatePostId }, { userName: 'alice' });
  assert.ok(denied.error, 'other user must not inspect private post');
  assert.match(denied.error, /没有权限|没有找到/);
});

test('6c. ai-tool-router activates site group for quota, spending, share link, friends, and groups queries', () => {
  for (const query of ['看一下我的额度用了多少钱了', '我本周还剩多少token', '看看我有哪些群聊和好友', '帮我看下 /share/photos/abc']) {
    const groups = router.route({ latest: query, context: query });
    assert.ok(groups === null || groups.has('site'), 'site group must activate for: ' + query);
  }
});

// ─── 7. Post "..." tools menu closes before 个人动态 opens ───

test('7. Post tools menu binds capture-phase outside interaction & closes immediately in modal/profile/detail/tab openers', () => {
  const postsJs = fs.readFileSync(path.join(ROOT, 'js/core-parts/04-posts-interactions.js'), 'utf8');
  const profileJs = fs.readFileSync(path.join(ROOT, 'js/core-parts/03-profile-report-ai.js'), 'utf8');
  const navJs = fs.readFileSync(path.join(ROOT, 'js/core-parts/06-chat-and-nav.js'), 'utf8');
  assert.match(postsJs, /document\.addEventListener\('pointerdown', handlePostToolsOutsideInteraction, true\)/);
  assert.match(postsJs, /document\.addEventListener\('click', handlePostToolsOutsideInteraction, true\)/);
  assert.match(postsJs, /if \(e && e\.key === 'Escape' && activePostToolsMenu\) closePostToolsMenu\(true\)/);
  assert.match(profileJs, /window\.openUserProfile = async function\(userName\) \{\s*if \(typeof window\.closePostToolsMenu === 'function'\) window\.closePostToolsMenu\(true\);/);
  assert.match(navJs, /window\.openPostDetail = async function\(postId, retriedInteractions\) \{\s*if \(typeof window\.closePostToolsMenu === 'function'\) window\.closePostToolsMenu\(true\);/);
  assert.match(navJs, /window\.switchDockTab = function\(tab, skipReturn, options\) \{\s*if \(typeof window\.closePostToolsMenu === 'function'\) window\.closePostToolsMenu\(true\);/);
});
