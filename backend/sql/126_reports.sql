-- afterhours — a report as the sister app keeps one, and what a member sends in (126)
--
-- Alignment with the sister app (KULA), people side, packet P5 (design K3, K7, K10). The
-- sister app keeps a report the cleaner way: a closed list of reasons, four states, one row
-- per report, the thing named by type, id, context and owner, and a copy of the evidence.
-- afterhours keeps the human side the better way (the reporter and the owner hear, the
-- objection, the person file, the backlog alarm, retention, the word watch). This file
-- moves the record to the sister app’s shape and keeps every one of those working; the
-- staff side (the one decision gate, the audit, the ban) is 127.
--
-- reports, new columns beside the old ones (kind, target, reason, handled, snapshot stay):
--   type              USER / ITEM / COMMENT / MESSAGE (profile → USER; spark, group → ITEM;
--                     comment, post_comment → COMMENT; dm_message, room_post, group_message
--                     → MESSAGE). kind stays as the afterhours sub-kind.
--   target_id         the id of the thing (= target; the sister app’s name for it)
--   context_id        where it lives: the night of a comment or room line, the thread of a
--                     direct message, the post of a post comment, the group of a group line
--   parent_id         the comment a reply answers; the message a message quotes (when the
--                     message table has a reply_to column)
--   target_owner_id   who wrote it (an index, so the person file reads it straight)
--   target_name       "Comment by x", the spark title, the member’s name (≤160)
--   reason            now the closed list of seven, written as the sister app writes them,
--                     plus "filter" for the word watch (79). An older app sends free words:
--                     they become the details and the reason "Other".
--   details           ≤2000, the reporter’s own words
--   evidence          the copy, in the sister app’s field names (excerpt, authorName,
--                     displayName, bio, photoURL, title, parentItemId, parentItemTitle, chatId,
--                     chatType, messageType, parentMessageId); text ≤1500. snapshot (84) is
--                     still written and still read, its text now ≤1500 too.
--   status            PENDING / IN_REVIEW / RESOLVED / DISMISSED. handled stays a real
--                     column and follows it (closed = handled), so every older reader and
--                     the retention (94) and the backlog (93) keep working. A closed report
--                     never opens again: RESOLVED and DISMISSED are final, and handled cannot
--                     go back to false.
--   resolution        {action, note, guardianId, outcome}, resolved_at, resolved_by (127)
--   updated_at, processing_action / processing_by / processing_at (the decision lock, 127),
--   last_action_error (a decision that failed, 127)
--
-- One open report per reporter and thing, not one ever: the old unique (reporter, kind,
-- target) goes, a unique index on the open ones takes its place. A second report on the
-- same thing while the first is open is refused ("already reported"); once the first is
-- closed, a new report is a new row and the old one keeps its history.
--
--   report(kind, target, reason, details default null) → the new report id
--                     The call of today keeps working with its three arguments. The door:
--                     an account (not a guest), not closed. The reporter must be able to
--                     see the thing, on every kind (report_author below); an own thing is
--                     refused ("that is yours"); a profile whose owner blocked the reporter
--                     is "nothing to report", as a thing that is not there (D-044). Ten an
--                     hour (the sister app’s number, through read_rate of 107) and thirty a
--                     day (as before).
--   report_hides      what a member reported is hidden from them for good, whatever the
--                     staff decide (design K10; the sister app does it for posts). Every
--                     kind but a profile (a profile is blocked, not hidden).
--   hidden_by_report(kind, id)
--                     true when the caller reported that thing. The readers ask it; they
--                     belong to other packets (istekler/P5.md says which reader adds what).
--
-- A deleted account (design K7, H-026): reports the person made go, as in the sister app
-- (the word watch’s own rows are about the person, not by them, and stay); reports about
-- the person stay, with the name, handle and id scraped from the copy and a mark that the
-- account was deleted; a profile report’s target (the person’s id) becomes gone:<report>.
-- A trigger on profiles does it, before the row goes (and when a deletion marks the person
-- DELETED first). The guard_banned trigger (52) leaves this table: report() asks the door
-- itself, the table is closed to every browser role, and the guard made a closed account’s
-- deletion fail on the foreign key that empties its reporter_id.
--
-- Asked by the other packets and done here with their columns read through to_jsonb, so the
-- file works with or without them: a direct message taken back (125 unsent_at) and a comment
-- left as a placeholder (128 removed_at) cannot be reported; a message report’s copy names
-- its thread (chat_id).
--
-- What a member sends besides a report (design K10, H-041, H-042, E-076, E-080, E-082, E-083):
--   feedback          status NEW / SEEN / DONE beside handled (DONE = handled), screen,
--                     build, platform from closed lists; five a day for a signed-in writer
--                     (the signed-out form keeps its sixty an hour for everyone); goes with
--                     the account; a DONE note is pruned a year after it was written.
--   feedback_mark(id, status)   the admin sets the state
--   log_error         as 51, and ten a day per signed-in person (the hundred an hour for
--                     everyone stays).
--
-- Not done here, on purpose: refusing the heaviest patterns on the server (E-032, question
-- 5) and the shape of the error log (E-085, question 6), as the owner decided for this round.

-- ------------------------------------------------------------ the record

alter table public.reports add column if not exists type              text;
alter table public.reports add column if not exists target_id         text;
alter table public.reports add column if not exists context_id        text;
alter table public.reports add column if not exists parent_id         text;
alter table public.reports add column if not exists target_owner_id   uuid references public.profiles (id) on delete set null;
alter table public.reports add column if not exists target_name       text;
alter table public.reports add column if not exists details           text;
alter table public.reports add column if not exists evidence          jsonb;
alter table public.reports add column if not exists status            text not null default 'PENDING';
alter table public.reports add column if not exists resolution        jsonb;
alter table public.reports add column if not exists resolved_at       timestamptz;
alter table public.reports add column if not exists resolved_by       uuid references public.profiles (id) on delete set null;
alter table public.reports add column if not exists updated_at        timestamptz not null default now();
alter table public.reports add column if not exists processing_action text;
alter table public.reports add column if not exists processing_by     uuid references public.profiles (id) on delete set null;
alter table public.reports add column if not exists processing_at     timestamptz;
alter table public.reports add column if not exists last_action_error text;

alter table public.reports drop constraint if exists reports_type_known;
alter table public.reports add constraint reports_type_known
  check (type is null or type in ('USER', 'ITEM', 'COMMENT', 'MESSAGE'));
alter table public.reports drop constraint if exists reports_status_known;
alter table public.reports add constraint reports_status_known
  check (status in ('PENDING', 'IN_REVIEW', 'RESOLVED', 'DISMISSED'));
alter table public.reports drop constraint if exists reports_details_length;
alter table public.reports add constraint reports_details_length check (details is null or length(details) <= 2000);
alter table public.reports drop constraint if exists reports_target_name_length;
alter table public.reports add constraint reports_target_name_length check (target_name is null or length(target_name) <= 160);
alter table public.reports drop constraint if exists reports_error_length;
alter table public.reports add constraint reports_error_length check (last_action_error is null or length(last_action_error) <= 500);

-- The seven reasons, letter for letter as the sister app writes them.
create or replace function public.report_reasons()
returns text[]
language sql
immutable
as $$
  select array['Spam or fake content', 'Harassment or bullying', 'Hate speech or discrimination',
               'Inappropriate or offensive content', 'Scam or fraud', 'Impersonation', 'Other'];
$$;
grant execute on function public.report_reasons() to anon, authenticated;

-- One of the seven, whatever its case; null when the words are not one of them.
create or replace function public.report_reason(p_text text)
returns text
language sql
immutable
as $$
  select r from unnest(public.report_reasons()) r where lower(r) = lower(btrim(coalesce(p_text, ''))) limit 1;
$$;
revoke execute on function public.report_reason(text) from public, anon, authenticated;

create or replace function public.report_type(p_kind text)
returns text
language sql
immutable
as $$
  select case p_kind
    when 'profile'       then 'USER'
    when 'spark'         then 'ITEM'
    when 'group'         then 'ITEM'
    when 'comment'       then 'COMMENT'
    when 'post_comment'  then 'COMMENT'
    when 'dm_message'    then 'MESSAGE'
    when 'room_post'     then 'MESSAGE'
    when 'group_message' then 'MESSAGE'
  end;
$$;
revoke execute on function public.report_type(text) from public, anon, authenticated;

-- What the staff read as the reason, in one line (staff_reports keeps its reasons[]):
-- the free words of an older app read as before, the word watch as "filter: word".
create or replace function public.report_reason_text(p_reason text, p_details text)
returns text
language sql
immutable
as $$
  select case
    when p_reason = 'filter'                         then 'filter: ' || coalesce(p_details, '')
    when p_reason = 'Other' and p_details is not null then p_details
    when p_details is not null                       then p_reason || ' — ' || p_details
    else p_reason
  end;
$$;
revoke execute on function public.report_reason_text(text, text) from public, anon, authenticated;

-- Everything the record wants to know about the thing, read from the live rows:
-- {owner, context, parent, name, text, evidence}. The staff’s view, no visibility test.
create or replace function public.report_facts(p_kind text, p_target text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  who    uuid;
  body   text;
  ctx    text;
  par    text;
  ttl    text;
  extra  text;
  nm     text;
  ev     jsonb := '{}';
  label  text;
  mtype  text;
begin
  if p_kind = 'comment' then
    select c.author_id, c.body, c.event_id::text, c.parent_id::text, e.title
      into who, body, ctx, par, ttl
      from public.comments c left join public.events e on e.id = c.event_id
     where c.id::text = p_target;
  elsif p_kind = 'post_comment' and to_regclass('public.post_comments') is not null then
    execute 'select author_id, body, post_id::text from public.post_comments where id::text = $1'
      into who, body, ctx using p_target;
  elsif p_kind = 'room_post' then
    select r.user_id, r.body, r.event_id::text into who, body, ctx from public.room_posts r where r.id::text = p_target;
  elsif p_kind = 'group_message' then
    select m.user_id, m.body, m.group_id::text into who, body, ctx from public.group_messages m where m.id::text = p_target;
  elsif p_kind = 'dm_message' then
    select m.user_id, m.body, m.thread_id::text, to_jsonb(m) ->> 'reply_to', coalesce(to_jsonb(m) ->> 'type', 'TEXT')
      into who, body, ctx, par, mtype
      from public.dm_messages m where m.id::text = p_target;
  elsif p_kind = 'spark' then
    select s.host_id, s.title, s.place into who, ttl, extra from public.sparks s where s.id::text = p_target;
    body := concat_ws(' · ', ttl, extra);
  elsif p_kind = 'group' then
    select g.created_by, g.name into who, ttl from public.groups g where g.id::text = p_target;
    body := ttl;
  elsif p_kind = 'profile' then
    select p.id into who from public.profiles p where p.id::text = p_target;
  end if;

  nm := (select coalesce(p.handle, p.display_name) from public.profiles p where p.id = who);

  if p_kind in ('comment', 'post_comment') then
    label := 'Comment by ' || coalesce(nm, 'someone');
    ev := jsonb_build_object('excerpt', left(body, 1500), 'authorName', nm,
                             'parentItemId', ctx, 'parentItemTitle', left(ttl, 300));
  elsif p_kind in ('room_post', 'group_message', 'dm_message') then
    label := 'Message by ' || coalesce(nm, 'someone');
    ev := jsonb_build_object('excerpt', left(body, 1500), 'authorName', nm,
                             'messageType', coalesce(mtype, 'TEXT'), 'chatId', ctx,
                             'chatType', case p_kind when 'dm_message' then 'DIRECT' when 'room_post' then 'ROOM' else 'GROUP' end,
                             'parentMessageId', par);
  elsif p_kind in ('spark', 'group') then
    label := ttl;
    ev := jsonb_build_object('title', left(ttl, 300), 'excerpt', left(extra, 1500), 'contentType', p_kind, 'authorName', nm);
  elsif p_kind = 'profile' then
    select coalesce(p.display_name, p.handle), concat_ws(' · ', p.handle, p.display_name, p.bio, p.about),
           jsonb_build_object('displayName', p.display_name, 'handle', p.handle, 'bio', left(p.bio, 1500),
                              'about', left(p.about, 1500),
                              'photoURL', (select f.path from public.profile_photos f where f.user_id = p.id limit 1))
      into label, body, ev
      from public.profiles p where p.id = who;
  end if;

  return jsonb_build_object('owner', who, 'context', ctx, 'parent', par, 'name', left(label, 160),
                            'text', left(body, 1500), 'evidence', jsonb_strip_nulls(coalesce(ev, '{}')));
end;
$$;
revoke execute on function public.report_facts(text, text) from public, anon, authenticated;

-- The copy (84), now the whole record: every writer of a report row passes here, the
-- word watch (79) and a hand in the editor included.
create or replace function public.report_snapshot()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  f    jsonb := public.report_facts(new.kind, new.target);
  hit  text;
begin
  if new.reason is null or btrim(new.reason) = '' then
    new.reason := 'Other';
  elsif new.reason like 'filter: %' then
    new.details := coalesce(new.details, substr(new.reason, 9));
    new.reason := 'filter';
  elsif new.reason <> 'filter' then
    hit := public.report_reason(new.reason);
    if hit is null then
      new.details := left(concat_ws(' — ', btrim(new.reason), nullif(btrim(coalesce(new.details, '')), '')), 2000);
      new.reason := 'Other';
    else
      new.reason := hit;
    end if;
  end if;
  new.type            := coalesce(new.type, public.report_type(new.kind));
  new.target_id       := coalesce(new.target_id, new.target);
  new.context_id      := coalesce(new.context_id, f ->> 'context');
  new.parent_id       := coalesce(new.parent_id, f ->> 'parent');
  new.target_owner_id := coalesce(new.target_owner_id, (f ->> 'owner')::uuid);
  new.target_name     := coalesce(new.target_name, f ->> 'name');
  new.evidence        := coalesce(new.evidence, f -> 'evidence');
  if new.snapshot is null then
    new.snapshot := jsonb_build_object(
      'text', f ->> 'text',
      'author_id', f ->> 'owner',
      'author', (select coalesce(p.handle, p.display_name) from public.profiles p where p.id = (f ->> 'owner')::uuid),
      'at', now())
      -- a message names its thread (an opaque id, no name), so the staff find the context (C-076)
      || case when new.kind = 'dm_message' then jsonb_build_object('chat_id', f ->> 'context') else '{}'::jsonb end;
  end if;
  return new;
end;
$$;
revoke execute on function public.report_snapshot() from public, anon, authenticated;
drop trigger if exists report_snapshot on public.reports;
create trigger report_snapshot before insert on public.reports
  for each row execute function public.report_snapshot();

-- ------------------------------------------------------------ the rows already there

-- The reason: free words become the details; the word watch’s "filter: word" its two parts.
alter table public.reports drop constraint if exists reports_reason_check;
update public.reports
   set details = substr(reason, 9), reason = 'filter'
 where reason like 'filter: %';
update public.reports
   set details = coalesce(details, nullif(btrim(reason), '')), reason = 'Other'
 where reason is null or (reason <> 'filter' and public.report_reason(reason) is null);
update public.reports set reason = public.report_reason(reason)
 where reason <> 'filter' and reason is distinct from public.report_reason(reason);
alter table public.reports alter column reason set not null;
alter table public.reports drop constraint if exists reports_reason_known;
alter table public.reports add constraint reports_reason_known
  check (reason = 'filter' or reason = any (public.report_reasons()));

-- The shape. A thing that is gone keeps what the copy of 84 knew.
update public.reports r
   set type = public.report_type(r.kind),
       target_id = r.target,
       context_id = coalesce(r.context_id, f ->> 'context'),
       parent_id = coalesce(r.parent_id, f ->> 'parent'),
       target_owner_id = coalesce(
         (select p.id from public.profiles p where p.id::text = coalesce(f ->> 'owner', r.snapshot ->> 'author_id'))),
       target_name = coalesce(f ->> 'name', left(r.snapshot ->> 'author', 160)),
       evidence = case when f ->> 'owner' is not null then f -> 'evidence'
                       else jsonb_strip_nulls(jsonb_build_object('excerpt', r.snapshot ->> 'text', 'authorName', r.snapshot ->> 'author')) end
  from (select x.id, public.report_facts(x.kind, x.target) as f from public.reports x where x.type is null) q(id, f)
 where r.id = q.id;

-- The state: a settled report was kept (DISMISSED) or acted on (RESOLVED); the staff log
-- of 51/68 says which.
update public.reports r
   set status = case when exists (
                  select 1 from public.staff_log l
                   where l.target = 'report:' || r.kind and l.target_id = r.target and l.action = 'keep'
                     and not exists (select 1 from public.staff_log m
                                      where m.target = l.target and m.target_id = l.target_id
                                        and m.action = 'remove' and m.at > l.at))
                then 'DISMISSED' else 'RESOLVED' end
 where r.handled and r.status = 'PENDING';

-- One open report per reporter and thing (was: one ever).
alter table public.reports drop constraint if exists reports_reporter_id_kind_target_key;
create unique index if not exists reports_one_open on public.reports (reporter_id, kind, target)
  where status in ('PENDING', 'IN_REVIEW');
create index if not exists reports_owner on public.reports (target_owner_id) where target_owner_id is not null;
create index if not exists reports_by on public.reports (reporter_id, created_at desc) where reporter_id is not null;

-- ------------------------------------------------------------ the four states

-- handled follows status. A legacy writer that flips handled moves status the same way;
-- nobody moves a closed report back.
create or replace function public.reports_state()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.handled and new.status in ('PENDING', 'IN_REVIEW') then new.status := 'RESOLVED'; end if;
  elsif new.status is distinct from old.status then
    if old.status in ('RESOLVED', 'DISMISSED')
       or (old.status = 'PENDING' and new.status not in ('IN_REVIEW', 'RESOLVED', 'DISMISSED'))
       or (old.status = 'IN_REVIEW' and new.status not in ('PENDING', 'RESOLVED', 'DISMISSED')) then
      raise exception 'a report cannot go from % to %', old.status, new.status using errcode = '22023';
    end if;
  elsif new.handled is distinct from old.handled then
    if old.status in ('RESOLVED', 'DISMISSED') then
      raise exception 'a closed report stays closed' using errcode = '22023';
    end if;
    new.status := 'RESOLVED';
  end if;
  new.handled := new.status in ('RESOLVED', 'DISMISSED');
  if new.handled and (tg_op = 'INSERT' or not old.handled) then
    new.resolved_at := coalesce(new.resolved_at, now());
    new.resolved_by := coalesce(new.resolved_by, auth.uid());
  end if;
  if new.status <> 'IN_REVIEW' then
    new.processing_action := null;
    new.processing_by := null;
    new.processing_at := null;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function public.reports_state() from public, anon, authenticated;
drop trigger if exists reports_state on public.reports;
create trigger reports_state before insert or update on public.reports
  for each row execute function public.reports_state();

-- report() asks the door itself; see the head of this file.
drop trigger if exists guard_banned on public.reports;

-- ------------------------------------------------------------ hidden from the reporter

create table if not exists public.report_hides (
  user_id  uuid not null references public.profiles (id) on delete cascade,
  kind     text not null,
  target   text not null,
  at       timestamptz not null default now(),
  primary key (user_id, kind, target)
);
alter table public.report_hides enable row level security;
revoke all on public.report_hides from public, anon, authenticated;

create or replace function public.hidden_by_report(p_kind text, p_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and p_id is not null and exists (
    select 1 from public.report_hides h
     where h.user_id = auth.uid() and h.kind = p_kind and h.target = p_id);
$$;
revoke execute on function public.hidden_by_report(text, text) from public;
grant execute on function public.hidden_by_report(text, text) to anon, authenticated;

-- ------------------------------------------------------------ making one

-- Who wrote it, as the reporter can see it: null when it is not there for them. Every kind
-- asks the reader’s own question (E-022, F-050). A comment hidden by the staff or by a block
-- either way (K5) is not there; a room line only for someone checked in to the night, and
-- not from a closed account (74); a profile not of a closed or departing account, and not
-- of someone who blocked the reporter (D-044; one the reporter blocked may be reported);
-- a spark only for its host’s reach (an invite, or the wave of spark_rows). What the
-- reporter hid by reporting it is still theirs to see here: they know it is there.
create or replace function public.report_author(p_kind text, p_target text)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  a  uuid;
begin
  if me is null then return null; end if;
  if p_kind = 'comment' then
    select c.author_id into a from public.comments c
     where c.id::text = p_target and not c.is_hidden
       and to_jsonb(c) ->> 'removed_at' is null            -- a placeholder (128) is not a comment
       and (c.author_id = me or not public.hidden_by_block(c.author_id));
  elsif p_kind = 'room_post' then
    select r.user_id into a from public.room_posts r
     where r.id::text = p_target and public.checked_in(r.event_id)
       and (r.user_id = me or (not public.hidden_by_block(r.user_id) and not public.is_banned(r.user_id)));
  elsif p_kind = 'group_message' then
    select m.user_id into a from public.group_messages m
     where m.id::text = p_target and m.kind = 'say' and public.in_group(m.group_id)
       and (m.user_id = me or not public.hidden_by_block(m.user_id));
  elsif p_kind = 'profile' then
    select p.id into a from public.profiles p
     where (p.id::text = p_target or p.handle = lower(btrim(p_target)))
       and coalesce(to_jsonb(p) ->> 'status', 'ACTIVE') <> 'DELETED'
       and (p.id = me
            or (p.banned_at is null
                and not exists (select 1 from public.blocks b where b.blocker_id = p.id and b.blocked_id = me)));
  elsif p_kind = 'group' then
    select g.created_by into a from public.groups g where g.id::text = p_target and public.in_group(g.id);
  elsif p_kind = 'spark' then
    select s.host_id into a from public.sparks s
     where s.id::text = p_target
       and (s.host_id = me
            or (public.reachable(me, s.host_id)
                and (exists (select 1 from public.spark_invites i where i.spark_id = s.id and i.user_id = me)
                     or exists (select 1 from public.spark_rows() w where w.id = s.id))));
  elsif p_kind = 'post_comment' and to_regclass('public.post_comments') is not null then
    execute 'select c.author_id from public.post_comments c join public.posts p on p.id = c.post_id
             where c.id::text = $1 and not c.is_hidden and public.can_see_post(p.author_id)
               and (c.author_id = $2 or not public.hidden_by_block(c.author_id))' into a using p_target, me;
  elsif p_kind = 'dm_message' then
    select m.user_id into a from public.dm_messages m
      join public.dm_threads t on t.id = m.thread_id
     where m.id::text = p_target and me in (t.a, t.b)
       and to_jsonb(m) ->> 'unsent_at' is null;            -- a line taken back (125) is not there
  end if;
  return a;
end;
$$;
revoke all on function public.report_author(text, text) from public, anon, authenticated;

drop function if exists public.report(text, text, text);
create or replace function public.report(p_kind text, p_target text, p_reason text, p_details text default null)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  me    uuid;
  a     uuid;
  t     text := btrim(coalesce(p_target, ''));
  why   text := public.report_reason(p_reason);
  more  text;
  rid   bigint;
begin
  if auth.uid() is null or public.is_guest() then raise exception 'make an account first'; end if;
  me := public.assert_member();
  if length(coalesce(p_details, '')) > 2000 then
    raise exception 'at most 2000 characters' using errcode = '22001';
  end if;
  -- an older app sends its own words as the reason: they are the details, the reason Other
  if why is null then
    more := nullif(btrim(coalesce(p_reason, '')), '');
    why := 'Other';
  end if;
  more := nullif(left(concat_ws(' — ', more, nullif(btrim(coalesce(p_details, '')), '')), 2000), '');

  a := public.report_author(p_kind, t);
  if a is null then raise exception 'nothing to report'; end if;
  if a = me then raise exception 'that is yours'; end if;
  -- a profile is stored by its id, whichever way it was named
  if p_kind = 'profile' then t := a::text; end if;

  perform pg_advisory_xact_lock(hashtext('report:' || me::text));
  if exists (select 1 from public.reports r
              where r.reporter_id = me and r.kind = p_kind and r.target = t
                and r.status in ('PENDING', 'IN_REVIEW')) then
    raise exception 'already reported; the staff have it' using errcode = '23505';
  end if;
  if (select count(*) from public.reports r
       where r.reporter_id = me and r.reason <> 'filter' and r.created_at > now() - interval '1 day') >= 30 then
    raise exception 'thirty today is enough; the staff are on it';
  end if;
  perform public.read_rate('report', 10);

  insert into public.reports (reporter_id, kind, target, reason, details)
  values (me, p_kind, t, why, more)
  returning id into rid;
  if p_kind <> 'profile' then
    insert into public.report_hides (user_id, kind, target) values (me, p_kind, t) on conflict do nothing;
  end if;
  return rid;
end;
$$;
revoke execute on function public.report(text, text, text, text) from public, anon;
grant execute on function public.report(text, text, text, text) to authenticated;

-- ------------------------------------------------------------ an account deleted

create or replace function public.reports_person_gone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  who uuid := case when tg_op = 'DELETE' then old.id else new.id end;
begin
  -- what the person reported goes with them (the word watch’s rows are about them: they stay)
  delete from public.reports where reporter_id = who and reason <> 'filter';
  -- what was reported about them stays, without their name, handle or id
  update public.reports r
     set snapshot = (coalesce(r.snapshot, '{}'::jsonb) - 'author' - 'author_id')
                    || jsonb_build_object('deleted_account', true)
                    || case when r.kind = 'profile'
                            then jsonb_build_object('text', nullif(concat_ws(' · ', r.evidence ->> 'bio', r.evidence ->> 'about'), ''))
                            else '{}'::jsonb end,
         evidence = (coalesce(r.evidence, '{}'::jsonb) - 'authorName' - 'displayName' - 'handle' - 'photoURL')
                    || jsonb_build_object('deletedAccount', true),
         target_name = null,
         target_owner_id = null,
         target = case when r.kind = 'profile' then 'gone:' || r.id else r.target end,
         target_id = case when r.kind = 'profile' then 'gone:' || r.id else r.target_id end
   where r.target_owner_id = who
      or r.snapshot ->> 'author_id' = who::text
      or (r.kind = 'profile' and r.target = who::text);
  -- a member of the staff who decided: their id leaves the decision too
  update public.reports r set resolution = r.resolution - 'guardianId'
   where r.resolution ->> 'guardianId' = who::text;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke execute on function public.reports_person_gone() from public, anon, authenticated;
drop trigger if exists reports_person_gone on public.profiles;
create trigger reports_person_gone before delete on public.profiles
  for each row execute function public.reports_person_gone();
-- a deletion that marks the person DELETED first (120) is caught at the mark already
drop trigger if exists reports_person_leaving on public.profiles;
create trigger reports_person_leaving after update on public.profiles
  for each row
  when (to_jsonb(new) ->> 'status' = 'DELETED' and to_jsonb(old) ->> 'status' is distinct from 'DELETED')
  execute function public.reports_person_gone();

-- ------------------------------------------------------------ feedback

alter table public.feedback add column if not exists status   text not null default 'NEW';
alter table public.feedback add column if not exists screen   text;
alter table public.feedback add column if not exists build    text;
alter table public.feedback add column if not exists platform text;
alter table public.feedback drop constraint if exists feedback_status_known;
alter table public.feedback add constraint feedback_status_known check (status in ('NEW', 'SEEN', 'DONE'));
alter table public.feedback drop constraint if exists feedback_screen_known;
alter table public.feedback add constraint feedback_screen_known
  check (screen is null or screen in ('deck', 'map', 'people', 'sparks', 'messages', 'profile', 'settings', 'site', 'other'));
alter table public.feedback drop constraint if exists feedback_build_length;
alter table public.feedback add constraint feedback_build_length check (build is null or length(build) between 1 and 40);
alter table public.feedback drop constraint if exists feedback_platform_known;
alter table public.feedback add constraint feedback_platform_known check (platform is null or platform in ('ios', 'android', 'web'));
update public.feedback set status = 'DONE' where handled and status <> 'DONE';

-- The writer leaves, the notes leave (E-082). Signed-out notes have no writer and stay.
alter table public.feedback drop constraint if exists feedback_author_id_fkey;
alter table public.feedback add constraint feedback_author_id_fkey
  foreign key (author_id) references public.profiles (id) on delete cascade;

create or replace function public.feedback_state()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.status := case when new.handled then 'DONE' else 'NEW' end;
  elsif new.status is distinct from old.status then
    null;
  elsif new.handled is distinct from old.handled then
    new.status := case when new.handled then 'DONE' else 'SEEN' end;
  end if;
  new.handled := new.status = 'DONE';
  return new;
end;
$$;
revoke execute on function public.feedback_state() from public, anon, authenticated;
drop trigger if exists feedback_state on public.feedback;
create trigger feedback_state before insert or update on public.feedback
  for each row execute function public.feedback_state();

grant insert (screen, build, platform) on public.feedback to anon, authenticated;
grant update (status) on public.feedback to authenticated;

-- As 107, with the sister app’s number for a signed-in writer: five a day (H-041).
create or replace function public.guard_feedback()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  if auth.uid() is not null then
    new.author_id := auth.uid();
    if coalesce(public.is_staff(), false) then return new; end if;
  end if;
  perform pg_advisory_xact_lock(hashtext('feedback:' || coalesce(new.author_id::text, 'anon')));
  if new.author_id is not null then
    select count(*) into n from public.feedback
     where author_id = new.author_id and created_at > now() - interval '1 day';
    if n >= 5 then
      raise exception 'slow down: too many in a short time' using errcode = '54000';
    end if;
  else
    select count(*) into n from public.feedback
     where author_id is null and created_at > now() - interval '1 hour';
    if n >= 60 then
      raise exception 'slow down: too many in a short time' using errcode = '54000';
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_feedback() from public, anon, authenticated;

drop function if exists public.feedback_list(int);
create or replace function public.feedback_list(p_limit int default 100)
returns table (
  id         uuid,
  kind       text,
  body       text,
  author     text,
  contact    text,
  handled    boolean,
  created_at timestamptz,
  status     text,
  screen     text,
  build      text,
  platform   text
)
language sql
stable
as $$
  select f.id, f.kind, f.body,
         public.author_name(f.author_id, null),
         f.contact, f.handled, f.created_at, f.status, f.screen, f.build, f.platform
  from public.feedback f
  order by f.created_at desc
  limit greatest(1, least(coalesce(p_limit, 100), 500));
$$;
grant execute on function public.feedback_list(int) to authenticated;

create or replace function public.feedback_mark(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.need_admin();
  if p_status is null or p_status not in ('NEW', 'SEEN', 'DONE') then
    raise exception 'which state?' using errcode = '22023';
  end if;
  update public.feedback set status = p_status where id = p_id;
  if not found then raise exception 'no such note'; end if;
end;
$$;
revoke execute on function public.feedback_mark(uuid, text) from public, anon;
grant execute on function public.feedback_mark(uuid, text) to authenticated;

-- A note that was dealt with leaves a year after it was written (E-083).
create or replace function public.feedback_prune()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  delete from public.feedback where status = 'DONE' and created_at < now() - interval '1 year';
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.feedback_prune() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'afterhours-feedback-prune';
    perform cron.schedule('afterhours-feedback-prune', '50 4 * * *', $q$select public.feedback_prune()$q$);
  end if;
end $$;

-- ------------------------------------------------------------ crash reports

-- As 51, and ten a day for one signed-in person (H-042); the hundred an hour stays.
create or replace function public.log_error(p_message text, p_stack text, p_where text, p_platform text, p_version text, p_fatal boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select count(*) from public.client_errors where at > now() - interval '1 hour') >= 100 then return; end if;
  if auth.uid() is not null
     and (select count(*) from public.client_errors where user_id = auth.uid() and at > now() - interval '1 day') >= 10 then
    return;
  end if;
  insert into public.client_errors (user_id, message, stack, where_, platform, version, fatal)
  values (auth.uid(), left(coalesce(nullif(btrim(p_message), ''), 'unknown'), 500), left(p_stack, 4000), left(p_where, 200),
          left(p_platform, 20), left(p_version, 40), coalesce(p_fatal, false));
end;
$$;
revoke execute on function public.log_error(text, text, text, text, text, boolean) from public;
grant execute on function public.log_error(text, text, text, text, text, boolean) to anon, authenticated;

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('126_reports.sql', 'e2571b37f45dce6cf46288c54abbe8eca499b635ecf79bf077a34cf78487b6ec');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('126_reports.sql');
  end if;
end $$;
