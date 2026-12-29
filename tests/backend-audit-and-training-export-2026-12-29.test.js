'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Readable } = require('node:stream');
const express = require('express');
const request = require('supertest');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const serverSrc = fs.readFileSync(path.join(root, 'render-api', 'server.js'), 'utf8');
const adminSrc = fs.readFileSync(path.join(root, 'js', 'admin', 'admin.js'), 'utf8');
const aiTrainingExport = require('../render-api/ai-training-export');
const { createAdminAuditTrail, operationPath } = require('../render-api/admin-audit-trail');

function sliceBetween(src, startMarker, endMarker) {
  const start = src.indexOf(startMarker);
  assert.ok(start >= 0, 'Missing start marker: ' + startMarker);
  const end = src.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, 'Missing end marker: ' + endMarker);
  return src.slice(start, end);
}

function fluent(resolve, state = {}) {
  return new Proxy({}, {
    get(_target, prop) {
      if (prop === 'then') {
        return (onOk, onErr) => Promise.resolve().then(() => resolve(state)).then(onOk, onErr);
      }
      return (...args) => {
        if (prop === 'select') { state.select = args[0]; state.selectOptions = args[1]; }
        else if (prop === 'eq') { (state.eq ||= {})[args[0]] = args[1]; }
        else if (prop === 'gte') { (state.gte ||= {})[args[0]] = args[1]; }
        else if (prop === 'or') { state.or = args[0]; }
        else if (prop === 'not') { (state.not ||= []).push(args); }
        else if (prop === 'limit') { state.limit = args[0]; }
        else if (prop === 'order') { (state.orders ||= []).push(args); }
        else if (prop === 'range') { state.range = args; }
        else if (prop === 'insert') { state.op = 'insert'; state.payload = args[0]; }
        else if (prop === 'update') { state.op = 'update'; state.payload = args[0]; }
        else if (prop === 'in') { (state.in ||= {})[args[0]] = args[1]; }
        return fluent(resolve, state);
      };
    }
  });
}

// ── 1. ai-training-export.js ───────────────────────────────────────────────

test('ai-training-export builds multi-turn JSONL, splits legacy pairs, strips file blocks, unwraps legacy reply JSON, and skips image/system/interrupted turns', () => {
  const rows = [
    // Normal multi-turn conversation (conv-A1)
    {
      id: '1', user_name: 'alice', actor_key: 'ai_msg_conv_CONV-A1_user_alice_100',
      content: '【用户上传文件: notes.txt】秘密内容【文件结束】\n你好，请问今天适合吃什么？',
      media_url: JSON.stringify({ role: 'user', convId: 'CONV-A1', seq: 1 }),
      created_at: '2026-12-20T01:00:00.000Z'
    },
    {
      id: '2', user_name: 'alice', actor_key: 'ai_msg_conv_CONV-A1_agent_alice_101',
      content: JSON.stringify({ reply: '可以试试清淡的面条或热汤饭！', reasoning: 'internal thought' }),
      media_url: JSON.stringify({ role: 'assistant', convId: 'CONV-A1', seq: 2 }),
      created_at: '2026-12-20T01:00:01.000Z'
    },
    // Image turn in the same conversation — user + paired assistant must both be skipped
    {
      id: '3', user_name: 'alice', actor_key: 'ai_msg_conv_CONV-A1_user_alice_102',
      content: '帮我看看这张图',
      media_url: JSON.stringify({ role: 'user', convId: 'CONV-A1', seq: 3, vision_urls: ['data:image/png;base64,AAA'] }),
      created_at: '2026-12-20T01:01:00.000Z'
    },
    {
      id: '4', user_name: 'alice', actor_key: 'ai_msg_conv_CONV-A1_agent_alice_103',
      content: '图里是一只橘猫',
      media_url: JSON.stringify({ role: 'assistant', convId: 'CONV-A1', seq: 4 }),
      created_at: '2026-12-20T01:01:01.000Z'
    },
    // Markdown image in user turn — skip turn
    {
      id: '5', user_name: 'alice', actor_key: 'ai_msg_conv_CONV-A1_user_alice_104',
      content: '看 ![pic](https://example.com/a.png)',
      media_url: JSON.stringify({ role: 'user', convId: 'CONV-A1', seq: 5 }),
      created_at: '2026-12-20T01:02:00.000Z'
    },
    {
      id: '6', user_name: 'alice', actor_key: 'ai_msg_conv_CONV-A1_agent_alice_105',
      content: '好可爱的图',
      media_url: JSON.stringify({ role: 'assistant', convId: 'CONV-A1', seq: 6 }),
      created_at: '2026-12-20T01:02:01.000Z'
    },
    // Second valid pure-text turn in CONV-A1
    {
      id: '7', user_name: 'alice', actor_key: 'ai_msg_conv_CONV-A1_user_alice_106',
      content: '再推荐一个饭后水果',
      media_url: JSON.stringify({ role: 'user', convId: 'CONV-A1', seq: 7 }),
      created_at: '2026-12-20T01:03:00.000Z'
    },
    {
      id: '8', user_name: 'alice', actor_key: 'ai_msg_conv_CONV-A1_agent_alice_107',
      content: '苹果或小番茄都不错。![icon](https://example.com/i.png)',
      media_url: JSON.stringify({ role: 'assistant', convId: 'CONV-A1', seq: 8 }),
      created_at: '2026-12-20T01:03:01.000Z'
    },
    // Skipped rows: deleted, system_hidden, ai_hidden_*, interrupted, autonomous, scheduled_task_id, tavily_research, HIDDEN-*
    {
      id: '9', user_name: 'alice', actor_key: 'ai_msg_conv_CONV-DEL_user_alice_1',
      content: 'deleted', media_url: JSON.stringify({ role: 'user', convId: 'CONV-DEL', deleted: true }), created_at: '2026-12-20T02:00:00Z'
    },
    {
      id: '10', user_name: 'alice', actor_key: 'ai_hidden_1',
      content: 'hidden', media_url: JSON.stringify({ role: 'user', convId: 'CONV-HID' }), created_at: '2026-12-20T02:00:00Z'
    },
    {
      id: '11', user_name: 'alice', actor_key: 'ai_msg_conv_HIDDEN-123_user_alice_1',
      content: 'hidden conv', media_url: JSON.stringify({ role: 'user', convId: 'HIDDEN-123' }), created_at: '2026-12-20T02:00:00Z'
    },
    {
      id: '12', user_name: 'alice', actor_key: 'ai_msg_conv_CONV-SYS_user_alice_1',
      content: 'sys', media_url: JSON.stringify({ role: 'user', convId: 'CONV-SYS', system_hidden: true }), created_at: '2026-12-20T02:00:00Z'
    },
    {
      id: '13', user_name: 'alice', actor_key: 'ai_msg_conv_CONV-INT_user_alice_1',
      content: 'int', media_url: JSON.stringify({ role: 'user', convId: 'CONV-INT', interrupted: true }), created_at: '2026-12-20T02:00:00Z'
    },
    {
      id: '14', user_name: 'alice', actor_key: 'ai_msg_conv_CONV-AUT_agent_alice_1',
      content: 'auto', media_url: JSON.stringify({ role: 'assistant', convId: 'CONV-AUT', autonomous: true }), created_at: '2026-12-20T02:00:00Z'
    },
    {
      id: '15', user_name: 'alice', actor_key: 'ai_msg_conv_CONV-SCH_user_alice_1',
      content: 'sched', media_url: JSON.stringify({ role: 'user', convId: 'CONV-SCH', scheduled_task_id: 't1' }), created_at: '2026-12-20T02:00:00Z'
    },
    {
      id: '16', user_name: 'alice', actor_key: 'ai_msg_conv_CONV-RES_1',
      content: JSON.stringify({ type: 'tavily_research', answer: 'report' }),
      media_url: JSON.stringify({ role: 'assistant', convId: 'CONV-RES', type: 'tavily_research' }),
      created_at: '2026-12-20T02:00:00Z'
    },
    // Legacy rows without convId — emitted as individual 1-turn JSONL lines
    {
      id: '17', user_name: 'bob', actor_key: null, content: '老问题一',
      media_url: JSON.stringify({ role: 'user' }), created_at: '2026-12-19T00:00:01Z'
    },
    {
      id: '18', user_name: 'bob', actor_key: null, content: '老回复一',
      media_url: JSON.stringify({ role: 'assistant' }), created_at: '2026-12-19T00:00:02Z'
    },
    {
      id: '19', user_name: 'bob', actor_key: null, content: '老问题二',
      media_url: JSON.stringify({ role: 'user' }), created_at: '2026-12-19T00:01:01Z'
    },
    {
      id: '20', user_name: 'bob', actor_key: null, content: '老回复二',
      media_url: JSON.stringify({ role: 'assistant' }), created_at: '2026-12-19T00:01:02Z'
    }
  ];

  const res = aiTrainingExport.buildTrainingJsonl(rows, {
    parseMeta: r => JSON.parse(r.media_url)
  });

  assert.equal(res.conversationCount, 3);
  assert.equal(res.turnCount, 4);
  assert.equal(res.skippedImageTurns, 2);

  const lines = res.jsonl.trim().split('\n').map(l => JSON.parse(l));
  assert.equal(lines.length, 3);
  assert.deepEqual(lines[0], {
    messages: [
      { role: 'user', content: '你好，请问今天适合吃什么？' },
      { role: 'assistant', content: '可以试试清淡的面条或热汤饭！' },
      { role: 'user', content: '再推荐一个饭后水果' },
      { role: 'assistant', content: '苹果或小番茄都不错。' }
    ]
  });
  assert.deepEqual(lines[1], {
    messages: [
      { role: 'user', content: '老问题一' },
      { role: 'assistant', content: '老回复一' }
    ]
  });
  assert.deepEqual(lines[2], {
    messages: [
      { role: 'user', content: '老问题二' },
      { role: 'assistant', content: '老回复二' }
    ]
  });
});

// ── 2. GET /admin/ai-agent/export-training + admin-audit-trail ─────────────

test('GET /admin/ai-agent/export-training enforces 401 unauthenticated, filters by user_name, sets JSONL download headers, and audits finish for non-JSON responses', async () => {
  const sampleRows = [
    {
      id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
      user_name: 'alice',
      actor_key: 'ai_msg_conv_CONV-01_user_alice_1',
      content: '早上好',
      media_url: JSON.stringify({ role: 'user', convId: 'CONV-01', seq: 1 }),
      created_at: '2026-12-28T01:00:00Z',
      is_deleted: false
    },
    {
      id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2',
      user_name: 'alice',
      actor_key: 'ai_msg_conv_CONV-01_agent_alice_2',
      content: '早安！有什么可以帮你的？',
      media_url: JSON.stringify({ role: 'assistant', convId: 'CONV-01', seq: 2 }),
      created_at: '2026-12-28T01:00:01Z',
      is_deleted: false
    },
    {
      id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1',
      user_name: 'bob',
      actor_key: 'ai_msg_conv_CONV-02_user_bob_1',
      content: '晚安',
      media_url: JSON.stringify({ role: 'user', convId: 'CONV-02', seq: 1 }),
      created_at: '2026-12-28T02:00:00Z',
      is_deleted: false
    },
    {
      id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2',
      user_name: 'bob',
      actor_key: 'ai_msg_conv_CONV-02_agent_bob_2',
      content: '晚安好梦！',
      media_url: JSON.stringify({ role: 'assistant', convId: 'CONV-02', seq: 2 }),
      created_at: '2026-12-28T02:00:01Z',
      is_deleted: false
    }
  ];

  const auditWrites = [];
  const auditDb = {
    from: () => fluent(q => {
      auditWrites.push(q);
      return { data: { id: q.payload?.[0]?.id || q.eq?.id || 'audit-1' }, error: null };
    })
  };
  const postsDb = {
    from: () => fluent(q => {
      let data = sampleRows.slice();
      if (q.eq && q.eq.user_name) data = data.filter(r => r.user_name === q.eq.user_name);
      return { data, error: null };
    })
  };

  const app = express();
  const routeCode = sliceBetween(
    serverSrc,
    "app.get('/admin/ai-agent/export-training'",
    '// 清理过期持久化限流行'
  );
  const ctx = vm.createContext({
    app,
    require: name => name === './ai-training-export' ? aiTrainingExport : require('../render-api/' + name.replace(/^\.\//, '')),
    verifyToken: (req, res, next) => {
      if (req.headers['x-test-admin'] !== 'ok') {
        return res.status(401).json({ error: '未登录' });
      }
      req.adminName = 'xxz';
      next();
    },
    securityRateLimit: () => (_req, _res, next) => next(),
    supabase: postsDb,
    AI_AGENT_MESSAGE_MARKER: '__ai_agent_msg__',
    parseMsgMeta: r => JSON.parse(r.media_url || '{}'),
    getConvIdFromActorKey: ak => {
      const m = String(ak || '').match(/^ai_msg_conv_([A-Za-z0-9-]{6,128})_/);
      return m ? m[1] : '';
    },
    isAdminAiTimeoutError: () => false,
    formatAdminAiQueryError: e => ({ code: 'err', detail: String(e && e.message || ''), message: String(e && e.message || ''), details: '', hint: '' }),
    console: { error() {}, warn() {}, log() {} },
    Date, parseInt, isNaN, Math, String, Array, JSON, Error
  });
  const adminAuditTrail = createAdminAuditTrail({ supabase: auditDb });
  app.use('/admin', (req, res, next) => ctx.verifyToken(req, res, () => adminAuditTrail.middleware(req, res, next)));
  vm.runInContext(routeCode, ctx);

  // Unauthenticated -> 401
  await request(app).get('/admin/ai-agent/export-training').expect(401);

  // All users
  const allRes = await request(app)
    .get('/admin/ai-agent/export-training')
    .set('x-test-admin', 'ok')
    .expect(200);
  assert.match(allRes.headers['content-type'], /application\/x-ndjson/);
  assert.equal(allRes.headers['content-disposition'], 'attachment; filename="dataset-export.jsonl"');
  assert.equal(allRes.headers['cache-control'], 'no-store');
  assert.equal(allRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(allRes.headers['x-export-conversations'], '2');
  assert.equal(allRes.headers['x-export-turns'], '2');
  const allLines = allRes.text.trim().split('\n').map(l => JSON.parse(l));
  assert.equal(allLines.length, 2);

  // Wait for res.once('finish') audit flush
  await new Promise(resolve => setTimeout(resolve, 25));
  const auditUpdate = auditWrites.find(w => w.op === 'update');
  assert.ok(auditUpdate, 'Expected non-JSON download response to be finalized in audit trail');
  const auditContent = JSON.parse(auditUpdate.payload.content);
  assert.equal(auditContent.status, 'completed');
  assert.equal(auditContent.outcome, 'succeeded');

  // Filter by user_name=alice
  const aliceRes = await request(app)
    .get('/admin/ai-agent/export-training?user_name=alice')
    .set('x-test-admin', 'ok')
    .expect(200);
  const aliceLines = aliceRes.text.trim().split('\n').map(l => JSON.parse(l));
  assert.equal(aliceLines.length, 1);
  assert.equal(aliceLines[0].messages[0].content, '早上好');
});

test('admin-audit-trail preserves /admin/user/resolve-ip and /admin/user/resolve-location routes without treating them as target_user', async () => {
  assert.equal(operationPath({ originalUrl: '/admin/user/resolve-ip?ip=1.2.3.4' }), '/admin/user/resolve-ip');
  assert.equal(operationPath({ originalUrl: '/admin/user/resolve-location' }), '/admin/user/resolve-location');
  assert.equal(operationPath({ originalUrl: '/admin/ai-agent/export-training?user_name=alice' }), '/admin/ai-agent/export-training');
  const records = [];
  const trail = createAdminAuditTrail({
    supabase: {
      from: () => fluent(q => {
        records.push(q);
        return { data: { id: q.payload?.[0]?.id || q.eq?.id || 'audit-ip-1' }, error: null };
      })
    }
  });
  const app = express();
  app.use((req, _res, next) => { req.adminName = 'xxz'; next(); });
  app.use(trail.middleware);
  app.post('/admin/user/resolve-ip', (_req, res) => res.json({ ok: true }));
  app.post('/admin/user/resolve-location', (_req, res) => res.json({ ok: true }));
  await request(app).post('/admin/user/resolve-ip').expect(200);
  await request(app).post('/admin/user/resolve-location').expect(200);
  const ipInsert = records.find(r => r.op === 'insert' && String(r.payload?.[0]?.media_url || '').includes('resolve-ip'));
  assert.ok(ipInsert, 'expected POST /admin/user/resolve-ip audit insert');
  const ipIntent = JSON.parse(ipInsert.payload[0].content);
  assert.equal(ipIntent.action, 'post:/admin/user/resolve-ip');
  assert.doesNotMatch(ipIntent.detail, /target_user=resolve-ip/);
});

// ── 3. fetchAdminAiMsgWindowRows timeout shrink & _user_ username filter ───

test('fetchAdminAiMsgWindowRows shrinks page size and drops exact count on timeout, and preserves usernames containing _user_', async () => {
  const calls = [];
  const sample = [
    {
      id: '11111111-1111-1111-1111-111111111111',
      user_name: 'my_user_name',
      actor_key: 'ai_msg_conv_CONV-U1_agent_my_user_name_123',
      media_url: JSON.stringify({ role: 'assistant', usage: { total_tokens: 10 } }),
      created_at: '2026-12-28T00:00:00Z'
    }
  ];
  const fnCode = sliceBetween(
    serverSrc,
    'function isAdminAiTimeoutError(',
    'async function fetchAdminAiUserActivityRows('
  );
  const ctx = vm.createContext({
    supabase: {
      from: () => fluent(q => {
        calls.push(q);
        if (calls.length === 1) {
          return { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } };
        }
        return { data: sample, count: null, error: null };
      })
    },
    AI_AGENT_MESSAGE_MARKER: '__ai_agent_msg__',
    ADMIN_AI_MSG_WINDOW_CACHE_TTL: 10000,
    ADMIN_AI_MSG_WINDOW_CACHE_MAX: 4,
    _adminAiMsgWindowCache: {},
    pruneAdminAiMsgWindowCache: () => {},
    Date, Math, parseInt, String, Array, Promise, Error, RegExp
  });
  vm.runInContext(fnCode, ctx);

  const orFilter = ctx.buildAdminAiAssistantOrFilter();
  assert.match(orFilter, /actor_key\.is\.null/);
  assert.match(orFilter, /agent/);
  assert.match(orFilter, /proactive/);
  assert.match(orFilter, /interrupted/);

  const res = await ctx.fetchAdminAiMsgWindowRows(true, 30, 10000, { assistantOnly: true });
  assert.equal(res.error, null);
  assert.equal(res.data.length, 1);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].selectOptions && calls[0].selectOptions.count, 'exact');
  assert.equal(calls[1].selectOptions, undefined);
  assert.ok(calls[1].limit < calls[0].limit, 'expected pageSize to shrink after 57014 timeout');
});

// ── 4. formatAdminErrorMessage prevents [object Object] ────────────────────

test('formatAdminErrorMessage extracts readable text instead of [object Object]', () => {
  const fnCode = sliceBetween(adminSrc, 'function formatAdminErrorMessage(', 'function adminApiError(');
  const ctx = vm.createContext({ String, Object });
  vm.runInContext(fnCode, ctx);
  assert.equal(ctx.formatAdminErrorMessage({ code: '57014', message: 'statement timeout' }, 'fallback'), 'statement timeout');
  assert.equal(ctx.formatAdminErrorMessage({ error: { message: 'nested error' } }, 'fallback'), 'nested error');
  assert.equal(ctx.formatAdminErrorMessage({}, 'fallback'), 'fallback');
  assert.doesNotMatch(ctx.formatAdminErrorMessage({ details: 'db offline' }, 'fallback'), /\[object Object\]/);
});

// ── 5. Playwright UI download + 401 console error + WCAG contrast + mobile ─

test('Admin AI users UI downloads dataset-export.jsonl directly, logs 401 errors to console, and keeps WCAG contrast & 375px layout clean', { timeout: 60000 }, async () => {
  const origin = 'https://xtj-export-test.invalid';
  const now = new Date().toISOString();
  const options = {
    headless: true,
    args: ['--no-sandbox'],
    executablePath: process.env.CHROMIUM_PATH || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined))
  };
  const browser = await chromium.launch(options);
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await context.newPage();
    const consoleErrors = [];
    const exportRequests = [];
    let forceExport401 = false;

    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      const p = url.pathname;
      if (url.origin !== origin) return route.fulfill({ status: 404, body: 'isolated' });
      if (p === '/js/config.min.js') return route.fulfill({ contentType: 'application/javascript', body: 'window.XTJ_CONFIG=' + JSON.stringify({ API_BASE: origin }) + ';' });
      if (p === '/admin/ai-agent/export-training') {
        exportRequests.push(url.search);
        if (forceExport401) {
          return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ ok: false, error: '登录已过期' }) });
        }
        const user = url.searchParams.get('user_name') || 'all';
        const line = JSON.stringify({ messages: [{ role: 'user', content: 'hi ' + user }, { role: 'assistant', content: 'hello ' + user }] }) + '\n';
        return route.fulfill({
          status: 200,
          headers: {
            'Content-Type': 'application/x-ndjson; charset=utf-8',
            'Content-Disposition': 'attachment; filename="dataset-export.jsonl"',
            'Cache-Control': 'no-store'
          },
          body: line
        });
      }
      if (p.startsWith('/admin/') || p.startsWith('/api/')) {
        let body = { ok: true, data: [], users: [], daily: [], records: [], recipients: [], list: [], total: 0 };
        if (p === '/admin/login') body = { ok: true, user_token: 'tok' };
        if (p === '/admin/data') body = { posts: [], likes: [], comments: [], bans: [], announcements: [] };
        if (p === '/admin/users') body = { data: [{ user_name: 'alice', content: '{}', created_at: now }] };
        if (p === '/admin/stats') body = { total_posts: 0, total_users: 1, total_comments: 0, total_likes: 0, total_photos: 0, total_visits: 0, total_attacks: 0, daily_visits: {}, daily_attacks: {}, attack_types: {}, cached_at: now };
        if (p === '/admin/stats/daily') body = { daily: [] };
        if (p === '/admin/ai-agent/config') body = { ok: true, config: { name: '小猫', avatar: '🐱', model: {} } };
        if (p === '/admin/ai-agent/usage-summary') body = { ok: true, window_days: 30, summary: { today_calls: 1, today_total_tokens: 5, today_cost: 0, total_calls: 1, total_tokens: 5, total_users: 1, total_cost: 0, currency: 'CNY' }, currency: 'CNY' };
        if (p === '/admin/ai-agent/users') body = { ok: true, users: [{ user_name: 'alice', message_count: 2, conversation_count: 1, total_tokens: 5, last_at: now }], window_days: 30 };
        if (p === '/admin/ai-agent/conversations') body = { ok: true, conversations: [{ conversation_id: 'CONV-100', message_count: 2, created_at: now, last_at: now }] };
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      }
      const file = path.join(root, p === '/' ? 'admin.html' : p.slice(1));
      if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        return route.fulfill({ status: 404, body: 'missing' });
      }
      const ext = path.extname(file);
      const types = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };
      return route.fulfill({ contentType: types[ext] || 'application/octet-stream', body: fs.readFileSync(file) });
    });

    await page.goto(origin + '/admin.html', { waitUntil: 'domcontentloaded' });
    await page.fill('#loginName', 'xxz');
    await page.fill('#loginPw', 'fixture-password');
    await page.click('#adminLoginForm button');
    await page.waitForSelector('#dashboard', { state: 'visible' });
    await page.evaluate(() => window.switchTab('ai'));
    await page.evaluate(() => window._switchAiAdminSubTab('users'));
    await page.waitForSelector('#aiExportTrainingBtn');
    await page.waitForSelector('#aiExportUserSel');

    // Download all users
    const dlAllPromise = page.waitForEvent('download');
    await page.click('#aiExportTrainingBtn');
    const dlAll = await dlAllPromise;
    assert.equal(dlAll.suggestedFilename(), 'dataset-export.jsonl');
    const dlAllContent = fs.readFileSync(await dlAll.path(), 'utf8').trim();
    assert.equal(JSON.parse(dlAllContent).messages[0].content, 'hi all');

    // Filter to alice and download
    await page.selectOption('#aiExportUserSel', 'alice');
    const dlAlicePromise = page.waitForEvent('download');
    await page.click('#aiExportTrainingBtn');
    const dlAlice = await dlAlicePromise;
    assert.equal(dlAlice.suggestedFilename(), 'dataset-export.jsonl');
    const dlAliceContent = fs.readFileSync(await dlAlice.path(), 'utf8').trim();
    assert.equal(JSON.parse(dlAliceContent).messages[0].content, 'hi alice');
    assert.ok(exportRequests.some(q => q.includes('user_name=alice')));

    // Contrast & overflow in light and dark at 1440px and 375px
    for (const theme of ['light', 'dark']) {
      await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme);
      for (const width of [1440, 375]) {
        await page.setViewportSize({ width, height: 900 });
        const rows = await page.locator('#aiExportUserSel,#aiExportTrainingBtn').evaluateAll(nodes => {
          const color = s => (s.match(/[\d.]+/g) || []).map(Number);
          const over = (a, b) => { const alpha = a.length > 3 ? a[3] : 1; return [0, 1, 2].map(i => a[i] * alpha + b[i] * (1 - alpha)); };
          const bgOf = n => { const chain = []; while (n) { chain.unshift(n); n = n.parentElement; } return chain.reduce((c, el) => over(color(getComputedStyle(el).backgroundColor), c), [255, 255, 255]); };
          const lum = c => { const a = c.map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * a[0] + .7152 * a[1] + .0722 * a[2]; };
          return nodes.map(n => {
            const bg = bgOf(n), fg = over(color(getComputedStyle(n).color), bg);
            const a = lum(fg), b = lum(bg);
            return { id: n.id, ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05) };
          });
        });
        assert.deepEqual(rows.filter(r => r.ratio < 4.5), [], `Contrast < 4.5 in ${theme}@${width}: ${JSON.stringify(rows)}`);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
        assert.equal(overflow, false, `Horizontal overflow at ${theme}@${width}`);
      }
    }

    // Navigate into alice's conversation list and test #aiExportCurrentUserBtn
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.locator('.ai-conv-users-list li').first().click();
    await page.waitForSelector('#aiExportCurrentUserBtn');
    const dlUserConvPromise = page.waitForEvent('download');
    await page.click('#aiExportCurrentUserBtn');
    const dlUserConv = await dlUserConvPromise;
    assert.equal(dlUserConv.suggestedFilename(), 'dataset-export.jsonl');
    const dlUserConvContent = fs.readFileSync(await dlUserConv.path(), 'utf8').trim();
    assert.equal(JSON.parse(dlUserConvContent).messages[0].content, 'hi alice');

    // Return to user list and verify 401 failure logs real error to console.error
    await page.evaluate(() => window._backAiUserList());
    await page.waitForSelector('#aiExportTrainingBtn');
    forceExport401 = true;
    await page.click('#aiExportTrainingBtn');
    await page.waitForTimeout(150);
    assert.ok(consoleErrors.length > 0, 'Expected export 401 error to be logged to console.error');
  } finally {
    await browser.close();
  }
});

// ── 6. Standalone module & helper regressions ──────────────────────────────

test('web-fetch drops content-encoding/content-length for decompressed HTTPS responses and handles 204 in requestPinnedStream', async () => {
  const wfSrc = fs.readFileSync(path.join(root, 'render-api', 'web-fetch.js'), 'utf8');
  assert.match(wfSrc, /if\s*\(\s*decompressor\s*&&\s*\(k === 'content-encoding' \|\| k === 'content-length'\)\s*\)\s*return null;/);
  const streamStart = wfSrc.indexOf('function requestPinnedStream(');
  assert.ok(streamStart >= 0, 'Missing requestPinnedStream');
  const streamFn = wfSrc.slice(streamStart);
  assert.equal((streamFn.match(/Readable\.toWeb\(bodyStream\)/g) || []).length, 1, 'Readable.toWeb(bodyStream) should be called once before try');

  const http = require('node:http');
  const { requestPinnedStream } = require('../render-api/web-fetch');
  const srv = http.createServer((_req, res) => {
    res.writeHead(204);
    res.end();
  });
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
  try {
    const port = srv.address().port;
    const response = await requestPinnedStream(
      new URL(`http://127.0.0.1:${port}/no-content`),
      [{ address: '127.0.0.1', family: 4 }],
      { method: 'GET', timeoutMs: 5000 }
    );
    assert.equal(response.status, 204);
  } finally {
    await new Promise(resolve => srv.close(resolve));
  }
});

test('tool-helpers QR v10-L uses 346 codewords with valid RS block lengths', () => {
  const toolHelpers = require('../render-api/tool-helpers');
  const qrFn = toolHelpers.generateQrSvg || toolHelpers.createQrSvg || toolHelpers.qrSvg;
  const thSrc = fs.readFileSync(path.join(root, 'render-api', 'tool-helpers.js'), 'utf8');
  assert.match(thSrc, /shortDataLen\s*=\s*shortBlockLen;/);
  assert.match(thSrc, /longDataLen\s*=\s*shortBlockLen\s*\+\s*\(numLongBlocks > 0 \? 1 : 0\);/);
  if (typeof qrFn === 'function') {
    const svg = qrFn('A'.repeat(240));
    assert.ok(String(svg).includes('<svg'));
  }
});

test('ai-model-capabilities does not probe DeepSeek for BYOK custom base_url', async () => {
  const { probeDeepSeekModelMetadata } = require('../render-api/ai-model-capabilities');
  let called = false;
  const result = await probeDeepSeekModelMetadata(
    { provider: 'deepseek', base_url: 'https://custom.example.com/v1', api_key: 'sk-test', model: 'm1' },
    { fetch: async () => { called = true; throw new Error('must not call'); } }
  );
  assert.equal(called, false);
  assert.equal(result, null);
});

test('ai-workbench includes distinct_by in TOOL_FIELDS.sort_filter', () => {
  const { TOOL_FIELDS } = require('../render-api/ai-workbench');
  assert.ok(TOOL_FIELDS.sort_filter.includes('distinct_by'));
});

test('ai-quota prioritizes can_chat === false before can_search === false', async () => {
  const { createAiQuota } = require('../render-api/ai-quota');
  const quota = createAiQuota({
    rpc: async (name) => {
      assert.equal(name, 'get_ai_window_quota');
      return {
        data: {
          ok: true,
          plan: 'free',
          can_chat: false,
          can_search: false,
          exhausted_window: 'week',
          window_5h_remaining: 500,
          window_week_remaining: 0,
          tokens_remaining: 0,
          search_remaining: 0
        },
        error: null
      };
    }
  });
  const res = await quota.checkBeforeChatBySubject('user:alice', 'alice', true);
  assert.equal(res.allowed, false);
  assert.equal(res.reason, 'token_limit_week');
});

test('upload-access checks encoded poster path variants', () => {
  const uaSrc = fs.readFileSync(path.join(root, 'render-api', 'upload-access.js'), 'utf8');
  assert.match(uaSrc, /encodeURIComponent/);
});

test('buildUserInfoMap preserves email and null prototype', () => {
  const fnCode = sliceBetween(serverSrc, 'function buildUserInfoMap(', 'function buildUserVisitMap(');
  const ctx = vm.createContext({
    safeJsonParse: s => JSON.parse(s || '{}'),
    toTimeMs: s => Date.parse(s || '') || 0,
    pickEarlierIso: (a, b) => a || b,
    pickLaterIso: (a, b) => b || a,
    Object, String
  });
  vm.runInContext(fnCode, ctx);
  const map = ctx.buildUserInfoMap([
    { user_name: 'alice', content: JSON.stringify({ email: 'alice@example.test', last_login: '2026-12-20T00:00:00Z' }) },
    { user_name: 'alice', content: JSON.stringify({ last_login: '2026-12-21T00:00:00Z' }) }
  ]);
  assert.equal(Object.getPrototypeOf(map), null);
  assert.equal(map.alice.email, 'alice@example.test');
});

test('getConvIdFromActorKey handles user, agent, proactive, interrupted, and legacy numeric keys', () => {
  const fnCode = sliceBetween(serverSrc, 'function getConvIdFromActorKey(', 'function resolveConvId(');
  const ctx = vm.createContext({ String });
  vm.runInContext(fnCode, ctx);
  assert.equal(ctx.getConvIdFromActorKey('ai_msg_conv_CONV-01_user_alice_100'), 'CONV-01');
  assert.equal(ctx.getConvIdFromActorKey('ai_msg_conv_CONV-01_agent_my_user_name_101'), 'CONV-01');
  assert.equal(ctx.getConvIdFromActorKey('ai_msg_conv_CONV-02_proactive_1700000000'), 'CONV-02');
  assert.equal(ctx.getConvIdFromActorKey('ai_msg_conv_CONV-03_interrupted_1700000000_assistant'), 'CONV-03');
  assert.equal(ctx.getConvIdFromActorKey('ai_msg_conv_CONV-04_1700000000'), 'CONV-04');
});
