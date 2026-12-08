'use strict';
// 2026-11-22 两份 Gemini 审计报告合并修复的契约固化测试。
// 覆盖：Markdown XSS（控制字符/协议白名单/DSML 前置剥离/相邻 on* 收敛）、
//       transport DOMException 数字码放行、errors 分类（SyntaxError/504/Timeout）、
//       ai-quota 补齐 tokens_unlimited/window_week_remaining、
//       游客无限免费额度逻辑保持（不被本轮修复破坏）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

function loadAiCore(file) {
  const sandbox = { window: {}, console };
  sandbox.window.escapeHtml = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  // markdown-renderer 的 decodeHtmlEntities 依赖 document.createElement('textarea')
  sandbox.document = {
    createElement() {
      const el = {
        // textarea.innerHTML=... 后 .value 给出解码后的文本（RCDATA）
        set innerHTML(v) {
          el._v = String(v).replace(/&lt;/g, '<').replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
            .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
            .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(parseInt(d, 10)))
            .replace(/&amp;/g, '&');
        },
        get innerHTML() { return el._v || ''; },
        get value() { return el._v || ''; },
        set value(v) { el._v = v; },
        get textContent() { return el._v || ''; },
        set textContent(v) { el._v = v; }
      };
      return el;
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(read(file), sandbox, { filename: file });
  sandbox._Error = sandbox.Error; // 暴露沙箱内构造函数供 instanceof 断言
  return { core: sandbox.window.XtjAiCore, sandbox };
}

// ───────────────────────── Markdown XSS ─────────────────────────
test('Markdown.sanitize: javascript: 与协议相对 URL 被拦为 #', () => {
  const M = loadAiCore('js/ai-core/markdown-renderer.js').core.Markdown;
  assert.match(M.sanitize('<a href="javascript:alert(1)">x</a>'), /href="#"/);
  assert.match(M.sanitize('<a href="//evil.com/x">x</a>'), /href="#"/);
  assert.match(M.sanitize('<a href="data:text/html;base64,PHNjcmlwdD4=">x</a>'), /href="#"/);
});

test('Markdown.sanitize: C0/空白控制字符不能拆分出 javascript: 协议', () => {
  const M = loadAiCore('js/ai-core/markdown-renderer.js').core.Markdown;
  // 用制表/换行/控制字符拆分协议，剥离空白后仍应被识别并拦截
  const evil = '<a href="java\tscri\npt:alert(1)">x</a>';
  assert.doesNotMatch(M.sanitize(evil), /javascript:/i);
  assert.match(M.sanitize(evil), /href="#"/);
});

test('Markdown.sanitize: 相邻 on* 属性收敛，不留可用事件处理器', () => {
  const M = loadAiCore('js/ai-core/markdown-renderer.js').core.Markdown;
  const out = M.sanitize('<img src="x"style="width:1px"onerror=alert(1)>');
  assert.doesNotMatch(out, /onerror/i);
  assert.doesNotMatch(out, /onload/i);
});

test('Markdown.sanitize: DSML/tool_calls/reasoning 原文在前置阶段被剥离', () => {
  const M = loadAiCore('js/ai-core/markdown-renderer.js').core.Markdown;
  // 组A#1：sanitizeHtml 最前置剥离三类协议原文，防止拆分敏感标签绕过
  const dsml = M.sanitize('<|DSML|>invoke name="x"<|/DSML|>正文');
  assert.doesNotMatch(dsml, /DSML/i);
  assert.match(dsml, /正文/);
  const toolCalls = M.sanitize('{"tool_calls":[{"name":"x"}]}正文');
  assert.doesNotMatch(toolCalls, /tool_calls/i);
  const reasoning = M.sanitize('{"reasoning_content":"内部纠结"}正文');
  assert.doesNotMatch(reasoning, /reasoning_content/i);
});

test('Markdown.render 入口剥离 NUL/SOH 控制字符，不抛错', () => {
  const M = loadAiCore('js/ai-core/markdown-renderer.js').core.Markdown;
  const out = M.render('a\u0000\u0001b');
  assert.doesNotMatch(out, /[\u0000\u0001]/);
});

// ★ 跨组-1（等价恢复）：transport.js 已不在生产加载（index.html 未引用其脚本），
//   测它源码的两个契约改指仍在生产链路上的等价位置：
//   ① 数字码放行守卫现由 js/ai-core/errors.js 的 classify 承担（生产加载）；
//   ② SSE 空闲超时 + 断流前刷新残帧现由 js/ai-agent.js 内联读取器的看门狗与 EOF
//   冲刷承担；超时分类仍由 errors.classify 映射为 PROVIDER_TIMEOUT。
//   errors 的契约用例保留在下面。

test('errors: 原生 DOMException 数字码不被当作业务错误码放行', () => {
  const src = read('js/ai-core/errors.js');
  assert.match(src, /typeof err\.code === 'string'/,
    '必须只对字符串型业务错误码放行，放行数字码会绕过 classifyError');
  // 行为：DOMException 自带数字 code（如 NotFoundError 为 8），不得原样透传为业务码。
  const domErr = new DOMException('The object can not be found here.', 'NotFoundError');
  assert.equal(typeof domErr.code, 'number');
  const E = loadAiCore('js/ai-core/errors.js').core.Errors;
  const c = E.classify(domErr, {});
  assert.equal(typeof c.code, 'string');
  assert.notEqual(c.code, domErr.code);
});

test('inline reader: SSE idle 超时走 PROVIDER_TIMEOUT，断流前刷新残帧', () => {
  const agent = read('js/ai-agent.js');
  // 内联看门狗：每 5s 检查，超 idleThreshold 即 abort（等价于 transport 的 idleTimeoutMs）。
  assert.match(agent, /var _idleCheckTimer = setInterval\(function\(\) \{/, '内联读取器须有空闲看门狗');
  assert.match(agent, /var idleThreshold = _receivedAny \?/, '看门狗须按是否收到数据分档');
  // EOF 冲刷残帧：流结束时把 decoder 余量并进 buffer 再拆行（等价于 flushPendingEvent）。
  assert.match(agent, /buffer \+= decoder\.decode\(\);/, 'EOF 时须冲刷 decoder 余量');
  assert.match(agent, /if \(buffer && buffer\.charAt\(buffer\.length - 1\) !== '\\n'\) buffer \+= '\\n';/, 'EOF 残帧须补行分隔再解析');
  // 超时分类：TimeoutError / 504 映射为 PROVIDER_TIMEOUT（等价于 transport 的 idle 超时派发）。
  const E = loadAiCore('js/ai-core/errors.js').core.Errors;
  const timeoutErr = new Error('timeout');
  timeoutErr.name = 'TimeoutError';
  assert.equal(E.classify(timeoutErr, {}).code, 'PROVIDER_TIMEOUT');
  assert.equal(E.classify(new Error('x'), { httpStatus: 504 }).code, 'PROVIDER_TIMEOUT');
});

// ───────────────────────── 02 L1/L4 服务端聊天超时 ─────────────────────────
test('02 L1/L4: 默认 Flash 聊天流服务端上限 5 分钟，深研各阶段保持各自上限', () => {
  const server = read('render-api/server.js');
  // 聊天流（流式 /chat/stream 与非流式 /chat）显式传 total_timeout_ms: 300000。
  const streamIdx = server.indexOf('var responsesOptions = {');
  assert.ok(streamIdx >= 0, 'missing responsesOptions');
  assert.ok(server.slice(streamIdx, streamIdx + 800).includes('total_timeout_ms: 300000'),
    'stream responsesOptions 须收紧到 300000');
  const chatIdx = server.indexOf('var deepSeekOptions = {');
  assert.ok(chatIdx >= 0, 'missing deepSeekOptions');
  assert.ok(server.slice(chatIdx, chatIdx + 800).includes('total_timeout_ms: 300000'),
    '非流式 /chat deepSeekOptions 须收紧到 300000');
  // 共用函数按调用方 total_timeout_ms 夹取（60000~1800000），300000 原样通过。
  assert.match(server, /TOTAL_TIMEOUT_MS = Math\.min\(Math\.max\(Number\(options\.total_timeout_ms\), 60000\), 1800000\)/);
  // 深研保持：搜索 420000/180000、合成 600000；共用函数默认 1800000 不动。
  assert.match(server, /total_timeout_ms: deep \? 420000 : 180000/);
  assert.match(server, /total_timeout_ms: 600000/);
  assert.ok(server.includes('var TOTAL_TIMEOUT_MS = 1800000;'), 'callDeepSeekViaResponses 默认上限保持 1800000（深研依赖）');
});

// ───────────────────────── 04 M-22 相册视图 Dock 收缩 ─────────────────────────
test('04 M-22: pwAlbumContainer 接入 Dock 收缩监听，与 photoWallContainer 同款处理', () => {
  const feed = read('js/core-parts/05-feed-stats.js');
  assert.match(feed, /var scrollerIds = \[[^\]]*'pwAlbumContainer'[^\]]*\]/,
    'scrollerIds 须含 pwAlbumContainer');
  // 只加 scrollerIds 不够：handleScrollerScroll 先过 isDockScrollerActive，未知 id 直接 return；
  // 相册容器在照片墙内，走 ai 页签，与 photoWallContainer 同条件。
  assert.match(feed, /id === 'panelAi' \|\| id === 'photoWallContainer' \|\| id === 'pwAlbumContainer'/);
});

// ───────────────────────── 04 L-16 他人资料卡签名 ─────────────────────────
test('04 L-16: 资料卡有固定签名槽位，打开时先清空旧签名，服务端返回 signature', () => {
  const html = read('index.html');
  const modalIdx = html.indexOf('id="userProfileModal"');
  assert.ok(modalIdx >= 0, 'missing userProfileModal');
  const nameIdx = html.indexOf('id="upcName"', modalIdx);
  const sigIdx = html.indexOf('id="authorPostsSignature"', modalIdx);
  assert.ok(nameIdx >= 0 && sigIdx > nameIdx, '签名槽位须在 userProfileModal 内、upcName 之后');
  // 打开资料卡先清空签名槽位，防上一个用户的签名在新数据回来前残留。
  const profile = read('js/core-parts/03-profile-report-ai.js');
  const openIdx = profile.indexOf('window.openUserProfile = async function(userName)');
  assert.ok(openIdx >= 0, 'missing openUserProfile');
  const openBody = profile.slice(openIdx, profile.indexOf('window.upcSendMessage', openIdx));
  assert.match(openBody, /getElementById\('authorPostsSignature'\)/);
  assert.match(openBody, /upcSigEl\.textContent = ''/);
  // 服务端：/api/profile/posts/:userName 经 publicProfile 返回 signature（已有字段，无需迁移）。
  const settings = read('render-api/profile-settings.js');
  assert.match(settings, /signature: settings\.signature/);
  const authorPosts = read('render-api/author-posts.js');
  assert.match(authorPosts, /publicProfile\(settings\)/);
});

test('errors: SyntaxError -> INTERNAL_ERROR，不误判登录失效', () => {
  const { core, sandbox } = loadAiCore('js/ai-core/errors.js');
  const E = core.Errors;
  // 用沙箱内的 SyntaxError 构造，保证 instanceof 判定与源码同一 realm
  const syntaxErr = vm.runInContext("new SyntaxError(\"Unexpected token '<'\")", sandbox);
  const c = E.classify(syntaxErr, {});
  assert.equal(c.code, 'INTERNAL_ERROR');
});

test('errors: 504 与 timeout AbortError -> PROVIDER_TIMEOUT', () => {
  const E = loadAiCore('js/ai-core/errors.js').core.Errors;
  assert.equal(E.classify(new Error('x'), { httpStatus: 504 }).code, 'PROVIDER_TIMEOUT');
  assert.equal(E.classify(new Error('timeout'), { name: 'AbortError' }).code, 'PROVIDER_TIMEOUT');
});

// ───────────────────────── ai-quota 字段补齐 ─────────────────────────
test('ai-quota normalizeQuotaPayload 输出 tokens_unlimited / window_week_remaining', () => {
  const src = read('render-api/ai-quota.js');
  // 三条返回路径都要有这两个字段（正常返回 + !raw 兜底对象）
  assert.match(src, /tokens_unlimited:\s*tokensUnlimited/);
  assert.match(src, /window_week_remaining:[\s\S]*tokensUnlimited \? -1/);
});

// ───────────────────────── 游客额度红线不被破坏 ─────────────────────────
test('游客无限免费逻辑保持：三个入口仍有窗口内放行/跳过', () => {
  const server = read('render-api/server.js');
  // 每处放行都以 isGuest && guestAiPublicWindowOpen() 为条件
  const hits = (server.match(/ctx && ctx\.isGuest && guestAiPublicWindowOpen\(\)/g) || []).length;
  assert.ok(hits >= 3, `游客放行入口应 >=3 处，实际 ${hits}`);
  assert.match(server, /return \{ allowed: true, reason: null, quota: null \}/);
  assert.match(server, /tokens_unlimited: true, tokens_remaining: -1/);
});
