/* afterhours — a report as the sister app keeps one, and what a member sends in (126)
   The record moves to the sister app's shape (seven reasons, four states, type, context,
   owner, evidence), the rows already there are carried over, a second report is a new row,
   the reporter must see what they report and no longer sees it after, a deleted account
   leaves no name in what was reported about it, and feedback and crash reports follow the
   sister app's limits. Loads 00…119 (setup) and 126 only. */

import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";

const read = (y) => readFile(new URL(y, import.meta.url), "utf8");
let passed = 0, failed = 0;
const check = (k, name, extra = "") => {
  if (k) { passed++; console.log("  ✓ " + name); }
  else { failed++; console.log("  ✗ " + name + (extra ? "  → " + extra : "")); }
};
process.on("unhandledRejection", (e) => { console.log("\nERROR: " + ((e && e.message) || e)); if (e && e.where) console.log(e.where); process.exit(1); });

const db = new PGlite();
for (const d of ["../test/supabase-shim.sql", "../sql/setup-1-structure.sql"]) await db.exec(await read(d));

const id = (c) => `${c.repeat(8)}-1111-1111-1111-111111111111`;
const [A, B, C, D, E, F, H, X, CM, AD, G] = ["a", "b", "c", "d", "e", "f", "7", "8", "9", "6", "5"].map(id);
const now = () => Math.floor(Date.now() / 1000);
const as = (u, extra = {}) => db.exec(`set role authenticated; set request.jwt.claims = '${JSON.stringify({ sub: u, ...extra })}';`);
/* a session signed in a minute ago: delete_account (111) wants a fresh one */
const asFresh = (u) => as(u, { amr: [{ method: "password", timestamp: now() - 60 }] });
const asGuest = (u) => as(u, { is_anonymous: true });
const asAnon = () => db.exec(`set role anon; set request.jwt.claims = '';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const one = async (sql) => (await db.query(sql)).rows[0];
const rows = async (sql) => (await db.query(sql)).rows;

await asService();
for (const [u, h] of [[A, "ada"], [B, "berk"], [C, "cem"], [D, "dora"], [E, "emre"], [F, "fenna"], [H, "hale"], [X, "xena"], [CM, "cmone"], [AD, "admin1"], [G, null]]) {
  await db.exec(`insert into auth.users (id, email) values ('${u}', ${h ? `'${h}@x'` : "null"})`);
  if (h) await db.exec(`update public.profiles set handle = '${h}', display_name = '${h}' where id = '${u}'`);
}
await db.exec(`update public.profiles set bio = 'i sell things', about = 'call me' where id = '${B}'`);
await db.exec(`update public.profiles set account_type = 'community_manager' where id = '${CM}'`);
await db.exec(`update public.profiles set is_admin = true, account_type = 'admin' where id = '${AD}'`);
const night = (await one(`select id, title from public.events where is_published order by starts_at nulls last limit 1`));
const comment = async (who, body) => (await one(`insert into public.comments (event_id, author_id, author_name, body) values ('${night.id}', '${who}', 'x', '${body}') returning id`)).id;

/* ------------------------------------------------------------ rows from before 126 */
/* 126 is in the setup since the merge: its state trigger would settle these rows as they go in.
   Rows from before 126 had no state yet, so the trigger rests while they are written. */
await db.exec(`alter table public.reports disable trigger reports_state`);
const c0 = await comment(B, "an old rude line");
const cOld = await comment(B, "another old line");
await db.exec(`insert into public.reports (reporter_id, kind, target, reason) values ('${C}', 'comment', '${c0}', 'insults')`);
await db.exec(`insert into public.reports (reporter_id, kind, target, reason, handled) values ('${E}', 'comment', '${cOld}', null, true)`);
await db.exec(`insert into public.staff_log (actor_id, action, target, target_id) values ('${CM}', 'keep', 'report:comment', '${cOld}')`);
await db.exec(`insert into public.reports (reporter_id, kind, target, reason, handled) values ('${F}', 'profile', '${D}', 'fake', true)`);
const watched = (await one(`select word from public.watch_words where word = 'siktir'`)).word;
const cWatch = await comment(B, `oh ${watched} off`);

await db.exec(`alter table public.reports enable trigger reports_state`);
for (const f of ["../sql/126_reports.sql", "../sql/126_reports.sql"]) await db.exec(await read(f));
await db.exec(await read("../sql/131_alignment_joins.sql"));  // 131 lays over what 126 redefines again
/* and the fixes after the review lay over 131 (133 holds the report door now) */
for (const f of ["132_alignment_fixes_people", "133_alignment_fixes_safety", "134_alignment_close", "135_alignment_owner_calls"]) await db.exec(await read(`../sql/${f}.sql`));

console.log("\n— the rows already there —");
{
  const r = await one(`select * from public.reports where target = '${c0}' and reporter_id = '${C}'`);
  check(r.reason === "Other" && r.details === "insults", "free words become the details, the reason Other", `${r.reason} / ${r.details}`);
  check(r.type === "COMMENT" && r.target_id === c0 && r.context_id === night.id && r.target_owner_id === B, "type, id, context and owner filled in");
  check(r.status === "PENDING" && r.handled === false, "an open one is PENDING");
  const w = await one(`select * from public.reports where target = '${cWatch}'`);
  check(w && w.reason === "filter" && w.details === watched && w.reporter_id === B, "the word watch row: reason filter, the word as details");
  check((await one(`select status from public.reports where target = '${cOld}'`)).status === "DISMISSED", "settled with keep in the log: DISMISSED");
  check((await one(`select status from public.reports where target = '${D}'`)).status === "RESOLVED", "settled otherwise: RESOLVED");
  check((await one(`select count(*)::int as n from public.reports where reason <> 'filter' and not (reason = any (public.report_reasons()))`)).n === 0, "every reason is on the list");
}

/* the people and things of the rest */
await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${D}', '${A}'), ('${A}', '${E}')`);
await db.exec(`insert into public.checkins (user_id, event_id) values ('${A}', '${night.id}')`);
const c1 = await comment(B, "you are all idiots");
const c2 = await comment(B, "a second line");
const cHidden = await comment(B, "hidden by the staff");
await db.exec(`update public.comments set is_hidden = true where id = '${cHidden}'`);
const cD = await comment(D, "dora talks");
const cE = await comment(E, "emre talks");
const cA = await comment(A, "ada talks");
const room = (await one(`insert into public.room_posts (event_id, user_id, body) values ('${night.id}', '${B}', 'room noise') returning id`)).id;
const spark = (await one(`insert into public.sparks (host_id, kind, title, place, starts_at) values ('${B}', 'grill', 'a fake grill', 'the park', now() + interval '1 day') returning id`)).id;
await db.exec(`insert into public.spark_invites (spark_id, user_id) values ('${spark}', '${A}')`);
await db.exec(`insert into public.dm_threads (id, a, b) values ('33333333-0000-0000-0000-000000000001', '${A}', '${B}')`);
const dm = (await one(`insert into public.dm_messages (thread_id, user_id, body) values ('33333333-0000-0000-0000-000000000001', '${B}', 'pay me') returning id`)).id;
const dmMine = (await one(`insert into public.dm_messages (thread_id, user_id, body) values ('33333333-0000-0000-0000-000000000001', '${A}', 'no') returning id`)).id;

console.log("\n— making one —");
let r1;
{
  await as(A);
  r1 = (await one(`select public.report('comment', '${c1}', 'rude words') as id`)).id;
  check(Number(r1) > 0, "the call of today (three arguments) works and answers the id");
  await asService();
  const r = await one(`select * from public.reports where id = ${r1}`);
  check(r.reason === "Other" && r.details === "rude words", "its words are the details, the reason Other");
  check(r.type === "COMMENT" && r.context_id === night.id && r.target_owner_id === B && r.target_name === "Comment by berk", "the thing named as the sister app names it", JSON.stringify([r.type, r.target_name]));
  check(r.evidence.excerpt === "you are all idiots" && r.evidence.authorName === "berk" && r.evidence.parentItemId === night.id && r.evidence.parentItemTitle === night.title, "the evidence in the sister app's fields", JSON.stringify(r.evidence));
  check(r.snapshot && r.snapshot.author_id === B && r.snapshot.text === "you are all idiots", "the copy of 84 is still written");
  check(r.status === "PENDING" && r.handled === false, "born PENDING");

  await as(A);
  const s = (await one(`select public.report('spark', '${spark}', 'spam or fake content', 'there is no grill') as id`)).id;
  await asService();
  const rs = await one(`select * from public.reports where id = ${s}`);
  check(rs.reason === "Spam or fake content" && rs.details === "there is no grill" && rs.type === "ITEM", "one of the seven (any case) and the details apart", JSON.stringify([rs.reason, rs.details]));
  check(rs.evidence.title === "a fake grill" && rs.evidence.contentType === "spark", "a spark's evidence: title and kind");

  await as(A);
  const m = (await one(`select public.report('dm_message', '${dm}', 'Scam or fraud') as id`)).id;
  await asService();
  const rm = await one(`select * from public.reports where id = ${m}`);
  check(rm.type === "MESSAGE" && rm.context_id === "33333333-0000-0000-0000-000000000001" && rm.evidence.chatType === "DIRECT" && rm.evidence.chatId === rm.context_id, "a message: the thread as context and chatId");

  await as(A);
  check(/2000/.test(await fails(`select public.report('room_post', '${room}', 'Other', '${"x".repeat(2001)}')`) ?? ""), "details over 2000 are refused");
  /* 133 (R3-20): no error the old app would show raw; the open report answers */
  const twice = (await one(`select public.report('comment', '${c1}', 'again') as id`)).id;
  check(String(twice) === String(r1), "a second report while the first is open: the same report, quietly (133)", `${twice} vs ${r1}`);
  await db.exec(`select public.report('room_post', '${room}', null)`);
  await asService();
  check((await one(`select reason, details from public.reports where target = '${room}'`)).reason === "Other", "no reason given: Other");
}

console.log("\n— a second report is a new row —");
{
  await as(A);
  const p1 = (await one(`select public.report('profile', 'berk', 'Impersonation', 'not the real berk') as id`)).id;
  await asService();
  await db.exec(`update public.reports set status = 'DISMISSED' where id = ${p1}`);
  await as(A);
  const p2 = (await one(`select public.report('profile', 'berk', 'Harassment or bullying') as id`)).id;
  await asService();
  const both = await rows(`select id, status, reason, details from public.reports where reporter_id = '${A}' and kind = 'profile' order by id`);
  check(p2 !== p1 && both.length === 2, "the second report is its own row", JSON.stringify(both));
  check(both[0].status === "DISMISSED" && both[0].reason === "Impersonation" && both[0].details === "not the real berk", "the first keeps its state and its words");
  check(both[1].status === "PENDING" && both[1].reason === "Harassment or bullying", "the second is open");
  await db.exec(`update public.reports set status = 'RESOLVED' where id = ${r1}`);
  await as(A);
  const again = (await one(`select public.report('comment', '${c1}', 'still rude') as id`)).id;
  check(Number(again) > Number(r1), "a closed comment report: reported again, a new row");
}

console.log("\n— hidden from the reporter —");
{
  await as(A);
  check((await one(`select public.hidden_by_report('comment', '${c1}') as h`)).h === true, "the reported comment is hidden from the reporter");
  check((await one(`select public.hidden_by_report('spark', '${spark}') as h`)).h === true, "and the spark");
  check((await one(`select public.hidden_by_report('dm_message', '${dm}') as h`)).h === true, "and the message");
  check((await one(`select public.hidden_by_report('profile', '${B}') as h`)).h === false, "a profile is not hidden (it is blocked, not hidden)");
  check((await one(`select public.hidden_by_report('comment', '${c2}') as h`)).h === false, "what was not reported is not hidden");
  await as(C);
  check((await one(`select public.hidden_by_report('comment', '${c1}') as h`)).h === false, "someone else still sees it");
  await asAnon();
  check((await one(`select public.hidden_by_report('comment', '${c1}') as h`)).h === false, "signed out: nothing hidden");
  await asService();
  await db.exec(`update public.reports set status = 'DISMISSED' where target = '${c1}' and status = 'PENDING'`);
  await as(A);
  check((await one(`select public.hidden_by_report('comment', '${c1}') as h`)).h === true, "dismissed by the staff: still hidden, for good");
  await as(B);
  check((await one(`select public.hidden_by_report('comment', '${cWatch}') as h`)).h === false, "the word watch hides nothing from the author");
  check(Boolean(await fails(`select * from public.report_hides`)), "the table itself is closed");
}

console.log("\n— the reporter must see it —");
{
  /* 133 (R3-01, R3-02): a thing the reporter cannot see answers null, no error, so the try stays
     counted; the hour starts fresh here (every try before counted) */
  await asService();
  await db.exec(`delete from public.read_counts`);
  const val = async (sql) => { try { return Object.values((await db.query(sql)).rows[0])[0]; } catch (e) { return "ERR " + e.message; } };
  const nothing = async (sql) => (await val(sql)) === null;
  await as(C);
  check(await nothing(`select public.report('comment', '${cHidden}', null)`), "a comment the staff hid");
  await as(A);
  /* 135 (K5′): a comment across a block is read, so it may be reported, as on KULA */
  check(Number(await val(`select public.report('comment', '${cD}', null)`)) > 0, "a comment of someone who blocked you is reported (135, K5′)");
  check(Number(await val(`select public.report('comment', '${cE}', null)`)) > 0, "and one of someone you blocked (135, K5′)");
  await as(C);
  check(await nothing(`select public.report('room_post', '${room}', null)`), "a room line, not checked in to the night");
  check(await nothing(`select public.report('spark', '${spark}', null)`), "a spark out of your reach");
  check(await nothing(`select public.report('dm_message', '${dm}', null)`), "a message of a thread you are not in");
  const blocker = await val(`select public.report('profile', 'dora', null)`);
  await as(A);
  const blockedMe = await val(`select public.report('profile', 'dora', null)`);
  const none = await val(`select public.report('profile', 'nobody_here', null)`);
  check(Number(blocker) > 0, "cem may report dora's profile", String(blocker));
  check(blockedMe === null && none === null, "dora blocked ada: her profile answers as one that is not there (D-044)", `${blockedMe} | ${none}`);
  check((await fails(`select public.report('profile', 'emre', 'Harassment or bullying')`)) === null, "a profile you blocked may be reported");
  check(/yours/.test(await fails(`select public.report('comment', '${cA}', null)`) ?? ""), "your own comment: that is yours (F-048)");
  check(/yours/.test(await fails(`select public.report('profile', 'ada', null)`) ?? ""), "your own profile");
  check(/yours/.test(await fails(`select public.report('dm_message', '${dmMine}', null)`) ?? ""), "your own message");
  check(await nothing(`select public.report('nonsense', 'x', null)`), "an unknown kind");
  check(await nothing(`select public.report('comment', '00000000-0000-0000-0000-000000000000', null)`), "a thing that is not there");
}

console.log("\n— who may report —");
let xr;
{
  await asAnon();
  check(Boolean(await fails(`select public.report('comment', '${c2}', null)`)), "signed out: no");
  await asGuest(G);
  check(/account/.test(await fails(`select public.report('comment', '${c2}', null)`) ?? ""), "a guest makes an account first");
  await as(X);
  xr = (await one(`select public.report('comment', '${c2}', 'Spam or fake content') as id`)).id;
  check(Number(xr) > 0, "xena reports before she is closed");
  await as(CM);
  await db.exec(`select public.staff_ban('${X}', 'spam')`);
  await as(X);
  check(/closed/.test(await fails(`select public.report('comment', '${c0}', null)`) ?? ""), "a closed account reports nothing");
  check((await one(`select public.hidden_by_report('comment', '${c2}') as h`)).h === true, "its hide stays");
  check(Boolean(await fails(`select * from public.reports`)), "the reports table is closed to members");
}

console.log("\n— the limits —");
{
  await asService();
  const lots = [];
  for (let i = 0; i < 11; i++) lots.push(await comment(B, `line ${i}`));
  await as(F);
  let ok = 0, last = null;
  for (const c of lots) { const e = await fails(`select public.report('comment', '${c}', null)`); if (e === null) ok++; else last = e; }
  check(ok === 10 && /slow down/.test(last ?? ""), "ten an hour, the eleventh is refused", `${ok} / ${last}`);
  await asService();
  for (let i = 0; i < 30; i++) {
    await db.exec(`insert into public.reports (reporter_id, kind, target, reason, created_at) values ('${H}', 'comment', 'old-${i}', 'Other', now() - interval '3 hours')`);
  }
  await as(H);
  check(/thirty/.test(await fails(`select public.report('comment', '${c2}', null)`) ?? ""), "and thirty a day, as before");
}

console.log("\n— the four states —");
{
  await asService();
  const mk = async () => (await one(`insert into public.reports (reporter_id, kind, target) values ('${C}', 'comment', gen_random_uuid()::text) returning id`)).id;
  const s1 = await mk();
  check(await fails(`update public.reports set status = 'IN_REVIEW' where id = ${s1}`) === null, "PENDING → IN_REVIEW");
  check(await fails(`update public.reports set status = 'PENDING' where id = ${s1}`) === null, "IN_REVIEW → PENDING (a claim let go)");
  check(await fails(`update public.reports set status = 'RESOLVED' where id = ${s1}`) === null, "PENDING → RESOLVED");
  const h = await one(`select handled, resolved_at from public.reports where id = ${s1}`);
  check(h.handled === true && h.resolved_at, "closed means handled, with a time");
  check(/cannot go/.test(await fails(`update public.reports set status = 'PENDING' where id = ${s1}`) ?? ""), "RESOLVED → PENDING is refused");
  check(/cannot go/.test(await fails(`update public.reports set status = 'DISMISSED' where id = ${s1}`) ?? ""), "RESOLVED → DISMISSED is refused");
  check(/stays closed/.test(await fails(`update public.reports set handled = false where id = ${s1}`) ?? ""), "handled cannot go back to false");
  const s2 = await mk();
  await db.exec(`update public.reports set status = 'DISMISSED' where id = ${s2}`);
  check(/cannot go/.test(await fails(`update public.reports set status = 'IN_REVIEW' where id = ${s2}`) ?? ""), "DISMISSED → IN_REVIEW is refused");
  const s3 = await mk();
  await db.exec(`update public.reports set handled = true where id = ${s3}`);
  check((await one(`select status from public.reports where id = ${s3}`)).status === "RESOLVED", "an older writer setting handled closes it as RESOLVED");
  check(Boolean(await fails(`update public.reports set status = 'LOST' where id = ${s3}`)), "no fifth state");
}

console.log("\n— the word watch keeps working —");
{
  await asService();
  await db.exec(`update public.reports set status = 'RESOLVED' where target = '${cWatch}'`);
  const w = await comment(B, `${watched} again`);
  await db.exec(`update public.comments set body = '${watched} and again' where id = '${w}'`);
  await asService();
  check((await one(`select count(*)::int as n from public.reports where target = '${w}' and reason = 'filter'`)).n === 1, "a filtered line lands once while open");
  await db.exec(`update public.comments set body = '${watched} once more' where id = '${cWatch}'`);
  check((await one(`select count(*)::int as n from public.reports where target = '${cWatch}'`)).n === 2, "after the first was closed, an edit lands as a new row");
}

console.log("\n— feedback —");
{
  await as(A);
  for (let i = 0; i < 5; i++) await db.exec(`insert into public.feedback (kind, body, screen, platform, build) values ('idea', 'idea number ${i} here', 'deck', 'android', '1.4.0')`);
  check(/slow down/.test(await fails(`insert into public.feedback (kind, body) values ('idea', 'one idea too many')`) ?? ""), "five a day for a signed-in writer (H-041)");
  check(Boolean(await fails(`insert into public.feedback (kind, body, status) values ('idea', 'trying to be done', 'DONE')`)), "the writer cannot send a state");
  await as(B);
  check(Boolean(await fails(`insert into public.feedback (kind, body, screen) values ('idea', 'a screen not known', 'kitchen')`)), "screens come from a closed list");
  await db.exec(`insert into public.feedback (kind, body) values ('broken', 'berk found a bug')`);
  await asAnon();
  await db.exec(`insert into public.feedback (kind, body, platform) values ('other', 'signed out and fine', 'web')`);
  await asService();
  check((await one(`select count(*)::int as n from public.feedback where status = 'NEW' and not handled`)).n === 7, "born NEW");
  await as(AD);
  const fid = (await one(`select id from public.feedback where body = 'berk found a bug'`)).id;
  await db.exec(`update public.feedback set handled = true where id = '${fid}'`);
  check((await one(`select status from public.feedback where id = '${fid}'`)).status === "DONE", "the admin's handled mark is DONE");
  await db.exec(`update public.feedback set status = 'SEEN' where id = '${fid}'`);
  check((await one(`select handled from public.feedback where id = '${fid}'`)).handled === false, "SEEN is not handled");
  await db.exec(`select public.feedback_mark('${fid}', 'DONE')`);
  const l = await rows(`select * from public.feedback_list(50)`);
  const mine = l.find((x) => x.id === fid);
  check(mine && mine.status === "DONE" && mine.handled === true, "the list carries the state", JSON.stringify(mine));
  check(l.some((x) => x.screen === "deck" && x.platform === "android" && x.build === "1.4.0"), "and the screen, platform and build");
  check(Boolean(await fails(`select public.feedback_mark('${fid}', 'LATER')`)), "three states only");
  await as(CM);
  check(Boolean(await fails(`select public.feedback_mark('${fid}', 'NEW')`)), "the admin only");
  await asService();
  await db.exec(`update public.feedback set created_at = now() - interval '13 months' where id = '${fid}' or body = 'signed out and fine'`);
  check((await one(`select public.feedback_prune() as n`)).n === 1, "a DONE note older than a year is pruned (E-083)");
  check((await one(`select count(*)::int as n from public.feedback where body = 'signed out and fine'`)).n === 1, "an open one stays, however old");
}

console.log("\n— crash reports —");
{
  await as(C);
  for (let i = 0; i < 12; i++) await db.exec(`select public.log_error('boom ${i}', null, 'x', 'ios', '1.0', false)`);
  await asAnon();
  await db.exec(`select public.log_error('before sign in', null, null, 'web', null, false)`);
  await asService();
  check((await one(`select count(*)::int as n from public.client_errors where user_id = '${C}'`)).n === 10, "ten a day for one person (H-042)");
  check((await one(`select count(*)::int as n from public.client_errors where user_id is null`)).n === 1, "signed out still logs");
}

console.log("\n— an account deleted —");
{
  /* berk made a report too, and has a profile report, a comment report and a word watch row about him */
  await as(B);
  await db.exec(`select public.report('comment', '${cA}', 'Other', 'ada is mean')`);
  await db.exec(`insert into public.feedback (kind, body) values ('idea', 'berk would like more')`);
  await asService();
  check((await one(`select count(*)::int as n from public.reports where target_owner_id = '${B}' or target = '${B}'`)).n >= 5, "reports about berk before");
  await asFresh(B);
  await db.exec(`select public.delete_account()`);
  await asService();
  /* 84/F12 (owner, 20.10.2026), back since 133 (R3-03): the report stays, without him */
  const his = await rows(`select reporter_id from public.reports where details = 'ada is mean'`);
  check(his.length === 1 && his[0].reporter_id === null, "what berk reported stays, without him (133)", JSON.stringify(his));
  check((await one(`select count(*)::int as n from public.feedback where body = 'berk would like more'`)).n === 0, "his feedback too (E-082)");
  const about = await rows(`select * from public.reports where target in ('${c1}', '${spark}', '${room}', '${cWatch}', '${c0}') or kind = 'profile'`);
  const all = JSON.stringify(about);
  check(!all.includes(B), "no report holds his id any more");
  /* the reporter's own words (details) are theirs; the copy is what must not name him */
  const copies = JSON.stringify(about.map((r) => [r.snapshot, r.evidence, r.target_name, r.target]));
  check(!/berk/.test(copies), "nor does any copy hold his handle or name", copies.match(/.{40}berk.{40}/)?.[0]);
  const prof = about.filter((r) => r.kind === "profile" && r.snapshot && r.snapshot.deleted_account);
  check(prof.length >= 2 && prof.every((r) => r.target.startsWith("gone:")), "a profile report keeps itself, its target no longer the id");
  check(prof.some((r) => r.snapshot.text === "i sell things · call me"), "and his words, without his name");
  const com = about.find((r) => r.target === c0);
  check(com && com.snapshot.deleted_account === true && com.evidence.deletedAccount === true && com.evidence.excerpt === "an old rude line", "a comment report keeps the words and the mark", JSON.stringify(com && com.evidence));
  check(com.status === "PENDING", "an open report stays open for the staff");
  check(about.some((r) => r.target === cWatch && r.reason === "filter" && r.reporter_id === null), "the word watch rows about him stay, with nobody as reporter");
  /* the sweep of delete-account.test.mjs, for the columns this file added */
  const keys = await rows(`select c.conrelid::regclass::text as tbl, a.attname as col from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.contype = 'f' and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)`);
  const left = [];
  for (const k of keys) { const n = (await one(`select count(*)::int as n from ${k.tbl} where ${k.col} = '${B}'`)).n; if (n) left.push(`${k.tbl}.${k.col}`); }
  check(left.length === 0, "no row of any table still points at him", left.join(", "));

  /* a closed account that made a report can still leave */
  await asFresh(X);
  check(await fails(`select public.delete_account()`) === null, "xena, closed, with a report of hers, deletes her account");
  await asService();
  const hers = await rows(`select reporter_id from public.reports where id = ${xr}`);
  check(hers.length === 1 && hers[0].reporter_id === null, "and her report stays, without her (133)", JSON.stringify(hers));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
