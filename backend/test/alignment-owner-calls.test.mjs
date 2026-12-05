/* afterhours — two calls of the owner after the release (135)
   Loads the whole chain as the setup has it (00…135) and asks:
     135 pastes again, twice, on a populated database
     K5′ — comments across a block, as on KULA: the blocked pair read each other's comments,
       replies, names and counts exactly as a third person does, both ways; a third person,
       a guest and a signed-out reader see nothing change; a reply across the block is still
       refused in the words of every refusal; the bell still counts nobody across it; a
       comment across it can be reported; the comments of a closed account stay hidden,
       block or no block
     no regression: across the block the card, the friends list, the conversation, the
       search and the suggestions stay shut
     K16 — dm_unsay in a closed conversation, as on KULA (no member takes a line back
       there): the other side closed, deleted, blocked by you, blocking you — the line stays
       and the answer is one sentence for all four; in an open conversation it still works;
       a stranger, a guest and a closed account take back no line of anybody else */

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
await db.exec(`do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;`);
await db.exec(await read("../sql/setup-1-structure.sql"));

const id = (c, n) => `${c.repeat(8)}-${n}${n}${n}${n}-${n}${n}${n}${n}-${n}${n}${n}${n}-${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}`;
const as = (u, guest = false) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${u}"${guest ? ',"is_anonymous":true' : ""}}';`);
const asAnon = () => db.exec(`set role anon; set request.jwt.claims = '';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const fresh = `select set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr}', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, false);`;
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const one = async (sql) => (await db.query(sql)).rows[0];
const rows = async (sql) => (await db.query(sql)).rows;
const val = async (sql) => { try { return Object.values((await db.query(sql)).rows[0] ?? {})[0] ?? null; } catch (e) { return "ERR " + e.message; } };
const q = (s) => s.replace(/'/g, "''");

/* ada and lena: lena blocks ada later. tobi reads from outside. kai is closed later by desk.
   bob, cyd, del, mia, zed: ada's friends for the conversations (K16). opn: a stranger to ada.
   gst: a guest session. desk: the admin. */
const P = { ada: id("a", "7"), lena: id("b", "7"), tobi: id("c", "7"), kai: id("d", "7"), bob: id("e", "7"),
            cyd: id("f", "7"), del: id("1", "7"), mia: id("2", "7"), opn: id("3", "7"), desk: id("4", "7"), zed: id("5", "7") };
const GST = id("6", "7");
const NAME = (h) => `${h[0].toUpperCase()}${h.slice(1)} Name`;
await asService();
for (const [h, u] of Object.entries(P)) {
  await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('${u}', '${h}.mail@private.x', '{"name":"${NAME(h)}"}');
                 update public.profiles set handle = '${h}', display_name = '${NAME(h)}' where id = '${u}'`);
}
await db.exec(`insert into auth.users (id, email, is_anonymous) values ('${GST}', null, true)`);
await db.exec(`update public.profiles set is_admin = true, account_type = 'admin' where id = '${P.desk}'`);
await db.exec(`insert into public.friendships (requester_id, addressee_id, status) values
  ('${P.ada}', '${P.lena}', 'accepted'), ('${P.ada}', '${P.kai}', 'accepted'), ('${P.ada}', '${P.bob}', 'accepted'),
  ('${P.ada}', '${P.cyd}', 'accepted'), ('${P.ada}', '${P.del}', 'accepted'), ('${P.ada}', '${P.mia}', 'accepted'),
  ('${P.ada}', '${P.zed}', 'accepted'), ('${P.lena}', '${P.tobi}', 'accepted')`);
const ev = (await one(`select id from public.events where is_published order by starts_at nulls last, id limit 1`)).id;

/* write a comment as someone, give back the id */
const say = async (who, body, parent = null) => {
  await as(who);
  const r = await one(`insert into public.comments (event_id, parent_id, body) values ('${ev}', ${parent ? `'${parent}'` : "null"}, '${q(body)}') returning id`);
  await asService();
  return r.id;
};

/* the thread as a reader gets it: through comments_public (site, app), comments_read and the table */
const thread = async (view) => (await rows(`select id, parent_id, body, author, is_real from public.${view} where event_id = '${ev}' order by created_at, id`))
  .map((r) => [r.id, r.parent_id, r.body, r.author, r.is_real].join("|"));
const look = async (who) => {
  if (who === "anon") await asAnon(); else if (who === "guest") await as(GST, true); else await as(P[who]);
  const out = {
    pub: await thread("comments_public"),
    read: await thread("comments_read"),
    table: (await rows(`select id from public.comments where event_id = '${ev}' order by id`)).map((r) => r.id),
  };
  await asService();
  return out;
};
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);

/* the thread: a topic of ada, lena answers it; a topic of lena, ada answers it; a topic of tobi
   with a reply of each; a topic of kai (closed later) with a reply of ada; mia answers kai too */
const adaTopic  = await say(P.ada,  "ada asks about the door");
const lenaReply = await say(P.lena, "lena answers ada", adaTopic);
const lenaTopic = await say(P.lena, "lena asks about the line");
const adaReply  = await say(P.ada,  "ada answers lena", lenaTopic);
const tobiTopic = await say(P.tobi, "tobi asks about the sound");
const adaOnTobi = await say(P.ada,  "ada on tobi", tobiTopic);
const lenaOnTobi = await say(P.lena, "lena on tobi", tobiTopic);
const kaiTopic  = await say(P.kai,  "kai asks about the coats");
await say(P.ada, "ada on kai", kaiTopic);

console.log("\n— 135 runs again on a populated database —");
{
  check(!(await fails(await read("../sql/135_alignment_owner_calls.sql"))), "135 pastes on a populated database");
  check(!(await fails(await read("../sql/135_alignment_owner_calls.sql"))), "and a second time");
  check((await rows(`select 1 from public.migrations where name = '135_alignment_owner_calls.sql'`)).length === 1, "and is stamped once");
}

/* before any block or closing: what everyone reads */
const before = {};
for (const w of ["ada", "lena", "tobi", "anon", "guest"]) before[w] = await look(w);
await as(P.ada); const adaCountBefore = await val(`select public.my_comment_count()`);
await as(P.lena); const lenaCountBefore = await val(`select public.my_comment_count()`);
await asService();

console.log("\n— K5′: a block, and the comments as on KULA —");
{
  await as(P.lena); await db.exec(`select public.block_user('${P.ada}')`); await asService();
  const after = {};
  for (const w of ["ada", "lena", "tobi", "anon", "guest"]) after[w] = await look(w);
  check(after.ada.pub.length === 9 && same(after.ada.pub, after.tobi.pub), "ada (blocked) reads the whole thread, as tobi does (comments_public)", `${after.ada.pub.length} rows`);
  check(same(after.lena.pub, after.tobi.pub), "lena (who blocked) reads the whole thread, as tobi does");
  check(same(after.ada.read, after.tobi.read) && same(after.lena.read, after.tobi.read), "the same through comments_read, both ways");
  check(same(after.ada.table, after.tobi.table) && same(after.lena.table, after.tobi.table), "and through the table rule, both ways");
  check(after.ada.pub.some((r) => r.startsWith(lenaTopic + "|") && r.includes("lena asks about the line|lena|")),
    "ada reads lena's topic, her words and her name", JSON.stringify(after.ada.pub.find((r) => r.startsWith(lenaTopic))));
  check(after.ada.pub.some((r) => r.startsWith(lenaReply + "|" + adaTopic)), "and lena's reply under her own topic");
  check(after.lena.pub.some((r) => r.startsWith(adaReply + "|" + lenaTopic + "|ada answers lena|ada|")), "lena reads ada's reply under her topic, with the name");
  check(after.lena.pub.some((r) => r.startsWith(adaOnTobi + "|")) && after.ada.pub.some((r) => r.startsWith(lenaOnTobi + "|")),
    "in tobi's thread each reads the other's reply");
  check(same(after.tobi, before.tobi), "tobi (no block) reads exactly what he read before the block");
  check(same(after.anon, before.anon) && same(after.guest, before.guest), "a guest and a signed-out reader too");
  check(same(after.ada.pub, before.ada.pub) && same(after.lena.pub, before.lena.pub), "and the pair reads what it read before the block");

  await as(P.ada);
  check((await val(`select public.my_comment_count()`)) === adaCountBefore && adaCountBefore === 4, "ada's own count: all four, as before the block", String(adaCountBefore));
  check((await val(`select count(*)::int from public.comments_read where event_id = '${ev}' and parent_id = '${lenaTopic}'`)) === 1,
    "the replies under lena's topic count the same for ada as for anybody");
  await as(P.lena);
  check((await val(`select public.my_comment_count()`)) === lenaCountBefore && lenaCountBefore === 3, "lena's own count: all three");
  await asService();

  /* the other way round: ada blocks tobi (a block she put) */
  await as(P.ada); await db.exec(`select public.block_user('${P.tobi}')`); await asService();
  const t2 = await look("tobi"), a2 = await look("ada");
  check(same(t2.pub, before.tobi.pub) && same(a2.pub, before.tobi.pub), "ada blocks tobi: both still read the same thread as before");
  await as(P.ada); await db.exec(`select public.unblock_user('${P.tobi}')`); await asService();
}

console.log("\n— K5′: what the block still cuts (as on KULA) —");
{
  await as(P.ada);
  const e1 = await fails(`insert into public.comments (event_id, parent_id, body) values ('${ev}', '${lenaTopic}', 'ada tries again')`);
  await as(P.lena);
  const e2 = await fails(`insert into public.comments (event_id, parent_id, body) values ('${ev}', '${adaTopic}', 'lena tries again')`);
  check(/this comment takes no replies/.test(e1 ?? "") && /this comment takes no replies/.test(e2 ?? ""), "a reply across the block is refused, both ways", `${e1} / ${e2}`);
  check(!/block/i.test(e1 ?? "block") && !/block/i.test(e2 ?? "block"), "in words that never say block");
  await as(P.tobi);
  check(!(await fails(`insert into public.comments (event_id, parent_id, body) values ('${ev}', '${adaTopic}', 'tobi answers ada')`)), "a third person still answers either");

  /* the bell: lena's reply under ada's topic was counted before the block; across it, nobody */
  await as(P.ada);
  const bell = await rows(`select data from public.my_notifications() where kind = 'reply'`);
  const named = bell.some((r) => JSON.stringify(r.data).includes(P.lena));
  check(bell.length === 1 && !named && Number(bell[0].data.n) === 1, "ada's bell counts tobi's reply, not lena's (no notice across a block)", JSON.stringify(bell));
  await asService();

  /* the report: a comment you can read, across the block too */
  await as(P.ada);
  const r1 = await val(`select public.report('comment', '${lenaTopic}', 'spam', null)`);
  check(r1 !== null && !String(r1).startsWith("ERR"), "ada reports lena's topic across the block", String(r1));
  const mine = await thread("comments_public");
  check(mine.some((r) => r.startsWith(lenaTopic + "||") && r.endsWith("||false")) && mine.some((r) => r.startsWith(adaReply + "|")),
    "and it leaves her as a placeholder, the replies under it stay", JSON.stringify(mine.filter((r) => r.includes(lenaTopic))));
  await as(P.lena);
  const r2 = await val(`select public.report('comment', '${adaReply}', 'spam', null)`);
  check(r2 !== null && !String(r2).startsWith("ERR"), "lena reports ada's reply the other way", String(r2));
  check(!(await fails(`select public.block_from('comment', '${lenaReply}')`)), "block_from by her own comment changes nothing for her");
  await asService();
}

console.log("\n— a closed account: its comments stay hidden, block or no block —");
{
  await as(P.desk); await db.exec(`select public.staff_ban('${P.kai}', 'spam')`); await asService();
  for (const w of ["ada", "lena", "tobi", "anon", "guest"]) {
    const v = await look(w);
    check(!v.pub.some((r) => r.includes("kai asks about the coats")) && !v.table.includes(kaiTopic), `${w}: kai's topic is not there`);
  }
  /* the known price of K5′ (R6-01), as on KULA: signed in, the comments tell a block from a
     closed account; with the refused reply above, ada can work out that lena blocked her */
  { const a = await look("ada");
    check(a.pub.some((r) => r.startsWith(lenaReply + "|") && r.includes("|lena answers ada|lena|")) && !a.pub.some((r) => r.includes("kai asks about the coats")),
      "the known price (R6-01): ada, blocked by lena, reads lena's comment but not closed kai's, so the two tell apart"); }
  await as(P.ada); await db.exec(`select public.block_user('${P.kai}')`); await asService();
  const v = await look("ada");
  check(!v.pub.some((r) => r.includes("kai asks about the coats")), "ada blocks kai too: still not there");
  await as(P.ada);
  check((await val(`select public.report('comment', '${kaiTopic}', 'spam', null)`)) === null, "and not reportable (null, as for nothing)");
  await db.exec(`select public.unblock_user('${P.kai}')`);
  await as(P.desk); await db.exec(`select public.staff_unban('${P.kai}')`); await asService();
  const back = await look("tobi");
  check(back.pub.some((r) => r.includes("kai asks about the coats")), "the closing lifted: kai's topic is back (K12)");
}

console.log("\n— across the block nothing else opened (no regression) —");
{
  await as(P.ada);
  check((await rows(`select * from public.profile_card('lena')`)).length === 0, "ada: lena's card is not there");
  check(!(await rows(`select handle from public.friends_list()`)).some((r) => r.handle === "lena"), "ada: lena is not in her friends list");
  check(/no such person/.test((await fails(`select public.dm_start('lena')`)) ?? ""), "ada: no conversation starts with lena");
  check(!(await rows(`select handle from public.people_search('lena')`)).some((r) => r.handle === "lena"), "ada: the search does not find lena");
  check(!(await rows(`select handle from public.people_suggested(50)`)).some((r) => r.handle === "lena"), "ada: lena is not suggested");
  await as(P.lena);
  check((await rows(`select * from public.profile_card('ada')`)).length === 0, "lena: ada's card is not there");
  check(!(await rows(`select handle from public.friends_list()`)).some((r) => r.handle === "ada"), "lena: ada is not in her friends list");
  check(/no such person/.test((await fails(`select public.dm_start('ada')`)) ?? ""), "lena: no conversation starts with ada");
  await asService();
}

console.log("\n— the full block answer is closed to the browser (R6-02) —");
{
  await asAnon();
  check(/permission denied/.test((await fails(`select private.hidden_by_block('${P.lena}')`)) ?? ""), "anon cannot run private.hidden_by_block");
  check((await val(`select public.hidden_by_block('${P.lena}')`)) === false, "public.hidden_by_block still answers anon (nobody signed in: no block)");
  await as(P.ada);
  check(/permission denied/.test((await fails(`select private.hidden_by_block('${P.lena}')`)) ?? ""), "nor can a member (authenticated)");
  check((await val(`select public.hidden_by_block('${P.lena}')`)) === false, "public.hidden_by_block answers ada only about a block she put: none on lena");
  await as(P.lena);
  check((await val(`select public.hidden_by_block('${P.ada}')`)) === true, "and lena about hers on ada");
  await as(P.ada);
  check((await rows(`select * from public.profile_card('bob')`)).length === 1 && (await rows(`select * from public.profile_card('lena')`)).length === 0,
    "the definer doors that ask the full answer still work: bob's card opens, lena's does not");
  const lenaAgain = await say(P.lena, "lena asks once more");
  await as(P.ada);
  check(/this comment takes no replies/.test((await fails(`insert into public.comments (event_id, parent_id, body) values ('${ev}', '${lenaAgain}', 'ada tries')`)) ?? ""),
    "and the reply gate still refuses across the block");
  await asService();
}

console.log("\n— K16: your own line in a closed conversation, as on KULA —");
{
  /* one conversation each, a line of ada and one of the other in it, all while open */
  const threads = {};
  const lines = {};
  for (const h of ["kai", "del", "bob", "cyd", "mia"]) {
    await as(P.ada);
    const t = await val(`select public.dm_start('${h}')`);
    threads[h] = t;
    lines[h] = await val(`select public.dm_send('${t}', 'ada to ${h}')`);
    await as(P[h]);
    lines[h + "_theirs"] = await val(`select public.dm_send('${t}', '${h} to ada')`);
  }
  await asService();
  /* (a) kai closed by the staff, (b) del deletes the account, (c) ada blocks bob, (d) cyd blocks ada */
  await as(P.desk); await db.exec(`select public.staff_ban('${P.kai}', 'spam')`);
  await as(P.del); await db.exec(fresh); await db.exec(`select public.delete_account()`);
  await as(P.ada); await db.exec(`select public.block_user('${P.bob}')`);
  await as(P.cyd); await db.exec(`select public.block_user('${P.ada}')`);
  await asService();

  const lineOf = async (n) => one(`select body, unsent_at from public.dm_messages where id = ${n}`);
  const answers = {};
  for (const [h, label] of [["kai", "(a) the other closed"], ["del", "(b) the other deleted"], ["bob", "(c) ada blocked the other"], ["cyd", "(d) the other blocked ada"]]) {
    await as(P.ada);
    const st = await one(`select closed, can_write from public.dm_thread('${threads[h]}') limit 1`);
    answers[h] = await fails(`select public.dm_unsay(${lines[h]})`);
    await asService();
    const l = await lineOf(lines[h]);
    check(st && st.closed === true && st.can_write === false, `${label}: the conversation reads closed`, JSON.stringify(st));
    check(answers[h] !== null && l.body === `ada to ${h}` && l.unsent_at === null, `${label}: her line stays as it was`, `${answers[h]} ${JSON.stringify(l)}`);
  }
  const words = new Set(Object.values(answers));
  check(words.size === 1 && !/block|closed|deleted|left/i.test([...words][0] ?? ""), "one sentence for all four, and it names none of them", JSON.stringify([...words]));

  await as(P.ada);
  check(!(await fails(`select public.dm_unsay(${lines.mia})`)), "in an open conversation she takes her line back");
  await asService();
  check((await lineOf(lines.mia)).unsent_at !== null, "and the line is marked taken back");

  /* nobody takes back a line of somebody else */
  await as(P.opn);
  const s1 = await fails(`select public.dm_unsay(${lines.mia_theirs})`);
  await as(GST, true);
  const s2 = await fails(`select public.dm_unsay(${lines.mia_theirs})`);
  await as(P.ada);
  const s3 = await fails(`select public.dm_unsay(${lines.mia_theirs})`);
  await as(P.kai);
  const s4 = await fails(`select public.dm_unsay(${lines.kai})`);
  const s5 = await fails(`select public.dm_unsay(${lines.kai_theirs})`);
  await asService();
  check((await lineOf(lines.mia_theirs)).unsent_at === null, "a stranger, a guest and ada herself: mia's line stays", `${s1} / ${s2} / ${s3}`);
  check(s1 === null && s2 === null && s3 === null, "and each gets the same answer (nothing), as for a line that is not there");
  check((await lineOf(lines.kai)).unsent_at === null && /closed/.test(s4 ?? ""), "the closed account takes back no line of ada", s4);
  check((await lineOf(lines.kai_theirs)).unsent_at === null && /closed/.test(s5 ?? ""), "nor one of its own (K12: it writes nothing)", s5);
  await as(P.opn);
  check((await fails(`select public.dm_unsay(987654321)`)) === null, "a line that is not there: the same nothing");
  await asService();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
