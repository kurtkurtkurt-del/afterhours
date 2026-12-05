/* afterhours — every way of reaching someone, tried across a block in both directions (123, 124)
   KULA tests this as a property (P10); here every contact call is tried from both sides of a
   block made by either side, and each refusal is compared with the answer for nobody at all. */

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
/* setup-1 holds 120 to 131 since the merge; they are run once more here, as the setup test
   pastes everything twice, so the checks below see every package together. */
for (const f of ["120_person_status.sql", "121_kula_door.sql", "122_person_card.sql", "123_bonds.sql", "124_blocks.sql",
                 "125_dms.sql", "126_reports.sql", "127_moderation.sql", "128_comments.sql", "129_notifications.sql",
                 "130_push_recipients.sql", "131_alignment_joins.sql",
                 "132_alignment_fixes_people.sql", "133_alignment_fixes_safety.sql", "134_alignment_close.sql", "135_alignment_owner_calls.sql"]) await db.exec(await read("../sql/" + f));

const id = (c) => `${c.repeat(8)}-6666-6666-6666-666666666666`;
const U = { ada: id("a"), lena: id("b"), tobi: id("c"), kai: id("d") };
const NOBODY = "99999999-6666-6666-6666-666666666666";
const as = (u) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${u}"}';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const one = async (sql) => (await db.query(sql)).rows[0];
const rows = async (sql) => (await db.query(sql)).rows;
const val = async (sql) => (await one(`select ${sql} as r`)).r;
const said = [];                               // every refusal, to read for the word "block"
const refusal = async (sql) => { const m = await fails(sql); if (m) said.push(m); return m; };

await asService();
for (const [h, u] of Object.entries(U)) {
  await db.exec(`insert into auth.users (id, email) values ('${u}', '${h}@x')`);
  await db.exec(`update public.profiles set handle = '${h}', display_name = '${h}' where id = '${u}'`);
}
await db.exec(`insert into public.friendships (requester_id, addressee_id, status) values ('${U.ada}', '${U.lena}', 'accepted')`);
await as(U.ada);
const T = await val(`public.dm_start('lena')`);
await db.exec(`select public.dm_send('${T}', 'an old line')`);
const SPARK = {};
for (const h of ["ada", "lena"]) {
  await as(U[h]);
  SPARK[h] = await val(`public.spark_create('grill', 'by ${h}', now() + interval '1 day', 'park', 1)`);
}
const RANDOM_SPARK = "88888888-6666-6666-6666-666666666666";
const EV = (await rows(`select id from public.events where is_published order by starts_at nulls last, id limit 1`))[0].id;
const TOPIC = {};
for (const h of ["ada", "lena"]) {
  await as(U[h]);
  TOPIC[h] = (await one(`insert into public.comments (event_id, body) values ('${EV}', 'a topic by ${h}') returning id`)).id;
}
const NO_TOPIC = "77777777-6666-6666-6666-666666666666";

const handle = (u) => Object.keys(U).find((h) => U[h] === u);

async function across(me, other, blockedIt) {
  const h = handle(other), mine = handle(me);
  await as(me);
  console.log(`   ${mine} → ${h}`);

  /* 132 (R1-04): across a block the answer is that of a hidden stranger, 'sent', and nothing is written */
  const pairRows = async () => { await asService(); const n = (await one(`select count(*)::int as n from public.friendships where (requester_id = '${me}' and addressee_id = '${other}') or (requester_id = '${other}' and addressee_id = '${me}')`)).n; await as(me); return n; };
  const rowsBefore = await pairRows();
  check((await val(`public.friend_request('${h}')`)) === "sent" && (await pairRows()) === rowsBefore, `${mine} asks ${h}: the answer of a hidden stranger, and nothing is written`);

  /* their accepted bond, and a request that is not there, answer alike */
  check((await val(`public.friend_accept('${other}')`)) === (await val(`public.friend_accept('${NOBODY}')`)),
    `${mine} accepts ${h}: the answer for a request that is not there`);

  /* 132 (R1-04): a person whose card you may not see is nobody to dm_start */
  const stranger = await refusal(`select public.dm_start('no_such_one')`);
  check((await refusal(`select public.dm_start('${h}')`)) === stranger && stranger !== null, `${mine} starts a conversation with ${h}: refused as for nobody`);
  const none = await refusal(`select public.dm_send('${NOBODY}', 'hi')`);
  check((await refusal(`select public.dm_send('${T}', 'hi')`)) === none && none !== null, `${mine} writes in their old conversation: refused as for one that does not exist`);
  {
    const lines = await rows(`select * from public.dm_thread('${T}')`);
    check(lines.some((l) => l.body === "an old line") && lines.every((l) => l.closed === true && l.can_write === false),
      `${mine} still reads the old messages, the box closed (K6, D-019/020)`, JSON.stringify(lines.map((l) => [l.body, l.closed, l.closed_reason])));
  }

  const noFriend = await refusal(`select public.spark_create('grill', 'x', now() + interval '1 day', 'park', array['${U.tobi}']::uuid[])`);
  check((await refusal(`select public.spark_create('grill', 'x', now() + interval '1 day', 'park', array['${other}']::uuid[])`)) === noFriend && noFriend !== null,
    `${mine} invites ${h} to a spark: refused as for a stranger`);
  check(!(await rows(`select id from public.spark_inbox()`)).some((r) => r.id === SPARK[h]), `${h}'s spark does not reach ${mine}`);
  const noInvite = await refusal(`select public.spark_answer('${RANDOM_SPARK}', 'in')`);
  check((await refusal(`select public.spark_answer('${SPARK[h]}', 'in')`)) === noInvite && noInvite !== null, `${mine} answers ${h}'s spark: as for a spark that is not there`);
  await asService();
  check((await rows(`select person from public.spark_waves('${me}') where person = '${other}'`)).length === 0, `the wave of ${mine} does not reach ${h}`);
  await as(me);

  check((await rows(`select * from public.people_search('${h}')`)).length === 0, `${mine} does not find ${h}`);
  check((await rows(`select * from public.profile_card('${h}')`)).length === 0, `nor sees ${h}'s card`);
  check((await val(`public.is_friend('${other}')`)) === false, `${h} is no friend of ${mine} while it stands`);
  check(!(await rows(`select * from public.friends_list()`)).some((r) => r.other_id === other), `${h} is not in ${mine}'s list`);

  {
    const noTopic = await refusal(`insert into public.comments (event_id, parent_id, body) values ('${EV}', '${NO_TOPIC}', 'hi')`);
    check((await refusal(`insert into public.comments (event_id, parent_id, body) values ('${EV}', '${TOPIC[h]}', 'hi')`)) === noTopic && noTopic !== null,
      `${mine} replying to a comment by ${h} is refused (D-028, K9), as under a comment that is not there`);
  }
  if (!blockedIt) {
    /* 133 (R3-02): a thing the reporter may not see answers null, no error, as for nobody */
    const nobodyThere = await refusal(`select public.report('profile', '${NOBODY}', 'Spam')`);
    const them = await refusal(`select public.report('profile', '${other}', 'Spam')`);
    check(them === nobodyThere && them === null && (await val(`public.report('profile', '${other}', 'Spam')`)) === null
          && (await val(`public.report('profile', '${NOBODY}', 'Spam')`)) === null,
      `${mine} reporting the profile of ${h}, who blocked them, is refused as for nobody (D-044, K10)`);
  }
  if (!blockedIt) {
    check((await val(`public.block_user('${other}')`)) === true, `${mine} may block ${h} back, the same true`);
    await db.exec(`select public.unblock_user('${other}')`);
  }
}

async function scenario(blocker, blocked) {
  console.log(`\n— ${handle(blocker)} blocks ${handle(blocked)} —`);
  await as(blocker);
  check((await val(`public.block_user('${blocked}')`)) === true, "the block");
  await across(blocker, blocked, true);
  await across(blocked, blocker, false);

  /* the one who blocked may still report what they saw (D-043) */
  await as(blocker);
  check(!(await fails(`select public.report('profile', '${blocked}', 'x')`)), "the one who blocked can still report the other");

  await as(blocker);
  await db.exec(`select public.unblock_user('${blocked}')`);
  console.log("   lifted");
  for (const [m, o] of [[blocker, blocked], [blocked, blocker]]) {
    await as(m);
    check((await val(`public.is_friend('${o}')`)) === true, `${handle(m)} and ${handle(o)} are friends again, nothing asked`);
    check(typeof (await val(`public.dm_send('${T}', 'back')`)) === "number", `${handle(m)} writes in the old conversation again`);
    check((await rows(`select id from public.spark_inbox()`)).some((r) => r.id === SPARK[handle(o)]), `${handle(o)}'s spark reaches ${handle(m)} again`);
  }
}

await scenario(U.ada, U.lena);
await scenario(U.lena, U.ada);

console.log("\n— a block with the requests in between —");
for (const [blocker, blocked] of [[U.ada, U.kai], [U.kai, U.ada]]) {
  for (const [from, to] of [[U.ada, U.kai], [U.kai, U.ada]]) {
    await asService();
    await db.exec(`delete from public.friendships where '${U.kai}' in (requester_id, addressee_id)`);
    await db.exec(`insert into public.friendships (requester_id, addressee_id) values ('${from}', '${to}')`);
    await as(blocker);
    await db.exec(`select public.block_user('${blocked}')`);
    await as(to);
    check((await val(`public.friend_accept('${from}')`)) === null, `${handle(blocker)} blocked ${handle(blocked)}: ${handle(to)} cannot accept ${handle(from)}'s request`);
    await asService();
    check((await one(`select status from public.friendships where requester_id = '${from}' and addressee_id = '${to}'`)).status === "pending", "the request stays pending");
    await as(to);
    check((await val(`public.friend_remove('${from}')`)) === true, `${handle(to)} can decline it`);
    await as(blocker);
    await db.exec(`select public.unblock_user('${blocked}')`);
  }
}

console.log("\n— no answer says block —");
check(said.length > 10, `${said.length} refusals read`);
check(!said.some((m) => /block/i.test(m)), "none of them names a block", said.filter((m) => /block/i.test(m)).join(" | "));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
