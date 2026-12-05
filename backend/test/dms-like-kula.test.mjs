/* afterhours — direct messages the way KULA keeps them (125)
   A block keeps the conversation readable for both and closed for both, and only the one
   who blocked hears why; a deleted account leaves the conversation closed with the other;
   the record: a retry is one line, scrolling back, the shelf, a quote, a line taken back,
   a night in a message; the old calls still work. Loads 00…119 (setup-1) and 125 only. */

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
await db.exec(await read("../test/supabase-shim.sql"));
await db.exec(await read("../sql/setup-1-structure.sql"));
await db.exec(await read("../sql/125_dms.sql"));
/* a second run must not trip over the first */
await db.exec(await read("../sql/125_dms.sql"));
/* 131 joins the packages: what 125 redefines again above, 131 lays over once more */
await db.exec(await read("../sql/131_alignment_joins.sql"));
for (const f of ["132_alignment_fixes_people", "133_alignment_fixes_safety", "134_alignment_close", "135_alignment_owner_calls"]) await db.exec(await read(`../sql/${f}.sql`));

const id = (n) => `${String(n).repeat(8)}-0000-0000-0000-00000000000${n}`;
const [ADA, LENA, TOBI, MIA, NOA, OLE, GAST, ZED] = [1, 2, 3, 4, 5, 6, 7, 8].map(id);
const as = (u) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${u}"}';`);
const asGuest = (u) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${u}","is_anonymous":true}';`);
const asAnon = () => db.exec(`set role anon; set request.jwt.claims = '';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const fresh = `select set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr}', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, false);`;
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const one = async (sql) => (await db.query(sql)).rows[0];
const rows = async (sql) => (await db.query(sql)).rows;
const friends = (x, y) => `insert into public.friendships (requester_id, addressee_id, status) values ('${x}', '${y}', 'accepted');`;

await asService();
await db.exec(`
  insert into auth.users (id, email) values ('${ADA}','ada@x'),('${LENA}','lena@x'),('${TOBI}','tobi@x'),('${MIA}','mia@x'),
    ('${NOA}','noa@x'),('${OLE}','ole@x'),('${GAST}','gast@x'),('${ZED}','zed@x');
  update public.profiles set handle = 'ada',  display_name = 'Ada'  where id = '${ADA}';
  update public.profiles set handle = 'lena', display_name = 'Lena' where id = '${LENA}';
  update public.profiles set handle = 'tobi', display_name = 'Tobi' where id = '${TOBI}';
  update public.profiles set handle = 'mia',  display_name = 'Mia'  where id = '${MIA}';
  update public.profiles set handle = 'noa'  where id = '${NOA}';
  update public.profiles set handle = 'ole'  where id = '${OLE}';
  update public.profiles set handle = 'zed'  where id = '${ZED}';
  update public.profiles set adult = true, terms_version = public.terms_now();
  ${friends(ADA, LENA)} ${friends(ADA, TOBI)} ${friends(MIA, ADA)} ${friends(NOA, OLE)} ${friends(ADA, ZED)}
`);

const start = async (who, handle) => { await as(who); return (await one(`select public.dm_start('${handle}') as t`)).t; };
const send = async (who, t, body, extra = "") => { await as(who); return Number((await one(`select public.dm_send('${t}', '${body}'${extra}) as id`)).id); };
const list = async (who, shelf) => { await as(who); return rows(`select * from public.${shelf ? "dm_shelf" : "dm_list"}()`); };
const thread = async (who, t, args = "") => { await as(who); return rows(`select * from public.dm_thread('${t}'${args})`); };

console.log("\n— the old calls, the old columns —");
let tLena;
{
  tLena = await start(ADA, "lena");
  const a = await send(ADA, tLena, "see you at blitz?");
  const b = await send(LENA, tLena, "yes, 23:00");
  check(a > 0 && b > a, "dm_send(thread, body) still answers the line id");
  const t = await thread(LENA, tLena);
  const old = ["id", "user_id", "name", "body", "created_at", "mine"];
  check(t.length === 2 && old.every((k) => k in t[0]), "dm_thread(thread) still has id, user_id, name, body, created_at, mine", Object.keys(t[0] ?? {}).join(","));
  check(t[0].body === "see you at blitz?" && t[0].mine === false && t[0].name === "Ada" && t[1].mine === true, "oldest first, mine marked, the name from the profile");
  check((await thread(LENA, tLena, `, ${t[0].id}`)).length === 1, "dm_thread(thread, after) still gives only what came after");
  check(t[0].sender_id === ADA && t[0].text === t[0].body && t[0].sender_name === "Ada" && t[0].type === "TEXT" && t[0].uid,
    "and the shared names beside them: sender_id, sender_name, text, type, uid");
  check(t[0].closed === false && t[0].closed_reason === null && t[0].can_write === true, "an open conversation: not closed, writable");
  const l = await list(ADA);
  const oldL = ["id", "other_id", "handle", "name", "last_body", "last_mine", "last_id", "last_at", "unread"];
  check(l.length === 1 && oldL.every((k) => k in l[0]), "dm_list() still has its nine columns", Object.keys(l[0] ?? {}).join(","));
  check(l[0].handle === "lena" && l[0].last_body === "yes, 23:00" && l[0].last_mine === false && l[0].unread === 1, "lena, her last line, one unread");
  check(l[0].type === "DIRECT" && l[0].last_message === "yes, 23:00" && +new Date(l[0].updated_at) === +new Date(l[0].last_at) && l[0].unread_by_me === true,
    "the shared names: type DIRECT, last_message, updated_at, unread_by_me");
  check(l[0].started_by_me === true && (await list(LENA))[0].started_by_me === false, "who started it: ada, not lena");
  check(l[0].closed === false && l[0].can_write === true && l[0].archived === false, "open, writable, not on the shelf");
  await asService();
  check((await one(`select started_by from public.dm_threads where id = '${tLena}'`)).started_by === ADA, "started_by is kept on the thread");
  check(Boolean(await fails(`set role authenticated; select * from public.dm_messages`)), "the tables stay closed");
  await asService();
}

console.log("\n— who may write —");
{
  await as(ADA);
  check(/friends only/.test(await fails(`select public.dm_start('ole')`) ?? ""), "not a friend: no conversation (friends only, as before)");
  const tNoa = await start(NOA, "ole");
  await send(NOA, tNoa, "hi ole");
  await as(ADA);
  check(/no such conversation/.test(await fails(`select * from public.dm_thread('${tNoa}')`) ?? ""), "a stranger cannot read someone else's conversation");
  check(/no such conversation/.test(await fails(`select public.dm_send('${tNoa}', 'hello')`) ?? ""), "nor write into it");
  check(/no such conversation/.test(await fails(`select public.dm_archive('${tNoa}')`) ?? ""), "nor shelve it");
  check(/no such conversation/.test(await fails(`select * from public.dm_state('${tNoa}')`) ?? ""), "nor see its head");
  check((await rows(`select * from public.dm_list()`)).every((r) => r.id !== tNoa), "nor find it in the list");
  await asGuest(GAST);
  check(/sign up/.test(await fails(`select public.dm_start('ada')`) ?? ""), "a guest cannot open one");
  check(/sign up/.test(await fails(`select public.dm_send('${tLena}', 'hi')`) ?? ""), "nor write");
  await asAnon();
  check(Boolean(await fails(`select * from public.dm_list()`)), "signed out: refused");
  await asService();
  await db.exec(`update public.profiles set terms_version = 0 where id = '${LENA}'`);
  await as(LENA);
  check(Boolean(await fails(`select public.dm_send('${tLena}', 'no terms yet')`)), "terms not accepted: no line (terms_gate, 111)");
  await asService();
  await db.exec(`update public.profiles set terms_version = public.terms_now() where id = '${LENA}'`);
  await asService();
  await db.exec(`select set_config('afterhours.ban', 'on', false); update public.profiles set banned_at = now() where id = '${LENA}'; select set_config('afterhours.ban', '', false);`);
  await as(LENA);
  check(/closed/.test(await fails(`select * from public.dm_list()`) ?? ""), "a closed account reads no list");
  check(/closed/.test(await fails(`select * from public.dm_thread('${tLena}')`) ?? ""), "nor a conversation");
  check(/closed/.test(await fails(`select public.dm_send('${tLena}', 'still me')`) ?? ""), "nor writes");
  const l = (await list(ADA)).find((r) => r.id === tLena);
  check(l && l.closed === true && l.closed_reason === "inactive" && l.can_write === false && l.name === null && l.handle === null && l.other_id === null,
    "the other side: the conversation stays, closed, 'inactive', no name");
  check((await thread(ADA, tLena)).length === 2, "and its lines are still there to read");
  await as(ADA);
  check(/no such conversation/.test(await fails(`select public.dm_send('${tLena}', 'are you there?')`) ?? ""), "but take no new line");
  await asService();
  await db.exec(`select set_config('afterhours.ban', 'on', false); update public.profiles set banned_at = null where id = '${LENA}'; select set_config('afterhours.ban', '', false);`);
  check((await list(ADA)).find((r) => r.id === tLena)?.can_write === true, "the ban lifted: open again");
}

/* A block, seen from both sides, in two worlds: today's block_user (the friendship row
   goes) and the one coming (the friendship row stays, a blocks row beside it). */
const blockWorld = async (label, blocker, blocked, handleOfBlocked, handleOfBlocker, how) => {
  console.log(`\n— a block (${label}) —`);
  const t = await start(blocker, handleOfBlocked);
  const before = await send(blocker, t, "first line");
  await send(blocked, t, "second line");
  if (how === "block_user") { await as(blocker); await db.exec(`select public.block_user('${blocked}')`); }
  else { await asService(); await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${blocker}', '${blocked}')`); }
  await asService();
  const friendRow = (await one(`select count(*)::int as n from public.friendships where (requester_id = '${blocker}' and addressee_id = '${blocked}') or (requester_id = '${blocked}' and addressee_id = '${blocker}')`)).n;
  /* 124 is in the setup since the merge: block_user keeps the friendship row too (K4) */
  check(friendRow === 1, how === "block_user" ? "block_user keeps the friendship row (124, K4)" : "the friendship row still stands (as P3 will have it)");

  /* the one who blocked */
  check((await list(blocker)).every((r) => r.id !== t) && (await list(blocker, true)).every((r) => r.id !== t), "the one who blocked: gone from the list (and from the shelf)");
  const mine = await thread(blocker, t);
  check(mine.length === 2 && mine[0].body === "first line", "the one who blocked: still reads the old lines");
  check(mine.every((r) => r.closed === true && r.closed_reason === "you_blocked" && r.can_write === false), "the one who blocked: closed, reason you_blocked");
  check(mine.find((r) => !r.mine).name === null && mine.find((r) => !r.mine).sender_name === null, "the one who blocked: the other's name is not shown");
  const st = await one(`select * from public.dm_state('${t}')`);
  check(st.closed === true && st.closed_reason === "you_blocked", "dm_state says the same to them");
  await as(blocker);
  const e1 = await fails(`select public.dm_send('${t}', 'one more')`);
  check(/no such conversation/.test(e1 ?? ""), "the one who blocked: cannot write", e1);
  check(/no such conversation/.test(await fails(`select public.dm_unsay(${before})`) ?? ""), "the one who blocked: cannot take a line back in a closed conversation");
  check(!(await fails(`select public.dm_seen('${t}', ${mine[1].id})`)) && !(await fails(`select public.dm_archive('${t}', true)`)),
    "the one who blocked: may still mark it seen and shelve it");
  await db.exec(`select public.dm_archive('${t}', false)`);

  /* the one who was blocked */
  const theirs = await list(blocked);
  const row = theirs.find((r) => r.id === t);
  check(Boolean(row), "the one blocked: the conversation is still in the list");
  check(row && row.closed === true && row.closed_reason === "inactive" && row.can_write === false, "the one blocked: closed, reason only 'inactive'");
  check(row && row.name === null && row.handle === null && row.other_id === null, "the one blocked: no name, no handle, no id of the other");
  const seen = await thread(blocked, t);
  check(seen.length === 2 && seen.every((r) => r.closed_reason === "inactive"), "the one blocked: still reads the old lines, reason 'inactive'");
  await as(blocked);
  const e2 = await fails(`select public.dm_send('${t}', 'hello?')`);
  check(e2 === e1, "the one blocked: cannot write, and the refusal reads word for word like any other", e2);
  check(!JSON.stringify([theirs, seen, e2]).includes("block"), "nothing they get says block");
  const e3 = await fails(`select public.dm_start('${handleOfBlocker}')`);
  check(Boolean(e3) && !/block/.test(e3), "the one blocked: no new conversation either, and no word of a block", e3);
  return t;
};
const tTobi = await blockWorld("as today: block_user", ADA, TOBI, "tobi", "ada", "block_user");
const tMia = await blockWorld("friendship row stays, blocks row added", ADA, MIA, "mia", "ada", "row");

console.log("\n— an ended friendship and a block read the same to the other —");
{
  const tZed = await start(ADA, "zed");
  await send(ZED, tZed, "hey ada");
  await asService();
  await db.exec(`delete from public.friendships where (requester_id = '${ADA}' and addressee_id = '${ZED}')`);
  await db.exec(`update public.profile_settings set discoverable = false where user_id = '${ADA}'`);
  const unfriended = (await list(ZED)).find((r) => r.id === tZed);
  const blockedRow = (await list(TOBI)).find((r) => r.id === tTobi);
  const shape = (r) => JSON.stringify({ c: r.closed, w: r.closed_reason, cw: r.can_write, n: r.name, h: r.handle, o: r.other_id });
  check(unfriended && blockedRow && shape(unfriended) === shape(blockedRow), "unfriended and blocked: the same closed row", shape(unfriended ?? {}) + " vs " + shape(blockedRow ?? {}));
  await asService();
  await db.exec(`update public.profile_settings set discoverable = true where user_id = '${ADA}'`);
}

console.log("\n— the block lifted (friendship row kept) —");
{
  await asService();
  await db.exec(`delete from public.blocks where blocker_id = '${ADA}' and blocked_id = '${MIA}'`);
  const r = (await list(ADA)).find((x) => x.id === tMia);
  check(r && r.closed === false && r.can_write === true && r.handle === "mia", "back in the list, open, with a name");
  check((await send(MIA, tMia, "we are fine again")) > 0, "and writable again");
}

console.log("\n— a retry is one line (client_id) —");
{
  const cid = "99999999-0000-0000-0000-000000000001";
  const a = await send(ADA, tLena, "only once", `, '${cid}'`);
  const b = await send(ADA, tLena, "only once", `, '${cid}'`);
  check(a === b, "the same client id: the same line id back");
  await asService();
  check((await one(`select count(*)::int as n from public.dm_messages where client_id = '${cid}'`)).n === 1, "one row in the table");
  await asService();
  await db.exec(`delete from public.dm_messages where user_id = '${ADA}' and created_at > now() - interval '1 minute' and client_id is distinct from '${cid}'`);
  for (let i = 0; i < 19; i++) await send(ADA, tLena, `line ${i}`);
  const c = await send(ADA, tLena, "only once", `, '${cid}'`);
  check(c === a, "at the limit, a retry of a line already written still answers (it writes nothing)");
  await as(ADA);
  check(/slow down/.test(await fails(`select public.dm_send('${tLena}', 'twenty-one')`) ?? ""), "the 20-a-minute limit stands");
  check(/no such conversation/.test(await fails(`select public.dm_send('${tMia}', 'x', '${cid}')`) ?? ""), "the same client id in another conversation is refused");
  await asService();
  await db.exec(`update public.dm_messages set created_at = now() - interval '1 hour' where user_id = '${ADA}' and created_at > now() - interval '1 minute'`);
}

console.log("\n— scrolling back (before) —");
let tBig;
{
  await asService();
  tBig = (await one(`select id from public.dm_threads where id = '${tLena}'`)).id;
  /* 250 lines written straight into the table, an hour ago (the rate limit is for people) */
  await db.exec(`insert into public.dm_messages (thread_id, user_id, body, created_at) select '${tBig}', '${LENA}', 'old ' || g, now() - interval '1 hour' from generate_series(1, 250) g`);
  const last = await thread(ADA, tBig);
  check(last.length === 80, "the old call: the last 80", String(last.length));
  const back = await thread(ADA, tBig, `, 0, ${last[0].id}`);
  check(back.length === 50 && back[back.length - 1].id < last[0].id && back.every((r, i) => !i || r.id > back[i - 1].id), "before: the 50 just before, oldest first");
  const back2 = await thread(ADA, tBig, `, 0, ${back[0].id}`);
  check(back2.length === 50 && back2[49].id < back[0].id, "and again before that");
  await asService();
  const first = Number((await one(`select min(id) as m from public.dm_messages where thread_id = '${tBig}'`)).m);
  check((await thread(ADA, tBig, `, 0, ${first + 1}`)).length === 1, "at the very start: one line");
  check((await thread(ADA, tBig, `, 0, ${first}`)).length === 0, "before the first: empty");
  const between = await thread(ADA, tBig, `, ${back[10].id}, ${back[20].id}`);
  check(between.length === 9, "after and before together: what lies between", String(between.length));
}

console.log("\n— the shelf (archive) is mine alone —");
{
  await as(ADA);
  await db.exec(`select public.dm_archive('${tLena}')`);
  check((await list(ADA)).every((r) => r.id !== tLena), "shelved: out of my inbox");
  const shelf = await list(ADA, true);
  check(shelf.length === 1 && shelf[0].id === tLena && shelf[0].archived === true, "and on my shelf");
  check((await list(LENA)).some((r) => r.id === tLena && r.archived === false), "lena's inbox is untouched");
  await asService();
  await db.exec(`delete from public.push_outbox where kind = 'dm'`);
  const n = await send(LENA, tLena, "are you there?");
  await asService();
  check((await one(`select count(*)::int as n from public.push_outbox where kind = 'dm' and user_id = '${ADA}'`)).n === 0, "a line from lena: no push to a shelved conversation");
  check((await one(`select public.dm_archived('${tLena}', '${ADA}') as a, public.dm_archived('${tLena}', '${LENA}') as b`)).a === true, "dm_archived answers for the push filter");
  check(Boolean(await fails(`set role authenticated; select public.dm_archived('${tLena}', '${ADA}')`)), "and is closed to callers");
  await asService();
  check((await list(ADA, true))[0].id === tLena, "a new line does not take it off the shelf");
  await send(ADA, tLena, "here");
  await asService();
  check((await one(`select count(*)::int as n from public.push_outbox where kind = 'dm' and user_id = '${LENA}'`)).n === 1, "lena still gets her push");
  await start(ADA, "lena");
  check((await list(ADA)).some((r) => r.id === tLena) && (await list(ADA, true)).length === 0, "opening it again takes it off my shelf");
  await as(LENA);
  await db.exec(`select public.dm_archive('${tLena}', true)`);
  await start(ADA, "lena");
  check((await list(LENA, true)).some((r) => r.id === tLena), "ada opening it never takes it off lena's shelf");
  await as(LENA);
  await db.exec(`select public.dm_archive('${tLena}', false)`);
  void n;
}

console.log("\n— a quote (reply_to) —");
{
  const q = await send(LENA, tLena, "which door?");
  const r = await send(ADA, tLena, "the back one", `, null, ${q}`);
  const line = (await thread(LENA, tLena)).find((x) => x.id === r);
  check(line.reply_to === q && line.reply_to_text === "which door?" && line.reply_to_name === "Lena" && line.reply_to_gone === false, "the quote comes with its words and its writer");
  await asService();
  const other = (await thread(NOA, (await one(`select id from public.dm_threads where started_by = '${NOA}'`)).id))[0].id;
  await as(ADA);
  check(/no such message/.test(await fails(`select public.dm_send('${tLena}', 'x', null, ${other})`) ?? ""), "a line of another conversation cannot be quoted");
  check(/no such message/.test(await fails(`select public.dm_send('${tLena}', 'x', null, 999999999)`) ?? ""), "nor a line that does not exist");
}

console.log("\n— a line taken back leaves its mark —");
{
  const q = await send(LENA, tLena, "oops, wrong chat");
  const r = await send(ADA, tLena, "haha", `, null, ${q}`);
  await as(LENA);
  const res = await one(`select public.dm_unsay(${q}) as v`);
  check(res.v === null || res.v === "", "dm_unsay still answers nothing");
  const t = await thread(ADA, tLena);
  const gone = t.find((x) => x.id === q);
  check(gone && gone.unsent === true && gone.body === "" && gone.text === "", "the line keeps its place, empty, unsent");
  const quote = t.find((x) => x.id === r);
  check(quote.reply_to_gone === true && quote.reply_to_text === null && quote.reply_to_name === null, "a quote of it says only that it is gone");
  await asService();
  check((await one(`select unsent_by from public.dm_messages where id = ${q}`)).unsent_by === "author", "unsent_by: author");
  check((await one(`select count(*)::int as n from public.reports where target = '${q}'`)).n === 0, "emptying it does not trip the word watch");
  await asService();
  const count = async () => { await asService(); return (await one(`select count(*)::int as n from public.dm_messages where thread_id = '${tLena}'`)).n; };
  const before = await count();
  await as(ADA);
  await db.exec(`select public.dm_unsay(${r})`);
  check((await thread(ADA, tLena)).find((x) => x.id === r)?.unsent === true, "taking back one's own");
  const lenaLine = await send(LENA, tLena, "mine to keep");
  await as(ADA);
  await db.exec(`select public.dm_unsay(${lenaLine})`);
  check((await thread(ADA, tLena)).find((x) => x.id === lenaLine)?.unsent === false, "not someone else's");
  check((await count()) === before + 1, "no row disappears: only the new line was added");
  await as(ADA);
  check(/no such message/.test(await fails(`select public.dm_send('${tLena}', 'x', null, ${q})`) ?? ""), "a line taken back cannot be quoted");
  const l = (await list(LENA)).find((x) => x.id === tLena);
  check(l.last_body === "mine to keep", "the list's last line skips what was taken back");
}

console.log("\n— a night in a message —");
{
  await asService();
  const ev = await one(`select id, slug, title from public.events where is_published order by starts_at nulls last limit 1`);
  const n = await send(ADA, tLena, "this one?", `, null, null, '${ev.slug}'`);
  const line = (await thread(LENA, tLena)).find((x) => x.id === n);
  check(line.type === "NIGHT" && line.night_slug === ev.slug && line.night_title === ev.title && line.body === "this one?", "type NIGHT, the night's slug and title, the words as they were");
  await as(ADA);
  check(/no such night/.test(await fails(`select public.dm_send('${tLena}', 'x', null, null, 'no-such-night-anywhere')`) ?? ""), "a night that is not there is refused");
}

console.log("\n— an account deleted —");
{
  /* noa leaves; ole stays */
  await asService();
  const t = (await one(`select id from public.dm_threads where started_by = '${NOA}'`)).id;
  const oleLine = await send(OLE, t, "bye noa?");
  await as(NOA);
  await db.exec(`${fresh} select public.delete_account()`);
  await asService();
  check((await one(`select count(*)::int as n from public.dm_threads where id = '${t}'`)).n === 1, "the conversation stays");
  const keys = await rows(`
    select c.conrelid::regclass::text as tbl, a.attname as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
     where c.contype = 'f' and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)`);
  const left = [];
  for (const k of keys) {
    const n = (await one(`select count(*)::int as n from ${k.tbl} where ${k.col} = '${NOA}'`)).n;
    if (n) left.push(`${k.tbl}.${k.col}: ${n}`);
  }
  check(left.length === 0, "no row of any table still points at the person", left.join(", "));
  check(keys.some((k) => k.tbl === "dm_threads" && k.col === "started_by"), "and the walk knows started_by");
  const row = (await list(OLE)).find((r) => r.id === t);
  check(row && row.closed === true && row.closed_reason === "left" && row.can_write === false, "ole: the conversation is there, closed, 'left'");
  check(row && row.other_id === null && row.handle === null && row.name === null, "ole: nothing names who left");
  const lines = await thread(OLE, t);
  check(lines.length === 1 && lines[0].id === oleLine && lines[0].closed_reason === "left", "ole reads what ole wrote; noa's lines went with noa");
  await as(OLE);
  check(/no such conversation/.test(await fails(`select public.dm_send('${t}', 'hello?')`) ?? ""), "ole cannot write into it");
  await asService();
  const th = await one(`select a, b, started_by, left_at, seen_a, seen_b from public.dm_threads where id = '${t}'`);
  check((th.a === null) !== (th.b === null) && th.started_by === null && th.left_at, "the thread: one side empty, started_by empty, left_at set");
  await as(OLE);
  await db.exec(`${fresh} select public.delete_account()`);
  await asService();
  check((await one(`select count(*)::int as n from public.dm_threads where id = '${t}'`)).n === 0, "both gone: the conversation goes");
  check((await one(`select count(*)::int as n from public.dm_messages where thread_id = '${t}'`)).n === 0, "with every line");
  check((await one(`select count(*)::int as n from public.dm_threads where a = '${ADA}' and b = '${LENA}' or a = '${LENA}' and b = '${ADA}'`)).n === 1, "one thread a pair still holds");
  check(Boolean(await fails(`insert into public.dm_threads (a, b) values ('${ADA < LENA ? ADA : LENA}', '${ADA < LENA ? LENA : ADA}')`)), "a second thread for the same pair is refused");
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
