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

const NAV_TIMEOUT = 20000;
const PARSE_TIMEOUT = 30000;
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
    await page.goto(V2OB_HOME, { waitUntil: 'domcontentloaded', timeout: NAV_TIMEOUT });
    // 等页面安全验证（Cloudflare Turnstile managed）脚本就绪后再提交，否则按钮点击可能被吞。
    await sleep(2500);
    const input = page.locator('input[placeholder*="粘贴"]').first();
    await input.waitFor({ state: 'visible', timeout: NAV_TIMEOUT });
    await input.fill(link);
    const btn = page.getByRole('button', { name: '获取下载链接' }).first();
    await btn.waitFor({ state: 'visible', timeout: 10000 });
    await btn.click();
    // 等响应被截获（最多 PARSE_TIMEOUT）
    const deadline = Date.now() + PARSE_TIMEOUT;
    while (!captured && Date.now() < deadline) await sleep(300);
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

module.exports = { parseShareLink, normalizeData };
