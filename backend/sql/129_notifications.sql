-- afterhours — the bell: a record a member reads, under every push (129, after 26, 53, 57)
--
-- Until now there was only the push outbox, which nobody reads, and the narrow notices
-- of 53 (what the staff did to your things). The sister app (KULA) works the other way
-- round, and so does this file from here on: an event writes a record the person can
-- read in a list, and the push rides on top of it as a courtesy (design K11). A record
-- lands whether or not a push goes: a switch that is off, quiet hours or the daily cap
-- stop the push, never the record.
--
--   notice_ok(user, from)   the one sieve. A record or a push reaches a person only when
--                           the person is there (a profile, not closed, not leaving, not
--                           a guest session) and, when someone caused it, that someone is
--                           there too and no block stands between the two, either way
--                           (reachable, 57). Every writer below and every push of 130 asks
--                           it; nothing asks on its own any more.
--   push_name(viewer, who)  the name a viewer may be shown: the display name, else the
--                           handle, cleaned (no direction marks, no line breaks, nothing
--                           made only of invisible letters, at most 150 bytes) — and only
--                           when the viewer can see that person (visible_to, or a request
--                           pending between the two, as friends_list shows it). Else null,
--                           and the words say "someone" in the language of the reader.
--   notifications           one row per thing that happened to you: the kind, who did it
--                           (actor_id; null = the service itself), where a tap goes (dest_kind +
--                           dest_id, always written here, never by a client), read or not.
--                           The record carries no words of a member: the app makes the
--                           sentence from the kind. Its ids come from the sequence of
--                           notices, so the two lists can be read as one.
--   the events              friend_request, friend_accepted (the person); match (a friend
--                           keeps or answers in for a night you keep); reply (an answer to
--                           your comment: ONE record per night until you read it — later
--                           replies only count up, as KULA's thread run); spark, spark_in;
--                           night_changed; report_new (to every staff member, one per
--                           report, no reporter named; the push stays the hourly count).
--                           The triggers that write them are those of 130.
--   my_notifications(n)     the last 50 (n at most 50), read ones too, newest first; the
--                           notices of 53 among them (their read is their seen_at). A row
--                           from across a block or from a closed account is held back
--                           (kept, not shown) until that is lifted.
--   notification_read(id), notifications_read_all(), notification_delete(id), my_unread()
--                           your own rows only; someone else's id is simply "not found".
--   notice(user, kind, data, from)  53's notice with an optional sender: given, the sieve
--                           asks first (D-035). The three-argument notice stays as it was.
--   my_notices(), notices_seen()  untouched: the app in the stores keeps reading them.
--
-- What goes away with what: a withdrawn or refused request takes its unread record and
-- its unsent push with it; a reply that is deleted or hidden leaves the run (a run with
-- nothing left goes, and its unsent push with it, F-041); a deleted person leaves no id
-- and no name in anyone's records (130, design K7). Records older than 90 days go with
-- notice_prune() — the nightly retention job calls it (see the request of P7).

-- ------------------------------------------------------------ the one sieve

create or replace function public.notice_ok(p_user uuid, p_from uuid default null)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user is not null
     -- the person is there: not closed, not leaving, let in (the status words of KULA, when present)
     and exists (select 1 from public.profiles p
                  where p.id = p_user and p.banned_at is null
                    and coalesce(to_jsonb(p) ->> 'status', 'ACTIVE') = 'ACTIVE'
                    and coalesce(to_jsonb(p) ->> 'host_status', 'APPROVED') = 'APPROVED')
     -- a guest session holds no bell and no phone
     and not exists (select 1 from auth.users u where u.id = p_user and u.is_anonymous)
     and (p_from is null or (
           p_from <> p_user
           and exists (select 1 from public.profiles p
                        where p.id = p_from and p.banned_at is null
                          and coalesce(to_jsonb(p) ->> 'status', 'ACTIVE') = 'ACTIVE')
           -- no block either way (and the sender not banned)
           and public.reachable(p_user, p_from)));
$$;
revoke execute on function public.notice_ok(uuid, uuid) from public, anon, authenticated;

-- ------------------------------------------------------------ the name

-- A name as it may stand in a sentence: no direction marks, no line breaks, not made of
-- invisible letters only, at most 150 bytes. null when nothing is left.
create or replace function public.push_clean_name(p_name text)
returns text
language plpgsql
immutable
as $$
declare
  s text := p_name;
begin
  if s is null then
    return null;
  end if;
  s := regexp_replace(s, '[‪-‮⁦-⁩‎‏؜]', '', 'g');
  s := regexp_replace(s, '[\r\n\t\u000B\u000C\u0085  ]+', ' ', 'g');
  s := btrim(regexp_replace(s, '\s+', ' ', 'g'));
  if regexp_replace(s, '[\s ­͏ᅟᅠ឴឵᠎​-‍⁠-⁤　ㅤ﻿ﾠ]', '', 'g') = '' then
    return null;
  end if;
  while octet_length(s) > 150 loop
    s := left(s, length(s) - 1);
  end loop;
  return btrim(s);
end;
$$;

-- The name a viewer may be shown, read now (never a copy written earlier).
create or replace function public.push_name(p_viewer uuid, p_actor uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.push_clean_name(p.display_name), public.push_clean_name(p.handle))
  from public.profiles p
  where p.id = p_actor and p_viewer is not null
    and coalesce(to_jsonb(p) ->> 'status', 'ACTIVE') = 'ACTIVE'
    and (public.visible_to(p_viewer, p_actor)
         or (public.reachable(p_viewer, p_actor)
             and exists (select 1 from public.friendships f
                          where (f.requester_id = p_actor and f.addressee_id = p_viewer)
                             or (f.requester_id = p_viewer and f.addressee_id = p_actor))));
$$;
revoke execute on function public.push_name(uuid, uuid) from public, anon, authenticated;

-- ------------------------------------------------------------ the record

create table if not exists public.notifications (
  -- the sequence of notices (53): one id space for the two lists
  id          bigint primary key default nextval('public.notices_id_seq'),
  user_id     uuid not null references public.profiles on delete cascade,
  -- who caused it; null = the service. A deleted person takes their records with them.
  actor_id    uuid references public.profiles on delete cascade,
  kind        text not null,
  -- the same thing is never written twice
  key         text unique,
  -- no words of a member: counts and codes only
  data        jsonb not null default '{}',
  dest_kind   text,
  dest_id     text,
  event_id    uuid references public.events on delete cascade,
  spark_id    uuid references public.sparks on delete cascade,
  comment_id  uuid references public.comments on delete set null,
  report_id   bigint references public.reports on delete cascade,
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'friend_request', 'friend_accepted', 'match', 'reply', 'spark', 'spark_in', 'night_changed', 'report_new'));
alter table public.notifications drop constraint if exists notifications_dest_check;
alter table public.notifications add constraint notifications_dest_check check (
  dest_kind is null or dest_kind in ('person', 'night', 'spark', 'report', 'account'));
create index if not exists notifications_user on public.notifications (user_id, created_at desc);
create index if not exists notifications_unread on public.notifications (user_id) where read_at is null;
create index if not exists notifications_actor on public.notifications (actor_id) where actor_id is not null;
create index if not exists notifications_event on public.notifications (event_id) where event_id is not null;
create index if not exists notifications_spark on public.notifications (spark_id) where spark_id is not null;
create index if not exists notifications_comment on public.notifications (comment_id) where comment_id is not null;
create index if not exists notifications_report on public.notifications (report_id) where report_id is not null;
create index if not exists notifications_run on public.notifications (user_id, event_id) where kind = 'reply' and read_at is null;

-- Nobody reads or writes it directly; the functions below do.
alter table public.notifications enable row level security;
revoke all on public.notifications from public, anon, authenticated;

-- Writes one record when the sieve lets it through. Returns its id, or null (sieved out,
-- or already there). Words of a member are dropped whatever the caller passes.
create or replace function public.notice_put(
  p_user       uuid,
  p_from       uuid,
  p_kind       text,
  p_key        text,
  p_dest_kind  text,
  p_dest_id    text,
  p_data       jsonb  default '{}'::jsonb,
  p_event      uuid   default null,
  p_spark      uuid   default null,
  p_comment    uuid   default null,
  p_report     bigint default null
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  r bigint;
begin
  if not public.notice_ok(p_user, p_from) then
    return null;
  end if;
  insert into public.notifications (user_id, actor_id, kind, key, data, dest_kind, dest_id,
                                    event_id, spark_id, comment_id, report_id)
  values (p_user, p_from, p_kind, p_key,
          coalesce(p_data, '{}'::jsonb) - 'text' - 'title' - 'body' - 'name' - 'line' - 'via',
          p_dest_kind, p_dest_id, p_event, p_spark, p_comment, p_report)
  on conflict (key) do nothing
  returning id into r;
  return r;
end;
$$;
revoke execute on function public.notice_put(uuid, uuid, text, text, text, text, jsonb, uuid, uuid, uuid, bigint)
  from public, anon, authenticated;

-- 53's notice with a sender: given, the sieve asks first (D-035). The three-argument
-- form stays exactly as it was for every caller that has none.
create or replace function public.notice(p_user uuid, p_kind text, p_data jsonb, p_from uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_from is not null and not public.notice_ok(p_user, p_from) then
    return;
  end if;
  perform public.notice(p_user, p_kind, p_data);
end;
$$;
revoke all on function public.notice(uuid, text, jsonb, uuid) from public, anon, authenticated;

-- Where a tap goes, worked out when the list is read (a night may have a new slug).
create or replace function public.notice_url(p_kind text, p_dest_kind text, p_dest_id text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case p_dest_kind
    when 'person'  then '/friend/' || p_dest_id
    when 'night'   then (select '/night/' || e.slug from public.events e where e.id::text = p_dest_id)
    when 'spark'   then case when p_kind = 'spark_in' then '/account'
                             else (select format('/spark/%s?invite=%s', s.kind, s.id) from public.sparks s
                                    where s.id::text = p_dest_id) end
    when 'report'  then '/panel'
    when 'account' then '/account'
  end;
$$;
revoke execute on function public.notice_url(text, text, text) from public, anon, authenticated;

-- ------------------------------------------------------------ reading your own

-- The last 50 (p_limit, at most 50), read ones too, newest first; the notices of 53
-- among them. Who did it is named only when you can see that person now; a stranger you
-- cannot see leaves the row nameless and without a way to the person. A row from someone
-- across a block (either way) or from a closed account is not shown at all, and not
-- counted, until that is lifted (P3's request, B-062).
create or replace function public.my_notifications(p_limit int default 50)
returns table (
  id          bigint,
  kind        text,
  actor_id    uuid,
  actor_name  text,
  data        jsonb,
  dest_kind   text,
  dest_id     text,
  url         text,
  created_at  timestamptz,
  read_at     timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  me  uuid := public.assert_member();
  lim int  := least(greatest(coalesce(p_limit, 50), 1), 50);
begin
  return query
  select x.id, x.kind, x.actor_id, x.actor_name, x.data, x.dest_kind, x.dest_id, x.url, x.created_at, x.read_at
  from (
    select n.id, n.kind,
           case when nm.name is not null then n.actor_id end as actor_id,
           nm.name as actor_name,
           n.data - 'a' - 'c' as data,
           case when n.dest_kind = 'person' and nm.name is null then null else n.dest_kind end as dest_kind,
           case when n.dest_kind = 'person' and nm.name is null then null else n.dest_id end as dest_id,
           case when n.dest_kind = 'person' and nm.name is null then null
                else public.notice_url(n.kind, n.dest_kind, n.dest_id) end as url,
           n.created_at, n.read_at
    from public.notifications n
    left join lateral (select public.push_name(me, n.actor_id) as name) nm on true
    where n.user_id = me
      -- across a block or from a closed account the row is not shown; it is kept, and
      -- comes back when the block or the closing is lifted
      and (n.actor_id is null or public.reachable(me, n.actor_id))
    union all
    select o.id, o.kind, null::uuid, null::text, o.data, null::text, null::text, null::text, o.created_at, o.seen_at
    from public.notices o
    where o.user_id = me
  ) x
  order by x.created_at desc, x.id desc
  limit lim;
end;
$$;

-- One row read. false: no such row of yours (the same answer for someone else's).
create or replace function public.notification_read(p_id bigint)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.assert_member();
begin
  update public.notifications set read_at = coalesce(read_at, now()) where id = p_id and user_id = me;
  if found then
    return true;
  end if;
  update public.notices set seen_at = coalesce(seen_at, now()) where id = p_id and user_id = me;
  return found;
end;
$$;

-- Everything unread, read. Returns how many.
create or replace function public.notifications_read_all()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.assert_member();
  a  int;
  b  int;
begin
  update public.notifications set read_at = now() where user_id = me and read_at is null;
  get diagnostics a = row_count;
  update public.notices set seen_at = now() where user_id = me and seen_at is null;
  get diagnostics b = row_count;
  return a + b;
end;
$$;

-- One row of yours gone from the list.
create or replace function public.notification_delete(p_id bigint)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.assert_member();
begin
  delete from public.notifications where id = p_id and user_id = me;
  if found then
    return true;
  end if;
  delete from public.notices where id = p_id and user_id = me;
  return found;
end;
$$;

-- The two numbers of a badge: unread records (and notices), and unread messages as the
-- inbox counts them (dm_list, whoever shapes it).
create or replace function public.my_unread()
returns table (notifications int, dms int)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  me uuid := public.assert_member();
  n  int;
  d  int := 0;
begin
  n := (select count(*)::int from public.notifications x where x.user_id = me and x.read_at is null
          and (x.actor_id is null or public.reachable(me, x.actor_id)))
     + (select count(*)::int from public.notices o where o.user_id = me and o.seen_at is null);
  begin
    execute 'select coalesce(sum(l.unread), 0)::int from public.dm_list() l' into d;
  exception when others then
    d := 0;
  end;
  return query select n, d;
end;
$$;

revoke execute on function public.my_notifications(int)       from public, anon;
revoke execute on function public.notification_read(bigint)   from public, anon;
revoke execute on function public.notifications_read_all()    from public, anon;
revoke execute on function public.notification_delete(bigint) from public, anon;
revoke execute on function public.my_unread()                 from public, anon;
grant execute on function public.my_notifications(int)        to authenticated;
grant execute on function public.notification_read(bigint)    to authenticated;
grant execute on function public.notifications_read_all()     to authenticated;
grant execute on function public.notification_delete(bigint)  to authenticated;
grant execute on function public.my_unread()                  to authenticated;

-- ------------------------------------------------------------ what goes away with what

-- A reply run counts its comments (data.c) and who wrote them (data.a, side by side).
-- A comment that goes, or a person who goes, leaves the run; a run with nothing left
-- goes, and its unsent push with it (the outbox row hangs on the record, 130).
create or replace function public.notice_run_prune(p_comment uuid, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r  record;
  kc jsonb;
  ka jsonb;
begin
  for r in
    select n.id, n.data from public.notifications n
    where n.kind = 'reply'
      and ((p_comment is not null and n.data -> 'c' ? p_comment::text)
        or (p_actor is not null and n.data -> 'a' ? p_actor::text))
    for update
  loop
    select coalesce(jsonb_agg(x.c order by x.i), '[]'::jsonb), coalesce(jsonb_agg(x.a order by x.i), '[]'::jsonb)
      into kc, ka
    from (
      select e.value as c, e.i, coalesce(r.data -> 'a' -> (e.i::int - 1), 'null'::jsonb) as a
      from jsonb_array_elements(coalesce(r.data -> 'c', '[]'::jsonb)) with ordinality as e(value, i)
    ) x
    where (p_comment is null or x.c <> to_jsonb(p_comment::text))
      and (p_actor is null or x.a <> to_jsonb(p_actor::text));
    if jsonb_array_length(kc) = 0 then
      delete from public.notifications where id = r.id;
    else
      update public.notifications
         set data = r.data || jsonb_build_object('c', kc, 'a', ka, 'n', jsonb_array_length(kc)),
             comment_id = (kc ->> -1)::uuid,
             actor_id = (ka ->> -1)::uuid
       where id = r.id;
    end if;
  end loop;
end;
$$;
revoke execute on function public.notice_run_prune(uuid, uuid) from public, anon, authenticated;

-- A reply deleted, hidden or taken away (128's removed_at, read by name so this file
-- does not need it): out of the runs, and its unsent push out of the queue (F-041).
create or replace function public.notice_comment_gone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    if not ((new.is_hidden and not old.is_hidden)
            or ((to_jsonb(new) ->> 'removed_at') is not null and (to_jsonb(old) ->> 'removed_at') is null)) then
      return new;
    end if;
  end if;
  delete from public.push_outbox where sent_at is null and key = 'reply:' || old.id::text;
  perform public.notice_run_prune(old.id, null);
  return coalesce(new, old);
exception when others then
  raise warning 'notice skipped: %', sqlerrm;
  return coalesce(new, old);
end;
$$;
drop trigger if exists notice_comment_gone on public.comments;
create trigger notice_comment_gone
  after delete or update on public.comments
  for each row execute function public.notice_comment_gone();

-- A request taken back or refused (the row is deleted): its unread record and its
-- unsent push go too (G-020). A read record stays, as any history does.
create or replace function public.notice_friendship_gone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status = 'pending' then
    delete from public.notifications
     where kind = 'friend_request' and user_id = old.addressee_id and actor_id = old.requester_id and read_at is null;
    delete from public.push_outbox
     where kind = 'friend_request' and sent_at is null
       and key like format('request:%s:%s:', old.requester_id, old.addressee_id) || '%';
  end if;
  return old;
exception when others then
  raise warning 'notice skipped: %', sqlerrm;
  return old;
end;
$$;
drop trigger if exists notice_friendship_gone on public.friendships;
create trigger notice_friendship_gone
  after delete on public.friendships
  for each row execute function public.notice_friendship_gone();

-- ------------------------------------------------------------ reports, for the staff

-- One record per report for every staff member (not the one who reported): the kind of
-- thing reported, nobody named (G-029). The push stays the hourly count (staff_ping, 54).
-- Only the columns reports has had since 51 are read.
create or replace function public.notice_on_report()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  s record;
begin
  for s in
    select p.id from public.profiles p
    where (p.is_admin or p.account_type = 'community_manager') and p.banned_at is null
      and p.id is distinct from new.reporter_id
  loop
    perform public.notice_put(s.id, null, 'report_new', format('report:%s:%s', new.id, s.id),
      'report', new.id::text, jsonb_build_object('type', new.kind), null, null, null, new.id);
  end loop;
  return new;
exception when others then
  raise warning 'notice skipped: %', sqlerrm;
  return new;
end;
$$;
drop trigger if exists notice_report on public.reports;
create trigger notice_report
  after insert on public.reports
  for each row execute function public.notice_on_report();

-- ------------------------------------------------------------ keeping

-- Records older than 90 days go, read or not (the period of the privacy notice, as for
-- notices). Returns how many, for the log of the nightly job.
create or replace function public.notice_prune()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  delete from public.notifications where created_at < now() - interval '90 days';
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.notice_prune() from public, anon, authenticated;

-- every trigger function is for the triggers only
revoke execute on function public.notice_comment_gone()    from public, anon, authenticated;
revoke execute on function public.notice_friendship_gone() from public, anon, authenticated;
revoke execute on function public.notice_on_report()       from public, anon, authenticated;

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('129_notifications.sql', 'e32ce4df2f8ce0e13a89cb370c9bbd639d69fa4760cea89d15adcee76ff73807');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('129_notifications.sql');
  end if;
end $$;
