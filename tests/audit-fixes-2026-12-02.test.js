'use strict';
// 2026-12-02 深度审计确认问题回归测试（覆盖 P0/P1/P2 后端、数据库迁移、前端、MCP 与构建脚本）

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const { Worker } = require('node:worker_threads');
const express = require('express');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

async function withServer(app, fn) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    return await fn('http://127.0.0.1:' + port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('P0-1: deepseek-balance maps admin upstream 401 to 502 and honors cacheMs=0', async () => {
  const { createDeepSeekBalance } = require('../render-api/deepseek-balance');
  let upstreamCalls = 0;
  const app = express();
  app.use(createDeepSeekBalance({
    express,
    authenticateUser: (req, res, next) => next(),
    adminAuth: (req, res, next) => next(),
    rateLimit: () => (req, res, next) => next(),
    env: { DEEPSEEK_API_KEY: 'sk-test-admin-key' },
    cacheMs: 0,
    fetchImpl: async () => {
      upstreamCalls++;
      return {
        ok: false,
        status: 401,
        body: { cancel: async () => {} },
        json: async () => ({ error: { message: 'secret upstream key invalid' } }),
      };
    },
  }));

  await withServer(app, async (baseUrl) => {
    const res1 = await fetch(baseUrl + '/admin/deepseek/balance');
    const body1 = await res1.json();
    assert.equal(res1.status, 502, 'admin upstream 401 must map to 502 so admin.js does not trigger logout loop');
    assert.equal(body1.ok, false);
    assert.equal(body1.code, 'upstream_auth_failed');
    assert.doesNotMatch(String(body1.error || ''), /secret upstream/i);

    await fetch(baseUrl + '/admin/deepseek/balance');
    assert.equal(upstreamCalls, 2, 'cacheMs=0 must not fall back to 45s cache');
  });

  const serverSrc = read('render-api/server.js');
  const authIdx = serverSrc.indexOf('const aiFilesAdminAuth = function (req, res, next)');
  assert.notEqual(authIdx, -1);
  const authBlock = serverSrc.slice(authIdx, authIdx + 950);
  assert.match(authBlock, /req\.cookies\.xtj_admin_token/, 'aiFilesAdminAuth must accept xtj_admin_token cookie/Bearer');

  const adminJs = read('js/admin/admin.js');
  const clearIdx = adminJs.indexOf('function clearSession(');
  assert.notEqual(clearIdx, -1);
  assert.match(adminJs.slice(clearIdx, clearIdx + 400), /localStorage\.removeItem\(TAB_KEY\)/, 'clearSession must clear TAB_KEY');
});

test('P0-2: SQL migration hardens ai_quota_windows, ai_scheduled_tasks and key RPCs', () => {
  const sql = read('supabase/migrations/20261202000000_audit_p0_p1_db_fixes.sql');
  assert.match(sql, /ALTER TABLE public\.ai_quota_windows ENABLE ROW LEVEL SECURITY/i);
  assert.match(sql, /REVOKE ALL ON TABLE public\.ai_quota_windows FROM PUBLIC, anon, authenticated/i);
  assert.match(sql, /ALTER TABLE public\.ai_scheduled_tasks ENABLE ROW LEVEL SECURITY/i);
  assert.match(sql, /REVOKE ALL ON TABLE public\.ai_scheduled_tasks FROM PUBLIC, anon, authenticated/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.cancel_ai_user_pro/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.redeem_ai_invite_code/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.consume_ai_window_usage/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.xtj_create_comment/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.chat_group_action/i);
});

test('P0-3: POST /api/agent/chat declares guestWindow before use', () => {
  const serverSrc = read('render-api/server.js');
  const routeIdx = serverSrc.indexOf("app.post('/api/agent/chat'");
  assert.notEqual(routeIdx, -1);
  const block = serverSrc.slice(routeIdx, routeIdx + 12000);
  const declIdx = block.search(/(?:var|let|const)\s+guestWindow\s*=/);
  const useIdx = block.indexOf('guestWindow');
  assert.notEqual(declIdx, -1, 'guestWindow must be declared in /api/agent/chat');
  assert.ok(declIdx <= useIdx, 'guestWindow declaration must precede first use');
});

test('P0-4 & P0-13: /api/feed blocks guest cursor bypass and returns viewer_id verified by early-feed.js', () => {
  const serverSrc = read('render-api/server.js');
  const feedIdx = serverSrc.indexOf("app.get('/api/feed'");
  assert.notEqual(feedIdx, -1);
  const feedBlock = serverSrc.slice(feedIdx, feedIdx + 14000);
  assert.match(feedBlock, /var cursorMode\s*=\s*!guestLimited\s*&&/, 'guest /api/feed must disable cursorMode');
  assert.match(feedBlock, /next_cursor:\s*guestLimited\s*\?\s*null\s*:\s*nextCursor/, 'guest /api/feed must emit next_cursor: null');
  assert.match(feedBlock, /viewer_id\s*:\s*req\.userName\s*\|\|\s*''/, '/api/feed must return viewer_id');

  const earlyFeed = read('js/early-feed.js');
  assert.match(earlyFeed, /viewer_id/, 'early-feed.js must verify server viewer_id before caching');
});

test('P0-5: ai-file-ownership honors setIpResolver dynamically', () => {
  const { createFileOwnership } = require('../render-api/ai-file-ownership');
  const store = createFileOwnership({ ipOf: () => '10.0.0.1' });
  store.setIpResolver((req) => req.realIp || '0.0.0.0');

  const ownerA = store.ownerKeyOf({ realIp: '203.0.113.10' });
  const ownerB = store.ownerKeyOf({ realIp: '203.0.113.20' });
  assert.notEqual(ownerA, ownerB, 'distinct guest real IPs must map to distinct ownership buckets after setIpResolver');
});

test('P0-6: ai-quota does not fail-open on transient DB errors mentioning RPC name or missing RPC for guests', async () => {
  const { createAiQuota } = require('../render-api/ai-quota');
  let rpcCalls = 0;
  const transientClient = {
    rpc: async () => {
      rpcCalls++;
      return { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout in get_ai_window_quota' } };
    },
  };
  const q1 = createAiQuota(transientClient);
  await q1.getQuotaBySubject('guest:test1', '');
  await q1.getQuotaBySubject('guest:test1', '');
  assert.equal(rpcCalls, 2, 'transient DB error mentioning RPC name must NOT trigger 5-minute missing-RPC backoff');

  const missingRpcClient = {
    rpc: async () => ({ data: null, error: { code: '42883', message: 'function public.get_ai_window_quota does not exist' } }),
  };
  const q2 = createAiQuota(missingRpcClient);
  const guestRes = await q2.getQuotaBySubject('guest:test2', '');
  assert.equal(guestRes.ok, false, 'guest quota must fail closed when quota RPC is missing');
  assert.equal(guestRes.reason, 'quota_unavailable');
  assert.equal(guestRes.can_chat, false, 'guest quota must not fail-open can_chat');
  assert.equal(guestRes.can_search, false, 'guest quota must not fail-open can_search');
});

test('P0-7: sandbox executes user code asynchronously off the main thread', async () => {
  const { runInSandboxAsync } = require('../render-api/sandbox');
  assert.equal(typeof runInSandboxAsync, 'function');
  const res = await runInSandboxAsync('return input.a + input.b;', { a: 19, b: 23 });
  assert.equal(res, '42');
});

test('P0-8: flash-photos records dm_flash_viewed before sending image bytes', () => {
  const flashSrc = read('render-api/flash-photos.js');
  const consumeAt = flashSrc.indexOf("supabase.rpc('dm_flash_viewed'");
  const sendAt = flashSrc.indexOf('res.send(bytes);');
  assert.notEqual(consumeAt, -1);
  assert.notEqual(sendAt, -1);
  assert.ok(consumeAt < sendAt, 'dm_flash_viewed must run before res.send(bytes)');
});

test('P0-9: document-parser-worker rejects non-ZIP xlsx and spoofed EOCD comment length', async () => {
  const workerPath = path.join(ROOT, 'render-api', 'document-parser-worker.js');
  const runWorker = (workerData) => new Promise((resolve, reject) => {
    const w = new Worker(workerPath, { workerData });
    w.once('message', resolve);
    w.once('error', reject);
  });

  // Non-ZIP / non-OLE2 payload disguised as .xlsx must be rejected
  const plainXlsx = await runWorker({
    buffer: Buffer.from('not a zip or spreadsheet file at all'),
    ext: 'xlsx',
    maxChars: 1000,
    maxZipBytes: 1024 * 1024,
  });
  assert.equal(plainXlsx.ok, false);

  // Crafted buffer with fake EOCD signature whose commentLen does not match buffer.length
  const fakeZip = Buffer.alloc(64, 0);
  fakeZip.write('PK\x03\x04', 0, 'latin1');
  fakeZip.writeUInt32LE(0x06054b50, 20);
  fakeZip.writeUInt16LE(1, 30); // count = 1
  fakeZip.writeUInt32LE(0, 32); // cdSize
  fakeZip.writeUInt32LE(0, 36); // cdOffset
  fakeZip.writeUInt16LE(0, 40); // commentLen = 0 != remaining bytes (22)
  const spoofedRes = await runWorker({
    buffer: fakeZip,
    ext: 'docx',
    maxChars: 1000,
    maxZipBytes: 1024 * 1024,
  });
  assert.equal(spoofedRes.ok, false);
});

test('P0-10: photo-access readHtmlHead uses pinned stream fetcher without DNS rebinding TOCTOU', () => {
  const src = read('render-api/photo-access.js');
  const start = src.indexOf('async function readHtmlHead(');
  assert.notEqual(start, -1);
  const block = src.slice(start, start + 2600);
  assert.match(block, /resolvePublicLinkTarget/);
  assert.match(block, /requestPinnedStream/);
});

test('P0-11: deepseek-tts defers audio/wav header and returns 502 JSON on empty stream', async () => {
  const { createDeepSeekTts } = require('../render-api/deepseek-tts');
  const app = express();
  app.use('/tts', createDeepSeekTts({
    express,
    guestAiAuth: (req, res, next) => next(),
    rateLimit: () => (req, res, next) => next(),
    env: { DEEPSEEK_API_KEY: 'sk-test-tts' },
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      body: {
        getReader: () => ({
          read: async () => ({ done: true, value: undefined }),
          cancel: async () => {},
        }),
      },
    }),
  }));

  await withServer(app, async (baseUrl) => {
    const res = await fetch(baseUrl + '/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'hello world', voice: 'stella' }),
    });
    assert.equal(res.status, 502);
    assert.doesNotMatch(String(res.headers.get('content-type') || ''), /audio\/wav/i);
    const body = await res.json();
    assert.equal(body.code, 'tts_empty');
  });
});

test('P1/P2 backend modules: ai-private-data, voice-model-assets, deepseek-web, body-budget, static-compress', async () => {
  const { AI_AGENT_CONV_SUMMARY_MARKER } = require('../render-api/post-markers');
  const aiPrivSrc = read('render-api/ai-private-data.js');
  assert.ok(aiPrivSrc.includes(AI_AGENT_CONV_SUMMARY_MARKER), 'ai-private-data must include **ai_agent_conv_summary**');

  const voiceAssets = require('../render-api/voice-model-assets');
  assert.equal(voiceAssets.assetFor('toString'), null);
  assert.equal(voiceAssets.assetFor('constructor'), null);

  const deepSeekWeb = require('../render-api/deepseek-web');
  const origFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      results: [{
        title: 'Test',
        url: 'https://example.com',
        snippet: 'ok',
        rerank_score: 'NaN',
        authority: true,
        site_icon: 'javascript:alert(1)',
      }],
    }),
  });
  let webRes;
  try {
    webRes = await deepSeekWeb.search('test query', 5, { deepseekKey: 'sk-test-web' });
  } finally {
    global.fetch = origFetch;
  }
  assert.equal(webRes.results.length, 1);
  assert.equal(webRes.results[0].rerank_score, null);
  assert.equal(webRes.results[0].authority, null);
  assert.equal(webRes.results[0].site_icon, null);

  const { createBodyBudget } = require('../render-api/body-budget');
  const budget = createBodyBudget({ maxBytes: 2048 });
  const req = {
    path: '/api/test',
    headers: { 'content-length': '50', 'content-encoding': 'gzip' },
  };
  let nextCalled = false;
  let statusCode = 200;
  budget(req, {
    once() {},
    set() {},
    status(c) { statusCode = c; return this; },
    json() {},
  }, () => { nextCalled = true; });
  assert.equal(nextCalled, false, 'compressed request with small Content-Length must not bypass 2048B budget');
  assert.equal(statusCode, 429);

  const { jsonCompressMiddleware } = require('../render-api/static-compress');
  const varyHeaders = { vary: 'Origin' };
  const fakeRes = {
    getHeader(k) { return varyHeaders[String(k).toLowerCase()]; },
    setHeader(k, v) { varyHeaders[String(k).toLowerCase()] = v; },
    json(payload) { return payload; },
  };
  jsonCompressMiddleware({ headers: { 'accept-encoding': 'gzip' } }, fakeRes, () => {});
  await new Promise((resolve) => {
    fakeRes.send = () => resolve();
    fakeRes.end = () => resolve();
    fakeRes.json({ big: 'x'.repeat(2048) });
  });
  assert.match(String(varyHeaders.vary || ''), /Origin/i);
  assert.match(String(varyHeaders.vary || ''), /Accept-Encoding/i);
});

test('P1/P2 frontend & HTML/MCP guards: markdown XSS, photo-wall URL, chat catch bug, admin.html tags, MCP hardening', () => {
  // Markdown renderer blocks backslash protocol-relative URLs and strips id/name DOM clobbering
  const mdSrc = read('js/ai-core/markdown-renderer.js');
  const mdSandbox = { window: {}, globalThis: {} };
  mdSandbox.window = mdSandbox;
  vm.runInNewContext(mdSrc, mdSandbox);
  const rendered = mdSandbox.XtjAiCore.Markdown.render('[x](/\\evil.com) [y](\\\\evil.com)');
  assert.doesNotMatch(rendered, /href="[^"]*evil\.com/i);

  // Photo wall sanitizePhotoWallUrl blocks C0 control chars & backslashes
  const pwSrc = read('js/photo-wall/data.js');
  const fnStart = pwSrc.indexOf('function sanitizePhotoWallUrl(raw){');
  assert.notEqual(fnStart, -1);
  const fnEnd = pwSrc.indexOf('\n  }', fnStart) + 4;
  const sanitizeFn = vm.runInNewContext('(' + pwSrc.slice(fnStart, fnEnd) + ')');
  assert.equal(sanitizeFn('java\tscript:alert(1)'), '');
  assert.equal(sanitizeFn('\\\\evil.com/a.jpg'), '');
  assert.equal(sanitizeFn('/\\evil.com/a.jpg'), '');
  assert.equal(sanitizeFn('https://example.com/a.jpg'), 'https://example.com/a.jpg');

  // 06-chat-and-nav.js: sameSender check is outside queueBehavior catch
  const chatSrc = read('js/core-parts/06-chat-and-nav.js');
  assert.doesNotMatch(chatSrc, /catch\s*\(e\)\s*\{\s*if\s*\(\s*!sameSender\(\)/);

  // admin.html: #dashboard div balance check
  const adminHtml = read('admin.html');
  const dashIdx = adminHtml.indexOf('<div class="dashboard" id="dashboard">');
  const scriptMatch = adminHtml.match(/<script(?:\s+defer)?\s+src="js\/ip-city-data/);
  const scriptIdx = scriptMatch ? scriptMatch.index : -1;
  assert.ok(dashIdx > 0 && scriptIdx > dashIdx);
  const dashSlice = adminHtml.slice(dashIdx, scriptIdx);
  const opens = (dashSlice.match(/<div\b/g) || []).length;
  const closes = (dashSlice.match(/<\/div>/g) || []).length;
  assert.equal(opens, closes, 'admin.html #dashboard div open/close counts must match');

  // MCP servers hardening
  const emailMcp = read('mcp-servers/xtj-email/server.js');
  assert.match(emailMcp, /while\s*\(out !== prev/);
  assert.match(emailMcp, /requireTLS:/);

  const imageMcp = read('mcp-servers/xtj-image/server.js');
  assert.match(imageMcp, /fs\.lstatSync\(resolved\)/);
  assert.match(imageMcp, /ALLOWED_BATCH_EXTS/);

  const adminMcp = read('mcp-servers/xtj-admin/server.js');
  const unbanStart = adminMcp.indexOf('server.tool("admin_unban_user"');
  const unbanBlock = adminMcp.slice(unbanStart, unbanStart + 500);
  assert.match(unbanBlock, /assertHighRiskWritesEnabled\(\)/);
  assert.match(unbanBlock, /confirm:\s*z\.boolean\(\)/);
});
