/* afterhours — the person side, after a second pair of eyes (132)
   Loads the whole chain (00…131) as the setup has it, puts in rows as they are live before
   132 (blocks without a kept name, conversations whose opener 125 guessed), runs 132 twice,
   and asks every finding of the reviewers again:
     the full answers of is_banned / is_blocked / hidden_by_block / author_name / handle_to_id
     are the database's own; a browser gets the narrow ones (R1-03, R2-01, R1-10, R2-03)
     six people a member may not see — who blocked her, whom she blocked, a hidden stranger,
     a deleted account, nobody, a closed account — answer alike at every function she can
     call with an id or a handle (the sweep), with the exceptions named
     people_relation, people_mutual, friend_request (R1-04, R2-13)
     the cards of a night through the sieve of room_list (R1-01, R3-09, R2-05)
     the export holds nothing of anybody else, inside the records too (R1-02, R2-09)
     dm_thread gives no id of a hidden other (R2-03); friend_withdraw (R4-03)
     a closed account writes nothing of the person side (R3-10)
     the old token of a deleted account at profile_card (R1-12)
     the old blocks get their name, the old conversations no opener, once (R2-02, R2-11)
   and then the old scenarios of the area that 132 must not break. */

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
const FIX = await read("../sql/132_alignment_fixes_people.sql");

const id = (c, n) => `${c.repeat(8)}-${n}${n}${n}${n}-${n}${n}${n}${n}-${n}${n}${n}${n}-${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}`;
const as = (u) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${u}"}';`);
const asGuest = (u) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${u}","is_anonymous":true}';`);
const asAnon = () => db.exec(`set role anon; set request.jwt.claims = '';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const asServiceRole = () => db.exec(`set role service_role; set request.jwt.claims = '{"role":"service_role"}';`);
const fresh = `select set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr}', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, false);`;
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const one = async (sql) => (await db.query(sql)).rows[0];
const rows = async (sql) => (await db.query(sql)).rows;
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

/* ada is the one who asks. Six she may not see, and three she may:
     blk   was her friend, blocked her             blkd  was her friend, she blocked him
     sus   was her friend, closed by the staff     hid   a stranger who is not discoverable
     del   was her friend, deleted the account     none  never existed
     opn   an open stranger    mut   her friend, and a friend of all of them    desk  the admin */
const P = { ada: id("a", "8"), blk: id("b", "8"), blkd: id("c", "8"), sus: id("d", "8"), hid: id("e", "8"),
            del: id("f", "8"), opn: id("1", "8"), mut: id("2", "8"), desk: id("3", "8"), gus: id("4", "8"),
            zed: id("5", "8"), kai: id("6", "8"), lia: id("7", "8"), noa: id("8", "7"), pax: id("a", "7"),
            quin: id("b", "7"), tia: id("c", "7") };
const NONE = id("9", "8");
/* the display name starts with the handle's own letter, so the initials on a card say who */
const NAME = (h) => `${h[0].toUpperCase()}${h.slice(1)} Name`;
await asService();
for (const [h, u] of Object.entries(P)) {
  await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('${u}', '${h}.mail@private.x', '{"name":"${NAME(h)}"}');
                 update public.profiles set handle = '${h}', display_name = '${NAME(h)}', bio = 'bio of ${h}' where id = '${u}'`);
}
await db.exec(`update public.profiles set is_admin = true, account_type = 'admin' where id = '${P.desk}'`);
await db.exec(`update public.profile_settings set discoverable = false where user_id = '${P.hid}'`);
const pair = (a, b) => `('${P[a]}', '${P[b]}', 'accepted')`;
await db.exec(`insert into public.friendships (requester_id, addressee_id, status) values
  ${[pair("ada", "blk"), pair("ada", "blkd"), pair("ada", "sus"), pair("ada", "del"), pair("ada", "mut"),
     pair("mut", "blk"), pair("mut", "blkd"), pair("mut", "sus"), pair("mut", "hid"), pair("mut", "opn"), pair("mut", "del")].join(", ")}`);
const city = await one(`select id from public.cities order by sort_order limit 1`);
await db.exec(`update public.profiles set city_id = '${city.id}'`);
const ev = await one(`select id, slug from public.events where is_published and starts_at > now() order by starts_at limit 1`);
/* everybody kept the night, checked in, wrote in its room and under it, has a photo and a link */
await db.exec(`update public.events set starts_at = now() - interval '1 hour' where id = '${ev.id}'`);
for (const [h, u] of Object.entries(P)) {
  await db.exec(`insert into public.swipes (user_id, event_id, direction) values ('${u}', '${ev.id}', 'right') on conflict do nothing`);
  await db.exec(`insert into public.checkins (user_id, event_id, show_friends, live, lat, lng) values ('${u}', '${ev.id}', true, true, 48.13, 11.57) on conflict do nothing`);
  await db.exec(`insert into public.room_posts (event_id, user_id, body) values ('${ev.id}', '${u}', 'room line of ${h}')`);
  await db.exec(`insert into public.profile_photos (user_id, path) values ('${u}', '${u}/1.jpg') on conflict do nothing`);
  await db.exec(`insert into public.profile_links (user_id, kind, value) values ('${u}', 'website', 'https://${h}.example') on conflict do nothing`);
  await db.exec(`insert into public.comments (event_id, author_id, author_name, body) values ('${ev.id}', '${u}', 'x', 'comment of ${h}')`);
}
/* conversations of ada with her four friends who are now out of sight, one line each way */
const thread = {};
for (const h of ["blk", "blkd", "sus", "del", "mut"]) {
  await as(P.ada);
  thread[h] = (await one(`select public.dm_start('${h}') as t`)).t;
  await as(P[h]);
  await db.exec(`select public.dm_send('${thread[h]}', 'line of ${h}')`);
  await as(P.ada);
  await db.exec(`select public.dm_send('${thread[h]}', 'ada to ${h}')`);
}
await asService();

/* As live before 132: a block from before 124 (no kept name), a conversation from before
   125 (its opener guessed from the first line). */
const at124 = (await one(`select applied_at from public.migrations where name = '124_blocks.sql'`)).applied_at;
await db.exec(`insert into public.blocks (blocker_id, blocked_id, created_at) values ('${P.gus}', '${P.zed}', now() - interval '30 days')`);
await db.exec(`insert into public.dm_threads (a, b, started_by, created_at) values
  (least('${P.gus}'::uuid, '${P.opn}'::uuid), greatest('${P.gus}'::uuid, '${P.opn}'::uuid), '${P.opn}', now() - interval '30 days')`);

/* the states */
await as(P.blk); await db.exec(`select public.block_user('${P.ada}')`);
await as(P.ada); await db.exec(`select public.block_user('${P.blkd}')`);
await as(P.desk); await db.exec(`select public.staff_ban('${P.sus}', 'spam')`);
await as(P.del); await db.exec(fresh); await db.exec(`select public.delete_account()`);
await asService();

console.log("\n— 132 runs on a live-like database, and runs again —");
{
  /* the setup holds 132 since the close: as live before 132, its stamp is not there yet */
  await db.exec(`delete from public.migrations where name = '132_alignment_fixes_people.sql'`);
  check(!(await fails(FIX)), "132 runs");
  check((await one(`select kept_name from public.blocks where blocker_id = '${P.gus}' and blocked_id = '${P.zed}'`)).kept_name === "Zed Name",
    "a block from before 124 gets the name the blocker could see (R2-02, R4-02)");
  const old = await one(`select started_by from public.dm_threads where created_at < '${at124.toISOString()}'::timestamptz`);
  check(old && old.started_by === null, "a conversation from before 125 claims no opener (R2-11)", JSON.stringify(old));
  const kept = await rows(`select started_by from public.dm_threads where id = '${thread.mut}'`);
  check(kept[0].started_by === P.ada, "a conversation opened since keeps its opener");
  /* a new block of someone whose card gus could not see: no name; a second paste leaves it so */
  await as(P.gus); await db.exec(`select public.block_user('${P.hid}')`); await asService();
  check(!(await fails(FIX)), "and runs a second time");
  check((await one(`select kept_name from public.blocks where blocker_id = '${P.gus}' and blocked_id = '${P.hid}'`)).kept_name === null,
    "the second run fills nothing: a block made since keeps no name it did not see");
  check((await rows(`select 1 from public.dm_threads where started_by is null`)).length === 1, "and clears no opener of a conversation opened since");
}
/* the setup holds 133 and 134 after 132: the two runs above took their part of the comments rule back */
for (const f of ["133_alignment_fixes_safety", "134_alignment_close", "135_alignment_owner_calls"]) await db.exec(await read(`../sql/${f}.sql`));

console.log("\n— the full answers are the database's own (R1-03, R2-01) —");
{
  const priv = await rows(`select p.oid::regprocedure::text as f,
      has_function_privilege('anon', p.oid, 'execute') as a, has_function_privilege('authenticated', p.oid, 'execute') as u
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' order by 1`);
  const open = priv.filter((r) => r.a || r.u).map((r) => r.f);
  /* 135 (R6-02) took back hidden_by_block: the comment readers no longer ask it */
  check(JSON.stringify(open) === JSON.stringify(["private.author_name(uuid,text)", "private.handle_seen(text)",
                                                  "private.my_ban(uuid)", "private.my_block(uuid)", "private.name_seen(uuid,text)"]),
    "in `private` a browser role may run only the one comments_read needs and the four narrow ones (135)", JSON.stringify(open));
  await as(P.ada);
  for (const f of [`private.banned('${P.sus}')`, `private.blocked_either('${P.blk}')`, `private.handle_to_id('sus')`]) {
    check(/permission denied/.test((await fails(`select ${f}`)) ?? ""), `a member cannot run ${f.replace(/\(.*/, "")}`);
  }
  await asAnon();
  check(/permission denied/.test((await fails(`select private.banned('${P.sus}')`)) ?? ""), "nor can a signed-out browser");
  await asService();
  const exposed = await rows(`select n.nspname from pg_namespace n where n.nspname = 'private'
                                and has_schema_privilege('anon', n.oid, 'create')`);
  check(exposed.length === 0, "nobody but the owner creates in it");
  check((await rows(`select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                      where n.nspname = 'public' and p.proname = 'profile_row_open'
                        and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`)).length === 0,
    "profile_row_open, read by nothing since 131, is closed (R1-10)");
}

console.log("\n— what a browser hears when it asks directly —");
{
  await as(P.ada);
  const b = await one(`select public.is_banned('${P.sus}') as sus, public.is_banned('${P.blk}') as blk, public.is_banned() as me`);
  check(b.sus === false && b.blk === false && b.me === false, "is_banned about anybody else: false, closed or not (R1-03)", JSON.stringify(b));
  await as(P.sus);
  check((await one(`select public.is_banned() as a, public.is_banned('${P.sus}') as b`)).a === true, "about yourself: the truth");
  await as(P.desk);
  check((await one(`select public.is_banned('${P.sus}') as b`)).b === true, "the admin hears the truth about everybody");
  await asService();
  await db.exec("begin");
  await db.exec(`update public.profiles set account_type = 'community_manager' where id = '${P.quin}'`);
  await db.exec(`set local role authenticated; set local request.jwt.claims = '{"sub":"${P.quin}"}'`);
  const cm = (await one(`select public.is_banned('${P.sus}') as b`)).b;
  await db.exec("rollback");
  check(cm === true, "and so does a community manager, who bans and answers objections too (person-file)");
  await asService();
  check((await one(`select public.is_banned('${P.sus}') as b`)).b === true, "and so does the database itself");
  /* a definer function asks for ada: the full answer (people_relation reads reachable,
     which reads is_banned of the other) */
  await asServiceRole();
  check((await one(`select private.banned('${P.sus}') as b`)).b === true, "the service role may run the full answer");
  await as(P.ada);
  const k = await one(`select public.is_blocked('${P.blk}') as a, public.hidden_by_block('${P.blk}') as b,
                              public.is_blocked('${P.blkd}') as c, public.hidden_by_block('${P.blkd}') as d`);
  check(k.a === false && k.b === false, "the blocked one does not hear of the block put on her (R2-01)", JSON.stringify(k));
  check(k.c === true && k.d === true, "she hears of the block she put herself (named exception: her own block)");
  await as(P.blk);
  check((await one(`select public.hidden_by_block('${P.ada}') as b`)).b === true, "the blocker hears of his own block");
  await as(P.ada);
  const n = await one(`select public.author_name('${P.blk}', '?') as blk, public.author_name('${P.sus}', '?') as sus,
                              public.author_name('${P.hid}', '?') as hid, public.author_name('${NONE}', '?') as none,
                              public.author_name('${P.opn}', '?') as opn, public.author_name('${P.mut}', '?') as mut`);
  check(n.blk === "?" && n.sus === "?" && n.hid === "?" && n.none === "?", "author_name: the fallback for whom she may not see, as for nobody (R2-03)", JSON.stringify(n));
  check(n.opn === "opn" && n.mut === "mut", "and the handle for whom she may see");
  await asAnon();
  check((await one(`select public.author_name('${P.opn}', '?') as a`)).a === "?", "a signed-out browser gets no name");
  await asGuest(P.gus);
  check((await one(`select public.author_name('${P.opn}', '?') as a`)).a === "?", "nor a guest");
  await as(P.desk);
  check((await one(`select public.author_name('${P.hid}', '?') as a`)).a === "hid", "the staff read every name (feedback_list runs as them)");
  await as(P.ada);
  const h = await one(`select public.handle_to_id('blk') as blk, public.handle_to_id('hid') as hid, public.handle_to_id('opn') as opn, public.handle_to_id('ada') as me`);
  check(h.blk === null && h.hid === null && h.opn === P.opn && h.me === P.ada, "handle_to_id: an id only for a card she may see (R1-03)", JSON.stringify(h));
}

console.log("\n— inside, the full answers still hold —");
{
  await as(P.ada);
  const room = (await rows(`select body from public.room_list('${ev.slug}')`)).map((r) => r.body);
  check(!room.includes("room line of blk") && !room.includes("room line of blkd") && !room.includes("room line of sus"),
    "room_list leaves out both sides of a block and the closed account", JSON.stringify(room));
  const cm = (await rows(`select body from public.comments where event_id = '${ev.id}'`)).map((r) => r.body);
  check(cm.includes("comment of blk") && cm.includes("comment of blkd") && cm.includes("comment of mut") && !cm.includes("comment of sus"),
    "the comments table shows both sides of a block, as on KULA, and still hides the closed account (135, K5′)", JSON.stringify(cm));
  const cr = (await rows(`select body, author from public.comments_read where event_id = '${ev.id}' and body <> ''`));
  check(cr.some((r) => r.body === "comment of blk" && r.author === "blk") && cr.some((r) => r.author === "mut"),
    "and so does comments_read, with the author's handle as before", JSON.stringify(cr.map((r) => r.author)));
  await asAnon();
  const anonRead = await rows(`select author from public.comments_read where event_id = '${ev.id}' and author = 'hid'`);
  check(anonRead.length === 1, "a signed-out reader still sees the handle of every author, as before");
  await as(P.blk);
  const cm2 = (await rows(`select body from public.comments where event_id = '${ev.id}'`)).map((r) => r.body);
  check(cm2.includes("comment of ada"), "and the blocker reads the blocked one too (135, K5′)");
  await as(P.desk);
  check((await rows(`select 1 from public.comments where body = 'comment of blk'`)).length === 1, "the admin sees every comment");
  await as(P.ada);
  check((await one(`select public.people_relation('${P.mut}') as r`)).r === "friend", "a friend is a friend");
  check((await rows(`select * from public.profile_card('blk')`)).length === 0 && (await rows(`select * from public.profile_card('mut')`)).length === 1,
    "the card doors as before");
  check((await rows(`select 1 from public.checkins where user_id = '${P.mut}'`)).length === 1
        && (await rows(`select 1 from public.swipes where user_id = '${P.mut}'`)).length === 1,
    "the checkins and swipes rules let a friend read a friend");
  await asService();
  await db.exec(`insert into public.friendships (requester_id, addressee_id, status) values ('${P.sus}', '${P.opn}', 'accepted')`);
  await as(P.sus);
  check((await rows(`select 1 from public.checkins where user_id = '${P.opn}'`)).length === 0
        && (await rows(`select 1 from public.swipes where user_id = '${P.opn}'`)).length === 0,
    "and still ask is_banned of the reader itself: a closed account reads no friend's");
  await asService();
  await db.exec(`delete from public.friendships where requester_id = '${P.sus}' and addressee_id = '${P.opn}'`);
}

/* ------------------------------------------------------------------ the sweep
   Every function a member may run that takes an id or a handle is called by ada, in a
   rolled-back transaction, once for each of the six she may not see. Their answers (rows,
   value or error), with the asked id and handle masked and the clock taken out, must be one.
   Named exceptions say why two of them may differ. */
console.log("\n— the six look alike at every door a member can reach (the sweep) —");
const SIX = { blk: { u: P.blk, h: "blk" }, blkd: { u: P.blkd, h: "blkd" }, sus: { u: P.sus, h: "sus" },
              hid: { u: P.hid, h: "hid" }, del: { u: P.del, h: "del" }, none: { u: NONE, h: "nobody_here" } };
/* where two may differ, and why */
const EXCEPT = {
  // a handle in use is not a free one: the handle check has to say so, and friend_request
  // agrees with it (blocked, closed and hidden all say 'sent'; deleted and nobody 'notfound')
  "handle_status(text)": "exists",
  "friend_request(text,text)": "exists",
  "profile_setup(text,text,text,text)": "exists",   // choosing your own handle: 'taken'
  // what she did herself: her own block, and lifting it
  "is_blocked(uuid)": "own",
  "hidden_by_block(uuid)": "own",
  "unblock_user(uuid)": "own",
  // her own bond row: friend_remove deletes the bond she had (true), whoever the other is
  // now; a deleted account took its rows with it (and its handle is free: handle_status)
  "friend_remove(uuid)": "bond",
  // BE-B (133, R3-01): a profile the reporter may not see is 'nothing to report'. Asked in
  // istekler/BE-A.md; until then report() tells a hidden stranger from the rest.
  "report(text,text,text,text)": "be-b",
};
const fns = await rows(`
  select p.oid::regprocedure::text as sig, p.proname as name, p.pronargs as n, p.pronargdefaults as nd,
         coalesce(p.proargnames, '{}') as names, array(select format_type(t, null) from unnest(p.proargtypes) t) as types,
         p.proretset as setof
  from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname = 'public' and p.prokind = 'f'
    and has_function_privilege('authenticated', p.oid, 'execute')
    and p.prorettype <> 'trigger'::regtype
    and exists (select 1 from unnest(p.proargtypes) t where t in ('uuid'::regtype, 'text'::regtype, 'text[]'::regtype))
  order by 1`);
const lit = (type, name, s) => {
  if (type === "uuid") return `'${s.u}'::uuid`;
  if (type === "text[]") return `array['${s.h}']`;
  if (type === "text") {
    if (/handle|query/.test(name)) return `'${s.h}'`;
    if (/kind/.test(name)) return `'profile'`;
    if (/target/.test(name)) return `'${s.u}'`;
    if (/reason/.test(name)) return `'Spam'`;
    return `'x'`;   // not about a person: the same word for all six
  }
  if (/int|numeric|double|real/.test(type)) return "1";
  if (type === "boolean") return "true";
  if (/json/.test(type)) return "'{}'";
  if (/timestamp/.test(type)) return "now()";
  if (type === "date") return "current_date";
  return "null";
};
const call = (f, s) => {
  const args = [];
  const firstDefault = f.n - f.nd;
  for (let i = 0; i < f.n; i++) {
    const name = f.names[i] || "";
    const subj = f.types[i] === "uuid" || /text/.test(f.types[i]);
    if (i >= firstDefault && !subj && name) continue; // let a default be a default
    args.push(name ? `${name} => ${lit(f.types[i], name, s)}` : lit(f.types[i], name, s));
  }
  return `public.${f.name}(${args.join(", ")})`;
};
const mask = (txt, s) => txt
  .split(s.u).join("<ID>").split(`"${s.h}"`).join('"<H>"').split(`'${s.h}'`).join("'<H>'")
  .replace(/\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:\d\d)?/g, "<T>").replace(/\d{4}-\d\d-\d\d/g, "<D>")
  .replace(/-[0-9a-f]{6}"/g, '-<random>"');   // make_slug's random tail
const answers = {};
for (const f of fns) {
  answers[f.sig] = {};
  for (const [k, s] of Object.entries(SIX)) {
    const sql = call(f, s);
    let out;
    await db.exec("begin");
    try {
      await db.exec(`set local role authenticated; set local request.jwt.claims = '{"sub":"${P.ada}"}';`);
      const r = await db.query(`select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) as r from (select * from ${sql}) x`);
      out = JSON.stringify(r.rows[0].r);
    } catch (e) {
      out = "ERR " + e.message;
    }
    await db.exec("rollback");
    answers[f.sig][k] = mask(out, s);
  }
}
await asService();
let told = 0;
for (const f of fns) {
  const a = answers[f.sig];
  const groups = {};
  for (const k of Object.keys(SIX)) (groups[a[k]] ??= []).push(k);
  const keys = Object.values(groups).map((g) => g.join("+"));
  if (keys.length === 1) continue;
  const why = EXCEPT[f.sig];
  let ok = false;
  if (why === "exists") ok = keys.length === 2 && keys.includes("blk+blkd+sus+hid") && keys.includes("del+none");
  if (why === "own") ok = keys.length === 2 && keys.includes("blkd");
  if (why === "bond") ok = keys.length === 2 && keys.includes("blk+blkd+sus") && keys.includes("hid+del+none");
  if (why === "be-b") ok = keys.some((g) => ["blk", "sus", "del", "none"].every((x) => g.split("+").includes(x)));
  const said = { exists: "a handle in use", own: "her own block", bond: "her own bond row", "be-b": "BE-B R3-01; who blocked her still looks like nobody" };
  if (ok) { check(true, `${f.sig}: alike, but for the named exception (${said[why]})`); continue; }
  told++;
  check(false, `${f.sig}: one answer for the six`,
    Object.entries(groups).map(([v, g]) => `${g.join("+")}=${v.slice(0, 90)}`).join("  |  "));
}
check(told === 0 && fns.length > 100, `none of ${fns.length} functions tells the six apart`);

console.log("\n— relation, mutual friends, a request (R1-04, R2-13) —");
{
  /* kai asked ada, then blocked her: the old request is not 'incoming' for her */
  await as(P.kai); await db.exec(`select public.friend_request('ada', 'kai wrote this')`);
  await db.exec(`select public.block_user('${P.ada}')`);
  await as(P.ada);
  check((await one(`select public.people_relation('${P.kai}') as r`)).r === "none", "people_relation shows no request of someone across a block (R1-04)");
  check(!(await rows(`select other_id from public.friends_list()`)).some((r) => r.other_id === P.kai), "as the friends list does");
  check((await one(`select public.people_relation('${P.opn}') as r`)).r === "none", "a stranger with no request: none");
  const m = await one(`select public.people_mutual('${P.blk}') as blk, public.people_mutual('${P.sus}') as sus, public.people_mutual('${P.hid}') as hid,
                              public.people_mutual('${P.opn}') as opn, public.people_mutual('${NONE}') as none`);
  check(m.blk === 0 && m.sus === 0 && m.hid === 0 && m.none === 0, "people_mutual: 0 for whom she may not see, as for nobody (R2-13)", JSON.stringify(m));
  check(m.opn === 1, "and the true count for an open stranger (mut)", JSON.stringify(m));
  /* the requests themselves: across a block or to a closed account 'sent' and nothing written */
  const ask = async (h) => (await one(`select public.friend_request('${h}') as r`)).r;
  check((await ask("blk")) === "sent" && (await ask("sus")) === "sent" && (await ask("hid")) === "sent",
    "friend_request answers alike for who blocked her, a closed account and a hidden stranger");
  check((await ask("nobody_here")) === "notfound" && (await ask("del")) === "notfound", "and 'notfound' for a handle in nobody's hands");
  await asService();
  const written = await rows(`select addressee_id from public.friendships where requester_id = '${P.ada}' and status = 'pending'`);
  check(written.some((r) => r.addressee_id === P.hid), "a request to the hidden stranger is written (anyone who knows the handle may ask)");
  check(!written.some((r) => r.addressee_id === P.blk || r.addressee_id === P.sus), "nothing is written across the block or to the closed account");
  /* after asking all of them, her own request does not tell the hidden stranger apart (eye R1/oracle) */
  await as(P.ada);
  const rel = await one(`select public.people_relation('${P.blk}') as blk, public.people_relation('${P.sus}') as sus,
                                public.people_relation('${P.hid}') as hid, public.people_relation('${NONE}') as none`);
  check(rel.blk === "none" && rel.sus === "none" && rel.hid === "none" && rel.none === "none",
    "people_relation after the requests: 'none' for all of them, the hidden stranger she asked too", JSON.stringify(rel));
  await asService();
  await db.exec(`delete from public.friendships where requester_id = '${P.ada}' and addressee_id = '${P.hid}'`);
}

console.log("\n— the cards of a night (R1-01, R3-09, R2-05) —");
{
  /* ada reports opn's line of the room: it is gone for her */
  await asService();
  const opnLine = (await one(`select id from public.room_posts where body = 'room line of opn'`)).id;
  await as(P.ada);
  await db.exec(`select public.report('room_post', '${opnLine}', 'Spam')`);
  const room = (await rows(`select body, who from public.room_list('${ev.slug}')`));
  const mine = (await rows(`select * from public.my_cards() where slug = '${ev.slug}'`))[0];
  const theirs = (await rows(`select * from public.person_cards('mut') where slug = '${ev.slug}'`))[0];
  for (const [label, c] of [["my_cards", mine], ["person_cards (a friend's card)", theirs]]) {
    check(c && c.q1_body === room[0].body && c.q2_body === room[1].body, `${label} quotes the first two lines of room_list`, JSON.stringify([c?.q1_body, c?.q2_body]));
    check(c && c.post_count === room.length, `${label} counts the lines room_list shows`, `${c?.post_count} vs ${room.length}`);
    const quoted = [c?.q1_body, c?.q2_body].join("|");
    check(!/room line of (blk|blkd|sus|opn)\b/.test(quoted), `${label} quotes no line across a block, of a closed account, or reported`);
    check(c && !c.crew.includes("b") && !c.crew.includes("s"), `${label}: the initials leave out both sides of a block and the closed account`, JSON.stringify(c?.crew));
  }
  await asService();
  const seen = (await one(`select count(*)::int as n from public.checkins c where c.event_id = '${ev.id}'
                             and c.user_id not in ('${P.ada}', '${P.blk}', '${P.blkd}', '${P.sus}', '${P.kai}')`)).n;
  check(mine.who_count === seen + 1, "who_count counts only whom she may see, and herself", `${mine.who_count} vs ${seen + 1}`);
  check(theirs.who_count === seen + 1, "on mut's card: mut, herself and whom she may see", `${theirs.who_count} vs ${seen + 1}`);
}

console.log("\n— the export holds nothing of anybody else (R1-02, R2-09) —");
{
  await asService();
  /* records as 129 writes them: friend_accepted names the person in dest_id */
  for (const h of ["blk", "sus", "mut", "kai"]) {
    await db.exec(`insert into public.notifications (user_id, actor_id, kind, dest_kind, dest_id) values ('${P.ada}', '${P[h]}', 'friend_accepted', 'person', '${P[h]}')`);
  }
  await as(P.lia); await db.exec(`select public.friend_request('ada', 'lia wrote these private words')`);
  await as(P.ada); await db.exec(`select public.friend_request('quin', 'ada wrote this note')`);
  await as(P.mut);
  const sp = (await one(`select public.spark_create('hike', 'spark title of mut', now() + interval '1 day', 'place of mut', array['${P.ada}']::uuid[]) as s`)).s;
  await as(P.ada);
  await db.exec(`select public.spark_answer('${sp}', 'in')`);
  const ex = (await one(`select public.export_me() as x`)).x;
  await asService();
  /* walk every leaf with its path */
  const leaves = [];
  const walk = (v, path) => {
    if (v && typeof v === "object") { for (const [k, x] of Object.entries(v)) walk(x, `${path}.${Array.isArray(v) ? "*" : k}`); }
    else if (v !== null && v !== undefined) leaves.push([path, String(v)]);
  };
  walk(ex, "$");
  const people = await rows(`select p.id, p.handle, p.display_name, u.email from public.profiles p join auth.users u on u.id = p.id where p.id <> '${P.ada}'`);
  people.push({ id: P.del, handle: "del", display_name: NAME("del"), email: "del.mail@private.x" });
  const hits = [];
  for (const o of people) {
    for (const [path, s] of leaves) {
      if (s.includes(o.id)) hits.push(`${path} holds the id of ${o.handle}`);
      if (o.email && s.includes(o.email)) hits.push(`${path} holds the email of ${o.handle}`);
      if (o.display_name && s.includes(o.display_name) && path !== "$.blocked.*.name") hits.push(`${path} holds the name of ${o.handle}`);
      if (o.handle && s === o.handle && path !== "$.friendships.*.handle" && path !== "$.messages.*.to") hits.push(`${path} is the handle of ${o.handle}`);
    }
  }
  check(hits.length === 0, "no id, email, name or handle of anybody else, at any depth (but the named places)", hits.slice(0, 6).join("; "));
  const friendHandles = leaves.filter(([p]) => p === "$.friendships.*.handle").map(([, s]) => s);
  check(!friendHandles.some((h) => ["blk", "blkd", "sus", "kai"].includes(h)) && friendHandles.includes("mut"),
    "a friend's handle only while they may see each other", JSON.stringify(friendHandles));
  check(ex.blocked.some((b) => b.name === NAME("blkd")), "the block list by the name she saw (named place)");
  const words = ["lia wrote these private words", "kai wrote this", "spark title of mut", "place of mut", "line of blk", "line of mut", "comment of mut"];
  check(!words.some((w) => JSON.stringify(ex).includes(w)), "no word anybody else wrote: no incoming note, no spark title of the host (R2-09)",
    words.filter((w) => JSON.stringify(ex).includes(w)).join(","));
  check(ex.friendships.some((f) => f.note === "ada wrote this note" && f.direction === "outgoing"), "her own note on the request she sent stays");
  check(ex.friendships.filter((f) => f.direction === "incoming").every((f) => f.note === null), "no note on a request she received");
  const recs = ex.notification_records.filter((n) => n.kind === "friend_accepted");
  check(recs.length === 1 && recs[0].dest_id === null, "records: none across a block or from a closed account, and no person id (R1-02)", JSON.stringify(recs));
  check(ex.spark_answers.length === 1 && ex.spark_answers[0].kind === "hike" && ex.spark_answers[0].answer === "in", "a spark she answered, by its kind");
  /* once 133 brings public.notice_shown, the export asks it as my_notifications does: a stand-in (in place of the one of 133, if there)
     that shows nothing empties the records (rolled back) */
  await asService();
  await db.exec("begin");
  await db.exec(`create or replace function public.notice_shown(p_me uuid, p_kind text, p_actor uuid, p_data jsonb, p_dest_kind text, p_dest_id text)
                 returns table (shown boolean, actor uuid, data jsonb) language sql stable as $$ select false, null::uuid, null::jsonb $$`);
  await db.exec(`set local role authenticated; set local request.jwt.claims = '{"sub":"${P.ada}"}'`);
  const viaShown = (await one(`select public.export_me() as x`)).x.notification_records;
  await db.exec("rollback");
  check(ex.notification_records.length > 0 && viaShown.length === 0, "the records go through notice_shown when it is there (133), as the bell does",
    `${ex.notification_records.length} → ${viaShown.length}`);
}

console.log("\n— a conversation with someone out of sight (R2-03) —");
{
  await as(P.ada);
  for (const h of ["blk", "blkd", "sus"]) {
    const t = await rows(`select id, user_id, sender_id, mine, name from public.dm_thread('${thread[h]}')`);
    const other = t.find((l) => !l.mine);
    check(other && other.user_id === null && other.sender_id === null && other.name === null, `thread with ${h}: their line carries no id and no name`, JSON.stringify(other));
    check(t.filter((l) => l.mine).every((l) => l.user_id === P.ada), `thread with ${h}: her own lines carry her id`);
  }
  const m = await rows(`select user_id, mine from public.dm_thread('${thread.mut}')`);
  check(m.find((l) => !l.mine)?.user_id === P.mut, "a friend's line carries the friend's id, as before");
  /* the new app blocks by a line when it holds no id (block_from) */
  const susLine = (await rows(`select id, mine from public.dm_thread('${thread.sus}')`)).find((l) => !l.mine).id;
  check((await one(`select public.block_from('dm_message', '${susLine}') as r`)).r === true, "block_from by a line of the hidden other");
  await asService();
  check((await rows(`select 1 from public.blocks where blocker_id = '${P.ada}' and blocked_id = '${P.sus}'`)).length === 1, "finds the writer and blocks them");
  await db.exec(`delete from public.blocks where blocker_id = '${P.ada}' and blocked_id = '${P.sus}'`);
}

console.log("\n— friend_withdraw (R4-03) —");
{
  await as(P.ada);
  await db.exec(`select public.friend_request('tia')`);
  check((await one(`select public.friend_withdraw('${P.tia}') as r`)).r === true, "a pending request she sent: taken back, true");
  await asService();
  check((await rows(`select 1 from public.friendships where requester_id = '${P.ada}' and addressee_id = '${P.tia}'`)).length === 0, "the row is gone");
  await as(P.ada);
  check((await one(`select public.friend_withdraw('${P.tia}') as r`)).r === false, "twice: false");
  check((await one(`select public.friend_withdraw('${P.mut}') as r`)).r === false, "an accepted bond: false");
  await asService();
  check((await rows(`select 1 from public.friendships where status = 'accepted' and '${P.mut}' in (requester_id, addressee_id) and '${P.ada}' in (requester_id, addressee_id)`)).length === 1,
    "and the bond stays");
  /* a request she received is not hers to take back */
  await as(P.ada);
  check((await one(`select public.friend_withdraw('${P.lia}') as r`)).r === false, "a request she received: false");
  check((await one(`select public.friend_withdraw('${NONE}') as r`)).r === false && (await one(`select public.friend_withdraw(null) as r`)).r === false,
    "nobody, or no id: false, no error");
  /* across a block, and to a closed account: nothing touched */
  await db.exec(`select public.friend_request('noa'); select public.friend_request('pax');`);
  await as(P.noa); await db.exec(`select public.block_user('${P.ada}')`);
  await as(P.desk); await db.exec(`select public.staff_ban('${P.pax}', 'spam')`);
  await as(P.ada);
  const w = await one(`select public.friend_withdraw('${P.noa}') as noa, public.friend_withdraw('${P.pax}') as pax`);
  check(w.noa === false && w.pax === false, "across a block or to a closed account: false", JSON.stringify(w));
  await asService();
  check((await one(`select count(*)::int as n from public.friendships where requester_id = '${P.ada}' and addressee_id in ('${P.noa}', '${P.pax}')`)).n === 2,
    "and both requests stay where they were");
  await asGuest(P.gus);
  check(/make an account first/.test((await fails(`select public.friend_withdraw('${P.ada}')`)) ?? ""), "a guest: refused");
  await asAnon();
  check(/permission denied/.test((await fails(`select public.friend_withdraw('${P.ada}')`)) ?? ""), "signed out: no such door");
  await asService();
}

console.log("\n— a closed account writes nothing of the person side (R3-10) —");
{
  await asService();
  await db.exec(`insert into public.friendships (requester_id, addressee_id) values ('${P.opn}', '${P.sus}');
                 insert into public.blocks (blocker_id, blocked_id) values ('${P.sus}', '${P.gus}')`);
  await as(P.sus);
  const closed = (e) => /this account is closed/.test(e ?? "");
  check(closed(await fails(`select public.friend_remove('${P.ada}')`)), "friend_remove: refused");
  check(closed(await fails(`delete from public.friendships where requester_id = '${P.opn}' and addressee_id = '${P.sus}'`)), "deleting a bond row directly: refused");
  {
    // friendships_one_way (123) already skips the update without a word when either side cannot
    // reach the other, and a closed account reaches nobody: refused or skipped, the row stays pending.
    const e = await fails(`update public.friendships set status = 'accepted' where requester_id = '${P.opn}' and addressee_id = '${P.sus}'`);
    await asService();
    const st = (await one(`select status from public.friendships where requester_id = '${P.opn}' and addressee_id = '${P.sus}'`)).status;
    await as(P.sus);
    check((closed(e) || !e) && st === 'pending', "accepting by an update: nothing moves", `${e} / ${st}`);
  }
  check(closed(await fails(`select public.friend_accept('${P.opn}')`)) && closed(await fails(`select public.friend_request('mut')`)), "friend_accept and friend_request: refused");
  check(closed(await fails(`select public.friend_withdraw('${P.opn}')`)), "friend_withdraw: refused");
  check(closed(await fails(`select public.unblock_user('${P.lia}')`)) && closed(await fails(`select public.friend_remove('${P.lia}')`)),
    "lifting a block she never put, removing a bond she never had: refused too, not passed as nothing (eye R3/06-ban)");
  { const e = await fails(`update public.dm_messages set body = 'x' where user_id = '${P.sus}'`);
    check(closed(e) || /permission denied/.test(e ?? ""), "rewriting her lines: refused", e); }
  check(closed(await fails(`select public.block_user('${P.opn}')`)) && closed(await fails(`select public.unblock_user('${P.gus}')`)), "block_user and unblock_user: refused");
  check(closed(await fails(`update public.profile_settings set discoverable = false where user_id = '${P.sus}'`)), "the settings: refused");
  check(closed(await fails(`insert into public.profile_settings (user_id, discoverable) values ('${P.sus}', false) on conflict (user_id) do update set discoverable = false`)), "an upsert of the settings: refused");
  check(closed(await fails(`update public.profiles set city_id = null where id = '${P.sus}'`)), "the city on the profile row: refused");
  check(closed(await fails(`update public.profiles set display_name = 'New' where id = '${P.sus}'`)), "the name: refused");
  check(closed(await fails(`select public.dm_seen('${thread.sus}', 99)`)), "marking a conversation seen: refused");
  check(closed(await fails(`select public.dm_archive('${thread.sus}', true)`)) && closed(await fails(`select public.dm_send('${thread.sus}', 'x')`)), "the shelf and a new line: refused");
  check(!(await fails(`select public.seen()`)), "the last-seen day still moves");
  check(!(await fails(`select public.accept_terms(public.terms_now(), true)`)), "the terms can still be accepted (the appeal asks for them)");
  { const e = await fails(`select public.appeal('please look at my account again, I think this was a mistake')`); check(!e, "the appeal stays open (K12)", e); }
  check(!(await fails(`select public.export_me()`)), "and so does the download (K12)");
  await asService();
  const left = await one(`select (select count(*)::int from public.friendships where '${P.sus}' in (requester_id, addressee_id)) as f,
                                 (select count(*)::int from public.blocks where blocker_id = '${P.sus}') as b,
                                 (select discoverable from public.profile_settings where user_id = '${P.sus}') as d`);
  check(left.f >= 3 && left.b === 1 && left.d === true, "nothing moved", JSON.stringify(left));
  check(!(await fails(`delete from public.blocks where blocker_id = '${P.sus}' and blocked_id = '${P.gus}'`)), "the service still writes for a closed account");
  /* and a closed account still deletes itself, through every guarded table */
  await as(P.pax); await db.exec(fresh);
  check(!(await fails(`select public.delete_account()`)), "a closed account deletes itself (K12; 131's afterhours.leaving)");
  await asService();
  const gone = await one(`select (select count(*)::int from public.friendships where '${P.pax}' in (requester_id, addressee_id)) as f,
                                 (select count(*)::int from public.profile_settings where user_id = '${P.pax}') as s,
                                 (select count(*)::int from public.profiles where id = '${P.pax}') as p`);
  check(gone.f === 0 && gone.s === 0 && gone.p === 0, "and nothing of it stays", JSON.stringify(gone));
  await as(P.ada);
  check((await one(`select public.handle_status('pax') as s`)).s === "taken", "but the handle of a closed account that left stays taken (77; salted once 133 is there)");
  await asService();
  await db.exec("begin");
  await db.exec(`create or replace function public.banned_handle(p_handle text) returns boolean language sql stable as $$ select p_handle = 'freeword' $$`);
  await db.exec(`set local role authenticated; set local request.jwt.claims = '{"sub":"${P.ada}"}'`);
  const asked = (await one(`select public.handle_status('freeword') as a, public.handle_status('otherword') as b`));
  await db.exec("rollback");
  check(asked.a === "taken" && asked.b === "ok", "handle_status asks banned_handle when it is there (BE-B's request 1)", JSON.stringify(asked));
}

console.log("\n— the old token of a deleted account (R1-12) —");
{
  await as(P.del);
  const e = await fails(`select * from public.profile_card('mut')`);
  check(/sign in first/.test(e ?? ""), "profile_card: 'sign in first', not a foreign key error", e);
  await asAnon();
  check((await rows(`select * from public.profile_card('mut')`)).length === 0, "a signed-out caller still gets no row, no error");
  await asService();
}

console.log("\n— what 132 must not break —");
{
  await as(P.ada);
  check((await one(`select public.unblock_user('${P.blkd}') as r`)).r === true, "ada lifts her block");
  check((await one(`select public.people_relation('${P.blkd}') as r`)).r === "friend", "the bond comes back as it was (K4)");
  check((await one(`select public.is_friend('${P.blkd}') as r`)).r === true, "is_friend says so");
  check((await rows(`select * from public.profile_card('blkd')`)).length === 1, "and the card opens again");
  await as(P.blkd);
  check((await rows(`select 1 from public.comments where body = 'comment of ada'`)).length === 1, "the comments come back both ways");
  await as(P.blk);
  check((await rows(`select * from public.profile_card('ada')`)).length === 0, "the blocker does not see the blocked one's card");
  check((await rows(`select handle from public.person_people('mut')`)).every((r) => r.handle !== "ada"), "nor in a friend's list");
  check(/no such conversation/.test((await fails(`select public.dm_send('${thread.blk}', 'x')`)) ?? ""), "nor writes to her");
  const blkList = await rows(`select closed_reason from public.dm_list() where id = '${thread.blk}'`);
  check(blkList.length === 0, "the blocker does not see the conversation in his list (K6)");
  await as(P.ada);
  const adaList = await rows(`select closed_reason, other_id, name from public.dm_list() where id = '${thread.blk}'`);
  check(adaList.length === 1 && adaList[0].closed_reason === "inactive" && adaList[0].other_id === null && adaList[0].name === null,
    "the blocked one still sees it, closed, nameless, not told why (K6)", JSON.stringify(adaList));
  check((await one(`select public.friend_request('opn') as r`)).r === "sent", "a request to an open stranger is sent");
  await as(P.opn);
  check((await one(`select public.people_relation('${P.ada}') as r`)).r === "incoming", "and arrives");
  check((await one(`select public.friend_accept('${P.ada}') as r`)).r === true, "and is accepted");
  check((await one(`select public.people_mutual('${P.ada}') as r`)).r >= 1, "mutual friends of a friend");
  await as(P.ada);
  check((await one(`select public.dm_start('opn') as t`)).t !== null, "a friend can be written to");
  check(/friends only/.test((await fails(`select public.dm_start('zed')`)) ?? ""), "an open stranger: friends only, as before");
  check(/no such person/.test((await fails(`select public.dm_start('hid')`)) ?? ""), "a hidden stranger: nobody, as a handle that does not exist");
  await asService();
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
