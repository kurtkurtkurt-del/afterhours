/* afterhours — a comment, the KULA way (128)
   A reply to someone across a block is refused, in the same words as a reply to a removed
   topic. A guest and a closed account write nothing. The author changes the words for 15
   minutes, and the row says edited. A topic with replies leaves a placeholder and the
   replies stay; one without replies is deleted. A topic hidden by the staff keeps its
   replies readable under the same placeholder. A deleted account takes its words along;
   the replies of others stay and no row points at the person. The count is what you see.
   The old readers (site, old app) get the same eight columns, two more at the end. */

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
  if (e && e.where) console.log(e.where);
  process.exit(1);
});

const db = new PGlite();
await db.exec(await read("../test/supabase-shim.sql"));
await db.exec(await read("../sql/setup-1-structure.sql"));

const [A, B, C, L, T, M, G, G2] = [
  "aaaaaaaa-1111-1111-1111-111111111111", // ada
  "bbbbbbbb-2222-2222-2222-222222222222", // berk
  "cccccccc-3333-3333-3333-333333333333", // cansu
  "dddddddd-4444-4444-4444-444444444444", // lena, closed later
  "eeeeeeee-5555-5555-5555-555555555555", // tobi, an admin
  "ffffffff-6666-6666-6666-666666666666", // mira, for the count
  "99999999-7777-7777-7777-777777777777", // a guest
  "88888888-8888-8888-8888-888888888888", // a guest gone for long
];
const as = (id, guest = false) =>
  db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${id}"${guest ? ',"is_anonymous":true' : ""}}';`);
const asAnon = () => db.exec(`set role anon; set request.jwt.claims = '';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
/* deleting wants a sign-in from the last ten minutes (111): the token says so */
const fresh = `select set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr}', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, false);`;
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const rows = async (sql) => (await db.query(sql)).rows;
const one = async (sql) => (await db.query(sql)).rows[0];
const q = (s) => s.replace(/'/g, "''");

await asService();
await db.exec(`alter table auth.users add column if not exists last_sign_in_at timestamptz;`);
await db.exec(`insert into auth.users (id, email) values ('${A}','a@x'),('${B}','b@x'),('${C}','c@x'),('${L}','l@x'),('${T}','t@x'),('${M}','m@x');
  insert into auth.users (id, email, is_anonymous, created_at, last_sign_in_at) values
    ('${G}', null, true, now(), now()),
    ('${G2}', null, true, now() - interval '60 days', now() - interval '45 days');
  update public.profiles set handle = 'ada'   where id = '${A}';
  update public.profiles set handle = 'berk'  where id = '${B}';
  update public.profiles set handle = 'cansu' where id = '${C}';
  update public.profiles set handle = 'lena'  where id = '${L}';
  update public.profiles set handle = 'tobi', is_admin = true where id = '${T}';
  update public.profiles set handle = 'mira'  where id = '${M}';
  update public.profiles set last_seen_at = now() - interval '45 days' where id = '${G2}';`);
const [ev, ev2] = (await rows(`select id from public.events where is_published order by starts_at nulls last, id limit 2`)).map((r) => r.id);

/* write as someone, give back the id */
const say = async (who, body, parent = null, event = ev) => {
  await as(who);
  const r = await one(`insert into public.comments (event_id, parent_id, body) values ('${event}', ${parent ? `'${parent}'` : "null"}, '${q(body)}') returning id`);
  return r.id;
};
const sayService = async (author, name, body, parent = null, event = ev, extra = "") => {
  await asService();
  return (await one(`insert into public.comments (event_id, parent_id, author_id, author_name, body${extra ? ", time_text" : ""})
    values ('${event}', ${parent ? `'${parent}'` : "null"}, ${author ? `'${author}'` : "null"}, ${name ? `'${name}'` : "null"}, '${q(body)}'${extra ? `, '${extra}'` : ""}) returning id`)).id;
};
/* the two reads of the site and the app: topics first, then their replies */
const twoStep = async (event = ev, view = "comments_read") => {
  const topics = await rows(`select * from public.${view} where event_id = '${event}' and parent_id is null order by created_at desc limit 30`);
  if (!topics.length) return [];
  const replies = await rows(`select * from public.${view} where event_id = '${event}' and parent_id in (${topics.map((t) => `'${t.id}'`).join(",")}) order by created_at asc limit 200`);
  return topics.concat(replies);
};
/* comments_public (the old readers) and comments_read hand out the same rows */
const sameRows = async (event = ev) => {
  const key = (r) => [r.id, r.parent_id, r.body, r.author, r.is_real, r.time_text].join("|");
  const a = (await twoStep(event, "comments_public")).map(key).sort();
  const b = (await twoStep(event, "comments_read")).map(key).sort();
  return JSON.stringify(a) === JSON.stringify(b);
};

/* ------------------------------------------------------------------ before the file */

/* What an account deleted before 128 left behind, signed someone, and a sample thread. */
const oldTopic = await sayService(null, "someone", "an old topic of a deleted account");
const oldReplyOfCansu = await sayService(C, "cansu", "cansu answered the old one", oldTopic);
const oldLone = await sayService(null, "someone", "a lone old line of a deleted account");
const cansuTopic = await sayService(C, "cansu", "cansu asks about the door");
const oldReply = await sayService(null, "someone", "an old reply of a deleted account", cansuTopic);
const sample = await sayService(null, "dnk", "a sample topic", null, ev, "4 days ago");
await sayService(null, "juli", "a sample reply", sample, ev, "3 days ago");

const file = await read("../sql/128_comments.sql");
await db.exec(file);
await db.exec(file); /* a second run must not trip over the first */
/* 131 joins the packages and lays over what the runs above took back */
await db.exec(await read("../sql/131_alignment_joins.sql"));
/* the fixes after the review lay over 131 */
for (const f of ["132_alignment_fixes_people", "133_alignment_fixes_safety", "134_alignment_close", "135_alignment_owner_calls"]) await db.exec(await read(`../sql/${f}.sql`));

console.log("\n— the rows an earlier deletion left as someone —");
{
  await asService();
  check((await one(`select count(*)::int as n from public.comments where author_name = 'someone'`)).n === 3, "the file itself leaves them as they were");
  /* the one statement in the P6 report, for the owner to run if they say so */
  await db.exec(`update public.comments set removed_at = now()
                  where author_id is null and author_name = 'someone' and time_text is null and removed_at is null`);
  const t = await one(`select body, author_id, author_name, removed_at from public.comments where id = '${oldTopic}'`);
  check(t && t.body === "removed" && t.author_name === null && t.removed_at !== null, "that statement: an old topic with a reply becomes the placeholder", JSON.stringify(t));
  check(Boolean(await one(`select 1 as x from public.comments where id = '${oldReplyOfCansu}'`)), "the reply of cansu under it stays");
  check(!(await one(`select 1 as x from public.comments where id = '${oldLone}'`)), "an old line without replies is gone");
  check(!(await one(`select 1 as x from public.comments where id = '${oldReply}'`)), "an old reply is gone");
  check(Boolean(await one(`select 1 as x from public.comments where id = '${cansuTopic}' and removed_at is null`)), "the topic it answered stays as it was");
  check((await one(`select count(*)::int as n from public.comments where author_name = 'someone'`)).n === 0, "nothing is signed someone any more");
  check((await one(`select count(*)::int as n from public.comments where time_text is not null and removed_at is null`)).n === 2, "the sample thread is not touched");
}

console.log("\n— the old readers get the same columns —");
{
  await asAnon();
  const colsOf = async (v) => (await rows(`select column_name from information_schema.columns where table_schema = 'public' and table_name = '${v}' order by ordinal_position`)).map((r) => r.column_name);
  const eight = ["id", "event_id", "parent_id", "body", "time_text", "created_at", "author", "is_real"];
  const cols = await colsOf("comments_public");
  check(JSON.stringify(cols) === JSON.stringify(eight), "comments_public: the eight columns of 06/12/70 in their order, nothing more", cols.join(","));
  const more = await colsOf("comments_read");
  check(JSON.stringify(more) === JSON.stringify([...eight, "edited", "is_removed"]), "comments_read: the same eight, then edited, is_removed", more.join(","));
  const site = await twoStep(ev, "comments_public");
  check(site.some((r) => r.body === "cansu asks about the door" && r.author === "cansu" && r.is_real === true), "the site read (select *, two steps) still works signed out");
  await as(B);
  const app = await rows(`select id,parent_id,author,body,created_at from public.comments_public where event_id = '${ev}' and parent_id is null order by created_at desc limit 30`);
  check(app.length >= 2, "the app read (its five columns) still works");
  const sampleRow = await one(`select author, time_text, is_real, edited, is_removed from public.comments_read where id = '${sample}'`);
  check(sampleRow && sampleRow.author === "dnk" && sampleRow.time_text === "4 days ago" && sampleRow.is_real === false && sampleRow.edited === false && sampleRow.is_removed === false,
    "a sample comment reads as before", JSON.stringify(sampleRow));
}

console.log("\n— a guest reads, does not write —");
{
  await as(G, true);
  check(/make an account first/.test((await fails(`insert into public.comments (event_id, body) values ('${ev}', 'hi from a guest')`)) ?? ""), "a guest cannot write a topic");
  check(/make an account first/.test((await fails(`insert into public.comments (event_id, parent_id, body) values ('${ev}', '${cansuTopic}', 'hi')`)) ?? ""), "nor a reply");
  check(/make an account first/.test((await fails(`insert into public.comments (event_id, body, client_id) values ('${ev}', 'offline guest', gen_random_uuid()) on conflict (author_id, client_id) do nothing`)) ?? ""),
    "nor through the offline upsert of the app");
  check((await rows(`select 1 from public.comments_public where event_id = '${ev}'`)).length > 0, "but reads the comments");
  check(/make an account first/.test((await fails(`select public.post_comment_add(gen_random_uuid(), 'hi')`)) ?? ""), "and writes no post comment either (as before)");
  await asService();
  check((await one(`select count(*)::int as n from public.comments where author_id = '${G}'`)).n === 0, "nothing of the guest was stored");
}

console.log("\n— a closed account writes nothing —");
{
  const mine = await say(L, "lena before the ban");
  await as(T);
  await db.exec(`select public.staff_ban('${L}', 'spam')`);
  await as(L);
  check(/this account is closed/.test((await fails(`insert into public.comments (event_id, body) values ('${ev}', 'lena after')`)) ?? ""), "a closed account cannot write");
  await asService();
  await db.exec(`update public.comments set is_hidden = false where id = '${mine}'`); /* readable again, to try the edit */
  await as(L);
  check(/this account is closed/.test((await fails(`update public.comments set body = 'lena edits' where id = '${mine}'`)) ?? ""), "nor change an old line");
}

console.log("\n— a reply across a block —");
{
  const adaTopic = await say(A, "ada asks who drives");
  const berkTopic = await say(B, "berk asks about tickets");
  await asService();
  await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${B}', '${A}')`);
  await as(A);
  const one1 = await fails(`insert into public.comments (event_id, parent_id, body) values ('${ev}', '${berkTopic}', 'ada answers berk')`);
  await as(B);
  const two2 = await fails(`insert into public.comments (event_id, parent_id, body) values ('${ev}', '${adaTopic}', 'berk answers ada')`);
  check(/this comment takes no replies/.test(one1 ?? ""), "the one blocked cannot answer the one who blocked", one1);
  check(/this comment takes no replies/.test(two2 ?? ""), "the one who blocked cannot answer the one blocked", two2);
  check(one1 === two2, "the same sentence both ways");
  check(!/block/i.test(one1 ?? "block"), "the sentence never says block");
  await as(A);
  const nothing = await fails(`insert into public.comments (event_id, parent_id, body) values ('${ev}', gen_random_uuid(), 'into the void')`);
  check(nothing === one1, "a reply to a topic that is not there reads the same", nothing);
  await asService();
  const hiddenTopic = await sayService(C, "cansu", "cansu says something the staff hide");
  await db.exec(`update public.comments set is_hidden = true where id = '${hiddenTopic}'`);
  await as(A);
  check((await fails(`insert into public.comments (event_id, parent_id, body) values ('${ev}', '${hiddenTopic}', 'ada answers a hidden one')`)) === one1, "a hidden topic reads the same");
  check(!(await fails(`insert into public.comments (event_id, parent_id, body) values ('${ev}', '${cansuTopic}', 'ada answers cansu')`)), "a reply to someone else goes in");
  check(!(await fails(`insert into public.comments (event_id, parent_id, body) values ('${ev}', '${adaTopic}', 'ada answers herself')`)), "and to yourself");
  await asService();
  await db.exec(`delete from public.blocks where blocker_id = '${B}' and blocked_id = '${A}'`);
  await as(A);
  check(!(await fails(`insert into public.comments (event_id, parent_id, body) values ('${ev}', '${berkTopic}', 'ada answers berk at last')`)), "the block lifted, the reply goes in");
  await asService();
  check((await one(`select count(*)::int as n from public.comments where body in ('ada answers berk', 'berk answers ada')`)).n === 0, "nothing of the refused replies was stored");
}

console.log("\n— the author changes the words for 15 minutes —");
{
  const c = await say(A, "ada says nine");
  await as(A);
  await db.exec(`update public.comments set body = 'ada says nine' where id = '${c}'`);
  check((await one(`select edited from public.comments where id = '${c}'`)).edited === false, "the same words again: not edited");
  await asService();
  await db.exec(`update public.comments set created_at = now() - interval '14 minutes' where id = '${c}'`);
  check((await one(`select edited from public.comments where id = '${c}'`)).edited === false, "moving the clock is not an edit");
  await as(A);
  check(!(await fails(`update public.comments set body = 'ada says ten' where id = '${c}'`)), "at the 14th minute the author changes it");
  const r = await one(`select body, edited from public.comments_read where id = '${c}'`);
  check(r.body === "ada says ten" && r.edited === true, "the reader sees the new words, edited", JSON.stringify(r));
  await as(B);
  await db.exec(`update public.comments set body = 'berk rewrites ada' where id = '${c}'`);
  check((await one(`select body from public.comments where id = '${c}'`)).body === "ada says ten", "someone else changes nothing");
  await as(T);
  check(/only the author changes a comment/.test((await fails(`update public.comments set body = 'the admin rewrites ada' where id = '${c}'`)) ?? ""), "not even an admin");
  await asService();
  await db.exec(`update public.comments set created_at = now() - interval '16 minutes' where id = '${c}'`);
  await as(A);
  check(/a comment can be changed for 15 minutes/.test((await fails(`update public.comments set body = 'ada says eleven' where id = '${c}'`)) ?? ""), "at the 16th minute it is refused");
  check(/permission denied/.test((await fails(`update public.comments set edited = false where id = '${c}'`)) ?? ""), "the edited mark is not the author's to write");
  check(/permission denied/.test((await fails(`update public.comments set removed_at = null where id = '${c}'`)) ?? ""), "nor is removed_at");
  const fresh2 = await say(A, "ada hides one");
  await as(T);
  await db.exec(`update public.comments set is_hidden = true where id = '${fresh2}'`);
  check((await one(`select edited from public.comments where id = '${fresh2}'`)).edited === false, "hiding is not an edit");
}

console.log("\n— a topic goes, its replies stay —");
{
  const topic = await say(A, "ada asks where to meet");
  const rb = await say(B, "berk says at the gate", topic);
  const rc = await say(C, "cansu says at the bar", topic);
  const lone = await say(A, "ada says a lone thing");
  await as(A);
  await db.exec(`delete from public.comments where id = '${topic}'`);
  await db.exec(`delete from public.comments where id = '${lone}'`);
  await asService();
  const t = await one(`select body, author_id, author_name, removed_at, edited from public.comments where id = '${topic}'`);
  check(t && t.body === "removed" && t.author_id === null && t.author_name === null && t.removed_at !== null, "the topic stays as a placeholder: no words, no author", JSON.stringify(t));
  check((await one(`select count(*)::int as n from public.comments where id in ('${rb}', '${rc}')`)).n === 2, "both replies stay");
  check(!(await one(`select 1 as x from public.comments where id = '${lone}'`)), "a topic without replies is really deleted");
  await asAnon();
  const seen = await twoStep();
  const ph = seen.find((r) => r.id === topic);
  check(ph && ph.is_removed === true && ph.body === "" && ph.author === null && ph.is_real === false && ph.edited === false, "signed out: the placeholder, is_removed", JSON.stringify(ph));
  check(seen.some((r) => r.id === rb) && seen.some((r) => r.id === rc), "and both replies under it");
  check(!seen.some((r) => r.body === "ada asks where to meet"), "the words are nowhere");
  check(await sameRows(), "comments_public hands out the same rows: the old readers get the placeholder too");
  await as(C);
  check(/this comment takes no replies/.test((await fails(`insert into public.comments (event_id, parent_id, body) values ('${ev}', '${topic}', 'cansu again')`)) ?? ""), "a placeholder takes no new reply");
  await as(A);
  await db.exec(`delete from public.comments where id = '${rb}'`);
  check(Boolean(await one(`select 1 as x from public.comments where id = '${rb}'`)), "the author of a topic cannot delete a reply of someone else");
  await as(B);
  await db.exec(`delete from public.comments where id = '${rb}'`);
  await asService();
  check(!(await one(`select 1 as x from public.comments where id = '${rb}'`)) && Boolean(await one(`select 1 as x from public.comments where id = '${topic}'`)), "berk deletes his reply; the placeholder stays for cansu");
  await as(C);
  await db.exec(`delete from public.comments where id = '${rc}'`);
  await asService();
  check(!(await one(`select 1 as x from public.comments where id = '${topic}'`)), "the last reply gone, the placeholder goes too");

  const t2 = await say(B, "berk asks the admin");
  const r2 = await say(C, "cansu answers berk", t2);
  await as(T);
  await db.exec(`delete from public.comments where id = '${t2}'`);
  await asService();
  check(Boolean(await one(`select 1 as x from public.comments where id = '${t2}' and removed_at is not null`)) && Boolean(await one(`select 1 as x from public.comments where id = '${r2}'`)),
    "an admin deleting a topic with replies leaves the placeholder too");
}

console.log("\n— a hidden topic keeps its replies readable —");
{
  const h = await say(B, "berk says something rude");
  const hr = await say(C, "cansu answers the rude one", h);
  const hb = await say(M, "mira answers the rude one too", h);
  const quiet = await say(B, "berk says another rude thing");
  await asService();
  await db.exec(`update public.comments set is_hidden = true where id in ('${h}', '${quiet}')`);
  for (const [who, label] of [[null, "signed out"], [A, "ada"]]) {
    if (who) await as(who); else await asAnon();
    const seen = await twoStep();
    const ph = seen.find((r) => r.id === h);
    check(ph && ph.is_removed === true && ph.body === "" && ph.author === null, label + ": the hidden topic is a placeholder", JSON.stringify(ph));
    check(seen.some((r) => r.id === hr) && seen.some((r) => r.id === hb), label + ": its replies are readable");
    check(!seen.some((r) => /rude one\b|rude thing|something rude/.test(r.body) && r.parent_id === null), label + ": no hidden word reaches the reader");
    check(!seen.some((r) => r.id === quiet), label + ": a hidden topic without replies is not shown at all");
    check(await sameRows(), label + ": comments_public hands out the same rows");
  }
  await asService();
  await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${A}', '${C}'), ('${A}', '${M}')`);
  await as(A);
  const seen = await twoStep();
  check(seen.some((r) => r.id === h && r.body === ""), "for someone who blocked everyone who answered, the replies and so the placeholder stay (135, K5′)");
  await asService();
  await db.exec(`delete from public.blocks where blocker_id = '${A}'`);
  await as(B);
  const mine = await twoStep();
  check(!mine.some((r) => r.id === h && r.body !== ""), "the author of the hidden topic gets the placeholder too, not the words");
}

console.log("\n— the count is what you see —");
{
  /* mira: a topic, a reply under cansu, a reply under a hidden topic (above), a hidden line,
     and a reply under a topic of tobi, whom mira then blocks */
  await say(M, "mira topic one");
  await say(M, "mira answers cansu", cansuTopic);
  const hid = await say(M, "mira says a hidden thing");
  const tobiTopic = await say(T, "tobi asks");
  await say(M, "mira answers tobi", tobiTopic);
  await asService();
  await db.exec(`update public.comments set is_hidden = true where id = '${hid}'`);
  await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${M}', '${T}')`);
  await as(M);
  const seen = (await twoStep()).filter((r) => /^mira /.test(r.body));
  const n = (await one(`select public.my_comment_count() as n`)).n;
  check(n === seen.length && n === 4, "my_comment_count is the number of her lines mira reads, her reply to tobi too (135, K5′)", `${n} vs ${seen.length}: ${seen.map((r) => r.body).join(" | ")}`);
  await as(A);
  check((await one(`select public.my_comment_count() as n`)).n === (await twoStep()).filter((r) => /^ada /.test(r.body)).length, "and for ada too");
  await asAnon();
  check(Boolean(await fails(`select public.my_comment_count()`)), "nobody signed out asks it");
  await asService();
  await db.exec(`delete from public.blocks where blocker_id = '${M}'`);
}

console.log("\n— a deleted account takes its words —");
{
  const dTopic = await say(C, "cansu topic with replies");
  const dReply = await say(B, "berk answers cansu", dTopic);
  const dLone = await say(C, "cansu lone line");
  const ada = await say(A, "ada asks cansu something");
  const dUnder = await say(C, "cansu answers ada", ada);
  const dOwnUnder = await say(C, "cansu answers herself", dLone);
  await as(C);
  await db.exec(`${fresh} select public.delete_account()`);
  await asService();
  check(!(await one(`select 1 as x from auth.users where id = '${C}'`)), "the account is gone");
  check((await one(`select count(*)::int as n from public.comments where body like 'cansu%'`)).n === 0, "no word of cansu is left anywhere");
  const t = await one(`select body, author_id, author_name, removed_at from public.comments where id = '${dTopic}'`);
  check(t && t.body === "removed" && t.author_id === null && t.author_name === null && t.removed_at !== null, "her topic with a reply of berk stays as the placeholder", JSON.stringify(t));
  check(Boolean(await one(`select 1 as x from public.comments where id = '${dReply}'`)), "berk's reply stays");
  check(!(await one(`select 1 as x from public.comments where id = '${dLone}'`)) && !(await one(`select 1 as x from public.comments where id = '${dOwnUnder}'`)),
    "a topic with only her own reply goes, with the reply");
  check(!(await one(`select 1 as x from public.comments where id = '${dUnder}'`)), "her reply under ada goes");
  check(Boolean(await one(`select 1 as x from public.comments where id = '${ada}' and removed_at is null`)), "the topic of ada is untouched");
  check(!(await one(`select 1 as x from public.comments where id = '${oldTopic}'`)) && !(await one(`select 1 as x from public.comments where id = '${oldReplyOfCansu}'`)),
    "the old placeholder that held only her reply goes with that reply");
  const keys = await rows(`
    select c.conrelid::regclass::text as tbl, a.attname as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
     where c.contype = 'f' and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)`);
  const left = [];
  for (const k of keys) {
    const n = (await one(`select count(*)::int as n from ${k.tbl} where ${k.col} = '${C}'`)).n;
    if (n) left.push(`${k.tbl}.${k.col}: ${n}`);
  }
  check(left.length === 0, "no row of any table still points at the person", left.join(", "));
  await asAnon();
  const seen = await twoStep();
  check(seen.some((r) => r.id === dTopic && r.is_removed) && seen.some((r) => r.id === dReply), "the reader sees the placeholder and berk's reply");
}

console.log("\n— a guest that goes away, the same rule —");
{
  const gTopic = await sayService(G2, null, "an old guest topic");
  const gReply = await sayService(B, "berk", "berk answers the guest", gTopic);
  const gLone = await sayService(G2, null, "an old guest line");
  const n = (await one(`select public.guests_prune(30) as n`)).n;
  check(n === 1, "the guest gone for 45 days is deleted", String(n));
  check(Boolean(await one(`select 1 as x from public.comments where id = '${gTopic}' and body = 'removed' and removed_at is not null`)), "its topic with a reply is the placeholder");
  check(Boolean(await one(`select 1 as x from public.comments where id = '${gReply}'`)) && !(await one(`select 1 as x from public.comments where id = '${gLone}'`)),
    "the reply stays, the lone line goes");

  const g3Topic = await sayService(G, null, "a guest topic, the user goes by the key");
  const g3Reply = await sayService(A, "ada", "ada answers the guest", g3Topic);
  const g3Lone = await sayService(G, null, "a guest lone line, by the key");
  await db.exec(`delete from auth.users where id = '${G}'`);
  check(Boolean(await one(`select 1 as x from public.comments where id = '${g3Topic}' and body = 'removed' and author_id is null`)) && Boolean(await one(`select 1 as x from public.comments where id = '${g3Reply}'`)),
    "a user deleted straight away (the foreign key empties the author): the placeholder, the reply stays");
  check(!(await one(`select 1 as x from public.comments where id = '${g3Lone}'`)), "and the lone line goes");
}

console.log("\n— the night goes, the seed runs again —");
{
  const t = await say(A, "ada on the second night", null, ev2);
  await say(B, "berk on the second night", t, ev2);
  await asService();
  check(!(await fails(`delete from public.events where id = '${ev2}'`)), "a night with a thread can still be deleted");
  check((await one(`select count(*)::int as n from public.comments where event_id = '${ev2}'`)).n === 0, "and its comments go with it, replies and all");
  const before = (await one(`select count(*)::int as n from public.comments where time_text is null`)).n;
  await db.exec(`delete from public.comments where time_text is not null`); /* what 05_seed_comments does first */
  check((await one(`select count(*)::int as n from public.comments where time_text is not null`)).n === 0, "the sample rows are cleared, nothing of them stays as a placeholder");
  check((await one(`select count(*)::int as n from public.comments where time_text is null`)).n === before, "and no real comment went with them");
}

console.log("\n— a second run of the file, and of the whole setup, changes nothing —");
{
  await asService();
  const snap = async () => JSON.stringify(await rows(`select id, body, removed_at is not null as r, edited from public.comments order by id`));
  const a = await snap();
  await db.exec(file);
  check(a === (await snap()), "the same rows after running it again");
  /* the setup is pasted twice on purpose: 06, 12 and 70 define comments_public again with
     their eight columns; that has to go through, and 128 after it puts the rules back */
  const again = await fails(await read("../sql/setup-1-structure.sql"));
  check(again === null, "the whole setup pasted again over 128 raises nothing", again);
  check(!(await fails(file)), "and 128 runs after it again");
  check(a === (await snap()), "the same rows after all that");
  await asAnon();
  check(await sameRows(), "and both views hand out the same rows again");
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
