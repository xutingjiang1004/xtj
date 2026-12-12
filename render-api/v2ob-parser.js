'use strict';
/**
 * v2ob 分享链接解析（2026-12-11）
 *
 * 把抖音 / 小红书 / 快手 / B站 / 西瓜视频 等平台的分享链接交给 v2ob.com 解析，
 * 取回标题、封面、图片直链数组（images[]）与视频直链。
 *
 * 为什么用无头浏览器而不是直接 fetch：
 *   v2ob 的 /api?url= 带一次性签名（HMAC-SHA256 token + PBKDF2/AES-GCM 设备指纹），
 *   且 token 与服务端会话绑定、用完即废。我们复刻了签名算法（HMAC + PBKDF2 10万次
 *   + AES-GCM，逐字节验证一致），但服务端仍拒绝非它自己页面当场生成的 token（403）。
 *   因此改用无头浏览器打开 v2ob 页面，让它自己的 JS 生成签名并请求，我们只截获响应。
 *
 * 设计：
 *   - 浏览器单例惰性启动，避免每次请求都开进程；并发用队列串行化（Render starter 资源有限）。
 *   - 单次解析硬超时，失败自动关闭页面释放资源。
 *   - 只做解析取数，不落库、不代理图片字节（返回直链，前端按原样展示）。
 */
function cleanLinkInput(v) {
  return String(v == null ? '' : v).replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 2000);
}

let chromiumPromise = null;
let browser = null;
let queueTail = Promise.resolve();

// ★ 2026-12-12：放宽到 5 分钟预算。v2ob 走 Cloudflare Turnstile 验证 + 第三方解析，
//   Render 数据中心 IP 偶发要等更久；给足时间避免误判失败。
const NAV_TIMEOUT = 35000;        // 页面导航/元素等待（原 20s）；3次×35+60=285s < guard 290s
const PARSE_TIMEOUT = 60000;      // 单次点击后等解析响应（原 30s）
const MAX_ATTEMPTS = 3;           // 失败重试次数（原 2）
const V2OB_HOME = 'https://www.v2ob.com/';

function getChromium() {
  if (!chromiumPromise) {
    chromiumPromise = (async () => {
      const pw = require('playwright');
      const fs = require('fs');
      const baseArgs = ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'];
      // 依次尝试：系统 chromium → @sparticuz/chromium（Render 自带二进制）→ playwright 自带。
      // Render 上 playwright 的浏览器二进制常常没装成功（headless-shell 缺失），
      // 因此优先用随 npm 包分发的 @sparticuz/chromium，避免运行时下载。
      const candidates = ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'];
      for (const p of candidates) {
        if (fs.existsSync(p)) return await pw.chromium.launch({ headless: true, executablePath: p, args: baseArgs });
      }
      try {
        const spMod = require('@sparticuz/chromium');
        // ★ 158.x 起包导出改为 ESM 风格：Chromium 类挂在 .default 上，顶层只有
        //   { __esModule, default, inflate, setupLambdaEnvironment }，直接调用
        //   spMod.executablePath() 会 TypeError（旧版是顶层方法）。这里同时兼容新旧两种结构。
        const sparticuz = (spMod && typeof spMod.executablePath === 'function') ? spMod : (spMod && spMod.default);
        if (!sparticuz || typeof sparticuz.executablePath !== 'function') {
          throw new Error('@sparticuz/chromium 导出结构不兼容：找不到 executablePath()');
        }
        // executablePath() 会把包内的 chromium 解压到 /tmp 并返回路径；不要预先 existsSync 判断。
        const exe = await sparticuz.executablePath();
        if (exe) {
          // @sparticuz 自带针对 serverless 优化的参数集，直接用它的（避免与我们基础参数冲突）。
          return await pw.chromium.launch({ headless: true, executablePath: exe, args: sparticuz.args || baseArgs });
        }
      } catch (eSpar) { console.warn('[v2ob] @sparticuz launch failed:', eSpar && eSpar.message); }
      // 最后退回 playwright 自带（本地开发装过 playwright install 时可用）
      return await pw.chromium.launch({ headless: true, args: baseArgs });
    })().catch(err => { chromiumPromise = null; throw err; });
  }
  return chromiumPromise;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// 把 v2ob 返回的 data 规整成前端好用的结构（只保留 https 直链）。
function normalizeData(raw) {
  if (!raw || typeof raw !== 'object') return null;
  // 只保留 https 直链：避免把 http 图片混进聊天页（混合内容被浏览器拦截，且不安全）。
  const cleanUrl = u => (typeof u === 'string' && /^https:\/\//i.test(u)) ? u : null;
  const images = Array.isArray(raw.images)
    ? raw.images.map(cleanUrl).filter(Boolean)
    : (Array.isArray(raw.imsges) ? raw.imsges.map(cleanUrl).filter(Boolean) : []);
  const title = typeof raw.title === 'string' ? raw.title.slice(0, 300) : '';
  const cover = cleanUrl(raw.cover);
  const url = cleanUrl(raw.url);
  if (!images.length && !url && !cover) return null;
  return {
    title: title,
    cover: cover,
    url: url,          // 视频直链（若内容是视频）
    images: images,    // 图片直链数组（用户要的「照片」）
    author: typeof raw.author === 'string' ? raw.author.slice(0, 100) : null,
    time: raw.time != null ? String(raw.time).slice(0, 40) : null
  };
}

async function parseOnce(link) {
  const b = await getChromium();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  let captured = null;
  try {
    page.on('response', async resp => {
      if (!/\/api\?url=/.test(resp.url())) return;
      try {
        const j = await resp.json();
        if (j && j.code === 200 && j.data) captured = normalizeData(j.data);
      } catch (_) {}
    });
    // ★ 2026-12-12：v2ob 的「获取下载链接」按钮在 Cloudflare Turnstile 验证期间虽已 visible，
    //   但 Playwright 的 actionability 检查（stable/enabled/receives-events）会一直卡住，
    //   直到 click 默认 30s 超时——实测有一次因此耗时 149s 才失败，前端被 Safari 掐断成 Load failed。
    //   对策：force 跳过 actionability 直接派发点击 + DOM click 兜底 + 失败快速 reload 重试一次。
    for (let attempt = 1; attempt <= MAX_ATTEMPTS && !captured; attempt++) {
      try {
        if (attempt === 1) await page.goto(V2OB_HOME, { waitUntil: 'domcontentloaded', timeout: NAV_TIMEOUT });
        else await page.reload({ waitUntil: 'domcontentloaded', timeout: NAV_TIMEOUT });
        // ★ 性能优化：不再固定 sleep 2500ms。等输入框与按钮都就绪即提交（通常 <1s），
        //   既保证脚本初始化完成，又不浪费 2.5s 死等。
        const input = page.locator('input[placeholder*="粘贴"]').first();
        await input.waitFor({ state: 'visible', timeout: NAV_TIMEOUT });
        const btn = page.getByRole('button', { name: '获取下载链接' }).first();
        await btn.waitFor({ state: 'visible', timeout: 15000 });
        // Cloudflare Turnstile 脚本就绪信号：按钮从 disabled 变可用 / 页面 readyState complete。
        // 最多再等 1.5s，不阻塞；有就等，没有直接走。
        await page.waitForFunction(function() {
          return document.readyState === 'complete';
        }, null, { timeout: 1500 }).catch(function() {});
        await input.fill(link);
        try { await btn.click({ force: true, timeout: 15000 }); }
        catch (_) {
          // DOM 层直接触发 click，绕过遮挡层导致的 actionability 卡死。
          await page.evaluate(() => {
            const list = Array.from(document.querySelectorAll('button, [role="button"]'));
            const hit = list.find(x => /获取下载链接/.test((x.textContent || '') + (x.getAttribute('aria-label') || '')));
            if (hit) hit.click();
          }).catch(() => {});
        }
        // 等解析响应（单次最多 60s，轮询间隔 200ms 更快截获）。
        const deadline = Date.now() + PARSE_TIMEOUT;
        while (!captured && Date.now() < deadline) await sleep(200);
      } catch (e) {
        console.warn('[v2ob] parse attempt ' + attempt + ':', e && e.message);
      }
    }
    return captured;
  } finally {
    try { await page.close(); } catch (_) {}
    try { await ctx.close(); } catch (_) {}
  }
}

/**
 * 解析分享链接。串行执行，避免 Render 上并发开页面拖垮内存。
 * @param {string} link 用户粘贴的分享链接（完整 URL）
 * @returns {Promise<{ok:boolean, data?:object, error?:string}>}
 */
function parseShareLink(link) {
  const job = queueTail.then(async () => {
    const clean = cleanLinkInput(link);
    if (!/^https?:\/\//i.test(clean)) return { ok: false, error: '请提供完整的 http(s) 链接' };
    try {
      const data = await parseOnce(clean);
      if (!data) return { ok: false, error: '未能解析该链接（平台不支持、内容已删除或解析服务暂不可用）' };
      return { ok: true, data };
    } catch (err) {
      const msg = String(err && err.message || err);
      // 浏览器进程可能坏了，重置以便下次重开
      if (/browser|target|closed|crash/i.test(msg)) { try { browser && browser.close(); } catch (_) {} browser = null; chromiumPromise = null; }
      return { ok: false, error: '解析失败：' + msg.slice(0, 120) };
    }
  });
  // 无论成功失败都让队列继续
  queueTail = job.catch(() => {});
  return job;
}

/**
 * 预热浏览器：后台把 @sparticuz/chromium 的 73MB 二进制解压到 /tmp 并启动实例。
 * 服务启动后异步调用，让用户的首次解析不必等冷启动（实测冷启动 ~90s，热实例 ~6s）。
 * 失败不影响服务，真正解析时会再按 getChromium 的正常路径重试。
 */
function warmup() {
  return getChromium().then(function() { return true; }).catch(function(e) {
    console.warn('[v2ob] warmup failed (will retry on demand):', e && e.message);
    return false;
  });
}

module.exports = { parseShareLink, normalizeData, warmup };
