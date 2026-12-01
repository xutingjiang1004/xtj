'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const aiQuotaMod = require(path.join(ROOT, 'render-api', 'ai-quota.js'));
const serverSrc = fs.readFileSync(path.join(ROOT, 'render-api', 'server.js'), 'utf8');
const agentSrc = fs.readFileSync(path.join(ROOT, 'js', 'ai-agent.js'), 'utf8');
const previewSrc = fs.readFileSync(path.join(ROOT, 'js', 'photo-wall', 'preview.js'), 'utf8');
const hotfixSrc = fs.readFileSync(path.join(ROOT, 'js', 'photo-wall', 'preview-hotfix.js'), 'utf8');
const styleCss = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');
const previewCss = fs.readFileSync(path.join(ROOT, 'css', 'photo-preview.css'), 'utf8');

function extractBlock(src, startMarker, endMarker) {
  const start = src.indexOf(startMarker);
  assert.ok(start >= 0, 'Missing marker: ' + startMarker);
  const end = src.indexOf(endMarker, start);
  assert.ok(end > start, 'Missing end marker: ' + endMarker);
  return src.slice(start, end);
}

function buildContextQuotaSandbox(opts) {
  opts = opts || {};
  const rpcCalls = [];
  const state = opts.initialState || {};
  const failFirstConsume = { remaining: opts.failFirstConsume || 0 };

  const fakeSupabase = {
    rpc: async (name, params) => {
      rpcCalls.push({ name, params: Object.assign({}, params) });
      if (name === 'get_ai_window_quota') {
        const key = String(params.p_subject_key || '');
        const user = String(params.p_user_name || '').trim().toLowerCase();
        const isGuest = user === '';
        const isPro = !isGuest && !!opts.proUsers && opts.proUsers.includes(user);
        const rec = state[key] || { used5h: 0, usedWeek: 0, searchUsed: isGuest ? 0 : (opts.searchUsed && opts.searchUsed[user]) || 0 };
        const lim5h = isPro ? params.p_pro_5h_limit : params.p_free_5h_limit;
        const limWk = isPro ? params.p_pro_week_limit : params.p_free_week_limit;
        const rem5h = lim5h < 0 ? -1 : Math.max(0, lim5h - rec.used5h);
        const remWk = limWk < 0 ? -1 : Math.max(0, limWk - rec.usedWeek);
        const searchLim = isPro ? -1 : params.p_free_search_limit;
        const searchRem = searchLim < 0 ? -1 : Math.max(0, searchLim - rec.searchUsed);
        const can5h = rem5h < 0 || rem5h > 0;
        const canWk = remWk < 0 || remWk > 0;
        return {
          data: {
            ok: true,
            subject_key: key,
            is_guest: isGuest,
            plan: isPro ? 'pro' : 'free',
            is_pro: isPro,
            window_5h_used: rec.used5h,
            window_5h_limit: lim5h,
            window_5h_remaining: rem5h,
            window_5h_reset_at: rec.used5h > 0 ? new Date(Date.now() + 3600 * 1000).toISOString() : null,
            window_week_used: rec.usedWeek,
            window_week_limit: limWk,
            window_week_remaining: remWk,
            window_week_reset_at: new Date(Date.now() + 86400 * 1000).toISOString(),
            exhausted_window: !canWk ? 'week' : (!can5h ? '5h' : null),
            tokens_used: rec.used5h,
            tokens_limit: lim5h,
            tokens_remaining: Math.min(rem5h, remWk),
            tokens_unlimited: lim5h < 0 && limWk < 0,
            search_used: rec.searchUsed,
            search_limit: searchLim,
            search_remaining: searchRem,
            search_unlimited: searchLim < 0,
            can_chat: can5h && canWk,
            can_search: searchRem < 0 || searchRem > 0
          },
          error: null
        };
      }
      if (name === 'consume_ai_window_usage') {
        if (failFirstConsume.remaining > 0) {
          failFirstConsume.remaining--;
          return { data: null, error: { message: 'transient_rpc_timeout' } };
        }
        const key = String(params.p_subject_key || '');
        const user = String(params.p_user_name || '').trim().toLowerCase();
        const rec = state[key] || (state[key] = { used5h: 0, usedWeek: 0, searchUsed: 0 });
        rec.used5h += Number(params.p_tokens || 0);
        rec.usedWeek += Number(params.p_tokens || 0);
        rec.searchUsed += Number(params.p_search_count || 0);
        return await fakeSupabase.rpc('get_ai_window_quota', {
          p_subject_key: key,
          p_user_name: user || null,
          p_free_5h_limit: params.p_free_5h_limit,
          p_free_week_limit: params.p_free_week_limit,
          p_pro_5h_limit: params.p_pro_5h_limit,
          p_pro_week_limit: params.p_pro_week_limit,
          p_free_search_limit: params.p_free_search_limit
        });
      }
      throw new Error('Unexpected RPC: ' + name);
    }
  };

  const aiQuota = Object.assign({}, aiQuotaMod, aiQuotaMod.createAiQuota(fakeSupabase));
  const block = extractBlock(
    serverSrc,
    'const GUEST_IP_OVERRIDE_LIMITS =',
    'async function enforceAiChatAccess(userName, opts) {'
  );
  const sandbox = {
    crypto,
    process,
    console,
    setTimeout,
    aiQuota,
    API_SECRET: 'test-secret',
    getClientIp: () => '127.0.0.1',
    guestAiPublicWindowOpen: () => !!opts.guestWindowOpen,
    checkAiUserRateLimit: async () => ({ allowed: true, remainingHour: 100, remainingDay: 1000 })
  };
  vm.createContext(sandbox);
  vm.runInContext(
    block + '\nthis.__exports = { resolveQuotaContext, getEffectiveQuotaForContext, enforceAiChatAccessForContext, recordAiTurnUsageForContext, GUEST_IP_OVERRIDE_LIMITS };',
    sandbox
  );
  return { fns: sandbox.__exports, rpcCalls, state };
}

test('logged-in Pro user: *ForContext passes userName accurately, charges V4 Pro 3x real tokens, retries, and avoids search double-charge', async () => {
  const { fns, rpcCalls } = buildContextQuotaSandbox({
    proUsers: ['xxz'],
    searchUsed: { xxz: 3 },
    failFirstConsume: 1
  });
  const ctx = fns.resolveQuotaContext({ userName: 'xxz' }, null);
  assert.equal(ctx.isGuest, false);
  assert.equal(ctx.userName, 'xxz');
  assert.equal(ctx.primarySubject, 'user:xxz');

  const qBefore = await fns.getEffectiveQuotaForContext(ctx);
  assert.equal(qBefore.ok, true);
  assert.equal(qBefore.is_pro, true);
  assert.equal(qBefore.plan, 'pro');
  assert.equal(qBefore.window_5h_limit, aiQuotaMod.PRO_5H_TOKEN_LIMIT);
  assert.equal(qBefore.window_week_limit, aiQuotaMod.PRO_WEEK_TOKEN_LIMIT);
  assert.equal(qBefore.search_used, 3);
  assert.equal(rpcCalls[0].params.p_user_name, 'xxz');

  const gate = await fns.enforceAiChatAccessForContext(ctx, { needSearch: false, promptChars: 100 });
  assert.equal(gate.allowed, true);
  assert.equal(gate.quota.is_pro, true);

  const qAfter = await fns.recordAiTurnUsageForContext(
    ctx,
    { prompt_tokens: 1200, completion_tokens: 800, total_tokens: 2000, reasoning_tokens: 300, reasoning_included_in_completion: true },
    { model: 'deepseek-v4-pro', source: 'chat_stream', search_count: 2, did_search: true }
  );
  assert.equal(qAfter.ok, true);
  assert.equal(qAfter.is_pro, true);
  // 2026-12-01：V4 Pro 倍率 3×→6×，2000 * 6 = 12000 tokens — NEVER the broken 1 token!
  assert.equal(qAfter.window_5h_used, 12000);
  assert.equal(qAfter.window_week_used, 12000);
  const consumeCalls = rpcCalls.filter((c) => c.name === 'consume_ai_window_usage');
  assert.equal(consumeCalls.length, 2, 'should retry once after transient failure');
  assert.equal(consumeCalls[1].params.p_user_name, 'xxz');
  assert.equal(consumeCalls[1].params.p_tokens, 12000);
  assert.equal(consumeCalls[1].params.p_search_count, 0, 'searches already claimed atomically must not be double-charged');
  assert.equal(consumeCalls[1].params.p_model, 'deepseek-v4-pro');
});

test('guest outside open window: *ForContext passes empty userName, applies IP 3x overrideLimits cleanly, and merges dual windows accurately', async () => {
  const { fns, rpcCalls, state } = buildContextQuotaSandbox({ guestWindowOpen: false });
  const ctx = { isGuest: true, userName: '', primarySubject: 'guest:aaaa1111bbbb2222cccc3333dddd4444', ipSubject: 'ip:1234567890abcdef12345678' };
  // Exhaust IP 5h limit (3x Free 5h limit) while guest cookie still has 0 used
  state[ctx.ipSubject] = { used5h: aiQuotaMod.FREE_5H_TOKEN_LIMIT * 3, usedWeek: aiQuotaMod.FREE_5H_TOKEN_LIMIT * 3, searchUsed: 0 };

  const eff = await fns.getEffectiveQuotaForContext(ctx);
  assert.equal(eff.window_5h_remaining, 0);
  assert.equal(eff.can_chat, false);
  assert.equal(eff.exhausted_window, '5h');
  const ipGet = rpcCalls.find((c) => c.name === 'get_ai_window_quota' && c.params.p_subject_key === ctx.ipSubject);
  assert.ok(ipGet, 'should query IP quota');
  assert.equal(ipGet.params.p_user_name, null, 'guest IP query must pass null user_name, not overrideLimits object');
  assert.equal(ipGet.params.p_free_5h_limit, aiQuotaMod.FREE_5H_TOKEN_LIMIT * 3);

  const gate = await fns.enforceAiChatAccessForContext(ctx, { needSearch: false });
  assert.equal(gate.allowed, false);
  assert.equal(gate.reason, 'token_limit_5h');

  // Verify guest usage recording passes overrideLimits in options (not shifted positional arg)
  state[ctx.ipSubject] = { used5h: 0, usedWeek: 0, searchUsed: 0 };
  const rec = await fns.recordAiTurnUsageForContext(ctx, { prompt_tokens: 500, completion_tokens: 500, total_tokens: 1000 }, { model: 'deepseek-flash', source: 'chat_stream' });
  // 2026-12-01：普通模型倍率 1×→2×，1000 raw token 计扣 2000（旧 1000）。
  assert.equal(rec.window_5h_used, 2000);
  const ipConsume = rpcCalls.find((c) => c.name === 'consume_ai_window_usage' && c.params.p_subject_key === ctx.ipSubject);
  assert.ok(ipConsume, 'should record IP usage');
  assert.equal(ipConsume.params.p_user_name, null);
  assert.equal(ipConsume.params.p_tokens, 2000);
  assert.equal(ipConsume.params.p_free_5h_limit, aiQuotaMod.FREE_5H_TOKEN_LIMIT * 3);
});

test('normalizeQuotaPayload handles zero (disabled) and -1 (unlimited) dual-window limits accurately', () => {
  const disabled = aiQuotaMod.normalizeQuotaPayload({
    ok: true,
    window_5h_used: 0,
    window_5h_limit: 0,
    window_5h_remaining: 0,
    window_week_used: 0,
    window_week_limit: 0,
    window_week_remaining: 0,
    can_chat: false
  });
  assert.equal(disabled.window_5h_percent, 100);
  assert.equal(disabled.window_week_percent, 100);

  const unlimited = aiQuotaMod.normalizeQuotaPayload({
    ok: true,
    is_pro: true,
    window_5h_used: 50000,
    window_5h_limit: -1,
    window_5h_remaining: -1,
    window_week_used: 200000,
    window_week_limit: -1,
    window_week_remaining: -1,
    can_chat: true
  });
  assert.equal(unlimited.window_5h_percent, 0);
  assert.equal(unlimited.window_week_percent, 0);
});

test('/api/agent/chat/stream requests include_usage and collects trailing usage chunk after finish_reason', () => {
  const streamIdx = serverSrc.indexOf("app.post('/api/agent/chat/stream'");
  assert.ok(streamIdx > 0);
  const streamBody = serverSrc.slice(streamIdx);
  assert.match(streamBody, /stream_options:\s*\{\s*include_usage:\s*true\s*\}/, 'standard streaming route must request stream_options.include_usage');
  assert.match(streamBody, /function foldRoundUsageIntoStream\(\)/, 'standard streaming route must fold per-round usage once without intra-round double counting');
  assert.match(streamBody, /if \(roundStreamDone \|\| \(finishReason && roundUsage\)\) break;/, 'reader loop must wait for trailing usage/[DONE] instead of breaking immediately on finish_reason');
  // callDeepSeek must also forward reasoning_tokens in returned usage
  const dsIdx = serverSrc.indexOf('tool_call_count: toolCallsInfo.length');
  assert.ok(dsIdx > 0);
  const dsSnippet = serverSrc.slice(dsIdx - 500, dsIdx + 100);
  assert.match(dsSnippet, /reasoning_tokens:/, 'callDeepSeek returned usage must preserve reasoning_tokens');
  assert.match(dsSnippet, /reasoning_included_in_completion:\s*true/);
});

test('frontend ai-agent.js fixes quota sync race, window_week_reset_at typo, and native dual-window card markup', () => {
  assert.ok(!agentSrc.includes('window_7d_reset_at'), 'stale typo window_7d_reset_at must be removed');
  assert.ok(agentSrc.includes("'window_week_reset_at'"), 'applyQuota should handle window_week_reset_at');
  assert.ok(agentSrc.includes('_quotaSeq'), 'fetchAiQuota/applyQuota must guard against stale out-of-order /quota responses');
  assert.ok(agentSrc.includes('if (reqSeq < (S._quotaSeq || 0)) return S.quota;'));
  assert.ok(agentSrc.includes('id="aiQuota5hWrap"') && agentSrc.includes('id="aiQuotaWeekWrap"'), 'dual-quota card should render both 5h and weekly meters natively');
  assert.ok(!agentSrc.includes('_barTrack.parentElement.insertBefore(_weekWrap'), 'legacy DOM injection hack for #aiQuotaWeekWrap should be removed');
});

test('photo preview info modal has no backdrop blur jump and overlay cannot get stuck semi-transparent', () => {
  // Check all #photoPreviewOverlay .pp-info-modal-content rules have no blur()
  const cssFiles = [
    { name: 'css/style.css', text: styleCss },
    { name: 'css/photo-preview.css', text: previewCss }
  ];
  for (const file of cssFiles) {
    const regex = /#photoPreviewOverlay\s+\.pp-info-modal-content[^{]*\{[^}]*\}/g;
    const matches = file.text.match(regex) || [];
    assert.ok(matches.length > 0, file.name + ' should style .pp-info-modal-content');
    for (const block of matches) {
      assert.doesNotMatch(block, /backdrop-filter:\s*blur\(/i, file.name + ' must not apply backdrop blur on .pp-info-modal-content: ' + block);
    }
  }
  // preview.js legacy pointer handlers bail when hotfix is installed and never start swipe-dismiss on modal
  const pdIdx = previewSrc.indexOf('d._cleanupPreview = _ppCleanupFn, d.addEventListener("pointerdown"');
  assert.ok(pdIdx > 0);
  const pdEnd = previewSrc.indexOf('d._ppBindViewportListeners = function()', pdIdx);
  const pdSection = previewSrc.slice(pdIdx, pdEnd > pdIdx ? pdEnd : pdIdx + 15000);
  const guards = (pdSection.match(/if \(window\.__xtjPhotoPreviewHotfixInstalled\) return;/g) || []).length;
  assert.equal(guards, 4, 'all 4 legacy pointer listeners must yield when preview-hotfix is installed');
  assert.ok(pdSection.includes('else if (a || r) e.stopPropagation();'), 'standalone pointerdown on modal backdrop must stop instead of falling through to swipe-dismiss');

  // preview-hotfix.js clears inline root.style.opacity on reset/close
  assert.ok(hotfixSrc.includes("root.style.opacity = '';"), 'hotfix must clear inline root.style.opacity');
});
