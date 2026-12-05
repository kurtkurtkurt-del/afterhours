-- afterhours — the person side, after a second pair of eyes (132, after 120 to 131)
--
-- Four reviewers tried to break what 120 to 131 brought. What they found on the side of the
-- person, the card, the bond, the block, the message and the export is mended here. Every
-- object below is redefined from its LAST definition (named in the line above it).
--
-- 1. The questions a browser could ask about someone else (R1-03, R2-01, R1-10, R2-03):
--      is_banned(id)        told any member that an account was closed
--      is_blocked(id)       told the blocked person that they were blocked
--      hidden_by_block(id)  the same
--      author_name(id, x)   gave the handle of anybody whose id was known
--      handle_to_id(h)      gave the id of anybody whose handle was known
--    They answer as before wherever the database asks them itself, and narrowly where a
--    browser asks them directly. The full answers live in the schema `private`, which the
--    API does not serve (Supabase exposes `public` and `graphql_public` only; never add
--    `private` there). A function the database runs on its own behalf (a definer function,
--    a trigger) still calls the public name and gets the full answer: the public name is a
--    thin invoker that looks at who is asking. A browser role (anon, authenticated) gets:
--      is_banned(id)        the truth about yourself; false about anybody else (the staff
--                           and the service: the truth about everybody)
--      is_blocked(id)       true only for a block you put; never the block put on you
--      hidden_by_block(id)  the same
--      author_name(id, x)   the name only for a person whose card you may see (the staff:
--                           everybody); otherwise x, as for an id that is nobody
--      handle_to_id(h)      the id only for a person whose card you may see; otherwise null
--    The two readers that run as the caller (the comments rule and the comments_read view)
--    ask private.hidden_by_block and private.author_name instead, which keep the old answer.
--    profile_row_open(id) has had no reader since 131: closed to the browser.
--
-- 2. Nothing tells a blocked person apart (R1-04, R2-13): people_relation no longer shows
--    an old request of someone across a block or closed (the friends list never did), nor
--    any relation with a person whose card you may not see; dm_start says 'no such person'
--    for them; people_mutual is 0 for a person whose card you may not see; friend_request answers
--    'sent' across a block or to a closed account and writes nothing, as it answers for a
--    hidden stranger. A handle that is nobody still answers 'notfound', as handle_status
--    already says 'ok' for it: the two tell a handle in use from a free one, nothing more.
--
-- 3. The card of a night (R1-01, R3-09, R2-05): person_cards and my_cards quote room lines,
--    name initials and count people and lines through the sieve of room_list: nobody
--    across a block (both ways), no closed account, no line you reported.
--
-- 4. The export (R1-02, R2-09): no id of anybody else, also inside the records; a record
--    my_notifications does not show (across a block, from a closed account; and, once 133
--    is there, what its notice_shown leaves out) is not in it;
--    the note of a request only on the request you sent; a spark you answered by its kind
--    and day, not by the title its host wrote.
--
-- 5. dm_thread (R2-03): the lines of the other carry no user id while their card is closed
--    to you; `mine` still tells your lines from theirs, and block_from('dm_message', line)
--    still finds the writer.
--
-- 6. A closed account writes nothing (R3-10, the person half; K12 keeps the appeal, the
--    download and the deletion): the friendships (delete too), the blocks, the settings, the
--    profile row (but the last-seen day and the terms) and the conversations are guarded on
--    the tables themselves. guard_banned (BE-B) is called, not redefined; the deletion goes
--    through, as 131 lets it (afterhours.leaving).
--
-- 7. Small ones: handle_status asks the salted mark of a ban once 133 keeps it so (asked
--    by BE-B); friend_withdraw takes back a request you sent while it is pending, and
--    touches nothing else (R4-03); the old token of a deleted account gets "sign in first"
--    from profile_card (R1-12); the blocks made before 124 get the name the blocker saw
--    (R2-02, R4-02); the conversations opened before 125 do not claim who opened them (R2-11).

-- ------------------------------------------------------------ the private schema

create schema if not exists private;
revoke all on schema private from public;
-- usage only: what the browser roles may run in it is granted function by function below,
-- and the API never serves this schema.
grant usage on schema private to anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant usage on schema private to service_role;
  end if;
end $$;

-- The full answers (the bodies of 52, 50, 70 and 12), for the database itself.
create or replace function private.banned(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select p.banned_at is not null from public.profiles p where p.id = p_user), false);
$$;

create or replace function private.blocked_either(other uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.blocks b
                 where (b.blocker_id = auth.uid() and b.blocked_id = other)
                    or (b.blocker_id = other and b.blocked_id = auth.uid()));
$$;

create or replace function private.hidden_by_block(other uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and other is not null and exists (
    select 1 from public.blocks b
    where (b.blocker_id = auth.uid() and b.blocked_id = other)
       or (b.blocker_id = other and b.blocked_id = auth.uid()));
$$;

create or replace function private.author_name(p_author uuid, p_fallback text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select coalesce(p.handle, p.display_name) from public.profiles p where p.id = p_author),
    p_fallback);
$$;

create or replace function private.handle_to_id(p_handle text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.profiles where handle = lower(btrim(p_handle));
$$;

-- The narrow answers, for a browser that asks directly.
create or replace function private.my_ban(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case when p_user is not null and auth.uid() is not null
                   and (p_user = auth.uid() or public.is_staff())
              then private.banned(p_user)
              else false end;
$$;

create or replace function private.my_block(other uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and other is not null
     and exists (select 1 from public.blocks b where b.blocker_id = auth.uid() and b.blocked_id = other);
$$;

create or replace function private.name_seen(p_author uuid, p_fallback text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case when auth.uid() is not null and p_author is not null
                   and (public.is_staff() or public.person_level(auth.uid(), p_author) is not null)
              then private.author_name(p_author, p_fallback)
              else p_fallback end;
$$;

create or replace function private.handle_seen(p_handle text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select p.id from public.profiles p
  where p.handle = lower(btrim(p_handle))
    and auth.uid() is not null
    and public.person_level(auth.uid(), p.id) is not null;
$$;

revoke all on function private.banned(uuid)                from public;
revoke all on function private.blocked_either(uuid)        from public;
revoke all on function private.hidden_by_block(uuid)       from public;
revoke all on function private.author_name(uuid, text)     from public;
revoke all on function private.handle_to_id(text)          from public;
revoke all on function private.my_ban(uuid)                from public;
revoke all on function private.my_block(uuid)              from public;
revoke all on function private.name_seen(uuid, text)       from public;
revoke all on function private.handle_seen(text)           from public;
-- the two readers that run as the caller (the comments rule, the comments_read view)
grant execute on function private.hidden_by_block(uuid)    to anon, authenticated;
grant execute on function private.author_name(uuid, text)  to anon, authenticated;
-- the narrow answers the public names give a browser
grant execute on function private.my_ban(uuid)             to authenticated;
grant execute on function private.my_block(uuid)           to anon, authenticated;
grant execute on function private.name_seen(uuid, text)    to anon, authenticated;
grant execute on function private.handle_seen(text)        to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function private.banned(uuid)            to service_role;
    grant execute on function private.blocked_either(uuid)    to service_role;
    grant execute on function private.hidden_by_block(uuid)   to service_role;
    grant execute on function private.author_name(uuid, text) to service_role;
    grant execute on function private.handle_to_id(text)      to service_role;
  end if;
end $$;

-- ------------------------------------------------------------ the public names

-- 52: the same name, argument and default. A definer function, a trigger or the service
-- gets the truth; a browser role gets it about itself (the admin: about everybody).
create or replace function public.is_banned(p_user uuid default auth.uid())
returns boolean
language plpgsql
stable
set search_path = public
as $$
begin
  if current_user in ('anon', 'authenticated') then
    return private.my_ban(p_user);
  end if;
  return private.banned(p_user);
end;
$$;

-- 50: a browser hears only of the block it put itself.
create or replace function public.is_blocked(other uuid)
returns boolean
language plpgsql
stable
set search_path = public
as $$
begin
  if current_user in ('anon', 'authenticated') then
    return private.my_block(other);
  end if;
  return private.blocked_either(other);
end;
$$;

-- 70: the same.
create or replace function public.hidden_by_block(other uuid)
returns boolean
language plpgsql
stable
set search_path = public
as $$
begin
  if current_user in ('anon', 'authenticated') then
    return private.my_block(other);
  end if;
  return private.hidden_by_block(other);
end;
$$;

-- 12: a browser gets the name of a person whose card it may see; the fallback otherwise,
-- as for an id that is nobody. The staff read every name (feedback_list runs as them).
create or replace function public.author_name(p_author uuid, p_fallback text)
returns text
language plpgsql
stable
set search_path = public
as $$
begin
  if current_user in ('anon', 'authenticated') then
    return private.name_seen(p_author, p_fallback);
  end if;
  return private.author_name(p_author, p_fallback);
end;
$$;

-- 12: a browser gets the id of a person whose card it may see; null otherwise.
create or replace function public.handle_to_id(p_handle text)
returns uuid
language plpgsql
stable
set search_path = public
as $$
begin
  if current_user in ('anon', 'authenticated') then
    return private.handle_seen(p_handle);
  end if;
  return private.handle_to_id(p_handle);
end;
$$;

-- 122/131: nothing reads it any more.
revoke execute on function public.profile_row_open(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------ the readers that run as the caller

-- 109: the comments rule asks the full answer (a blocked pair sees none of each other's
-- comments, design K5).
alter policy comments_read on public.comments
  using ((not is_hidden and not private.hidden_by_block(author_id)) or public.is_admin());

-- 131: the same view, the full answers.
create or replace view public.comments_read
with (security_invoker = true) as
select
  c.id,
  c.event_id,
  c.parent_id,
  case when c.removed_at is null and not x.hid then c.body else '' end as body,
  c.time_text,
  c.created_at,
  case when c.removed_at is null and not x.hid then private.author_name(c.author_id, c.author_name) end as author,
  c.author_id is not null and not x.hid as is_real,
  c.edited and c.removed_at is null and not x.hid as edited,
  c.removed_at is not null or x.hid as is_removed
from public.comments c
cross join lateral (select public.hidden_by_report('comment', c.id::text) as hid) x
where not c.is_hidden
  and not private.hidden_by_block(c.author_id)
  and ((c.removed_at is null and not x.hid)
       or (c.parent_id is null and exists (select 1 from public.comments r where r.parent_id = c.id)))
union all
select h.id, h.event_id, null::uuid, ''::text, null::text, h.created_at, null::text, false, false, true
from public.comment_holders() h;

grant select on public.comments_read to anon, authenticated;

-- ------------------------------------------------------------ a handle a ban keeps

-- 77: a handle in banned_marks is taken. 133 (BE-B, R1-07) keeps the mark salted and asks it
-- through public.banned_handle(text); a plain look in the table then finds nothing. While
-- that function is there the check asks it, else the table as before. Same answers, same
-- grants (create or replace keeps them).
create or replace function public.handle_status(p_handle text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  h      text := lower(btrim(coalesce(p_handle, '')));
  marked boolean;
begin
  if h = '' then return 'empty'; end if;
  if h !~ '^[a-z0-9_]{3,20}$' then return 'format'; end if;
  if public.handle_reserved(h) then return 'taken'; end if;
  if exists (select 1 from public.profiles where handle = h and id = auth.uid()) then return 'yours'; end if;
  if exists (select 1 from public.profiles where handle = h) then return 'taken'; end if;
  if to_regprocedure('public.banned_handle(text)') is not null then
    execute 'select public.banned_handle($1)' into marked using h;
  else
    marked := exists (select 1 from public.banned_marks where handle = h);
  end if;
  return case when coalesce(marked, false) then 'taken' else 'ok' end;
end;
$$;

-- ------------------------------------------------------------ nothing tells a block

-- 122: a request across a block or from a closed account is not there (the friends list
-- already leaves it out); a closed caller has no friends either. And no relation with a
-- person whose card you may not see: a request you sent to a hidden stranger reads 'none',
-- as one sent across a block (which wrote nothing) does.
create or replace function public.people_relation(other uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when auth.uid() is null or other is null then 'none'
    when not (public.reachable(auth.uid(), other) and public.reachable(other, auth.uid())) then 'none'
    when public.person_level(auth.uid(), other) is null then 'none'
    else coalesce(
      (select case
                when f.status = 'accepted' then 'friend'
                when f.requester_id = auth.uid() then 'outgoing'
                else 'incoming'
              end
       from public.friendships f
       where (f.requester_id = auth.uid() and f.addressee_id = other)
          or (f.addressee_id = auth.uid() and f.requester_id = other)
       limit 1),
      'none')
  end;
$$;

-- 122: no count for a person whose card you may not see.
create or replace function public.people_mutual(other uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  with mine as (
    select case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end as id
    from public.friendships f
    where f.status = 'accepted' and auth.uid() in (f.requester_id, f.addressee_id)
  ),
  theirs as (
    select case when f.requester_id = other then f.addressee_id else f.requester_id end as id
    from public.friendships f
    where f.status = 'accepted' and other in (f.requester_id, f.addressee_id)
  )
  select case when public.person_level(auth.uid(), other) is null then 0
              else (select count(*)::int
                    from mine join theirs using (id)
                    where public.reachable(auth.uid(), mine.id)
                      and public.reachable(other, mine.id)) end;
$$;

-- 123: across a block or to a closed account the answer is that of a hidden stranger,
-- 'sent', and nothing is written. A handle that is nobody stays 'notfound'.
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

  target := private.handle_to_id(p_handle);
  if target is null then
    return 'notfound';
  end if;
  if target = me then
    return 'yourself';
  end if;
  if not public.reachable(me, target) then
    return 'sent';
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

-- New (R4-03): take back a request you sent, only while it is pending. An accepted bond,
-- a request that is not there, one across a block or to a closed account: nothing is
-- touched and the answer is false, never an error.
create or replace function public.friend_withdraw(p_other uuid)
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
  if p_other is null or p_other = me
     or not public.reachable(me, p_other) or not public.reachable(p_other, me) then
    return false;
  end if;
  delete from public.friendships
   where requester_id = me and addressee_id = p_other and status = 'pending'
  returning true into ok;
  return coalesce(ok, false);
end;
$$;
revoke execute on function public.friend_withdraw(uuid) from public, anon;
grant execute on function public.friend_withdraw(uuid) to authenticated;

-- ------------------------------------------------------------ the cards of a night

-- 122: the lines, the initials and the counts go through the sieve of room_list.
create or replace function public.person_cards(p_handle text)
returns table (
  card_no     bigint,
  checked_at  timestamptz,
  freeze_at   timestamptz,
  frozen      boolean,
  slug        text,
  title       text,
  type_name   text,
  venue_name  text,
  city_name   text,
  starts_at   timestamptz,
  image_url   text,
  crew        text[],
  crew_more   int,
  who_count   int,
  post_count  int,
  q1_body     text,
  q1_who      text,
  q1_at       timestamptz,
  q2_body     text,
  q2_who      text,
  q2_at       timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  with target as (
    select p.id from public.profiles p
    where p.handle = lower(btrim(p_handle))
      and public.person_level(auth.uid(), p.id) in ('self', 'friend')
  ),
  mine as (
    select c.*, public.room_freeze_at(c.event_id) as freeze_at
    from public.checkins c
    where c.user_id = (select id from target)
      and (c.user_id = auth.uid() or c.show_friends)
  ),
  -- the rooms of those nights the caller was in too: only these open their lines and initials.
  -- The number of lines stays on every card: the card reads an open room with no lines
  -- as a night not begun, and the count says nothing of who wrote what.
  inside as (
    select m.event_id from mine m
    where exists (select 1 from public.checkins c where c.event_id = m.event_id and c.user_id = auth.uid())
  ),
  others as (
    select c.event_id,
           array_agg(lower(left(coalesce(p.display_name, p.handle, 's'), 1)) order by c.checked_at) as initials,
           count(*)::int as n
    from public.checkins c
    join public.profiles p on p.id = c.user_id
    where c.user_id <> (select id from target) and c.event_id in (select event_id from mine)
      and not private.hidden_by_block(c.user_id)
      and not private.banned(c.user_id)
    group by c.event_id
  ),
  posts as (
    select r.event_id, r.body, lower(left(coalesce(p.display_name, p.handle, 's'), 1)) as who, r.created_at,
           row_number() over (partition by r.event_id order by r.created_at) as rn,
           count(*) over (partition by r.event_id)::int as total
    from public.room_posts r
    left join public.profiles p on p.id = r.user_id
    where r.event_id in (select event_id from mine)
      and not private.hidden_by_block(r.user_id)
      and not private.banned(r.user_id)
      and (r.user_id = auth.uid() or not public.hidden_by_report('room_post', r.id::text))
  )
  select m.card_no, m.checked_at, m.freeze_at, now() >= m.freeze_at,
         e.slug, e.title, t.name, v.name, ci.name, e.starts_at, e.image_url,
         case when i.event_id is null then '{}' else coalesce(o.initials[1:4], '{}') end,
         case when i.event_id is null then 0 else greatest(coalesce(o.n, 0) - 4, 0) end,
         coalesce(o.n, 0) + 1,
         coalesce((select total from posts p where p.event_id = m.event_id limit 1), 0),
         (select body from posts p where p.event_id = i.event_id and rn = 1),
         (select who  from posts p where p.event_id = i.event_id and rn = 1),
         (select created_at from posts p where p.event_id = i.event_id and rn = 1),
         (select body from posts p where p.event_id = i.event_id and rn = 2),
         (select who  from posts p where p.event_id = i.event_id and rn = 2),
         (select created_at from posts p where p.event_id = i.event_id and rn = 2)
  from mine m
  join public.events e on e.id = m.event_id
  join public.event_types t on t.id = e.type_id
  join public.cities ci on ci.id = e.city_id
  left join public.venues v on v.id = e.venue_id
  left join others o on o.event_id = m.event_id
  left join inside i on i.event_id = m.event_id
  order by m.checked_at desc;
$$;

-- 19: the same sieve on your own cards.
create or replace function public.my_cards()
returns table (
  card_no     bigint,
  checked_at  timestamptz,
  freeze_at   timestamptz,
  frozen      boolean,
  slug        text,
  title       text,
  type_name   text,
  venue_name  text,
  city_name   text,
  starts_at   timestamptz,
  image_url   text,
  crew        text[],
  crew_more   int,
  who_count   int,
  post_count  int,
  q1_body     text,
  q1_who      text,
  q1_at       timestamptz,
  q2_body     text,
  q2_who      text,
  q2_at       timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  with mine as (
    select c.*, public.room_freeze_at(c.event_id) as freeze_at
    from public.checkins c where c.user_id = auth.uid()
  ),
  others as (
    select c.event_id,
           array_agg(lower(left(coalesce(p.display_name, p.handle, 's'), 1)) order by c.checked_at) as initials,
           count(*)::int as n
    from public.checkins c
    join public.profiles p on p.id = c.user_id
    where c.user_id <> auth.uid() and c.event_id in (select event_id from mine)
      and not private.hidden_by_block(c.user_id)
      and not private.banned(c.user_id)
    group by c.event_id
  ),
  posts as (
    select r.event_id, r.body, lower(left(coalesce(p.display_name, p.handle, 's'), 1)) as who, r.created_at,
           row_number() over (partition by r.event_id order by r.created_at) as rn,
           count(*) over (partition by r.event_id)::int as total
    from public.room_posts r
    left join public.profiles p on p.id = r.user_id
    where r.event_id in (select event_id from mine)
      and not private.hidden_by_block(r.user_id)
      and not private.banned(r.user_id)
      and (r.user_id = auth.uid() or not public.hidden_by_report('room_post', r.id::text))
  )
  select m.card_no, m.checked_at, m.freeze_at, now() >= m.freeze_at,
         e.slug, e.title, t.name, v.name, ci.name, e.starts_at, e.image_url,
         coalesce(o.initials[1:4], '{}'), greatest(coalesce(o.n, 0) - 4, 0),
         coalesce(o.n, 0) + 1,
         coalesce((select total from posts p where p.event_id = m.event_id limit 1), 0),
         (select body from posts p where p.event_id = m.event_id and rn = 1),
         (select who  from posts p where p.event_id = m.event_id and rn = 1),
         (select created_at from posts p where p.event_id = m.event_id and rn = 1),
         (select body from posts p where p.event_id = m.event_id and rn = 2),
         (select who  from posts p where p.event_id = m.event_id and rn = 2),
         (select created_at from posts p where p.event_id = m.event_id and rn = 2)
  from mine m
  join public.events e on e.id = m.event_id
  join public.event_types t on t.id = e.type_id
  join public.cities ci on ci.id = e.city_id
  left join public.venues v on v.id = e.venue_id
  left join others o on o.event_id = m.event_id
  order by m.checked_at desc;
$$;

-- ------------------------------------------------------------ the card door

-- 122: the old token of a deleted account is told to sign in, as at every other door,
-- before the ceiling writes a count for a person who is no longer there.
create or replace function public.profile_card(p_handle text)
returns table (
  handle        text,
  display_name  text,
  bio           text,
  city_name     text,
  created_at    timestamptz,
  last_seen_day date,
  is_friend     boolean,
  kept_count    int
)
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null
     and (public.account_gone(auth.uid())
          or not exists (select 1 from public.profiles p where p.id = auth.uid())) then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  perform public.read_rate('profile_card', 300);
  return query
  select v.handle, v.display_name, v.bio, v.city_name, v.created_at,
         v.last_seen_day, v.is_friend, v.kept_count
  from public.profiles p
  cross join lateral public.person_view(auth.uid(), p.id) v
  where p.handle = lower(btrim(p_handle))
    and v.level in ('self', 'friend', 'open');
end;
$$;

-- ------------------------------------------------------------ a conversation

-- 125: a person whose card you may not see is nobody here, as a handle that does not exist
-- (before, a former friend across a block said 'friends only', a deleted one 'no such person').
create or replace function public.dm_start(p_handle text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me    uuid := public.assert_member();
  other uuid;
  t     uuid;
begin
  if public.is_guest() then raise exception 'sign up to write to someone'; end if;
  select p.id into other from public.profiles p where p.handle = lower(btrim(regexp_replace(coalesce(p_handle, ''), '^@', '')));
  if other is null or other = me or public.person_level(me, other) is null then raise exception 'no such person'; end if;
  if not public.are_friends(me, other) then raise exception 'friends only'; end if;
  if not public.reachable(me, other) then raise exception 'no such person'; end if;
  insert into public.dm_threads (a, b, started_by) values (least(me, other), greatest(me, other), me)
  on conflict (a, b) do update set last_at = public.dm_threads.last_at
  returning id into t;
  -- opening it again takes it off my shelf, never off the other's
  update public.dm_threads
     set archived_a = case when a = me then false else archived_a end,
         archived_b = case when b = me then false else archived_b end
   where id = t;
  return t;
end;
$$;

-- 131: the lines of the other carry no user id while their card is closed to you. `mine`
-- tells the two sides apart, as both apps read it.
create or replace function public.dm_thread(p_thread uuid, p_after bigint default 0, p_before bigint default null)
returns table (
  id            bigint,
  user_id       uuid,
  name          text,
  body          text,
  created_at    timestamptz,
  mine          boolean,
  uid           uuid,
  sender_id     uuid,
  sender_name   text,
  text          text,
  type          text,
  night_slug    text,
  night_title   text,
  reply_to      bigint,
  reply_to_text text,
  reply_to_name text,
  reply_to_gone boolean,
  unsent        boolean,
  closed        boolean,
  closed_reason text,
  can_write     boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me     uuid := public.assert_member();
  other  uuid;
  why    text;
  shown  boolean;
  mine_n text;
  his_n  text;
begin
  if not exists (select 1 from public.dm_threads t where t.id = p_thread and me in (t.a, t.b)) then
    raise exception 'no such conversation';
  end if;
  other := public.dm_other(p_thread, me);
  why   := public.dm_closed(me, other);
  shown := other is not null and public.visible_to(me, other);
  select coalesce(p.display_name, p.handle) into mine_n from public.profiles p where p.id = me;
  if shown then
    select coalesce(p.display_name, p.handle) into his_n from public.profiles p where p.id = other;
  end if;
  return query
  select * from (
    select m.id,
           case when m.user_id = me or shown then m.user_id end,
           case when m.user_id = me then mine_n else his_n end,
           m.body, m.created_at, m.user_id = me,
           m.uid,
           case when m.user_id = me or shown then m.user_id end,
           case when m.user_id = me then mine_n else his_n end,
           m.body, m.type,
           e.slug, e.title,
           m.reply_to,
           case when q.id is not null and q.unsent_at is null then left(q.body, 200) end,
           case when q.id is not null and q.unsent_at is null then (case when q.user_id = me then mine_n else his_n end) end,
           m.reply_to is not null and (q.id is null or q.unsent_at is not null),
           m.unsent_at is not null,
           why is not null, why, why is null
    from public.dm_messages m
    left join public.events e on e.id = m.event_id and e.is_published
    left join public.dm_messages q on q.id = m.reply_to and q.thread_id = m.thread_id
          and (q.user_id = me or not public.hidden_by_report('dm_message', q.id::text))
    where m.thread_id = p_thread
      and m.id > coalesce(p_after, 0)
      and (p_before is null or m.id < p_before)
      and (m.user_id = me or not public.hidden_by_report('dm_message', m.id::text))
    order by m.id desc
    limit case when p_before is not null then 50 when coalesce(p_after, 0) = 0 then 80 else 500 end
  ) last order by last.id;
end;
$$;

-- ------------------------------------------------------------ a closed account writes nothing

-- The profile row of a closed account: only the last-seen day and the terms move (the
-- appeal needs the terms); the staff and the service write as before, and the deletion
-- goes through (afterhours.leaving, 131).
create or replace function private.profiles_closed_self()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  let_move constant text[] := array['last_seen_at', 'terms_version', 'terms_at', 'adult',
                                    'status', 'banned_at', 'banned_reason', 'banned_by'];
begin
  if auth.uid() is null or new.id is distinct from auth.uid() or old.banned_at is null then
    return new;
  end if;
  if coalesce(current_setting('afterhours.leaving', true), '') = auth.uid()::text then
    return new;
  end if;
  if (to_jsonb(new) - let_move) is distinct from (to_jsonb(old) - let_move) then
    raise exception 'this account is closed' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.profiles_closed_self() from public;

drop trigger if exists profiles_closed_self on public.profiles;
create trigger profiles_closed_self before update on public.profiles
  for each row execute function private.profiles_closed_self();

-- The rest call guard_banned (52/131), which lets the service, the deletion and nobody else
-- through for a closed account. An insert is asked row by row (as 52 does); an update or a
-- delete once for the statement, so that one which finds no row (unblock_user of nobody,
-- friend_remove of no bond, a rule that shows the row to nobody) is refused too, and not
-- passed as zero rows. guard_banned reads no row for a statement (new and old are null).
drop trigger if exists guard_banned_delete on public.friendships;
drop trigger if exists guard_banned_rows on public.friendships;
create trigger guard_banned_rows before update or delete on public.friendships
  for each statement execute function public.guard_banned();

drop trigger if exists guard_banned on public.blocks;
create trigger guard_banned before insert on public.blocks
  for each row execute function public.guard_banned();
drop trigger if exists guard_banned_rows on public.blocks;
create trigger guard_banned_rows before update or delete on public.blocks
  for each statement execute function public.guard_banned();

drop trigger if exists guard_banned on public.profile_settings;
create trigger guard_banned before insert on public.profile_settings
  for each row execute function public.guard_banned();
drop trigger if exists guard_banned_rows on public.profile_settings;
create trigger guard_banned_rows before update or delete on public.profile_settings
  for each statement execute function public.guard_banned();

drop trigger if exists guard_banned on public.dm_threads;
create trigger guard_banned before insert on public.dm_threads
  for each row execute function public.guard_banned();
drop trigger if exists guard_banned_rows on public.dm_threads;
create trigger guard_banned_rows before update or delete on public.dm_threads
  for each statement execute function public.guard_banned();

-- dm_messages keeps its row guard for insert and update (125); its statements are asked too.
drop trigger if exists guard_banned_rows on public.dm_messages;
create trigger guard_banned_rows before update or delete on public.dm_messages
  for each statement execute function public.guard_banned();

-- ------------------------------------------------------------ once, on rows already there

-- Only the first time this file runs (a second paste finds itself in public.migrations).
-- R2-02: a block made before 124 kept no name; the blocker knew the person then. R2-11: a
-- conversation opened before 125 does not know who opened it (125 guessed the first writer).
do $$
declare
  first_time boolean := not exists (select 1 from public.migrations where name = '132_alignment_fixes_people.sql');
  at124 timestamptz := (select applied_at from public.migrations where name = '124_blocks.sql');
  at125 timestamptz := (select applied_at from public.migrations where name = '125_dms.sql');
begin
  if not first_time then return; end if;
  if at124 is not null then
    update public.blocks b
       set kept_name = left(coalesce(nullif(btrim(p.display_name), ''), p.handle), 120)
      from public.profiles p
     where p.id = b.blocked_id
       and b.kept_name is null
       and b.created_at < at124
       and coalesce(nullif(btrim(p.display_name), ''), p.handle) is not null;
  end if;
  if at125 is not null then
    update public.dm_threads t
       set started_by = null
     where t.started_by is not null
       and t.created_at < at125;
  end if;
end $$;

-- ------------------------------------------------------------ the export

-- 131: nothing of anybody else. The records as my_notifications shows them (none across a
-- block or from a closed account) and never the id of a person; the note of a request only
-- on the one you sent; a spark you answered by its kind and day; a profile you reported is
-- not named in what you hid. A friend's handle (half of the friendship, while you may see
-- each other), the handle a line went to (while you may see them) and the kept name of a
-- block stay, as before.
-- The records of the bell, as my_notifications shows them: none across a block or from a
-- closed account, no person id. When public.notice_shown is there (133 adds it: a reported
-- reply or spark is gone from the bell too), the export asks it, so the two never part.
create or replace function private.export_notice_records(p_me uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r jsonb;
begin
  if p_me is null then return '[]'::jsonb; end if;
  if to_regprocedure('public.notice_shown(uuid,text,uuid,jsonb,text,text)') is not null then
    execute $q$
      select jsonb_agg(jsonb_build_object('kind', n.kind, 'data', s.data - 'a' - 'c', 'dest_kind', n.dest_kind,
               'dest_id', case when n.dest_kind = 'person' then null else n.dest_id end,
               'at', n.created_at, 'read_at', n.read_at) order by n.created_at)
      from public.notifications n
      cross join lateral public.notice_shown($1, n.kind, n.actor_id, n.data, n.dest_kind, n.dest_id) s
      where n.user_id = $1 and s.shown $q$ into r using p_me;
  else
    select jsonb_agg(jsonb_build_object('kind', n.kind, 'data', n.data - 'a' - 'c', 'dest_kind', n.dest_kind,
             'dest_id', case when n.dest_kind = 'person' then null else n.dest_id end,
             'at', n.created_at, 'read_at', n.read_at) order by n.created_at)
      into r
      from public.notifications n
     where n.user_id = p_me
       and (n.actor_id is null or public.reachable(p_me, n.actor_id));
  end if;
  return coalesce(r, '[]'::jsonb);
end;
$$;
revoke execute on function private.export_notice_records(uuid) from public, anon, authenticated;

create or replace function public.export_me()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'taken_at', now(),
    'about', 'Everything afterhours holds about you, the account you sign in with included.',

    'account', (
      select jsonb_strip_nulls(jsonb_build_object(
               'email', u.email,
               'created_at', u.created_at,
               'last_sign_in_at', to_jsonb(u) -> 'last_sign_in_at',
               'providers', to_jsonb(u) -> 'raw_app_meta_data' -> 'providers',
               'guest', u.is_anonymous))
      from auth.users u where u.id = auth.uid()),

    'profile', (
      select to_jsonb(x) from (
        select p.handle, p.display_name, p.bio, c.slug as city,
               p.created_at as joined, p.onboarded_at, p.last_seen_at,
               p.status, p.host_status, p.is_verified
        from public.profiles p
        left join public.cities c on c.id = p.city_id
        where p.id = auth.uid()
      ) x),

    'settings', (
      select to_jsonb(x) from (
        select s.kept_visibility, s.discoverable, s.notify_email, s.locale, s.push_enabled
        from public.profile_settings s where s.user_id = auth.uid()
      ) x),

    'kula', jsonb_build_object(
      'link', (select jsonb_build_object('provider', l.provider, 'external_id', l.external_id,
                                         'linked_at', l.linked_at, 'verified_by', l.verified_by)
               from public.identity_links l where l.user_id = auth.uid() limit 1),
      'moves', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'provider', j.provider, 'status', j.status, 'created_at', j.created_at,
                 'started_at', j.started_at, 'finished_at', j.finished_at,
                 'parts', (select coalesce(jsonb_agg(jsonb_build_object(
                                    'part', t.part, 'step', t.step, 'status', t.status, 'moved', t.moved,
                                    'kept', t.kept, 'skipped', t.skipped, 'note', t.note, 'at', t.updated_at)
                                  order by t.step), '[]'::jsonb)
                           from public.transfer_parts t where t.job_id = j.id))
               order by j.created_at)
        from public.transfer_jobs j where j.user_id = auth.uid()), '[]'::jsonb)),

    'swipes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'event', e.slug, 'title', e.title,
               'direction', w.direction, 'at', w.created_at)
             order by w.created_at)
      from public.swipes w
      join public.events e on e.id = w.event_id
      where w.user_id = auth.uid()
    ), '[]'::jsonb),

    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
               'event', e.slug, 'body', c.body,
               'reply_to', c.parent_id, 'edited', c.edited, 'at', c.created_at)
             order by c.created_at)
      from public.comments c
      join public.events e on e.id = c.event_id
      where c.author_id = auth.uid()
    ), '[]'::jsonb),

    'friendships', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', f.id,
               'handle', case when public.reachable(auth.uid(), o.other) and public.reachable(o.other, auth.uid())
                              then p.handle end,
               'status', f.status,
               'direction', case when f.requester_id = auth.uid()
                                 then 'outgoing' else 'incoming' end,
               'note', case when f.requester_id = auth.uid() then f.note end,
               'at', f.created_at)
             order by f.created_at)
      from public.friendships f
      cross join lateral (select case when f.requester_id = auth.uid()
                                      then f.addressee_id else f.requester_id end as other) o
      left join public.profiles p on p.id = o.other
      where f.requester_id = auth.uid() or f.addressee_id = auth.uid()
    ), '[]'::jsonb),

    'feedback', coalesce((
      select jsonb_agg(jsonb_build_object(
               'kind', g.kind, 'body', g.body, 'status', g.status, 'screen', g.screen,
               'build', g.build, 'platform', g.platform, 'at', g.created_at)
             order by g.created_at)
      from public.feedback g where g.author_id = auth.uid()
    ), '[]'::jsonb),

    -- The lines you wrote, named by the friend they went to while you may see that friend.
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
               'to', case when o.other is not null and public.visible_to(auth.uid(), o.other) then p.handle end,
               'body', m.body, 'uid', m.uid, 'type', m.type, 'reply_to', m.reply_to,
               'unsent', m.unsent_at is not null, 'night', e.slug, 'at', m.created_at)
             order by m.id)
      from public.dm_messages m
      join public.dm_threads t on t.id = m.thread_id
      cross join lateral (select case when t.a = auth.uid() then t.b else t.a end as other) o
      left join public.profiles p on p.id = o.other
      left join public.events e on e.id = m.event_id
      where m.user_id = auth.uid()
    ), '[]'::jsonb),

    'conversations', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id, 'type', t.type,
               'started_by_me', t.started_by is not distinct from auth.uid(),
               'on_my_shelf', case when t.a = auth.uid() then t.archived_a else t.archived_b end,
               'other_left', t.left_at is not null,
               'created_at', t.created_at, 'last_at', t.last_at)
             order by t.created_at)
      from public.dm_threads t
      where auth.uid() in (t.a, t.b)
    ), '[]'::jsonb),

    'checkins', coalesce((
      select jsonb_agg(jsonb_build_object('event', e.slug, 'title', e.title, 'card_no', k.card_no,
               'at', k.checked_at, 'lat', k.lat, 'lng', k.lng, 'shown_to_friends', k.show_friends) order by k.checked_at)
      from public.checkins k join public.events e on e.id = k.event_id where k.user_id = auth.uid()), '[]'::jsonb),
    'room_lines', coalesce((
      select jsonb_agg(jsonb_build_object('event', e.slug, 'body', r.body, 'at', r.created_at) order by r.created_at)
      from public.room_posts r join public.events e on e.id = r.event_id where r.user_id = auth.uid()), '[]'::jsonb),
    'rsvps', coalesce((
      select jsonb_agg(jsonb_build_object('event', e.slug, 'answer', v.answer, 'at', v.updated_at) order by v.updated_at)
      from public.rsvps v join public.events e on e.id = v.event_id where v.user_id = auth.uid()), '[]'::jsonb),
    'posts', coalesce((
      select jsonb_agg(jsonb_build_object('body', p.body, 'photo', p.photo_path, 'event', e.slug, 'hidden', p.is_hidden, 'at', p.created_at) order by p.created_at)
      from public.posts p left join public.events e on e.id = p.event_id where p.author_id = auth.uid()), '[]'::jsonb),
    'post_likes', coalesce((
      select jsonb_agg(jsonb_build_object('post', l.post_id, 'at', l.created_at) order by l.created_at)
      from public.post_likes l where l.user_id = auth.uid()), '[]'::jsonb),
    'post_comments', coalesce((
      select jsonb_agg(jsonb_build_object('post', c.post_id, 'body', c.body, 'at', c.created_at) order by c.created_at)
      from public.post_comments c where c.author_id = auth.uid()), '[]'::jsonb),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object('name', g.name, 'emoji', g.emoji, 'role', m.role, 'joined', m.joined_at,
               'messages', (select coalesce(jsonb_agg(jsonb_build_object('body', x.body, 'kind', x.kind, 'at', x.created_at) order by x.created_at), '[]'::jsonb)
                            from public.group_messages x where x.group_id = g.id and x.user_id = auth.uid()),
               'photos', (select coalesce(jsonb_agg(x.path order by x.created_at), '[]'::jsonb)
                          from public.group_photos x where x.group_id = g.id and x.user_id = auth.uid())) order by m.joined_at)
      from public.group_members m join public.groups g on g.id = m.group_id where m.user_id = auth.uid()), '[]'::jsonb),
    'sparks', coalesce((
      select jsonb_agg(jsonb_build_object('kind', s.kind, 'title', s.title, 'place', s.place, 'starts_at', s.starts_at, 'at', s.created_at) order by s.created_at)
      from public.sparks s where s.host_id = auth.uid()), '[]'::jsonb),
    'spark_answers', coalesce((
      select jsonb_agg(jsonb_build_object('kind', s.kind, 'starts_at', s.starts_at, 'answer', i.answer, 'at', i.answered_at) order by i.answered_at)
      from public.spark_invites i join public.sparks s on s.id = i.spark_id where i.user_id = auth.uid()), '[]'::jsonb),
    'links', coalesce((
      select jsonb_agg(jsonb_build_object('kind', l.kind, 'value', l.value) order by l.kind)
      from public.profile_links l where l.user_id = auth.uid()), '[]'::jsonb),
    'photo', (select f.path from public.profile_photos f where f.user_id = auth.uid()),
    'blocked', coalesce((
      select jsonb_agg(jsonb_build_object('name', b.kept_name, 'at', b.created_at) order by b.created_at)
      from public.blocks b where b.blocker_id = auth.uid()), '[]'::jsonb),
    'reports_made', coalesce((
      select jsonb_agg(jsonb_build_object('kind', r.kind, 'type', r.type, 'reason', r.reason, 'details', r.details,
               'status', r.status, 'handled', r.handled, 'settled_at', r.resolved_at,
               'action', r.resolution ->> 'action', 'at', r.created_at) order by r.created_at)
      from public.reports r where r.reporter_id = auth.uid()), '[]'::jsonb),
    'hidden_by_reporting', coalesce((
      select jsonb_agg(jsonb_build_object('kind', h.kind,
               'target', case when h.kind = 'profile' then null else h.target end, 'at', h.at) order by h.at)
      from public.report_hides h where h.user_id = auth.uid()), '[]'::jsonb),
    'appeals', coalesce((
      select jsonb_agg(jsonb_build_object('body', a.body, 'outcome', a.outcome, 'at', a.created_at) order by a.created_at)
      from public.appeals a where a.user_id = auth.uid()), '[]'::jsonb),
    'notifications', (
      select to_jsonb(x) from (
        select s.notify_requests, s.notify_accepts, s.notify_matches, s.notify_live, s.notify_nights, s.notify_rooms,
               s.notify_replies, s.notify_digest, s.notify_djs, s.notify_waves, s.notify_sparks, s.notify_groups, s.notify_posts, s.notify_dms
        from public.profile_settings s where s.user_id = auth.uid()) x),
    'notification_records', private.export_notice_records(auth.uid()),
    'phones', coalesce((
      select jsonb_agg(jsonb_build_object('platform', k.platform, 'lang', k.lang, 'tz', k.tz, 'at', k.updated_at) order by k.updated_at)
      from public.push_tokens k where k.user_id = auth.uid()), '[]'::jsonb),
    'dj_page', (
      select to_jsonb(x) from (select d.slug, d.name, d.genre, d.bio, d.verified from public.djs d where d.owner_id = auth.uid()) x),
    'nights_sent', coalesce((
      select jsonb_agg(jsonb_build_object('title', e.title, 'starts_at', e.starts_at, 'published', e.is_published, 'at', e.created_at) order by e.created_at)
      from public.events e where e.created_by = auth.uid()), '[]'::jsonb),

    'tickets', coalesce((
      select jsonb_agg(jsonb_build_object(
               'event', e.slug, 'title', e.title,
               'answer', k.answer, 'at', k.answered_at)
             order by k.answered_at)
      from public.tickets k
      join public.events e on e.id = k.event_id
      where k.user_id = auth.uid()
    ), '[]'::jsonb)
  )
  where auth.uid() is not null;
$$;

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('132_alignment_fixes_people.sql', 'd12870ad72579c3a187175f1568f4f40f688c662cde4e45aff187232f64bf86d');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('132_alignment_fixes_people.sql');
  end if;
end $$;
