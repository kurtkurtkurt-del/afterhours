/* afterhours — joins the 9 SQL files into two pasteable parts.
   Instead of opening each file in the Supabase panel one by one, two
   presses of Run are enough.

     node tools/build-setup.mjs                                        */

import { readFile, writeFile } from "node:fs/promises";

const read = (d) => readFile(new URL("../sql/" + d, import.meta.url), "utf8");

const structure = [
  ["00_migrations.sql", "THE MIGRATION LOG — which files have been run"],
  ["01_schema.sql", "TABLES"],
  ["02_rls.sql", "RULES — the security lives here"],
  ["03_seed_catalog.sql", "CITIES, TYPES, VENUES"],
  ["04_seed_events.sql", "36 EVENTS"],
  ["06_views.sql", "DECK, KEPT, COUNTERS"],
  ["07_friends.sql", "FRIENDSHIP"],
  ["08_storage.sql", "POSTER STORE"],
  ["09_jobs.sql", "BACKGROUND JOBS"],
  ["11_world.sql", "THE WORLD — 54 CITIES, 106 NIGHTS"],
  ["12_profiles.sql", "PEOPLE PROFILES"],
  ["13_feedback.sql", "FEEDBACK"],
  ["14_export.sql", "TAKE YOUR DATA WITH YOU"],
  ["15_ticketmaster.sql", "REAL EVENTS — TICKETMASTER COLUMNS, WORLDWIDE DECK"],
  ["16_coverage.sql", "THE COVERAGE — EUROPE, KEY ASIA, NORTH AMERICA"],
  ["17_real_people.sql", "REAL PEOPLE — WHO KEPT A NIGHT, AND THE WAY YOU REACH THEM"],
  ["18_geo.sql", "THE MAP — WHERE A NIGHT IS, AND WHAT IS NEAR YOU"],
  ["19_checkins.sql", "CHECK-IN, THE CARD, THE ROOM"],
  ["20_djs.sql", "DJS, SETS, FOLLOWS"],
  ["21_sound.sql", "THE SOUND STORE"],
  ["22_hardening.sql", "HARDENING — WHAT THE REVIEW CLOSED"],
  ["23_checkin_open.sql", "CHECK-IN, OPEN — NO DOOR TEST, NO WINDOW"],
  ["24_photos.sql", "THE PHOTOGRAPH — YOURS TO SET, YOUR FRIENDS TO SEE"],
  ["25_people.sql", "FINDING PEOPLE — SEARCH AND SUGGESTIONS"],
  ["26_push.sql", "PUSH NOTIFICATIONS — REQUESTS, ACCEPTS, MATCHES, OUT NOW"],
  ["27_sparks.sql", "SPARKS — NIGHTS YOU START, INVITES TO FRIENDS"],
  ["28_spark_waves.sql", "SPARKS REACH A WAVE — FRIENDS, THEIR FRIENDS, ONE STEP FURTHER"],
  ["29_profile_more.sql", "MORE OF YOU — LONGER BIO, ABOUT, LINKS TO OTHER NETWORKS"],
  ["30_spark_map.sql", "SPARKS ON THE MAP — A SPOT, BLURRED FOR STRANGERS"],
  ["31_past_feed.sql", "THE PAST FEED — PHOTOS OF NIGHTS THAT HAPPENED"],
  ["32_rsvp.sql", "WHO IS COMING — IN, MAYBE, OUT, FOR FRIENDS"],
  ["33_waves.sql", "THE WAVES — NIGHTS KEPT BY FRIENDS OF FRIENDS"],
  ["34_spark_push.sql", "SPARKS SAY SO — A PUSH WHEN ONE REACHES YOU, AND WHEN SOMEONE IS IN"],
  ["35_spark_people.sql", "WHO ANSWERED A SPARK — NAMES FOR THE HOST AND FOR WHOEVER IS IN"],
  ["36_person_cards.sql", "THE COLLECTION OF A FRIEND, ON THEIR PROFILE"],
  ["37_offline.sql", "WRITES MADE OFFLINE — A SECOND TRY CHANGES NOTHING"],
  ["38_profile_lists.sql", "WHATSAPP AMONG THE LINKS, AND THE LISTS UNDER A PROFILE"],
  ["39_spark_kinds.sql", "EIGHT MORE SPARKS"],
  ["40_event_about.sql", "WHO IS THIS — A FEW LINES ABOUT THE ACT ON A NIGHT"],
  ["41_account_types.sql", "ACCOUNT TYPES — USER, DJ, COMMUNITY MANAGER, ADMIN"],
  ["42_staff.sql", "THE STAFF — ADMIN PANEL, COMMUNITY MANAGERS, DJ PAGES, THE LOG"],
  ["43_event_submit.sql", "NIGHTS SENT IN BY PEOPLE, LET THROUGH BY THE STAFF"],
  ["44_groups.sql", "GROUPS — FRIENDS WHO FIND A NIGHT TOGETHER"],
  ["45_posts.sql", "POSTS — A PHOTO AND A FEW WORDS FOR YOUR FRIENDS"],
  ["46_group_plans.sql", "A GROUP DECIDES — VOTES, THE PLAN, TICKETS, THE CHAT"],
  ["47_group_nights.sql", "THE NIGHT AND AFTER — GROUP NIGHTS, THE ALBUM, NUMBERS, ALSO THERE"],
  ["48_group_push.sql", "GROUPS AND POSTS SAY SO — PUSH NOTIFICATIONS"],
  ["49_design_reads.sql", "WHAT THE NEW DESIGNS READ — JOIN FACES, THE PHOTO WALL, PEOPLE BY ROLE"],
  ["50_blocks.sql", "BLOCKING SOMEONE — NO CARD, NO REQUEST, NO WAVE"],
  ["51_safety.sql", "WHAT THE STORES REQUIRE — THE TERMS, REPORTS, CLIENT ERRORS"],
  ["52_bans.sql", "CLOSING AN ACCOUNT — THE STAFF BAN, THE DATABASE REFUSES"],
  ["53_trust.sql", "TRUST — DJ PAGES CHECKED, ADMINS, NOTICES, LIMITS, BLOCKS IN GROUPS"],
  ["54_upkeep.sql", "UPKEEP — OLD GUESTS GO, THE STAFF ARE ALERTED"],
  ["55_post_social.sql", "LIKES AND COMMENTS ON POSTS"],
  ["56_spark_kinds_2.sql", "TWENTY MORE SPARKS"],
  ["57_doors.sql", "THE DOOR — WHO IS ASKING, WHO MAY BE SEEN"],
  ["58_push_words.sql", "A PUSH SAYS A SENTENCE AND A NAME, NEVER THE WORDS"],
  ["59_dms.sql", "DIRECT MESSAGES"],
  ["60_tickets.sql", "DID YOU GET YOUR TICKET"],
  ["61_travel.sql", "TRAVEL GROUPS"],
  ["62_group_covers.sql", "A GROUP COVER FROM THE SHELF"],
  ["63_previews.sql", "LISTEN TO THE ARTIST"],
  ["64_export_more.sql", "THE EXPORT — YOUR MESSAGES AND TICKET ANSWERS TOO"],
  ["65_account_delete.sql", "DELETING AN ACCOUNT — THE LAST ADMIN, THE GROUP OWNER"],
  ["66_keep_past_nights.sql", "A NIGHT THAT HAPPENED STAYS — RETIRED, NOT DELETED; PRUNED ONLY WHEN UNTOUCHED"],
  ["67_deck_today.sql", "THE DECK DOES NOT DEPEND ON THE CLOCK JOB — PAST SYNCED NIGHTS LEAVE BY DATE"],
  ["68_report_answered.sql", "THE PERSON WHO REPORTED HEARS THE OUTCOME"],
  ["69_rsvp_push.sql", "I AM IN REACHES THE FRIENDS ON THAT NIGHT"],
  ["70_blocks_and_dm_reports.sql", "A BLOCK REACHES EVERY READER; A DIRECT MESSAGE CAN BE REPORTED"],
  ["71_health_more.sql", "HEALTH SAYS WHEN THE SYNC LAST RAN AND WHETHER PUSHES ARE STUCK"],
  ["72_night_changed.sql", "A CHANGED OR CANCELLED NIGHT TELLS THE PEOPLE ON IT"],
  ["73_messages_go.sql", "THE MESSAGES OF A DELETED ACCOUNT GO WITH IT"],
  ["74_ban_stays.sql", "A BAN STAYS — THE ADDRESS COMES BACK BANNED, THE HANDLE STAYS TAKEN"],
  ["75_spark_off.sql", "A SPARK TAKEN BACK TELLS THE PEOPLE WHO SAID IN"],
  ["76_sent_nights.sql", "A NIGHT SENT IN — THE SENDER HEARS, CAN TAKE IT BACK; STALE ONES LEAVE THE QUEUE"],
  ["77_reserved_handles.sql", "SOME NAMES BELONG TO NOBODY — ADMIN, AFTERHOURS, SUPPORT"],
  ["78_min_version.sql", "THE OLDEST APP THAT STILL WORKS"],
  ["79_word_watch.sql", "WORDS THE STAFF WANT TO SEE — WATCHED, NOT REFUSED"],
  ["80_guest_merge.sql", "WHAT A GUEST KEPT COMES ALONG"],
  ["81_posts_off.sql", "POSTS ARE OFF"],
  ["82_leftovers.sql", "A FILE GOES WITH ITS ROW"],
  ["83_dj_after.sql", "A DJ PAGE AFTER THE DJ"],
  ["84_report_snapshot.sql", "A REPORT KEEPS A COPY"],
  ["85_appeals.sql", "A CLOSED ACCOUNT MAY OBJECT"],
  ["86_person_file.sql", "THE FILE ON A PERSON; WHO MAY OPEN A CLOSED ACCOUNT"],
  ["87_cron_health.sql", "IS THE CLOCK RUNNING"],
  ["88_checkin_truth.sql", "A CHECK-IN THAT MEANS SOMETHING"],
  ["89_export_all.sql", "THE EXPORT, WHOLE"],
  ["90_dm_seen.sql", "WHO HAS READ WHAT, KEPT BY THE SERVER"],
  ["91_checksums.sql", "A FILE REMEMBERS ITS OWN TEXT"],
  ["92_timezones.sql", "THE HOUR A NIGHT STARTS, IN ITS OWN CITY"],
  ["93_staff_backlog.sql", "WHAT THE STAFF HAVE LEFT WAITING"],
  ["94_retention.sql", "WHAT IS KEPT, AND FOR HOW LONG"],
  ["95_past_night_page.sql", "A NIGHT THAT HAPPENED STILL HAS ITS PAGE"],
  ["96_spark_edit.sql", "A SPARK CAN BE CHANGED AFTER IT WENT OUT"],
  ["97_venue_desk.sql", "THE VENUE DESK: COMMUNITY MANAGERS RUN THEIR ROOMS"],
  ["98_spark_days.sql", "THE SPARKS OF THE DAY, WRITTEN BY THE NIGHT AGENT"],
  ["99_spark_week.sql", "THE SPARKS OF THE WEEK"],
  ["100_storage_queue.sql", "A FILE THAT CANNOT GO AT ONCE WAITS IN A QUEUE"],
  ["101_people_map.sql", "YOUR PEOPLE AS A MAP"],
  ["102_people_places.sql", "WHERE YOUR PEOPLE ARE"],
  ["103_people_map_cities.sql", "YOUR PEOPLE MAP KNOWS THE CITY"],
  ["104_pending_request_privacy.sql", "A PENDING REQUEST OPENS NO PROFILE ROW"],
  ["105_kept_friends_only.sql", "WHAT YOU KEPT IS FOR YOUR FRIENDS ONLY"],
  ["106_ban_and_guest_doors.sql", "A CLOSED ACCOUNT SWIPES NOTHING, A GUEST BEFRIENDS NOBODY"],
  ["107_handles_and_read_limits.sql", "A HANDLE OBEYS THE RULES, READS HAVE A CEILING"],
  ["108_show_friends_cards.sql", "A HIDDEN CHECK-IN STAYS HIDDEN ON EVERY CARD"],
  ["109_blocks_everywhere.sql", "A BLOCK CLOSES EVERYWHERE"],
  ["110_venue_scope.sql", "A ROOM REACHES ONLY ITS OWN NIGHTS AND PEOPLE"],
  ["111_terms_and_delete_reauth.sql", "THE TERMS ON THE SERVER, A FRESH SIGN-IN TO DELETE"],
  ["112_guest_merge_secret.sql", "A GUEST IS TAKEN OVER ONLY WITH ITS OWN SECRET"],
  ["113_about_skips.sql", "WHO IS THIS, LOOKED FOR AND NOT FOUND"],
  ["114_group_asks.sql", "A GROUP INVITES, IT DOES NOT GRAB"],
  ["115_photo_requests.sql", "THE FACE ON A REQUEST, AND ON AN OPEN CARD"],
  ["116_intro_hints.sql", "ASK FOR AN INTRO, WITH WHAT THE CIRCLE ALREADY SHOWS"],
  ["117_poster_uploads.sql", "A MEMBER HANGS THEIR OWN POSTER"],
  ["118_cities_offered.sql", "THE CITIES THE SERVICE OFFERS"],
  ["119_spark_kinds_3.sql", "SIXTY-ONE MORE SPARKS"],
  ["120_person_status.sql", "A PERSON HAS ONE STATUS, A DELETION LEAVES A MARK THAT NAMES NOBODY"],
  ["121_kula_door.sql", "THE DOOR TO KULA, BUILT AND SHUT"],
  ["122_person_card.sql", "THE PERSON CARD — ONE DOOR, ONE LIST OF FIELDS, A NAME THAT OBEYS"],
  ["123_bonds.sql", "THE BOND — ONE ROW, ONE WAY, A NOTE"],
  ["124_blocks.sql", "A BLOCK CUTS CONTACT, THE BOND STAYS"],
  ["125_dms.sql", "A CONVERSATION STAYS — CLOSED, SHELVED, ANSWERED, TAKEN BACK"],
  ["126_reports.sql", "A REPORT — FOUR STATES, SEVEN REASONS, HIDDEN FROM WHO REPORTED IT"],
  ["127_moderation.sql", "ONE DOOR FOR EVERY DECISION, AND A LOG THAT KEEPS THE FAILED ONES"],
  ["128_comments.sql", "A COMMENT — FIFTEEN MINUTES TO CHANGE, A PLACEHOLDER KEEPS THE REPLIES"],
  ["129_notifications.sql", "A RECORD OF WHAT REACHED YOU"],
  ["130_push_recipients.sql", "ONE GATE FOR EVERY PUSH"],
  ["131_alignment_joins.sql", "THE SEVEN PACKAGES JOINED"],
  ["132_alignment_fixes_people.sql", "THE PERSON SIDE, AFTER A SECOND PAIR OF EYES"],
  ["133_alignment_fixes_safety.sql", "THE SAFETY SIDE, AFTER A SECOND PAIR OF EYES"],
  ["134_alignment_close.sql", "THE ALIGNMENT CLOSED"],
  ["135_alignment_owner_calls.sql", "TWO CALLS OF THE OWNER: COMMENTS ACROSS A BLOCK, A LINE IN A CLOSED CONVERSATION"],
  ["136_push_sign_out_everywhere.sql", "SIGN OUT EVERYWHERE TAKES EVERY PHONE OFF THE PUSH LIST"],
  ["137_staff_calls_logged.sql", "THE STAFF CALLS THAT LEFT NO LINE NOW LEAVE ONE"],
  ["138_admission_door.sql", "THE DOOR, BUILT AND SHUT: IS THIS PERSON LET IN, ASKED IN ONE PLACE"],
  ["139_sweep_checks.sql", "EACH SWEEP, AND WHAT IT SHOULD HAVE TAKEN"],
  ["140_table_grants.sql", "THE BROWSER ROLES LOSE THE TABLE RIGHTS ROW SECURITY CANNOT HOLD"],
];

/* The Supabase editor splits a paste with a naive parser that counts quotes, comments
   included (seed.test.mjs): one ASCII apostrophe in a comment flips the count and the
   next lines are read as code. A file may carry one in a whole-line comment (some of
   120 to 130 do, and an applied file is not edited); the pasteable copy gets the
   typographic ’ there instead. Only lines that are nothing but a comment are touched,
   so no code and no string changes, and the numbered files keep their text and hash. */
const plainQuotesOutOfComments = (text) =>
  text.split("\n").map((line) => (/^\s*--/.test(line) ? line.replaceAll("'", "’") : line)).join("\n");

/* A visible version stamp goes at the top of the file, so one look at the
   editor tells you which copy is sitting there. The clipboard has proven
   unreliable. */
const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");

let one = `-- ============================================================
--  afterhours — SETUP 1 / 2 : THE STRUCTURE
--  VERSION: ${stamp}   ← if the editor shows this line, it is the right copy
--
--  In the Supabase panel: SQL Editor → New query → paste this file
--  IN FULL → Run.
--
--  When it finishes you should see "Success. No rows returned".
--  Then run setup-2-comments.sql the same way.
--
--  GENERATED FILE — source: backend/tools/build-setup.mjs
-- ============================================================
`;

for (const [file, heading] of structure) {
  one += `\n\n-- ============================================================\n`;
  one += `--  ${heading}   (${file})\n`;
  one += `-- ============================================================\n\n`;
  one += plainQuotesOutOfComments(await read(file));
}

const two = `-- ============================================================
--  afterhours — SETUP 2 / 2 : SAMPLE COMMENTS
--  VERSION: ${stamp}
--
--  Run setup-1-structure.sql first.
--  The sample conversations in the beforehours panel: 180 topics, 131
--  replies. This is MADE-UP sample data; the site works without it, the
--  comment area simply looks empty.
--
--  GENERATED FILE — source: backend/tools/build-setup.mjs
-- ============================================================

` + await read("05_seed_comments.sql");

await writeFile(new URL("../sql/setup-1-structure.sql", import.meta.url), one);
await writeFile(new URL("../sql/setup-2-comments.sql", import.meta.url), two);

console.log("setup-1-structure.sql  " + Buffer.byteLength(one).toLocaleString() + " bytes");
console.log("setup-2-comments.sql   " + Buffer.byteLength(two).toLocaleString() + " bytes");
