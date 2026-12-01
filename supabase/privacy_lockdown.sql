-- Phase 2: run only after the compatible frontend is published and verified.
-- Old open tabs must reload. No data is changed or deleted.
begin;

-- An operator may use the admin panel but cannot grant or upgrade access.
create or replace function public.is_admin_user(target_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and target_user_id = auth.uid()
    and exists (select 1 from public.admin_access where user_id = auth.uid());
$$;
revoke all on function public.is_admin_user(uuid) from public, anon, authenticated;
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

-- Table privileges such as TRUNCATE and REFERENCES bypass row policies.
-- Remove the existing blanket grants before restoring only app operations.
revoke truncate, references, trigger, maintain on all tables in schema public
  from public, anon, authenticated;
revoke insert, update, delete on all tables in schema public from public, anon;
revoke all on public.profiles, public.media_reactions, public.user_follows,
  public.feed_posts, public.feed_post_comments, public.recommendation_messages,
  public.recommendation_message_replies, public.invites from public, anon, authenticated;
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

drop policy if exists "invites are publicly readable by code" on public.invites;
drop policy if exists "users create own invites" on public.invites;
drop policy if exists "invitee redeems unclaimed invite" on public.invites;
drop policy if exists "inviter marks own invite as seen" on public.invites;

drop policy if exists "admins manage admin access" on public.admin_access;
drop policy if exists "admins update admin access" on public.admin_access;
drop policy if exists "admins delete admin access" on public.admin_access;
create policy "admins manage admin access" on public.admin_access
  for insert to authenticated with check (public.can_manage_admin_access());
create policy "admins update admin access" on public.admin_access
  for update to authenticated using (public.can_manage_admin_access())
  with check (public.can_manage_admin_access());
create policy "admins delete admin access" on public.admin_access
  for delete to authenticated using (public.can_manage_admin_access());

drop policy if exists "authenticated users insert logs" on public.admin_logs;
drop policy if exists "admins insert logs" on public.admin_logs;
create policy "admins insert logs" on public.admin_logs
  for insert to authenticated with check (
    public.is_admin_user() and (created_by is null or created_by = (select auth.uid()))
  );

drop policy if exists "profiles are public read" on public.profiles;
drop policy if exists "profiles read own" on public.profiles;
create policy "profiles read own" on public.profiles for select to authenticated
  using (id = (select auth.uid()));

drop policy if exists "users read reactions" on public.media_reactions;
drop policy if exists "reactions read authorized" on public.media_reactions;
create policy "reactions read authorized" on public.media_reactions for select to public
  using (
    user_id = (select auth.uid())
    or (reaction = 'watchlist' and public.can_share_profile_section(user_id, 'watchlist'))
    or (reaction in ('liked', 'superliked', 'disliked')
        and public.can_share_profile_section(user_id, 'watched'))
  );

drop policy if exists "users read follows" on public.user_follows;
drop policy if exists "user_follows_select_authenticated" on public.user_follows;
drop policy if exists "follows read authorized" on public.user_follows;
create policy "follows read authorized" on public.user_follows for select to public
  using (
    follower_id = (select auth.uid()) or following_id = (select auth.uid())
    or (public.can_share_profile_section(follower_id, 'following')
      and public.can_share_profile_section(following_id, 'followers'))
  );

drop policy if exists "feed is public read" on public.feed_posts;
drop policy if exists "feed read authorized" on public.feed_posts;
create policy "feed read authorized" on public.feed_posts for select to public
  using (
    user_id = (select auth.uid())
    or post_type = 'recommendation'
    or (post_type = 'watchlist' and public.can_share_profile_section(user_id, 'watchlist'))
    or (post_type = 'rating' and public.can_share_profile_section(user_id, 'watched'))
  );
drop policy if exists "feed post comments are public read" on public.feed_post_comments;
drop policy if exists "feed comments read authorized" on public.feed_post_comments;
create policy "feed comments read authorized" on public.feed_post_comments for select to public
  using (exists (select 1 from public.feed_posts post where post.id = post_id));
drop policy if exists "users insert feed post comments" on public.feed_post_comments;
create policy "users insert feed post comments" on public.feed_post_comments for insert to authenticated
  with check (user_id = (select auth.uid())
    and exists (select 1 from public.feed_posts post where post.id = post_id));

revoke all on public.feed_post_comment_notifications from public, anon, authenticated;
grant select, insert on public.feed_post_comment_notifications to authenticated;
grant update (read_at, deleted_at) on public.feed_post_comment_notifications to authenticated;
drop policy if exists "comment notifications insert by actor" on public.feed_post_comment_notifications;
drop policy if exists "comment_notifications_insert_actor" on public.feed_post_comment_notifications;
create policy "comment notifications insert by actor" on public.feed_post_comment_notifications
  for insert to authenticated with check (
    actor_user_id = (select auth.uid())
    and exists (
      select 1 from public.feed_post_comments comment
      join public.feed_posts post on post.id = comment.post_id
      where comment.id = feed_post_comment_notifications.comment_id
        and comment.post_id = feed_post_comment_notifications.post_id
        and comment.user_id = feed_post_comment_notifications.actor_user_id
        and post.user_id = feed_post_comment_notifications.recipient_user_id
    )
  );

-- The old ranking view ran with its owner's privileges and bypassed row privacy.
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
revoke all on public.top_cinerian_ranking from public, anon, authenticated;
grant select on public.top_cinerian_ranking to anon, authenticated;

-- The sender may edit text only; the recipient may mark a message as read.
grant update (note, read_at) on public.recommendation_messages to authenticated;
grant update (body, read_at) on public.recommendation_message_replies to authenticated;

drop policy if exists "recommendation messages update by recipient" on public.recommendation_messages;
drop policy if exists "recommendation messages update by sender" on public.recommendation_messages;
drop policy if exists "recommendation_messages_update_recipient" on public.recommendation_messages;
drop policy if exists "recommendation_messages_update_sender" on public.recommendation_messages;
create policy "recommendation messages update by sender" on public.recommendation_messages
  for update to authenticated using (sender_id = (select auth.uid()))
  with check (sender_id = (select auth.uid()));
create policy "recommendation messages update by recipient" on public.recommendation_messages
  for update to authenticated using (recipient_id = (select auth.uid()))
  with check (recipient_id = (select auth.uid()));

drop policy if exists "recommendation replies insert by participants" on public.recommendation_message_replies;
drop policy if exists "recommendation_message_replies_insert_participants" on public.recommendation_message_replies;
create policy "recommendation replies insert by participants" on public.recommendation_message_replies
  for insert to authenticated with check (
    sender_id = (select auth.uid()) and recipient_id is not null
    and exists (select 1 from public.recommendation_messages message
      where message.id = recommendation_message_replies.message_id
        and (message.sender_id = recommendation_message_replies.sender_id
          or message.recipient_id = recommendation_message_replies.sender_id)
        and recommendation_message_replies.recipient_id = case
          when recommendation_message_replies.sender_id = message.sender_id
          then message.recipient_id else message.sender_id end)
  );
drop policy if exists "recommendation_message_replies_update_recipient" on public.recommendation_message_replies;
drop policy if exists "recommendation_message_replies_update_sender" on public.recommendation_message_replies;
drop policy if exists "recommendation replies update by sender" on public.recommendation_message_replies;
drop policy if exists "recommendation replies update by recipient" on public.recommendation_message_replies;
create policy "recommendation replies update by sender" on public.recommendation_message_replies
  for update to authenticated using (sender_id = (select auth.uid()))
  with check (sender_id = (select auth.uid()));
create policy "recommendation replies update by recipient" on public.recommendation_message_replies
  for update to authenticated using (recipient_id = (select auth.uid()))
  with check (recipient_id = (select auth.uid()));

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

commit;
