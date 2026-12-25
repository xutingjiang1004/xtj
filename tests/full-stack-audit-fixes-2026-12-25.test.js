'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('backend: ai-scheduler preserves user pause on recurring success and honors disabled result', async () => {
  const aiScheduler = require('../render-api/ai-scheduler');
  const updates = [];
  const task = {
    id: 'task-1',
    owner_name: 'alice',
    schedule_kind: 'interval',
    interval_minutes: 60,
    timezone: 'Asia/Shanghai',
    enabled: true,
    next_run_at: new Date(Date.now() - 60000).toISOString(),
    run_count: 1
  };
  const supabase = {
    from(table) {
      assert.equal(table, 'ai_scheduled_tasks');
      return {
        select() { return this; },
        eq() { return this; },
        lte() { return this; },
        order() { return this; },
        limit() { return Promise.resolve({ data: [task], error: null }); },
        update(patch) {
          updates.push(patch);
          return {
            eq() { return this; },
            select() { return Promise.resolve({ data: [Object.assign({}, task, patch)], error: null }); },
            then(resolve, reject) { return Promise.resolve({ data: null, error: null }).then(resolve, reject); }
          };
        }
      };
    }
  };
  const scheduler = aiScheduler.createScheduler({
    supabase,
    runTask: async () => ({ summary: 'ok', conversation_id: 'c1' }),
    logger: { log() {}, warn() {}, error() {} }
  });
  await scheduler.tick();
  // First update is claim, second is completion patch; recurring completion must NOT force enabled: true
  assert.equal(updates.length, 2);
  assert.equal(Object.prototype.hasOwnProperty.call(updates[1], 'enabled'), false);

  updates.length = 0;
  const disableScheduler = aiScheduler.createScheduler({
    supabase,
    runTask: async () => ({ disabled: true, status: 'disabled', error: '账号已注销，任务自动停用' }),
    logger: { log() {}, warn() {}, error() {} }
  });
  await disableScheduler.tick();
  assert.equal(updates.length, 2);
  assert.equal(updates[1].enabled, false);
  assert.equal(updates[1].next_run_at, null);
  assert.equal(updates[1].last_status, 'disabled');
});

test('backend: upload-access handles non-ASCII URL encoding and aux thumb paths', () => {
  const src = read('render-api/upload-access.js');
  assert.match(src, /encodedFull/);
  assert.match(src, /THUMB_PATH/);
  assert.match(src, /\.in\('media_url', fullCandidates\)/);
});

test('backend: oss-cleanup, post-media, ai-site-ecosystem, and server.js eliminate redundant egress scans', () => {
  const ossCleanup = read('render-api/oss-cleanup.js');
  assert.match(ossCleanup, /q = q\.in\('media_type', \['text', 'image', 'video', 'audio', 'photo', 'album'\]\)/);
  assert.match(ossCleanup, /contentQuery = contentQuery\.in\('media_type', \['text', 'image', 'video', 'audio', 'photo', 'album'\]\)/);

  const postMedia = read('render-api/post-media.js');
  assert.match(postMedia, /if \(typeof q\.in === 'function'\) q = q\.in\('media_type'/);

  const aiEco = read('render-api/ai-site-ecosystem.js');
  assert.match(aiEco, /spendQuery = spendQuery\.not\('actor_key', 'like', 'ai_msg_conv_%\\\\_user\\\\_%'\)/);

  const avail = read('render-api/supabase-availability.js');
  assert.match(avail, /users\?/);

  const serverSrc = read('render-api/server.js');
  // /api/post/update fixes: attached_post_id, markAuxAttached 4 args, MAX_POST_IMAGES, proxy URL matching, rollback
  assert.match(serverSrc, /status: 'attached', attached_post_id: postId, media_url: item\.media_url, updated_at: nowIso/);
  assert.doesNotMatch(serverSrc, /status: 'attached', post_id: postId/);
  assert.match(serverSrc, /markAuxAttached\(supabase, req\.userName, postId, updatedPost\.content\)/);
  assert.match(serverSrc, /mediaOrder\.length > MAX_POST_IMAGES/);
  assert.match(serverSrc, /existingByUrl\.set\('\/api\/post\/' \+ postId \+ '\/media\/' \+ pos, row\)/);
  assert.match(serverSrc, /post update restore old attachments failed/);

  // /api/feed/authors & /admin/ai-agent/usage-summary egress fixes
  assert.match(serverSrc, /async function getCachedAnonAuthors\(\)/);
  assert.match(serverSrc, /anonAuthorsCache\.inflight = null;\s*\}/);
  assert.match(serverSrc, /if \(genAtStart === anonFeedCacheGen\) \{\s*anonAuthorsCache\.data = anonAuthors;/);
  assert.match(serverSrc, /fetchAdminAiMsgWindowRows\(useAll, days, 10000, \{ assistantOnly: true \}\)/);

  // scheduled tasks: toggle recomputes next_run_at, runScheduledTask checks account before LLM, deactivate cleans tasks
  assert.match(serverSrc, /aiScheduler\.computeNextRun\(stFind\.data, now\)/);
  assert.match(serverSrc, /单次任务时间已过，无法重新开启/);
  assert.match(serverSrc, /账号已注销，任务自动停用/);
  assert.match(serverSrc, /from\('ai_scheduled_tasks'\)\.delete\(\)\.eq\('owner_name', userName\)/);

  // DM upload HEIC/AVIF/BMP normalization
  assert.match(serverSrc, /if \(realFormat === 'heif' && realCompression === 'av1'\) realFormat = 'avif'/);
  assert.match(serverSrc, /if \(x === 'x-ms-bmp'\) return 'bmp'/);
  assert.match(serverSrc, /if \(x === 'heic'\) return 'heif'/);
});

test('backend: photo-access caches verified paths only on opt-in HTTP serving paths', async () => {
  const { protectPhotoPath } = require('../render-api/photo-access');
  let existsCalls = 0;
  const supabase = {
    storage: {
      from() {
        return {
          async exists() {
            existsCalls++;
            return { data: false, error: { status: 404 } };
          }
        };
      }
    }
  };
  await protectPhotoPath(supabase, 'photos/cache-test.png', { useCache: true });
  assert.equal(existsCalls, 1);
  await protectPhotoPath(supabase, 'photos/cache-test.png', { useCache: true });
  assert.equal(existsCalls, 1, 'second opt-in call should skip redundant HEAD exists check');
  await protectPhotoPath(supabase, 'photos/cache-test.png');
  assert.equal(existsCalls, 2, 'direct uncached call must still probe live storage');
});

test('frontend: post edit modal, visibility picker CSS, modal z-index, and legacy profile egress guard', () => {
  const postsJs = read('js/core-parts/04-posts-interactions.js');
  assert.match(postsJs, /Array\.isArray\(post\.media_items\) && post\.media_items\.length/);
  assert.match(postsJs, /window\.XtjPostMedia\.validateSelection\(\[nonImage\]\)/);
  assert.match(postsJs, /window\.XtjPostMedia\.validateSelection\(toAdd\)/);
  assert.doesNotMatch(postsJs, /if \(!vSingle\.ok\)/);
  assert.doesNotMatch(postsJs, /if \(!vImgs\.ok\)/);
  assert.match(postsJs, /var nextMeta = Object\.assign\(\{\}, existingMeta, \{/);
  assert.match(postsJs, /var updatedRaw = data\.data \|\| data\.post \|\| Object\.assign/);
  assert.match(postsJs, /credentials: isApiOrigin \? 'include' : \(isSameOrigin \? 'same-origin' : 'omit'\)/);

  const styleCss = read('css/style.css');
  assert.match(styleCss, /:is\(#postVisibilityModal, #postComposerVisPickerModal\) \{/);
  assert.match(styleCss, /#commentModal\.modal-overlay,\s*\n#delModal\.modal-overlay \{[\s\S]*?z-index: 1150 !important;/);

  const profileJs = read('js/core-parts/03-profile-report-ai.js');
  assert.match(profileJs, /if \(likesListEl && likesListEl\.hidden && commentsListEl && commentsListEl\.hidden\)/);
});

test('frontend: photo wall preview promotion, cumulative batch upload limits, pan drag, and delete retry', () => {
  const previewJs = read('js/photo-wall/preview.js');
  assert.match(previewJs, /var neighborPreview = window\.xtjMediaPreviewUrl\(t\)/);
  assert.doesNotMatch(previewJs, /t = window\.xtjMediaPreviewUrl \? window\.xtjMediaPreviewUrl\(t\) : t/);

  const uploadJs = read('js/photo-wall/upload-ui.js');
  assert.match(uploadJs, /function classifyFiles\(files, existingFiles\)/);
  assert.match(uploadJs, /classifyFiles\(files, existingForAppend\)/);

  const hotfixJs = read('js/photo-wall/preview-hotfix.js');
  assert.match(hotfixJs, /document\.documentElement\.addEventListener\('mouseleave'/);

  const dataJs = read('js/photo-wall/data.js');
  assert.match(dataJs, /credentials:'include'[\s\S]*refreshUserToken\(true\)/);
});

test('frontend: auth lifecycle events, group chat idle polling, Cat AI failed-turn dedup, DM unblock, and iOS CSS', () => {
  const bootJs = read('js/core-parts/01-bootstrap.js');
  assert.match(bootJs, /new CustomEvent\('xtj:auth-changed'/);
  assert.match(bootJs, /new CustomEvent\('xtj-auth-changed'/);

  const profileJs = read('js/core-parts/03-profile-report-ai.js');
  assert.match(profileJs, /new CustomEvent\('xtj:auth-changed'/);

  const grpJs = read('js/chat-groups.js');
  assert.match(grpJs, /'auth-ready', 'xtj-auth-changed', 'storage', 'xtj:auth-changed'/);
  assert.match(grpJs, /if \(!hadUnread && conv\.markReadSent && !force\) return;/);
  assert.match(grpJs, /querySelectorAll\('\.grp-loading, \.grp-load-error'\)/);
  assert.match(grpJs, /if \(streamHost && !node\.isConnected\) streamHost\.appendChild\(node\);/);

  const aiJs = read('js/ai-agent.js');
  assert.match(aiJs, /apiRequest\('GET', '\/quota', null, \{ background: true \}\)/);
  assert.match(aiJs, /if \(!preserveFailedTurn\(\)\) restoreInputText\(\);/);
  assert.match(aiJs, /removeThisUserMessage\(\);[\s\S]*return false;/);

  const chatNavJs = read('js/core-parts/06-chat-and-nav.js');
  assert.match(chatNavJs, /\/api\/avatar\/batch', \{\s*method: 'POST',\s*background: true,/);
  assert.match(chatNavJs, /action === 'block-remove'[\s\S]*updateDockChatComposerPermission\(peer\)/);
  assert.match(chatNavJs, /function dockChatComposerLocked\(\) \{\s*var input = document\.getElementById\('dockChatInput'\);\s*return !!\(input && input\.disabled\);/);
  assert.match(chatNavJs, /if \(notice\) notice\.hidden = false;\s*if \(message\) message\.textContent = '暂时无法确认好友关系/);
  assert.match(chatNavJs, /if \(mediaType === 'video'\) \{[\s\S]*poster_url/);

  const feedStatsJs = read('js/core-parts/05-feed-stats.js');
  assert.match(feedStatsJs, /if \(localSrc\) \{ try \{ img\.src = localSrc; \} catch \(eLs\) \{\} \}/);

  const uiShellCss = read('css/ui-shell.css');
  assert.match(uiShellCss, /html\.xtj-ios-app #panelChat \{[\s\S]*--xtj-dock-reserve, 96px/);
  assert.match(uiShellCss, /html\.xtj-ios-app\.xtj-keyboard-open #panelChat/);

  const aiFeatCss = read('css/ai-assistant-features.css');
  assert.match(aiFeatCss, /html\.xtj-ios-app #panelAiChat \.ai-conv-page-card\.ai-dm-drawer/);
  assert.match(aiFeatCss, /padding: 6px 12px 8px !important;/);

  const aiAgentCss = read('css/ai-agent.css');
  assert.match(aiAgentCss, /html\.xtj-ios-app #panelAiChat \.ai-process-sheet/);

  const grpCss = read('css/chat-groups.css');
  assert.match(grpCss, /\.grp-compose\.grp-compose\.grp-compose textarea \{ font-size: 16px; \}/);
});
