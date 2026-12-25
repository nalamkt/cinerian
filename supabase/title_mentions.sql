begin;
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
commit;
