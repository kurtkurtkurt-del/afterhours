-- afterhours — the cities the service offers (118)
--
-- Until now every city of the coverage (16_coverage.sql) was live: the morning sync asked
-- Ticketmaster about each of them and every night it found was on the deck, the map and
-- the wall. The first release (owner, 02.12.2026) offers three cities. The new app and
-- site builds show only those (app/src/content/flags.ts MVP_CITIES, i18n.js AH.cities),
-- but the database still held and published the rest: the map, panned far enough, showed
-- them, and the sync spent its calls on cities nobody is offered.
--
-- This file changes no row by itself, so the tests and a fresh setup keep every city they
-- seed. It adds three things:
--
--   cities_offered        the list of slugs the service offers. Empty means no narrowing
--                         at all: everything behaves as it did before this file.
--   cities_hold_waiting   a trigger on cities. While the list is not empty, a city that
--                         is not on it cannot be live: whatever writes live (16_coverage
--                         pasted again, update-world, a hand in the editor) lands as soon.
--                         Without it, running the setup again would quietly reopen every
--                         city and the next sync would publish all their nights.
--   cities_offer(slugs)   the call, made once on the live database by whoever holds the
--                         database address (the exact line is in README section 0; a
--                         quote mark in a comment here trips the editors).
--
-- What the call does, in one transaction:
--   · the list becomes exactly the named cities;
--   · the named cities are live; every other live city waits as soon (the status the
--     schema has had since 01 for a city that is coming); planned stays planned;
--   · every published night in a city that is not live is retired (is_published =
--     false) and the call says how many.
--
-- Retired is not deleted. The swipe, the answer, the ticket mark, a check-in card, a
-- room and the export all stay. But a night that was still AHEAD when its city closed is
-- not the same as a night that has passed: it leaves kept lists, a group that planned it
-- has no plan, its page opens on nothing (95 answers for past and cancelled nights only)
-- and nobody can check in to it. So before the call, count what members hold on future
-- nights outside the named cities; the call is the wrong tool while that number is not
-- one the owner has seen.
--
-- The sync (backend/tools/sync-ticketmaster.mjs) reads only live cities, so a waiting
-- city costs no call and nothing republishes its nights. THAT LINE MUST BE ON main BEFORE
-- THE CALL: the morning run uses main, and the older script reads every city and writes
-- every night it finds back as published. Do not call while a sync is running either
-- (it read its city list when it started).
--
-- Opening a city again is the same call with the longer list: its status turns live and
-- the next morning sync finds its nights and publishes them (the soonest ones first; the
-- rest as the window moves). Nights the staff or a member entered by hand in a city that
-- waited stay retired until someone publishes them again. To lift the narrowing
-- altogether, name every city.
--
-- Only the database owner and the service role may call it: it is not a button.

create table if not exists public.cities_offered (
  slug   text primary key references public.cities (slug) on delete cascade,
  since  timestamptz not null default now()
);
alter table public.cities_offered enable row level security;
revoke all on table public.cities_offered from public, anon, authenticated;

create or replace function public.cities_hold_waiting()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'live'
     and exists (select 1 from public.cities_offered)
     and not exists (select 1 from public.cities_offered o where o.slug = new.slug) then
    new.status := 'soon';
  end if;
  return new;
end;
$$;
revoke execute on function public.cities_hold_waiting() from public, anon, authenticated;

drop trigger if exists cities_hold_waiting on public.cities;
create trigger cities_hold_waiting
  before insert or update on public.cities
  for each row execute function public.cities_hold_waiting();

create or replace function public.cities_offer(p_slugs text[])
returns table (live integer, waiting integer, retired integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  n_live integer;
  n_waiting integer;
  n_retired integer;
  unknown text;
begin
  if p_slugs is null or cardinality(p_slugs) = 0 then
    raise exception 'cities_offer: name at least one city';
  end if;
  if array_position(p_slugs, null) is not null then
    raise exception 'cities_offer: the list holds an empty name';
  end if;
  select string_agg(s, ', ' order by s) into unknown
    from unnest(p_slugs) s
   where not exists (select 1 from public.cities c where c.slug = s);
  if unknown is not null then
    raise exception 'cities_offer: no such city: %', unknown;
  end if;

  -- the list first: the trigger above reads it while the statuses move
  delete from public.cities_offered where slug <> all(p_slugs);
  insert into public.cities_offered (slug)
    select distinct s from unnest(p_slugs) s
    on conflict (slug) do nothing;

  update public.cities set status = 'live' where slug = any(p_slugs) and status <> 'live';
  update public.cities set status = 'soon' where slug <> all(p_slugs) and status = 'live';

  with gone as (
    update public.events e
       set is_published = false
     where e.is_published
       and e.city_id in (select c.id from public.cities c where c.status <> 'live')
    returning 1
  )
  select count(*)::integer into n_retired from gone;

  select count(*) filter (where c.status = 'live')::integer,
         count(*) filter (where c.status <> 'live')::integer
    into n_live, n_waiting
    from public.cities c;

  return query select n_live, n_waiting, n_retired;
end;
$$;

revoke execute on function public.cities_offer(text[]) from public, anon, authenticated;

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('118_cities_offered.sql', 'e78b96ba2f46fed7c3e43847b719ae887a5b1e02f64e758b57bf5ec518f46a98');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('118_cities_offered.sql');
  end if;
end $$;
