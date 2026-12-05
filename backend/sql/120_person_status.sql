-- afterhours — a person has one status, and a deletion leaves a mark that names nobody (120)
--
-- The sister app (KULA) keeps the state of a person in one word, and a shared reader of
-- both apps will ask that word. afterhours keeps the same truth in banned_at (52). This
-- file adds the word beside it and holds the two together; nothing that reads banned_at
-- changes (is_banned, assert_member, guard_banned stay as they are).
--
--   profiles.status        ACTIVE / SUSPENDED / DELETED, letter for letter as KULA
--                          writes it (design K3). A closed (banned) account is SUSPENDED.
--                          DELETED lives only inside delete_account(): the person is marked
--                          leaving before anything of theirs is touched, so a trigger of
--                          another table that fires during the deletion can tell a person
--                          who leaves from a row that is merely edited.
--   status_follows_ban     before insert or update on profiles. banned_at set → SUSPENDED,
--                          banned_at cleared → ACTIVE (staff_ban, staff_unban, ban_returns
--                          and every later ban function keep working untouched). The other
--                          way too: SUSPENDED written by the server stamps banned_at, ACTIVE
--                          clears it. Only the staff move it (the same afterhours.ban
--                          switch as 52) or the server itself (no auth.uid()); a person
--                          moves only themself, only to DELETED, only from delete_account.
--                          The browser has no column grant on it in the first place (12).
--   profiles.host_status   NONE / PENDING / APPROVED, and host_id: who let a person in.
--   profiles.host_id       KULA is entered by invitation; afterhours is open, so everyone is
--                          born APPROVED with no host. Columns only, nothing reads them
--                          (design K14); a shared reader finds the field it looks for.
--                          host_id is set null when the host deletes the account.
--
--   account_deletions      the tombstone (KULA keeps one for 30 days). An old token of a
--                          deleted account still carries its id for up to an hour; this is
--                          how the server knows that id is gone. It holds no id, no name,
--                          no email: only the sha256 of a fixed prefix and the id, and the
--                          day. Nothing can be read back from it; only a caller who already
--                          holds the id can ask, and only the server asks. Closed table, no
--                          key to profiles: the sweep of delete-account.test.mjs ("no row of
--                          any table still points at the person") stays green by design.
--                          Swept after 30 days (cron, and at every deletion).
--   account_gone(id)       true when that id was deleted in the last 30 days. Not a button:
--                          for definer functions (the doors) only.
--
--   handle_new_user        that of 107, with one change (design K8): the name of a new person
--                          comes from the name the sign-in gave, never from the front of
--                          the email. No name, no display name (the app shows the handle).
--                          A name the profile rules refuse is dropped instead of failing
--                          the sign-up, whatever those rules are by then.
--   delete_account         that of 111: the same gates and steps, plus the person marked
--                          DELETED first and the tombstone written last. The session is
--                          not revoked anywhere here, nor on a ban (design K12).
--
-- For the other packets of this alignment: a deletion can be caught by a BEFORE DELETE
-- trigger on public.profiles (every row of the person still exists then), or by any
-- trigger that sees profiles.status = DELETED for the person.

-- ------------------------------------------------------------ the columns

alter table public.profiles
  add column if not exists status text not null default 'ACTIVE';
alter table public.profiles drop constraint if exists profiles_status_known;
alter table public.profiles
  add constraint profiles_status_known check (status in ('ACTIVE', 'SUSPENDED', 'DELETED'));

alter table public.profiles
  add column if not exists host_status text not null default 'APPROVED';
alter table public.profiles drop constraint if exists profiles_host_status_known;
alter table public.profiles
  add constraint profiles_host_status_known check (host_status in ('NONE', 'PENDING', 'APPROVED'));

alter table public.profiles
  add column if not exists host_id uuid references public.profiles (id) on delete set null;
alter table public.profiles drop constraint if exists profiles_host_not_self;
alter table public.profiles
  add constraint profiles_host_not_self check (host_id is null or host_id <> id);

-- the accounts that are already closed (the server writes: no auth.uid(), no guard)
update public.profiles set status = 'SUSPENDED' where banned_at is not null and status = 'ACTIVE';
update public.profiles set status = 'ACTIVE'    where banned_at is null and status = 'SUSPENDED';

-- ------------------------------------------------------------ status and banned_at, one truth

create or replace function public.status_follows_ban()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  staff   boolean := coalesce(current_setting('afterhours.ban', true), '') = 'on';
  leaving boolean := coalesce(current_setting('afterhours.leaving', true), '') = new.id::text;
begin
  if tg_op = 'INSERT' then
    if new.banned_at is not null then
      new.status := 'SUSPENDED';
    elsif new.status = 'SUSPENDED' then
      new.banned_at := now();
    elsif new.status = 'DELETED' then
      new.status := 'ACTIVE';
    end if;
    return new;
  end if;

  if new.status is distinct from old.status then
    if old.status = 'DELETED' then
      raise exception 'this account is leaving' using errcode = '42501';
    end if;
    if new.status = 'DELETED' then
      if not leaving then
        raise exception 'only delete_account marks an account deleted' using errcode = '42501';
      end if;
    elsif auth.uid() is not null and not staff then
      raise exception 'only the staff close an account' using errcode = '42501';
    end if;
  end if;

  if new.banned_at is distinct from old.banned_at then
    -- the ban moved (52 and its heirs): the word follows, unless the person is leaving
    if new.status <> 'DELETED' then
      new.status := case when new.banned_at is null then 'ACTIVE' else 'SUSPENDED' end;
    end if;
  elsif new.status is distinct from old.status then
    -- the word moved: the ban follows
    if new.status = 'SUSPENDED' and new.banned_at is null then
      new.banned_at := now();
      new.banned_by := auth.uid();
    elsif new.status = 'ACTIVE' and new.banned_at is not null then
      new.banned_at := null;
      new.banned_reason := null;
      new.banned_by := null;
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.status_follows_ban() from public, anon, authenticated;

-- named to run after guard_banned_profile (52), which judges the row as it was sent
drop trigger if exists status_follows_ban on public.profiles;
create trigger status_follows_ban
  before insert or update on public.profiles
  for each row execute function public.status_follows_ban();

-- ------------------------------------------------------------ the tombstone

create table if not exists public.account_deletions (
  mark         text primary key check (mark ~ '^[0-9a-f]{64}$'),
  deleted_at   timestamptz not null default now(),
  purge_after  timestamptz not null default now() + interval '30 days'
);
alter table public.account_deletions enable row level security;
-- no policy: written by delete_account, read by account_gone, swept by the job below
revoke all on public.account_deletions from public, anon, authenticated;

create or replace function public.account_mark(p_user uuid)
returns text
language sql
stable
set search_path = public
as $$
  select encode(sha256(convert_to('afterhours.account.gone:' || p_user::text, 'UTF8')), 'hex');
$$;
revoke execute on function public.account_mark(uuid) from public, anon, authenticated;

create or replace function public.account_gone(p_user uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user is not null and exists (
    select 1 from public.account_deletions d
     where d.mark = public.account_mark(p_user) and d.purge_after > now());
$$;
revoke execute on function public.account_gone(uuid) from public, anon, authenticated;

create or replace function public.account_deletions_prune()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  delete from public.account_deletions where purge_after <= now();
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.account_deletions_prune() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'afterhours-deletions-prune';
    perform cron.schedule('afterhours-deletions-prune', '55 4 * * *', $q$select public.account_deletions_prune()$q$);
  end if;
end $$;

-- ------------------------------------------------------------ the birth

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  wanted text := lower(btrim(coalesce(new.raw_user_meta_data ->> 'handle', '')));
  city_slug_in   text := lower(btrim(coalesce(new.raw_user_meta_data ->> 'city', '')));
  -- the name the sign-in gave (Google, Apple), never the front of the email (K8)
  given     text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'name', '')), '');
  city_uuid uuid;
begin
  if wanted !~ '^[a-z0-9_]{3,20}$'
     or public.handle_reserved(wanted)
     or exists (select 1 from public.profiles where handle = wanted)
     or exists (select 1 from public.banned_marks where handle = wanted) then
    wanted := null;
  end if;

  if city_slug_in <> '' then
    select id into city_uuid from public.cities where slug = city_slug_in;
  end if;

  begin
    insert into public.profiles (id, display_name, handle, city_id, onboarded_at)
    values (new.id, given, wanted, city_uuid, case when wanted is null then null else now() end)
    on conflict (id) do nothing;
  exception when check_violation or invalid_parameter_value or string_data_right_truncation or raise_exception then
    -- the name broke a profile rule (length, characters, a reserved first word): the
    -- account is born without it. A second failure is a real one and stops the sign-up.
    if given is null then raise; end if;
    insert into public.profiles (id, display_name, handle, city_id, onboarded_at)
    values (new.id, null, wanted, city_uuid, case when wanted is null then null else now() end)
    on conflict (id) do nothing;
  end;

  insert into public.profile_settings (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

-- ------------------------------------------------------------ the deletion

create or replace function public.delete_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  g  uuid;
begin
  if me is null or public.account_gone(me) or not exists (select 1 from auth.users where id = me) then
    raise exception 'sign in first';
  end if;

  if not public.signed_in_recently() then
    raise exception 'sign in again first';
  end if;

  if exists (select 1 from public.profiles where id = me and is_admin)
     and not exists (select 1 from public.profiles where is_admin and id <> me) then
    raise exception 'the last admin stays an admin';
  end if;

  -- from here on the person is leaving: every trigger that fires below can see it
  perform set_config('afterhours.leaving', me::text, true);
  update public.profiles set status = 'DELETED' where id = me;

  for g in select group_id from public.group_members where user_id = me loop
    delete from public.group_members where group_id = g and user_id = me;
    if not exists (select 1 from public.group_members where group_id = g) then
      delete from public.groups where id = g;
    elsif not exists (select 1 from public.group_members where group_id = g and role = 'owner') then
      update public.group_members set role = 'owner'
       where group_id = g and user_id = (select user_id from public.group_members
                                          where group_id = g order by joined_at, user_id limit 1);
    end if;
  end loop;

  -- what the person said in rooms and groups leaves with them
  delete from public.room_posts where user_id = me;
  delete from public.group_messages where user_id = me;

  update public.comments
     set author_id = null, author_name = 'someone'
   where author_id = me;

  -- a banned person who deletes their account is remembered by a hash of the email
  -- and keeps their handle: the same address comes back banned, the name stays taken
  if exists (select 1 from public.profiles where id = me and banned_at is not null) then
    insert into public.banned_marks (mark, handle)
    select md5(lower(u.email)), p.handle from auth.users u join public.profiles p on p.id = u.id
    where u.id = me and u.email is not null
    on conflict (mark) do nothing;
  end if;

  -- the tombstone: a hash and a day, nothing that names the person
  delete from public.account_deletions where purge_after <= now();
  insert into public.account_deletions (mark) values (public.account_mark(me))
  on conflict (mark) do update set deleted_at = now(), purge_after = now() + interval '30 days';

  delete from auth.users where id = me;
  perform set_config('afterhours.leaving', '', true);
end;
$$;

revoke execute on function public.delete_account() from public, anon;
grant execute on function public.delete_account()  to authenticated;

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('120_person_status.sql', '6d74ac7f194235a3ed7ec67a0e5a23cb15aa093ec348a32c3e2c7b8fcd56fd7f');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('120_person_status.sql');
  end if;
end $$;
