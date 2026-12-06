# afterhours — backend

The database, the rules, the admin panel, and the tests that put them
through their paces. The site (the folder above) works without any of it:
as long as `config.js` is empty the data is read from `events-data.js` and
nothing changes.

## The files

```
sql/00_migrations.sql    which of these files has been run
sql/01_schema.sql        the tables
sql/02_rls.sql           who may read and write what   ← the security lives here
sql/03_seed_catalog.sql  cities, types, venues        (generated)
sql/04_seed_events.sql   36 events                    (generated)
sql/05_seed_comments.sql the sample beforehours comments (generated)
sql/06_views.sql         the deck, the kept cards, the counters
sql/07_friends.sql       the friendship calls
sql/08_storage.sql       the poster store (Supabase only)
sql/09_jobs.sql          dropping the past + the health summary
sql/10_countries.sql     a country and a continent for every city
sql/11_world.sql         54 cities, 106 nights
sql/12_profiles.sql      people profiles: the card + the settings + the signup step
sql/13_feedback.sql      feedback: everyone writes, the admin reads
sql/14_export.sql        everything we hold about one person, in one call
sql/15_ticketmaster.sql  real events: source/external_id/image_url/ticket_url + the worldwide deck
sql/16_coverage.sql      the service area: all of Europe, key Asia, North America (94 cities)
sql/18_geo.sql           lat/lng on events and venues + nights_near(): the map in the app
sql/19_checkins.sql      check-in, the afterhours card (my_cards), the room (room_*), friends_live
sql/20_djs.sql           djs, dj_sets, dj_follows + eight seed djs
sql/21_sound.sql         the sound bucket: background music streams from here
sql/22_hardening.sql     what the review closed: column grants, guests, door test, follow counts
sql/23_checkin_open.sql  check-in without the door test and the time window
sql/24_photos.sql        the photograph on a profile: profile_photos + photo_set() + the photos bucket; yours and your confirmed friends only
sql/25_people.sql        finding people: people_search() by handle or name, people_suggested() friends of friends then your city; discoverable people only
sql/26_push.sql          push notifications: push_tokens + push_register() (language, time zone); ten switches on profile_settings; triggers on friendships / swipes / checkins / room_posts / comments and the hourly push_hourly() job fill push_outbox; pg_net sends to Expo, push_flush() every 5 min sends what quiet hours held back and push_prune() forgets gone phones. Needs pg_net and pg_cron
sql/27_sparks.sql        sparks: nights you start yourself (derby, grill, hike). sparks + spark_invites, closed tables; spark_create() invites confirmed friends only, spark_inbox() / spark_answer() for the invited, spark_mine() / spark_cancel() for the host
sql/28_spark_waves.sql   sparks reach a wave instead of a ticked list: sparks.reach (1 friends · 2 their friends · 3 one step further), spark_waves() walks confirmed friendships up to three steps, spark_audience() counts each wave, spark_create(…, reach) needs no list, spark_inbox() / spark_answer() also serve everyone inside the wave; 27-style named sparks keep working
sql/29_profile_more.sql  more of you on your page: bio 160 → 300, profiles.about (≤1500), profile_links (instagram · tiktok · spotify · soundcloud · x · website; closed table, friends only); profile_about_set(), profile_links_set(jsonb), profile_extra(handle)
sql/30_spark_map.sql     sparks on the map: sparks.lat/lng (where the host was when creating), spark_create(…, reach, lat, lng), sparks_near(lat, lng, km), spark_get(id); the spot is sharp for the host and their friends, rounded to ~1 km for the 2nd/3rd wave
sql/31_past_feed.sql     the past feed on yours: past_feed(city, before, before_id, limit) — past nights with a photo, newest first, a year back, in your city plus wherever you or friends went; names who of yours checked in (show_friends) or kept it (kept_visible); paged by (starts_at, id)
sql/32_rsvp.sql          who is coming: rsvps (in · maybe · out per person and night, closed table), rsvp_set(event, answer) (empty takes it back), rsvp_for(events[]) — yours and confirmed friends' answers only
sql/33_waves.sql         the waves on yours: waves_kept(limit) — upcoming nights kept in the 2nd and 3rd wave (confirmed friendships, shortest chain, via = handles from your friend to the keeper); anyone with kept_visibility private is neither shown nor named on a chain
sql/34_spark_push.sql    push for sparks: spark (a spark reaches you, by name or inside its wave; the 2nd and 3rd wave count against the ten a day) and spark_in (someone is in on yours); kinds, words and notify_sparks live in 26_push.sql
sql/35_spark_people.sql  spark_people(spark) — names and answers: the host sees in and out, someone who is in sees the others who are in, nobody else sees anything
sql/36_person_cards.sql  person_cards(handle) — a friend's collection for their profile page, same shape as my_cards; you and friends only
sql/37_offline.sql       writes made offline: client_id on comments and room_posts, room_post(slug, body, client_id) and check_in(…, at) so a job the app sends twice is stored once; the card keeps the time the button was pressed (at most 12 h back)
sql/38_profile_lists.sql whatsapp among the links (digits, country code first); person_kept(handle) and person_people(handle), the nights and friends lists under a profile: yours, and those of confirmed friends (kept nights only when they show them)
sql/39_spark_kinds.sql   eight more spark kinds: sunrise, breakfast, rooftop, swim, quiz, newplace, camera, festival
sql/40_event_about.sql   "who is this?": event_about (a night, a language: name, kicker, who, facts, source), about_for(ids, lang) for anyone; written only by the service
sql/113_about_skips.sql  "who is this?" looked for and not found: event_about_skips (why, tried_at, tries), about_skips_for(ids) for the planner; the about night (backend/about/, tools/about-days.mjs, .claude/prompts/about-night.md) leaves a night alone for seven days after a try
sql/41_account_types.sql profiles.account_type (user · dj · community_manager · admin), set_account_type(type, code)
sql/42_staff.sql         the staff: is_staff(), my_role(), staff_* (nights, rooms, djs, comments), dj_save_mine and sets, admin_* (people, types, numbers, log), staff_log
sql/43_event_submit.sql  nights sent in by people: event_submit, event_submissions (yours), staff_pending, staff_review; night_write is the one writer
sql/44_groups.sql        groups: groups, members, invites (codes), group_swipes, live session; group_create … group_join, my_groups, group_deck (sorted by the group's taste), group_matches, live state, group_suggest
sql/45_posts.sql         posts for friends: post_create, post_delete, posts_feed, post_report; staff_posts_reported, staff_post_hide
sql/46_group_plans.sql   a group decides: round_start/vote/close, plan_set, plan_ticket, group_plan (one read for the plan tab), group_say/unsay/thread
sql/47_group_nights.sql  after the night: group_nights (two or more members checked in), the album (group_photo_add/remove, group_album), group_stats (numbers and the vibe), group_set_visible, group_also_there
sql/48_group_push.sql    push for groups and posts: switches notify_groups and notify_posts, ten kinds, triggers on members, swipes, the thread, live and posts, group_push_hourly (tickets, cron :15)
sql/49_design_reads.sql  reads for the chosen designs: group_peek with faces and plan, group_wall, admin_people_by, admin_role_counts
sql/50_blocks.sql        blocking: blocks, block_user / unblock_user / my_blocks; across a block no card, no search, no request, no spark wave; the friendship goes
sql/51_safety.sql        what the stores require: accept_terms / terms_status (18+, versioned); reports on comments, room and group messages, profiles, groups, sparks (report, staff_reports, staff_report_settle); client_errors (log_error, admin_errors)
sql/52_bans.sql          closing an account: staff_ban / staff_unban (not staff), account_status; a trigger on every written table refuses a banned author; the card disappears, comments and posts hidden, upcoming sparks called off
sql/53_trust.sql         trust: djs.verified (staff_djs_waiting, staff_dj_verify; renaming or leaving dj takes it down), admin_set_admin (never the last), notices (my_notices, notices_seen; triggers on hide, removal, cleared profile, role), guard_rate limits, no group across a block
sql/54_upkeep.sql        upkeep: guests_prune (guests unseen 30 days, nightly cron), staff push (kind staff in 48) when a report, reported post, night sent in or dj page starts waiting, one an hour; staff_waiting()
sql/55_post_social.sql   likes and comments on posts: post_likes, post_comments; post_like, post_likers, post_comment_add / _delete, post_comments_of; posts_feed with likes, liked, comments, first two; push post_like / post_comment; reports, bans, notices, limits cover comments
sql/120_person_status.sql one status per person (ACTIVE, SUSPENDED, DELETED) that follows the ban; host_status; a deletion leaves only a hash and a day (account_deletions, account_gone), swept after 30 days
sql/121_kula_door.sql    the door to KULA, built and shut: identity_links, transfer_jobs and parts, kula_door / kula_link (refused today) / kula_link_apply (server only) / kula_unlink
sql/122_person_card.sql  the person card: one list of fields (person_view, profile_cards), display name rules (name_status, reserved words), is_verified; the profile row closes to the REST reader
sql/123_bonds.sql        the bond: one row per pair, one way, a note of 300; are_friends / is_friend / friends_of / bond_edges are the only doors a reader asks
sql/124_blocks.sql       a block cuts contact and the bond stays (K4): block_from (a comment, a room line, a message), the kept name, 500 at most; nothing says block
sql/125_dms.sql          a conversation stays: closed (blocked, inactive, left), on the shelf (dm_archive), answered (reply_to), taken back (dm_unsay leaves a trace)
sql/126_reports.sql      a report: four states, seven reasons, details, a snapshot; what you reported is hidden from you (report_hides, hidden_by_report); it goes with the reporter
sql/127_moderation.sql   one door for every staff decision (moderate_report), a log that keeps the failed ones, staff_verify, staff_clear_name, the staff clear words and do not write them
sql/128_comments.sql     a comment: fifteen minutes to edit (edited), a topic with replies leaves a placeholder, no reply across a block, guests write none, my_comment_count
sql/129_notifications.sql a record of what reached you: notifications (kind, actor, where a tap goes), the last fifty, read one or all; nothing across a block or to a closed account
sql/130_push_recipients.sql one gate for every push (push_enqueue with an actor): the name only if the reader may see it, once until read, no phone for a guest
sql/131_alignment_joins.sql the seven packages joined: every friend reader asks the doors of 123, the profile row is yours and the admin's, what you reported is gone on every reader, the shelf pushes nothing, records go after 90 days, a closed account can delete itself, the export grows
sql/132_alignment_fixes_people.sql the person side after the reviewers: the full answers of is_banned / is_blocked / hidden_by_block / author_name / handle_to_id move to the schema private, the browser gets the narrow one; a hidden stranger, a block either way and a closed account answer alike; the cards and the export through the sieve of room_list; friend_withdraw; old blocks get their name
sql/133_alignment_fixes_safety.sql the safety side after the reviewers: report() counts first and answers null for what you cannot see, one open report per thing, the ban has one trigger (ban_effects), banned_marks salted, a deletion leaves no name in reports or the staff log, sparks and groups leave out blocks and closed accounts
sql/134_alignment_close.sql the alignment closed: the sign-up and the handle guard ask the salted mark, room_info counts whom room_list shows, an old token hears "sign in first" at the read ceiling, is_admin no longer read through the table (profile_me gives it)
sql/135_alignment_owner_calls.sql two calls of the owner: a block no longer hides comments (K5′, as on KULA: read, count and report across it; no reply, no bell), the comments of a closed account stay hidden; a line in a closed conversation stays (K16: dm_unsay unchanged, held by a test); private.hidden_by_block no longer granted to the browser roles (R6-02)
sql/136_push_sign_out_everywhere.sql sign out everywhere takes every phone off the push list (push_unregister_all); a phone whose session ended cannot register itself again (push_register asks auth.sessions)
sql/137_staff_calls_logged.sql the staff calls that left no line now leave one: the oldest app version, a watched word added or dropped, the crash lines cleared, a feedback note marked, a comment the staff take away
sql/138_admission_door.sql the door, built and shut: door_settings (off), is_admitted() the one answer, assert_admitted() for the definers, host_status and host_id written only by the server; nothing reads it yet
sql/139_sweep_checks.sql for the morning check: cron_jobs() (each job's own last good run) and retention_overdue() (rows a day past their period, table by table), names and counts only
sql/140_table_grants.sql the browser roles lose truncate, references, trigger and maintain everywhere; anon writes nothing but the feedback columns, authenticated loses the writes no rule allows
sql/fix-clipboard-text.sql  ONE-SHOT, plain ASCII: repairs text that pbcopy turned into Mac Roman garbage on its way to the SQL editor
sql/about-munich.sql     ONE-SHOT: the texts for 18 Munich nights in en · de · tr, from Wikipedia summaries, by slug
sql/cleanup-seed-events.sql  ONE-SHOT for the live project: drops the invented nights and the out-of-coverage cities

tools/build-seed.mjs     builds 03/04/05 from the front-end data
tools/build-setup.mjs    joins the SQL files into two pasteable parts
tools/build-posters.mjs  generates the posters for the new cities
tools/local-server.mjs   an imitation of Supabase — for development
tools/world-sql.mjs      turns the world data into 11_world.sql
tools/backup.mjs         backs the content up to JSON
tools/restore.mjs        turns a backup back into SQL
tools/snapshot.mjs       full read-only copy of every table, people's included (direct address)
tools/rehearse.mjs       runs the missing migrations in one transaction on the live data, always rolls back
tools/health.mjs         the status check
tools/sync-ticketmaster.mjs  the daily Ticketmaster pull (GitHub Action; --dry to look without writing)
tools/upload-sound.mjs   puts the 30 music excerpts into the sound bucket (service key, once)

test/                    278 checks, all on a real Postgres (PGlite)
```

**The schema the API serves.** PostgREST (the Supabase API) serves the schema `public` only —
in the project settings, *Data API → Exposed schemas* is `public` and `graphql_public`, nothing
else. Since 132 the full answers about other people (`private.banned`, `private.blocked_either`,
`private.hidden_by_block`, `private.author_name`, `private.handle_to_id`) live in the schema
`private`; the browser reaches them only through the narrow `public` wrappers. A few `private`
functions are granted to `anon` and `authenticated` because the `comments_read` view runs as
the caller (since 135 that is `author_name` and the narrow four; `hidden_by_block` is no longer
granted); that is safe only while `private` is not served. **Never add `private` to the exposed schemas on the
live project**: it would hand every member the answers 132 took away.

## Day to day

```bash
npm test           # schema, seed, views, friendship, profiles, feedback, jobs,
                   # update, setup, backup, export, upgrade
npm run server     # http://localhost:4350 — development without Supabase
npm run seed       # rebuild the SQL after events-data.js changed
npm run setup      # rebuild the two combined setup files
npm run health     # the state of the published database, and which SQL is in
npm run backup     # take a copy of the content
npm run restore    # turn one of those copies back into SQL
```

```bash
# the Ticketmaster sync, by hand (the Action runs it daily at 04:10 UTC)
TICKETMASTER_KEY=... SUPABASE_SERVICE_ROLE=... node tools/sync-ticketmaster.mjs
TICKETMASTER_KEY=... node tools/sync-ticketmaster.mjs --dry   # look, do not write
```

To try the site against the local server: start the server, open the site
on localhost and run `localStorage.setItem("afterhours.backend", "http://localhost:4350")`
in the browser console once (`removeItem` to go back), and run
`python3 tools-csp.py --local` so the pages' CSP lets them reach it (plain
`python3 tools-csp.py` before committing; the site check refuses the local one).
Only localhost, only a localhost address; the address bar can no longer switch it. The sign-in link
is written to the server's console instead of being emailed.

## WHAT YOU HAVE TO DO YOURSELF

The things I cannot do: open an account, take a key, change a setting in
the panel. In order:

**1 · Open a Supabase project** — supabase.com, new project, region
Frankfurt (the closest one to Munich). The free plan is enough.

**2 · Run the SQL in order** — SQL Editor in the Supabase panel. Running
either file twice is harmless: the structure uses `on conflict do nothing`
and the comment seed clears its own previous sample set before inserting.

> **Important:** keep the role/RLS option next to the Run button
> **off** ("run without RLS"). With role impersonation on, the editor does
> not send the script as it stands; it wraps and rewrites it, and on a
> long setup file that translation breaks and gives a meaningless error
> like `relation "one" does not exist`. The fault is not in the file, it
> is in that mode. (This is exactly what happened on 29.08.2026.)

In order:
`sql/setup-1-structure.sql` → `sql/setup-2-comments.sql`. Those two are
the joined form of `01..13` (rebuilt with `npm run setup`); you can also
run the numbered files one at a time. 08 (the store) and the schedule
lines in 09 only mean anything on Supabase, and skip themselves anywhere
else.

If pasting from the clipboard gives you trouble, take the file straight
from its source:
`raw.githubusercontent.com/kurtkurtkurt-del/afterhours/main/backend/sql/setup-1-structure.sql`

Line 3 of each file carries a VERSION stamp; that is how you tell which
copy is sitting in the editor.

**3 · Make yourself an admin** — sign in on the site first (after step 5
below), then in the SQL Editor:

```sql
update public.profiles set is_admin = true, handle = 'ada'
where id = (select id from auth.users where email = 'your@email');
```

You have to run this line from the SQL Editor: nobody can make themselves
an admin from a browser, the rule stops it.

**4 · Take the keys** — Project Settings → API. There are two values:
- `Project URL` and `anon public` → these go into `config.js`. They are
  public, everyone can see them, and that is fine.
- `service_role` → **never written anywhere.** That key steps around every
  rule. Put it in a browser and the database is open to everyone.

**5 · Fill in `config.js`** (in the folder above):

```js
window.AH_CONFIG = {
  url: "https://xxxxxxxx.supabase.co",
  anonKey: "eyJhbGciOi...",
  city: "munchen",
};
```

**6 · Register the addresses the sign-in links come back to** —
Authentication → URL Configuration → Redirect URLs:
`https://kurtkurtkurt-del.github.io/afterhours/**`, and for development
`http://localhost:4340/**`. If that list is missing an entry, the sign-in
link does not work.

**7 · Switch pg_cron on** (optional) — Database → Extensions → `pg_cron`.
Then run `09_jobs.sql` once more; the job that drops past events gets
scheduled. Without it you can run `select public.hide_past_events();` by
hand.

**8 · Check what is actually in** — `npm run health` ends with a line like
`SQL applied  13 of 13`. If a file is missing it names it, and exits
non-zero. That count is what the migration log (00_migrations.sql) is for:
every numbered file stamps its own name when it runs, so the answer to
"did I run that one?" stops being a memory.

**10 · Ticketmaster (real events)** — three moves, in order:

- Paste the CURRENT `sql/setup-1-structure.sql` (it now carries 15 and 16:
  the event columns, the worldwide deck, the coverage cities). Same rules
  as step 2 — role/RLS toggle off.
- Paste `sql/cleanup-seed-events.sql` **once**. It deletes the 142
  invented nights, and with them the sample comments and any swipes on
  them; the out-of-coverage showcase cities leave the filter in the same
  breath. This is the point of no return for the fiction — the seeds can
  always be re-pasted from `04_seed_events.sql` + `11_world.sql` if you
  ever miss them.
- In GitHub: Settings → Secrets and variables → Actions → two secrets:
  `TICKETMASTER_KEY` (the Discovery consumer key) and
  `SUPABASE_SERVICE_ROLE` (Supabase panel → Project Settings → API →
  service_role — it goes into a GitHub secret and NOWHERE else). Then
  Actions → "sync events" → Run workflow. From then on it runs every
  morning at 04:10 UTC on its own: upserts what Ticketmaster lists for
  the coverage cities, prunes what has passed.

**11 · Backups** — Supabase takes a daily backup. On top of that, run
`npm run backup` once a month; a copy of the texts, independent of the
project, lands under `backend/backup/`.

Putting one back:

```bash
npm run restore backup/afterhours-2026-08-30.json
```

That writes `backup/restore-2026-08-30.sql` next to it, to paste into the
SQL editor. It only fills gaps — every statement is `on conflict do
nothing`, so content that is still there is left alone and running it
twice changes nothing. It restores the cities, kinds, venues, events and
sample comments; it does not restore accounts, swipes or friendships,
which are people's and were never in the backup.

`backup.test.mjs` is the reason to trust it: it builds a full database,
takes a backup, restores into an empty one, and compares the two field for
field.

**12 · Before migrations touch the live database: snapshot, then rehearse.**
Both read the address the way `migrate.mjs` does (`SUPABASE_DB_URL`, else
`backend/.env.local`, session mode). Neither prints the address or a row.

```bash
npm run snapshot                                   # full read-only copy, people's tables included
node tools/snapshot.mjs --verify backup/snapshot-20261205-102030   # recheck it, no network
npm run rehearse                                   # all missing files in ONE transaction, then rollback
node tools/rehearse.mjs --lock-timeout 2s --statement-timeout 60s --probe questions.sql
```

`snapshot` copies every base table in `public` plus `auth.users` and
`auth.identities`, inside one `repeatable read read only` transaction, into
`backup/snapshot-YYYYMMDD-HHMMSS/` (folder 0700, files 0600: it holds people's
data and password hashes; never share it). Exit 0 done, 1 a table failed (the
folder then ends in `-INCOMPLETE`), 2 no address.

It is a dump, not a restore tool: one `<schema>.<table>.ndjson` per table, one
JSON object per row keyed by column name (bytea as `{"$base64": …}`, bigint and
numeric as strings), and `manifest.json` with counts, sha256 and column types.
To put a table back by hand, load a file into a scratch table and insert from
`json_populate_record(null::public.<table>, line::json)` (decode the `$base64`
columns first), auth tables first, then the rest in foreign-key order.

`rehearse` asks `public.migrations` which files of `EXPECTED_SQL` are missing,
refuses before starting anything that cannot run inside one transaction
(begin, commit, end, rollback, `create index concurrently`, vacuum, …, with
file:line), then applies them all in order inside one transaction with
`lock_timeout` 4s, `statement_timeout` 120s and
`idle_in_transaction_session_timeout` 180s, each behind a savepoint, and
reports: per file ok and time, or the error code, message, hint and line
(values in the detail are hidden); rows a table lost (WARNING); new tables and
columns; a summary in numbers; the `--probe` file's select/with/explain
answers. Then it rolls back, always, and counts `public.migrations` again to
prove nothing stayed. It has no `--write`: that is still `migrate.mjs`.
Exit 0 all went through, 1 a file broke, 2 refused / not started, 3 the
rollback could not be confirmed, 4 a probe query failed.

While it runs it holds the locks the files take (`alter table`, triggers and
policies take ACCESS EXCLUSIVE on their tables) until the rollback; live
requests on those tables wait that long. Run it when traffic is low.
`release-tools.test.mjs` is the reason to trust both.

## The profile (12_profiles.sql)

The thing that appears once you have registered. It is split in two,
because the two halves are not the same thing:

| table | what | who sees it |
|---|---|---|
| `profiles` | handle, display name, a one-line bio, city, joined, last seen | **everyone** |
| `profile_settings` | who may see what you kept, whether you are findable by name, email, language | **the owner alone** — not even the admin |

Without the split, the "everyone reads" rule on `profiles` would have
opened the settings as well.

**The signup flow.** When an account opens, the trigger
(`handle_new_user`) creates the profile and the settings row by itself.
But registration **does not count as finished until a handle is chosen**:
`onboarded_at` is stamped at that moment. If the register form sends a
handle and a city in the metadata, the trigger tries them; if the handle
is taken it quietly leaves it empty and the person chooses later.

```
a row in auth.users  →  handle_new_user()  →  profiles + profile_settings
                                               (handle empty, onboarded_at empty)
                              ↓
                       profile_setup(handle, name, city, one line)
                              ↓
                       onboarded_at stamped — registration finished
```

**The functions**

| name | what it does |
|---|---|
| `handle_status(handle)` | `ok` · `empty` · `format` · `taken` · `yours` — the register form asks on every keystroke |
| `profile_setup(handle, name, city, bio)` | finishes the registration, in one request |
| `profile_me()` | your own profile + counts (kept, friends, comments) + settings |
| `profile_card(handle)` | the card someone else sees; the counts only if you are friends and the setting allows it |
| `seen()` | the last-seen stamp |
| `kept_visible(id)` | "are their kept cards visible", per the setting — RLS uses this |
| `card_visible(id)` | "is their card open to a stranger", per the setting |
| `is_linked(id)` | a confirmed friend — the profile read rule uses this (since 104 a pending request opens no row) |
| `handle_to_id(handle)` | identity by handle; a friend request goes through it |
| `author_name(id, fallback)` | the name under a comment, without touching the profile table |
| `delete_account()` | deletes the account; comment texts stay, the name becomes `someone`; only for a sign-in from the last ten minutes (111, `signed_in_recently()`) |
| `export_me()` | everything held about the caller, as one JSON object (14_export.sql; messages and ticket answers since 64_export_more.sql) |

**A changed rule:** the "a confirmed friend sees what you swiped RIGHT"
rule in 02 now looks at the setting too. If a person says `private`, not
even a friend sees it, and it does not appear in the `friends_kept()`
deck.

### The member list cannot be browsed

In 02, `profiles` was "everyone reads": somebody without an account could
pull down the whole member list in a single request. The rows you can now
read **directly** are your own, your confirmed friends, anyone with a
request pending between you, and the admin. Everything a stranger sees
goes through `security definer` functions, and each hands back only the
field it owes.

| who | what they see |
|---|---|
| a signed-out visitor | no profile row at all. The name under a comment comes from `author_name()` |
| a stranger who knows the handle | `profile_card()` — name, one line, city, joined. NO counts, NO last seen |
| a stranger to someone who switched the setting off | nothing. But whoever knows the handle can still **send a request** — otherwise nobody could ever add that person |
| a confirmed friend | the card + how many they kept (if the setting allows) + last seen **as a day** |
| themselves | all of it, with the clock time |

**Last seen never leaves with its clock time** (`last_seen_at::date`), so
that nobody can work out when a person is awake.

Two older definitions that fell foul of the new rule were rewritten in 12:
`comments_public` no longer joins the profile table, and `friend_request`
takes the identity behind a handle from `handle_to_id()`.

## Feedback (13_feedback.sql)

What sits behind the `feedback/` page. One table, two rules: **everyone
writes, only the admin reads.** It does not ask you to sign in — opening
an account just to report something broken would be absurd; a signed-out
writer may leave a contact line if they want one.

- `kind`: `broken` · `idea` · `event` · `other`
- `body`: 10–2000 characters (an empty or one-word report is no use)
- If signed in, `author_id` is filled in automatically; **you cannot write
  in someone else's name** (the rule checks it)
- Not even the writer can read their own back: this is an inbox, not a
  conversation
- When an account is deleted, what they wrote stays and the name falls away
- `feedback_list(limit)` is the list the admin side reads

**Note:** because it is open to signed-out writers there is no rate limit.
If spam arrives, the first remedy is to tie the `feedback_write` rule to
being signed in.

## Deliberately not done

- **The admin panel is not a secret address.** `admin/` is open to
  everyone; without the permission you can see nothing and write nothing,
  because the rule lives in the database.
- **Who liked what is open to nobody.** Not even the admin can see it one
  by one, only the total. What a friend swiped LEFT appears nowhere.
- **Guessed dates are not hidden on their own.** 24 of the 36 events had
  no year and it was filled in by inference; taking a night's listing off
  the site on the strength of that would be wrong. They are marked `date?`
  in the panel.

## One account, app and site

The app (`app/.env`) and the site (`config.js`) talk to the same Supabase
project, so an account is one account: kept nights (`swipes`), the card
collection (`my_cards`, shown on the site's `cards/` page), the profile and
its settings (`profile_settings`, `profile_setup`), blocks and deleting the
account are the same rows from both sides.

Email and password work on both as they are. Apple and Google sign the app
in natively (id tokens); on the site they go through Supabase's web flow
(`AH.signInWith` in `session.js`), which needs, once, in the Supabase panel:

1. **Authentication → URL Configuration → Redirect URLs:** add
   `https://kurtkurtkurt-del.github.io/afterhours/login/`.
2. **Google:** in Google Cloud, an OAuth client of type *Web application*
   with the redirect URI `https://elmnnyxgavwjxvwjgjcu.supabase.co/auth/v1/callback`.
   In Supabase → Authentication → Providers → Google: its Client ID and
   Secret; keep the app's iOS and Android client IDs under *Authorized
   Client IDs* so the app goes on working.
3. **Apple:** in Apple Developer, a *Services ID* (for example
   `app.afterhours.web`) with Sign in with Apple, domain
   `elmnnyxgavwjxvwjgjcu.supabase.co` and return URL
   `https://elmnnyxgavwjxvwjgjcu.supabase.co/auth/v1/callback`; a key with
   Sign in with Apple (the same one as for `apple-revoke` will do).
   In Supabase → Providers → Apple: the Services ID first in *Client IDs*,
   then `app.afterhours.ios`, and the secret made from the key.

4. **Email templates → Reset Password:** the link must be
   `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery` instead of
   `{{ .ConfirmationURL }}`. Sign-ins are PKCE only (audit M-12): a mail link
   otherwise comes back with a `?code=` that only the browser or phone that
   asked for it can use, and the app's reset mail (asked for on the phone)
   lands on the site's `reset/`. With the token hash `session.js` verifies it
   on `reset/` or `delete/` in any browser, and never over a live session.
   The other templates stay as they are: a confirm link confirms the address
   at Supabase before it comes back, wherever it is opened.

Someone who signed up in the app with Apple or Google can also set a
password in the app (settings → account → password) and use email and
password on the site.
