-- afterhours — who a push reaches, what it says, and what it leaves behind (130, after 26 to 129)
--
-- The push of 26 and its later files, brought under the record of 129 and the rules of
-- the sister app (KULA), design K11. afterhours keeps what it already did better: three
-- languages, quiet hours, the daily cap, a switch per kind, the way a tap goes decided
-- by the server.
--
--   push_edges       the friends of a friend push leave out a pair a block stands
--                    between (the friendship row stays under a block, K4).
--   one sieve        push_enqueue asks notice_ok (129) for every row, whoever calls it: a
--                    closed, leaving or guest recipient gets nothing, and a push someone
--                    caused does not cross a block either way. push_send asks once more
--                    when the row goes out (a block or a ban since quiet hours began).
--                    The wave (26) did not ask at all; now it does, along the whole chain.
--   the sender       a row knows who caused it (push_outbox.actor_id); the name is read
--                    when the push is sent, and only if the reader can see that person
--                    (push_name of 129), else "someone" / "jemand" / "biri".
--                    push_name(uuid) — for the callers that still pass a name — is the
--                    display name first now, cleaned the same way.
--   one alert a run  a direct message buzzes once until the reader has read the thread
--                    (dm_seen moves the mark); a reply buzzes once until the reader has
--                    read the record of that night (129). The rest wait in the app.
--   no words         the lock screen never shows what a member wrote. The title of a
--                    spark goes too (G-036): "ada is starting something · grill · fri 20:00".
--                    The line of a venue (97, 110) stays the one exception. Title and body
--                    are cut at 150 and 300 characters; the payload carries the way in
--                    (url) and the kind, nothing else. A kind with no words gets a plain
--                    sentence and the home screen instead of an empty push.
--   never in the way a push that fails (a bad row, a full table, a broken trigger)
--                    is dropped with a warning: the request, the keep, the comment, the
--                    message that caused it stays (G-052). push_enqueue swallows its own
--                    errors; the triggers below swallow theirs.
--   records          the triggers write the records of 129 beside the pushes, and the
--                    push hangs on its record (push_outbox.notification_id): a record
--                    that goes takes its unsent push.
--   the phones       a guest session cannot register a phone (and loses the ones it
--                    had); ten phones a person at most, the oldest makes room.
--   push_enabled     one switch for all pushes of a person (profile_settings), on unless
--                    turned off; the switches per kind stay as they are.
--   a deletion       a person who deletes the account leaves no row, no id and no name
--                    in anyone's queue or records (push_forget_person, design K7).
--
-- Not here: the time to live and priority of a push (the field names of the Expo
-- service are not verified), the archive of a conversation (dm_send of 125 asks it).

-- ------------------------------------------------------------ the columns

alter table public.push_outbox add column if not exists actor_id uuid references public.profiles on delete cascade;
alter table public.push_outbox add column if not exists notification_id bigint references public.notifications on delete cascade;
create index if not exists push_outbox_actor_idx on public.push_outbox (actor_id) where actor_id is not null;
create index if not exists push_outbox_notice_idx on public.push_outbox (notification_id) where notification_id is not null;

alter table public.profile_settings add column if not exists push_enabled boolean not null default true;

-- guests hold no phone (a session from before this file)
delete from public.push_tokens k using auth.users u where u.id = k.user_id and u.is_anonymous;
-- ten phones a person at most
delete from public.push_tokens k
 where k.token in (select x.token from (
         select t.token, row_number() over (partition by t.user_id order by t.updated_at desc, t.token) as r
         from public.push_tokens t) x where x.r > 10);

-- ------------------------------------------------------------ friends, for a push (26)

-- That of 26, without the pairs a block stands between: a block keeps the friendship row
-- (design K4), and the friend pushes (match, friend_live, the digest count, the wave)
-- read their friends here. The sieve would stop most of them anyway; the digest counts.
create or replace view public.push_edges
with (security_invoker = true) as
  select requester_id as who, addressee_id as friend from public.friendships
   where status = 'accepted' and public.reachable(requester_id, addressee_id) and public.reachable(addressee_id, requester_id)
  union all
  select addressee_id, requester_id from public.friendships
   where status = 'accepted' and public.reachable(requester_id, addressee_id) and public.reachable(addressee_id, requester_id);
revoke all on public.push_edges from anon, authenticated;

-- ------------------------------------------------------------ the phones (26)

-- That of 26, with two doors: a guest session is refused, and the eleventh phone of a
-- person pushes the oldest out.
create or replace function public.push_register(p_token text, p_platform text, p_lang text default 'en', p_tz text default null)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  zone text := 'Europe/Berlin';
  me   uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  if public.is_guest() then
    raise exception 'sign up first' using errcode = '42501';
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

-- ------------------------------------------------------------ the switches (97)

-- That of 97, under the one switch for everything.
create or replace function public.push_wants(p_user uuid, p_kind text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select s.push_enabled from public.profile_settings s where s.user_id = p_user), true)
     and coalesce((
    select case
             when p_kind = 'friend_request'  then s.notify_requests
             when p_kind = 'friend_accepted' then s.notify_accepts
             when p_kind = 'match'           then s.notify_matches
             when p_kind = 'friend_live'     then s.notify_live
             when p_kind in ('night_soon', 'night_changed', 'venue') then s.notify_nights
             when p_kind in ('room_open', 'room_closing', 'room_message') then s.notify_rooms
             when p_kind = 'reply'           then s.notify_replies
             when p_kind = 'digest'          then s.notify_digest
             when p_kind = 'dj_live'         then s.notify_djs
             when p_kind = 'wave'            then s.notify_waves
             when p_kind in ('spark', 'spark_in', 'spark_off', 'spark_changed') then s.notify_sparks
             when p_kind like 'group\_%' then s.notify_groups
             when p_kind in ('post', 'post_like', 'post_comment') then false
             when p_kind = 'dm'              then s.notify_dms
           end
    from public.profile_settings s where s.user_id = p_user), true);
$$;
revoke execute on function public.push_wants(uuid, text) from public, anon, authenticated;

-- ------------------------------------------------------------ names (26)

-- For the callers that still pass a name of their own: the display name first now (as
-- KULA), else the handle, cleaned; never empty.
create or replace function public.push_name(p_user uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select coalesce(public.push_clean_name(p.display_name), public.push_clean_name(p.handle))
                   from public.profiles p where p.id = p_user), 'someone');
$$;
revoke execute on function public.push_name(uuid) from public, anon, authenticated;

-- p_data with the name the reader may see, or without one.
create or replace function public.push_named(p_user uuid, p_actor uuid, p_data jsonb)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when n is null then coalesce(p_data, '{}'::jsonb) - 'name'
              else coalesce(p_data, '{}'::jsonb) || jsonb_build_object('name', n) end
  from (select public.push_name(p_user, p_actor) as n) x;
$$;
revoke execute on function public.push_named(uuid, uuid, jsonb) from public, anon, authenticated;

-- ------------------------------------------------------------ the queue (48)

-- The whole way into the queue: the sieve, the switches, the daily cap, quiet hours
-- (that of 48). A direct message is from the other side of its thread and buzzes once
-- until the reader has read that thread. Never raises: a push is a courtesy.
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

-- The four-argument form every older caller uses (and asks for by name): the same way,
-- with nobody named as the cause.
create or replace function public.push_enqueue(p_user uuid, p_kind text, p_key text, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.push_enqueue(p_user, p_kind, p_key, p_data, null::uuid, null::bigint);
end;
$$;
revoke execute on function public.push_enqueue(uuid, text, text, jsonb) from public, anon, authenticated;

-- ------------------------------------------------------------ the words (114)

-- That of 114, with three changes: a spark says its kind, never its title (G-036); a
-- name the reader may not see becomes "someone" in the language of the phone; a kind
-- with no words says something plain instead of nothing (G-005).
create or replace function public.push_text(p_kind text, p_lang text, p_data jsonb)
returns table (title text, body text)
language plpgsql
immutable
as $$
declare
  pair record;
  lng  text := case when p_lang in ('en', 'de', 'tr') then p_lang else 'en' end;
  d    jsonb := coalesce(p_data, '{}'::jsonb) - 'text';
begin
  -- the title of a spark is the word of a member
  if p_kind like 'spark%' then
    d := d - 'title';
  end if;

  select x.title, x.body into title, body
  from (values
    ('friend_request',  'en', 'friend request',                '{name} wants to add you'),
    ('friend_request',  'de', 'freundschaftsanfrage',          '{name} möchte dich hinzufügen'),
    ('friend_request',  'tr', 'arkadaşlık isteği',             '{name} seni eklemek istiyor'),
    ('friend_accepted', 'en', 'you are friends now',           '{name} accepted your request'),
    ('friend_accepted', 'de', 'ihr seid jetzt freunde',        '{name} hat deine anfrage angenommen'),
    ('friend_accepted', 'tr', 'artık arkadaşsınız',            '{name} isteğini kabul etti'),
    ('match',           'en', '{name} is going too',           '{title}'),
    ('match',           'de', '{name} geht auch hin',          '{title}'),
    ('match',           'tr', '{name} de gidiyor',             '{title}'),
    ('friend_live',     'en', '{name} is out now',             '{title}'),
    ('friend_live',     'de', '{name} ist gerade unterwegs',   '{title}'),
    ('friend_live',     'tr', '{name} şu an dışarıda',         '{title}'),
    ('night_soon',      'en', 'tonight · {time}',              '{title}'),
    ('night_soon',      'de', 'heute nacht · {time}',          '{title}'),
    ('night_soon',      'tr', 'bu gece · {time}',              '{title}'),
    ('room_open',       'en', 'your room is open',             '{title} · 48 hours to write'),
    ('room_open',       'de', 'dein raum ist offen',           '{title} · 48 stunden zum schreiben'),
    ('room_open',       'tr', 'odan açık',                     '{title} · 48 saat yazabilirsin'),
    ('room_closing',    'en', 'your room closes soon',         '{title} · the last two hours'),
    ('room_closing',    'de', 'dein raum schließt bald',       '{title} · die letzten zwei stunden'),
    ('room_closing',    'tr', 'odan birazdan kapanıyor',       '{title} · son iki saat'),
    ('room_message',    'en', '{name} in {title}',             'a new line in your room'),
    ('room_message',    'de', '{name} in {title}',             'eine neue zeile in deinem raum'),
    ('room_message',    'tr', '{title} · {name}',              'odanda yeni bir satır'),
    ('reply',           'en', '{name} replied',                'a new reply'),
    ('reply',           'de', '{name} hat geantwortet',        'eine neue antwort'),
    ('reply',           'tr', '{name} cevap verdi',            'yeni bir cevap'),
    ('digest',          'en', 'this weekend in {city}',        '{n} nights · {friends} kept by friends'),
    ('digest',          'de', 'dieses wochenende in {city}',   '{n} nächte · {friends} von freunden behalten'),
    ('digest',          'tr', 'bu hafta sonu {city}',          '{n} gece · {friends} tanesini arkadaşların sakladı'),
    ('dj_live',         'en', '{name} plays soon',             '{where} · {time}'),
    ('dj_live',         'de', '{name} legt bald auf',          '{where} · {time}'),
    ('dj_live',         'tr', '{name} birazdan çalıyor',       '{where} · {time}'),
    ('wave',            'en', '2nd wave',                      'a friend of {via} kept {title}'),
    ('wave',            'de', '2. welle',                      'ein freund von {via} hat {title} behalten'),
    ('wave',            'tr', '2. dalga',                      '{via} üzerinden biri {title} gecesini sakladı'),
    -- a spark: who, what kind, when — never the title its host wrote (G-036)
    ('spark',           'en', '{name} is starting something',  '{what} · {when}'),
    ('spark',           'de', '{name} startet etwas',          '{what} · {when}'),
    ('spark',           'tr', '{name} bir şey başlatıyor',     '{what} · {when}'),
    ('spark_in',        'en', '{name} is in',                  'your spark · {what}'),
    ('spark_in',        'de', '{name} ist dabei',              'dein spark · {what}'),
    ('spark_in',        'tr', '{name} geliyor',                'spark''ın · {what}'),
    ('group_ask',       'en', '{group}',                       '{name} invites you · say yes or no in groups'),
    ('group_ask',       'de', '{group}',                       '{name} lädt dich ein · ja oder nein unter gruppen'),
    ('group_ask',       'tr', '{group}',                       '{name} seni davet ediyor · gruplarda evet ya da hayır de'),
    ('group_added',     'en', 'you are in {group}',            '{name} added you · swipe nights together'),
    ('group_added',     'de', 'du bist in {group}',            '{name} hat dich hinzugefügt · wischt zusammen'),
    ('group_added',     'tr', '{group} grubundasın',           '{name} seni ekledi · birlikte gece seçin'),
    ('group_joined',    'en', '{group}',                       '{name} joined'),
    ('group_joined',    'de', '{group}',                       '{name} ist dazugekommen'),
    ('group_joined',    'tr', '{group}',                       '{name} gruba katıldı'),
    ('group_match',     'en', '{group} · everyone is in',      '{title}'),
    ('group_match',     'de', '{group} · alle sind dabei',     '{title}'),
    ('group_match',     'tr', '{group} · herkes var',          '{title}'),
    ('group_round',     'en', '{group} · vote',                '{name} put {title} to a vote'),
    ('group_round',     'de', '{group} · abstimmung',          '{name} lässt abstimmen: {title}'),
    ('group_round',     'tr', '{group} · oylama',              '{name} oylamaya sundu: {title}'),
    ('group_won',       'en', '{group} · the vote is in',      '{title}'),
    ('group_won',       'de', '{group} · abgestimmt',          '{title}'),
    ('group_won',       'tr', '{group} · oylama bitti',        '{title}'),
    ('group_plan',      'en', '{group} · the plan',            '{name}: {title}'),
    ('group_plan',      'de', '{group} · der plan',            '{name}: {title}'),
    ('group_plan',      'tr', '{group} · plan',                '{name}: {title}'),
    ('group_message',   'en', '{group} · {name}',              'a new message'),
    ('group_message',   'de', '{group} · {name}',              'eine neue nachricht'),
    ('group_message',   'tr', '{group} · {name}',              'yeni bir mesaj'),
    ('group_live',      'en', '{group} · live now',            '{name} wants to swipe together, now'),
    ('group_live',      'de', '{group} · gerade live',         '{name} will jetzt zusammen wischen'),
    ('group_live',      'tr', '{group} · şimdi canlı',         '{name} şimdi birlikte kaydırmak istiyor'),
    ('group_ticket',    'en', '{group} · tomorrow',            'you are in for {title} but have no ticket yet'),
    ('group_ticket',    'de', '{group} · morgen',              'du bist bei {title} dabei, hast aber noch kein ticket'),
    ('group_ticket',    'tr', '{group} · yarın',               '{title} için geliyorsun ama henüz biletin yok'),
    ('post',            'en', '{name} posted',                 'a new post'),
    ('post',            'de', '{name} hat gepostet',           'ein neuer post'),
    ('post',            'tr', '{name} paylaştı',               'yeni bir gönderi'),
    ('post_like',       'en', '{name} likes your post',        'open yours to see it'),
    ('post_like',       'de', '{name} gefällt dein post',      'in yours ansehen'),
    ('post_like',       'tr', '{name} gönderini beğendi',      'yours sekmesinde'),
    ('post_comment',    'en', '{name} commented',              'a new comment'),
    ('post_comment',    'de', '{name} hat kommentiert',        'ein neuer kommentar'),
    ('post_comment',    'tr', '{name} yorum yaptı',            'yeni bir yorum'),
    -- 59_dms.sql: a direct message; the name, never the words
    ('dm',              'en', '{name}',                        'a new message'),
    ('dm',              'de', '{name}',                        'eine neue nachricht'),
    ('dm',              'tr', '{name}',                        'yeni bir mesaj'),
    ('staff',           'en', 'the panel',                     '{n} waiting: reports, nights sent in, dj pages'),
    ('staff',           'de', 'das panel',                     '{n} warten: meldungen, eingesandte nächte, dj-seiten'),
    ('staff',           'tr', 'panel',                         '{n} iş bekliyor: şikayetler, gönderilen geceler, dj sayfaları'),
    -- 72_night_changed.sql: a night you kept, answered or hold a ticket for
    ('night_changed',   'en', '{title}',                       '{what}'),
    ('night_changed',   'de', '{title}',                       '{what}'),
    ('night_changed',   'tr', '{title}',                       '{what}'),
    -- 75_spark_off.sql: a spark you said in to was taken back by its host
    ('spark_off',       'en', '{name} took it back',            'a spark you were in on'),
    ('spark_off',       'de', '{name} hat es abgesagt',         'ein spark, bei dem du dabei warst'),
    ('spark_off',       'tr', '{name} iptal etti',              'katıldığın bir spark'),
    -- 96_spark_edit.sql: a spark you said in to was changed by its host
    ('spark_changed',   'en', 'a spark you are in on',          '{name} changed it · {what}'),
    ('spark_changed',   'de', 'ein spark, bei dem du dabei bist', '{name} hat es geändert · {what}'),
    ('spark_changed',   'tr', 'katıldığın bir spark',           '{name} değiştirdi · {what}'),
    -- 97_venue_desk.sql: a word from a room you keep nights at (the own line of the manager)
    ('venue',           'en', '{venue}',                        '{line}'),
    ('venue',           'de', '{venue}',                        '{line}'),
    ('venue',           'tr', '{venue}',                        '{line}')
  ) as x(kind, lang, title, body)
  where x.kind = p_kind and x.lang = lng;

  -- a kind without words: something plain, never an empty push
  if title is null then
    title := 'afterhours';
    body  := case lng when 'de' then 'etwas neues für dich' when 'tr' then 'senin için yeni bir şey'
                       else 'something new for you' end;
  end if;

  -- The words of a member never reach a lock screen (the decision of owner, 11.10.2026): what the
  -- triggers still pass as text is dropped here, whatever the caller.
  for pair in select * from jsonb_each_text(d) loop
    title := replace(title, '{' || pair.key || '}', coalesce(pair.value, ''));
    body  := replace(body,  '{' || pair.key || '}', coalesce(pair.value, ''));
  end loop;

  -- nobody the reader may see: "someone", in the language of the phone
  title := replace(replace(title, '{name}', case lng when 'de' then 'jemand' when 'tr' then 'biri' else 'someone' end),
                   '{via}', case lng when 'de' then 'jemandem' when 'tr' then 'birisi' else 'someone' end);
  body  := replace(replace(body,  '{name}', case lng when 'de' then 'jemand' when 'tr' then 'biri' else 'someone' end),
                   '{via}', case lng when 'de' then 'jemandem' when 'tr' then 'birisi' else 'someone' end);
  -- whatever is still missing leaves no braces behind
  title := btrim(regexp_replace(regexp_replace(title, '\{[a-z_]+\}', '', 'g'), '^( · )+|( · )+$', '', 'g'));
  body  := btrim(regexp_replace(regexp_replace(body,  '\{[a-z_]+\}', '', 'g'), '^( · )+|( · )+$', '', 'g'));
  return next;
end;
$$;

-- ------------------------------------------------------------ delivery (26)

-- That of 26: one request per row, one message per phone. Now the sieve asks again at
-- this moment, the name is read now and only if the reader may see the sender, title and
-- body are cut, and the payload carries the way in and the kind only.
create or replace function public.push_send(p_id bigint)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  item      public.push_outbox;
  messages  jsonb;
  phones    text[];
  request   bigint;
  d         jsonb;
  actor     uuid;
  via       text;
  url       text;
begin
  if to_regnamespace('net') is null then
    return false;
  end if;
  select * into item from public.push_outbox where id = p_id and sent_at is null;
  if not found then
    return false;
  end if;

  actor := coalesce((select n.actor_id from public.notifications n where n.id = item.notification_id), item.actor_id);
  -- a block, a ban or a closed account since the row was queued: it does not go
  if not public.notice_ok(item.user_id, actor) then
    update public.push_outbox set sent_at = now(), checked = true where id = p_id;
    return false;
  end if;

  d := coalesce(item.data, '{}'::jsonb);
  if actor is not null then
    d := public.push_named(item.user_id, actor, d);
  end if;
  if d ? 'via_id' then
    begin
      via := public.push_name(item.user_id, (d ->> 'via_id')::uuid);
    exception when others then
      via := null;
    end;
    d := case when via is null then d - 'via_id' - 'via' else (d - 'via_id') || jsonb_build_object('via', via) end;
  end if;
  url := case when d ->> 'url' like '/%' and d ->> 'url' not like '//%' then d ->> 'url' else '/' end;

  select jsonb_agg(jsonb_build_object(
           'to', k.token, 'title', left(x.title, 150), 'body', left(x.body, 300), 'sound', 'default',
           'channelId', 'default', 'data', jsonb_build_object('url', url, 'kind', item.kind)) order by k.token),
         array_agg(k.token order by k.token)
    into messages, phones
  from public.push_tokens k
  cross join lateral public.push_text(item.kind, k.lang, d) x
  where k.user_id = item.user_id;

  if messages is not null then
    -- the endpoint path contains two dashes, spelled out so no tool reads them as a comment
    execute 'select net.http_post(url := $1, body := $2, headers := $3)'
      into request
      using 'https://exp.host/' || repeat('-', 2) || '/api/v2/push/send', messages,
            '{"Content-Type": "application/json", "Accept": "application/json"}'::jsonb;
  end if;
  update public.push_outbox set sent_at = now(), request_id = request, tokens = phones where id = p_id;
  return messages is not null;
end;
$$;
revoke execute on function public.push_send(bigint) from public, anon, authenticated;

-- ------------------------------------------------------------ friends (26)

-- A request arrives, or one is accepted: a record and a push. The record of the request
-- is read once it is accepted.
create or replace function public.push_on_friendship()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  nid bigint;
  k   text;
begin
  if tg_op = 'INSERT' and new.status = 'pending' then
    k := format('request:%s:%s:%s', new.requester_id, new.addressee_id, current_date);
    begin
      nid := public.notice_put(new.addressee_id, new.requester_id, 'friend_request', k, 'person', new.requester_id::text);
    exception when others then
      raise warning 'notice skipped: %', sqlerrm;
      nid := null;
    end;
    perform public.push_enqueue(new.addressee_id, 'friend_request', k,
      public.push_named(new.addressee_id, new.requester_id, jsonb_build_object('url', '/friend/' || new.requester_id)),
      new.requester_id, nid);
  elsif tg_op = 'UPDATE' and old.status = 'pending' and new.status = 'accepted' then
    k := format('accepted:%s:%s', new.requester_id, new.addressee_id);
    begin
      nid := public.notice_put(new.requester_id, new.addressee_id, 'friend_accepted', k, 'person', new.addressee_id::text);
      update public.notifications set read_at = now()
       where user_id = new.addressee_id and kind = 'friend_request' and actor_id = new.requester_id and read_at is null;
    exception when others then
      raise warning 'notice skipped: %', sqlerrm;
      nid := null;
    end;
    perform public.push_enqueue(new.requester_id, 'friend_accepted', k,
      public.push_named(new.requester_id, new.addressee_id, jsonb_build_object('url', '/friend/' || new.addressee_id)),
      new.addressee_id, nid);
  end if;
  return new;
exception when others then
  raise warning 'push skipped: %', sqlerrm;
  return new;
end;
$$;

-- A keep (26). Friends who kept the same night: a record and a push (match). Friends of
-- friends in the city of the night: a push once a week, without the name of who kept it
-- (wave) — now only along a chain with no block in it, and not to someone either end has
-- blocked.
create or replace function public.push_on_swipe()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  night record;
  them  record;
  nid   bigint;
begin
  if new.direction <> 'right' or (tg_op = 'UPDATE' and old.direction = 'right') then
    return new;
  end if;
  if not public.kept_visible(new.user_id) then
    return new;
  end if;
  select e.id, e.title, e.slug, e.city_id into night from public.events e where e.id = new.event_id;

  for them in
    select w.user_id
    from public.swipes w
    join public.push_edges f on f.who = new.user_id and f.friend = w.user_id
    where w.event_id = new.event_id and w.direction = 'right'
  loop
    begin
      nid := public.notice_put(them.user_id, new.user_id, 'match',
        format('match:%s:%s:%s', them.user_id, new.user_id, new.event_id), 'night', new.event_id::text,
        '{}'::jsonb, new.event_id);
    exception when others then
      raise warning 'notice skipped: %', sqlerrm;
      nid := null;
    end;
    perform public.push_enqueue(them.user_id, 'match',
      format('match:%s:%s:%s', them.user_id, new.user_id, new.event_id),
      public.push_named(them.user_id, new.user_id, jsonb_build_object('title', night.title, 'url', '/night/' || night.slug)),
      new.user_id, nid);
  end loop;

  for them in
    select distinct on (second.friend) second.friend as user_id, first.friend as via_id
    from public.push_edges first
    join public.push_edges second on second.who = first.friend
    join public.profiles p on p.id = second.friend
    where first.who = new.user_id
      and second.friend <> new.user_id
      and p.city_id = night.city_id
      -- the friend in the middle is named: not someone who keeps their keeps closed
      and public.kept_visible(first.friend)
      -- no block anywhere along the chain (K4: a block leaves the friendship row in place)
      and public.reachable(new.user_id, first.friend)
      and public.reachable(second.friend, first.friend)
      and not exists (select 1 from public.push_edges d where d.who = new.user_id and d.friend = second.friend)
    order by second.friend, first.friend
  loop
    perform public.push_enqueue(them.user_id, 'wave',
      format('wave:%s:%s', them.user_id, to_char(now(), 'IYYY-IW')),
      jsonb_build_object('via', coalesce(public.push_name(them.user_id, them.via_id), 'someone'),
                         'via_id', them.via_id, 'title', night.title, 'url', '/night/' || night.slug),
      new.user_id, null::bigint);
  end loop;
  return new;
exception when others then
  raise warning 'push skipped: %', sqlerrm;
  return new;
end;
$$;

-- "I am in" (69): the same record as a keep (one per friend, person and night), its own push.
create or replace function public.push_on_rsvp()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  night record;
  them  record;
  nid   bigint;
begin
  if new.answer <> 'in' or (tg_op = 'UPDATE' and old.answer = 'in') then
    return new;
  end if;
  if not public.kept_visible(new.user_id) then
    return new;
  end if;
  select e.title, e.slug into night from public.events e where e.id = new.event_id;

  for them in
    select distinct f.friend as user_id
    from public.push_edges f
    where f.who = new.user_id
      and (exists (select 1 from public.swipes w where w.user_id = f.friend and w.event_id = new.event_id and w.direction = 'right')
        or exists (select 1 from public.rsvps r where r.user_id = f.friend and r.event_id = new.event_id and r.answer = 'in'))
  loop
    begin
      nid := public.notice_put(them.user_id, new.user_id, 'match',
        format('match:%s:%s:%s', them.user_id, new.user_id, new.event_id), 'night', new.event_id::text,
        '{}'::jsonb, new.event_id);
    exception when others then
      raise warning 'notice skipped: %', sqlerrm;
      nid := null;
    end;
    perform public.push_enqueue(them.user_id, 'match',
      format('rsvp:%s:%s:%s', them.user_id, new.user_id, new.event_id),
      public.push_named(them.user_id, new.user_id, jsonb_build_object('title', night.title, 'url', '/night/' || night.slug)),
      new.user_id, nid);
  end loop;
  return new;
exception when others then
  raise warning 'push skipped: %', sqlerrm;
  return new;
end;
$$;
revoke execute on function public.push_on_rsvp() from public, anon, authenticated;

-- ------------------------------------------------------------ nights and rooms (88, 109)

-- A check-in (88): your room is open; friends hear you are out (when shared and live).
create or replace function public.push_on_checkin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  night  record;
  friend uuid;
begin
  select e.title, e.slug, v.name as venue
    into night
  from public.events e left join public.venues v on v.id = e.venue_id
  where e.id = new.event_id;

  perform public.push_enqueue(new.user_id, 'room_open', format('room_open:%s', new.id),
    jsonb_build_object('title', night.title, 'url', '/room/' || night.slug));

  if new.show_friends and new.live then
    for friend in select f.friend from public.push_edges f where f.who = new.user_id loop
      perform public.push_enqueue(friend, 'friend_live',
        format('live:%s:%s', friend, new.id),
        public.push_named(friend, new.user_id,
          jsonb_build_object('title', coalesce(night.venue || ' · ', '') || night.title, 'url', '/night/' || night.slug)),
        new.user_id, null::bigint);
    end loop;
  end if;
  return new;
exception when others then
  raise warning 'push skipped: %', sqlerrm;
  return new;
end;
$$;

-- A line in a room (109): everyone else checked in hears it, at most once per half hour
-- per room; the sieve keeps it from crossing a block.
create or replace function public.push_on_room_post()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  night record;
  them  uuid;
begin
  select e.title, e.slug into night from public.events e where e.id = new.event_id;
  for them in
    select c.user_id from public.checkins c
    where c.event_id = new.event_id and c.user_id is distinct from new.user_id
  loop
    perform public.push_enqueue(them, 'room_message',
      format('room:%s:%s:%s', them, new.event_id, floor(extract(epoch from new.created_at) / 1800)),
      public.push_named(them, new.user_id, jsonb_build_object('title', night.title, 'url', '/room/' || night.slug)),
      new.user_id, null::bigint);
  end loop;
  return new;
exception when others then
  raise warning 'push skipped: %', sqlerrm;
  return new;
end;
$$;

-- A reply to your comment (109). One record per night until you read it: the first reply
-- writes it and buzzes, later ones only count up (who, which). Writing on that night
-- yourself counts as having caught up. The sieve keeps it from crossing a block.
create or replace function public.push_on_comment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  parent uuid;
  night  record;
  run    record;
  nid    bigint;
begin
  -- the writer has caught up with the replies on this night
  if new.author_id is not null then
    begin
      update public.notifications set read_at = now()
       where user_id = new.author_id and kind = 'reply' and event_id = new.event_id and read_at is null;
    exception when others then
      raise warning 'notice skipped: %', sqlerrm;
    end;
  end if;

  if new.parent_id is null or new.is_hidden then
    return new;
  end if;
  select c.author_id into parent from public.comments c where c.id = new.parent_id;
  if parent is null or parent is not distinct from new.author_id then
    return new;
  end if;
  if not public.notice_ok(parent, new.author_id) then
    return new;
  end if;
  select e.title, e.slug into night from public.events e where e.id = new.event_id;

  begin
    select n.id, n.data into run from public.notifications n
     where n.user_id = parent and n.kind = 'reply' and n.event_id = new.event_id and n.read_at is null
     order by n.id desc limit 1
     for update;
    if run.id is not null then
      -- a run is open: count it in, no second buzz
      update public.notifications
         set data = run.data || jsonb_build_object(
                      'c', coalesce(run.data -> 'c', '[]'::jsonb) || to_jsonb(new.id::text),
                      'a', coalesce(run.data -> 'a', '[]'::jsonb) || coalesce(to_jsonb(new.author_id::text), 'null'::jsonb),
                      'n', coalesce((run.data ->> 'n')::int, 0) + 1),
             actor_id = new.author_id, comment_id = new.id, created_at = now()
       where id = run.id;
      return new;
    end if;
    nid := public.notice_put(parent, new.author_id, 'reply', format('reply:%s', new.id), 'night', new.event_id::text,
      jsonb_build_object('n', 1, 'c', jsonb_build_array(new.id::text),
                         'a', jsonb_build_array(coalesce(to_jsonb(new.author_id::text), 'null'::jsonb))),
      new.event_id, null, new.id);
  exception when others then
    raise warning 'notice skipped: %', sqlerrm;
    nid := null;
  end;
  perform public.push_enqueue(parent, 'reply', format('reply:%s', new.id),
    case when new.author_id is not null
         then public.push_named(parent, new.author_id, jsonb_build_object('title', night.title, 'url', '/night/' || night.slug))
         else jsonb_build_object('title', night.title, 'url', '/night/' || night.slug) end,
    new.author_id, nid);
  return new;
exception when others then
  raise warning 'push skipped: %', sqlerrm;
  return new;
end;
$$;

-- A night that was cancelled, postponed or moved (72): a record and a push to everyone
-- on it.
create or replace function public.push_on_night_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  what text;
  them record;
  nid  bigint;
  k    text;
begin
  if new.status in ('cancelled', 'postponed') and old.status is distinct from new.status then
    what := new.status;
  elsif new.starts_at is distinct from old.starts_at and not new.starts_at_estimated
        and old.starts_at is not null and new.starts_at is not null
        and new.starts_at > now() then
    what := 'moved';
  else
    return new;
  end if;
  for them in
    select distinct u.user_id from (
      select w.user_id from public.swipes w where w.event_id = new.id and w.direction = 'right'
      union select r.user_id from public.rsvps r where r.event_id = new.id and r.answer = 'in'
      union select t.user_id from public.tickets t where t.event_id = new.id and t.answer = 'got'
    ) u
  loop
    k := format('night_changed:%s:%s:%s:%s', them.user_id, new.id, what, to_char(new.starts_at, 'YYYY-MM-DD-HH24MI'));
    begin
      nid := public.notice_put(them.user_id, null, 'night_changed', k, 'night', new.id::text,
        jsonb_build_object('what', what), new.id);
    exception when others then
      raise warning 'notice skipped: %', sqlerrm;
      nid := null;
    end;
    perform public.push_enqueue(them.user_id, 'night_changed', k,
      jsonb_build_object(
        'title', new.title,
        'what',  public.night_change_words(what, (select coalesce(nullif(s.locale, ''), 'en') from public.profile_settings s where s.user_id = them.user_id), public.push_when(them.user_id, new.starts_at)),
        'url',   '/night/' || new.slug),
      null::uuid, nid);
  end loop;
  return new;
exception when others then
  raise warning 'push skipped: %', sqlerrm;
  return new;
end;
$$;
revoke execute on function public.push_on_night_change() from public, anon, authenticated;

-- ------------------------------------------------------------ sparks (34)

-- A spark reaches a person: a record, and a push saying who, what kind and when — not
-- the title (G-036). The 2nd and 3rd wave share the daily ten of the discovery kinds;
-- the record lands either way.
create or replace function public.push_spark_to(p_user uuid, p_spark public.sparks, p_wave int)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  nid bigint;
  k   text := format('spark:%s:%s', p_spark.id, p_user);
begin
  if p_user = p_spark.host_id then
    return;
  end if;
  begin
    nid := public.notice_put(p_user, p_spark.host_id, 'spark', k, 'spark', p_spark.id::text,
      jsonb_build_object('what', p_spark.kind), null, p_spark.id);
  exception when others then
    raise warning 'notice skipped: %', sqlerrm;
    nid := null;
  end;
  if coalesce(p_wave, 1) > 1
     and (select count(*) from public.push_outbox o
          where o.user_id = p_user and o.created_at > now() - interval '1 day'
            and o.kind in ('room_message', 'digest', 'dj_live', 'wave', 'spark')) >= 10 then
    return;
  end if;
  perform public.push_enqueue(p_user, 'spark', k,
    public.push_named(p_user, p_spark.host_id, jsonb_build_object(
      'what',  p_spark.kind,
      'when',  public.push_when(p_user, p_spark.starts_at),
      'url',   format('/spark/%s?invite=%s', p_spark.kind, p_spark.id))),
    p_spark.host_id, nid);
end;
$$;
revoke execute on function public.push_spark_to(uuid, public.sparks, int) from public, anon, authenticated;

-- An invite row (34): ticked by name → "spark"; an answer turning to "in" → the host
-- hears it (a record and a push, without the title).
create or replace function public.push_on_spark_invite()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  s   public.sparks;
  nid bigint;
  k   text;
begin
  select * into s from public.sparks where id = new.spark_id;
  if not found then
    return new;
  end if;
  if tg_op = 'INSERT' and new.answer = 'waiting' then
    perform public.push_spark_to(new.user_id, s, 1);
  end if;
  if new.answer = 'in' and (tg_op = 'INSERT' or old.answer is distinct from 'in') then
    k := format('spark_in:%s:%s', s.id, new.user_id);
    begin
      nid := public.notice_put(s.host_id, new.user_id, 'spark_in', k, 'spark', s.id::text,
        jsonb_build_object('what', s.kind), null, s.id);
    exception when others then
      raise warning 'notice skipped: %', sqlerrm;
      nid := null;
    end;
    perform public.push_enqueue(s.host_id, 'spark_in', k,
      public.push_named(s.host_id, new.user_id, jsonb_build_object('what', s.kind, 'url', '/account')),
      new.user_id, nid);
  end if;
  return new;
exception when others then
  raise warning 'spark push skipped: %', sqlerrm;
  return new;
end;
$$;

-- ------------------------------------------------------------ groups (109)

-- That of 109: everyone in the group but the one who caused it; the sieve (with that
-- one named) now does what the reachable test here did.
create or replace function public.push_group(p_group uuid, p_skip uuid, p_kind text, p_key text, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  m record;
  g public.groups%rowtype;
begin
  select * into g from public.groups where id = p_group;
  if g.id is null then return; end if;
  for m in select gm.user_id from public.group_members gm
           where gm.group_id = p_group and gm.user_id is distinct from p_skip loop
    perform public.push_enqueue(m.user_id, p_kind, replace(p_key, '{user}', m.user_id::text),
      jsonb_build_object('group', g.emoji || ' ' || g.name, 'url', '/groups/' || g.id) || coalesce(p_data, '{}'),
      p_skip, null::bigint);
  end loop;
end;
$$;
revoke execute on function public.push_group(uuid, uuid, text, text, jsonb) from public, anon, authenticated;

-- ------------------------------------------------------------ a deletion (K7)

-- Before a profile goes (delete_account, or a cascade from auth.users): nothing of the
-- person stays in anyone else's records or queue. The person's own rows go by their keys.
--   records    the person leaves every reply run (a run with nobody left goes); every
--              record they caused goes; a record that points at them goes
--   the queue  every row they caused (actor_id), every row whose key or data names
--              their id, the id of a conversation of theirs or of a spark they hosted
--              (the older callers carry a name, not an id)
create or replace function public.push_forget_person()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  me text := old.id::text;
begin
  perform public.notice_run_prune(null, old.id);
  delete from public.notifications
   where actor_id = old.id or (dest_kind = 'person' and dest_id = me);
  delete from public.push_outbox o
   where o.user_id <> old.id
     and (o.actor_id = old.id or o.key like '%' || me || '%' or o.data::text like '%' || me || '%');
  delete from public.push_outbox o
   using public.dm_threads t
   where old.id in (t.a, t.b) and o.user_id <> old.id
     and (o.key like '%' || t.id::text || '%' or o.data::text like '%' || t.id::text || '%');
  delete from public.push_outbox o
   using public.sparks s
   where s.host_id = old.id and o.user_id <> old.id
     and (o.key like '%' || s.id::text || '%' or o.data::text like '%' || s.id::text || '%');
  return old;
end;
$$;
revoke execute on function public.push_forget_person() from public, anon, authenticated;
drop trigger if exists push_forget_person on public.profiles;
create trigger push_forget_person
  before delete on public.profiles
  for each row execute function public.push_forget_person();

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('130_push_recipients.sql', 'a72bbc84f8dc02fb0ce907e7b04747cdd36ac54c67f2e1a080625e58885c2138');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('130_push_recipients.sql');
  end if;
end $$;
