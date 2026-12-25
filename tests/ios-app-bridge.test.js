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
      document.documentElement.classList.add('xtj-native-tabbar');
    });
  }
  try {
    await page.goto('http://127.0.0.1:' + server.port + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('dockBar'));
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
      dockDisplay: getComputedStyle(document.getElementById('dockBar')).display
    }));
    assert.equal(state.app, false);
    assert.equal(state.native, false);
    assert.notEqual(state.dockDisplay, 'none');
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

test('native bridge routes each file input and keeps delivered files in order', { timeout: 60000 }, async () => {
  await withPage(true, async (page) => {
    await page.waitForFunction(() => typeof window.xtjNativeDeliverPhotos === 'function');
    await page.evaluate(() => window.switchDockTab && window.switchDockTab('ai-chat', true, { source: 'native-tab', animate: false }));
    await page.waitForFunction(() => document.getElementById('aiChatFileInp'), null, { timeout: 20000 });
    const ids = ['fileInp', 'photoFileInput', 'dockChatFileInp', 'aiChatFileInp', 'avatarUploadInput', 'profileImageUpload'];
    for (const id of ids) {
      await page.evaluate((inputId) => {
        window.__photoPosts = [];
        document.getElementById(inputId).click();
      }, id);
      await page.waitForSelector('#xtjIosSheet.is-open');
      const sheet = await page.evaluate(() => {
        const node = document.getElementById('xtjIosSheet');
        const rect = node.getBoundingClientRect();
        return {
          labels: Array.from(node.querySelectorAll('button')).map((button) => button.textContent),
          height: rect.height,
          bottom: window.innerHeight - rect.bottom,
          posted: window.__photoPosts.length
        };
      });
      assert.equal(sheet.posted, 0, id);
      assert.ok(sheet.labels.includes('照片图库'), id);
      assert.ok(sheet.labels.includes('取消'), id);
      assert.ok(sheet.height < 360, id);
      assert.ok(sheet.bottom < 80, id);
      await page.evaluate(() => {
        const library = Array.from(document.querySelectorAll('#xtjIosSheet button')).find((button) => button.textContent === '照片图库');
        library.click();
      });
      await page.waitForFunction(() => window.__photoPosts.length === 1);
      const posted = await page.evaluate(() => window.__photoPosts.at(-1));
      assert.equal(posted && posted.inputId, id, id);
      assert.equal(posted && posted.source, 'library', id);
      await page.waitForFunction(() => !document.getElementById('xtjIosSheet'));
    }
    const chat = await page.evaluate(() => {
      window.__photoPosts = [];
      document.getElementById('dockChatFileInp').click();
      return Array.from(document.querySelectorAll('#xtjIosSheet button')).map((button) => button.textContent);
    });
    assert.ok(chat.includes('选取文件'));
    await page.evaluate(() => {
      const files = Array.from(document.querySelectorAll('#xtjIosSheet button')).find((button) => button.textContent === '选取文件');
      files.click();
    });
    await page.waitForFunction(() => window.__photoPosts.length === 1);
    const chatPost = await page.evaluate(() => window.__photoPosts.at(-1));
    assert.match(chatPost.accept, /\.pdf/);
    assert.match(chatPost.accept, /\.zip/);
    assert.equal(chatPost.multiple, true);
    assert.equal(chatPost.source, 'files');

    const delivered = await page.evaluate(() => {
      const input = document.getElementById('photoFileInput');
      const seen = [];
      input.addEventListener('change', () => {
        seen.push(Array.from(input.files).map((file) => file.name));
      });
      const chunk = (name) => [{ name, type: 'image/jpeg', data: btoa('abc') }];
      window.xtjNativeDeliverPhotos('photoFileInput', chunk('first.jpg'), false);
      window.xtjNativeDeliverPhotos('photoFileInput', chunk('second.jpg'), true);
      return seen;
    });
    assert.deepEqual(delivered, [['first.jpg', 'second.jpg']]);
  });
});

test('native tab bridge rejects announcement tabs and reports an open modal', { timeout: 60000 }, async () => {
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
        return {
          cardClass,
          background: style.backgroundColor,
          filter: style.backdropFilter || style.webkitBackdropFilter
        };
      });
    });
    await page.waitForFunction(() => window.__chromePosts.some((item) => item.modal === true));
    for (const sheet of sheets) {
      assert.notEqual(sheet.background, 'rgb(251, 253, 252)', sheet.cardClass);
      assert.notEqual(sheet.background, 'rgb(255, 255, 255)', sheet.cardClass);
      assert.match(String(sheet.filter), /blur/, sheet.cardClass);
    }
  });
});
