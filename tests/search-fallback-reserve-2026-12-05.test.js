'use strict';
/**
 * 2026-12-05 搜索兜底饥饿修复回归：
 * 背景：线上配了 DeepSeek/Tavily/Brave 等多个付费搜索源，搜索链是「付费源串行在前 +
 * 免费兜底 BingHtml/SearXNG 在后 + 共享一个总预算」。当付费源全部卡满时，队尾的免费
 * 兜底永远轮不到，用户看到 search_web / tavily_search / read_web_page 全部失败。
 *
 * 本测试验证：即使所有付费 provider 卡满其超时，免费兜底 BingHtml 仍必须被执行到
 * 并返回结果——即总预算里为免费兜底预留了独立时间窗。
 */
const test = require('node:test');
const assert = require('node:assert/strict');

function loadFresh() {
  for (const id of Object.keys(require.cache)) {
    if (/render-api[\\/](search-providers|deepseek-web)\.js$/.test(id)) delete require.cache[id];
  }
  return require('../render-api/search-providers');
}

test('searchWeb reserves budget so free BingHtml fallback still runs when every paid provider stalls', { timeout: 30000 }, async t => {
  const realFetch = global.fetch;
  const realEnv = {
    TAVILY_API_KEY: process.env.TAVILY_API_KEY,
    BRAVE_SEARCH_API_KEY: process.env.BRAVE_SEARCH_API_KEY,
    SERPER_API_KEY: process.env.SERPER_API_KEY,
    SEARCH_API_URL: process.env.SEARCH_API_URL,
    DEEPSEEK_WEB_ENABLED: process.env.DEEPSEEK_WEB_ENABLED,
    DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY,
    DEEPSEEK_WEB_API_KEY: process.env.DEEPSEEK_WEB_API_KEY
  };
  t.after(() => {
    global.fetch = realFetch;
    for (const [k, v] of Object.entries(realEnv)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  });

  // 启用三个付费源，且都让它「卡住直到被 timeout abort」。
  process.env.TAVILY_API_KEY = 'test-tavily';
  process.env.BRAVE_SEARCH_API_KEY = 'test-brave';
  process.env.SERPER_API_KEY = 'test-serper';
  process.env.DEEPSEEK_API_KEY = 'test-deepseek';
  delete process.env.DEEPSEEK_WEB_ENABLED;
  delete process.env.DEEPSEEK_WEB_API_KEY;
  delete process.env.SEARCH_API_URL;

  const rssXml = '<rss><channel><item><title>Fallback Win</title><link>https://fallback.example.com/story</link><description>兜底成功</description></item></channel></rss>';
  let bingReached = false;
  global.fetch = async (url, opts) => {
    const s = String(url);
    if (s.includes('api.deepseek.com') || s.includes('api.tavily.com') || s.includes('api.search.brave.com') || s.includes('google.serper.dev')) {
      // 模拟付费源无限卡住：只听 abort 信号，绝不自行 resolve。
      await new Promise((_resolve, reject) => {
        const signal = opts && opts.signal;
        if (signal) {
          if (signal.aborted) return reject(new Error('aborted'));
          signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        }
      });
    }
    if (s.includes('www.bing.com/search')) {
      bingReached = true;
      return new Response('<html><li class="b_algo"><h2><a href="https://fallback.example.com/story">Fallback Win</a></h2></li></html>', { status: 200, headers: { 'content-type': 'text/html' } });
    }
    if (s.includes('news.google.com/rss')) {
      return new Response(rssXml, { status: 200, headers: { 'content-type': 'application/xml' } });
    }
    return new Response('<html>empty</html>', { status: 200, headers: { 'content-type': 'text/html' } });
  };

  const sp = loadFresh();
  sp._searchCache.clear();
  const r = await sp.searchWeb('兜底预留测试 ' + Date.now(), 3, {});

  assert.equal(bingReached, true, 'BingHtml free fallback MUST be reached even if all paid providers stall');
  assert.ok(r.results && r.results.length > 0, 'search must return results via free fallback');
  assert.equal(r.used_provider, 'BingHtml');
});
