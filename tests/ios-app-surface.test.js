'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('iOS surface assets stay scoped away from the desktop website', () => {
  const index = read('index.html');
  const css = read('css/ios-app.css');
  const js = read('js/ios-app.js');
  assert.match(index, /xtj-ios-surface/);
  assert.match(index, /manifest\.json/);
  assert.match(index, /css\/ios-app\.min\.css/);
  assert.match(index, /js\/ios-app\.min\.js/);
  assert.doesNotMatch(css, /dock-indicator|dock-liquid|xtj-lg-lens|xtj-ios-lens-press/);
  assert.match(css, /#dockBar \* \{\s*-webkit-tap-highlight-color: revert;/);
  assert.doesNotMatch(css, /#dockBar[^{]*\{[^}]*transform/);
  assert.match(css, /button:not\(\.dock-tab\):active/);
  assert.doesNotMatch(js, /dockBar|dockIndicator|lens-press|xtj-keyboard-open/);
  assert.match(js, /xtj-ios-surface/);
  assert.match(js, /重新生成/);
  assert.match(js, /照片图库/);
  const pkg = JSON.parse(read('package.json'));
  assert.match(String(pkg.scripts.test || ''), /ios-app-surface/);
});

test('native shell can play haptics and follow the page theme', () => {
  const webView = read('ios/XTJ/SiteWebView.swift');
  const utils = read('js/core-utils.js');
  assert.match(webView, /name: "xtjHaptic"/);
  assert.match(webView, /UIImpactFeedbackGenerator/);
  assert.match(utils, /messageHandlers\.xtjHaptic/);
  assert.match(utils, /supportsNativeHaptic/);
});

test('Cat AI milestone haptics still distinguish thinking and reply', () => {
  const ai = read('js/ai-agent.js');
  assert.match(ai, /function triggerThinkingStartHaptic/);
  assert.match(ai, /function triggerReplyStartHaptic/);
  assert.match(ai, /playTurnHaptic\('success', true, \{ milestone: true \}\)/);
});
