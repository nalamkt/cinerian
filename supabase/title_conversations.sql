begin;

-- Keep tmdb_id null for discussion rows so the existing unique key and
-- ON CONFLICT behavior for one reaction per user/title remain unchanged.
alter table public.feed_posts
  add column if not exists discussion_tmdb_id bigint,
  add column if not exists contains_spoilers boolean not null default false;

alter table public.feed_post_comments
  add column if not exists contains_spoilers boolean not null default false;

alter table public.feed_posts drop constraint if exists feed_posts_post_type_check;
alter table public.feed_posts add constraint feed_posts_post_type_check
  check (post_type in ('rating', 'recommendation', 'watchlist', 'discussion'));
alter table public.feed_posts drop constraint if exists feed_posts_discussion_context_check;
alter table public.feed_posts add constraint feed_posts_discussion_context_check check (
  (post_type <> 'discussion' and discussion_tmdb_id is null)
  or (post_type = 'discussion' and tmdb_id is null and discussion_tmdb_id is not null
    and discussion_tmdb_id > 0 and media_type is not null
    and body ~ '[^[:space:]]' and char_length(body) <= 2000)
);

create index if not exists feed_posts_title_discussions_idx
  on public.feed_posts (media_type, discussion_tmdb_id, created_at desc, id desc)
  where post_type = 'discussion';
create index if not exists feed_posts_title_reviews_idx
  on public.feed_posts (media_type, tmdb_id, created_at desc, id desc)
  where post_type = 'rating';
create index if not exists feed_post_comments_thread_idx
  on public.feed_post_comments (post_id, created_at, id);

-- This policy only opens explicitly created discussions to signed-in users.
-- Existing review visibility and the parent-scoped comment policies are unchanged.
drop policy if exists "signed in users read title discussions" on public.feed_posts;
create policy "signed in users read title discussions" on public.feed_posts
  for select to authenticated using (post_type = 'discussion' and (select auth.uid()) is not null);

-- Changing a private review into a discussion could also expose its replies.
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

notify pgrst, 'reload schema';
commit;
