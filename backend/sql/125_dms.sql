-- afterhours — direct messages, the way KULA keeps them (125, after 59, 90, 109)
--
-- The person side of afterhours is made the same as KULA's (owner, 05.12.2026). For the
-- direct conversation that means (decisions K6, K7, K13 of the alignment design):
--
--   who writes          only confirmed friends, as before (promise 11): dm_start and
--                       dm_send ask are_friends and reachable on every call
--   a block             the conversation stays. Reading is for the two people in it,
--                       nothing else: both read the old lines (dm_thread), whoever blocked
--                       or was blocked. Writing is closed both ways. The one who blocked
--                       no longer sees it in dm_list; the one who was blocked still does.
--                       Every row says closed; the reason is 'you_blocked' only to the one
--                       who blocked, 'inactive' to everyone else (a block, a closed
--                       account and an ended friendship read the same), so no answer
--                       tells anyone they were blocked. The other's name and handle come
--                       only while their card is visible to you (visible_to, 57).
--   an account deleted  the conversation stays with the one who is left and closes:
--                       closed_reason 'left'. The lines of the person who left go with
--                       them (dm_messages.user_id still cascades); the other side's lines
--                       stay. dm_threads.a / b and started_by now go to null instead of
--                       taking the thread with them, so no row names the person who left
--                       (delete-account.test.mjs walks every key). When both have left the
--                       thread itself goes. a < b and unique (a, b) stay: one thread a pair.
--   the record (K13)    dm_threads: type 'DIRECT', started_by, archived_a / archived_b,
--                       left_at. dm_messages: uid (an opaque id for the outside), type
--                       ('TEXT', 'NIGHT', 'SYSTEM'; nothing writes SYSTEM yet), client_id
--                       (a retry with the same id gets the same line back, not a second
--                       one), reply_to (a line of the same thread), event_id (a NIGHT line
--                       carries the night), unsent_at / unsent_by (a line taken back keeps
--                       its place: the words go, the mark stays).
--   the calls           dm_send(thread, body, client_id, reply_to, night)
--                       dm_thread(thread, after, before)   before: the 50 lines before it
--                       dm_list() / dm_shelf()             the inbox, and the shelf apart
--                       dm_archive(thread, on)             your own shelf; it silences push
--                       dm_state(thread)                   the head of one conversation,
--                                                          also when it has no lines
--                       dm_unsay(id)                       empties the line, keeps the mark
--   kept as they were   20 lines a minute (53), the preview and the unread count made on
--                       the server, one thread a pair, the word watch that reports and
--                       does not refuse (79). Every old call works with its old arguments
--                       and still gets the columns it reads; new arguments have defaults.
--
-- Not here (other packages): the push filter (dm_archived is given for it), the report
-- copy and the staff removal (P5, see istekler/P4.md).

-- ------------------------------------------------------------ the thread

alter table public.dm_threads alter column a drop not null;
alter table public.dm_threads alter column b drop not null;
alter table public.dm_threads drop constraint if exists dm_threads_a_fkey;
alter table public.dm_threads drop constraint if exists dm_threads_b_fkey;
alter table public.dm_threads add constraint dm_threads_a_fkey foreign key (a) references public.profiles(id) on delete set null;
alter table public.dm_threads add constraint dm_threads_b_fkey foreign key (b) references public.profiles(id) on delete set null;

alter table public.dm_threads add column if not exists type       text not null default 'DIRECT';
alter table public.dm_threads add column if not exists started_by uuid;
alter table public.dm_threads add column if not exists archived_a boolean not null default false;
alter table public.dm_threads add column if not exists archived_b boolean not null default false;
alter table public.dm_threads add column if not exists left_at    timestamptz;
alter table public.dm_threads drop constraint if exists dm_threads_type_check;
alter table public.dm_threads add constraint dm_threads_type_check check (type = 'DIRECT');
alter table public.dm_threads drop constraint if exists dm_threads_started_by_fkey;
alter table public.dm_threads add constraint dm_threads_started_by_fkey foreign key (started_by) references public.profiles(id) on delete set null;

-- who opened the threads already there: the writer of the first line, when there is one
update public.dm_threads t
   set started_by = (select m.user_id from public.dm_messages m where m.thread_id = t.id order by m.id limit 1)
 where t.started_by is null and t.a is not null and t.b is not null;

-- A side that leaves: its marks go, the time is kept. Both gone: the thread goes.
create or replace function public.dm_thread_left()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and tg_when = 'BEFORE' then
    if old.a is not null and new.a is null then
      new.seen_a := 0; new.archived_a := false; new.left_at := coalesce(new.left_at, now());
    end if;
    if old.b is not null and new.b is null then
      new.seen_b := 0; new.archived_b := false; new.left_at := coalesce(new.left_at, now());
    end if;
    return new;
  end if;
  if new.a is null and new.b is null then
    delete from public.dm_threads where id = new.id;
  end if;
  return null;
end;
$$;
revoke execute on function public.dm_thread_left() from public, anon, authenticated;
drop trigger if exists dm_thread_left on public.dm_threads;
create trigger dm_thread_left before update of a, b on public.dm_threads for each row execute function public.dm_thread_left();
drop trigger if exists dm_thread_gone on public.dm_threads;
create trigger dm_thread_gone after update of a, b on public.dm_threads for each row execute function public.dm_thread_left();

-- ------------------------------------------------------------ the line

alter table public.dm_messages add column if not exists uid       uuid not null default gen_random_uuid();
alter table public.dm_messages add column if not exists type      text not null default 'TEXT';
alter table public.dm_messages add column if not exists client_id uuid;
alter table public.dm_messages add column if not exists reply_to  bigint;
alter table public.dm_messages add column if not exists event_id  uuid;
alter table public.dm_messages add column if not exists unsent_at timestamptz;
alter table public.dm_messages add column if not exists unsent_by text;
alter table public.dm_messages drop constraint if exists dm_messages_type_check;
alter table public.dm_messages add constraint dm_messages_type_check check (type in ('TEXT', 'NIGHT', 'SYSTEM'));
alter table public.dm_messages drop constraint if exists dm_messages_unsent_by_check;
alter table public.dm_messages add constraint dm_messages_unsent_by_check
  check ((unsent_at is null and unsent_by is null) or (unsent_at is not null and unsent_by in ('author', 'staff')));
alter table public.dm_messages drop constraint if exists dm_messages_event_id_fkey;
alter table public.dm_messages add constraint dm_messages_event_id_fkey foreign key (event_id) references public.events(id) on delete set null;
-- the door says 1 to 1000 (dm_send); the column holds what may come from outside, up to
-- 4000, and the empty mark of a line taken back
alter table public.dm_messages drop constraint if exists dm_messages_body_check;
alter table public.dm_messages add constraint dm_messages_body_check
  check (length(body) <= 4000 and (unsent_at is not null or length(btrim(body)) >= 1));
create unique index if not exists dm_messages_uid on public.dm_messages (uid);
create unique index if not exists dm_messages_client on public.dm_messages (user_id, client_id);

-- ------------------------------------------------------------ helpers (closed to callers)

-- why a conversation is closed for me: null (open), 'you_blocked', 'inactive', 'left'.
-- 'you_blocked' only to the one who blocked; a block the other way, a closed account and
-- an ended friendship all read 'inactive'. Writing is the same question dm_send asks.
create or replace function public.dm_closed(p_me uuid, p_other uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_other is null then 'left'
    when exists (select 1 from public.blocks k where k.blocker_id = p_me and k.blocked_id = p_other) then 'you_blocked'
    when not public.reachable(p_me, p_other) then 'inactive'
    when not public.are_friends(p_me, p_other) then 'inactive'
  end;
$$;
revoke execute on function public.dm_closed(uuid, uuid) from public, anon, authenticated;

-- is the thread on this person's shelf: the push filter (P7) asks this
create or replace function public.dm_archived(p_thread uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select case when t.a = p_user then t.archived_a when t.b = p_user then t.archived_b end
                     from public.dm_threads t where t.id = p_thread), false);
$$;
revoke execute on function public.dm_archived(uuid, uuid) from public, anon, authenticated;

-- ------------------------------------------------------------ dm_start (59)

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
  if other is null or other = me then raise exception 'no such person'; end if;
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
revoke execute on function public.dm_start(text) from public, anon;
grant execute on function public.dm_start(text) to authenticated;

-- ------------------------------------------------------------ dm_send (59)

drop function if exists public.dm_send(uuid, text);
create or replace function public.dm_send(
  p_thread    uuid,
  p_body      text,
  p_client_id uuid   default null,
  p_reply_to  bigint default null,
  p_night     text   default null
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  me    uuid := public.assert_member();
  other uuid;
  r     bigint;
  ev    uuid;
  rt    bigint;
begin
  if public.is_guest() then raise exception 'sign up to write to someone'; end if;
  other := public.dm_other(p_thread, me);
  if other is null then raise exception 'no such conversation'; end if;
  -- the same line again (a retry after a lost answer): the line already written
  if p_client_id is not null then
    select m.id into r from public.dm_messages m where m.user_id = me and m.client_id = p_client_id;
    if r is not null then
      if not exists (select 1 from public.dm_messages m where m.id = r and m.thread_id = p_thread) then
        raise exception 'no such conversation';
      end if;
      return r;
    end if;
  end if;
  if not public.are_friends(me, other) or not public.reachable(me, other) then raise exception 'no such conversation'; end if;
  if length(btrim(coalesce(p_body, ''))) not between 1 and 1000 then raise exception '1 to 1000 characters'; end if;
  if p_reply_to is not null then
    select m.id into rt from public.dm_messages m
     where m.id = p_reply_to and m.thread_id = p_thread and m.unsent_at is null;
    if rt is null then raise exception 'no such message'; end if;
  end if;
  if p_night is not null then
    select e.id into ev from public.events e where e.slug = btrim(p_night) and e.is_published;
    if ev is null then raise exception 'no such night'; end if;
  end if;
  insert into public.dm_messages (thread_id, user_id, body, client_id, reply_to, event_id, type)
  values (p_thread, me, btrim(p_body), p_client_id, rt, ev, case when ev is null then 'TEXT' else 'NIGHT' end)
  on conflict (user_id, client_id) do nothing
  returning id into r;
  if r is null then
    -- the same client id arrived twice at once: the other call wrote it
    select m.id into r from public.dm_messages m where m.user_id = me and m.client_id = p_client_id;
    return r;
  end if;
  update public.dm_threads set last_at = now() where id = p_thread;
  -- a thread on the other's shelf is silent (KULA: the shelf takes push away)
  if not public.dm_archived(p_thread, other)
     and to_regprocedure('public.push_enqueue(uuid, text, text, jsonb)') is not null then
    perform public.push_enqueue(other, 'dm', format('dm:%s', r),
      jsonb_build_object('name', public.push_name(me), 'url', '/dm/' || p_thread));
  end if;
  return r;
end;
$$;
revoke execute on function public.dm_send(uuid, text, uuid, bigint, text) from public, anon;
grant execute on function public.dm_send(uuid, text, uuid, bigint, text) to authenticated;

-- ------------------------------------------------------------ dm_unsay (59)

-- Your own line, taken back: the words and the night go, the line keeps its place with
-- unsent set, so the other sees that something was said and taken back. In a closed
-- conversation nothing is written, this neither: what was said stays as it was.
create or replace function public.dm_unsay(p_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me    uuid := public.assert_member();
  th    uuid;
begin
  select m.thread_id into th from public.dm_messages m where m.id = p_id and m.user_id = me and m.unsent_at is null;
  if th is null then return; end if;
  if public.dm_closed(me, public.dm_other(th, me)) is not null then raise exception 'no such conversation'; end if;
  update public.dm_messages
     set body = '', event_id = null, unsent_at = now(), unsent_by = 'author'
   where id = p_id;
end;
$$;
revoke execute on function public.dm_unsay(bigint) from public, anon;
grant execute on function public.dm_unsay(bigint) to authenticated;

-- ------------------------------------------------------------ dm_archive (new)

create or replace function public.dm_archive(p_thread uuid, p_on boolean default true)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.assert_member();
begin
  update public.dm_threads
     set archived_a = case when a = me then coalesce(p_on, true) else archived_a end,
         archived_b = case when b = me then coalesce(p_on, true) else archived_b end
   where id = p_thread and me in (a, b);
  if not found then raise exception 'no such conversation'; end if;
end;
$$;
revoke execute on function public.dm_archive(uuid, boolean) from public, anon;
grant execute on function public.dm_archive(uuid, boolean) to authenticated;

-- ------------------------------------------------------------ dm_thread (109)

-- The lines of a conversation you are in, oldest first. after = 0 and no before: the
-- last 80, as before. after > 0: up to 500 after it (the page polling for new lines).
-- before: the 50 before it (scrolling back), and after then is a floor.
drop function if exists public.dm_thread(uuid, bigint);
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
    select m.id, m.user_id,
           case when m.user_id = me then mine_n else his_n end,
           m.body, m.created_at, m.user_id = me,
           m.uid, m.user_id,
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
    where m.thread_id = p_thread
      and m.id > coalesce(p_after, 0)
      and (p_before is null or m.id < p_before)
    order by m.id desc
    limit case when p_before is not null then 50 when coalesce(p_after, 0) = 0 then 80 else 500 end
  ) last order by last.id;
end;
$$;
revoke execute on function public.dm_thread(uuid, bigint, bigint) from public, anon;
grant execute on function public.dm_thread(uuid, bigint, bigint) to authenticated;

-- ------------------------------------------------------------ dm_list (90), dm_shelf (new)

-- Your conversations, newest first: dm_list the inbox, dm_shelf what you shelved
-- (dm_archive). A conversation with someone you blocked is in neither. The last line
-- and the unread count leave out lines taken back, as when they were deleted. dm_list
-- keeps its old call, no arguments: a second overload would make the old call ambiguous
-- the day 90 is run again.
create or replace function public.dm_rows(p_me uuid, p_archived boolean)
returns table (
  id            uuid,
  other_id      uuid,
  handle        text,
  name          text,
  last_body     text,
  last_mine     boolean,
  last_id       bigint,
  last_at       timestamptz,
  unread        int,
  type          text,
  created_at    timestamptz,
  updated_at    timestamptz,
  last_message  text,
  unread_by_me  boolean,
  archived      boolean,
  started_by_me boolean,
  closed        boolean,
  closed_reason text,
  can_write     boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select x.id,
         case when x.shown then x.other end,
         case when x.shown then o.handle end,
         case when x.shown then coalesce(o.display_name, o.handle) end,
         l.body, l.user_id = p_me, l.id, x.last_at,
         x.unread,
         x.type, x.created_at, x.last_at, l.body, x.unread > 0,
         x.archived, x.started_by is not distinct from p_me,
         x.why is not null, x.why, x.why is null
  from (
    select t.id, t.type, t.created_at, t.last_at, t.started_by,
           y.other, y.why,
           y.other is not null and public.visible_to(p_me, y.other) as shown,
           case when t.a = p_me then t.archived_a else t.archived_b end as archived,
           (select count(*)::int from public.dm_messages u
             where u.thread_id = t.id and u.user_id <> p_me and u.unsent_at is null
               and u.id > case when t.a = p_me then t.seen_a else t.seen_b end) as unread
    from public.dm_threads t
    cross join lateral (select case when t.a = p_me then t.b else t.a end as other) z
    cross join lateral (select z.other, public.dm_closed(p_me, z.other) as why) y
    where p_me in (t.a, t.b)
  ) x
  left join public.profiles o on o.id = x.other
  left join lateral (select m.id, m.body, m.user_id from public.dm_messages m
                      where m.thread_id = x.id and m.unsent_at is null
                      order by m.id desc limit 1) l on true
  where x.why is distinct from 'you_blocked'
    and x.archived = p_archived
  order by x.last_at desc;
$$;
revoke execute on function public.dm_rows(uuid, boolean) from public, anon, authenticated;

drop function if exists public.dm_list();
drop function if exists public.dm_list(boolean);
create or replace function public.dm_list()
returns table (
  id            uuid,
  other_id      uuid,
  handle        text,
  name          text,
  last_body     text,
  last_mine     boolean,
  last_id       bigint,
  last_at       timestamptz,
  unread        int,
  type          text,
  created_at    timestamptz,
  updated_at    timestamptz,
  last_message  text,
  unread_by_me  boolean,
  archived      boolean,
  started_by_me boolean,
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
  me uuid := public.assert_member();
begin
  return query select * from public.dm_rows(me, false);
end;
$$;
revoke execute on function public.dm_list() from public, anon;
grant execute on function public.dm_list() to authenticated;

drop function if exists public.dm_shelf();
create or replace function public.dm_shelf()
returns table (
  id            uuid,
  other_id      uuid,
  handle        text,
  name          text,
  last_body     text,
  last_mine     boolean,
  last_id       bigint,
  last_at       timestamptz,
  unread        int,
  type          text,
  created_at    timestamptz,
  updated_at    timestamptz,
  last_message  text,
  unread_by_me  boolean,
  archived      boolean,
  started_by_me boolean,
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
  me uuid := public.assert_member();
begin
  return query select * from public.dm_rows(me, true);
end;
$$;
revoke execute on function public.dm_shelf() from public, anon;
grant execute on function public.dm_shelf() to authenticated;

-- ------------------------------------------------------------ dm_state (new)

-- The head of one conversation, the same columns as a row of dm_list: the page of a
-- thread with no lines yet, or one the one who blocked opens from elsewhere.
create or replace function public.dm_state(p_thread uuid)
returns table (
  id            uuid,
  other_id      uuid,
  handle        text,
  name          text,
  type          text,
  created_at    timestamptz,
  updated_at    timestamptz,
  archived      boolean,
  started_by_me boolean,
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
  me    uuid := public.assert_member();
  other uuid;
  why   text;
  shown boolean;
begin
  if not exists (select 1 from public.dm_threads t where t.id = p_thread and me in (t.a, t.b)) then
    raise exception 'no such conversation';
  end if;
  other := public.dm_other(p_thread, me);
  why   := public.dm_closed(me, other);
  shown := other is not null and public.visible_to(me, other);
  return query
  select t.id,
         case when shown then other end,
         case when shown then o.handle end,
         case when shown then coalesce(o.display_name, o.handle) end,
         t.type, t.created_at, t.last_at,
         case when t.a = me then t.archived_a else t.archived_b end,
         t.started_by is not distinct from me,
         why is not null, why, why is null
  from public.dm_threads t
  left join public.profiles o on o.id = other
  where t.id = p_thread;
end;
$$;
revoke execute on function public.dm_state(uuid) from public, anon;
grant execute on function public.dm_state(uuid) to authenticated;

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('125_dms.sql', '458b94ab946508905dece48e79310a49f6b464f8470b9ce329d437bea6322cba');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('125_dms.sql');
  end if;
end $$;
