-- G2: maintenance mode. While maintenance_mode is on, the public site and parent accounts show a maintenance
-- page (HTTP 503) and parent/public actions refuse; the signed-in admin (aal2) still uses everything.
alter table public.settings
  add column maintenance_mode boolean not null default false,
  add column maintenance_message text null,
  add constraint settings_maintenance_message_len check (maintenance_message is null or char_length(maintenance_message) <= 300);
