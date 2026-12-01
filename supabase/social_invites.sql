-- Legacy table setup. Run privacy_transition.sql for the invitation RPCs;
-- never restore direct client access to invitation rows.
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

alter table public.invites enable row level security;

drop policy if exists "invites are publicly readable by code" on public.invites;
drop policy if exists "users create own invites" on public.invites;
drop policy if exists "invitee redeems unclaimed invite" on public.invites;
drop policy if exists "inviter marks own invite as seen" on public.invites;
revoke all on public.invites from public, anon, authenticated;
