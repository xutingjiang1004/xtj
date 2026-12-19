'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const express = require('express');
const request = require('supertest');

const ROOT = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const SERVER = read('render-api/server.js');
const PHOTO_DATA = read('js/photo-wall/data.js');
const PHOTO_RENDER = read('js/photo-wall/render.js');
const PHOTO_WALL = read('js/photo-wall/photo-wall.js');
const PHOTO_UPLOAD = read('js/photo-wall/upload-ui.js');
const PHOTO_STORY = read('js/photo-wall/story.js');
const PREVIEW_HOTFIX = read('js/photo-wall/preview-hotfix.js');
const CORE_03 = read('js/core-parts/03-profile-report-ai.js');
const CORE_04 = read('js/core-parts/04-posts-interactions.js');
const CORE_06 = read('js/core-parts/06-chat-and-nav.js');
const AUTHOR_POSTS = read('js/author-posts.js');
const COMPOSER_MEDIA = read('js/post-composer-media.js');
const EARLY_FEED = read('js/early-feed.js');

// ───────────────────── Photo Wall & Story ─────────────────────

test('[PW-P0-1] inspectPhotoUploadOwnership distinguishes owned, already_cleaned, not_registered, and forbidden', async () => {
  const { inspectPhotoUploadOwnership } = require('../render-api/photo-ownership');
  const rows = [
    { storage_path: 'photos/u1_1_a_img.jpg', user_name: 'alice', upload_id: 'u1', status: 'pending' },
    { storage_path: 'photos/u2_1_a_img.jpg', user_name: 'alice', upload_id: 'u2', status: 'cleanup' }
  ];
  const db = {
    from(table) {
      assert.equal(table, 'photo_upload_registry');
      let target = null;
      const q = {
        select() { return q; },
        eq(col, val) { if (col === 'storage_path') target = val; return q; },
        async maybeSingle() { return { data: rows.find(r => r.storage_path === target) || null, error: null }; }
      };
      return q;
    }
  };
  assert.equal(await inspectPhotoUploadOwnership(db, 'photos/u1_1_a_img.jpg', 'alice', 'u1'), 'owned');
  assert.equal(await inspectPhotoUploadOwnership(db, 'photos/u2_1_a_img.jpg', 'alice', 'u2'), 'already_cleaned');
  assert.equal(await inspectPhotoUploadOwnership(db, 'photos/u3_1_a_img.jpg', 'alice', 'u3'), 'not_registered');
  assert.equal(await inspectPhotoUploadOwnership(db, 'photos/u1_1_a_img.jpg', 'bob', 'u1'), 'forbidden');
  assert.equal(await inspectPhotoUploadOwnership(db, 'photos/u2_1_a_img.jpg', 'bob', 'u2'), 'forbidden');
  assert.equal(await inspectPhotoUploadOwnership(db, 'photos/u1_1_a_img.jpg', 'alice', 'other'), 'forbidden');
});

test('[PW-P0-1 & P1-8] /api/photo/cleanup handles already_cleaned idempotently and tolerates client clock skew', () => {
  const block = SERVER.slice(SERVER.indexOf("app.post('/api/photo/cleanup'"), SERVER.indexOf('function collectPhotoStoragePaths('));
  assert.match(block, /inspectPhotoUploadOwnership\(supabase, path, req\.userName, uploadId\)/);
  assert.match(block, /ownershipState === 'already_cleaned'/);
  assert.match(block, /already_cleaned: true/);
  assert.match(block, /PHOTO_CLEANUP_CLOCK_SKEW_MS = 15 \* 60 \* 1000/);
  assert.match(block, /ts <= now \+ PHOTO_CLEANUP_CLOCK_SKEW_MS/);
  assert.match(block, /paths: appendPhotoThumbPaths\(\[path\]\)/);
  assert.match(PHOTO_UPLOAD, /job\.storagePath = '';/);
  assert.match(PHOTO_UPLOAD, /j\.storagePath = '';/);
  assert.match(PHOTO_UPLOAD, /cleanupResp\.status === 400 \|\| cleanupResp\.status === 403/);
});

test('[PW-P0-2] hasMorePhotos requires firstPageLoaded and render.js syncs sentinel on signature cache hit', () => {
  assert.match(PHOTO_DATA, /function hasMorePhotos\(\)\{\s*return !!\(firstPageLoaded && more\);\s*\}/);
  assert.match(PHOTO_RENDER, /if \(_wantMoreSentinel !== !!_existingSentinel\) installLoadMoreSentinel\(grid\);/);
  assert.match(PHOTO_RENDER, /function current\(\)\{return sentinel\.isConnected !== false &&/);
  assert.match(PHOTO_RENDER, /if \(!group\) \{[\s\S]*?grid\.classList\.add\('pw-album-overview'\);/);
});

test('[PW-P1-1] /api/photo/upload normalizes AVIF (heif+av1) and HEIC (heif) without rejecting valid uploads', () => {
  const start = SERVER.indexOf("var claimedKind = String(mimeType).split('/')[1]");
  const end = SERVER.indexOf('if (!(await claimPhotoUpload', start);
  const snippet = SERVER.slice(start, end);
  function check(mimeType, decodedMeta) {
    let rejected = false;
    const ctx = {
      mimeType,
      decodedMeta,
      realFormat: decodedMeta.format,
      res: { status(code) { return { json() { rejected = code; } }; } }
    };
    vm.runInNewContext('(function(){' + snippet + '})()', ctx);
    return rejected;
  }
  assert.equal(check('image/avif', { format: 'heif', compression: 'av1' }), false, 'AVIF must be accepted');
  assert.equal(check('image/heic', { format: 'heif', compression: 'hevc' }), false, 'HEIC must be accepted');
  assert.equal(check('image/heif', { format: 'heif', compression: 'hevc' }), false, 'HEIF must be accepted');
  assert.equal(check('image/jpeg', { format: 'png' }), 400, 'Spoofed PNG claimed as JPEG must still be rejected');
  assert.equal(check('image/avif', { format: 'heif', compression: 'hevc' }), 400, 'HEVC claimed as AVIF must still be rejected');
});

test('[PW-P1-2..7 & P2] image queue eager loading, retry skeleton, retireRecentPhoto swap, initPhotoWall error recovery, logout reset, double-tap dedup', () => {
  assert.match(PHOTO_RENDER, /img\.loading = 'eager';/);
  assert.match(PHOTO_RENDER, /img\.classList\.remove\('pw-load-error', 'pw-load-timeout', 'pw-blur-done'\);\s*img\.classList\.add\('pw-blur-in'\);/);
  assert.match(PHOTO_RENDER, /searchParams\.set\('xtj_retry'/);
  assert.match(PHOTO_RENDER, /function retireRecentPhoto\(id\)[\s\S]*?img\[data-recent-upload-id\][\s\S]*?URL\.revokeObjectURL/);
  assert.match(PHOTO_WALL, /if \(window\.photoWallLoadError\) \{\s*initialized = false;\s*\} else \{\s*initialized = true;\s*\}/);
  assert.match(PHOTO_WALL, /if \(initialized && !force\)[\s\S]*?loadPhotoWallData\(false\)/);
  assert.match(PHOTO_UPLOAD, /window\.__xtjResetPhotoUploadState = function/);
  assert.match(PHOTO_UPLOAD, /if \(!options\.force && !sheet\.classList\.contains\('active'\)\) return;/);
  assert.match(PHOTO_UPLOAD, /closeSheet\(\{ restoreFocus: false, preserveResult: true \}\)/);
  assert.match(PHOTO_DATA, /window\.__xtjResetPhotoUploadState\(\)/);
  assert.match(PHOTO_DATA, /pw-album-toolbar-meta span/);
  assert.match(CORE_06, /if \(window\.photoWallLoadError\) throw window\.photoWallLoadError;/);
  assert.equal((CORE_06.match(/cleanupPhotoWallTransientState\(\)/g) || []).length, 1, 'must not call cleanupPhotoWallTransientState twice');
  assert.match(PREVIEW_HOTFIX, /if \(state\.scale > 1\.01\) clampPan\(\);/);
  assert.match(PREVIEW_HOTFIX, /var closeImg=previewImage\(\);if\(closeImg\)syncPreviewImageFit\(closeImg\);/);
});

test('[PW-P1-4 & P1-5] /api/photo/status selects user_name + uses photoPayload, and appendPhotoThumbPaths includes deterministic WebP thumb', () => {
  const { photoThumbPath } = require('../render-api/media-previews');
  const start = SERVER.indexOf('function appendPhotoThumbPaths(');
  const end = SERVER.indexOf('\nasync function hardDeleteContent', start);
  const ctx = { photoThumbPath };
  vm.runInNewContext(SERVER.slice(start, end), ctx);
  const orig = 'photos/abc_1700000000000_r_pic.jpg';
  const expanded = ctx.appendPhotoThumbPaths([orig, 'photos/thumbs/legacy.webp']);
  assert.deepEqual(expanded, [orig, 'photos/thumbs/legacy.webp', photoThumbPath(orig)]);

  const statusBlock = SERVER.slice(SERVER.indexOf("app.post('/api/photo/status'"), SERVER.indexOf("app.post('/api/photo/cleanup'"));
  assert.match(statusBlock, /\.select\('id, user_name, media_url, created_at, content, views, actor_key'\)/);
  assert.match(statusBlock, /caution: 'reconcile_skipped_large'/);
  assert.doesNotMatch(statusBlock, /data: photo,\s*caution: 'reconcile_skipped_large'/);
  assert.match(statusBlock, /data: photoPayload\(photo\),\s*caution: 'reconcile_skipped_large'/);
});

test('[STORY-P1-1] story.js skips guest preload, updates storyAuthEpoch on retry, and reloads on auth-ready', () => {
  assert.match(PHOTO_STORY, /window\.preloadPhotoStorySocial=function\(photos\)\{\s*var owner=window\.currentUser\|\|'',identity=authEpoch\(\);\s*if\(!owner\)return;/);
  assert.match(PHOTO_STORY, /storyAuthEpoch=authEpoch\(\);var retryOwner=window\.currentUser\|\|'';current\._storyOwner=retryOwner;loadSocial\(\+\+epoch,retryOwner,current\.cloudId,true\);/);
  assert.match(PHOTO_STORY, /el\('ppSocialStatus'\)\.onclick=null;/);
  assert.match(PHOTO_STORY, /addEventListener\('auth-ready'[\s\S]*?if\(nextOwner\)loadSocial\(\+\+epoch,nextOwner,current\.cloudId,true\)/);
});

// ───────────────────── Posts Frontend & Backend ─────────────────────

test('[POST-P0-0] normalizePost is idempotent and preserves visibility_mode, visibility_users, and _contentMeta across repeated calls', () => {
  const CORE_01 = read('js/core-parts/01-bootstrap.js');
  const start = CORE_01.indexOf('function parsePostContent(');
  const end = CORE_01.indexOf('function canEditPost(', start);
  const ctx = {
    window: { currentUser: 'bob' },
    POST_METADATA_MARKER: '__xtj_post_v2__',
    POST_META_DEFAULTS: { visibility: 'public', is_pinned: false, pinned_at: null, edited_at: null }
  };
  vm.runInNewContext(CORE_01.slice(start, end), ctx);
  const raw = {
    id: 'p1',
    user_name: 'alice',
    visibility: 'unlisted',
    content: JSON.stringify({
      __type: '__xtj_post_v2__',
      text: '给 bob 的内容',
      meta: { visibility: 'unlisted', visibility_mode: 'allow_list', visibility_users: ['bob'], edited_at: '2026-11-29T12:00:00Z', thumbs: ['/api/uploads/media?path=posts%2Fthumb_1.jpg'] }
    })
  };
  const once = ctx.normalizePost(raw);
  const twice = ctx.normalizePost(once);
  assert.equal(twice.content, '给 bob 的内容');
  assert.equal(twice.visibility, 'unlisted');
  assert.equal(twice.visibility_mode, 'allow_list');
  assert.deepEqual(Array.from(twice.visibility_users), ['bob']);
  assert.equal(twice._contentMeta.edited_at, '2026-11-29T12:00:00Z');
  assert.deepEqual(Array.from(twice._contentMeta.thumbs), ['/api/uploads/media?path=posts%2Fthumb_1.jpg']);
  assert.equal(ctx.canViewPost(once), true, 'authorized recipient bob must pass canViewPost on already-normalized post');
  ctx.window.currentUser = 'carol';
  assert.equal(ctx.canViewPost(once), false, 'unauthorized carol must be blocked by canViewPost');
});

test('[POST-P0-1 & P1-8] openUserProfile closes #postDetailModal & #postStatsModal via closeModal and uses surrogate-safe initial', () => {
  const start = CORE_03.indexOf('window.openUserProfile = async function');
  const end = CORE_03.indexOf("openModal('userProfileModal');", start);
  const fn = CORE_03.slice(start, end);
  assert.match(fn, /closeModal\('postStatsModal'\)/);
  assert.match(fn, /closeModal\('postDetailModal'\)/);
  assert.match(fn, /Array\.from\(String\(userName \|\| '\?'\)\)\[0\]/);
  assert.match(CORE_04, /window\.closePostStatsModal = function/);
});

test('[POST-P0-2] loadPostToolPost uses !isNormalPost(post) and conversation summaries save as private', async () => {
  const { isNormalPost } = require('../render-api/post-query');
  const start = SERVER.indexOf('async function loadPostToolPost(');
  const end = SERVER.indexOf('\n// ★', start);
  const fnSrc = SERVER.slice(start, end);
  assert.match(fnSrc, /!isNormalPost\(post\)/);
  assert.doesNotMatch(fnSrc, /indexOf\('__'\) === 0/);

  const summaryPost = { id: '1', user_name: 'alice', media_type: '**ai_agent_conv_summary**', visibility: 'public', is_deleted: false, content: '{"summary":"secret"}' };
  const ctx = {
    isNormalPost,
    canUserViewPost: () => true,
    supabase: { from: () => ({ select() { return this; }, eq() { return this; }, async maybeSingle() { return { data: summaryPost, error: null }; } }) }
  };
  vm.runInNewContext(fnSrc, ctx);
  await assert.rejects(() => ctx.loadPostToolPost('1', 'bob'), /post_not_found/);

  const sumFn = SERVER.slice(SERVER.indexOf('async function maybeUpdateConversationSummary('), SERVER.indexOf('function buildAiCorePrompt('));
  assert.match(sumFn, /media_type: AI_AGENT_CONV_SUMMARY_MARKER, media_url: convId, visibility: 'private'/);
});

test('[POST-P0-3] auto comment expand only observes expand buttons and never force-opens #postDetailModal', () => {
  assert.match(CORE_04, /data-expand-mode="detail" onclick="openPostDetail/);
  assert.match(CORE_04, /data-expand-mode="expand" onclick="__xtjExpandPostComments/);
  assert.match(CORE_04, /querySelectorAll\('\.post-all-comments\[data-post-id\]\[data-expand-mode="expand"\]:not\(\[data-auto-expand\]\)'\)/);
  assert.match(CORE_04, /next\.btn\.setAttribute\('data-auto-triggered', '1'\)/);
  assert.match(CORE_04, /if \(btn && !isAutoTrigger && typeof window\.openPostDetail === 'function'\)/);
});

test('[POST-P1-1..7] visibility badge patching, 4-mode labels, detail like count sync, Cat AI detail modal sync, server directory search, pin/report/delete fixes', () => {
  assert.match(CORE_04, /var oldBadges = card\.querySelector\('\.post-badge-stack'\);/);
  assert.match(CORE_04, /syncPostInfoCache\(visSyncRow\)/);
  assert.match(CORE_06, /visMode === 'allow_list'[\s\S]*?'部分可见'[\s\S]*?visMode === 'deny_list'[\s\S]*?'部分不可见'/);
  assert.match(AUTHOR_POSTS, /if \(visMode === 'allow_list'\) labels\.push\('部分可见'\);/);
  assert.match(AUTHOR_POSTS, /else if \(visMode === 'deny_list'\) labels\.push\('部分不可见'\);/);
  assert.match(CORE_04, /detailPost\.like_count = Math\.max\(0, Number\(detailPost\.like_count\) \+ \(liked \? 1 : -1\)\)/);
  assert.match(CORE_04, /\.post-detail-likes-panel \.post-detail-panel-title span/);
  assert.match(CORE_03, /window\.__xtjApplyPostDetailComment\('INSERT', aiComment\)/);
  assert.match(CORE_03, /document\.querySelectorAll\('\.comment-item\[data-comment-id="' \+ catAiCssValue\(srcIdStr\) \+ '"\]'\)/);
  assert.match(CORE_04, /\/api\/users\/directory\?limit=100&q=/);
  assert.match(CORE_04, /if \(seq !== window\.__xtjReportScanSeq\) return;/);
  assert.match(CORE_06, /if \(window\.__xtjPostDetailSnapshot\) pushCandidate\(window\.__xtjPostDetailSnapshot\);/);
  assert.match(CORE_04, /var detailOpenForPost = !!\(detailModal && detailModal\.classList\.contains\('active'\)/);
  assert.match(CORE_04, /delete postInfoCache\[id\]/);
  assert.match(CORE_04, /window\.__xtjRemoveAuthorPost\(postId, deletedAuthor\)/);
  assert.match(AUTHOR_POSTS, /window\.__xtjRemoveAuthorPost = function \(id, authorName\)/);
  assert.match(CORE_03, /cancelCatAiTask\(commentId\)/);
  assert.match(CORE_04, /e\.preventDefault\(\);\s*e\.stopPropagation\(\);\s*insertMentionAtCursor/);
  assert.match(COMPOSER_MEDIA, /var timer = setTimeout\(function \(\) \{ finish\(null\); \}, 10000\);/);
  assert.match(EARLY_FEED, /var rawUser = String\(p\.user_name \|\| '用户'\);/);
  assert.match(EARLY_FEED, /esc\(\(Array\.from\(rawUser\)\[0\] \|\| '用'\)\.toUpperCase\(\)\)/);
});

test('[POST-P1-5] sanitizePostContent preserves up to 18 thumbnails matching MAX_POST_IMAGES', () => {
  const { sanitizePostContent } = require('../render-api/post-meta');
  const thumbs = Array.from({ length: 18 }, (_, i) => `/api/uploads/media?path=posts%2Fthumb_${i}.jpg`);
  const content = JSON.stringify({ __type: '__xtj_post_v2__', text: '18 photos', meta: { thumbs } });
  const res = sanitizePostContent(content, { supabaseUrl: 'https://example.supabase.co', hosts: ['xtj.onrender.com'] });
  assert.equal(res.changed, false);
  assert.equal(JSON.parse(res.content).meta.thumbs.length, 18);
});

test('[POST-P1-9] post-views unlisted branch uses pview_ key, full preview metadata, and returns recorded & viewed_at', async () => {
  const { installPostViews } = require('../render-api/post-views');
  const postId = '77777777-7777-4777-8777-777777777777';
  const postRow = {
    id: postId,
    user_name: 'alice',
    media_type: 'image',
    media_url: 'https://oss.example/posts/p.jpg',
    visibility: 'unlisted',
    is_deleted: false,
    views: 5,
    content: JSON.stringify({ __type: '__xtj_post_v2__', text: '给 bob 的私享图', meta: { visibility_mode: 'allow_list', visibility_users: ['bob'] } })
  };
  const inserted = [];
  const supabase = {
    from() {
      let mediaType = null, actorKey = null;
      const q = {
        select() { return q; },
        eq(c, v) { if (c === 'media_type') mediaType = v; if (c === 'actor_key') actorKey = v; return q; },
        maybeSingle() {
          if (mediaType === '__post_view__') return Promise.resolve({ data: inserted.find(r => r.actor_key === actorKey) || null, error: null });
          return Promise.resolve({ data: postRow, error: null });
        },
        insert(row) { inserted.push(row); return Promise.resolve({ data: row, error: null }); },
        update(patch) { postRow.views = patch.views; return { eq() { return { select() { return { maybeSingle() { return Promise.resolve({ data: { views: postRow.views }, error: null }); } }; } }; } }; }
      };
      return q;
    }
  };
  const app = express();
  app.use(express.json());
  installPostViews(app, {
    supabase,
    authenticateUser(req, _res, next) { req.userName = req.headers['x-u']; next(); },
    rateLimit: () => (_req, _res, next) => next(),
    normalizePostId: id => id
  });
  const r1 = await request(app).post('/api/post/view').set('x-u', 'bob').send({ post_id: postId });
  assert.equal(r1.status, 200);
  assert.equal(r1.body.recorded, true);
  assert.equal(r1.body.counted, true);
  assert.ok(r1.body.viewed_at);
  assert.equal(inserted.length, 1);
  assert.match(inserted[0].actor_key, new RegExp('^pview_' + postId + '_bob_\\d{4}-\\d{2}-\\d{2}$'));
  const stored = JSON.parse(inserted[0].content);
  assert.equal(stored.post_content, '给 bob 的私享图');
  assert.equal(stored.media_url, 'https://oss.example/posts/p.jpg');
  assert.equal(stored.media_type, 'image');
  assert.ok(stored.viewed_at);

  const r2 = await request(app).post('/api/post/view').set('x-u', 'bob').send({ post_id: postId });
  assert.equal(r2.status, 200);
  assert.equal(r2.body.recorded, false);
  assert.equal(r2.body.counted, false);
  assert.equal(r2.body.reason, 'already_viewed_today');
});

test('[POST-P1-4, P1-10, P2-3] backend directory ilike search, feed unlisted merge cursor & visibility=public filter, and post/update content+visibility cleanup', () => {
  const dirBlock = SERVER.slice(SERVER.indexOf("app.get('/api/users/directory'"), SERVER.indexOf('function isPinnableFeedPost'));
  assert.match(dirBlock, /userQuery = userQuery\.ilike\('user_name', '%' \+ escapedDirQ \+ '%'\);/);

  const updateBlock = SERVER.slice(SERVER.indexOf("app.post('/api/post/update'"), SERVER.indexOf("app.post('/api/post/visibility'"));
  assert.doesNotMatch(updateBlock, /\} else if \(updates\.visibility\)/);
  assert.match(updateBlock, /var baseContentForVisibility = Object\.prototype\.hasOwnProperty\.call\(updates, 'content'\)/);

  const feedSearchBlock = SERVER.slice(SERVER.indexOf('if (req.query.q) {'), SERVER.indexOf('} else if (!cursorMode) {'));
  assert.match(feedSearchBlock, /req\.query\.visibility !== 'private' && req\.query\.visibility !== 'public' && !cursorMode/);
  assert.match(feedSearchBlock, /if \(unlistedTrimmed && posts\.length\)/);
  assert.match(feedSearchBlock, /endReached = false;/);
});
