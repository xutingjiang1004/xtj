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

test('App user agent marks the document without hiding the current Dock', { timeout: 60000 }, async () => {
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
    assert.notEqual(state.dockDisplay, 'none');
    assert.equal(state.tabs, 5);
    await page.click('.dock-tab[data-tab="chat"]');
    const active = await page.getAttribute('.dock-tab.active', 'data-tab');
    assert.equal(active, 'chat');
  } finally {
    await browser.close();
    server.child.kill('SIGTERM');
  }
});
