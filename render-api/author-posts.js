'use strict';
const { NORMAL_POST_MEDIA_TYPES, isNormalPost } = require('./post-query');
const { loadPostAttachments } = require('./post-attachments');
const { canUserViewPost, stripPostVisibilityAudience } = require('./post-visibility');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const FIELDS = 'id,user_name,content,media_type,media_url,created_at,visibility,is_deleted,is_pinned,pinned_at,updated_at,views,location_name,ip_region_text,ip_region_status';

function createAuthorPosts({ express, supabase, optionalAuth, rateLimit, looksLikeSystemTelemetry = () => false, readSettings = async () => ({timeline_visible:true}) }) {
  const router = express.Router();
  router.use(optionalAuth);
  if (rateLimit) router.use(rateLimit(60000, 90));
  router.get('/:userName', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const author = String(req.params.userName || '');
    const at = req.query.before_at, id = req.query.before_id;
    if (!author || author.length > 100 || /[\x00-\x1f\x7f]/.test(author) || !!at !== !!id ||
        (at && (typeof at !== 'string' || !TIMESTAMP.test(at) || !Number.isFinite(Date.parse(at)) || !UUID.test(id)))) {
      return res.status(400).json({ ok: false, error: '动态参数无效' });
    }
    const limit = Math.min(40, Math.max(1, parseInt(req.query.limit, 10) || 20));
    // Match /api/post/detail: personal private posts are visible only to their owner.
    const canSeePrivate = req.userName === author;
    // 未登录访客只能看到最近 3 条：给一个「看看主页长什么样」的预览，剩下的引导登录。
    // 作者本人、以及任何已登录用户不受影响。
    const GUEST_PREVIEW_COUNT = 3;
    const normal = 'media_type.is.null,media_type.eq."",' + NORMAL_POST_MEDIA_TYPES.map(type => 'media_type.eq.' + type).join(',');
    let cursor = at ? { at, id } : null, exhausted = false;
    const visible = [];
    try {
      const settings = await readSettings(author);
      const profile = require('./profile-settings').publicProfile(settings);
      if (!canSeePrivate && (settings.timeline_visible === false || (!req.userName && settings.guests_allowed === false))) return res.json({ok:true,author,profile:{timeline_visible:false},posts:[],has_more:false,next_cursor:null,restricted:true});
      // 作者开放了「允许他人查看」+「允许未登录访客查看」：访客仍只拿到 3 条，
      // 忽略任何游标参数，避免访客手动传 before_at/before_id 绕过 3 条预览上限。
      const guestPreview = !canSeePrivate && !req.userName;
      if (guestPreview) cursor = null;
      const pageLimit = guestPreview ? Math.min(limit, GUEST_PREVIEW_COUNT) : limit;
      // Fill bounded pages past legacy telemetry. Preserve PostgreSQL's fractional
      // seconds in the cursor; Date.toISOString() would lose microseconds.
      for (let scan = 0; scan < 8 && visible.length <= pageLimit && !exhausted; scan++) {
        const before = cursor ? 'created_at.lt.' + cursor.at + ',and(created_at.eq.' + cursor.at + ',id.lt.' + cursor.id + ')' : '';
        let query = supabase.from('posts').select(FIELDS).eq('user_name', author).not('is_deleted', 'is', true);
        const filters = ['or(' + normal + ')'];
        if (!canSeePrivate) {
          filters.push(req.userName
            ? 'or(visibility.is.null,visibility.eq.public,visibility.eq.unlisted)'
            : 'or(visibility.is.null,visibility.eq.public)');
        }
        if (before) filters.push('or(' + before + ')');
        const rangeDays = { '3d':3, '1m':30, '6m':180 }[settings.timeline_range];
        if (!canSeePrivate && rangeDays) filters.push('created_at.gte.' + new Date(Date.now()-rangeDays*86400000).toISOString());
        query = query.or('and(' + filters.join(',') + ')');
        const result = await query.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(pageLimit + 1);
        if (!result || result.error) throw Error('author_posts_unavailable');
        const rows = result.data || [];
        exhausted = rows.length < pageLimit + 1;
        for (const post of rows) {
          cursor = { at: post.created_at, id: post.id };
          if (isNormalPost(post) && post.user_name === author && canUserViewPost(post, req.userName) && !looksLikeSystemTelemetry(post.content)) {
            visible.push(stripPostVisibilityAudience(post, req.userName));
          }
          if (visible.length > pageLimit) break;
        }
      }
      const hasMore = guestPreview ? false : (visible.length > pageLimit || !exhausted);
      const page = visible.slice(0, pageLimit);
      const last = page[page.length - 1];
      // One attachment query for the whole visible page, never one per post.
      const posts = await loadPostAttachments(supabase, page);
      res.json({ ok: true, author, profile, posts, has_more: hasMore, guest_limited: guestPreview,
        next_cursor: hasMore ? (visible.length > pageLimit && last ? { at: last.created_at, id: last.id } : cursor) : null });
    } catch (_) {
      res.status(503).json({ ok: false, retryable: true, error: '动态暂时无法加载，请重试' });
    }
  });
  return router;
}
module.exports = { createAuthorPosts };
