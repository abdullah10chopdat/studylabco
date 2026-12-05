-- G3: opening offer banner and family price lock.
-- 1) The banner: text plus the last day it shows (London date). The site checks the date when it renders, so it
--    disappears by itself after offer_ends_on. 2) price_lock_until is the last lesson date the family lock covers.
alter table public.settings
  add column offer_banner_text text null,
  add column offer_ends_on date null,
  add column price_lock_until date null,
  add constraint settings_offer_banner_text_len check (offer_banner_text is null or char_length(offer_banner_text) <= 160);

-- The family lock. Written only by the service role or the admin (parents are stopped by protect_profile_fields).
-- locked_*_pence null = no lock on that level (the current price applies).
alter table public.profiles
  add column price_lock_until date null,
  add column locked_one_to_one_pence int null check (locked_one_to_one_pence is null or locked_one_to_one_pence >= 0),
  add column locked_ks3_one_to_one_pence int null check (locked_ks3_one_to_one_pence is null or locked_ks3_one_to_one_pence >= 0);

create or replace function public.protect_profile_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated')
     and not public.is_admin()
     and (new.id, new.role, new.is_blocked, new.blocked_reason, new.email,
          new.price_lock_until, new.locked_one_to_one_pence, new.locked_ks3_one_to_one_pence)
         is distinct from
         (old.id, old.role, old.is_blocked, old.blocked_reason, old.email,
          old.price_lock_until, old.locked_one_to_one_pence, old.locked_ks3_one_to_one_pence)
  then
    raise exception 'protected_profile_field' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.protect_profile_fields() from public, anon, authenticated;
