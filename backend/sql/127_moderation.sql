-- afterhours — one door for every decision on a report, an audit that keeps the failures,
-- and a ban that can be taken back whole (127)
--
-- Alignment with the sister app (KULA), people side, packet P5 (design K10, K12), on top of
-- the record of 126.
--
--   moderate_report(report, action, note default null)
--                     the one decision gate. Actions as the sister app names them:
--                       DISMISS          nothing happens                      → DISMISSED
--                       RESOLVE          seen, no action needed (a note)      → RESOLVED
--                       REMOVE_CONTENT   the thing is taken away as 51/110 did: a comment
--                                        or post comment hidden, a room line, group line,
--                                        direct message, spark or group deleted, a profile
--                                        cleared of its words, links and photo → RESOLVED
--                       SUSPEND_USER     the owner is closed (staff_ban)       → RESOLVED
--                       UNSUSPEND_USER   the owner is opened (staff_unban); on a closed
--                                        report too, and then its state does not move
--                     A decision on one report closes every open report on the same thing
--                     with it (afterhours’ unit, E-038), and every reporter of those hears
--                     (68: report_removed for REMOVE_CONTENT and SUSPEND_USER, report_kept
--                     for DISMISS and RESOLVE). The report keeps resolution {action, note,
--                     guardianId, outcome}, resolved_at, resolved_by. Note ≤1000.
--                     The lock: the row is taken FOR UPDATE, so two staff deciding at once
--                     go one after the other and the second finds it decided ("already
--                     decided"). staff_report_claim(report) marks a report IN_REVIEW for the
--                     one who opened it; for five minutes another staff member’s decision is
--                     refused ("another staff member is handling this report"); after that the
--                     claim is stale and the report is open to all again.
--                     A decision that fails (the owner is staff, gone, already open...) does
--                     not raise: its effects are rolled back, the report returns to the state
--                     it had and keeps the error in last_action_error, and the call answers
--                     result FAILED with the error. That is what lets the audit keep it.
--                     Returns (report_id, status, result, error).
--   staff_log         the audit is the staff log of 42 with the sister app’s columns beside:
--                     report_id, prior_status, final_status, result (SUCCESS / FAILED),
--                     outcome jsonb, error. Every decision writes one line, failed or not,
--                     before the report moves. Still closed to every browser role.
--   staff_audit(report default null, limit)   the decision lines, for the staff only
--   staff_report_claim(report)                 IN_REVIEW for five minutes
--   staff_report_list(view, limit)             one row per report, OPEN / CLOSED / ALL (E-039)
--   staff_reports()   as 84, one row per thing, the same seven columns (84 and 70 define it
--                     without a drop, so a wider row would break pasting them again); the
--                     reasons now read with their details. Per report, with the report id,
--                     type, owner_status (ACTIVE / SUSPENDED / DELETED, E-040) and who holds
--                     it: staff_report_list
--   staff_report_settle(kind, target, remove)  thin wrapper: REMOVE_CONTENT or DISMISS on
--                     the oldest open report of that thing
--   staff_ban_author(kind, target, reason)     thin wrapper: SUSPEND_USER with the content
--                     taken away too, on the oldest open report of that thing
--   staff_person(user)  as 86, the reports about a person read by target_owner_id (E-004),
--                     with their state, reason and details
--
-- The ban (design K12; A-074, A-075, B-062). The session is not revoked and nothing about the
-- objection (85), the data download or the deletion changes: a closed account still reads
-- why, objects, downloads and leaves. What changes is that a ban can be taken back whole,
-- as in the sister app:
--   staff_ban         as 52, but what it hides it remembers (ban_hidden): the comments and
--                     posts it hides come back when the ban is lifted. Upcoming sparks are
--                     no longer deleted: a closed host is out of everyone’s reach already
--                     (reachable, 57), so the sparks are invisible while the ban stands and
--                     back after it. Pending friend requests the person sent are no longer
--                     deleted (B-062); the friends lists not showing a closed requester is
--                     packet P3’s (istekler/P5.md). Open reports about the person are closed
--                     with the account, as before (E-069), now with a resolution.
--   staff_unban       as 86 (an admin’s ban is lifted by an admin), and what the ban hid is
--                     shown again. Something the staff removed on a report stays removed.
--   staff_verify(user, on)   new: an admin sets or lifts the verified mark of 122 (A-010).
--   staff_comments    as 42, less 128’s placeholders (removed_at).
--
-- A direct message the staff remove: when dm_messages has the unsent columns of 125, the
-- line is emptied and marked unsent_by "staff" (the other side sees a trace) instead of
-- deleted; without them it is deleted as before (asked by P4, C-057/C-079).
--
-- The staff and other people’s words (A-035, K8): the staff may clear a person’s name, handle,
-- bio and about, never write them. guard_staff_words stands on profiles for every road (the
-- admin’s table write of 02 included). staff_clear_name(user) clears a name (E-043).

-- ------------------------------------------------------------ the audit

alter table public.staff_log add column if not exists report_id    bigint;
alter table public.staff_log add column if not exists prior_status text;
alter table public.staff_log add column if not exists final_status text;
alter table public.staff_log add column if not exists result       text;
alter table public.staff_log add column if not exists outcome      jsonb;
alter table public.staff_log add column if not exists error        text;
alter table public.staff_log drop constraint if exists staff_log_result_known;
alter table public.staff_log add constraint staff_log_result_known check (result is null or result in ('SUCCESS', 'FAILED'));
create index if not exists staff_log_report on public.staff_log (report_id, at desc) where report_id is not null;

create or replace function public.staff_audit(p_report bigint default null, p_limit int default 100)
returns table (id bigint, at timestamptz, who text, report_id bigint, action text, target text, target_id text, note text,
               prior_status text, final_status text, result text, outcome jsonb, error text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.need_staff();
  return query
    select l.id, l.at, coalesce(p.handle, p.display_name, 'gone'), l.report_id, l.action, l.target, l.target_id, l.note,
           l.prior_status, l.final_status, l.result, l.outcome, l.error
    from public.staff_log l left join public.profiles p on p.id = l.actor_id
    where l.report_id is not null and (p_report is null or l.report_id = p_report)
    order by l.at desc, l.id desc
    limit greatest(1, least(coalesce(p_limit, 100), 500));
end;
$$;
revoke execute on function public.staff_audit(bigint, int) from public, anon;
grant execute on function public.staff_audit(bigint, int) to authenticated;

-- ------------------------------------------------------------ what a ban hides

create table if not exists public.ban_hidden (
  user_id  uuid not null references public.profiles (id) on delete cascade,
  kind     text not null check (kind in ('comment', 'post')),
  id       uuid not null,
  at       timestamptz not null default now(),
  primary key (kind, id)
);
create index if not exists ban_hidden_user on public.ban_hidden (user_id);
alter table public.ban_hidden enable row level security;
revoke all on public.ban_hidden from public, anon, authenticated;

-- ------------------------------------------------------------ taking a thing away

-- The remove branch of 51/68/70/84/110, in one place. Internal: the gate calls it.
create or replace function public.moderate_remove(p_kind text, p_target text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_kind = 'comment' then
    update public.comments set is_hidden = true where id::text = p_target;
    -- removed on a report, it stays away when a ban on its author is lifted
    delete from public.ban_hidden where kind = 'comment' and id::text = p_target;
  elsif p_kind = 'room_post' then
    delete from public.room_posts where id::text = p_target;
  elsif p_kind = 'group_message' then
    delete from public.group_messages where id::text = p_target;
  elsif p_kind = 'dm_message' then
    -- with the columns of 125 the line stays as a trace the other side sees ("removed by the
    -- staff"); without them it is deleted, as in 110
    if exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'dm_messages' and column_name = 'unsent_by') then
      execute format('update public.dm_messages set body = %L, unsent_at = now(), unsent_by = %L%s where id::text = $1',
                     '', 'staff',
                     case when exists (select 1 from information_schema.columns
                                        where table_schema = 'public' and table_name = 'dm_messages' and column_name = 'event_id')
                          then ', event_id = null' else '' end)
        using p_target;
    else
      delete from public.dm_messages where id::text = p_target;
    end if;
  elsif p_kind = 'spark' then
    delete from public.sparks where id::text = p_target;
  elsif p_kind = 'group' then
    delete from public.groups where id::text = p_target;
  elsif p_kind = 'post_comment' then
    execute 'update public.post_comments set is_hidden = true where id::text = $1' using p_target;
  elsif p_kind = 'profile' then
    update public.profiles set bio = null, about = null where id::text = p_target;
    delete from public.profile_links where user_id::text = p_target;
    delete from public.profile_photos where user_id::text = p_target;
  else
    raise exception 'which kind?';
  end if;
end;
$$;
revoke execute on function public.moderate_remove(text, text) from public, anon, authenticated;

-- ------------------------------------------------------------ the ban

create or replace function public.staff_ban(p_user uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  p  public.profiles%rowtype;
begin
  perform public.need_staff();
  select * into p from public.profiles where id = p_user;
  if p.id is null or coalesce(to_jsonb(p) ->> 'status', 'ACTIVE') = 'DELETED' then raise exception 'no such person'; end if;
  if p.id = me then raise exception 'not yourself'; end if;
  if p.is_admin or p.account_type in ('admin', 'community_manager') then
    raise exception 'staff cannot be banned; take the role first';
  end if;
  perform set_config('afterhours.ban', 'on', true);
  update public.profiles
     set banned_at = coalesce(banned_at, now()), banned_reason = left(nullif(btrim(p_reason), ''), 300), banned_by = me
   where id = p_user;
  perform set_config('afterhours.ban', '', true);
  -- hidden while closed, remembered so that lifting the ban shows it again
  insert into public.ban_hidden (user_id, kind, id)
  select p_user, 'comment', c.id from public.comments c where c.author_id = p_user and not c.is_hidden
  on conflict do nothing;
  update public.comments set is_hidden = true where author_id = p_user and not is_hidden;
  insert into public.ban_hidden (user_id, kind, id)
  select p_user, 'post', x.id from public.posts x where x.author_id = p_user and not x.is_hidden
  on conflict do nothing;
  update public.posts set is_hidden = true where author_id = p_user and not is_hidden;
  -- open reports about the person close with the account (E-069)
  update public.reports r
     set status = 'RESOLVED',
         resolution = jsonb_build_object('action', 'SUSPEND_USER', 'note', left(nullif(btrim(p_reason), ''), 1000),
                                         'guardianId', me, 'outcome', 'closed with the account'),
         resolved_at = now(), resolved_by = me
   where r.status in ('PENDING', 'IN_REVIEW')
     and coalesce(r.target_owner_id, public.report_author_any(r.kind, r.target)) = p_user;
  perform public.staff_note('ban', 'person', p_user::text, p_reason);
end;
$$;
revoke execute on function public.staff_ban(uuid, text) from public, anon;
grant execute on function public.staff_ban(uuid, text) to authenticated;

create or replace function public.staff_unban(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  by_admin boolean;
begin
  perform public.need_staff();
  select coalesce(b.is_admin or b.account_type = 'admin', false) into by_admin
    from public.profiles p left join public.profiles b on b.id = p.banned_by
   where p.id = p_user;
  if coalesce(by_admin, false) and not coalesce(public.is_admin(), false) then
    raise exception 'an admin closed this account; only an admin opens it' using errcode = '42501';
  end if;
  perform set_config('afterhours.ban', 'on', true);
  update public.profiles set banned_at = null, banned_reason = null, banned_by = null where id = p_user;
  perform set_config('afterhours.ban', '', true);
  -- what the ban hid comes back (A-074)
  update public.comments c set is_hidden = false
    from public.ban_hidden h
   where h.user_id = p_user and h.kind = 'comment' and h.id = c.id and c.is_hidden;
  update public.posts x set is_hidden = false
    from public.ban_hidden h
   where h.user_id = p_user and h.kind = 'post' and h.id = x.id and x.is_hidden;
  delete from public.ban_hidden where user_id = p_user;
  perform public.staff_note('unban', 'person', p_user::text, null);
end;
$$;
revoke execute on function public.staff_unban(uuid) from public, anon;
grant execute on function public.staff_unban(uuid) to authenticated;

-- ------------------------------------------------------------ the gate

create or replace function public.moderate_report_run(p_report bigint, p_action text, p_note text, p_also_remove boolean)
returns table (report_id bigint, status text, result text, error text)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  me       uuid := auth.uid();
  r        public.reports%rowtype;
  act      text := upper(btrim(coalesce(p_action, '')));
  why      text := nullif(btrim(coalesce(p_note, '')), '');
  prior    text;
  fin    text;
  own    uuid;
  ok       boolean := true;
  err      text;
  done     jsonb := '{}'::jsonb;
  sibs     bigint[];
  said     text;
  who      record;
begin
  perform public.need_staff();
  if act not in ('DISMISS', 'RESOLVE', 'REMOVE_CONTENT', 'SUSPEND_USER', 'UNSUSPEND_USER') then
    raise exception 'which action?' using errcode = '22023';
  end if;
  if length(coalesce(why, '')) > 1000 then
    raise exception 'at most 1000 characters' using errcode = '22001';
  end if;

  select * into r from public.reports x where x.id = p_report for update;
  if r.id is null then raise exception 'no such report'; end if;
  prior := r.status;
  if prior in ('RESOLVED', 'DISMISSED') and act <> 'UNSUSPEND_USER' then
    raise exception 'already decided';
  end if;
  if prior = 'IN_REVIEW' and r.processing_by is distinct from me
     and r.processing_at > now() - interval '5 minutes' then
    raise exception 'another staff member is handling this report' using errcode = '55P03';
  end if;
  own := coalesce(r.target_owner_id, public.report_author_any(r.kind, r.target));

  -- the open reports on the same thing go with this one
  select array_agg(x.id) into sibs from public.reports x
   where x.kind = r.kind and x.target = r.target and x.status in ('PENDING', 'IN_REVIEW');
  sibs := coalesce(sibs, array[]::bigint[]);
  if prior in ('PENDING', 'IN_REVIEW') then
    update public.reports x
       set status = 'IN_REVIEW', processing_action = act, processing_by = me, processing_at = now()
     where x.id = r.id;
  end if;

  -- what the decision does; a failure rolls back here and is kept below
  begin
    if act = 'REMOVE_CONTENT' or coalesce(p_also_remove, false) then
      perform public.moderate_remove(r.kind, r.target);
      done := done || jsonb_build_object('removed', true);
    end if;
    if act = 'SUSPEND_USER' then
      if own is null then raise exception 'nobody to suspend'; end if;
      perform public.staff_ban(own, coalesce(why, 'report: ' || r.kind));
      done := done || jsonb_build_object('suspended', true);
    elsif act = 'UNSUSPEND_USER' then
      if own is null then raise exception 'nobody to open'; end if;
      perform public.staff_unban(own);
      done := done || jsonb_build_object('unsuspended', true);
    end if;
  exception when others then
    ok := false;
    err := left(sqlerrm, 500);
    done := '{}'::jsonb;
  end;

  fin := case when not ok or prior in ('RESOLVED', 'DISMISSED') then prior
                when act = 'DISMISS' then 'DISMISSED'
                else 'RESOLVED' end;
  said := case act when 'DISMISS' then 'kept' when 'RESOLVE' then 'no action'
                   when 'REMOVE_CONTENT' then 'removed'
                   when 'SUSPEND_USER' then case when coalesce(p_also_remove, false) then 'removed and suspended' else 'suspended' end
                   else 'unsuspended' end;

  -- the audit line first, whatever happened
  insert into public.staff_log (actor_id, action, target, target_id, note, report_id, prior_status, final_status, result, outcome, error)
  values (me, act, 'report:' || r.kind, r.target, why, r.id, prior, fin,
          case when ok then 'SUCCESS' else 'FAILED' end,
          case when ok then done || jsonb_build_object('outcome', said) else null end, err);

  if not ok then
    update public.reports x
       set status = prior,
           processing_action = null,
           processing_by = case when prior = 'IN_REVIEW' then r.processing_by end,
           processing_at = case when prior = 'IN_REVIEW' then r.processing_at end,
           last_action_error = err
     where x.id = r.id;
  elsif prior in ('PENDING', 'IN_REVIEW') then
    for who in select distinct x.reporter_id from public.reports x
                where x.id = any (sibs) and x.reporter_id is not null and x.reason <> 'filter' loop
      perform public.notice(who.reporter_id,
                            case when act in ('REMOVE_CONTENT', 'SUSPEND_USER') then 'report_removed' else 'report_kept' end,
                            jsonb_build_object('what', r.kind));
    end loop;
    update public.reports x
       set status = fin,
           resolution = jsonb_build_object('action', act, 'note', why, 'guardianId', me, 'outcome', said),
           resolved_at = now(), resolved_by = me, last_action_error = null
     where x.id = any (sibs);
    -- the staff’s own "new report" lines for these reports are read now (asked by P7; the
    -- notifications table comes with 129, so it is looked up by name)
    if to_regclass('public.notifications') is not null then
      execute 'update public.notifications set read_at = now() where report_id = any ($1) and read_at is null' using sibs;
    end if;
  end if;

  return query select r.id, fin, case when ok then 'SUCCESS' else 'FAILED' end, err;
end;
$$;
revoke execute on function public.moderate_report_run(bigint, text, text, boolean) from public, anon, authenticated;

create or replace function public.moderate_report(p_report bigint, p_action text, p_note text default null)
returns table (report_id bigint, status text, result text, error text)
language sql
security definer
set search_path = public
as $$
  select * from public.moderate_report_run(p_report, p_action, p_note, false);
$$;
revoke execute on function public.moderate_report(bigint, text, text) from public, anon;
grant execute on function public.moderate_report(bigint, text, text) to authenticated;

create or replace function public.staff_report_claim(p_report bigint)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  r  public.reports%rowtype;
begin
  perform public.need_staff();
  select * into r from public.reports x where x.id = p_report for update;
  if r.id is null then raise exception 'no such report'; end if;
  if r.status in ('RESOLVED', 'DISMISSED') then return r.status; end if;
  if r.status = 'IN_REVIEW' and r.processing_by is distinct from me
     and r.processing_at > now() - interval '5 minutes' then
    raise exception 'another staff member is handling this report' using errcode = '55P03';
  end if;
  update public.reports x
     set status = 'IN_REVIEW', processing_action = null, processing_by = me, processing_at = now()
   where x.id = r.id;
  return 'IN_REVIEW';
end;
$$;
revoke execute on function public.staff_report_claim(bigint) from public, anon;
grant execute on function public.staff_report_claim(bigint) to authenticated;

-- ------------------------------------------------------------ the older calls, through the gate

create or replace function public.staff_report_settle(p_kind text, p_target text, p_remove boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  rid  bigint;
  res  record;
begin
  perform public.need_staff();
  select x.id into rid from public.reports x
   where x.kind = p_kind and x.target = p_target and x.status in ('PENDING', 'IN_REVIEW')
   order by x.created_at, x.id limit 1;
  if rid is null then
    -- nothing open (settled twice, or no report at all): as before 127, the thing is still
    -- removed when asked and the step is written down; nobody is told twice
    if coalesce(p_remove, false) then perform public.moderate_remove(p_kind, p_target); end if;
    perform public.staff_note(case when coalesce(p_remove, false) then 'remove' else 'keep' end, 'report:' || p_kind, p_target, null);
    return;
  end if;
  select * into res from public.moderate_report_run(rid, case when coalesce(p_remove, false) then 'REMOVE_CONTENT' else 'DISMISS' end, null, false);
  if res.result = 'FAILED' then raise exception '%', res.error; end if;
end;
$$;
revoke execute on function public.staff_report_settle(text, text, boolean) from public, anon;
grant execute on function public.staff_report_settle(text, text, boolean) to authenticated;

create or replace function public.staff_ban_author(p_kind text, p_target text, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  rid  bigint;
  res  record;
  who  uuid;
begin
  perform public.need_staff();
  who := public.report_author_any(p_kind, p_target);
  if who is null then raise exception 'nobody to ban'; end if;
  select x.id into rid from public.reports x
   where x.kind = p_kind and x.target = p_target and x.status in ('PENDING', 'IN_REVIEW')
   order by x.created_at, x.id limit 1;
  if rid is null then
    -- nothing open: as before 127, remove the thing and close the account
    perform public.moderate_remove(p_kind, p_target);
    perform public.staff_note('remove', 'report:' || p_kind, p_target, null);
    perform public.staff_ban(who, coalesce(nullif(btrim(p_reason), ''), 'report: ' || p_kind));
    return;
  end if;
  select * into res from public.moderate_report_run(rid, 'SUSPEND_USER',
                                                    coalesce(nullif(btrim(p_reason), ''), 'report: ' || p_kind), true);
  if res.result = 'FAILED' then raise exception '%', res.error; end if;
end;
$$;
revoke execute on function public.staff_ban_author(text, text, text) from public, anon;
grant execute on function public.staff_ban_author(text, text, text) to authenticated;

-- ------------------------------------------------------------ what the staff read

-- An owner’s state as the sister app names it; DELETED when nobody is behind the thing.
create or replace function public.owner_status(p_user uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select case when p.banned_at is not null then 'SUSPENDED'
                               else coalesce(to_jsonb(p) ->> 'status', 'ACTIVE') end
                     from public.profiles p where p.id = p_user), 'DELETED');
$$;
revoke execute on function public.owner_status(uuid) from public, anon, authenticated;

create or replace function public.staff_reports()
returns table (kind text, target text, preview text, author text, reports int, reasons text[], first_at timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.need_staff();
  return query
    with open as (
      select r.kind, r.target, count(*)::int as n,
             array_remove(array_agg(public.report_reason_text(r.reason, r.details) order by r.created_at, r.id), null) as why,
             min(r.created_at) as first_at,
             (array_agg(r.snapshot order by r.created_at, r.id))[1] as snap,
             (array_agg(r.target_owner_id order by r.created_at, r.id))[1] as own
      from public.reports r where r.status in ('PENDING', 'IN_REVIEW')
      group by r.kind, r.target
    )
    select o.kind, o.target,
           coalesce(case o.kind
             when 'comment'       then (select c.body from public.comments c where c.id::text = o.target)
             when 'room_post'     then (select x.body from public.room_posts x where x.id::text = o.target)
             when 'group_message' then (select x.body from public.group_messages x where x.id::text = o.target)
             when 'profile'       then (select concat_ws(' · ', p.display_name, p.bio, p.about) from public.profiles p where p.id::text = o.target)
             when 'group'         then (select g.name from public.groups g where g.id::text = o.target)
             when 'spark'         then (select concat_ws(' · ', s.title, s.place) from public.sparks s where s.id::text = o.target)
             when 'post_comment'  then public.post_comment_body(o.target)
             when 'dm_message'    then (select x.body from public.dm_messages x where x.id::text = o.target)
           end, o.snap ->> 'text'),
           coalesce((select coalesce(p.handle, p.display_name) from public.profiles p
                      where p.id = coalesce(o.own, public.report_author_any(o.kind, o.target))), o.snap ->> 'author'),
           o.n, o.why, o.first_at
    from open o
    order by o.n desc, o.first_at;
end;
$$;
revoke execute on function public.staff_reports() from public, anon;
grant execute on function public.staff_reports() to authenticated;

create or replace function public.staff_report_list(p_view text default 'OPEN', p_limit int default 100)
returns table (id bigint, type text, kind text, target text, context_id text, parent_id text, target_name text,
               owner text, owner_status text, reason text, details text, evidence jsonb, preview text,
               status text, resolution jsonb, created_at timestamptz, updated_at timestamptz,
               resolved_at timestamptz, resolved_by text, in_review_by text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v text := upper(coalesce(p_view, 'OPEN'));
begin
  perform public.need_staff();
  if v not in ('OPEN', 'CLOSED', 'ALL') then raise exception 'which view?' using errcode = '22023'; end if;
  return query
    select r.id, r.type, r.kind, r.target, r.context_id, r.parent_id, r.target_name,
           coalesce((select coalesce(p.handle, p.display_name) from public.profiles p where p.id = r.target_owner_id),
                    r.snapshot ->> 'author'),
           case when r.target_owner_id is null and coalesce((r.snapshot ->> 'deleted_account')::boolean, false) then 'DELETED'
                else public.owner_status(coalesce(r.target_owner_id, public.report_author_any(r.kind, r.target))) end,
           r.reason, r.details, r.evidence, r.snapshot ->> 'text',
           r.status, r.resolution, r.created_at, r.updated_at, r.resolved_at,
           (select coalesce(p.handle, p.display_name) from public.profiles p where p.id = r.resolved_by),
           case when r.status = 'IN_REVIEW' and r.processing_at > now() - interval '5 minutes'
                then (select coalesce(p.handle, p.display_name) from public.profiles p where p.id = r.processing_by) end
    from public.reports r
    where (v = 'ALL'
           or (v = 'OPEN' and r.status in ('PENDING', 'IN_REVIEW'))
           or (v = 'CLOSED' and r.status in ('RESOLVED', 'DISMISSED')))
    order by r.created_at desc, r.id desc
    limit greatest(1, least(coalesce(p_limit, 100), 100));
end;
$$;
revoke execute on function public.staff_report_list(text, int) from public, anon;
grant execute on function public.staff_report_list(text, int) to authenticated;

-- As 86, the reports about a person read by their owner column (with the copy of 84 for
-- rows older than it), each with its state.
create or replace function public.staff_person(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  out jsonb;
begin
  perform public.need_staff();
  select jsonb_build_object(
    'who', (select jsonb_build_object('id', p.id, 'handle', p.handle, 'name', p.display_name, 'role',
                     case when p.is_admin then 'admin' else p.account_type end, 'created_at', p.created_at,
                     'banned_at', p.banned_at, 'banned_reason', p.banned_reason,
                     'banned_by', (select coalesce(b.handle, b.display_name) from public.profiles b where b.id = p.banned_by),
                     'banned_by_admin', (select coalesce(b.is_admin or b.account_type = 'admin', false) from public.profiles b where b.id = p.banned_by),
                     'status', public.owner_status(p.id))
            from public.profiles p where p.id = p_user),
    'reports_about', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'type', r.type, 'target', r.target,
                                 'text', r.snapshot ->> 'text', 'reason', r.reason, 'details', r.details,
                                 'handled', r.handled, 'status', r.status, 'resolution', r.resolution, 'at', r.created_at)
                                 order by r.created_at desc)
            from public.reports r
            where r.target_owner_id = p_user or (r.snapshot ->> 'author_id') = p_user::text), '[]'::jsonb),
    'reports_made', coalesce((select jsonb_agg(jsonb_build_object('kind', r.kind, 'reason', r.reason, 'handled', r.handled,
                                 'status', r.status, 'at', r.created_at) order by r.created_at desc)
            from public.reports r where r.reporter_id = p_user and r.reason <> 'filter'), '[]'::jsonb),
    'appeals', coalesce((select jsonb_agg(jsonb_build_object('body', a.body, 'outcome', a.outcome, 'at', a.created_at, 'settled_at', a.settled_at) order by a.created_at desc)
            from public.appeals a where a.user_id = p_user), '[]'::jsonb),
    'log', coalesce((select jsonb_agg(jsonb_build_object('action', l.action, 'note', l.note, 'at', l.at,
                                 'by', (select coalesce(x.handle, x.display_name) from public.profiles x where x.id = l.actor_id)) order by l.at desc)
            from public.staff_log l where l.target = 'person' and l.target_id = p_user::text), '[]'::jsonb)
  ) into out;
  return out;
end;
$$;
revoke execute on function public.staff_person(uuid) from public, anon;
grant execute on function public.staff_person(uuid) to authenticated;

-- ------------------------------------------------------------ other people’s words

create or replace function public.guard_staff_words()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or new.id = auth.uid() or not coalesce(public.is_staff(), false) then
    return new;
  end if;
  if (new.handle is distinct from old.handle and new.handle is not null)
     or (new.display_name is distinct from old.display_name and new.display_name is not null)
     or (new.bio is distinct from old.bio and new.bio is not null)
     or (new.about is distinct from old.about and new.about is not null) then
    raise exception 'the staff clear words; they do not write them' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_staff_words() from public, anon, authenticated;
drop trigger if exists guard_staff_words on public.profiles;
create trigger guard_staff_words before update on public.profiles
  for each row execute function public.guard_staff_words();

create or replace function public.staff_clear_name(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.need_staff();
  if p_user = auth.uid() then raise exception 'not yourself'; end if;
  update public.profiles set display_name = null where id = p_user;
  if not found then raise exception 'no such person'; end if;
  perform public.staff_note('clear name', 'person', p_user::text, null);
end;
$$;
revoke execute on function public.staff_clear_name(uuid) from public, anon;
grant execute on function public.staff_clear_name(uuid) to authenticated;

-- The staff’s list of recent comments (42), less the placeholders 128 leaves where a comment
-- with replies was taken down (asked by P6): "removed" with no author is not a comment to read.
create or replace function public.staff_comments(p_limit int default 60)
returns table (id uuid, body text, author text, night text, night_slug text, is_hidden boolean, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select m.id, m.body, coalesce(p.display_name, m.author_name), e.title, e.slug, m.is_hidden, m.created_at
  from public.comments m
  join public.events e on e.id = m.event_id
  left join public.profiles p on p.id = m.author_id
  where public.is_staff()
    and to_jsonb(m) ->> 'removed_at' is null
  order by m.created_at desc
  limit greatest(1, least(coalesce(p_limit, 60), 300));
$$;
revoke execute on function public.staff_comments(int) from public, anon;
grant execute on function public.staff_comments(int) to authenticated;

-- The verified mark (A-010, asked by P2): only an admin sets or lifts it, and the step is
-- written down. The column comes with 122; without it the call says so and changes nothing.
create or replace function public.staff_verify(p_user uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  perform public.need_admin();
  if p_on is null then raise exception 'on or off?' using errcode = '22023'; end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'profiles' and column_name = 'is_verified') then
    raise exception 'the verified mark is not there yet' using errcode = '0A000';
  end if;
  execute 'update public.profiles set is_verified = $2 where id = $1'
             || ' and coalesce(to_jsonb(profiles) ->> ''status'', ''ACTIVE'') <> ''DELETED'''
    using p_user, p_on;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'no such person'; end if;
  perform public.staff_note(case when p_on then 'verify' else 'unverify' end, 'person', p_user::text, null);
end;
$$;
revoke execute on function public.staff_verify(uuid, boolean) from public, anon;
grant execute on function public.staff_verify(uuid, boolean) to authenticated;

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('127_moderation.sql', 'a54353bff540b837e6be29a5193924b8c01f3e2834c1b2fe0086e1816a1eeaa2');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('127_moderation.sql');
  end if;
end $$;
