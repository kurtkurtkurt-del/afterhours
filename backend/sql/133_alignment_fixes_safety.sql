-- afterhours — the safety side, after a second pair of eyes (133, after 120 to 132)
--
-- Four reviewers tried to break what 126 to 131 brought: the report, the staff's decision,
-- the ban, the comment, the bell and the push. What they found on that side is mended here.
-- Every object below is redefined from its LAST definition (named in the line above it).
-- 132 (the person side) comes before this file; nothing here depends on it, and where both
-- touch the same rule (the comments rule) this file asks which of the two names is there.
--
-- 1. The report door (R3-01, R3-02, R3-20):
--      report_author        one helper for every kind: null when the reporter cannot see the
--                           thing. A profile now asks the card's own level (person_level of
--                           122): friend, open, someone who asked you; or someone the reporter
--                           blocked (D-044). A hidden stranger is "nothing to report", as an
--                           account that is not there.
--      report_snapshot      the copy of a profile holds only what the reporter could see
--                           (person_view of 122): bio and about only when the card shows them.
--      report()             the day ceiling and the hour ceiling (read_rate) come FIRST, before
--                           anything is asked about the thing, so a full hour answers "slow
--                           down" whatever the target. A thing that is not there for the
--                           reporter no longer raises: the call returns null, so the try stays
--                           counted (a raise would roll back the count, which is how fifty
--                           probes went uncounted). The app in the stores shows its thanks;
--                           the new app may read null as "nothing to report". A second report
--                           of the same thing while the first is open answers that report's
--                           id, quietly (the old app showed the raw words "already reported").
--
-- 2. The decision gate (R3-04, R3-05, R3-07, R3-18):
--      moderate_report_run  a claim on one report holds every open report on the same thing:
--                           a decision through a sibling is "another staff member is handling
--                           this report". Nobody decides on a report about themselves; a
--                           community manager does not decide on a report about an admin.
--                           The reporters hear through notice(), which no longer fails a
--                           decision: a notice that cannot be written is dropped with a warning.
--      staff_report_claim   the same: a claim held on a sibling refuses a second claim.
--      notice(u, k, d)      53's notice, its own errors caught (R3-18).
--
-- 3. The ban, one truth (R1-06, R3-05, R3-06, R3-17):
--      ban_effects          an after-update trigger on profiles, fired when banned_at goes
--                           from empty to set or back, whoever moved it: staff_ban,
--                           staff_unban, the server writing status SUSPENDED / ACTIVE (120
--                           turns that into banned_at), ban_returns. Closing: the comments and
--                           posts are hidden and remembered (ban_hidden), every open report
--                           about the person is closed RESOLVED with its own audit line
--                           (SUSPEND_USER, "closed with the account") and its reporter hears
--                           (report_removed), the staff's "new report" records are read, and
--                           the person line of the staff log is written. Opening: what the ban
--                           hid comes back, the person line is written. Pending requests and
--                           sparks are never touched (K12, B-062). The reports of the decision
--                           that closes the account are left to that decision (no double line).
--      staff_ban            no longer writes the effects itself; on an account that is already
--                           closed it changes nothing (banned_by is not overwritten, so a
--                           community manager cannot re-close an admin's ban and then lift it).
--      staff_unban          the effects come from the trigger; an open account: nothing moves.
--      is_staff             a closed member of the staff is not staff.
--
-- 4. A deletion leaves no name (R3-03, R3-11, R1-05), reports_person_gone:
--      the reporter leaves  the report stays (84/F12, owner 20.10.2026): reporter_id empties,
--                           the reporter's handle, name, email and id are scraped from the text.
--      the person reported  as 126, and their handle, name, email and id are replaced by
--                           "[gone]" in every free text of the reports about them (details,
--                           every string inside the copy and the evidence, the decision note).
--                           As far as it goes: a nickname, a misspelling, a photo is not found.
--      the staff log        a line about the person loses their id (target_id empty, or
--                           gone:<report> for a report line) and the same words; a line of a
--                           report about or by them too. The line stays.
--      the crash lines      what log_error kept of the person (client_errors) goes.
--
-- 5. banned_marks (R1-07): no plain handle and no unsalted md5. Both are sha256 with a server
--    secret (banned_marks_secret, one row, closed, as crowd_secret of 116): a trigger salts
--    whatever is written (delete_account still writes md5 and the handle; it is not touched),
--    the rows already there are salted once. ban_returns asks the salted email; a new trigger
--    on profiles keeps a marked handle taken (a sign-up drops it, as before; an edit is
--    "handle: taken"). retention_prune deletes a mark after 12 months.
--
-- 6. Comments (R3-08, R3-13): the comments rule also asks hidden_by_report, so the table
--    itself no longer hands a reporter what they reported; comment_holders keeps such a
--    topic with replies as the placeholder. comments_check_depth answers a member with the
--    one sentence for every refusal (gone, hidden, a block, another night, a third level).
--    Every other table a member may read directly (has_table_privilege + pg_policies) holds
--    nothing a reader hides by report: cities, djs, dj_sets, dj_follows, event_types, events,
--    feedback (admin), friendships (own), profile_photos, profile_settings (own),
--    push_tokens (own), swipes, venues; profiles and checkins by column (own row / own).
--
-- 7. The bell (R3-14, R3-15, R3-10): notice_shown decides a record for its reader. A reply
--    run counts only the replies of people the reader can reach and did not report, and names
--    the last of those; the run disappears only when nothing of it is left. A spark record of
--    a spark the reader reported is gone. A closed account still reads its bell, marks it read
--    and deletes from it (notice_reader: signed in, not deleted).
--
-- 8. The lock screen (R3-12): push_text no longer puts the name of a group (the words of a
--    member) into a title; "your group" stands in its place. The line of a plan, a vote and
--    its result (group_messages.body, a member's words) no longer reaches the body either.
--
-- 9. A closed account writes nothing (R3-10, the safety half; promise 8): guard_banned of 52
--    on push_tokens, feedback, spark_invites and the group tables that had none; and a new
--    statement guard (guard_banned_rows) refuses every update and delete a closed account
--    sends to comments, room lines, sparks and their invites, posts, keeps, check-ins,
--    tickets and the group tables, also when the rule shows it no row. The deletion of the
--    account goes through (afterhours.leaving), as in 131. Left open on purpose: the appeal,
--    the export, the deletion, push_unregister (signing out), the bell, log_error.
--
-- 10. Who is counted (R2-04, R2-08): the going count of a spark and its guest list leave out
--     a guest across a block with the reader or with the host, and a closed guest (spark_rows,
--     spark_inbox, spark_mine, spark_people). The group readers (group_thread, group_stats,
--     group_nights, my_groups) leave out a member across a block either way and a closed one.

-- ------------------------------------------------------------ 3. staff, not closed (R3-17)

-- 42: plus the ban.
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select (p.is_admin or p.account_type = 'community_manager') and p.banned_at is null
                   from public.profiles p where p.id = auth.uid()), false);
$$;

-- ------------------------------------------------------------ 2. a notice never fails the act (R3-18)

-- 53: the same row, its own errors caught.
create or replace function public.notice(p_user uuid, p_kind text, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notices (user_id, kind, data)
  select p_user, p_kind, coalesce(p_data, '{}') where p_user is not null;
exception when others then
  raise warning 'notice skipped: %', sqlerrm;
end;
$$;
revoke all on function public.notice(uuid, text, jsonb) from public, anon, authenticated;

-- ------------------------------------------------------------ 5. banned_marks, salted (R1-07)

create table if not exists public.banned_marks_secret (k text not null);
alter table public.banned_marks_secret enable row level security;
revoke all on public.banned_marks_secret from public, anon, authenticated;
insert into public.banned_marks_secret (k)
select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
where not exists (select 1 from public.banned_marks_secret);

create or replace function public.banned_mark_of(p_kind text, p_value text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case when p_value is null then null else
    encode(sha256(convert_to((select k from public.banned_marks_secret limit 1) || ':' || p_kind || ':' || p_value, 'UTF8')), 'hex')
  end;
$$;
revoke execute on function public.banned_mark_of(text, text) from public, anon, authenticated;

-- Whatever is written (delete_account of 120 writes md5(email) and the handle) is salted
-- before it lands. A value that is already a mark (64 hex) stays.
create or replace function public.banned_marks_salt()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.mark is not null and new.mark !~ '^[0-9a-f]{64}$' then
    new.mark := public.banned_mark_of('mail', lower(new.mark));
  end if;
  if new.handle is not null and new.handle !~ '^[0-9a-f]{64}$' then
    new.handle := public.banned_mark_of('handle', lower(btrim(new.handle)));
  end if;
  return new;
end;
$$;
revoke execute on function public.banned_marks_salt() from public, anon, authenticated;
drop trigger if exists banned_marks_salt on public.banned_marks;
create trigger banned_marks_salt before insert or update on public.banned_marks
  for each row execute function public.banned_marks_salt();

-- the rows already there, once (a second paste finds nothing to do)
update public.banned_marks set mark = mark
 where mark !~ '^[0-9a-f]{64}$' or (handle is not null and handle !~ '^[0-9a-f]{64}$');

create or replace function public.banned_handle(p_handle text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_handle is not null and exists (
    select 1 from public.banned_marks m
     where m.handle = public.banned_mark_of('handle', lower(btrim(p_handle))));
$$;
revoke execute on function public.banned_handle(text) from public, anon, authenticated;

-- 74: the email asked salted.
create or replace function public.ban_returns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  mail text;
begin
  select u.email into mail from auth.users u where u.id = new.id;
  if mail is not null and exists (select 1 from public.banned_marks
                                   where mark = public.banned_mark_of('mail', md5(lower(mail)))) then
    perform set_config('afterhours.ban', 'on', true);
    update public.profiles
       set banned_at = now(), banned_reason = 'banned before', banned_by = null
     where id = new.id;
    perform set_config('afterhours.ban', '', true);
  end if;
  return new;
end;
$$;
revoke execute on function public.ban_returns() from public, anon, authenticated;

-- A marked handle stays taken. Fires before guard_handle (by name), whose plain lookup no
-- longer finds a salted mark. A new profile drops the handle (as handle_new_user did with a
-- wish in the marks); an edit is refused with guard_handle's words.
create or replace function public.banned_handle_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.handle is null then return new; end if;
  if tg_op = 'UPDATE' and new.handle is not distinct from old.handle then return new; end if;
  if public.banned_handle(new.handle) then
    if tg_op = 'INSERT' then
      new.handle := null;
      new.onboarded_at := null;
      return new;
    end if;
    raise exception 'handle: taken' using errcode = '23505';
  end if;
  return new;
end;
$$;
revoke execute on function public.banned_handle_guard() from public, anon, authenticated;
drop trigger if exists banned_handle_guard on public.profiles;
create trigger banned_handle_guard
  before insert or update of handle on public.profiles
  for each row execute function public.banned_handle_guard();

-- ------------------------------------------------------------ 3. the ban, one truth (R1-06, R3-05, R3-06)

create or replace function public.ban_effects()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  me       uuid := auth.uid();
  deciding text := coalesce(current_setting('afterhours.deciding', true), '');
  why      text := left(nullif(btrim(coalesce(new.banned_reason, '')), ''), 1000);
  r        record;
  closed   bigint[] := array[]::bigint[];
begin
  if old.banned_at is null and new.banned_at is not null then
    -- hidden while closed, remembered so that lifting the ban shows it again
    insert into public.ban_hidden (user_id, kind, id)
    select new.id, 'comment', c.id from public.comments c where c.author_id = new.id and not c.is_hidden
    on conflict do nothing;
    update public.comments set is_hidden = true where author_id = new.id and not is_hidden;
    insert into public.ban_hidden (user_id, kind, id)
    select new.id, 'post', x.id from public.posts x where x.author_id = new.id and not x.is_hidden
    on conflict do nothing;
    update public.posts set is_hidden = true where author_id = new.id and not is_hidden;

    -- open reports about the person close with the account (E-069), each with its line in
    -- the audit and a word to its reporter; the decision that closes the account keeps its own
    for r in
      select x.id, x.kind, x.target, x.status, x.reporter_id, x.reason
        from public.reports x
       where x.status in ('PENDING', 'IN_REVIEW')
         and coalesce(x.target_owner_id, public.report_author_any(x.kind, x.target)) = new.id
         and x.kind || ':' || x.target <> deciding
       order by x.id
       for update
    loop
      insert into public.staff_log (actor_id, action, target, target_id, note, report_id, prior_status, final_status, result, outcome)
      values (me, 'SUSPEND_USER', 'report:' || r.kind, r.target, why, r.id, r.status, 'RESOLVED', 'SUCCESS',
              jsonb_build_object('suspended', true, 'outcome', 'closed with the account'));
      update public.reports x
         set status = 'RESOLVED',
             resolution = jsonb_build_object('action', 'SUSPEND_USER', 'note', why, 'guardianId', me,
                                             'outcome', 'closed with the account'),
             resolved_at = now(), resolved_by = me, last_action_error = null
       where x.id = r.id;
      closed := closed || r.id;
      if r.reporter_id is not null and r.reason <> 'filter' then
        perform public.notice(r.reporter_id, 'report_removed', jsonb_build_object('what', r.kind));
      end if;
    end loop;
    if cardinality(closed) > 0 then
      begin
        update public.notifications set read_at = now() where report_id = any (closed) and read_at is null;
      exception when others then
        raise warning 'notice skipped: %', sqlerrm;
      end;
    end if;

    insert into public.staff_log (actor_id, action, target, target_id, note)
    values (me, 'ban', 'person', new.id::text, left(new.banned_reason, 200));

  elsif old.banned_at is not null and new.banned_at is null then
    -- what the ban hid comes back (A-074); what the staff removed on a report stays removed
    update public.comments c set is_hidden = false
      from public.ban_hidden h
     where h.user_id = new.id and h.kind = 'comment' and h.id = c.id and c.is_hidden;
    update public.posts x set is_hidden = false
      from public.ban_hidden h
     where h.user_id = new.id and h.kind = 'post' and h.id = x.id and x.is_hidden;
    delete from public.ban_hidden where user_id = new.id;

    insert into public.staff_log (actor_id, action, target, target_id, note)
    values (me, 'unban', 'person', new.id::text, null);
  end if;
  return null;
end;
$$;
revoke execute on function public.ban_effects() from public, anon, authenticated;
drop trigger if exists ban_effects on public.profiles;
create trigger ban_effects
  after update on public.profiles
  for each row
  when ((old.banned_at is null) is distinct from (new.banned_at is null))
  execute function public.ban_effects();

-- 127: the effects are the trigger's; an account already closed stays as it was closed.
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
  -- already closed: nothing moves, and the one who closed it stays the one (R3-06)
  if p.banned_at is not null then
    return;
  end if;
  perform set_config('afterhours.ban', 'on', true);
  update public.profiles
     set banned_at = now(), banned_reason = left(nullif(btrim(p_reason), ''), 300), banned_by = me
   where id = p_user and banned_at is null;
  perform set_config('afterhours.ban', '', true);
end;
$$;
revoke execute on function public.staff_ban(uuid, text) from public, anon;
grant execute on function public.staff_ban(uuid, text) to authenticated;

-- 127: the same door; the effects are the trigger's.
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
  if not exists (select 1 from public.profiles where id = p_user and banned_at is not null) then
    return;
  end if;
  perform set_config('afterhours.ban', 'on', true);
  update public.profiles set banned_at = null, banned_reason = null, banned_by = null where id = p_user;
  perform set_config('afterhours.ban', '', true);
end;
$$;
revoke execute on function public.staff_unban(uuid) from public, anon;
grant execute on function public.staff_unban(uuid) to authenticated;

-- ------------------------------------------------------------ 2. the gate (R3-04, R3-07, R3-18)

-- 127: the claim holds every sibling; nobody decides on themselves; an admin by an admin.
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
  fin      text;
  own      uuid;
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

  -- the open reports on the same thing go with this one, and a claim on any of them holds
  -- them all (R3-04)
  select array_agg(x.id order by x.id) into sibs from public.reports x
   where x.kind = r.kind and x.target = r.target and x.status in ('PENDING', 'IN_REVIEW');
  sibs := coalesce(sibs, array[]::bigint[]);
  perform 1 from public.reports x where x.id = any (sibs) order by x.id for update;
  if exists (select 1 from public.reports x
              where (x.id = r.id or x.id = any (sibs))
                and x.status = 'IN_REVIEW' and x.processing_by is distinct from me
                and x.processing_at > now() - interval '5 minutes') then
    raise exception 'another staff member is handling this report' using errcode = '55P03';
  end if;

  own := coalesce(r.target_owner_id, public.report_author_any(r.kind, r.target));
  -- nobody decides on a report about themselves; an admin is decided by an admin (R3-07)
  if own is not null and own = me then
    raise exception 'not about yourself' using errcode = '42501';
  end if;
  if own is not null and not coalesce(public.is_admin(), false)
     and exists (select 1 from public.profiles p where p.id = own and (p.is_admin or p.account_type = 'admin')) then
    raise exception 'only an admin decides on an admin' using errcode = '42501';
  end if;

  if prior in ('PENDING', 'IN_REVIEW') then
    update public.reports x
       set status = 'IN_REVIEW', processing_action = act, processing_by = me, processing_at = now()
     where x.id = r.id;
  end if;

  -- what the decision does; a failure rolls back here and is kept below. The ban trigger
  -- leaves the reports of this thing to this decision (one audit line, one word each).
  perform set_config('afterhours.deciding', r.kind || ':' || r.target, true);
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
  perform set_config('afterhours.deciding', '', true);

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
    -- notice() catches its own errors (R3-18): a word that cannot be written takes nothing back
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
    begin
      update public.notifications set read_at = now() where report_id = any (sibs) and read_at is null;
    exception when others then
      raise warning 'notice skipped: %', sqlerrm;
    end;
  end if;

  return query select r.id, fin, case when ok then 'SUCCESS' else 'FAILED' end, err;
end;
$$;
revoke execute on function public.moderate_report_run(bigint, text, text, boolean) from public, anon, authenticated;

-- 127: a claim held on any sibling refuses a second claim.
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
  if exists (select 1 from public.reports x
              where x.kind = r.kind and x.target = r.target and x.status = 'IN_REVIEW'
                and x.processing_by is distinct from me
                and x.processing_at > now() - interval '5 minutes') then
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

-- ------------------------------------------------------------ 1. the report door (R3-01, R3-02, R3-20)

-- What the reporter saw of a profile: the fields of the card at their level (person_view,
-- 122); someone the reporter blocked (no card any more) by name and handle only.
create or replace function public.report_seen_profile(p_viewer uuid, p_other uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select jsonb_build_object(
              'text', left(concat_ws(' · ', v.handle, v.display_name, v.bio, v.about), 1500),
              'name', left(coalesce(v.display_name, v.handle), 160),
              'evidence', jsonb_strip_nulls(jsonb_build_object(
                            'displayName', v.display_name, 'handle', v.handle,
                            'bio', left(v.bio, 1500), 'about', left(v.about, 1500), 'photoURL', v.photo)))
       from public.person_view(p_viewer, p_other) v),
    (select jsonb_build_object(
              'text', left(concat_ws(' · ', p.handle, p.display_name), 1500),
              'name', left(coalesce(p.display_name, p.handle), 160),
              'evidence', jsonb_strip_nulls(jsonb_build_object('displayName', p.display_name, 'handle', p.handle)))
       from public.profiles p where p.id = p_other));
$$;
revoke execute on function public.report_seen_profile(uuid, uuid) from public, anon, authenticated;

-- 126: the profile asks the card's own level. Every kind keeps its question.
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
    -- the card is there for the reporter (a friend, an open card, someone who asked them),
    -- or the reporter blocked that person (D-044); else it is not there (R3-01)
    select p.id into a from public.profiles p
     where (p.id::text = p_target or p.handle = lower(btrim(p_target)))
       and coalesce(to_jsonb(p) ->> 'status', 'ACTIVE') <> 'DELETED'
       and (p.id = me
            or public.person_level(me, p.id) in ('friend', 'open', 'asker')
            or (p.banned_at is null
                and coalesce(to_jsonb(p) ->> 'status', 'ACTIVE') = 'ACTIVE'
                and exists (select 1 from public.blocks b where b.blocker_id = me and b.blocked_id = p.id)
                and not exists (select 1 from public.blocks b where b.blocker_id = p.id and b.blocked_id = me)))
     limit 1;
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

-- 126: a profile's copy is what the reporter saw (R3-01).
create or replace function public.report_snapshot()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  f    jsonb := public.report_facts(new.kind, new.target);
  seen jsonb;
  hit  text;
begin
  if new.kind = 'profile' and new.reporter_id is not null and new.reporter_id = auth.uid()
     and (f ->> 'owner') is not null then
    seen := public.report_seen_profile(new.reporter_id, (f ->> 'owner')::uuid);
    if seen is not null then
      f := f || jsonb_build_object('text', seen -> 'text', 'name', seen -> 'name', 'evidence', seen -> 'evidence');
    end if;
  end if;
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

-- 126: the ceilings first, then the thing (R3-02); not there = null, counted (R3-01); the same
-- open report again = its id (R3-20).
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

  -- the ceilings, before anything is asked about the thing: a full hour or day answers the
  -- same whatever the target, and every try counts
  perform pg_advisory_xact_lock(hashtext('report:' || me::text));
  if (select count(*) from public.reports r
       where r.reporter_id = me and r.reason <> 'filter' and r.created_at > now() - interval '1 day') >= 30 then
    raise exception 'thirty today is enough; the staff are on it';
  end if;
  perform public.read_rate('report', 10);

  a := public.report_author(p_kind, t);
  -- not there for the reporter: no error, so the count of this try stays (a raise would roll
  -- it back); the same answer for a thing that is hidden from them and one that never was
  if a is null then return null; end if;
  if a = me then raise exception 'that is yours'; end if;
  -- a profile is stored by its id, whichever way it was named
  if p_kind = 'profile' then t := a::text; end if;

  -- already open: that report, quietly
  select r.id into rid from public.reports r
   where r.reporter_id = me and r.kind = p_kind and r.target = t and r.status in ('PENDING', 'IN_REVIEW')
   order by r.id limit 1;
  if rid is not null then return rid; end if;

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

-- ------------------------------------------------------------ 4. a deletion leaves no name (R3-03, R3-11, R1-05)

-- The words that name a person: handle, display name, email (3 characters at least) and the
-- id, as one case-blind pattern; null when there is nothing to look for.
create or replace function public.gone_pattern(p_handle text, p_name text, p_mail text, p_id uuid)
returns text
language sql
immutable
as $$
  select nullif(array_to_string(array_remove(array[
           case when p_mail is not null and length(btrim(p_mail)) >= 3
                then regexp_replace(btrim(p_mail), '([.*+?^${}()|\[\]\\])', '\\\1', 'g') end,
           case when p_handle is not null and length(btrim(p_handle)) >= 3
                then regexp_replace(btrim(p_handle), '([.*+?^${}()|\[\]\\])', '\\\1', 'g') end,
           case when p_name is not null and length(btrim(p_name)) >= 3
                then regexp_replace(btrim(p_name), '([.*+?^${}()|\[\]\\])', '\\\1', 'g') end,
           p_id::text], null), '|'), '');
$$;
revoke execute on function public.gone_pattern(text, text, text, uuid) from public, anon, authenticated;

create or replace function public.gone_text(p_text text, p_pattern text)
returns text
language sql
immutable
as $$
  select case when p_text is null or p_pattern is null then p_text
              else regexp_replace(p_text, p_pattern, '[gone]', 'gi') end;
$$;
revoke execute on function public.gone_text(text, text) from public, anon, authenticated;

-- Every string inside a jsonb value, keys untouched.
create or replace function public.gone_json(p_json jsonb, p_pattern text)
returns jsonb
language plpgsql
immutable
as $$
declare
  out jsonb;
begin
  if p_json is null or p_pattern is null then return p_json; end if;
  case jsonb_typeof(p_json)
    when 'string' then
      return to_jsonb(public.gone_text(p_json #>> '{}', p_pattern));
    when 'object' then
      select coalesce(jsonb_object_agg(e.key, public.gone_json(e.value, p_pattern)), '{}'::jsonb)
        into out from jsonb_each(p_json) e;
      return out;
    when 'array' then
      select coalesce(jsonb_agg(public.gone_json(e.value, p_pattern) order by e.o), '[]'::jsonb)
        into out from jsonb_array_elements(p_json) with ordinality e(value, o);
      return out;
    else
      return p_json;
  end case;
end;
$$;
revoke execute on function public.gone_json(jsonb, text) from public, anon, authenticated;

-- 126: the reports a person made stay without them; the reports about them stay without
-- their name in any free text; the staff log keeps its lines without their id.
create or replace function public.reports_person_gone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  p     public.profiles%rowtype;
  who   uuid;
  mail  text;
  pat   text;
  about bigint[];
  made  bigint[];
begin
  if tg_op = 'DELETE' then p := old; else p := new; end if;
  who := p.id;
  select u.email into mail from auth.users u where u.id = who;
  pat := public.gone_pattern(p.handle, p.display_name, mail, who);

  select coalesce(array_agg(r.id), array[]::bigint[]) into about from public.reports r
   where r.target_owner_id = who
      or r.snapshot ->> 'author_id' = who::text
      or (r.kind = 'profile' and r.target = who::text);
  select coalesce(array_agg(r.id), array[]::bigint[]) into made from public.reports r
   where r.reporter_id = who;

  -- what the person reported stays, without them (84/F12, owner 20.10.2026)
  update public.reports r
     set reporter_id = null,
         details    = public.gone_text(r.details, pat),
         evidence   = public.gone_json(r.evidence, pat),
         snapshot   = public.gone_json(r.snapshot, pat),
         resolution = public.gone_json(r.resolution, pat)
   where r.id = any (made);

  -- what was reported about them stays, without their name, handle, email or id
  update public.reports r
     set snapshot = public.gone_json(
                      (coalesce(r.snapshot, '{}'::jsonb) - 'author' - 'author_id')
                      || jsonb_build_object('deleted_account', true)
                      || case when r.kind = 'profile'
                              then jsonb_build_object('text', nullif(concat_ws(' · ', r.evidence ->> 'bio', r.evidence ->> 'about'), ''))
                              else '{}'::jsonb end, pat),
         evidence = public.gone_json(
                      (coalesce(r.evidence, '{}'::jsonb) - 'authorName' - 'displayName' - 'handle' - 'photoURL')
                      || jsonb_build_object('deletedAccount', true), pat),
         details = public.gone_text(r.details, pat),
         resolution = public.gone_json(r.resolution, pat),
         target_name = null,
         target_owner_id = null,
         target = case when r.kind = 'profile' then 'gone:' || r.id else r.target end,
         target_id = case when r.kind = 'profile' then 'gone:' || r.id else r.target_id end
   where r.id = any (about);

  -- a member of the staff who decided: their id leaves the decision too
  update public.reports r set resolution = r.resolution - 'guardianId'
   where r.resolution ->> 'guardianId' = who::text;

  -- the staff log: a line about the person loses their id; the words of a line about them,
  -- or of a report about or by them, lose their name (the line stays)
  update public.staff_log l
     set target_id = case when l.report_id is not null and l.target like 'report:%' then 'gone:' || l.report_id end,
         note      = public.gone_text(l.note, pat),
         outcome   = public.gone_json(l.outcome, pat),
         error     = public.gone_text(l.error, pat)
   where l.target_id = who::text;
  update public.staff_log l
     set note    = public.gone_text(l.note, pat),
         outcome = public.gone_json(l.outcome, pat),
         error   = public.gone_text(l.error, pat)
   where l.report_id = any (about || made)
      or position(who::text in coalesce(l.note, '') || coalesce(l.outcome::text, '') || coalesce(l.error, '')) > 0;

  -- the crash lines the person's phone sent (log_error) are theirs, of no use without them
  delete from public.client_errors e where e.user_id = who;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke execute on function public.reports_person_gone() from public, anon, authenticated;
drop trigger if exists reports_person_gone on public.profiles;
create trigger reports_person_gone before delete on public.profiles
  for each row execute function public.reports_person_gone();
drop trigger if exists reports_person_leaving on public.profiles;
create trigger reports_person_leaving after update on public.profiles
  for each row
  when (to_jsonb(new) ->> 'status' = 'DELETED' and to_jsonb(old) ->> 'status' is distinct from 'DELETED')
  execute function public.reports_person_gone();

-- ------------------------------------------------------------ 6. comments (R3-08, R3-13)

-- 109/132: the rule asks hidden_by_report too. 132 moved the block question of this rule to
-- private.hidden_by_block (the full answer); without 132 the public name gives it.
do $$
begin
  if to_regprocedure('private.hidden_by_block(uuid)') is not null then
    execute $p$alter policy comments_read on public.comments
      using ((not is_hidden and not private.hidden_by_block(author_id)
              and not public.hidden_by_report('comment', id::text)) or public.is_admin())$p$;
  else
    execute $p$alter policy comments_read on public.comments
      using ((not is_hidden and not public.hidden_by_block(author_id)
              and not public.hidden_by_report('comment', id::text)) or public.is_admin())$p$;
  end if;
end $$;

-- 131: a topic you reported is no longer in the table for you (the rule above); when it still
-- has a reply you can read, it comes here and reads as the placeholder. The admin reads it in
-- the table (the rule lets them), so it is not here twice for them.
create or replace function public.comment_holders()
returns table (id uuid, event_id uuid, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, t.event_id, t.created_at
  from public.comments t
  where t.parent_id is null
    and not public.hidden_by_block(t.author_id)
    and (t.is_hidden
         or (not public.is_admin() and public.hidden_by_report('comment', t.id::text)))
    and exists (select 1 from public.comments r
                where r.parent_id = t.id and not r.is_hidden and r.removed_at is null
                  and not public.hidden_by_block(r.author_id)
                  and not public.hidden_by_report('comment', r.id::text));
$$;
revoke execute on function public.comment_holders() from public;
grant execute on function public.comment_holders() to anon, authenticated;

-- 01: a member hears one sentence for every refusal of a reply (gone, a third level, another
-- night); comments_gate (128) says the same for hidden, removed and blocked. The service and
-- the seed tools keep the old words.
create or replace function public.comments_check_depth()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  parent public.comments%rowtype;
begin
  if new.parent_id is null then
    return new;
  end if;

  select * into parent from public.comments where id = new.parent_id;

  if auth.uid() is not null
     and (parent.id is null or parent.parent_id is not null or parent.event_id is distinct from new.event_id) then
    raise exception 'this comment takes no replies' using errcode = '42501';
  end if;

  if parent.parent_id is not null then
    raise exception 'a reply cannot be replied to (two levels only)';
  end if;

  if parent.event_id <> new.event_id then
    raise exception 'a reply must belong to the same event as its topic';
  end if;

  return new;
end;
$$;

-- ------------------------------------------------------------ 7. the bell (R3-14, R3-15, R3-10)

-- The bell's door: signed in and not deleted. A closed account still reads its bell (K12).
create or replace function public.notice_reader()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  u uuid := auth.uid();
begin
  if u is null or public.account_gone(u) then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  return u;
end;
$$;
revoke execute on function public.notice_reader() from public, anon, authenticated;

-- One record as its reader may see it: shown or not, who to name, the data. A reply run
-- keeps the replies of people the reader can reach and did not report, named by the last of
-- them; a spark record of a spark the reader reported is gone; any other record from across
-- a block or a closed account waits.
create or replace function public.notice_shown(p_me uuid, p_kind text, p_actor uuid, p_data jsonb, p_dest_kind text, p_dest_id text)
returns table (shown boolean, actor uuid, data jsonb)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  i      int;
  c      text;
  a      text;
  vis    int := 0;
  last_a uuid;
begin
  if p_kind = 'reply' and jsonb_typeof(p_data -> 'c') = 'array' then
    for i in 0 .. jsonb_array_length(p_data -> 'c') - 1 loop
      c := p_data -> 'c' ->> i;
      a := p_data -> 'a' ->> i;
      if (a is null or public.reachable(p_me, a::uuid))
         and (c is null or not public.hidden_by_report('comment', c)) then
        vis := vis + 1;
        if a is not null then last_a := a::uuid; end if;
      end if;
    end loop;
    if vis = 0 then
      return query select false, null::uuid, null::jsonb;
    else
      return query select true, last_a, p_data || jsonb_build_object('n', vis);
    end if;
    return;
  end if;
  if p_dest_kind = 'spark' and p_dest_id is not null and p_kind <> 'spark_in'
     and public.hidden_by_report('spark', p_dest_id) then
    return query select false, null::uuid, null::jsonb;
    return;
  end if;
  return query select (p_actor is null or public.reachable(p_me, p_actor)), p_actor, p_data;
end;
$$;
revoke execute on function public.notice_shown(uuid, text, uuid, jsonb, text, text) from public, anon, authenticated;

-- 129: through notice_shown; a closed account reads too.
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
  me  uuid := public.notice_reader();
  lim int  := least(greatest(coalesce(p_limit, 50), 1), 50);
begin
  return query
  select x.id, x.kind, x.actor_id, x.actor_name, x.data, x.dest_kind, x.dest_id, x.url, x.created_at, x.read_at
  from (
    select n.id, n.kind,
           case when nm.name is not null then s.actor end as actor_id,
           nm.name as actor_name,
           s.data - 'a' - 'c' as data,
           case when n.dest_kind = 'person' and nm.name is null then null else n.dest_kind end as dest_kind,
           case when n.dest_kind = 'person' and nm.name is null then null else n.dest_id end as dest_id,
           case when n.dest_kind = 'person' and nm.name is null then null
                else public.notice_url(n.kind, n.dest_kind, n.dest_id) end as url,
           n.created_at, n.read_at
    from public.notifications n
    cross join lateral public.notice_shown(me, n.kind, n.actor_id, n.data, n.dest_kind, n.dest_id) s
    left join lateral (select public.push_name(me, s.actor) as name) nm on true
    where n.user_id = me and s.shown
    union all
    select o.id, o.kind, null::uuid, null::text, o.data, null::text, null::text, null::text, o.created_at, o.seen_at
    from public.notices o
    where o.user_id = me
  ) x
  order by x.created_at desc, x.id desc
  limit lim;
end;
$$;

-- 129: the same, a closed account too.
create or replace function public.notification_read(p_id bigint)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.notice_reader();
begin
  update public.notifications set read_at = coalesce(read_at, now()) where id = p_id and user_id = me;
  if found then
    return true;
  end if;
  update public.notices set seen_at = coalesce(seen_at, now()) where id = p_id and user_id = me;
  return found;
end;
$$;

-- 129: the same, a closed account too.
create or replace function public.notifications_read_all()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.notice_reader();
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

-- 129: the same, a closed account too.
create or replace function public.notification_delete(p_id bigint)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.notice_reader();
begin
  delete from public.notifications where id = p_id and user_id = me;
  if found then
    return true;
  end if;
  delete from public.notices where id = p_id and user_id = me;
  return found;
end;
$$;

-- 129: counts what my_notifications shows.
create or replace function public.my_unread()
returns table (notifications int, dms int)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  me uuid := public.notice_reader();
  n  int;
  d  int := 0;
begin
  n := (select count(*)::int from public.notifications x
          cross join lateral public.notice_shown(me, x.kind, x.actor_id, x.data, x.dest_kind, x.dest_id) s
         where x.user_id = me and x.read_at is null and s.shown)
     + (select count(*)::int from public.notices o where o.user_id = me and o.seen_at is null);
  begin
    execute 'select coalesce(sum(l.unread), 0)::int from public.dm_list() l' into d;
  exception when others then
    d := 0;
  end;
  return query select n, d;
end;
$$;

-- ------------------------------------------------------------ 8. the lock screen (R3-12)

-- 130: the name of a group is the word of a member: it never reaches a title or a body;
-- "your group" stands where it stood.
create or replace function public.push_text(p_kind text, p_lang text, p_data jsonb)
returns table (title text, body text)
language plpgsql
immutable
as $$
declare
  pair record;
  lng  text := case when p_lang in ('en', 'de', 'tr') then p_lang else 'en' end;
  d    jsonb := coalesce(p_data, '{}'::jsonb) - 'text' - 'group';
  grp  text := case lng when 'de' then 'deine gruppe' when 'tr' then 'grubun' else 'your group' end;
begin
  -- the title of a spark, and the line of a plan, a vote and its result, is the word of a member
  if p_kind like 'spark%' or p_kind in ('group_plan', 'group_round', 'group_won') then
    d := d - 'title';
  end if;

  select x.title, x.body into title, body
  from (values
    ('friend_request',  'en', 'friend request',                '{name} wants to add you'),
    ('friend_request',  'de', 'freundschaftsanfrage',          '{name} möchte dich hinzufügen'),
    ('friend_request',  'tr', 'arkadaşlık isteği',             '{name} seni eklemek istiyor'),
    ('friend_accepted', 'en', 'you are friends now',           '{name} accepted your request'),
    ('friend_accepted', 'de', 'ihr seid jetzt freunde',        '{name} hat deine anfrage angenommen'),
    ('friend_accepted', 'tr', 'artık arkadaşsınız',            '{name} isteğini kabul etti'),
    ('match',           'en', '{name} is going too',           '{title}'),
    ('match',           'de', '{name} geht auch hin',          '{title}'),
    ('match',           'tr', '{name} de gidiyor',             '{title}'),
    ('friend_live',     'en', '{name} is out now',             '{title}'),
    ('friend_live',     'de', '{name} ist gerade unterwegs',   '{title}'),
    ('friend_live',     'tr', '{name} şu an dışarıda',         '{title}'),
    ('night_soon',      'en', 'tonight · {time}',              '{title}'),
    ('night_soon',      'de', 'heute nacht · {time}',          '{title}'),
    ('night_soon',      'tr', 'bu gece · {time}',              '{title}'),
    ('room_open',       'en', 'your room is open',             '{title} · 48 hours to write'),
    ('room_open',       'de', 'dein raum ist offen',           '{title} · 48 stunden zum schreiben'),
    ('room_open',       'tr', 'odan açık',                     '{title} · 48 saat yazabilirsin'),
    ('room_closing',    'en', 'your room closes soon',         '{title} · the last two hours'),
    ('room_closing',    'de', 'dein raum schließt bald',       '{title} · die letzten zwei stunden'),
    ('room_closing',    'tr', 'odan birazdan kapanıyor',       '{title} · son iki saat'),
    ('room_message',    'en', '{name} in {title}',             'a new line in your room'),
    ('room_message',    'de', '{name} in {title}',             'eine neue zeile in deinem raum'),
    ('room_message',    'tr', '{title} · {name}',              'odanda yeni bir satır'),
    ('reply',           'en', '{name} replied',                'a new reply'),
    ('reply',           'de', '{name} hat geantwortet',        'eine neue antwort'),
    ('reply',           'tr', '{name} cevap verdi',            'yeni bir cevap'),
    ('digest',          'en', 'this weekend in {city}',        '{n} nights · {friends} kept by friends'),
    ('digest',          'de', 'dieses wochenende in {city}',   '{n} nächte · {friends} von freunden behalten'),
    ('digest',          'tr', 'bu hafta sonu {city}',          '{n} gece · {friends} tanesini arkadaşların sakladı'),
    ('dj_live',         'en', '{name} plays soon',             '{where} · {time}'),
    ('dj_live',         'de', '{name} legt bald auf',          '{where} · {time}'),
    ('dj_live',         'tr', '{name} birazdan çalıyor',       '{where} · {time}'),
    ('wave',            'en', '2nd wave',                      'a friend of {via} kept {title}'),
    ('wave',            'de', '2. welle',                      'ein freund von {via} hat {title} behalten'),
    ('wave',            'tr', '2. dalga',                      '{via} üzerinden biri {title} gecesini sakladı'),
    -- a spark: who, what kind, when — never the title its host wrote (G-036)
    ('spark',           'en', '{name} is starting something',  '{what} · {when}'),
    ('spark',           'de', '{name} startet etwas',          '{what} · {when}'),
    ('spark',           'tr', '{name} bir şey başlatıyor',     '{what} · {when}'),
    ('spark_in',        'en', '{name} is in',                  'your spark · {what}'),
    ('spark_in',        'de', '{name} ist dabei',              'dein spark · {what}'),
    ('spark_in',        'tr', '{name} geliyor',                'spark''ın · {what}'),
    -- a group: never its name (the words of a member, R3-12)
    ('group_ask',       'en', 'a group invite',                '{name} invites you · say yes or no in groups'),
    ('group_ask',       'de', 'eine gruppeneinladung',         '{name} lädt dich ein · ja oder nein unter gruppen'),
    ('group_ask',       'tr', 'grup daveti',                   '{name} seni davet ediyor · gruplarda evet ya da hayır de'),
    ('group_added',     'en', 'you are in a new group',        '{name} added you · swipe nights together'),
    ('group_added',     'de', 'du bist in einer neuen gruppe', '{name} hat dich hinzugefügt · wischt zusammen'),
    ('group_added',     'tr', 'yeni bir gruptasın',            '{name} seni ekledi · birlikte gece seçin'),
    ('group_joined',    'en', '{group}',                       '{name} joined'),
    ('group_joined',    'de', '{group}',                       '{name} ist dazugekommen'),
    ('group_joined',    'tr', '{group}',                       '{name} gruba katıldı'),
    ('group_match',     'en', '{group} · everyone is in',      '{title}'),
    ('group_match',     'de', '{group} · alle sind dabei',     '{title}'),
    ('group_match',     'tr', '{group} · herkes var',          '{title}'),
    -- a vote, its result, a plan: the words are a member's line in the chat, never on the lock screen
    ('group_round',     'en', '{group} · vote',                '{name} started a vote'),
    ('group_round',     'de', '{group} · abstimmung',          '{name} lässt abstimmen'),
    ('group_round',     'tr', '{group} · oylama',              '{name} oylama başlattı'),
    ('group_won',       'en', '{group} · the vote is in',      'open the group to see it'),
    ('group_won',       'de', '{group} · abgestimmt',          'öffne die gruppe, um es zu sehen'),
    ('group_won',       'tr', '{group} · oylama bitti',        'sonucu grupta gör'),
    ('group_plan',      'en', '{group} · the plan',            '{name} made a plan'),
    ('group_plan',      'de', '{group} · der plan',            '{name} hat einen plan gemacht'),
    ('group_plan',      'tr', '{group} · plan',                '{name} bir plan yaptı'),
    ('group_message',   'en', '{group} · {name}',              'a new message'),
    ('group_message',   'de', '{group} · {name}',              'eine neue nachricht'),
    ('group_message',   'tr', '{group} · {name}',              'yeni bir mesaj'),
    ('group_live',      'en', '{group} · live now',            '{name} wants to swipe together, now'),
    ('group_live',      'de', '{group} · gerade live',         '{name} will jetzt zusammen wischen'),
    ('group_live',      'tr', '{group} · şimdi canlı',         '{name} şimdi birlikte kaydırmak istiyor'),
    ('group_ticket',    'en', '{group} · tomorrow',            'you are in for {title} but have no ticket yet'),
    ('group_ticket',    'de', '{group} · morgen',              'du bist bei {title} dabei, hast aber noch kein ticket'),
    ('group_ticket',    'tr', '{group} · yarın',               '{title} için geliyorsun ama henüz biletin yok'),
    ('post',            'en', '{name} posted',                 'a new post'),
    ('post',            'de', '{name} hat gepostet',           'ein neuer post'),
    ('post',            'tr', '{name} paylaştı',               'yeni bir gönderi'),
    ('post_like',       'en', '{name} likes your post',        'open yours to see it'),
    ('post_like',       'de', '{name} gefällt dein post',      'in yours ansehen'),
    ('post_like',       'tr', '{name} gönderini beğendi',      'yours sekmesinde'),
    ('post_comment',    'en', '{name} commented',              'a new comment'),
    ('post_comment',    'de', '{name} hat kommentiert',        'ein neuer kommentar'),
    ('post_comment',    'tr', '{name} yorum yaptı',            'yeni bir yorum'),
    -- 59_dms.sql: a direct message; the name, never the words
    ('dm',              'en', '{name}',                        'a new message'),
    ('dm',              'de', '{name}',                        'eine neue nachricht'),
    ('dm',              'tr', '{name}',                        'yeni bir mesaj'),
    ('staff',           'en', 'the panel',                     '{n} waiting: reports, nights sent in, dj pages'),
    ('staff',           'de', 'das panel',                     '{n} warten: meldungen, eingesandte nächte, dj-seiten'),
    ('staff',           'tr', 'panel',                         '{n} iş bekliyor: şikayetler, gönderilen geceler, dj sayfaları'),
    -- 72_night_changed.sql: a night you kept, answered or hold a ticket for
    ('night_changed',   'en', '{title}',                       '{what}'),
    ('night_changed',   'de', '{title}',                       '{what}'),
    ('night_changed',   'tr', '{title}',                       '{what}'),
    -- 75_spark_off.sql: a spark you said in to was taken back by its host
    ('spark_off',       'en', '{name} took it back',            'a spark you were in on'),
    ('spark_off',       'de', '{name} hat es abgesagt',         'ein spark, bei dem du dabei warst'),
    ('spark_off',       'tr', '{name} iptal etti',              'katıldığın bir spark'),
    -- 96_spark_edit.sql: a spark you said in to was changed by its host
    ('spark_changed',   'en', 'a spark you are in on',          '{name} changed it · {what}'),
    ('spark_changed',   'de', 'ein spark, bei dem du dabei bist', '{name} hat es geändert · {what}'),
    ('spark_changed',   'tr', 'katıldığın bir spark',           '{name} değiştirdi · {what}'),
    -- 97_venue_desk.sql: a word from a room you keep nights at (the own line of the manager)
    ('venue',           'en', '{venue}',                        '{line}'),
    ('venue',           'de', '{venue}',                        '{line}'),
    ('venue',           'tr', '{venue}',                        '{line}')
  ) as x(kind, lang, title, body)
  where x.kind = p_kind and x.lang = lng;

  -- a kind without words: something plain, never an empty push
  if title is null then
    title := 'afterhours';
    body  := case lng when 'de' then 'etwas neues für dich' when 'tr' then 'senin için yeni bir şey'
                       else 'something new for you' end;
  end if;

  -- the group in general words, before anything a caller passed can take its place
  title := replace(title, '{group}', grp);
  body  := replace(body,  '{group}', grp);

  -- The words of a member never reach a lock screen (the decision of owner, 11.10.2026): what the
  -- triggers still pass as text is dropped here, whatever the caller.
  for pair in select * from jsonb_each_text(d) loop
    title := replace(title, '{' || pair.key || '}', coalesce(pair.value, ''));
    body  := replace(body,  '{' || pair.key || '}', coalesce(pair.value, ''));
  end loop;

  -- nobody the reader may see: "someone", in the language of the phone
  title := replace(replace(title, '{name}', case lng when 'de' then 'jemand' when 'tr' then 'biri' else 'someone' end),
                   '{via}', case lng when 'de' then 'jemandem' when 'tr' then 'birisi' else 'someone' end);
  body  := replace(replace(body,  '{name}', case lng when 'de' then 'jemand' when 'tr' then 'biri' else 'someone' end),
                   '{via}', case lng when 'de' then 'jemandem' when 'tr' then 'birisi' else 'someone' end);
  -- whatever is still missing leaves no braces behind
  title := btrim(regexp_replace(regexp_replace(title, '\{[a-z_]+\}', '', 'g'), '^( · )+|( · )+$', '', 'g'));
  body  := btrim(regexp_replace(regexp_replace(body,  '\{[a-z_]+\}', '', 'g'), '^( · )+|( · )+$', '', 'g'));
  return next;
end;
$$;

-- ------------------------------------------------------------ 9. a closed account writes nothing (R3-10)

-- For a statement: a closed account (not leaving) sends no update and no delete, also when
-- the rule of the table shows it no row (it used to pass, silently, as zero rows).
create or replace function public.guard_banned_statement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and public.is_banned(auth.uid())
     and coalesce(current_setting('afterhours.leaving', true), '') <> auth.uid()::text then
    raise exception 'this account is closed' using errcode = '42501';
  end if;
  return null;
end;
$$;
revoke execute on function public.guard_banned_statement() from public, anon, authenticated;

do $$
declare
  t text;
begin
  -- the rows a closed account would still write (guard_banned of 52/131, unchanged)
  foreach t in array array['push_tokens', 'feedback', 'spark_invites', 'group_asks', 'group_ballots', 'group_legs',
                           'group_live', 'group_live_skips', 'group_round_options', 'group_rounds', 'group_swipes',
                           'group_tickets']
  loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('drop trigger if exists guard_banned on public.%I', t);
    execute format('create trigger guard_banned before insert or update on public.%I for each row execute function public.guard_banned()', t);
  end loop;
  -- every update and delete a closed account sends
  foreach t in array array['comments', 'room_posts', 'sparks', 'spark_invites', 'posts', 'post_comments', 'post_likes',
                           'rsvps', 'swipes', 'checkins', 'tickets', 'groups', 'group_members', 'group_messages',
                           'group_photos', 'group_invites', 'group_asks', 'group_ballots', 'group_legs', 'group_live',
                           'group_live_skips', 'group_round_options', 'group_rounds', 'group_swipes', 'group_tickets']
  loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('drop trigger if exists guard_banned_rows on public.%I', t);
    execute format('create trigger guard_banned_rows before update or delete on public.%I for each statement execute function public.guard_banned_statement()', t);
  end loop;
end $$;

-- ------------------------------------------------------------ 10. who is counted (R2-04, R2-08)

-- 109: the going count leaves out a guest across a block with the reader or the host, and a
-- closed guest.
create or replace function public.spark_rows()
returns table (
  id          uuid,
  kind        text,
  title       text,
  starts_at   timestamptz,
  place       text,
  host_handle text,
  host_name   text,
  going       int,
  wave        int,
  mine        boolean,
  my_answer   text,
  lat         double precision,
  lng         double precision
)
language sql
stable
security definer
set search_path = public
as $$
  with near as (select person, hops from public.spark_waves(auth.uid()))
  select s.id, s.kind, s.title, s.starts_at, s.place, p.handle, p.display_name,
         (select count(*)::int from public.spark_invites g
           where g.spark_id = s.id and g.answer = 'in'
             and (g.user_id = auth.uid()
                  or (public.reachable(auth.uid(), g.user_id) and public.reachable(s.host_id, g.user_id)))),
         n.hops,
         s.host_id = auth.uid(),
         i.answer,
         case when s.host_id = auth.uid() or n.hops = 1 then s.lat else round(s.lat::numeric, 2)::double precision end,
         case when s.host_id = auth.uid() or n.hops = 1 then s.lng else round(s.lng::numeric, 2)::double precision end
  from public.sparks s
  join public.profiles p on p.id = s.host_id
  left join near n on n.person = s.host_id
  left join public.spark_invites i on i.spark_id = s.id and i.user_id = auth.uid()
  where auth.uid() is not null
    and s.starts_at > now() - interval '6 hours'
    and (s.host_id = auth.uid()
         or (public.reachable(auth.uid(), s.host_id)
             and (i.user_id is not null
                  or (s.reach is not null and n.hops <= s.reach))));
$$;
revoke execute on function public.spark_rows() from public, anon, authenticated;

-- 131: the same count.
create or replace function public.spark_inbox()
returns table (
  id          uuid,
  kind        text,
  title       text,
  starts_at   timestamptz,
  place       text,
  host_handle text,
  host_name   text,
  going       int,
  wave        int
)
language sql
stable
security definer
set search_path = public
as $$
  with near as (select person, hops from public.spark_waves(auth.uid()))
  select s.id, s.kind, s.title, s.starts_at, s.place, p.handle, p.display_name,
         (select count(*)::int from public.spark_invites g
           where g.spark_id = s.id and g.answer = 'in'
             and (g.user_id = auth.uid()
                  or (public.reachable(auth.uid(), g.user_id) and public.reachable(s.host_id, g.user_id)))),
         n.hops
  from public.sparks s
  join public.profiles p on p.id = s.host_id
  left join near n on n.person = s.host_id
  left join public.spark_invites i on i.spark_id = s.id and i.user_id = auth.uid()
  where auth.uid() is not null
    and s.host_id <> auth.uid()
    and public.reachable(auth.uid(), s.host_id)
    and not public.hidden_by_report('spark', s.id::text)
    and s.starts_at > now() - interval '6 hours'
    and (
      (i.user_id is not null and i.answer = 'waiting')
      or (i.user_id is null and s.reach is not null and n.hops <= s.reach)
    )
  order by s.starts_at;
$$;

-- 28: the host counts only the guests the host can reach.
create or replace function public.spark_mine()
returns table (
  id         uuid,
  kind       text,
  title      text,
  starts_at  timestamptz,
  place      text,
  reach      int,
  invited    int,
  going      int,
  not_going  int
)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.kind, s.title, s.starts_at, s.place, s.reach::int,
         count(i.user_id)::int,
         count(*) filter (where i.answer = 'in')::int,
         count(*) filter (where i.answer = 'out')::int
  from public.sparks s
  left join public.spark_invites i on i.spark_id = s.id and public.reachable(s.host_id, i.user_id)
  where s.host_id = auth.uid()
    and s.starts_at > now() - interval '1 day'
  group by s.id
  order by s.starts_at;
$$;

-- 109: the list leaves out the same guests the count leaves out.
create or replace function public.spark_people(p_spark uuid)
returns table (name text, answer text, answered_at timestamptz, me boolean)
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(p.handle, p.display_name, 'someone'), i.answer, i.answered_at, i.user_id = auth.uid()
  from public.spark_invites i
  join public.profiles p on p.id = i.user_id
  join public.sparks s on s.id = i.spark_id
  where i.spark_id = p_spark
    and i.answer in ('in', 'out')
    and auth.uid() is not null
    and (i.user_id = auth.uid()
         or (public.reachable(auth.uid(), i.user_id) and public.reachable(s.host_id, i.user_id)))
    and (
      s.host_id = auth.uid()
      or (public.reachable(auth.uid(), s.host_id)
          and exists (select 1 from public.spark_invites m
                      where m.spark_id = p_spark and m.user_id = auth.uid() and m.answer = 'in'))
    )
    -- someone who is in sees the others who are in, not who said no
    and (s.host_id = auth.uid() or i.answer = 'in')
  order by (i.answer = 'in') desc, i.answered_at desc nulls last;
$$;

-- 131: a member across a block either way, or closed, is not in the thread.
create or replace function public.group_thread(p_group uuid, p_after bigint default 0)
returns table (id bigint, user_id uuid, name text, kind text, body text, event_slug text, created_at timestamptz, mine boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.need_member(p_group);
  return query
    select * from (
      select m.id, m.user_id, coalesce(p.display_name, p.handle), m.kind, m.body, e.slug, m.created_at, m.user_id = auth.uid()
      from public.group_messages m
      left join public.profiles p on p.id = m.user_id
      left join public.events e on e.id = m.event_id
      where m.group_id = p_group and m.id > coalesce(p_after, 0)
        and (m.user_id is null or m.user_id = auth.uid() or public.reachable(auth.uid(), m.user_id))
        and (m.user_id = auth.uid() or not public.hidden_by_report('group_message', m.id::text))
      order by m.id desc
      limit 80) x
    order by x.id;
end;
$$;

-- 108: the regular is never someone across a block or closed.
create or replace function public.group_stats(p_group uuid)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  members uuid[];
begin
  perform public.need_member(p_group);
  members := array(select user_id from public.group_members where group_id = p_group);
  return json_build_object(
    'nights', (select count(*) from public.group_night_rows(p_group)),
    'nights_year', (select count(*) from public.group_night_rows(p_group) r join public.events e on e.id = r.event_id
                    where coalesce(e.starts_at, r.first_at) >= date_trunc('year', now())),
    'room', (select v.name from public.group_night_rows(p_group) r join public.events e on e.id = r.event_id
             join public.venues v on v.id = e.venue_id group by v.name order by count(*) desc, v.name limit 1),
    'regular', (select json_build_object('name', coalesce(p.display_name, p.handle), 'n', count(*))
                from public.group_night_rows(p_group) r cross join lateral unnest(r.people) u(uid) join public.profiles p on p.id = u.uid
                where u.uid = auth.uid() or public.reachable(auth.uid(), u.uid)
                group by p.id, p.display_name, p.handle order by count(*) desc, p.display_name limit 1),
    'matches', (select count(*) from (
                  select s.event_id from public.group_swipes s where s.group_id = p_group and s.direction = 'right'
                    and s.user_id = any(members)
                  group by s.event_id having count(*) = cardinality(members)) x),
    'votes', (select count(*) from public.group_rounds where group_id = p_group),
    'photos', (select count(*) from public.group_photos ph where ph.group_id = p_group and public.group_photo_seen(p_group, ph.event_id, ph.user_id)),
    -- the vibe: from every yes said in the group and every night gone to together
    'kinds', (select coalesce(json_agg(k.name), '[]'::json) from (
                select t.name from (
                  select s.event_id from public.group_swipes s where s.group_id = p_group and s.direction = 'right'
                  union all select r.event_id from public.group_night_rows(p_group) r) x
                join public.events e on e.id = x.event_id join public.event_types t on t.id = e.type_id
                group by t.name order by count(*) desc, t.name limit 2) k),
    -- averaged from 18:00, so 23:00 and 01:00 make midnight, not noon
    'hour', (select ((round(avg(((extract(hour from e.starts_at) + 6)::int % 24)))::int + 18) % 24)
             from (select s.event_id from public.group_swipes s where s.group_id = p_group and s.direction = 'right'
                   union all select r.event_id from public.group_night_rows(p_group) r) x
             join public.events e on e.id = x.event_id where e.starts_at is not null)
  );
end;
$$;

-- 109: the people of a night and its photos, the same.
create or replace function public.group_nights(p_group uuid)
returns table (id uuid, slug text, title text, starts_at timestamptz, venue_name text, city_name text, image_url text,
               people json, all_of_us boolean, photos int, cover text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  n int;
begin
  perform public.need_member(p_group);
  select count(*) into n from public.group_members where group_id = p_group;
  return query
    select e.id, e.slug, e.title, e.starts_at, v.name, c.name, e.image_url,
           (select json_agg(json_build_object('id', p.id, 'name', coalesce(p.display_name, p.handle), 'card', r.cards[i]) order by i)
              from generate_subscripts(r.people, 1) i join public.profiles p on p.id = r.people[i]
              where p.id = auth.uid() or public.reachable(auth.uid(), p.id)),
           cardinality(r.people) >= n,
           (select count(*)::int from public.group_photos ph where ph.group_id = p_group and ph.event_id = e.id
              and (ph.user_id = auth.uid() or public.reachable(auth.uid(), ph.user_id))),
           (select ph.path from public.group_photos ph where ph.group_id = p_group and ph.event_id = e.id
              and (ph.user_id = auth.uid() or public.reachable(auth.uid(), ph.user_id)) order by ph.created_at limit 1)
    from public.group_night_rows(p_group) r
    join public.events e on e.id = r.event_id
    join public.cities c on c.id = e.city_id
    left join public.venues v on v.id = e.venue_id
    order by coalesce(e.starts_at, r.first_at) desc;
end;
$$;

-- 109: the faces, the same.
create or replace function public.my_groups()
returns table (id uuid, name text, emoji text, color text, cover_path text, kind text, city_slug text,
               date_from date, date_to date, members int, faces uuid[], matches int, to_swipe int,
               live int, archived boolean)
language sql
stable
security definer
set search_path = public
as $$
  with mine as (
    select g.* from public.groups g join public.group_members m on m.group_id = g.id and m.user_id = auth.uid()
  )
  select g.id, g.name, g.emoji, g.color, g.cover_path, g.kind, g.city_slug, g.date_from, g.date_to,
         (select count(*)::int from public.group_members m where m.group_id = g.id),
         array(select m.user_id from public.group_members m where m.group_id = g.id
                 and (m.user_id = auth.uid() or public.reachable(auth.uid(), m.user_id)) order by m.joined_at limit 4),
         (select count(*)::int from public.group_matches(g.id) x where x.status = 'match'),
         (select count(*)::int from public.group_window(g.id) e
           where not exists (select 1 from public.group_swipes s where s.group_id = g.id and s.user_id = auth.uid() and s.event_id = e.id)),
         (select count(*)::int from public.group_live l where l.group_id = g.id and l.seen_at > now() - interval '40 seconds'),
         g.kind = 'once' and g.date_to < current_date
  from mine g
  order by (g.kind = 'once' and g.date_to < current_date), g.created_at desc;
$$;

-- ------------------------------------------------------------ keeping (R1-07)

-- 131: plus the marks of a closed account that deleted itself, after 12 months.
create or replace function public.retention_prune()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n int := 0;
  k int;
begin
  delete from public.push_outbox where (sent_at is not null and sent_at < now() - interval '30 days')
                                    or (sent_at is null and created_at < now() - interval '7 days');
  get diagnostics k = row_count; n := n + k;
  delete from public.reports where handled and created_at < now() - interval '1 year';
  get diagnostics k = row_count; n := n + k;
  delete from public.appeals where settled_at is not null and settled_at < now() - interval '1 year';
  get diagnostics k = row_count; n := n + k;
  delete from public.notices where created_at < now() - interval '90 days';
  get diagnostics k = row_count; n := n + k;
  n := n + coalesce(public.notice_prune(), 0);
  delete from public.banned_marks where at < now() - interval '12 months';
  get diagnostics k = row_count; n := n + k;
  return n;
end;
$$;
revoke execute on function public.retention_prune() from public, anon, authenticated;

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('133_alignment_fixes_safety.sql', '47320a7700af4a261709ff77272f469f38cac1607555ded1b0817c977acab90d');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('133_alignment_fixes_safety.sql');
  end if;
end $$;
