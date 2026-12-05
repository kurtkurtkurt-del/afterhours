-- afterhours — the person card, as KULA keeps it (122, after 12, 25, 29, 36, 38, 104, 106, 107, 108, 115)
--
-- KULA never lets one member read another member's record. Everything another member
-- sees comes out of one door and one list of fields, and a person who may not be seen
-- is simply absent: blocked, closed, deleted, hidden and unknown all look the same.
-- afterhours had the door (visible_to, 57) but not the list, and a confirmed friend could
-- read the whole profiles row over the REST table path: is_admin, account_type, the ban
-- columns, the terms columns, adult, and last_seen_at to the second.
--
-- Now:
--
--   the private columns   closed to every browser role (A-040, A-015). A REST read of
--                         profiles may name only the card columns: id, handle,
--                         display_name, bio, about, city_id, created_at, is_verified,
--                         is_admin. account_type, onboarded_at, last_seen_at, terms_*,
--                         adult, banned_* (and any column added later) are read only by
--                         definer functions: the owner through profile_me / account_status
--                         / terms_status, the staff through their files. is_admin stays
--                         readable because the site's menu reads its own row with
--                         select=handle,display_name,is_admin; it closes once the menu asks
--                         a function (see the request for the merge).
--   profiles_read         own row, admin, or a confirmed friend who can still reach you
--                         (no block either way, neither closed). The friend's row stays
--                         readable only for friends_kept, which joins it as the caller;
--                         once that function is definer the friend branch goes.
--   profiles_update_own   your own row only. The staff never wrote names through it;
--                         their definer functions do (A-035).
--   guard_profile_others  a write to somebody else's row may only CLEAR their name, bio or
--                         about (to null), never write a word into them, and never touch
--                         their handle (A-035, A-036, K8). is_verified only by the staff.
--   the name rule (K8)    1-80, counted in UTF-16 units as KULA counts them; a closed set of
--                         characters (letters and their marks, digits, the plain space,
--                         fifteen signs, emoji); the first word may not be one of KULA's and
--                         afterhours' reserved words. name_tidy cleans before the rule:
--                         what draws as a space becomes one, what draws nothing goes, runs of
--                         spaces collapse, the ends are trimmed. guard_display_name applies
--                         it on every road (A-028, A-029, A-030, A-032, A-033): a write that
--                         breaks it is refused ('name: long|reserved|character|empty'); at
--                         birth a name that breaks it is dropped (null), never refused, so
--                         signing up cannot fail on it. A stored name nobody rewrites stays.
--                         The server itself (no session) may write a reserved word on an
--                         existing row, as it may a reserved handle (107).
--   name_status(text)     ok | empty | long | reserved | character, for the name box (A-034).
--   is_verified           a column only the staff set (A-010); on the card.
--   person_level(v, o)    the one door: self | friend | open | asker | null. null for a
--                         guest or closed viewer, a closed, deleting or deleted person, a
--                         block either way, and a hidden stranger.
--   person_view(v, o)     the one list of fields, masked by that level (A-049). profile_card,
--                         profile_cards, profile_extra, person_photo, people_search,
--                         people_suggested and person_people now take their fields from it.
--   profile_cards(text[]) up to 30 cards in one call, the same rows profile_card gives (A-050).
--   people_search         a guest gets nothing; a term past 80 characters finds nothing
--                         (A-056, A-060). people_suggested: a guest gets nothing (A-060).
--   person_people         every name on a friend's list passes the door for YOU: who blocked
--                         you, who is closed, who hid themselves is not named (B-036).
--   person_kept, person_cards   the same door: a blocked or closed friend shows nothing.
--   people_mutual, people_relation   a friend across a block or a ban does not count (K4).
--   profile_me            definer: it reads the private columns of the caller's own row.
--   profile_setup         answers 'name:<reason>' for a refused name and leaves a stored name
--                         that is sent back unchanged alone.
--
-- What the reply to a person you may not see looks like: no row (profile_card,
-- profile_cards, profile_extra, people_search), null (person_photo), the name missing from
-- a list (person_people). The same for every reason.

-- ------------------------------------------------------------ is_verified

alter table public.profiles add column if not exists is_verified boolean not null default false;

-- ------------------------------------------------------------ the name rule

-- What one character is to a name, by its code point. KULA's rule, written again here:
--   space     the plain space
--   blank     draws as white space: a tidy makes it a space, the rule refuses it
--   joiner    the zero-width joiner and non-joiner and the two emoji selectors: emoji and
--             some scripts need them; the reserved reading looks past them
--   drop      draws nothing or means nothing (controls, format and direction marks,
--             private use, tags, noncharacters): a tidy takes it out, the rule refuses it
--   letter    an ASCII letter, or any character the lists below do not catch (the letters
--             of every other script)
--   digit     0-9
--   sign      & ' ( ) , - . / _ · – — ‘ ’ ・
--   emoji     the emoji blocks and the BMP emoji, and the keycap
--   mark      a combining mark (or a letter that draws like one): only after a letter
--   modifier  a modifier letter (ʰ ʼ ー …): part of a word, looked past before the first letter
--   bad       every other sign and symbol, ASCII or not
create or replace function public.name_char(p_cp int)
returns text
language sql
immutable
parallel safe
set search_path = public
as $$
  select case
    when p_cp is null then 'drop'
    when p_cp = 32 then 'space'
    when p_cp in (9, 10, 11, 12, 13, 133, 160, 4447, 4448, 5760, 8232, 8233, 8239, 8287, 12288, 12644, 65440)
      or p_cp between 8192 and 8202 then 'blank'
    when p_cp in (8204, 8205, 65038, 65039) then 'joiner'
    when p_cp < 32 or p_cp between 127 and 159
      or p_cp in (173, 847, 1564, 1807, 6068, 6069, 8203, 8206, 8207, 65279)
      or p_cp between 6155 and 6159 or p_cp between 8234 and 8238 or p_cp between 8288 and 8303
      or p_cp between 65024 and 65037 or p_cp between 65529 and 65532 or p_cp between 64976 and 65007
      or p_cp between 113824 and 113827 or p_cp between 119155 and 119162
      or p_cp between 55296 and 57343 or p_cp between 57344 and 63743
      or p_cp between 917504 and 921599 or p_cp >= 983040
      or (p_cp & 65534) = 65534 then 'drop'
    when p_cp between 65 and 90 or p_cp between 97 and 122 then 'letter'
    when p_cp between 48 and 57 then 'digit'
    when p_cp in (38, 39, 40, 41, 44, 45, 46, 47, 95, 183, 8211, 8212, 8216, 8217, 12539) then 'sign'
    when p_cp < 128 then 'bad'
    when p_cp in (169, 174, 8252, 8265, 8419, 8482, 8505, 9000, 9167, 9410, 9654, 9664,
                  11088, 11093, 12336, 12349, 12951, 12953)
      or p_cp between 8596 and 8601 or p_cp between 8617 and 8618 or p_cp between 8986 and 8987
      or p_cp between 9193 and 9203 or p_cp between 9208 and 9210 or p_cp between 9642 and 9643
      or p_cp between 9723 and 9726 or p_cp between 9728 and 10175 or p_cp between 10548 and 10549
      or p_cp between 11013 and 11015 or p_cp between 11035 and 11036
      or p_cp between 126976 and 129791 or p_cp between 130048 and 131069 then 'emoji'
    when p_cp between 768 and 879 or p_cp between 1155 and 1161
      or p_cp between 1425 and 1469 or p_cp in (1471, 1473, 1474, 1476, 1477, 1479, 1648, 1809, 3633, 3761)
      or p_cp between 1552 and 1562 or p_cp between 1611 and 1631
      or p_cp between 1750 and 1756 or p_cp between 1759 and 1764 or p_cp between 1767 and 1768
      or p_cp between 1770 and 1773 or p_cp between 1840 and 1866
      or p_cp between 3635 and 3642 or p_cp between 3655 and 3662
      or p_cp between 3763 and 3772 or p_cp between 3784 and 3790
      or p_cp between 6832 and 6911 or p_cp between 7616 and 7679 or p_cp between 8400 and 8447
      or p_cp between 12330 and 12335 or p_cp between 12441 and 12442 or p_cp between 65056 and 65071 then 'mark'
    when p_cp between 688 and 705 or p_cp between 710 and 721 or p_cp between 736 and 740
      or p_cp in (748, 750, 12540, 65392)
      or p_cp between 12337 and 12341 then 'modifier'
    when p_cp in (170, 181, 186) then 'letter'
    when p_cp < 192 or p_cp in (215, 247) or p_cp between 706 and 767 then 'bad'
    -- general punctuation, super- and subscripts, currency, letterlike and number forms,
    -- arrows, mathematics, technical, boxes, shapes, symbols, dingbats (their emoji, the four
    -- signs and the joiners are caught above); supplemental punctuation; CJK radicals and
    -- description characters; CJK punctuation but its letters; CJK strokes, enclosed and
    -- compatibility symbols; hexagrams; Yi radicals; tone letters; vertical, small and
    -- fullwidth punctuation and symbols; musical symbols; legacy computing
    when p_cp between 8192 and 11263 or p_cp between 11776 and 12287
      or p_cp between 12289 and 12292 or p_cp between 12295 and 12329
      or p_cp between 12342 and 12346 or p_cp between 12350 and 12351
      or p_cp between 12443 and 12444 or p_cp = 12448 or p_cp between 12688 and 12703
      or p_cp between 12736 and 12783 or p_cp between 12800 and 13311 or p_cp between 19904 and 19967
      or p_cp between 42128 and 42191 or p_cp between 42752 and 42774 or p_cp between 42784 and 42785
      or p_cp between 65040 and 65055 or p_cp between 65072 and 65135
      or p_cp between 65281 and 65295 or p_cp between 65306 and 65312 or p_cp between 65339 and 65344
      or p_cp between 65371 and 65381 or p_cp between 65504 and 65519
      or p_cp between 118784 and 119375 or p_cp between 129792 and 130047 then 'bad'
    else 'letter'
  end;
$$;

-- The length KULA counts: UTF-16 units, so an emoji outside the first plane is two.
create or replace function public.name_units(p text)
returns int
language sql
immutable
parallel safe
set search_path = public
as $$
  select coalesce(sum(case when ascii(c) > 65535 then 2 else 1 end), 0)::int
  from regexp_split_to_table(coalesce(p, ''), '') c
  where c <> '';
$$;

-- What a name box makes of what was typed or pasted: composed (NFC), what draws as white
-- space becomes a plain space, what draws nothing goes, and so does a mark with no letter
-- before it; runs of spaces become one, the ends are trimmed. Nothing is cut.
create or replace function public.name_tidy(p text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  s    text;
  c    text;
  k    text;
  prev text := 'start';
  kept text := '';
begin
  if p is null then return null; end if;
  begin
    s := normalize(p, nfc);
  exception when others then
    s := p;
  end;
  if s = '' then return ''; end if;
  foreach c in array regexp_split_to_array(s, '') loop
    k := public.name_char(ascii(c));
    if k in ('space', 'blank') then
      kept := kept || ' ';
      prev := 'space';
    elsif k = 'drop' then
      continue;
    elsif k = 'mark' then
      if prev in ('letter', 'mark', 'modifier') then
        kept := kept || c;
        prev := 'mark';
      end if;
    else
      kept := kept || c;
      prev := k;
    end if;
  end loop;
  return btrim(regexp_replace(kept, ' {2,}', ' ', 'g'), ' ');
end;
$$;

-- The first word as the reserved check reads it: everything before the first letter is
-- looked past (a sign, a digit, an emoji, a mark, a modifier letter); then the word runs
-- over letters and modifier letters, reading past marks and joiners (they draw nothing of
-- their own inside a word), and ends at anything else. The four letters capitals turn into
-- a reserved word's letters are folded (ı İ → i, ſ → s, ﬅ ﬆ → st). Capitals are folded in
-- plain ASCII, never through a locale's lower case.
create or replace function public.name_first_word(p text)
returns text
language plpgsql
stable
set search_path = public
as $$
declare
  c       text;
  cp      int;
  k       text;
  letter  boolean;
  started boolean := false;
  word    text := '';
begin
  if p is null or p = '' then return ''; end if;
  foreach c in array regexp_split_to_array(p, '') loop
    cp := ascii(c);
    k := public.name_char(cp);
    letter := k = 'letter' and (cp < 128 or c ~ '^[[:alpha:]]$');
    if not started then
      if not letter then continue; end if;
      started := true;
    end if;
    if k in ('mark', 'joiner') then
      continue;
    elsif letter or k = 'modifier' then
      word := word || case cp when 305 then 'i' when 304 then 'i' when 383 then 's'
                              when 64261 then 'st' when 64262 then 'st' else c end;
    else
      exit;
    end if;
  end loop;
  return translate(word, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz');
end;
$$;

-- The words a name may not begin with: KULA's four and afterhours' own.
create or replace function public.name_reserved_words()
returns text[]
language sql
immutable
parallel safe
as $$
  select array['kula', 'system', 'guardian', 'admin', 'afterhours', 'support', 'staff', 'moderator'];
$$;

-- Why a name is refused, or null when it is taken; in KULA's order: empty, long,
-- character, reserved. Asked of the name as it would be stored (tidy it first).
create or replace function public.name_refusal(p text)
returns text
language plpgsql
stable
set search_path = public
as $$
declare
  c    text;
  k    text;
  prev text := 'start';
  seen boolean := false;
begin
  if p is null then return 'empty'; end if;
  foreach c in array regexp_split_to_array(p, '') loop
    if c <> '' and public.name_char(ascii(c)) not in ('space', 'blank', 'drop') then
      seen := true;
      exit;
    end if;
  end loop;
  if not seen then return 'empty'; end if;
  if public.name_units(p) > 80 then return 'long'; end if;
  foreach c in array regexp_split_to_array(p, '') loop
    k := public.name_char(ascii(c));
    if k in ('blank', 'drop', 'bad') then return 'character'; end if;
    if k = 'mark' and prev not in ('letter', 'mark', 'modifier') then return 'character'; end if;
    prev := k;
  end loop;
  if public.name_first_word(p) = any (public.name_reserved_words()) then return 'reserved'; end if;
  return null;
end;
$$;

-- For the name box: what the server would say about this name once tidied.
create or replace function public.name_status(p_name text)
returns text
language sql
stable
set search_path = public
as $$
  select coalesce(public.name_refusal(public.name_tidy(p_name)), 'ok');
$$;

-- A name cut to 80 UTF-16 units at a character, then tidied: for a name given at birth.
create or replace function public.name_cut(p text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  c    text;
  n    int := 0;
  w    int;
  kept text := '';
begin
  if p is null then return null; end if;
  foreach c in array regexp_split_to_array(p, '') loop
    w := case when ascii(c) > 65535 then 2 else 1 end;
    exit when n + w > 80;
    kept := kept || c;
    n := n + w;
  end loop;
  return public.name_tidy(kept);
end;
$$;

revoke execute on function public.name_char(int)      from public, anon, authenticated;
revoke execute on function public.name_units(text)    from public, anon, authenticated;
revoke execute on function public.name_tidy(text)     from public, anon, authenticated;
revoke execute on function public.name_first_word(text) from public, anon, authenticated;
revoke execute on function public.name_reserved_words() from public, anon, authenticated;
revoke execute on function public.name_refusal(text)  from public, anon, authenticated;
revoke execute on function public.name_cut(text)      from public, anon, authenticated;
-- name_status calls the helpers as its caller, so it is definer to keep them closed.
alter function public.name_status(text) security definer;
revoke execute on function public.name_status(text)   from public;
grant execute on function public.name_status(text)    to anon, authenticated;

-- The length rule of 12 (1-40) gives way to the rule above, which the trigger keeps. A
-- check constraint would re-judge a stored name on every unrelated update of its row.
alter table public.profiles drop constraint if exists profiles_name_length;

create or replace function public.guard_display_name()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  tidy   text;
  reason text;
begin
  if new.display_name is null then return new; end if;
  if tg_op = 'UPDATE' and new.display_name is not distinct from old.display_name then return new; end if;
  tidy := public.name_tidy(new.display_name);
  if tg_op = 'INSERT' then
    -- at birth: a name that breaks the rule is dropped, never refused
    if public.name_refusal(tidy) = 'long' then tidy := public.name_cut(tidy); end if;
    new.display_name := case when public.name_refusal(tidy) is null then tidy end;
    return new;
  end if;
  if tidy is not distinct from old.display_name then
    new.display_name := old.display_name;
    return new;
  end if;
  reason := public.name_refusal(tidy);
  -- the server itself (no session: a migration, a seed, the SQL editor) may give a reserved
  -- word, as guard_handle lets it give a reserved handle. Never at birth: a sign-up has no
  -- session either, and the INSERT branch above already dropped such a name.
  if reason = 'reserved' and auth.uid() is null then reason := null; end if;
  if reason is not null then
    raise exception 'name: %', reason using errcode = '22023';
  end if;
  new.display_name := tidy;
  return new;
end;
$$;
revoke execute on function public.guard_display_name() from public, anon, authenticated;

drop trigger if exists guard_display_name on public.profiles;
create trigger guard_display_name
  before insert or update of display_name on public.profiles
  for each row execute function public.guard_display_name();

-- ------------------------------------------------------------ somebody else's row

-- Only the person writes their handle, name, bio and about. Anyone else (the staff, through
-- their definer functions) may only clear name, bio and about. is_verified: staff only.
-- No auth.uid() is the server itself (migrations, the SQL editor, the service role).
create or replace function public.guard_profile_others()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then return new; end if;
  if new.is_verified is distinct from old.is_verified and not public.is_admin() then
    raise exception 'profile: only the staff verify' using errcode = '42501';
  end if;
  if auth.uid() = old.id then return new; end if;
  if new.handle is distinct from old.handle
     or (new.display_name is distinct from old.display_name and new.display_name is not null)
     or (new.bio is distinct from old.bio and new.bio is not null)
     or (new.about is distinct from old.about and new.about is not null) then
    raise exception 'profile: only its owner writes this; the staff may only clear it' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_profile_others() from public, anon, authenticated;

drop trigger if exists guard_profile_others on public.profiles;
create trigger guard_profile_others
  before update on public.profiles
  for each row execute function public.guard_profile_others();

-- ------------------------------------------------------------ the one door

-- self | friend | open | asker | null — what p_viewer may know of p_other.
--   self    always, closed or not (a closed account still sees its own card)
--   friend  a confirmed friend, both reachable
--   open    a stranger who left discoverable on
--   asker   a hidden stranger with a request open to you: name and face only (104, 115)
--   null    signed out, a guest or a closed viewer; a closed, deleting or deleted person;
--           a block either way; a hidden stranger. One answer for all of them.
-- The person status P1 adds (profiles.status) is read through the row as json, so this
-- file does not depend on that column being there.
create or replace function public.person_level(p_viewer uuid, p_other uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  st    text;
  guest boolean;
begin
  if p_viewer is null or p_other is null then return null; end if;
  select coalesce(to_jsonb(p) ->> 'status', 'ACTIVE') into st from public.profiles p where p.id = p_other;
  if not found then return null; end if;
  if p_other = p_viewer then return 'self'; end if;
  if st in ('DELETED', 'SUSPENDED') then return null; end if;
  guest := case when p_viewer = auth.uid() then public.is_guest()
                else coalesce((select u.is_anonymous from auth.users u where u.id = p_viewer), false) end;
  if guest then return null; end if;
  if public.is_banned(p_viewer) then return null; end if;
  if not public.reachable(p_viewer, p_other) then return null; end if;
  if public.are_friends(p_viewer, p_other) then return 'friend'; end if;
  if coalesce((select s.discoverable from public.profile_settings s where s.user_id = p_other), true) then
    return 'open';
  end if;
  if exists (select 1 from public.friendships f
             where f.status = 'pending' and f.requester_id = p_other and f.addressee_id = p_viewer) then
    return 'asker';
  end if;
  return null;
end;
$$;
revoke execute on function public.person_level(uuid, uuid) from public, anon, authenticated;

-- The one list of fields another person gets, masked by the level. No row when the level
-- is null. Never spread a profile row into a reply: take the fields from here.
--   handle, display_name, photo        self, friend, open, asker
--   bio, about, city_name, created_at,
--   is_verified                         self, friend, open
--   last_seen_day (a day, never a time) self, friend
--   kept_count                          self; a friend when their setting shows it
--   links                               self, friend ({} otherwise)
create or replace function public.person_view(p_viewer uuid, p_other uuid)
returns table (
  id            uuid,
  level         text,
  handle        text,
  display_name  text,
  bio           text,
  about         text,
  city_name     text,
  created_at    timestamptz,
  is_verified   boolean,
  last_seen_day date,
  is_friend     boolean,
  kept_count    int,
  photo         text,
  links         jsonb
)
language sql
stable
security definer
set search_path = public
as $$
  with l as (select public.person_level(p_viewer, p_other) as level)
  select p.id, l.level, p.handle, p.display_name,
         case when l.level in ('self', 'friend', 'open') then p.bio end,
         case when l.level in ('self', 'friend', 'open') then p.about end,
         case when l.level in ('self', 'friend', 'open') then c.name end,
         case when l.level in ('self', 'friend', 'open') then p.created_at end,
         case when l.level in ('self', 'friend', 'open') then p.is_verified end,
         case when l.level in ('self', 'friend') then p.last_seen_at::date end,
         l.level = 'friend',
         case when l.level = 'self' or (l.level = 'friend' and public.kept_visible(p.id))
              then (select count(*)::int from public.swipes w
                    where w.user_id = p.id and w.direction = 'right') end,
         (select ph.path from public.profile_photos ph where ph.user_id = p.id),
         case when l.level in ('self', 'friend')
              then coalesce((select jsonb_object_agg(k.kind, k.value) from public.profile_links k
                             where k.user_id = p.id), '{}'::jsonb)
              else '{}'::jsonb end
  from l
  join public.profiles p on p.id = p_other
  left join public.cities c on c.id = p.city_id
  where l.level is not null;
$$;
revoke execute on function public.person_view(uuid, uuid) from public, anon, authenticated;

-- ------------------------------------------------------------ the table itself

-- May the caller read this row through the REST table path: their own, an admin, or a
-- confirmed friend both can still reach (the policy below). It says no more than the
-- policy itself shows, and the policy runs as the caller, so the browser roles call it.
create or replace function public.profile_row_open(other uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and other is not null
     and (other = auth.uid()
          or public.is_admin()
          or (public.is_linked(other)
              and not public.is_banned(auth.uid())
              and public.reachable(auth.uid(), other)));
$$;
revoke execute on function public.profile_row_open(uuid) from public;
grant execute on function public.profile_row_open(uuid) to anon, authenticated;

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select
  using (id = auth.uid() or public.profile_row_open(id));

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

-- The columns a REST read may name. Any other column, today's private ones and any added
-- later, is read by definer functions only. The UPDATE grant of 12 stays as it was.
revoke select on public.profiles from anon, authenticated;
grant select (id, handle, display_name, bio, about, city_id, created_at, is_verified, is_admin)
  on public.profiles to anon, authenticated;

-- ------------------------------------------------------------ your own

-- As in 12, definer now: the private columns of your own row are no longer open to you
-- through the table, only through here. friend_count counts the bonds that count (K4).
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
         (select count(*)::int from public.comments m
           where m.author_id = p.id and not m.is_hidden),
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

-- As in 12, with the name rule: a refused name answers 'name:<reason>' and nothing is
-- written. A name sent back as it is stored (or as it tidies to) counts as unchanged, so
-- a person whose name predates the rule can still save the rest of the page.
create or replace function public.profile_setup(
  p_handle       text,
  p_display_name text default null,
  p_city_slug    text default null,
  p_bio          text default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  handle_state text := public.handle_status(p_handle);
  city_uuid    uuid;
  stored       text;
  wanted       text := public.name_tidy(p_display_name);
  reason       text;
begin
  if auth.uid() is null then return 'signedout'; end if;
  if handle_state not in ('ok', 'yours') then return handle_state; end if;

  select p.display_name into stored from public.profiles p where p.id = auth.uid();
  if coalesce(wanted, '') = '' or wanted = stored or wanted = public.name_tidy(stored) then
    wanted := null;                        -- unchanged: the stored name stays as it is
  else
    reason := public.name_refusal(wanted);
    if reason is not null then return 'name:' || reason; end if;
  end if;

  if coalesce(btrim(p_city_slug), '') <> '' then
    select id into city_uuid from public.cities where slug = lower(btrim(p_city_slug));
    if city_uuid is null then return 'nocity'; end if;
  end if;

  update public.profiles set
    handle       = lower(btrim(p_handle)),
    display_name = coalesce(wanted, display_name),
    city_id      = coalesce(city_uuid, city_id),
    bio          = case when p_bio is null then bio
                        else nullif(btrim(p_bio), '') end,
    onboarded_at = coalesce(onboarded_at, now())
  where id = auth.uid();

  insert into public.profile_settings (user_id)
  values (auth.uid()) on conflict (user_id) do nothing;

  return 'ok';
end;
$$;
revoke execute on function public.profile_setup(text, text, text, text) from public, anon;
grant execute on function public.profile_setup(text, text, text, text) to authenticated;

-- ------------------------------------------------------------ the card of another

-- As in 107: the same columns, the same ceiling, signed-out callers still welcome (they
-- get no row). The fields come from person_view.
create or replace function public.profile_card(p_handle text)
returns table (
  handle        text,
  display_name  text,
  bio           text,
  city_name     text,
  created_at    timestamptz,
  last_seen_day date,
  is_friend     boolean,
  kept_count    int
)
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  perform public.read_rate('profile_card', 300);
  return query
  select v.handle, v.display_name, v.bio, v.city_name, v.created_at,
         v.last_seen_day, v.is_friend, v.kept_count
  from public.profiles p
  cross join lateral public.person_view(auth.uid(), p.id) v
  where p.handle = lower(btrim(p_handle))
    and v.level in ('self', 'friend', 'open');
end;
$$;
revoke execute on function public.profile_card(text) from public;
grant execute on function public.profile_card(text) to anon, authenticated;

-- Up to 30 cards in one call (a list of chats, a list of names): the rows profile_card
-- would give one by one, in the order asked, plus the handle and the face. Each handle
-- counts against the same hourly ceiling. Members only; a guest gets none.
create or replace function public.profile_cards(p_handles text[])
returns table (
  handle        text,
  display_name  text,
  bio           text,
  city_name     text,
  created_at    timestamptz,
  last_seen_day date,
  is_friend     boolean,
  kept_count    int,
  is_verified   boolean,
  photo         text
)
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me     uuid := public.assert_member();
  wanted text[];
  h      text;
begin
  if public.is_guest() then return; end if;
  wanted := array(
    select x.h from (
      select lower(btrim(regexp_replace(t, '^@', ''))) as h, min(o) as o
      from unnest(coalesce(p_handles, '{}'::text[])) with ordinality as u(t, o)
      where t is not null and btrim(t) <> ''
      group by 1
    ) x order by x.o limit 30);
  foreach h in array wanted loop
    perform public.read_rate('profile_card', 300);
  end loop;
  return query
  select v.handle, v.display_name, v.bio, v.city_name, v.created_at,
         v.last_seen_day, v.is_friend, v.kept_count, v.is_verified, v.photo
  from unnest(wanted) with ordinality as w(h, o)
  join public.profiles p on p.handle = w.h
  cross join lateral public.person_view(me, p.id) v
  where v.level in ('self', 'friend', 'open')
  order by w.o;
end;
$$;
revoke execute on function public.profile_cards(text[]) from public, anon;
grant execute on function public.profile_cards(text[]) to authenticated;

-- As in 29: about to whoever sees the card, links to yourself and confirmed friends.
create or replace function public.profile_extra(p_handle text default null)
returns table (about text, links jsonb)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  target uuid;
begin
  if auth.uid() is null then
    return;
  end if;
  if p_handle is null then
    target := auth.uid();
  else
    select p.id into target from public.profiles p
    where p.handle = lower(btrim(regexp_replace(p_handle, '^@', '')));
  end if;
  return query
    select v.about, v.links
    from public.person_view(auth.uid(), target) v
    where v.level in ('self', 'friend', 'open');
end;
$$;
revoke execute on function public.profile_extra(text) from public, anon;
grant execute on function public.profile_extra(text) to authenticated;

-- As in 115: the face of a card you may see, or of someone who asked you; else null.
create or replace function public.person_photo(p_handle text)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me    uuid := public.assert_member();
  found text;
begin
  if public.is_guest() then return null; end if;
  perform public.read_rate('person_photo', 300);
  select v.photo into found
  from public.profiles p
  cross join lateral public.person_view(me, p.id) v
  where p.handle = lower(btrim(p_handle))
    and v.level in ('self', 'friend', 'open', 'asker');
  return found;
end;
$$;
revoke execute on function public.person_photo(text) from public, anon;
grant execute on function public.person_photo(text) to authenticated;

-- ------------------------------------------------------------ finding people

-- A friend across a block or a ban does not count as a mutual friend (K4).
create or replace function public.people_mutual(other uuid)
returns int
language sql
stable
security definer
set search_path = public
as $$
  with mine as (
    select case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end as id
    from public.friendships f
    where f.status = 'accepted' and auth.uid() in (f.requester_id, f.addressee_id)
  ),
  theirs as (
    select case when f.requester_id = other then f.addressee_id else f.requester_id end as id
    from public.friendships f
    where f.status = 'accepted' and other in (f.requester_id, f.addressee_id)
  )
  select count(*)::int
  from mine join theirs using (id)
  where public.reachable(auth.uid(), mine.id)
    and public.reachable(other, mine.id);
$$;
revoke execute on function public.people_mutual(uuid) from public, anon;
grant execute on function public.people_mutual(uuid) to authenticated;

-- As in 25; an accepted bond across a block or a ban reads 'none' (K4).
create or replace function public.people_relation(other uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select case
              when f.status = 'accepted' and public.reachable(auth.uid(), other)
                   and not public.is_banned(auth.uid()) then 'friend'
              when f.status = 'accepted' then 'none'
              when f.requester_id = auth.uid() then 'outgoing'
              else 'incoming'
            end
     from public.friendships f
     where (f.requester_id = auth.uid() and f.addressee_id = other)
        or (f.addressee_id = auth.uid() and f.requester_id = other)
     limit 1),
    'none');
$$;
revoke execute on function public.people_relation(uuid) from public, anon;
grant execute on function public.people_relation(uuid) to authenticated;

-- As in 107: same columns, same order, same ceiling. A guest finds nobody (A-060); a term
-- must be 2 to 80 characters (A-056). The door is person_level, the fields person_view.
create or replace function public.people_search(p_query text, p_limit int default 12)
returns table (
  id            uuid,
  handle        text,
  display_name  text,
  city_name     text,
  mutual        int,
  relation      text
)
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me   uuid := public.assert_member();
  q    text := lower(btrim(regexp_replace(coalesce(p_query, ''), '^@', '')));
  safe text;
begin
  if public.is_guest() then return; end if;
  if length(q) < 2 or length(q) > 80 then
    return;
  end if;
  perform public.read_rate('people_search', 200);
  safe := replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_');
  return query
    with hits as (
      select p.id, p.handle, public.people_mutual(p.id) as mutual
      from public.profiles p
      where p.handle is not null
        and p.id <> me
        and (p.handle like safe || '%' or lower(coalesce(p.display_name, '')) like '%' || safe || '%')
        and public.person_level(me, p.id) in ('friend', 'open')
      order by (p.handle = q) desc,
               (p.handle like safe || '%') desc,
               3 desc,
               p.handle
      limit least(greatest(coalesce(p_limit, 12), 1), 20)
    )
    select v.id, v.handle, v.display_name, v.city_name, h.mutual, public.people_relation(h.id)
    from hits h
    cross join lateral public.person_view(me, h.id) v
    order by (h.handle = q) desc,
             (h.handle like safe || '%') desc,
             h.mutual desc,
             h.handle;
end;
$$;
revoke execute on function public.people_search(text, int) from public, anon;
grant execute on function public.people_search(text, int) to authenticated;

-- As in 108: same columns, same order. A guest gets no suggestions (A-060).
create or replace function public.people_suggested(p_limit int default 3)
returns table (
  id            uuid,
  handle        text,
  display_name  text,
  city_name     text,
  mutual        int,
  reason        text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := public.assert_member();
begin
  if public.is_guest() then return; end if;
  return query
  with mine as (
    select p.city_id from public.profiles p where p.id = me
  ),
  pool as (
    select p.id, p.handle,
           public.people_mutual(p.id) as mutual,
           (p.city_id is not null and p.city_id = (select city_id from mine)) as same_city
    from public.profiles p
    where p.handle is not null
      and p.id <> me
      and not public.has_any_link(p.id)
      and public.person_level(me, p.id) in ('friend', 'open')
    order by 3 desc, 4 desc, p.handle
    limit least(greatest(coalesce(p_limit, 3), 1), 12)
  )
  select v.id, v.handle, v.display_name, v.city_name, pool.mutual,
         case when pool.mutual > 0 then 'mutual' when pool.same_city then 'city' else 'new' end
  from pool
  cross join lateral public.person_view(me, pool.id) v
  order by pool.mutual desc, pool.same_city desc, pool.handle;
end;
$$;
revoke execute on function public.people_suggested(int) from public, anon;
grant execute on function public.people_suggested(int) to authenticated;

-- ------------------------------------------------------------ the lists under a profile

-- As in 38: yours, or a confirmed friend's. Every name on it passes the door for the
-- CALLER: who blocked you, who is closed, who hid themselves and is not your friend is
-- left out (B-036).
create or replace function public.person_people(p_handle text)
returns table (handle text, display_name text)
language sql
stable
security definer
set search_path = public
as $$
  with target as (
    select p.id from public.profiles p
    where p.handle = lower(btrim(p_handle))
      and public.person_level(auth.uid(), p.id) in ('self', 'friend')
  ),
  others as (
    select case when f.requester_id = t.id then f.addressee_id else f.requester_id end as id
    from public.friendships f, target t
    where f.status = 'accepted'
      and (f.requester_id = t.id or f.addressee_id = t.id)
      and public.reachable(t.id, case when f.requester_id = t.id then f.addressee_id else f.requester_id end)
  )
  select v.handle, v.display_name
  from others o
  cross join lateral public.person_view(auth.uid(), o.id) v
  where v.level in ('self', 'friend', 'open')
  order by coalesce(v.handle, v.display_name);
$$;
revoke execute on function public.person_people(text) from public, anon;
grant execute on function public.person_people(text) to authenticated;

-- As in 106: yours, or a confirmed friend's when they show it. The friend must pass the
-- door: blocked or closed, nothing.
create or replace function public.person_kept(p_handle text)
returns setof public.events_public
language sql
stable
security definer
set search_path = public
as $$
  select e.*
  from public.profiles p
  join public.swipes s on s.user_id = p.id and s.direction = 'right'
  join public.events_public e on e.id = s.event_id
  where p.handle = lower(btrim(p_handle))
    and (p.id = auth.uid()
         or (public.person_level(auth.uid(), p.id) = 'friend' and public.kept_visible(p.id)))
  order by s.created_at desc;
$$;
revoke execute on function public.person_kept(text) from public, anon;
grant execute on function public.person_kept(text) to authenticated;

-- As in 108, word for word, but the target passes the door: yours, or a confirmed friend
-- you can still reach.
create or replace function public.person_cards(p_handle text)
returns table (
  card_no     bigint,
  checked_at  timestamptz,
  freeze_at   timestamptz,
  frozen      boolean,
  slug        text,
  title       text,
  type_name   text,
  venue_name  text,
  city_name   text,
  starts_at   timestamptz,
  image_url   text,
  crew        text[],
  crew_more   int,
  who_count   int,
  post_count  int,
  q1_body     text,
  q1_who      text,
  q1_at       timestamptz,
  q2_body     text,
  q2_who      text,
  q2_at       timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  with target as (
    select p.id from public.profiles p
    where p.handle = lower(btrim(p_handle))
      and public.person_level(auth.uid(), p.id) in ('self', 'friend')
  ),
  mine as (
    select c.*, public.room_freeze_at(c.event_id) as freeze_at
    from public.checkins c
    where c.user_id = (select id from target)
      and (c.user_id = auth.uid() or c.show_friends)
  ),
  -- the rooms of those nights the caller was in too: only these open their lines and initials.
  -- The number of lines stays on every card: the card reads an open room with no lines
  -- as a night not begun, and the count says nothing of who wrote what.
  inside as (
    select m.event_id from mine m
    where exists (select 1 from public.checkins c where c.event_id = m.event_id and c.user_id = auth.uid())
  ),
  others as (
    select c.event_id,
           array_agg(lower(left(coalesce(p.display_name, p.handle, 's'), 1)) order by c.checked_at) as initials,
           count(*)::int as n
    from public.checkins c
    join public.profiles p on p.id = c.user_id
    where c.user_id <> (select id from target) and c.event_id in (select event_id from mine)
    group by c.event_id
  ),
  posts as (
    select r.event_id, r.body, lower(left(coalesce(p.display_name, p.handle, 's'), 1)) as who, r.created_at,
           row_number() over (partition by r.event_id order by r.created_at) as rn,
           count(*) over (partition by r.event_id)::int as total
    from public.room_posts r
    left join public.profiles p on p.id = r.user_id
    where r.event_id in (select event_id from mine)
  )
  select m.card_no, m.checked_at, m.freeze_at, now() >= m.freeze_at,
         e.slug, e.title, t.name, v.name, ci.name, e.starts_at, e.image_url,
         case when i.event_id is null then '{}' else coalesce(o.initials[1:4], '{}') end,
         case when i.event_id is null then 0 else greatest(coalesce(o.n, 0) - 4, 0) end,
         coalesce(o.n, 0) + 1,
         coalesce((select total from posts p where p.event_id = m.event_id limit 1), 0),
         (select body from posts p where p.event_id = i.event_id and rn = 1),
         (select who  from posts p where p.event_id = i.event_id and rn = 1),
         (select created_at from posts p where p.event_id = i.event_id and rn = 1),
         (select body from posts p where p.event_id = i.event_id and rn = 2),
         (select who  from posts p where p.event_id = i.event_id and rn = 2),
         (select created_at from posts p where p.event_id = i.event_id and rn = 2)
  from mine m
  join public.events e on e.id = m.event_id
  join public.event_types t on t.id = e.type_id
  join public.cities ci on ci.id = e.city_id
  left join public.venues v on v.id = e.venue_id
  left join others o on o.event_id = m.event_id
  left join inside i on i.event_id = m.event_id
  order by m.checked_at desc;
$$;
revoke execute on function public.person_cards(text) from public, anon;
grant execute on function public.person_cards(text) to authenticated;

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('122_person_card.sql', 'a1f5b6ada76861fe1b54925862aef84926522645a9b2398485f362a44811eafd');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('122_person_card.sql');
  end if;
end $$;
