-- ISOLATED DATABASE ONLY. Never run this file in production.
-- Apply privacy_transition.sql and privacy_lockdown.sql first.
-- All fixtures are synthetic and the transaction is rolled back.
begin;

insert into auth.users (id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc'),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'),
  ('ffffffff-ffff-4fff-8fff-ffffffffffff'),
  ('88888888-8888-4888-8888-888888888888');

insert into public.profiles
  (id, username, display_name, birth_date, gender, current_watching, visibility_settings)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'privacy_test_private', 'Private fixture',
   '1990-01-01', 'otro', '[{"tmdbId":1,"mediaType":"tv"}]',
   '{"showWatchlist":false,"showWatched":false,"showFollowers":false,"showFollowing":false}'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'privacy_test_public', 'Public fixture',
   '1990-01-01', 'otro', '[{"tmdbId":2,"mediaType":"tv"}]',
   '{"showWatchlist":true,"showWatched":true,"showFollowers":true,"showFollowing":true}'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'privacy_test_viewer', 'Viewer fixture',
   null, null, '[]',
   '{"showWatchlist":false,"showWatched":false,"showFollowers":false,"showFollowing":false}'),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'privacy_test_missing', 'Missing preferences fixture',
   null, null, '[]', '{}'),
  ('ffffffff-ffff-4fff-8fff-ffffffffffff', 'privacy_test_admin', 'Admin fixture',
   null, null, '[]', '{}'),
  ('88888888-8888-4888-8888-888888888888', 'privacy_test_operator', 'Operator fixture',
   null, null, '[]', '{}');

insert into public.admin_access (user_id, role) values
  ('ffffffff-ffff-4fff-8fff-ffffffffffff', 'admin'),
  ('88888888-8888-4888-8888-888888888888', 'operator');

insert into public.media_reactions (user_id, tmdb_id, media_type, reaction) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 900001, 'movie', 'watchlist'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 900002, 'movie', 'liked'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 900003, 'movie', 'ignored'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 900004, 'movie', 'watchlist'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 900005, 'movie', 'liked'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 900006, 'movie', 'ignored');

insert into public.user_follows (follower_id, following_id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

insert into public.feed_posts (id, user_id, tmdb_id, media_type, body, post_type) values
  ('10000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 900001, 'movie', 'private watchlist fixture', 'watchlist'),
  ('10000000-0000-4000-8000-000000000002', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 900002, 'movie', 'private rating fixture', 'rating'),
  ('10000000-0000-4000-8000-000000000004', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 900004, 'movie', 'public watchlist fixture', 'watchlist'),
  ('10000000-0000-4000-8000-000000000005', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 900005, 'movie', 'public rating fixture', 'rating');
insert into public.feed_post_comments (id, post_id, user_id, body) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'comment fixture'),
  ('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000004',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'comment fixture');
insert into public.recommendation_messages
  (id, sender_id, recipient_id, tmdb_id, media_type, title, note)
values ('30000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 900001, 'movie', 'Synthetic fixture', 'Synthetic note');
insert into public.recommendation_message_replies
  (id, message_id, sender_id, recipient_id, body)
values ('40000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-000000000001', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Synthetic reply');

do $$ declare relation record; procedure_row record; begin
  for relation in select oid, relname, relrowsecurity from pg_class
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') loop
    if not relation.relrowsecurity
      or has_table_privilege('anon', relation.oid, 'insert')
      or has_table_privilege('anon', relation.oid, 'update')
      or has_table_privilege('anon', relation.oid, 'delete')
      or has_table_privilege('anon', relation.oid, 'truncate')
      or has_table_privilege('authenticated', relation.oid, 'truncate')
      or has_table_privilege('authenticated', relation.oid, 'trigger')
      or has_table_privilege('authenticated', relation.oid, 'references')
      or has_table_privilege('authenticated', relation.oid, 'maintain') then
      raise exception 'unsafe public table privilege or RLS: %', relation.relname;
    end if;
  end loop;
  for procedure_row in select oid, proname, proconfig, proacl, proowner
    from pg_proc where pronamespace = 'public'::regnamespace and prosecdef loop
    if exists (select 1 from aclexplode(coalesce(procedure_row.proacl,
        acldefault('f', procedure_row.proowner))) acl
        where acl.grantee = 0 and acl.privilege_type = 'EXECUTE')
      or not coalesce('search_path=""' = any(procedure_row.proconfig), false) then
      raise exception 'unsafe SECURITY DEFINER function: %', procedure_row.proname;
    end if;
  end loop;
  if not exists (select 1 from pg_class
    where oid = 'public.top_cinerian_ranking'::regclass
      and 'security_invoker=true' = any(reloptions)) then
    raise exception 'ranking does not invoke under caller permissions';
  end if;
  if has_table_privilege('anon', 'public.profiles', 'select') then
    raise exception 'anon can select private profiles';
  end if;
  if not has_table_privilege('anon', 'public.public_profiles', 'select') then
    raise exception 'anon cannot select public projection';
  end if;
  if has_table_privilege('anon', 'public.feed_posts', 'truncate')
    or has_table_privilege('authenticated', 'public.media_reactions', 'truncate')
    or has_table_privilege('authenticated', 'public.recommendation_messages', 'trigger')
    or has_table_privilege('anon', 'public.admin_access', 'truncate')
    or has_table_privilege('authenticated', 'public.invites', 'maintain')
    or has_table_privilege('anon', 'public.feed_post_comment_notifications', 'references') then
    raise exception 'API roles retain RLS-bypassing table privileges';
  end if;
  if has_column_privilege('authenticated', 'public.recommendation_messages', 'sender_id', 'update')
    or has_column_privilege('authenticated', 'public.recommendation_message_replies', 'message_id', 'update') then
    raise exception 'conversation identity columns remain writable';
  end if;
  if has_table_privilege('authenticated', 'public.invites', 'select')
    or has_table_privilege('authenticated', 'public.invites', 'update')
    or has_table_privilege('anon', 'public.invites', 'select')
    or has_function_privilege('anon', 'public.redeem_invite(text)', 'execute') then
    raise exception 'invite rows or redemption are publicly accessible';
  end if;
  if has_column_privilege('authenticated', 'public.feed_post_comment_notifications', 'recipient_user_id', 'update') then
    raise exception 'notification destination remains writable';
  end if;
end $$;

set local role anon;
do $$ begin
  if (select count(*) from public.public_profiles where username like 'privacy_test_%') <> 6 then
    raise exception 'anon cannot read public identity';
  end if;
  if (select count(*) from public.media_reactions where tmdb_id between 900001 and 900006) <> 2 then
    raise exception 'anon reaction visibility mismatch';
  end if;
  if (select count(*) from public.user_follows where follower_id in
      ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')) <> 0 then
    raise exception 'anon can read private follow relationship';
  end if;
  if (select count(*) from public.feed_posts where tmdb_id between 900001 and 900005) <> 2
    or (select count(*) from public.feed_post_comments where body = 'comment fixture') <> 1 then
    raise exception 'anon can infer private feed activity';
  end if;
  if (select count(*) from public.top_cinerian_ranking where tmdb_id = 900002) <> 0
    or (select count(*) from public.top_cinerian_ranking where tmdb_id = 900005) <> 1 then
    raise exception 'ranking exposes private ratings or omits public ratings';
  end if;
  if public.can_share_profile_section('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'watchlist')
    or public.can_share_profile_section('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'watched') then
    raise exception 'missing preferences were treated as public';
  end if;
  if has_table_privilege('anon', 'public.recommendation_messages', 'select')
    or has_table_privilege('anon', 'public.recommendation_message_replies', 'select') then
    raise exception 'anonymous user has conversation privileges';
  end if;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
do $$ begin
  if (select count(*) from public.profiles where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') <> 1
    or (select count(*) from public.profiles where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') <> 0 then
    raise exception 'profile owner RLS mismatch';
  end if;
  if (select count(*) from public.media_reactions where tmdb_id between 900001 and 900006) <> 5 then
    raise exception 'owner reaction access mismatch';
  end if;
  if (select count(*) from public.recommendation_messages where tmdb_id = 900001) <> 1
    or (select count(*) from public.recommendation_message_replies where body = 'Synthetic reply') <> 1 then
    raise exception 'participant cannot read conversation';
  end if;
end $$;

select set_config('request.jwt.claim.sub', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', true);
do $$ begin
  if (select count(*) from public.profiles where id in
      ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')) <> 0 then
    raise exception 'third party can read private profile rows';
  end if;
  if (select count(*) from public.media_reactions where tmdb_id between 900001 and 900006) <> 2 then
    raise exception 'third party reaction visibility mismatch';
  end if;
  if (select count(*) from public.recommendation_messages where tmdb_id = 900001) <> 0
    or (select count(*) from public.recommendation_message_replies where body = 'Synthetic reply') <> 0 then
    raise exception 'third party can read conversation';
  end if;
end $$;

select set_config('request.jwt.claim.sub', 'ffffffff-ffff-4fff-8fff-ffffffffffff', true);
do $$ begin
  if not public.is_admin_user()
    or not public.can_manage_admin_access()
    or (select count(*) from public.admin_access where user_id =
      'ffffffff-ffff-4fff-8fff-ffffffffffff') <> 1 then
    raise exception 'admin cannot access administrative authorization';
  end if;
  if (select count(*) from public.profiles where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') <> 0
    or (select count(*) from public.recommendation_messages where tmdb_id = 900001) <> 0 then
    raise exception 'admin role bypassed private user data';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '88888888-8888-4888-8888-888888888888', true);
do $$ declare updated_rows integer; begin
  if not public.is_admin_user() or public.can_manage_admin_access()
    or public.is_admin_user('ffffffff-ffff-4fff-8fff-ffffffffffff') then
    raise exception 'operator admin permissions or membership disclosure mismatch';
  end if;
  update public.admin_access set role = 'admin'
    where user_id = '88888888-8888-4888-8888-888888888888';
  get diagnostics updated_rows = row_count;
  if updated_rows <> 0 then raise exception 'operator upgraded own role'; end if;
  begin
    insert into public.admin_access (user_id, role) values
      ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'admin');
    raise exception 'operator granted admin access';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.admin_logs (source, level, title, detail, created_by)
    values ('test', 'info', 'Forged', 'Synthetic fixture', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    raise exception 'operator forged admin log';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub', 'ffffffff-ffff-4fff-8fff-ffffffffffff', true);
do $$ begin
  update public.admin_access set role = 'admin'
    where user_id = '88888888-8888-4888-8888-888888888888';
  if not exists (select 1 from public.admin_access where user_id =
    '88888888-8888-4888-8888-888888888888' and role = 'admin') then
    raise exception 'admin cannot manage access';
  end if;
  insert into public.admin_logs (source, level, title, detail, created_by)
  values ('test', 'info', 'Authorized', 'Synthetic fixture', 'ffffffff-ffff-4fff-8fff-ffffffffffff');
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', true);
do $$ begin
  begin
    insert into public.feed_post_comments (post_id, user_id, body) values
      ('10000000-0000-4000-8000-000000000001', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'hidden comment');
    raise exception 'third party commented on a private post';
  exception when insufficient_privilege then null; end;

  insert into public.feed_post_comments (id, post_id, user_id, body) values
    ('20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000004',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'legitimate comment');
  insert into public.feed_post_comment_notifications
    (comment_id, post_id, actor_user_id, recipient_user_id) values
    ('20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000004',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

  begin
    insert into public.feed_post_comment_notifications
      (comment_id, post_id, actor_user_id, recipient_user_id) values
      ('20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000004',
        'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    raise exception 'notification sent to an unrelated user';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.feed_post_comment_notifications
      (comment_id, post_id, actor_user_id, recipient_user_id) values
      ('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000004',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
    raise exception 'comment actor was spoofed';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true);
do $$ begin
  update public.feed_post_comment_notifications set read_at = now()
    where comment_id = '20000000-0000-4000-8000-000000000005';
  if not exists (select 1 from public.feed_post_comment_notifications
    where comment_id = '20000000-0000-4000-8000-000000000005' and read_at is not null) then
    raise exception 'legitimate recipient cannot mark comment notice read';
  end if;
  begin
    update public.feed_post_comment_notifications
      set recipient_user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      where comment_id = '20000000-0000-4000-8000-000000000005';
    raise exception 'notification recipient was rewritten';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
do $$ begin
  update public.recommendation_messages set note = 'Edited by sender'
    where id = '30000000-0000-4000-8000-000000000001';
  update public.recommendation_message_replies set read_at = now()
    where id = '40000000-0000-4000-8000-000000000001';
  if not exists (select 1 from public.recommendation_messages
    where id = '30000000-0000-4000-8000-000000000001' and note = 'Edited by sender')
    or not exists (select 1 from public.recommendation_message_replies
      where id = '40000000-0000-4000-8000-000000000001' and read_at is not null) then
    raise exception 'sender edit or recipient read state failed';
  end if;
  begin
    update public.recommendation_messages set read_at = now()
      where id = '30000000-0000-4000-8000-000000000001';
    raise exception 'sender forged message read state';
  exception when insufficient_privilege then null; end;
  begin
    update public.recommendation_message_replies set body = 'Forged reply'
      where id = '40000000-0000-4000-8000-000000000001';
    raise exception 'recipient edited sender reply';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true);
do $$ begin
  update public.recommendation_messages set read_at = now()
    where id = '30000000-0000-4000-8000-000000000001';
  update public.recommendation_message_replies set body = 'Edited by sender'
    where id = '40000000-0000-4000-8000-000000000001';
  if not exists (select 1 from public.recommendation_messages
    where id = '30000000-0000-4000-8000-000000000001' and read_at is not null)
    or not exists (select 1 from public.recommendation_message_replies
      where id = '40000000-0000-4000-8000-000000000001' and body = 'Edited by sender') then
    raise exception 'recipient read state or sender reply edit failed';
  end if;
  begin
    update public.recommendation_messages set note = 'Forged note'
      where id = '30000000-0000-4000-8000-000000000001';
    raise exception 'recipient edited sender note';
  exception when insufficient_privilege then null; end;
  begin
    update public.recommendation_message_replies set read_at = null
      where id = '40000000-0000-4000-8000-000000000001';
    raise exception 'sender forged reply read state';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.recommendation_message_replies
      (message_id, sender_id, recipient_id, body) values
      ('30000000-0000-4000-8000-000000000001',
       'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
       'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'Wrong recipient');
    raise exception 'reply directed outside the conversation';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
select set_config('privacy.test_invite_code', public.create_invite(), true);
reset role;
insert into auth.users (id) values ('77777777-7777-4777-8777-777777777777');
insert into public.profiles (id, username, display_name)
values ('77777777-7777-4777-8777-777777777777', 'privacy_test_invitee', 'Invitee fixture');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', true);
do $$ begin
  if public.redeem_invite(current_setting('privacy.test_invite_code')) is not null then
    raise exception 'existing account redeemed a new invitation';
  end if;
end $$;
select set_config('request.jwt.claim.sub', '77777777-7777-4777-8777-777777777777', true);
do $$ begin
  if public.redeem_invite(current_setting('privacy.test_invite_code')) <>
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid then
    raise exception 'new account could not redeem its invitation';
  end if;
  if public.redeem_invite(current_setting('privacy.test_invite_code')) is not null
    or public.redeem_invite('not-a-code') is not null then
    raise exception 'invitation was redeemed twice or invalid code accepted';
  end if;
end $$;
reset role;

rollback;
