begin;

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

commit;
