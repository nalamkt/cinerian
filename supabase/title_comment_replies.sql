begin;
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
commit;
