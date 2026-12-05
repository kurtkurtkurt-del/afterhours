/* afterhours — who a push reaches, what it says, and when it says it once (130, on 129) */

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
await db.exec(await read("../sql/130_push_recipients.sql"));
/* 131 joins the packages and lays over what the runs above took back */
await db.exec(await read("../sql/131_alignment_joins.sql"));
/* the fixes after the review lay over 131 */
for (const f of ["132_alignment_fixes_people", "133_alignment_fixes_safety", "134_alignment_close", "135_alignment_owner_calls"]) await db.exec(await read(`../sql/${f}.sql`));

const id = (c) => `${c.repeat(8)}-6666-6666-6666-666666666666`;
const [ADA, LENA, TOBI, KAI, GUS, ZED, UMA, VAL] = ["a", "b", "c", "d", "e", "9", "8", "7"].map(id);
const as = (u, extra = "") => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${u}"${extra}}';`);
const asAnon = () => db.exec(`set role anon; set request.jwt.claims = '';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const rows = async (sql) => (await db.query(sql)).rows;
const one = async (sql) => (await db.query(sql)).rows[0];
const ban = async (u, on) => { await asService(); await db.exec(`select set_config('afterhours.ban', 'on', false);
  update public.profiles set banned_at = ${on ? "now()" : "null"} where id = '${u}';
  select set_config('afterhours.ban', '', false);`); };
const outbox = async (u, kind) => { await asService(); return rows(`select * from public.push_outbox where user_id = '${u}'${kind ? ` and kind = '${kind}'` : ""} order by id`); };
const tok = (h, n = "") => `ExponentPushToken[${h}${n}]`;

await asService();
for (const [u, h, guest] of [[ADA, "ada"], [LENA, "lena"], [TOBI, "tobi"], [KAI, "kai"], [GUS, "gus", true], [ZED, "zed"], [UMA, "uma"], [VAL, "val"]]) {
  await db.exec(`insert into auth.users (id, email, is_anonymous) values ('${u}', '${h}@x', ${guest ? "true" : "false"})`);
  await db.exec(`update public.profiles set handle = '${h}', display_name = '${h[0].toUpperCase() + h.slice(1)}' where id = '${u}'`);
}
await db.exec(`insert into public.profile_settings (user_id, discoverable) values ('${KAI}', false)
  on conflict (user_id) do update set discoverable = false`);
const friends = (a, b) => db.exec(`insert into public.friendships (requester_id, addressee_id, status) values ('${a}', '${b}', 'accepted')`);
const night = await one(`select id, slug, title, city_id from public.events where is_published order by slug limit 1`);

console.log("\n— the phones —");
{
  await as(GUS, `, "is_anonymous": true`);
  check(Boolean(await fails(`select public.push_register('${tok("gus")}', 'android', 'en')`)), "a guest session registers no phone");
  await asAnon();
  check(Boolean(await fails(`select public.push_register('${tok("anon")}', 'android', 'en')`)), "signed out, no registering");
  for (const [u, h, lang] of [[ADA, "ada", "en"], [LENA, "lena", "de"], [TOBI, "tobi", "en"], [UMA, "uma", "tr"], [KAI, "kai", "en"], [ZED, "zed", "en"]]) {
    await as(u);
    await db.exec(`select public.push_register('${tok(h)}', 'ios', '${lang}')`);
  }
  await asService();
  check((await rows(`select 1 from public.push_tokens`)).length === 6, "members register as before");
  await as(VAL);
  for (let i = 0; i < 10; i++) await db.exec(`select public.push_register('${tok("val", i)}', 'android', 'en')`);
  await asService();
  /* registered one after another: val0 the oldest */
  await db.exec(`update public.push_tokens set updated_at = now() - (20 - substring(token from 'val([0-9]+)')::int) * interval '1 minute' where user_id = '${VAL}'`);
  await as(VAL);
  await db.exec(`select public.push_register('${tok("val", 10)}', 'android', 'en')`);
  await asService();
  const val = (await rows(`select token from public.push_tokens where user_id = '${VAL}'`)).map((r) => r.token);
  check(val.length === 10 && !val.includes(tok("val", 0)) && val.includes(tok("val", 10)), "ten phones at most: the oldest makes room", JSON.stringify(val));
  await as(VAL);
  await db.exec(`select public.push_register('${tok("val", 5)}', 'android', 'en')`);
  await asService();
  check((await rows(`select 1 from public.push_tokens where user_id = '${VAL}'`)).length === 10, "the same phone again takes no extra place");
  /* a guest that had a phone before this file loses it when the file runs */
  await db.exec(`insert into public.push_tokens (token, user_id, platform) values ('${tok("old-guest")}', '${GUS}', 'ios')`);
  await db.exec(await read("../sql/130_push_recipients.sql"));
  await db.exec(await read("../sql/131_alignment_joins.sql"));
  for (const f of ["132_alignment_fixes_people", "133_alignment_fixes_safety", "134_alignment_close", "135_alignment_owner_calls"]) await db.exec(await read(`../sql/${f}.sql`));
  check((await rows(`select 1 from public.push_tokens where user_id = '${GUS}'`)).length === 0, "an old guest phone is dropped");
}

console.log("\n— one sieve for every way in —");
{
  await asService();
  check((await one(`select to_regprocedure('public.push_enqueue(uuid, text, text, jsonb)') is not null as ok`)).ok, "the old four-argument call is still there by name");
  const q = (u, k, actor = null) => db.exec(`select public.push_enqueue('${u}', 'staff', '${k}', '{"n":"1","url":"/panel"}'::jsonb${actor ? `, '${actor}'::uuid, null::bigint` : ""})`);
  await q(ADA, "s:1");
  check((await outbox(ADA, "staff")).length === 1, "an ordinary member is reached");
  await ban(ZED, true);
  await q(ZED, "s:2");
  check((await outbox(ZED)).length === 0, "a closed account is not (the four-argument callers too)");
  await ban(ZED, false);
  await q(GUS, "s:3");
  check((await outbox(GUS)).length === 0, "nor a guest");
  await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${ADA}', '${TOBI}')`);
  await q(TOBI, "s:4", ADA);
  await q(ADA, "s:5", TOBI);
  check((await outbox(TOBI, "staff")).length === 0 && !(await outbox(ADA, "staff")).some((o) => o.key === "s:5"), "nothing crosses a block, either way");
  await db.exec(`delete from public.blocks`);
  await q(TOBI, "s:6", ADA);
  check((await outbox(TOBI, "staff")).length === 1 && (await outbox(TOBI, "staff"))[0].actor_id === ADA, "once lifted it goes, and the row knows who caused it");
  await ban(LENA, true);
  await q(TOBI, "s:7", LENA);
  check(!(await outbox(TOBI, "staff")).some((o) => o.key === "s:7"), "a closed account causes no push");
  await ban(LENA, false);
  await db.exec(`insert into public.profile_settings (user_id, push_enabled) values ('${UMA}', false)
    on conflict (user_id) do update set push_enabled = false`);
  await q(UMA, "s:8");
  check((await outbox(UMA)).length === 0, "the one switch off: nothing");
  await as(UMA);
  check(!(await fails(`update public.profile_settings set push_enabled = true where user_id = '${UMA}'`)), "she turns it on herself");
  await asService();
  await q(UMA, "s:9");
  check((await outbox(UMA)).length === 1, "on: it goes");
  await db.exec(`delete from public.push_outbox`);
}

console.log("\n— the name —");
{
  await asService();
  await friends(ADA, TOBI);
  const name = async (v, a) => (await one(`select public.push_name('${v}'::uuid, '${a}'::uuid) as n`)).n;
  check((await name(TOBI, ADA)) === "Ada", "a friend: the display name");
  check((await name(UMA, KAI)) === null, "a stranger who is not findable: no name");
  check((await name(UMA, ADA)) === "Ada", "a stranger who is findable: the name");
  await db.exec(`insert into public.friendships (requester_id, addressee_id) values ('${KAI}', '${UMA}')`);
  check((await name(UMA, KAI)) === "Kai", "a request pending between them: the name, as the request list shows it");
  await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${TOBI}', '${ADA}')`);
  check((await name(TOBI, ADA)) === null && (await name(ADA, TOBI)) === null, "across a block: none, either way");
  await db.exec(`delete from public.blocks`);
  await ban(ADA, true);
  check((await name(TOBI, ADA)) === null, "a closed account: none");
  await ban(ADA, false);
  await db.exec(`update public.profiles set display_name = null where id = '${TOBI}'`);
  check((await name(ADA, TOBI)) === "tobi", "no display name: the handle");
  await db.exec(`update public.profiles set display_name = 'Tobi' where id = '${TOBI}'`);
  const clean = async (s) => (await one(`select public.push_clean_name(${s}) as n`)).n;
  check((await clean(`E'\\u202Eada\\u202C'`)) === "ada", "direction marks go");
  check((await clean(`E'two\\nlines'`)) === "two lines", "a line break becomes a space");
  check((await clean(`E'\\u200B\\u200D\\uFEFF '`)) === null, "a name of invisible letters is no name");
  const long = await clean(`repeat('ş', 100)`);
  check(Buffer.byteLength(long) <= 150 && long.length === 75, "at most 150 bytes", String(long.length));
  check((await one(`select public.push_name('${ADA}'::uuid) as n`)).n === "Ada", "the one-argument name: the display name first now");
  check((await rows(`select 1 from pg_proc where proname = 'push_name' and pg_get_function_identity_arguments(oid) = 'p_user uuid'`)).length === 1,
        "and it keeps its signature for its callers");
}

/* the push service, faked: what would go to Expo is kept in net.sent */
await asService();
await db.exec(`
  create schema net;
  create table net._http_response (id bigint primary key, status_code int, content text);
  create table net.sent (id bigserial primary key, url text, body jsonb);
  create function net.http_post(url text, body jsonb, headers jsonb) returns bigint
  language plpgsql as $$ declare i bigint; begin
    insert into net.sent (url, body) values (url, body) returning id into i; return i;
  end $$;
`);
const flush = async (u) => {
  await asService();
  await db.exec(`select public.push_send(id) from public.push_outbox where user_id = '${u}' and sent_at is null`);
};
const sent = async (u) => {
  await asService();
  const tokens = (await rows(`select token from public.push_tokens where user_id = '${u}'`)).map((r) => r.token);
  return (await rows(`select body from net.sent order by id`)).flatMap((r) => r.body).filter((m) => tokens.includes(m.to));
};
const hold = async (on) => { await asService(); await db.exec(`alter table public.push_outbox ${on ? "disable" : "enable"} trigger push_outbox_deliver`); };
const clear = async () => { await asService(); await db.exec(`delete from net.sent; delete from public.push_outbox;`); };

console.log("\n— the name is read when the push goes —");
{
  await clear();
  await hold(true);   /* quiet hours: the row waits */
  await db.exec(`insert into public.friendships (requester_id, addressee_id) values ('${LENA}', '${TOBI}')`);
  await db.exec(`update public.profiles set display_name = 'Lena Neu' where id = '${LENA}'`);
  await hold(false);
  await flush(TOBI);
  const m = (await sent(TOBI)).find((x) => x.data.kind === "friend_request");
  check(m && m.body === "Lena Neu wants to add you", "a name changed while the push waited: the new one", JSON.stringify(m));
  check(m && JSON.stringify(Object.keys(m.data).sort()) === JSON.stringify(["kind", "url"]) && m.data.url === `/friend/${LENA}`,
        "the payload carries the way in and the kind, nothing else", JSON.stringify(m && m.data));

  await clear();
  await hold(true);
  const c = (await one(`insert into public.comments (event_id, author_id, body) values ('${night.id}', '${UMA}', 'uma asks') returning id`)).id;
  await db.exec(`insert into public.comments (event_id, parent_id, author_id, body) values ('${night.id}', '${c}', '${KAI}', 'kai answers')`);
  /* the request between them is taken back while the push waits: his name is no longer hers to see */
  await db.exec(`delete from public.friendships where requester_id = '${KAI}' and addressee_id = '${UMA}'`);
  await hold(false);
  await flush(UMA);
  const r = (await sent(UMA)).find((x) => x.data.kind === "reply");
  check(r && r.title === "biri cevap verdi" && !/kai/i.test(JSON.stringify(r)), "a sender the reader may not see: 'someone', in her language (tr)", JSON.stringify(r));
  check(r && !JSON.stringify(r).includes("kai answers"), "and never the words");

  await clear();
  await hold(true);
  await db.exec(`insert into public.friendships (requester_id, addressee_id) values ('${ZED}', '${ADA}')`);
  await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${ADA}', '${ZED}')`);
  await hold(false);
  await flush(ADA);
  check((await sent(ADA)).length === 0, "blocked while it waited: it does not go");
  check((await outbox(ADA, "friend_request"))[0].sent_at !== null, "and is not tried again");
  await db.exec(`delete from public.blocks`);

  await clear();
  await hold(true);
  await db.exec(`select public.push_enqueue('${TOBI}', 'friend_accepted', 'acc:x', '{"url":"/x"}'::jsonb, '${ADA}'::uuid, null::bigint)`);
  await ban(TOBI, true);
  await hold(false);
  await flush(TOBI);
  check((await sent(TOBI)).length === 0, "closed while it waited: it does not go");
  await ban(TOBI, false);
}

console.log("\n— no words of a member on a lock screen —");
{
  await clear();
  const s = (await one(`insert into public.sparks (host_id, kind, title, starts_at) values ('${ADA}', 'grill', 'our secret roof', now() + interval '2 days') returning id`)).id;
  await db.exec(`insert into public.spark_invites (spark_id, user_id) values ('${s}', '${TOBI}')`);
  await flush(TOBI);
  const m = (await sent(TOBI)).find((x) => x.data.kind === "spark");
  check(m && m.title === "Ada is starting something" && /^grill · /.test(m.body), "a spark: who, what kind, when", JSON.stringify(m));
  check(m && !JSON.stringify(m).includes("secret"), "not its title");
  await db.exec(`update public.spark_invites set answer = 'in' where spark_id = '${s}' and user_id = '${TOBI}'`);
  await flush(ADA);
  const i = (await sent(ADA)).find((x) => x.data.kind === "spark_in");
  check(i && i.title === "Tobi is in" && i.body === "your spark · grill" && !JSON.stringify(i).includes("secret"), "the host hears who is in, not the title", JSON.stringify(i));
  for (const kind of ["spark", "spark_in", "spark_off", "spark_changed"]) {
    for (const lang of ["en", "de", "tr"]) {
      const t = await one(`select * from public.push_text('${kind}', '${lang}', '{"name":"Ada","title":"our secret roof","what":"grill","when":"fri 20:00"}'::jsonb)`);
      check(!/secret/.test(t.title + t.body) && t.title.length > 0 && !/[{}]/.test(t.title + t.body), `${kind} · ${lang}: no title, no braces`, JSON.stringify(t));
    }
  }
  const v = await one(`select * from public.push_text('venue', 'en', '{"venue":"Room One","line":"doors at ten"}'::jsonb)`);
  check(v.title === "Room One" && v.body === "doors at ten", "the line of a venue stays the one exception");
  const g = await one(`select * from public.push_text('no_such_kind', 'de', '{}'::jsonb)`);
  check(g.title === "afterhours" && g.body === "etwas neues für dich", "a kind with no words: something plain, not an empty push");

  await clear();
  await db.exec(`select public.push_enqueue('${TOBI}', 'venue', 'v:1', jsonb_build_object('venue', repeat('v', 400), 'line', repeat('l', 400), 'url', '//evil.example'))`);
  await flush(TOBI);
  const w = (await sent(TOBI))[0];
  check(w && w.title.length === 150 && w.body.length === 300, "title and body are cut (150, 300)");
  check(w && w.data.url === "/", "a way in that is not a path of the app becomes the home screen");
}

console.log("\n— one buzz until it is read —");
{
  await clear();
  await asService();
  const t = (await one(`insert into public.dm_threads (a, b) values (least('${ADA}'::uuid, '${TOBI}'::uuid), greatest('${ADA}'::uuid, '${TOBI}'::uuid)) returning id`)).id;
  await as(ADA);
  const m1 = (await one(`select public.dm_send('${t}', 'one') as id`)).id;
  await db.exec(`select public.dm_send('${t}', 'two')`);
  await db.exec(`select public.dm_send('${t}', 'three')`);
  let o = await outbox(TOBI, "dm");
  check(o.length === 1 && o[0].actor_id === ADA, "three messages, one push, from the other side of the thread", JSON.stringify(o.map((x) => x.key)));
  await flush(TOBI);
  const d = (await sent(TOBI)).find((x) => x.data.kind === "dm");
  check(d && d.title === "Ada" && d.body === "a new message", "the name and a fixed sentence");
  await as(TOBI);
  await db.exec(`select public.dm_seen('${t}', ${m1} + 2)`);
  await as(ADA);
  await db.exec(`select public.dm_send('${t}', 'four')`);
  o = await outbox(TOBI, "dm");
  check(o.length === 2, "read: the next one buzzes again");
  await as(ADA);
  await db.exec(`select public.dm_send('${t}', 'five')`);
  check((await outbox(TOBI, "dm")).length === 2, "and then waits again");
  await as(TOBI);
  await db.exec(`select public.dm_send('${t}', 'back')`);
  check((await outbox(ADA, "dm")).length === 1, "the other way: its own run");

  await clear();
  const c = (await one(`insert into public.comments (event_id, author_id, body) values ('${night.id}', '${ADA}', 'q') returning id`)).id;
  for (const who of [TOBI, LENA, TOBI]) {
    await db.exec(`insert into public.comments (event_id, parent_id, author_id, body) values ('${night.id}', '${c}', '${who}', 'a')`);
  }
  check((await outbox(ADA, "reply")).length === 1, "three replies, one push");
}

console.log("\n— the wave asks along the whole chain —");
{
  await clear();
  await db.exec(`delete from public.friendships`);
  await friends(ADA, TOBI);
  await friends(TOBI, UMA);
  await db.exec(`update public.profiles set city_id = '${night.city_id}' where id = '${UMA}'`);
  const keep = async () => {
    await db.exec(`delete from public.swipes where user_id = '${ADA}' and event_id = '${night.id}'`);
    await db.exec(`insert into public.swipes (user_id, event_id, direction) values ('${ADA}', '${night.id}', 'right')`);
    return (await outbox(UMA, "wave")).length;
  };
  check((await keep()) === 1, "a friend of a friend in the city hears of it");
  await flush(UMA);
  const w = (await sent(UMA)).find((x) => x.data.kind === "wave");
  check(w && w.body.includes("Tobi") && !w.body.includes("Ada") && !JSON.stringify(w.data).includes(TOBI), "through tobi, ada unnamed, no id in the payload", JSON.stringify(w));
  await clear();
  await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${UMA}', '${ADA}')`);
  check((await keep()) === 0, "she blocked the one who kept it: nothing (it was not asked before)");
  await db.exec(`delete from public.blocks`);
  await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${ADA}', '${UMA}')`);
  check((await keep()) === 0, "the one who kept it blocked her: nothing");
  await db.exec(`delete from public.blocks`);
  await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${TOBI}', '${UMA}')`);
  check((await keep()) === 0, "a block in the middle of the chain: nothing");
  await db.exec(`delete from public.blocks`);
}

console.log("\n— a broken push breaks nothing else —");
{
  await clear();
  await db.exec(`create function public.p7_boom() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$;
                 create trigger p7_boom before insert on public.push_outbox for each row execute function public.p7_boom();`);
  check(!(await fails(`select public.push_enqueue('${ADA}', 'staff', 'b:1', '{}'::jsonb)`)), "push_enqueue swallows its own failure");
  check(!(await fails(`insert into public.friendships (requester_id, addressee_id) values ('${LENA}', '${ADA}')`)), "a request goes through");
  check(!(await fails(`insert into public.swipes (user_id, event_id, direction) values ('${TOBI}', '${night.id}', 'right')`)), "a keep goes through");
  const t = (await one(`select id from public.dm_threads limit 1`)).id;
  await as(ADA);
  check(!(await fails(`select public.dm_send('${t}', 'still here')`)), "a message goes through");
  await asService();
  await db.exec(`drop trigger p7_boom on public.push_outbox; drop function public.p7_boom();`);
  check((await rows(`select 1 from public.dm_messages where body = 'still here'`)).length === 1, "and is there");
}

console.log("\n— a person who leaves takes their pushes —");
{
  await clear();
  await friends(LENA, TOBI);
  await db.exec(`select public.push_enqueue('${TOBI}', 'friend_request', 'old:${LENA}', jsonb_build_object('name', 'Lena', 'url', '/friend/${LENA}'))`);
  await db.exec(`insert into public.swipes (user_id, event_id, direction) values ('${TOBI}', '${night.id}', 'right') on conflict do nothing`);
  await db.exec(`delete from public.swipes where user_id = '${LENA}'`);
  await db.exec(`insert into public.swipes (user_id, event_id, direction) values ('${LENA}', '${night.id}', 'right')`);
  check((await outbox(TOBI)).length >= 2, "tobi has pushes from and about lena");
  await as(LENA);
  await db.exec(`select set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr}', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, false); select public.delete_account()`);
  await asService();
  check((await rows(`select 1 from public.push_outbox where actor_id = '${LENA}' or key like '%${LENA}%' or data::text like '%${LENA}%'`)).length === 0,
        "none is left, however it was written");
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
