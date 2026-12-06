-- afterhours — the door, built and shut: "is this person let in" asked in one place (138)
--
-- The owner, 06.12.2026: afterhours becomes invitation-only, as KULA is (K17). Signing in
-- will no longer be the same as getting in: an account waits at the door until a member’s
-- invitation lets it in. This file is the first step (1.1) and only the ground: one switch
-- on the server, one answer to "is this person let in", and the two columns of 120 that
-- hold it closed to everybody but the server. The switch is OFF. Off, nothing changes for
-- anybody: every account counts as let in, and no door asks the question yet (1.4 ties it
-- to the reads, the writes and the uploads; this file ties it to nothing).
--
--   door_settings          one row. door_on false = the door is shut off and everybody is
--                          in (today). Closed: no policy, no grant; the server or the owner
--                          flips it in SQL, no browser role and no button can:
--                            update public.door_settings set door_on = true,  set_at = now() where one;
--                            update public.door_settings set door_on = false, set_at = now() where one;
--                          Turning it off again is the whole way back (G1 §5.13). A missing
--                          row reads as off.
--   door_on()              the switch, for definer functions only.
--   is_admitted(person)    the one answer, for definer functions only (it would tell a
--                          stranger whether an id exists). The door off: yes for every
--                          person who is not deleted. The door on: yes for a person whose
--                          host_status is APPROVED, or who is staff (is_admin); never for
--                          a guest (anonymous) session, whatever its row says (S1, S4); no
--                          for a person with no profile row. Never for no id and never for
--                          a deleted id (the tombstone of 120).
--                          Being let in is not being in standing: a closed account stays
--                          let in (KULA keeps the two apart), and assert_member keeps
--                          refusing it, as it does today.
--   assert_admitted()      assert_member (131, untouched) and then the question:
--                          "an invitation is needed" (42501) for an account that is not
--                          let in. The door off, it answers exactly as assert_member does,
--                          for everybody (the test holds it). Called by nothing yet; 1.4
--                          decides where it stands and keeps a short list of calls that
--                          a person at the door may still make on assert_member.
--
--   server_session()       true only for the server: no person in the token, and neither
--                          the session role nor the role in the token is a browser role
--                          (anon, authenticated). A request with the anon key has no
--                          person either; it is not the server. What counts as the server:
--                          the migrations and the SQL editor (a direct connection, no
--                          token), the sign-up of the auth service, the cron jobs, the
--                          service key (role service_role).
--   admission_at_birth     before insert on profiles. The host columns at birth are never
--                          the browser’s: the door on, a new account is born NONE with no
--                          host; the door off, a row written by a browser role is born
--                          APPROVED with no host, whatever it sent (the column default
--                          stays APPROVED, so the door off a new account is born let in,
--                          as today). The server lets a person in at birth by setting
--                          afterhours.admit to the new id in the same transaction (a
--                          reviewer account, 1.9).
--   guard_admission        before update on profiles. host_status and host_id move only
--                          for the server (server_session), for a definer that set
--                          afterhours.admit to that very person (the invitation of 1.2
--                          will), and for the cascade of 120 when a host leaves (host_id
--                          cleared, nothing else).
--   afterhours.admit       set only transaction-local: set_config(’afterhours.admit’, id,
--                          true). Set for the session, it would stay on a pooled
--                          connection and let that person through on a later request.
--
-- What holds the two columns against the browser today, honestly: authenticated may
-- UPDATE only handle, display_name, bio, city_id (12), but on a live-like database the
-- browser roles still hold table-wide INSERT (and anon UPDATE and DELETE) on profiles,
-- held back only by row security: no insert policy, and an update policy for your own row
-- only (122). Taking those table grants back is the work of 140. Whatever a policy says
-- later, the two triggers above decide the host columns: a browser cannot be born let in
-- with the door on, cannot name its own host, and cannot move either column through any
-- definer (the test holds all three).
--
-- The members there are (S4): every account that is not a guest is let in, with no host
-- ("who invited you" stays empty: the founding generation). They are APPROVED since 120 by
-- the default; the update below says so on purpose and changes no row on the live
-- database. It runs once, the first time this file meets a database (before the switch
-- exists): pasted again later, after the door was open and shut, it lets nobody in who
-- was born at the door (G1 §5.13: they stay outside when it opens again).
-- The guest sessions there are (S4: they stay outside) are not written here: is_admitted
-- refuses a guest by the session itself, and a guest who becomes an account in place
-- (linkIdentity) while the door is off is a member like any other. When the door opens
-- (1.10) the guests of that day are set NONE in the same step, so a guest born before the
-- opening cannot turn into a member through the open door.
--
-- One reader of the column is older than this file: notice_ok (129) asks host_status =
-- APPROVED itself, so an account born at the door gets no bell and no push. The door off
-- nobody is born NONE and nothing changes; it is to ask is_admitted when 1.4 ties the door.

-- ------------------------------------------------------------ the members there are (S4)

do $$
begin
  if to_regclass('public.door_settings') is null then
    update public.profiles p
       set host_status = 'APPROVED'
     where p.host_status <> 'APPROVED'
       and not exists (select 1 from auth.users u where u.id = p.id and u.is_anonymous);
  end if;
end $$;

-- ------------------------------------------------------------ the switch

create table if not exists public.door_settings (
  one      boolean primary key default true check (one),
  door_on  boolean not null default false,
  note     text check (note is null or char_length(note) <= 200),
  set_at   timestamptz not null default now()
);
insert into public.door_settings (one) values (true) on conflict do nothing;

alter table public.door_settings enable row level security;
-- no policy: the server and the owner write it in SQL, door_on() reads it
revoke all on public.door_settings from public, anon, authenticated;

create or replace function public.door_on()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select d.door_on from public.door_settings d where d.one), false);
$$;
revoke execute on function public.door_on() from public, anon, authenticated;

-- ------------------------------------------------------------ the one answer

create or replace function public.is_admitted(p_user uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_user is null or public.account_gone(p_user) then false
    when not public.door_on() then true
    else exists (select 1 from public.profiles p
                  where p.id = p_user
                    and (p.host_status = 'APPROVED' or p.is_admin))
         and not exists (select 1 from auth.users u
                          where u.id = p_user and u.is_anonymous)
  end;
$$;
revoke execute on function public.is_admitted(uuid) from public, anon, authenticated;

create or replace function public.assert_admitted()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  u uuid := public.assert_member();
begin
  if not public.is_admitted(u) then
    raise exception 'an invitation is needed' using errcode = '42501';
  end if;
  return u;
end;
$$;
revoke execute on function public.assert_admitted() from public, anon, authenticated;

-- ------------------------------------------------------------ the columns of 120, closed

-- Inside a definer current_user is the owner; the role setting (set by the REST layer for
-- every request) and the token still name the caller.
create or replace function public.server_session()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is null
     and coalesce(nullif(current_setting('role', true), ''), 'none') not in ('anon', 'authenticated')
     and coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '')
           not in ('anon', 'authenticated');
$$;
revoke execute on function public.server_session() from public, anon, authenticated;

create or replace function public.admission_at_birth()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('afterhours.admit', true), '') = new.id::text then
    return new;                                     -- the server lets this person in
  end if;
  if public.door_on() then
    new.host_status := 'NONE';
    new.host_id := null;
  elsif not public.server_session() then
    new.host_status := 'APPROVED';                  -- the default, never a host of its choosing
    new.host_id := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.admission_at_birth() from public, anon, authenticated;

drop trigger if exists admission_at_birth on public.profiles;
create trigger admission_at_birth
  before insert on public.profiles
  for each row execute function public.admission_at_birth();

create or replace function public.guard_admission()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.host_status is not distinct from old.host_status
     and new.host_id is not distinct from old.host_id then
    return new;
  end if;
  if public.server_session() then
    return new;                                     -- the server, never the anon key
  end if;
  if coalesce(current_setting('afterhours.admit', true), '') = new.id::text then
    return new;                                     -- a definer letting this person in
  end if;
  if new.host_status is not distinct from old.host_status
     and new.host_id is null
     and not exists (select 1 from public.profiles h where h.id = old.host_id) then
    return new;                                     -- the host left (on delete set null)
  end if;
  raise exception 'only the server lets a person in' using errcode = '42501';
end;
$$;
revoke execute on function public.guard_admission() from public, anon, authenticated;

drop trigger if exists guard_admission on public.profiles;
create trigger guard_admission
  before update on public.profiles
  for each row execute function public.guard_admission();

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('138_admission_door.sql', '17d5ba0ec8b699c8b6dfa180dee483834cf1491a25fd3cc8528bf5b0661cd0c9');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('138_admission_door.sql');
  end if;
end $$;
