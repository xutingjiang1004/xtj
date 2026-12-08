'use strict';
// D-M3 回归：主输入框无 maxlength。
// 修复前：创建 aiChatMsgInput 的 textarea 时无 maxlength，只有发送时才有
//   50000 校验，超长粘贴先卡 UI、发送时才被拒。
// 修复后：输入框加 maxlength=50000，与发送时校验一致；粘贴超长时给一次
//   提示（按“从未满到满”的跨越判断，不静默截断无提示，也不在每次粘贴时重复刷屏）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'ai-agent.js'), 'utf8');
const inputIdx = src.indexOf("id: 'aiChatMsgInput'");
assert.ok(inputIdx >= 0, '应有 aiChatMsgInput 创建处');

test('D-M3: 主输入框有 maxlength=50000，与发送校验一致', () => {
  const creation = src.slice(inputIdx - 400, inputIdx + 400);
  assert.ok(creation.includes("maxlength: '50000'") || creation.includes('maxlength: "50000"'),
    'aiChatMsgInput 创建时应带 maxlength=50000');
  const checks = (src.match(/text\.length > 50000/g) || []).length;
  assert.equal(checks, 4, '发送时 50000 校验应仍为 4 处，实得 ' + checks + ' 处');
});

test('D-M3: 粘贴超长时给一次提示，不静默截断无提示', () => {
  // ★ 01 L9：旧的 paste-only 监听已换成 input 事件监听（粘贴同样触发 input，
  //   打字撞上限也提示）；新文案“消息已达 50000 字符上限，多余内容无法输入”。
  const lenIdx = src.indexOf("notify('消息已达 50000 字符上限");
  assert.ok(lenIdx >= 0, '主输入框应在撞到 50000 上限时提示一次');
  const handler = src.slice(lenIdx - 500, lenIdx + 200);
  assert.ok(handler.includes("input.addEventListener('input'"), '应为 input 事件监听（覆盖粘贴与打字）');
  assert.ok(handler.includes('_lenWarned'), '提示应只给一次（_lenWarned 守卫）');
  assert.ok(handler.includes('49500'), '删回 49500 以下后应恢复，下次再撞到再提示');
  assert.ok(!src.includes("input.addEventListener('paste'"), '旧的 paste-only 提示监听应已移除');
});
