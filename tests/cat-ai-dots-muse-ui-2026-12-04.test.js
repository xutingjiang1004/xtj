'use strict';
/**
 * 2026-12-04 小猫 AI 界面改版（Dots + Muse 薄荷版）回归测试
 * 覆盖：
 * 1. Dots 极简顶栏（左上双横线抽屉按钮、居中薄荷小猫吉祥物 + 「小猫」标题、右上铅笔新对话按钮）
 * 2. 左侧滑出抽屉（搜索对话、+ 新对话、后台任务、学习模式、删除当前对话、分组历史与账号信息；点遮罩/Esc 关闭）
 * 3. 左灰右薄荷圆角气泡 + 纯净底色 + 底部柔和薄荷晕染（浅色/深色双主题）
 * 4. 底部纯净圆角输入条（无多余底部 5 图标 Tab 栏、空输入显示麦克风、有输入切换为薄荷上箭头发送按钮）
 * 5. 「+」上滑面板（抓手条、添加到对话、图片或文件 / 联网搜索 / 深入研究 / 任务模式 4 项核心功能（画布已移除）+ 紧凑双行 5 小时/本周额度条 + 下方模型/思考/学习/Pro）
 * 6. 手机端不遮挡全局底部 Dock、桌面端不破坏侧栏与阅读列宽
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { aiPolishFixture } = require('./helpers/ai-polish-fixture');

for (const theme of ['light', 'dark']) {
  test(`Dots + Muse Mint UI renders cleanly in ${theme} theme (mobile 390x844)`, { timeout: 45000 }, async () => {
    const f = await aiPolishFixture({
      theme,
      viewport: { width: 390, height: 844 },
      quota: {
        can_chat: true, can_search: true,
        window_5h_used: 18000, window_5h_limit: 100000, window_5h_percent: 18,
        window_week_used: 140000, window_week_limit: 1000000, window_week_percent: 14,
        search_used: 2, search_limit: 10, search_remaining: 8, is_pro: false
      }
    });
    const p = f.page;
    try {
      // 1. Clean Dots header: centered mascot + 「小猫」 visible on mobile, left drawer + right new-chat
      const hdr = await p.evaluate(() => {
        const h = document.querySelector('#aiChatRoot > .ai-chat-header');
        const titleB = h.querySelector('.ai-chat-header-title b');
        const mascot = h.querySelector('.ai-dm-mascot');
        const btns = [...h.querySelectorAll(':scope > button')].filter(b => getComputedStyle(b).display !== 'none');
        return {
          top: Math.round(h.getBoundingClientRect().top),
          titleText: titleB ? titleB.textContent : '',
          titleVisible: titleB ? getComputedStyle(titleB).display !== 'none' : false,
          hasMascot: !!mascot,
          visibleBtnCount: btns.length,
          borderBottom: getComputedStyle(h).borderBottomWidth
        };
      });
      assert.ok(Math.abs(hdr.top) <= 2, 'header stays pinned at top, got ' + hdr.top);
      assert.equal(hdr.titleText, '小猫');
      assert.equal(hdr.titleVisible, true, '小猫 label stays visible on 390px mobile');
      assert.equal(hdr.hasMascot, true);
      assert.equal(hdr.visibleBtnCount, 2, 'only left drawer and right new-chat buttons show in header');
      assert.equal(hdr.borderBottom, '0px');

      // 2. Clean welcome bubble + single pill composer (mic visible when empty, send appears on input)
      assert.ok(await p.locator('.ai-dm-welcome-bubble').isVisible());
      const emptyComposer = await p.evaluate(() => ({
        hasInput: document.querySelector('.ai-dm-composer-pill').classList.contains('has-input'),
        micPtr: getComputedStyle(document.getElementById('aiChatVoiceBtn')).pointerEvents,
        sendPtr: getComputedStyle(document.getElementById('aiChatSendBtn')).pointerEvents
      }));
      assert.equal(emptyComposer.hasInput, false);
      assert.equal(emptyComposer.micPtr, 'auto');
      assert.equal(emptyComposer.sendPtr, 'none');

      await p.locator('#aiChatMsgInput').fill('你好小猫');
      const filledComposer = await p.evaluate(() => ({
        hasInput: document.querySelector('.ai-dm-composer-pill').classList.contains('has-input'),
        sendPtr: getComputedStyle(document.getElementById('aiChatSendBtn')).pointerEvents
      }));
      assert.equal(filledComposer.hasInput, true);
      assert.equal(filledComposer.sendPtr, 'auto');

      // 3. Send message and verify header stays at y=0 and bubble colors match Dots + Muse Mint
      await p.locator('#aiChatSendBtn').click();
      await p.waitForFunction(() => aiPolish.streams.length === 1);
      await p.evaluate(() => {
        aiPolishEmit({ type: 'content', content: '收到，我来处理。' });
        aiPolishEmit({ type: 'done', content: '收到，我来处理。', complete: true, saved: true, conversation_id: 'POLISH01' });
        aiPolish.streams[0].controller.close();
      });
      await p.waitForFunction(() => !document.querySelector('.ai-msg.generating'));
      const chatVisuals = await p.evaluate(() => {
        const h = document.querySelector('#aiChatRoot > .ai-chat-header').getBoundingClientRect();
        const me = getComputedStyle(document.querySelector('.ai-msg.user .ai-msg-bubble'));
        const ai = getComputedStyle(document.querySelector('.ai-msg.assistant .ai-msg-bubble'));
        return { headerTop: Math.round(h.top), meBg: me.backgroundColor, aiBg: ai.backgroundColor };
      });
      assert.ok(Math.abs(chatVisuals.headerTop) <= 2, 'header must never scroll off screen after sending, got ' + chatVisuals.headerTop);
      assert.equal(chatVisuals.meBg, theme === 'light' ? 'rgb(211, 238, 223)' : 'rgb(31, 74, 57)');
      assert.equal(chatVisuals.aiBg, theme === 'light' ? 'rgb(241, 243, 242)' : 'rgb(27, 34, 32)');

      // 4. Open + Bottom Sheet: verify grab bar, title, 5 primary rows with visible subtitles, 2-row quota, above composer & Dock
      await p.locator('#aiPlusBtn').click();
      await p.waitForFunction(() => document.getElementById('aiPlusPanelShell').classList.contains('open'));
      const sheetInfo = await p.evaluate(() => {
        const sheet = document.getElementById('aiPlusPanelShell');
        const h = document.querySelector('#aiChatRoot > .ai-chat-header').getBoundingClientRect();
        const s = sheet.getBoundingClientRect();
        const bar = document.getElementById('aiChatInputBar').getBoundingClientRect();
        const subs = [...sheet.querySelectorAll('.ai-dm-group--primary .ai-panel-row-sub')].map(n => ({
          text: n.textContent,
          visible: getComputedStyle(n).display !== 'none'
        }));
        return {
          heading: sheet.querySelector('.ai-menu-heading span').textContent,
          topAboveHeader: s.top >= h.bottom - 1,
          bottomAboveBar: s.bottom <= bar.top + 1,
          primaryCount: sheet.querySelectorAll('.ai-dm-group--primary .ai-panel-row').length,
          subs,
          pct5h: document.getElementById('aiQuotaPercentText').textContent,
          pctWeek: document.getElementById('aiQuotaWeekPercentText').textContent
        };
      });
      assert.equal(sheetInfo.heading, '添加到对话');
      assert.equal(sheetInfo.topAboveHeader, true, 'sheet stays below header mascot/label');
      assert.equal(sheetInfo.bottomAboveBar, true, 'sheet stays above composer bar');
      assert.equal(sheetInfo.primaryCount, 4, '画布入口已按需求移除，主功能应为 4 项');
      assert.equal(sheetInfo.subs.length, 3);
      assert.ok(sheetInfo.subs.every(x => x.visible), 'primary row subtitles must be visible');
      assert.equal(sheetInfo.pct5h, '18%');
      assert.equal(sheetInfo.pctWeek, '14%');
      await p.locator('#aiPlusBtn').click();

      // 5. Open Left Slide-Out Drawer: verify search, quick actions, account footer above Dock, and Escape close
      await p.locator('.ai-chat-hist-btn').click();
      await p.waitForSelector('.ai-conv-page-shell.is-open');
      const drawerInfo = await p.evaluate(() => {
        const me = document.getElementById('aiDrawerMeRow').getBoundingClientRect();
        const dock = document.getElementById('dockBar').getBoundingClientRect();
        return {
          hasSearch: !!document.querySelector('.ai-dm-drawer-search-inp'),
          hasNew: !!document.querySelector('[data-drawer-action="new"]'),
          hasTasks: !!document.querySelector('[data-drawer-action="tasks"]'),
          hasStudy: !!document.querySelector('[data-drawer-action="study"]'),
          hasDelete: !!document.querySelector('[data-drawer-action="delete-current"]'),
          meAboveDock: me.bottom <= dock.top + 2
        };
      });
      assert.equal(drawerInfo.hasSearch, true);
      assert.equal(drawerInfo.hasNew, true);
      assert.equal(drawerInfo.hasTasks, true);
      assert.equal(drawerInfo.hasStudy, true);
      assert.equal(drawerInfo.hasDelete, true);
      assert.equal(drawerInfo.meAboveDock, true, 'drawer account footer must stay above mobile Dock');
      await p.keyboard.press('Escape');
      await p.waitForFunction(() => !document.querySelector('.ai-conv-page-shell.is-open'));
      assert.deepEqual(f.errors, []);
    } finally {
      await f.close();
    }
  });
}
