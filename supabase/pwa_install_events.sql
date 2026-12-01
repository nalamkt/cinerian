-- Pendiente de autorizacion. No ejecutar junto con privacy_lockdown.sql.
-- Solo amplía los nombres admitidos; no altera ni elimina eventos existentes.
begin;

alter table public.product_events
  drop constraint if exists product_events_event_name_check;
alter table public.product_events
  add constraint product_events_event_name_check check (event_name in (
    'app_opened', 'discovery_opened', 'title_saved', 'watching_title_added',
    'mutual_discovery_opened', 'discover_filters_applied', 'push_opened',
    'profile_created', 'auth_magic_link_requested', 'auth_google_started',
    'auth_apple_started', 'reaction_saved', 'feed_post_created',
    'feed_comment_created', 'recommendation_sent', 'profile_opened',
    'view_session_recorded', 'install_prompt_shown', 'install_started',
    'install_dismissed', 'install_confirmed', 'installed_app_opened'
  ));

commit;
