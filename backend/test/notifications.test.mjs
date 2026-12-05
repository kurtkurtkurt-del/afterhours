/* afterhours — the bell: a record a member reads, under every push (129, with 130) */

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
for (const d of ["../test/supabase-shim.sql", "../sql/setup-1-structure.sql",
                 "../sql/129_notifications.sql", "../sql/130_push_recipients.sql"]) {
  await db.exec(await read(d));
}
/* a second run must not trip over the first */
await db.exec(await read("../sql/129_notifications.sql"));
await db.exec(await read("../sql/130_push_recipients.sql"));
/* 131 joins the packages and lays over what the runs above took back */
await db.exec(await read("../sql/131_alignment_joins.sql"));
/* the fixes after the review lay over 131 */
for (const f of ["132_alignment_fixes_people", "133_alignment_fixes_safety", "134_alignment_close", "135_alignment_owner_calls"]) await db.exec(await read(`../sql/${f}.sql`));

const id = (c) => `${c.repeat(8)}-7777-7777-7777-777777777777`;
const [ADA, LENA, TOBI, KAI, GUS, MOD, ZED, UMA] = ["a", "b", "c", "d", "e", "f", "9", "8"].map(id);
const as = (u, extra = "") => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${u}"${extra}}';`);
const asAnon = () => db.exec(`set role anon; set request.jwt.claims = '';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const rows = async (sql) => (await db.query(sql)).rows;
const one = async (sql) => (await db.query(sql)).rows[0];
const ban = async (u, on) => { await asService(); await db.exec(`select set_config('afterhours.ban', 'on', false);
  update public.profiles set banned_at = ${on ? "now()" : "null"} where id = '${u}';
  select set_config('afterhours.ban', '', false);`); };
const list = async (u, n) => { await as(u); return rows(`select * from public.my_notifications(${n === undefined ? "" : n})`); };
const recs = async (u, kind) => { await asService(); return rows(`select * from public.notifications where user_id = '${u}'${kind ? ` and kind = '${kind}'` : ""} order by id`); };
const outbox = async (u, kind) => { await asService(); return rows(`select * from public.push_outbox where user_id = '${u}'${kind ? ` and kind = '${kind}'` : ""} order by id`); };
const fresh = `select set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr}', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, false);`;

await asService();
for (const [u, h, guest] of [[ADA, "ada"], [LENA, "lena"], [TOBI, "tobi"], [KAI, "kai"], [GUS, "gus", true], [MOD, "mod"], [ZED, "zed"], [UMA, "uma"]]) {
  await db.exec(`insert into auth.users (id, email, is_anonymous) values ('${u}', '${h}@x', ${guest ? "true" : "false"})`);
  await db.exec(`update public.profiles set handle = '${h}', display_name = '${h[0].toUpperCase() + h.slice(1)}' where id = '${u}'`);
}
await db.exec(`update public.profiles set account_type = 'community_manager' where id = '${MOD}'`);
/* kai is not findable: a stranger to ada, and his name is not hers to see */
await db.exec(`insert into public.profile_settings (user_id, discoverable) values ('${KAI}', false)
  on conflict (user_id) do update set discoverable = false`);
const friends = (a, b) => db.exec(`insert into public.friendships (requester_id, addressee_id, status) values ('${a}', '${b}', 'accepted')`);
const night = await one(`select id, slug, title from public.events where is_published order by slug limit 1`);
const night2 = await one(`select id, slug, title from public.events where is_published order by slug offset 1 limit 1`);
await db.exec(`delete from public.push_outbox`);

console.log("\n— a request and its answer —");
{
  await as(ADA);
  await db.exec(`insert into public.friendships (requester_id, addressee_id) values ('${ADA}', '${LENA}')`);
  const r = await recs(LENA, "friend_request");
  check(r.length === 1 && r[0].actor_id === ADA && r[0].read_at === null, "lena has a record of the request, from ada, unread");
  check(r[0].dest_kind === "person" && r[0].dest_id === ADA, "it leads to ada, set by the server");
  check(!("name" in r[0].data) && JSON.stringify(r[0].data) === "{}", "the record carries no name and no words", JSON.stringify(r[0].data));
  const l = await list(LENA);
  check(l.length === 1 && l[0].kind === "friend_request" && l[0].actor_name === "Ada" && l[0].url === `/friend/${ADA}`,
        "lena reads it: the kind, ada's display name, where a tap goes", JSON.stringify(l[0]));
  check((await list(TOBI)).length === 0, "tobi reads nothing of it");
  check((await list(ADA)).length === 0, "nor does ada, who sent it");
  check((await outbox(LENA, "friend_request")).length === 1, "and a push waits beside it");

  await asService();
  await db.exec(`update public.friendships set status = 'accepted' where requester_id = '${ADA}' and addressee_id = '${LENA}'`);
  const acc = await recs(ADA, "friend_accepted");
  check(acc.length === 1 && acc[0].actor_id === LENA && acc[0].dest_id === LENA, "ada has a record: lena accepted");
  check((await recs(LENA, "friend_request"))[0].read_at !== null, "lena's record of the request counts as read once she accepted");
}

console.log("\n— a request taken back —");
{
  await asService();
  await db.exec(`insert into public.friendships (requester_id, addressee_id) values ('${TOBI}', '${LENA}')`);
  check((await recs(LENA, "friend_request")).filter((x) => x.actor_id === TOBI).length === 1, "tobi's request lands");
  check((await outbox(LENA, "friend_request")).some((x) => x.key.startsWith(`request:${TOBI}:`)), "with its push");
  await db.exec(`delete from public.friendships where requester_id = '${TOBI}' and addressee_id = '${LENA}'`);
  check((await recs(LENA, "friend_request")).filter((x) => x.actor_id === TOBI).length === 0, "taken back: the unread record goes");
  check(!(await outbox(LENA, "friend_request")).some((x) => x.key.startsWith(`request:${TOBI}:`) && x.sent_at === null), "and the unsent push");
}

await friends(ADA, TOBI);
await friends(LENA, TOBI);

console.log("\n— the same night —");
{
  await asService();
  await db.exec(`insert into public.swipes (user_id, event_id, direction) values ('${LENA}', '${night.id}', 'right')`);
  await db.exec(`insert into public.swipes (user_id, event_id, direction) values ('${ADA}', '${night.id}', 'right')`);
  const m = await recs(LENA, "match");
  check(m.length === 1 && m[0].actor_id === ADA && m[0].event_id === night.id, "lena has a record: ada keeps her night too");
  const l = (await list(LENA)).find((x) => x.kind === "match");
  check(l && l.url === `/night/${night.slug}` && l.actor_name === "Ada", "it opens the night", JSON.stringify(l));
  await asService();
  await db.exec(`insert into public.rsvps (user_id, event_id, answer) values ('${ADA}', '${night.id}', 'in')`);
  check((await recs(LENA, "match")).length === 1, "ada saying in as well adds no second record");
}

console.log("\n— replies: one record a night until it is read —");
let c0, r1, r2, r3;
{
  await asService();
  c0 = (await one(`insert into public.comments (event_id, author_id, body) values ('${night.id}', '${LENA}', 'who is going?') returning id`)).id;
  r1 = (await one(`insert into public.comments (event_id, parent_id, author_id, body) values ('${night.id}', '${c0}', '${ADA}', 'me!') returning id`)).id;
  let run = await recs(LENA, "reply");
  check(run.length === 1 && run[0].actor_id === ADA && run[0].data.n === 1 && run[0].comment_id === r1, "the first reply writes a record");
  check(!JSON.stringify(run[0].data).includes("me!"), "without the words of the reply");
  check((await outbox(LENA, "reply")).length === 1, "and buzzes once");
  r2 = (await one(`insert into public.comments (event_id, parent_id, author_id, body) values ('${night.id}', '${c0}', '${TOBI}', 'me too') returning id`)).id;
  run = await recs(LENA, "reply");
  check(run.length === 1 && run[0].data.n === 2 && run[0].actor_id === TOBI, "the second only counts up, the latest is named", JSON.stringify(run[0].data));
  check((await outbox(LENA, "reply")).length === 1, "no second buzz before she reads");
  const l = (await list(LENA)).find((x) => x.kind === "reply");
  check(l && l.data.n === 2 && !("a" in l.data) && !("c" in l.data), "the list gives the count, not who else", JSON.stringify(l && l.data));
  await as(LENA);
  check((await one(`select public.notification_read(${run[0].id}) as ok`)).ok === true, "lena reads it");
  await asService();
  r3 = (await one(`insert into public.comments (event_id, parent_id, author_id, body) values ('${night.id}', '${c0}', '${ADA}', 'again') returning id`)).id;
  check((await recs(LENA, "reply")).length === 2 && (await outbox(LENA, "reply")).length === 2, "read: the next reply starts a new record and buzzes again");
  await db.exec(`insert into public.comments (event_id, author_id, body) values ('${night.id}', '${LENA}', 'see you all')`);
  check((await recs(LENA, "reply")).every((x) => x.read_at !== null), "writing on the night herself counts as caught up");
}

console.log("\n— a reply that goes —");
{
  await asService();
  await db.exec(`delete from public.push_outbox where kind = 'reply'`);
  const c = (await one(`insert into public.comments (event_id, author_id, body) values ('${night2.id}', '${ADA}', 'anyone?') returning id`)).id;
  const x = (await one(`insert into public.comments (event_id, parent_id, author_id, body) values ('${night2.id}', '${c}', '${TOBI}', 'x') returning id`)).id;
  check((await recs(ADA, "reply")).length === 1 && (await outbox(ADA, "reply")).length === 1, "tobi replies to ada: a record and a push");
  await db.exec(`delete from public.comments where id = '${x}'`);
  check((await recs(ADA, "reply")).length === 0, "the reply is deleted: the run with nothing left goes");
  check((await outbox(ADA, "reply")).filter((o) => o.sent_at === null).length === 0, "and its unsent push leaves the queue (F-041)");
  const y = (await one(`insert into public.comments (event_id, parent_id, author_id, body) values ('${night2.id}', '${c}', '${TOBI}', 'y') returning id`)).id;
  const z = (await one(`insert into public.comments (event_id, parent_id, author_id, body) values ('${night2.id}', '${c}', '${LENA}', 'z') returning id`)).id;
  check((await recs(ADA, "reply"))[0].data.n === 2, "two replies in a new run");
  await db.exec(`update public.comments set is_hidden = true where id = '${y}'`);
  const run = (await recs(ADA, "reply"))[0];
  check(run.data.n === 1 && run.comment_id === z && run.actor_id === LENA, "a hidden reply leaves the run; the other stays", JSON.stringify(run.data));
  check(!(await outbox(ADA, "reply")).some((o) => o.key === `reply:${y}` && o.sent_at === null), "its unsent push is gone (hidden, F-041)");
  /* 128 turns a deleted comment into a placeholder (removed_at); the column is made here as 128 makes it */
  await db.exec(`alter table public.comments add column if not exists removed_at timestamptz`);
  await db.exec(`update public.notifications set read_at = now() where user_id = '${ADA}' and kind = 'reply'`);
  const w = (await one(`insert into public.comments (event_id, parent_id, author_id, body) values ('${night2.id}', '${c}', '${TOBI}', 'w') returning id`)).id;
  check((await outbox(ADA, "reply")).some((o) => o.key === `reply:${w}` && o.sent_at === null), "a new run, a new push waiting");
  await db.exec(`update public.comments set removed_at = now(), body = 'x' where id = '${w}'`);
  check(!(await outbox(ADA, "reply")).some((o) => o.key === `reply:${w}`), "a reply turned into a placeholder: its unsent push goes too");
  check(!(await recs(ADA, "reply")).some((x) => x.read_at === null), "and its run with it");
  await db.exec(`update public.comments set body = 'edited' where id = '${z}'`);
  check((await recs(ADA, "reply")).some((x) => x.comment_id === z), "an ordinary edit leaves a run alone");
}

console.log("\n— sparks and a night that changes —");
{
  await asService();
  const s = (await one(`insert into public.sparks (host_id, kind, title, starts_at) values ('${ADA}', 'grill', 'our secret roof', now() + interval '2 days') returning id`)).id;
  await db.exec(`insert into public.spark_invites (spark_id, user_id) values ('${s}', '${LENA}')`);
  const sp = await recs(LENA, "spark");
  check(sp.length === 1 && sp[0].actor_id === ADA && sp[0].spark_id === s && sp[0].data.what === "grill", "lena: a record of ada's spark, its kind");
  check(!JSON.stringify(sp[0].data).includes("secret"), "not its title");
  check((await list(LENA)).find((x) => x.kind === "spark").url === `/spark/grill?invite=${s}`, "it opens the spark");
  await asService();
  await db.exec(`update public.spark_invites set answer = 'in' where spark_id = '${s}' and user_id = '${LENA}'`);
  const si = await recs(ADA, "spark_in");
  check(si.length === 1 && si[0].actor_id === LENA, "ada: lena is in");
  await db.exec(`update public.events set status = 'cancelled' where id = '${night.id}'`);
  const nc = await recs(LENA, "night_changed");
  check(nc.length === 1 && nc[0].actor_id === null && nc[0].data.what === "cancelled", "a cancelled night: a record from nobody, saying what");
  await db.exec(`update public.events set status = null where id = '${night.id}'`).catch(() => {});
}

console.log("\n— a report, for the staff —");
{
  await asService();
  await db.exec(`insert into public.reports (reporter_id, kind, target, reason) values ('${TOBI}', 'comment', '${r1}', 'mean')`);
  const rn = await recs(MOD, "report_new");
  check(rn.length === 1 && rn[0].actor_id === null && rn[0].data.type === "comment" && rn[0].report_id !== null, "the staff member has one record per report, nobody named");
  check(!JSON.stringify(rn[0]).includes(TOBI) && !JSON.stringify(rn[0].data).includes("mean"), "neither the reporter nor the reason");
  await db.exec(`insert into public.reports (reporter_id, kind, target) values ('${LENA}', 'comment', '${r1}')`);
  check((await recs(MOD, "report_new")).length === 2, "a second report is a second record");
  check((await recs(TOBI, "report_new")).length === 0, "members get none");
  await db.exec(`insert into public.reports (reporter_id, kind, target) values ('${MOD}', 'profile', '${KAI}')`);
  check((await recs(MOD, "report_new")).length === 2, "a staff member is not told of their own report");
  check((await list(MOD)).find((x) => x.kind === "report_new").url === "/panel", "it opens the panel");
}

console.log("\n— the list: fifty, read ones too —");
{
  await asService();
  for (let i = 0; i < 60; i++) {
    await db.exec(`select public.notice_put('${UMA}', null, 'night_changed', 'fill:${i}', 'night', '${night2.id}', '{"what":"moved"}'::jsonb, '${night2.id}'::uuid)`);
  }
  await db.exec(`update public.notifications set read_at = now() where user_id = '${UMA}' and key in ('fill:59', 'fill:58')`);
  const l = await list(UMA);
  check(l.length === 50, "the last fifty", String(l.length));
  check(l.filter((x) => x.read_at !== null).length === 2, "read ones stay in the list");
  check(l[0].created_at >= l[49].created_at, "newest first");
  check((await list(UMA, 10)).length === 10, "fewer when asked");
  check((await list(UMA, 500)).length === 50, "never more than fifty");
  await as(UMA);
  check((await one(`select * from public.my_unread()`)).notifications === 58, "unread: all of them, not only the fifty");
}

console.log("\n— reading and marking: only your own —");
{
  const mine = (await recs(LENA))[0];
  await as(TOBI);
  check((await one(`select public.notification_read(${mine.id}) as ok`)).ok === false, "tobi cannot mark lena's record");
  check((await one(`select public.notification_delete(${mine.id}) as ok`)).ok === false, "nor delete it");
  check((await rows(`select * from public.my_notifications()`)).every((x) => x.id !== mine.id), "nor read it");
  check(Boolean(await fails(`select * from public.notifications`)), "the table is closed");
  check(Boolean(await fails(`select public.notice_put('${TOBI}', null, 'match', 'x', null, null)`)), "nobody writes a record from outside");
  await asService();
  check(String((await one(`select read_at from public.notifications where id = ${mine.id}`)).read_at) === String(mine.read_at), "her record is as it was");

  await as(LENA);
  const before = (await one(`select * from public.my_unread()`)).notifications;
  check(before > 0, "lena has unread records");
  const unread = (await rows(`select * from public.my_notifications() where read_at is null`))[0];
  check((await one(`select public.notification_read(${unread.id}) as ok`)).ok === true, "one read");
  check((await one(`select * from public.my_unread()`)).notifications === before - 1, "one less unread");
  const n = (await one(`select public.notifications_read_all() as n`)).n;
  check(n === before - 1 && (await one(`select * from public.my_unread()`)).notifications === 0, "all read at once");
  check((await rows(`select * from public.my_notifications()`)).length > 0, "and they are all still in the list");
  const gone = (await rows(`select id from public.my_notifications()`))[0].id;
  check((await one(`select public.notification_delete(${gone}) as ok`)).ok === true, "she deletes one of hers");
  check(!(await rows(`select id from public.my_notifications()`)).some((x) => x.id === gone), "and it is gone");
}

console.log("\n— the notices of 53, as they were —");
{
  await asService();
  /* (his reply hidden above already told him once: seen) */
  await db.exec(`update public.notices set seen_at = now() where user_id = '${TOBI}'`);
  await db.exec(`select public.notice('${TOBI}', 'comment_hidden', '{"text":"my own words"}'::jsonb)`);
  await as(TOBI);
  const old = await rows(`select * from public.my_notices()`);
  check(old.length === 1 && old[0].kind === "comment_hidden" && old[0].data.text === "my own words", "my_notices answers as before");
  check(Object.keys(old[0]).sort().join() === "created_at,data,id,kind", "with the same columns");
  const l = await rows(`select * from public.my_notifications()`);
  check(l.some((x) => x.id === old[0].id && x.kind === "comment_hidden" && x.read_at === null), "and the new list shows it too");
  check((await one(`select public.notification_read(${old[0].id}) as ok`)).ok === true, "read from the new list");
  check((await rows(`select * from public.my_notices()`)).length === 0, "then the old list no longer shows it (seen)");
  await asService();
  await db.exec(`select public.notice('${TOBI}', 'role', '{"role":"user"}'::jsonb)`);
  await as(TOBI);
  await db.exec(`select public.notices_seen()`);
  check((await rows(`select * from public.my_notices()`)).length === 0, "notices_seen still clears it");
  await asService();
  const ids = await rows(`select (select max(id) from public.notices) as a, (select max(id) from public.notifications) as b`);
  check(Number(ids[0].a) !== Number(ids[0].b), "one id space for both lists");
}

console.log("\n— the doors —");
{
  await asAnon();
  check(Boolean(await fails(`select * from public.my_notifications()`)), "signed out: no list");
  check(Boolean(await fails(`select public.notifications_read_all()`)), "signed out: no marking");
  await ban(TOBI, true);
  await as(TOBI);
  /* 133 (R3-10, promise 8): a closed account still reads its bell and marks it; it writes nothing else */
  check((await fails(`select * from public.my_notifications()`)) === null, "a closed account still reads its list (133)");
  check((await fails(`select public.notifications_read_all()`)) === null, "and marks it read (133)");
  await ban(TOBI, false);
  await as(GUS, `, "is_anonymous": true`);
  check((await rows(`select * from public.my_notifications()`)).length === 0, "a guest has an empty bell");
  await asService();
  await db.exec(`insert into public.friendships (requester_id, addressee_id) values ('${ADA}', '${GUS}')`);
  check((await recs(GUS)).length === 0 && (await outbox(GUS)).length === 0, "and nothing lands in it");
}

console.log("\n— a block, either way —");
{
  await asService();
  await db.exec(`delete from public.push_outbox`);
  await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${ADA}', '${TOBI}')`);
  const c = (await one(`insert into public.comments (event_id, author_id, body) values ('${night2.id}', '${TOBI}', 'mine') returning id`)).id;
  const before = (await recs(TOBI)).length;
  await db.exec(`insert into public.comments (event_id, parent_id, author_id, body) values ('${night2.id}', '${c}', '${ADA}', 'blocked one answers')`);
  check((await recs(TOBI)).length === before && (await outbox(TOBI)).length === 0, "ada blocked tobi: her reply reaches him neither as record nor push");
  const c2 = (await one(`insert into public.comments (event_id, author_id, body) values ('${night2.id}', '${ADA}', 'mine too') returning id`)).id;
  const beforeA = (await recs(ADA)).length;
  await db.exec(`insert into public.comments (event_id, parent_id, author_id, body) values ('${night2.id}', '${c2}', '${TOBI}', 'blocked by her')`);
  check((await recs(ADA)).length === beforeA && (await outbox(ADA)).length === 0, "the other way round too");
  await db.exec(`insert into public.swipes (user_id, event_id, direction) values ('${TOBI}', '${night2.id}', 'right'), ('${ADA}', '${night2.id}', 'right')`);
  check((await recs(TOBI, "match")).filter((x) => x.event_id === night2.id).length === 0
     && (await recs(ADA, "match")).filter((x) => x.event_id === night2.id).length === 0, "friends still on paper, but no match across the block (K4)");
  await as(ADA);
  check((await one(`select public.notice_ok('${TOBI}', '${ADA}') as ok`).catch(() => ({ ok: "closed" }))).ok === "closed", "the sieve itself is not a button");
  await asService();
  await db.exec(`select public.notice('${TOBI}', 'removed', '{}'::jsonb, '${ADA}')`);
  check((await rows(`select 1 from public.notices where user_id = '${TOBI}' and kind = 'removed'`)).length === 0, "notice() with a sender asks the sieve (D-035)");
  await db.exec(`select public.notice('${LENA}', 'removed', '{}'::jsonb, '${ADA}')`);
  check((await rows(`select 1 from public.notices where user_id = '${LENA}' and kind = 'removed'`)).length === 1, "and lets through who it should");
  await db.exec(`delete from public.blocks where blocker_id = '${ADA}' and blocked_id = '${TOBI}'`);
}

console.log("\n— held back across a block, back when it is lifted —");
{
  await asService();
  await db.exec(`select public.notice_put('${TOBI}', '${ADA}', 'match', 'held:1', 'night', '${night2.id}', '{}'::jsonb, '${night2.id}'::uuid)`);
  const seen = async () => { await as(TOBI); return (await rows(`select * from public.my_notifications()`)).some((x) => x.dest_id === night2.id && x.kind === "match"); };
  const count = async () => { await as(TOBI); return (await one(`select * from public.my_unread()`)).notifications; };
  check(await seen(), "tobi sees ada's record");
  const n0 = await count();
  for (const [a, b] of [[ADA, TOBI], [TOBI, ADA]]) {
    await asService();
    await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${a}', '${b}')`);
    check(!(await seen()) && (await count()) === n0 - 1, `a block (${a === ADA ? "she blocks him" : "he blocks her"}): not shown, not counted`);
    await asService();
    await db.exec(`delete from public.blocks`);
    check(await seen(), "lifted: it is back");
  }
  await ban(ADA, true);
  check(!(await seen()), "from a closed account: not shown");
  await ban(ADA, false);
  check(await seen(), "the closing lifted: back");
  await asService();
  await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${ADA}', '${TOBI}')`);
  check((await rows(`select 1 from public.push_edges where (who = '${ADA}' and friend = '${TOBI}') or (who = '${TOBI}' and friend = '${ADA}')`)).length === 0,
        "the friends a push reads leave out a blocked pair (the row itself stays, K4)");
  check((await rows(`select 1 from public.friendships where status = 'accepted' and '${ADA}' in (requester_id, addressee_id) and '${TOBI}' in (requester_id, addressee_id)`)).length === 1, "(it does)");
  await db.exec(`delete from public.blocks`);
}

console.log("\n— a closed account, either side —");
{
  await asService();
  await ban(LENA, true);
  const before = (await recs(LENA)).length;
  await db.exec(`insert into public.friendships (requester_id, addressee_id) values ('${UMA}', '${LENA}')`);
  check((await recs(LENA)).length === before && (await outbox(LENA, "friend_request")).every((x) => !x.key.startsWith(`request:${UMA}`)),
        "a closed recipient gets no record and no push");
  await db.exec(`delete from public.friendships where requester_id = '${UMA}' and addressee_id = '${LENA}'`);
  await db.exec(`insert into public.friendships (requester_id, addressee_id) values ('${LENA}', '${UMA}')`);
  check((await recs(UMA, "friend_request")).length === 0, "nor does anyone hear from a closed sender");
  await db.exec(`delete from public.friendships where requester_id = '${LENA}' and addressee_id = '${UMA}'`);
  await db.exec(`select public.notice('${LENA}', 'appeal_no', '{}'::jsonb)`);
  check((await rows(`select 1 from public.notices where user_id = '${LENA}' and kind = 'appeal_no'`)).length === 1,
        "the staff's own notices still reach a closed account (its appeal lives there)");
  await ban(LENA, false);
}

console.log("\n— a name the reader may not see —");
{
  await asService();
  const c = (await one(`insert into public.comments (event_id, author_id, body) values ('${night2.id}', '${UMA}', 'uma asks') returning id`)).id;
  await db.exec(`insert into public.comments (event_id, parent_id, author_id, body) values ('${night2.id}', '${c}', '${KAI}', 'kai answers')`);
  const r = (await recs(UMA, "reply"))[0];
  check(r && r.actor_id === KAI, "kai's reply lands for uma");
  const l = (await list(UMA)).find((x) => x.kind === "reply");
  check(l && l.actor_name === null && l.actor_id === null, "but uma, a stranger to kai who is not findable, is not told who", JSON.stringify(l));
  check(l && l.url === `/night/${night2.slug}`, "the night still opens");
  await asService();
  await db.exec(`insert into public.friendships (requester_id, addressee_id) values ('${KAI}', '${UMA}')`);
  const fr = (await list(UMA)).find((x) => x.kind === "friend_request");
  check(fr && fr.actor_name === "Kai", "a pending request shows who asks, as the request list does");
}

console.log("\n— a push that fails takes nothing with it —");
{
  await asService();
  await db.exec(`create function public.p7_boom() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$;
                 create trigger p7_boom before insert on public.push_outbox for each row execute function public.p7_boom();`);
  await db.exec(`insert into public.friendships (requester_id, addressee_id) values ('${UMA}', '${ADA}')`);
  check((await rows(`select 1 from public.friendships where requester_id = '${UMA}' and addressee_id = '${ADA}'`)).length === 1, "the request stands though its push broke");
  check((await recs(ADA, "friend_request")).some((x) => x.actor_id === UMA), "and its record landed");
  const c = (await one(`insert into public.comments (event_id, author_id, body) values ('${night2.id}', '${ADA}', 'q') returning id`)).id;
  check(!(await fails(`insert into public.comments (event_id, parent_id, author_id, body) values ('${night2.id}', '${c}', '${LENA}', 'a')`)), "a reply stands");
  check(!(await fails(`insert into public.swipes (user_id, event_id, direction) values ('${LENA}', '${night2.id}', 'right')`)), "a keep stands");
  const t = (await one(`insert into public.dm_threads (a, b) values (least('${ADA}'::uuid, '${TOBI}'::uuid), greatest('${ADA}'::uuid, '${TOBI}'::uuid)) returning id`)).id;
  await as(ADA);
  check(!(await fails(`select public.dm_send('${t}', 'hello')`)), "a message is sent");
  await asService();
  await db.exec(`drop trigger p7_boom on public.push_outbox;
                 create trigger p7_boom before insert on public.notifications for each row execute function public.p7_boom();`);
  check(!(await fails(`insert into public.friendships (requester_id, addressee_id) values ('${UMA}', '${TOBI}')`)), "a broken record breaks no request either");
  check((await outbox(TOBI, "friend_request")).some((x) => x.key.startsWith(`request:${UMA}:`)), "and the push still goes");
  await db.exec(`drop trigger p7_boom on public.notifications; drop function public.p7_boom();`);
}

console.log("\n— a person who leaves —");
{
  await asService();
  await db.exec(`delete from public.push_outbox`);
  /* lena and ada both reply to tobi's question: one run, two people */
  const q = (await one(`insert into public.comments (event_id, author_id, body) values ('${night.id}', '${TOBI}', 'who brings music?') returning id`)).id;
  await db.exec(`insert into public.comments (event_id, parent_id, author_id, body) values ('${night.id}', '${q}', '${LENA}', 'me')`);
  await db.exec(`insert into public.comments (event_id, parent_id, author_id, body) values ('${night.id}', '${q}', '${ADA}', 'me as well')`);
  await db.exec(`insert into public.friendships (requester_id, addressee_id) values ('${LENA}', '${KAI}')`);
  /* an older caller that names lena only in its words (four arguments, no sender) */
  await db.exec(`select public.push_enqueue('${UMA}', 'friend_request', 'old:${LENA}', jsonb_build_object('name', 'Lena', 'url', '/friend/${LENA}'))`);
  const t = (await one(`select id from public.dm_threads where a = least('${ADA}'::uuid, '${LENA}'::uuid) and b = greatest('${ADA}'::uuid, '${LENA}'::uuid)`))?.id
    ?? (await one(`insert into public.dm_threads (a, b) values (least('${ADA}'::uuid, '${LENA}'::uuid), greatest('${ADA}'::uuid, '${LENA}'::uuid)) returning id`)).id;
  await as(LENA);
  await db.exec(`select public.dm_send('${t}', 'bye')`);
  await asService();
  check((await rows(`select 1 from public.notifications where actor_id = '${LENA}'`)).length > 0, "before: lena is in others' records");
  check((await rows(`select 1 from public.push_outbox where user_id <> '${LENA}' and (actor_id = '${LENA}' or data::text like '%${LENA}%' or key like '%${LENA}%')`)).length >= 3,
        "and in their queue");

  await as(LENA);
  await db.exec(`${fresh} select public.delete_account()`);
  await asService();
  check((await one(`select count(*)::int as n from auth.users where id = '${LENA}'`)).n === 0, "lena is gone");
  check((await rows(`select 1 from public.notifications where actor_id = '${LENA}' or dest_id = '${LENA}' or data::text like '%${LENA}%'`)).length === 0,
        "no record of anyone names her id");
  check((await rows(`select 1 from public.push_outbox where actor_id = '${LENA}' or key like '%${LENA}%' or data::text like '%${LENA}%'`)).length === 0,
        "no row of the queue names her id");
  check((await rows(`select 1 from public.push_outbox where data::text like '%Lena%' or data::text like '%lena%'`)).length === 0,
        "nor her name");
  check((await rows(`select 1 from public.push_outbox where data ->> 'url' = '/dm/${t}'`)).length === 0, "nor a push about her conversation");
  const run = (await recs(TOBI, "reply")).find((x) => x.event_id === night.id && x.read_at === null);
  check(run && run.data.n === 1 && run.actor_id === ADA && !JSON.stringify(run.data).includes(LENA), "tobi's run keeps ada's reply, without lena", JSON.stringify(run && run.data));
  const keys = await rows(`
    select c.conrelid::regclass::text as tbl, a.attname as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
     where c.contype = 'f' and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)
       and c.conrelid in ('public.notifications'::regclass, 'public.push_outbox'::regclass)`);
  check(keys.length === 4, "the four columns of these two tables that point at a person", JSON.stringify(keys));
  let left = 0;
  for (const k of keys) left += (await one(`select count(*)::int as n from ${k.tbl} where ${k.col} = '${LENA}'`)).n;
  check(left === 0, "none of them still points at her");
}

console.log("\n— keeping —");
{
  await asService();
  await db.exec(`update public.notifications set created_at = now() - interval '91 days' where user_id = '${UMA}' and key like 'fill:%'`);
  const n = (await one(`select public.notice_prune() as n`)).n;
  check(n === 60 && (await recs(UMA)).every((x) => !x.key || !x.key.startsWith("fill:")), "records older than 90 days go", String(n));
  check((await recs(ADA)).length > 0, "younger ones stay");
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
