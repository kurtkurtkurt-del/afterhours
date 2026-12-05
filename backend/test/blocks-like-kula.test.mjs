/* afterhours — a block cuts contact, it does not end the bond (123, 124) */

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
// 131 again last: it redefines objects of 123 (the merge), and is the state the database ends in
for (const f of ["123_bonds.sql", "124_blocks.sql", "123_bonds.sql", "124_blocks.sql", "131_alignment_joins.sql",
                  "132_alignment_fixes_people.sql", "133_alignment_fixes_safety.sql", "134_alignment_close.sql", "135_alignment_owner_calls.sql"]) await db.exec(await read("../sql/" + f));

const id = (c) => `${c.repeat(8)}-5555-5555-5555-555555555555`;
const people = { ada: "a", lena: "b", tobi: "c", cem: "d", kai: "e", gus: "f", hal: "1", ivo: "2", jan: "3", zoe: "4", max: "5" };
const U = Object.fromEntries(Object.entries(people).map(([h, c]) => [h, id(c)]));
const NOBODY = "99999999-5555-5555-5555-555555555555";
const as = (u) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${u}"}';`);
const asAnon = () => db.exec(`set role anon; set request.jwt.claims = '';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const one = async (sql) => (await db.query(sql)).rows[0];
const rows = async (sql) => (await db.query(sql)).rows;
const val = async (sql) => (await one(`select ${sql} as r`)).r;
const listed = async (u, other) => { await as(u); return (await rows(`select * from public.friends_list()`)).find((x) => x.other_id === other) ?? null; };
const ban = async (u, on) => {
  await asService();
  await db.exec(`select set_config('afterhours.ban', 'on', false);
    update public.profiles set banned_at = ${on ? "now()" : "null"} where id = '${u}';
    select set_config('afterhours.ban', '', false);`);
};
const pairRow = async (x, y) => { await asService(); return rows(`select status from public.friendships
  where (requester_id = '${x}' and addressee_id = '${y}') or (requester_id = '${y}' and addressee_id = '${x}')`); };

await asService();
for (const [h, u] of Object.entries(U)) {
  await db.exec(`insert into auth.users (id, email) values ('${u}', '${h}@x')`);
  await db.exec(`update public.profiles set handle = '${h}', display_name = '${h[0].toUpperCase() + h.slice(1)}' where id = '${u}'`);
}
/* ada — lena — tobi accepted; cem → ada pending; ada → kai pending */
await db.exec(`insert into public.friendships (requester_id, addressee_id, status) values
  ('${U.ada}', '${U.lena}', 'accepted'), ('${U.lena}', '${U.tobi}', 'accepted'),
  ('${U.cem}', '${U.ada}', 'pending'), ('${U.ada}', '${U.kai}', 'pending')`);

/* a night lena kept and checked into, a spark ada hosts with lena invited */
const city = await one(`select id from public.cities order by sort_order limit 1`);
await db.exec(`insert into public.venues (city_id, slug, name) values ('${city.id}', 'room-one', 'Room One')`);
await db.exec(`insert into public.events (slug, city_id, type_id, venue_id, title, meta, source, is_published, starts_at)
  values ('soon', '${city.id}', (select id from public.event_types order by sort_order limit 1),
          (select id from public.venues where slug = 'room-one'), 'Soon', 'x', 'staff', true, now() + interval '2 days')`);
const EV = (await one(`select id from public.events where slug = 'soon'`)).id;
await db.exec(`insert into public.swipes (user_id, event_id, direction) values ('${U.lena}', '${EV}', 'right')`);
await db.exec(`insert into public.checkins (user_id, event_id, show_friends) values ('${U.lena}', '${EV}', true)`);
await as(U.ada);
const SPARK = await val(`public.spark_create('grill', 'Grill', now() + interval '1 day', 'park', array['${U.lena}']::uuid[])`);

const friendOnly = async (viewer, other, handle) => {
  await as(viewer);
  return {
    friend: await val(`public.is_friend('${other}')`),
    kept: (await rows(`select * from public.friends_kept(60) where friend = '${handle}'`)).length,
    person: (await rows(`select * from public.person_kept('${handle}')`)).length,
    swipes: (await rows(`select * from public.swipes where user_id = '${other}'`)).length,
    checkins: (await rows(`select id from public.checkins where user_id = '${other}'`)).length,
    live: (await rows(`select * from public.friends_live() where friend_id = '${other}'`)).length,
  };
};

console.log("\n— before —");
{
  const s = await friendOnly(U.ada, U.lena, "lena");
  check(s.friend && s.kept === 1 && s.person === 1 && s.swipes === 1 && s.checkins === 1 && s.live === 1, "ada reads what lena keeps for friends", JSON.stringify(s));
  await asService();
  check((await rows(`select person from public.spark_waves('${U.ada}')`)).length === 2, "the wave reaches lena and tobi");
}

console.log("\n— a block keeps the bond and closes it (D-009) —");
{
  await as(U.ada);
  check((await val(`public.block_user('${U.lena}')`)) === true, "ada blocks lena");
  check((await pairRow(U.ada, U.lena)).length === 1 && (await pairRow(U.ada, U.lena))[0].status === "accepted", "the friendship row is still there, accepted");
  check((await listed(U.ada, U.lena)) === null, "not in ada's friends list");
  check((await listed(U.lena, U.ada)) === null, "not in lena's either");
  for (const [v, o, h] of [[U.ada, U.lena, "lena"], [U.lena, U.ada, "ada"]]) {
    const s = await friendOnly(v, o, h);
    check(!s.friend && s.kept === 0 && s.person === 0 && s.swipes === 0 && s.checkins === 0 && s.live === 0,
      `${h === "lena" ? "ada" : "lena"} reads nothing of ${h} that is for friends`, JSON.stringify(s));
  }
  await asService();
  check((await val(`public.are_friends('${U.ada}', '${U.lena}')`)) === false, "are_friends says no");
  check((await rows(`select x from public.friends_of('${U.ada}') x where x = '${U.lena}'`)).length === 0, "friends_of leaves her out");
  check((await rows(`select person from public.spark_waves('${U.ada}')`)).length === 0, "the wave neither reaches lena nor passes through her to tobi");
  await as(U.ada);
  check(/friend/.test((await fails(`select public.spark_create('grill', 'Again', now() + interval '1 day', 'park', array['${U.lena}']::uuid[])`)) ?? ""), "a new spark cannot invite her");
  check(Boolean(await fails(`select public.dm_start('lena')`)), "no conversation starts");
  await as(U.lena);
  check((await rows(`select id from public.profiles where id = '${U.ada}'`)).length === 0, "lena cannot read ada's profile row (131: profiles_read is your own row and the admin)");
  await asService();
  check((await rows(`select * from public.spark_invites where spark_id = '${SPARK}' and user_id = '${U.lena}'`)).length === 1, "the spark invite is not deleted (D-060)");
  await as(U.lena);
  check(!(await rows(`select id from public.spark_inbox()`)).some((r) => r.id === SPARK), "but lena's inbox does not show it");
}

console.log("\n— lifting it gives everything back (D-012) —");
{
  await as(U.ada);
  check((await val(`public.unblock_user('${U.lena}')`)) === true, "ada lifts the block");
  check((await listed(U.ada, U.lena))?.status === "accepted", "lena is ada's friend again, nothing to ask");
  check((await listed(U.lena, U.ada))?.status === "accepted", "and ada is hers");
  const s = await friendOnly(U.ada, U.lena, "lena");
  check(s.friend && s.kept === 1 && s.person === 1 && s.swipes === 1 && s.checkins === 1 && s.live === 1, "every friend-only read is back", JSON.stringify(s));
  await asService();
  check((await rows(`select person from public.spark_waves('${U.ada}')`)).length === 2, "the wave reaches through her again");
  await as(U.lena);
  check((await rows(`select id from public.spark_inbox()`)).some((r) => r.id === SPARK), "the spark invite is back in her inbox");
}

console.log("\n— a block from the other side stays (D-012) —");
{
  await as(U.ada);
  await db.exec(`select public.block_user('${U.lena}')`);
  await as(U.lena);
  await db.exec(`select public.block_user('${U.ada}')`);
  await as(U.ada);
  await db.exec(`select public.unblock_user('${U.lena}')`);
  check((await listed(U.ada, U.lena)) === null, "ada lifts hers: lena's block still stands, no friend");
  check((await friendOnly(U.ada, U.lena, "lena")).kept === 0, "nothing for friends either");
  await as(U.lena);
  check((await rows(`select * from public.my_blocks()`)).length === 1, "lena's block is hers alone");
  await db.exec(`select public.unblock_user('${U.ada}')`);
  check((await listed(U.ada, U.lena))?.status === "accepted", "lena lifts hers too: friends again");
}

console.log("\n— a pending request through a block (D-010) —");
{
  await as(U.ada);
  await db.exec(`select public.block_user('${U.cem}')`);
  check((await pairRow(U.cem, U.ada))[0]?.status === "pending", "cem's request to ada is still there");
  check((await listed(U.ada, U.cem)) === null && (await listed(U.cem, U.ada)) === null, "listed to neither side");
  await as(U.ada);
  check((await val(`public.friend_accept('${U.cem}')`)) === null, "it cannot be accepted");
  check((await val(`public.friend_accept('${U.cem}')`)) === (await val(`public.friend_accept('${NOBODY}')`)), "in the same answer as a request that is not there");
  check(!(await fails(`update public.friendships set status = 'accepted' where requester_id = '${U.cem}' and addressee_id = '${U.ada}'`)), "a direct update says nothing either");
  check((await pairRow(U.cem, U.ada))[0]?.status === "pending", "and changes nothing: still pending");
  await as(U.ada);
  await db.exec(`select public.unblock_user('${U.cem}')`);
  check((await listed(U.ada, U.cem))?.status === "pending", "lifted: the request is back");
  await as(U.ada);
  check((await val(`public.friend_accept('${U.cem}')`)) === true, "and can be accepted now");

  await as(U.kai);
  await db.exec(`select public.block_user('${U.ada}')`);
  check((await val(`public.friend_accept('${U.ada}')`)) === null, "kai blocked ada: ada's request to kai cannot be accepted");
  check((await val(`public.friend_remove('${U.ada}')`)) === true, "but kai can decline it");
  check((await pairRow(U.ada, U.kai)).length === 0, "and it is gone");
  await asService();
  await db.exec(`insert into public.friendships (requester_id, addressee_id) values ('${U.ada}', '${U.gus}')`);
  await as(U.gus);
  await db.exec(`select public.block_user('${U.ada}')`);
  await as(U.ada);
  check((await val(`public.friend_remove('${U.gus}')`)) === true, "and the one who asked can take theirs back across a block");
}

console.log("\n— a new request, both ways, one word —");
{
  await as(U.hal);
  await db.exec(`select public.block_user('${U.ivo}')`);
  /* 132 (R1-04): across a block the answer is that of a hidden stranger, 'sent'; nothing is written either way */
  check((await one(`select public.friend_request('ivo') as r`)).r === "sent", "the blocker asking: as for a hidden stranger");
  await as(U.ivo);
  check((await one(`select public.friend_request('hal') as r`)).r === "sent", "the blocked asking: the same word");
  await asService();
  check((await one(`select count(*)::int as n from public.friendships where (requester_id = '${U.hal}' and addressee_id = '${U.ivo}') or (requester_id = '${U.ivo}' and addressee_id = '${U.hal}')`)).n === 0,
    "and no row was written, either way");
  await as(U.ivo);
  check(Boolean(await fails(`insert into public.friendships (requester_id, addressee_id) values ('${U.ivo}', '${U.hal}')`)), "a direct insert is refused");
}

console.log("\n— the ceiling, nobody, yourself (D-004, D-005) —");
{
  await asService();
  await db.exec(`insert into auth.users (id, email) select gen_random_uuid(), 'many' || g || '@x' from generate_series(1, 501) g`);
  await db.exec(`insert into public.blocks (blocker_id, blocked_id)
    select '${U.max}', u.id from auth.users u where u.email like 'many%@x' order by u.email limit 499`);
  const spare = (await rows(`select u.id from auth.users u where u.email like 'many%@x'
    and not exists (select 1 from public.blocks b where b.blocker_id = '${U.max}' and b.blocked_id = u.id) limit 2`)).map((r) => r.id);
  await as(U.max);
  check((await val(`public.block_user('${spare[0]}')`)) === true, "the 500th block goes in");
  check(/five hundred/.test((await fails(`select public.block_user('${spare[1]}')`)) ?? ""), "the 501st is refused");
  check(/five hundred/.test((await fails(`select public.block_user('${NOBODY}')`)) ?? ""), "the same refusal for an id that is nobody");
  check((await val(`public.block_user('${spare[0]}')`)) === true, "blocking someone already blocked still answers true");
  check(/five hundred/.test((await fails(`select public.block_from('comment', '${NOBODY}')`)) ?? ""), "block_from meets the same ceiling");
  await db.exec(`select public.unblock_user('${spare[0]}')`);
  check((await val(`public.block_user('${spare[1]}')`)) === true, "one lifted, one more fits");

  await as(U.jan);
  check((await val(`public.block_user('${NOBODY}')`)) === true, "an id that is nobody: the same true");
  check((await rows(`select * from public.my_blocks()`)).length === 0, "and nothing is written");
  check(/yourself/.test((await fails(`select public.block_user('${U.jan}')`)) ?? ""), "not yourself");
}

console.log("\n— the kept name (D-006, D-007, D-008) —");
{
  await asService();
  await db.exec(`insert into public.profile_settings (user_id, discoverable) values ('${U.zoe}', false)
    on conflict (user_id) do update set discoverable = false`);
  await as(U.tobi);
  await db.exec(`select public.block_user('${U.lena}')`);
  let mine = await rows(`select * from public.my_blocks()`);
  check(mine.length === 1 && mine[0].display_name === "Lena" && mine[0].id === U.lena, "the name seen at the moment of the block", JSON.stringify(mine));
  check(mine[0].handle === null && Object.keys(mine[0]).join() === "id,handle,display_name,created_at", "the same four columns, handle always empty");
  await as(U.lena);
  await db.exec(`update public.profiles set display_name = 'Lena New', handle = 'lena_new' where id = '${U.lena}'`);
  await as(U.tobi);
  mine = await rows(`select * from public.my_blocks()`);
  check(mine[0].display_name === "Lena", "a new name later is not followed");
  check(!JSON.stringify(mine).includes("lena_new") && !JSON.stringify(mine).includes("Lena New"), "nor a new handle");
  await db.exec(`select public.block_user('${U.zoe}')`);
  mine = await rows(`select * from public.my_blocks() where id = '${U.zoe}'`);
  check(mine.length === 1 && mine[0].display_name === null, "someone whose card tobi could not see: no name kept");
  await as(U.gus);
  check((await rows(`select * from public.my_blocks() where id = '${U.ada}'`))[0]?.display_name === "Ada", "gus could see ada: her name is kept");
  await as(U.ada);
  await db.exec(`select public.block_user('${U.gus}')`);
  check((await rows(`select * from public.my_blocks() where id = '${U.gus}'`))[0]?.display_name === null, "ada blocks gus, who had blocked her first: no name kept");
  await asService();
  check((await one(`select count(*)::int n from public.blocks where kept_name is not null and char_length(kept_name) > 120`)).n === 0, "a kept name is at most 120 characters");
}

console.log("\n— blocking from what you can see (D-047) —");
{
  await asService();
  const C = (await one(`insert into public.comments (event_id, author_id, body) values ('${EV}', '${U.cem}', 'see you there') returning id`)).id;
  const R = (await one(`insert into public.room_posts (event_id, user_id, body) values ('${EV}', '${U.kai}', 'by the bar') returning id`)).id;
  const R2 = (await one(`insert into public.room_posts (event_id, user_id, body) values ('${EV}', '${U.jan}', 'mine') returning id`)).id;
  // jan is in the room of the night: a room line is there only for someone checked in (126)
  await db.exec(`insert into public.checkins (user_id, event_id, show_friends) values ('${U.jan}', '${EV}', false)`);
  await db.exec(`insert into public.friendships (requester_id, addressee_id, status) values ('${U.jan}', '${U.zoe}', 'accepted')`);
  await as(U.jan);
  const T = await val(`public.dm_start('zoe')`);
  await as(U.zoe);
  const M = (await one(`select public.dm_send('${T}', 'hello jan') as r`)).r;
  await asService();

  await as(U.jan);
  const r1 = await one(`select public.block_from('comment', '${C}') as r`);
  check(r1.r === true && Object.keys(r1).length === 1, "from a comment: the answer is true and nothing else");
  check((await rows(`select * from public.my_blocks() where id = '${U.cem}'`)).length === 1, "its writer is blocked");
  check((await val(`public.block_from('room_post', '${R}')`)) === true && (await rows(`select * from public.my_blocks() where id = '${U.kai}'`)).length === 1, "from a line in the room");
  check((await val(`public.block_from('dm_message', '${M}')`)) === true && (await rows(`select * from public.my_blocks() where id = '${U.zoe}'`)).length === 1, "from a direct message");
  check((await pairRow(U.jan, U.zoe))[0]?.status === "accepted", "the friendship with the writer stays");
  await as(U.jan);
  const before = (await rows(`select * from public.my_blocks()`)).length;
  check((await val(`public.block_from('room_post', '${R2}')`)) === true, "your own line: true");
  check((await val(`public.block_from('comment', '${NOBODY}')`)) === true, "a comment that is nobody's: true");
  check((await rows(`select * from public.my_blocks()`)).length === before, "and neither blocks anyone");
  await as(U.hal);
  check((await val(`public.block_from('dm_message', '${M}')`)) === true, "a message from a conversation that is not yours: true");
  check((await rows(`select * from public.my_blocks() where id = '${U.zoe}'`)).length === 0, "and its writer is not blocked");
  check(/kind/.test((await fails(`select public.block_from('profile', '${U.zoe}')`)) ?? ""), "only comment, room_post and dm_message");
  await ban(U.max, true);
  await as(U.max);
  check(/closed/.test((await fails(`select public.block_from('comment', '${C}')`)) ?? ""), "a closed account blocks nothing");
  check(/closed/.test((await fails(`select public.block_user('${U.cem}')`)) ?? ""), "nor by id");
  await ban(U.max, false);
  await asAnon();
  check(Boolean(await fails(`select public.block_from('comment', '${C}')`)), "signed out, nothing");
  check(Boolean(await fails(`select public.block_user('${U.cem}')`)), "signed out, not by id either");
}

console.log("\n— nobody is told —");
{
  await as(U.lena);
  check((await rows(`select * from public.my_blocks()`)).length === 0, "lena's own list does not show tobi's block");
  check((await val(`public.unblock_user('${U.tobi}')`)) === false, "she cannot lift it");
  await as(U.ivo);
  check((await val(`public.block_user('${U.hal}')`)) === true, "the blocked may block back, the same true");
  check((await val(`public.block_user('${NOBODY}')`)) === true, "as for nobody at all");
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
