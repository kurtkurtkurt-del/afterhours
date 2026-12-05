-- afterhours — the alignment closed (134, after 120 to 133)
--
-- 132 (the person side) and 133 (the safety side) each left a few requests for the other
-- side and for whoever joined them. What was still open is closed here. Every object below
-- is redefined from its LAST definition (named in the line above it); nothing of 132 or 133
-- is redefined, so a later paste of either needs nothing from this file.
--
-- 1. A handle a ban keeps, asked salted everywhere (133’s requests 2 and 3, R1-07):
--      handle_new_user      that of 120; a wished handle in the marks is asked through
--                           banned_handle(text) (133), not by a plain look in banned_marks,
--                           which finds nothing since the marks are salted. 133’s
--                           banned_handle_guard did the same on the profile row already; the
--                           sign-up now drops such a wish itself, as before 133.
--      guard_handle         that of 107; the same question.
--
-- 2. The room counts only whom the room shows (132’s request 4, beside R1-01):
--      room_info(slug)      that of 107; who_count and the initials leave out a person across
--                           a block (either way) and a closed account, as room_list does.
--
-- 3. An old token of a deleted account (132’s request 5, beside R1-12):
--      read_rate            that of 107; a caller with no profile row hears "sign in first",
--                           not a raw foreign key error from read_counts. intro_hints and
--                           report ask assert_member first, which already says "sign in
--                           first" for an account in its deletion window; this covers the
--                           time after it, and every other door that counts reads.
--
-- 4. is_admin is no longer read through the table (122 left it open for the old menu):
--      profiles.is_admin    the browser roles lose select on this one column. The menu asks
--                           profile_me (definer) since 122; the admin panel asks my_role. A
--                           policy or a view that runs as the caller does not read the column
--                           (checked: no policy, no invoker view, no invoker function; the
--                           trigger guard_is_admin reads the row it is given, not the table).
--                           ORDER ON LIVE: the site of this release goes out before this file.
--                           The menu of the site before it reads is_admin through the table;
--                           with this file it would greet nobody by name, show no admin link
--                           and stamp no last-seen day until the new menu.js is served.
--
-- Not here, on purpose: a request sent to a hidden stranger stays in your outgoing list,
-- one sent across a block is not written (132). Writing it would let a blocked person queue
-- requests for the day the block is lifted. Left open, in promises.md.

-- ------------------------------------------------------------ 1. the handle a ban keeps

-- 120: the birth, with the marks asked salted
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  wanted text := lower(btrim(coalesce(new.raw_user_meta_data ->> 'handle', '')));
  city_slug_in   text := lower(btrim(coalesce(new.raw_user_meta_data ->> 'city', '')));
  -- the name the sign-in gave (Google, Apple), never the front of the email (K8)
  given     text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'name', '')), '');
  city_uuid uuid;
begin
  if wanted !~ '^[a-z0-9_]{3,20}$'
     or public.handle_reserved(wanted)
     or exists (select 1 from public.profiles where handle = wanted)
     or public.banned_handle(wanted) then
    wanted := null;
  end if;

  if city_slug_in <> '' then
    select id into city_uuid from public.cities where slug = city_slug_in;
  end if;

  begin
    insert into public.profiles (id, display_name, handle, city_id, onboarded_at)
    values (new.id, given, wanted, city_uuid, case when wanted is null then null else now() end)
    on conflict (id) do nothing;
  exception when check_violation or invalid_parameter_value or string_data_right_truncation or raise_exception then
    -- the name broke a profile rule (length, characters, a reserved first word): the
    -- account is born without it. A second failure is a real one and stops the sign-up.
    if given is null then raise; end if;
    insert into public.profiles (id, display_name, handle, city_id, onboarded_at)
    values (new.id, null, wanted, city_uuid, case when wanted is null then null else now() end)
    on conflict (id) do nothing;
  end;

  insert into public.profile_settings (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

-- 107: the handle guard, with the marks asked salted
create or replace function public.guard_handle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.handle is null then return new; end if;
  if tg_op = 'UPDATE' and new.handle is not distinct from old.handle then return new; end if;
  if new.handle !~ '^[a-z0-9_]{3,20}$' then
    raise exception 'handle: format' using errcode = '22023';
  end if;
  if auth.uid() is not null and public.handle_reserved(new.handle) then
    raise exception 'handle: taken' using errcode = '23505';
  end if;
  if public.banned_handle(new.handle) then
    raise exception 'handle: taken' using errcode = '23505';
  end if;
  if exists (select 1 from public.profiles where handle = new.handle and id <> new.id) then
    raise exception 'handle: taken' using errcode = '23505';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_handle() from public, anon, authenticated;

-- ------------------------------------------------------------ 2. the room counts whom it shows

-- 107: a night never public gives nothing, unless you were in it; the count and the initials
-- are those room_list (131) would show you
create or replace function public.room_info(p_slug text)
returns table (
  event_id    uuid,
  checked_in  boolean,
  freeze_at   timestamptz,
  frozen      boolean,
  who_count   int,
  initials    text[]
)
language sql
stable
security definer
set search_path = public
as $$
  select e.id, public.checked_in(e.id), public.room_freeze_at(e.id), now() >= public.room_freeze_at(e.id),
         (select count(*)::int from public.checkins c
           where c.event_id = e.id
             and not public.hidden_by_block(c.user_id)
             and not public.is_banned(c.user_id)),
         case when public.checked_in(e.id)
              then (select coalesce(array_agg(lower(left(coalesce(p.display_name, p.handle, 's'), 1)) order by c.checked_at), '{}')
                    from public.checkins c join public.profiles p on p.id = c.user_id
                    where c.event_id = e.id
                      and not public.hidden_by_block(c.user_id)
                      and not public.is_banned(c.user_id))
              else '{}' end
  from public.events e
  where e.slug = p_slug
    and (public.night_shown(e) or public.checked_in(e.id));
$$;
grant execute on function public.room_info(text) to anon, authenticated;

-- ------------------------------------------------------------ 3. an old token at the read ceiling

-- 107: the ceiling, and no row written for someone who is not there
create or replace function public.read_rate(p_kind text, p_most int)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me  uuid := auth.uid();
  now_hour timestamptz := date_trunc('hour', now());
  got int;
begin
  if me is null or coalesce(public.is_staff(), false) then return; end if;
  if not exists (select 1 from public.profiles p where p.id = me) then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  insert into public.read_counts (user_id, kind, hour, n) values (me, p_kind, now_hour, 1)
  on conflict (user_id, kind, hour) do update set n = public.read_counts.n + 1
  returning n into got;
  if got = 1 then
    delete from public.read_counts where user_id = me and hour < now_hour - interval '1 day';
  end if;
  if got > p_most then
    raise exception 'slow down: too many in a short time' using errcode = '54000';
  end if;
end;
$$;
revoke execute on function public.read_rate(text, int) from public, anon, authenticated;

-- ------------------------------------------------------------ 4. is_admin, not through the table

-- 122 granted select on nine columns, is_admin among them, for the menu of the old site;
-- the menu asks profile_me now. The other eight stay as 122 and 131 left them.
revoke select (is_admin) on public.profiles from anon, authenticated;

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('134_alignment_close.sql', '4f8b03f70c4920a54c532c9bb5fcecce23fb99d4510d0f31cb6d5aa1f4859c9a');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('134_alignment_close.sql');
  end if;
end $$;
