'use strict';
/**
 * 2026-12-06 帖子 / 照片墙 / 小猫 AI 三板块深度审计修复回归测试
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { aiPolishFixture } = require('./helpers/ai-polish-fixture');

const root = path.join(__dirname, '..');

test('Posts audit fixes: stale early-feed guard, detail like +2 fix, filter coverage render, realtime unlike, album media preservation, OSS blob handoff, dark music play', () => {
  const postsJs = fs.readFileSync(path.join(root, 'js/core-parts/04-posts-interactions.js'), 'utf8');
  const feedStatsJs = fs.readFileSync(path.join(root, 'js/core-parts/05-feed-stats.js'), 'utf8');
  const authorPostsJs = fs.readFileSync(path.join(root, 'js/author-posts.js'), 'utf8');
  const postFeedCss = fs.readFileSync(path.join(root, 'css/post-feed.css'), 'utf8');

  // 1. Stale early-feed promise guard before and after await
  assert.match(postsJs, /window\.__xtjEarlyFeedPromise && !\(window\.__xtjEarlyFeed && window\.__xtjEarlyFeed\.stale\)/);
  assert.match(postsJs, /early2 && early2\.ok && !\(window\.__xtjEarlyFeed && window\.__xtjEarlyFeed\.stale\) && !earlyIsGuestPage\(early2\)/);

  // 2. Post detail like count no longer double-increments
  assert.match(postsJs, /var alreadyPatchedDetail = !!\(detailPost && String\(detailPost\.id\) === pid && postEl\.closest && postEl\.closest\('#postDetailBody'\)\);/);
  assert.match(postsJs, /if \(stateChanged && !alreadyPatchedDetail\) updateLikeStatsText\(statsEl, liked\);/);

  // 3. Background filter coverage triggers re-render when feedStateVersion advances
  assert.match(postsJs, /coverageStateVersion = feedStateVersion;\s*return ensureFeedCoverageForVisibleSlice\(FEED_PAGE_SIZE, requestId\);/);
  assert.match(postsJs, /if \(feedStateVersion !== coverageStateVersion\) return renderFeedFromMemoryState\(\);/);

  // 4. Realtime likes DELETE uses payload.old + id lookup, and reconnects closed likesRealtime
  assert.match(feedStatsJs, /var row = evType === 'DELETE'\s*\?\s*\(payload && payload\.old\)/);
  assert.match(feedStatsJs, /if \(evType === 'DELETE' && row\.post_id == null\)/);
  const likesReconnects = (feedStatsJs.match(/if \(!likesRealtime \|\| likesRealtime\.state === 'closed'\)/g) || []).length;
  assert.ok(likesReconnects >= 3, 'likesRealtime must reconnect on visibilitychange, online, and pageshow, got ' + likesReconnects);

  // 5. Pin & visibility updates preserve multi-image media_items
  assert.match(postsJs, /window\.__xtjUpdateAuthorPost\(pinnedRow \|\| normalizePost\(result\.data\)\)/);
  assert.match(postsJs, /syncPostInfoCache\(visSyncRow\)/);
  assert.match(authorPostsJs, /old\.media_items\.length > 1/);

  // 6. OSS local blob handoff resolves against original url first
  assert.match(postsJs, /var localBlob = window\.XtjPostOriginals \? window\.XtjPostOriginals\.displayUrl\(url\) : url;/);

  // 7. Dark mode music play active button retains green highlight
  assert.match(postFeedCss, /\[data-theme="dark"\] \.xtj-music-play\.on\s*\{[^}]*#1f8a68/);
});

test('Photo Wall audit fixes: #ppOriginalBtn 400ms race, side slide display:none, pinch recenter, album signature, upload XHR 401 retry, download auth & blob reuse', () => {
  const previewJs = fs.readFileSync(path.join(root, 'js/photo-wall/preview.js'), 'utf8');
  const hotfixJs = fs.readFileSync(path.join(root, 'js/photo-wall/preview-hotfix.js'), 'utf8');
  const renderJs = fs.readFileSync(path.join(root, 'js/photo-wall/render.js'), 'utf8');
  const uploadJs = fs.readFileSync(path.join(root, 'js/photo-wall/upload-ui.js'), 'utf8');

  // 1. #ppOriginalBtn ignores dying unsubscribed warming entry and re-syncs on finish/killTimer
  assert.match(previewJs, /var _activeWarm = warming\[curUrl\] && warming\[curUrl\]\.subs && warming\[curUrl\]\.subs\.length > 0;/);
  assert.match(previewJs, /delete warming\[url\];\s*if \(t && t\.imageUrl === \(key \|\| url\)\) syncOriginalBtn\(\);/);
  assert.match(previewJs, /delete warming\[url\];[\s\S]{0,120}?if \(t && t\.imageUrl === \(key \|\| url\)\) syncOriginalBtn\(\);/);

  // 2. Side slide display:none cleared in clearImageError and forceClosePhotoPreview
  assert.match(hotfixJs, /\['ppPrevImg', 'ppNextImg'\][\s\S]{0,160}?sideImg\.style\.display = '';/);
  assert.match(hotfixJs, /slideImg\.style\.removeProperty\('display'\);/);

  // 3. beginPinch recenters horizontal slide track
  assert.match(hotfixJs, /clearDismissVisual\(false\);\s*syncTrackTransform\(0, false\);/);

  // 4. Album detail view skips redundant innerHTML rebuild via render signature
  assert.match(renderJs, /var _albumSig = computeRenderSignature\(group\.photos, window\.currentUser, photoBatchStart\);\s*if \(grid\.__xtjPwSig === _albumSig && grid\.querySelector\('\.pw-album-toolbar'\)/);

  // 5. Upload XHR path refreshes JWT once on 401
  assert.match(uploadJs, /resp\.status === 401 && typeof window\.refreshUserToken === 'function'/);
  assert.match(uploadJs, /resp = await sendUploadXhr\(headers\);/);

  // 6. Download reuses cached blobUrls, refreshes media session on 401/403, and aborts on force-close
  assert.match(previewJs, /var cachedBlobUrl = blobUrls\[e\.imageUrl\] \|\| "";/);
  assert.match(previewJs, /xtjEnsureMediaSession\(e\.imageUrl, \{ force: true \}\)/);
  assert.match(previewJs, /if \(t && \(t\.status === 401 \|\| t\.status === 403\)\)/);
  assert.match(previewJs, /if \(immediate === true && \(downloadAbort \|\| E\)\)/);
  assert.match(previewJs, /cleanupOpenListeners\(!0\), re\(\)/);
});

test('Cat AI audit fixes (browser): thinking-off interrupt clears placeholder & header status, drawer search/bookmarks scrolls, modals wire __xtjAiDispose', { timeout: 45000 }, async () => {
  const f = await aiPolishFixture({ theme: 'light', viewport: { width: 390, height: 844 } });
  const p = f.page;
  try {
    // 1. Switch thinking mode to off, start a tool call, then interrupt via Pause button
    await p.locator('#aiPlusBtn').click();
    await p.waitForSelector('#aiPlusPanelShell.open');
    await p.locator('[data-action="open-think"]').click();
    await p.locator('#aiSelectPopup button', { hasText: '关闭' }).first().click();

    await p.locator('#aiChatMsgInput').fill('测试中断时清空占位与顶栏状态');
    await p.locator('#aiChatSendBtn').click();
    await p.waitForFunction(() => aiPolish.streams.length === 1);

    await p.evaluate(() => {
      aiPolishEmit({ type: 'tool_calls', tools: [{ id: 't1', name: 'search_web', args: { query: 'test' } }] });
    });
    await p.waitForFunction(() => document.getElementById('aiChatHeaderStatus')?.textContent.trim() === '正在搜索中');

    // Tool error with no other running tools resets header live status to 输入中…
    await p.evaluate(() => {
      aiPolishEmit({ type: 'tool_error', id: 't1', tool_name: 'search_web', error: 'timeout' });
    });
    await p.waitForFunction(() => document.getElementById('aiChatHeaderStatus')?.textContent.trim() === '输入中…');

    // Interrupt mid-stream before any answer arrives
    await p.locator('#aiChatPauseBtn').click();
    await p.waitForFunction(() => !document.querySelector('.ai-msg.assistant.generating'));

    const postAbort = await p.evaluate(() => {
      const hdr = document.getElementById('aiChatHeaderName');
      const status = document.getElementById('aiChatHeaderStatus');
      const bubbles = Array.from(document.querySelectorAll('.ai-msg.assistant .ai-msg-bubble'));
      const hasPlaceholderLeak = bubbles.some(b => {
        const visible = getComputedStyle(b).display !== 'none';
        return visible && /正在回复…|正在查看照片…/.test(b.textContent || '');
      });
      return {
        headerText: hdr ? hdr.textContent.trim() : '',
        statusText: status ? status.textContent.trim() : '',
        hasLiveClass: !!(status && status.classList.contains('is-live-status')),
        hasPlaceholderLeak
      };
    });
    assert.equal(postAbort.headerText, '小猫', '标题始终是 小猫');
    assert.equal(postAbort.statusText, '', 'abort clears the live status line under the avatar');
    assert.equal(postAbort.hasLiveClass, false, 'abort removes .is-live-status pulse class');
    assert.equal(postAbort.hasPlaceholderLeak, false, 'interrupted thinking-off turn must never leave visible 正在回复… placeholder bubble');

    // 2. Verify drawer .ai-history-features.is-reading gets flex: 1 1 auto & overflow: hidden
    await p.locator('.ai-chat-hist-btn').click();
    await p.waitForSelector('#aiChatRoot.showing-history .ai-conv-page-shell');
    const drawerCss = await p.evaluate(() => {
      const feat = document.querySelector('#panelAiChat .ai-dm-drawer .ai-history-features');
      if (!feat) return null;
      feat.classList.add('is-reading');
      const cs = getComputedStyle(feat);
      const res = { flexGrow: cs.flexGrow, overflow: cs.overflow, minHeight: cs.minHeight };
      feat.classList.remove('is-reading');
      return res;
    });
    assert.ok(drawerCss, 'drawer .ai-history-features exists');
    assert.equal(drawerCss.flexGrow, '1', 'reading mode flexes to fill remaining drawer height so results scroll');
    assert.equal(drawerCss.overflow, 'hidden');

    // 3. Static checks for assistant-features __xtjAiDispose, artifact bindAiModalIdentity, DeepThink done & auth cleanup
    const afJs = fs.readFileSync(path.join(root, 'js/ai-core/assistant-features.js'), 'utf8');
    const aiJs = fs.readFileSync(path.join(root, 'js/ai-agent.js'), 'utf8');
    assert.match(afJs, /root\.__xtjAiDispose=dispose;/);
    assert.match(aiJs, /var modalGuard = bindAiModalIdentity\(modal, function\(\)/);
    assert.match(aiJs, /aiContentRef\.value = evt\.sanitized_content \|\| evt\.content \|\| aiContentRef\.value \|\| '';/);
    assert.match(aiJs, /catch \(eDeepAuth\) \{\s*safeRemoveProgressCard\(\);/);

    assert.deepEqual(f.errors, []);
  } finally {
    await f.close();
  }
});
