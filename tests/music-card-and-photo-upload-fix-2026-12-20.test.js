'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const h = require('../scripts/maintenance/harness.js');
const { createPhotoRecord, findStoragePathRefs } = require('../render-api/photo-create');

const ROOT = path.join(__dirname, '..');
const uploadUiSrc = fs.readFileSync(path.join(ROOT, 'js', 'photo-wall', 'upload-ui.js'), 'utf8');
const postFeedCss = fs.readFileSync(path.join(ROOT, 'css', 'post-feed.css'), 'utf8');
const postsInteractionsSrc = fs.readFileSync(path.join(ROOT, 'js', 'core-parts', '04-posts-interactions.js'), 'utf8');

test('照片墙上传文案恢复为「正在上传照片…」，不再显示「正在保存记录…」', () => {
  assert.doesNotMatch(uploadUiSrc, /正在保存记录/);
  assert.doesNotMatch(uploadUiSrc, /正在准备照片/);
  assert.match(uploadUiSrc, /preparing:\s*'正在上传照片…'[\s\S]*uploading:\s*'正在上传照片…'[\s\S]*saving:\s*'正在上传照片…'/);
});

test('音乐卡片静态契约：移除播放按钮外圈 .xtj-music-ticks，保留底部进度条与干净播放键', () => {
  assert.doesNotMatch(postsInteractionsSrc, /xtj-music-ticks|musicTicksHtml/);
  assert.doesNotMatch(postFeedCss, /\.xtj-music-ticks|xtjMusicTicksSpin/);
  assert.match(postFeedCss, /\.xtj-music-progress\s*\{/);
});

test('照片创建幂等查询与引用检查均限定 media_type=__photo_wall__，且失败时记录诊断日志', async () => {
  const seenCalls = [];
  const logged = [];
  const supabase = {
    from(table) {
      return {
        select(cols, opts) {
          const call = { table, cols, opts, filters: [] };
          seenCalls.push(call);
          const q = {
            eq(c, v) { call.filters.push(['eq', c, v]); return q; },
            ilike(c, v) { call.filters.push(['ilike', c, v]); return q; },
            neq(c, v) { call.filters.push(['neq', c, v]); return q; },
            limit(n) {
              call.limit = n;
              return Promise.resolve({ data: null, error: { code: '57014', message: 'statement timeout' } });
            },
            maybeSingle() {
              return Promise.resolve({ data: null, error: null });
            }
          };
          return q;
        }
      };
    }
  };

  const res = await createPhotoRecord({
    body: {
      media_url: 'https://ithowxqignlhkwaykglt.supabase.co/storage/v1/object/public/uploads/photos/up123456_1_abc_test.jpeg',
      upload_id: 'up123456',
      file_size: 204800,
      original_size: 204800,
      mime_type: 'image/jpeg'
    },
    userName: 'xxz',
    supabase,
    supabaseUrl: 'https://ithowxqignlhkwaykglt.supabase.co',
    logger: { error(tag, detail) { logged.push({ tag, detail }); } }
  });

  assert.equal(res.status, 503);
  assert.equal(res.body.code, 'PHOTO_OWNERSHIP_CHECK_FAILED');
  assert.ok(seenCalls.length >= 3, '应执行幂等查询和引用查询');
  for (const call of seenCalls) {
    assert.equal(call.table, 'posts');
    assert.ok(
      call.filters.some(([op, col, val]) => op === 'eq' && col === 'media_type' && val === '__photo_wall__'),
      '每次 posts 查询都必须带 eq(media_type, __photo_wall__) 以避免扫描 AI 聊天 TOAST 行：' + JSON.stringify(call)
    );
  }
  assert.ok(logged.some((entry) => entry.tag === '[PHOTO_STORAGE_REF_QUERY_FAILED]' && entry.detail.code === '57014'));

  // findStoragePathRefs 正常返回时也必须带 media_type=__photo_wall__
  const refFilters = [];
  const okSb = {
    from() {
      return {
        select() {
          const filters = [];
          refFilters.push(filters);
          const q = {
            eq(c, v) { filters.push(['eq', c, v]); return q; },
            ilike(c, v) { filters.push(['ilike', c, v]); return q; },
            neq(c, v) { filters.push(['neq', c, v]); return q; },
            limit() { return Promise.resolve({ data: [], count: 0, error: null }); }
          };
          return q;
        }
      };
    }
  };
  const okRefs = await findStoragePathRefs(okSb, 'photos/up123456_1_abc_test.jpeg', null);
  assert.equal(okRefs.ok, true);
  assert.equal(refFilters.length, 2);
  for (const f of refFilters) {
    assert.ok(f.some(([op, col, val]) => op === 'eq' && col === 'media_type' && val === '__photo_wall__'));
  }
});

test('真实无头浏览器：音乐卡片无外圈刻度，且暂停后点击播放从原进度继续而非从头播放', { timeout: 60000 }, async () => {
  const s = await h.open({
    settleMs: 1800,
    viewport: { width: 390, height: 844 },
    mobile: true,
    extraRoutes: async (url) => {
      if (url.pathname === '/api/feed') {
        const t = Date.now();
        return {
          status: 200,
          json: {
            ok: true,
            posts: [
              { id: 'pm-1', user_name: 'xxz', content: 'https://music.apple.com/cn/album/a/111?i=111', created_at: new Date(t - 60000).toISOString(), visibility: 'public', views: 1 },
              { id: 'pm-2', user_name: 'xxz', content: 'https://music.apple.com/cn/album/b/222?i=222', created_at: new Date(t - 120000).toISOString(), visibility: 'public', views: 1 }
            ],
            comments: [],
            likes: [],
            next_offset: 2,
            next_cursor: null,
            endReached: true,
            total_post_count: 2
          }
        };
      }
      if (url.pathname === '/api/music/resolve') {
        const u = url.searchParams.get('url') || '';
        if (u.includes('111')) {
          return {
            status: 200,
            json: {
              ok: true,
              card: {
                platform: 'apple',
                platformName: 'Apple Music',
                type: 'song',
                title: '간단한 노래 (feat. GIST)',
                artist: 'Haan & Chan',
                cover: '',
                url: 'https://music.apple.com/cn/song/111',
                previewUrl: 'https://audio-ssl.itunes.apple.com/preview-111.m4a'
              }
            }
          };
        }
        return {
          status: 200,
          json: {
            ok: true,
            card: {
              platform: 'apple',
              platformName: 'Apple Music',
              type: 'song',
              title: 'Second Track',
              artist: 'Artist Two',
              cover: '',
              url: 'https://music.apple.com/cn/song/222',
              previewUrl: 'https://audio-ssl.itunes.apple.com/preview-222.m4a'
            }
          }
        };
      }
      return null;
    }
  });

  try {
    const p = s.page;
    await p.waitForFunction(() => document.querySelectorAll('#feed .xtj-music-card.has-card .xtj-music-play').length === 2, null, { timeout: 10000 });

    // 安装可控 FakeAudio，精确检验 src 赋值次数、currentTime 保留、暂停与续播
    const result = await p.evaluate(async () => {
      const log = { srcSets: [], plays: [], pauses: 0 };
      class FakeAudio {
        constructor() {
          this._src = '';
          this.currentTime = 0;
          this.duration = 30;
          this.paused = true;
          this.ended = false;
          this.readyState = 4;
          this.onpause = null;
          this.onended = null;
          this.onerror = null;
          this._listeners = Object.create(null);
          window.__fakeAudio = this;
        }
        get src() { return this._src; }
        set src(v) {
          this._src = v;
          this.currentTime = 0;
          this.ended = false;
          log.srcSets.push(v);
        }
        addEventListener(type, fn) {
          (this._listeners[type] = this._listeners[type] || []).push(fn);
        }
        removeEventListener(type, fn) {
          const arr = this._listeners[type];
          if (!arr) return;
          const idx = arr.indexOf(fn);
          if (idx >= 0) arr.splice(idx, 1);
        }
        dispatch(type) {
          const arr = (this._listeners[type] || []).slice();
          arr.forEach((fn) => fn({ type }));
        }
        play() {
          this.paused = false;
          this.ended = false;
          log.plays.push({ src: this._src, currentTime: this.currentTime });
          this.dispatch('playing');
          return Promise.resolve();
        }
        pause() {
          if (this.paused) return;
          this.paused = true;
          log.pauses++;
          if (typeof this.onpause === 'function') this.onpause();
        }
        finish() {
          this.paused = true;
          this.ended = true;
          if (typeof this.onended === 'function') this.onended();
        }
      }
      window.Audio = FakeAudio;

      const cards = [...document.querySelectorAll('#feed .xtj-music-card.has-card')];
      const play1 = cards[0].querySelector('.xtj-music-play');
      const bar1 = cards[0].querySelector('.xtj-music-progress > i');
      const play2 = cards[1].querySelector('.xtj-music-play');
      const ticksCount = document.querySelectorAll('.xtj-music-ticks').length;

      // 1) 首次播放卡片 1
      play1.click();
      await Promise.resolve();
      window.__fakeAudio.currentTime = 12;
      window.__fakeAudio.dispatch('timeupdate');
      const playingState = {
        on: play1.classList.contains('on'),
        label: play1.getAttribute('aria-label'),
        barTransform: bar1.style.transform
      };

      // 2) 点击暂停：音频停在 12s，底部进度条保留 0.400，按钮切回播放态（继续试听）
      play1.click();
      await Promise.resolve();
      const pausedState = {
        on: play1.classList.contains('on'),
        label: play1.getAttribute('aria-label'),
        paused: window.__fakeAudio.paused,
        currentTime: window.__fakeAudio.currentTime,
        barTransform: bar1.style.transform
      };

      // 3) 再次点击播放：不得重设 src，必须从 12s 原位置继续播放
      play1.click();
      await Promise.resolve();
      const resumedState = {
        on: play1.classList.contains('on'),
        label: play1.getAttribute('aria-label'),
        paused: window.__fakeAudio.paused,
        currentTime: window.__fakeAudio.currentTime,
        srcSetCount: log.srcSets.length,
        lastPlayAt: log.plays[log.plays.length - 1]
      };

      // 4) 切到卡片 2：卡片 1 归零，卡片 2 开始播放
      play2.click();
      await Promise.resolve();
      const switchedState = {
        play1On: play1.classList.contains('on'),
        bar1Transform: bar1.style.transform,
        play2On: play2.classList.contains('on'),
        activeSrc: window.__fakeAudio.src
      };

      // 5) 卡片 2 播完自然结束：重置进度和按钮状态
      window.__fakeAudio.currentTime = 30;
      window.__fakeAudio.finish();
      const endedState = {
        play2On: play2.classList.contains('on'),
        play2Label: play2.getAttribute('aria-label'),
        currentTime: window.__fakeAudio.currentTime
      };

      return { ticksCount, playingState, pausedState, resumedState, switchedState, endedState };
    });

    assert.equal(result.ticksCount, 0, '播放按钮外不得存在 .xtj-music-ticks 进度环');
    assert.equal(result.playingState.on, true);
    assert.equal(result.playingState.label, '暂停试听');
    assert.match(result.playingState.barTransform, /^scaleX\(0\.40*\)$/);

    assert.equal(result.pausedState.on, false);
    assert.equal(result.pausedState.label, '继续试听');
    assert.equal(result.pausedState.paused, true);
    assert.equal(result.pausedState.currentTime, 12, '暂停后不得将 currentTime 归零');
    assert.match(result.pausedState.barTransform, /^scaleX\(0\.40*\)$/, '暂停后底部进度条应保持在暂停位置');

    assert.equal(result.resumedState.on, true);
    assert.equal(result.resumedState.label, '暂停试听');
    assert.equal(result.resumedState.paused, false);
    assert.equal(result.resumedState.currentTime, 12, '继续播放必须从 12s 处续播');
    assert.equal(result.resumedState.srcSetCount, 1, '暂停后继续播放不得重新设置 audio.src 触发从头加载');
    assert.equal(result.resumedState.lastPlayAt.currentTime, 12);

    assert.equal(result.switchedState.play1On, false);
    assert.equal(result.switchedState.bar1Transform, 'scaleX(0)');
    assert.equal(result.switchedState.play2On, true);
    assert.match(result.switchedState.activeSrc, /preview-222/);

    assert.equal(result.endedState.play2On, false);
    assert.equal(result.endedState.play2Label, '试听 30 秒');
    assert.equal(result.endedState.currentTime, 0);
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});
