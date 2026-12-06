-- afterhours — sign out everywhere takes every phone off the push list (136, on 26 and 130)
--
-- "Sign out everywhere" (settings, F19) ended the session of every phone and browser, but
-- only the phone that pressed it left the push list (push_unregister of 26 takes one token,
-- the caller's own). A lost phone, signed out from another one, kept its row in
-- push_tokens and went on showing the names of the account on its lock screen (G7-04).
--
--   push_unregister_all()   every phone of the caller leaves the push list; returns how
--                           many. Called by the app just before it ends the sessions,
--                           while the session still works. Only the caller's own rows:
--                           there is no parameter to name someone else. A closed account
--                           may call it too (signing out stays open, as push_unregister;
--                           guard_banned on push_tokens watches inserts and updates only).
--                           A guest holds no phone (130), so for a guest it removes nothing.
--
-- The app calls it before signOut({ scope: 'global' }); an older server without it answers
-- with an error the app swallows, and the phone falls back to taking only itself off
-- (push_unregister, unchanged). The outbox is left alone: push_send reads the phones when
-- a row goes out, and with none left nothing goes. The records of 129 stay in the bell.
--
--   push_register(...)      that of 130, with one more question: a phone whose session was
--                           ended (signed out everywhere, or signed out on it) still holds an
--                           access token for up to an hour, and the app registers at every
--                           start. The session id in the token (session_id) must still be a
--                           row of auth.sessions; when it is not, nothing is written and the
--                           answer is false, no error, so an app of any age goes on as before
--                           (it reads only the error). A token without a session id, and a
--                           database without auth.sessions (the test copy), are asked nothing
--                           new. Signature, grants, the guest refusal and the ten phones: as 130.

create or replace function public.push_unregister_all()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  n  integer := 0;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from public.push_tokens where user_id = me;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.push_unregister_all() from public, anon;
grant execute on function public.push_unregister_all() to authenticated;

-- That of 130, with the question about the session.
create or replace function public.push_register(p_token text, p_platform text, p_lang text default 'en', p_tz text default null)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  zone text := 'Europe/Berlin';
  me   uuid := auth.uid();
  sid  text := auth.jwt() ->> 'session_id';
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  if public.is_guest() then
    raise exception 'sign up first' using errcode = '42501';
  end if;
  -- a session that was ended registers no phone (its token may live on for an hour)
  if sid ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
     and to_regclass('auth.sessions') is not null then
    if not exists (select 1 from auth.sessions s where s.id = sid::uuid and s.user_id = me) then
      return false;
    end if;
  end if;
  if p_tz is not null and exists (select 1 from pg_timezone_names where name = p_tz) then
    zone := p_tz;
  end if;
  insert into public.push_tokens (token, user_id, platform, lang, tz)
  values (p_token, me, p_platform, coalesce(p_lang, 'en'), zone)
  on conflict (token) do update
    set user_id = excluded.user_id, platform = excluded.platform,
        lang = excluded.lang, tz = excluded.tz, updated_at = now();
  delete from public.push_tokens k
   where k.user_id = me
     and k.token not in (select t.token from public.push_tokens t where t.user_id = me
                         order by t.updated_at desc, t.token limit 10);
  return true;
end;
$$;
revoke execute on function public.push_register(text, text, text, text) from public, anon;
grant execute on function public.push_register(text, text, text, text)  to authenticated;

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('136_push_sign_out_everywhere.sql', 'b808b0ac1455f8b4f4699f56047278dafcb0106f1294c7a9ba09192dad9f9b8d');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('136_push_sign_out_everywhere.sql');
  end if;
end $$;
