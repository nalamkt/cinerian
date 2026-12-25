create extension if not exists "pgcrypto";

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  display_name text not null,
  avatar_url text,
  banner_url text,
  bio text,
  favorite_genres text[] not null default '{}',
  favorite_titles jsonb not null default '[]'::jsonb,
  featured_collections jsonb not null default '[]'::jsonb,
  current_watching jsonb not null default '[]'::jsonb,
  visibility_settings jsonb not null default '{"showFollowers":false,"showFollowing":false,"showCollections":false,"showBadges":false,"showInsights":false,"showActivity":false,"showWatchlist":true}'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

alter table if exists public.profiles
add column if not exists current_watching jsonb not null default '[]'::jsonb;

alter table if exists public.profiles
add column if not exists gender text;

alter table if exists public.profiles
add column if not exists birth_date date;

alter table if exists public.profiles
alter column visibility_settings
set default '{"showFollowers":false,"showFollowing":false,"showCollections":false,"showBadges":false,"showInsights":false,"showActivity":false,"showWatchlist":true}'::jsonb;

update public.profiles
set visibility_settings = coalesce(visibility_settings, '{}'::jsonb) || '{"showBadges":false}'::jsonb
where visibility_settings is null
   or not (visibility_settings ? 'showBadges')
   or visibility_settings = '{}'::jsonb
   or visibility_settings = '{"showFollowers":false,"showFollowing":false,"showCollections":false,"showInsights":false,"showActivity":false,"showWatchlist":false}'::jsonb
   or visibility_settings = '{"showFollowers":false,"showFollowing":false,"showCollections":false,"showInsights":false,"showActivity":false,"showWatchlist":true}'::jsonb
   or visibility_settings = '{"showFollowers":true,"showFollowing":true,"showCollections":true,"showInsights":true,"showActivity":true,"showWatchlist":true}'::jsonb;

update public.profiles
set visibility_settings = '{"showFollowers":false,"showFollowing":false,"showCollections":false,"showBadges":false,"showInsights":false,"showActivity":false,"showWatchlist":true}'::jsonb
where visibility_settings is null
   or visibility_settings = '{}'::jsonb
   or visibility_settings = '{"showFollowers":false,"showFollowing":false,"showCollections":false,"showInsights":false,"showActivity":false,"showWatchlist":false}'::jsonb
   or visibility_settings = '{"showFollowers":true,"showFollowing":true,"showCollections":true,"showInsights":true,"showActivity":true,"showWatchlist":true}'::jsonb;

create table if not exists public.media_reactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  tmdb_id bigint not null,
  media_type text not null check (media_type in ('movie', 'tv')),
  -- Un titulo esta siempre en exactamente uno de estos estados por usuario:
  --   superliked -> la vio y le encanto
  --   liked      -> la vio y le gusto
  --   disliked   -> la vio y no le gusto
  --   watchlist  -> guardada, todavia no la vio
  --   ignored    -> la paso de largo en Descubri
  reaction text not null check (
    reaction in ('superliked', 'liked', 'disliked', 'watchlist', 'ignored')
  ),
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists media_reactions_user_id_idx on public.media_reactions (user_id);

create table if not exists public.feed_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  tmdb_id bigint,
  discussion_tmdb_id bigint,
  media_type text check (media_type in ('movie', 'tv')),
  body text not null,
  contains_spoilers boolean not null default false,
  post_type text not null check (post_type in ('rating', 'recommendation', 'watchlist', 'discussion')),
  constraint feed_posts_discussion_context_check check (
    (post_type <> 'discussion' and discussion_tmdb_id is null)
    or (post_type = 'discussion' and tmdb_id is null and discussion_tmdb_id is not null
      and discussion_tmdb_id > 0 and media_type is not null
      and body ~ '[^[:space:]]' and char_length(body) <= 2000)
  ),
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.user_follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  following_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default timezone('utc', now()),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);

create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  inviter_id uuid not null references public.profiles(id) on delete cascade,
  redeemed_by uuid references auth.users(id) on delete set null,
  redeemed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists invites_code_idx on public.invites (code);
create index if not exists invites_inviter_id_idx on public.invites (inviter_id);

create table if not exists public.recommendation_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  tmdb_id bigint not null,
  media_type text not null check (media_type in ('movie', 'tv')),
  title text not null,
  poster_url text,
  year text,
  note text,
  read_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  check (sender_id <> recipient_id)
);

create table if not exists public.recommendation_message_replies (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.recommendation_messages(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid references auth.users(id) on delete cascade,
  read_at timestamptz,
  body text not null,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.feed_post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.feed_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null,
  contains_spoilers boolean not null default false,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.feed_post_comment_notifications (
  id uuid primary key default gen_random_uuid(),
  comment_id uuid not null references public.feed_post_comments(id) on delete cascade,
  post_id uuid not null references public.feed_posts(id) on delete cascade,
  actor_user_id uuid not null references public.profiles(id) on delete cascade,
  recipient_user_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  unique (comment_id, recipient_user_id),
  check (actor_user_id <> recipient_user_id)
);

create table if not exists public.product_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  event_name text not null,
  feature_key text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.admin_access (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  role text not null default 'operator' check (role in ('operator', 'admin')),
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.admin_feature_flags (
  feature_key text primary key check (feature_key in ('feed', 'search', 'recommendations', 'inbox', 'editorial', 'premieres')),
  display_name text,
  enabled boolean not null default true,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.admin_app_settings (
  setting_key text primary key check (setting_key = 'public-app'),
  default_view text not null default 'feed' check (default_view in ('feed', 'search', 'recommendations', 'inbox')),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.admin_feature_flags
  add column if not exists display_name text;

create table if not exists public.admin_logs (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  level text not null check (level in ('info', 'warning', 'error')),
  title text not null,
  detail text not null,
  context jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

create or replace function public.is_admin_user(target_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and target_user_id = auth.uid()
    and exists (select 1 from public.admin_access where user_id = auth.uid());
$$;

revoke all on function public.is_admin_user(uuid) from public;
grant execute on function public.is_admin_user(uuid) to anon, authenticated;

create or replace function public.can_manage_admin_access()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from public.admin_access
    where user_id = auth.uid() and role = 'admin'
  );
$$;
revoke all on function public.can_manage_admin_access() from public, anon, authenticated;
grant execute on function public.can_manage_admin_access() to authenticated;

insert into public.admin_feature_flags (feature_key, display_name, enabled)
values
  ('feed', 'Feed social', true),
  ('search', 'Buscador', true),
  ('recommendations', 'Descubri', true),
  ('inbox', 'Inbox', true),
  ('editorial', 'Capa editorial', true),
  ('premieres', 'Estrenos', true)
on conflict (feature_key) do nothing;

insert into public.admin_app_settings (setting_key, default_view)
values ('public-app', 'feed')
on conflict (setting_key) do nothing;

alter table public.profiles enable row level security;
alter table public.media_reactions enable row level security;
alter table public.feed_posts enable row level security;
alter table public.user_follows enable row level security;
alter table public.invites enable row level security;
alter table public.recommendation_messages enable row level security;
alter table public.recommendation_message_replies enable row level security;
alter table public.feed_post_comments enable row level security;
alter table public.feed_post_comment_notifications enable row level security;
alter table public.product_events enable row level security;
alter table public.admin_access enable row level security;
alter table public.admin_feature_flags enable row level security;
alter table public.admin_app_settings enable row level security;
alter table public.admin_logs enable row level security;

revoke all on table public.admin_app_settings from anon, authenticated;
grant select on table public.admin_app_settings to anon, authenticated;
grant insert, update, delete on table public.admin_app_settings to authenticated;

-- Keep private profile columns in the owner-only base table. Public clients
-- query an explicit projection instead of relying on row policies to hide columns.
create or replace view public.public_profiles
with (security_barrier = true, security_invoker = false) as
select p.id, p.username, p.display_name, p.avatar_url, p.banner_url, p.bio,
  case when coalesce(p.visibility_settings->>'showCollections' = 'true', false)
    then p.featured_collections else '[]'::jsonb end as featured_collections,
  jsonb_build_object(
    'showFollowers', coalesce(p.visibility_settings->>'showFollowers' = 'true', false),
    'showFollowing', coalesce(p.visibility_settings->>'showFollowing' = 'true', false),
    'showCollections', coalesce(p.visibility_settings->>'showCollections' = 'true', false),
    'showWatchlist', coalesce(p.visibility_settings->>'showWatchlist' = 'true', false),
    'showComments', coalesce(p.visibility_settings->'showComments' = 'true'::jsonb, true),
    'showWatched', coalesce(p.visibility_settings->>'showWatched' = 'true',
      coalesce(p.visibility_settings->>'showWatchlist' = 'true', false))
  ) as visibility_settings
from public.profiles p;
revoke all on public.public_profiles from public, anon, authenticated;
grant select on public.public_profiles to anon, authenticated;

-- Profile aggregation only. The original title threads retain their own RLS.
create or replace view public.profile_title_comments
with (security_invoker = true, security_barrier = true) as
select activity.*
from (
  select p.id, p.user_id, p.id as post_id, p.post_type as kind,
    coalesce(p.discussion_tmdb_id, p.tmdb_id) as title_id, p.media_type,
    p.body, p.contains_spoilers, p.created_at
  from public.feed_posts p
  where p.post_type = 'discussion'
     or (p.post_type = 'rating' and p.body ilike '% y dijo: "%')
  union all
  select c.id, c.user_id, p.id, 'reply',
    coalesce(p.discussion_tmdb_id, p.tmdb_id), p.media_type,
    c.body, (c.contains_spoilers or p.contains_spoilers), c.created_at
  from public.feed_post_comments c join public.feed_posts p on p.id = c.post_id
  where p.post_type = 'discussion'
     or (p.post_type = 'rating' and p.body ilike '% y dijo: "%')
) activity
join public.public_profiles author on author.id = activity.user_id
where activity.title_id > 0 and activity.media_type in ('movie', 'tv')
  and (activity.user_id = (select auth.uid()) or author.visibility_settings->>'showComments' = 'true');

revoke all on public.profile_title_comments from public, anon, authenticated;
grant select on public.profile_title_comments to authenticated;
revoke select on public.profiles from anon;

create or replace function public.can_share_profile_section(owner_id uuid, section text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select case section
    when 'watchlist' then coalesce(p.visibility_settings->>'showWatchlist' = 'true', false)
    when 'watched' then coalesce(p.visibility_settings->>'showWatched' = 'true',
      coalesce(p.visibility_settings->>'showWatchlist' = 'true', false))
    when 'followers' then coalesce(p.visibility_settings->>'showFollowers' = 'true', false)
    when 'following' then coalesce(p.visibility_settings->>'showFollowing' = 'true', false)
    else false end from public.profiles p where p.id = owner_id), false);
$$;
revoke all on function public.can_share_profile_section(uuid, text) from public;
grant execute on function public.can_share_profile_section(uuid, text) to anon, authenticated;

create or replace function public.create_invite()
returns text language plpgsql security definer set search_path = '' as $$
declare
  caller_id uuid := auth.uid();
  invite_code text;
begin
  if caller_id is null or not exists (select 1 from public.profiles where id = caller_id) then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  invite_code := pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', '');
  insert into public.invites (code, inviter_id) values (invite_code, caller_id);
  return invite_code;
end;
$$;
revoke all on function public.create_invite() from public, anon, authenticated;
grant execute on function public.create_invite() to authenticated;

create or replace function public.redeem_invite(p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  caller_id uuid := auth.uid();
  inviter_id uuid;
begin
  if caller_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_code is null or p_code !~ '^[0-9a-fA-F]{12}([0-9a-fA-F]{20})?$' then
    return null;
  end if;
  perform 1 from public.profiles where id = caller_id for update;
  if not found or exists (select 1 from public.invites where redeemed_by = caller_id) then
    return null;
  end if;
  update public.invites invite
    set redeemed_by = caller_id, redeemed_at = pg_catalog.now()
  where invite.code = pg_catalog.lower(p_code)
    and invite.redeemed_by is null
    and invite.inviter_id <> caller_id
    and exists (select 1 from auth.users member
      where member.id = caller_id and member.created_at >= invite.created_at)
  returning invite.inviter_id into inviter_id;
  return inviter_id;
end;
$$;
revoke all on function public.redeem_invite(text) from public, anon, authenticated;
grant execute on function public.redeem_invite(text) to authenticated;

create policy "profiles read own" on public.profiles for select to authenticated
  using (id = (select auth.uid()));

drop policy if exists "users manage own profile" on public.profiles;
drop policy if exists "users update own profile" on public.profiles;
drop policy if exists "users delete own profile" on public.profiles;
create policy "users manage own profile"
  on public.profiles for all
  using (auth.uid() = id)
  with check (auth.uid() = id);

create policy "feed read authorized" on public.feed_posts for select to public
  using (user_id = (select auth.uid()) or post_type = 'recommendation'
    or (post_type = 'watchlist' and public.can_share_profile_section(user_id, 'watchlist'))
    or (post_type = 'rating' and public.can_share_profile_section(user_id, 'watched')));

create policy "signed in users read title discussions" on public.feed_posts
  for select to authenticated using (post_type = 'discussion' and (select auth.uid()) is not null);

create index if not exists feed_posts_title_discussions_idx
  on public.feed_posts (media_type, discussion_tmdb_id, created_at desc, id desc)
  where post_type = 'discussion';
create index if not exists feed_posts_title_reviews_idx
  on public.feed_posts (media_type, tmdb_id, created_at desc, id desc)
  where post_type = 'rating';
create index if not exists feed_post_comments_thread_idx
  on public.feed_post_comments (post_id, created_at, id);

create or replace function public.keep_title_discussion_context()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (old.post_type = 'discussion' or new.post_type = 'discussion')
    and (new.post_type, new.discussion_tmdb_id, new.media_type, new.user_id)
      is distinct from (old.post_type, old.discussion_tmdb_id, old.media_type, old.user_id)
  then
    raise exception 'Cannot change the context of a title discussion' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.keep_title_discussion_context() from public, anon, authenticated;
drop trigger if exists keep_title_discussion_context on public.feed_posts;
create trigger keep_title_discussion_context before update on public.feed_posts
  for each row execute function public.keep_title_discussion_context();

create policy "users manage own feed posts"
  on public.feed_posts for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "reactions read authorized" on public.media_reactions for select to public
  using (user_id = (select auth.uid())
    or (reaction = 'watchlist' and public.can_share_profile_section(user_id, 'watchlist'))
    or (reaction in ('liked', 'superliked', 'disliked')
      and public.can_share_profile_section(user_id, 'watched')));

create policy "users manage own reactions"
  on public.media_reactions for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "follows read authorized" on public.user_follows for select to public
  using (follower_id = (select auth.uid()) or following_id = (select auth.uid())
    or (public.can_share_profile_section(follower_id, 'following')
      and public.can_share_profile_section(following_id, 'followers')));

create policy "users manage own follows"
  on public.user_follows for all
  using (auth.uid() = follower_id)
  with check (auth.uid() = follower_id);

-- Invites are a capability used only through authenticated RPCs.

create policy "recommendation messages read by participants"
  on public.recommendation_messages for select
  using (auth.uid() = sender_id or auth.uid() = recipient_id);

create policy "recommendation messages insert by sender"
  on public.recommendation_messages for insert
  with check (auth.uid() = sender_id);

create policy "recommendation messages update by recipient"
  on public.recommendation_messages for update
  using (auth.uid() = recipient_id)
  with check (auth.uid() = recipient_id);

create policy "recommendation messages update by sender"
  on public.recommendation_messages for update
  using (auth.uid() = sender_id)
  with check (auth.uid() = sender_id);

create policy "recommendation messages delete by participants"
  on public.recommendation_messages for delete
  using (auth.uid() = sender_id or auth.uid() = recipient_id);

create policy "recommendation replies read by participants"
  on public.recommendation_message_replies for select
  using (
    exists (
      select 1
      from public.recommendation_messages message
      where message.id = recommendation_message_replies.message_id
        and (auth.uid() = message.sender_id or auth.uid() = message.recipient_id)
    )
  );

create policy "recommendation replies insert by participants"
  on public.recommendation_message_replies for insert
  with check (
    auth.uid() = sender_id and recipient_id is not null
    and exists (
      select 1
      from public.recommendation_messages message
      where message.id = recommendation_message_replies.message_id
        and (auth.uid() = message.sender_id or auth.uid() = message.recipient_id)
        and recommendation_message_replies.recipient_id = case
          when recommendation_message_replies.sender_id = message.sender_id
          then message.recipient_id else message.sender_id end
    )
  );

create policy "recommendation replies update by sender"
  on public.recommendation_message_replies for update
  using (auth.uid() = sender_id) with check (auth.uid() = sender_id);

create policy "recommendation replies update by recipient"
  on public.recommendation_message_replies for update
  using (auth.uid() = recipient_id) with check (auth.uid() = recipient_id);

create policy "recommendation replies delete by sender"
  on public.recommendation_message_replies for delete
  using (auth.uid() = sender_id);

create policy "feed comments read authorized" on public.feed_post_comments for select to public
  using (exists (select 1 from public.feed_posts post where post.id = post_id));

create policy "users insert feed post comments"
  on public.feed_post_comments for insert
  with check (auth.uid() = user_id
    and exists (select 1 from public.feed_posts post where post.id = post_id));

create policy "users delete own feed post comments"
  on public.feed_post_comments for delete
  using (auth.uid() = user_id);

create policy "comment notifications read by participants"
  on public.feed_post_comment_notifications for select
  using (auth.uid() = recipient_user_id or auth.uid() = actor_user_id);

create policy "comment notifications insert by actor"
  on public.feed_post_comment_notifications for insert
  with check (auth.uid() = actor_user_id
    and exists (
      select 1 from public.feed_post_comments comment
      join public.feed_posts post on post.id = comment.post_id
      where comment.id = feed_post_comment_notifications.comment_id
        and comment.post_id = feed_post_comment_notifications.post_id
        and comment.user_id = feed_post_comment_notifications.actor_user_id
        and post.user_id = feed_post_comment_notifications.recipient_user_id
    ));

create policy "comment notifications update by recipient"
  on public.feed_post_comment_notifications for update
  using (auth.uid() = recipient_user_id)
  with check (auth.uid() = recipient_user_id);

create policy "admins read product events"
  on public.product_events for select
  using (public.is_admin_user());

create policy "authenticated users insert product events"
  on public.product_events for insert
  with check (auth.uid() is not null);

create policy "admin access visible to self and admins"
  on public.admin_access for select
  using (auth.uid() = user_id or public.is_admin_user());

create policy "admins manage admin access"
  on public.admin_access for insert to authenticated
  with check (public.can_manage_admin_access());
create policy "admins update admin access"
  on public.admin_access for update to authenticated
  using (public.can_manage_admin_access()) with check (public.can_manage_admin_access());
create policy "admins delete admin access"
  on public.admin_access for delete to authenticated
  using (public.can_manage_admin_access());

create policy "feature flags are public read"
  on public.admin_feature_flags for select
  using (true);

create policy "admins manage feature flags"
  on public.admin_feature_flags for all
  using (public.is_admin_user())
  with check (public.is_admin_user());

create policy "app settings are public read"
  on public.admin_app_settings for select
  using (true);

create policy "admins manage app settings"
  on public.admin_app_settings for all
  using (public.is_admin_user())
  with check (public.is_admin_user());

create policy "admins read logs"
  on public.admin_logs for select
  using (public.is_admin_user());

create policy "admins insert logs"
  on public.admin_logs for insert to authenticated
  with check (public.is_admin_user() and (created_by is null or created_by = (select auth.uid())));

create policy "admins delete logs"
  on public.admin_logs for delete
  using (public.is_admin_user());

-- A new installation must not restore a ranking view that bypasses privacy.
create or replace view public.top_cinerian_ranking
with (security_invoker = true, security_barrier = true) as
select r.tmdb_id, r.media_type,
  sum(case r.reaction when 'superliked' then 2 when 'liked' then 1
    when 'disliked' then -1 else 0 end)::numeric as score,
  count(*) filter (where r.reaction in ('superliked','liked','disliked')) as votes
from public.media_reactions r
where r.reaction in ('superliked','liked','disliked')
  and public.can_share_profile_section(r.user_id, 'watched')
group by r.tmdb_id, r.media_type
having count(*) filter (where r.reaction in ('superliked','liked','disliked')) >= 1
order by score desc, votes desc
limit 200;
grant select on public.top_cinerian_ranking to anon, authenticated;

-- Supabase defaults may grant TRUNCATE/REFERENCES/TRIGGER to API roles;
-- RLS does not protect those operations.
revoke truncate, references, trigger, maintain on all tables in schema public
  from public, anon, authenticated;
revoke insert, update, delete on all tables in schema public from public, anon;
revoke all on public.profiles, public.media_reactions, public.user_follows,
  public.feed_posts, public.feed_post_comments, public.recommendation_messages,
  public.recommendation_message_replies, public.invites,
  public.feed_post_comment_notifications from public, anon, authenticated;
grant select, insert, update, delete on public.profiles to authenticated;
grant select on public.media_reactions, public.user_follows,
  public.feed_posts, public.feed_post_comments to anon;
grant select, insert, update, delete on public.media_reactions,
  public.user_follows, public.feed_posts to authenticated;
grant select, insert, delete on public.feed_post_comments to authenticated;
grant select, delete on public.recommendation_messages,
  public.recommendation_message_replies to authenticated;
grant insert (sender_id, recipient_id, tmdb_id, media_type, title, poster_url, year, note)
  on public.recommendation_messages to authenticated;
grant insert (message_id, sender_id, recipient_id, body)
  on public.recommendation_message_replies to authenticated;
grant select, insert on public.feed_post_comment_notifications to authenticated;
grant update (read_at, deleted_at) on public.feed_post_comment_notifications to authenticated;
revoke all on public.top_cinerian_ranking from public, anon, authenticated;
grant select on public.top_cinerian_ranking to anon, authenticated;

grant update (note, read_at) on public.recommendation_messages to authenticated;
grant update (body, read_at) on public.recommendation_message_replies to authenticated;

create or replace function public.enforce_recommendation_message_update()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('postgres', 'service_role') then return new; end if;
  if row(new.id, new.sender_id, new.recipient_id, new.tmdb_id, new.media_type,
      new.title, new.poster_url, new.year, new.created_at)
    is distinct from row(old.id, old.sender_id, old.recipient_id, old.tmdb_id, old.media_type,
      old.title, old.poster_url, old.year, old.created_at) then
    raise exception 'Conversation identity cannot change' using errcode = '42501';
  end if;
  if auth.uid() = old.sender_id then
    if new.read_at is distinct from old.read_at then
      raise exception 'Only the recipient can update read state' using errcode = '42501';
    end if;
  elsif auth.uid() = old.recipient_id then
    if new.note is distinct from old.note then
      raise exception 'Only the sender can edit the note' using errcode = '42501';
    end if;
  else
    raise exception 'Not a conversation participant' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_recommendation_message_update() from public, anon, authenticated;
drop trigger if exists enforce_recommendation_message_update on public.recommendation_messages;
create trigger enforce_recommendation_message_update before update on public.recommendation_messages
  for each row execute function public.enforce_recommendation_message_update();

create or replace function public.enforce_recommendation_reply_update()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('postgres', 'service_role') then return new; end if;
  if row(new.id, new.message_id, new.sender_id, new.recipient_id, new.created_at)
    is distinct from row(old.id, old.message_id, old.sender_id, old.recipient_id, old.created_at) then
    raise exception 'Reply identity cannot change' using errcode = '42501';
  end if;
  if auth.uid() = old.sender_id then
    if new.read_at is distinct from old.read_at then
      raise exception 'Only the recipient can update read state' using errcode = '42501';
    end if;
  elsif auth.uid() = old.recipient_id then
    if new.body is distinct from old.body then
      raise exception 'Only the sender can edit the reply' using errcode = '42501';
    end if;
  else
    raise exception 'Not a conversation participant' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_recommendation_reply_update() from public, anon, authenticated;
drop trigger if exists enforce_recommendation_reply_update on public.recommendation_message_replies;
create trigger enforce_recommendation_reply_update before update on public.recommendation_message_replies
  for each row execute function public.enforce_recommendation_reply_update();

-- Apply after title_conversations.sql and privacy_lockdown.sql.
-- Validate on insert, retaining the target ID even if the parent is removed.
-- Nulling it would reclassify the response as a reply to the post author.
alter table public.feed_post_comments add column if not exists reply_to_comment_id uuid;

-- Only the trigger can issue a directed notice. Preserve legacy post replies.
drop policy if exists "direct replies use trigger" on public.feed_post_comment_notifications;
create policy "direct replies use trigger" on public.feed_post_comment_notifications
  as restrictive for insert to authenticated with check (exists (
    select 1 from public.feed_post_comments c
    where c.id = feed_post_comment_notifications.comment_id and c.reply_to_comment_id is null
  ));

create or replace function public.notify_title_comment_reply()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  recipient uuid;
begin
  if auth.uid() is distinct from new.user_id then
    raise exception 'Invalid sender' using errcode = '42501';
  end if;
  select parent.user_id into recipient
    from public.feed_post_comments parent
    join public.feed_posts post on post.id = parent.post_id
    where parent.id = new.reply_to_comment_id and parent.id <> new.id
      and parent.post_id = new.post_id
      and (post.post_type = 'discussion' or
        (post.post_type = 'rating' and post.tmdb_id is not null
          and public.can_share_profile_section(post.user_id, 'watched')));
  if recipient is null then
    raise exception 'Reply target unavailable' using errcode = '42501';
  end if;
  if recipient <> new.user_id then
    insert into public.feed_post_comment_notifications
      (comment_id, post_id, actor_user_id, recipient_user_id)
      values (new.id, new.post_id, new.user_id, recipient);
  end if;
  return new;
end;
$$;
revoke all on function public.notify_title_comment_reply() from public, anon, authenticated;
drop trigger if exists notify_title_comment_reply on public.feed_post_comments;
create trigger notify_title_comment_reply after insert on public.feed_post_comments
  for each row when (new.reply_to_comment_id is not null)
  execute function public.notify_title_comment_reply();

-- Requires title_comment_replies.sql. A mention can point to a discussion itself.
alter table public.feed_post_comment_notifications
  add column if not exists is_mention boolean not null default false,
  alter column comment_id drop not null;
alter table public.feed_post_comment_notifications drop constraint if exists notice_has_target;
alter table public.feed_post_comment_notifications add constraint notice_has_target
  check (is_mention or comment_id is not null);
create unique index if not exists discussion_mention_recipient
  on public.feed_post_comment_notifications(post_id, recipient_user_id) where comment_id is null;

drop policy if exists "mentions only from trigger" on public.feed_post_comment_notifications;
create policy "mentions only from trigger" on public.feed_post_comment_notifications
  as restrictive for insert to authenticated with check (not is_mention);
drop policy if exists "mentions require visible title" on public.feed_post_comment_notifications;
create policy "mentions require visible title" on public.feed_post_comment_notifications
  as restrictive for select to authenticated using (not is_mention or exists (
    select 1 from public.feed_posts p where p.id = feed_post_comment_notifications.post_id
  ));

create or replace function public.notify_title_mentions()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  thread_id uuid;
  response_id uuid;
  already_notified uuid;
begin
  if auth.uid() is distinct from new.user_id or length(new.body) > 2000 then
    return new;
  end if;
  if tg_table_name = 'feed_posts' then
    if new.post_type <> 'discussion' then return new; end if;
    thread_id := new.id;
  else
    thread_id := new.post_id;
    response_id := new.id;
    select case when new.reply_to_comment_id is null then p.user_id else parent.user_id end
      into already_notified from public.feed_posts p
      left join public.feed_post_comments parent on parent.id = new.reply_to_comment_id and parent.post_id = p.id
      where p.id = thread_id and (p.post_type = 'discussion' or
        (p.post_type = 'rating' and p.tmdb_id is not null and public.can_share_profile_section(p.user_id,'watched')));
    if already_notified is null then return new; end if;
  end if;

  -- Reject ambiguous case variants. Keep the first five distinct handles, never emails.
  with handles as (
    select lower(parts[1]) as handle, min(pos) as first_seen
    from regexp_matches(new.body, '(?:^|[[:space:](¿¡])@([[:alnum:]_-]+(?:\.[[:alnum:]_-]+)*)(?=$|[[:space:],;:!?)¡¿]|\.(?![[:alnum:]_-]))', 'g')
      with ordinality as tokens(parts,pos)
    group by lower(parts[1]) order by min(pos) limit 5
  ), recipients as (
    select (array_agg(p.id))[1] as id from public.profiles p
    join handles h on lower(p.username) = h.handle
    group by h.handle having count(*) = 1
  )
  insert into public.feed_post_comment_notifications
    (post_id,comment_id,actor_user_id,recipient_user_id,is_mention)
    select thread_id,response_id,new.user_id,r.id,true from recipients r
    where r.id <> new.user_id and r.id is distinct from already_notified
    on conflict do nothing;
  return new;
end;
$$;
revoke all on function public.notify_title_mentions() from public, anon, authenticated;
drop trigger if exists notify_title_mentions on public.feed_posts;
create trigger notify_title_mentions after insert on public.feed_posts
  for each row when (new.post_type = 'discussion' and new.body like '%@%')
  execute function public.notify_title_mentions();
drop trigger if exists notify_title_mentions on public.feed_post_comments;
create trigger notify_title_mentions after insert on public.feed_post_comments
  for each row when (new.body like '%@%') execute function public.notify_title_mentions();
