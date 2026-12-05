/* afterhours — the bond between two people, as KULA keeps it (123) */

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

const id = (c) => `${c.repeat(8)}-4444-4444-4444-444444444444`;
const people = { ada: "a", lena: "b", tobi: "c", cem: "d", kai: "e", gus: "f", nil: "1", pia: "2", rob: "3", sam: "4", uma: "5", vic: "6", zoe: "7" };
const U = Object.fromEntries(Object.entries(people).map(([h, c]) => [h, id(c)]));
const NOHANDLE = id("8");
const as = (u) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${u}"}';`);
const asGuest = (u) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${u}","is_anonymous":true}';`);
const asAnon = () => db.exec(`set role anon; set request.jwt.claims = '';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const one = async (sql) => (await db.query(sql)).rows[0];
const rows = async (sql) => (await db.query(sql)).rows;
const ask = async (handle, note) => (await one(`select public.friend_request('${handle}'${note === undefined ? "" : ", " + note}) as r`)).r;
const ban = async (u, on) => {
  await asService();
  await db.exec(`select set_config('afterhours.ban', 'on', false);
    update public.profiles set banned_at = ${on ? "now()" : "null"} where id = '${u}';
    select set_config('afterhours.ban', '', false);`);
};
const listed = async (u) => { await as(u); return (await rows(`select * from public.friends_list()`)); };

await asService();
for (const [h, u] of Object.entries(U)) {
  await db.exec(`insert into auth.users (id, email) values ('${u}', '${h}@x')`);
  await db.exec(`update public.profiles set handle = '${h}', display_name = '${h}' where id = '${u}'`);
}
await db.exec(`insert into auth.users (id, email) values ('${NOHANDLE}', 'nohandle@x')`);
await db.exec(`update public.profiles set handle = null where id = '${NOHANDLE}'`);

/* Pairs that stood both ways before 123 (a direct insert could make them). The setup holds 123
   since the merge, so its one-row index is taken away first, as the table was before 123. */
await db.exec(`drop index if exists public.friendships_pair_key`);
await db.exec(`
  insert into public.friendships (requester_id, addressee_id, status, created_at) values
    ('${U.nil}', '${U.pia}', 'pending',  now() - interval '3 days'),
    ('${U.pia}', '${U.nil}', 'accepted', now() - interval '1 day'),
    ('${U.rob}', '${U.sam}', 'pending',  now() - interval '5 days'),
    ('${U.sam}', '${U.rob}', 'pending',  now() - interval '2 days'),
    ('${U.uma}', '${U.vic}', 'accepted', now() - interval '9 days'),
    ('${U.vic}', '${U.uma}', 'accepted', now() - interval '4 days');
`);

await db.exec(await read("../sql/123_bonds.sql"));
/* a second run must not trip over the first */
await db.exec(await read("../sql/123_bonds.sql"));
/* and 131, which redefines objects of 123, last: the state the database ends in */
await db.exec(await read("../sql/131_alignment_joins.sql"));
for (const f of ["132_alignment_fixes_people", "133_alignment_fixes_safety", "134_alignment_close", "135_alignment_owner_calls"]) await db.exec(await read(`../sql/${f}.sql`));

console.log("\n— one row per pair (B-009) —");
{
  await asService();
  const pair = async (x, y) => rows(`select requester_id, addressee_id, status from public.friendships
    where (requester_id = '${x}' and addressee_id = '${y}') or (requester_id = '${y}' and addressee_id = '${x}')`);
  const np = await pair(U.nil, U.pia);
  check(np.length === 1 && np[0].status === "accepted" && np[0].requester_id === U.pia, "pending and accepted both ways: the accepted row stays");
  const rs = await pair(U.rob, U.sam);
  check(rs.length === 1 && rs[0].requester_id === U.rob && rs[0].status === "pending", "two pending: the older stays, still pending (no consent is made up)");
  const uv = await pair(U.uma, U.vic);
  check(uv.length === 1 && uv[0].requester_id === U.uma && uv[0].status === "accepted", "two accepted: the older stays");

  await as(U.ada);
  check(!(await fails(`insert into public.friendships (requester_id, addressee_id) values ('${U.ada}', '${U.lena}')`)), "a direct request goes in");
  await as(U.lena);
  check(Boolean(await fails(`insert into public.friendships (requester_id, addressee_id) values ('${U.lena}', '${U.ada}')`)), "the other way round cannot stand next to it");
  check((await ask("ada")) === "accepted", "asking back accepts the one already there");
  await asService();
  check((await pair(U.ada, U.lena)).length === 1, "still one row for the pair");
}

console.log("\n— one id for the bond (B-001), the list carries it (B-043) —");
{
  await asService();
  const r = await one(`select count(*)::int n, count(distinct id)::int d, count(id)::int i from public.friendships`);
  check(r.n === r.d && r.n === r.i, "every row has its own id");
  const mine = await listed(U.ada);
  const theirs = await listed(U.lena);
  const a = mine.find((x) => x.other_id === U.lena), b = theirs.find((x) => x.other_id === U.ada);
  check(a && b && a.id && a.id === b.id, "both sides see the same bond id");
  check(a && a.created_at && "note" in a && a.direction === "outgoing" && b.direction === "incoming", "created_at and note come with it, the old columns too");
}

console.log("\n— a note with a request (B-006) —");
{
  await as(U.ada);
  check((await ask("tobi", "'we met at the open air'")) === "sent", "a request with a few words");
  const out = (await listed(U.ada)).find((x) => x.other_id === U.tobi);
  check(out && out.note === "we met at the open air", "the one who asked sees the note");
  const inc = (await listed(U.tobi)).find((x) => x.other_id === U.ada);
  check(inc && inc.note === "we met at the open air", "the one who is asked sees it");
  await as(U.cem);
  check((await rows(`select * from public.friendships where note is not null`)).length === 0, "nobody else reads it");
  check(!JSON.stringify(await rows(`select * from public.friends_list()`)).includes("open air"), "nor gets it in their own list");
  await asService();
  const pushes = JSON.stringify(await rows(`select * from public.push_outbox`));
  check(!pushes.includes("open air"), "the push about the request carries no note");
  await as(U.ada);
  check(/300/.test((await fails(`select public.friend_request('cem', '${"x".repeat(301)}')`)) ?? ""), "301 characters are refused");
  check((await ask("cem", "'   '")) === "sent", "an empty note is no note");
  check((await listed(U.ada)).find((x) => x.other_id === U.cem)?.note === null, "and is stored as none");
  await as(U.tobi);
  check(Boolean(await fails(`update public.friendships set note = 'changed' where requester_id = '${U.ada}'`)), "a note is written only at birth");
  await as(U.kai);
  check(!(await fails(`insert into public.friendships (requester_id, addressee_id, note) values ('${U.kai}', '${U.gus}', '  hi  ')`)), "a direct request may carry a note");
  await asService();
  check((await one(`select note from public.friendships where requester_id = '${U.kai}' and addressee_id = '${U.gus}'`)).note === "hi", "trimmed like the call");
}

console.log("\n— a handle first (B-013) —");
{
  await as(NOHANDLE);
  check(/handle/.test((await fails(`select public.friend_request('zoe')`)) ?? ""), "an account without a handle cannot ask");
  check(/handle/.test((await fails(`select public.friend_request('nobody_here')`)) ?? ""), "the same answer whether the handle exists or not");
  check(/handle/.test((await fails(`insert into public.friendships (requester_id, addressee_id) values ('${NOHANDLE}', '${U.zoe}')`)) ?? ""), "nor by a direct insert");
  await as(U.zoe);
  check(!(await fails(`insert into public.friendships (requester_id, addressee_id) values ('${U.zoe}', '${NOHANDLE}')`)), "someone with a handle may still ask them");
  await as(NOHANDLE);
  check((await one(`select public.friend_accept('${U.zoe}') as r`)).r === true, "and they may accept");
  await asGuest(U.gus);
  check(/account/.test((await fails(`select public.friend_request('zoe')`)) ?? ""), "a guest is told to make an account, as before");
  await asAnon();
  check(Boolean(await fails(`select public.friend_request('zoe')`)), "signed out, nothing");
}

console.log("\n— one way only (B-025) —");
{
  await as(U.lena);
  check(Boolean(await fails(`update public.friendships set status = 'pending' where requester_id = '${U.ada}' and addressee_id = '${U.lena}'`)), "an accepted bond cannot be turned back to pending");
  await asService();
  check((await one(`select status from public.friendships where requester_id = '${U.ada}' and addressee_id = '${U.lena}'`)).status === "accepted", "it stays accepted");
  await as(U.ada);
  await db.exec(`update public.friendships set status = 'accepted' where requester_id = '${U.ada}' and addressee_id = '${U.tobi}'`);
  await asService();
  check((await one(`select status from public.friendships where requester_id = '${U.ada}' and addressee_id = '${U.tobi}'`)).status === "pending", "the one who asked cannot accept their own request");
  await as(U.tobi);
  check(!(await fails(`update public.friendships set status = 'accepted' where requester_id = '${U.ada}' and addressee_id = '${U.tobi}'`)), "the one who was asked accepts");
  await as(U.cem);
  check((await one(`select public.friend_accept('${U.kai}') as r`)).r === null, "accepting a request that is not yours does nothing");
}

/* the web now: ada — lena, ada — tobi (accepted), lena — kai, kai — zoe */
await asService();
await db.exec(`insert into public.friendships (requester_id, addressee_id, status) values
  ('${U.lena}', '${U.kai}', 'accepted'), ('${U.kai}', '${U.zoe}', 'accepted')`);

console.log("\n— a closed account (B-017, B-062, B-041) —");
{
  await asService();
  check((await rows(`select person from public.spark_waves('${U.ada}') where person = '${U.zoe}'`)).length === 1, "before: the wave reaches zoe through lena and kai");
  check((await rows(`select person from public.wave_paths('${U.ada}') where person = '${U.zoe}'`)).length === 1, "and so do the wave paths");

  await ban(U.kai, true);
  await as(U.ada);
  /* 132 (R1-04): a closed account is answered as a hidden stranger is, 'sent', and nothing is written */
  await asService();
  const kaiRows = async () => (await one(`select count(*)::int as n from public.friendships where requester_id = '${U.ada}' and addressee_id = '${U.kai}'`)).n;
  await as(U.ada);
  const toKai = await ask("kai");
  await asService();
  check(toKai === "sent" && (await kaiRows()) === 0, "a closed account cannot be asked");
  await as(U.ada);
  check((await ask("kai")) === "sent", "in the same word as a hidden stranger");
  check(Boolean(await fails(`insert into public.friendships (requester_id, addressee_id) values ('${U.ada}', '${U.kai}')`)), "nor by a direct insert");
  await asService();
  check((await rows(`select person from public.spark_waves('${U.ada}') where person in ('${U.kai}', '${U.zoe}')`)).length === 0, "the wave does not pass through a closed account");
  check((await rows(`select person from public.wave_paths('${U.ada}') where '${U.kai}' = any(path)`)).length === 0, "no wave path runs through it");
  check((await rows(`select x from public.friends_of('${U.lena}') x where x = '${U.kai}'`)).length === 0, "friends_of leaves it out");
  check((await one(`select public.are_friends('${U.lena}', '${U.kai}') as r`)).r === false, "are_friends says no");
  check((await rows(`select * from public.friendships where requester_id = '${U.kai}' and addressee_id = '${U.gus}' and status = 'pending'`)).length === 1, "its pending request is still there");
  check(!(await listed(U.gus)).some((x) => x.other_id === U.kai), "but not listed to the one it was sent to");
  check(!(await listed(U.lena)).some((x) => x.other_id === U.kai), "and the bond is not listed while it is closed");
  await as(U.lena);
  check((await one(`select public.is_friend('${U.kai}') as r`)).r === false, "is_friend says no");
  await as(U.gus);
  check((await one(`select public.friend_accept('${U.kai}') as r`)).r === null, "its request cannot be accepted meanwhile");
  await asService();
  check((await one(`select status from public.friendships where requester_id = '${U.kai}' and addressee_id = '${U.gus}'`)).status === "pending", "it stays pending");
  await as(U.kai);
  check(/closed/.test((await fails(`select public.friend_request('ada')`)) ?? ""), "the closed account cannot ask");
  check(/closed/.test((await fails(`select public.friend_accept('${U.lena}')`)) ?? ""), "nor accept");

  await ban(U.kai, false);
  await asService();
  check((await rows(`select person from public.spark_waves('${U.ada}') where person = '${U.zoe}'`)).length === 1, "lifted: the wave reaches zoe again, nothing rebuilt");
  check((await listed(U.lena)).some((x) => x.other_id === U.kai && x.status === "accepted"), "the bond is listed again");
  check((await listed(U.gus)).some((x) => x.other_id === U.kai && x.status === "pending"), "and so is the request");
  await as(U.gus);
  check((await one(`select public.friend_accept('${U.kai}') as r`)).r === true, "which can now be accepted");
}

console.log("\n— someone who is gone —");
{
  await asService();
  await db.exec(`delete from auth.users where id = '${U.vic}'`);
  await as(U.ada);
  check((await ask("vic")) === "notfound", "a deleted account is nobody to ask");
  check((await one(`select public.friend_accept('${U.vic}') as r`)).r === null, "nor to accept");
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
