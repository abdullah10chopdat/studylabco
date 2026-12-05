-- G1 follow-up: group sessions never overlap a 1-to-1 or assessment booking.
-- While group sessions are off, a 1-to-1 can be booked over an empty scheduled group session; when they are
-- switched back on, that session must not be bookable (reserve_group_seat) or newly created (ensure_group_sessions).

create or replace function public.reserve_group_seat(
  p_session uuid,
  p_parent uuid,
  p_child uuid,
  p_price int,
  p_bundle uuid default null,
  p_block uuid default null,
  p_pass uuid default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_session public.group_sessions%rowtype;
  v_pass public.passes%rowtype;
  v_taken int;
  v_used int;
  v_id uuid;
begin
  select * into v_session
    from public.group_sessions
   where id = p_session
     for update;

  if not found then
    raise exception 'session_not_found' using errcode = 'P0001';
  end if;
  if v_session.status = 'cancelled' then
    raise exception 'session_cancelled' using errcode = 'P0001';
  end if;
  -- A 1-to-1 or assessment booked while group sessions were switched off may sit on this session's time.
  if exists (
    select 1 from public.bookings b
     where b.kind <> 'group'
       and b.status in ('pending', 'confirmed', 'attended')
       and tstzrange(b.starts_at, b.busy_until) && tstzrange(v_session.starts_at, v_session.ends_at)
  ) then
    raise exception 'session_clash' using errcode = 'P0001';
  end if;

  if p_pass is not null then
    select * into v_pass
      from public.passes
     where id = p_pass
       for update;
    if not found or v_pass.parent_id is distinct from p_parent or v_pass.child_id is distinct from p_child then
      raise exception 'pass_not_found' using errcode = 'P0001';
    end if;
    if v_pass.status <> 'active' then
      raise exception 'pass_not_usable' using errcode = 'P0001';
    end if;
    if v_pass.level <> v_session.level then
      raise exception 'level_mismatch' using errcode = 'P0001';
    end if;
    select count(*) into v_used
      from public.bookings
     where pass_id = p_pass
       and status in ('pending', 'confirmed', 'attended');
    if v_used >= v_pass.sessions_total then
      raise exception 'pass_used_up' using errcode = 'P0001';
    end if;
  end if;

  select count(*) into v_taken
    from public.bookings
   where group_session_id = p_session
     and status in ('pending', 'confirmed', 'attended');

  if v_taken >= v_session.capacity then
    raise exception 'session_full' using errcode = 'P0001';
  end if;

  insert into public.bookings (
    parent_id, child_id, kind, location, starts_at, ends_at, busy_until,
    group_session_id, block_booking_id, bundle_id, pass_id, status, price_pence, payment_status
  ) values (
    p_parent, p_child, 'group',
    case when v_session.is_online then 'online' else 'group_venue' end::public.location_kind,
    v_session.starts_at, v_session.ends_at, v_session.ends_at,
    p_session, p_block, p_bundle, p_pass, 'confirmed', p_price,
    case when p_pass is null then 'unpaid' else 'paid' end::public.payment_status
  )
  returning id into v_id;

  return v_id;
end;
$$;
revoke execute on function public.reserve_group_seat(uuid, uuid, uuid, int, uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.reserve_group_seat(uuid, uuid, uuid, int, uuid, uuid, uuid)
  to service_role;

create or replace function public.ensure_group_sessions(p_until date)
returns int
language plpgsql
set search_path = ''
as $$
declare
  v_created int;
begin
  with candidates as (
    select s.id as series_id, s.title, s.capacity, s.price_pence, s.venue, s.is_online, s.level,
           d.day,
           ((d.day + s.start_time)::timestamp at time zone 'Europe/London') as starts_at
      from public.group_series s
     cross join lateral (
       select s.starts_on + i as day
         from generate_series(0, p_until - s.starts_on) as i
     ) d
     where s.active
       and extract(dow from d.day) = s.weekday
  ),
  inserted as (
    insert into public.group_sessions
      (series_id, title, starts_at, ends_at, capacity, price_pence, venue, is_online, level, status)
    select c.series_id, c.title, c.starts_at, c.starts_at + interval '60 minutes',
           c.capacity, c.price_pence, c.venue, c.is_online, c.level, 'scheduled'
      from candidates c
     where not exists (
       select 1 from public.blocked_times b
        where b.starts_at <= (c.day::timestamp at time zone 'Europe/London')
          and b.ends_at >= ((c.day + 1)::timestamp at time zone 'Europe/London'))
       and not exists (
       -- Never create a session on top of a 1-to-1 or assessment (possible after groups were switched off).
       select 1 from public.bookings k
        where k.kind <> 'group'
          and k.status in ('pending', 'confirmed', 'attended')
          and tstzrange(k.starts_at, k.busy_until) && tstzrange(c.starts_at, c.starts_at + interval '60 minutes'))
    on conflict (series_id, starts_at) do nothing
    returning 1
  )
  select count(*)::int into v_created from inserted;

  return v_created;
end;
$$;
revoke execute on function public.ensure_group_sessions(date) from public, anon, authenticated;
grant execute on function public.ensure_group_sessions(date) to service_role;
