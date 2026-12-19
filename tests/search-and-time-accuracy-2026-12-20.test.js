'use strict';

// 2026-12-20 回归：搜索兜底与时间准确性。
//  - 凌晨（北京时间 00:00–08:00）服务器 UTC 日期比北京日期晚一天：搜索查询与时间提示都必须用北京时间。
//  - 必应云 IP 假页时，兜底源必须真的拿到条目才算成功；搜狗移动页 JSON 结果应被正确解析。
//  - 所有已启用 provider 都失败时不能写负缓存，避免随后 3 分钟重试全部命中空缓存。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const { buildSearchQuery, parseSogouMobileItems } = require('../render-api/search-providers');
const searchSrc = fs.readFileSync(path.join(ROOT, 'render-api', 'search-providers.js'), 'utf8');
const serverSrc = fs.readFileSync(path.join(ROOT, 'render-api', 'server.js'), 'utf8');

function beijingDateLabel(d) {
  const parts = {};
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'numeric', day: 'numeric' })
    .formatToParts(d).forEach(p => { parts[p.type] = p.value; });
  return parts.year + '年' + Number(parts.month) + '月' + Number(parts.day) + '日';
}

test('buildSearchQuery 追加的是北京时间日期，不再使用服务器 UTC 本地日期', () => {
  const now = new Date();
  const built = buildSearchQuery('今天有什么新闻');
  assert.ok(built.includes(beijingDateLabel(now)), '查询日期应为北京时间: ' + built);
  assert.match(searchSrc, /function shanghaiDateLabel\(at\)/);
  assert.match(searchSrc, /timeZone: 'Asia\/Shanghai'/);
});

test('必应假页时搜狗移动结果页 JSON 条目可解析（含标题/链接/摘要/日期）', () => {
  const html = '<html><script type="application/json">' + JSON.stringify({
    url: 'https://www.weather.com.cn/weather/101230101.shtml',
    title: '<em>福州天气</em>预报,福州7天天气预报',
    content: '<em>福州</em>城区 今天 小雨 13℃',
    showSiteAndDate: { showName: '天气网', time: '2026-12-20' }
  }) + '</script><a href="https://example.com/">QQ浏览器内打开</a></html>';
  const items = parseSogouMobileItems(html, 5);
  assert.equal(items.length, 1);
  assert.equal(items[0].url, 'https://www.weather.com.cn/weather/101230101.shtml');
  assert.equal(items[0].title, '福州天气预报,福州7天天气预报');
  assert.match(items[0].snippet, /福州城区 今天 小雨/);
  assert.equal(items[0].published_at, '2026-12-20');
});

test('必应兜底：只有真实条目才算有响应，且 cn.bing 与搜狗移动对中英文查询都参与', () => {
  assert.match(searchSrc, /if \(res && Array\.isArray\(res\.results\) && res\.results\.length > 0\) fallbackResponded = true;/);
  assert.doesNotMatch(searchSrc, /fallbackResponded = true;\s*\n\s*return res;\s*\n\s*\};\s*\n\s*var fallbackJobs/);
  assert.match(searchSrc, /fallbackJobs\.push\(markFallback\(fetchBingHost\(cnUrl\)|fallbackJobs\.push\(fetchBingHost\(cnUrl\)/);
  // 搜狗移动兜底不再限制仅中文查询
  assert.doesNotMatch(searchSrc, /async function searchSogouWeb\(query, maxResults, options\) \{\s*\n\s*if \(!\/\[\\u3400-\\u9fff\]/);
});

test('所有已启用 provider 都失败时不写空结果负缓存；混合失败也不缓存空结果', () => {
  assert.match(searchSrc, /var isProviderOutage = mergedResults\.length === 0 && diagnostics\.provider_errors\.length > 0 && !anyProviderResponded;/);
  assert.match(searchSrc, /var shouldCacheEmpty = mergedResults\.length === 0 && diagnostics\.provider_errors\.length === 0;/);
  assert.match(searchSrc, /if \(!isProviderOutage && \(mergedResults\.length > 0 \|\| shouldCacheEmpty\)\)/);
});

test('时间提示统一使用北京时间，不再把 UTC ISO 日期（可能早一天）并列给模型', () => {
  assert.doesNotMatch(serverSrc, /var _currentDateISO = _now\.toISOString\(\);/);
  assert.match(serverSrc, /function beijingTimeStamp\(at\)/);
  assert.match(serverSrc, /hourCycle: 'h23'/);
  assert.match(serverSrc, /ISO：' \+ _currentDateISO/);
  assert.match(serverSrc, /UTC\+8/);
});

test('工具上下文 signal 只在真正 AbortSignal 时参与 AbortSignal.any', () => {
  assert.match(serverSrc, /typeof context\.signal\.addEventListener === 'function' && typeof context\.signal\.aborted === 'boolean'/);
  assert.match(serverSrc, /var dsFetchSig = \(context\.signal && typeof context\.signal\.addEventListener === 'function'/);
  assert.match(searchSrc, /var searxExt = options && isAbortSignalLike\(options\.signal\) \? options\.signal : null;/);
});
