'use strict';

const crypto = require('node:crypto');
const { canUserViewPost, stripPostVisibilityAudience } = require('./post-visibility');
const { loadPostAttachments } = require('./post-attachments');
const { PHOTO_BUCKET, livePhoto, canReadPhoto, canReadSharedPhoto, originalPhotoPath, photoMediaUrl } = require('./photo-access');
const { catPostImageParts } = require('./cat-post-images');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHARE_PHOTO_RE = /(?:https?:\/\/[^\s<>"'`]+)?\/share\/photos\/([A-Za-z0-9_-]{60,6000})/g;
const SHARE_POST_RE = /(?:https?:\/\/[^\s<>"'`]+)?\/share\/posts\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;
// 2026-12-01：站内搜索结果的 source_id 是帖子/照片 UUID。AI 常把它拼成
// /share/photos/<uuid> 传给 inspect_site_content，此前 parseSiteShareUrl 只认
// 60+ 字符的加密分享 token，UUID 恒解析失败，报出「明明是站内链接却说不支持」并反复重试。
// 统一把「带横线 UUID / 32 位无横线 hex」规范化，供按 id 直读（仍走 canReadPhoto 鉴权）。
function normalizeUuid(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (UUID_RE.test(s)) return s.toLowerCase();
  if (/^[0-9a-f]{32}$/i.test(s)) {
    return (s.slice(0, 8) + '-' + s.slice(8, 12) + '-' + s.slice(12, 16) + '-' + s.slice(16, 20) + '-' + s.slice(20)).toLowerCase();
  }
  return null;
}

function clip(value, max) {
  const s = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, Math.max(0, max - 1)) + '…' : s;
}

function parseJsonSafe(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try { const v = JSON.parse(String(raw)); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; }
}

function parseSiteShareUrl(rawUrl) {
  const raw = String(rawUrl || '').trim();
  if (!raw) return null;
  let pathname = raw;
  if (/^https?:\/\//i.test(raw)) {
    try { pathname = new URL(raw).pathname || ''; } catch (_) { return null; }
  }
  const pm = pathname.match(/^\/share\/photos\/([A-Za-z0-9_-]{60,6000})\/?$/);
  if (pm) return { kind: 'share_photos', token: pm[1], raw };
  const sm = pathname.match(/^\/share\/posts\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i);
  if (sm) return { kind: 'share_post', id: sm[1].toLowerCase(), raw };
  // 2026-12-01：兼容 /share/photos/<uuid>、/share/posts/<uuid> 这类「站内对象 id」形态，
  // 直接按 id 读取，而不是当成分享 token 解析失败后反复报错重试。
  const idMatch = pathname.match(/^\/share\/(photos|posts)\/([0-9a-f-]{32,36})\/?$/i);
  if (idMatch) {
    const id = normalizeUuid(idMatch[2]);
    if (id) return { kind: idMatch[1].toLowerCase() === 'photos' ? 'photo' : 'post', id: id, raw };
  }
  return null;
}

function extractSiteShareLinks(text) {
  const src = String(text || '');
  const found = [];
  const seen = new Set();
  let m;
  SHARE_PHOTO_RE.lastIndex = 0;
  while ((m = SHARE_PHOTO_RE.exec(src)) !== null && found.length < 3) {
    const raw = m[0].replace(/[),.;:!?，。！？；：、\]）】》>]+$/, '');
    const parsed = parseSiteShareUrl(raw);
    if (parsed && !seen.has('p:' + parsed.token)) {
      seen.add('p:' + parsed.token);
      found.push(parsed);
    }
  }
  SHARE_POST_RE.lastIndex = 0;
  while ((m = SHARE_POST_RE.exec(src)) !== null && found.length < 4) {
    const raw = m[0].replace(/[),.;:!?，。！？；：、\]）】》>]+$/, '');
    const parsed = parseSiteShareUrl(raw);
    if (parsed && !seen.has('s:' + parsed.id)) {
      seen.add('s:' + parsed.id);
      found.push(parsed);
    }
  }
  return found;
}

async function downloadPhotoAsDataUrl({ row, supabase, supabaseUrl, sharp }) {
  const path = originalPhotoPath(row, supabaseUrl);
  if (!path || !supabase || !supabase.storage) return null;
  const { photoThumbPath } = require('./media-previews');
  const thumbKey = photoThumbPath(path);
  let buf = null;
  try {
    const tRes = await supabase.storage.from(PHOTO_BUCKET).download(thumbKey);
    if (tRes && !tRes.error && tRes.data) {
      if (typeof tRes.data.size === 'number' && tRes.data.size > 15 * 1024 * 1024) return null;
      buf = Buffer.from(await tRes.data.arrayBuffer());
    }
  } catch (_) {}
  if (!buf) {
    try {
      const oRes = await supabase.storage.from(PHOTO_BUCKET).download(path);
      if (oRes && !oRes.error && oRes.data) {
        if (typeof oRes.data.size === 'number' && oRes.data.size > 15 * 1024 * 1024) return null;
        buf = Buffer.from(await oRes.data.arrayBuffer());
      }
    } catch (_) {}
  }
  if (!buf || !buf.length || buf.length > 15 * 1024 * 1024) return null;
  if (sharp) {
    try {
      const jpeg = await sharp(buf, { failOn: 'none', limitInputPixels: 40000000 })
        .rotate()
        .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 82, mozjpeg: true })
        .toBuffer();
      if (jpeg && jpeg.length && jpeg.length <= 1500000) {
        return 'data:image/jpeg;base64,' + jpeg.toString('base64');
      }
    } catch (_) {}
  }
  if (buf.length <= 1500000) {
    const head = buf.subarray(0, 12);
    const mime = (head[0] === 0x89 && head[1] === 0x50) ? 'image/png'
      : (head[0] === 0x52 && head[1] === 0x49 && head[8] === 0x57 && head[9] === 0x45) ? 'image/webp'
      : 'image/jpeg';
    return 'data:' + mime + ';base64,' + buf.toString('base64');
  }
  return null;
}

function createAiSiteEcosystem(deps) {
  const d = deps || {};
  const supabase = d.supabase;
  const sharp = d.sharp || null;
  const siteText = d.siteText || (v => String(v == null ? '' : v));
  const isNormalPost = d.isNormalPost || (() => true);
  const makeCard = d.makeCard || ((type, title, data) => ({ protocol: 'xtj.ai.ui.v1', id: 'card_' + crypto.randomUUID(), type, title, data: data || {}, actions: [] }));
  const siteResult = d.siteResult || ((source, id, title, snippet, createdAt, target) => ({ source, source_id: id, title, snippet, created_at: createdAt, jump_target: target }));
  const getPhotoCodec = () => {
    const pa = typeof d.getPhotoAccess === 'function' ? d.getPhotoAccess() : d.photoAccess;
    return pa && pa.codec ? pa.codec : null;
  };
  const getSupabaseUrl = () => (typeof d.getSupabaseUrl === 'function' ? d.getSupabaseUrl() : (d.supabaseUrl || ''));

  async function describeImagesWithVision(imageParts, question, contextText, ctx) {
    if (!imageParts || !imageParts.length || typeof d.describeImages !== 'function') return '';
    try {
      return String(await d.describeImages(imageParts, question, contextText, ctx) || '').trim();
    } catch (_) {
      return '';
    }
  }

  async function loadSharedPhotosByToken(token, wantImages) {
    const codec = getPhotoCodec();
    if (!codec) return { error: '照片分享解码服务暂不可用' };
    const grant = codec.read(token);
    if (!grant) return { error: '该照片分享链接无效或已过期' };
    const res = await supabase.from('posts')
      .select('id,user_name,content,media_type,media_url,created_at,visibility,views,is_deleted')
      .in('id', grant.ids)
      .eq('media_type', '__photo_wall__');
    if (res.error) return { error: '暂时无法读取该分享照片，请稍后再试' };
    const order = new Map(grant.ids.map((id, idx) => [id.toLowerCase(), idx]));
    const rows = (res.data || [])
      .filter(row => canReadSharedPhoto(row, grant))
      .sort((a, b) => (order.get(String(a.id).toLowerCase()) ?? 999) - (order.get(String(b.id).toLowerCase()) ?? 999));
    if (!rows.length) return { error: '该分享链接中的照片已不存在或无权查看' };
    const dataUrls = [];
    if (wantImages) {
      for (const row of rows.slice(0, 3)) {
        const dataUrl = await downloadPhotoAsDataUrl({ row, supabase, supabaseUrl: getSupabaseUrl(), sharp });
        if (dataUrl) dataUrls.push(dataUrl);
      }
    }
    return { rows, grant, dataUrls };
  }

  async function loadPostById(postId, actor, wantImages) {
    const res = await supabase.from('posts')
      .select('id,user_name,content,media_type,media_url,created_at,visibility,is_deleted')
      .eq('id', postId)
      .maybeSingle();
    if (res.error) return { error: '暂时无法读取该帖子，请稍后再试' };
    const row = res.data;
    if (!row || !isNormalPost(row) || !canUserViewPost(row, actor)) {
      return { error: '没有找到这条帖子，或你当前没有权限查看' };
    }
    const safeRow = stripPostVisibilityAudience(row, actor);
    const plain = clip(siteText(safeRow.content, 2000), 1500);
    const [attRes, cmtRes, likeRes] = await Promise.allSettled([
      loadPostAttachments(supabase, [safeRow]),
      supabase.from('comments').select('id,user_name,content,created_at', { count: 'exact' }).eq('post_id', postId).order('created_at', { ascending: false }).limit(8),
      supabase.from('likes').select('id', { count: 'exact', head: true }).eq('post_id', postId)
    ]);
    const enriched = attRes.status === 'fulfilled' && Array.isArray(attRes.value) && attRes.value[0] ? attRes.value[0] : safeRow;
    const comments = cmtRes.status === 'fulfilled' && cmtRes.value && !cmtRes.value.error ? (cmtRes.value.data || []) : [];
    const commentCount = cmtRes.status === 'fulfilled' && cmtRes.value && Number.isFinite(cmtRes.value.count) ? cmtRes.value.count : comments.length;
    const likeCount = likeRes.status === 'fulfilled' && likeRes.value && Number.isFinite(likeRes.value.count) ? likeRes.value.count : 0;
    let imageParts = [];
    if (wantImages) {
      imageParts = await catPostImageParts({ post: enriched, supabase, supabaseUrl: getSupabaseUrl() });
    }
    return { row: enriched, plain, comments, commentCount, likeCount, imageParts };
  }

  // Used by /api/agent/chat/stream to give the primary vision turn direct pixel sight
  // of authorized /share/photos/:token and /share/posts/:id URLs pasted in user messages.
  async function resolveSiteShareContext(message, userName) {
    const links = extractSiteShareLinks(message);
    if (!links.length) return { matchedUrls: new Set(), visionImageUrls: [], messagesInject: [], cards: [] };
    const matchedUrls = new Set();
    const visionImageUrls = [];
    const messagesInject = [];
    const cards = [];
    for (const link of links) {
      if (link.kind === 'share_photos') {
        matchedUrls.add(link.raw);
        const loaded = await loadSharedPhotosByToken(link.token, true);
        if (loaded.error) {
          messagesInject.push({
            role: 'system',
            content: '【站内照片分享链接读取结果】\n链接：' + link.raw + '\n状态：' + loaded.error
          });
          continue;
        }
        const rows = loaded.rows;
        loaded.dataUrls.forEach(u => { if (visionImageUrls.length < 3) visionImageUrls.push(u); });
        const metaLines = rows.slice(0, 6).map((r, i) => {
          const meta = parseJsonSafe(r.content);
          const cap = clip(meta.caption || '', 120);
          return (i + 1) + '. 作者 ' + (r.user_name || '未知') + '｜时间 ' + String(r.created_at || '').slice(0, 16).replace('T', ' ') +
            (r.views != null ? ('｜浏览 ' + r.views) : '') +
            (meta.width && meta.height ? ('｜尺寸 ' + meta.width + '×' + meta.height) : '') +
            (cap ? ('｜说明：' + cap) : '');
        });
        messagesInject.push({
          role: 'system',
          content:
            '【站内照片分享链接 · 已鉴权直读并附上原图画面】\n' +
            '本次分享共包含 ' + rows.length + ' 张照片（分享人：' + loaded.grant.by + '），已将前 ' + loaded.dataUrls.length + ' 张照片的实际画面直接附在用户消息图片中供你查看：\n' +
            metaLines.join('\n') +
            '\n请直接根据已附上的图片画面和以上信息回答用户，不要声称链接里没有图片或需要登录。'
        });
        const cardResults = rows.slice(0, 6).map(r => {
          const meta = parseJsonSafe(r.content);
          return siteResult('photos', r.id, (r.user_name || '站内') + ' 的照片', clip(meta.caption || '站内分享照片', 100), r.created_at, {
            type: 'photo', post_id: r.id, image_url: photoMediaUrl(r.id), user_name: r.user_name || ''
          });
        });
        cards.push(makeCard('search_results', '分享照片 · ' + rows.length + ' 张', { results: cardResults }));
      } else if (link.kind === 'share_post') {
        matchedUrls.add(link.raw);
        const loaded = await loadPostById(link.id, userName || '', true);
        if (loaded.error) {
          messagesInject.push({
            role: 'system',
            content: '【站内帖子分享链接读取结果】\n链接：' + link.raw + '\n状态：' + loaded.error
          });
          continue;
        }
        loaded.imageParts.forEach(p => {
          const u = p && p.image_url && p.image_url.url;
          if (u && visionImageUrls.length < 3) visionImageUrls.push(u);
        });
        const r = loaded.row;
        messagesInject.push({
          role: 'system',
          content:
            '【站内帖子分享链接 · 已鉴权直读】\n' +
            '作者：' + (r.user_name || '未知') + '｜时间：' + String(r.created_at || '').slice(0, 16).replace('T', ' ') +
            '｜点赞 ' + loaded.likeCount + '｜评论 ' + loaded.commentCount +
            (loaded.imageParts.length ? ('｜已附上 ' + loaded.imageParts.length + ' 张帖子图片供直接查看') : '') +
            '\n正文：' + (loaded.plain || '（无文字）')
        });
        cards.push(makeCard('search_results', '站内帖子', {
          results: [siteResult('posts', r.id, (r.user_name || '用户') + ' 的帖子', clip(loaded.plain || '站内帖子', 100), r.created_at, { type: 'post', post_id: r.id })]
        }));
      }
    }
    return { matchedUrls, visionImageUrls, messagesInject, cards };
  }

  // Tool backend: inspect_site_content
  async function inspectSiteContent(args, ctx) {
    const actor = String(ctx && ctx.userName || '').trim();
    const url = String(args && args.url || '').trim();
    let kind = String(args && args.kind || '').trim().toLowerCase();
    let id = String(args && args.id || '').trim().toLowerCase();
    const question = clip(args && args.question, 300);

    if (url) {
      const parsed = parseSiteShareUrl(url);
      if (!parsed) return { error: '暂仅支持站内 /share/photos/... 或 /share/posts/... 链接；外部网页请使用 read_web_page' };
      if (parsed.kind === 'share_photos') {
        const loaded = await loadSharedPhotosByToken(parsed.token, true);
        if (loaded.error) return { error: loaded.error };
        const rows = loaded.rows;
        const lines = ['分享包含 ' + rows.length + ' 张照片（分享人：' + loaded.grant.by + '）：'];
        rows.slice(0, 8).forEach((r, idx) => {
          const meta = parseJsonSafe(r.content);
          lines.push((idx + 1) + '. 作者 ' + (r.user_name || '未知') + '｜' + String(r.created_at || '').slice(0, 16).replace('T', ' ') +
            (r.views != null ? ('｜浏览 ' + r.views) : '') +
            (meta.width && meta.height ? ('｜' + meta.width + '×' + meta.height) : '') +
            (meta.caption ? ('｜描述：' + clip(meta.caption, 120)) : ''));
        });
        if (loaded.dataUrls.length) {
          const parts = loaded.dataUrls.map(u => ({ type: 'image_url', image_url: { url: u, detail: 'high' } }));
          const desc = await describeImagesWithVision(parts, question || '请准确描述照片画面中的主体、人物（若是公众人物请准确识别）、环境与细节', lines.join('\n'), ctx);
          if (desc) lines.push('\n【图片画面识别】\n' + desc);
        }
        const results = rows.slice(0, 6).map(r => {
          const meta = parseJsonSafe(r.content);
          return siteResult('photos', r.id, (r.user_name || '站内') + ' 的照片', clip(meta.caption || '站内照片', 100), r.created_at, {
            type: 'photo', post_id: r.id, image_url: photoMediaUrl(r.id), user_name: r.user_name || ''
          });
        });
        return { content: lines.join('\n'), results_count: rows.length, cards: [makeCard('search_results', '分享照片 · ' + rows.length + ' 张', { results })] };
      }
      // share_post 走按 post id 读取；新加的 photo/post 直读形态按各自 kind 读取。
      kind = parsed.kind === 'photo' ? 'photo' : 'post';
      id = parsed.id;
    }

    id = normalizeUuid(id) || id;
    if (!UUID_RE.test(id)) return { error: '请提供有效的帖子或照片 UUID 编号' };

    if (kind === 'post') {
      const loaded = await loadPostById(id, actor, true);
      if (loaded.error) return { error: loaded.error };
      const r = loaded.row;
      const lines = [
        '帖子作者：' + (r.user_name || '未知') + '｜时间：' + String(r.created_at || '').slice(0, 16).replace('T', ' ') + '｜可见性：' + (r.visibility || 'public'),
        '互动：点赞 ' + loaded.likeCount + '｜评论 ' + loaded.commentCount + (loaded.imageParts.length ? ('｜图片 ' + loaded.imageParts.length + ' 张') : ''),
        '正文：' + (loaded.plain || '（无文字内容）')
      ];
      if (loaded.comments.length) {
        lines.push('最近评论：');
        loaded.comments.slice(0, 6).forEach(c => {
          lines.push('· ' + (c.user_name || '用户') + '：' + clip(c.content, 120));
        });
      }
      if (loaded.imageParts.length) {
        const desc = await describeImagesWithVision(loaded.imageParts, question || '请准确描述帖子图片内容、关键细节与可辨识公众人物', lines.join('\n'), ctx);
        if (desc) lines.push('\n【帖子图片识别】\n' + desc);
      }
      return {
        content: lines.join('\n'),
        results_count: 1,
        cards: [makeCard('search_results', '帖子详情', {
          results: [siteResult('posts', r.id, (r.user_name || '用户') + ' 的帖子', clip(loaded.plain || '帖子', 100), r.created_at, { type: 'post', post_id: r.id })]
        })]
      };
    }

    if (kind === 'photo') {
      if (!actor || (ctx && ctx.guest)) return { error: '查看照片墙照片详情需要先登录' };
      const res = await supabase.from('posts')
        .select('id,user_name,content,media_type,media_url,created_at,visibility,views,is_deleted')
        .eq('id', id)
        .eq('media_type', '__photo_wall__')
        .maybeSingle();
      if (res.error) return { error: '暂时无法读取该照片，请稍后再试' };
      const row = res.data;
      if (!row || !livePhoto(row) || !canReadPhoto(row, actor)) {
        return { error: '没有找到这张照片，或你当前没有权限查看' };
      }
      const meta = parseJsonSafe(row.content);
      const lines = [
        '照片作者：' + (row.user_name || '未知') + '｜时间：' + String(row.created_at || '').slice(0, 16).replace('T', ' ') +
          '｜浏览 ' + (row.views || 0) + (meta.width && meta.height ? ('｜尺寸 ' + meta.width + '×' + meta.height) : ''),
        '描述：' + (clip(meta.caption, 300) || '（无文字描述）')
      ];
      const dataUrl = await downloadPhotoAsDataUrl({ row, supabase, supabaseUrl: getSupabaseUrl(), sharp });
      if (dataUrl) {
        const desc = await describeImagesWithVision([{ type: 'image_url', image_url: { url: dataUrl, detail: 'high' } }], question || '请准确描述照片画面内容与细节', lines.join('\n'), ctx);
        if (desc) lines.push('\n【照片画面识别】\n' + desc);
      }
      return {
        content: lines.join('\n'),
        results_count: 1,
        cards: [makeCard('search_results', '照片墙照片', {
          results: [siteResult('photos', row.id, (row.user_name || '站内') + ' 的照片', clip(meta.caption || '站内照片', 100), row.created_at, {
            type: 'photo', post_id: row.id, image_url: photoMediaUrl(row.id), user_name: row.user_name || ''
          })]
        })]
      };
    }

    return { error: 'kind 仅支持 post 或 photo' };
  }

  // Tool backend: user's own estimated AI spending (strictly user_name = me)
  async function getMyAiSpending(userName, days) {
    const me = String(userName || '').trim();
    if (!me || !supabase) return null;
    const winDays = Math.min(90, Math.max(1, Number(days) || 30));
    const since = new Date(Date.now() - winDays * 86400000).toISOString();
    let spendQuery = supabase.from('posts')
      .select('media_url, created_at', { count: 'exact' })
      .eq('user_name', me)
      .eq('media_type', d.aiMsgMarker || '__ai_agent_msg__')
      .gte('created_at', since);
    // Exclude user turns (which carry base64 vision_urls / attachment_context) at DB level.
    if (typeof spendQuery.not === 'function') {
      spendQuery = spendQuery.not('actor_key', 'like', 'ai_msg_conv_%\\_user\\_%');
    }
    const res = await spendQuery
      .order('created_at', { ascending: false })
      .limit(3000);
    if (res.error || !Array.isArray(res.data)) return null;
    const todayKey = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    const todayIso = new Date(todayKey + 'T00:00:00+08:00').toISOString();
    let todayCalls = 0, todayTokens = 0, todayCost = 0;
    let totalCalls = 0, totalTokens = 0, totalCost = 0, totalWebCost = 0;
    for (const r of res.data) {
      const meta = typeof d.parseMsgMeta === 'function' ? d.parseMsgMeta(r) : parseJsonSafe(r.media_url);
      if (meta.role !== 'assistant') continue;
      totalCalls++;
      const isToday = !!(r.created_at && r.created_at >= todayIso);
      if (isToday) todayCalls++;
      const u = meta.usage;
      if (u && typeof u === 'object') {
        const tok = Number(u.total_tokens) || ((Number(u.prompt_tokens) || 0) + (Number(u.completion_tokens) || 0));
        const cost = (u.cost && (!u.currency || u.currency === 'CNY')) ? Number(u.cost) || 0 : 0;
        totalTokens += tok;
        totalCost += cost;
        if (u.web_usage && u.web_usage.estimated_cost) totalWebCost += Number(u.web_usage.estimated_cost) || 0;
        if (isToday) {
          todayTokens += tok;
          todayCost += cost;
        }
      }
    }
    return {
      window_days: winDays,
      today_calls: todayCalls,
      today_tokens: todayTokens,
      today_cost: Math.round(todayCost * 1000000) / 1000000,
      total_calls: totalCalls,
      total_tokens: totalTokens,
      total_cost: Math.round(totalCost * 1000000) / 1000000,
      total_web_cost_cny: Math.round(totalWebCost * 1000000) / 1000000,
      truncated: typeof res.count === 'number' && res.count > res.data.length
    };
  }

  // Tool backend: my_site_overview (strictly user_name = me)
  async function getMySiteOverview(_args, ctx) {
    const me = String(ctx && ctx.userName || '').trim();
    if (!me || (ctx && ctx.guest)) return { error: '需要登录后才能查看自己的站内总览' };
    const [infoRes, friendsRes, groupsRes, postsCnt, photosCnt] = await Promise.allSettled([
      supabase.from('posts').select('content,created_at').eq('user_name', me).eq('media_type', '__user_info__').order('created_at', { ascending: false }).limit(1).maybeSingle(),
      supabase.rpc('chat_list_conversations', { p_actor_name: me }),
      supabase.rpc('chat_group_list', { p_actor: me }),
      supabase.from('posts').select('id', { count: 'exact', head: true }).eq('user_name', me).or('is_deleted.is.null,is_deleted.eq.false').or('media_type.is.null,media_type.eq."",media_type.in.(text,image,photo,album,video,audio)'),
      supabase.from('posts').select('id,media_type,media_url,is_deleted,content', { count: 'exact' }).eq('user_name', me).eq('media_type', '__photo_wall__').or('is_deleted.is.null,is_deleted.eq.false').neq('media_url', '__deleted__').limit(1000)
    ]);
    const infoRow = infoRes.status === 'fulfilled' && infoRes.value && !infoRes.value.error ? infoRes.value.data : null;
    const infoObj = parseJsonSafe(infoRow && infoRow.content);
    const convList = friendsRes.status === 'fulfilled' && friendsRes.value && !friendsRes.value.error && Array.isArray(friendsRes.value.data) ? friendsRes.value.data : [];
    const groupData = groupsRes.status === 'fulfilled' && groupsRes.value && !groupsRes.value.error ? groupsRes.value.data : null;
    const groupList = Array.isArray(groupData) ? groupData : (groupData && Array.isArray(groupData.groups) ? groupData.groups : []);
    const totalPosts = postsCnt.status === 'fulfilled' && postsCnt.value && Number.isFinite(postsCnt.value.count) ? postsCnt.value.count : null;
    const photoRowsOk = photosCnt.status === 'fulfilled' && photosCnt.value && !photosCnt.value.error;
    const photoRowsRaw = photoRowsOk && Array.isArray(photosCnt.value.data) ? photosCnt.value.data : [];
    const livePhotoRows = photoRowsRaw.filter(r => livePhoto(Object.assign({ media_type: '__photo_wall__' }, r)));
    const totalPhotos = photoRowsOk
      ? (photoRowsRaw.length > 0 || !Number.isFinite(photosCnt.value.count)
        ? (Number.isFinite(photosCnt.value.count) && photoRowsRaw.length === livePhotoRows.length ? photosCnt.value.count : livePhotoRows.length)
        : photosCnt.value.count)
      : null;

    const lines = ['【我的 XTJ 站内总览（' + me + '）】'];
    if (infoObj.bio || infoObj.signature) lines.push('· 个人简介：' + clip(infoObj.bio || infoObj.signature, 120));
    lines.push('· 内容统计：发帖 ' + (totalPosts == null ? '未知' : totalPosts + ' 篇') + '｜照片墙 ' + (totalPhotos == null ? '未知' : totalPhotos + ' 张'));
    if (convList.length) {
      const peers = convList.slice(0, 12).map(c => String(c.peer_name || c.peer_user || c.other_user || c.user_name || '').trim()).filter(Boolean);
      lines.push('· 最近私信联系人（' + convList.length + ' 人）：' + (peers.join('、') || '暂无'));
    } else {
      lines.push('· 最近私信联系人：暂无');
    }
    if (groupList.length) {
      const gs = groupList.slice(0, 10).map(g => (g.name || '未命名群聊') + '（' + (g.member_count || '?') + '人，ID:' + g.id + '）');
      lines.push('· 已加入群聊（' + groupList.length + ' 个）：' + gs.join('；'));
    } else {
      lines.push('· 已加入群聊：暂无');
    }

    const statsItems = [
      { label: '账号', value: me, note: infoObj.bio ? clip(infoObj.bio, 30) : '已登录' },
      { label: '帖子', value: totalPosts == null ? '—' : String(totalPosts), note: '全部发帖' },
      { label: '照片墙', value: totalPhotos == null ? '—' : String(totalPhotos), note: '我的照片' },
      { label: '群聊 / 联系人', value: groupList.length + ' 群 / ' + convList.length + ' 人', note: '站内社交' }
    ];
    return {
      content: lines.join('\n'),
      cards: [makeCard('rich_card', me + ' 的站内总览', { variant: 'stats', items: statsItems })]
    };
  }

  return {
    parseSiteShareUrl,
    extractSiteShareLinks,
    resolveSiteShareContext,
    inspectSiteContent,
    getMyAiSpending,
    getMySiteOverview
  };
}

module.exports = { createAiSiteEcosystem, parseSiteShareUrl, extractSiteShareLinks };
