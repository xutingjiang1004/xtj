/**
 * 契约测试（2026-12-11）：粘贴分享链接 → 小猫AI用 v2ob 提取图片卡片。
 *  - 后端：v2ob-parser 只保留 https 直链、返回 images[]；路由仅登录可用 + 平台白名单。
 *  - 前端：只拦截「整条就是分享链接」的消息，且仅登录用户；卡片渲染有预览入口。
 * 不实际开浏览器/联网（解析模块已单独浏览器实测通过），这里做稳定的契约断言。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const agentSrc = fs.readFileSync(path.join(root, 'js', 'ai-agent.js'), 'utf8');
const serverSrc = fs.readFileSync(path.join(root, 'render-api', 'server.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(root, 'css', 'ai-agent.css'), 'utf8');
const { normalizeData } = require('../render-api/v2ob-parser');

test('1. normalizeData keeps only https image/video links and title', () => {
  const d = normalizeData({ title: '笔记标题', cover: 'https://x.com/c.jpg', url: 'javascript:alert(1)',
    images: ['https://x.com/1.jpg', 'http://insecure.com/2.jpg', 'bad', 'https://x.com/3.png'] });
  assert.equal(d.title, '笔记标题');
  assert.deepEqual(d.images, ['https://x.com/1.jpg', 'https://x.com/3.png']);
  assert.equal(d.url, null, 'non-http(s) video url must be dropped');
  assert.equal(normalizeData({}), null, 'empty data yields null');
});

test('2. backend route is login-only, rate-limited, platform allowlisted', () => {
  assert.match(serverSrc, /app\.post\('\/api\/agent\/media-parse', authenticateUser, rateLimit/);
  assert.match(serverSrc, /var allowed = \/\(\^\|\\\.\)\(/, 'platform allowlist regex must exist');
  assert.match(serverSrc, /douyin\\\.com/);
  assert.match(serverSrc, /暂不支持该平台的链接/);
});

test('3. frontend only intercepts a whole-message share link for logged-in users', () => {
  assert.match(agentSrc, /function extractShareLink\(text\)/);
  assert.match(agentSrc, /if \(!isContinuation && !fileList\.length && readUserName\(\)\)/);
  assert.match(agentSrc, /var shareLink = extractShareLink\(text\)/);
  assert.match(agentSrc, /handleShareLinkSend\(shareLink, input, messagesEl\)/);
});

test('4. image card renders thumbs with preview and source link', () => {
  assert.match(agentSrc, /class: 'ai-media-thumb'/);
  assert.match(agentSrc, /XTJPhotoPreview/);
  assert.match(agentSrc, /class: 'ai-media-src'/);
  assert.match(cssSrc, /#panelAiChat \.ai-media-grid/);
});

test('5. chromium provisioning is wired for Render build', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(pkg.dependencies && pkg.dependencies.playwright, 'playwright must be a runtime dependency for Render');
  const yaml = fs.readFileSync(path.join(root, 'render.yaml'), 'utf8');
  assert.match(yaml, /playwright\/cli\.js install chromium/, 'build must install chromium binary');
  const parser = fs.readFileSync(path.join(root, 'render-api', 'v2ob-parser.js'), 'utf8');
  assert.match(parser, /\/usr\/bin\/chromium/, 'parser must prefer a system chromium when present');
});
