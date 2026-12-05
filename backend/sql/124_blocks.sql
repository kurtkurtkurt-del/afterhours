-- afterhours — a block cuts contact, it does not end the bond (124, after 50, 70, 109, 123)
--
-- As KULA does it: a block keeps both people apart, both ways, for as long as it stands, and
-- destroys nothing. Since 123 every reader of a friendship asks reachable() first, so the
-- block no longer has to delete anything to close the friend-only doors:
--
--   block_user(other)     writes the block, nothing else. The friendship, a pending request
--                         and the spark invites between the two stay where they are (D-009,
--                         D-010, D-060); while the block stands no reader counts them, a
--                         pending request cannot be accepted but can still be declined or
--                         taken back (friend_remove). Lifting the block gives everything back
--                         as it was, unless the other side has a block of their own (D-012).
--                         The same answer, true, for an id that is nobody (D-005), and at
--                         most 500 blocks a person (D-004).
--   blocks.kept_name      the name the blocker saw at that moment, kept and never refreshed;
--                         only when the card was visible to them then, else none (D-006,
--                         D-007, D-008)
--   my_blocks()           the same four columns as in 50: id, handle (always empty now),
--                         display_name (the kept name, or empty), created_at
--   block_from(kind, target)   block the writer of something you can see without holding
--                         their card or id: a comment, a line in a night's room, a direct
--                         message. Found the way report_author finds them; the answer is
--                         true whatever was found, and no id comes back (D-047)
--
-- Nothing here tells the blocked person: their list is empty, their requests answer
-- 'notfound' as for a handle that does not exist, an accept across the block answers as for
-- a request that is not there.

-- ------------------------------------------------------------ the record

alter table public.blocks add column if not exists kept_name text;
alter table public.blocks drop constraint if exists blocks_kept_name_length;
alter table public.blocks add constraint blocks_kept_name_length
  check (kept_name is null or char_length(kept_name) <= 120);

-- ------------------------------------------------------------ writing a block

-- The one writer. The caller has passed the door; p_other is a person or nobody.
create or replace function public.block_put(p_me uuid, p_other uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  shown text;
begin
  if p_other is null or p_other = p_me then
    return;
  end if;
  if exists (select 1 from public.blocks where blocker_id = p_me and blocked_id = p_other) then
    return;
  end if;
  if (select count(*) from public.blocks where blocker_id = p_me) >= 500 then
    raise exception 'five hundred blocks is the most' using errcode = '54000';
  end if;
  if not exists (select 1 from public.profiles where id = p_other) then
    return;
  end if;
  -- the name as the blocker could see it now, before the block itself hides it
  if public.visible_to(p_me, p_other) then
    select left(coalesce(nullif(btrim(p.display_name), ''), p.handle), 120) into shown
    from public.profiles p where p.id = p_other;
  end if;
  insert into public.blocks (blocker_id, blocked_id, kept_name)
  values (p_me, p_other, shown)
  on conflict do nothing;
end;
$$;
revoke execute on function public.block_put(uuid, uuid) from public, anon, authenticated;

create or replace function public.block_user(p_other uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.assert_member();
begin
  if p_other is null or p_other = me then raise exception 'not yourself'; end if;
  perform public.block_put(me, p_other);
  return true;
end;
$$;
revoke execute on function public.block_user(uuid) from public, anon;
grant execute on function public.block_user(uuid) to authenticated;

create or replace function public.block_from(p_kind text, p_target text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.assert_member();
  a  uuid;
begin
  if p_kind is null or p_kind not in ('comment', 'room_post', 'dm_message') then
    raise exception 'unknown kind' using errcode = '22023';
  end if;
  -- the ceiling first, so the answer never depends on whether the target exists
  if (select count(*) from public.blocks where blocker_id = me) >= 500 then
    raise exception 'five hundred blocks is the most' using errcode = '54000';
  end if;
  a := public.report_author(p_kind, btrim(coalesce(p_target, '')));
  if a is not null and a <> me then
    perform public.block_put(me, a);
  end if;
  return true;
end;
$$;
revoke execute on function public.block_from(text, text) from public, anon;
grant execute on function public.block_from(text, text) to authenticated;

-- ------------------------------------------------------------ the list

-- Same shape as 50, so the app and the site read it unchanged: handle is always empty, the
-- name is the one kept at the moment of the block.
create or replace function public.my_blocks()
returns table (id uuid, handle text, display_name text, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select b.blocked_id, null::text, b.kept_name, b.created_at
  from public.blocks b
  where b.blocker_id = auth.uid()
  order by b.created_at desc;
$$;
revoke execute on function public.my_blocks() from public, anon;
grant execute on function public.my_blocks() to authenticated;

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('124_blocks.sql', '0c98e558680ffc8d9308a41558f4dbb8588a7b0082f740accf29d6d03afa480b');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('124_blocks.sql');
  end if;
end $$;
