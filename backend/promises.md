# The promises afterhours' database keeps

Nineteen sentences. Each says what a person can or cannot do, which SQL file enforces it
and which test proves it (file and the check's own words). `node test/setup.test.mjs`
reads this table and refuses a row whose test file or check is not there, so a test
that goes takes its promise with it, visibly. A change to who may do what edits this
file first, in the same commit. (The idea is KULA's `docs/promises.md`, 11.10.2026.)

| # | Promise | Enforced in | Proved by |
| --- | --- | --- | --- |
| 1 | Nobody can read anyone else's swipes; a friend sees only what you swiped right — on your page and on a night's page too. | `02_rls.sql`, `105_kept_friends_only.sql` | `views.test.mjs` · "but the swipes themselves are entirely closed to anonymous" |
| 2 | Nobody can make themselves an admin from a browser, nor take a reserved name or a banned handle as their own. | `02_rls.sql`, `107_handles_and_read_limits.sql` | `schema.test.mjs` · "there is exactly one admin" |
| 3 | A friendship is born pending and only the side that received it may accept. | `07_friends.sql` | `friends.test.mjs` · "a friendship cannot be INSERTed as already accepted" |
| 4 | Your settings are yours alone; nobody else reads or changes them. | `12_profiles.sql` | `profiles.test.mjs` · "someone else's settings cannot be changed" |
| 5 | The member list cannot be browsed; a stranger sees their own row and named cards — and a request you sent opens nothing until it is accepted. Since 131 the profile row is yours and the admin's alone: a friend reads your card, never the row (`alignment-joins.test.mjs` · "and the row of tobi is not read through the table (131, A-040)"); since 134 not even your own row gives `is_admin` through the table, `profile_me` does (`alignment-close.test.mjs` · "a member cannot select is_admin on her own row"). | `12_profiles.sql`, `25_people.sql`, `104_pending_request_privacy.sql`, `116_intro_hints.sql`, `122_person_card.sql`, `131_alignment_joins.sql`, `134_alignment_close.sql` | `profiles.test.mjs` · "a stranger sees only their own row" |
| 6 | Your export holds everything of yours and nothing of anybody else's; since 132 no id, email or word of anybody else at any depth, the records inside included (`alignment-close.test.mjs` · "R1-02: the export holds no id or email of anybody else, at any depth (keys included)"). | `14_export.sql`, `64_export_more.sql`, `132_alignment_fixes_people.sql` | `export.test.mjs` · "not their message" |
| 7 | A block closes both ways: no card, no search, no request, no wave, no message; in a shared group, a spark or a comment thread neither sees nor hears the other. Since 124 the bond row stays while the block lasts, and no reader counts it as a friendship (`alignment-joins.test.mjs` · "is_linked: no, for the one blocked (131)"); lifted, the bond is back as it was — for a block made since 124; one made before it (109 deleted the bond) brings no bond back when lifted (R2-12). Since 132 nobody is told of a block put on them: the block questions answer only about a block you put (`alignment-fixes-people.test.mjs` · "the blocked one does not hear of the block put on her (R2-01)"), and a request across a block gets the answer a hidden stranger gets. | `50_blocks.sql`, `57_doors.sql`, `59_dms.sql`, `109_blocks_everywhere.sql`, `110_venue_scope.sql`, `123_bonds.sql`, `124_blocks.sql`, `131_alignment_joins.sql`, `132_alignment_fixes_people.sql`, `133_alignment_fixes_safety.sql` | `blocks.test.mjs` · "the wave stops at the block" |
| 8 | A banned account writes nothing and, since 57, reads no feed, finds nobody; since 106 it swipes, checks in and reads no friend's kept nights either; since 132 and 133 every update and delete it sends is refused, also where the rule shows it no row (`alignment-fixes-safety.test.mjs` · "R3-10: every write of a closed account is refused"). Six doors stay open, all of them its own: the appeal, the data download, the deletion of the account (`alignment-fixes-people.test.mjs` · "a closed account deletes itself"), signing a phone out (`push_unregister`), reading and marking its own notifications, and `log_error` (a crash is no word to anyone) (`alignment-fixes-safety.test.mjs` · "the doors promise 8 keeps open: appeal, export, signing out, the bell, the crash log"). | `52_bans.sql`, `57_doors.sql`, `106_ban_and_guest_doors.sql`, `110_venue_scope.sql`, `131_alignment_joins.sql`, `132_alignment_fixes_people.sql`, `133_alignment_fixes_safety.sql` | `doors.test.mjs` · "a banned account: refused" |
| 9 | Nobody becomes a member of a group they were not added to; every group call asks first. | `44_groups.sql`, `57_doors.sql` | `groups.test.mjs` · "the table itself is closed" |
| 10 | A push never carries a member's words: a fixed sentence and a name, and since 130 only a name the reader may see; a conversation on your shelf pushes nothing (131). | `58_push_words.sql`, `130_push_recipients.sql`, `131_alignment_joins.sql` | `doors.test.mjs` · "the title still names who and where" |
| 11 | A direct message goes only between confirmed friends who can reach each other; a block, a closed or a deleted account closes the conversation without erasing it: neither writes, and the refusal never says block. | `59_dms.sql`, `125_dms.sql` | `dms-like-kula.test.mjs` · "the one blocked: cannot write, and the refusal reads word for word like any other" |
| 12 | A burst is bounded: twenty lines a minute in a chat, forty requests a day; two hundred searches and three hundred cards an hour, ten notes of feedback. | `53_trust.sql`, `59_dms.sql`, `107_handles_and_read_limits.sql` | `trust.test.mjs` · "the table itself is closed" |
| 13 | A deleted account leaves no row that names the person, only a hash and a day for 30 days, and its old token opens no door; its comments go, an answered one stays as a placeholder of nobody; a closed account may still delete itself. The last admin cannot delete theirs, and since 111 only a sign-in from the last ten minutes can delete (`terms-delete-reauth.test.mjs` · "an old sign-in cannot delete"). One exception: an account closed by the staff that deletes itself leaves a salted hash (sha256 with a server secret, read by nobody) of its email and its handle, so the same address comes back closed and the handle stays taken; the mark goes after 12 months (`alignment-fixes-safety.test.mjs` · "R1-07: after twelve months retention_prune lets it go"). The staff log keeps its lines about the person without the person (`alignment-fixes-safety.test.mjs` · "R1-05: no line of the staff log holds her id"), and a report the person made stays with nobody as its reporter (`alignment-fixes-safety.test.mjs` · "R3-03: the report she made stays, with no reporter"). | `12_profiles.sql`, `65_account_delete.sql`, `111_terms_and_delete_reauth.sql`, `120_person_status.sql`, `125_dms.sql`, `128_comments.sql`, `131_alignment_joins.sql`, `133_alignment_fixes_safety.sql`, `134_alignment_close.sql` | `delete-account.test.mjs` · "no row of any table still points at the person" |
| 14 | A guest is taken over only by the phone that holds its one-time secret; knowing the guest id is not enough. | `112_guest_merge_secret.sql` | `guest-merge-secret.test.mjs` · "the same secret a second time → refused" |
| 15 | Your photograph is seen by you, your friends, someone you are answering a request from, and, while your profile is discoverable, a member who opens your card by its handle; never by the one you asked, a guest, a closed account or across a block, and never as a list. | `24_photos.sql`, `115_photo_requests.sql` | `photo-requests.test.mjs` · "the one who asks does not see the face of the one asked" |
| 16 | A KULA account is linked to an afterhours person only by the server, with that account's own proof; nobody reads the link table, one KULA account links to one person, and today the door is shut. | `121_kula_door.sql` | `kula-door.test.mjs` · "the door is shut: a link asked from a browser is refused" |
| 17 | A comment is changed only by its author, within fifteen minutes, and says it was edited; a topic that goes leaves its replies under a placeholder; a reply across a block is refused in words that do not say block. | `128_comments.sql` | `comments-like-kula.test.mjs` · "at the 16th minute it is refused" |
| 18 | What you report is gone for you, whatever the staff decide; every decision of the staff, a failed one too, is kept in a log no member reads. You can report only what you can see, and the report door does not tell a hidden person from nobody (`alignment-fixes-safety.test.mjs` · "R3-01: a hidden stranger answers exactly as a handle that is not there (null, no error)"); its ceilings come first and count every try, so probing spends the hour (`alignment-fixes-safety.test.mjs` · "R3-02: ten probes of handles that are not there are ten tries on the hour (the count stays)"). | `126_reports.sql`, `127_moderation.sql`, `131_alignment_joins.sql`, `133_alignment_fixes_safety.sql` | `reports-like-kula.test.mjs` · "its hide stays" |
| 19 | Your notification records are yours: only you read them and mark them read, nothing crosses a block or reaches a closed account, and they go after 90 days. | `129_notifications.sql`, `131_alignment_joins.sql` | `notifications.test.mjs` · "tobi cannot mark lena's record" |

Known gaps, written down so they are not forgotten:

- Guests (anonymous sessions) pass `assert_member()`; what they may not do is refused
  write by write (`is_guest()` in the writers), not at one door. Since 106 a trigger
  (`guard_guest`) keeps them out of `friendships` and `sparks`; `profile_setup` stays open
  to them, because onboarding gives a guest a name it keeps when it becomes an account.
- Promise 10 has one exception: a room word (`venue_push`, 97) carries the line its
  community manager wrote, to the people of the room. Since 110 it holds no link and no
  watched word, goes once a day, and skips blocks, closed accounts and the nights switch.
  A community manager edits, deletes and reviews only the nights of a room they run (110).
- Two deliberate departures from KULA (design notes K5 and K12), told to the owner:
  K5 — two people with a block between them do not see each other's comments (KULA shows
  them); this is today's afterhours, the more protective reading of promise 7.
  K12 — a closed account stays signed in, because its objection and its data download run
  from there (KULA signs it out and has no objection). Taken from KULA: content comes back
  when the closing is lifted, the closing deletes no pending request, and a closed account
  carries no trust in a wave.
- K5 against K6 (R2-07, the owner's decision): because a blocked pair do not see each
  other's comments (K5), the one blocked can notice that the other's earlier comments are
  gone while a closed account's stay; together with a handle that still exists, that tells
  a block. Either K5 or the comments of a closed account would have to change.
- A staff call that is refused ("already decided", "another staff member is handling this
  report", "which action?") leaves no line in the staff log: the refusal rolls back with the
  call (R3-05). The decisions that go through are all logged (promise 18).
- `report()` answers the report's number, a running sequence: a member can estimate how many
  reports there are (R3-16). Returning nothing would change what the apps in the stores read.
- A reserved first word of a name can be passed with look-alike letters (Cyrillic а,
  full-width ａ, mathematical bold), as in KULA (R1-08); to be decided with KULA.
- Open: a request you sent to a hidden stranger stays in your outgoing list, while one sent
  across a block was never written (132). A blocked person who compares the two can tell
  them apart. Writing the request across a block would let a blocked person queue requests
  for the day the block is lifted, so it stays as it is until the owner decides.
