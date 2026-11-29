'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const server = fs.readFileSync(path.resolve(__dirname, '../render-api/server.js'), 'utf8');

test('securityRateLimit 支持 opts.failOpen：限流服务不可用时放行已鉴权管理接口', () => {
  const start = server.indexOf('function securityRateLimit(windowMs, maxRequests');
  const end = server.indexOf('\n// =====', start);
  const block = server.slice(start, end > 0 ? end : start + 1600);
  assert.match(block, /function securityRateLimit\(windowMs, maxRequests, opts\)/, '须支持第三个 opts 参数');
  assert.match(block, /var failOpen = !!\ \(opts && opts\.failOpen\)|var failOpen = !!\(opts && opts\.failOpen\)/, '须解析 failOpen');
  assert.match(block, /if \(result\.unavailable\) \{[\s\S]{0,400}?if \(failOpen\) \{[\s\S]*?return next\(\);/, 'unavailable 且 failOpen 时必须放行');
  assert.match(block, /return res\.status\(503\)\.json\(\{ error: '安全限流服务暂不可用/, '非 failOpen 仍保持 fail-closed 503');
});

test('所有 /admin/ai-agent/* 接口均启用 failOpen，避免管理后台因限流 DB 抖动整体不可用', () => {
  const lines = server.split('\n').filter(l => /app\.(get|post)\('\/admin\/ai-agent\/[^']+', verifyToken, securityRateLimit\(/.test(l));
  assert.ok(lines.length >= 15, '应覆盖至少 15 个 AI 管理接口，实际 ' + lines.length);
  for (const line of lines) {
    assert.match(line, /securityRateLimit\([^)]*failOpen: true[^)]*\)/, '接口未启用 failOpen: ' + line.trim().slice(0, 120));
  }
});

test('口令类登录接口保持 fail-closed，绝不启用 failOpen', () => {
  for (const route of ["/app.post('/admin/login'", "/app.post('/api/user/login'"]) {
    const line = server.split('\n').find(l => l.includes(route.replace(/^\/app\./, 'app.')) || l.includes(route.slice(1)));
    assert.ok(line, '未找到登录接口 ' + route);
    assert.doesNotMatch(line, /failOpen/, '登录接口不得 fail-open: ' + line.trim().slice(0, 120));
  }
});
