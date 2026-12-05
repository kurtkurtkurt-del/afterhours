-- afterhours — the door to KULA, built and shut (121)
--
-- "Sign in with kula" is on the way (design K15). KULA is the sister app; today it can
-- prove only that a session belongs to one of its sign-ins (a Firebase ID token), and
-- that proof is checked by a server function that is not written yet. What is built now
-- is where the proof will land: who is linked to whom, and the move of their things,
-- in parts, each of which can fail and be tried again. Nothing here moves anything yet.
--
--   identity_links        one afterhours person ↔ one KULA account (external_id is the
--                         KULA uid: text, not a uuid). One KULA account links to one
--                         person, one person to one KULA account. Closed: no policy, no
--                         grant; a person sees their own link only through kula_door().
--   transfer_jobs         one move per link: waiting → running → done / failed / cancelled;
--                         at most one open (waiting, running) per person.
--   transfer_parts        the four parts of a move, in this order: person (1), blocks (2),
--                         network (3), messages (4). Blocks go before the network and the
--                         messages, so a blocked person never comes back through a move.
--                         moved / kept / skipped count rows; note is a short code, never
--                         free text.
--   All three hang off auth.users on delete cascade: a deleted account leaves no link,
--   no job, no part (the KULA account itself is not touched).
--
--   kula_door()                 → open, linked, job_status. Open to everyone, because the
--                                 sign-in screen asks before there is a session; a
--                                 signed-out caller or a guest learns only that the door
--                                 is shut. A closed account is refused (assert_member).
--   kula_link(proof)            the way in from a browser: refused for a visitor, a guest, a
--                                 closed or deleted account, and for everybody else
--                                 "kula sign-in is not open yet". The proof is never read
--                                 here; when the door opens, a server function checks it.
--   kula_link_apply(user, external_id, verified_by)
--                               the way in from the server, for the service role only (the
--                                 coming server function, after it checked the proof).
--                                 Writes the link and opens a job with its four parts,
--                                 waiting. Refused with one and the same sentence for
--                                 every reason (no such person, a guest, a closed or
--                                 deleted account, the KULA account linked to someone
--                                 else, the person linked to another KULA account, a
--                                 malformed id), so the answer never says who is linked.
--                                 The same link again is no new link: it returns the open
--                                 job, or opens a new one.
--   kula_unlink()               a member drops their own link and every move of it.
--   transfer_status()           a member reads the parts of their latest move.
--
-- Rules for the move itself (I notes §3.c: the afterhours card of the member wins, a block is
-- never lifted by a move, nothing is silently deleted) belong to the server function and
-- the parts; only the rules that can be judged at the door are judged here.

-- ------------------------------------------------------------ the tables

create table if not exists public.identity_links (
  provider     text not null check (provider in ('kula')),
  external_id  text not null check (external_id ~ '^[!-~]{1,128}$'),
  user_id      uuid not null references auth.users (id) on delete cascade,
  linked_at    timestamptz not null default now(),
  verified_by  text not null check (verified_by in ('firebase_id_token')),
  primary key (provider, external_id),
  unique (user_id, provider)
);
alter table public.identity_links enable row level security;
revoke all on public.identity_links from public, anon, authenticated;

create table if not exists public.transfer_jobs (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  provider     text not null check (provider in ('kula')),
  status       text not null default 'waiting'
               check (status in ('waiting', 'running', 'done', 'failed', 'cancelled')),
  created_at   timestamptz not null default now(),
  started_at   timestamptz,
  finished_at  timestamptz
);
create unique index if not exists transfer_jobs_one_open
  on public.transfer_jobs (user_id, provider) where status in ('waiting', 'running');
alter table public.transfer_jobs enable row level security;
revoke all on public.transfer_jobs from public, anon, authenticated;

create table if not exists public.transfer_parts (
  job_id      uuid not null references public.transfer_jobs (id) on delete cascade,
  part        text not null check (part in ('person', 'blocks', 'network', 'messages')),
  step        smallint not null,
  status      text not null default 'waiting'
              check (status in ('waiting', 'running', 'done', 'failed', 'skipped')),
  moved       int not null default 0 check (moved >= 0),
  kept        int not null default 0 check (kept >= 0),
  skipped     int not null default 0 check (skipped >= 0),
  note        text check (note is null or note ~ '^[a-z_]{1,40}$'),
  updated_at  timestamptz not null default now(),
  primary key (job_id, part),
  check ((part, step) in (('person', 1), ('blocks', 2), ('network', 3), ('messages', 4)))
);
alter table public.transfer_parts enable row level security;
revoke all on public.transfer_parts from public, anon, authenticated;

-- ------------------------------------------------------------ who may ask

-- A member at the door: signed in, not a guest, not closed, not deleted.
create or replace function public.kula_member()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null or public.account_gone(me) then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if public.is_guest() then
    raise exception 'make an account first' using errcode = '42501';
  end if;
  perform public.assert_member();
  return me;
end;
$$;
revoke execute on function public.kula_member() from public, anon, authenticated;

-- ------------------------------------------------------------ the door

create or replace function public.kula_door()
returns table (open boolean, linked boolean, job_status text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null or public.is_guest() then
    return query select false, false, null::text;
    return;
  end if;
  me := public.kula_member();
  return query
    select false,
           exists (select 1 from public.identity_links l where l.user_id = me and l.provider = 'kula'),
           (select j.status from public.transfer_jobs j
             where j.user_id = me and j.provider = 'kula'
             order by j.created_at desc, j.id limit 1);
end;
$$;
revoke execute on function public.kula_door() from public;
grant execute on function public.kula_door() to anon, authenticated;

create or replace function public.kula_link(p_proof text)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.kula_member();
  raise exception 'kula sign-in is not open yet' using errcode = '0A000';
end;
$$;
revoke execute on function public.kula_link(text) from public, anon;
grant execute on function public.kula_link(text) to authenticated;

-- ------------------------------------------------------------ the way in from the server

create or replace function public.kula_link_apply(p_user uuid, p_external text, p_verified_by text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  refused constant text := 'this kula account cannot be linked here';
  job uuid;
begin
  -- a token of a member is never the service: the grant below is the door, this is the lock
  if auth.uid() is not null then
    raise exception '%', refused using errcode = '42501';
  end if;

  if p_user is null or p_external is null or p_external !~ '^[!-~]{1,128}$'
     or p_verified_by is null or p_verified_by not in ('firebase_id_token') then
    raise exception '%', refused using errcode = '42501';
  end if;

  -- the person: an account (not a guest), alive, open
  if not exists (select 1 from auth.users u where u.id = p_user and not coalesce(u.is_anonymous, false))
     or not exists (select 1 from public.profiles p
                     where p.id = p_user and p.banned_at is null and p.status = 'ACTIVE')
     or public.account_gone(p_user) then
    raise exception '%', refused using errcode = '42501';
  end if;

  -- the KULA account belongs to someone else, or the person has another KULA account
  if exists (select 1 from public.identity_links l
              where l.provider = 'kula'
                and ((l.external_id = p_external and l.user_id <> p_user)
                  or (l.user_id = p_user and l.external_id <> p_external))) then
    raise exception '%', refused using errcode = '42501';
  end if;

  begin
    insert into public.identity_links (provider, external_id, user_id, verified_by)
    values ('kula', p_external, p_user, p_verified_by)
    on conflict (provider, external_id) do nothing;   -- the same link again: no new link

    select j.id into job from public.transfer_jobs j
     where j.user_id = p_user and j.provider = 'kula' and j.status in ('waiting', 'running');
    if job is null then
      insert into public.transfer_jobs (user_id, provider) values (p_user, 'kula') returning id into job;
      insert into public.transfer_parts (job_id, part, step)
      values (job, 'person', 1), (job, 'blocks', 2), (job, 'network', 3), (job, 'messages', 4);
    end if;
  exception when unique_violation or foreign_key_violation then
    -- a race with another link of either side: the same sentence
    raise exception '%', refused using errcode = '42501';
  end;
  return job;
end;
$$;
revoke execute on function public.kula_link_apply(uuid, text, text) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.kula_link_apply(uuid, text, text) to service_role;
  end if;
end $$;

-- ------------------------------------------------------------ what a member does with their own

create or replace function public.kula_unlink()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.kula_member();
  n  int;
begin
  delete from public.identity_links where user_id = me and provider = 'kula';
  get diagnostics n = row_count;
  delete from public.transfer_jobs where user_id = me and provider = 'kula';
  return n > 0;
end;
$$;
revoke execute on function public.kula_unlink() from public, anon;
grant execute on function public.kula_unlink() to authenticated;

create or replace function public.transfer_status()
returns table (part text, step int, status text, moved int, kept int, skipped int, note text,
               job_status text, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me  uuid := public.kula_member();
  job uuid;
begin
  select j.id into job from public.transfer_jobs j
   where j.user_id = me and j.provider = 'kula'
   order by j.created_at desc, j.id limit 1;
  return query
    select t.part, t.step::int, t.status, t.moved, t.kept, t.skipped, t.note, j.status, t.updated_at
      from public.transfer_parts t join public.transfer_jobs j on j.id = t.job_id
     where t.job_id = job
     order by t.step;
end;
$$;
revoke execute on function public.transfer_status() from public, anon;
grant execute on function public.transfer_status() to authenticated;

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('121_kula_door.sql', '46809c40c16c67c379e95ddd359c368f77552d3a8d402f68db3aadde671961dd');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('121_kula_door.sql');
  end if;
end $$;
