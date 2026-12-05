/* afterhours — the seven packages joined (131)
   120 to 130 were each tested on their own. This test loads the whole chain, as the setup
   has it, and asks what only shows when all of them are in: a block keeps the bond row, so
   every friend reader must ask the doors of 123; what you reported is gone for you on every
   reader; a conversation on your shelf pushes nothing; the notification records age out;
   a placeholder is not a comment on the venue desk; the service may write a bond for a
   closed account but never across a block; a deleted token opens no door; a deletion leaves
   no row behind, a closed account included; the export holds nothing of anybody else. */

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
/* Supabase has a service role; the shim does not (121 grants to it when it exists) */
await db.exec(`do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;`);
await db.exec(await read("../sql/setup-1-structure.sql"));
/* the fixes after the review (132, 133) lay over what this file checks; once the setup holds them this
   is a second paste, which they allow */
for (const f of ["132_alignment_fixes_people", "133_alignment_fixes_safety", "134_alignment_close", "135_alignment_owner_calls"]) await db.exec(await read(`../sql/${f}.sql`));

const id = (c, n) => `${c.repeat(8)}-${n}${n}${n}${n}-${n}${n}${n}${n}-${n}${n}${n}${n}-${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}`;
const [ADA, LENA, TOBI, MIA, JAN, PIA, BEN, GUS, ZOE, CEM, AD] =
  ["a", "b", "c", "d", "e", "f", "1", "2", "3", "4", "5"].map((c) => id(c, "9"));
const as = (u) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${u}"}';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const asServiceRole = () => db.exec(`set role service_role; set request.jwt.claims = '{"role":"service_role"}';`);
/* deleting wants a sign-in from the last ten minutes (111): the token says so */
const fresh = `select set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr}', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, false);`;
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const one = async (sql) => (await db.query(sql)).rows[0];
const rows = async (sql) => (await db.query(sql)).rows;

await asService();
const people = [[ADA, "ada"], [LENA, "lena"], [TOBI, "tobi"], [MIA, "mia"], [JAN, "jan"], [PIA, "pia"],
                [BEN, "ben"], [GUS, "gus"], [ZOE, "zoe"], [CEM, "cem"], [AD, "desk"]];
for (const [u, h] of people) {
  await db.exec(`insert into auth.users (id, email) values ('${u}', '${h}@x');
                 update public.profiles set handle = '${h}', display_name = '${h}' where id = '${u}'`);
}
await db.exec(`update public.profiles set is_admin = true, account_type = 'admin' where id = '${AD}';
               update public.profiles set account_type = 'community_manager' where id = '${CEM}'`);
const pair = (a, b) => `('${a}', '${b}', 'accepted')`;
await db.exec(`insert into public.friendships (requester_id, addressee_id, status) values
  ${[pair(ADA, LENA), pair(ADA, TOBI), pair(LENA, TOBI), pair(ADA, MIA), pair(ADA, PIA), pair(ADA, JAN)].join(", ")}`);

const ev = await one(`select id, slug from public.events where is_published and starts_at > now() order by starts_at limit 1`);
const say = async (who, body, parent = null, on = ev.id) =>
  (await one(`insert into public.comments (event_id, author_id, author_name, body, parent_id)
              values ('${on}', '${who}', 'x', '${body}', ${parent ? `'${parent}'` : "null"}) returning id`)).id;
const walk = async (fn, who) => { await as(who); const r = (await one(`select public.${fn}() as m`)).m; await asService(); return JSON.stringify(r ?? {}); };
const bonded = async (a, b) => (await rows(`select 1 from public.bond_edges() e where e.a = '${a}' and e.b = '${b}'`)).length > 0;
const pushEdge = async (a, b) => (await rows(`select 1 from public.push_edges where who = '${a}' and friend = '${b}'`)).length > 0;

/* a past night lena and ada both kept: the past feed names the friends who were there */
const city = await one(`select id from public.cities order by sort_order limit 1`);
const type = (await one(`select id from public.event_types limit 1`)).id;
const past = await one(`insert into public.events (slug, city_id, type_id, title, meta, starts_at, image_url, source, external_id, is_published)
  values ('joined-past', '${city.id}', '${type}', 'Last week', 'x', now() - interval '2 days', 'https://img/p.jpg', 'ticketmaster', 'tm-joined', true) returning id`);
await db.exec(`insert into public.swipes (user_id, event_id, direction) values
                 ('${ADA}', '${past.id}', 'right'), ('${LENA}', '${past.id}', 'right'), ('${TOBI}', '${past.id}', 'right')`);
const pastPeople = async (who) => {
  await as(who);
  const r = (await rows(`select id, people from public.past_feed(null, null, null, 30)`)).find((x) => x.id === past.id);
  await asService();
  return r ? r.people : [];
};

console.log("\n— before any block: the doors see the bonds —");
{
  check(await bonded(ADA, LENA) && await bonded(LENA, ADA), "bond_edges holds ada and lena both ways");
  check(await pushEdge(ADA, LENA), "push_edges too");
  await as(ADA);
  check((await one(`select public.is_linked('${LENA}') as l`)).l === true, "is_linked: yes");
  await asService();
  check((await walk("people_map", ADA)).includes(LENA), "the people map of ada has lena");
  check((await pastPeople(ADA)).includes("lena"), "the past feed of ada names lena", JSON.stringify(await pastPeople(ADA)));
}

console.log("\n— a block: every friend reader, both ways (K4) —");
{
  await as(LENA);
  await db.exec(`select public.block_user('${ADA}')`);
  await asService();
  check((await one(`select count(*)::int as n from public.friendships where requester_id = '${ADA}' and addressee_id = '${LENA}'`)).n === 1,
    "the bond row stays (124)");
  check(!(await bonded(ADA, LENA)) && !(await bonded(LENA, ADA)), "bond_edges drops the pair, both ways");
  check(!(await pushEdge(ADA, LENA)) && !(await pushEdge(LENA, ADA)), "push_edges drops it (131)");
  check(!(await rows(`select x from public.friends_of('${ADA}') x`)).some((r) => r.x === LENA), "friends_of ada has no lena");
  await as(ADA);
  check((await one(`select public.is_linked('${LENA}') as l`)).l === false, "is_linked: no, for the one blocked (131)");
  await as(LENA);
  check((await one(`select public.is_linked('${ADA}') as l`)).l === false, "nor for the one who blocked");
  await asService();
  check(!(await walk("people_map", ADA)).includes(LENA), "the people map of ada has no lena (131)");
  check(!(await walk("people_map", LENA)).includes(ADA), "nor that of lena any ada");
  check(!(await walk("people_places", ADA)).includes(LENA), "people_places of ada: no lena (131)");
  check(!(await walk("people_places", LENA)).includes(ADA), "nor the other way");
  check(!(await pastPeople(ADA)).includes("lena"), "the past feed of ada does not name lena (131)");
  check(!(await pastPeople(LENA)).includes("ada"), "nor that of lena ada");
  check((await pastPeople(ADA)).includes("tobi"), "tobi is still named");
  const crowdMia = await rows(`select id from public.crowd_drawn('${MIA}')`);
  check(!crowdMia.some((r) => r.id === LENA), "the crowd of mia does not reach lena through ada (131)", JSON.stringify(crowdMia));
  await as(TOBI);
  check((await one(`select public.is_linked('${ADA}') as l`)).l === true && (await one(`select public.is_linked('${LENA}') as l`)).l === true,
    "tobi keeps both: a block is between two people");
  await as(ADA);
  const fk = await rows(`select friend from public.friends_kept(60)`);
  check(!fk.some((r) => r.friend === "lena"), "friends_kept of ada does not name lena (131)", JSON.stringify(fk));
  check(fk.some((r) => r.friend === "tobi"), "it names tobi");
  check((await rows(`select 1 from public.profiles where id = '${TOBI}'`)).length === 0, "and the row of tobi is not read through the table (131, A-040)");
  check((await rows(`select handle from public.profiles where id = '${ADA}'`)).length === 1 && Boolean(await fails(`select is_admin from public.profiles where id = '${ADA}'`)),
    "ada reads her own row; is_admin only through profile_me (134)");
  await as(AD);
  check((await rows(`select 1 from public.profiles where id = '${TOBI}'`)).length === 1, "the admin reads it");
  await as(LENA);
  await db.exec(`select public.unblock_user('${ADA}')`);
  await asService();
  check(await bonded(ADA, LENA) && (await walk("people_map", ADA)).includes(LENA), "unblocked: the bond and the map come back");
}

console.log("\n— a ban hides the bond; lifting it brings bond and words back —");
const cTobi = await say(TOBI, "tobi was here");
{
  await as(AD);
  await db.exec(`select public.staff_ban('${TOBI}', 'spam')`);
  await asService();
  check(!(await bonded(ADA, TOBI)), "bond_edges drops a closed account");
  await as(ADA);
  check((await one(`select public.is_linked('${TOBI}') as l`)).l === false, "is_linked: no");
  check(!(await pastPeople(ADA)).includes("tobi"), "the past feed does not name tobi");
  const readBan = (await rows(`select body from public.comments_read where id = '${cTobi}'`));
  await as(AD);
  await db.exec(`select public.staff_unban('${TOBI}')`);
  await asService();
  check(await bonded(ADA, TOBI), "lifted: the bond is back");
  await as(ADA);
  check((await one(`select public.is_linked('${TOBI}') as l`)).l === true, "is_linked: yes again");
  const readBack = (await rows(`select body from public.comments_read where id = '${cTobi}'`));
  check(readBack.length === 1 && readBack[0].body === "tobi was here", "the words read as before", JSON.stringify({ readBan, readBack }));
  await asService();
}

console.log("\n— what you reported is gone for you (K10) —");
const lone = await say(LENA, "a lone line of lena");
const topic = await say(TOBI, "a topic of tobi");
const reply = await say(MIA, "a reply of mia", topic);
await db.exec(`insert into public.checkins (user_id, event_id) values ('${ADA}', '${ev.id}'), ('${TOBI}', '${ev.id}')`);
const roomLine = (await one(`insert into public.room_posts (event_id, user_id, body) values ('${ev.id}', '${TOBI}', 'in the room') returning id`)).id;
const spark = (await one(`insert into public.sparks (host_id, kind, title, starts_at) values ('${TOBI}', 'hike', 'up the hill', now() + interval '1 day') returning id`)).id;
await db.exec(`insert into public.spark_invites (spark_id, user_id) values ('${spark}', '${ADA}'), ('${spark}', '${JAN}')`);
let thread;
{
  await as(ADA);
  thread = (await one(`select public.dm_start('tobi') as t`)).t;
  await db.exec(`select public.dm_send('${thread}', 'hi tobi')`);
  await as(TOBI);
  const tLine = (await one(`select public.dm_send('${thread}', 'a line ada will report') as id`)).id;
  await as(ADA);
  await db.exec(`select public.dm_send('${thread}', 'ok')`);
  await as(TOBI);
  await db.exec(`select public.dm_send('${thread}', 'a quiet answer')`);
  await asService();
  await db.exec(`update public.dm_messages set reply_to = ${tLine} where body = 'ok'`);

  await as(ADA);
  check((await rows(`select 1 from public.comments_read where id in ('${lone}', '${topic}', '${reply}')`)).length === 3, "before: ada reads all three comments");
  check((await rows(`select 1 from public.room_list('${ev.slug}') where id = '${roomLine}'`)).length === 1, "and the room line");
  check((await rows(`select 1 from public.spark_inbox() where id = '${spark}'`)).length === 1, "and the spark in her inbox");
  for (const [k, t] of [["comment", lone], ["comment", topic], ["room_post", roomLine], ["spark", spark], ["dm_message", tLine]]) {
    await db.exec(`select public.report('${k}', '${t}', 'Spam or fake content')`);
  }
  check((await rows(`select 1 from public.comments_read where id = '${lone}'`)).length === 0, "a reported comment is not there for her (131)");
  const ph = await one(`select body, author, is_real, is_removed from public.comments_read where id = '${topic}'`);
  check(ph && ph.body === "" && ph.author === null && ph.is_real === false && ph.is_removed === true,
    "a reported topic with a reply reads as the placeholder", JSON.stringify(ph));
  check((await rows(`select 1 from public.comments_read where id = '${reply}'`)).length === 1, "the reply under it stays");
  check((await rows(`select 1 from public.room_list('${ev.slug}') where id = '${roomLine}'`)).length === 0, "the room line is gone for her (131)");
  check((await rows(`select 1 from public.spark_inbox() where id = '${spark}'`)).length === 0, "the spark leaves her inbox (131)");
  check((await rows(`select 1 from public.spark_get('${spark}')`)).length === 0, "and its page (131)");
  const th = await rows(`select id, body, reply_to, reply_to_text, reply_to_gone from public.dm_thread('${thread}')`);
  check(!th.some((m) => Number(m.id) === Number(tLine)), "the reported line is not in her thread (131)", JSON.stringify(th));
  const ok = th.find((m) => m.body === "ok");
  check(ok && ok.reply_to_gone === true && !ok.reply_to_text, "and a quote of it reads as gone", JSON.stringify(ok));
  const li = (await rows(`select last_body from public.dm_list() where id = '${thread}'`))[0];
  check(li && li.last_body === "a quiet answer", "the list shows the next line, not the reported one", JSON.stringify(li));
  await as(JAN);
  check((await rows(`select 1 from public.spark_inbox() where id = '${spark}'`)).length === 1, "jan, who reported nothing, still has the spark");
  await as(TOBI);
  check((await rows(`select 1 from public.comments_read where id in ('${lone}', '${topic}')`)).length === 2, "tobi still reads both comments");
  check((await rows(`select 1 from public.room_list('${ev.slug}') where id = '${roomLine}'`)).length === 1, "and his room line");
  check((await rows(`select 1 from public.dm_thread('${thread}') where id = ${tLine}`)).length === 1, "and his own line");
  await asService();
}

console.log("\n— a conversation on the shelf pushes nothing (C-016) —");
{
  await as(ADA);
  await db.exec(`select * from public.dm_thread('${thread}')`);
  await db.exec(`select public.dm_archive('${thread}', true)`);
  await asService();
  await db.exec(`delete from public.push_outbox where user_id = '${ADA}'`);
  await as(TOBI);
  await db.exec(`select public.dm_send('${thread}', 'are you there?')`);
  await asService();
  check((await rows(`select 1 from public.push_outbox where user_id = '${ADA}' and kind = 'dm'`)).length === 0, "on the shelf: no push (131)");
  await as(ADA);
  await db.exec(`select * from public.dm_thread('${thread}')`);
  await db.exec(`select public.dm_archive('${thread}', false)`);
  await as(TOBI);
  await db.exec(`select public.dm_send('${thread}', 'now?')`);
  await asService();
  check((await rows(`select 1 from public.push_outbox where user_id = '${ADA}' and kind = 'dm'`)).length === 1, "off the shelf: the push comes again");
}

console.log("\n— the notification records age out with the rest (129, 94) —");
{
  await asService();
  await db.exec(`insert into public.notifications (user_id, kind, created_at) values
                   ('${JAN}', 'match', now() - interval '91 days'), ('${JAN}', 'match', now() - interval '1 day')`);
  await db.exec(`select public.retention_prune()`);
  const left = await rows(`select created_at from public.notifications where user_id = '${JAN}' and kind = 'match'`);
  check(left.length === 1 && new Date(left[0].created_at) > new Date(Date.now() - 5 * 864e5), "older than 90 days: gone; the fresh one stays (131)");
}

console.log("\n— a placeholder is not a comment on the venue desk —");
{
  await asService();
  const night = await one(`select id, venue_id from public.events where venue_id is not null and is_published and starts_at > now() order by starts_at limit 1`);
  if (!night) { check(false, "a night with a venue in the seed"); }
  else {
    const t1 = await say(JAN, "a word for the venue", null, night.id);
    const t2 = await say(JAN, "a second word", null, night.id);
    await say(MIA, "an answer", t2, night.id);
    const count = async () => {
      await as(AD);
      const n = (await one(`select comments from public.venue_nights('${night.venue_id}') where id = '${night.id}'`)).comments;
      const st = (await one(`select public.venue_stats('${night.venue_id}') as s`)).s.comments_30;
      const list = (await rows(`select id from public.venue_comments('${night.venue_id}')`)).map((r) => r.id);
      await asService();
      return { n, st: Number(st), list };
    };
    const before = await count();
    await db.exec(`update public.comments set removed_at = now(), body = '' where id = '${t2}'`);
    const after = await count();
    check(after.n === before.n - 1, "venue_nights counts one less (131)", JSON.stringify([before.n, after.n]));
    check(after.st === before.st - 1, "venue_stats too", JSON.stringify([before.st, after.st]));
    check(!after.list.includes(t2) && after.list.includes(t1), "venue_comments lists the word, not the placeholder");
  }
}

console.log("\n— the service and a bond: a closed account waits, a block refuses —");
{
  await as(AD);
  await db.exec(`select public.staff_ban('${BEN}', 'spam')`);
  await as(ZOE);
  await db.exec(`select public.block_user('${MIA}')`);
  await asService();
  check(await fails(`insert into public.friendships (requester_id, addressee_id, status) values ('${BEN}', '${MIA}', 'pending')`) === null,
    "the service writes a bond for a closed account (131, K12)");
  check(Boolean(await fails(`insert into public.friendships (requester_id, addressee_id, status) values ('${ZOE}', '${MIA}', 'pending')`)),
    "but never across a block");
  await as(MIA);
  check((await rows(`select 1 from public.friends_list() where handle = 'ben'`)).length === 0, "the closed account is on nobody's list");
  await asService();
}

console.log("\n— a deleted token opens no door (120) —");
{
  await as(GUS);
  await db.exec(`${fresh} select public.delete_account()`);
  check(/sign in first/.test(await fails(`select * from public.dm_list()`) ?? ""), "the old token of gus: sign in first (131)");
  check(/sign in first/.test(await fails(`select public.friend_request('ada')`) ?? ""), "on every door that asks assert_member");
  await asService();
}

console.log("\n— a closed account can still delete itself (K12) —");
{
  await asService();
  const benLine = await say(BEN, "a line of ben");
  await say(JAN, "an answer to ben", benLine);
  await as(BEN);
  check(await fails(`${fresh} select public.delete_account()`) === null, "ben, closed, deletes his account (131)");
  await asService();
  check((await rows(`select 1 from public.profiles where id = '${BEN}'`)).length === 0, "the row is gone");
  const left = await one(`select author_id, body, removed_at from public.comments where id = '${benLine}'`);
  check(left && left.author_id === null && left.removed_at !== null, "his answered comment stays as a placeholder", JSON.stringify(left));
  const rd = await one(`select body, author, is_removed from public.comments_read where id = '${benLine}'`);
  check(rd && rd.body === "" && rd.author === null && rd.is_removed === true, "and reads as one", JSON.stringify(rd));
}

console.log("\n— the export holds nothing of anybody else —");
{
  await as(ADA);
  await db.exec(`select public.block_user('${MIA}')`);
  const ex = (await one(`select public.export_me() as e`)).e;
  const txt = JSON.stringify(ex);
  check(ex.account && ex.account.email === "ada@x" && ex.profile && ex.profile.status, "her account and her status are in it");
  check(Array.isArray(ex.blocked) && ex.blocked.some((b) => b.name === "mia") && !txt.includes(MIA), "the block list by the name she saw, no id");
  check(Array.isArray(ex.hidden_by_reporting) && ex.hidden_by_reporting.length === 5, "what she hid by reporting", JSON.stringify(ex.hidden_by_reporting));
  check(Array.isArray(ex.conversations) && ex.conversations.length === 1, "her conversation");
  const others = [LENA, TOBI, MIA, JAN, PIA, CEM, AD];
  check(!others.some((o) => txt.includes(o)), "no id of anybody else", others.filter((o) => txt.includes(o)).join(","));
  check(!/a line ada will report|a quiet answer|are you there\?|now\?/.test(txt), "no line anybody else wrote");
  check(!txt.includes("lena@x") && !txt.includes("tobi@x"), "no email of anybody else");
  const fr = ex.friendships || [];
  check(fr.length >= 4 && fr.every((f) => f.id && "note" in f), "the friendships with id and note", JSON.stringify(fr[0]));
  check(!fr.some((f) => f.handle === "mia"), "the one she blocked is not named there");
  await db.exec(`select public.unblock_user('${MIA}')`);
  await asService();
}

console.log("\n— a deletion, end to end —");
{
  await asService();
  /* pia: a friend (ada), a block (tobi), a conversation, a comment alone and one answered,
     a report made and one about her, notification records both ways, a link to KULA */
  await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${PIA}', '${TOBI}')`);
  const pLone = await say(PIA, "pia alone");
  const pTopic = await say(PIA, "pia asks");
  await say(ADA, "ada answers", pTopic);
  const aLine = await say(ADA, "a line of ada");
  await as(PIA);
  const t = (await one(`select public.dm_start('ada') as t`)).t;
  await db.exec(`select public.dm_send('${t}', 'hi ada')`);
  await db.exec(`select public.report('comment', '${aLine}', 'Other', 'a test')`);
  await as(ADA);
  await db.exec(`select public.dm_send('${t}', 'hi pia')`);
  await db.exec(`select public.report('comment', '${pTopic}', 'Spam or fake content')`);
  await asService();
  await db.exec(`insert into public.notifications (user_id, actor_id, kind) values
                   ('${PIA}', '${ADA}', 'friend_accepted'), ('${ADA}', '${PIA}', 'friend_accepted')`);
  await asServiceRole();
  const job = (await one(`select public.kula_link_apply('${PIA}', 'kulaPia', 'firebase_id_token') as job`)).job;
  await asService();
  check(Boolean(job), "pia has a KULA link and a move");

  const keys = await rows(`
    select c.conrelid::regclass::text as tbl, a.attname as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
     where c.contype = 'f' and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)`);
  const pointing = async (u) => {
    const left = [];
    for (const k of keys) {
      const n = (await one(`select count(*)::int as n from ${k.tbl} where ${k.col} = '${u}'`)).n;
      if (n) left.push(`${k.tbl}.${k.col}: ${n}`);
    }
    return left;
  };
  const before = await pointing(PIA);
  check(before.length >= 10, "pia is in many tables", before.join(", "));

  await as(PIA);
  await db.exec(`${fresh} select public.delete_account()`);
  await asService();
  const left = await pointing(PIA);
  check(left.length === 0, "no row of any table still points at pia", left.join(", "));
  check((await rows(`select 1 from public.comments where id = '${pLone}'`)).length === 0, "her comment alone went with her (128)");
  const ph = await one(`select author_id, removed_at from public.comments where id = '${pTopic}'`);
  check(ph && ph.author_id === null && ph.removed_at !== null, "her answered one stays, removed, nobody's", JSON.stringify(ph));
  /* 84/F12 (owner, 20.10.2026), back since 133: the report she made stays, without her */
  const made = await rows(`select reporter_id from public.reports where target = '${aLine}'`);
  check(made.length === 1 && made[0].reporter_id === null, "the report she made stays, without her (133)", JSON.stringify(made));
  const about = await one(`select target_owner_id, status from public.reports where target = '${pTopic}'`);
  check(about && about.target_owner_id === null, "the report about her stays and names nobody", JSON.stringify(about));
  check((await rows(`select 1 from public.notifications where user_id = '${PIA}' or actor_id = '${PIA}'`)).length === 0, "no notification record of hers, either side");
  check((await rows(`select 1 from public.identity_links where external_id = 'kulaPia'`)).length === 0, "no KULA link");
  check((await rows(`select 1 from public.dm_messages where body = 'hi ada'`)).length === 0, "her lines went with her (125)");
  await as(ADA);
  const kept = (await rows(`select closed, closed_reason, can_write from public.dm_list() where id = '${t}'`))[0];
  check(kept && kept.closed === true && kept.closed_reason === "left" && kept.can_write === false, "ada keeps the conversation, closed: left", JSON.stringify(kept));
  await asService();
  const mark = await one(`select d.mark from public.account_deletions d where d.mark = public.account_mark('${PIA}')`);
  check(mark && /^[0-9a-f]{64}$/.test(mark.mark) && !mark.mark.includes(PIA.replace(/-/g, "")), "the mark of the deletion is a hash that names nobody (120)");
  await as(ADA);
  check((await rows(`select 1 from public.friends_list() where other_id = '${PIA}'`)).length === 0, "ada's list has no pia");
  await asService();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
