'use strict';
// 2026-12-01 四个问题回归测试：
// 1. 聊天记录加载：/chat/history 超时放宽 + 2 次静默重试，减少「一直转圈→加载失败」。
// 2. 站内工具 inspect_site_content：兼容 /share/photos|posts/<UUID>（带横线或 32 位 hex），
//    不再因「只认 60+ 字符加密 token」而把站内 UUID 判成非法链接反复重试。
// 3. 「重试这一步」按钮去掉胶囊：CSS 用专属 class 精准命中真实 DOM（错误 div 的兄弟节点），
//    改为无底色/无边框/方角的文字链接；「重新加载聊天记录」同样去 999px 胶囊。
// 4. 深色跟随系统：顶层 color-scheme + 忽略旧版本残留 light，手机深色时自动 dark。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

const eco = read('render-api/ai-site-ecosystem.js');
const tools = read('render-api/ai-agent-tools.js');
const agent = read('js/ai-agent.js');
const css = read('css/ai-agent.css');
const styleCss = read('css/style.css');
const theme = read('js/theme-toggle.js');
const html = read('index.html');

// ---------- 1. 聊天记录加载 ----------
test('1a. loadHistory 首次超时放宽到 16s，且有 2 次静默重试', () => {
  const seg = agent.slice(agent.indexOf('async function loadHistory'), agent.indexOf('async function loadHistory') + 3200);
  assert.match(seg, /timeoutMs:\s*16000/, '首次请求超时未放宽到 16s');
  assert.match(seg, /timeoutMs:\s*18000/, '重试超时未放宽到 18s');
  assert.match(seg, /attempt\s*<\s*2/, '未做 2 次静默重试');
});

// ---------- 2. inspect_site_content 容错 ----------
test('2a. 新增 normalizeUuid：带横线 UUID 与 32 位 hex 都规范化', () => {
  assert.match(eco, /function normalizeUuid\(/, '缺少 normalizeUuid');
  assert.match(eco, /\^\?\[0-9a-f\]\{32\}\$|\^\[0-9a-f\]\{32\}\$/i, '未兼容 32 位无横线 hex');
});

test('2b. parseSiteShareUrl 兼容 /share/photos|posts/<UUID>', () => {
  assert.match(eco, /share\\\/\(photos\|posts\)\\\/\(\[0-9a-f-\]\{32,36\}\)/,
    'parseSiteShareUrl 未增加站内对象 id 形态');
  assert.match(eco, /kind:\s*idMatch\[1\]\.toLowerCase\(\)\s*===\s*'photos'\s*\?\s*'photo'\s*:\s*'post'/,
    '未按 photos/posts 映射到正确 kind');
});

test('2c. inspectSiteContent 用 normalizeUuid 规范化 id 后再校验', () => {
  assert.match(eco, /id\s*=\s*normalizeUuid\(id\)\s*\|\|\s*id/, '未在读库前规范化 id');
});

test('2d. tool schema 引导优先用 kind+id 直读，别拼 /share 路径', () => {
  assert.match(tools, /优先用 kind\+id 直读/, 'schema 未引导 kind+id');
  assert.match(tools, /不要把搜索结果的 UUID 拼成 \/share/, 'schema 未警示误拼 URL');
});

// 直接调用真实导出的 parseSiteShareUrl，锁住生产代码而不是重写一份逻辑。
const realParse = require(path.join(root, 'render-api/ai-site-ecosystem.js')).parseSiteShareUrl;
test('2e. 站内照片 UUID（截图里的 e70513f1…）能解析成 photo，不再失败重试', () => {
  const U = 'e70513f1-0304-4473-b8f2-95315a02cce0';
  const H32 = U.replace(/-/g, '');
  assert.equal(H32.length, 32, '用例里的 32 位 hex 长度不对');
  const p1 = realParse('/share/photos/' + U);
  assert.equal(p1 && p1.kind, 'photo', '带横线 UUID 未解析成 photo');
  assert.equal(p1 && p1.id, U);
  assert.equal(realParse('https://xtj.onrender.com/share/photos/' + U).kind, 'photo', '完整 URL 形态未解析');
  const p2 = realParse('/share/photos/' + H32);
  assert.equal(p2 && p2.kind, 'photo', '32 位无横线 hex 也应可解析');
  assert.equal(p2 && p2.id, U, '32 位 hex 应规范化成带横线 UUID');
  assert.equal(realParse('/share/posts/' + U).kind, 'share_post', '旧分享帖形态不应被破坏');
  assert.equal(realParse('https://example.com/page'), null, '外部链接不应误判为站内');
  assert.equal(realParse('https://xtj.onrender.com/share/photos/' + 'A'.repeat(80)).kind, 'share_photos', '加密分享 token 仍应走原分支');
});

// ---------- 3. 去胶囊 ----------
test('3a. 重试按钮加专属 class，CSS 用兄弟节点选择器精准命中并去圆角底色', () => {
  assert.match(agent, /class:'ai-msg-act ai-tool-step-retry'/, 'JS 未给重试按钮加专属 class');
  assert.match(css, /\.ai-tool-inline-result > button\.ai-tool-step-retry/, 'CSS 未命中真实 DOM（card 直接子元素）');
  assert.match(css, /border-radius:\s*0\s*!important/, '重试按钮仍有圆角');
  assert.match(css, /background:\s*none\s*!important/, '重试按钮仍有底色');
});

test('3b. 重新加载聊天记录按钮去掉 999px 胶囊', () => {
  const seg = css.slice(css.indexOf('.ai-history-retry {'), css.indexOf('.ai-history-retry {') + 700);
  assert.doesNotMatch(seg, /border-radius:\s*999px/, 'ai-history-retry 仍是胶囊');
  assert.match(seg, /border-radius:\s*0/, 'ai-history-retry 未改为方角');
  assert.match(seg, /background:\s*none/, 'ai-history-retry 仍有白底');
});

// ---------- 4. 深色跟随系统 ----------
test('4a. 顶层 color-scheme 由 data-theme 驱动（消除浏览器自动反色混搭）', () => {
  assert.match(styleCss, /:root\s*\{\s*color-scheme:\s*light;?\s*\}/, '缺静态 color-scheme 兜底');
  assert.match(styleCss, /:root\[data-theme="dark"\]\s*\{\s*color-scheme:\s*dark;?\s*\}/, '深色 color-scheme 未声明');
  assert.match(theme, /style\.setProperty\('color-scheme', theme\)/, 'theme-toggle 未同步 color-scheme');
});

test('4b. 首屏脚本忽略残留 light，只有 explicit 才沿用手动偏好', () => {
  assert.match(html, /xtj_theme_explicit/, '首屏脚本未使用 explicit 标记');
  assert.match(html, /var explicit = localStorage\.getItem\(explicitKey\) === '1'/, '首屏未按 explicit 判定');
  assert.doesNotMatch(html, /localStorage\.setItem\(storageKey, legacyTheme\)/, '首屏仍在迁移残留 legacy 值');
});

test('4c. persistTheme 只在用户主动选择时写 explicit 标记', () => {
  assert.match(theme, /localStorage\.setItem\(EXPLICIT_KEY, '1'\)/, 'persistTheme 未写 explicit 标记');
  assert.match(theme, /if \(resolveThemeMode\(\) === 'system'\) applyThemeMode\('system'\)/,
    '系统主题变化监听不应误记 explicit');
});

test('4d. 逻辑模拟：手机深色 + 残留 light → dark；主动选 light → light', () => {
  function boot(store, sysDark) {
    const explicit = store['xtj_theme_explicit'] === '1';
    const stored = explicit ? store['xtj_theme'] : null;
    const mode = (stored === 'light' || stored === 'dark' || stored === 'system') ? stored : 'system';
    return mode === 'system' ? (sysDark ? 'dark' : 'light') : mode;
  }
  assert.equal(boot({}, true), 'dark', '首次访问手机深色应跟随 dark');
  assert.equal(boot({ xtj_theme: 'light' }, true), 'dark', '残留 light 不应锁死不跟随');
  assert.equal(boot({ xtj_theme: 'light', xtj_theme_explicit: '1' }, true), 'light', '用户主动选 light 应被尊重');
  assert.equal(boot({ xtj_theme: 'dark', xtj_theme_explicit: '1' }, false), 'dark', '用户主动选 dark 应被尊重');
  assert.equal(boot({}, false), 'light', '首次访问手机浅色应为 light');
});
