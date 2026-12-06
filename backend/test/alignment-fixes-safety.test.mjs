/* afterhours — 133: the safety side after the review (R3, R1-05…07, R2-04, R2-08).
   Every finding is first reproduced as the reviewers did, then shown mended. The setup holds
   00…131; 133 is pasted on top twice (a populated database, a second paste). */

import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";

const read = (y) => readFile(new URL(y, import.meta.url), "utf8");
let passed = 0, failed = 0;
const check = (k, name, extra = "") => {
  if (k) { passed++; console.log("  ✓ " + name); }
  else { failed++; console.log("  ✗ " + name + (extra ? "  → " + extra : "")); }
};
process.on("unhandledRejection", (e) => {
  console.log("\nERROR: " + ((e && e.message) || e));
  if (e && e.where) console.log("  " + e.where);
  process.exit(1);
});

const db = new PGlite();
await db.exec(await read("../test/supabase-shim.sql"));
await db.exec(`do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;`);
await db.exec(await read("../sql/setup-1-structure.sql"));
const file = await read("../sql/133_alignment_fixes_safety.sql");

const id = (c) => `${c.repeat(8)}-3333-3333-3333-333333333333`;
const now = () => Math.floor(Date.now() / 1000);
const as = (u, extra = {}) => db.exec(`set role authenticated; set request.jwt.claims = '${JSON.stringify({ sub: u, ...extra })}';`);
const asFresh = (u) => as(u, { amr: [{ method: "password", timestamp: now() - 60 }] });
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const one = async (sql) => (await db.query(sql)).rows[0];
const rows = async (sql) => (await db.query(sql)).rows;
/* the one value of a call, or "ERR …" */
const val = async (sql) => { try { return Object.values((await db.query(sql)).rows[0] ?? {})[0] ?? null; } catch (e) { return "ERR " + e.message; } };
const ban = async (u, on) => {
  await asService();
  await db.exec(`select set_config('afterhours.ban', 'on', false);
    update public.profiles set banned_at = ${on ? "now()" : "null"}, banned_reason = ${on ? "'test'" : "null"}, banned_by = null where id = '${u}';
    select set_config('afterhours.ban', '', false);`);
};
const fresh = async () => { await asService(); await db.exec(`delete from public.read_counts`); };

const P = {};
const people = [["a", "ada"], ["b", "berk"], ["c", "cem"], ["d", "dora"], ["e", "emre"], ["f", "fenna"], ["7", "hidy"],
                ["9", "cmone"], ["8", "cmtwo"], ["6", "admin1"], ["5", "admin2"], ["1", "zelda_q"], ["2", "quinn"],
                ["3", "gus"], ["4", "hale"], ["0", "ivo"]];
await asService();
for (const [c, h] of people) {
  P[h] = id(c);
  await db.exec(`insert into auth.users (id, email) values ('${P[h]}', '${h}@mail.test')`);
  await db.exec(`update public.profiles set handle = '${h}', display_name = '${h}' where id = '${P[h]}'`);
}
await db.exec(`update public.profiles set display_name = 'Zelda Quixote' where id = '${P.zelda_q}'`);
await db.exec(`update public.profiles set adult = true, terms_version = public.terms_now()`).catch(() => {});
await db.exec(`update public.profiles set account_type = 'community_manager' where id in ('${P.cmone}', '${P.cmtwo}')`);
await db.exec(`update public.profiles set is_admin = true, account_type = 'admin' where id in ('${P.admin1}', '${P.admin2}')`);
const friends = async (x, y) => { await asService(); await db.exec(`insert into public.friendships (requester_id, addressee_id, status) values ('${x}', '${y}', 'accepted') on conflict do nothing`); };
const ev = await one(`select id, slug from public.events where is_published order by starts_at nulls last limit 1`);
const ev2 = await one(`select id, slug from public.events where is_published and id <> '${ev.id}' order by starts_at nulls last limit 1`);
const say = async (who, body, parent = null, event = ev.id) => {
  await asService();
  return (await one(`insert into public.comments (event_id, author_id, body, parent_id) values ('${event}', '${who}', '${body}', ${parent ? `'${parent}'` : "null"}) returning id`)).id;
};

console.log("\n— the file —");
{
  check((await fails(file)) === null, "133 pastes on a populated database");
  check((await fails(file)) === null, "and a second time");
  /* 135 comes after 133 in the setup and took back the grant 133's comment rule asks for:
     a lone paste of 133 is put right by pasting what follows it (R6-02) */
  check((await fails(await read("../sql/135_alignment_owner_calls.sql"))) === null, "and 135 after it, as the setup holds it");
}

/* ------------------------------------------------------------ R3-01, R3-02, R3-20 */
console.log("\n— the report door: what is not there for the reporter (R3-01) —");
{
  await asService();
  await db.exec(`insert into public.profile_settings (user_id, discoverable) values ('${P.hidy}', false)
                 on conflict (user_id) do update set discoverable = false`);
  await db.exec(`update public.profiles set bio = 'hidy secret bio', about = 'hidy lives at 5 elm st' where id = '${P.hidy}'`);
  await db.exec(`update public.profiles set bio = 'berk bio', about = 'berk about' where id = '${P.berk}'`);
  await db.exec(`update public.profiles set bio = 'emre secret bio' where id = '${P.emre}'`);
  await fresh();
  await as(P.ada);
  const hid = await val(`select public.report('profile', 'hidy', 'Other')`);
  const none = await val(`select public.report('profile', 'nosuchhandle', 'Other')`);
  check(hid === null && none === null, "R3-01: a hidden stranger answers exactly as a handle that is not there (null, no error)", `${hid} | ${none}`);
  await asService();
  check((await rows(`select 1 from public.reports where target = '${P.hidy}'`)).length === 0, "and no report, no copy of her card was made");

  /* she asks ada: the card shows ada her name and photo, not her words */
  await as(P.hidy);
  await db.exec(`select public.friend_request('ada')`);
  await as(P.ada);
  const rh = await val(`select public.report('profile', 'hidy', 'Impersonation')`);
  await asService();
  const ch = await one(`select evidence, snapshot, target_name from public.reports where id = ${Number(rh)}`);
  const chs = JSON.stringify(ch);
  check(Number(rh) > 0 && ch.evidence.handle === "hidy" && !/secret bio|elm st/.test(chs),
    "R3-01: someone who asked you: reportable, the copy holds only what her card showed (no bio, no about)", chs);

  /* a friend: bio and about are on the card, so they are in the copy */
  await friends(P.ada, P.berk);
  await as(P.ada);
  const rb = await val(`select public.report('profile', 'berk', 'Spam or fake content')`);
  await asService();
  const cb = await one(`select evidence, snapshot from public.reports where id = ${Number(rb)}`);
  check(cb.evidence.bio === "berk bio" && cb.evidence.about === "berk about" && /berk bio/.test(cb.snapshot.text), "a friend: the copy holds what the card showed", JSON.stringify(cb));

  /* someone ada blocked: reportable (D-044), by name only */
  await as(P.ada);
  await db.exec(`select public.block_user('${P.emre}')`);
  const re = await val(`select public.report('profile', 'emre', 'Harassment or bullying')`);
  await asService();
  const ce = JSON.stringify(await one(`select evidence, snapshot from public.reports where id = ${Number(re)}`));
  check(Number(re) > 0 && !/secret bio/.test(ce), "someone you blocked: reportable, the copy without the words a block hides", ce);

  /* someone who blocked ada answers as nobody */
  await as(P.dora);
  await db.exec(`select public.block_user('${P.ada}')`);
  await as(P.ada);
  check((await val(`select public.report('profile', 'dora', 'Other')`)) === null, "someone who blocked you answers as nobody");
  check(/yours/.test(await val(`select public.report('profile', 'ada', 'Other')`)), "your own profile: that is yours");
  await asService();
  await db.exec(`delete from public.blocks where blocker_id = '${P.dora}' and blocked_id = '${P.ada}'`);
  await db.exec(`delete from public.blocks where blocker_id = '${P.ada}' and blocked_id = '${P.emre}'`);
  await db.exec(`delete from public.friendships where requester_id = '${P.hidy}' and addressee_id = '${P.ada}'`);
}

console.log("\n— the report door: the ceilings come first, every try counts (R3-02) —");
{
  const cs = [];
  for (let i = 0; i < 12; i++) cs.push(await say(P.berk, `line ${i}`));
  await fresh();
  await as(P.ada);
  for (let i = 0; i < 10; i++) await val(`select public.report('profile', 'probe_${i}', 'Other')`);
  await asService();
  const counted = (await one(`select coalesce(sum(n), 0)::int as n from public.read_counts where user_id = '${P.ada}' and kind = 'report'`)).n;
  check(counted === 10, "R3-02: ten probes of handles that are not there are ten tries on the hour (the count stays)", String(counted));
  await as(P.ada);
  const real = await val(`select public.report('comment', '${cs[0]}', 'Spam or fake content')`);
  check(/slow down/.test(real ?? ""), "the eleventh, a real report, is held: the probes spent the hour", String(real));
  const a1 = await val(`select public.report('profile', 'cem', 'Other')`);
  const a2 = await val(`select public.report('profile', 'hidy', 'Other')`);
  const a3 = await val(`select public.report('profile', 'zzz_none', 'Other')`);
  check(a1 === a2 && a2 === a3 && /slow down/.test(a1 ?? ""), "once the hour is spent: one answer whatever the target (seen, hidden, not there)", `${a1} | ${a2} | ${a3}`);
  let free = 0;
  for (let i = 0; i < 50; i++) if (!/slow down/.test((await val(`select public.report('profile', 'p50_${i}', 'Other')`)) ?? "")) free++;
  check(free === 0, "fifty more probes: all held", `${free}/50 went through`);
}

console.log("\n— the same thing again (R3-20) —");
{
  await fresh();
  const c = await say(P.berk, "again and again");
  await as(P.ada);
  const r1 = await val(`select public.report('comment', '${c}', 'Spam or fake content')`);
  const r2 = await val(`select public.report('comment', '${c}', 'Other', 'more words')`);
  check(Number(r1) > 0 && String(r1) === String(r2), "R3-20: a second report while the first is open answers the first, no error", `${r1} / ${r2}`);
  await asService();
  await db.exec(`delete from public.read_counts`);
  await db.exec(`delete from public.reports where kind = 'profile' and target = '${P.cem}'`);
  await as(P.ada);
  const byHandle = await val(`select public.report('profile', 'cem', 'Other')`);
  const byId = await val(`select public.report('profile', '${P.cem}', 'Other')`);
  check(Number(byHandle) > 0 && String(byHandle) === String(byId), "a profile named by handle, then by id: the same report", `${byHandle} / ${byId}`);
  await asService();
  await db.exec(`update public.reports set status = 'DISMISSED' where id = ${Number(r1)}`);
  await as(P.ada);
  const r3 = await val(`select public.report('comment', '${c}', 'Other')`);
  check(Number(r3) > Number(r1), "once it is closed, a new report is a new row", `${r3}`);
}

console.log("\n— the other kinds keep their question —");
{
  await fresh();
  await asService();
  await db.exec(`insert into public.dm_threads (id, a, b) values ('33333333-0000-0000-0000-00000000000a', '${P.berk}', '${P.cem}')`);
  const dm = (await one(`insert into public.dm_messages (thread_id, user_id, body) values ('33333333-0000-0000-0000-00000000000a', '${P.berk}', 'secret') returning id`)).id;
  const room = (await one(`insert into public.room_posts (event_id, user_id, body) values ('${ev.id}', '${P.berk}', 'room line') returning id`)).id;
  await as(P.ada);
  check((await val(`select public.report('dm_message', '${dm}', 'Other')`)) === null, "a line of a thread you are not in: nothing");
  check((await val(`select public.report('room_post', '${room}', 'Other')`)) === null, "a room line without a check-in: nothing");
  check((await val(`select public.report('nonsense', 'x', 'Other')`)) === null, "an unknown kind: nothing");
  const mine = await say(P.ada, "my own words");
  await as(P.ada);
  check(/yours/.test(await val(`select public.report('comment', '${mine}', 'Other')`)), "your own comment: that is yours");
}

/* ------------------------------------------------------------ R3-04, R3-07, R3-17, R3-18 */
console.log("\n— the gate: a claim holds the siblings (R3-04) —");
{
  await fresh();
  const c = await say(P.berk, "sibling target");
  await as(P.ada); const r1 = Number(await val(`select public.report('comment', '${c}', 'Other')`));
  await as(P.cem); const r2 = Number(await val(`select public.report('comment', '${c}', 'Other')`));
  await as(P.cmone);
  check((await val(`select public.staff_report_claim(${r1})`)) === "IN_REVIEW", "cmone claims the first");
  await as(P.cmtwo);
  const through = await fails(`select * from public.moderate_report(${r2}, 'DISMISS', 'not me')`);
  check(/another staff member/.test(through ?? ""), "R3-04: cmtwo cannot decide it through its sibling", through ?? "decided");
  check(/another staff member/.test((await fails(`select public.staff_report_claim(${r2})`)) ?? ""), "nor claim the sibling");
  await asService();
  const st = await rows(`select status from public.reports where id in (${r1}, ${r2}) order by id`);
  check(st[0].status === "IN_REVIEW" && st[1].status === "PENDING", "both stay as they were", JSON.stringify(st));
  await db.exec(`update public.reports set processing_at = now() - interval '6 minutes' where id = ${r1}`);
  await as(P.cmtwo);
  const out = await one(`select * from public.moderate_report(${r2}, 'DISMISS', 'stale')`);
  await asService();
  const st2 = await rows(`select status from public.reports where id in (${r1}, ${r2}) order by id`);
  check(out.result === "SUCCESS" && st2.every((r) => r.status === "DISMISSED"), "a stale claim holds nothing: both go with the decision", JSON.stringify(st2));
}

console.log("\n— the gate: oneself, an admin (R3-07) —");
{
  await fresh();
  const cc = await say(P.cmone, "cmone is rude");
  await as(P.ada); const rs = Number(await val(`select public.report('comment', '${cc}', 'Harassment or bullying')`));
  await as(P.cmone);
  check(/not about yourself/.test((await fails(`select * from public.moderate_report(${rs}, 'DISMISS')`)) ?? ""), "R3-07: a member of the staff cannot decide on a report about themselves");
  await as(P.cmtwo);
  check((await one(`select * from public.moderate_report(${rs}, 'DISMISS')`)).result === "SUCCESS", "another member of the staff can");
  const ca = await say(P.admin1, "the admin is rude");
  await fresh();
  await as(P.ada); const ra = Number(await val(`select public.report('comment', '${ca}', 'Harassment or bullying')`));
  await as(P.cmone);
  check(/only an admin/.test((await fails(`select * from public.moderate_report(${ra}, 'DISMISS')`)) ?? ""), "R3-07: a community manager cannot decide on a report about an admin");
  await as(P.admin1);
  check(/not about yourself/.test((await fails(`select * from public.moderate_report(${ra}, 'DISMISS')`)) ?? ""), "nor the admin about herself");
  await as(P.admin2);
  check((await one(`select * from public.moderate_report(${ra}, 'DISMISS')`)).result === "SUCCESS", "another admin can");
}

console.log("\n— a closed member of the staff is not staff (R3-17) —");
{
  await ban(P.cmtwo, true);
  await as(P.cmtwo);
  check(Boolean(await fails(`select * from public.staff_report_list('ALL')`)), "R3-17: closed cmtwo reads no staff list");
  check((await val(`select public.is_staff()`)) === false, "is_staff() says no");
  await ban(P.cmtwo, false);
  await as(P.cmtwo);
  check((await val(`select public.is_staff()`)) === true, "opened again: staff again");
}

console.log("\n— a word that cannot be written takes no decision back (R3-18) —");
{
  await fresh();
  await asService();
  await db.exec(`create or replace function public.t_notice_boom() returns trigger language plpgsql as $$ begin raise exception 'the notices are full'; end $$;
                 create trigger t_notice_boom before insert on public.notices for each row execute function public.t_notice_boom();`);
  const c = await say(P.berk, "boom target");
  await as(P.ada); const r = Number(await val(`select public.report('comment', '${c}', 'Other')`));
  await as(P.cmone);
  const out = await one(`select * from public.moderate_report(${r}, 'REMOVE_CONTENT', 'gone')`).catch((e) => ({ error: e.message }));
  await asService();
  const st = await one(`select status from public.reports where id = ${r}`);
  const hidden = (await one(`select is_hidden from public.comments where id = '${c}'`)).is_hidden;
  check(out.result === "SUCCESS" && st.status === "RESOLVED" && hidden === true, "R3-18: the reporter's notice fails, the decision stands", JSON.stringify(out) + " " + JSON.stringify(st));
  await db.exec(`drop trigger t_notice_boom on public.notices; drop function public.t_notice_boom();`);
}

/* ------------------------------------------------------------ R1-06, R3-05, R3-06 */
console.log("\n— the ban, one truth: staff_ban (R1-06, R3-05) —");
let gusTopic;
{
  await fresh();
  gusTopic = await say(P.gus, "gus says a thing");
  const reply = await say(P.gus, "gus replies", null);
  await as(P.ada); const r1 = Number(await val(`select public.report('comment', '${gusTopic}', 'Spam or fake content')`));
  await as(P.cem); const r2 = Number(await val(`select public.report('profile', 'gus', 'Impersonation')`));
  await asService();
  await db.exec(`insert into public.reports (reporter_id, kind, target, reason) values (null, 'comment', '${reply}', 'filter: watched')`);
  await db.exec(`insert into public.friendships (requester_id, addressee_id, status) values ('${P.gus}', '${P.hale}', 'pending') on conflict do nothing`);
  const before = (await one(`select count(*)::int as n from public.notices where kind = 'report_removed'`)).n;
  await as(P.cmone);
  await db.exec(`select public.staff_ban('${P.gus}', 'spam ring')`);
  await asService();
  const hid = await rows(`select is_hidden from public.comments where author_id = '${P.gus}'`);
  check(hid.length === 2 && hid.every((r) => r.is_hidden), "his comments are hidden");
  const open = await rows(`select id, status, resolution from public.reports where id in (${r1}, ${r2}) or target = '${reply}' order by id`);
  check(open.length === 3 && open.every((r) => r.status === "RESOLVED" && r.resolution.outcome === "closed with the account"), "every open report about him closes with the account", JSON.stringify(open.map((r) => r.status)));
  const lines = await rows(`select report_id, action, final_status, result, outcome from public.staff_log where report_id in (${open.map((r) => r.id).join(",")}) order by report_id`);
  check(lines.length === 3 && lines.every((l) => l.action === "SUSPEND_USER" && l.final_status === "RESOLVED" && l.result === "SUCCESS"),
    "R3-05: each closed report has its line in the audit", JSON.stringify(lines));
  const heard = (await one(`select count(*)::int as n from public.notices where kind = 'report_removed'`)).n - before;
  check(heard === 2, "R3-05: each reporter hears (the word watch row has nobody to tell)", String(heard));
  check((await rows(`select 1 from public.staff_log where action = 'ban' and target = 'person' and target_id = '${P.gus}'`)).length === 1, "the person line of the staff log, once");
  check((await rows(`select 1 from public.friendships where requester_id = '${P.gus}' and addressee_id = '${P.hale}' and status = 'pending'`)).length === 1, "his pending request stays (B-062)");
  await as(P.cmone);
  await db.exec(`select public.staff_unban('${P.gus}')`);
  await asService();
  check((await rows(`select 1 from public.comments where author_id = '${P.gus}' and is_hidden`)).length === 0, "lifted: his comments come back");
  check((await rows(`select 1 from public.ban_hidden where user_id = '${P.gus}'`)).length === 0, "and the memory of them is cleared");
  check((await rows(`select 1 from public.staff_log where action = 'unban' and target_id = '${P.gus}'`)).length === 1, "the unban line");
}

console.log("\n— the ban, one truth: the server writes the status (R1-06) —");
{
  await fresh();
  const c = await say(P.ivo, "ivo says a thing");
  await as(P.ada); const r = Number(await val(`select public.report('comment', '${c}', 'Spam or fake content')`));
  await asService();
  await db.exec(`update public.profiles set status = 'SUSPENDED' where id = '${P.ivo}'`);
  const p = await one(`select banned_at from public.profiles where id = '${P.ivo}'`);
  const cm = await one(`select is_hidden from public.comments where id = '${c}'`);
  const rp = await one(`select status from public.reports where id = ${r}`);
  const ln = await rows(`select 1 from public.staff_log where report_id = ${r} and action = 'SUSPEND_USER'`);
  check(p.banned_at && cm.is_hidden && rp.status === "RESOLVED" && ln.length === 1,
    "R1-06: SUSPENDED written by the server hides, closes and logs as staff_ban does", JSON.stringify([p.banned_at !== null, cm, rp, ln.length]));
  await db.exec(`update public.profiles set status = 'ACTIVE' where id = '${P.ivo}'`);
  check((await one(`select is_hidden from public.comments where id = '${c}'`)).is_hidden === false, "ACTIVE written by the server shows it again");
}

console.log("\n— the ban through a decision: one line per report, one word per reporter —");
{
  await fresh();
  const c1 = await say(P.hale, "hale one");
  const c2 = await say(P.hale, "hale two");
  await as(P.ada); const r1 = Number(await val(`select public.report('comment', '${c1}', 'Harassment or bullying')`));
  await as(P.cem); const r2 = Number(await val(`select public.report('comment', '${c2}', 'Harassment or bullying')`));
  await asService();
  const before = (await one(`select count(*)::int as n from public.notices where kind = 'report_removed' and user_id = '${P.ada}'`)).n;
  await as(P.cmone);
  const out = await one(`select * from public.moderate_report(${r1}, 'SUSPEND_USER', 'keeps at it')`);
  await asService();
  const l1 = await rows(`select action from public.staff_log where report_id = ${r1}`);
  const l2 = await rows(`select action, outcome from public.staff_log where report_id = ${r2}`);
  const heard = (await one(`select count(*)::int as n from public.notices where kind = 'report_removed' and user_id = '${P.ada}'`)).n - before;
  check(out.result === "SUCCESS" && l1.length === 1, "the decided report: one audit line (not a second from the ban)", JSON.stringify(l1));
  check(l2.length === 1 && l2[0].outcome.outcome === "closed with the account", "the other report about her: its own line, closed with the account", JSON.stringify(l2));
  check(heard === 1, "the reporter of the decided one hears once", String(heard));
  await as(P.cmone);
  await db.exec(`select public.staff_unban('${P.hale}')`);
}

console.log("\n— a ban is not re-done by someone else (R3-06) —");
{
  await as(P.admin1);
  await db.exec(`select public.staff_ban('${P.fenna}', 'the admin closes fenna')`);
  await as(P.cmone);
  check((await fails(`select public.staff_ban('${P.fenna}', 'cm again')`)) === null, "cmone closing it again: no error, nothing moves");
  await asService();
  const f = await one(`select banned_by, banned_reason from public.profiles where id = '${P.fenna}'`);
  check(f.banned_by === P.admin1 && f.banned_reason === "the admin closes fenna", "R3-06: banned_by and the reason stay the admin's", JSON.stringify(f));
  await as(P.cmone);
  check(/only an admin/.test((await fails(`select public.staff_unban('${P.fenna}')`)) ?? ""), "so cmone still cannot open it");
  await as(P.admin1);
  await db.exec(`select public.staff_unban('${P.fenna}')`);
}

/* ------------------------------------------------------------ R3-08, R3-13 */
console.log("\n— comments: the table asks the report too (R3-08) —");
{
  await fresh();
  const topic = await say(P.cem, "cem topic to report");
  await say(P.dora, "dora replies", topic);
  await as(P.ada);
  check((await rows(`select 1 from public.comments where id = '${topic}'`)).length === 1, "before: ada reads cem's topic in the table");
  await db.exec(`select public.report('comment', '${topic}', 'Other')`);
  check((await rows(`select 1 from public.comments where id = '${topic}'`)).length === 0, "R3-08: once reported, the table no longer hands it to her");
  check((await rows(`select 1 from public.comments_read where id = '${topic}' and body = 'cem topic to report'`)).length === 0, "nor the view with its words");
  check((await rows(`select 1 from public.comment_holders() where id = '${topic}'`)).length === 1, "its reply keeps its place: the topic stands as the placeholder");
  await as(P.fenna);
  check((await rows(`select 1 from public.comments where id = '${topic}'`)).length === 1, "everyone else still reads it");
  await asService();
  const pol = (await one(`select qual from pg_policies where tablename = 'comments' and policyname = 'comments_read'`)).qual;
  check(/hidden_by_report/.test(pol) && !/hidden_by_block/.test(pol), "the rule names the report question, and since 135 no block (K5′)", pol);
  /* every table a member may read directly: none other holds what a reader hides by report */
  const open = (await rows(`select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p', 'v') and has_table_privilege('authenticated', c.oid, 'select')
      order by 1`)).map((r) => r.t);
  const known = ["cities", "comments", "comments_public", "comments_read", "dj_follows", "dj_sets", "djs", "event_types", "events",
                 "events_public", "feedback", "friendships", "profile_photos", "profile_settings", "push_tokens", "swipes", "venues",
                 /* granted by Supabase's default as on live (the shim, G2-03); the rule hands a member no row of either */
                 "migrations", "venue_managers"];
  const extra = open.filter((t) => !known.includes(t));
  check(extra.length === 0, "the tables a member reads directly are the known ones (a new one is asked here first)", extra.join(", "));
}

console.log("\n— a reply refused: one sentence (R3-13) —");
{
  const top = await say(P.cem, "cem topic for replies");
  const rep = await say(P.dora, "a reply", top);
  const hiddenTop = await say(P.cem, "hidden topic");
  await asService();
  await db.exec(`update public.comments set is_hidden = true where id = '${hiddenTop}'`);
  const blockTop = await say(P.emre, "emre topic");
  await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${P.emre}', '${P.fenna}')`);
  await as(P.fenna);
  const tries = {
    "a reply to a reply": `insert into public.comments (event_id, body, parent_id) values ('${ev.id}', 'x', '${rep}')`,
    "another night": `insert into public.comments (event_id, body, parent_id) values ('${ev2.id}', 'x', '${top}')`,
    "a topic that is not there": `insert into public.comments (event_id, body, parent_id) values ('${ev.id}', 'x', '00000000-0000-0000-0000-000000000000')`,
    "a hidden topic, another night": `insert into public.comments (event_id, body, parent_id) values ('${ev2.id}', 'x', '${hiddenTop}')`,
    "a blocked author, another night": `insert into public.comments (event_id, body, parent_id) values ('${ev2.id}', 'x', '${blockTop}')`,
    "a hidden topic": `insert into public.comments (event_id, body, parent_id) values ('${ev.id}', 'x', '${hiddenTop}')`,
  };
  const said = {};
  for (const [k, q] of Object.entries(tries)) said[k] = await fails(q);
  check(Object.values(said).every((m) => m === "this comment takes no replies"), "R3-13: every refusal is the same sentence", JSON.stringify(said));
  await asService();
  await db.exec(`delete from public.blocks where blocker_id = '${P.emre}' and blocked_id = '${P.fenna}'`);
  check(/two levels/.test((await fails(`insert into public.comments (event_id, author_id, body, parent_id) values ('${ev.id}', '${P.cem}', 'x', '${rep}')`)) ?? ""), "the service keeps the plain words");
}

/* ------------------------------------------------------------ R3-14, R3-15, the bell of a closed account */
console.log("\n— the bell: a reply run and a block (R3-14) —");
{
  await asService();
  const t = await say(P.hale, "hale asks the night");
  await say(P.ivo, "ivo answers", t);
  await say(P.gus, "gus answers", t);
  const shown = async () => { await as(P.hale); return (await rows(`select actor_id, data from public.my_notifications() where kind = 'reply'`)); };
  let s = await shown();
  check(s.length === 1 && s[0].data.n === 2 && s[0].actor_id === P.gus, "two replies: one record, gus last", JSON.stringify(s));
  await asService();
  await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${P.hale}', '${P.gus}')`);
  s = await shown();
  check(s.length === 1 && s[0].data.n === 1 && s[0].actor_id === P.ivo, "R3-14: hale blocks gus, the last: the run stays, ivo's reply named", JSON.stringify(s));
  const unread = (await one(`select notifications from public.my_unread()`)).notifications;
  check(unread >= 1, "and it is counted", String(unread));
  await asService();
  await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${P.hale}', '${P.ivo}')`);
  s = await shown();
  check(s.length === 0, "nobody left she can see: the run waits", JSON.stringify(s));
  await db.exec(`delete from public.blocks where blocker_id = '${P.hale}'`).catch(() => {});
  await asService();
  await db.exec(`delete from public.blocks where blocker_id = '${P.hale}'`);
}

console.log("\n— the bell: what you reported leaves it (R3-15) —");
{
  await fresh();
  const t = await say(P.dora, "dora asks the night");
  const r1 = await say(P.berk, "berk answers", t);
  await as(P.dora);
  let s = await rows(`select data from public.my_notifications() where kind = 'reply'`);
  check(s.length === 1 && s[0].data.n === 1, "dora has berk's reply in her bell");
  await db.exec(`select public.report('comment', '${r1}', 'Harassment or bullying')`);
  s = await rows(`select data from public.my_notifications() where kind = 'reply'`);
  check(s.length === 0, "R3-15: she reports the reply: it leaves her bell", JSON.stringify(s));
  /* a spark */
  await friends(P.cem, P.dora);
  await as(P.cem);
  const sp = await val(`select public.spark_create('hike', 'a hike', now() + interval '1 day', 'the hill', array['${P.dora}']::uuid[])`);
  await as(P.dora);
  const has = async () => (await rows(`select 1 from public.my_notifications() where kind = 'spark'`)).length;
  const before = await has();
  await db.exec(`select public.report('spark', '${sp}', 'Spam or fake content')`);
  check(before === 1 && (await has()) === 0, "R3-15: a reported spark's record leaves too", `${before} → ${await has()}`);
}

console.log("\n— the bell of a closed account (promise 8: reading stays) —");
{
  await asService();
  const t = await say(P.quinn, "quinn asks");
  await say(P.ada, "ada answers", t);
  await ban(P.quinn, true);
  await as(P.quinn);
  const list = await rows(`select id from public.my_notifications()`);
  check(list.length >= 1, "a closed account reads its bell", String(list.length));
  check((await fails(`select public.notification_read(${list[0].id})`)) === null, "marks one read");
  check((await fails(`select public.notifications_read_all()`)) === null, "marks all read");
  check((await fails(`select * from public.my_unread()`)) === null, "counts it");
  check((await val(`select public.notification_delete(${list[0].id})`)) === true, "and deletes from it");
  await ban(P.quinn, false);
}

/* ------------------------------------------------------------ R3-12 */
console.log("\n— the lock screen (R3-12) —");
{
  const kinds = ["group_ask", "group_added", "group_joined", "group_match", "group_round", "group_won", "group_plan", "group_message", "group_live", "group_ticket"];
  const leaks = [];
  for (const k of kinds) for (const l of ["en", "de", "tr"]) {
    const t = await one(`select title, body from public.push_text('${k}', '${l}', '{"group":"🎉 CALL ME 0176 555","name":"berk","title":"MEET AT 5 ELM ST","text":"words"}'::jsonb)`);
    const both = t.title + " | " + t.body;
    if (/CALL ME|0176|\{/.test(both) || (["group_plan", "group_round", "group_won"].includes(k) && /ELM ST/.test(both))) leaks.push(`${k}/${l}: ${both}`);
  }
  check(leaks.length === 0, "R3-12: no group name, no line of a member, no brace on any group lock screen", leaks.join("; "));
  const t = await one(`select title from public.push_text('group_message', 'en', '{"group":"🎉 secret crew","name":"berk"}'::jsonb)`);
  check(t.title === "your group · berk", "the title says 'your group'", t.title);
  const m = await one(`select title, body from public.push_text('group_match', 'en', '{"group":"x","title":"Spiegelsaal"}'::jsonb)`);
  check(m.body === "Spiegelsaal", "the name of a night (not a member's word) still shows", JSON.stringify(m));
}

/* ------------------------------------------------------------ R3-10 */
console.log("\n— a closed account writes nothing (R3-10) —");
{
  await asService();
  await friends(P.berk, P.cem);
  await as(P.berk);
  const sp = await val(`select public.spark_create('hike', 'berk hike', now() + interval '1 day', 'the hill', array['${P.cem}']::uuid[])`);
  await as(P.cem);
  const csp = await val(`select public.spark_create('grill', 'cem grill', now() + interval '1 day', 'the park', array['${P.berk}']::uuid[])`);
  const mine = await say(P.berk, "berk words");
  await asService();
  const G = (await one(`insert into public.groups (name, created_by) values ('the crew', '${P.berk}') returning id`)).id;
  await db.exec(`insert into public.group_members (group_id, user_id) values ('${G}', '${P.berk}'), ('${G}', '${P.cem}') on conflict do nothing`);
  await db.exec(`insert into public.push_tokens (user_id, token, platform) values ('${P.berk}', 'ExpoPushToken[berk-old]', 'ios') on conflict do nothing`);
  await ban(P.berk, true);
  await as(P.berk);
  const tries = {
    push_register: `select public.push_register('ExpoPushToken[berk-new]', 'ios')`,
    feedback: `insert into public.feedback (kind, body) values ('idea', 'a closed idea')`,
    spark_create: `select public.spark_create('hike', 'again', now() + interval '1 day', 'hill', array['${P.cem}']::uuid[])`,
    spark_edit: `select public.spark_edit('${sp}', 'edited', now() + interval '2 days', 'elsewhere')`,
    spark_cancel: `select public.spark_cancel('${sp}')`,
    spark_answer: `select public.spark_answer('${csp}', 'in')`,
    "spark_invites (table)": `update public.spark_invites set answer = 'in' where spark_id = '${csp}'`,
    "comment edit": `update public.comments set body = 'changed' where id = '${mine}'`,
    "comment delete": `delete from public.comments where id = '${mine}'`,
    "a delete the rule shows no row of": `delete from public.comments where false`,
    room_post: `insert into public.room_posts (event_id, user_id, body) values ('${ev.id}', '${P.berk}', 'closed line')`,
    "group swipe": `insert into public.group_swipes (group_id, user_id, event_id, direction) values ('${G}', '${P.berk}', '${ev.id}', 'right')`,
    "group line": `insert into public.group_messages (group_id, user_id, body) values ('${G}', '${P.berk}', 'closed line')`,
  };
  /* refused by the guard ("this account is closed") or before it (no right on the table, a rule of the call) */
  const let_through = [], said = [];
  for (const [k, q] of Object.entries(tries)) { const e = await fails(q); if (e === null) let_through.push(k); else said.push(`${k}: ${e}`); }
  check(let_through.length === 0, "R3-10: every write of a closed account is refused", let_through.join(", "));
  const guard = ["push_register", "feedback", "spark_edit", "spark_cancel", "spark_answer", "comment edit", "comment delete", "a delete the rule shows no row of"];
  check(guard.every((k) => said.some((x) => x.startsWith(k + ":") && /closed/.test(x))), "the guard's own words where the call reaches a table", said.join("; "));
  await asService();
  const after = await one(`select (select count(*) from public.push_tokens where user_id = '${P.berk}')::int as tokens,
      (select count(*) from public.sparks where id = '${sp}')::int as spark,
      (select body from public.comments where id = '${mine}') as body`);
  check(after.tokens === 1 && after.spark === 1 && after.body === "berk words", "and nothing moved", JSON.stringify(after));
  /* the doors it keeps */
  await as(P.berk);
  const kept = {
    appeal: `select public.appeal('it was a misunderstanding, please look again')`,
    export: `select public.export_me()`,
    push_unregister: `select public.push_unregister('ExpoPushToken[berk-old]')`,
    bell: `select * from public.my_notifications()`,
    log_error: `select public.log_error('a crash', null, null, 'web', null, false)`,
  };
  const shut = [];
  for (const [k, q] of Object.entries(kept)) { const e = await fails(q); if (e) shut.push(`${k} → ${e}`); }
  check(shut.length === 0, "the doors promise 8 keeps open: appeal, export, signing out, the bell, the crash log", shut.join("; "));
  await asFresh(P.berk);
  check((await fails(`select public.delete_account()`)) === null, "and the deletion of the account goes through");
}

/* ------------------------------------------------------------ R2-04 */
console.log("\n— a spark counts only who the reader may see (R2-04) —");
{
  await asService();
  for (const x of ["cem", "dora", "emre", "fenna"]) await friends(P.ada, P[x]);
  await friends(P.cem, P.dora);
  await as(P.ada);
  const sp = await val(`select public.spark_create('hike', 'ada hike', now() + interval '1 day', 'the hill', array['${P.cem}', '${P.dora}', '${P.emre}', '${P.fenna}']::uuid[])`);
  for (const x of ["cem", "dora", "emre", "fenna"]) { await as(P[x]); await db.exec(`select public.spark_answer('${sp}', 'in')`); }
  await asService();
  await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${P.dora}', '${P.cem}')`);
  await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${P.ada}', '${P.emre}')`);
  await ban(P.fenna, true);
  await as(P.cem);
  const g = await one(`select going from public.spark_get('${sp}')`);
  const ppl = (await rows(`select name from public.spark_people('${sp}')`)).map((r) => r.name).sort();
  check(g && g.going === 1, "R2-04: cem counts himself only (dora blocked him, emre is blocked by the host, fenna is closed)", JSON.stringify(g));
  check(ppl.join(",") === "cem", "and the list names only him", ppl.join(","));
  await as(P.ada);
  const mine = await one(`select invited, going from public.spark_mine() where id = '${sp}'`);
  check(mine.going === 2 && mine.invited === 2, "the host counts cem and dora, not the one she blocked, not the closed one", JSON.stringify(mine));
  await ban(P.fenna, false);
  await asService();
  await db.exec(`delete from public.blocks where blocker_id in ('${P.dora}', '${P.ada}')`);
  await as(P.cem);
  check((await one(`select going from public.spark_get('${sp}')`)).going === 4, "everything lifted: all four again");
}

/* ------------------------------------------------------------ R2-08 */
console.log("\n— the group readers (R2-08) —");
{
  await asService();
  const G = (await one(`insert into public.groups (name, created_by) values ('night crew', '${P.ada}') returning id`)).id;
  for (const x of ["ada", "cem", "dora", "emre"]) await db.exec(`insert into public.group_members (group_id, user_id) values ('${G}', '${P[x]}') on conflict do nothing`);
  for (const x of ["ada", "cem", "dora", "emre"]) {
    await db.exec(`insert into public.group_messages (group_id, user_id, body) values ('${G}', '${P[x]}', 'line by ${x}')`);
    await db.exec(`insert into public.checkins (user_id, event_id) values ('${P[x]}', '${ev.id}') on conflict do nothing`).catch(() => {});
  }
  await db.exec(`insert into public.checkins (user_id, event_id) values ('${P.cem}', '${ev2.id}'), ('${P.dora}', '${ev2.id}') on conflict do nothing`).catch(() => {});
  await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${P.cem}', '${P.ada}')`);
  await ban(P.emre, true);
  await as(P.ada);
  const thread = (await rows(`select body from public.group_thread('${G}')`)).map((r) => r.body);
  check(!thread.includes("line by cem") && !thread.includes("line by emre") && thread.includes("line by dora"),
    "R2-08: group_thread leaves out the one across a block and the closed one", thread.join(" | "));
  const faces = (await one(`select faces from public.my_groups() where id = '${G}'`)).faces;
  check(!faces.includes(P.cem) && !faces.includes(P.emre) && faces.includes(P.dora), "my_groups: their faces too", JSON.stringify(faces));
  const nights = await rows(`select people from public.group_nights('${G}')`);
  const named = JSON.stringify(nights);
  check(nights.length >= 1 && !named.includes(P.cem) && !named.includes(P.emre) && named.includes(P.dora), "group_nights: their names too", named.slice(0, 200));
  const stats = await val(`select public.group_stats('${G}')`);
  const reg = JSON.stringify(stats.regular);
  check(!/"cem"|"emre"/.test(reg), "group_stats: the regular is never one of them (cem has the most nights)", reg);
  await as(P.cem);
  const t2 = (await rows(`select body from public.group_thread('${G}')`)).map((r) => r.body);
  check(!t2.includes("line by ada"), "the other way too: cem does not read ada", t2.join(" | "));
  await ban(P.emre, false);
  await asService();
  await db.exec(`delete from public.blocks where blocker_id = '${P.cem}' and blocked_id = '${P.ada}'`);
}

/* ------------------------------------------------------------ R1-07 */
console.log("\n— banned_marks: salted (R1-07) —");
{
  await asService();
  /* a row as live has them today: md5 of the email, the handle in the clear */
  await db.exec(`alter table public.banned_marks disable trigger banned_marks_salt;
                 insert into public.banned_marks (mark, handle) values (md5('old.one@mail.test'), 'old_one');
                 alter table public.banned_marks enable trigger banned_marks_salt;`);
  check((await fails(file)) === null, "133 pasted again over a plain row");
  const m = await rows(`select mark, handle from public.banned_marks`);
  check(m.length >= 1 && m.every((r) => /^[0-9a-f]{64}$/.test(r.mark) && (r.handle === null || /^[0-9a-f]{64}$/.test(r.handle))),
    "every mark and every handle is a salted sha256 now", JSON.stringify(m));
  check((await rows(`select 1 from public.banned_marks where handle = 'old_one' or mark = md5('old.one@mail.test')`)).length === 0, "nothing in the clear, no unsalted md5");
  /* the old row still does its work */
  await db.exec(`insert into auth.users (id, email) values ('cccccccc-0000-0000-0000-00000000000c', 'Old.One@mail.test')`);
  const back = await one(`select banned_at, banned_reason from public.profiles where id = 'cccccccc-0000-0000-0000-00000000000c'`);
  check(back.banned_at !== null && back.banned_reason === "banned before", "the same address comes back closed", JSON.stringify(back));
  check(/taken/.test((await fails(`update public.profiles set handle = 'old_one' where id = '${P.cem}'`)) ?? ""), "the handle stays taken");
  check((await val(`select public.banned_handle('OLD_ONE')`)) === true && (await val(`select public.banned_handle('old_two')`)) === false, "banned_handle() answers, any case");
  /* a closed person deletes now */
  await ban(P.quinn, true);
  await asFresh(P.quinn);
  check((await fails(`select public.delete_account()`)) === null, "a closed person deletes");
  await asService();
  check((await rows(`select 1 from public.banned_marks where handle = 'quinn' or mark = md5('quinn@mail.test')`)).length === 0, "the new mark is salted as it lands");
  check((await rows(`select 1 from public.banned_marks where handle = public.banned_mark_of('handle', 'quinn')`)).length === 1, "and it is there");
  await db.exec(`insert into auth.users (id, email) values ('dddddddd-0000-0000-0000-00000000000d', 'quinn@mail.test')`);
  check((await one(`select status from public.profiles where id = 'dddddddd-0000-0000-0000-00000000000d'`)).status === "SUSPENDED", "quinn's address comes back SUSPENDED");
  /* closed doors */
  await as(P.ada);
  check(Boolean(await fails(`select * from public.banned_marks_secret`)), "the secret cannot be read");
  check(Boolean(await fails(`select public.banned_mark_of('mail', 'x')`)), "nor the salting called");
  check(Boolean(await fails(`select public.banned_handle('quinn')`)), "nor banned_handle() by a member");
  /* twelve months */
  await asService();
  await db.exec(`update public.banned_marks set at = now() - interval '13 months' where handle = public.banned_mark_of('handle', 'old_one')`);
  await db.exec(`select public.retention_prune()`);
  check((await rows(`select 1 from public.banned_marks where handle = public.banned_mark_of('handle', 'old_one')`)).length === 0, "R1-07: after twelve months retention_prune lets it go");
  check((await rows(`select 1 from public.banned_marks where handle = public.banned_mark_of('handle', 'quinn')`)).length === 1, "a younger one stays");
}

/* ------------------------------------------------------------ R3-03, R3-11, R1-05 */
console.log("\n— a deletion leaves no name (R3-03, R3-11, R1-05) —");
{
  await fresh();
  const Z = P.zelda_q;
  const zc = await say(Z, "a rude thing");
  const hc = await say(P.hale, "hale says a thing");
  /* she reports, and is reported, with her name in the words */
  await as(Z);
  const made = Number(await val(`select public.report('comment', '${hc}', 'Other', 'I am zelda_q and this is rude')`));
  await as(P.ada);
  const about1 = Number(await val(`select public.report('comment', '${zc}', 'Other', 'Zelda Quixote (zelda_q@mail.test) is rude')`));
  await as(P.cem);
  const about2 = Number(await val(`select public.report('profile', 'zelda_q', 'Impersonation', 'that is not the real ZELDA_Q')`));
  /* the staff decide on her, and close and open her */
  await as(P.cmone);
  await db.exec(`select * from public.moderate_report(${about1}, 'DISMISS', 'zelda_q was joking')`);
  await as(P.admin1);
  await db.exec(`select public.staff_ban('${Z}', 'Zelda Quixote spams')`);
  await db.exec(`select public.staff_unban('${Z}')`);
  await asService();
  await db.exec(`insert into public.client_errors (user_id, message) values ('${Z}', 'a crash of zelda_q')`);
  const before = await rows(`select id from public.staff_log where target_id = '${Z}'`);
  check(before.length >= 2, "before: the staff log names her id", String(before.length));

  await asFresh(Z);
  check((await fails(`select public.delete_account()`)) === null, "zelda deletes");
  await asService();
  const m = await one(`select reporter_id, details, status from public.reports where id = ${made}`);
  check(m && m.reporter_id === null, "R3-03: the report she made stays, with no reporter", JSON.stringify(m));
  check(m && !/zelda/i.test(m.details ?? "") && /\[gone\]/.test(m.details ?? ""), "and her name is scraped from her own words", m?.details);
  await as(P.cmone);
  check((await fails(`select public.staff_report_settle('comment', '${hc}', false)`)) === null, "the staff can still settle it");
  await asService();
  const ab = await rows(`select details, evidence, snapshot, resolution, target, target_name, target_owner_id from public.reports where id in (${about1}, ${about2})`);
  const abs = JSON.stringify(ab);
  check(ab.length === 2 && !/zelda|quixote/i.test(abs), "R3-11: the reports about her keep no handle, name or email in any free text", abs.match(/.{40}(zelda|quixote).{40}/i)?.[0]);
  check(/\[gone\] \(\[gone\]\) is rude/.test(abs) && /not the real \[gone\]/.test(abs), "the words stay around the gap", abs.slice(0, 200));
  check((await rows(`select 1 from public.staff_log where target_id = '${Z}'`)).length === 0, "R1-05: no line of the staff log holds her id");
  check((await rows(`select 1 from public.staff_log where id in (${before.map((r) => r.id).join(",")})`)).length === before.length, "the lines themselves stay");
  check((await rows(`select 1 from public.client_errors where message like '%zelda%'`)).length === 0, "her crash lines went");

  /* the sweep of R1: every text, jsonb, uuid and array column of every table */
  const needles = [Z, "zelda_q", "zelda_q@mail.test", "Zelda Quixote"];
  const cols = await rows(`select n.nspname s, c.relname t, a.attname col
    from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p') and n.nspname in ('public', 'auth') and a.attnum > 0 and not a.attisdropped
      and format_type(a.atttypid, a.atttypmod) ~ '^(text|character varying|jsonb|json|uuid|text\\[\\]|uuid\\[\\]|character)'`);
  const hits = [];
  for (const c of cols) for (const nd of needles) {
    const r = await one(`select count(*)::int n, min(left("${c.col}"::text, 120)) ex from "${c.s}"."${c.t}" where "${c.col}"::text ilike '%' || $q$${nd}$q$ || '%'`);
    if (r.n) hits.push(`${c.s}.${c.t}.${c.col} ∋ ${nd === Z ? "ID" : nd} ×${r.n} e.g. ${r.ex}`);
  }
  check(hits.length === 0, "R1-05: nothing of her id, handle, email or name in any column of any table", hits.join("\n      "));
}

console.log("\n— the old scenarios still hold with 133 —");
{
  /* report-snapshot.test: the copy, and the author who goes */
  await fresh();
  const c = await say(P.cem, "you are nothing");
  await as(P.ada);
  const r = Number(await val(`select public.report('comment', '${c}', 'insults')`));
  await asService();
  const snap = (await one(`select snapshot from public.reports where id = ${r}`)).snapshot;
  check(snap.text === "you are nothing" && snap.author === "cem" && snap.author_id === P.cem, "a report still takes its copy", JSON.stringify(snap));
  /* moderation: remove, a failed decision kept */
  await as(P.cmone);
  const out = await one(`select * from public.moderate_report(${r}, 'REMOVE_CONTENT', 'rude')`);
  await asService();
  check(out.result === "SUCCESS" && (await one(`select is_hidden from public.comments where id = '${c}'`)).is_hidden, "REMOVE_CONTENT hides it");
  const cs = await say(P.cmtwo, "staff words");
  await fresh();
  await as(P.ada);
  const rs = Number(await val(`select public.report('comment', '${cs}', 'Other')`));
  await as(P.cmone);
  const f = await one(`select * from public.moderate_report(${rs}, 'SUSPEND_USER', 'trying')`);
  check(f.result === "FAILED" && /staff cannot be banned/.test(f.error ?? ""), "suspending staff: FAILED, kept, not raised", JSON.stringify(f));
  await asService();
  check((await rows(`select 1 from public.staff_log where report_id = ${rs} and result = 'FAILED'`)).length === 1, "with its audit line");
  /* a guest and anon at the door */
  await as(P.ada, { is_anonymous: true });
  check(/account/.test((await fails(`select public.report('comment', '${cs}', 'Other')`)) ?? ""), "a guest makes an account first");
  await db.exec(`set role anon; set request.jwt.claims = '';`);
  check(Boolean(await fails(`select public.report('comment', '${cs}', 'Other')`)), "signed out: no");
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
