'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');

function startServer() {
  const port = 19000 + Math.floor(Math.random() * 1000);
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

test('native shell bridge runs in the page, ordinary browsers stay on the web dock, and ios sources stay private', { timeout: 60000 }, async () => {
  const server = await startServer();
  const browser = await chromium.launch();
  try {
    const blocked = await fetch('http://127.0.0.1:' + server.port + '/ios/XTJ/NativeTabBar.swift');
    assert.equal(blocked.status, 403);

    const web = await browser.newPage({
      viewport: { width: 390, height: 844 },
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15'
    });
    await web.goto('http://127.0.0.1:' + server.port + '/', { waitUntil: 'domcontentloaded' });
    await web.waitForFunction(() => document.getElementById('dockBar'));
    const webState = await web.evaluate(() => ({
      app: document.documentElement.classList.contains('xtj-ios-app'),
      surface: document.documentElement.classList.contains('xtj-ios-surface'),
      nativeTab: document.documentElement.classList.contains('xtj-native-tabbar'),
      dockDisplay: getComputedStyle(document.getElementById('dockBar')).display,
      selectTab: typeof window.xtjNativeSelectTab
    }));
    assert.equal(webState.app, false);
    assert.equal(webState.surface, false);
    assert.equal(webState.nativeTab, false);
    assert.notEqual(webState.dockDisplay, 'none');
    assert.equal(webState.selectTab, 'undefined');

    const native = await browser.newPage({
      viewport: { width: 390, height: 844 },
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 XTJiOSApp/1.0'
    });
    await native.addInitScript(() => {
      window.__xtjNativeApp = { platform: 'ios', version: '1.1', nativeTabBar: true };
    });
    await native.goto('http://127.0.0.1:' + server.port + '/', { waitUntil: 'domcontentloaded' });
    await native.evaluate(() => {
      const root = document.documentElement;
      root.classList.add('xtj-ios-app', 'xtj-ios-native', 'xtj-ios-surface', 'xtj-native-tabbar');
    });
    await native.addStyleTag({ path: path.join(ROOT, 'css/ios-app.css') });
    await native.addScriptTag({ path: path.join(ROOT, 'js/ios-app.js') });
    await native.waitForFunction(() => typeof window.xtjNativeSelectTab === 'function');
    const nativeState = await native.evaluate(() => ({
      app: document.documentElement.classList.contains('xtj-ios-app'),
      surface: document.documentElement.classList.contains('xtj-ios-surface'),
      dockDisplay: getComputedStyle(document.getElementById('dockBar')).display,
      landed: window.xtjNativeSelectTab('chat')
    }));
    assert.equal(nativeState.app, true);
    assert.equal(nativeState.surface, true);
    assert.equal(nativeState.dockDisplay, 'none');
    assert.equal(nativeState.landed, 'chat');
  } finally {
    await browser.close();
    server.child.kill('SIGTERM');
  }
});
