-- afterhours — each sweep, and what it should have taken (139)
--
-- cron_health() (87) says when ANY job last ran well, and push-flush runs every five
-- minutes: a nightly prune could be dead for weeks under it. The privacy notice names
-- periods and the sweeps keep them, but nothing said so out loud. Two reads for the
-- morning check (tools/health.mjs), counts and job names only, nothing of a person:
--
--   cron_jobs()          one row per pg_cron job: its name, whether it is active, its
--                        last good run and its last failed one (never its command or
--                        its messages). Outside Supabase (the tests) the cron schema is
--                        missing and the answer is no row, as cron_health's is zero.
--   retention_overdue()  one row per kept table: how many of its rows are more than a
--                        day past the period its nightly sweep keeps. The day is so the
--                        check never races the sweep; a count above zero means the
--                        sweep is not deleting. The periods are the sweeps' own:
--                          push_outbox        sent 30 days, unsent 7 days   retention_prune (133)
--                          reports            handled, 1 year               retention_prune (133)
--                          appeals            settled, 1 year               retention_prune (133)
--                          notices            90 days                       retention_prune (133)
--                          notifications      90 days                       notice_prune (129)
--                          banned_marks       12 months                     retention_prune (133)
--                          account_deletions  its purge_after               account_deletions_prune (120)
--                          feedback           DONE, 1 year                  feedback_prune (126)
--                          client_errors      30 days                       client-errors-prune (51)
--                          guests             30 days unused                guests_prune (54)
--                        A sweep that changes its period changes its line here too
--                        (sweep-checks.test.mjs runs each sweep and wants every count at
--                        zero after it).
--
-- Like cron_health, both are open to the public key: the morning check calls them
-- signed out, and neither returns an id, a text, an address or a time of a person.

-- ------------------------------------------------------------ each job

create or replace function public.cron_jobs()
returns table (jobname text, active boolean, last_ok timestamptz, last_failed timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if to_regclass('cron.job') is null or to_regclass('cron.job_run_details') is null then
    return;
  end if;
  return query execute $q$
    select j.jobname::text,
           j.active,
           (select max(d.end_time) from cron.job_run_details d where d.jobid = j.jobid and d.status = 'succeeded'),
           (select max(d.end_time) from cron.job_run_details d where d.jobid = j.jobid and d.status = 'failed')
      from cron.job j
     order by j.jobname
  $q$;
end;
$$;
revoke all on function public.cron_jobs() from public;
grant execute on function public.cron_jobs() to anon, authenticated;

-- ------------------------------------------------------------ rows past their period

create or replace function public.retention_overdue()
returns table (what text, overdue int)
language sql
stable
security definer
set search_path = public
as $$
  with late as (select now() - interval '1 day' as t)
  select 'push_outbox', count(*)::int from public.push_outbox, late
   where (sent_at is not null and sent_at < late.t - interval '30 days')
      or (sent_at is null and created_at < late.t - interval '7 days')
  union all
  select 'reports', count(*)::int from public.reports, late
   where handled and created_at < late.t - interval '1 year'
  union all
  select 'appeals', count(*)::int from public.appeals, late
   where settled_at is not null and settled_at < late.t - interval '1 year'
  union all
  select 'notices', count(*)::int from public.notices, late
   where created_at < late.t - interval '90 days'
  union all
  select 'notifications', count(*)::int from public.notifications, late
   where created_at < late.t - interval '90 days'
  union all
  select 'banned_marks', count(*)::int from public.banned_marks, late
   where at < late.t - interval '12 months'
  union all
  select 'account_deletions', count(*)::int from public.account_deletions, late
   where purge_after < late.t
  union all
  select 'feedback', count(*)::int from public.feedback, late
   where status = 'DONE' and created_at < late.t - interval '1 year'
  union all
  select 'client_errors', count(*)::int from public.client_errors, late
   where at < late.t - interval '30 days'
  union all
  -- as guests_prune reads them; through to_jsonb so a missing column is no error
  select 'guests', count(*)::int from auth.users u left join public.profiles p on p.id = u.id, late
   where coalesce((to_jsonb(u) ->> 'is_anonymous')::boolean, false)
     and greatest(u.created_at,
                  coalesce((to_jsonb(u) ->> 'last_sign_in_at')::timestamptz, u.created_at),
                  coalesce(p.last_seen_at, u.created_at)) < late.t - interval '30 days';
$$;
revoke all on function public.retention_overdue() from public;
grant execute on function public.retention_overdue() to anon, authenticated;

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('139_sweep_checks.sql', 'ca6e2dd283d33b23e630d6cc49088b60458da55075c71e9f9a96cf7f1bca901b');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('139_sweep_checks.sql');
  end if;
end $$;
