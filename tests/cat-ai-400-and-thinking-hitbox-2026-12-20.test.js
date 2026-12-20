'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');

const ROOT = path.join(__dirname, '..');
const serverSrc = fs.readFileSync(path.join(ROOT, 'render-api', 'server.js'), 'utf8');
const aiAgentSrc = fs.readFileSync(path.join(ROOT, 'js', 'ai-agent.js'), 'utf8');
const coreUtilsSrc = fs.readFileSync(path.join(ROOT, 'js', 'core-utils.js'), 'utf8');
const aiAgentCss = fs.readFileSync(path.join(ROOT, 'css', 'ai-agent.css'), 'utf8');
const aiFeaturesCss = fs.readFileSync(path.join(ROOT, 'css', 'ai-assistant-features.css'), 'utf8');
const uiShellCss = fs.readFileSync(path.join(ROOT, 'css', 'ui-shell.css'), 'utf8');

function extractFn(src, signature) {
  const start = src.indexOf(signature);
  assert.ok(start > -1, '未找到函数：' + signature);
  let i = src.indexOf('{', start);
  let depth = 0;
  for (; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error('函数体未配平：' + signature);
}

function loadCallDeepSeekViaResponses(fetchImpl) {
  const start = serverSrc.indexOf('async function callDeepSeekViaResponses(');
  const end = serverSrc.indexOf('\nasync function ', start + 10);
  const modelFacingToolResultSource = extractFn(serverSrc, 'function modelFacingToolResult(');
  const ctx = {
    deepSeekPricing: require('../render-api/deepseek-pricing'),
    fetch: fetchImpl,
    AbortController,
    TextDecoder,
    Response,
    setTimeout,
    clearTimeout,
    aiTaskPolicy: require('../render-api/ai-task-policy'),
    responsesContext: require('../render-api/responses-context'),
    console: { log() {}, warn() {}, error() {} },
    DEEPSEEK_API_KEY: 'test-key',
    DEEPSEEK_RESPONSES_URL: 'https://test.invalid/responses',
    DEEPSEEK_RESPONSES_MODEL: 'deepseek-flash',
    DEBUG_PROVIDER: false,
    DEBUG_PROVIDER_ALWAYS: false,
    getPreferredDeepSeekModel: (m) => m,
    executeToolCall: async () => ({ ok: true }),
    finalReplyContainsInternalProtocolGlobal: () => false,
    looksLikeToolArgsFragment: () => false,
    responsesUsageToInternal: () => ({ prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 })
  };
  vm.createContext(ctx);
  vm.runInContext(
    modelFacingToolResultSource + '\n' + serverSrc.slice(start, end) + '\nglobalThis.call = callDeepSeekViaResponses;',
    ctx
  );
  return ctx.call;
}

function loadCallDeepSeek(fetchImpl) {
  const start = serverSrc.indexOf('async function callDeepSeek(messages, options) {');
  assert.ok(start > -1, '未找到 callDeepSeek');
  const end = serverSrc.indexOf('\nasync function ', start + 10);
  const fnSrc = serverSrc.slice(start, end);
  const ctx = {
    process: { env: {} },
    deepSeekPricing: require('../render-api/deepseek-pricing'),
    fetch: fetchImpl,
    AbortController,
    DOMException,
    TextDecoder,
    Response,
    setTimeout,
    clearTimeout,
    aiTaskPolicy: require('../render-api/ai-task-policy'),
    console: { log() {}, warn() {}, error() {} },
    DEEPSEEK_API_KEY: 'test-key',
    DEEPSEEK_API_URL: 'https://test.invalid/chat/completions',
    DEEPSEEK_MODEL: 'deepseek-chat',
    DEEPSEEK_MODEL_REASONER: 'deepseek-reasoner',
    DEEPSEEK_TIMEOUT_MS: 30000,
    DEEPSEEK_INPUT_PRICE_PER_1M: 1,
    DEEPSEEK_OUTPUT_PRICE_PER_1M: 2,
    DEEPSEEK_CACHE_HIT_PRICE_PER_1M: 0.02,
    DEEPSEEK_CURRENCY: 'CNY',
    DEBUG_PROVIDER: false,
    DEBUG_PROVIDER_ALWAYS: false,
    isResponsesApiModel: () => false,
    getPreferredDeepSeekModel: (m) => m,
    normalizeDeepSeekUsageModel: (m, fb) => m || fb,
    executeToolCall: async () => ({ ok: true }),
    modelFacingToolResult: (r) => (r ? JSON.stringify(r) : '{}'),
    logProviderErrorDetail: () => {}
  };
  vm.createContext(ctx);
  vm.runInContext(fnSrc + '\nglobalThis.call = callDeepSeek;', ctx);
  return ctx.call;
}

function sseResponse(events) {
  return new Response(events.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join(''), {
    headers: { 'content-type': 'text/event-stream' }
  });
}

test('Responses API 合并连续同角色消息、将尾部系统指引前移到最后一条 user 之前，且不下发不受支持的 stream_options', async () => {
  let captured = null;
  const call = loadCallDeepSeekViaResponses(async (_url, init) => {
    captured = JSON.parse(init.body);
    return sseResponse([
      { type: 'response.output_text.delta', delta: '任务模式是帮你分步骤执行工具任务。' },
      { type: 'response.completed', response: { output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '任务模式是帮你分步骤执行工具任务。' }] }] } }
    ]);
  });

  const result = await call([
    { role: 'system', content: 'CORE_PROMPT' },
    { role: 'system', content: 'MEMORY_BLOCK' },
    { role: 'user', content: '前一个问题' },
    { role: 'assistant', content: '01:54 正常回复' },
    { role: 'assistant', content: '16:55 自主回复' },
    { role: 'user', content: '任务模式是什么东西？' },
    { role: 'user', content: '任务模式是什么东西？' },
    { role: 'system', content: '【当前时间】北京时间：2026-12-20 17:10' }
  ], {
    thinking_mode: 'off',
    onContentChunk() {}
  });

  assert.equal(result.content, '任务模式是帮你分步骤执行工具任务。');
  assert.equal(captured.instructions, 'CORE_PROMPT');
  assert.equal('stream_options' in captured, false, '/responses 不应下发 stream_options');
  assert.deepEqual(
    captured.input.map((x) => x.role),
    ['system', 'user', 'assistant', 'system', 'user'],
    '尾部 system 应挪到最后一条 user 前，连续 assistant/重复 user 应合并去重，且 input 必须以 user 结尾'
  );
  assert.equal(captured.input[0].content, 'MEMORY_BLOCK');
  assert.equal(captured.input[2].content, '01:54 正常回复\n\n16:55 自主回复');
  assert.equal(captured.input[3].content, '【当前时间】北京时间：2026-12-20 17:10');
  assert.equal(captured.input[4].content, '任务模式是什么东西？');
});

test('Responses API 遇到 400 Content Exists Risk 时按合规拒答收尾而非抛出参数被拒绝', async () => {
  let refusedText = '';
  let attempts = 0;
  const call = loadCallDeepSeekViaResponses(async () => {
    attempts++;
    return new Response(JSON.stringify({ error: { message: 'Content Exists Risk', type: 'invalid_request_error' } }), { status: 400 });
  });

  const res = await call([{ role: 'user', content: '测试安全拦截' }], {
    thinking_mode: 'off',
    safety_check: true,
    onRefusal(txt) { refusedText = txt; }
  });

  assert.equal(attempts, 1);
  assert.equal(res.refused, true);
  assert.equal(res.content, '抱歉，我无法回答这个问题。');
  assert.equal(refusedText, '抱歉，我无法回答这个问题。');
});

test('Responses API 首轮通用 400 依次剥离扩展字段、system-in-input 与 tools 降级重试，成功返回回答', async () => {
  const bodies = [];
  const tools = [{ type: 'function', function: { name: 'lookup', parameters: { type: 'object', properties: {} } } }];
  const call = loadCallDeepSeekViaResponses(async (_url, init) => {
    const body = JSON.parse(init.body);
    bodies.push(body);
    if (bodies.length <= 3) {
      return new Response(JSON.stringify({ error: { message: 'invalid request parameter' } }), { status: 400 });
    }
    return new Response(JSON.stringify({
      output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '降级成功回答' }] }]
    }));
  });

  const res = await call([
    { role: 'system', content: 'CORE' },
    { role: 'system', content: 'EXTRA_SYS' },
    { role: 'user', content: '你好' }
  ], {
    thinking_mode: 'off',
    tools,
    safety_check: true,
    title_enabled: true
  });

  assert.equal(res.content, '降级成功回答');
  assert.equal(bodies.length, 4);
  assert.ok(bodies[0].safety_check && bodies[0].title, '第 1 次携带 safety_check 和 title');
  assert.equal(bodies[1].safety_check, undefined, '第 2 次剥离 safety_check');
  assert.equal(bodies[1].title, undefined, '第 2 次剥离 title');
  assert.equal(bodies[2].input.some((x) => x.role === 'system'), false, '第 3 次将 input 中 system 合并回 instructions');
  assert.match(bodies[2].instructions, /CORE[\s\S]*EXTRA_SYS/);
  assert.equal(bodies[3].tools, undefined, '第 4 次首轮兜底剥离 tools');
});

test('Chat Completions callDeepSeek 合并连续 assistant 并去重连续相同 user', async () => {
  let captured = null;
  const call = loadCallDeepSeek(async (_url, init) => {
    captured = JSON.parse(init.body);
    return new Response(JSON.stringify({
      choices: [{ message: { role: 'assistant', content: '好的' } }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
    }));
  });

  await call([
    { role: 'system', content: 'SYS' },
    { role: 'assistant', content: 'A1' },
    { role: 'assistant', content: 'A2' },
    { role: 'user', content: '重复问题' },
    { role: 'user', content: '重复问题' }
  ], { thinking_mode: 'off' });

  assert.deepEqual(captured.messages.map((m) => m.role), ['system', 'assistant', 'user']);
  assert.equal(captured.messages[1].content, 'A1\n\nA2');
  assert.equal(captured.messages[2].content, '重复问题');
});

test('AI_TOOLS 与 ai-agent-tools 所有 array JSON Schema 均包含合法 items（无裸二维数组）', () => {
  const aiToolsStart = serverSrc.indexOf('const AI_TOOLS = [');
  const aiToolsEnd = serverSrc.indexOf('\n];', aiToolsStart);
  assert.ok(aiToolsStart > -1 && aiToolsEnd > aiToolsStart, '未找到 AI_TOOLS 定义');
  const ctx = {};
  vm.createContext(ctx);
  const aiTools = vm.runInContext('(' + serverSrc.slice(aiToolsStart + 'const AI_TOOLS = '.length, aiToolsEnd + 2) + ')', ctx);
  const agentToolsMod = require('../render-api/ai-agent-tools');
  const allTools = aiTools.concat(agentToolsMod.AI_AGENT_TOOLS || []);

  function checkSchema(schema, pathStr) {
    if (!schema || typeof schema !== 'object') return;
    if (schema.type === 'array') {
      assert.ok(schema.items && typeof schema.items === 'object', pathStr + ' 缺少 items 定义');
      checkSchema(schema.items, pathStr + '.items');
    }
    if (schema.properties && typeof schema.properties === 'object') {
      for (const k of Object.keys(schema.properties)) {
        checkSchema(schema.properties[k], pathStr + '.' + k);
      }
    }
    if (Array.isArray(schema.anyOf)) {
      schema.anyOf.forEach((sub, idx) => checkSchema(sub, pathStr + '.anyOf[' + idx + ']'));
    }
  }

  for (const t of allTools) {
    const fn = t && t.function;
    if (!fn || !fn.parameters) continue;
    checkSchema(fn.parameters, fn.name);
  }
});

test('前端 buildAiConversationHistory 去重同文案失败重发，同时保留不同追问和已有部分回复的轮次', () => {
  const fnSrc = extractFn(aiAgentSrc, 'function buildAiConversationHistory(');
  const S = { messages: [] };
  const ctx = {
    S,
    CONTEXT_LIMIT_NORMAL: 30,
    MSG_MAX_CHARS_NORMAL: 8000,
    HISTORY_TOTAL_CHARS_MAX: 200000,
    stripAttachmentContextBlock: (s) => String(s || ''),
    stripAiHistoryAttachmentData: (s) => String(s || ''),
    extractAiMessageTextForHistory: (m) => String((m && m.content) || ''),
    isAiTextDocAttachment: () => false
  };
  vm.createContext(ctx);
  vm.runInContext(fnSrc + '\nglobalThis.buildHistory = buildAiConversationHistory;', ctx);

  // 1) 同文案失败重发：跳过上一条未获回复的同文案失败消息
  const curRetry = { role: 'user', content: '任务模式是什么东西？' };
  S.messages = [
    { role: 'user', content: '第一问' },
    { role: 'assistant', content: '第一答' },
    { role: 'user', content: '部分中断问', interrupted: true },
    { role: 'assistant', content: '部分中断答', interrupted: true },
    { role: 'user', content: '任务模式是什么东西？', interrupted: true },
    curRetry
  ];

  const histRetry = JSON.parse(JSON.stringify(ctx.buildHistory(20, 4000, curRetry, [], false)));
  assert.deepEqual(
    histRetry.map((m) => [m.role, m.content]),
    [
      ['user', '第一问'],
      ['assistant', '第一答'],
      ['user', '部分中断问'],
      ['assistant', '部分中断答']
    ]
  );

  // 2) 不同追问：保留之前未获回复的中断问题
  const curFollowup = { role: 'user', content: '接着回答这个' };
  S.messages = [
    { role: 'user', content: '连接断开前的问题', interrupted: true },
    curFollowup
  ];
  const histFollowup = JSON.parse(JSON.stringify(ctx.buildHistory(20, 4000, curFollowup, [], false)));
  assert.deepEqual(
    histFollowup.map((m) => [m.role, m.content]),
    [['user', '连接断开前的问题']]
  );
});

test('CSS 与 core-utils 静态契约：.ai-thinking-toggle / .ai-menu-close / .ai-chat-del-btn 不得为 static 导致触感覆盖层逃逸', () => {
  const toggleRuleIdx = aiAgentCss.indexOf('.ai-chat-root .ai-thinking .ai-thinking-toggle {');
  assert.ok(toggleRuleIdx > -1);
  const toggleRule = aiAgentCss.slice(toggleRuleIdx, aiAgentCss.indexOf('}', toggleRuleIdx) + 1);
  assert.match(toggleRule, /position:\s*relative\s*!important/);
  assert.match(toggleRule, /align-self:\s*flex-start\s*!important/);

  const closeIdx = aiFeaturesCss.indexOf('#panelAiChat #aiPlusPanelShell .ai-menu-heading .ai-menu-close {');
  assert.ok(closeIdx > -1);
  const closeRule = aiFeaturesCss.slice(closeIdx, aiFeaturesCss.indexOf('}', closeIdx) + 1);
  assert.doesNotMatch(closeRule, /position:\s*static/);
  assert.match(closeRule, /position:\s*relative/);

  const delIdx = uiShellCss.indexOf('#aiChatRoot > .ai-chat-more-menu .ai-chat-del-btn {');
  assert.ok(delIdx > -1);
  const delRule = uiShellCss.slice(delIdx, uiShellCss.indexOf('}', delIdx) + 1);
  assert.doesNotMatch(delRule, /position:\s*static/);
  assert.match(delRule, /position:\s*relative/);

  assert.match(coreUtilsSrc, /function ensureHapticHostPositioned\(/);
});

test('真实无头浏览器（模拟 iPhone Safari ios-switch 触感模式）：点击/长按思考回复正文不再误触展开思考过程，只有点「已思考」才展开', async (t) => {
  let playwright;
  try {
    playwright = require('playwright');
  } catch (_) {
    t.skip('playwright 未安装');
    return;
  }
  const executablePath = process.env.CHROMIUM_PATH || undefined;
  const server = http.createServer((req, res) => {
    const cleanUrl = String(req.url || '/').split('?')[0];
    if (cleanUrl === '/test-page') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <link rel="stylesheet" href="/css/ai-agent.css" />
  <link rel="stylesheet" href="/css/ai-assistant-features.css" />
  <link rel="stylesheet" href="/css/ui-shell.css" />
  <style>
    body { margin: 0; padding: 16px; background: #fff; font-family: sans-serif; }
    #panelAiChat { position: relative; display: block; width: 358px; }
    #aiChatRoot { position: relative; }
    .ai-chat-messages { display: flex; flex-direction: column; gap: 12px; }
  </style>
</head>
<body>
  <div id="panelAiChat" class="active">
    <div id="aiChatRoot" class="ai-chat-root">
      <div class="ai-chat-messages" id="aiChatMessagesArea">
        <div class="ai-msg assistant" id="testMsg">
          <div class="ai-thinking" id="testThinking">
            <button type="button" class="ai-thinking-toggle" id="testToggle" aria-expanded="false">
              <span class="ai-thinking-label">已思考 3s</span>
              <span class="ai-thinking-caret" aria-hidden="true">▾</span>
            </button>
            <div class="ai-thinking-panel">
              <div class="ai-thinking-body">这是模型的内部思考过程内容，用来验证只有点击已思考按钮时才会展开或收起。</div>
            </div>
          </div>
          <div class="ai-msg-bubble" id="testBubble">这是 AI 的正式回答正文内容，点击或长按这里绝对不能展开思考过程，长按应当触发操作菜单。</div>
        </div>
        <button type="button" class="ai-msg-action" id="staticTestBtn" style="position:static">静态测试钮</button>
      </div>
    </div>
  </div>
  <script>
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: undefined });
  </script>
  <script src="/js/core-utils.js"></script>
  <script>
    var thinkingEl = document.getElementById('testThinking');
    var toggleEl = document.getElementById('testToggle');
    var bubbleEl = document.getElementById('testBubble');
    window.__toggleClicks = 0;
    window.__bubbleClicks = 0;
    window.__bubbleLongPressed = 0;
    toggleEl.addEventListener('click', function() {
      window.__toggleClicks++;
      var open = !thinkingEl.classList.contains('expanded');
      thinkingEl.classList.toggle('expanded', open);
      toggleEl.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    bubbleEl.addEventListener('click', function() {
      window.__bubbleClicks++;
    });
    var lpTimer = null;
    bubbleEl.addEventListener('pointerdown', function(ev) {
      if (ev.pointerType === 'touch' || ev.pointerType === 'mouse') {
        lpTimer = setTimeout(function() {
          lpTimer = null;
          window.__bubbleLongPressed++;
        }, 250);
      }
    });
    bubbleEl.addEventListener('pointerup', function() {
      if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; }
    });
  </script>
</body>
</html>`);
      return;
    }
    const rel = cleanUrl.replace(/^\/+/, '');
    const full = path.join(ROOT, rel);
    if (!full.startsWith(ROOT) || !fs.existsSync(full)) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    const ext = path.extname(full);
    const mime = ext === '.css' ? 'text/css; charset=utf-8' : 'application/javascript; charset=utf-8';
    res.writeHead(200, { 'Content-Type': mime });
    fs.createReadStream(full).pipe(res);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  let browser;
  try {
    browser = await playwright.chromium.launch({
      headless: true,
      executablePath,
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'
    });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${port}/test-page`, { waitUntil: 'networkidle' });
    await page.evaluate(() => { window.XTJHaptics.setEnabled(true); window.XTJHaptics.sync(); });

    const geometry = await page.evaluate(() => {
      const toggle = document.getElementById('testToggle');
      const overlay = toggle.querySelector('.xtj-haptic-overlay');
      const bubble = document.getElementById('testBubble');
      const staticBtn = document.getElementById('staticTestBtn');
      const tr = toggle.getBoundingClientRect();
      const or = overlay ? overlay.getBoundingClientRect() : null;
      const br = bubble.getBoundingClientRect();
      const hitAtBubble = document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2);
      const hitAtToggle = document.elementFromPoint(tr.left + tr.width / 2, tr.top + tr.height / 2);
      return {
        mode: window.XTJHaptics.mode(),
        togglePosition: getComputedStyle(toggle).position,
        hasOverlay: !!overlay,
        toggleRect: { x: tr.x, y: tr.y, w: tr.width, h: tr.height },
        overlayRect: or ? { x: or.x, y: or.y, w: or.width, h: or.height } : null,
        bubbleRect: { x: br.x, y: br.y, w: br.width, h: br.height },
        hitAtBubbleId: hitAtBubble ? (hitAtBubble.id || hitAtBubble.className) : '',
        hitAtToggleClass: hitAtToggle ? (hitAtToggle.className || hitAtToggle.id) : '',
        staticBtnPosAfterAttach: getComputedStyle(staticBtn).position,
        staticBtnHasPosAttr: staticBtn.getAttribute('data-xtj-haptic-pos')
      };
    });

    assert.equal(geometry.mode, 'ios-switch', '应进入 iPhone Safari ios-switch 触感模式');
    assert.equal(geometry.hasOverlay, true, '.ai-thinking-toggle 应挂载触感覆盖层');
    assert.equal(geometry.togglePosition, 'relative', '.ai-thinking-toggle 计算样式必须为 relative');
    assert.ok(Math.abs(geometry.overlayRect.h - geometry.toggleRect.h) <= 2, '触感覆盖层高度必须严格贴合按钮本身');
    assert.ok(Math.abs(geometry.overlayRect.w - geometry.toggleRect.w) <= 2, '触感覆盖层宽度必须严格贴合按钮本身');
    assert.ok(geometry.overlayRect.y + geometry.overlayRect.h <= geometry.bubbleRect.y + 1, '触感覆盖层绝不能覆盖正文气泡');
    assert.equal(geometry.hitAtBubbleId, 'testBubble', '正文中心命中目标必须是正文气泡本身');
    assert.equal(geometry.staticBtnPosAfterAttach, 'relative', '兜底逻辑应把显式 position:static 的宿主自动修正为 relative');
    assert.equal(geometry.staticBtnHasPosAttr, '1');

    // 1. 单击正文：绝不展开思考过程
    const bx = geometry.bubbleRect.x + geometry.bubbleRect.w / 2;
    const by = geometry.bubbleRect.y + geometry.bubbleRect.h / 2;
    await page.mouse.click(bx, by);
    const afterBubbleClick = await page.evaluate(() => ({
      expanded: document.getElementById('testThinking').classList.contains('expanded'),
      toggleClicks: window.__toggleClicks,
      bubbleClicks: window.__bubbleClicks
    }));
    assert.equal(afterBubbleClick.expanded, false, '单击正文不得展开思考过程');
    assert.equal(afterBubbleClick.toggleClicks, 0);
    assert.equal(afterBubbleClick.bubbleClicks, 1);

    // 2. 长按正文：触发正文长按菜单，绝不展开思考过程
    await page.mouse.move(bx, by);
    await page.mouse.down();
    await page.waitForTimeout(320);
    await page.mouse.up();
    const afterLongPress = await page.evaluate(() => ({
      expanded: document.getElementById('testThinking').classList.contains('expanded'),
      toggleClicks: window.__toggleClicks,
      bubbleLongPressed: window.__bubbleLongPressed
    }));
    assert.equal(afterLongPress.expanded, false, '长按正文不得展开思考过程');
    assert.equal(afterLongPress.toggleClicks, 0);
    assert.equal(afterLongPress.bubbleLongPressed, 1, '长按正文应正常触发长按回调');

    // 3. 点击「已思考 3s ▾」按钮：正常展开与收起思考过程
    const tx = geometry.toggleRect.x + geometry.toggleRect.w / 2;
    const ty = geometry.toggleRect.y + geometry.toggleRect.h / 2;
    await page.mouse.click(tx, ty);
    assert.equal(await page.evaluate(() => document.getElementById('testThinking').classList.contains('expanded')), true, '点击「已思考」应展开思考过程');
    await page.mouse.click(tx, ty);
    assert.equal(await page.evaluate(() => document.getElementById('testThinking').classList.contains('expanded')), false, '再次点击「已思考」应收起思考过程');

    // 4. 关闭触感开关时，兜底写入的内联 position 应自动清理
    await page.evaluate(() => { window.XTJHaptics.setEnabled(false); window.XTJHaptics.sync(); });
    const cleaned = await page.evaluate(() => {
      const btn = document.getElementById('staticTestBtn');
      return { attr: btn.getAttribute('data-xtj-haptic-pos'), inlinePos: btn.style.position };
    });
    assert.equal(cleaned.attr, null);
    assert.equal(cleaned.inlinePos, '');
  } finally {
    if (browser) await browser.close();
    server.close();
  }
});
