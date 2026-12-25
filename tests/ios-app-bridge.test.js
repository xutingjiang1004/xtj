'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');

function startServer() {
  const port = 18000 + Math.floor(Math.random() * 1000);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/serve-static.js'], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let output = '';
    const timer = setTimeout(() => reject(new Error('static server did not start: ' + output)), 15000);
    const poll = setInterval(() => {
      fetch('http://127.0.0.1:' + port + '/').then((res) => {
        if (!res.ok) return;
        clearTimeout(timer);
        clearInterval(poll);
        resolve({ child, port });
      }).catch(() => {});
    }, 100);
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.on('exit', (code) => {
      clearTimeout(timer);
      clearInterval(poll);
      reject(new Error('static server exited ' + code + ' ' + output));
    });
  });
}

async function withPage(native, run) {
  const server = await startServer();
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    userAgent: native
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 XTJiOSApp/1.0'
      : 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15'
  });
  if (native) {
    await page.addInitScript(() => {
      window.__photoPosts = [];
      window.__chromePosts = [];
      window.__xtjNativeApp = { platform: 'ios', version: '1.1', nativeTabBar: true };
      window.webkit = {
        messageHandlers: {
          xtjPhotoPick: { postMessage(body) { window.__photoPosts.push(body); } },
          xtjNativeChrome: { postMessage(body) { window.__chromePosts.push(body); } },
          xtjHaptic: { postMessage() {} },
          xtjStatusBar: { postMessage() {} }
        }
      };
    });
  }
  try {
    await page.goto('http://127.0.0.1:' + server.port + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('dockBar'));
    if (native) {
      // Mirror the native shell: bundle scripts/styles are injected by WKWebView, not linked in index.html.
      await page.evaluate(() => {
        const root = document.documentElement;
        root.classList.add('xtj-ios-app', 'xtj-ios-native', 'xtj-ios-surface', 'xtj-native-tabbar');
      });
      await page.addStyleTag({ path: path.join(ROOT, 'css/ios-app.css') });
      await page.addScriptTag({ path: path.join(ROOT, 'js/ios-app.js') });
    }
    await run(page);
  } finally {
    await browser.close();
    server.child.kill('SIGTERM');
  }
}

test('ordinary mobile browser keeps the web dock and does not enter the native shell', { timeout: 60000 }, async () => {
  await withPage(false, async (page) => {
    const state = await page.evaluate(() => ({
      app: document.documentElement.classList.contains('xtj-ios-app'),
      native: document.documentElement.classList.contains('xtj-native-tabbar'),
      dockDisplay: getComputedStyle(document.getElementById('dockBar')).display,
      iosScripts: Array.from(document.scripts).filter((s) => s.src.includes('ios-app')).length,
      iosStyles: Array.from(document.querySelectorAll('link[href*="ios-app"]')).length,
      manifestLinks: document.querySelectorAll('link[rel="manifest"], link[rel="apple-touch-startup-image"]').length
    }));
    assert.equal(state.app, false);
    assert.equal(state.native, false);
    assert.notEqual(state.dockDisplay, 'none');
    assert.equal(state.iosScripts, 0);
    assert.equal(state.iosStyles, 0);
    assert.equal(state.manifestLinks, 0);
    const webLogin = await page.evaluate(() => {
      const modal = document.getElementById('loginModal');
      modal.classList.add('active');
      modal.style.display = 'flex';
      const card = document.querySelector('#loginModal .modal-box');
      return getComputedStyle(card).backgroundColor;
    });
    assert.equal(webLogin, 'rgb(251, 253, 252)');
  });
});

test('whitelisted file inputs post to native confirmationDialog and new inputs are not hijacked', { timeout: 60000 }, async () => {
  await withPage(true, async (page) => {
    await page.waitForFunction(() => typeof window.xtjNativeDeliverPhotos === 'function' && typeof window.switchDockTab === 'function');
    await page.evaluate(() => window.switchDockTab('ai-chat', true, { source: 'native-tab', animate: false }));
    await page.waitForFunction(() => document.getElementById('aiChatFileInp'), null, { timeout: 20000 });

    const ids = ['fileInp', 'photoFileInput', 'dockChatFileInp', 'aiChatFileInp', 'avatarUploadInput', 'profileImageUpload'];
    for (const id of ids) {
      const posted = await page.evaluate((inputId) => {
        const input = document.getElementById(inputId);
        input.disabled = false;
        window.__photoPosts = [];
        input.click();
        return window.__photoPosts.slice();
      }, id);
      assert.equal(posted.length, 1, id + ' should request native picker exactly once');
      assert.equal(posted[0].inputId, id);
      assert.equal(posted[0].source, undefined, 'no source means native confirmationDialog');
      assert.equal(typeof posted[0].accept, 'string');
    }

    const chatPosted = await page.evaluate(() => {
      window.__photoPosts = [];
      document.getElementById('dockChatFileInp').click();
      return window.__photoPosts[0];
    });
    assert.match(chatPosted.accept, /\.pdf/);
    assert.match(chatPosted.accept, /\.zip/);
    assert.equal(chatPosted.multiple, true);

    const noDomSheet = await page.evaluate(() => !document.getElementById('xtjIosSheet') && !document.getElementById('xtjIosSheetScrim'));
    assert.equal(noDomSheet, true);

    const gates = await page.evaluate(() => {
      const results = {};
      const future = document.createElement('input');
      future.type = 'file';
      future.id = 'futureUnregisteredInput';
      future.accept = 'image/*';
      document.body.appendChild(future);
      window.__photoPosts = [];
      future.click();
      results.unregisteredCount = window.__photoPosts.length;

      future.setAttribute('data-xtj-native-picker', 'on');
      future.click();
      results.optInCount = window.__photoPosts.length;

      const known = document.getElementById('fileInp');
      known.setAttribute('data-xtj-native-picker', 'off');
      window.__photoPosts = [];
      known.click();
      results.optOutCount = window.__photoPosts.length;
      known.removeAttribute('data-xtj-native-picker');

      window.XTJ_IOS_NATIVE_PICKER = false;
      known.click();
      results.globalOffCount = window.__photoPosts.length;
      window.XTJ_IOS_NATIVE_PICKER = true;

      future.removeAttribute('data-xtj-native-picker');
      const captureInput = document.createElement('input');
      captureInput.type = 'file';
      captureInput.id = 'cameraProbeInput';
      captureInput.setAttribute('data-xtj-native-picker', 'on');
      captureInput.setAttribute('capture', 'environment');
      document.body.appendChild(captureInput);
      window.__photoPosts = [];
      captureInput.click();
      results.captureSource = window.__photoPosts[0] && window.__photoPosts[0].source;
      future.remove();
      captureInput.remove();
      return results;
    });
    assert.equal(gates.unregisteredCount, 0);
    assert.equal(gates.optInCount, 1);
    assert.equal(gates.optOutCount, 0);
    assert.equal(gates.globalOffCount, 0);
    assert.equal(gates.captureSource, 'camera');
  });
});

test('native photo delivery preserves order, bytes and streams multi-part slices', { timeout: 60000 }, async () => {
  await withPage(true, async (page) => {
    await page.waitForFunction(() => typeof window.xtjNativeDeliverPhotos === 'function');
    const result = await page.evaluate(async () => {
      const input = document.getElementById('photoFileInput');
      const seen = [];
      input.addEventListener('change', () => {
        seen.push(Array.from(input.files).map((file) => ({ name: file.name, size: file.size, type: file.type })));
      });
      const encode = (str) => btoa(String.fromCharCode(...new TextEncoder().encode(str)));
      const text1 = 'alpha';
      const text2 = 'beta-payload';
      const full = text1 + text2;
      const b64 = encode(full);
      const firstCut = Math.floor(b64.length / 4) * 4;
      const ok1 = window.xtjNativeDeliverPhotos('photoFileInput', [
        { index: 0, part: 0, lastPart: false, name: 'first.txt', type: 'text/plain', data: b64.slice(0, firstCut) },
        { index: 1, part: 0, lastPart: true, name: 'second.txt', type: 'text/plain', data: encode('second-file') }
      ], false);
      const afterPartial = input.files.length;
      const ok2 = window.xtjNativeDeliverPhotos('photoFileInput', [
        { index: 0, part: 1, lastPart: true, name: 'first.txt', type: 'text/plain', data: b64.slice(firstCut) }
      ], true);
      const texts = [];
      for (const file of input.files) texts.push(await file.text());
      const missingRejected = window.xtjNativeDeliverPhotos('nonexistent-input-id', [
        { name: 'x.jpg', type: 'image/jpeg', data: encode('abc') }
      ], true);
      return { ok1, ok2, afterPartial, seen, names: Array.from(input.files).map((f) => f.name), texts, missingRejected };
    });
    assert.equal(result.ok1, true);
    assert.equal(result.ok2, true);
    assert.equal(result.afterPartial, 0);
    assert.deepEqual(result.seen.map((s) => s.length), [2]);
    assert.deepEqual(result.names, ['first.txt', 'second.txt']);
    assert.deepEqual(result.texts, ['alphabeta-payload', 'second-file']);
    assert.equal(result.missingRejected, false);
  });
});

test('native tab bridge rejects announcement tabs and reports modals without streaming churn', { timeout: 60000 }, async () => {
  await withPage(true, async (page) => {
    await page.waitForFunction(() => typeof window.xtjNativeSelectTab === 'function' && typeof window.switchDockTab === 'function');
    const rejected = await page.evaluate(() => {
      const before = document.querySelector('.dock-tab.active').getAttribute('data-tab');
      const returned = window.xtjNativeSelectTab('announcements');
      const after = document.querySelector('.dock-tab.active').getAttribute('data-tab');
      return { before, returned, after };
    });
    assert.equal(rejected.after, rejected.before);
    assert.notEqual(rejected.returned, 'announcements');

    const churnPosts = await page.evaluate(async () => {
      await new Promise((r) => setTimeout(r, 800));
      const host = document.createElement('div');
      host.className = 'streaming-test-area';
      const bubble = document.createElement('div');
      bubble.className = 'ai-bubble';
      host.appendChild(bubble);
      document.body.appendChild(host);
      window.__chromePosts = [];
      for (let i = 0; i < 40; i++) {
        bubble.className = 'ai-bubble tick-' + i;
        bubble.style.opacity = String(0.8 + (i % 2) * 0.1);
        host.appendChild(document.createElement('span'));
        await new Promise((r) => setTimeout(r, 10));
      }
      await new Promise((r) => setTimeout(r, 500));
      host.remove();
      return window.__chromePosts.length;
    });
    assert.equal(churnPosts, 0, 'streaming DOM churn outside modals must not trigger modal scans/reports');

    await page.evaluate(() => {
      window.__chromePosts = [];
      const modal = document.getElementById('loginModal');
      modal.classList.add('active');
      modal.classList.remove('hidden');
      modal.removeAttribute('inert');
      modal.setAttribute('aria-hidden', 'false');
      modal.style.display = 'flex';
    });
    await page.waitForFunction(() => window.__chromePosts.some((item) => item.modal === true));
    const chrome = await page.evaluate(() => {
      const card = document.querySelector('#loginModal .modal-box');
      const style = getComputedStyle(card);
      return {
        modal: window.__chromePosts.at(-1).modal,
        keyboard: Object.prototype.hasOwnProperty.call(window.__chromePosts.at(-1), 'keyboard'),
        background: style.backgroundColor,
        filter: style.backdropFilter || style.webkitBackdropFilter
      };
    });
    assert.equal(chrome.modal, true);
    assert.equal(chrome.keyboard, false);
    assert.notEqual(chrome.background, 'rgb(251, 253, 252)');
    assert.match(String(chrome.filter), /blur/);

    const closedWhileFading = await page.evaluate(() => {
      window.__chromePosts = [];
      window.closeModal('loginModal');
      const box = document.querySelector('#loginModal .modal-box');
      return {
        opacity: Number(getComputedStyle(box).opacity),
        active: document.getElementById('loginModal').classList.contains('active')
      };
    });
    assert.equal(closedWhileFading.active, false);
    assert.ok(closedWhileFading.opacity > 0);
    await page.waitForFunction(() => window.__chromePosts.some((item) => item.modal === false));

    await page.evaluate(() => {
      window.__chromePosts = [];
      const login = document.getElementById('loginModal');
      login.classList.remove('active');
      login.setAttribute('aria-hidden', 'true');
      login.setAttribute('inert', '');
      login.style.display = '';
      const overlay = document.getElementById('announcementModal');
      overlay.classList.add('active');
      overlay.style.display = 'flex';
    });
    await page.waitForFunction(() => window.__chromePosts.some((item) => item.modal === true));
    const announcement = await page.evaluate(() => {
      const card = document.querySelector('#announcementModal .announcement-modal');
      const style = getComputedStyle(card);
      return {
        modal: window.__chromePosts.at(-1).modal,
        background: style.backgroundColor,
        filter: style.backdropFilter || style.webkitBackdropFilter
      };
    });
    assert.equal(announcement.modal, true);
    assert.match(announcement.background, /rgba?\(/);
    assert.notEqual(announcement.background, 'rgb(251, 253, 252)');

    const genericRoleDialog = await page.evaluate(async () => {
      document.getElementById('announcementModal').classList.remove('active');
      document.getElementById('announcementModal').style.display = '';
      window.__chromePosts = [];
      const generic = document.createElement('div');
      generic.setAttribute('role', 'dialog');
      generic.style.cssText = 'position:fixed;top:100px;left:20px;width:200px;height:160px;z-index:99999;';
      generic.textContent = 'generic dialog';
      document.body.appendChild(generic);
      await new Promise((r) => setTimeout(r, 650));
      const reported = window.__chromePosts.some((item) => item.modal === true);
      generic.remove();
      await new Promise((r) => setTimeout(r, 650));
      const cleared = window.__chromePosts.at(-1) && window.__chromePosts.at(-1).modal === false;
      return { reported, cleared };
    });
    assert.deepEqual(genericRoleDialog, { reported: true, cleared: true });

    const sheets = await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'dark');
      const specs = [
        ['ai-study-sheet-panel', 'ai-study-sheet'],
        ['ai-artifact-modal-box', 'ai-artifact-modal'],
        ['ai-auto-box', 'ai-auto-modal'],
        ['ai-invite-modal-box', 'ai-invite-modal'],
        ['ai-rs-sheet', 'ai-rs-overlay is-open'],
        ['ai-compare-dialog', 'ai-compare-modal']
      ];
      return specs.map(([cardClass, shellClass]) => {
        const shell = document.createElement('div');
        shell.className = shellClass;
        shell.setAttribute('aria-modal', 'true');
        const card = document.createElement('div');
        card.className = cardClass;
        shell.appendChild(card);
        document.body.appendChild(shell);
        const style = getComputedStyle(card);
        return { cardClass, background: style.backgroundColor, filter: style.backdropFilter || style.webkitBackdropFilter };
      });
    });
    for (const sheet of sheets) {
      assert.notEqual(sheet.background, 'rgb(251, 253, 252)', sheet.cardClass);
      assert.notEqual(sheet.background, 'rgb(255, 255, 255)', sheet.cardClass);
      assert.match(String(sheet.filter), /blur/, sheet.cardClass);
    }
  });
});

test('native shell buttons and modals use mint brand colors, never Apple blue, even without extra !important', { timeout: 60000 }, async () => {
  await withPage(true, async (page) => {
    await page.waitForFunction(() => typeof window.xtjNativeSelectTab === 'function');
    const light = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.innerHTML = '<button id="loginSubmitBtn" class="btn-primary af-btn">登录</button><button class="btn-ghost af-link">注册</button><button class="compose-tool">照片视频</button>';
      document.body.appendChild(probe);
      const primary = probe.querySelector('#loginSubmitBtn');
      const ghost = probe.querySelector('.btn-ghost');
      const tool = probe.querySelector('.compose-tool');
      const primaryStyle = getComputedStyle(primary);
      const ghostStyle = getComputedStyle(ghost);
      const toolStyle = getComputedStyle(tool);
      const out = {
        primaryBgImage: primaryStyle.backgroundImage,
        primaryBgColor: primaryStyle.backgroundColor,
        primaryColor: primaryStyle.color,
        primaryRadius: primaryStyle.borderRadius,
        ghostColor: ghostStyle.color,
        toolColor: toolStyle.color
      };
      probe.remove();
      return out;
    });
    assert.equal(light.primaryColor, 'rgb(255, 255, 255)');
    assert.ok(light.primaryBgImage.includes('rgb(22, 160, 133)') || light.primaryBgColor === 'rgb(22, 160, 133)', JSON.stringify(light));
    assert.ok(!light.primaryBgImage.includes('10, 132, 255'));
    assert.equal(light.ghostColor, 'rgb(18, 138, 114)');
    assert.equal(light.toolColor, 'rgb(18, 138, 114)');
    assert.equal(light.primaryRadius, '12px');

    const dark = await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'dark');
      const ghost = document.createElement('button');
      ghost.className = 'btn-ghost';
      document.body.appendChild(ghost);
      const color = getComputedStyle(ghost).color;
      ghost.remove();
      return color;
    });
    assert.equal(dark, 'rgb(52, 211, 153)');
  });
});
