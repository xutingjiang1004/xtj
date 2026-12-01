-- 2026-12-01: 管理后台 AI 性能索引 + 恢复缺失的限流唯一索引与首击 updated_at 修复 + 收口双窗口额度 RPC 权限
--
-- 已于 2026-12-01 通过 Supabase MCP 应用至线上项目 ithowxqignlhkwaykglt，本文件用于仓库版本归档与可重复部署（全部语句幂等）。
--
-- 修复项：
--   1) 清理重复的 __rate_limit__ 行并重建 idx_rate_limit_posts_actor_key_unique，修复线上 atomic_increment_rate_limit
--      每次 ON CONFLICT 均报 42P10（导致管理后台出现「安全限流服务暂不可用」）；
--   2) 修复 atomic_increment_rate_limit 首次 INSERT 未写 updated_at 导致第 2 次命中重算为 1 的边界问题；
--   3) 新增 5 条管理后台 AI / 审计 / 邀请码 / 会员性能索引；
--   4) 显式收回 anon/authenticated 对 consume_ai_window_usage 与 get_ai_window_quota 的 EXECUTE 权限（仅 service_role 可调）。

BEGIN;

SET LOCAL lock_timeout = '5s';

-- 1. 去重历史 __rate_limit__ 记录并重建唯一部分索引（与 atomic_increment_rate_limit 的 ON CONFLICT 严格一致）
WITH ranked_rl AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY media_url
           ORDER BY COALESCE(updated_at, created_at) DESC, created_at DESC, id DESC
         ) AS rn
    FROM public.posts
   WHERE media_type = '__rate_limit__'
     AND media_url IS NOT NULL
     AND media_url ~ '^rl_[a-zA-Z0-9_-]{1,200}$'
)
UPDATE public.posts p
   SET media_url = 'dup_' || p.id::text,
       is_deleted = true
  FROM ranked_rl r
 WHERE p.id = r.id
   AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_rate_limit_posts_actor_key_unique
  ON public.posts (media_url)
  WHERE media_type = '__rate_limit__'
    AND media_url IS NOT NULL
    AND media_url ~ '^rl_[a-zA-Z0-9_-]{1,200}$';

-- 2. 修复 atomic_increment_rate_limit 首次 INSERT 写入 updated_at = now()
CREATE OR REPLACE FUNCTION public.atomic_increment_rate_limit(
  p_media_url TEXT,
  p_user_name TEXT DEFAULT '',
  p_ttl_seconds INTEGER DEFAULT 3600
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_count BIGINT;
  v_ttl INTEGER;
BEGIN
  IF p_media_url IS NULL OR btrim(p_media_url) = ''
     OR p_media_url !~ '^rl_[a-zA-Z0-9_-]{1,200}$' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_request', 'error', 'Invalid rate limit key');
  END IF;

  v_ttl := LEAST(GREATEST(COALESCE(p_ttl_seconds, 3600), 1), 604800);

  INSERT INTO public.posts (user_name, content, media_type, media_url, actor_key, visibility, is_deleted, updated_at)
  VALUES (
    COALESCE(NULLIF(p_user_name, ''), '__system__'),
    '1',
    '__rate_limit__',
    p_media_url,
    'rl',
    'private',
    false,
    now()
  )
  ON CONFLICT (media_url) WHERE media_type = '__rate_limit__'
    AND media_url IS NOT NULL
    AND media_url ~ '^rl_[a-zA-Z0-9_-]{1,200}$'
  DO UPDATE SET
    content = CASE
                WHEN public.posts.updated_at IS NULL
                  OR public.posts.updated_at < now() - make_interval(secs => v_ttl)
                THEN '1'
                ELSE (COALESCE(NULLIF(public.posts.content, ''), '0')::bigint + 1)::text
              END,
    updated_at = now()
  RETURNING content INTO v_new_count;

  RETURN jsonb_build_object('ok', true, 'count', v_new_count);
EXCEPTION
  WHEN OTHERS THEN
    RETURN jsonb_build_object('ok', false, 'code', 'rate_limit_error', 'count', 0);
END;
$$;

REVOKE ALL ON FUNCTION public.atomic_increment_rate_limit(TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.atomic_increment_rate_limit(TEXT, TEXT, INTEGER) TO service_role;

-- 3. 管理后台 AI / 审计 / 邀请码 / 会员查询索引
CREATE INDEX IF NOT EXISTS idx_posts_ai_agent_msg_created
  ON public.posts (created_at DESC)
  WHERE media_type = '__ai_agent_msg__';

CREATE INDEX IF NOT EXISTS idx_posts_ai_agent_msg_user_created
  ON public.posts (user_name, created_at DESC)
  WHERE media_type = '__ai_agent_msg__';

CREATE INDEX IF NOT EXISTS idx_posts_admin_audit_created
  ON public.posts (created_at DESC)
  WHERE media_type = '__admin_audit__';

CREATE INDEX IF NOT EXISTS idx_ai_invite_redemptions_redeemed_at
  ON public.ai_invite_redemptions (redeemed_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_user_membership_plan_updated
  ON public.ai_user_membership (plan, updated_at DESC);

-- 4. 收口双窗口额度 SECURITY DEFINER RPC 权限（Supabase 默认向 anon/authenticated 授予 EXECUTE）
REVOKE ALL ON FUNCTION public.consume_ai_window_usage(
  text, text, bigint, integer, integer, integer, integer, text, text, text, bigint, bigint, bigint, bigint, integer
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_ai_window_usage(
  text, text, bigint, integer, integer, integer, integer, text, text, text, bigint, bigint, bigint, bigint, integer
) TO service_role;

REVOKE ALL ON FUNCTION public.get_ai_window_quota(
  text, text, bigint, bigint, bigint, bigint, integer
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_ai_window_quota(
  text, text, bigint, bigint, bigint, bigint, integer
) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
