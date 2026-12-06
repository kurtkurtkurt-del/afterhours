/* afterhours — is every door locked (the catalog keeper)
   Builds the database the way the setup has it (shim as loose as live, then 00…135 through
   setup-1-structure.sql) and reads the catalog itself, not the files:
     every table outside auth has row level security on
     every security definer function pins its search_path (a fixed list, no "$user", no
       schema a browser role may create in)
     every view runs as the reader (security_invoker), or is on the short list of views
       that are meant not to
     what the browser roles (anon, authenticated) may run, and what tables and columns
       they may write, is exactly the known list below: a door that is new turns this red,
       and so does a known door that is gone; the list changes only on purpose
   Then it lays a bait (a table with no row security, a definer function with no search_path,
   a view that runs as its owner, a function taken back from anon) and shows each one is
   caught, and that the catalog is clean again once the bait is rolled back.

     node test/catalog-locks.test.mjs           00…135, as setup-1-structure.sql has them
     node test/catalog-locks.test.mjs --all     also every numbered file in sql/ the setup
                                                does not have yet (136 and on), in order
     CATALOG_PRINT=1 node test/catalog-locks.test.mjs [--all]
                                                prints the doors as they are, in the form
                                                of KNOWN_DOORS, to paste after a reading
     CATALOG_BAIT=1 node test/catalog-locks.test.mjs
                                                lays the bait before the real checks, so
                                                the run itself goes red (the red proof)  */

import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";

const read = (y) => readFile(new URL(y, import.meta.url), "utf8");
let passed = 0, failed = 0;
const check = (k, name, extra = "") => {
  if (k) { passed++; console.log("  ✓ " + name); }
  else { failed++; console.log("  ✗ " + name + (extra ? "  → " + extra : "")); }
};
process.on("unhandledRejection", (e) => { console.log("\nERROR: " + ((e && e.message) || e)); process.exit(1); });

const ALL = process.argv.includes("--all");
const PRINT = !!process.env.CATALOG_PRINT;
const BAIT = !!process.env.CATALOG_BAIT;

/* the views that are meant to run as their owner, not as the reader: none today */
const KNOWN_OWNER_VIEWS = [];

/* what the browser roles may run and write, one door a line:
     fn     <function>(<argument types>)  <the roles that may run it>
     table  <table>  <role>: <what it may do to every row and column> [| <other role>: …]
     column <table>.<column>  <role>: <what it may do to that column only> [| …]
   to change it: run with CATALOG_PRINT=1 (and --all for new files), read the difference,
   paste the printed block here; a line that starts with # is a note.
   As read on 00…140 with the shim as loose as live (G2-03): a table grant below is what
   Supabase hands out by default less what 140 took back (no truncate, anon writes only
   the feedback columns), and row level security is what holds there. */
const KNOWN_DOORS = `
# the functions the browser roles may run
fn private.author_name(uuid, text)  anon authenticated
fn private.handle_seen(text)  authenticated
fn private.my_ban(uuid)  authenticated
fn private.my_block(uuid)  anon authenticated
fn private.name_seen(uuid, text)  anon authenticated
fn public.about_for(uuid[], text)  anon authenticated
fn public.about_skips_for(uuid[])  anon authenticated
fn public.accept_terms(integer, boolean)  authenticated
fn public.account_status()  authenticated
fn public.admin_errors(integer)  authenticated
fn public.admin_errors_clear()  authenticated
fn public.admin_log(integer)  authenticated
fn public.admin_overview()  authenticated
fn public.admin_people(text)  authenticated
fn public.admin_people_by(text, text)  authenticated
fn public.admin_role_counts()  authenticated
fn public.admin_set_admin(uuid, boolean)  authenticated
fn public.admin_set_type(uuid, text)  authenticated
fn public.admin_venue_assign(uuid, text, boolean)  authenticated
fn public.appeal(text)  anon authenticated
fn public.assert_member()  authenticated
fn public.author_name(uuid, text)  anon authenticated
fn public.block_from(text, text)  authenticated
fn public.block_user(uuid)  authenticated
fn public.can_see_post(uuid)  authenticated
fn public.check_in(text, double precision, double precision, timestamp with time zone)  authenticated
fn public.check_out(text)  anon authenticated
fn public.checked_in(uuid)  anon authenticated
fn public.city_counts()  anon authenticated
fn public.comment_holders()  anon authenticated
fn public.comments_check_depth()  anon authenticated
fn public.cron_health()  anon authenticated
fn public.cron_jobs()  anon authenticated
fn public.deck(text, text, integer)  anon authenticated
fn public.delete_account()  authenticated
fn public.dj_check(text, text, text, text, text)  anon authenticated
fn public.dj_follow_counts()  anon authenticated
fn public.dj_mine()  authenticated
fn public.dj_owner_gone()  anon authenticated
fn public.dj_role_gone()  anon authenticated
fn public.dj_save_mine(text, text, text, text, text, text)  authenticated
fn public.dj_set_add(uuid, text, text, text, text, numeric)  authenticated
fn public.dj_set_delete(uuid)  authenticated
fn public.dj_sets_of(uuid)  authenticated
fn public.dm_archive(uuid, boolean)  authenticated
fn public.dm_list()  authenticated
fn public.dm_seen(uuid, bigint)  anon authenticated
fn public.dm_send(uuid, text, uuid, bigint, text)  authenticated
fn public.dm_shelf()  authenticated
fn public.dm_start(text)  authenticated
fn public.dm_state(uuid)  authenticated
fn public.dm_thread(uuid, bigint, bigint)  authenticated
fn public.dm_unsay(bigint)  authenticated
fn public.event_counts(text)  anon authenticated
fn public.event_people(text)  authenticated
fn public.event_submissions()  authenticated
fn public.event_submit(text, text, text, uuid, text, text, text, text, text)  authenticated
fn public.event_withdraw(uuid)  authenticated
fn public.export_me()  anon authenticated
fn public.feedback_list(integer)  anon authenticated
fn public.feedback_mark(uuid, text)  authenticated
fn public.folder_gone()  anon authenticated
fn public.friend_accept(uuid)  authenticated
fn public.friend_remove(uuid)  anon authenticated
fn public.friend_request(text, text)  authenticated
fn public.friend_withdraw(uuid)  authenticated
fn public.friends_kept(integer)  authenticated
fn public.friends_list()  authenticated
fn public.friends_live()  anon authenticated
fn public.group_accept(uuid)  anon authenticated
fn public.group_add(uuid, uuid[])  authenticated
fn public.group_album(uuid, uuid)  authenticated
fn public.group_also_there(uuid)  authenticated
fn public.group_check(text, text, text, text, text, date, date)  anon authenticated
fn public.group_create(text, text, text, text, text, date, date, uuid[])  authenticated
fn public.group_deck(uuid, integer)  authenticated
fn public.group_decline(uuid)  anon authenticated
fn public.group_delete(uuid)  authenticated
fn public.group_get(uuid)  authenticated
fn public.group_invite(uuid)  authenticated
fn public.group_join(text)  authenticated
fn public.group_leave(uuid)  authenticated
fn public.group_leg_nights(uuid, uuid)  authenticated
fn public.group_leg_photos(uuid, uuid)  authenticated
fn public.group_legs(uuid)  authenticated
fn public.group_legs_set(uuid, jsonb)  authenticated
fn public.group_live_here(uuid)  authenticated
fn public.group_live_leave(uuid)  authenticated
fn public.group_live_skip(uuid, uuid)  authenticated
fn public.group_live_state(uuid)  authenticated
fn public.group_matches(uuid)  authenticated
fn public.group_nights(uuid)  authenticated
fn public.group_peek(text)  authenticated
fn public.group_photo_add(uuid, uuid, text)  authenticated
fn public.group_photo_remove(uuid)  authenticated
fn public.group_plan(uuid)  authenticated
fn public.group_remove(uuid, uuid)  authenticated
fn public.group_say(uuid, text)  authenticated
fn public.group_set_cover(uuid, text)  authenticated
fn public.group_set_visible(uuid, boolean)  authenticated
fn public.group_stats(uuid)  authenticated
fn public.group_suggest()  authenticated
fn public.group_swipe(uuid, uuid, text)  authenticated
fn public.group_thread(uuid, bigint)  authenticated
fn public.group_unsay(bigint)  authenticated
fn public.group_unswipe(uuid, uuid)  authenticated
fn public.group_update(uuid, text, text, text, text, text, date, date)  authenticated
fn public.group_votes(uuid, uuid)  authenticated
fn public.group_wall(uuid)  authenticated
fn public.guard_account_type()  anon authenticated
fn public.guard_banned()  anon authenticated
fn public.guard_banned_profile()  anon authenticated
fn public.guard_comment_hidden()  anon authenticated
fn public.guard_dj_verified()  anon authenticated
fn public.guard_group_blocks()  anon authenticated
fn public.guard_is_admin()  anon authenticated
fn public.guard_last_admin()  anon authenticated
fn public.guard_rate()  anon authenticated
fn public.guest_merge(uuid, text)  authenticated
fn public.guest_secret_set(text)  authenticated
fn public.handle_new_user()  anon authenticated
fn public.handle_reserved(text)  anon authenticated
fn public.handle_status(text)  anon authenticated
fn public.handle_to_id(text)  authenticated
fn public.health()  anon authenticated
fn public.hidden_by_block(uuid)  anon authenticated
fn public.hidden_by_report(text, text)  anon authenticated
fn public.in_group(uuid)  authenticated
fn public.intro_hints(text, boolean)  authenticated
fn public.is_admin()  anon authenticated
fn public.is_banned(uuid)  authenticated
fn public.is_blocked(uuid)  authenticated
fn public.is_friend(uuid)  anon authenticated
fn public.is_guest()  anon authenticated
fn public.is_linked(uuid)  anon authenticated
fn public.is_staff()  anon authenticated
fn public.keep_counts()  authenticated
fn public.kept()  anon authenticated
fn public.kept_visible(uuid)  authenticated
fn public.km_between(double precision, double precision, double precision, double precision)  anon authenticated
fn public.kula_door()  anon authenticated
fn public.kula_link(text)  authenticated
fn public.kula_unlink()  authenticated
fn public.log_error(text, text, text, text, text, boolean)  anon authenticated
fn public.make_slug(text)  anon authenticated
fn public.migrations_applied()  anon authenticated
fn public.min_app_version()  anon authenticated
fn public.moderate_report(bigint, text, text)  authenticated
fn public.my_appeal()  anon authenticated
fn public.my_blocks()  authenticated
fn public.my_cards()  anon authenticated
fn public.my_comment_count()  authenticated
fn public.my_group_asks()  anon authenticated
fn public.my_groups()  authenticated
fn public.my_notices()  authenticated
fn public.my_notifications(integer)  authenticated
fn public.my_role()  anon authenticated
fn public.my_unread()  authenticated
fn public.my_venues()  anon authenticated
fn public.name_status(text)  anon authenticated
fn public.need_account()  anon authenticated
fn public.need_admin()  authenticated
fn public.need_member(uuid)  authenticated
fn public.need_staff()  authenticated
fn public.need_terms()  authenticated
fn public.need_venue(uuid)  anon authenticated
fn public.night_ahead(uuid)  authenticated
fn public.night_change_words(text, text, text)  anon authenticated
fn public.night_feature(uuid, boolean)  authenticated
fn public.night_page(text)  anon authenticated
fn public.night_shown(events)  anon authenticated
fn public.nights_near(double precision, double precision, double precision, integer)  anon authenticated
fn public.notice_hidden()  anon authenticated
fn public.notice_profile()  anon authenticated
fn public.notice_removed()  anon authenticated
fn public.notices_seen()  authenticated
fn public.notification_delete(bigint)  authenticated
fn public.notification_read(bigint)  authenticated
fn public.notifications_read_all()  authenticated
fn public.past_feed(text, timestamp with time zone, uuid, integer)  anon authenticated
fn public.people_map()  authenticated
fn public.people_mutual(uuid)  authenticated
fn public.people_places()  authenticated
fn public.people_relation(uuid)  authenticated
fn public.people_search(text, integer)  authenticated
fn public.people_suggested(integer)  authenticated
fn public.person_cards(text)  authenticated
fn public.person_kept(text)  authenticated
fn public.person_people(text)  authenticated
fn public.person_photo(text)  authenticated
fn public.person_venues(text)  anon authenticated
fn public.photo_friend(uuid)  authenticated
fn public.photo_gone()  anon authenticated
fn public.photo_set(text)  authenticated
fn public.plan_set(uuid, uuid)  authenticated
fn public.plan_ticket(uuid, boolean)  authenticated
fn public.post_comment_add(uuid, text)  authenticated
fn public.post_comment_delete(uuid)  authenticated
fn public.post_comments_of(uuid)  authenticated
fn public.post_create(text, text, uuid)  authenticated
fn public.post_delete(uuid)  authenticated
fn public.post_like(uuid, boolean)  authenticated
fn public.post_likers(uuid)  authenticated
fn public.post_report(uuid, text)  authenticated
fn public.posts_feed(timestamp with time zone, integer)  authenticated
fn public.previews_for(uuid[])  anon authenticated
fn public.profile_about_set(text)  authenticated
fn public.profile_card(text)  anon authenticated
fn public.profile_cards(text[])  authenticated
fn public.profile_extra(text)  authenticated
fn public.profile_kept(text)  authenticated
fn public.profile_links_set(jsonb)  authenticated
fn public.profile_me()  authenticated
fn public.profile_setup(text, text, text, text)  authenticated
fn public.push_clean_name(text)  anon authenticated
fn public.push_deliver()  anon authenticated
fn public.push_on_checkin()  anon authenticated
fn public.push_on_comment()  anon authenticated
fn public.push_on_friendship()  anon authenticated
fn public.push_on_group_ask()  anon authenticated
fn public.push_on_group_live()  anon authenticated
fn public.push_on_group_member()  anon authenticated
fn public.push_on_group_message()  anon authenticated
fn public.push_on_group_swipe()  anon authenticated
fn public.push_on_post()  anon authenticated
fn public.push_on_room_post()  anon authenticated
fn public.push_on_spark()  anon authenticated
fn public.push_on_spark_invite()  anon authenticated
fn public.push_on_swipe()  anon authenticated
fn public.push_post_social()  anon authenticated
fn public.push_register(text, text, text, text)  authenticated
fn public.push_text(text, text, jsonb)  anon authenticated
fn public.push_unregister(text)  authenticated
fn public.push_unregister_all()  authenticated
fn public.push_when(uuid, timestamp with time zone)  anon authenticated
fn public.report(text, text, text, text)  authenticated
fn public.report_reasons()  anon authenticated
fn public.retention_overdue()  anon authenticated
fn public.room_freeze_at(uuid)  anon authenticated
fn public.room_info(text)  anon authenticated
fn public.room_list(text)  anon authenticated
fn public.room_post(text, text, uuid)  authenticated
fn public.round_close(uuid)  authenticated
fn public.round_start(uuid, uuid[], integer)  authenticated
fn public.round_vote(uuid, uuid)  authenticated
fn public.rsvp_for(uuid[])  authenticated
fn public.rsvp_set(uuid, text)  authenticated
fn public.runs_venue(uuid)  anon authenticated
fn public.seen()  anon authenticated
fn public.set_account_type(text, text)  authenticated
fn public.set_min_app_version(text, text)  authenticated
fn public.signed_in_recently()  authenticated
fn public.spark_answer(uuid, text)  authenticated
fn public.spark_audience()  authenticated
fn public.spark_cancel(uuid)  authenticated
fn public.spark_change_words(text, boolean, text, boolean)  anon authenticated
fn public.spark_create(text, text, timestamp with time zone, text, integer)  authenticated
fn public.spark_create(text, text, timestamp with time zone, text, integer, double precision, double precision)  authenticated
fn public.spark_create(text, text, timestamp with time zone, text, uuid[])  authenticated
fn public.spark_day(text)  anon authenticated
fn public.spark_edit(uuid, text, timestamp with time zone, text)  authenticated
fn public.spark_get(uuid)  authenticated
fn public.spark_here_day(text)  anon authenticated
fn public.spark_inbox()  authenticated
fn public.spark_mine()  authenticated
fn public.spark_people(uuid)  authenticated
fn public.spark_week(text)  anon authenticated
fn public.sparks_near(double precision, double precision, double precision)  authenticated
fn public.staff_alert()  anon authenticated
fn public.staff_alert_night()  anon authenticated
fn public.staff_appeal_settle(bigint, boolean)  anon authenticated
fn public.staff_appeals()  anon authenticated
fn public.staff_audit(bigint, integer)  authenticated
fn public.staff_backlog()  anon authenticated
fn public.staff_ban(uuid, text)  authenticated
fn public.staff_ban_author(text, text, text)  authenticated
fn public.staff_clear_name(uuid)  authenticated
fn public.staff_comment_hide(uuid, boolean)  authenticated
fn public.staff_comments(integer)  authenticated
fn public.staff_dj_save(uuid, text, text, text, text, text, text)  authenticated
fn public.staff_dj_verify(uuid, boolean)  authenticated
fn public.staff_djs_waiting()  authenticated
fn public.staff_event_delete(uuid)  authenticated
fn public.staff_event_save(uuid, text, text, text, uuid, text, text, text, text, text, boolean)  authenticated
fn public.staff_events(integer)  authenticated
fn public.staff_pending()  authenticated
fn public.staff_person(uuid)  authenticated
fn public.staff_post_hide(uuid, boolean)  authenticated
fn public.staff_posts_reported()  authenticated
fn public.staff_report_claim(bigint)  authenticated
fn public.staff_report_list(text, integer)  authenticated
fn public.staff_report_settle(text, text, boolean)  authenticated
fn public.staff_reports()  authenticated
fn public.staff_review(uuid, boolean, text)  authenticated
fn public.staff_unban(uuid)  authenticated
fn public.staff_venue_save(uuid, text, text, double precision, double precision)  authenticated
fn public.staff_verify(uuid, boolean)  authenticated
fn public.staff_waiting()  authenticated
fn public.swipe_set(text, text)  authenticated
fn public.swipes_reset()  anon authenticated
fn public.terms_now()  anon authenticated
fn public.terms_status()  authenticated
fn public.ticket_mark(text, text)  authenticated
fn public.ticket_state(text)  authenticated
fn public.tickets_mine()  authenticated
fn public.touch_updated_at()  anon authenticated
fn public.transfer_status()  authenticated
fn public.unblock_user(uuid)  authenticated
fn public.venue_comments(uuid, integer)  anon authenticated
fn public.venue_managers_of(uuid)  anon authenticated
fn public.venue_nights(uuid, timestamp with time zone, timestamp with time zone)  anon authenticated
fn public.venue_people()  anon authenticated
fn public.venue_push(uuid, text)  authenticated
fn public.venue_stats(uuid)  anon authenticated
fn public.version_lt(text, text)  anon authenticated
fn public.watch_add(text)  authenticated
fn public.watch_drop(text)  authenticated
fn public.watch_list()  anon authenticated
fn public.watch_ugc()  anon authenticated
fn public.waves_kept(integer)  authenticated
# the tables (and views) the browser roles may write whole
table public.cities  authenticated: insert update delete
table public.comments  authenticated: delete
table public.dj_follows  authenticated: insert update delete
table public.dj_sets  authenticated: insert update delete
table public.djs  authenticated: insert update delete
table public.event_types  authenticated: insert update delete
table public.events  authenticated: insert update delete
table public.friendships  authenticated: delete
table public.profile_settings  authenticated: insert update
table public.room_posts  authenticated: delete
table public.swipes  authenticated: insert update delete
table public.venues  authenticated: insert update delete
# the columns the browser roles may write where the whole table is not theirs
column public.checkins.show_friends  authenticated: update
column public.comments.author_id  authenticated: insert
column public.comments.body  authenticated: insert update
column public.comments.client_id  authenticated: insert
column public.comments.event_id  authenticated: insert
column public.comments.is_hidden  authenticated: update
column public.comments.parent_id  authenticated: insert
column public.feedback.author_id  anon: insert | authenticated: insert
column public.feedback.body  anon: insert | authenticated: insert
column public.feedback.build  anon: insert | authenticated: insert
column public.feedback.contact  anon: insert | authenticated: insert
column public.feedback.handled  authenticated: update
column public.feedback.kind  anon: insert | authenticated: insert
column public.feedback.platform  anon: insert | authenticated: insert
column public.feedback.screen  anon: insert | authenticated: insert
column public.feedback.status  authenticated: update
column public.friendships.addressee_id  authenticated: insert
column public.friendships.note  authenticated: insert
column public.friendships.requester_id  authenticated: insert
column public.friendships.status  authenticated: update
column public.profiles.bio  authenticated: update
column public.profiles.city_id  authenticated: update
column public.profiles.display_name  authenticated: update
column public.profiles.handle  authenticated: update
`;

// ------------------------------------------------------------ the database

const db = new PGlite();
await db.exec(await read("../test/supabase-shim.sql"));
await db.exec(`do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;`);
const setup = await read("../sql/setup-1-structure.sql");
await db.exec(setup);

console.log("\n— the files —");
{
  const inSetup = [...setup.matchAll(/^--  .*\((\d+)_[a-z0-9_]+\.sql\)\s*$/gm)].map((m) => Number(m[1]));
  const last = Math.max(...inSetup);
  check(inSetup.length > 0 && last >= 135, `setup-1-structure.sql runs: ${inSetup.length} files, the last ${last}`);
  if (ALL) {
    const later = (await readdir(new URL("../sql/", import.meta.url)))
      .map((f) => [f, f.match(/^(\d+)_[a-z0-9_]+\.sql$/)]).filter(([, m]) => m && Number(m[1]) > last)
      .sort((a, b) => Number(a[1][1]) - Number(b[1][1])).map(([f]) => f);
    for (const f of later) {
      let err = null;
      try { await db.exec(await read("../sql/" + f)); } catch (e) { err = e.message; }
      check(!err, `--all: ${f} runs on top`, err ?? "");
      if (err) { console.log(`\n${passed} passed, ${failed} failed`); process.exit(1); }
    }
    check(true, `--all: ${later.length} numbered file(s) after the setup (${later.join(", ") || "none"})`);
  }
}

// ------------------------------------------------------------ the reading

/* schemas that are ours: everything but the system's and auth (Supabase's own, a shim here) */
const OURS = `n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast', 'auth') and n.nspname not like 'pg_temp%' and n.nspname not like 'pg_toast_temp%'`;
const BROWSER = ["anon", "authenticated"];

async function inspect() {
  const q = async (s) => (await db.query(s)).rows;
  const tables = await q(`select format('%I.%I', n.nspname, c.relname) as t, c.relrowsecurity as rls
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p') and ${OURS} order by 1`);
  const definers = await q(`select format('%I.%I(%s)', n.nspname, p.proname, oidvectortypes(p.proargtypes)) as f,
      (select c from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%' limit 1) as sp
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where p.prosecdef and ${OURS} order by 1`);
  const views = await q(`select format('%I.%I', n.nspname, c.relname) as v, c.relkind as kind,
      coalesce(c.reloptions::text[] && array['security_invoker=true', 'security_invoker=on', 'security_invoker=1'], false) as invoker
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('v', 'm') and ${OURS} order by 1`);
  /* the schemas a browser role may create in: a definer's search_path must name none */
  const creatable = (await q(`select n.nspname as s from pg_namespace n
    where ${BROWSER.map((r) => `has_schema_privilege('${r}', n.oid, 'create')`).join(" or ")}`)).map((r) => r.s);

  const doors = [];
  const fns = await q(`select format('%I.%I(%s)', n.nspname, p.proname, oidvectortypes(p.proargtypes)) as f,
      array_remove(array[${BROWSER.map((r) => `case when has_function_privilege('${r}', p.oid, 'execute') then '${r}' end`).join(", ")}], null) as roles
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where ${OURS} order by 1`);
  for (const r of fns) if (r.roles.length) doors.push(`fn ${r.f}  ${r.roles.join(" ")}`);
  /* writes on the whole table (rows in, changed, out, emptied), then a column grant only
     where the whole table is not granted already */
  const ROLES = `unnest(array[${BROWSER.map((r) => `'${r}'`).join(", ")}]) with ordinality r(role, ro)`;
  const whole = await q(`select format('%I.%I', n.nspname, c.relname) as t, r.role, string_agg(p.priv, ' ' order by p.po) as privs
    from pg_class c join pg_namespace n on n.oid = c.relnamespace, ${ROLES},
      unnest(array['insert', 'update', 'delete', 'truncate']) with ordinality p(priv, po)
    where c.relkind in ('r', 'p', 'v', 'm', 'f') and ${OURS} and has_table_privilege(r.role, c.oid, p.priv)
    group by 1, 2, r.ro order by 1, r.ro`);
  const cols = await q(`select format('%I.%I.%I', n.nspname, c.relname, a.attname) as t, r.role, string_agg(p.priv, ' ' order by p.po) as privs
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped, ${ROLES},
      unnest(array['insert', 'update']) with ordinality p(priv, po)
    where c.relkind in ('r', 'p', 'v', 'm', 'f') and ${OURS}
      and not has_table_privilege(r.role, c.oid, p.priv) and has_column_privilege(r.role, c.oid, a.attnum, p.priv)
    group by 1, 2, r.ro order by 1, r.ro`);
  const line = (kind, rows) => {
    const by = new Map();
    for (const r of rows) by.set(r.t, [...(by.get(r.t) ?? []), `${r.role}: ${r.privs}`]);
    for (const [t, parts] of by) doors.push(`${kind} ${t}  ${parts.join(" | ")}`);
  };
  line("table", whole);
  line("column", cols);
  return { tables, definers, views, creatable, doors };
}

/* what is wrong with a reading: one list per rule, empty when it holds */
function judge({ tables, definers, views, creatable, doors }) {
  const known = KNOWN_DOORS.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  const pinned = (sp) => {
    if (!sp) return "no search_path";
    const list = sp.slice("search_path=".length).split(",").map((s) => s.trim().replace(/^"|"$/g, ""));
    if (list.includes("$user")) return "search_path has $user";
    const open = list.filter((s) => creatable.includes(s));
    return open.length ? `search_path names ${open.join(", ")}, a browser role may create there` : null;
  };
  return {
    noRls: tables.filter((t) => !t.rls).map((t) => t.t),
    loose: definers.map((d) => [d.f, pinned(d.sp)]).filter(([, why]) => why).map(([f, why]) => `${f} (${why})`),
    owner: views.filter((v) => (v.kind === "m" || !v.invoker) && !KNOWN_OWNER_VIEWS.includes(v.v)).map((v) => v.v),
    ownerGone: KNOWN_OWNER_VIEWS.filter((k) => !views.some((v) => v.v === k && (v.kind === "m" || !v.invoker))),
    added: doors.filter((d) => !known.includes(d)),
    gone: known.filter((d) => !doors.includes(d)),
    dupes: known.filter((d, i) => known.indexOf(d) !== i),
  };
}

const show = (list, n = 8) => list.slice(0, n).join(" ; ") + (list.length > n ? ` … and ${list.length - n} more` : "");

// ------------------------------------------------------------ the bait, as a real red run

const BAIT_SQL = `
  create table public.zz_bait (id int primary key, secret text);
  create function public.zz_bait_open() returns int language sql security definer as $$ select 1 $$;
  create view public.zz_bait_view as select id from public.zz_bait;
  revoke execute on function public.health() from public, anon;
`;
if (BAIT) {
  console.log("\n— CATALOG_BAIT: the bait is laid before the checks, this run has to go red —");
  await db.exec(BAIT_SQL);
}

// ------------------------------------------------------------ the checks

const now = await inspect();
if (PRINT) {
  console.log("\n— the doors as they are (paste between the backticks of KNOWN_DOORS) —\n");
  const heads = { fn: "# the functions the browser roles may run", table: "# the tables (and views) the browser roles may write whole",
                  column: "# the columns the browser roles may write where the whole table is not theirs" };
  let was = "";
  for (const d of now.doors) {
    const kind = d.split(" ")[0];
    if (kind !== was) { console.log(heads[kind]); was = kind; }
    console.log(d);
  }
}
const v = judge(now);

console.log("\n— every table has row level security —");
check(now.tables.length > 0 && v.noRls.length === 0, `${now.tables.length} tables, row level security on in each`, show(v.noRls));

console.log("\n— every security definer function pins its search_path —");
check(now.definers.length > 0 && v.loose.length === 0, `${now.definers.length} definer functions, search_path fixed in each`, show(v.loose));
console.log(`  (schemas a browser role may create in: ${now.creatable.join(", ") || "none"})`);

console.log("\n— every view runs as the reader —");
check(v.owner.length === 0, `${now.views.length} views, each security_invoker or on the short list (${KNOWN_OWNER_VIEWS.length})`, show(v.owner));
check(v.ownerGone.length === 0, "every view on the short list still runs as its owner", show(v.ownerGone));

console.log("\n— what the browser roles may run and write is the known list —");
check(v.dupes.length === 0, "the known list names each door once", show(v.dupes));
check(v.added.length === 0, "no door that is not on the known list", show(v.added));
check(v.gone.length === 0, "no door on the known list that is gone", show(v.gone));
{
  const count = (k) => now.doors.filter((d) => d.startsWith(k + " ")).length;
  const anon = now.doors.filter((d) => /(^| )anon(:| |$)/.test(d.replace(/^\S+ \S+/, ""))).length;
  console.log(`\n  ${count("fn")} functions to run, ${count("table")} tables and ${count("column")} columns to write; ${anon} of the doors open to anon`);
}

const ok = !v.noRls.length && !v.loose.length && !v.owner.length && !v.ownerGone.length && !v.added.length && !v.gone.length;
console.log(`\n  ${now.tables.length} tables, ${now.definers.length} functions, ${now.views.length} views, ${now.doors.length} open doors: ${ok ? "the known ones" : "NOT the known ones"}`);

// ------------------------------------------------------------ the keeper can see

if (!BAIT) {
  console.log("\n— the bait: each rule turns red when broken, and clean again after —");
  await db.exec("begin");
  await db.exec(BAIT_SQL);
  const b = judge(await inspect());
  await db.exec("rollback");
  check(b.noRls.includes("public.zz_bait"), "a table with no row security is caught", show(b.noRls));
  check(b.loose.some((l) => l.startsWith("public.zz_bait_open() (no search_path)")), "a definer function with no search_path is caught", show(b.loose));
  check(b.owner.includes("public.zz_bait_view"), "a view that runs as its owner is caught", show(b.owner));
  check(b.added.some((d) => d.startsWith("fn public.zz_bait_open()  anon")), "the new function, open to anon by default, is a new door", show(b.added));
  check(b.added.some((d) => d.startsWith("table public.zz_bait  anon:")), "the new table, writable by anon by default, is a new door", show(b.added));
  check(b.gone.some((d) => d.startsWith("fn public.health()")), "a function taken back from anon is a known door gone", show(b.gone));
  const again = await inspect();
  const same = JSON.stringify(judge(again)) === JSON.stringify(v) && again.doors.join("\n") === now.doors.join("\n");
  check(same, "the bait rolled back, the catalog reads as it did before it");
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
