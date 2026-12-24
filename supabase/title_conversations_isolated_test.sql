-- Run only in an isolated database after applying title_conversations.sql.
begin;

insert into auth.users (id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
insert into public.profiles (id, username, display_name, visibility_settings) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'qa_conversation_owner', 'Fixture owner', '{"showWatched":false}'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'qa_conversation_viewer', 'Fixture viewer', '{"showWatched":true}');

insert into public.feed_posts (id, user_id, tmdb_id, media_type, post_type, body) values
  ('10000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 900010, 'movie', 'rating', 'Private review'),
  ('10000000-0000-4000-8000-000000000002', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 900010, 'movie', 'rating', 'Public review');
insert into public.feed_post_comments (post_id, user_id, body) values
  ('10000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Private reply');

select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
set local role authenticated;
insert into public.feed_posts (id, user_id, discussion_tmdb_id, media_type, post_type, body, contains_spoilers) values
  ('10000000-0000-4000-8000-000000000003', auth.uid(), 900010, 'movie', 'discussion', 'First discussion', true),
  ('10000000-0000-4000-8000-000000000004', auth.uid(), 900010, 'movie', 'discussion', 'Second discussion', false);
insert into public.feed_post_comments (post_id, user_id, body, contains_spoilers) values
  ('10000000-0000-4000-8000-000000000001', auth.uid(), 'Owner can reply to own private review', true);

do $$ begin
  begin
    update public.feed_posts set post_type = 'discussion', tmdb_id = null, discussion_tmdb_id = 900010
      where id = '10000000-0000-4000-8000-000000000001';
    raise exception 'Owner can expose existing private replies by changing the type';
  exception when check_violation then null; end;
  begin
    update public.feed_posts set discussion_tmdb_id = 900011 where id = '10000000-0000-4000-8000-000000000003';
    raise exception 'Owner can move a discussion to a different title';
  exception when check_violation then null; end;
  begin
    insert into public.feed_posts (user_id, discussion_tmdb_id, post_type, body)
      values (auth.uid(), 900010, 'discussion', 'Missing media type');
    raise exception 'A discussion without a valid title context was accepted';
  exception when check_violation then null; end;
end $$;

reset role;
select set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true);
set local role authenticated;
insert into public.feed_post_comments (post_id, user_id, body, contains_spoilers) values
  ('10000000-0000-4000-8000-000000000003', auth.uid(), 'Spoiler reply', true);
do $$ begin
  if (select count(*) from public.feed_posts where discussion_tmdb_id = 900010 and post_type = 'discussion') <> 2
    or not exists (select 1 from public.feed_post_comments where body = 'Spoiler reply' and contains_spoilers)
    or not exists (select 1 from public.feed_posts where body = 'First discussion' and contains_spoilers) then
    raise exception 'Signed-in viewer cannot see discussions and spoiler metadata';
  end if;
  if exists (select 1 from public.feed_posts where body = 'Private review')
    or exists (select 1 from public.feed_post_comments where post_id = '10000000-0000-4000-8000-000000000001') then
    raise exception 'A private review or its replies leaked';
  end if;
  begin
    insert into public.feed_post_comments (post_id, user_id, body)
      values ('10000000-0000-4000-8000-000000000001', auth.uid(), 'Unauthorized reply');
    raise exception 'Accepted a reply to an invisible parent';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.feed_post_comments (post_id, user_id, body)
      values ('10000000-0000-4000-8000-000000000003', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Spoofed reply');
    raise exception 'Accepted an impersonated reply';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.feed_posts (user_id, discussion_tmdb_id, media_type, post_type, body)
      values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 900010, 'movie', 'discussion', 'Spoofed discussion');
    raise exception 'Accepted an impersonated discussion';
  exception when insufficient_privilege then null; end;
end $$;

reset role;
select set_config('request.jwt.claim.sub', '', true);
set local role anon;
do $$ begin
  if exists (select 1 from public.feed_posts where post_type = 'discussion')
    or exists (select 1 from public.feed_post_comments where body = 'Spoiler reply')
    or not exists (select 1 from public.feed_posts where body = 'Public review') then
    raise exception 'Anonymous visibility is incorrect';
  end if;
end $$;
reset role;

rollback;
