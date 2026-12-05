-- G1: group sessions on/off switch. Launch is 1-to-1 only; the owner switches groups on in admin Settings.
alter table public.settings
  add column groups_enabled boolean not null default false;

-- Sunday 08:30-10:30 1-to-1 window (term and holiday). With the existing 10:30-17:30 window, Sunday is
-- bookable 08:30-17:30 continuously (half-open windows: 10:30 touches, never overlaps).
insert into public.availability_rules (period, weekday, start_time, end_time, kinds, locations)
select p::public.period_kind, 0, '08:30'::time, '10:30'::time,
       '{assessment,one_to_one}'::public.booking_kind[],
       '{tutor_place,home_visit,online}'::public.location_kind[]
  from unnest(array['term','holiday']) as p;
