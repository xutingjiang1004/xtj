'use strict';
// 2026-11-30：帖子三点菜单（权限/分享/翻译/锐评 AI/举报）打开动画方向修复。
// 现象：按钮在屏幕下方时菜单翻到按钮上方展开，但动画仍写死从上方进入（视觉上方向反了）；
//       按钮在屏幕上方时菜单向下展开，动画正常。
// 修复：animatePostToolsMenu 依据 entry.openUpward 决定入场/退场位移符号与 transform-origin；
//       activatePostToolsMenu 依据 menuTop 与 rect.top 的关系记录 openUpward。
// 本测试用静态源码断言锁定方向逻辑，避免依赖浏览器二进制。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const PART = 'js/core-parts/04-posts-interactions.js';
const src = fs.readFileSync(PART, 'utf8');

function section(start, end) {
  const a = src.indexOf(start);
  assert.ok(a >= 0, '缺少起始锚点: ' + start);
  const b = src.indexOf(end, a);
  assert.ok(b > a, '缺少结束锚点: ' + end);
  return src.slice(a, b);
}

test('激活时记录展开方向：菜单顶部高于按钮顶部 = 向上展开', () => {
  assert.match(src, /entry\.openUpward\s*=\s*menuTop\s*<\s*rect\.top/,
    'activatePostToolsMenu 未按 menuTop<rect.top 记录 openUpward');
});

test('动画位移方向随 openUpward 翻转（入场 +5/-5，退场 +4/-4）', () => {
  const anim = section('function animatePostToolsMenu', 'function closePostToolsMenu');
  assert.match(anim, /var upward\s*=\s*!!entry\.openUpward/, '未读取 openUpward');
  assert.match(anim, /var enterY\s*=\s*upward\s*\?\s*5\s*:\s*-5/, '入场位移未按方向翻转');
  assert.match(anim, /var exitY\s*=\s*upward\s*\?\s*4\s*:\s*-4/, '退场位移未按方向翻转');
  assert.match(anim, /translate3d\(0,'\s*\+\s*enterY\s*\+\s*'px,0\)/, '入场关键帧未使用 enterY');
  assert.match(anim, /translate3d\(0,'\s*\+\s*exitY\s*\+\s*'px,0\)/, '退场关键帧未使用 exitY');
  assert.doesNotMatch(anim, /translate3d\(0,-5px,0\)/, '入场仍写死 -5px（旧 bug）');
  assert.doesNotMatch(anim, /translate3d\(0,-4px,0\)/, '退场仍写死 -4px（旧 bug）');
});

test('缩放原点随方向翻转：向上=bottom right，向下=top right', () => {
  const anim = section('function animatePostToolsMenu', 'function closePostToolsMenu');
  assert.match(anim, /transformOrigin\s*=\s*upward\s*\?\s*'bottom right'\s*:\s*'top right'/,
    'transform-origin 未随展开方向翻转');
});

test('关闭动画复用同一 entry，方向一致（从下沿进入者退回下沿）', () => {
  const close = section('function closePostToolsMenu', 'function activatePostToolsMenu');
  assert.match(close, /animatePostToolsMenu\(entry,\s*false\)/,
    '关闭动画未复用 animatePostToolsMenu(entry,false)，方向可能不一致');
});
