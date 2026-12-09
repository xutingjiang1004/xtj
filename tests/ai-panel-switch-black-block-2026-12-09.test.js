/**
 * 合约测试（2026-12-09）：小猫AI「+」面板的 WebGL 液体玻璃开关在部分
 * iOS/WebGL2 设备上渲染成整块纯黑 canvas（约 103×96px，溢出盖住相邻两行）。
 *
 * 修复：面板内所有 .ai-dm-sw 开关加 data-glass-skip；liquid-glass-engine
 * 在挂载玻璃开关循环里显式跳过带该属性的元素，让它们回退到原生 CSS 开关
 * （动画完整、无黑块）。其它元素的毛玻璃特效不受影响。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const agentSrc = fs.readFileSync(path.join(root, 'js', 'ai-agent.js'), 'utf8');
const engineSrc = fs.readFileSync(path.join(root, 'js', 'liquid-glass-engine.js'), 'utf8');

test('1. all panel AI switches carry data-glass-skip', () => {
  // 面板里 5 个开关：学习模式 / 任务模式 / 联网搜索 / 自主回复 / 语音对话。
  const swLines = agentSrc.split('\n').filter(l => l.includes('class="ai-dm-sw'));
  assert.ok(swLines.length >= 5, 'expected >=5 panel switch definitions, got ' + swLines.length);
  for (const line of swLines) {
    assert.match(line, /data-glass-skip/, 'every panel .ai-dm-sw must carry data-glass-skip: ' + line.trim().slice(0, 120));
  }
});

test('2. glass engine skips switches marked data-glass-skip', () => {
  const marker = 'sw.hasAttribute(\'data-glass-skip\')';
  assert.ok(engineSrc.includes(marker), 'engine must check data-glass-skip before attachSwitch');
  // 该判断须位于面板开关的 attachSwitch 循环之前（return 早退）。
  const loopIdx = engineSrc.indexOf("querySelectorAll('#panelAiChat .ai-dm-sw')");
  const skipIdx = engineSrc.indexOf(marker);
  assert.ok(loopIdx > -1 && skipIdx > loopIdx, 'skip check must be inside the panel switch loop');
});

test('3. native CSS switch fallback still intact (no black block styling)', () => {
  const css = fs.readFileSync(path.join(root, 'css', 'ai-assistant-features.css'), 'utf8');
  assert.match(css, /#panelAiChat \.ai-dm-sw\s*\{[\s\S]*?border-radius:\s*99px/, 'native switch track must exist as fallback');
  assert.match(css, /#panelAiChat \.ai-dm-sw::after\s*\{[\s\S]*?background:\s*#ffffff/, 'native switch knob must exist as fallback');
});

// ★ 2026-12-09 补充：用户「我的」设置页同样发现黑块（隐私/通用 5 个开关）。
//   修复扩展为 attachSwitch 入口统一守卫 + 三类开关源头加 data-glass-skip。
const htmlSrc = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const groupsSrc = fs.readFileSync(path.join(root, 'js', 'chat-groups.js'), 'utf8');

test('4. attachSwitch has a central data-glass-skip guard (self or ancestor)', () => {
  const fnIdx = engineSrc.indexOf('function attachSwitch(trackEl, opts)');
  assert.ok(fnIdx > -1, 'attachSwitch must exist');
  const fnHead = engineSrc.slice(fnIdx, fnIdx + 700);
  assert.match(fnHead, /hasAttribute\('data-glass-skip'\)/, 'central guard checks the element itself');
  assert.match(fnHead, /closest\('\[data-glass-skip\]'\)/, 'central guard checks ancestors');
});

test('5. profile settings sliders carry data-glass-skip', () => {
  const sliders = htmlSrc.match(/<span class="profile-slider"[^>]*>/g) || [];
  assert.ok(sliders.length >= 4, 'expected >=4 profile sliders, got ' + sliders.length);
  for (const s of sliders) {
    assert.match(s, /data-glass-skip/, 'every profile slider must be skipped: ' + s);
  }
});

test('6. post filter panel and group switches carry data-glass-skip', () => {
  assert.match(htmlSrc, /id="postFilterPanel"[^>]*data-glass-skip/, 'post filter panel must be skipped');
  assert.match(groupsSrc, /class="grp-info-row is-switch" data-glass-skip/, 'group switch rows must be skipped');
});
