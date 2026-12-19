/**
 * Web search provider chain + query helpers.
 * Priority: DeepSeek > Tavily > Brave > Serper > Custom API > Bing HTML > SearXNG
 * BingHtml fallback (parallel, early-exit): DDG / Yahoo / RSS / cn.bing / Sogou-Mobile / Sogou-PC
 */
'use strict';

// 审计 🟡：SEARCH_API_URL 是用户请求触发的服务端出站请求目标，复用 web-fetch 的
// assertSafeWebUrl（协议 + DNS 解析 + 私有地址校验），与全站 SSRF 防护标准一致。
const { assertSafeWebUrl, requestPinnedJson } = require('./web-fetch');
const deepseekWeb = require('./deepseek-web');
const { createHash } = require('node:crypto');
// ★ 2026-12-15（P0 根因）：调用方可能把「工具上下文对象」误当成 signal 传进来
//   （线上表现为 AbortSignal.any 抛 “signals[0] must be an instance of AbortSignal”，
//     以及 externalSignal.addEventListener is not a function，导致所有搜索源全挂）。
//   这里只接受真正的 AbortSignal（有 addEventListener + aborted），其余一律当作没有 signal，
//   让搜索继续跑，而不是因为一个坏参数把整条链路打死。
function isAbortSignalLike(s) { return !!s && typeof s.addEventListener === 'function' && typeof s.aborted === 'boolean'; }
function providerSignal(options, ms) {
  var ext = options && isAbortSignalLike(options.signal) ? options.signal : null;
  return ext ? AbortSignal.any([ext, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
}

// 北京时间日期标签（服务器时区是 UTC，凌晨 00:00–08:00 用本地日期会错一天）
function shanghaiDateLabel(at) {
  var d = at instanceof Date ? at : new Date();
  try {
    var parts = {};
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'numeric', day: 'numeric' })
      .formatToParts(d).forEach(function(p) { parts[p.type] = p.value; });
    if (parts.year && parts.month && parts.day) {
      return parts.year + '年' + Number(parts.month) + '月' + Number(parts.day) + '日';
    }
  } catch (_) {}
  var cn = new Date(d.getTime() + 8 * 3600000);
  return cn.getUTCFullYear() + '年' + (cn.getUTCMonth() + 1) + '月' + cn.getUTCDate() + '日';
}

function buildSearchQuery(message) {
  var q = String(message || '').trim();
  var hasTimeWord = /今天|现在|当前|实时|最新/i.test(q);
  var hasNewest = /最新/i.test(q);
  // 不再删除时效词 — 保留原样获得更精准的搜索
  var cleaned = q; // Keep the complete caller query, including trailing site/date constraints.
  // 包含时效词的问题：追加当前中文日期, 让搜索更精准
  // ★ U3: 避免重复追加 (如"最新的XX"已经有"最新", 不再追加)
  if (hasTimeWord) {
    if (!/(?:19|20)\d{2}/.test(q)) {
      cleaned = cleaned + ' ' + shanghaiDateLabel(new Date());
    }
    if (!hasNewest) cleaned = cleaned + ' 最新';
  }
  if (/新闻|资讯|报道|快讯/i.test(q)) {
    return cleaned + ' 新闻';
  }
  if (/价格|多少钱|售价/i.test(q)) {
    return cleaned + ' 价格';
  }
  if (/天气|温度|下雨|降雨/i.test(q)) {
    return ''; // 天气不走搜索
  }
  return cleaned;
}

function cleanSearchResults(results, maxCount) {
  maxCount = maxCount || 25;
  if (!Array.isArray(results)) return [];
  var out = [];
  var seenUrl = {};
  // ★ U3: URL 协议白名单, 防止 javascript:/data:text/html 等危险协议
  var ALLOWED_URL_PROTOCOLS = ['http:', 'https:'];
  function isUrlSafe(url) {
    if (!url) return false;
    var lower = url.toLowerCase().trim();
    // 提取协议部分
    var colonIdx = lower.indexOf(':');
    if (colonIdx < 0) return true; // 相对路径
    var proto = lower.slice(0, colonIdx + 1);
    for (var i = 0; i < ALLOWED_URL_PROTOCOLS.length; i++) {
      // 审计 ⚪：协议后必须紧跟 //，拒绝 http:evil.com 这类"伪协议"写法
      if (proto === ALLOWED_URL_PROTOCOLS[i] && lower.slice(colonIdx + 1).indexOf('//') === 0) return true;
    }
    return false;
  }
  results.forEach(function(r) {
    if (!r) return;
    var u = (r.url || '').trim();
    var t = (r.title || '').trim();
    var s = (r.snippet || '').trim();
    // ★ U3: 过滤危险协议 URL
    if (u && !isUrlSafe(u)) return;
    // 跳过完全没有内容的结果
    if (!u && !t && !s) return;
    // URL 去重
    if (u && seenUrl[u]) return;
    if (u) seenUrl[u] = true;
    // Same-topic headlines are independent evidence. Only identical URLs are
    // collapsed here; research performs bounded body checks for reposts.
    // 标题兜底
    if (!t) t = (s || u || '').slice(0, 40);
    // 评分：有摘要的优先，有来源的优先，标题更完整的优先
    var score = 0;
    if (s.length > 20) score += 3;
    else if (s.length > 0) score += 1;
    if (r.source && r.source !== 'web') score += 1;
    if (t.length > 8) score += 1;
    if (u) score += 1;
    out.push({ url: u, title: t, snippet: s, source: (r.source || 'web'), published_at: r.published_at || '', summary: String(r.summary || '').slice(0,2000), content: String(r.content || '').slice(0,12000), _score: score });
  });
  // 按评分降序排列，高分优先
  out.sort(function(a, b) { return (b._score || 0) - (a._score || 0); });
  // 去掉 _score 字段再返回
  return out.slice(0, maxCount).map(function(item) {
    return { url: item.url, title: item.title, snippet: item.snippet, source: item.source, published_at: item.published_at, summary: item.summary, content: item.content };
  });
}

// Web Search 配置
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;   // 有结果缓存 5 分钟
const SEARCH_EMPTY_CACHE_TTL_MS = 3 * 60 * 1000; // ★ 2026-09-23：无结果缓存 30 秒 → 3 分钟（模型常反复重试同一查询，30 秒等于每次都把整条降级链重跑一遍，是思考变慢的主要来源之一）
const searchCache = new Map();
const SEARCH_CACHE_MAX_SIZE = 1000;
function limitSearchCacheSize() {
  if (searchCache.size <= SEARCH_CACHE_MAX_SIZE) return;
  var overflow = searchCache.size - SEARCH_CACHE_MAX_SIZE;
  var keys = Array.from(searchCache.keys());
  for (var i = 0; i < overflow && i < keys.length; i++) searchCache.delete(keys[i]);
}
// 每 10 分钟清理过期搜索缓存
// ★ 修复：常驻定时器未 unref，会持有 event loop 引用，阻止进程正常退出
//   （与 server.js:5164 等处已有的 .unref() 模式保持一致）。
setInterval(function() {
  var now = Date.now();
  searchCache.forEach(function(val, key) {
    if (val.expiresAt && now > val.expiresAt) searchCache.delete(key);
  });
  limitSearchCacheSize();
}, 10 * 60 * 1000).unref();

// ===================== 搜索 Provider 架构 =====================
// 每个 provider 返回 { results: [...], error: string|null }
// results 每条为 { title, url, snippet, source, published_at }

// Provider 1: Tavily API
async function searchTavily(query, maxResults, extraOpts) {
  var apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) return { results: [], error: null }; // 未配置，跳过
  try {
    extraOpts = extraOpts || {};
    var tavilyBody = {
      api_key: apiKey,
      query: query,
      max_results: Math.min(maxResults || 5, 20),
      search_depth: extraOpts.search_depth === 'advanced' ? 'advanced' : 'basic',
      include_answer: !!extraOpts.include_answer
    };
    if (extraOpts.time_range) tavilyBody.time_range = extraOpts.time_range;
    if (extraOpts.topic === 'news') tavilyBody.topic = 'news';
    var resp = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      // ★ 2026-12-06：Tavily 现行 API 要求 Authorization: Bearer 头，body 里的 api_key
      //   已不再被接受（线上表现为 HTTP 400/401「接口参数错误」）。头与 body 同时带上，
      //   兼容旧网关；认证失败的根因是缺这个头。
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + apiKey },
      body: JSON.stringify(tavilyBody),
      signal: providerSignal(extraOpts, 15000)
    });
    if (!resp.ok) {
      var errBody = await resp.text().catch(function() { return ''; });
      return { results: [], error: 'Tavily status=' + resp.status + ' ' + errBody.slice(0, 100) };
    }
    var data = await resp.json();
    var raw = data && data.results;
    if (!Array.isArray(raw) || !raw.length) return { results: [], error: 'Tavily returned 0 results' };
    var results = raw.map(function(r) {
      return {
        title: String(r.title || '').trim().slice(0, 200),
        url: String(r.url || '').trim(),
        snippet: String(r.content || r.snippet || '').trim().slice(0, 500),
        source: r.source || 'tavily',
        published_at: r.published_date || ''
      };
    }).filter(function(r) { return r.title && r.url; });
    return { results: results.slice(0, maxResults || 5), error: null };
  } catch (e) {
    return { results: [], error: 'Tavily error: ' + (e.message || 'unknown') };
  }
}


// Provider 2: Brave Search API
async function searchBrave(query, maxResults, options) {
  var apiKey = process.env.BRAVE_SEARCH_API_KEY;
  if (!apiKey) return { results: [], error: null };
  try {
    var resp = await fetch('https://api.search.brave.com/res/v1/web/search?q=' + encodeURIComponent(query) + '&count=' + (maxResults || 5), {
      headers: {
        'Accept': 'application/json',
        'Accept-Encoding': 'gzip',
        'X-Subscription-Token': apiKey
      },
      signal: providerSignal(options, 15000)
    });
    if (!resp.ok) return { results: [], error: 'Brave status=' + resp.status };
    var data = await resp.json();
    var web = data && data.web;
    var raw = web && web.results;
    if (!Array.isArray(raw) || !raw.length) return { results: [], error: 'Brave returned 0 results' };
    var results = raw.map(function(r) {
      return {
        title: String(r.title || '').trim().slice(0, 200),
        url: String(r.url || '').trim(),
        snippet: String(r.description || '').trim().slice(0, 500),
        source: r.source || 'brave',
        published_at: r.age || r.published_date || r.pub_date || ''
      };
    }).filter(function(r) { return r.title && r.url; });
    return { results: results.slice(0, maxResults || 5), error: null };
  } catch (e) {
    return { results: [], error: 'Brave error: ' + (e.message || 'unknown') };
  }
}

// Provider 3: Serper / Google Search API
async function searchSerper(query, maxResults, options) {
  var apiKey = process.env.SERPER_API_KEY;
  if (!apiKey) return { results: [], error: null };
  try {
    var resp = await fetch('https://google.serper.dev/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
      body: JSON.stringify({ q: query, num: Math.min(maxResults || 5, 20) }),
      signal: providerSignal(options, 10000)
    });
    if (!resp.ok) return { results: [], error: 'Serper status=' + resp.status };
    var data = await resp.json();
    var raw = data && data.organic;
    if (!Array.isArray(raw) || !raw.length) return { results: [], error: 'Serper returned 0 results' };
    var results = raw.map(function(r) {
      return {
        title: String(r.title || '').trim().slice(0, 200),
        url: String(r.link || '').trim(),
        snippet: String(r.snippet || '').trim().slice(0, 500),
        source: r.source || 'serper',
        published_at: r.date || r.publicationDate || ''
      };
    }).filter(function(r) { return r.title && r.url; });
    return { results: results.slice(0, maxResults || 5), error: null };
  } catch (e) {
    return { results: [], error: 'Serper error: ' + (e.message || 'unknown') };
  }
}

// Provider 4: 自定义 SEARCH_API_URL（兼容 SearXNG 格式）
async function searchCustomApi(query, maxResults, options) {
  var apiUrl = process.env.SEARCH_API_URL;
  if (!apiUrl) return { results: [], error: null };
  try {
    var parsedUrl = new URL(apiUrl);
    if (parsedUrl.protocol !== 'https:') return { results: [], error: 'CustomApi must use https' };
    // 审计 🟡：复用 assertSafeWebUrl + requestPinnedJson（DNS pin + 禁止重定向），
    // 消除校验与连接分离的 DNS rebinding TOCTOU 风险。
    var safeTarget;
    try { safeTarget = await assertSafeWebUrl(apiUrl); }
    catch (_) { return { results: [], error: 'CustomApi invalid host' }; }
    apiUrl = apiUrl.replace(/\/+$/, '');
    var url = new URL(apiUrl + '/search?q=' + encodeURIComponent(query) + '&format=json&language=zh-CN&safesearch=1&pageno=1&categories=general');
    var resp = await requestPinnedJson(url, safeTarget.addresses, {
      method: 'GET',
      headers: { 'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0' },
      timeoutMs: 10000,
      signal: options && options.signal ? options.signal : undefined
    });
    if (resp.status < 200 || resp.status >= 300) return { results: [], error: 'CustomApi status=' + resp.status };
    var data = JSON.parse(resp.text || '{}');
    var raw = data && data.results;
    if (!Array.isArray(raw) || !raw.length) return { results: [], error: 'CustomApi returned 0 results' };
    var results = raw.map(function(r) {
      return {
        title: String(r.title || '').trim().slice(0, 200),
        url: String(r.url || '').trim(),
        snippet: String(r.content || r.snippet || '').trim().slice(0, 500),
        source: r.engine || 'custom',
        published_at: r.publishedDate || ''
      };
    }).filter(function(r) { return r.title && r.url; });
    return { results: results.slice(0, maxResults || 5), error: null };
  } catch (e) {
    return { results: [], error: 'CustomApi error: ' + (e.message || 'unknown') };
  }
}

// Provider 5: SearXNG 公共实例
async function searchSearxng(query, maxResults, options) {
  var losers = new AbortController();
  var searxExt = options && isAbortSignalLike(options.signal) ? options.signal : null;
  options = {signal:searxExt ? AbortSignal.any([searxExt,losers.signal]) : losers.signal};
  var instances = [
    'https://searx.work', 'https://search.leptons.xyz', 'https://searx.si',
    'https://search.sapti.me', 'https://searx.be', 'https://search.projectsegfau.lt',
    'https://searx.raghav.site', 'https://searx.frankfurt.systems',
    'https://searx.foss.family', 'https://searx.tuxcloud.net'
  ];
  // SEARCH_API_URL 已由前置的 Provider 4 (searchCustomApi) 通过 DNS-pinned 请求执行，
  // 不再重复塞进公共 SearXNG 列表走未 pin 的 fetch。
  var category = /新闻|资讯|报道|快讯|新闻|头条/i.test(query) ? 'news' : 'general';
  var fetchers = instances.map(function(baseUrl) {
    var url = baseUrl + '/search?q=' + encodeURIComponent(query) + '&format=json&language=zh-CN&safesearch=1&categories=' + category + '&pageno=1';
    return fetch(url, {
      redirect: 'manual',
      headers: { 'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: providerSignal(options, 3500)
    }).then(function(r) {
      if (!r.ok) {
        try { if (r.body && typeof r.body.cancel === 'function') r.body.cancel().catch(function(){}); } catch (_) {}
        throw new Error(baseUrl.slice(0, 30) + ' status=' + r.status);
      }
      return r.json();
    }).then(function(data) {
      var raw = data && data.results;
      if (!Array.isArray(raw) || !raw.length) throw new Error(baseUrl.slice(0, 30) + ' no results');
      return raw.map(function(item) {
        return {
          title: String(item.title || '').trim().slice(0, 200),
          url: String(item.url || '').trim(),
          snippet: String(item.content || item.snippet || '').trim().slice(0, 500),
          source: item.engine || 'searxng',
          published_at: item.publishedDate || ''
        };
      }).filter(function(r) { return r.title && r.url; });
    }).catch(function(e) {
      throw new Error(e.message || 'unknown error');
    });
  });
  try {
    var winner = await Promise.any(fetchers);
    return { results: (winner || []).slice(0, maxResults || 5), error: null };
  } catch (e) {
    return { results: [], error: 'SearXNG error: all instances failed' };
  } finally { losers.abort(); }
}

function decodeBasicSearchEntities(text) {
  return String(text || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&nbsp;|&ensp;|&emsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, function(_, hex) {
      try { return String.fromCodePoint(parseInt(hex, 16)); } catch (e) { return ''; }
    })
    .replace(/&#(\d+);/g, function(_, num) {
      try { return String.fromCodePoint(parseInt(num, 10)); } catch (e) { return ''; }
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function unwrapBingRedirectUrl(rawUrl) {
  var u = decodeBasicSearchEntities(rawUrl);
  if (!/^https?:\/\//i.test(u)) return '';
  try {
    var parsed = new URL(u);
    if (/(^|\.)bing\.com$/i.test(parsed.hostname)) {
      if (parsed.pathname.indexOf('/ck/a') === 0) {
        var enc = parsed.searchParams.get('u') || '';
        if (enc.indexOf('a1') === 0) {
          var decoded = Buffer.from(enc.slice(2), 'base64url').toString('utf8');
          if (/^https?:\/\//i.test(decoded)) return decoded;
        }
      }
      if (parsed.pathname.indexOf('/news/apiclick') === 0) {
        var target = parsed.searchParams.get('url') || '';
        if (/^https?:\/\//i.test(target)) return target;
      }
    }
  } catch (_) {}
  return u;
}

function parseRssSearchItems(xml, sourceLabel, maxResults) {
  var out = [];
  var re = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  var m;
  while ((m = re.exec(String(xml || ''))) && out.length < (maxResults || 5)) {
    var blk = m[1];
    var titleM = blk.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    var linkM = blk.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    var descM = blk.match(/<description[^>]*>([\s\S]*?)<\/description>/i);
    var pubM = blk.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i);
    var srcM = blk.match(/<(?:news:)?source[^>]*>([\s\S]*?)<\/(?:news:)?source>/i);
    // 先解实体再剥 HTML 标签（Google News RSS 会把 <a href=...> 转义成 &lt;a href=...&gt;），避免摘要残留原始标签。
    var title = decodeBasicSearchEntities(decodeBasicSearchEntities(titleM ? titleM[1] : '').replace(/<[^>]+>/g, ' ')).slice(0, 200);
    var urlVal = unwrapBingRedirectUrl(linkM ? linkM[1] : '');
    var snippet = decodeBasicSearchEntities(decodeBasicSearchEntities(descM ? descM[1] : '').replace(/<[^>]+>/g, ' ')).slice(0, 500);
    var source = decodeBasicSearchEntities(srcM ? srcM[1] : '') || sourceLabel;
    var pub = decodeBasicSearchEntities(pubM ? pubM[1] : '').slice(0, 80);
    if (title && urlVal) {
      out.push({ title: title, url: urlVal, snippet: snippet, source: source, published_at: pub });
    }
  }
  return out;
}

function relaxSearchQuery(query) {
  var raw = String(query || '').trim();
  if (!raw) return '';
  var stripped = raw
    .replace(/\bsite:\S+/gi, ' ')
    .replace(/\b(?:19|20)\d{2}[-/.年]\d{1,2}(?:[-/.月]\d{1,2}日?)?\b/g, ' ')
    .replace(/(?:19|20)\d{2}\s*年?/g, ' ')
    .replace(/["""'()（）【】[\],，。！？!?:：;；]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  var tokens = stripped.split(' ').filter(function(t) { return t && t.length >= 2; });
  var candidate = tokens.slice(0, 3).join(' ').trim();
  // ★ 2026-12-06 增量：中文长查询通常没有空格，按「核心主语 + 意图后缀」温和降词，
  //   避免把「2026年贵州专升本最低投档控制分数线」整串丢给免费源后全军覆没。
  //   只取一个意图后缀、一次修饰词剔除：最多降一轮，绝不循环重试。
  if (!/\s/.test(stripped) && /^[\u3400-\u9fff]+$/.test(stripped) && stripped.length > 10) {
    var intentM = stripped.match(/(分数线|投档线|录取线|录取分|报考条件|报名时间|考试时间|查询入口|政策|公告|名单|排名|推荐|价格|多少钱|天气)/);
    if (intentM && intentM.index >= 4) {
      var core = stripped.slice(0, intentM.index)
        .replace(/(最低|最高|控制|投档|录取|招生|官方|最新|完整|具体|关于|需要|如何|怎么|什么|请问|一览|汇总)/g, '');
      if (core.length >= 4) candidate = core + ' ' + intentM[1];
    }
    if (!candidate || candidate === stripped) candidate = stripped.slice(0, 8);
  }
  if (!candidate || candidate === raw) return '';
  return candidate;
}

function bingHtmlLooksLikeCjkDecoy(query, items) {
  if (!Array.isArray(items) || !items.length) return false;
  var q = String(query || '').toLowerCase();
  var haystack = items.map(function(it) {
    return (String(it.title || '') + ' ' + String(it.snippet || '') + ' ' + String(it.url || '')).toLowerCase();
  }).join(' ');
  // ★ 2026-12-14 修复：必应海外云 IP 反爬常对任意查询返回英文假页（如 Speedtest.net +
  //   Troubleshoot slow internet on Google Nest Wifi + Google Voice call quality）。
  //   命中该经典假页簇且用户并未查询测速/WiFi/网络故障时，直接判为假页放行 DDG / Bing RSS。
  if (!/speedtest|测速|网速|wifi|wi-fi|nest\s*wifi|google\s*voice|路由器|网络故障/i.test(q)) {
    var botDecoyHits = 0;
    for (var bi = 0; bi < items.length; bi++) {
      var bu = String(items[bi] && items[bi].url || '').toLowerCase();
      if (/(^|\/\/|\.)speedtest\.net\b|support\.google\.com\/(?:googlehome|voice)\b|(^|\/\/|\.)fast\.com\b/i.test(bu)) {
        botDecoyHits++;
      }
    }
    if (botDecoyHits >= 2 || (items.length <= 2 && botDecoyHits >= 1)) return true;
  }
  var cjkRuns = q.match(/[\u3400-\u9fff]{2,}/g) || [];
  if (!cjkRuns.length) return false;
  // ★ 2026-12-14 修复：纯中文查询却返回 0 个汉字的整页纯英文结果（且未命中查询中任何英文词），
  //   属于典型的必应海外云 IP 反爬假页；既有单测里的中文 mock（如「一 / 二 / 三」）含汉字不受影响。
  var textHaystack = items.map(function(it) {
    return String(it.title || '') + ' ' + String(it.snippet || '');
  }).join(' ');
  if (!/[\u3400-\u9fff]/.test(textHaystack)) {
    var qLatin = q.match(/[a-z0-9]{2,}/g) || [];
    var hasLatinMatch = qLatin.some(function(tok) { return haystack.indexOf(tok) >= 0; });
    if (!hasLatinMatch) return true;
  }
  // 既有保守百度百科/知道假页判定
  var hasDecoyHost = items.some(function(it) {
    return /baike\.baidu\.com|zhidao\.baidu\.com/i.test(String(it && it.url || ''));
  });
  if (!hasDecoyHost) return false;
  var tokens = [];
  for (var i = 0; i < cjkRuns.length; i++) {
    var run = cjkRuns[i].replace(/今天|现在|当前|实时|最新|新闻|价格|什么|怎么|如何/g, '');
    if (run.length >= 2) {
      tokens.push(run.slice(0, 2));
      if (run.length >= 4) tokens.push(run.slice(run.length - 2));
    }
  }
  if (!tokens.length) return false;
  for (var k = 0; k < tokens.length; k++) {
    if (haystack.indexOf(tokens[k]) >= 0) return false;
  }
  return true;
}

async function fetchRssFeedsForQuery(query, maxResults, options, timeoutMs) {
  var hasCjk = /[\u3400-\u9fff]/.test(String(query || ''));
  var feeds = [
    {
      label: 'bing-web',
      url: 'https://www.bing.com/search?q=' + encodeURIComponent(query) + '&format=rss' + (hasCjk ? '&setlang=zh-Hans&cc=CN' : '')
    },
    {
      label: 'bing-news',
      url: 'https://www.bing.com/news/search?q=' + encodeURIComponent(query) + '&format=rss'
    },
    {
      label: 'google-news',
      url: 'https://news.google.com/rss/search?q=' + encodeURIComponent(query) + (hasCjk ? '&hl=zh-CN&gl=CN&ceid=CN:zh-Hans' : '&hl=en-US&gl=US&ceid=US:en')
    }
  ];
  var settled = await Promise.allSettled(feeds.map(async function(feed) {
    if (options && options.signal && options.signal.aborted) return [];
    var resp = await fetch(feed.url, {
      signal: providerSignal(options, timeoutMs || 3200),
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
        'Accept': 'application/rss+xml, application/xml, text/xml, */*;q=0.5'
      }
    });
    if (!resp || !resp.ok) return [];
    var declaredLen = Number(resp.headers && resp.headers.get && resp.headers.get('content-length'));
    if (Number.isFinite(declaredLen) && declaredLen > 2 * 1024 * 1024) return [];
    var xml = await resp.text();
    if (Buffer.byteLength(xml, 'utf8') > 2 * 1024 * 1024) return [];
    return parseRssSearchItems(xml, feed.label, maxResults);
  }));
  var merged = [];
  var seen = new Set();
  for (var i = 0; i < settled.length; i++) {
    if (settled[i].status !== 'fulfilled' || !Array.isArray(settled[i].value)) continue;
    for (var j = 0; j < settled[i].value.length && merged.length < (maxResults || 5); j++) {
      var it = settled[i].value[j];
      var key = String(it.url || '').toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(it);
    }
  }
  return merged;
}

async function searchFreeRssFallback(query, maxResults, options) {
  var items = await fetchRssFeedsForQuery(query, maxResults, options, 2600);
  if (items.length > 0) return items;
  if (options && options.signal && options.signal.aborted) return [];
  var relaxed = relaxSearchQuery(query);
  if (!relaxed) return [];
  return fetchRssFeedsForQuery(relaxed, maxResults, options, 1800);
}

// 零密钥知识兜底（在所有网页/新闻源均返回 0 时调用）：Wikipedia 全文搜索 (list=search) + OpenSearch + DuckDuckGo Instant Answer
async function searchFreeKnowledgeFallback(query, maxResults, options) {
  var q = String(query || '').trim();
  if (!q || (options && options.signal && options.signal.aborted)) return { results: [], error: null };
  var hasCjk = /[\u3400-\u9fff]/.test(q);
  var coreQ = relaxSearchQuery(q) || q;
  var wikiLang = hasCjk ? 'zh' : 'en';
  var wikiHeaders = { 'User-Agent': 'XTJ-Site-Search/1.0 (https://xtj.onrender.com)', 'Accept': 'application/json' };
  async function wikiFullText(term) {
    var url = 'https://' + wikiLang + '.wikipedia.org/w/api.php?action=query&list=search&srsearch=' + encodeURIComponent(term.slice(0, 100)) + '&srlimit=' + Math.min(maxResults || 5, 6) + '&utf8=1&format=json';
    var resp = await fetch(url, { signal: providerSignal(options, 2600), headers: wikiHeaders });
    if (!resp || !resp.ok) return [];
    var data = await resp.json();
    var rows = data && data.query && Array.isArray(data.query.search) ? data.query.search : [];
    return rows.map(function(row) {
      var title = String(row && row.title || '').trim();
      var snippet = decodeBasicSearchEntities(String(row && row.snippet || '').replace(/<[^>]+>/g, '')).slice(0, 500);
      if (!title) return null;
      return {
        title: title.slice(0, 200),
        url: 'https://' + wikiLang + '.wikipedia.org/wiki/' + encodeURIComponent(title.replace(/ /g, '_')),
        snippet: snippet,
        source: 'wikipedia',
        published_at: String(row && row.timestamp || '').slice(0, 40)
      };
    }).filter(Boolean);
  }
  var tasks = [
    (async function() {
      var hits = await wikiFullText(q);
      if (hits.length > 0 || coreQ === q) return hits;
      return wikiFullText(coreQ);
    })(),
    (async function() {
      var url = 'https://' + wikiLang + '.wikipedia.org/w/api.php?action=opensearch&search=' + encodeURIComponent(coreQ.slice(0, 80)) + '&limit=' + Math.min(maxResults || 5, 6) + '&format=json';
      var resp = await fetch(url, { signal: providerSignal(options, 2200), headers: wikiHeaders });
      if (!resp || !resp.ok) return [];
      var data = await resp.json();
      if (!Array.isArray(data) || !Array.isArray(data[1]) || !Array.isArray(data[3])) return [];
      var titles = data[1], descs = Array.isArray(data[2]) ? data[2] : [], urls = data[3];
      var out = [];
      for (var i = 0; i < titles.length; i++) {
        var u = String(urls[i] || '').trim();
        var t = String(titles[i] || '').trim();
        if (t && /^https?:\/\//i.test(u)) {
          out.push({ title: t.slice(0, 200), url: u, snippet: String(descs[i] || '').trim().slice(0, 500), source: 'wikipedia', published_at: '' });
        }
      }
      return out;
    })(),
    (async function() {
      var url = 'https://api.duckduckgo.com/?q=' + encodeURIComponent(coreQ.slice(0, 100)) + '&format=json&no_html=1&skip_disambig=1';
      var resp = await fetch(url, {
        signal: providerSignal(options, 2200),
        headers: { 'User-Agent': 'XTJ-Site-Search/1.0', 'Accept': 'application/json' }
      });
      if (!resp || !resp.ok) return [];
      var data = await resp.json();
      var out = [];
      if (data && data.AbstractText && /^https?:\/\//i.test(String(data.AbstractURL || ''))) {
        out.push({
          title: String(data.Heading || coreQ).trim().slice(0, 200),
          url: String(data.AbstractURL).trim(),
          snippet: String(data.AbstractText).trim().slice(0, 500),
          source: String(data.AbstractSource || 'duckduckgo').toLowerCase(),
          published_at: ''
        });
      }
      var topics = Array.isArray(data && data.RelatedTopics) ? data.RelatedTopics : [];
      for (var i = 0; i < topics.length && out.length < (maxResults || 5); i++) {
        var row = topics[i];
        if (!row) continue;
        if (row.FirstURL && row.Text && /^https?:\/\//i.test(String(row.FirstURL))) {
          var txt = String(row.Text).trim();
          out.push({ title: txt.slice(0, 80), url: String(row.FirstURL).trim(), snippet: txt.slice(0, 500), source: 'duckduckgo', published_at: '' });
        }
      }
      return out;
    })()
  ];
  var settled = await Promise.allSettled(tasks);
  var merged = [];
  var seen = new Set();
  var okCount = 0;
  for (var i = 0; i < settled.length; i++) {
    if (settled[i].status !== 'fulfilled' || !Array.isArray(settled[i].value)) continue;
    okCount++;
    for (var j = 0; j < settled[i].value.length && merged.length < (maxResults || 5); j++) {
      var it = settled[i].value[j];
      var key = String(it.url || '').toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(it);
    }
  }
  return { results: merged, error: okCount === 0 ? 'KnowledgeFallback error: all sources failed' : null };
}

function unwrapDuckDuckGoRedirectUrl(rawUrl) {
  var u = decodeBasicSearchEntities(rawUrl);
  if (!u) return '';
  if (u.indexOf('//') === 0) u = 'https:' + u;
  else if (u.charAt(0) === '/') u = 'https://duckduckgo.com' + u;
  try {
    var parsed = new URL(u);
    if (/(^|\.)duckduckgo\.com$/i.test(parsed.hostname) && parsed.pathname.indexOf('/l/') === 0) {
      var target = parsed.searchParams.get('uddg') || '';
      if (/^https?:\/\//i.test(target)) return target;
    }
  } catch (_) {}
  return /^https?:\/\//i.test(u) ? u : '';
}

function parseDuckDuckGoHtmlItems(html, maxResults) {
  var raw = String(html || '');
  if (!raw || /anomaly-modal|Please complete the following challenge|bots use DuckDuckGo too/i.test(raw)) return [];
  var out = [];
  var seen = new Set();
  // Classic html.duckduckgo.com markup
  var linkRe = /<a[^>]+class="[^"]*\bresult__a\b[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = linkRe.exec(raw)) && out.length < (maxResults || 5)) {
    var href = unwrapDuckDuckGoRedirectUrl(m[1]);
    var title = decodeBasicSearchEntities(m[2].replace(/<[^>]+>/g, '')).slice(0, 200);
    if (!href || !title || seen.has(href.toLowerCase())) continue;
    var tail = raw.slice(m.index, m.index + 1600);
    var snipM = tail.match(/class="[^"]*\bresult__snippet\b[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/i);
    var snippet = snipM ? decodeBasicSearchEntities(snipM[1].replace(/<[^>]+>/g, '')).slice(0, 500) : '';
    seen.add(href.toLowerCase());
    out.push({ title: title, url: href, snippet: snippet, source: 'duckduckgo', published_at: '' });
  }
  if (out.length > 0) return out;
  // Fallback: lite.duckduckgo.com markup
  var liteRe = /<a[^>]+class=['"][^'"]*\bresult-link\b[^'"]*['"][^>]+href=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/gi;
  while ((m = liteRe.exec(raw)) && out.length < (maxResults || 5)) {
    var lHref = unwrapDuckDuckGoRedirectUrl(m[1]);
    var lTitle = decodeBasicSearchEntities(m[2].replace(/<[^>]+>/g, '')).slice(0, 200);
    if (!lHref || !lTitle || seen.has(lHref.toLowerCase())) continue;
    var lTail = raw.slice(m.index, m.index + 1400);
    var lSnip = lTail.match(/class=['"][^'"]*\bresult-snippet\b[^'"]*['"][^>]*>([\s\S]*?)<\/td>/i);
    var snippet2 = lSnip ? decodeBasicSearchEntities(lSnip[1].replace(/<[^>]+>/g, '')).slice(0, 500) : '';
    seen.add(lHref.toLowerCase());
    out.push({ title: lTitle, url: lHref, snippet: snippet2, source: 'duckduckgo-lite', published_at: '' });
  }
  return out;
}

async function searchDuckDuckGoHtml(query, maxResults, options) {
  var hasCjk = /[\u3400-\u9fff]/.test(String(query || ''));
  var kl = hasCjk ? 'cn-zh' : 'wt-wt';
  var endpoints = [
    {
      url: 'https://html.duckduckgo.com/html/',
      init: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml',
          'Accept-Language': hasCjk ? 'zh-CN,zh;q=0.9,en;q=0.8' : 'en-US,en;q=0.9'
        },
        body: 'q=' + encodeURIComponent(query) + '&kl=' + kl
      }
    },
    {
      url: 'https://lite.duckduckgo.com/lite/',
      init: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml',
          'Accept-Language': hasCjk ? 'zh-CN,zh;q=0.9,en;q=0.8' : 'en-US,en;q=0.9'
        },
        body: 'q=' + encodeURIComponent(query) + '&kl=' + kl
      }
    }
  ];
  var lastErr = null;
  if (options && options.signal && options.signal.aborted) return { results: [], error: null };
  // ★ 2026-12-06：两个端点并行 + 单次 2s。原来串行 3.2s + 3.2s = 6.4s，
  //   会把 BingHtml 的 7s 单源预算吃光，连带作废其他已经拿到结果的兜底源。
  function attemptEndpoint(ep) {
    return fetch(ep.url, Object.assign({}, ep.init, { signal: providerSignal(options, 3000) }))
      .then(function(resp) {
        if (!resp || !resp.ok) { lastErr = 'DDG status=' + (resp && resp.status || 0); return []; }
        var len = Number(resp.headers && resp.headers.get && resp.headers.get('content-length'));
        if (Number.isFinite(len) && len > 2 * 1024 * 1024) { lastErr = 'DDG response too large'; return []; }
        return resp.text().then(function(html) {
          if (Buffer.byteLength(html, 'utf8') > 2 * 1024 * 1024) { lastErr = 'DDG response too large'; return []; }
          var items = parseDuckDuckGoHtmlItems(html, maxResults);
          if (!items.length) lastErr = 'DDG returned 0 results';
          return items;
        });
      })
      .catch(function(e) { lastErr = 'DDG error: ' + (e.message || 'unknown'); return []; });
  }
  var ddgSettled = await Promise.all(endpoints.map(attemptEndpoint));
  for (var i = 0; i < ddgSettled.length; i++) {
    if (ddgSettled[i] && ddgSettled[i].length > 0) {
      return { results: ddgSettled[i].slice(0, maxResults || 5), error: null };
    }
  }
  return { results: [], error: lastErr || 'DDG returned 0 results' };
}

function unwrapYahooRedirectUrl(rawUrl) {
  var u = decodeBasicSearchEntities(rawUrl);
  if (!u) return '';
  var ruM = u.match(/\/RU=([^\/]+)\/R[KE]=/i);
  if (ruM) {
    try {
      var decoded = decodeURIComponent(ruM[1]);
      if (/^https?:\/\//i.test(decoded)) return decoded;
    } catch (_) {}
  }
  return /^https?:\/\//i.test(u) ? u : '';
}

function parseYahooHtmlItems(html, maxResults) {
  var raw = String(html || '');
  if (!raw) return [];
  var out = [];
  var seen = new Set();
  function pushYahooItem(rawHref, rawTitle, tailHtml) {
    var href = unwrapYahooRedirectUrl(rawHref);
    if (!href || /(^|\.)yahoo\.com$/i.test(function() { try { return new URL(href).hostname; } catch (_) { return ''; } }())) return;
    var title = decodeBasicSearchEntities(String(rawTitle || '').replace(/<[^>]+>/g, '')).slice(0, 200);
    if (!title || SOGOU_JUNK_TITLE_RE.test(title.trim()) || seen.has(href.toLowerCase())) return;
    var pM = String(tailHtml || '').match(/<p[^>]*>([\s\S]*?)<\/p>/i)
      || String(tailHtml || '').match(/class="[^"]*\bcompText\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    var snippet = pM ? decodeBasicSearchEntities(pM[1].replace(/<[^>]+>/g, '')).slice(0, 500) : '';
    seen.add(href.toLowerCase());
    out.push({ title: title, url: href, snippet: snippet, source: 'yahoo', published_at: '' });
  }
  var blockRe = /<div[^>]+class="[^"]*\b(?:algo|dd algo)\b[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/li>/gi;
  var m;
  while ((m = blockRe.exec(raw)) && out.length < (maxResults || 5)) {
    var blk = m[1];
    var aM = blk.match(/<h3[^>]*>[\s\S]*?<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/i)
      || blk.match(/<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (aM) pushYahooItem(aM[1], aM[2], blk);
  }
  if (out.length > 0) return out;
  var h3Re = /<h3[^>]*>[\s\S]*?<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<\/h3>/gi;
  while ((m = h3Re.exec(raw)) && out.length < (maxResults || 5)) {
    pushYahooItem(m[1], m[2], raw.slice(m.index + m[0].length, m.index + m[0].length + 1400));
  }
  return out;
}

async function searchYahooWeb(query, maxResults, options) {
  try {
    var hasCjk = /[\u3400-\u9fff]/.test(String(query || ''));
    var url = 'https://search.yahoo.com/search?p=' + encodeURIComponent(query) + (hasCjk ? '&vl=lang_zh-Hans' : '');
    var resp = await fetch(url, {
      signal: providerSignal(options, 3200),
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': hasCjk ? 'zh-CN,zh;q=0.9,en;q=0.8' : 'en-US,en;q=0.9'
      }
    });
    if (!resp || !resp.ok) return { results: [], error: 'Yahoo status=' + (resp && resp.status || 0) };
    var len = Number(resp.headers && resp.headers.get && resp.headers.get('content-length'));
    if (Number.isFinite(len) && len > 2 * 1024 * 1024) return { results: [], error: 'Yahoo response too large' };
    var html = await resp.text();
    if (Buffer.byteLength(html, 'utf8') > 2 * 1024 * 1024) return { results: [], error: 'Yahoo response too large' };
    var items = parseYahooHtmlItems(html, maxResults);
    return { results: items.slice(0, maxResults || 5), error: items.length ? null : 'Yahoo returned 0 results' };
  } catch (e) {
    return { results: [], error: 'Yahoo error: ' + (e.message || 'unknown') };
  }
}

var SOGOU_JUNK_TITLE_RE = /^(?:QQ浏览器内打开|打开APP|打开App|打开应用|下载APP|下载客户端|微信扫一扫|查看更多|查看详情|点击查看|立即下载|登录|注册|首页|下一页)$/i;
function parseSogouMobileItems(html, maxResults) {
  var raw = String(html || '');
  if (!raw || /antispider|请输入验证码|seccode/i.test(raw)) return [];
  var limit = maxResults || 5;
  var out = [];
  var seen = new Set();
  function pushSogouItem(href, rawTitle, rawSnippet, publishedAt) {
    href = decodeBasicSearchEntities(String(href || '').trim());
    if (!/^https?:\/\//i.test(href)) return;
    var host = '';
    try { host = new URL(href).hostname.toLowerCase(); } catch (_) { return; }
    if (/(^|\.)sogou\.com$/i.test(host) || /(^|\.)sogoucdn\.com$/i.test(host)) return;
    var title = decodeBasicSearchEntities(String(rawTitle || '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!title || title.length < 4 || SOGOU_JUNK_TITLE_RE.test(title) || seen.has(href.toLowerCase())) return;
    var snippet = decodeBasicSearchEntities(String(rawSnippet || '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim().slice(0, 500);
    seen.add(href.toLowerCase());
    out.push({ title: title, url: href, snippet: snippet, source: 'sogou', published_at: String(publishedAt || '').slice(0, 40) });
  }
  // 新版移动结果页把每条结果以 JSON 内嵌在 <script type="application/json"> 中，
  // 直接取 url/title/content/time，比从满屏装饰性 <a> 里正则抠链接准确得多。
  var jsonRe = /<script[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;
  var jm;
  while ((jm = jsonRe.exec(raw)) && out.length < limit) {
    var blob = jm[1];
    if (blob.indexOf('"url"') < 0 || blob.indexOf('"title"') < 0) continue;
    var obj = null;
    try { obj = JSON.parse(blob); } catch (_) { continue; }
    if (!obj || typeof obj !== 'object') continue;
    var rows = Array.isArray(obj) ? obj : [obj];
    for (var ri = 0; ri < rows.length && out.length < limit; ri++) {
      var row = rows[ri];
      if (!row || typeof row !== 'object' || !row.url || !row.title) continue;
      var site = row.showSiteAndDate && typeof row.showSiteAndDate === 'object' ? row.showSiteAndDate : null;
      pushSogouItem(row.url, row.title, row.content || row.snippet || '', site && site.time || '');
    }
  }
  var aRe = /<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = aRe.exec(raw)) && out.length < limit) {
    var href = m[1];
    var title = decodeBasicSearchEntities(m[2].replace(/<[^>]+>/g, '')).slice(0, 200);
    if (SOGOU_JUNK_TITLE_RE.test(title.trim())) continue;
    var tail = raw.slice(m.index, m.index + 900);
    var pM = tail.match(/<(?:p|div)[^>]*class="[^"]*(?:clamp|abs|summary|space-txt|str-text)[^"]*"[^>]*>([\s\S]*?)<\/(?:p|div)>/i);
    pushSogouItem(href, title, pM ? pM[1] : '', '');
  }
  return out;
}

async function searchSogouWeb(query, maxResults, options) {
  try {
    var url = 'https://m.sogou.com/web/searchList.jsp?keyword=' + encodeURIComponent(query);
    var resp = await fetch(url, {
      signal: providerSignal(options, 3000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'zh-CN,zh;q=0.9'
      }
    });
    if (!resp || !resp.ok) return { results: [], error: 'Sogou status=' + (resp && resp.status || 0) };
    var len = Number(resp.headers && resp.headers.get && resp.headers.get('content-length'));
    if (Number.isFinite(len) && len > 2 * 1024 * 1024) return { results: [], error: 'Sogou response too large' };
    var html = await resp.text();
    if (Buffer.byteLength(html, 'utf8') > 2 * 1024 * 1024) return { results: [], error: 'Sogou response too large' };
    var items = parseSogouMobileItems(html, maxResults);
    return { results: items.slice(0, maxResults || 5), error: items.length ? null : 'Sogou returned 0 results' };
  } catch (e) {
    return { results: [], error: 'Sogou error: ' + (e.message || 'unknown') };
  }
}


// ★ 2026-12-06 增量：PC 搜狗网页解析（www.sogou.com/web?query=...）。
//   PC 端结果在 <h3><a> / class="result|vrwrap" 节点里，链接多为 /link?url=... 跳转；
//   与 m.sogou.com 的移动端结构不同，故单独解析。解析失败/改版/验证码一律静默返回空数组。
function unwrapSogouPcRedirectUrl(rawUrl) {
  var u = decodeBasicSearchEntities(rawUrl);
  if (!u) return '';
  if (u.indexOf('//') === 0) u = 'https:' + u;
  else if (u.charAt(0) === '/') u = 'https://www.sogou.com' + u;
  var parsed;
  try { parsed = new URL(u); } catch (_) { return ''; }
  if (/(^|\.)sogou\.com$/i.test(parsed.hostname)) {
    var target = parsed.searchParams.get('url') || parsed.searchParams.get('u') || parsed.searchParams.get('target') || '';
    target = decodeBasicSearchEntities(target);
    if (/^https?:\/\//i.test(target)) return target;
    try {
      var twice = decodeURIComponent(target);
      if (/^https?:\/\//i.test(twice)) return twice;
    } catch (_) {}
    return '';
  }
  return /^https?:\/\//i.test(u) ? u : '';
}

function parseSogouPcItems(html, maxResults) {
  var raw = String(html || '');
  if (!raw || /antispider|请输入验证码|seccode|验证码|访问过于频繁/i.test(raw)) return [];
  var out = [];
  var seen = new Set();
  function pushItem(rawHref, rawTitle, tailHtml) {
    var href = unwrapSogouPcRedirectUrl(rawHref);
    if (!href || /(^|\.)sogou\.com$/i.test(function() { try { return new URL(href).hostname; } catch (_) { return ''; } }())) return;
    // 与 bingHtmlLooksLikeCjkDecoy 同源的保守域名特征：只挡已知诱饵域，
    // 绝不把「零关键词命中」当假页判据（长查询切 2 字前后缀后正常页几乎必然零命中）。
    if (/baike\.baidu\.com|zhidao\.baidu\.com/i.test(href)) return;
    var title = decodeBasicSearchEntities(String(rawTitle || '').replace(/<[^>]+>/g, '')).slice(0, 200);
    if (!title || SOGOU_JUNK_TITLE_RE.test(title.trim()) || seen.has(href.toLowerCase())) return;
    var tail = String(tailHtml || '');
    var snipM = tail.match(/<p[^>]*>([\s\S]*?)<\/p>/i)
      || tail.match(/class="[^"]*(?:str_info|res-desc|text-layout|fz-mid|space-txt|summary|str-text)[^"]*"[^>]*>([\s\S]*?)<\/(?:p|div|span)>/i);
    var snippet = snipM ? decodeBasicSearchEntities(snipM[1].replace(/<[^>]+>/g, '')).slice(0, 500) : '';
    seen.add(href.toLowerCase());
    out.push({ title: title, url: href, snippet: snippet, source: 'sogou-pc', published_at: '' });
  }
  var m;
  var h3Re = /<h3[^>]*>[\s\S]*?<a[^>]+href\s*=\s*(["'])([\s\S]*?)\1[^>]*>([\s\S]*?)<\/a>/gi;
  while ((m = h3Re.exec(raw)) && out.length < (maxResults || 5)) {
    pushItem(m[2], m[3], raw.slice(m.index + m[0].length, m.index + m[0].length + 1200));
  }
  if (out.length > 0) return out;
  // 老版 PC 结构：<div class="result"> ... <a href=...>title</a> ...
  var blockRe = /<(?:div|li)[^>]+class="[^"]*\b(?:result|vrwrap)\b[^"]*"[^>]*>([\s\S]*?)(?=<(?:div|li)[^>]+class="[^"]*\b(?:result|vrwrap)\b[^"]*"|<\/body>|$)/gi;
  while ((m = blockRe.exec(raw)) && out.length < (maxResults || 5)) {
    var blk = m[1];
    var aM = blk.match(/<a[^>]+href\s*=\s*(["'])([\s\S]*?)\1[^>]*>([\s\S]*?)<\/a>/i);
    if (aM) pushItem(aM[2], aM[3], blk);
  }
  return out;
}

async function searchSogouPcWeb(query, maxResults, options) {
  if (!/[\u3400-\u9fff]/.test(String(query || ''))) return { results: [], error: null };
  try {
    var url = 'https://www.sogou.com/web?query=' + encodeURIComponent(query);
    var resp = await fetch(url, {
      signal: providerSignal(options, 2500),
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'zh-CN,zh;q=0.9'
      }
    });
    if (!resp || !resp.ok) return { results: [], error: 'SogouPc status=' + (resp && resp.status || 0) };
    var len = Number(resp.headers && resp.headers.get && resp.headers.get('content-length'));
    if (Number.isFinite(len) && len > 2 * 1024 * 1024) return { results: [], error: 'SogouPc response too large' };
    var html = await resp.text();
    if (Buffer.byteLength(html, 'utf8') > 2 * 1024 * 1024) return { results: [], error: 'SogouPc response too large' };
    var items = parseSogouPcItems(html, maxResults);
    return { results: items.slice(0, maxResults || 5), error: items.length ? null : 'SogouPc returned 0 results' };
  } catch (e) {
    return { results: [], error: 'SogouPc error: ' + (e.message || 'unknown') };
  }
}

function parseBingHtmlItems(html, maxResults) {
  var items = [];
  var pos = 0;
  var limit = Math.max(10, maxResults || 5);
  while (items.length < limit) {
    var start = html.indexOf('b_algo', pos);
    if (start < 0) break;
    var liStart = html.lastIndexOf('<li', start);
    if (liStart < 0) { pos = start + 1; continue; }
    var liEnd = html.indexOf('</li>', liStart);
    if (liEnd < 0) { pos = start + 1; continue; }
    var block = html.slice(liStart, liEnd + 5);
    var aHref = block.match(/<h2[^>]*>[\s\S]*?<a[^>]*href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/i)
      || block.match(/<a[^>]*href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    var title = aHref ? decodeBasicSearchEntities(aHref[2].replace(/<[^>]+>/g, '')) : '';
    var urlVal = aHref ? unwrapBingRedirectUrl(aHref[1]) : '';
    var pMatch = block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    var snippet = pMatch ? decodeBasicSearchEntities(pMatch[1].replace(/<[^>]+>/g, '')) : '';
    if (title && urlVal) items.push({ title: title, url: urlVal, snippet: snippet, source: 'bing', published_at: '' });
    pos = liEnd + 5;
  }
  return items;
}

// ★ 2026-12-06：查询词是否真的命中（用于早收网与假页判定共用的关键词判定）。
function queryHasKeywordHit(query, item) {
  var q = String(query || '').toLowerCase();
  var hay = (String(item && item.title || '') + ' ' + String(item && item.snippet || '') + ' ' + String(item && item.url || '')).toLowerCase();
  var cjkRuns = q.match(/[\u3400-\u9fff]{2,}/g) || [];
  var latinRuns = q.match(/[a-z0-9]{2,}/g) || [];
  for (var i = 0; i < cjkRuns.length; i++) {
    var run = cjkRuns[i].replace(/今天|现在|当前|实时|最新|新闻|价格|什么|怎么|如何|需要|请问|可以|吗/g, '');
    if (run.length < 2) continue;
    if (hay.indexOf(run.slice(0, 2)) >= 0) return true;
    if (run.length >= 4 && hay.indexOf(run.slice(run.length - 2)) >= 0) return true;
  }
  for (var j = 0; j < latinRuns.length; j++) {
    if (latinRuns[j] && hay.indexOf(latinRuns[j]) >= 0) return true;
  }
  return false;
}

// ★ 2026-12-06：并行早收网。旧逻辑 Promise.allSettled 必须等最慢的死源跑完，
//   单源 7s 超时会把已经拿到结果的兜底源一起作废。改为：只要已有 >= minGood 条
//   「命中查询词」的结果，就只再等 windowMs 合并其余源，立刻返回。
function settleWithEarlyExit(jobs, query, opts) {
  var minGood = (opts && opts.minGood) || 3;
  var windowMs = (opts && opts.windowMs) || 350;
  return new Promise(function(resolve) {
    var pool = [];
    var seen = new Set();
    var pending = jobs.length;
    var finished = false;
    var timer = null;
    function finish() {
      if (finished) return;
      finished = true;
      if (timer) { clearTimeout(timer); timer = null; }
      resolve(pool);
    }
    function addRows(rows) {
      if (!Array.isArray(rows)) return;
      for (var i = 0; i < rows.length; i++) {
        var key = searchResultKey(rows[i]);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        pool.push(Object.assign({}, rows[i], { _rel: queryMatchScore(query, rows[i]) }));
      }
    }
    function maybeEarly() {
      if (finished || timer) return;
      var good = 0;
      for (var i = 0; i < pool.length; i++) if (queryHasKeywordHit(query, pool[i])) good++;
      if (good >= minGood) timer = setTimeout(finish, windowMs);
    }
    if (!pending) { finish(); return; }
    jobs.forEach(function(job) {
      Promise.resolve(job).then(function(res) {
        if (finished) return;
        addRows(res && Array.isArray(res.results) ? res.results : []);
        maybeEarly();
      }, function() {}).then(function() {
        pending--;
        if (pending <= 0) finish();
      });
    });
  });
}

// Provider 6: Bing HTML 解析（先请求 www.bing.com；失败/空结果/中文反爬假页时并行走 cn.bing.com + DDG + Yahoo + 搜狗 + RSS）
async function searchBingHtml(query, maxResults, options) {
  var primaryError = null;
  var decoyItems = null;
  var hasCjk = /[\u3400-\u9fff]/.test(String(query || ''));
  async function fetchBingHost(url) {
    var resp = await fetch(url, {
      signal: providerSignal(options, 3000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept-Language': hasCjk ? 'zh-CN,zh;q=0.9,en;q=0.8' : 'en-US,en;q=0.9',
        'Accept': 'text/html,application/xhtml+xml'
      }
    });
    if (!resp.ok) throw new Error('BingHtml status=' + resp.status);
    var bingDeclaredLen = Number(resp.headers && resp.headers.get && resp.headers.get('content-length'));
    if (Number.isFinite(bingDeclaredLen) && bingDeclaredLen > 2 * 1024 * 1024) throw new Error('BingHtml response too large');
    var html = await resp.text();
    if (Buffer.byteLength(html, 'utf8') > 2 * 1024 * 1024) throw new Error('BingHtml response too large');
    return parseBingHtmlItems(html, maxResults);
  }
  try {
    var primaryUrl = 'https://www.bing.com/search?q=' + encodeURIComponent(query) + '&count=' + (maxResults || 5);
    var primaryItems = await fetchBingHost(primaryUrl);
    if (primaryItems.length > 0 && !bingHtmlLooksLikeCjkDecoy(query, primaryItems)) {
      return { results: primaryItems.slice(0, maxResults || 5), error: null };
    }
    if (primaryItems.length > 0) {
      decoyItems = primaryItems;
      primaryError = 'BingHtml irrelevant decoy page';
    }
  } catch (e) {
    primaryError = 'BingHtml error: ' + (e.message || 'unknown');
  }
  var fallbackResponded = false;
  if (!(options && options.signal && options.signal.aborted)) {
    // 只有真的拿到条目才算「兜底源有响应」。DDG/Yahoo 返回 0 条（error='... returned 0 results'）
    // 不能当作成功响应，否则会把整条链路的全源失败伪装成「正常 0 结果」并缓存 3 分钟。
    var trackFallback = function(promise) {
      return Promise.resolve(promise).then(function(res) {
        if (res && Array.isArray(res.results) && res.results.length > 0) fallbackResponded = true;
        return res;
      });
    };
    var fallbackJobs = [
      trackFallback(searchDuckDuckGoHtml(query, maxResults, options)),
      trackFallback(searchYahooWeb(query, maxResults, options)),
      // ★ 2026-12-06：只有真的拿到条目才算「兜底有响应」。此前 RSS 全部源失败也把
      //   fallbackResponded 置 true，于是 searchWeb 认为「BingHtml 正常但 0 结果」，
      //   把一次全源故障当成「无结果」缓存 3 分钟，用户随后的重试全部命中空缓存。
      searchFreeRssFallback(query, maxResults, options).then(function(list) {
        var rssList = Array.isArray(list) ? list : [];
        if (rssList.length > 0) fallbackResponded = true;
        return { results: rssList, error: rssList.length ? null : 'RSS returned 0 results' };
      })
    ];
    // cn.bing.com 作为独立兜底源对中英文查询都尝试：www.bing.com 对云机房 IP 返回假页时，
    // cn.bing.com 往往仍能返回真实结果（此前只对中文查询启用，英文查询直接少一层兜底）。
    var cnUrl = 'https://cn.bing.com/search?q=' + encodeURIComponent(query) + '&count=' + (maxResults || 5)
      + (hasCjk ? '&setlang=zh-Hans&cc=CN' : '&setlang=en-US&cc=US');
    fallbackJobs.push(fetchBingHost(cnUrl).then(function(list) {
      var cnItems = (list && !bingHtmlLooksLikeCjkDecoy(query, list)) ? list : [];
      if (cnItems.length > 0) fallbackResponded = true;
      return { results: cnItems, error: cnItems.length ? null : 'cnBing returned 0 results' };
    }).catch(function() { return { results: [], error: 'cnBing error' }; }));
    // 搜狗移动端对中英文查询都能返回真实结果，作为独立于 Bing 的兜底源始终参与。
    fallbackJobs.push(trackFallback(searchSogouWeb(query, maxResults, options)));
    if (hasCjk) fallbackJobs.push(trackFallback(searchSogouPcWeb(query, maxResults, options)));
    var fbPool = await settleWithEarlyExit(fallbackJobs, query, { minGood: 3, windowMs: 350 });
    if (fbPool.length > 0) {
      fbPool.sort(function(a, b) { return (b._rel || 0) - (a._rel || 0); });
      return {
        results: fbPool.slice(0, maxResults || 5).map(function(it) {
          return { title: it.title, url: it.url, snippet: it.snippet, source: it.source, published_at: it.published_at || '' };
        }),
        error: null
      };
    }
  }
  // ★ 2026-12-14：被判为反爬假页（如 Speedtest.net / Google Wifi / 零汉字英文页）的结果绝不作为
  //   合法结果返回给模型，否则会污染回答并阻断后续 RelaxedRetry 与 KnowledgeFallback。
  return { results: [], error: fallbackResponded ? null : primaryError };
}

// ★ 2026-12-06 增量：所有免费源零可用结果时的「降词重试」。
//   「零可用结果」只指没有任何带 url/title 的结果，不使用「零关键词命中」这类假页判据。
//   最多重试 1 次，只跑免费源，复用 settleWithEarlyExit：慢源不会拖死已出结果的快源；
//   不触碰 DeepSeek / 付费计数，同一次失败不会被重复计数。
function hasUsableSearchResults(results) {
  if (!Array.isArray(results) || !results.length) return false;
  return results.some(function(r) {
    return !!(r && String(r.url || '').trim() && String(r.title || '').trim());
  });
}

async function searchRelaxedRetryOnce(query, maxResults, options) {
  var relaxed = relaxSearchQuery(query);
  if (!relaxed || relaxed === String(query || '').trim()) return { results: [], error: null, query: relaxed };
  var jobs = [];
  if (/[\u3400-\u9fff]/.test(relaxed)) {
    jobs.push(searchSogouPcWeb(relaxed, maxResults, options));
    jobs.push(searchSogouWeb(relaxed, maxResults, options));
  }
  jobs.push(searchDuckDuckGoHtml(relaxed, maxResults, options));
  jobs.push(fetchRssFeedsForQuery(relaxed, maxResults, options, 1800).then(function(list) { return { results: list || [], error: null }; }));
  var pool = await settleWithEarlyExit(jobs, relaxed, { minGood: 2, windowMs: 200 });
  pool.sort(function(a, b) { return (b._rel || 0) - (a._rel || 0); });
  return {
    results: pool.slice(0, maxResults || 5).map(function(it) {
      return { title: it.title, url: it.url, snippet: it.snippet, source: it.source, published_at: it.published_at || '' };
    }),
    error: null,
    query: relaxed
  };
}


function queryMatchScore(query, item) {
  var q = String(query || '').toLowerCase();
  var hay = (String(item && item.title || '') + ' ' + String(item && item.snippet || '') + ' ' + String(item && item.url || '')).toLowerCase();
  var score = (item && item.snippet && item.snippet.length > 20 ? 2 : 0) + (item && item.title && item.title.length > 6 ? 1 : 0);
  var cjkRuns = q.match(/[\u3400-\u9fff]{2,}/g) || [];
  var latinRuns = q.match(/[a-z0-9]{2,}/g) || [];
  var terms = [];
  for (var i = 0; i < cjkRuns.length; i++) {
    var run = cjkRuns[i].replace(/今天|现在|当前|实时|最新|新闻|价格|什么|怎么|如何|需要|吗|请问|可以/g, '');
    if (run.length >= 2) {
      terms.push(run.slice(0, 2));
      if (run.length >= 4) terms.push(run.slice(run.length - 2));
      if (run.length >= 3 && run.length <= 6) terms.push(run);
    }
  }
  for (var j = 0; j < latinRuns.length; j++) terms.push(latinRuns[j]);
  for (var k = 0; k < terms.length; k++) {
    if (terms[k] && hay.indexOf(terms[k]) >= 0) score += 3;
  }
  return score;
}

// 主搜索函数：按优先级依次尝试 Provider，取第一个成功的结果（避免浪费 API 配额）
// M-6: 给单个搜索 provider 套超时（Promise.race），防止无自带超时的 provider
// 挂起永久卡住整个串行搜索链并泄漏整体定时器
function withSearchProviderTimeout(providerFn, timeoutMs, externalSignal) {
  // 只接受真正的 AbortSignal；传入普通对象时忽略，而不是在 addEventListener 上抛错。
  var extSig = isAbortSignalLike(externalSignal) ? externalSignal : null;
  return new Promise(function(resolve, reject) {
    var controller = new AbortController(), settled = false;
    function finish(error, value) {
      if (settled) return; settled = true; clearTimeout(timer);
      if (extSig) { try { extSig.removeEventListener('abort', cancel); } catch (_) {} }
      if (error) { controller.abort(); reject(error); } else resolve(value);
    }
    function cancel() { finish(Object.assign(new Error('Search cancelled'), {name:'AbortError'})); }
    var timer = setTimeout(function(){finish(Object.assign(new Error('search provider timed out'),{code:'SEARCH_PROVIDER_TIMEOUT'}));}, timeoutMs);
    if(extSig){if(extSig.aborted){cancel();return;}extSig.addEventListener('abort',cancel,{once:true});}
    Promise.resolve().then(function(){if(!settled)return providerFn(controller.signal);}).then(function(value){finish(null,value);},function(error){finish(error);});
  });
}

// 同一个网页在不同搜索源里的写法略有不同（协议、www、末尾斜杠、跟踪参数），补充结果时按这个键去重。
function searchResultKey(item) {
  var raw = String(item && (item.url || item.link) || '').trim();
  if (!raw) return '';
  try {
    var u = new URL(raw);
    var keep = [];
    u.searchParams.forEach(function(value, name) { if (!/^(utm_|spm$|from$|ref$|fbclid$|gclid$)/i.test(name)) keep.push(name + '=' + value); });
    return (u.hostname.replace(/^www\./i, '') + u.pathname.replace(/\/+$/, '') + (keep.length ? '?' + keep.sort().join('&') : '')).toLowerCase();
  } catch (_) { return raw.toLowerCase(); }
}
async function searchWeb(query, maxResults, options) {
  options = options || {};
  var officialOnly = options.officialOnly === true || require('./ai-request-features').current()?.officialOnly === true;
  if(options.signal && options.signal.aborted) throw Object.assign(new Error('Search cancelled'),{name:'AbortError'});
  maxResults = Math.max(1, Math.min(50, Math.floor(maxResults) || 5));
  var searchQuery = buildSearchQuery(query);
  if (!searchQuery) searchQuery = String(query || '').trim();
  var cacheKey = createHash('sha256').update(JSON.stringify([searchQuery.trim(), maxResults, !!options.need_content, !!options.freeOnly, officialOnly, deepseekWeb.credentials(options), process.env.TAVILY_API_KEY || '', process.env.BRAVE_SEARCH_API_KEY || '', process.env.SERPER_API_KEY || '', process.env.SEARCH_API_URL || ''])).digest('hex');
  var cached = searchCache.get(cacheKey);
  if (cached && cached.results) {
    var cachedResults = cached.results.results || [];
    var cacheTtl = cachedResults.length > 0 ? SEARCH_CACHE_TTL_MS : SEARCH_EMPTY_CACHE_TTL_MS;
    if ((Date.now() - cached.ts) < cacheTtl) return Object.assign({}, cached.results, {cache_hit:true});
    searchCache.delete(cacheKey);
  }

  // 缓存大小限制（最多 500 条，超出删最旧的）
  if (searchCache.size >= 500) {
    var oldKey = searchCache.keys().next().value;
    if (oldKey) searchCache.delete(oldKey);
  }

  // 按优先级定义 provider 列表（串行：前面的成功就不走后面的，省 API 配额）
  var deepseekQuery = Array.from(searchQuery).slice(0, 128).join('');
  var providerList = [
    { name:'DeepSeek', fn:function(signal){return deepseekWeb.search(deepseekQuery,maxResults,Object.assign({},options,{signal:signal}));}, requiresEnv:'DEEPSEEK_API_KEY', enabled: !options.freeOnly && !!deepseekWeb.credentials(options) },
    { name: 'Tavily', fn: function(signal) { return searchTavily(searchQuery, maxResults, {signal:signal}); }, requiresEnv: 'TAVILY_API_KEY', enabled: !options.freeOnly && !!process.env.TAVILY_API_KEY },
    { name: 'Brave', fn: function(signal) { return searchBrave(searchQuery, maxResults, {signal:signal}); }, requiresEnv: 'BRAVE_SEARCH_API_KEY', enabled: !options.freeOnly && !!process.env.BRAVE_SEARCH_API_KEY },
    { name: 'Serper', fn: function(signal) { return searchSerper(searchQuery, maxResults, {signal:signal}); }, requiresEnv: 'SERPER_API_KEY', enabled: !options.freeOnly && !!process.env.SERPER_API_KEY },
    { name: 'CustomApi', fn: function(signal) { return searchCustomApi(searchQuery, maxResults, {signal:signal}); }, requiresEnv: 'SEARCH_API_URL', enabled: !options.freeOnly && !!process.env.SEARCH_API_URL },
    { name: 'BingHtml', fn: function(signal) { return searchBingHtml(searchQuery, maxResults, {signal:signal}); }, requiresEnv: null, enabled: true },
    { name: 'SearXNG', fn: function(signal) { return searchSearxng(searchQuery, maxResults, {signal:signal}); }, requiresEnv: null, enabled: true }
  ];

  var diagnostics = {
    query: searchQuery,
    enabled_providers: [],
    missing_env: [],
    provider_results: [],
    provider_errors: []
  };
  if (officialOnly) providerList = providerList.filter(provider => provider.name === 'DeepSeek');

  var mergedResults = [];
  var usedProvider = null;
  var supplementedBy = [];

  // 整体搜索总超时 20 秒，单 provider 上限 7 秒。
  // ★ 2026-12-05 兜底饥饿修复：provider 是串行的，付费源排在免费兜底（BingHtml/SearXNG）之前。
  //   旧逻辑下单源可用 min(7000, 剩余总时长)，若线上配了 DeepSeek/Tavily/Brave 等多个付费源
  //   且它们全部卡满，20s 总预算被逐个吃光，循环到队尾时 `Date.now() >= deadline` 直接 break，
  //   免费兜底永远没机会执行——这正是用户看到 search_web / tavily / read_web_page 全挂的根因。
  //   修法：为队尾免费兜底预留 FALLBACK_RESERVE_MS。付费源的单次超时上限被压到
  //   「(剩余总时长 - 预留) 」且不小于一个下限；免费兜底源则用满剩余总时长。
  //   这样无论前面卡多久，只要总预算没整体超时，免费兜底至少拿到预留时间窗。
  var SEARCH_TOTAL_MS = 20000;
  var SEARCH_PER_PROVIDER_MS = 7000;
  var FALLBACK_RESERVE_MS = 8000;   // 给队尾免费兜底（BingHtml + SearXNG）预留的时间
  var MIN_PAID_PROVIDER_MS = 1500;  // 付费源至少给这么长时间，短于此则直接跳过它、把时间让给兜底
  var deadline = Date.now() + SEARCH_TOTAL_MS;
  var searchTimedOut = false;
  var searchTimer = setTimeout(function() { searchTimedOut = true; }, SEARCH_TOTAL_MS);
  // 是否还存在启用的免费兜底源（requiresEnv === null 且 enabled）。
  var hasFreeFallback = providerList.some(function(p) { return p.enabled && p.requiresEnv === null; });

  for (var pi = 0; pi < providerList.length; pi++) {
    if(options.signal && options.signal.aborted){clearTimeout(searchTimer);throw Object.assign(new Error('Search cancelled'),{name:'AbortError'});}
    if (searchTimedOut || Date.now() >= deadline) break;
    var provider = providerList[pi];
    if (!provider.enabled) {
      if (!provider.skippedForQuota) diagnostics.missing_env.push(provider.requiresEnv);
      continue;
    }
    // 为付费源计算超时：若有免费兜底在排队，付费源不得吃掉预留时间。
    var remaining = deadline - Date.now();
    var providerBudget;
    if (provider.requiresEnv && hasFreeFallback) {
      var paidBudget = remaining - FALLBACK_RESERVE_MS;
      if (paidBudget < MIN_PAID_PROVIDER_MS) {
        // 剩余时间已不足以让付费源正常跑、又要保住兜底预留：跳过该付费源，
        // 记一条诊断，把时间直接留给队尾免费源。
        diagnostics.provider_errors.push({ provider: provider.name, error: 'skipped: reserve budget for free fallback' });
        continue;
      }
      providerBudget = Math.min(SEARCH_PER_PROVIDER_MS, paidBudget);
    } else {
      // 免费兜底源（或没有兜底时）：用满剩余时间与单源上限。
      providerBudget = SEARCH_PER_PROVIDER_MS;
    }
    diagnostics.enabled_providers.push(provider.name);
    try {
      var result = await withSearchProviderTimeout(provider.fn, Math.max(100, Math.min(providerBudget, deadline - Date.now())), options.signal);
      if (result.error) {
        diagnostics.provider_errors.push({ provider: provider.name, error: result.error });
      } else if (result.results && result.results.length > 0) {
        diagnostics.provider_results.push({ provider: provider.name, count: result.results.length });
        if (usedProvider) {
          // 补充阶段：只并入还没有的网址。
          var seenUrls = new Set(mergedResults.map(searchResultKey));
          for (var ri = 0; ri < result.results.length && mergedResults.length < maxResults; ri++) {
            var extraKey = searchResultKey(result.results[ri]);
            if (!extraKey || seenUrls.has(extraKey)) continue;
            seenUrls.add(extraKey); mergedResults.push(result.results[ri]);
          }
          supplementedBy.push(provider.name);
        } else {
          // 取第一个有结果的 provider
          mergedResults = result.results.slice();
          usedProvider = provider.name;
        }
        // 结果太少（少于 3 条且没到要求的数量）时，继续用不花配额的免费搜索源补齐；
        // 付费搜索源仍然是「前面成功就不走后面」，不会多花额度。
        if (mergedResults.length >= Math.min(3, maxResults) || officialOnly) break;
        providerList = providerList.map(function(item, index) { return index > pi && item.requiresEnv ? Object.assign({}, item, { enabled: false, skippedForQuota: true }) : item; });
      } else {
        diagnostics.provider_results.push({ provider: provider.name, count: 0 });
      }
    } catch (e) {
      if(options.signal && options.signal.aborted){clearTimeout(searchTimer);throw e;}
      // ★ 2026-12-06：保留真实失败原因（状态码/超时/网络错误），脱敏后写进诊断与日志。
      //   此前统一写成「搜索服务请求失败」，线上日志完全看不出是 402、超时还是 DNS 故障，
      //   导致同类问题反复"修了但没修好"。
      var safeProviderErr = String((e && (e.message || e.code)) || '搜索服务请求失败')
        .replace(/(api[_-]?key|token|bearer)\s*[=:]\s*\S+/gi, '$1=***')
        .slice(0, 140);
      diagnostics.provider_errors.push({ provider: provider.name, error: safeProviderErr });
      try { console.warn('[SEARCH-PROVIDER-FAIL] %s %s', provider.name, safeProviderErr); } catch (_) {}
    }
  }

  if(options.signal && options.signal.aborted){clearTimeout(searchTimer);throw Object.assign(new Error('Search cancelled'),{name:'AbortError'});}
  // ★ 2026-12-06 增量：原查询在所有免费源都零可用结果时，用降词后的查询再跑一轮有限重试。
  //   上限：最多 1 次；只用免费源；整体仍受上面的 20s deadline 约束（不延长总预算）。
  //   解析失败 / 超时 / 结构变化一律静默跳过，不打断后续 KnowledgeFallback。
  if (!hasUsableSearchResults(mergedResults) && !officialOnly && !searchTimedOut && Date.now() < deadline - 600) {
    var relaxedForRetry = relaxSearchQuery(searchQuery);
    if (relaxedForRetry && relaxedForRetry !== searchQuery && !(options.signal && options.signal.aborted)) {
      diagnostics.enabled_providers.push('RelaxedRetry');
      diagnostics.relaxed_query = relaxedForRetry;
      try {
        var relaxedRes = await withSearchProviderTimeout(
          function(signal) { return searchRelaxedRetryOnce(searchQuery, maxResults, { signal: signal }); },
          Math.max(400, Math.min(2600, deadline - Date.now() - 200)),
          options.signal
        );
        if (relaxedRes && hasUsableSearchResults(relaxedRes.results)) {
          mergedResults = relaxedRes.results.slice(0, maxResults);
          usedProvider = 'RelaxedRetry';
          diagnostics.provider_results.push({ provider: 'RelaxedRetry', count: mergedResults.length, query: relaxedForRetry });
        }
      } catch (eRelaxed) {
        if (options.signal && options.signal.aborted) { clearTimeout(searchTimer); throw eRelaxed; }
        diagnostics.provider_errors.push({ provider: 'RelaxedRetry', error: 'relaxed retry failed' });
      }
    }
  }

  // 最后兜底：若前面所有网页/新闻源均无结果（常见于非新闻类的概念/实体查询被 Bing 反爬且新闻 RSS 无命中），
  // 用零密钥 Wikipedia + DuckDuckGo Instant Answer 抢救，不占用付费配额且不影响官方专用模式。
  if (mergedResults.length === 0 && !officialOnly && !searchTimedOut && Date.now() < deadline - 400) {
    diagnostics.enabled_providers.push('KnowledgeFallback');
    try {
      var kbRes = await withSearchProviderTimeout(
        function(signal) { return searchFreeKnowledgeFallback(searchQuery, maxResults, { signal: signal }); },
        Math.max(400, Math.min(3000, deadline - Date.now())),
        options.signal
      );
      if (kbRes && kbRes.error) {
        diagnostics.provider_errors.push({ provider: 'KnowledgeFallback', error: kbRes.error });
      } else if (kbRes && Array.isArray(kbRes.results) && kbRes.results.length > 0) {
        diagnostics.provider_results.push({ provider: 'KnowledgeFallback', count: kbRes.results.length });
        mergedResults = kbRes.results.slice(0, maxResults);
        usedProvider = 'KnowledgeFallback';
      }
    } catch (eKb) {
      if (options.signal && options.signal.aborted) { clearTimeout(searchTimer); throw eKb; }
      diagnostics.provider_errors.push({ provider: 'KnowledgeFallback', error: '知识兜底请求失败' });
    }
  }
  if(options.signal && options.signal.aborted){clearTimeout(searchTimer);throw Object.assign(new Error('Search cancelled'),{name:'AbortError'});}
  if (officialOnly && !usedProvider && diagnostics.provider_results.some(item => item.provider === 'DeepSeek')) usedProvider = 'DeepSeek';
  var finalResult = {
    results: mergedResults,
    diagnostics: diagnostics,
    cache_hit: false,
    used_provider: usedProvider
  };
  if (supplementedBy.length) finalResult.supplemented_by = supplementedBy;
  if (officialOnly && usedProvider !== 'DeepSeek') {
    finalResult.error = 'DeepSeek 官方搜索暂不可用，本次未使用第三方搜索。';
    finalResult.code = 'official_search_unavailable';
  }

  // 任一 provider 成功返回（哪怕是 0 条）才算「有效空结果」；只有所有已启用 provider 都抛错
  // （provider_results 为空）才是服务故障。混合场景（部分失败 + 部分 0 条）也不写负缓存：
  // 目录/外网抖动时把一次失败缓存 3 分钟，会让用户随后的重试全部直接命中空缓存。
  var anyProviderResponded = diagnostics.provider_results.length > 0;
  var isProviderOutage = mergedResults.length === 0 && diagnostics.provider_errors.length > 0 && !anyProviderResponded;
  var shouldCacheEmpty = mergedResults.length === 0 && diagnostics.provider_errors.length === 0;
  if (!isProviderOutage && (mergedResults.length > 0 || shouldCacheEmpty)) {
    var cacheTtl = mergedResults.length > 0 ? SEARCH_CACHE_TTL_MS : SEARCH_EMPTY_CACHE_TTL_MS;
    searchCache.set(cacheKey, { ts: Date.now(), results: finalResult, expiresAt: Date.now() + cacheTtl });
    limitSearchCacheSize();
  }
  clearTimeout(searchTimer);

  if (searchTimedOut && mergedResults.length === 0) {
    console.warn('[SEARCH] total search timeout (20s) for:', searchQuery);
  }

  return finalResult;
}

module.exports = {
  searchResultKey,
  searchWeb: async (...args) => require('./ai-request-features').search(() => searchWeb(...args)),
  searchTavily: async (...args) => require('./ai-request-features').search(() => searchTavily(...args)),
  searchBrave: searchBrave,
  searchSerper: searchSerper,
  searchCustomApi: searchCustomApi,
  searchSearxng: searchSearxng,
  searchBingHtml: searchBingHtml,
  searchDuckDuckGoHtml: searchDuckDuckGoHtml,
  searchYahooWeb: searchYahooWeb,
  searchSogouWeb: searchSogouWeb,
  searchSogouPcWeb: searchSogouPcWeb,
  searchFreeKnowledgeFallback: searchFreeKnowledgeFallback,
  parseDuckDuckGoHtmlItems: parseDuckDuckGoHtmlItems,
  parseYahooHtmlItems: parseYahooHtmlItems,
  parseSogouMobileItems: parseSogouMobileItems,
  parseSogouPcItems: parseSogouPcItems,
  unwrapSogouPcRedirectUrl: unwrapSogouPcRedirectUrl,
  searchRelaxedRetryOnce: searchRelaxedRetryOnce,
  hasUsableSearchResults: hasUsableSearchResults,
  parseRssSearchItems: parseRssSearchItems,
  relaxSearchQuery: relaxSearchQuery,
  buildSearchQuery: buildSearchQuery,
  cleanSearchResults: cleanSearchResults,
  withSearchProviderTimeout: withSearchProviderTimeout,
  // for health diagnostics / tests
  _searchCache: typeof searchCache !== "undefined" ? searchCache : null
};
