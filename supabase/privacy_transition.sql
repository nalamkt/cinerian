-- Phase 1: additive. Deploy this before the compatible frontend.
-- Do not revoke the old policies until privacy_lockdown.sql is applied.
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
    'showWatched', coalesce(p.visibility_settings->>'showWatched' = 'true',
      coalesce(p.visibility_settings->>'showWatchlist' = 'true', false))
  ) as visibility_settings
from public.profiles p;

revoke all on public.public_profiles from public, anon, authenticated;
grant select on public.public_profiles to anon, authenticated;

-- Only a yes/no privacy decision is exposed to RLS. Never return profile data.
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

-- Add the compatible invitation API before removing direct table access.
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

  -- Serializing on the caller's profile prevents redeeming two codes concurrently.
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

commit;
