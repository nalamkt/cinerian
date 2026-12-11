-- Deploy before the frontend that calls send_recommendation_reply_once.
-- Existing clients still insert replies without specifying the primary key.
begin;

create schema if not exists cinerian_inbox_private;
revoke all on schema cinerian_inbox_private from public, anon, authenticated, service_role;

create table if not exists cinerian_inbox_private.reply_requests (
  message_id uuid not null references public.recommendation_messages(id) on delete cascade,
  sender_id uuid not null,
  request_key uuid not null,
  body_hash bytea not null,
  reply_id uuid,
  primary key (message_id, sender_id, request_key)
);
alter table cinerian_inbox_private.reply_requests enable row level security;
revoke all on cinerian_inbox_private.reply_requests from public, anon, authenticated, service_role;

create or replace function public.send_recommendation_reply_once(
  p_message_id uuid, p_expected_sender uuid, p_request_key uuid, p_body text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sender uuid := auth.uid();
  v_recipient uuid;
  v_body text := pg_catalog.btrim(p_body);
  v_hash bytea;
  v_request cinerian_inbox_private.reply_requests%rowtype;
  v_reply public.recommendation_message_replies%rowtype;
  v_inserted boolean;
begin
  if v_sender is null or p_expected_sender is distinct from v_sender then
    raise exception 'Conversation not available' using errcode = '42501';
  end if;

  -- This is a definer function: authorize before looking up any request key.
  select case when m.sender_id = v_sender then m.recipient_id else m.sender_id end
    into v_recipient
    from public.recommendation_messages m
    where m.id = p_message_id and v_sender in (m.sender_id, m.recipient_id)
    for key share;
  if not found then
    raise exception 'Conversation not available' using errcode = '42501';
  end if;
  if p_request_key is null or v_body is null or v_body = '' then
    raise exception 'Reply body and request key required' using errcode = '22023';
  end if;
  v_hash := pg_catalog.sha256(pg_catalog.convert_to(v_body, 'UTF8'));

  insert into cinerian_inbox_private.reply_requests (message_id, sender_id, request_key, body_hash)
  values (p_message_id, v_sender, p_request_key, v_hash)
  on conflict (message_id, sender_id, request_key) do nothing;
  v_inserted := found;

  if v_inserted then
    insert into public.recommendation_message_replies (message_id, sender_id, recipient_id, body)
    values (p_message_id, v_sender, v_recipient, v_body)
    returning * into v_reply;

    update cinerian_inbox_private.reply_requests
      set reply_id = v_reply.id
      where message_id = p_message_id and sender_id = v_sender and request_key = p_request_key;
  else
    select * into strict v_request from cinerian_inbox_private.reply_requests
      where message_id = p_message_id and sender_id = v_sender and request_key = p_request_key;
    if v_request.body_hash is distinct from v_hash then
      raise exception 'Reply request already used with different content' using errcode = '22023';
    end if;

    select * into v_reply from public.recommendation_message_replies
      where id = v_request.reply_id and message_id = p_message_id and sender_id = v_sender;
    if not found then
      -- Keep the receipt even if a participant deletes the original reply.
      return pg_catalog.jsonb_build_object('id', v_request.reply_id, 'removed', true, 'inserted', false);
    end if;
  end if;

  return pg_catalog.jsonb_build_object(
    'id', v_reply.id, 'created_at', v_reply.created_at, 'body', v_reply.body,
    'inserted', v_inserted, 'removed', false
  );
end;
$$;

revoke all on function public.send_recommendation_reply_once(uuid, uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.send_recommendation_reply_once(uuid, uuid, uuid, text)
  to authenticated;

notify pgrst, 'reload schema';
commit;
