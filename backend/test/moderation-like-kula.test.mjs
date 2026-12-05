/* afterhours — one door for every decision, an audit that keeps the failures, a ban that
   can be taken back whole (127, on 126)
   The five actions of the sister app and what each does; the lock; the audit line of a
   failed decision; the older calls going through the gate with their old arguments; a ban
   that keeps the session, the objection and the download working, hides the person's words
   only while it stands and deletes no pending request; the staff clearing, never writing,
   someone else's words. Loads 00…119 (setup), 126 and 127 only. */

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
for (const d of ["../test/supabase-shim.sql", "../sql/setup-1-structure.sql",
                 "../sql/126_reports.sql", "../sql/127_moderation.sql", "../sql/126_reports.sql", "../sql/127_moderation.sql"]) {
  await db.exec(await read(d));
}
/* the fixes after the review lay over 126 and 127 (133 holds the gate and the door now) */
for (const f of ["132_alignment_fixes_people", "133_alignment_fixes_safety", "134_alignment_close", "135_alignment_owner_calls"]) await db.exec(await read(`../sql/${f}.sql`));

const id = (c) => `${c.repeat(8)}-2222-2222-2222-222222222222`;
const [A, B, C, T, L, CM, CM2, AD, G] = ["a", "b", "c", "d", "e", "9", "8", "6", "5"].map(id);
const now = () => Math.floor(Date.now() / 1000);
const as = (u, extra = {}) => db.exec(`set role authenticated; set request.jwt.claims = '${JSON.stringify({ sub: u, ...extra })}';`);
const asFresh = (u) => as(u, { amr: [{ method: "password", timestamp: now() - 60 }] });
const asGuest = (u) => as(u, { is_anonymous: true });
const asAnon = () => db.exec(`set role anon; set request.jwt.claims = '';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const one = async (sql) => (await db.query(sql)).rows[0];
const rows = async (sql) => (await db.query(sql)).rows;

await asService();
for (const [u, h] of [[A, "ada"], [B, "berk"], [C, "cem"], [T, "tobi"], [L, "lena"], [CM, "cmone"], [CM2, "cmtwo"], [AD, "admin1"], [G, null]]) {
  await db.exec(`insert into auth.users (id, email) values ('${u}', ${h ? `'${h}@x'` : "null"})`);
  if (h) await db.exec(`update public.profiles set handle = '${h}', display_name = '${h}' where id = '${u}'`);
}
await db.exec(`update public.profiles set bio = 'buy my stuff', about = 'dm me' where id = '${B}'`);
await db.exec(`insert into public.profile_links (user_id, kind, value) values ('${B}', 'instagram', 'berk')`);
await db.exec(`update public.profiles set account_type = 'community_manager' where id in ('${CM}', '${CM2}')`);
await db.exec(`update public.profiles set is_admin = true, account_type = 'admin' where id = '${AD}'`);
const night = (await one(`select id from public.events where is_published order by starts_at nulls last limit 1`)).id;
const comment = async (who, body) => (await asService(), await one(`insert into public.comments (event_id, author_id, author_name, body) values ('${night}', '${who}', 'x', '${body}') returning id`)).id;
const c1 = await comment(B, "first line of berk");
const c2 = await comment(B, "second line of berk");
const c3 = await comment(B, "third line of berk");
const cCM = await comment(CM, "a line of the staff");
const cT = await comment(T, "a line of tobi");
await db.exec(`insert into public.checkins (user_id, event_id) values ('${A}', '${night}')`);
const room = (await one(`insert into public.room_posts (event_id, user_id, body) values ('${night}', '${B}', 'room noise') returning id`)).id;
const room2 = (await one(`insert into public.room_posts (event_id, user_id, body) values ('${night}', '${B}', 'more noise') returning id`)).id;
const spark = (await one(`insert into public.sparks (host_id, kind, title, starts_at) values ('${B}', 'grill', 'grill at berks', now() + interval '1 day') returning id`)).id;
const spark2 = (await one(`insert into public.sparks (host_id, kind, title, starts_at) values ('${B}', 'hike', 'up the hill', now() + interval '2 days') returning id`)).id;
await db.exec(`insert into public.spark_invites (spark_id, user_id) values ('${spark}', '${A}'), ('${spark2}', '${A}')`);
await db.exec(`insert into public.dm_threads (id, a, b) values ('33333333-0000-0000-0000-000000000002', '${A}', '${B}')`);
const dm = (await one(`insert into public.dm_messages (thread_id, user_id, body) values ('33333333-0000-0000-0000-000000000002', '${B}', 'send money') returning id`)).id;
await db.exec(`insert into public.friendships (requester_id, addressee_id) values ('${B}', '${L}')`);

/* the ten-an-hour limit is the other test's; here the count starts afresh for every report */
const report = async (who, kind, target, reason = null, details = null) => {
  await asService();
  await db.exec(`delete from public.read_counts where kind = 'report'`);
  await as(who);
  const r = (await one(`select public.report('${kind}', '${target}', ${reason ? `'${reason}'` : "null"}, ${details ? `'${details}'` : "null"}) as id`)).id;
  return r;
};
const decide = async (who, rid, action, note = null) => {
  await as(who);
  return one(`select * from public.moderate_report(${rid}, '${action}', ${note ? `'${note}'` : "null"})`);
};
const rep = async (rid) => { await asService(); return one(`select * from public.reports where id = ${rid}`); };
const notices = async (who) => { await asService(); return (await rows(`select kind from public.notices where user_id = '${who}'`)).map((n) => n.kind); };

console.log("\n— who may decide —");
const rC1a = await report(A, "comment", c1, "Harassment or bullying", "calls people names");
const rC1c = await report(C, "comment", c1, "Other");
{
  await as(A);
  check(/staff only/.test(await fails(`select * from public.moderate_report(${rC1a}, 'DISMISS')`) ?? ""), "a member cannot decide");
  check(/staff only/.test(await fails(`select public.staff_report_claim(${rC1a})`) ?? ""), "nor claim");
  check(/staff only/.test(await fails(`select * from public.staff_audit()`) ?? ""), "nor read the audit");
  check(/staff only/.test(await fails(`select * from public.staff_report_list('ALL')`) ?? ""), "nor the list");
  check(Boolean(await fails(`select * from public.staff_log`)), "and the staff log table is closed");
  await asGuest(G);
  check(/staff only/.test(await fails(`select * from public.moderate_report(${rC1a}, 'DISMISS')`) ?? ""), "a guest cannot");
  await asAnon();
  check(Boolean(await fails(`select * from public.moderate_report(${rC1a}, 'DISMISS')`)), "signed out cannot");
  await as(CM);
  check(/which action/.test(await fails(`select * from public.moderate_report(${rC1a}, 'BURN')`) ?? ""), "five actions only");
  check(/1000/.test(await fails(`select * from public.moderate_report(${rC1a}, 'RESOLVE', '${"n".repeat(1001)}')`) ?? ""), "a note of 1000 at most");
  check(/no such report/.test(await fails(`select * from public.moderate_report(999999, 'DISMISS')`) ?? ""), "a report that is not there");
}

console.log("\n— DISMISS —");
{
  const out = await decide(CM, rC1a, "DISMISS", "not rude enough");
  check(out.result === "SUCCESS" && out.status === "DISMISSED" && Number(out.report_id) === Number(rC1a), "answered: SUCCESS, DISMISSED", JSON.stringify(out));
  const a = await rep(rC1a), c = await rep(rC1c);
  check(a.status === "DISMISSED" && c.status === "DISMISSED" && a.handled && c.handled, "both reports on the comment close with it (E-038)");
  check(a.resolution.action === "DISMISS" && a.resolution.note === "not rude enough" && a.resolution.guardianId === CM && a.resolution.outcome === "kept",
    "resolution: action, note, who, outcome", JSON.stringify(a.resolution));
  check(a.resolved_by === CM && a.resolved_at, "resolved by and when");
  check((await one(`select is_hidden from public.comments where id = '${c1}'`)).is_hidden === false, "the comment stays");
  check((await notices(A)).includes("report_kept") && (await notices(C)).includes("report_kept"), "both reporters hear: kept (68)");
  await as(CM);
  check(/already decided/.test(await fails(`select * from public.moderate_report(${rC1a}, 'REMOVE_CONTENT')`) ?? ""), "a decided report is not decided again");
}

console.log("\n— RESOLVE —");
{
  const r = await report(A, "spark", spark, "Spam or fake content");
  const out = await decide(CM, r, "RESOLVE", "talked to the host");
  const x = await rep(r);
  check(out.status === "RESOLVED" && x.resolution.action === "RESOLVE" && x.resolution.outcome === "no action", "RESOLVED, nothing done, the note kept");
  check(Boolean(await one(`select 1 as x from public.sparks where id = '${spark}'`)), "the spark stays");
}

console.log("\n— REMOVE_CONTENT —");
{
  const rc = await report(A, "comment", c2, "Hate speech or discrimination");
  await decide(CM, rc, "REMOVE_CONTENT");
  await asService();
  check((await one(`select is_hidden from public.comments where id = '${c2}'`)).is_hidden === true, "a comment is hidden");
  check((await rep(rc)).status === "RESOLVED" && (await rep(rc)).resolution.outcome === "removed", "RESOLVED, removed");
  check((await notices(A)).includes("report_removed"), "the reporter hears: removed");
  check((await notices(B)).includes("comment_hidden"), "the author hears: hidden (53)");
  const rr = await report(A, "room_post", room, "Spam or fake content");
  await decide(CM, rr, "REMOVE_CONTENT");
  await asService();
  check(!(await one(`select 1 as x from public.room_posts where id = '${room}'`)), "a room line is deleted");
  const rd = await report(A, "dm_message", dm, "Scam or fraud");
  await decide(CM, rd, "REMOVE_CONTENT");
  await asService();
  /* 125 is in the setup since the merge: the line is not deleted, it stays empty, marked by the staff */
  { const m1 = await one(`select body, unsent_by from public.dm_messages where id = ${dm}`);
    check(m1 && m1.body === "" && m1.unsent_by === "staff", "a direct message is removed: the line stays, empty, marked by the staff"); }
  check((await one(`select snapshot ->> 'chat_id' as c from public.reports where id = ${rd}`)).c === "33333333-0000-0000-0000-000000000002",
    "a message report's copy names its thread (chat_id)");

  /* with the columns of 125 (added here as 125 adds them): the line stays as a staff trace, and a
     line taken back cannot be reported */
  await asService();
  await db.exec(`alter table public.dm_messages add column if not exists unsent_at timestamptz;
                 alter table public.dm_messages add column if not exists unsent_by text;
                 alter table public.dm_messages drop constraint dm_messages_body_check;
                 alter table public.dm_messages add constraint dm_messages_body_check
                   check (length(body) <= 4000 and (unsent_at is not null or length(btrim(body)) >= 1))`);
  const dm2 = (await one(`insert into public.dm_messages (thread_id, user_id, body) values ('33333333-0000-0000-0000-000000000002', '${B}', 'send more money') returning id`)).id;
  const rd2 = await report(A, "dm_message", dm2, "Scam or fraud");
  await decide(CM, rd2, "REMOVE_CONTENT");
  await asService();
  const m2 = await one(`select body, unsent_by, unsent_at from public.dm_messages where id = ${dm2}`);
  check(m2 && m2.body === "" && m2.unsent_by === "staff" && m2.unsent_at, "with 125 a removed message stays as an empty line marked by the staff");
  const dm3 = (await one(`insert into public.dm_messages (thread_id, user_id, body, unsent_at, unsent_by) values ('33333333-0000-0000-0000-000000000002', '${B}', '', now(), 'author') returning id`)).id;
  await as(A);
  /* 133 (R3-01, R3-02): not there for the reporter = null, no error (the try stays counted) */
  const un = await one(`select public.report('dm_message', '${dm3}', 'Other') as id`);
  check(un && un.id === null, "a message taken back cannot be reported", JSON.stringify(un));
  await asService();
  /* (before the merge the columns of 125 were taken away again here; they are in the setup now and stay) */

  /* a comment left as a placeholder (128's removed_at) cannot be reported */
  await db.exec(`alter table public.comments add column if not exists removed_at timestamptz`);
  const cPh = await comment(B, "a line taken down");
  await db.exec(`update public.comments set removed_at = now() where id = '${cPh}'`);
  await as(A);
  const ph = await one(`select public.report('comment', '${cPh}', 'Other') as id`);
  check(ph && ph.id === null, "a placeholder comment cannot be reported", JSON.stringify(ph));
  await as(CM);
  const sc = await rows(`select id from public.staff_comments(300)`);
  check(!sc.some((x) => x.id === cPh) && sc.some((x) => x.id === c1), "staff_comments() leaves the placeholder out, keeps the rest");
  await asService();
  await db.exec(`delete from public.comments where id = '${cPh}'`);  // 128 is in the setup: removed_at stays
  const rp = await report(A, "profile", "berk", "Inappropriate or offensive content");
  await decide(CM, rp, "REMOVE_CONTENT");
  await asService();
  const p = await one(`select bio, about, display_name from public.profiles where id = '${B}'`);
  check(p.bio === null && p.about === null && p.display_name === "berk", "a profile loses its words, links and photo, not its name");
  check(!(await one(`select 1 as x from public.profile_links where user_id = '${B}'`)), "the links went");
  check((await notices(B)).includes("profile_cleared"), "the owner hears: cleared");
}

console.log("\n— a failed decision is kept —");
let rStaff;
{
  rStaff = await report(A, "comment", cCM, "Harassment or bullying");
  const out = await decide(CM2, rStaff, "SUSPEND_USER", "trying");
  check(out.result === "FAILED" && /staff cannot be banned/.test(out.error ?? ""), "SUSPEND_USER on a member of the staff: FAILED, with the reason, not raised", JSON.stringify(out));
  const x = await rep(rStaff);
  check(x.status === "PENDING" && /staff cannot/.test(x.last_action_error ?? "") && !x.processing_by, "the report is back where it was, the error on it");
  check((await one(`select banned_at from public.profiles where id = '${CM}'`)).banned_at === null, "nothing of it happened");
  await as(CM);
  const audit = await rows(`select * from public.staff_audit(${rStaff})`);
  check(audit.length === 1 && audit[0].result === "FAILED" && audit[0].action === "SUSPEND_USER" && audit[0].prior_status === "PENDING"
        && audit[0].final_status === "PENDING" && /staff cannot/.test(audit[0].error) && audit[0].who === "cmtwo" && audit[0].note === "trying",
    "the audit keeps the failed decision: who, what, before, after, why", JSON.stringify(audit[0]));
  /* 133 (R3-07): nobody decides on a report about themselves; another member of the staff does */
  await as(CM);
  check(/not about yourself/.test(await fails(`select * from public.moderate_report(${rStaff}, 'DISMISS')`) ?? ""), "cmone cannot decide the report about her own words (133)");
  const ok = await decide(CM2, rStaff, "DISMISS");
  check(ok.result === "SUCCESS" && (await rep(rStaff)).last_action_error === null, "a later decision goes through and clears the error");
  await as(CM);
  const all = await rows(`select * from public.staff_audit(${rStaff})`);
  check(all.length === 2 && all[0].result === "SUCCESS" && all[1].result === "FAILED", "both lines, newest first");
  const every = await rows(`select * from public.staff_audit()`);
  check(every.length >= 8 && every.every((l) => l.report_id && l.result), "every decision so far has its line", String(every.length));
}

console.log("\n— the lock —");
{
  const r = await report(A, "room_post", room2, "Spam or fake content");
  await as(CM);
  check((await one(`select public.staff_report_claim(${r}) as s`)).s === "IN_REVIEW", "cmone opens it: IN_REVIEW");
  check((await rep(r)).processing_by === CM, "held by cmone");
  await as(CM2);
  check(/another staff member/.test(await fails(`select * from public.moderate_report(${r}, 'DISMISS')`) ?? ""), "cmtwo's decision is refused while cmone holds it");
  check(/another staff member/.test(await fails(`select public.staff_report_claim(${r})`) ?? ""), "and so is cmtwo's claim");
  const open = await rows(`select * from public.staff_report_list('OPEN')`);
  check(open.some((x) => Number(x.id) === Number(r) && x.status === "IN_REVIEW" && x.in_review_by === "cmone"), "the list says who has it");
  await asService();
  await db.exec(`update public.reports set processing_at = now() - interval '6 minutes' where id = ${r}`);
  const out = await decide(CM2, r, "REMOVE_CONTENT");
  check(out.result === "SUCCESS" && out.status === "RESOLVED", "after five minutes the claim is stale and cmtwo decides");
  await as(CM);
  const line = (await rows(`select * from public.staff_audit(${r})`))[0];
  check(line.prior_status === "IN_REVIEW" && line.final_status === "RESOLVED", "the audit saw IN_REVIEW before");
}

console.log("\n— SUSPEND_USER and UNSUSPEND_USER —");
let rSusp;
{
  rSusp = await report(C, "comment", c3, "Harassment or bullying");
  const out = await decide(CM, rSusp, "SUSPEND_USER", "keeps insulting");
  check(out.result === "SUCCESS" && out.status === "RESOLVED", "SUSPEND_USER: RESOLVED");
  await asService();
  const b = await one(`select banned_at, banned_reason, banned_by from public.profiles where id = '${B}'`);
  check(b.banned_at && b.banned_reason === "keeps insulting" && b.banned_by === CM, "berk is closed, the note as the reason");
  check((await rep(rSusp)).resolution.action === "SUSPEND_USER" && (await rep(rSusp)).resolution.outcome === "suspended", "the resolution says so");
  check((await notices(C)).includes("report_removed"), "the reporter hears: removed");
  const hid = await rows(`select id, is_hidden from public.comments where author_id = '${B}' order by created_at`);
  check(hid.every((x) => x.is_hidden), "while closed, his comments are hidden");
  check(Boolean(await one(`select 1 as x from public.sparks where id = '${spark2}'`)), "his upcoming spark is not deleted (A-075)");
  await as(A);
  check((await rows(`select * from public.spark_get('${spark2}')`)).length === 0, "but nobody reaches it while he is closed");
  await asService();
  check((await one(`select status from public.friendships where requester_id = '${B}' and addressee_id = '${L}'`))?.status === "pending",
    "his pending request is not deleted (B-062)");

  /* the session stays: the closed screen, the objection, the download (K12) */
  await as(B);
  check((await one(`select * from public.account_status()`)).banned === true, "berk still reads that he is closed, and why");
  check(await fails(`select public.appeal('${"i did not mean it like that, please look again"}')`) === null, "he can object");
  check((await one(`select * from public.my_appeal()`)).sent_at, "and sees it sent");
  const ex = await one(`select public.export_me() as x`);
  check(ex && ex.x && ex.x.profile, "and download his data");
  check(/closed/.test(await fails(`select public.report('comment', '${cT}', null)`) ?? ""), "but not report");

  /* opening again on the closed report: the state of the report does not move */
  const back = await decide(CM, rSusp, "UNSUSPEND_USER", "second chance");
  check(back.result === "SUCCESS" && back.status === "RESOLVED", "UNSUSPEND_USER on a closed report: done, the state stays RESOLVED");
  await asService();
  check((await one(`select banned_at from public.profiles where id = '${B}'`)).banned_at === null, "berk is open again");
  const after = await rows(`select id, is_hidden from public.comments where author_id = '${B}'`);
  const shown = (i) => after.find((x) => x.id === i).is_hidden === false;
  check(shown(c1) && shown(c3), "what the ban hid is back (A-074)", JSON.stringify(after));
  check(!shown(c2), "what the staff removed on a report stays removed");
  await as(T);
  check((await rows(`select 1 from public.comments_public where id = '${c1}'`)).length === 1, "others read it again");
  await as(A);
  check((await rows(`select * from public.spark_get('${spark2}')`)).length === 1, "his spark is in reach again");
  await as(L);
  check(await fails(`select public.friend_accept('${B}')`) === null, "lena accepts the request he sent before the ban");
  await as(CM);
  const line = (await rows(`select * from public.staff_audit(${rSusp})`))[0];
  check(line.action === "UNSUSPEND_USER" && line.prior_status === "RESOLVED" && line.final_status === "RESOLVED", "the audit line of the reopening");
}

console.log("\n— an admin's ban, a community manager's reopening —");
{
  const r = await report(A, "comment", cT, "Spam or fake content");
  await as(AD);
  await db.exec(`select public.staff_ban('${T}', 'spam')`);
  check((await rep(r)).status === "RESOLVED" && (await rep(r)).resolution.outcome === "closed with the account", "the ban closes the open reports about tobi (E-069)");
  const out = await decide(CM, r, "UNSUSPEND_USER");
  check(out.result === "FAILED" && /only an admin/.test(out.error ?? ""), "a community manager cannot open what an admin closed (86): FAILED, kept");
  await asService();
  check((await one(`select banned_at from public.profiles where id = '${T}'`)).banned_at !== null, "tobi stays closed");
  const ad = await decide(AD, r, "UNSUSPEND_USER");
  check(ad.result === "SUCCESS", "the admin can");
}

console.log("\n— the older calls, through the gate —");
{
  const c4 = await comment(B, "fourth line of berk");
  const r1 = await report(A, "comment", c4, "rude");
  const r2 = await report(C, "comment", c4, null);
  await as(CM);
  const pile = await rows(`select * from public.staff_reports()`);
  const row = pile.find((x) => x.target === c4);
  check(row && row.kind === "comment" && row.preview === "fourth line of berk" && row.author === "berk" && row.reports === 2,
    "staff_reports(): one row per thing, the old columns", JSON.stringify(row));
  check(row.reasons.includes("rude") && row.reasons.includes("Other"), "older free words read as before");
  check(Object.keys(row).length === 7, "and only those seven, so 70 and 84 can be pasted again");
  const per = (await rows(`select * from public.staff_report_list('OPEN')`)).find((x) => Number(x.id) === Number(r1));
  check(per && per.type === "COMMENT" && per.owner_status === "ACTIVE", "per report: the id to decide on, the type, the owner's state");
  await db.exec(`select public.staff_report_settle('comment', '${c4}', true)`);
  await asService();
  check((await rep(r1)).status === "RESOLVED" && (await rep(r2)).status === "RESOLVED", "staff_report_settle(kind, target, true): REMOVE_CONTENT on every open report");
  check((await one(`select is_hidden from public.comments where id = '${c4}'`)).is_hidden === true, "the comment is hidden");
  check((await one(`select count(*)::int as n from public.staff_log where target = 'report:comment' and target_id = '${c4}' and action = 'REMOVE_CONTENT'`)).n === 1, "one audit line for it");
  await as(CM);
  check(await fails(`select public.staff_report_settle('comment', '${c4}', false)`) === null, "settling it again is quiet, as before");

  const c5 = await comment(B, "fifth line of berk");
  const r5 = await report(A, "comment", c5, null);
  await as(CM);
  await db.exec(`select public.staff_report_settle('comment', '${c5}', false)`);
  check((await rep(r5)).status === "DISMISSED" && (await one(`select is_hidden from public.comments where id = '${c5}'`)).is_hidden === false, "staff_report_settle(…, false): DISMISS, it stays");

  await asService();
  const room3 = (await one(`insert into public.room_posts (event_id, user_id, body) values ('${night}', '${B}', 'spam spam') returning id`)).id;
  const r6 = await report(A, "room_post", room3, null);
  await as(CM);
  await db.exec(`select public.staff_ban_author('room_post', '${room3}', null)`);
  await asService();
  check(!(await one(`select 1 as x from public.room_posts where id = '${room3}'`)), "staff_ban_author: the line is gone");
  check((await one(`select banned_reason from public.profiles where id = '${B}'`)).banned_reason === "report: room_post", "and the author is closed, with the old reason");
  check((await rep(r6)).resolution.outcome === "removed and suspended", "one decision: removed and suspended");
  await as(CM);
  check(/staff cannot/.test(await fails(`select public.staff_ban('${AD}', null)`) ?? ""), "staff_ban(user, reason): the staff are not banned");
  await db.exec(`select public.staff_unban('${B}')`);
  await asService();
  check((await one(`select banned_at from public.profiles where id = '${B}'`)).banned_at === null, "staff_unban(user) opens");
  check((await one(`select count(*)::int as n from public.staff_log where action in ('ban', 'unban') and target_id = '${B}'`)).n >= 4, "ban and unban are in the log as before");

  /* the objection path still opens an account */
  await as(CM);
  await db.exec(`select public.staff_ban('${C}', 'spam')`);
  await as(C);
  await db.exec(`select public.appeal('${"that was my brother on my phone, sorry"}')`);
  await as(CM);
  const ap = (await rows(`select * from public.staff_appeals()`)).find((x) => x.user_id === C);
  await db.exec(`select public.staff_appeal_settle(${ap.id}, true)`);
  await as(C);
  check((await one(`select public.is_banned() as b`)).b === false && (await rows(`select kind from public.my_notices()`)).some((n) => n.kind === "appeal_ok"),
    "an objection settled with unban opens the account (85)");
}

console.log("\n— the lists —");
{
  await as(CM);
  const open = await rows(`select * from public.staff_report_list('OPEN')`);
  const closed = await rows(`select * from public.staff_report_list('CLOSED')`);
  const all = await rows(`select * from public.staff_report_list('ALL')`);
  check(open.every((x) => ["PENDING", "IN_REVIEW"].includes(x.status)) && closed.every((x) => ["RESOLVED", "DISMISSED"].includes(x.status)), "OPEN and CLOSED keep apart");
  check(all.length === open.length + closed.length && closed.length > 5, "ALL is both", `${open.length}+${closed.length}/${all.length}`);
  const one1 = closed.find((x) => Number(x.id) === Number(rC1a));
  check(one1 && one1.reason === "Harassment or bullying" && one1.details === "calls people names" && one1.resolved_by === "cmone"
        && one1.evidence.excerpt === "first line of berk" && one1.target_name === "Comment by berk", "a row per report, with reason, details, evidence, who decided", JSON.stringify(one1));
  check(/which view/.test(await fails(`select * from public.staff_report_list('SOME')`) ?? ""), "three views only");
  const file = (await one(`select public.staff_person('${B}') as f`)).f;
  check(file.reports_about.length >= 8 && file.reports_about.every((r) => r.status) && file.reports_about.some((r) => r.reason === "Harassment or bullying"),
    "the person file reads the reports about berk by owner, with their state", String(file.reports_about.length));
  check(file.who.status === "ACTIVE", "and his state");
  check((await one(`select * from public.staff_backlog()`)) !== undefined, "the backlog still answers (93)");
}

console.log("\n— the staff clear words, they do not write them —");
{
  await as(AD);
  /* 122 is in the setup since the merge: its update policy no longer lets the admin reach someone else's row,
     so the write is refused before 127's trigger speaks. The words are still not written. */
  { const e1 = await fails(`update public.profiles set display_name = 'king of berlin' where id = '${A}'`);
    const e2 = await fails(`update public.profiles set bio = 'i am ada and i am wrong' where id = '${A}'`);
    await asService();
    const pa = await one(`select display_name, bio from public.profiles where id = '${A}'`);
    await as(AD);
    check((e1 === null || /clear words/.test(e1)) && pa.display_name !== "king of berlin", "the admin cannot write someone else's name (A-035)");
    check((e2 === null || /clear words/.test(e2)) && pa.bio !== "i am ada and i am wrong", "nor their bio"); }
  check(await fails(`update public.profiles set bio = null where id = '${A}'`) === null, "clearing the bio is fine");
  await as(CM);
  await db.exec(`select public.staff_clear_name('${A}')`);
  await asService();
  check((await one(`select display_name from public.profiles where id = '${A}'`)).display_name === null, "staff_clear_name clears a name (E-043)");
  check((await one(`select count(*)::int as n from public.staff_log where action = 'clear name' and target_id = '${A}'`)).n === 1, "in the log");
  await as(A);
  check(/staff only/.test(await fails(`select public.staff_clear_name('${B}')`) ?? ""), "a member cannot");
  check(await fails(`update public.profiles set display_name = 'ada again' where id = '${A}'`) === null, "a person writes their own name");
  await as(AD);
  check(await fails(`update public.profiles set display_name = 'desk one' where id = '${AD}'`) === null, "and so does the admin, their own (a name 122 does not reserve)");
}

console.log("\n— the verified mark (A-010) —");
{
  await as(AD);
  /* 122 is in the setup since the merge: the column is there and the door does not say "not there yet" */
  check(!/not there yet/.test(await fails(`select public.staff_verify('${A}', false)`) ?? ""), "with 122's column in the setup the door works");
  await asService();
  await db.exec(`alter table public.profiles add column if not exists is_verified boolean not null default false`);
  await as(AD);
  await db.exec(`select public.staff_verify('${A}', true)`);
  await asService();
  check((await one(`select is_verified from public.profiles where id = '${A}'`)).is_verified === true, "an admin verifies");
  check((await one(`select count(*)::int as n from public.staff_log where action = 'verify' and target_id = '${A}'`)).n === 1, "in the log");
  await as(CM);
  check(/admin only/.test(await fails(`select public.staff_verify('${A}', false)`) ?? ""), "a community manager cannot");
  await as(A);
  check(/admin only/.test(await fails(`select public.staff_verify('${A}', false)`) ?? ""), "nor a member, not even on themselves");
  await as(AD);
  check(/no such person/.test(await fails(`select public.staff_verify('77777777-0000-0000-0000-000000000000', true)`) ?? ""), "nobody: no such person");
  await db.exec(`select public.staff_verify('${A}', false)`);
  await asService();
  check((await one(`select is_verified from public.profiles where id = '${A}'`)).is_verified === false, "and lifts it");
  // (before the merge 122's column was taken away again here; it is in the setup now and stays)
}

console.log("\n— the staff's report lines are read once it is decided (129) —");
{
  await asService();
  await db.exec(`create table if not exists public.notifications (id bigserial primary key, user_id uuid, report_id bigint, read_at timestamptz)`);
  const cN = await comment(B, "a line for the bell");
  const rN = await report(A, "comment", cN, "Other");
  await asService();
  await db.exec(`insert into public.notifications (user_id, kind, report_id) values ('${CM}', 'report_new', ${rN}), ('${AD}', 'report_new', ${rN})`);
  await decide(CM, rN, "DISMISS");
  await asService();
  check((await one(`select count(*)::int as n from public.notifications where report_id = ${rN} and read_at is null`)).n === 0, "both staff lines for the report are marked read");
  await db.exec(`delete from public.notifications where report_id = ${rN}`);  // 129 is in the setup: the table stays
}

console.log("\n— an owner who is gone —");
{
  const c6 = await comment(L, "lena says something");
  const r = await report(A, "comment", c6, "Spam or fake content");
  await asFresh(L);
  await db.exec(`select public.delete_account()`);
  await as(CM);
  const row = (await rows(`select * from public.staff_reports()`)).find((x) => x.target === c6);
  check(row && row.author === null, "the pile does not name the gone owner", JSON.stringify(row));
  const per = (await rows(`select * from public.staff_report_list('OPEN')`)).find((x) => Number(x.id) === Number(r));
  check(per && per.owner_status === "DELETED" && per.owner === null, "the list says the owner is gone", JSON.stringify(per));
  const out = await decide(CM, r, "SUSPEND_USER");
  check(out.result === "FAILED" && /nobody to suspend/.test(out.error ?? ""), "suspending nobody fails, and is kept");
  const ok = await decide(CM, r, "REMOVE_CONTENT");
  check(ok.result === "SUCCESS", "the words can still be taken away");
}

console.log("\n— retention —");
{
  await asService();
  await db.exec(`update public.reports set created_at = now() - interval '13 months' where id = ${rC1a}`);
  await db.exec(`select public.retention_prune()`);
  check(!(await one(`select 1 as x from public.reports where id = ${rC1a}`)), "a closed report leaves after a year (94)");
  check((await one(`select count(*)::int as n from public.staff_log where report_id = ${rC1a}`)).n === 1, "its audit line stays");
  await as(A);
  check((await one(`select public.hidden_by_report('comment', '${c1}') as h`)).h === true, "and what ada reported stays hidden from her");
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
