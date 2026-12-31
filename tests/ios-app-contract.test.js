'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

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

test('iOS app contract is registered in npm test', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.match(String(pkg.scripts.test || ''), /ios-app-contract/);
});

test('native iOS shell loads the live site and marks the WebView', () => {
  const config = read('ios/XTJ/AppConfig.swift');
  const webView = read('ios/XTJ/SiteWebView.swift');
  const plist = read('ios/XTJ/Info.plist');
  assert.match(config, /https:\/\/xtj\.onrender\.com/);
  assert.match(config, /XTJ_HOME_URL/);
  assert.match(config, /XTJiOSApp\/1\.0/);
  assert.match(config, /xtj-ios-app/);
  assert.match(webView, /applicationNameForUserAgent = AppConfig\.userAgentSuffix/);
  assert.match(webView, /allowsInlineMediaPlayback = true/);
  assert.match(webView, /requestMediaCapturePermissionFor/);
  assert.match(webView, /#if DEBUG/);
  assert.match(webView, /isInspectable = true/);
  assert.match(plist, /NSMicrophoneUsageDescription/);
  assert.match(plist, /NSPhotoLibraryUsageDescription/);
  assert.match(plist, /NSPhotoLibraryAddUsageDescription/);
  assert.match(plist, /NSCameraUsageDescription/);
  assert.ok(fs.existsSync(path.join(ROOT, 'ios/XTJ/Assets.xcassets/AppIcon.appiconset/AppIcon.png')));
  assert.ok(fs.existsSync(path.join(ROOT, 'ios/XTJ/Web/ios-app.js')));
  assert.ok(fs.existsSync(path.join(ROOT, 'ios/XTJ/Web/ios-app.css')));
  assert.ok(fs.existsSync(path.join(ROOT, 'ios/XTJ/Web/dock-overlay.html')));
  assert.ok(fs.existsSync(path.join(ROOT, 'ios/XTJ/Web/dock-overlay.css')));
  assert.ok(fs.existsSync(path.join(ROOT, 'ios/XTJ/Web/dock-overlay.js')));
  assert.match(read('ios/XTJ/Web/dock-overlay.html'), /data-tab="posts"/);
  assert.match(read('ios/XTJ/Web/dock-overlay.js'), /anim-post/);
  assert.match(read('ios/XTJ/Web/dock-overlay.js'), /placeSlots/);
  assert.match(read('ios/XTJ/NativeDockTabBar.swift'), /tabSlotFrames/);
  assert.match(read('ios/XTJ/NativeMediaActions.swift'), /showsMenuAsPrimaryAction/);
  assert.match(read('ios/XTJ/NativeMediaActions.swift'), /performPrimaryAction/);
  assert.match(read('ios/XTJ/Web/ios-app.css'), /#dockChatConversationMenu/);
  assert.match(read('ios/XTJ/Web/ios-app.js'), /dockChatConversationBtn[\s\S]*openingNativeMenu/);
  assert.match(read('ios/XTJ/Web/ios-app.js'), /xtj_ai_thinking_mode/);
  assert.match(read('ios/XTJ/Web/ios-app.js'), /kind === 'success' && milestone && thinkingModeOff\(\)/);
  assert.match(read('ios/XTJ/NativeHaptics.swift'), /milestone \? heavy : medium/);
  assert.match(read('ios/XTJ/DockIconOverlay.swift'), /DockIconOverlay/);
  assert.match(read('ios/XTJ/AppConfig.swift'), /dockOverlayHTML/);
  assert.match(read('ios/XTJ/Web/ios-app.css'), /chat-msg[\s\S]*-webkit-touch-callout:\s*none/);
  assert.match(read('ios/XTJ/Web/dock-overlay.css'), /#007aff/);
  assert.match(read('ios/XTJ/Web/dock-overlay.css'), /#dockBarLens/);
  assert.match(read('ios/XTJ/Web/dock-overlay.css'), /#dockLensClip/);
  assert.match(read('ios/XTJ/Web/dock-overlay.js'), /xtjDockOverlayLens/);
  assert.match(read('ios/XTJ/NativeDockTabBar.swift'), /LiquidLens/);
  assert.match(read('ios/XTJ/NativeDockTabBar.swift'), /xtjDockOverlayLens/);
  assert.match(read('ios/XTJ/NativeDockTabBar.swift'), /attachDockOverlay/);
  assert.match(read('ios/XTJ/NativeDockTabBar.swift'), /dockOverlayDragging/);
  assert.match(read('ios/XTJ/SiteWebView.swift'), /dockOverlayDragging/);
  assert.match(read('ios/XTJ/Web/dock-overlay.css'), /translate\(-50%, -50%\)/);
  assert.match(read('ios/XTJ/ContentView.swift'), /NativeComposerGlass\(model: model\)/);
  assert.match(read('ios/XTJ/Web/ios-app.css'), /dockChatImgBtn/);
  assert.match(read('ios/XTJ/Web/ios-app.css'), /#dockChatDetailView \.chat-input-area \*/);
  assert.match(read('ios/XTJ/Web/ios-app.css'), /xtj-composer-glass #panelChat[\s\S]*backdrop-filter:\s*none/);
  assert.match(read('ios/XTJ/Web/ios-app.js'), /panelChat[\s\S]*classList\.contains\('active'\)/);
  assert.match(read('ios/XTJ/Web/ios-app.js'), /xtjComposerGlass/);
  assert.match(read('ios/XTJ/Web/ios-app.js'), /dockChatDetailView/);
  assert.match(read('ios/XTJ/Web/ios-app.css'), /--xtj-ios-composer-reserve/);
  assert.match(read('ios/XTJ/Web/ios-app.js'), /xtjNativeComposerReserve/);
  assert.match(read('ios/XTJ/SiteWebView.swift'), /xtjNativeComposerReserve/);
  assert.doesNotMatch(read('ios/XTJ/SiteWebView.swift'), /keyboardVisible \|\| nativeModalVisible \|\| webHidesTabBar/);
  assert.match(read('ios/XTJ/Web/ios-app.js'), /bindChatLongPress/);
  assert.match(read('ios/XTJ/Web/ios-app.js'), /keepComposerFocus/);
  assert.match(read('ios/XTJ/Web/ios-app.js'), /xtjNativeSelectTab/);
  assert.match(read('ios/XTJ/Web/ios-app.js'), /bindNativeAppMenus/);
  assert.match(read('ios/XTJ/Web/ios-app.js'), /xtjNativeConfirm/);
  assert.match(read('ios/XTJ/SiteWebView.swift'), /xtjNativeConfirm/);
  assert.match(read('ios/XTJ/Web/ios-app.css'), /html\.xtj-ios-app #dockBar/);
  assert.match(read('ios/XTJ/NativeDockTabBar.swift'), /UITabBarController/);
  assert.match(read('ios/XTJ/NativeDockTabBar.swift'), /tabBarMinimizeBehavior/);
  assert.match(read('ios/XTJ/NativeDockTabBar.swift'), /UIPanGestureRecognizer/);
  assert.match(read('ios/XTJ/NativeDockTabBar.swift'), /tabBarMinimized == true else \{ return false \}/);
  assert.match(read('ios/XTJ/NativeDockTabBar.swift'), /0\.84/);
  assert.match(read('ios/XTJ/SiteWebView.swift'), /xtjTabScroll/);
  assert.match(read('ios/XTJ/Web/ios-app.js'), /bindTabScroll/);
  assert.match(read('ios/XTJ/Web/dock-overlay.js'), /shrunk/);
  assert.match(read('ios/XTJ/Web/dock-overlay.js'), /xtjDockOverlayPulse/);
  assert.match(read('ios/XTJ/SiteWebView.swift'), /xtjDockOverlayPulse/);
  assert.match(read('ios/XTJ/Web/dock-overlay.js'), /placeSlots/);
  assert.match(read('ios/XTJ/SiteWebView.swift'), /nativeStyleInjectionScript\(\)/);
  assert.match(read('ios/XTJ/SiteWebView.swift'), /xtjDockState/);
  assert.ok(fs.existsSync(path.join(ROOT, 'scripts/ios-app-mock-server.js')));
});

test('website recognizes the native iOS app and keeps ios/ off the public static tree', () => {
  const index = read('index.html');
  const server = read('render-api/server.js');
  const serveStatic = read('scripts/serve-static.js');
  assert.match(index, /XTJiOSApp/);
  assert.match(index, /xtj-ios-app/);
  assert.doesNotMatch(index, /ios-app\.js/);
  assert.doesNotMatch(index, /ios-app\.css/);
  assert.match(server, /'\/ios\/'/);
  assert.match(serveStatic, /'ios'/);
});

test('native iOS shell keeps the AI composer above the Dock', () => {
  const css = read('css/ai-agent.css');
  assert.match(css, /html\.xtj-ios-app #panelAiChat\.ai-secondary-panel \.ai-chat-root/);
  assert.match(css, /--xtj-dock-reserve, 96px/);
});

test('ordinary mobile browser keeps the current Dock and does not boot the App bridge', { timeout: 60000 }, async () => {
  const server = await startServer();
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15'
  });
  const requested = [];
  page.on('request', (req) => requested.push(req.url()));
  try {
    await page.goto('http://127.0.0.1:' + server.port + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#dockBar');
    const state = await page.evaluate(() => ({
      app: document.documentElement.classList.contains('xtj-ios-app'),
      dockDisplay: getComputedStyle(document.getElementById('dockBar')).display,
      tabs: Array.from(document.querySelectorAll('.dock-tab')).map((tab) => tab.getAttribute('data-tab')),
      injected: !!document.getElementById('xtj-native-injected-css'),
      booted: !!window.__xtjIosAppBooted
    }));
    assert.equal(state.app, false);
    assert.notEqual(state.dockDisplay, 'none');
    assert.deepEqual(state.tabs, ['posts', 'chat', 'ai-chat', 'ai', 'profile']);
    assert.equal(state.injected, false);
    assert.equal(state.booted, false);
    assert.equal(requested.some((url) => url.includes('ios-app.js') || url.includes('ios-app.css')), false);
    const iosDir = await fetch('http://127.0.0.1:' + server.port + '/ios/XTJ/AppConfig.swift');
    assert.equal(iosDir.status, 403);
  } finally {
    await browser.close();
    server.child.kill('SIGTERM');
  }
});

test('App user agent marks the document and hides the web Dock for the native tab bar', { timeout: 60000 }, async () => {
  const server = await startServer();
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 XTJiOSApp/1.0'
  });
  try {
    await page.goto('http://127.0.0.1:' + server.port + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#dockBar');
    await page.addStyleTag({ path: path.join(ROOT, 'ios/XTJ/Web/ios-app.css') });
    await page.addScriptTag({ path: path.join(ROOT, 'ios/XTJ/Web/ios-app.js') });
    const state = await page.evaluate(() => ({
      app: document.documentElement.classList.contains('xtj-ios-app'),
      dockDisplay: getComputedStyle(document.getElementById('dockBar')).display,
      tabs: document.querySelectorAll('.dock-tab').length
    }));
    assert.equal(state.app, true);
    assert.equal(state.dockDisplay, 'none');
    assert.equal(state.tabs, 5);
    await page.evaluate(() => window.xtjNativeSelectTab && window.xtjNativeSelectTab('chat', false));
    await page.waitForFunction(() => document.querySelector('.dock-tab.active') && document.querySelector('.dock-tab.active').getAttribute('data-tab') === 'chat');
    const active = await page.getAttribute('.dock-tab.active', 'data-tab');
    assert.equal(active, 'chat');
  } finally {
    await browser.close();
    server.child.kill('SIGTERM');
  }
});

function startMockServer() {
  const port = 19000 + Math.floor(Math.random() * 1000);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/ios-app-mock-server.js'], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let output = '';
    const timer = setTimeout(() => reject(new Error('mock server did not start: ' + output)), 15000);
    const poll = setInterval(() => {
      fetch('http://127.0.0.1:' + port + '/health').then((res) => {
        if (!res.ok) return;
        clearTimeout(timer);
        clearInterval(poll);
        resolve({ child, port });
      }).catch(() => {});
    }, 100);
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.on('exit', (code) => {
      clearTimeout(timer);
      clearInterval(poll);
      reject(new Error('mock server exited ' + code + ' ' + output));
    });
  });
}

test('injected App bridge opens a native post menu payload and keeps Dock', { timeout: 60000 }, async () => {
  const server = await startMockServer();
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 XTJiOSApp/1.0'
  });
  try {
    await page.addInitScript(() => {
      window.__xtjNativeMessages = [];
      window.webkit = {
        messageHandlers: {
          xtjNativeMenu: { postMessage(payload) { window.__xtjNativeMessages.push({ name: 'xtjNativeMenu', payload }); } },
          xtjHaptic: { postMessage() {} },
          xtjStatusBar: { postMessage() {} },
          xtjPhotoPick: { postMessage() {} },
          xtjSaveImage: { postMessage(payload) { window.__xtjNativeMessages.push({ name: 'xtjSaveImage', payload }); } },
          xtjShare: { postMessage(payload) { window.__xtjNativeMessages.push({ name: 'xtjShare', payload }); } },
          xtjDockState: { postMessage() {} }
        }
      };
    });
    await page.goto('http://127.0.0.1:' + server.port + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#dockBar');
    await page.evaluate(() => document.documentElement.classList.add('xtj-ios-app'));
    await page.addStyleTag({ path: path.join(ROOT, 'ios/XTJ/Web/ios-app.css') });
    await page.addScriptTag({ path: path.join(ROOT, 'ios/XTJ/Web/ios-app.js') });
    await page.waitForSelector('.post-tools-trigger', { timeout: 20000 });
    await page.click('.post-tools-trigger');
    await page.waitForFunction(() => (window.__xtjNativeMessages || []).some((item) => item.name === 'xtjNativeMenu'), null, { timeout: 5000 });
    const state = await page.evaluate(() => {
      const menu = document.querySelector('.post-tools-menu');
      return {
        dockTabs: document.querySelectorAll('.dock-tab').length,
        webMenuVisible: !!(menu && getComputedStyle(menu).display !== 'none' && getComputedStyle(menu).visibility !== 'hidden'),
        native: (window.__xtjNativeMessages || []).find((item) => item.name === 'xtjNativeMenu')
      };
    });
    assert.equal(state.dockTabs, 5);
    assert.equal(state.webMenuVisible, false);
    assert.ok(state.native.payload.items.some((item) => item.title.indexOf('分享') >= 0));
  } finally {
    await browser.close();
    server.child.kill('SIGTERM');
  }
});

test('injected App bridge shares the generated photo link instead of the home page', { timeout: 60000 }, async () => {
  const server = await startMockServer();
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 XTJiOSApp/1.0'
  });
  try {
    await page.addInitScript(() => {
      window.__xtjNativeMessages = [];
      window.webkit = {
        messageHandlers: {
          xtjNativeMenu: { postMessage() {} },
          xtjHaptic: { postMessage() {} },
          xtjStatusBar: { postMessage() {} },
          xtjPhotoPick: { postMessage() {} },
          xtjSaveImage: { postMessage() {} },
          xtjShare: { postMessage(payload) { window.__xtjNativeMessages.push({ name: 'xtjShare', payload }); } },
          xtjDockState: { postMessage() {} }
        }
      };
    });
    await page.goto('http://127.0.0.1:' + server.port + '/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      document.documentElement.classList.add('xtj-ios-app');
      navigator.clipboard.writeText = async function (text) { window.__copiedShare = text; };
      navigator.clipboard.write = async function (items) {
        const item = items && items[0];
        const blob = item && typeof item.getType === 'function' ? await item.getType('text/plain') : null;
        window.__copiedShare = blob && typeof blob.text === 'function' ? await blob.text() : '';
      };
    });
    await page.addStyleTag({ path: path.join(ROOT, 'ios/XTJ/Web/ios-app.css') });
    await page.addScriptTag({ path: path.join(ROOT, 'ios/XTJ/Web/ios-app.js') });
    await page.evaluate(() => {
      const button = document.createElement('button');
      button.className = 'pp-share-btn';
      button.id = 'xtjTestPhotoShare';
      button.textContent = 'share-photo';
      button.style.cssText = 'position:fixed;left:12px;top:120px;z-index:99999;';
      button.addEventListener('click', () => { window.__photoShareReached = true; });
      document.body.appendChild(button);
    });
    await page.click('#xtjTestPhotoShare');
    const afterClick = await page.evaluate(() => ({
      reached: window.__photoShareReached === true,
      shares: (window.__xtjNativeMessages || []).filter((item) => item.name === 'xtjShare')
    }));
    assert.equal(afterClick.reached, true);
    assert.equal(afterClick.shares.length, 0);
    await page.evaluate(async () => {
      const link = location.origin + '/share/photos/iosmockshare';
      if (typeof ClipboardItem === 'function') {
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([link], { type: 'text/plain' }) })]);
      } else {
        await navigator.clipboard.writeText(link);
      }
    });
    await page.waitForFunction(() => (window.__xtjNativeMessages || []).some((item) => item.name === 'xtjShare'), null, { timeout: 5000 });
    const shared = await page.evaluate(() => (window.__xtjNativeMessages || []).find((item) => item.name === 'xtjShare'));
    assert.ok(shared);
    assert.match(String(shared.payload.url || ''), /\/share\/photos\/iosmockshare$/);
    await page.evaluate(async () => {
      await navigator.share({ text: '聊天内容', title: 'xtj' });
    });
    const chatShare = await page.evaluate(() => (window.__xtjNativeMessages || []).filter((item) => item.name === 'xtjShare').pop());
    assert.equal(chatShare.payload.text, '聊天内容');
  } finally {
    await browser.close();
    server.child.kill('SIGTERM');
  }
});

test('injected App bridge saves blob downloads without fetching blob URLs', { timeout: 60000 }, async () => {
  const server = await startMockServer();
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 XTJiOSApp/1.0'
  });
  try {
    await page.addInitScript(() => {
      window.__xtjNativeMessages = [];
      window.webkit = {
        messageHandlers: {
          xtjNativeMenu: { postMessage() {} },
          xtjHaptic: { postMessage() {} },
          xtjStatusBar: { postMessage() {} },
          xtjPhotoPick: { postMessage() {} },
          xtjSaveImage: { postMessage(payload) { window.__xtjNativeMessages.push({ name: 'xtjSaveImage', payload }); } },
          xtjShare: { postMessage() {} },
          xtjDockState: { postMessage() {} }
        }
      };
    });
    await page.goto('http://127.0.0.1:' + server.port + '/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.documentElement.classList.add('xtj-ios-app'));
    await page.addStyleTag({ path: path.join(ROOT, 'ios/XTJ/Web/ios-app.css') });
    await page.addScriptTag({ path: path.join(ROOT, 'ios/XTJ/Web/ios-app.js') });
    await page.evaluate(async () => {
      const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
      const blob = new Blob([png], { type: 'image/png' });
      const href = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = href;
      link.download = 'photo_test.png';
      document.body.appendChild(link);
      link.click();
    });
    await page.waitForFunction(() => (window.__xtjNativeMessages || []).some((item) => item.name === 'xtjSaveImage' && item.payload && item.payload.data), null, { timeout: 5000 });
    const saved = await page.evaluate(() => (window.__xtjNativeMessages || []).find((item) => item.name === 'xtjSaveImage'));
    assert.ok(saved.payload.data.length > 20);
    assert.equal(saved.payload.type, 'image/png');
  } finally {
    await browser.close();
    server.child.kill('SIGTERM');
  }
});

test('injected App bridge forwards haptic playback to the native handler', { timeout: 60000 }, async () => {
  const server = await startMockServer();
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 XTJiOSApp/1.0'
  });
  try {
    await page.addInitScript(() => {
      window.__xtjNativeMessages = [];
      window.webkit = {
        messageHandlers: {
          xtjNativeMenu: { postMessage() {} },
          xtjHaptic: { postMessage(payload) { window.__xtjNativeMessages.push({ name: 'xtjHaptic', payload }); } },
          xtjStatusBar: { postMessage() {} },
          xtjPhotoPick: { postMessage() {} },
          xtjSaveImage: { postMessage() {} },
          xtjShare: { postMessage() {} },
          xtjDockState: { postMessage() {} }
        }
      };
    });
    await page.goto('http://127.0.0.1:' + server.port + '/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.documentElement.classList.add('xtj-ios-app'));
    await page.addStyleTag({ path: path.join(ROOT, 'ios/XTJ/Web/ios-app.css') });
    await page.addScriptTag({ path: path.join(ROOT, 'ios/XTJ/Web/ios-app.js') });
    await page.waitForFunction(() => window.XTJHaptics && window.XTJHaptics.__xtjNativeWrapped, null, { timeout: 10000 });
    await page.evaluate(() => window.XTJHaptics.play('impact', { milestone: true }));
    const haptic = await page.evaluate(() => (window.__xtjNativeMessages || []).find((item) => item.name === 'xtjHaptic'));
    assert.equal(haptic.payload.kind, 'impact');
    assert.equal(haptic.payload.milestone, true);
  } finally {
    await browser.close();
    server.child.kill('SIGTERM');
  }
});

test('injected App bridge shows the offline banner when the page goes offline', { timeout: 60000 }, async () => {
  const server = await startMockServer();
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 XTJiOSApp/1.0'
  });
  try {
    await page.addInitScript(() => {
      window.webkit = {
        messageHandlers: {
          xtjNativeMenu: { postMessage() {} },
          xtjHaptic: { postMessage() {} },
          xtjStatusBar: { postMessage() {} },
          xtjPhotoPick: { postMessage() {} },
          xtjSaveImage: { postMessage() {} },
          xtjShare: { postMessage() {} },
          xtjDockState: { postMessage() {} }
        }
      };
    });
    await page.goto('http://127.0.0.1:' + server.port + '/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.documentElement.classList.add('xtj-ios-app'));
    await page.addStyleTag({ path: path.join(ROOT, 'ios/XTJ/Web/ios-app.css') });
    await page.addScriptTag({ path: path.join(ROOT, 'ios/XTJ/Web/ios-app.js') });
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get() { return false; } });
      window.dispatchEvent(new Event('offline'));
    });
    const offline = await page.evaluate(() => {
      const banner = document.getElementById('xtjIosOffline');
      return {
        shown: document.documentElement.classList.contains('xtj-ios-offline'),
        text: banner ? banner.textContent : '',
        display: banner ? getComputedStyle(banner).display : ''
      };
    });
    assert.equal(offline.shown, true);
    assert.match(offline.text, /网络不可用/);
    assert.notEqual(offline.display, 'none');
  } finally {
    await browser.close();
    server.child.kill('SIGTERM');
  }
});

test('mock login refresh keeps the same user name after cookie restore', { timeout: 20000 }, async () => {
  const server = await startMockServer();
  try {
    const login = await fetch('http://127.0.0.1:' + server.port + '/api/user/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_name: 'Mockuser', password: 'x' })
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie') || '';
    assert.match(cookie, /xtj_ios_mock=1/);
    assert.match(cookie, /Max-Age=7776000/);
    const body = await login.json();
    assert.equal(body.user_name, 'Mockuser');
    const refresh = await fetch('http://127.0.0.1:' + server.port + '/api/user/refresh', {
      method: 'POST',
      headers: { cookie: 'xtj_ios_mock=1', 'Content-Type': 'application/json' },
      body: '{}'
    });
    const refreshed = await refresh.json();
    assert.equal(refreshed.user_name, 'Mockuser');
    const iosDir = await fetch('http://127.0.0.1:' + server.port + '/ios/XTJ/AppConfig.swift');
    assert.equal(iosDir.status, 403);
    const sent = await fetch('http://127.0.0.1:' + server.port + '/api/dm/send', {
      method: 'POST',
      headers: { cookie: 'xtj_ios_mock=1', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target_user: 'xxz',
        content: JSON.stringify({ type: 'dm', text: 'hello', read_at: null })
      })
    });
    assert.equal(sent.status, 200);
    const sentBody = await sent.json();
    assert.equal(sentBody.ok, true);
    assert.equal(sentBody.message.user_name, 'Mockuser');
    assert.equal(sentBody.message.media_url, 'xxz');
    const history = await fetch('http://127.0.0.1:' + server.port + '/api/dm/messages?target=xxz', {
      headers: { cookie: 'xtj_ios_mock=1' }
    });
    const historyBody = await history.json();
    assert.equal(historyBody.ok, true);
    assert.ok(historyBody.data.some((row) => row.id === sentBody.message.id));
    const listed = await fetch('http://127.0.0.1:' + server.port + '/api/dm/list', {
      headers: { cookie: 'xtj_ios_mock=1' }
    });
    const listedBody = await listed.json();
    assert.equal(listedBody.ok, true);
    assert.ok(listedBody.conversations.some((row) => row.peer_name === 'xxz'));
    const uploaded = await fetch('http://127.0.0.1:' + server.port + '/api/dm/upload?kind=image&mime_type=image/png', {
      method: 'POST',
      headers: { cookie: 'xtj_ios_mock=1', 'Content-Type': 'application/octet-stream' },
      body: Buffer.from('89504e470d0a1a0a', 'hex')
    });
    assert.equal(uploaded.status, 200);
    const uploadedBody = await uploaded.json();
    assert.equal(uploadedBody.ok, true);
    assert.ok(uploadedBody.storage_path);
    const mediaSend = await fetch('http://127.0.0.1:' + server.port + '/api/dm/send', {
      method: 'POST',
      headers: { cookie: 'xtj_ios_mock=1', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target_user: 'xxz',
        content: JSON.stringify({ type: 'dm', text: '', read_at: null }),
        storage_path: uploadedBody.storage_path,
        kind: 'image',
        mime_type: 'image/png'
      })
    });
    assert.equal(mediaSend.status, 200);
    const mediaSendBody = await mediaSend.json();
    assert.equal(mediaSendBody.ok, true);
    assert.match(String(mediaSendBody.message.content || ''), /\/api\/dm\/media\//);
    const mediaFile = await fetch('http://127.0.0.1:' + server.port + uploadedBody.public_url);
    assert.equal(mediaFile.status, 200);
    const photoShare = await fetch('http://127.0.0.1:' + server.port + '/api/photo/share', {
      method: 'POST',
      headers: { cookie: 'xtj_ios_mock=1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ photo_ids: ['11111111-1111-4111-8111-111111111111'] })
    });
    assert.equal(photoShare.status, 200);
    const photoShareBody = await photoShare.json();
    assert.equal(photoShareBody.ok, true);
    assert.equal(photoShareBody.share_path, '/share/photos/iosmockshare');
  } finally {
    server.child.kill('SIGTERM');
  }
});
