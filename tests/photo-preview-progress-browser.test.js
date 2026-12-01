'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const h = require('../scripts/maintenance/harness.js');
const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
test('opening a preview shows a 50%-opacity original button without auto-downloading; clicking it loads the original with the blossom bar, and reopening skips both', { timeout: 90000 }, async () => {
  const seen = new Set(), requests = [];
  const s = await h.open({ settleMs: 2000, viewport: { width: 390, height: 844 }, extraRoutes: async (url) => {
    const m = url.pathname.match(/^\/api\/photo\/([0-9a-f-]{36})\/media$/);
    if (!m) return null;
    const preview = url.searchParams.has('preview');
    requests.push(m[1].slice(0, 2) + (preview ? 'p' : 'o'));
    if (!preview && !seen.has(m[1])) { seen.add(m[1]); await new Promise(r => setTimeout(r, 3000)); }
    return { status: 200, headers: { 'content-type': 'image/svg+xml', etag: '"' + m[1] + (preview ? 'p' : 'o') + '"' }, body: h.svgImg(ids.indexOf(m[1]) * 7 + (preview ? 1 : 2)) };
  } });
  try {
    const p = s.page;
    const open = () => p.evaluate((list) => { const items = list.map(id => { const u = location.origin + '/api/photo/' + id + '/media'; return { id, imageUrl: u, thumbUrl: window.xtjMediaPreviewUrl(u), user_name: 'alice', width: 800, height: 1000, created_at: new Date().toISOString() }; }); window.openPhotoPreview(0, { photos: items }); }, ids);
    const bar = () => p.evaluate(() => { const b = document.querySelector('.pp-load-progress'); const z = [...document.querySelectorAll('.pp-zoom-btn')].map(e => e.getBoundingClientRect()).filter(r => r.width > 0); return b ? { mid: Math.abs(((b.getBoundingClientRect().top + b.getBoundingClientRect().bottom) / 2) - ((Math.min(...z.map(r => r.top)) + Math.max(...z.map(r => r.bottom))) / 2)), p: Number(b.style.getPropertyValue('--p')), on: b.querySelectorAll('.on').length, text: b.textContent.trim(), show: b.classList.contains('show') } : null; });
    await open();
    await p.waitForFunction(() => document.getElementById('photoPreviewOverlay')?.classList.contains('active'));
    await p.waitForTimeout(700);
    // On open: preview stays on screen, 50% opacity 「查看原图」 button is shown, and ZERO original requests are made.
    const btnInfo = await p.evaluate(() => { const b = document.getElementById('ppOriginalBtn'); return b ? { hidden: b.hidden, text: b.textContent.trim(), opacity: Number(getComputedStyle(b).opacity) } : null; });
    assert.ok(btnInfo && !btnInfo.hidden, '查看原图 button should be visible on preview open');
    assert.equal(btnInfo.text, '查看原图');
    assert.ok(Math.abs(btnInfo.opacity - 0.5) < 0.06, '查看原图 button should have ~50% opacity, got ' + btnInfo.opacity);
    assert.equal(requests.filter(r => r === '11o').length, 0, 'original must NOT auto-download before clicking 查看原图');
    assert.equal(await bar(), null, 'blossom bar must NOT appear before clicking 查看原图');
    // Click 「查看原图」 -> button hides immediately with zero flash, and blossom progress bar appears immediately showing volume/percentage progress (never static "原图加载中…").
    await p.click('#ppOriginalBtn');
    const instant = await p.evaluate(() => ({
      btnHidden: !!document.getElementById('ppOriginalBtn')?.hidden,
      barShown: !!document.querySelector('.pp-load-progress.show'),
      barText: (document.querySelector('.pp-load-progress .pp-load-label')?.textContent || '').trim()
    }));
    assert.equal(instant.btnHidden, true, '查看原图 button hides immediately on click');
    assert.equal(instant.barShown, true, 'sakura progress bar appears immediately without a 250ms blank gap');
    assert.doesNotMatch(instant.barText, /原图加载中/, 'static 原图加载中… label is replaced by size/percent progress');
    await p.waitForTimeout(1700);
    const mid = await bar();
    assert.ok(mid && mid.show, 'the bar appears while the original is loading after clicking 查看原图');
    assert.doesNotMatch(mid.text, /原图加载中/, 'must not show legacy 原图加载中… text');
    assert.match(mid.text, /^(?:\d+(?:\.\d+)?(?:KB|MB)\s*\/\s*\d+(?:\.\d+)?(?:KB|MB)|\d+%(?:\s*·\s*\d+(?:\.\d+)?(?:KB|MB))?)$/, 'the bar shows volume or percentage progress, got: ' + mid.text);
    assert.ok(mid.mid < 4, 'off by ' + mid.mid + ': ' + 'the bar sits at the height between the zoom buttons');
    assert.ok(mid.p > 0 && mid.p < 1, 'progress is between empty and full');
    assert.ok(mid.on >= 1 && mid.on < 14, 'blossoms fill in with the progress');
    assert.match(await p.evaluate(() => document.getElementById('photoPreviewImage').currentSrc), /preview=1/, 'the preview stays up meanwhile');
    await p.waitForFunction(() => { const i = document.getElementById('photoPreviewImage'); return !/preview=1/.test(i.currentSrc || i.src) && i.complete && i.naturalWidth > 0; }, null, { timeout: 15000 });
    await p.waitForTimeout(1200);
    assert.equal(await bar(), null, 'the bar is gone once the original shows');
    assert.equal(await p.evaluate(() => document.getElementById('ppOriginalBtn')?.hidden), true, 'button stays hidden once original is loaded');
    await p.evaluate(() => window.closePhotoPreview(true)); await p.waitForTimeout(500);
    const before = requests.filter(r => r === '11p').length;
    await open();
    await p.waitForTimeout(450);
    assert.doesNotMatch(await p.evaluate(() => document.getElementById('photoPreviewImage').currentSrc), /preview=1/, 'reopening shows the original, not the preview');
    assert.equal(requests.filter(r => r === '11p').length, before, 'the preview is not requested again');
    assert.equal(requests.filter(r => r === '11o').length, 1, 'the original is downloaded once and reused from memory');
    assert.equal(await bar(), null, 'no bar on reopen');
    assert.equal(await p.evaluate(() => document.getElementById('ppOriginalBtn')?.hidden), true, 'no button on reopen of already-loaded original');
    assert.deepEqual(s.errors, []);
  } finally { await s.close(); }
});
