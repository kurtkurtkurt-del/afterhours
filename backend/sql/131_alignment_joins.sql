-- afterhours — the seven packages joined (131, after 120 to 130)
--
-- 120 to 130 brought the person side of the sister app (KULA) here, one package at a time,
-- each tested on its own. This file is the join: what one package asked of another, and
-- what only shows when all of them are in. Every object below is redefined from its LAST
-- definition (named in the line above it); nothing else of it changes.
--
-- A block keeps the friendship row now (124, design K4). So every reader that asked the
-- friendships table itself counted a blocked or closed pair as friends. They ask the three
-- doors of 123 instead (are_friends / is_friend, friends_of, bond_edges):
--
--   is_linked            is_friend (no reader left in the profiles rule, see below)
--   past_feed            the circle is friends_of
--   crowd_drawn          the walk is bond_edges: no edge across a block, none to a closed
--   people_map           account, even between two other people
--   people_places
--   push_on_post         the friends of the author are friends_of (posts are off, the
--                        trigger still fires on a row the service writes)
--   push_edges           bond_edges, the same columns
--   friendships_not_blocked   as 123, but the service (no auth.uid()) is refused only
--                        across a block, not for a closed account: a bond the service
--                        writes for a closed person waits, as their own bonds do (K12)
--
-- The profile row (A-040, last step): profiles_read is your own row and the admin, no
-- friend branch. friends_kept, the one reader that joined a friend row as the caller, is
-- definer now and asks the rule of the swipes table itself (12, 106). The is_admin column
-- stays readable on your own row: the menu of the site that is live today reads it there.
--
-- What you reported is gone for you (126, K10): hidden_by_report is asked by
--   comments_read, comment_holders     a reported comment is not there for you; a reported
--                                      topic with replies reads as the placeholder (128)
--   dm_thread, dm_rows                 a line of the other you reported: not in the thread,
--                                      not the preview, not unread, not as a quote
--   room_list, group_thread            the line of someone else you reported
--   post_comments_of, posts_feed       the post comment you reported
--   spark_inbox, sparks_near, spark_get   the spark of someone else you reported
--
-- And the rest:
--   push_enqueue         a conversation on the shelf of the reader pushes nothing (C-016)
--   spark_cancel/edit    the host is the sender of the push (the six argument form)
--   retention_prune      also sweeps the notification records older than 90 days (129)
--   assert_member        the old token of a deleted account is refused (120 tombstone)
--   guard_banned         a closed account may still delete itself (K12): the deletion
--                        goes through every guarded table; and a comment of a closed
--                        account may still become a placeholder
--   profile_me           comment_count is my_comment_count (128)
--   venue_nights, venue_stats, venue_comments   a placeholder is not a comment
--   export_me            the sign-in account, the status, the KULA link and its moves, the
--                        friendships with id and note, the block list with the kept name,
--                        the conversations and the new fields of a line, the reports with
--                        their new fields, what you hid by reporting, the notification
--                        records, the phones (no token). Nothing of anybody else.

-- ------------------------------------------------------------ the doors

-- 57: plus the tombstone of 120. A deleted account’s token lives up to an hour; the
-- profile row is gone, so is_banned said no and the old token passed every door.
create or replace function public.assert_member()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  u uuid := auth.uid();
begin
  if u is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if public.account_gone(u) then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if public.is_banned(u) then
    raise exception 'this account is closed' using errcode = '42501';
  end if;
  return u;
end;
$$;
revoke execute on function public.assert_member() from public, anon;
grant execute on function public.assert_member() to authenticated;

-- 52: two ways through. The deletion of the account itself (delete_account marks the
-- person leaving, 120): the cascades and the comment update reach guarded tables, and a
-- closed person may delete their account (K12). And a comment of a closed person turning
-- into the placeholder of 128 (their own delete of a topic with replies).
create or replace function public.guard_banned()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and public.is_banned(auth.uid()) then
    if coalesce(current_setting('afterhours.leaving', true), '') = auth.uid()::text then
      return coalesce(new, old);
    end if;
    if tg_op = 'UPDATE' and tg_table_name = 'comments'
       and (to_jsonb(new) ->> 'removed_at') is not null and (to_jsonb(old) ->> 'removed_at') is null then
      return new;
    end if;
    raise exception 'this account is closed' using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

-- ------------------------------------------------------------ the bond, read through its doors

-- 104: a confirmed friend who can still be reached both ways.
create or replace function public.is_linked(other uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_friend(other);
$$;

-- 123: as there, except the service. A member still cannot ask a closed account (B-017);
-- the service (a transfer, a fixture) may write a bond with one, which counts only once the
-- account is open again. A block refuses everyone, as since 50.
create or replace function public.friendships_not_blocked()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and (public.is_guest() or public.is_banned(auth.uid())) then
    return new;
  end if;
  if auth.uid() is not null
     and not exists (select 1 from public.profiles p where p.id = new.requester_id and p.handle is not null) then
    raise exception 'choose a handle first' using errcode = '42501';
  end if;
  if auth.uid() is not null then
    if not public.reachable(new.requester_id, new.addressee_id)
       or not public.reachable(new.addressee_id, new.requester_id) then
      raise exception 'not possible';
    end if;
  elsif exists (select 1 from public.blocks b
                 where (b.blocker_id = new.requester_id and b.blocked_id = new.addressee_id)
                    or (b.blocker_id = new.addressee_id and b.blocked_id = new.requester_id)) then
    raise exception 'not possible';
  end if;
  new.note := nullif(btrim(new.note), '');
  return new;
end;
$$;
revoke execute on function public.friendships_not_blocked() from public, anon, authenticated;

-- 107: the circle is the friends that count.
create or replace function public.past_feed(
  p_city   text default null,
  p_before    timestamptz default null,
  p_before_id uuid default null,
  p_limit     int default 12
)
returns table (
  id          uuid,
  slug        text,
  title       text,
  image_url   text,
  venue_name  text,
  city_name   text,
  type_slug   text,
  type_name   text,
  starts_at   timestamptz,
  people      text[],
  mine        boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := public.assert_member();
begin
  return query
  with circle as (
    select x as id from public.friends_of(me) x
  ),
  -- who of yours was there, per night: checked in (shown to friends) or kept it
  went as (
    select c.event_id, c.user_id, c.checked_at as at
    from public.checkins c
    where c.user_id = me
       or (c.show_friends and c.user_id in (select circle.id from circle))
    union
    select s.event_id, s.user_id, s.created_at
    from public.swipes s
    where s.direction = 'right'
      and (s.user_id = me or (s.user_id in (select circle.id from circle) and public.kept_visible(s.user_id)))
  ),
  named as (
    select w.event_id,
           array_agg(distinct lower(coalesce(p.handle, p.display_name, 'someone'))) filter (where w.user_id <> me) as people,
           bool_or(w.user_id = me) as mine
    from went w
    join public.profiles p on p.id = w.user_id
    group by w.event_id
  )
  select e.id, e.slug, e.title, e.image_url, v.name, ci.name, t.slug, t.name, e.starts_at,
         coalesce(n.people, '{}'), coalesce(n.mine, false)
  from public.events e
  join public.event_types t on t.id = e.type_id
  join public.cities ci on ci.id = e.city_id
  left join public.venues v on v.id = e.venue_id
  left join named n on n.event_id = e.id
  where e.starts_at is not null
    and e.starts_at < now()
    and e.starts_at > now() - interval '365 days'
    and (p_before is null or e.starts_at < p_before
         or (e.starts_at = p_before and p_before_id is not null and e.id > p_before_id))
    and e.image_url is not null
    and public.night_shown(e)
    and (ci.slug = p_city or n.event_id is not null)
  order by e.starts_at desc, e.id
  limit least(greatest(coalesce(p_limit, 12), 1), 30);
end;
$$;

-- 116: the walk is bond_edges.
create or replace function public.crowd_drawn(p_me uuid)
returns table (id uuid, w int, code text)
language sql
stable
security definer
set search_path = public
as $$
  with f as (
    select e.a, e.b from public.bond_edges() e
  ),
  open_to as (
    select p.id from public.profiles p
    left join public.profile_settings s on s.user_id = p.id
    where coalesce(s.discoverable, true) and not public.is_banned(p.id)
  ),
  -- blocks are read for the caller, so the crowd is only ever that of the caller
  hop1 as (
    select distinct f.b as id from f
    where f.a = p_me and p_me = auth.uid() and not public.hidden_by_block(f.b)
  ),
  hop2 as (
    select f.b as id
    from f join hop1 on f.a = hop1.id
    where f.b <> p_me
      and f.b not in (select id from hop1)
      and f.b in (select id from open_to)
      and not public.hidden_by_block(f.b)
    group by f.b
    order by count(*) desc, f.b
    limit 80
  ),
  hop3 as (
    select f.b as id
    from f join hop2 on f.a = hop2.id
    where f.b <> p_me
      and f.b not in (select id from hop1)
      and f.b not in (select id from hop2)
      and f.b in (select id from open_to)
      and not public.hidden_by_block(f.b)
    group by f.b
    order by count(*) desc, f.b
    limit 120
  )
  select id, 2, public.crowd_code(p_me, id) from hop2
  union all
  select id, 3, public.crowd_code(p_me, id) from hop3;
$$;
revoke execute on function public.crowd_drawn(uuid) from public, anon, authenticated;

-- 116: the walk and the lines are bond_edges.
create or replace function public.people_map()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with me as (select case when auth.uid() is null then null else public.assert_member() end as id),
  f as (
    select e.a, e.b from public.bond_edges() e
  ),
  hop1 as (
    select distinct f.b as id from f, me
    where f.a = me.id and not public.hidden_by_block(f.b)
  ),
  named as (
    select me.id, 0 as w, 'me' as code from me where me.id is not null
    union all select h.id, 1, h.id::text from hop1 h
    union all select c.id, c.w, c.code from me, public.crowd_drawn(me.id) c where me.id is not null
  ),
  lines as (
    select distinct least(x.code, y.code) as a, greatest(x.code, y.code) as b,
           greatest(x.w, y.w) as deep
    from f
    join named x on x.id = f.a
    join named y on y.id = f.b
    where x.code < y.code
    order by deep, a, b
    limit 2000
  )
  select case when (select id from me) is null then jsonb_build_object('nodes', '[]'::jsonb, 'edges', '[]'::jsonb)
  else jsonb_build_object(
    'nodes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', n.code,
               'w', n.w,
               'h', case when n.w = 1 then p.handle end,
               'n', case when n.w = 1 then p.display_name end,
               'c', c.slug,
               'cn', c.name)
             order by n.w)
      from named n
      left join public.profiles p on p.id = n.id
      left join public.cities c on c.id = p.city_id), '[]'::jsonb),
    'edges', coalesce((select jsonb_agg(jsonb_build_array(l.a, l.b)) from lines l), '[]'::jsonb))
  end;
$$;
revoke execute on function public.people_map() from public, anon;
grant execute on function public.people_map() to authenticated;

-- 110: the walk is bond_edges.
create or replace function public.people_places()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with me as (select case when auth.uid() is null then null else public.assert_member() end as id),
  f as (
    select e.a, e.b from public.bond_edges() e
  ),
  open_to as (
    select p.id from public.profiles p
    left join public.profile_settings s on s.user_id = p.id
    where coalesce(s.discoverable, true)
  ),
  hop1 as (
    select distinct f.b as id from f, me
    where f.a = me.id and not public.hidden_by_block(f.b)
  ),
  hop2 as (
    select f.b as id
    from f join hop1 on f.a = hop1.id, me
    where f.b <> me.id
      and f.b not in (select id from hop1)
      and f.b in (select id from open_to)
      and not public.hidden_by_block(f.b)
    group by f.b
    order by count(*) desc, f.b
    limit 400
  ),
  hop3 as (
    select f.b as id
    from f join hop2 on f.a = hop2.id, me
    where f.b <> me.id
      and f.b not in (select id from hop1)
      and f.b not in (select id from hop2)
      and f.b in (select id from open_to)
      and not public.hidden_by_block(f.b)
    group by f.b
    order by count(*) desc, f.b
    limit 800
  ),
  everyone as (
    select h.id, 1 as w from hop1 h
    union all select id, 2 from hop2
    union all select id, 3 from hop3
  ),
  homes as (
    select e.id, e.w, p.handle, p.display_name, p.city_id
    from everyone e join public.profiles p on p.id = e.id
    where p.city_id is not null
  ),
  centre as (
    select ev.city_id,
           percentile_cont(0.5) within group (order by ev.lat) as lat,
           percentile_cont(0.5) within group (order by ev.lng) as lng
    from public.events ev
    where ev.lat is not null and ev.lng is not null
      and ev.city_id in (select city_id from homes)
    group by ev.city_id
  ),
  placed as (
    select h.*, c.slug, c.name as city_name, ce.lat, ce.lng
    from homes h
    join public.cities c on c.id = h.city_id
    join centre ce on ce.city_id = h.city_id
  )
  select case when (select id from me) is null then jsonb_build_object('friends', '[]'::jsonb, 'crowd', '[]'::jsonb)
  else jsonb_build_object(
    'friends', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'h', p.handle, 'n', p.display_name, 'city', p.slug, 'name', p.city_name, 'lat', p.lat, 'lng', p.lng) order by p.slug, p.handle)
      from placed p where p.w = 1), '[]'::jsonb),
    'crowd', coalesce((
      select jsonb_agg(jsonb_build_object('w', x.w, 'city', x.slug, 'name', x.city_name, 'lat', x.lat, 'lng', x.lng, 'n', x.n) order by x.w, x.n desc)
      from (select w, slug, city_name, lat, lng, count(*) as n from placed where w >= 2 group by w, slug, city_name, lat, lng) x), '[]'::jsonb))
  end;
$$;
revoke execute on function public.people_places() from public, anon;
grant execute on function public.people_places() to authenticated;

-- 130: the same two columns, from bond_edges (one answer for every walk).
create or replace view public.push_edges
with (security_invoker = true) as
  select e.a as who, e.b as friend from public.bond_edges() e;
revoke all on public.push_edges from anon, authenticated;

-- 48: the friends that count, and the author as the sender (the sieve of 130).
create or replace function public.push_on_post()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  f record;
begin
  for f in
    select x as friend from public.friends_of(new.author_id) x
  loop
    perform public.push_enqueue(f.friend, 'post', format('post:%s:%s', new.id, f.friend),
      jsonb_build_object('name', public.push_name(new.author_id),
                         'text', coalesce(nullif(left(new.body, 120), ''), '📷'),
                         'url', '/yours'),
      new.author_id, null::bigint);
  end loop;
  return new;
exception when others then
  raise warning 'post push skipped: %', sqlerrm;
  return new;
end;
$$;

-- ------------------------------------------------------------ the profile row (A-040)

-- 15: definer, so it no longer needs a friend’s profile row; the rule of the swipes table
-- (12, 106) is asked here instead.
create or replace function public.friends_kept(p_limit int default 60)
returns table (
  friend      text,
  kept_at     timestamptz,
  id          uuid,
  slug        text,
  title       text,
  meta        text,
  body        text,
  poster_no   int,
  type_name   text,
  venue_name  text,
  city_slug   text,
  starts_at   timestamptz,
  image_url   text
)
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(p.handle, p.display_name, 'a friend'), s.created_at,
         e.id, e.slug, e.title, e.meta, e.body, e.poster_no,
         e.type_name, e.venue_name, e.city_slug, e.starts_at, e.image_url
  from public.swipes s
  join public.events_public e on e.id = s.event_id
  join public.profiles p on p.id = s.user_id
  where auth.uid() is not null
    and s.direction = 'right'
    and s.user_id <> auth.uid()
    and not public.is_banned(auth.uid())
    and public.is_friend(s.user_id)
    and public.kept_visible(s.user_id)
  order by s.created_at desc
  limit p_limit;
$$;
revoke execute on function public.friends_kept(int) from public, anon;
grant execute on function public.friends_kept(int) to authenticated;

-- 122: your own row and the admin. Another member, a friend too, reads no profile row; every
-- field of another person comes from a card function (person_view, 122).
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select
  using (id = auth.uid() or public.is_admin());

-- 122: comment_count is my_comment_count (128), the comments you yourself can read.
create or replace function public.profile_me()
returns table (
  id              uuid,
  handle          text,
  display_name    text,
  bio             text,
  city_slug       text,
  city_name       text,
  is_admin        boolean,
  onboarded       boolean,
  created_at      timestamptz,
  last_seen_at    timestamptz,
  kept_count      int,
  friend_count    int,
  comment_count   int,
  kept_visibility text,
  discoverable    boolean,
  notify_email    boolean,
  locale          text
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.handle, p.display_name, p.bio,
         c.slug, c.name,
         p.is_admin, p.onboarded_at is not null,
         p.created_at, p.last_seen_at,
         (select count(*)::int from public.swipes s
           where s.user_id = p.id and s.direction = 'right'),
         (select count(*)::int from public.friendships f
           where f.status = 'accepted'
             and (f.requester_id = p.id or f.addressee_id = p.id)
             and public.reachable(p.id, case when f.requester_id = p.id then f.addressee_id else f.requester_id end)),
         public.my_comment_count(),
         coalesce(s.kept_visibility, 'friends'),
         coalesce(s.discoverable, true),
         coalesce(s.notify_email, true),
         coalesce(s.locale, 'en')
  from public.profiles p
  left join public.cities c on c.id = p.city_id
  left join public.profile_settings s on s.user_id = p.id
  where p.id = auth.uid();
$$;
revoke execute on function public.profile_me() from public, anon;
grant execute on function public.profile_me() to authenticated;

-- ------------------------------------------------------------ what you reported is gone for you

-- 128: a comment you reported is not there for you; a topic you reported that still has a
-- reply reads as the placeholder (no words, no name), so the replies keep their place.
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
                  and not public.hidden_by_block(r.author_id)
                  and not public.hidden_by_report('comment', r.id::text));
$$;
revoke execute on function public.comment_holders() from public;
grant execute on function public.comment_holders() to anon, authenticated;

create or replace view public.comments_read
with (security_invoker = true) as
select
  c.id,
  c.event_id,
  c.parent_id,
  case when c.removed_at is null and not x.hid then c.body else '' end as body,
  c.time_text,
  c.created_at,
  case when c.removed_at is null and not x.hid then public.author_name(c.author_id, c.author_name) end as author,
  c.author_id is not null and not x.hid as is_real,
  c.edited and c.removed_at is null and not x.hid as edited,
  c.removed_at is not null or x.hid as is_removed
from public.comments c
cross join lateral (select public.hidden_by_report('comment', c.id::text) as hid) x
where not c.is_hidden
  and not public.hidden_by_block(c.author_id)
  and ((c.removed_at is null and not x.hid)
       or (c.parent_id is null and exists (select 1 from public.comments r where r.parent_id = c.id)))
union all
select h.id, h.event_id, null::uuid, ''::text, null::text, h.created_at, null::text, false, false, true
from public.comment_holders() h;

grant select on public.comments_read, public.comments_public to anon, authenticated;

-- 74: a line of someone else you reported is not in the room for you.
create or replace function public.room_list(p_slug text)
returns table (
  id          uuid,
  body        text,
  who         text,
  mine        boolean,
  created_at  timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select r.id, r.body, lower(left(coalesce(p.display_name, p.handle, 's'), 1)), r.user_id = auth.uid(), r.created_at
  from public.room_posts r
  join public.events e on e.id = r.event_id
  left join public.profiles p on p.id = r.user_id
  where e.slug = p_slug and public.checked_in(e.id)
    and not public.hidden_by_block(r.user_id)
    and not public.is_banned(r.user_id)
    and (r.user_id = auth.uid() or not public.hidden_by_report('room_post', r.id::text))
  order by r.created_at;
$$;

-- 109: the same for a group chat (groups are off; the call still answers).
create or replace function public.group_thread(p_group uuid, p_after bigint default 0)
returns table (id bigint, user_id uuid, name text, kind text, body text, event_slug text, created_at timestamptz, mine boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.need_member(p_group);
  return query
    select * from (
      select m.id, m.user_id, coalesce(p.display_name, p.handle), m.kind, m.body, e.slug, m.created_at, m.user_id = auth.uid()
      from public.group_messages m
      left join public.profiles p on p.id = m.user_id
      left join public.events e on e.id = m.event_id
      where m.group_id = p_group and m.id > coalesce(p_after, 0)
        and not public.hidden_by_block(m.user_id)
        and (m.user_id = auth.uid() or not public.hidden_by_report('group_message', m.id::text))
      order by m.id desc
      limit 80) x
    order by x.id;
end;
$$;

-- 55: the post comment you reported (posts are off; the call still answers).
create or replace function public.post_comments_of(p_id uuid)
returns table (id uuid, author_id uuid, handle text, name text, body text, created_at timestamptz, mine boolean, can_delete boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  owner uuid;
begin
  owner := public.need_post(p_id);
  return query
    select c.id, c.author_id, p.handle, p.display_name, c.body, c.created_at,
           c.author_id = auth.uid(), c.author_id = auth.uid() or owner = auth.uid()
    from public.post_comments c join public.profiles p on p.id = c.author_id
    where c.post_id = p_id and not c.is_hidden
      and (c.author_id = auth.uid() or (not public.is_blocked(c.author_id) and p.banned_at is null
                                        and not public.hidden_by_report('post_comment', c.id::text)))
    order by c.created_at
    limit 300;
end;
$$;

-- 57: the first comments of a post leave out the one you reported.
create or replace function public.posts_feed(p_before timestamptz default null, p_limit int default 20)
returns table (id uuid, author_id uuid, handle text, name text, body text, photo_path text,
               event_slug text, event_title text, created_at timestamptz, mine boolean,
               likes int, liked boolean, comments int, first_comments jsonb)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := public.assert_member();
begin
  return query
  select p.id, p.author_id, pr.handle, pr.display_name, p.body, p.photo_path, e.slug, e.title, p.created_at,
         p.author_id = me,
         (select count(*)::int from public.post_likes l where l.post_id = p.id),
         exists (select 1 from public.post_likes l where l.post_id = p.id and l.user_id = me),
         (select count(*)::int from public.post_comments c where c.post_id = p.id and not c.is_hidden),
         coalesce((select jsonb_agg(jsonb_build_object('who', coalesce(x.handle, x.display_name), 'text', x.body) order by x.created_at)
                   from (select c.body, c.created_at, q.handle, q.display_name
                         from public.post_comments c join public.profiles q on q.id = c.author_id
                         where c.post_id = p.id and not c.is_hidden
                           and (c.author_id = me
                                or (public.reachable(me, c.author_id)
                                    and not public.hidden_by_report('post_comment', c.id::text)))
                         order by c.created_at limit 2) x), '[]'::jsonb)
  from public.posts p
  join public.profiles pr on pr.id = p.author_id
  left join public.events e on e.id = p.event_id
  where not p.is_hidden
    and public.can_see_post(p.author_id)
    and (p_before is null or p.created_at < p_before)
  order by p.created_at desc
  limit greatest(1, least(coalesce(p_limit, 20), 50));
end;
$$;

-- 109: a spark of someone else you reported does not come to you. spark_rows itself is
-- left as it is: report_author (126) asks it whether the reporter can see the spark.
create or replace function public.spark_inbox()
returns table (
  id          uuid,
  kind        text,
  title       text,
  starts_at   timestamptz,
  place       text,
  host_handle text,
  host_name   text,
  going       int,
  wave        int
)
language sql
stable
security definer
set search_path = public
as $$
  with near as (select person, hops from public.spark_waves(auth.uid()))
  select s.id, s.kind, s.title, s.starts_at, s.place, p.handle, p.display_name,
         (select count(*)::int from public.spark_invites g where g.spark_id = s.id and g.answer = 'in'),
         n.hops
  from public.sparks s
  join public.profiles p on p.id = s.host_id
  left join near n on n.person = s.host_id
  left join public.spark_invites i on i.spark_id = s.id and i.user_id = auth.uid()
  where auth.uid() is not null
    and s.host_id <> auth.uid()
    and public.reachable(auth.uid(), s.host_id)
    and not public.hidden_by_report('spark', s.id::text)
    and s.starts_at > now() - interval '6 hours'
    and (
      (i.user_id is not null and i.answer = 'waiting')
      or (i.user_id is null and s.reach is not null and n.hops <= s.reach)
    )
  order by s.starts_at;
$$;

-- 30: the map of sparks and one spark by its id, the same.
create or replace function public.sparks_near(p_lat double precision, p_lng double precision, p_km double precision default 3)
returns table (
  id          uuid,
  kind        text,
  title       text,
  starts_at   timestamptz,
  place       text,
  host_handle text,
  host_name   text,
  going       int,
  wave        int,
  mine        boolean,
  my_answer   text,
  lat         double precision,
  lng         double precision,
  distance_km double precision
)
language sql
stable
security definer
set search_path = public
as $$
  select * from (
    select r.*,
           2 * 6371.0 * asin(sqrt(
             power(sin(radians(r.lat - p_lat) / 2), 2)
             + cos(radians(p_lat)) * cos(radians(r.lat))
             * power(sin(radians(r.lng - p_lng) / 2), 2))) as distance_km
    from public.spark_rows() r
    where r.lat is not null
      and (r.mine or not public.hidden_by_report('spark', r.id::text))
  ) x
  where x.distance_km <= least(greatest(coalesce(p_km, 3), 0.1), 60)
  order by x.distance_km
  limit 100;
$$;

create or replace function public.spark_get(p_spark uuid)
returns table (
  id          uuid,
  kind        text,
  title       text,
  starts_at   timestamptz,
  place       text,
  host_handle text,
  host_name   text,
  going       int,
  wave        int,
  mine        boolean,
  my_answer   text,
  lat         double precision,
  lng         double precision
)
language sql
stable
security definer
set search_path = public
as $$
  select * from public.spark_rows() r
  where r.id = p_spark
    and (r.mine or not public.hidden_by_report('spark', r.id::text));
$$;

-- 125: a line of the other you reported leaves the thread for you, and its quote reads as
-- gone. The rest is that of 125.
create or replace function public.dm_thread(p_thread uuid, p_after bigint default 0, p_before bigint default null)
returns table (
  id            bigint,
  user_id       uuid,
  name          text,
  body          text,
  created_at    timestamptz,
  mine          boolean,
  uid           uuid,
  sender_id     uuid,
  sender_name   text,
  text          text,
  type          text,
  night_slug    text,
  night_title   text,
  reply_to      bigint,
  reply_to_text text,
  reply_to_name text,
  reply_to_gone boolean,
  unsent        boolean,
  closed        boolean,
  closed_reason text,
  can_write     boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me     uuid := public.assert_member();
  other  uuid;
  why    text;
  shown  boolean;
  mine_n text;
  his_n  text;
begin
  if not exists (select 1 from public.dm_threads t where t.id = p_thread and me in (t.a, t.b)) then
    raise exception 'no such conversation';
  end if;
  other := public.dm_other(p_thread, me);
  why   := public.dm_closed(me, other);
  shown := other is not null and public.visible_to(me, other);
  select coalesce(p.display_name, p.handle) into mine_n from public.profiles p where p.id = me;
  if shown then
    select coalesce(p.display_name, p.handle) into his_n from public.profiles p where p.id = other;
  end if;
  return query
  select * from (
    select m.id, m.user_id,
           case when m.user_id = me then mine_n else his_n end,
           m.body, m.created_at, m.user_id = me,
           m.uid, m.user_id,
           case when m.user_id = me then mine_n else his_n end,
           m.body, m.type,
           e.slug, e.title,
           m.reply_to,
           case when q.id is not null and q.unsent_at is null then left(q.body, 200) end,
           case when q.id is not null and q.unsent_at is null then (case when q.user_id = me then mine_n else his_n end) end,
           m.reply_to is not null and (q.id is null or q.unsent_at is not null),
           m.unsent_at is not null,
           why is not null, why, why is null
    from public.dm_messages m
    left join public.events e on e.id = m.event_id and e.is_published
    left join public.dm_messages q on q.id = m.reply_to and q.thread_id = m.thread_id
          and (q.user_id = me or not public.hidden_by_report('dm_message', q.id::text))
    where m.thread_id = p_thread
      and m.id > coalesce(p_after, 0)
      and (p_before is null or m.id < p_before)
      and (m.user_id = me or not public.hidden_by_report('dm_message', m.id::text))
    order by m.id desc
    limit case when p_before is not null then 50 when coalesce(p_after, 0) = 0 then 80 else 500 end
  ) last order by last.id;
end;
$$;
revoke execute on function public.dm_thread(uuid, bigint, bigint) from public, anon;
grant execute on function public.dm_thread(uuid, bigint, bigint) to authenticated;

-- 125: the preview and the unread count leave out a line you reported, as one taken back.
create or replace function public.dm_rows(p_me uuid, p_archived boolean)
returns table (
  id            uuid,
  other_id      uuid,
  handle        text,
  name          text,
  last_body     text,
  last_mine     boolean,
  last_id       bigint,
  last_at       timestamptz,
  unread        int,
  type          text,
  created_at    timestamptz,
  updated_at    timestamptz,
  last_message  text,
  unread_by_me  boolean,
  archived      boolean,
  started_by_me boolean,
  closed        boolean,
  closed_reason text,
  can_write     boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select x.id,
         case when x.shown then x.other end,
         case when x.shown then o.handle end,
         case when x.shown then coalesce(o.display_name, o.handle) end,
         l.body, l.user_id = p_me, l.id, x.last_at,
         x.unread,
         x.type, x.created_at, x.last_at, l.body, x.unread > 0,
         x.archived, x.started_by is not distinct from p_me,
         x.why is not null, x.why, x.why is null
  from (
    select t.id, t.type, t.created_at, t.last_at, t.started_by,
           y.other, y.why,
           y.other is not null and public.visible_to(p_me, y.other) as shown,
           case when t.a = p_me then t.archived_a else t.archived_b end as archived,
           (select count(*)::int from public.dm_messages u
             where u.thread_id = t.id and u.user_id <> p_me and u.unsent_at is null
               and not public.hidden_by_report('dm_message', u.id::text)
               and u.id > case when t.a = p_me then t.seen_a else t.seen_b end) as unread
    from public.dm_threads t
    cross join lateral (select case when t.a = p_me then t.b else t.a end as other) z
    cross join lateral (select z.other, public.dm_closed(p_me, z.other) as why) y
    where p_me in (t.a, t.b)
  ) x
  left join public.profiles o on o.id = x.other
  left join lateral (select m.id, m.body, m.user_id from public.dm_messages m
                      where m.thread_id = x.id and m.unsent_at is null
                        and (m.user_id = p_me or not public.hidden_by_report('dm_message', m.id::text))
                      order by m.id desc limit 1) l on true
  where x.why is distinct from 'you_blocked'
    and x.archived = p_archived
  order by x.last_at desc;
$$;
revoke execute on function public.dm_rows(uuid, boolean) from public, anon, authenticated;

-- ------------------------------------------------------------ push

-- 130: a conversation on the shelf of the reader pushes nothing (C-016, K13), whoever calls.
create or replace function public.push_enqueue(p_user uuid, p_kind text, p_key text, p_data jsonb, p_actor uuid, p_notice bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  zone   text;
  here   timestamp;
  due    timestamptz := now();
  k      text := p_key;
  actor  uuid := p_actor;
  thread uuid;
  other  uuid;
  mark   bigint;
begin
  if p_kind = 'dm' then
    begin
      thread := coalesce(p_data ->> 'thread', substring(p_data ->> 'url' from '^/dm/([0-9a-fA-F-]{36})'))::uuid;
    exception when others then
      thread := null;
    end;
    if thread is not null then
      if public.dm_archived(thread, p_user) then
        return;
      end if;
      select case when t.a = p_user then t.b else t.a end,
             case when t.a = p_user then t.seen_a else t.seen_b end
        into other, mark
      from public.dm_threads t where t.id = thread and p_user in (t.a, t.b);
      actor := coalesce(actor, other);
      k := format('dm:%s:%s:%s', thread, p_user, coalesce(mark, 0));
    end if;
  end if;

  if not public.notice_ok(p_user, actor) then
    return;
  end if;
  if not public.push_wants(p_user, p_kind) then
    return;
  end if;
  -- the daily cap for the chattier kinds
  if p_kind in ('room_message', 'digest', 'dj_live', 'wave', 'post', 'post_like')
     and (select count(*) from public.push_outbox o
          where o.user_id = p_user and o.created_at > now() - interval '1 day'
            and o.kind in ('room_message', 'digest', 'dj_live', 'wave', 'post', 'post_like')) >= 10 then
    return;
  end if;
  -- quiet hours: wait for 09:00 on the phone
  if p_kind not in ('friend_live', 'room_open', 'room_closing', 'room_message', 'night_soon', 'dj_live', 'group_live') then
    zone := public.push_zone(p_user);
    here := now() at time zone zone;
    if extract(hour from here) < 9 then
      due := (date_trunc('day', here) + interval '9 hours') at time zone zone;
    end if;
  end if;
  insert into public.push_outbox (user_id, kind, key, data, send_after, actor_id, notification_id)
  values (p_user, p_kind, k, coalesce(p_data, '{}'::jsonb), due, actor, p_notice)
  on conflict (key) do nothing;
exception when others then
  raise warning 'push skipped: %', sqlerrm;
end;
$$;
revoke execute on function public.push_enqueue(uuid, text, text, jsonb, uuid, bigint) from public, anon, authenticated;

-- 75: the host is the sender, so the name is read when the push goes and a host who
-- leaves takes it out of the queue (130).
create or replace function public.spark_cancel(p_spark uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  s    public.sparks%rowtype;
  them record;
begin
  select * into s from public.sparks where id = p_spark and host_id = auth.uid();
  if s.id is null then
    raise exception 'not yours' using errcode = '42501';
  end if;
  for them in select i.user_id from public.spark_invites i where i.spark_id = s.id and i.answer = 'in' loop
    perform public.push_enqueue(them.user_id, 'spark_off',
      format('spark_off:%s:%s', s.id, them.user_id),
      jsonb_build_object('name', public.push_name(s.host_id), 'title', s.title, 'url', '/connect'),
      s.host_id, null::bigint);
  end loop;
  delete from public.sparks where id = s.id;
end;
$$;
revoke execute on function public.spark_cancel(uuid) from public, anon;
grant execute on function public.spark_cancel(uuid)  to authenticated;

-- 96: the same.
create or replace function public.spark_edit(
  p_spark     uuid,
  p_title     text,
  p_starts_at timestamptz,
  p_place     text
)
returns int
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  s        public.sparks%rowtype;
  t        text := btrim(coalesce(p_title, ''));
  pl       text := nullif(btrim(coalesce(p_place, '')), '');
  title_ch boolean;
  when_ch  boolean;
  place_ch boolean;
  told     int := 0;
  them     record;
  lang     text;
begin
  select * into s from public.sparks where id = p_spark and host_id = auth.uid();
  if s.id is null then
    raise exception 'not yours' using errcode = '42501';
  end if;
  if p_starts_at is null or p_starts_at < now() - interval '1 hour' then
    raise exception 'that time has passed' using errcode = '22023';
  end if;
  title_ch := t is distinct from s.title;
  when_ch  := p_starts_at is distinct from s.starts_at;
  place_ch := pl is distinct from s.place;
  if not (title_ch or when_ch or place_ch) then
    return 0;
  end if;

  update public.sparks set title = t, starts_at = p_starts_at, place = pl where id = s.id;

  for them in
    select i.user_id from public.spark_invites i
    where i.spark_id = s.id and i.answer = 'in' and i.user_id <> s.host_id
  loop
    lang := (select coalesce(nullif(x.locale, ''), 'en') from public.profile_settings x where x.user_id = them.user_id);
    perform public.push_enqueue(them.user_id, 'spark_changed',
      format('spark_changed:%s:%s:%s', s.id, them.user_id, md5(concat_ws('|', t, p_starts_at::text, pl))),
      jsonb_build_object(
        'name',  public.push_name(s.host_id),
        'title', t,
        'what',  public.spark_change_words(lang, title_ch,
                   case when when_ch then public.push_when(them.user_id, p_starts_at) end, place_ch),
        'url',   '/spark/' || s.kind || '?invite=' || s.id),
      s.host_id, null::bigint);
    told := told + 1;
  end loop;
  return told;
end;
$$;
revoke execute on function public.spark_edit(uuid, text, timestamptz, text) from public, anon;
grant execute on function public.spark_edit(uuid, text, timestamptz, text)  to authenticated;

-- ------------------------------------------------------------ keeping

-- 94: plus the notification records of 129 (90 days), in the same nightly job.
create or replace function public.retention_prune()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n int := 0;
  k int;
begin
  delete from public.push_outbox where (sent_at is not null and sent_at < now() - interval '30 days')
                                    or (sent_at is null and created_at < now() - interval '7 days');
  get diagnostics k = row_count; n := n + k;
  delete from public.reports where handled and created_at < now() - interval '1 year';
  get diagnostics k = row_count; n := n + k;
  delete from public.appeals where settled_at is not null and settled_at < now() - interval '1 year';
  get diagnostics k = row_count; n := n + k;
  delete from public.notices where created_at < now() - interval '90 days';
  get diagnostics k = row_count; n := n + k;
  n := n + coalesce(public.notice_prune(), 0);
  return n;
end;
$$;
revoke execute on function public.retention_prune() from public, anon, authenticated;

-- ------------------------------------------------------------ the venue desk (97)

-- A placeholder of 128 is no comment: not counted, not listed.
create or replace function public.venue_nights(p_venue uuid, p_from timestamptz default now() - interval '60 days', p_to timestamptz default now() + interval '120 days')
returns table (id uuid, slug text, title text, starts_at timestamptz, is_published boolean, source text, review text,
               featured_at timestamptz, image_url text, ticket_url text,
               kept int, letgo int, checkins int, going int, maybe int, tickets int, comments int)
language sql
stable
security definer
set search_path = public
as $$
  select e.id, e.slug, e.title, e.starts_at, e.is_published, e.source, e.review, e.featured_at, e.image_url, e.ticket_url,
         (select count(*)::int from public.swipes s where s.event_id = e.id and s.direction = 'right'),
         (select count(*)::int from public.swipes s where s.event_id = e.id and s.direction = 'left'),
         (select count(*)::int from public.checkins k where k.event_id = e.id),
         (select count(*)::int from public.rsvps r where r.event_id = e.id and r.answer = 'in'),
         (select count(*)::int from public.rsvps r where r.event_id = e.id and r.answer = 'maybe'),
         (select count(*)::int from public.tickets t where t.event_id = e.id and t.answer = 'got'),
         (select count(*)::int from public.comments m where m.event_id = e.id and not m.is_hidden and m.removed_at is null)
  from public.events e
  where e.venue_id = p_venue and public.runs_venue(p_venue)
    and e.starts_at >= p_from and e.starts_at <= p_to
  order by e.starts_at;
$$;

create or replace function public.venue_stats(p_venue uuid)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r json;
begin
  perform public.need_venue(p_venue);
  select json_build_object(
    'nights_30',    (select count(*) from public.events e where e.venue_id = p_venue and e.starts_at between now() - interval '30 days' and now()),
    'nights_prev',  (select count(*) from public.events e where e.venue_id = p_venue and e.starts_at between now() - interval '60 days' and now() - interval '30 days'),
    'nights_ahead', (select count(*) from public.events e where e.venue_id = p_venue and e.is_published and e.starts_at > now() - interval '8 hours'),
    'kept_30',      (select count(*) from public.swipes s join public.events e on e.id = s.event_id where e.venue_id = p_venue and s.direction = 'right' and s.created_at > now() - interval '30 days'),
    'kept_prev',    (select count(*) from public.swipes s join public.events e on e.id = s.event_id where e.venue_id = p_venue and s.direction = 'right' and s.created_at between now() - interval '60 days' and now() - interval '30 days'),
    'letgo_30',     (select count(*) from public.swipes s join public.events e on e.id = s.event_id where e.venue_id = p_venue and s.direction = 'left' and s.created_at > now() - interval '30 days'),
    'checkins_30',  (select count(*) from public.checkins k join public.events e on e.id = k.event_id where e.venue_id = p_venue and k.checked_at > now() - interval '30 days'),
    'checkins_prev',(select count(*) from public.checkins k join public.events e on e.id = k.event_id where e.venue_id = p_venue and k.checked_at between now() - interval '60 days' and now() - interval '30 days'),
    'tickets_30',   (select count(*) from public.tickets t join public.events e on e.id = t.event_id where e.venue_id = p_venue and t.answer = 'got' and t.answered_at > now() - interval '30 days'),
    'going',        (select count(*) from public.rsvps r join public.events e on e.id = r.event_id where e.venue_id = p_venue and r.answer = 'in' and e.starts_at > now() - interval '8 hours'),
    'comments_30',  (select count(*) from public.comments m join public.events e on e.id = m.event_id where e.venue_id = p_venue and not m.is_hidden and m.removed_at is null and m.created_at > now() - interval '30 days'),
    'reach',        (select count(distinct u) from (
                       select s.user_id u from public.swipes s join public.events e on e.id = s.event_id where e.venue_id = p_venue and s.direction = 'right' and s.created_at > now() - interval '365 days'
                       union select k.user_id from public.checkins k join public.events e on e.id = k.event_id where e.venue_id = p_venue and k.checked_at > now() - interval '365 days'
                       union select r.user_id from public.rsvps r join public.events e on e.id = r.event_id where e.venue_id = p_venue and r.answer in ('in', 'maybe') and r.updated_at > now() - interval '365 days'
                       union select t.user_id from public.tickets t join public.events e on e.id = t.event_id where e.venue_id = p_venue and t.answer = 'got' and t.answered_at > now() - interval '365 days') x),
    'last_push',    (select max(l.at) from public.staff_log l where l.action = 'push' and l.target = 'venue' and l.target_id = p_venue::text)
  ) into r;
  return r;
end;
$$;

create or replace function public.venue_comments(p_venue uuid, p_limit int default 100)
returns table (id uuid, body text, author text, handle text, night text, night_slug text, is_hidden boolean, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select m.id, m.body, coalesce(p.display_name, m.author_name), p.handle, e.title, e.slug, m.is_hidden, m.created_at
  from public.comments m
  join public.events e on e.id = m.event_id
  left join public.profiles p on p.id = m.author_id
  where e.venue_id = p_venue and public.runs_venue(p_venue)
    and m.removed_at is null
  order by m.created_at desc
  limit greatest(1, least(coalesce(p_limit, 100), 300));
$$;

-- ------------------------------------------------------------ the export (89)

-- Everything of yours, nothing of anybody else. Since 89, in the order of 89, with:
--   account          the sign-in account (H-039): email, when it was made, the ways in
--   profile          plus status, host_status and the verified mark (host_id is someone else)
--   kula             your link to a KULA account and its moves (121); empty while the door is shut
--   friendships      plus id and note; the other side by handle only while you can both
--                    reach each other (a block or a closed account gives no name)
--   messages         plus uid, type, the line answered, taken back, the night; to by handle
--                    only while that person is visible to you
--   conversations    yours: type, who opened it, on your shelf, the other side left
--   blocked          the name you saw when you blocked (kept_name), never the handle of today
--   reports_made     plus type, details, status, when it was settled and what was done
--   hidden_by_reporting   what you hid by reporting it (kind and id)
--   notification_records  your records (129), without who caused them
--   phones           platform, language, time zone, last seen (never the token)
--   feedback         plus status, screen, build, platform
--   comments         plus edited
create or replace function public.export_me()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'taken_at', now(),
    'about', 'Everything afterhours holds about you, the account you sign in with included.',

    'account', (
      select jsonb_strip_nulls(jsonb_build_object(
               'email', u.email,
               'created_at', u.created_at,
               'last_sign_in_at', to_jsonb(u) -> 'last_sign_in_at',
               'providers', to_jsonb(u) -> 'raw_app_meta_data' -> 'providers',
               'guest', u.is_anonymous))
      from auth.users u where u.id = auth.uid()),

    'profile', (
      select to_jsonb(x) from (
        select p.handle, p.display_name, p.bio, c.slug as city,
               p.created_at as joined, p.onboarded_at, p.last_seen_at,
               p.status, p.host_status, p.is_verified
        from public.profiles p
        left join public.cities c on c.id = p.city_id
        where p.id = auth.uid()
      ) x),

    'settings', (
      select to_jsonb(x) from (
        select s.kept_visibility, s.discoverable, s.notify_email, s.locale, s.push_enabled
        from public.profile_settings s where s.user_id = auth.uid()
      ) x),

    'kula', jsonb_build_object(
      'link', (select jsonb_build_object('provider', l.provider, 'external_id', l.external_id,
                                         'linked_at', l.linked_at, 'verified_by', l.verified_by)
               from public.identity_links l where l.user_id = auth.uid() limit 1),
      'moves', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'provider', j.provider, 'status', j.status, 'created_at', j.created_at,
                 'started_at', j.started_at, 'finished_at', j.finished_at,
                 'parts', (select coalesce(jsonb_agg(jsonb_build_object(
                                    'part', t.part, 'step', t.step, 'status', t.status, 'moved', t.moved,
                                    'kept', t.kept, 'skipped', t.skipped, 'note', t.note, 'at', t.updated_at)
                                  order by t.step), '[]'::jsonb)
                           from public.transfer_parts t where t.job_id = j.id))
               order by j.created_at)
        from public.transfer_jobs j where j.user_id = auth.uid()), '[]'::jsonb)),

    'swipes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'event', e.slug, 'title', e.title,
               'direction', w.direction, 'at', w.created_at)
             order by w.created_at)
      from public.swipes w
      join public.events e on e.id = w.event_id
      where w.user_id = auth.uid()
    ), '[]'::jsonb),

    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
               'event', e.slug, 'body', c.body,
               'reply_to', c.parent_id, 'edited', c.edited, 'at', c.created_at)
             order by c.created_at)
      from public.comments c
      join public.events e on e.id = c.event_id
      where c.author_id = auth.uid()
    ), '[]'::jsonb),

    'friendships', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', f.id,
               'handle', case when public.reachable(auth.uid(), o.other) and public.reachable(o.other, auth.uid())
                              then p.handle end,
               'status', f.status,
               'direction', case when f.requester_id = auth.uid()
                                 then 'outgoing' else 'incoming' end,
               'note', f.note,
               'at', f.created_at)
             order by f.created_at)
      from public.friendships f
      cross join lateral (select case when f.requester_id = auth.uid()
                                      then f.addressee_id else f.requester_id end as other) o
      left join public.profiles p on p.id = o.other
      where f.requester_id = auth.uid() or f.addressee_id = auth.uid()
    ), '[]'::jsonb),

    'feedback', coalesce((
      select jsonb_agg(jsonb_build_object(
               'kind', g.kind, 'body', g.body, 'status', g.status, 'screen', g.screen,
               'build', g.build, 'platform', g.platform, 'at', g.created_at)
             order by g.created_at)
      from public.feedback g where g.author_id = auth.uid()
    ), '[]'::jsonb),

    -- The lines you wrote, named by the friend they went to while you may see that friend.
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
               'to', case when o.other is not null and public.visible_to(auth.uid(), o.other) then p.handle end,
               'body', m.body, 'uid', m.uid, 'type', m.type, 'reply_to', m.reply_to,
               'unsent', m.unsent_at is not null, 'night', e.slug, 'at', m.created_at)
             order by m.id)
      from public.dm_messages m
      join public.dm_threads t on t.id = m.thread_id
      cross join lateral (select case when t.a = auth.uid() then t.b else t.a end as other) o
      left join public.profiles p on p.id = o.other
      left join public.events e on e.id = m.event_id
      where m.user_id = auth.uid()
    ), '[]'::jsonb),

    'conversations', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id, 'type', t.type,
               'started_by_me', t.started_by is not distinct from auth.uid(),
               'on_my_shelf', case when t.a = auth.uid() then t.archived_a else t.archived_b end,
               'other_left', t.left_at is not null,
               'created_at', t.created_at, 'last_at', t.last_at)
             order by t.created_at)
      from public.dm_threads t
      where auth.uid() in (t.a, t.b)
    ), '[]'::jsonb),

    'checkins', coalesce((
      select jsonb_agg(jsonb_build_object('event', e.slug, 'title', e.title, 'card_no', k.card_no,
               'at', k.checked_at, 'lat', k.lat, 'lng', k.lng, 'shown_to_friends', k.show_friends) order by k.checked_at)
      from public.checkins k join public.events e on e.id = k.event_id where k.user_id = auth.uid()), '[]'::jsonb),
    'room_lines', coalesce((
      select jsonb_agg(jsonb_build_object('event', e.slug, 'body', r.body, 'at', r.created_at) order by r.created_at)
      from public.room_posts r join public.events e on e.id = r.event_id where r.user_id = auth.uid()), '[]'::jsonb),
    'rsvps', coalesce((
      select jsonb_agg(jsonb_build_object('event', e.slug, 'answer', v.answer, 'at', v.updated_at) order by v.updated_at)
      from public.rsvps v join public.events e on e.id = v.event_id where v.user_id = auth.uid()), '[]'::jsonb),
    'posts', coalesce((
      select jsonb_agg(jsonb_build_object('body', p.body, 'photo', p.photo_path, 'event', e.slug, 'hidden', p.is_hidden, 'at', p.created_at) order by p.created_at)
      from public.posts p left join public.events e on e.id = p.event_id where p.author_id = auth.uid()), '[]'::jsonb),
    'post_likes', coalesce((
      select jsonb_agg(jsonb_build_object('post', l.post_id, 'at', l.created_at) order by l.created_at)
      from public.post_likes l where l.user_id = auth.uid()), '[]'::jsonb),
    'post_comments', coalesce((
      select jsonb_agg(jsonb_build_object('post', c.post_id, 'body', c.body, 'at', c.created_at) order by c.created_at)
      from public.post_comments c where c.author_id = auth.uid()), '[]'::jsonb),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object('name', g.name, 'emoji', g.emoji, 'role', m.role, 'joined', m.joined_at,
               'messages', (select coalesce(jsonb_agg(jsonb_build_object('body', x.body, 'kind', x.kind, 'at', x.created_at) order by x.created_at), '[]'::jsonb)
                            from public.group_messages x where x.group_id = g.id and x.user_id = auth.uid()),
               'photos', (select coalesce(jsonb_agg(x.path order by x.created_at), '[]'::jsonb)
                          from public.group_photos x where x.group_id = g.id and x.user_id = auth.uid())) order by m.joined_at)
      from public.group_members m join public.groups g on g.id = m.group_id where m.user_id = auth.uid()), '[]'::jsonb),
    'sparks', coalesce((
      select jsonb_agg(jsonb_build_object('kind', s.kind, 'title', s.title, 'place', s.place, 'starts_at', s.starts_at, 'at', s.created_at) order by s.created_at)
      from public.sparks s where s.host_id = auth.uid()), '[]'::jsonb),
    'spark_answers', coalesce((
      select jsonb_agg(jsonb_build_object('spark', s.title, 'answer', i.answer, 'at', i.answered_at) order by i.answered_at)
      from public.spark_invites i join public.sparks s on s.id = i.spark_id where i.user_id = auth.uid()), '[]'::jsonb),
    'links', coalesce((
      select jsonb_agg(jsonb_build_object('kind', l.kind, 'value', l.value) order by l.kind)
      from public.profile_links l where l.user_id = auth.uid()), '[]'::jsonb),
    'photo', (select f.path from public.profile_photos f where f.user_id = auth.uid()),
    'blocked', coalesce((
      select jsonb_agg(jsonb_build_object('name', b.kept_name, 'at', b.created_at) order by b.created_at)
      from public.blocks b where b.blocker_id = auth.uid()), '[]'::jsonb),
    'reports_made', coalesce((
      select jsonb_agg(jsonb_build_object('kind', r.kind, 'type', r.type, 'reason', r.reason, 'details', r.details,
               'status', r.status, 'handled', r.handled, 'settled_at', r.resolved_at,
               'action', r.resolution ->> 'action', 'at', r.created_at) order by r.created_at)
      from public.reports r where r.reporter_id = auth.uid()), '[]'::jsonb),
    'hidden_by_reporting', coalesce((
      select jsonb_agg(jsonb_build_object('kind', h.kind, 'target', h.target, 'at', h.at) order by h.at)
      from public.report_hides h where h.user_id = auth.uid()), '[]'::jsonb),
    'appeals', coalesce((
      select jsonb_agg(jsonb_build_object('body', a.body, 'outcome', a.outcome, 'at', a.created_at) order by a.created_at)
      from public.appeals a where a.user_id = auth.uid()), '[]'::jsonb),
    'notifications', (
      select to_jsonb(x) from (
        select s.notify_requests, s.notify_accepts, s.notify_matches, s.notify_live, s.notify_nights, s.notify_rooms,
               s.notify_replies, s.notify_digest, s.notify_djs, s.notify_waves, s.notify_sparks, s.notify_groups, s.notify_posts, s.notify_dms
        from public.profile_settings s where s.user_id = auth.uid()) x),
    'notification_records', coalesce((
      select jsonb_agg(jsonb_build_object('kind', n.kind, 'data', n.data - 'a' - 'c', 'dest_kind', n.dest_kind,
               'dest_id', n.dest_id, 'at', n.created_at, 'read_at', n.read_at) order by n.created_at)
      from public.notifications n where n.user_id = auth.uid()), '[]'::jsonb),
    'phones', coalesce((
      select jsonb_agg(jsonb_build_object('platform', k.platform, 'lang', k.lang, 'tz', k.tz, 'at', k.updated_at) order by k.updated_at)
      from public.push_tokens k where k.user_id = auth.uid()), '[]'::jsonb),
    'dj_page', (
      select to_jsonb(x) from (select d.slug, d.name, d.genre, d.bio, d.verified from public.djs d where d.owner_id = auth.uid()) x),
    'nights_sent', coalesce((
      select jsonb_agg(jsonb_build_object('title', e.title, 'starts_at', e.starts_at, 'published', e.is_published, 'at', e.created_at) order by e.created_at)
      from public.events e where e.created_by = auth.uid()), '[]'::jsonb),

    'tickets', coalesce((
      select jsonb_agg(jsonb_build_object(
               'event', e.slug, 'title', e.title,
               'answer', k.answer, 'at', k.answered_at)
             order by k.answered_at)
      from public.tickets k
      join public.events e on e.id = k.event_id
      where k.user_id = auth.uid()
    ), '[]'::jsonb)
  )
  where auth.uid() is not null;
$$;

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('131_alignment_joins.sql', '0bd6b1ac59088e35395daf94889decdd029a787a3808238cc0bb07975aabf490');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('131_alignment_joins.sql');
  end if;
end $$;
