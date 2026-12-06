-- afterhours — the browser roles lose the table rights row security cannot hold (140)
--
-- A Supabase project hands every table and view that lands in public to anon and
-- authenticated with ALL rights (its default privileges). Row level security (on in every
-- table, catalog-locks.test.mjs) is what holds the rows. But some of those rights act on
-- the table as a whole and never meet a policy:
--
--   truncate     empties the table, every row, past every policy
--   references   lets a role point a foreign key at the table (and so read, by probing,
--                which keys exist)
--   trigger      lets a role hang its own trigger on the table
--   maintain     (Postgres 17 and on) vacuum, analyze, reindex, refresh, and lock table
--                in any mode
--
-- The browser path (PostgREST) offers none of them today, so nothing has used them; taking
-- them back is the second fence, so that a browser role holds only what a policy can judge.
-- Here: from every table and view in public, and for the tables a later file makes (the
-- default privileges of the role that runs the files: postgres, live and in the tests).
--
-- Then the writes (insert, update, delete).
--   anon (signed out) keeps one: the columns of a feedback note (the site sends one signed
--     out). Every other write it held could never pass a policy (anon has no auth.uid()
--     and is never is_admin()), and the app and the site write only signed in (the
--     outbox replays a job for the account that made it; resetSwipes, the settings page
--     and the language switch ask for a session first). profiles above all: its row is
--     made by the sign-up trigger (a definer), nothing signed out writes it.
--   authenticated loses a write only when all three hold:
--     1. neither the app nor the site, now or in any older version, makes that write on
--        that table directly (app/src, the *.js of the site, and their history);
--     2. no function that runs as the caller (not security definer) makes it, a trigger
--        included (friend_remove deletes friendships, swipe_set and swipes_reset write
--        swipes: those stay);
--     3. no policy for that command exists.
--   The staff rights on the catalog (cities, djs, dj_sets, event_types, events, venues:
--   is_admin() policies) stay with authenticated, and so do the column rights to update
--   profiles, checkins.show_friends, comments, feedback and friendships.
--
-- Not here: service_role and the private schema (untouched), sequences, functions, and the
-- default privileges for writes (a new table is still handed out whole, so the catalog
-- keeper sees it as a new door).

-- ------------------------------------------------------------ whole-table rights

revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
alter default privileges in schema public
  revoke truncate, references, trigger on tables from anon, authenticated;

-- maintain exists from Postgres 17; on an older server the line would not parse
do $$ begin
  if current_setting('server_version_num')::int >= 170000 then
    execute 'revoke maintain on all tables in schema public from anon, authenticated';
    execute 'alter default privileges in schema public revoke maintain on tables from anon, authenticated';
  end if;
end $$;

-- ------------------------------------------------------------ signed out: no write

-- every table and view in public; feedback keeps its column inserts (a revoke of insert on
-- the whole table would take them too), so there only update and delete go
do $$
declare r record;
begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f') loop
    if r.relname = 'feedback' then
      execute format('revoke update, delete on public.%I from anon', r.relname);
    else
      execute format('revoke insert, update, delete on public.%I from anon', r.relname);
    end if;
  end loop;
end $$;

-- ------------------------------------------------------------ signed in: writes nobody makes

-- three views, none of them updatable (joins, a union, a function): a write through them
-- has never worked; the right is noise
revoke insert, update, delete on public.events_public, public.comments_public, public.comments_read
  from authenticated;

-- the applied-files ledger (migration_done, a definer, writes it) and the venue staff list
-- (staff RPCs write it): no policy lets a browser role write either
revoke insert, update, delete on public.migrations, public.venue_managers from authenticated;

-- feedback: sent by insert (column rights, kept) and marked handled by an admin (kept);
-- nobody deletes a line, no policy lets them
revoke delete on public.feedback from authenticated;

-- profiles: the sign-up trigger makes the row, delete_account (a definer) ends it; no
-- insert or delete policy. Check-ins: check_in and check_out (definers). Neither is
-- written whole by a client (the column rights to update stay)
revoke insert, delete on public.checkins, public.profiles from authenticated;
revoke update on public.room_posts from authenticated;
revoke delete on public.profile_settings from authenticated;

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('140_table_grants.sql', 'aa220d7763aa11e326f732297cfcaba48a6619c85cc4d647eda0e5972f701fe9');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('140_table_grants.sql');
  end if;
end $$;
