-- afterhours — two calls of the owner after the release (135, after 120 to 134)
--
-- The owner, 05.12.2026, evening: "the same as KULA" for the two questions the reviewers
-- left open (design notes K5′ and K16). Every object below is redefined from its LAST
-- definition (named in the line above it); nothing else of 120 to 134 changes.
--
-- 1. K5′ — the comments of two people with a block between them, as on KULA.
--    KULA hides nobody’s words in a thread, a blocked member’s included: whoever may read
--    the thread reads every comment and every reply in it, and the count on the card is the
--    count of that same thread. The block cuts contact, not reading:
--      read          the blocked pair read each other’s comments and replies, with the name,
--                    like anybody else reading the night (until 134 neither saw the other)
--      count         the same rows, so your own count holds every comment of yours the
--                    staff did not hide
--      reply         still refused across a block, both ways, in the words of every other
--                    refusal: this comment takes no replies (128, unchanged; KULA refuses it)
--      bell, push    unchanged: a reply run counts and names nobody across a block, a reply
--                    across a block is never written so it pushes nothing (129, 130, 133)
--      report        a comment you can read you can report, across a block too (KULA asks
--                    only that the reporter can read it and that it is not their own)
--      the card      the name under a comment still opens the card through the card’s own
--                    door: across a block that door answers as for nobody (122, unchanged)
--    Not this call: the comments of a closed account. A ban hides them (is_hidden, 52, 133’s
--    ban_effects) and the hide still holds for everybody; lifting the ban brings them back
--    (K12). The blocked pair now reads like any stranger. That is KULA’s way and the
--    owner’s call (K5′), and it has a price: signed in, the comments tell a block from a
--    closed account (the blocker’s comments are there, a closed account’s are not), and a
--    refused reply to a topic in sight tells a block from a stranger nobody can find; so a
--    member can work out that they were blocked (R6-01). Before 135 the same took a
--    comparison with a signed-out reader (R2-07).
--    The comment rule and comments_read stay invokers: they no longer ask about a block at
--    all, so nothing new reaches the browser. Post comments (posts are off since 81) keep
--    their filter; they hand out author ids and are to be looked at when posts come back.
--      comments_read (rule)  that of 133: hidden by the staff or by your own report
--      comments_read (view)  that of 132: the same, no block
--      comment_holders()     that of 133: the placeholder of a hidden or reported topic
--                            shows wherever a reply under it can be read
--      my_comment_count()    that of 128: every comment of yours not hidden by the staff
--      report_author(k, t)   that of 133: a comment, across a block too
--    And private.hidden_by_block (132), the full two-way answer, is no longer granted to the
--    browser roles: 132 gave it to them for the comment rule and comments_read, and neither
--    asks it now. public.hidden_by_block, the one reader that runs as the caller, asks
--    private.my_block for them and the full answer only for a definer, a trigger or the
--    service (R6-02). private.author_name keeps its grant: comments_read still asks it.
--
-- 2. K16 — your own line in a closed conversation, as on KULA.
--    KULA has no way for a member to take a line back at all: a line is changed only in
--    its claim and its reply count, and only a guardian deletes it (whether the other side
--    is suspended, deleted, blocked or blocking). So in a closed conversation, for every
--    one of the four reasons, a line stays as it was, and the answer is one sentence for
--    all four. That is what dm_unsay of 125 already does: in an open conversation your own
--    line may be taken back (afterhours’ own, K13), in a closed one it is refused with the
--    same words whatever closed it. Nothing is redefined for it here; the alignment test
--    holds it (alignment-owner-calls.test.mjs).

-- ------------------------------------------------------------ 1. the comments (K5′)

-- 133: hidden by the staff, or reported by you; the admin reads everything.
alter policy comments_read on public.comments
  using ((not is_hidden and not public.hidden_by_report('comment', id::text)) or public.is_admin());

-- 132: the same view without the block question.
create or replace view public.comments_read
with (security_invoker = true) as
select
  c.id,
  c.event_id,
  c.parent_id,
  case when c.removed_at is null and not x.hid then c.body else '' end as body,
  c.time_text,
  c.created_at,
  case when c.removed_at is null and not x.hid then private.author_name(c.author_id, c.author_name) end as author,
  c.author_id is not null and not x.hid as is_real,
  c.edited and c.removed_at is null and not x.hid as edited,
  c.removed_at is not null or x.hid as is_removed
from public.comments c
cross join lateral (select public.hidden_by_report('comment', c.id::text) as hid) x
where not c.is_hidden
  and ((c.removed_at is null and not x.hid)
       or (c.parent_id is null and exists (select 1 from public.comments r where r.parent_id = c.id)))
union all
select h.id, h.event_id, null::uuid, ''::text, null::text, h.created_at, null::text, false, false, true
from public.comment_holders() h;

grant select on public.comments_read to anon, authenticated;

-- 133: a topic hidden by the staff, or one you reported, still holds its place while a reply
-- under it is there for you; no word and no name of it, the same for everybody.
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
    and (t.is_hidden
         or (not public.is_admin() and public.hidden_by_report('comment', t.id::text)))
    and exists (select 1 from public.comments r
                where r.parent_id = t.id and not r.is_hidden and r.removed_at is null
                  and not public.hidden_by_report('comment', r.id::text));
$$;
revoke execute on function public.comment_holders() from public;
grant execute on function public.comment_holders() to anon, authenticated;

-- 128: your comments as comments_read shows them to you: all that the staff did not hide
-- (a placeholder has no author; a hidden or reported topic leaves your reply in sight).
create or replace function public.my_comment_count()
returns int
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::int
  from public.comments m
  where m.author_id = auth.uid() and not m.is_hidden;
$$;
revoke execute on function public.my_comment_count() from public, anon;
grant execute on function public.my_comment_count() to authenticated;

-- 133: the author of what is reported. A comment you can read is reportable across a block
-- (K5′); every other kind as 133 left it.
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
       and to_jsonb(c) ->> 'removed_at' is null;           -- a placeholder (128) is not a comment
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

-- 132 granted it to the browser roles for the two readers above; they no longer ask it.
revoke execute on function private.hidden_by_block(uuid) from public, anon, authenticated;

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('135_alignment_owner_calls.sql', '50c1bc078de503a44c9f71d22e091ab9ac1f1e59b46ab19c315967a1b04734e9');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('135_alignment_owner_calls.sql');
  end if;
end $$;
