'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const fs = require('node:fs');
const path = require('node:path');
const { createAdminAuditTrail } = require('../render-api/admin-audit-trail');

const SERVER = fs.readFileSync(path.resolve(__dirname, '../render-api/server.js'), 'utf8');

function brokenDb() {
  // 审计写入（insert）永远失败
  return { from: () => new Proxy({}, { get(_, key) {
    if (key === 'then') return (ok, bad) => Promise.resolve().then(() => ok({ error: Error('offline'), data: null }));
    return () => brokenDb().from();
  } }) };
}

test('server 创建审计中间件时启用 readFailOpen', () => {
  assert.match(SERVER, /createAdminAuditTrail\(\{ supabase, marker: AUDIT_LOG_MARKER, readFailOpen: true \}\)/,
    '管理后台须为敏感只读查询启用审计降级放行');
});

test('审计写入失败时：敏感只读查询放行，写操作仍 503 fail-closed', async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.adminName = 'xxz'; next(); });
  app.use(createAdminAuditTrail({ supabase: brokenDb(), readFailOpen: true }).middleware);
  let readRan = false, writeRan = false;
  app.get('/admin/ai-agent/conversations', (_req, res) => { readRan = true; res.json({ ok: true, conversations: [] }); });
  app.post('/admin/comment/123', (_req, res) => { writeRan = true; res.json({ ok: true }); });

  const read = await request(app).get('/admin/ai-agent/conversations?user_name=alice');
  assert.equal(read.status, 200, '只读查询应降级放行');
  assert.equal(read.body.ok, true);
  assert.equal(readRan, true, '只读处理器应被执行');

  const write = await request(app).post('/admin/comment/123').send({ content: 'x' });
  assert.equal(write.status, 503, '写操作仍须 fail-closed');
  assert.equal(write.body.code, 'admin_audit_unavailable');
  assert.equal(writeRan, false, '未留痕的写操作不得执行');
});

test('未启用 readFailOpen 时：只读敏感查询仍 fail-closed（默认安全）', async () => {
  const app = express();
  app.use((req, _res, next) => { req.adminName = 'xxz'; next(); });
  app.use(createAdminAuditTrail({ supabase: brokenDb() }).middleware);
  let ran = false;
  app.get('/admin/ai-agent/conversation', (_req, res) => { ran = true; res.json({ ok: true }); });
  const r = await request(app).get('/admin/ai-agent/conversation?user_name=alice');
  assert.equal(r.status, 503, '默认应保持 fail-closed');
  assert.equal(ran, false);
});
