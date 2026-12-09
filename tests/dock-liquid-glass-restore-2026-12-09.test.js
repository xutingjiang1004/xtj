/**
 * 契约测试（2026-12-09）：把底部导航栏（Dock）的液态玻璃胶囊从 Gemini 引入的
 * "滚动时切原生 CSS backdrop-filter 磨砂"改回 WebGL 实时液态玻璃。
 *
 * 修复：liquid-glass-engine.js 回退 cb7daa3d/e783b5c3 的滚动暂停逻辑
 * （scrollPausing / pauseDockForScroll / 900→0 快照余量等），保留 75411aef 的
 * mipmap 纹理修复（那是修黑块 bug 的，属于"其它 bug 修复"要保留）。
 *
 * 断言：
 *   1. 不含任何滚动暂停 / CSS 磨砂切换逻辑；
 *   2. 快照余量按滚动速度分级（WebGL 液态折射所需），不是恒 0；
 *   3. 保留 mipmap 修复；
 *   4. 液态玻璃核心（getGlassRuntime / canvas / 视图 step）完好。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'js', 'liquid-glass-engine.js'), 'utf8');

test('1. no scroll-pause / native-CSS-frost logic remains', () => {
  for (const token of ['scrollPausing', 'pauseDockForScroll', 'resumeDockAfterScroll', 'cancelScrollPause', 'lastFoldChangeAt']) {
    assert.equal(src.includes(token), false, 'must not contain scroll-pause token: ' + token);
  }
  assert.equal(src.includes('data-glass-moving'), true, 'WebGL moving lens logic must stay');
});

test('2. tall snapshot margin is speed-based (WebGL refraction), not forced 0', () => {
  const m = src.match(/var tallMargin = function\(\)\s*\{[\s\S]*?\n\s*\};/);
  assert.ok(m, 'tallMargin function must exist');
  assert.match(m[0], /scrollSpeed > 2400 \? 900/, 'fast-scroll margin must be restored (WebGL lens needs tall snapshot)');
  assert.doesNotMatch(m[0], /return 0;/, 'must not force margin to 0 (native CSS frost mode)');
});

test('3. mipmap texture fix is preserved', () => {
  assert.match(src, /TEXTURE_MIN_FILTER, mipmapped \? gl\.LINEAR_MIPMAP_LINEAR : gl\.LINEAR/, 'mipmap fix (other bug) must be kept');
});

test('4. liquid glass core still intact', () => {
  assert.match(src, /function getGlassRuntime\(/, 'runtime factory must exist');
  assert.match(src, /xtj-lg-lens-canvas/, 'lens canvas must exist');
  assert.match(src, /createView\(canvas/, 'WebGL view must be created');
  assert.match(src, /data-glass-skip/, 'central skip guard (black-block fix) must remain');
});
