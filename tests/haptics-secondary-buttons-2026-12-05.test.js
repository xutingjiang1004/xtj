'use strict';
// 次要按钮震动补齐契约。
// Android：全局受控委托（GENERIC_TAP_SELECTOR）；iPhone：IOS_TAP_OVERLAY_SELECTOR 覆盖层。
// 取消类操作必须保持静默 —— 它们不是有效操作，震动会被误读为完成信号。
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');

const CORE_UTILS = fs.readFileSync(path.join(__dirname, '..', 'js', 'core-utils.js'), 'utf8');
const overlayBlock = CORE_UTILS.slice(
  CORE_UTILS.indexOf('var IOS_TAP_OVERLAY_SELECTOR'),
  CORE_UTILS.indexOf('var IOS_DOCK_TAB_SELECTOR')
);
const genericBlock = CORE_UTILS.slice(
  CORE_UTILS.indexOf('var GENERIC_TAP_SELECTOR'),
  CORE_UTILS.indexOf('var GENERIC_TAP_SILENT_SELECTOR')
);
const silentIdx = CORE_UTILS.indexOf('var GENERIC_TAP_SILENT_SELECTOR');
const silentBlock = CORE_UTILS.slice(
  silentIdx,
  CORE_UTILS.indexOf("if (typeof document.addEventListener === 'function') {", silentIdx)
);

const SECONDARY_BUTTONS = [
  '#loginSubmitBtn', '#registerSubmitBtn', '.af-link',
  '#dtBackBtn', '#dtNewChatBtn', '#dtDeleteChatBtn', '#dtFileBtn', '#aiSiteSearchBack', '.ai-new-content',
  '#pwUploadSheetClose', '#pwUploadProgressCancel', '#pwUploadResultClose', '#pwUploadResultRefreshBtn',
  '#profilePostsMoreBtn', '#profileViewsMoreBtn', '#profileLikesMoreBtn', '#profileCommentsMoreBtn',
  '#xtjAiMemoryBtn', '#profileSettingsRetry',
  '.profile-detail-switch-btn', '.profile-detail-logout-btn', '.profile-detail-deactivate-btn', '#upcMsgBtn',
  '#ivClose', '.stat-close-btn', '.post-stats-close', '.report-modal-close', '.photo-preview-close', '.pp-info-modal-close',
  '.announcement-tab', '.announcement-admin-btn', '.announcement-back-btn',
  '.report-type-tab', '.report-reason-btn', '#reportRecordsToggleBtn',
  '#groupChatInfoBtn', '#groupAnnounceBar', '#groupJumpLatest', '.grp-create-btn',
  '#dockChatRelationshipAction', '#chatMessageContextClose', '#dockChatOrigBtn', '#chatVoiceButton', '#chatVoiceCancel'
];
const MUST_STAY_SILENT = ['.post-delete-cancel', '.pp-confirm-cancel'];

test('every secondary button is wired into the Android generic tap fallback', () => {
  const missing = SECONDARY_BUTTONS.filter(sel => !genericBlock.includes("'" + sel + "'"));
  assert.deepEqual(missing, [], 'Android 端漏接的次要按钮: ' + missing.join(', '));
});

test('every secondary button is wired into the iPhone overlay selector', () => {
  const missing = SECONDARY_BUTTONS.filter(sel => !overlayBlock.includes("'" + sel + "'"));
  assert.deepEqual(missing, [], 'iPhone 端漏接的次要按钮: ' + missing.join(', '));
});

test('cancel actions are explicitly excluded from the generic tap fallback', () => {
  MUST_STAY_SILENT.forEach(sel => {
    assert.ok(silentBlock.includes(sel), sel + ' 必须显式排除，取消不是有效操作');
    assert.ok(!genericBlock.includes("'" + sel + "'"), sel + ' 不得进入震动白名单');
  });
});

test('generic tap fallback only reacts to real user taps and skips disabled hosts', () => {
  const start = CORE_UTILS.indexOf('var GENERIC_TAP_SELECTOR');
  const end = CORE_UTILS.indexOf('if (typeof window.matchMedia', start);
  const handler = CORE_UTILS.slice(start, end);
  assert.ok(/ev\.isTrusted/.test(handler), '必须校验 isTrusted，程序化点击不得震动');
  assert.ok(/host\.disabled/.test(handler), '必须跳过禁用态按钮');
  assert.ok(/aria-disabled/.test(handler), '必须跳过 aria-disabled 按钮');
  assert.ok(/data-xtj-haptic-own/.test(handler), '已有专属 play() 的元素不得重复震动');
  assert.ok(/play\('selection'\)/.test(handler), '兜底只给轻反馈 selection，不得误报完成');
  assert.ok(!/play\('success'\)/.test(handler), '兜底绝不能发 success 完成信号');
});

test('the shared confirm button id is corrected to the real DOM id', () => {
  assert.ok(overlayBlock.includes("'#ppConfirmOkBtn'"), '必须使用真实 id ppConfirmOkBtn');
  assert.ok(!overlayBlock.includes("'#ppConfirmOk'"), '旧的错误 id ppConfirmOk 必须已移除');
});

test('generic tap fallback is registered on document in capture phase', () => {
  const idx = CORE_UTILS.indexOf('var GENERIC_TAP_SELECTOR');
  const tail = CORE_UTILS.slice(idx, idx + 4000);
  assert.ok(/document\.addEventListener\('click'/.test(tail), '必须在 document 上注册 click 委托');
  assert.ok(/\}, true\);/.test(tail), '必须使用捕获阶段，避免被 stopPropagation 拦截');
});
