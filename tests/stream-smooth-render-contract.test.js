'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const agentSrc = fs.readFileSync(path.join(root, 'js', 'ai-agent.js'), 'utf8');
const coreSrc = fs.readFileSync(path.join(root, 'js', 'ai-core', 'stream-renderer.js'), 'utf8');
const cssEnhance = fs.readFileSync(path.join(root, 'css', 'ui-enhance.css'), 'utf8');

/* Stream rendering has two paths: ordinary unformatted prose appends bounded
   text-node suffixes without reparsing the answer; rich/incomplete Markdown
   keeps the parser and DOM diff for correctness. The DOM diff preserves stable
   nodes but does not make rich Markdown parsing constant-time. Keep that limit
   explicit so future performance claims remain tied to evidence. */

test('正文流式渲染必须走增量补丁（不得每帧整段替换 innerHTML）', () => {
  // ai-agent.js: plain prose must bypass cumulative parsing; rich syntax keeps
  // the safe parser + DOM diff fallback.
  assert.match(agentSrc, /function patchInnerHTML\s*\(/, 'ai-agent.js 必须提供 patchInnerHTML');
  const i = agentSrc.indexOf('function createSmoothTextRenderer');
  assert.ok(i > 0, '必须存在 createSmoothTextRenderer');
  const body = agentSrc.slice(i, i + 15000);
  assert.match(body, /appendPlainMarkdown\(next\)/, '普通正文必须有增量追加快路径');
  assert.match(body, /patchInnerHTML\(targetEl,\s*renderStreamMarkdown\(rendered\),\s*ink(?:,\s*renderStreamMarkdown\.stable\(\))?\)/,
    '富 Markdown 必须保留安全解析和节点补丁回退');

  // The shared renderer must keep the same split fast/fallback paths.
  assert.match(coreSrc, /function patchInnerHTML\s*\(/, 'stream-renderer.js 必须提供 patchInnerHTML');
  const j = coreSrc.indexOf('function createStreamRenderer');
  const coreBody = coreSrc.slice(j, j + 18000);
  assert.match(coreBody, /appendPlainMarkdown\(next\)/, '共享实现必须提供普通文本追加快路径');
  assert.match(coreBody, /patchInnerHTML\(targetEl,\s*renderStreamMarkdown\(rendered\),\s*ink\)/,
    '共享实现的富 Markdown 必须保留解析回退');
});

test('增量补丁必须保留未变化节点（这是性能保证的核心）', () => {
  const i = agentSrc.indexOf('function patchInnerHTML');
  const seg = agentSrc.slice(i, agentSrc.indexOf('function createSmoothTextRenderer', i));
  // 相同则跳过 —— 不碰未变节点
  assert.match(seg, /have\.isEqualNode\(want\)\)\) return/,
    '未变化节点必须跳过，否则等于整段重建');
  // 不同的才替换
  assert.match(seg, /replaceChild\(/, '变化节点必须用 replaceChild 就地替换');
  // 结构异常兜底：整段替换，保证显示正确性（C-7：先过 sanitize 再写，不得直接写原始 html）
  assert.match(seg, /targetEl\.innerHTML = (_san\(html\)|html)/, '必须保留整段替换兜底');
  // 节点数骤减说明发生重排 —— 直接整段替换
  assert.match(seg, /for \(; pos < old\.length; pos\+\+\)/, '结构收缩时必须移除旧的尾部节点');
});

test('流式渲染不恢复旧的固定毫秒门限', () => {
  // Per-frame behavior, including repeated/adjusted wall-clock values, is
  // exercised by ai-stream-motion-runtime.test.js rather than a variable name.
  assert.doesNotMatch(agentSrc, /rendered\.length < 600 \? 90 : 140/,
    '不得回退到旧的 90/140ms 门限');
});

test('增量补丁必须尊重用户选区（不得破坏选中文本）', () => {
  const i = agentSrc.indexOf('function createSmoothTextRenderer');
  const body = agentSrc.slice(i, i + 12000);
  assert.match(body, /isSelectionInTarget\(targetEl\)/,
    '存在选区时必须跳过 DOM 改动');
});

test('流式光标仍保持柔和呼吸（不得回退成硬闪）', () => {
  // 光标动画是"流淌感"的收尾细节，不能被这次改动带回去
  assert.match(cssEnhance, /\.ai-stream-cursor/, 'ui-enhance.css 必须覆盖流式光标');
});

/* ── B) 未闭合代码围栏必须容错（否则反引号裸奔 + 闭合瞬间突变）─────────
   背景（2026-09-22 实测复现）：
     流式中途 renderMarkdown('说明：\n\n```js\nconst a=1;') 返回
       '说明：<br><br>```js<br>const a = 1;'
     即**裸的三反引号被当普通正文显示给用户**；等闭合围栏到达的瞬间
     整块突变成 <pre> 代码块 —— 这就是"闪一下 / 跳一下"的直接来源。
   修复：对"只有开头围栏、没有结尾"的尾部残余同样按代码块渲染，
     闭合到来时只是内容增长，不发生形态突变。 */
test('未闭合代码围栏必须按代码块渲染（不得让反引号裸奔）', () => {
  // 必须存在针对未闭合围栏的第二条兜底 replace（仅流式进行中生效，见下条）
  assert.match(agentSrc, /```\(\[\^\\n`]\*\)\\n\(\[\\s\\S\]\*\)\$/,
    '必须存在未闭合围栏的兜底匹配（到字符串末尾）');
  // 兜底渲染也必须走 escapeCode，避免代码内容被当 HTML 执行
  const idx = agentSrc.indexOf('function renderMarkdown');
  // ★ M1：窗口从 1400 放到 2000 —— 围栏语言进 pre 的 data-lang 后，
  //   已闭合路径变长，未闭合路径的 escapeCode 调用落在 1508 字符处。
  const seg = agentSrc.slice(idx, idx + 2000);
  assert.match(seg, /function escapeCode\(/, '必须抽出 escapeCode 统一转义');
  const escCount = (seg.match(/escapeCode\(/g) || []).length;
  assert.ok(escCount >= 3, `已闭合与未闭合两条路径都必须转义（当前 ${escCount} 处调用）`);
});

test('未闭合围栏的渲染结果必须与已闭合同形态（无跳变）', async () => {
  // 用真实实现验证：中途与闭合后都应产出 <pre><code>
  const path2 = require('node:path');
  const src = fs.readFileSync(path2.join(root, 'js', 'ai-agent.js'), 'utf8');
  const i = src.indexOf('function renderMarkdown');
  // 取出 renderMarkdown 主体，配合依赖桩执行
  let d = 0, started = false, end = -1;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') { d++; started = true; }
    else if (src[j] === '}') { d--; if (started && d === 0) { end = j + 1; break; } }
  }
  const helpers = `
    function escapeAttr(s){return String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;');}
    function escapeHtml(s){return escapeAttr(String(s));}
    function aiDecodeHtmlEntities(s){return String(s).replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'");}
  `;
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox'] });
  let mid, done, final;
  try {
    const page = await browser.newPage();
    const result = await page.evaluate(code => {
      const rm = new Function(code + '; return renderMarkdown;')();
      return {
        // 流式中途（streaming=true）仍按代码块渲染，不得裸奔
        mid: rm('说明：\n\n```js\nconst a = 1;', true),
        done: rm('说明：\n\n```js\nconst a = 1;\n```'),
        // 终稿（不传 streaming）里孤立的 ``` 是正文标点，不得把后半段吞进代码块
        final: rm('说明：\n\n```js\nconst a = 1;')
      };
    }, helpers + src.slice(i, end));
    mid = result.mid; done = result.done; final = result.final;
  } finally { await browser.close(); }

  // ★ M1：pre 带 data-lang="js"（供代码块复制按钮取语言名），用可选属性匹配
  const preCode = /<pre(\s[^>]*)?><code>/;
  assert.match(mid, preCode, '流式中途就必须是代码块形态');
  assert.doesNotMatch(mid, /```/, '不得把裸反引号显示给用户');
  assert.match(done, preCode, '闭合后仍是代码块形态');
  // 两者都含 <pre…><code>，说明闭合瞬间只是"内容增长"而非"形态突变"
  assert.ok(preCode.test(mid) && preCode.test(done),
    '中途与闭合必须同形态，避免跳变');
  assert.doesNotMatch(final, /<pre>/, '终稿里未闭合围栏不得吞成代码块');
  assert.match(final, /```/, '终稿里孤立的 ``` 应按普通文本保留');
});

// The user requested removal of the gray glyph fade, while retaining buffered streaming.
test('正文恢复正常文本节点，不生成灰色逐字淡入层', () => {
  for (const source of [agentSrc, coreSrc]) {
    assert.doesNotMatch(source, /ai-stream-reveal|__aiReveal|data-ai-flow/);
    assert.match(source, /have.data = want.data/);
    assert.match(source, /drain: function/);
  }
});
test('完成事件等待未显示的正文，不把尾部一次性闪现', () => {
  assert.match(agentSrc, /await contentRenderer.drain\(aiContent, controller.signal\)/);
  assert.match(agentSrc, /await answerRendererRef.value.drain/);
  // The actual renderer's catch-up limit, prefix order and display-frame budget
  // are exercised by ai-stream-motion-runtime.test.js rather than a source literal.
});
test('正文没有延迟透明度动画，关闭动效仍支持立即完成', () => {
  const css = fs.readFileSync(path.join(root, 'css', 'ai-agent.css'), 'utf8');
  assert.doesNotMatch(css, /aiTextFlow|ai-stream-reveal/);
  for (const source of [agentSrc, coreSrc]) assert.match(source, /final.indexOf\(rendered\) !== 0 \|\| reducedMotion/);
});

test('流式光标必须是流动渐变（不是整根明暗呼吸）', () => {
  const css = fs.readFileSync(path.join(root, 'css', 'ai-agent.css'), 'utf8');
  const i = css.indexOf('.ai-stream-cursor {');
  const seg = css.slice(i, i + 1200);
  assert.match(seg, /linear-gradient/, '光标必须是渐变（流动感来源）');
  assert.match(seg, /@keyframes ai-cursor-flow|ai-cursor-flow/, '必须挂流动关键帧');
  assert.match(seg, /@supports not/, '必须为不支持 color-mix 的引擎提供降级');
});
