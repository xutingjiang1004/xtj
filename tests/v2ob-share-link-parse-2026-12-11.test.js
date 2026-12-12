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

test('3. frontend intercepts share links (incl. share口令 with title/suffix) for logged-in users', () => {
  assert.match(agentSrc, /function extractShareLink\(text\)/);
  assert.match(agentSrc, /if \(!isContinuation && !fileList\.length && readUserName\(\)\)/);
  assert.match(agentSrc, /var shareLink = extractShareLink\(text\)/);
  assert.match(agentSrc, /handleShareLinkSend\(shareLink, input, messagesEl\)/);
  // ★ 2026-12-12：小红书分享口令「标题 + 链接 + 跳转【小红书】…」须能从全文提取链接，
  //   不再要求整条消息就是纯链接。源与 min 都要支持。
  assert.match(agentSrc, /raw\.match\(\/https\?:\\\/\\\/\[\^\\s\\u4e00-\\u9fa5/, 'source must extract URL from full text');
  const agentMin = fs.readFileSync(path.join(root, 'js', 'ai-agent.min.js'), 'utf8');
  assert.match(agentMin, /\.match\(\/https\?:\\\/\\\/\[\^\\s\\u4e00-\\u9fa5/, 'min must mirror share口令 extraction');
});

test('6. media-parse timeout allows Render cold start; 查看数据 hidden without is-row-toggle', () => {
  assert.match(agentSrc, /\/media-parse'.*timeoutMs: 150000/, 'frontend must wait long enough for cold-start chromium inflate');
  const agentMin = fs.readFileSync(path.join(root, 'js', 'ai-agent.min.js'), 'utf8');
  assert.match(agentMin, /timeoutMs:15e4/, 'min must mirror 150s timeout');
  assert.match(cssSrc, /\.ai-tool-data-details\.is-silent > summary \{ display: none !important; \}/,
    '查看数据 must hide even when details has no is-row-toggle');
  const cssMin = fs.readFileSync(path.join(root, 'css', 'ai-agent.min.css'), 'utf8');
  // build 会合并相邻同声明选择器，顺序可能是「独立, is-row-toggle」或相反，两者都接受。
  assert.ok(/\.ai-tool-data-details\.is-silent>summary/.test(cssMin),
    'min css must mirror standalone is-silent hide rule');
});

test('4. image card renders thumbs with preview and source link', () => {
  assert.match(agentSrc, /class: 'ai-media-thumb'/);
  assert.match(agentSrc, /XTJPhotoPreview/);
  assert.match(agentSrc, /class: 'ai-media-src'/);
  assert.match(cssSrc, /#panelAiChat \.ai-media-grid/);
});

test('5. serverless chromium ships via npm lock (no runtime download)', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  assert.ok(pkg.dependencies && pkg.dependencies.playwright, 'playwright must be a runtime dependency for Render');
  assert.ok(pkg.dependencies && pkg.dependencies['@sparticuz/chromium'], '@sparticuz/chromium must be a runtime dep');
  assert.ok(lock.packages && lock.packages['node_modules/@sparticuz/chromium'], 'lock must contain bundled chromium so npm ci installs it');
  const parser = fs.readFileSync(path.join(root, 'render-api', 'v2ob-parser.js'), 'utf8');
  assert.match(parser, /@sparticuz\/chromium/, 'parser must use the bundled chromium');
});
