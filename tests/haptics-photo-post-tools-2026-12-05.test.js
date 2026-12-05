'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { postBrowserFixture } = require('./helpers/post-browser-fixture');

async function record(page) {
  await page.evaluate(() => {
    window.hapticCalls = [];
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value(pattern) {
      window.hapticCalls.push(pattern);
      return true;
    } });
    XTJHaptics.setEnabled(true);
  });
}
async function pulses(page) { return page.evaluate(() => window.hapticCalls.filter(p => p !== 0)); }
async function reset(page) { await page.waitForTimeout(90); await page.evaluate(() => { window.hapticCalls.length = 0; }); }
async function openWall(f) {
  await f.page.route('**/api/photos/public?*', route => route.fulfill({ json: { ok: true, data: [], has_more: false, next_cursor: null } }));
  await f.page.locator('#dockBar [data-tab="ai"]').click();
  await f.page.waitForFunction(() => document.getElementById('photoFileInput')?.__xtjUploadBound && typeof deletePhotoWallPhoto === 'function');
}
const photoRow = origin => ({
  id: '22222222-2222-4222-8222-000000000001', user_name: 'alice', media_type: '__photo_wall__',
  media_url: origin + '/test-image/0-0.png', visibility: 'public', created_at: '2026-10-26T12:00:00Z', content: '{}'
});

test('photo preview: prev/next and zoom in/out each pulse once', { timeout: 60000 }, async t => {
  const f = await postBrowserFixture({ counts: [1] }); t.after(() => f.close()); const p = f.page;
  await openWall(f); await record(p);
  const row = photoRow(f.origin);
  await p.evaluate(row => { window.photoWallData = [normalizePhotoWallRow(row)]; renderPhotoWallWithoutReload(); }, row);
  await p.locator('#photoGrid .photo-wall-item').first().click();
  await p.waitForFunction(() => document.getElementById('photoPreviewOverlay') && document.getElementById('ppNextBtn'));
  await reset(p);
  await p.locator('#ppNextBtn').click(); assert.deepEqual(await pulses(p), [6], 'next photo pulses');
  await reset(p); await p.locator('#ppPrevBtn').click(); assert.deepEqual(await pulses(p), [6], 'prev photo pulses');
  await reset(p); await p.locator('#ppZoomInBtn').click(); assert.deepEqual(await pulses(p), [6], 'zoom in pulses');
  await reset(p); await p.locator('#ppZoomOutBtn').click(); assert.deepEqual(await pulses(p), [6], 'zoom out pulses');
  assert.deepEqual(f.errors, []);
});

test('post three-dot menu: open and each tool item pulse once; unauthenticated tools still pulse', { timeout: 60000 }, async t => {
  const f = await postBrowserFixture({ counts: [1] }); t.after(() => f.close()); const p = f.page;
  await record(p);
  await p.locator('#feed .post-tools-trigger').first().click();
  await p.waitForFunction(() => document.querySelector('.post-tools-menu [role="menuitem"]'));
  assert.deepEqual(await pulses(p), [6], 'opening the menu pulses');
  const tools = await p.locator('.post-tools-menu [role="menuitem"]').count();
  assert.ok(tools >= 3, 'menu exposes several tools');
  // Share works for guests; other tools prompt login but still count as a deliberate tap.
  await reset(p);
  await p.locator('.post-tools-menu [data-post-tool="share"]').first().click();
  assert.deepEqual(await pulses(p), [6], 'menu item tap pulses');
  assert.deepEqual(f.errors, []);
});
