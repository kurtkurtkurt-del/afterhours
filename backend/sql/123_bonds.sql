-- afterhours — the bond between two people, as KULA keeps it (123, after 07, 17, 19, 33, 50, 57, 104)
--
-- A friendship row was a pair of ids and a status. It now carries what KULA's bond carries,
-- and it counts only while the two can reach each other:
--
--   friendships.id        one id for the bond (B-001); the pair stays the primary key
--   friendships.note      a few words with a request, at most 300 characters, written only
--                         when the request is born (B-006). Nothing acts on it; it goes only
--                         to the two people on the row (friends_list), never into a push
--   one row per pair      A→B and B→A can no longer stand together (B-009). Pairs that did
--                         are merged once here: an accepted row wins, else the older one
--   a handle first        an account without a handle cannot ask anyone (B-013)
--   one way only          pending → accepted, never back (B-025); an accept across a block or
--                         a closed account changes nothing (D-010)
--   a closed account      cannot be asked (B-017); its requests are not deleted, they are
--                         simply not listed while it is closed (B-062, the list side)
--
-- The bond counts only while each side can reach the other (reachable, 57: no block either
-- way, nobody closed). The row is not touched: a block or a ban that is lifted gives the bond
-- back exactly as it was (K4, K12). The readers that say "friend":
--
--   are_friends(a, b)     accepted, and reachable both ways
--   is_friend(other)      are_friends(me, other); every rule and read built on it follows
--                         (kept nights, check-ins, cards, messages, spark invites …)
--   friends_of(uid)       the friends that count, as ids
--   friends_list()        the bonds and requests that count, plus id, note, created_at
--   bond_edges()          the edges a walk may take: accepted, reachable both ways. A closed
--                         account carries no wave (B-041) and a blocked pair is no edge
--   wave_paths, spark_waves   walk bond_edges()
--
-- Every surface that asks friendships directly instead of these (people_map, crowd_drawn,
-- past_feed, people_places, profile_me, people_mutual/relation, person_people, is_linked,
-- push_edges, push_on_post, staff_ban) is listed for the packages that own them.

-- ------------------------------------------------------------ the record

alter table public.friendships add column if not exists id uuid not null default gen_random_uuid();
create unique index if not exists friendships_id_key on public.friendships (id);

alter table public.friendships add column if not exists note text;
alter table public.friendships drop constraint if exists friendships_note_length;
alter table public.friendships add constraint friendships_note_length
  check (note is null or char_length(note) <= 300);

-- One row per pair. Where both directions stand, keep the accepted one; between two of the
-- same status keep the older (then the smaller requester id, so the choice is fixed).
delete from public.friendships f
using public.friendships g
where g.requester_id = f.addressee_id
  and g.addressee_id = f.requester_id
  and (
    (g.status = 'accepted' and f.status <> 'accepted')
    or (g.status = f.status
        and (g.created_at < f.created_at
             or (g.created_at = f.created_at and g.requester_id < f.requester_id)))
  );
create unique index if not exists friendships_pair_key on public.friendships
  (least(requester_id, addressee_id), greatest(requester_id, addressee_id));

-- The note may be written with the row, like the two ids (02 granted only those).
grant insert (requester_id, addressee_id, note) on public.friendships to authenticated;

-- ------------------------------------------------------------ how a row is born

-- As in 50 (no row across a block), plus: the one who asks has a handle, nobody asks a
-- closed account, and an empty note is no note. A guest and a closed account are left to
-- guard_guest and guard_banned, which answer them in their own words.
create or replace function public.friendships_not_blocked()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and (public.is_guest() or public.is_banned(auth.uid())) then
    return new;
  end if;
  if auth.uid() is not null
     and not exists (select 1 from public.profiles p where p.id = new.requester_id and p.handle is not null) then
    raise exception 'choose a handle first' using errcode = '42501';
  end if;
  if not public.reachable(new.requester_id, new.addressee_id)
     or not public.reachable(new.addressee_id, new.requester_id) then
    raise exception 'not possible';
  end if;
  new.note := nullif(btrim(new.note), '');
  return new;
end;
$$;
revoke execute on function public.friendships_not_blocked() from public, anon, authenticated;
drop trigger if exists friendships_not_blocked on public.friendships;
create trigger friendships_not_blocked before insert on public.friendships
  for each row execute function public.friendships_not_blocked();

-- ------------------------------------------------------------ how a row changes

-- The status goes one way: pending → accepted. Across a block or a closed account the
-- accept is skipped without a word (the row stays pending, nothing is told), so a request
-- that waits through a block can still be accepted once it is lifted.
create or replace function public.friendships_one_way()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is distinct from old.status then
    if old.status <> 'pending' or new.status <> 'accepted' then
      raise exception 'not possible' using errcode = '42501';
    end if;
    if not public.reachable(new.addressee_id, new.requester_id)
       or not public.reachable(new.requester_id, new.addressee_id) then
      return null;
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.friendships_one_way() from public, anon, authenticated;
drop trigger if exists friendships_one_way on public.friendships;
create trigger friendships_one_way before update on public.friendships
  for each row execute function public.friendships_one_way();

-- ------------------------------------------------------------ who counts as a friend

create or replace function public.are_friends(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_a is not null and p_b is not null
     and exists (
       select 1 from public.friendships f
       where f.status = 'accepted'
         and ((f.requester_id = p_a and f.addressee_id = p_b)
           or (f.requester_id = p_b and f.addressee_id = p_a)))
     and public.reachable(p_a, p_b)
     and public.reachable(p_b, p_a);
$$;
revoke execute on function public.are_friends(uuid, uuid) from public, anon, authenticated;

create or replace function public.is_friend(other uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.are_friends(auth.uid(), other);
$$;
-- the grants stay as 19 left them (rules evaluated for any role call it)
grant execute on function public.is_friend(uuid) to authenticated;

create or replace function public.friends_of(uid uuid)
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select x.other
  from (select case when f.requester_id = uid then f.addressee_id else f.requester_id end as other
        from public.friendships f
        where f.status = 'accepted'
          and (f.requester_id = uid or f.addressee_id = uid)) x
  where public.reachable(uid, x.other)
    and public.reachable(x.other, uid);
$$;
revoke execute on function public.friends_of(uuid) from public, anon, authenticated;

-- Both directions of every bond that counts. Other walks (the people map, the crowd, the
-- push fan-out) can read this instead of the table and get the same answer.
create or replace function public.bond_edges()
returns table (a uuid, b uuid)
language sql
stable
security definer
set search_path = public
as $$
  select x.a, x.b
  from (select requester_id as a, addressee_id as b from public.friendships where status = 'accepted'
        union all
        select addressee_id, requester_id from public.friendships where status = 'accepted') x
  where public.reachable(x.a, x.b)
    and public.reachable(x.b, x.a);
$$;
revoke execute on function public.bond_edges() from public, anon, authenticated;

-- ------------------------------------------------------------ the walks (33, 57)

-- As in 33, over bond_edges: a closed account and a blocked pair carry no chain.
create or replace function public.wave_paths(p_me uuid)
returns table (person uuid, hops int, path uuid[])
language sql
stable
security definer
set search_path = public
as $$
  with recursive f as (
    select e.a, e.b from public.bond_edges() e
  ),
  walk(person, hops, path) as (
    select b, 1, array[b] from f where a = p_me
    union all
    select f.b, w.hops + 1, w.path || f.b
    from walk w join f on f.a = w.person
    where w.hops < 3 and f.b <> p_me and not f.b = any (w.path)
  )
  select distinct on (person) person, hops, path
  from walk
  order by person, hops, path;
$$;
revoke execute on function public.wave_paths(uuid) from public, anon, authenticated;

-- As in 57, over bond_edges; the host still reaches nobody across a block of their own.
create or replace function public.spark_waves(p_me uuid)
returns table (person uuid, hops int)
language sql
stable
security definer
set search_path = public
as $$
  with recursive f as (
    select e.a, e.b from public.bond_edges() e
  ),
  walk(person, hops) as (
    select b, 1 from f where a = p_me
    union
    select f.b, w.hops + 1 from walk w join f on f.a = w.person where w.hops < 3
  )
  select w.person, min(w.hops)::int from walk w
  where w.person <> p_me
    and public.reachable(p_me, w.person)
  group by w.person;
$$;
revoke execute on function public.spark_waves(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------ the calls (07, 50, 104)

-- As in 50, plus: a few words may go with it (p_note, at most 300 characters), the one who
-- asks needs a handle, and a closed account is as unknown as a handle that does not exist.
-- Every refusal about the other person is the same 'notfound'.
drop function if exists public.friend_request(text);
drop function if exists public.friend_request(text, text);
create or replace function public.friend_request(p_handle text, p_note text default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  me     uuid := public.assert_member();
  target uuid;
  words  text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if public.is_guest() then
    raise exception 'make an account first' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = me and p.handle is not null) then
    raise exception 'choose a handle first' using errcode = '42501';
  end if;
  if char_length(coalesce(words, '')) > 300 then
    raise exception 'a note is at most 300 characters' using errcode = '22001';
  end if;

  target := public.handle_to_id(p_handle);
  if target is null or (target <> me and not public.reachable(me, target)) then
    return 'notfound';
  end if;
  if target = me then
    return 'yourself';
  end if;

  if exists (select 1 from public.friendships
             where requester_id = target and addressee_id = me) then
    update public.friendships set status = 'accepted'
    where requester_id = target and addressee_id = me;
    return 'accepted';
  end if;

  insert into public.friendships (requester_id, addressee_id, note)
  values (me, target, words)
  on conflict do nothing;
  return 'sent';
end;
$$;
revoke execute on function public.friend_request(text, text) from public, anon;
grant execute on function public.friend_request(text, text) to authenticated;

-- As in 07, as a door: only the one who was asked, only a request that counts. Across a
-- block or a closed account the answer is the same as for a request that is not there.
create or replace function public.friend_accept(p_other uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.assert_member();
  ok boolean;
begin
  if public.is_guest() then
    raise exception 'make an account first' using errcode = '42501';
  end if;
  if p_other is null or not public.reachable(me, p_other) then
    return null;
  end if;
  update public.friendships set status = 'accepted'
  where requester_id = p_other and addressee_id = me
  returning true into ok;
  return ok;
end;
$$;
revoke execute on function public.friend_accept(uuid) from public, anon;
grant execute on function public.friend_accept(uuid) to authenticated;

-- As in 104, plus the bond's id, the note and when it was asked. A row whose other side is
-- blocked either way or closed is not listed; it is still there, and comes back with them.
drop function if exists public.friends_list();
create or replace function public.friends_list()
returns table (
  other_id      uuid,
  handle        text,
  display_name  text,
  status        text,
  direction     text,
  id            uuid,
  note          text,
  created_at    timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select x.other_id, x.handle, x.display_name, x.status, x.direction, x.id, x.note, x.created_at
  from (
    select f.addressee_id as other_id, p.handle, p.display_name, f.status, 'outgoing'::text as direction,
           f.id, f.note, f.created_at
    from public.friendships f
    join public.profiles p on p.id = f.addressee_id
    where auth.uid() is not null
      and f.requester_id = auth.uid()
    union all
    select f.requester_id, p.handle, p.display_name, f.status, 'incoming', f.id, f.note, f.created_at
    from public.friendships f
    join public.profiles p on p.id = f.requester_id
    where auth.uid() is not null
      and f.addressee_id = auth.uid()
  ) x
  where public.reachable(auth.uid(), x.other_id)
    and public.reachable(x.other_id, auth.uid())
  order by x.status, x.handle;
$$;
revoke execute on function public.friends_list() from public, anon;
grant execute on function public.friends_list() to authenticated;

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('123_bonds.sql', '5e26594ab0132061ad10e95294393c6b9dd48e8584c99792a8b9dc1c80e257ff');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('123_bonds.sql');
  end if;
end $$;
