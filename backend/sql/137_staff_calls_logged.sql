-- afterhours — the staff calls that left no line now leave one (137, on 51, 55, 78, 79, 126)
--
-- staff_log (42) holds the decisions of the staff, each written in the same transaction as
-- what it records (staff_note; the decision gate of 127/133 for reports). Five calls of
-- the staff wrote nothing (G6-11): the oldest app that still works, which can send every
-- phone to the update door with one call; the watched words, added and dropped; the crash
-- lines, cleared; a feedback note, marked; a comment under a post, deleted by the staff.
-- Each is redefined from its last definition (named above it) with one staff_note after
-- the act, inside the same function, so the act and its line stand or fall together.
-- Names, parameters, answers and refusals are those of before; who may call stays the
-- same. The grants are given again, and the browser's "public" and anon lose the ones a
-- function never needed (78 and 79 had no revoke).
--
--   set_min_app_version   'set'    'min version'   the new floor   "old → new · note"
--   watch_add             'add'    'watch word'    the word        "already on the list" or none
--   watch_drop            'drop'   'watch word'    the word        "not on the list" or none
--   admin_errors_clear    'clear'  'errors'        —               "N lines"
--   feedback_mark         'mark'   'feedback'      the note id     "OLD → NEW"
--   post_comment_delete   'delete' 'post comment'  the comment id  its first 80 characters,
--                         only when the staff take away a comment that is neither theirs nor
--                         under their own post (as post_delete of 45 does for a post); the
--                         author and the owner of the post delete without a line, as before.
--
-- Not here: a refused call still writes nothing (R3-05, a known gap, as on KULA).

-- ------------------------------------------------------------ the oldest app (78)

-- That of 78, with its line.
create or replace function public.set_min_app_version(p_version text, p_note text default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  was text;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'admin only' using errcode = '42501';
  end if;
  if p_version !~ '^[0-9]+\.[0-9]+\.[0-9]+$' then
    raise exception 'a version looks like 1.2.3' using errcode = '22023';
  end if;
  select f.min_version into was from public.app_floor f where f.one;
  update public.app_floor set min_version = p_version, note = p_note, set_at = now() where one;
  perform public.staff_note('set', 'min version', p_version,
                            coalesce(was, '?') || ' → ' || p_version || coalesce(' · ' || nullif(btrim(p_note), ''), ''));
  return p_version;
end;
$$;
revoke all on function public.set_min_app_version(text, text) from public, anon;
grant execute on function public.set_min_app_version(text, text) to authenticated;

-- ------------------------------------------------------------ the watched words (79)

-- That of 79, with its line.
create or replace function public.watch_add(p_word text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  w text := lower(btrim(p_word));
begin
  if not coalesce(public.is_admin(), false) then raise exception 'admin only' using errcode = '42501'; end if;
  insert into public.watch_words (word) values (w) on conflict do nothing;
  perform public.staff_note('add', 'watch word', w, case when found then null else 'already on the list' end);
end;
$$;

-- That of 79, with its line.
create or replace function public.watch_drop(p_word text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  w text := lower(btrim(p_word));
begin
  if not coalesce(public.is_admin(), false) then raise exception 'admin only' using errcode = '42501'; end if;
  delete from public.watch_words where word = w;
  perform public.staff_note('drop', 'watch word', w, case when found then null else 'not on the list' end);
end;
$$;
revoke all on function public.watch_add(text), public.watch_drop(text) from public, anon;
grant execute on function public.watch_add(text), public.watch_drop(text) to authenticated;

-- ------------------------------------------------------------ the crash lines (51)

-- That of 51, with its line.
create or replace function public.admin_errors_clear()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer := 0;
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = '42501'; end if;
  delete from public.client_errors;
  get diagnostics n = row_count;
  perform public.staff_note('clear', 'errors', null, n || ' lines');
end;
$$;
revoke all on function public.admin_errors_clear() from public, anon;
grant execute on function public.admin_errors_clear() to authenticated;

-- ------------------------------------------------------------ a feedback note (126)

-- That of 126, with its line.
create or replace function public.feedback_mark(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  was text;
begin
  perform public.need_admin();
  if p_status is null or p_status not in ('NEW', 'SEEN', 'DONE') then
    raise exception 'which state?' using errcode = '22023';
  end if;
  select f.status into was from public.feedback f where f.id = p_id for update;
  if not found then raise exception 'no such note'; end if;
  update public.feedback set status = p_status where id = p_id;
  perform public.staff_note('mark', 'feedback', p_id::text, coalesce(was, '?') || ' → ' || p_status);
end;
$$;
revoke all on function public.feedback_mark(uuid, text) from public, anon;
grant execute on function public.feedback_mark(uuid, text) to authenticated;

-- ------------------------------------------------------------ a comment under a post (55)

-- That of 55: your own comment, or any comment under your post; the staff any comment,
-- and that one with its line.
create or replace function public.post_comment_delete(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
begin
  select pc.author_id, p.author_id as owner, pc.body into c
  from public.post_comments pc join public.posts p on p.id = pc.post_id where pc.id = p_id;
  if not found then return; end if;
  if auth.uid() is distinct from c.author_id and auth.uid() is distinct from c.owner and not public.is_staff() then
    raise exception 'not yours' using errcode = '42501';
  end if;
  delete from public.post_comments where id = p_id;
  if auth.uid() is distinct from c.author_id and auth.uid() is distinct from c.owner then
    perform public.staff_note('delete', 'post comment', p_id::text, left(c.body, 80));
  end if;
end;
$$;
revoke all on function public.post_comment_delete(uuid) from public, anon;
grant execute on function public.post_comment_delete(uuid) to authenticated;

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('137_staff_calls_logged.sql', '2d91617f10c6fdabe2a4fa35f5894dff0d3d4605abb5754b5715e8d765ba4273');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('137_staff_calls_logged.sql');
  end if;
end $$;
