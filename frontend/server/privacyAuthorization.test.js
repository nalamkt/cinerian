import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const transition = source("../../supabase/privacy_transition.sql");
const lockdown = source("../../supabase/privacy_lockdown.sql");
const auth = source("../src/lib/auth.ts");
const feed = source("../src/lib/feed.ts");
const schema = source("../../supabase/schema.sql");
const invites = source("../src/lib/invites.ts");

test("public profile projection excludes private identity and viewing fields", () => {
  const projection = transition.split("create or replace view public.public_profiles")[1].split("from public.profiles p;")[0];
  for (const field of ["birth_date", "gender", "current_watching", "watch_providers", "content_filter", "favorite_titles"]) {
    assert.doesNotMatch(projection, new RegExp(`\\bp\\.${field}\\b`));
  }
  assert.match(projection, /p\.id, p\.username, p\.display_name, p\.avatar_url/);
  assert.match(lockdown, /profiles read own[\s\S]+id = \(select auth\.uid\(\)\)/);
  assert.match(lockdown, /revoke all on public\.profiles,[\s\S]+from public, anon, authenticated/);
});

test("owner reads private profile; public routes use only safe projection", () => {
  assert.match(auth, /selectProfileById\(user\.id\)/);
  assert.match(auth, /currentUserId === userId \? selectProfileById\(userId\)/);
  assert.match(auth, /\.from\("public_profiles"\)/);
  assert.doesNotMatch(feed, /profiles\(display_name/);
  assert.match(feed, /attachPublicProfiles/);
});

test("negative authorization: ignored actions stay private and other reactions require consent", () => {
  assert.match(lockdown, /user_id = \(select auth\.uid\(\)\)/);
  assert.match(lockdown, /reaction = 'watchlist' and public\.can_share_profile_section\(user_id, 'watchlist'\)/);
  assert.match(lockdown, /reaction in \('liked', 'superliked', 'disliked'\)[\s\S]+can_share_profile_section\(user_id, 'watched'\)/);
  assert.doesNotMatch(lockdown.split('create policy "reactions read authorized"')[1].split('drop policy if exists "users read follows"')[0], /reaction = 'ignored'/);
});

test("public ranking and feed cannot use private reactions or posts", () => {
  assert.match(lockdown, /security_invoker = true/);
  assert.match(lockdown, /public\.can_share_profile_section\(r\.user_id, 'watched'\)/);
  assert.match(lockdown, /post_type = 'watchlist' and public\.can_share_profile_section\(user_id, 'watchlist'\)/);
  assert.match(lockdown, /post_type = 'rating' and public\.can_share_profile_section\(user_id, 'watched'\)/);
  assert.match(lockdown, /follower_id, 'following'\)[\s\S]+following_id, 'followers'/);
});

test("future installations and conversations do not reintroduce broad reads or identity updates", () => {
  for (const sql of [schema, lockdown]) {
    assert.doesNotMatch(sql, /create policy "(profiles are public read|users read reactions|users read follows|feed is public read)"/);
    assert.match(sql, /grant update \(note, read_at\) on public\.recommendation_messages/);
    assert.match(sql, /grant update \(body, read_at\) on public\.recommendation_message_replies/);
    assert.match(sql, /revoke all on public\.profiles,[\s\S]+from public, anon, authenticated/);
    assert.match(sql, /revoke truncate, references, trigger, maintain on all tables in schema public/);
  }
});

test("invitation flow uses authenticated RPCs, never direct table access", () => {
  assert.match(invites, /\.rpc\("create_invite"\)/);
  assert.match(invites, /\.rpc\("redeem_invite", \{ p_code: code \}\)/);
  assert.doesNotMatch(invites, /\.from\("invites"\)/);
  assert.match(transition, /create or replace function public\.redeem_invite\(p_code text\)/);
  assert.match(lockdown, /revoke all on public\.profiles,[\s\S]+public\.invites from public, anon, authenticated/);
  assert.doesNotMatch(schema, /create policy "invites are publicly readable by code"/);
});

test("comment notices and conversations enforce participant and content integrity", () => {
  for (const sql of [schema, lockdown]) {
    assert.match(sql, /comment\.id = feed_post_comment_notifications\.comment_id/);
    assert.match(sql, /post\.user_id = feed_post_comment_notifications\.recipient_user_id/);
    assert.match(sql, /recommendation_message_replies\.recipient_id = case/);
    assert.match(sql, /create trigger enforce_recommendation_message_update/);
    assert.match(sql, /create trigger enforce_recommendation_reply_update/);
  }
  assert.match(lockdown, /grant update \(read_at, deleted_at\) on public\.feed_post_comment_notifications/);
});

test("operators cannot grant access or forge administrative logs", () => {
  for (const sql of [schema, lockdown]) {
    assert.match(sql, /create or replace function public\.can_manage_admin_access\(\)/);
    assert.match(sql, /role = 'admin'/);
    assert.match(sql, /created_by is null or created_by = \(select auth\.uid\(\)\)/);
    assert.match(sql, /revoke insert, update, delete on all tables in schema public from public, anon/);
  }
  assert.match(lockdown, /target_user_id = auth\.uid\(\)/);
});
