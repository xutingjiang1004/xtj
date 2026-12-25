'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('iOS adaptation stays on the native shell and leaves every web surface unchanged', () => {
  const index = read('index.html');
  const css = read('css/ios-app.css');
  const js = read('js/ios-app.js');
  assert.match(index, /xtj-ios-surface/);
  assert.match(index, /xtj-ios-native/);
  assert.match(index, /只有原生 iOS 壳做 App 适配/);
  assert.match(index, /if \(xtjRoot\.classList\.contains\('xtj-ios-app'\)\) \{\s*xtjRoot\.classList\.add\('xtj-ios-native'\);\s*xtjRoot\.classList\.add\('xtj-ios-surface'\);/);
  assert.doesNotMatch(index, /xtjStandalone \|\| xtjIos/);
  assert.match(index, /manifest\.json/);
  assert.match(index, /css\/ios-app\.min\.css/);
  assert.match(index, /js\/ios-app\.min\.js/);
  assert.match(css, /html\.xtj-native-tabbar #dockBar/);
  assert.match(css, /html\.xtj-native-tabbar #dockBar[\s\S]*display:\s*none/);
  assert.doesNotMatch(css, /#007aff/);
  assert.doesNotMatch(css, /html\.xtj-ios-surface #dockBar/);
  assert.doesNotMatch(css, /html:not\(\.xtj-ios-native\) #dockBar/);
  assert.match(css, /button:not\(\.dock-tab\)/);
  assert.match(js, /xtjNativeSelectTab/);
  assert.match(js, /xtjNativeDeliverPhotos/);
  assert.match(read('ios/XTJ/NativeTabBar.swift'), /glassEffect/);
  assert.match(read('ios/XTJ/NativePhotoPicker.swift'), /PHPickerViewController/);
  assert.match(read('ios/XTJ/AppConfig.swift'), /xtj-native-tabbar/);
  assert.match(read('css/ui-shell.css'), /html #dockBar \{[\s\S]*background: transparent !important/);
  assert.match(js, /xtj-ios-app/);
  assert.match(js, /if \(!root\.classList\.contains\('xtj-ios-app'\)\) return;/);
  assert.match(js, /重新生成/);
  assert.match(js, /照片图库/);
  assert.doesNotMatch(js, /xtjIosPostsMore/);
  assert.doesNotMatch(js, /releaseNativeDockRail/);
  assert.match(read('js/core-parts/05-feed-stats.js'), /if \(window\.xtjInstallSelectionRail\) window\.xtjInstallSelectionRail/);
  assert.doesNotMatch(read('js/core-parts/05-feed-stats.js'), /xtj-ios-native[\s\S]*xtjInstallSelectionRail/);
  assert.doesNotMatch(js, /xtjIosTapDebug/);
  const pkg = JSON.parse(read('package.json'));
  assert.match(String(pkg.scripts.test || ''), /ios-app-surface/);
});

test('native shell can play haptics and follow the page theme', () => {
  const webView = read('ios/XTJ/SiteWebView.swift');
  const utils = read('js/core-utils.js');
  const config = read('ios/XTJ/AppConfig.swift');
  assert.match(webView, /name: "xtjHaptic"/);
  assert.match(webView, /UIImpactFeedbackGenerator/);
  assert.match(utils, /messageHandlers\.xtjHaptic/);
  assert.match(utils, /supportsNativeHaptic/);
  assert.match(config, /xtj-ios-native/);
});

test('Cat AI milestone haptics still distinguish thinking and reply', () => {
  const ai = read('js/ai-agent.js');
  assert.match(ai, /function triggerThinkingStartHaptic/);
  assert.match(ai, /function triggerReplyStartHaptic/);
  assert.match(ai, /playTurnHaptic\('success', true, \{ milestone: true \}\)/);
});
