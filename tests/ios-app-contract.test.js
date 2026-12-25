'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');

function startServer() {
  const port = 20000 + Math.floor(Math.random() * 1000);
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
      window.__xtjNativeApp = { platform: 'ios', version: '1.1', nativeTabBar: true };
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

test('native shell hides the web dock and reserves the custom tab bar height', { timeout: 60000 }, async () => {
  await withPage(true, async (page) => {
    await page.waitForFunction(() => document.documentElement.classList.contains('xtj-native-tabbar'));
    const state = await page.evaluate(() => {
      const root = document.documentElement;
      const panel = document.getElementById('panelPosts');
      return {
        app: root.classList.contains('xtj-ios-app'),
        dockDisplay: getComputedStyle(document.getElementById('dockBar')).display,
        reserve: getComputedStyle(root).getPropertyValue('--xtj-dock-reserve').trim(),
        panelPad: panel ? getComputedStyle(panel).paddingBottom : ''
      };
    });
    assert.equal(state.app, true);
    assert.equal(state.dockDisplay, 'none');
    assert.equal(state.reserve, '68px');
    const pad = Number.parseFloat(state.panelPad);
    assert.ok(pad >= 68 && pad < 130, 'native panel padding should clear the tab bar without a second blank band, got ' + state.panelPad);
  });
});

test('ordinary browser keeps the web dock and does not take the native tab-bar reserve', { timeout: 60000 }, async () => {
  await withPage(false, async (page) => {
    const state = await page.evaluate(() => {
      const root = document.documentElement;
      return {
        app: root.classList.contains('xtj-ios-app'),
        native: root.classList.contains('xtj-native-tabbar'),
        dockDisplay: getComputedStyle(document.getElementById('dockBar')).display,
        reserve: getComputedStyle(root).getPropertyValue('--xtj-dock-reserve').trim()
      };
    });
    assert.equal(state.app, false);
    assert.equal(state.native, false);
    assert.notEqual(state.dockDisplay, 'none');
    assert.notEqual(state.reserve, '68px');
  });
});

test('native shell bundles and injects the iOS bridge even when the live page has not shipped it', () => {
  const fs = require('node:fs');
  const project = fs.readFileSync(path.join(ROOT, 'ios/project.yml'), 'utf8');
  const config = fs.readFileSync(path.join(ROOT, 'ios/XTJ/AppConfig.swift'), 'utf8');
  const webView = fs.readFileSync(path.join(ROOT, 'ios/XTJ/SiteWebView.swift'), 'utf8');
  const bridge = fs.readFileSync(path.join(ROOT, 'js/ios-app.js'), 'utf8');
  assert.match(project, /js\/ios-app\.js/);
  assert.match(project, /css\/ios-app\.css/);
  assert.match(config, /nativeStyleInjectionScript/);
  assert.match(config, /nativeBridgeInjectionScript/);
  assert.match(config, /nativeTabSwitchScript/);
  assert.match(config, /switchDockTab/);
  assert.match(webView, /nativeStyleInjectionScript/);
  assert.match(webView, /nativeBridgeInjectionScript/);
  assert.match(webView, /nativeTabSwitchScript/);
  assert.match(bridge, /__xtjIosAppBooted/);
});

test('native tab bar slides the glass lens with spring offset animation', () => {
  const fs = require('node:fs');
  const tabBar = fs.readFileSync(path.join(ROOT, 'ios/XTJ/NativeTabBar.swift'), 'utf8');
  assert.match(tabBar, /glassEffect/);
  assert.match(tabBar, /UIGlassEffect/);
  assert.match(tabBar, /UIGlassEffect\(style: \.clear\)/);
  assert.match(tabBar, /usingSpringWithDamping: 0\.72/);
  assert.match(tabBar, /restX\(for: selected/);
  assert.match(tabBar, /DragGesture/);
  assert.match(tabBar, /withAnimation\(\.spring/);
  assert.match(tabBar, /LiquidGlassLens/);
  assert.match(tabBar, /pulseStretch/);
});
