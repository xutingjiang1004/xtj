-- 2026-12-02 P0/P1 Supabase security, quota, comment, chat & index fixes
-- Applied to live project ithowxqignlhkwaykglt on 2026-12-02.

-- 1. P0-2: Lock down public.ai_quota_windows (RLS + revoke anon/authenticated grants)
ALTER TABLE public.ai_quota_windows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ai_quota_windows FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.ai_quota_windows TO service_role;

-- Harden public.ai_scheduled_tasks table grants as well
ALTER TABLE public.ai_scheduled_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ai_scheduled_tasks FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.ai_scheduled_tasks TO service_role;

-- 2. P1-4: cancel_ai_user_pro clears dual-window overrides & resets dual-window counters
CREATE OR REPLACE FUNCTION public.cancel_ai_user_pro(p_user_name text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_user text := lower(trim(coalesce(p_user_name, '')));
  v_day date := public.ai_quota_shanghai_day();
BEGIN
  IF v_user = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_user');
  END IF;

  UPDATE public.ai_user_membership
    SET plan = 'free',
        pro_expires_at = NULL,
        token_limit_daily = NULL,
        search_limit_daily = NULL,
        token_limit_5h = NULL,
        token_limit_week = NULL,
        updated_at = now()
  WHERE user_name = v_user;

  UPDATE public.ai_user_quota_daily
    SET tokens_used = 0,
        search_used = 0,
        updated_at = now()
  WHERE user_name = v_user AND day_key = v_day;

  UPDATE public.ai_quota_windows
    SET tokens_5h_used = 0,
        window_5h_reset_at = NULL,
        tokens_week_used = 0,
        updated_at = now()
  WHERE subject_key = 'user:' || v_user;

  RETURN jsonb_build_object('ok', true, 'user_name', v_user, 'daily_reset', true);
END;
$function$;

-- 3. P1-4: set_ai_user_pro clears 5h/week overrides on downgrade & preserves permanent Pro
CREATE OR REPLACE FUNCTION public.set_ai_user_pro(
  p_user_name text,
  p_active boolean,
  p_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone,
  p_stripe_customer_id text DEFAULT NULL::text,
  p_stripe_subscription_id text DEFAULT NULL::text,
  p_free_token_limit bigint DEFAULT 100000,
  p_pro_token_limit bigint DEFAULT 1000000,
  p_free_search_limit integer DEFAULT 100,
  p_token_limit_daily bigint DEFAULT NULL::bigint,
  p_search_limit_daily integer DEFAULT NULL::integer
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_user text := lower(trim(coalesce(p_user_name, '')));
  v_plan text;
  v_expires timestamptz;
BEGIN
  IF v_user = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_user');
  END IF;

  v_plan := CASE WHEN p_active THEN 'pro' ELSE 'free' END;
  v_expires := CASE WHEN p_active THEN p_expires_at ELSE NULL END;

  INSERT INTO public.ai_user_membership AS m (
    user_name, plan, pro_expires_at, stripe_customer_id, stripe_subscription_id,
    token_limit_daily, search_limit_daily, updated_at, created_at
  ) VALUES (
    v_user, v_plan, v_expires,
    nullif(trim(coalesce(p_stripe_customer_id, '')), ''),
    nullif(trim(coalesce(p_stripe_subscription_id, '')), ''),
    CASE WHEN p_active THEN p_token_limit_daily ELSE NULL END,
    CASE WHEN p_active THEN p_search_limit_daily ELSE NULL END,
    now(), now()
  )
  ON CONFLICT (user_name) DO UPDATE SET
    plan = EXCLUDED.plan,
    pro_expires_at = CASE
      WHEN EXCLUDED.plan = 'free' THEN NULL
      WHEN m.plan = 'pro' AND m.pro_expires_at IS NULL THEN NULL
      WHEN EXCLUDED.pro_expires_at IS NULL THEN NULL
      WHEN m.pro_expires_at IS NULL OR EXCLUDED.pro_expires_at > m.pro_expires_at
        THEN EXCLUDED.pro_expires_at
      ELSE m.pro_expires_at
    END,
    stripe_customer_id = COALESCE(EXCLUDED.stripe_customer_id, m.stripe_customer_id),
    stripe_subscription_id = COALESCE(EXCLUDED.stripe_subscription_id, m.stripe_subscription_id),
    token_limit_daily = CASE
      WHEN EXCLUDED.plan = 'free' THEN NULL
      WHEN p_token_limit_daily IS NOT NULL THEN p_token_limit_daily
      ELSE m.token_limit_daily
    END,
    search_limit_daily = CASE
      WHEN EXCLUDED.plan = 'free' THEN NULL
      WHEN p_search_limit_daily IS NOT NULL THEN p_search_limit_daily
      ELSE m.search_limit_daily
    END,
    token_limit_5h = CASE
      WHEN EXCLUDED.plan = 'free' THEN NULL
      ELSE m.token_limit_5h
    END,
    token_limit_week = CASE
      WHEN EXCLUDED.plan = 'free' THEN NULL
      ELSE m.token_limit_week
    END,
    updated_at = now();

  IF NOT p_active THEN
    UPDATE public.ai_quota_windows
      SET tokens_5h_used = 0,
          window_5h_reset_at = NULL,
          tokens_week_used = 0,
          updated_at = now()
    WHERE subject_key = 'user:' || v_user;
  END IF;

  RETURN public.get_ai_user_quota(v_user, p_free_token_limit, p_pro_token_limit, p_free_search_limit);
END;
$function$;

-- 4. P1-4: redeem_ai_invite_code preserves permanent Pro (plan='pro' AND pro_expires_at IS NULL)
CREATE OR REPLACE FUNCTION public.redeem_ai_invite_code(
  p_code text,
  p_user_name text,
  p_free_token_limit bigint DEFAULT 100000,
  p_pro_token_limit bigint DEFAULT 1000000,
  p_free_search_limit integer DEFAULT 100
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_code text := upper(trim(coalesce(p_code, '')));
  v_user text := lower(trim(coalesce(p_user_name, '')));
  v_row public.ai_invite_codes%ROWTYPE;
  v_used boolean := false;
  v_expires_at timestamptz;
  v_quota jsonb;
BEGIN
  IF v_code = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'empty_code');
  END IF;
  IF v_user = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_user');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('ai_invite:' || v_code));
  SELECT * INTO v_row FROM public.ai_invite_codes WHERE upper(code) = v_code;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  IF v_row.expires_at IS NOT NULL AND v_row.expires_at <= now() THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'expired');
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.ai_invite_redemptions r
    WHERE upper(r.code) = v_code AND r.user_name = v_user
  ) INTO v_used;
  IF v_used THEN
    v_quota := public.get_ai_user_quota(v_user, p_free_token_limit, p_pro_token_limit, p_free_search_limit);
    RETURN v_quota || jsonb_build_object(
      'ok', true,
      'code', v_row.code,
      'days', v_row.days,
      'already_redeemed', true,
      'token_limit_5h', v_row.token_limit_5h,
      'token_limit_week', v_row.token_limit_week
    );
  END IF;

  IF v_row.used_count >= v_row.max_uses THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'exhausted');
  END IF;

  INSERT INTO public.ai_invite_redemptions (code, user_name)
  VALUES (v_row.code, v_user);

  UPDATE public.ai_invite_codes
    SET used_count = used_count + 1
  WHERE code = v_row.code;

  v_expires_at := now() + make_interval(days => v_row.days);

  INSERT INTO public.ai_user_membership AS m (
    user_name, plan, pro_expires_at, token_limit_daily, search_limit_daily,
    token_limit_5h, token_limit_week, updated_at, created_at
  ) VALUES (
    v_user, 'pro', v_expires_at,
    v_row.token_limit_daily,
    v_row.search_limit_daily,
    v_row.token_limit_5h,
    v_row.token_limit_week,
    now(), now()
  )
  ON CONFLICT (user_name) DO UPDATE SET
    plan = 'pro',
    pro_expires_at = CASE
      WHEN m.plan = 'pro' AND m.pro_expires_at IS NULL THEN NULL
      WHEN m.pro_expires_at IS NULL OR EXCLUDED.pro_expires_at > m.pro_expires_at
        THEN EXCLUDED.pro_expires_at
      ELSE m.pro_expires_at
    END,
    token_limit_daily = CASE
      WHEN EXCLUDED.token_limit_daily IS NULL THEN m.token_limit_daily
      ELSE EXCLUDED.token_limit_daily
    END,
    search_limit_daily = CASE
      WHEN EXCLUDED.search_limit_daily IS NULL THEN m.search_limit_daily
      ELSE EXCLUDED.search_limit_daily
    END,
    token_limit_5h = CASE
      WHEN EXCLUDED.token_limit_5h IS NULL THEN m.token_limit_5h
      ELSE EXCLUDED.token_limit_5h
    END,
    token_limit_week = CASE
      WHEN EXCLUDED.token_limit_week IS NULL THEN m.token_limit_week
      ELSE EXCLUDED.token_limit_week
    END,
    updated_at = now();

  RETURN public.get_ai_user_quota(v_user, p_free_token_limit, p_pro_token_limit, p_free_search_limit)
    || jsonb_build_object(
      'ok', true, 'code', v_row.code, 'days', v_row.days, 'already_redeemed', false,
      'token_limit_5h', v_row.token_limit_5h, 'token_limit_week', v_row.token_limit_week
    );
END;
$function$;

-- 5. P1-4: consume_ai_window_usage serializes with claim_ai_search_credit, prevents int4 overflow, and charges 5h/week independently
CREATE OR REPLACE FUNCTION public.consume_ai_window_usage(
  p_subject_key text,
  p_user_name text DEFAULT NULL::text,
  p_tokens bigint DEFAULT 0,
  p_search_count integer DEFAULT 0,
  p_prompt_tokens integer DEFAULT 0,
  p_completion_tokens integer DEFAULT 0,
  p_reasoning_tokens integer DEFAULT 0,
  p_model text DEFAULT NULL::text,
  p_source text DEFAULT 'chat'::text,
  p_conversation_id text DEFAULT NULL::text,
  p_free_5h_limit bigint DEFAULT 100000,
  p_free_week_limit bigint DEFAULT 1000000,
  p_pro_5h_limit bigint DEFAULT 1000000,
  p_pro_week_limit bigint DEFAULT 10000000,
  p_free_search_limit integer DEFAULT 10
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_key text := lower(trim(coalesce(p_subject_key, '')));
  v_user text := lower(trim(coalesce(p_user_name, '')));
  v_now timestamptz := now();
  v_day date := public.ai_quota_shanghai_day();
  v_week date := public.ai_quota_shanghai_week();
  v_tokens bigint := greatest(0, coalesce(p_tokens, 0));
  v_search integer := greatest(0, coalesce(p_search_count, 0));
  v_q jsonb;
  v_5h_rem bigint;
  v_week_rem bigint;
  v_5h_charge bigint;
  v_week_charge bigint;
  v_daily_charge bigint;
  v_search_rem integer;
BEGIN
  IF v_key = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_subject');
  END IF;

  IF v_user <> '' THEN
    PERFORM pg_advisory_xact_lock(hashtext('ai_token:' || v_user));
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('ai_win:' || v_key));

  v_q := public.get_ai_window_quota(
    v_key, v_user, p_free_5h_limit, p_free_week_limit, p_pro_5h_limit, p_pro_week_limit, p_free_search_limit
  );

  v_5h_rem := coalesce((v_q->>'window_5h_remaining')::bigint, 0);
  v_week_rem := coalesce((v_q->>'window_week_remaining')::bigint, 0);
  v_5h_charge := CASE WHEN v_5h_rem >= 0 AND v_tokens > v_5h_rem THEN v_5h_rem ELSE v_tokens END;
  v_week_charge := CASE WHEN v_week_rem >= 0 AND v_tokens > v_week_rem THEN v_week_rem ELSE v_tokens END;
  v_daily_charge := greatest(v_5h_charge, v_week_charge);

  v_search_rem := coalesce((v_q->>'search_remaining')::integer, 0);
  IF v_search_rem >= 0 AND v_search > v_search_rem THEN
    v_search := v_search_rem;
  END IF;

  IF v_5h_charge > 0 OR v_week_charge > 0 THEN
    INSERT INTO public.ai_quota_windows (subject_key, tokens_5h_used, window_5h_reset_at, tokens_week_used, week_key, updated_at)
    VALUES (
      v_key,
      v_5h_charge,
      CASE WHEN v_5h_charge > 0 THEN v_now + interval '5 hours' ELSE NULL END,
      v_week_charge,
      v_week,
      v_now
    )
    ON CONFLICT (subject_key) DO UPDATE SET
      tokens_5h_used = CASE
        WHEN v_5h_charge <= 0 THEN
          CASE WHEN public.ai_quota_windows.window_5h_reset_at IS NULL OR public.ai_quota_windows.window_5h_reset_at <= v_now THEN 0 ELSE public.ai_quota_windows.tokens_5h_used END
        WHEN public.ai_quota_windows.window_5h_reset_at IS NULL OR public.ai_quota_windows.window_5h_reset_at <= v_now
        THEN EXCLUDED.tokens_5h_used
        ELSE public.ai_quota_windows.tokens_5h_used + EXCLUDED.tokens_5h_used
      END,
      window_5h_reset_at = CASE
        WHEN v_5h_charge <= 0 THEN public.ai_quota_windows.window_5h_reset_at
        WHEN public.ai_quota_windows.window_5h_reset_at IS NULL OR public.ai_quota_windows.window_5h_reset_at <= v_now
        THEN v_now + interval '5 hours'
        ELSE public.ai_quota_windows.window_5h_reset_at
      END,
      tokens_week_used = CASE
        WHEN public.ai_quota_windows.week_key IS DISTINCT FROM v_week
        THEN EXCLUDED.tokens_week_used
        ELSE public.ai_quota_windows.tokens_week_used + EXCLUDED.tokens_week_used
      END,
      week_key = v_week,
      updated_at = v_now;
  END IF;

  IF v_user <> '' AND (v_daily_charge > 0 OR v_search > 0) THEN
    INSERT INTO public.ai_user_quota_daily (user_name, day_key, tokens_used, search_used, updated_at)
    VALUES (v_user, v_day, v_daily_charge, v_search, v_now)
    ON CONFLICT (user_name, day_key) DO UPDATE SET
      tokens_used = public.ai_user_quota_daily.tokens_used + EXCLUDED.tokens_used,
      search_used = public.ai_user_quota_daily.search_used + EXCLUDED.search_used,
      updated_at = v_now;
  END IF;

  IF v_daily_charge > 0 OR v_search > 0 THEN
    INSERT INTO public.ai_token_usage_events (
      user_name, day_key, conversation_id, prompt_tokens, completion_tokens, reasoning_tokens, total_tokens, search_count, model, source
    ) VALUES (
      CASE WHEN v_user <> '' THEN v_user ELSE v_key END,
      v_day,
      p_conversation_id,
      least(greatest(0, coalesce(p_prompt_tokens, 0)), 2147483647),
      least(greatest(0, coalesce(p_completion_tokens, 0)), 2147483647),
      least(greatest(0, coalesce(p_reasoning_tokens, 0)), 2147483647),
      least(greatest(0, v_daily_charge), 2147483647)::integer,
      v_search,
      p_model,
      coalesce(p_source, 'chat')
    );
  END IF;

  RETURN public.get_ai_window_quota(
    v_key, v_user, p_free_5h_limit, p_free_week_limit, p_pro_5h_limit, p_pro_week_limit, p_free_search_limit
  );
END;
$function$;

-- 6. P1-4: xtj_create_comment validates parent_comment_id BEFORE inserting idempotency receipt
CREATE OR REPLACE FUNCTION public.xtj_create_comment(
  p_post_id uuid,
  p_owner text,
  p_content text,
  p_request_id uuid DEFAULT NULL::uuid,
  p_kind text DEFAULT 'post'::text,
  p_parent_comment_id bigint DEFAULT NULL::bigint
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE target public.posts; saved public.comments; receipt xtj_private.comment_requests; created boolean := false; fresh boolean; parent public.comments;
BEGIN
  IF coalesce(btrim(p_owner),'') = '' OR coalesce(btrim(p_content),'') = '' OR length(p_content) > 5000
     OR p_kind NOT IN ('post','photo') OR (p_kind='photo' AND length(p_content)>1000)
     OR (p_parent_comment_id IS NOT NULL AND p_kind<>'post') THEN RETURN jsonb_build_object('ok',false,'code','invalid_request'); END IF;
  SELECT * INTO target FROM public.posts WHERE id=p_post_id FOR SHARE;
  IF NOT FOUND OR target.is_deleted IS TRUE
     OR (p_kind='post' AND lower(btrim(coalesce(target.media_type,''))) NOT IN ('','text','image','video','audio','photo','album'))
     OR (p_kind='post' AND target.visibility='private' AND target.user_name IS DISTINCT FROM p_owner AND p_owner<>'xxz')
     OR (p_kind='photo' AND (target.media_type IS DISTINCT FROM '__photo_wall__' OR target.visibility IS DISTINCT FROM 'public'
       OR target.media_url='__deleted__' OR coalesce(xtj_private.safe_jsonb(target.content)->>'__pw_del__','false')='true'))
  THEN RETURN jsonb_build_object('ok',false,'code','not_found'); END IF;
  IF p_parent_comment_id IS NOT NULL THEN
    SELECT * INTO parent FROM public.comments WHERE id=p_parent_comment_id AND post_id=p_post_id FOR SHARE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','parent_not_found'); END IF;
  END IF;
  IF p_request_id IS NOT NULL THEN
    INSERT INTO xtj_private.comment_requests(owner,request_id,post_id,content_hash)
      VALUES(p_owner,p_request_id,p_post_id,sha256(convert_to(btrim(p_content),'UTF8'))) ON CONFLICT DO NOTHING;
    fresh := FOUND;
    SELECT * INTO receipt FROM xtj_private.comment_requests WHERE owner=p_owner AND request_id=p_request_id FOR UPDATE;
    IF receipt.post_id IS DISTINCT FROM p_post_id OR receipt.content_hash IS DISTINCT FROM sha256(convert_to(btrim(p_content),'UTF8'))
    THEN RETURN jsonb_build_object('ok',false,'code','idempotency_conflict'); END IF;
    IF NOT fresh THEN
      SELECT * INTO saved FROM public.comments WHERE id=receipt.comment_id;
      IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','comment_deleted'); END IF;
      IF saved.parent_comment_id IS DISTINCT FROM p_parent_comment_id THEN RETURN jsonb_build_object('ok',false,'code','idempotency_conflict'); END IF;
      RETURN jsonb_build_object('ok',true,'created',false,'comment',jsonb_build_object(
        'id',saved.id::text,'post_id',saved.post_id,'user_name',saved.user_name,'content',saved.content,'actor_key',saved.actor_key,
        'created_at',saved.created_at,'parent_comment_id',saved.parent_comment_id::text,'generated_by_ai',saved.generated_by_ai),
        'comment_count',(SELECT count(*) FROM public.comments WHERE post_id=p_post_id));
    END IF;
  END IF;
  INSERT INTO public.comments(post_id,user_name,content,actor_key,client_request_id,parent_comment_id)
    VALUES(p_post_id,p_owner,btrim(p_content),'comment_'||coalesce(p_request_id,gen_random_uuid())::text,p_request_id,p_parent_comment_id)
    ON CONFLICT (user_name,client_request_id) DO NOTHING RETURNING * INTO saved;
  created := FOUND;
  IF NOT created THEN
    SELECT * INTO saved FROM public.comments WHERE user_name=p_owner AND client_request_id=p_request_id;
    IF NOT FOUND OR saved.post_id IS DISTINCT FROM p_post_id OR saved.content IS DISTINCT FROM btrim(p_content)
       OR saved.parent_comment_id IS DISTINCT FROM p_parent_comment_id
    THEN RETURN jsonb_build_object('ok',false,'code','idempotency_conflict'); END IF;
  END IF;
  IF p_request_id IS NOT NULL THEN UPDATE xtj_private.comment_requests SET comment_id=saved.id WHERE owner=p_owner AND request_id=p_request_id; END IF;
  RETURN jsonb_build_object('ok',true,'created',created,'comment',jsonb_build_object(
    'id',saved.id::text,'post_id',saved.post_id,'user_name',saved.user_name,'content',saved.content,
    'actor_key',saved.actor_key,'created_at',saved.created_at,'parent_comment_id',saved.parent_comment_id::text,'generated_by_ai',saved.generated_by_ai),
    'comment_count',(SELECT count(*) FROM public.comments WHERE post_id=p_post_id));
END $function$;

-- 7. P1-4: chat_list_conversations excludes withdrawn messages from unread_count
CREATE OR REPLACE FUNCTION public.chat_list_conversations(p_actor_name text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'conversation_id',c.id,'peer_name',peer.user_name,
    'deleted',own.left_at IS NOT NULL,'pinned_at',own.pinned_at,
    'muted_until',own.muted_until,'archived_at',own.archived_at,'cleared_before',own.cleared_before,
    'draft_text',own.draft_text,'draft_revision',own.draft_revision,
    'manual_unread_at',own.manual_unread_at,
    'last_message',CASE WHEN recent.withdrawn_at IS NOT NULL THEN '[消息已撤回]' ELSE coalesce(recent.body,'') END,
    'last_message_type',recent.message_type,
    'last_message_at',recent.sent_at,
    'unread_count',CASE WHEN own.left_at IS NOT NULL THEN 0 ELSE greatest(
      coalesce(unread.total,0),CASE WHEN own.manual_unread_at IS NOT NULL THEN 1 ELSE 0 END
    ) END
  ) ORDER BY own.pinned_at DESC NULLS LAST,recent.sent_at DESC NULLS LAST,c.created_at DESC), '[]'::jsonb)
  FROM public.chat_users actor
  JOIN public.chat_conversation_members own ON own.user_id=actor.id
  JOIN public.chat_conversations c ON c.id=own.conversation_id AND c.conversation_type='direct'
  JOIN public.chat_conversation_members other ON other.conversation_id=c.id AND other.user_id<>actor.id
  JOIN public.chat_users peer ON peer.id=other.user_id
  LEFT JOIN LATERAL (
    SELECT m.body,m.message_type,m.sent_at,m.withdrawn_at
    FROM public.chat_messages m
    LEFT JOIN public.chat_message_user_state s ON s.message_id=m.id AND s.user_id=actor.id
    WHERE m.conversation_id=c.id AND (own.cleared_before IS NULL OR m.sent_at>own.cleared_before)
      AND s.hidden_at IS NULL AND own.left_at IS NULL
    ORDER BY m.sent_at DESC,m.id DESC LIMIT 1
  ) recent ON true
  LEFT JOIN LATERAL (
    SELECT count(*)::integer AS total FROM public.chat_messages m
    LEFT JOIN public.chat_message_user_state s ON s.message_id=m.id AND s.user_id=actor.id
    WHERE m.conversation_id=c.id AND m.sender_id IS DISTINCT FROM actor.id
      AND m.withdrawn_at IS NULL
      AND (own.cleared_before IS NULL OR m.sent_at>own.cleared_before)
      AND s.read_at IS NULL AND s.hidden_at IS NULL AND own.left_at IS NULL
  ) unread ON true
  WHERE actor.user_name=p_actor_name;
$function$;

-- 8. P1-4: chat_group_list excludes locally hidden messages from unread and mentioned
CREATE OR REPLACE FUNCTION public.chat_group_list(p_actor text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE v_me UUID := public.chat_group_user_id(p_actor); v_result JSONB;
BEGIN
  IF v_me IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'account_unavailable'); END IF;
  SELECT COALESCE(jsonb_agg(item ORDER BY (item->>'pinned_at') IS NULL, item->>'pinned_at' DESC, item->>'sort_at' DESC), '[]'::jsonb)
  INTO v_result FROM (
    SELECT jsonb_build_object(
      'id', g.id, 'name', g.name, 'member_count', g.member_count, 'role', m.role, 'muted', m.muted,
      'pinned_at', m.pinned_at, 'background', m.background, 'dissolved', g.dissolved_at IS NOT NULL,
      'sort_at', COALESCE(lm.created_at, m.joined_at),
      'last_message', CASE WHEN lm.id IS NULL THEN NULL ELSE jsonb_build_object(
        'id', lm.id, 'kind', lm.kind, 'sender', public.chat_group_name_of(lm.sender_id),
        'sender_display', CASE WHEN lm.sender_id IS NULL THEN '' ELSE public.chat_group_display(g.id, lm.sender_id) END,
        'text', CASE WHEN lm.withdrawn_at IS NOT NULL THEN '消息已撤回' WHEN lm.kind = 'image' THEN '[图片]' ELSE left(lm.body, 80) END,
        'created_at', lm.created_at) END,
      'unread', (SELECT count(*) FROM (SELECT 1 FROM public.chat_group_messages x
          WHERE x.group_id = g.id AND x.kind <> 'system' AND x.withdrawn_at IS NULL AND x.sender_id IS DISTINCT FROM v_me
            AND x.created_at > GREATEST(COALESCE(m.last_read_at, m.joined_at), COALESCE(m.cleared_at, m.joined_at), m.joined_at)
            AND NOT EXISTS (SELECT 1 FROM public.chat_group_hidden h WHERE h.user_id = v_me AND h.message_id = x.id)
          LIMIT 100) unread_rows),
      'mentioned', EXISTS (SELECT 1 FROM public.chat_group_messages x
          WHERE x.group_id = g.id AND x.kind = 'text' AND x.withdrawn_at IS NULL AND x.sender_id IS DISTINCT FROM v_me
            AND x.created_at > GREATEST(COALESCE(m.last_read_at, m.joined_at), COALESCE(m.cleared_at, m.joined_at), m.joined_at)
            AND NOT EXISTS (SELECT 1 FROM public.chat_group_hidden h WHERE h.user_id = v_me AND h.message_id = x.id)
            AND (x.meta->'mentions' ? p_actor OR x.meta->'mentions' ? '@all'))
    ) AS item
    FROM public.chat_group_members m
    JOIN public.chat_groups g ON g.id = m.group_id
    LEFT JOIN LATERAL (
      SELECT x.* FROM public.chat_group_messages x
      WHERE x.group_id = g.id AND x.created_at >= m.joined_at AND (m.cleared_at IS NULL OR x.created_at > m.cleared_at)
        AND NOT EXISTS (SELECT 1 FROM public.chat_group_hidden h WHERE h.user_id = v_me AND h.message_id = x.id)
      ORDER BY x.created_at DESC, x.id DESC LIMIT 1
    ) lm ON true
    WHERE m.user_id = v_me
  ) rows_;
  RETURN jsonb_build_object('ok', true, 'groups', v_result);
END $function$;

-- 9. P1-4: chat_group_action rotates qr_token when switching invite_policy to admins
CREATE OR REPLACE FUNCTION public.chat_group_action(p_actor text, p_group uuid, p_action text, p_args jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_me UUID := public.chat_group_user_id(p_actor); v_me_name TEXT; v_m public.chat_group_members; v_g public.chat_groups;
  v_args JSONB := COALESCE(p_args, '{}'::jsonb); v_text TEXT; v_target UUID; v_tm public.chat_group_members;
  v_names TEXT[] := ARRAY[]::TEXT[]; v_pending TEXT[] := ARRAY[]::TEXT[]; v_rejected JSONB := '[]'::jsonb; v_item TEXT;
  v_count INTEGER; v_minutes INTEGER; v_msg public.chat_group_messages; v_result JSONB; v_req public.chat_group_join_requests;
  v_admin BOOLEAN; v_owner BOOLEAN; v_notify_all BOOLEAN := true; v_extra JSONB := '{}'::jsonb;
BEGIN
  IF v_me IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'account_unavailable'); END IF;
  v_me_name := public.chat_group_name_of(v_me);
  SELECT * INTO v_g FROM public.chat_groups WHERE id = p_group FOR UPDATE;
  IF v_g.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'not_member'); END IF;
  SELECT * INTO v_m FROM public.chat_group_members WHERE group_id = p_group AND user_id = v_me;
  IF v_m.user_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'not_member'); END IF;
  v_owner := v_m.role = 'owner'; v_admin := v_m.role IN ('owner', 'admin');

  IF p_action IN ('set_nickname', 'set_muted', 'set_pinned', 'set_background', 'clear_history', 'mark_read', 'hide_message') THEN
    IF p_action = 'set_nickname' THEN
      v_text := NULLIF(btrim(COALESCE(v_args->>'nickname', '')), '');
      IF v_text IS NOT NULL AND length(v_text) > 20 THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_nickname'); END IF;
      UPDATE public.chat_group_members SET nickname = v_text WHERE group_id = p_group AND user_id = v_me;
      RETURN jsonb_build_object('ok', true, 'nickname', v_text, 'notify', public.chat_group_member_names(p_group, v_me));
    ELSIF p_action = 'set_muted' THEN
      UPDATE public.chat_group_members SET muted = COALESCE((v_args->>'muted')::boolean, false) WHERE group_id = p_group AND user_id = v_me;
    ELSIF p_action = 'set_pinned' THEN
      UPDATE public.chat_group_members SET pinned_at = CASE WHEN COALESCE((v_args->>'pinned')::boolean, false) THEN now() END
        WHERE group_id = p_group AND user_id = v_me;
    ELSIF p_action = 'set_background' THEN
      v_text := NULLIF(btrim(COALESCE(v_args->>'background', '')), '');
      IF v_text IS NOT NULL AND v_text !~ '^[a-z0-9-]{1,24}$' THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_background'); END IF;
      UPDATE public.chat_group_members SET background = v_text WHERE group_id = p_group AND user_id = v_me;
    ELSIF p_action = 'clear_history' THEN
      UPDATE public.chat_group_members SET cleared_at = clock_timestamp(), last_read_at = clock_timestamp() WHERE group_id = p_group AND user_id = v_me;
    ELSIF p_action = 'mark_read' THEN
      UPDATE public.chat_group_members SET last_read_at = GREATEST(COALESCE(last_read_at, '-infinity'), clock_timestamp())
        WHERE group_id = p_group AND user_id = v_me;
    ELSIF p_action = 'hide_message' THEN
      IF NOT EXISTS (SELECT 1 FROM public.chat_group_messages WHERE id = (v_args->>'message_id')::uuid AND group_id = p_group) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'message_not_found');
      END IF;
      INSERT INTO public.chat_group_hidden (user_id, message_id) VALUES (v_me, (v_args->>'message_id')::uuid) ON CONFLICT DO NOTHING;
    END IF;
    RETURN jsonb_build_object('ok', true, 'notify', '[]'::jsonb);
  END IF;

  IF p_action = 'leave' THEN
    v_names := ARRAY(SELECT jsonb_array_elements_text(public.chat_group_member_names(p_group, v_me)));
    IF v_g.dissolved_at IS NULL THEN
      v_result := public.chat_group_drop_member(p_group, v_me);
      IF NOT COALESCE((v_result->>'dissolved')::boolean, false) THEN
        PERFORM public.chat_group_system(p_group, v_me, 'leave', v_me_name || ' 退出了群聊');
      END IF;
    ELSE
      DELETE FROM public.chat_group_members WHERE group_id = p_group AND user_id = v_me;
      PERFORM public.chat_group_recount(p_group);
    END IF;
    RETURN jsonb_build_object('ok', true, 'left', true, 'notify', to_jsonb(v_names));
  END IF;

  IF v_g.dissolved_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'dissolved'); END IF;

  IF p_action = 'withdraw' THEN
    SELECT * INTO v_msg FROM public.chat_group_messages WHERE id = (v_args->>'message_id')::uuid AND group_id = p_group FOR UPDATE;
    IF v_msg.id IS NULL OR v_msg.kind = 'system' THEN RETURN jsonb_build_object('ok', false, 'code', 'message_not_found'); END IF;
    IF v_msg.withdrawn_at IS NOT NULL THEN
      RETURN jsonb_build_object('ok', true, 'message', public.chat_group_message_json(v_msg, v_me), 'notify', '[]'::jsonb);
    END IF;
    IF v_msg.sender_id = v_me THEN
      IF v_msg.created_at < now() - interval '2 minutes' AND NOT v_admin THEN
        RETURN jsonb_build_object('ok', false, 'code', 'withdraw_expired');
      END IF;
    ELSE
      SELECT * INTO v_tm FROM public.chat_group_members WHERE group_id = p_group AND user_id = v_msg.sender_id;
      IF NOT v_admin OR (NOT v_owner AND COALESCE(v_tm.role, 'member') <> 'member') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'forbidden');
      END IF;
    END IF;
    v_text := v_msg.meta->>'storage_path';
    UPDATE public.chat_group_messages SET withdrawn_at = clock_timestamp(), withdrawn_by = v_me WHERE id = v_msg.id RETURNING * INTO v_msg;
    RETURN jsonb_build_object('ok', true, 'message', public.chat_group_message_json(v_msg, v_me), 'storage_path', v_text,
      'notify', public.chat_group_member_names(p_group, v_me));
  END IF;

  IF p_action = 'invite' THEN
    IF v_g.invite_policy = 'admins' AND NOT v_admin THEN RETURN jsonb_build_object('ok', false, 'code', 'forbidden'); END IF;
    IF jsonb_typeof(v_args->'members') <> 'array' OR jsonb_array_length(v_args->'members') = 0 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'members_required');
    END IF;
    IF jsonb_array_length(v_args->'members') > 999 THEN RETURN jsonb_build_object('ok', false, 'code', 'group_full'); END IF;
    FOR v_item IN SELECT DISTINCT btrim(jsonb_array_elements_text(v_args->'members')) LOOP
      v_target := public.chat_group_user_id(v_item);
      IF v_target IS NULL OR NOT public.chat_group_can_invite(v_me, v_target) THEN v_rejected := v_rejected || to_jsonb(v_item); CONTINUE; END IF;
      IF EXISTS (SELECT 1 FROM public.chat_group_members WHERE group_id = p_group AND user_id = v_target) THEN CONTINUE; END IF;
      IF v_g.join_approval AND NOT v_admin THEN
        INSERT INTO public.chat_group_join_requests (group_id, user_id, inviter_id) VALUES (p_group, v_target, v_me) ON CONFLICT DO NOTHING;
        v_pending := v_pending || v_item;
        CONTINUE;
      END IF;
      SELECT count(*) INTO v_count FROM public.chat_group_members WHERE group_id = p_group;
      IF v_count >= v_g.member_limit THEN
        IF cardinality(v_names) = 0 THEN RETURN jsonb_build_object('ok', false, 'code', 'group_full'); END IF;
        v_rejected := v_rejected || to_jsonb(v_item); CONTINUE;
      END IF;
      INSERT INTO public.chat_group_members (group_id, user_id, role, invited_by) VALUES (p_group, v_target, 'member', v_me);
      UPDATE public.chat_group_join_requests SET status = 'approved', decided_at = now(), decided_by = v_me
        WHERE group_id = p_group AND user_id = v_target AND status = 'pending';
      v_names := v_names || v_item;
    END LOOP;
    PERFORM public.chat_group_recount(p_group);
    IF cardinality(v_names) > 0 THEN
      PERFORM public.chat_group_system(p_group, v_me, 'invite', v_me_name || ' 邀请 ' || left(array_to_string(v_names, '、'), 300) ||
        CASE WHEN cardinality(v_names) > 20 THEN ' 等 ' || cardinality(v_names) || ' 人' ELSE '' END || ' 加入了群聊',
        jsonb_build_object('targets', to_jsonb(v_names[1:20])));
    END IF;
    IF cardinality(v_names) = 0 AND cardinality(v_pending) = 0 THEN
      RETURN jsonb_build_object('ok', false, 'code', CASE WHEN jsonb_array_length(v_rejected) > 0 THEN 'friend_required' ELSE 'already_member' END, 'rejected', v_rejected);
    END IF;
    RETURN jsonb_build_object('ok', true, 'added', to_jsonb(v_names), 'pending', to_jsonb(v_pending), 'rejected', v_rejected,
      'notify', public.chat_group_member_names(p_group, v_me));
  END IF;

  IF p_action IN ('approve_request', 'reject_request') THEN
    IF NOT v_admin THEN RETURN jsonb_build_object('ok', false, 'code', 'forbidden'); END IF;
    SELECT * INTO v_req FROM public.chat_group_join_requests WHERE id = (v_args->>'request_id')::uuid AND group_id = p_group FOR UPDATE;
    IF v_req.id IS NULL OR v_req.status <> 'pending' THEN RETURN jsonb_build_object('ok', false, 'code', 'request_not_found'); END IF;
    IF p_action = 'reject_request' THEN
      UPDATE public.chat_group_join_requests SET status = 'rejected', decided_at = now(), decided_by = v_me WHERE id = v_req.id;
      RETURN jsonb_build_object('ok', true, 'notify', jsonb_build_array(public.chat_group_name_of(v_req.user_id)));
    END IF;
    IF public.chat_group_user_id(public.chat_group_name_of(v_req.user_id)) IS NULL THEN
      UPDATE public.chat_group_join_requests SET status = 'canceled', decided_at = now(), decided_by = v_me WHERE id = v_req.id;
      RETURN jsonb_build_object('ok', false, 'code', 'user_not_found');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.chat_group_members WHERE group_id = p_group AND user_id = v_req.user_id) THEN
      SELECT count(*) INTO v_count FROM public.chat_group_members WHERE group_id = p_group;
      IF v_count >= v_g.member_limit THEN RETURN jsonb_build_object('ok', false, 'code', 'group_full'); END IF;
      INSERT INTO public.chat_group_members (group_id, user_id, role, invited_by) VALUES (p_group, v_req.user_id, 'member', COALESCE(v_req.inviter_id, v_me));
      PERFORM public.chat_group_recount(p_group);
      PERFORM public.chat_group_system(p_group, v_me, 'join',
        CASE WHEN v_req.inviter_id IS NOT NULL THEN public.chat_group_name_of(v_req.inviter_id) || ' 邀请 ' ELSE '' END ||
        public.chat_group_name_of(v_req.user_id) || CASE WHEN v_req.inviter_id IS NOT NULL THEN ' 加入了群聊' ELSE ' 通过二维码加入了群聊' END,
        jsonb_build_object('targets', jsonb_build_array(public.chat_group_name_of(v_req.user_id))));
    END IF;
    UPDATE public.chat_group_join_requests SET status = 'approved', decided_at = now(), decided_by = v_me WHERE id = v_req.id;
    RETURN jsonb_build_object('ok', true, 'notify', public.chat_group_member_names(p_group, v_me));
  END IF;

  IF p_action = 'list_requests' THEN
    IF NOT v_admin THEN RETURN jsonb_build_object('ok', false, 'code', 'forbidden'); END IF;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', r.id, 'user_name', public.chat_group_name_of(r.user_id),
        'inviter', public.chat_group_name_of(r.inviter_id), 'note', r.note, 'created_at', r.created_at) ORDER BY r.created_at), '[]'::jsonb)
      INTO v_result FROM public.chat_group_join_requests r WHERE r.group_id = p_group AND r.status = 'pending';
    RETURN jsonb_build_object('ok', true, 'requests', v_result, 'notify', '[]'::jsonb);
  END IF;

  IF p_action = 'rename' THEN
    IF NOT v_admin THEN RETURN jsonb_build_object('ok', false, 'code', 'forbidden'); END IF;
    v_text := btrim(COALESCE(v_args->>'name', ''));
    IF length(v_text) NOT BETWEEN 1 AND 30 THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_name'); END IF;
    IF v_text = v_g.name THEN RETURN jsonb_build_object('ok', true, 'notify', '[]'::jsonb); END IF;
    UPDATE public.chat_groups SET name = v_text, updated_at = now() WHERE id = p_group;
    PERFORM public.chat_group_system(p_group, v_me, 'rename', v_me_name || ' 修改群名为「' || v_text || '」', jsonb_build_object('name', v_text));
  ELSIF p_action = 'announce' THEN
    IF NOT v_admin THEN RETURN jsonb_build_object('ok', false, 'code', 'forbidden'); END IF;
    v_text := btrim(COALESCE(v_args->>'announcement', ''));
    IF length(v_text) > 2000 THEN RETURN jsonb_build_object('ok', false, 'code', 'announcement_too_long'); END IF;
    UPDATE public.chat_groups SET announcement = v_text, announcement_by = CASE WHEN v_text = '' THEN NULL ELSE v_me END,
      announcement_at = CASE WHEN v_text = '' THEN NULL ELSE now() END, updated_at = now() WHERE id = p_group;
    IF v_text <> '' THEN
      PERFORM public.chat_group_system(p_group, v_me, 'announcement', '群公告：' || left(v_text, 300), jsonb_build_object('mentions', jsonb_build_array('@all')));
    END IF;
  ELSIF p_action IN ('remove_member', 'set_admin', 'unset_admin', 'ban', 'unban', 'transfer') THEN
    v_item := btrim(COALESCE(v_args->>'user_name', ''));
    v_target := public.chat_group_user_id(v_item);
    IF v_target IS NULL THEN
      SELECT m.user_id INTO v_target FROM public.chat_group_members m JOIN public.chat_users u ON u.id = m.user_id
        WHERE m.group_id = p_group AND u.user_name = v_item;
    END IF;
    SELECT * INTO v_tm FROM public.chat_group_members WHERE group_id = p_group AND user_id = v_target;
    IF v_tm.user_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'member_not_found'); END IF;
    IF v_target = v_me THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_target'); END IF;
    IF NOT v_admin OR (NOT v_owner AND v_tm.role <> 'member') THEN RETURN jsonb_build_object('ok', false, 'code', 'forbidden'); END IF;
    IF p_action IN ('set_admin', 'unset_admin', 'transfer') AND NOT v_owner THEN RETURN jsonb_build_object('ok', false, 'code', 'forbidden'); END IF;
    v_item := public.chat_group_display(p_group, v_target);
    IF p_action = 'remove_member' THEN
      v_extra := jsonb_build_object('removed', public.chat_group_name_of(v_target));
      PERFORM public.chat_group_drop_member(p_group, v_target);
      PERFORM public.chat_group_system(p_group, v_me, 'remove', v_me_name || ' 将 ' || v_item || ' 移出了群聊',
        jsonb_build_object('targets', jsonb_build_array(public.chat_group_name_of(v_target))));
    ELSIF p_action = 'set_admin' THEN
      IF (SELECT count(*) FROM public.chat_group_members WHERE group_id = p_group AND role = 'admin') >= 15 AND v_tm.role <> 'admin' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'admin_limit');
      END IF;
      UPDATE public.chat_group_members SET role = 'admin' WHERE group_id = p_group AND user_id = v_target;
      PERFORM public.chat_group_system(p_group, v_me, 'admin', v_item || ' 被设为管理员', jsonb_build_object('targets', jsonb_build_array(public.chat_group_name_of(v_target))));
    ELSIF p_action = 'unset_admin' THEN
      UPDATE public.chat_group_members SET role = 'member' WHERE group_id = p_group AND user_id = v_target;
      PERFORM public.chat_group_system(p_group, v_me, 'admin', v_item || ' 不再是管理员', jsonb_build_object('targets', jsonb_build_array(public.chat_group_name_of(v_target))));
    ELSIF p_action = 'ban' THEN
      v_minutes := GREATEST(1, LEAST(COALESCE((v_args->>'minutes')::integer, 10), 43200));
      UPDATE public.chat_group_members SET banned_until = now() + make_interval(mins => v_minutes) WHERE group_id = p_group AND user_id = v_target;
      PERFORM public.chat_group_system(p_group, v_me, 'ban', v_item || ' 被禁言' ||
        CASE WHEN v_minutes >= 1440 THEN (v_minutes / 1440) || ' 天' WHEN v_minutes >= 60 THEN (v_minutes / 60) || ' 小时' ELSE v_minutes || ' 分钟' END,
        jsonb_build_object('targets', jsonb_build_array(public.chat_group_name_of(v_target))));
    ELSIF p_action = 'unban' THEN
      UPDATE public.chat_group_members SET banned_until = NULL WHERE group_id = p_group AND user_id = v_target;
      PERFORM public.chat_group_system(p_group, v_me, 'ban', v_item || ' 已被解除禁言', jsonb_build_object('targets', jsonb_build_array(public.chat_group_name_of(v_target))));
    ELSIF p_action = 'transfer' THEN
      IF public.chat_group_user_id(public.chat_group_name_of(v_target)) IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'user_not_found'); END IF;
      UPDATE public.chat_group_members SET role = 'admin' WHERE group_id = p_group AND user_id = v_me;
      UPDATE public.chat_group_members SET role = 'owner', banned_until = NULL WHERE group_id = p_group AND user_id = v_target;
      UPDATE public.chat_groups SET owner_id = v_target, updated_at = now() WHERE id = p_group;
      PERFORM public.chat_group_system(p_group, v_me, 'owner_transfer', v_me_name || ' 已将群主转让给 ' || v_item,
        jsonb_build_object('targets', jsonb_build_array(public.chat_group_name_of(v_target))));
    END IF;
  ELSIF p_action = 'set_mute_all' THEN
    IF NOT v_admin THEN RETURN jsonb_build_object('ok', false, 'code', 'forbidden'); END IF;
    UPDATE public.chat_groups SET mute_all = COALESCE((v_args->>'enabled')::boolean, false), updated_at = now() WHERE id = p_group;
    PERFORM public.chat_group_system(p_group, v_me, 'mute_all', CASE WHEN COALESCE((v_args->>'enabled')::boolean, false)
      THEN v_me_name || ' 开启了全员禁言' ELSE v_me_name || ' 关闭了全员禁言' END);
  ELSIF p_action = 'set_join_approval' THEN
    IF NOT v_admin THEN RETURN jsonb_build_object('ok', false, 'code', 'forbidden'); END IF;
    UPDATE public.chat_groups SET join_approval = COALESCE((v_args->>'enabled')::boolean, false), updated_at = now() WHERE id = p_group;
    PERFORM public.chat_group_system(p_group, v_me, 'join_approval', CASE WHEN COALESCE((v_args->>'enabled')::boolean, false)
      THEN v_me_name || ' 开启了进群审批' ELSE v_me_name || ' 关闭了进群审批' END);
  ELSIF p_action = 'set_invite_policy' THEN
    IF NOT v_owner THEN RETURN jsonb_build_object('ok', false, 'code', 'forbidden'); END IF;
    v_text := CASE WHEN v_args->>'policy' = 'admins' THEN 'admins' ELSE 'all' END;
    UPDATE public.chat_groups
      SET invite_policy = v_text,
          qr_token = CASE WHEN v_text = 'admins' AND v_g.invite_policy IS DISTINCT FROM 'admins' THEN replace(gen_random_uuid()::text, '-', '') ELSE qr_token END,
          updated_at = now()
      WHERE id = p_group;
    PERFORM public.chat_group_system(p_group, v_me, 'invite_policy', CASE WHEN v_text = 'admins'
      THEN '现在只有群主和管理员可以邀请成员' ELSE '现在所有成员都可以邀请好友入群' END);
  ELSIF p_action = 'reset_qr' THEN
    IF NOT v_admin THEN RETURN jsonb_build_object('ok', false, 'code', 'forbidden'); END IF;
    UPDATE public.chat_groups SET qr_token = replace(gen_random_uuid()::text, '-', ''), updated_at = now() WHERE id = p_group;
    v_notify_all := false;
  ELSIF p_action = 'dissolve' THEN
    IF NOT v_owner THEN RETURN jsonb_build_object('ok', false, 'code', 'forbidden'); END IF;
    PERFORM public.chat_group_system(p_group, v_me, 'dissolve', '群主已解散该群聊');
    UPDATE public.chat_groups SET dissolved_at = now(), mute_all = true, updated_at = now() WHERE id = p_group;
    UPDATE public.chat_group_join_requests SET status = 'canceled', decided_at = now() WHERE group_id = p_group AND status = 'pending';
  ELSE
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_action');
  END IF;
  RETURN jsonb_build_object('ok', true, 'notify', CASE WHEN v_notify_all THEN public.chat_group_member_names(p_group, v_me) ELSE '[]'::jsonb END
    || CASE WHEN v_extra ? 'removed' THEN jsonb_build_array(v_extra->>'removed') ELSE '[]'::jsonb END);
END $function$;

-- 10. P1-4: Add missing indexes on foreign-key columns
CREATE INDEX IF NOT EXISTS idx_account_profile_settings_account_id ON public.account_profile_settings (account_id);
CREATE INDEX IF NOT EXISTS idx_admin_email_jobs_quota_day ON public.admin_email_jobs (quota_day);
CREATE INDEX IF NOT EXISTS idx_chat_group_hidden_message_id ON public.chat_group_hidden (message_id);
CREATE INDEX IF NOT EXISTS idx_chat_group_join_requests_decided_by ON public.chat_group_join_requests (decided_by) WHERE decided_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_chat_group_join_requests_inviter_id ON public.chat_group_join_requests (inviter_id) WHERE inviter_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_chat_group_join_requests_user_id ON public.chat_group_join_requests (user_id);
CREATE INDEX IF NOT EXISTS idx_chat_group_members_invited_by ON public.chat_group_members (invited_by) WHERE invited_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_chat_group_messages_reply_to ON public.chat_group_messages (reply_to) WHERE reply_to IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_chat_group_messages_sender_id ON public.chat_group_messages (sender_id) WHERE sender_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_chat_group_messages_withdrawn_by ON public.chat_group_messages (withdrawn_by) WHERE withdrawn_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_chat_groups_announcement_by ON public.chat_groups (announcement_by) WHERE announcement_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_chat_groups_owner_id ON public.chat_groups (owner_id) WHERE owner_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_dm_flash_photos_recipient_account ON public.dm_flash_photos (recipient_account);
CREATE INDEX IF NOT EXISTS idx_post_media_uploads_attached_post_id ON public.post_media_uploads (attached_post_id) WHERE attached_post_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_user_behavior_consents_account_id ON public.user_behavior_consents (account_id);
