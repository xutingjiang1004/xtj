'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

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
  assert.match(config, /xtj-native-tabbar/);
  assert.match(read('ios/XTJ/ContentView.swift'), /NativeTabBar/);
  assert.match(webView, /applicationNameForUserAgent = AppConfig\.userAgentSuffix/);
  assert.match(webView, /allowsInlineMediaPlayback = true/);
  assert.match(webView, /requestMediaCapturePermissionFor/);
  assert.match(plist, /NSMicrophoneUsageDescription/);
  assert.match(plist, /NSPhotoLibraryUsageDescription/);
  assert.ok(fs.existsSync(path.join(ROOT, 'ios/XTJ/Assets.xcassets/AppIcon.appiconset/AppIcon.png')));
});

test('website recognizes the native iOS app and keeps ios/ off the public static tree', () => {
  const index = read('index.html');
  const server = read('render-api/server.js');
  const serveStatic = read('scripts/serve-static.js');
  assert.match(index, /XTJiOSApp/);
  assert.match(index, /xtj-ios-app/);
  assert.match(server, /'\/ios\/'/);
  assert.match(serveStatic, /'ios'/);
});

test('native iOS shell keeps the AI composer above the Dock', () => {
  const css = read('css/ai-agent.css');
  assert.match(css, /html\.xtj-ios-app #panelAiChat\.ai-secondary-panel \.ai-chat-root/);
  assert.match(css, /--xtj-dock-reserve, 96px/);
});
