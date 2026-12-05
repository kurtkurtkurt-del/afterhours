-- afterhours — a comment, the KULA way (128, after 01, 02, 06, 12, 26, 37, 52, 54, 65, 70, 109, 111)
--
-- Beforehours comments get the rules KULA has for the words of a person (owner 05.12.2026,
-- design K5, K7, K9; research note F, D-028):
--
--   reply to a blocked person   a reply under a topic whose author blocked you, or whom
--                               you blocked, is refused. The refusal says the same as a
--                               reply to a removed or hidden topic: this comment takes no
--                               replies. It never says block.
--   a guest writes nothing      a guest session reads, it does not write (insert or edit):
--                               make an account first.
--   15 minutes to change it     only the author changes the words, and only in the first
--                               15 minutes, by the clock of the server. The staff hide,
--                               they do not rewrite.
--   edited                      a new column; true once the words changed. No time is
--                               kept and the old words are not kept either.
--   a topic goes, replies stay  the author (or an admin) deletes a topic that has replies:
--                               the row stays as a placeholder (no words: the body is the
--                               word removed and reads empty; no author; removed_at set) so the replies of other people stay where
--                               they were. Without replies it is deleted as before. The
--                               delete of the app and the site still works: a trigger turns
--                               it into the placeholder. When the last reply under a
--                               placeholder goes, the placeholder goes too.
--   hidden topic, kept replies  a topic hidden by the staff comes to the reader as the same
--                               placeholder (no words, no name) when a reply under it is
--                               still there for that reader; the replies stay readable.
--   a deleted account           its words go: a comment with replies becomes the
--                               placeholder, every other comment is deleted. Until now the
--                               words stayed, signed someone. Every path that empties the
--                               author (delete_account, guests_prune, guest_merge, the
--                               foreign key itself) ends the same way, by the trigger.
--                               Rows an earlier deletion left as someone stay as they are
--                               (see the end of the file).
--   the count                   my_comment_count() counts your comments the way you see
--                               them in comments_public (profile_me may use it).
--
-- Kept as it was (K5): two people with a block between them do not read each other. Two
-- levels deep. No heart, no mention, no thread mute, no push to the others in a thread.
--
-- comments_public keeps its eight columns in their order (it cannot grow: see below) and
-- shows the new rows. comments_read is the same view with two more columns at the end:
--   edited       boolean   the words were changed by the author
--   is_removed   boolean   a placeholder: body reads empty, author is null
-- An old reader (the site, an old app) sees a placeholder as an empty comment of someone,
-- with the replies under it. In both views only a placeholder has an empty body.

-- ------------------------------------------------------------ the columns

alter table public.comments add column if not exists edited     boolean not null default false;
alter table public.comments add column if not exists removed_at timestamptz;

-- A placeholder keeps none of the words: its body is the one word removed (the length
-- checks of 01 stay as they are, so a second paste of 01 still finds every row valid), and
-- comments_public and comments_read hand it out as an empty body. It has no author.
alter table public.comments drop constraint if exists comments_removed_word;
alter table public.comments add constraint comments_removed_word
  check (removed_at is null or body = 'removed');

alter table public.comments drop constraint if exists comments_author_var;
alter table public.comments add constraint comments_author_var
  check (author_id is not null or author_name is not null or removed_at is not null);

create index if not exists comments_removed_idx on public.comments (parent_id) where removed_at is not null;
create index if not exists comments_hidden_topics_idx on public.comments (event_id) where is_hidden and parent_id is null;

-- ------------------------------------------------------------ writing (insert)

-- Runs after comments_depth (triggers fire by name): a third level is refused first.
-- The service role and the seed tools (no auth.uid()) are not asked, as with terms_gate.
create or replace function public.comments_gate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  me     uuid := auth.uid();
  parent record;
begin
  if me is null then
    return new;
  end if;
  if public.is_guest() then
    raise exception 'make an account first' using errcode = '42501';
  end if;
  if new.parent_id is not null then
    select c.author_id, c.is_hidden, c.removed_at into parent
      from public.comments c where c.id = new.parent_id;
    -- one sentence for every reason: gone, removed, hidden, or a block either way
    if not found
       or parent.is_hidden
       or parent.removed_at is not null
       or (parent.author_id is not null and parent.author_id <> me
           and not public.reachable(me, parent.author_id)) then
      raise exception 'this comment takes no replies' using errcode = '42501';
    end if;
  end if;
  new.edited := false;
  new.removed_at := null;
  return new;
end;
$$;
revoke execute on function public.comments_gate() from public, anon, authenticated;

drop trigger if exists comments_gate on public.comments;
create trigger comments_gate
  before insert on public.comments
  for each row execute function public.comments_gate();

-- ------------------------------------------------------------ changing (update)

-- Two kinds of update reach a comment:
--   the words change          only the author, only in the first 15 minutes, never a guest;
--                             edited turns true. The service role is not asked.
--   it becomes a placeholder  removed_at is set (comments_keep_replies, below) or the
--                             author is emptied (an account going away). The words, the
--                             name and the author go; the row stays for its replies, and
--                             comments_tidy deletes it at the end of the statement when
--                             nothing hangs under it.
-- A placeholder never comes back: its words and author stay empty.
-- Fires before guard_banned and terms_gate_edit (by name), so by the time terms_gate looks
-- at a placeholder, nobody is its author any more.
create or replace function public.comments_edit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if old.removed_at is null
     and (new.removed_at is not null or (old.author_id is not null and new.author_id is null)) then
    new.body        := 'removed';
    new.author_id   := null;
    new.author_name := null;
    new.edited      := false;
    new.removed_at  := coalesce(new.removed_at, now());
    return new;
  end if;

  if old.removed_at is not null then
    if new.body is distinct from old.body or new.author_id is distinct from old.author_id
       or new.author_name is distinct from old.author_name or new.removed_at is null then
      raise exception 'this comment was removed' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.body is distinct from old.body then
    if me is not null then
      if public.is_guest() then
        raise exception 'make an account first' using errcode = '42501';
      end if;
      if old.author_id is distinct from me then
        raise exception 'only the author changes a comment' using errcode = '42501';
      end if;
      if now() > old.created_at + interval '15 minutes' then
        raise exception 'a comment can be changed for 15 minutes' using errcode = '42501';
      end if;
    end if;
    new.edited := true;
  else
    new.edited := old.edited;
  end if;
  return new;
end;
$$;
revoke execute on function public.comments_edit() from public, anon, authenticated;

drop trigger if exists comments_edit on public.comments;
create trigger comments_edit
  before update on public.comments
  for each row execute function public.comments_edit();

-- ------------------------------------------------------------ deleting

-- A topic with replies under it is not deleted: it becomes the placeholder and the delete
-- of that row is skipped. Everything else is deleted as before. The one exception is the
-- night itself going away (events cascade): then the row goes, and the replies with it.
create or replace function public.comments_keep_replies()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.parent_id is not null
     or not exists (select 1 from public.comments r where r.parent_id = old.id)
     or not exists (select 1 from public.events e where e.id = old.event_id) then
    return old;
  end if;
  if old.removed_at is null then
    update public.comments set removed_at = now() where id = old.id;
  end if;
  return null;
end;
$$;
revoke execute on function public.comments_keep_replies() from public, anon, authenticated;

drop trigger if exists comments_keep_replies on public.comments;
create trigger comments_keep_replies
  before delete on public.comments
  for each row execute function public.comments_keep_replies();

-- At the end of a statement: a reply that became a placeholder has nothing under it and
-- goes; a topic placeholder with no reply left goes. The deletes here fire the delete
-- tidy again, which looks only at the parents of what it just deleted.
create or replace function public.comments_tidy_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from changed c where c.removed_at is not null) then
    delete from public.comments c
     using changed x
     where c.id = x.id and c.removed_at is not null and c.parent_id is not null;
    delete from public.comments c
     using changed x
     where c.id = x.id and c.removed_at is not null and c.parent_id is null
       and not exists (select 1 from public.comments r where r.parent_id = c.id);
  end if;
  return null;
end;
$$;
revoke execute on function public.comments_tidy_update() from public, anon, authenticated;

create or replace function public.comments_tidy_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from gone g where g.parent_id is not null) then
    delete from public.comments c
     where c.id in (select g.parent_id from gone g where g.parent_id is not null)
       and c.removed_at is not null
       and not exists (select 1 from public.comments r where r.parent_id = c.id);
  end if;
  return null;
end;
$$;
revoke execute on function public.comments_tidy_delete() from public, anon, authenticated;

drop trigger if exists comments_tidy_update on public.comments;
create trigger comments_tidy_update
  after update on public.comments
  referencing new table as changed
  for each statement execute function public.comments_tidy_update();

drop trigger if exists comments_tidy_delete on public.comments;
create trigger comments_tidy_delete
  after delete on public.comments
  referencing old table as gone
  for each statement execute function public.comments_tidy_delete();

-- ------------------------------------------------------------ what the reader gets

-- The hidden topics that still carry a reply this reader can read: id, night and time,
-- nothing else. Definer, because the read rule of the table keeps hidden rows from
-- everyone but the admin; it hands out no word and no name.
create or replace function public.comment_holders()
returns table (id uuid, event_id uuid, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, t.event_id, t.created_at
  from public.comments t
  where t.is_hidden and t.parent_id is null
    and not public.hidden_by_block(t.author_id)
    and exists (select 1 from public.comments r
                where r.parent_id = t.id and not r.is_hidden and r.removed_at is null
                  and not public.hidden_by_block(r.author_id));
$$;
revoke execute on function public.comment_holders() from public;
grant execute on function public.comment_holders() to anon, authenticated;

-- comments_read: the eight columns of comments_public in the same order (06, 12, 70), two
-- more at the end. A topic placeholder shows only while a reply under it is there for the
-- reader (the table rule answers that inside the invoker view).
--
-- Why a second view and not two more columns on comments_public: the setup is pasted
-- twice on purpose (setup.test, upgrade.test), and on the second paste 06, 12 and 70 run
-- create or replace view comments_public with eight columns again; a view that had grown
-- to ten cannot be narrowed back (cannot drop columns from view), and those files are
-- applied and may not change. So comments_public keeps its eight columns and gets the new
-- rows (placeholders, kept replies) through comments_read; a new reader that wants the two
-- marks reads comments_read with the same filters.
create or replace view public.comments_read
with (security_invoker = true) as
select
  c.id,
  c.event_id,
  c.parent_id,
  case when c.removed_at is null then c.body else '' end as body,
  c.time_text,
  c.created_at,
  case when c.removed_at is null then public.author_name(c.author_id, c.author_name) end as author,
  c.author_id is not null as is_real,
  c.edited and c.removed_at is null as edited,
  c.removed_at is not null as is_removed
from public.comments c
where not c.is_hidden
  and not public.hidden_by_block(c.author_id)
  and (c.removed_at is null
       or exists (select 1 from public.comments r where r.parent_id = c.id))
union all
select h.id, h.event_id, null::uuid, ''::text, null::text, h.created_at, null::text, false, false, true
from public.comment_holders() h;

create or replace view public.comments_public
with (security_invoker = true) as
select r.id, r.event_id, r.parent_id, r.body, r.time_text, r.created_at, r.author, r.is_real
from public.comments_read r;

grant select on public.comments_read, public.comments_public to anon, authenticated;

-- ------------------------------------------------------------ the count

-- Your comments as you see them in comments_read: not hidden, not removed (a placeholder
-- has no author), and not a reply under a topic that a block keeps from you.
create or replace function public.my_comment_count()
returns int
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::int
  from public.comments m
  where m.author_id = auth.uid() and not m.is_hidden
    and (m.parent_id is null
         or not exists (select 1 from public.comments t
                        where t.id = m.parent_id and public.hidden_by_block(t.author_id)));
$$;
revoke execute on function public.my_comment_count() from public, anon;
grant execute on function public.my_comment_count() to authenticated;

-- ------------------------------------------------------------ the rows left as someone

-- Rows an earlier deletion left signed someone (author empty, author_name someone, no
-- time_text) are NOT changed here: nothing in the table tells them apart from a row a tool
-- wrote with that name (upgrade.test keeps one and expects it to survive a paste), and a
-- delete on the live table cannot be taken back. Whether they follow the new rule is the
-- owner to say; the one statement for it is in the report of this package (P6).

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('128_comments.sql', '053dae367982968d92e042c31ddc439888866ac810b502a4aae7339c7cee168f');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('128_comments.sql');
  end if;
end $$;
