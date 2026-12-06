/* afterhours — sign out everywhere takes every phone off the push list (136)
   Loads the chain as the setup has it (00…135), then 136, and asks:
     before 136: signing out on one phone leaves the other phone of the person on the list
     push_unregister_all: a person with two phones keeps none; whoever else is on the list
       stays; it takes no name, so nobody can name someone else; signed out it is refused;
       a closed account may still call it (signing out stays open); a guest removes nothing
     the one-phone sign-out of 26 is unchanged; 136 pastes twice */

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
await db.exec(await read("../test/supabase-shim.sql"));
await db.exec(`do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;`);
/* the setup up to 136 (once it carries 136, the rest is held back, so the gap shows first) */
const setup = await read("../sql/setup-1-structure.sql");
const at = setup.search(/^--  .*\(136_push_sign_out_everywhere\.sql\)\s*$/m);
await db.exec(at < 0 ? setup : setup.slice(0, at));

const id = (c) => `${c.repeat(8)}-1361-1361-1361-136113611361`;
const [ADA, LENA, TOBI, GUS] = ["a", "b", "c", "d"].map(id);
const as = (u, guest = false) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${u}"${guest ? ',"is_anonymous":true' : ""}}';`);
const asAnon = () => db.exec(`set role anon; set request.jwt.claims = '';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const one = async (sql) => (await db.query(sql)).rows[0];
const tok = (h) => `ExponentPushToken[${h}]`;
const phones = async (u) => { await asService(); return (await db.query(`select token from public.push_tokens where user_id = '${u}' order by token`)).rows.map((r) => r.token); };

await asService();
for (const [u, h, guest] of [[ADA, "ada"], [LENA, "lena"], [TOBI, "tobi"], [GUS, "gus", true]]) {
  await db.exec(`insert into auth.users (id, email, is_anonymous) values ('${u}', ${guest ? "null" : `'${h}@x'`}, ${guest ? "true" : "false"})`);
  if (!guest) await db.exec(`update public.profiles set handle = '${h}' where id = '${u}'`);
}
const register = async (u, h) => { await as(u); await db.exec(`select public.push_register('${tok(h)}', 'ios', 'en')`); };

console.log("\n— before 136 —");
{
  await register(ADA, "ada-phone");
  await register(ADA, "ada-lost");
  await as(ADA);
  await db.exec(`select public.push_unregister('${tok("ada-phone")}')`);
  check(JSON.stringify(await phones(ADA)) === JSON.stringify([tok("ada-lost")]),
        "signing out on one phone leaves the other phone of the person on the list (the gap)", JSON.stringify(await phones(ADA)));
  check(await db.query(`select to_regprocedure('public.push_unregister_all()') as f`).then((r) => r.rows[0].f === null), "and there is no call for every phone yet");
}

await db.exec(await read("../sql/136_push_sign_out_everywhere.sql"));
/* a second run must not trip over the first */
await db.exec(await read("../sql/136_push_sign_out_everywhere.sql"));

console.log("\n— every phone of the person —");
{
  await register(ADA, "ada-phone");
  await register(LENA, "lena-phone");
  await register(TOBI, "tobi-phone");
  check((await phones(ADA)).length === 2, "ada has two phones on the list");
  await as(ADA);
  const n = (await one(`select public.push_unregister_all() as n`)).n;
  check(n === 2, "the call says how many phones left", String(n));
  check((await phones(ADA)).length === 0, "signed out everywhere, no phone of ada is left on the list");
  check(JSON.stringify(await phones(LENA)) === JSON.stringify([tok("lena-phone")]) && (await phones(TOBI)).length === 1,
        "the phones of everyone else stay");
  await as(ADA);
  check((await one(`select public.push_unregister_all() as n`)).n === 0, "a second call finds nothing and does not fail");
}

console.log("\n— nobody else's phones —");
{
  await as(ADA);
  check(Boolean(await fails(`select public.push_unregister_all('${LENA}')`)), "the call takes no name: lena cannot be named");
  await as(ADA);
  check(Boolean(await fails(`delete from public.push_tokens where user_id = '${LENA}'`)), "nor can ada reach lena's row by the table");
  check((await phones(LENA)).length === 1, "lena's phone is still there");
  await asAnon();
  check(Boolean(await fails(`select public.push_unregister_all()`)), "signed out, the call is refused");
  await asService();
  check((await one(`select has_function_privilege('anon', 'public.push_unregister_all()', 'execute') as k`)).k === false,
        "anon holds no grant on it");
  check((await one(`select has_function_privilege('authenticated', 'public.push_unregister_all()', 'execute') as k`)).k === true,
        "a signed-in session does");
  check((await one(`select p.prosecdef and 'search_path=public' = any (p.proconfig) as k from pg_proc p where p.oid = 'public.push_unregister_all()'::regprocedure`)).k === true,
        "security definer with its search path set");
}

console.log("\n— a closed account, a guest —");
{
  await asService();
  await db.exec(`select set_config('afterhours.ban', 'on', false);
    update public.profiles set banned_at = now() where id = '${TOBI}';
    select set_config('afterhours.ban', '', false);`);
  await as(TOBI);
  check(Boolean(await fails(`select public.push_register('${tok("tobi-new")}', 'ios', 'en')`)), "a closed account registers no new phone");
  const n = await one(`select public.push_unregister_all() as n`);
  check(n.n === 1 && (await phones(TOBI)).length === 0, "but it may still sign out everywhere and leave the list");
  await as(GUS, true);
  check((await one(`select public.push_unregister_all() as n`)).n === 0, "a guest holds no phone; the call removes nothing");
  check((await phones(LENA)).length === 1, "lena's phone is still there after all of it");
}

console.log("\n— one phone, as before —");
{
  await register(ADA, "ada-phone");
  await register(ADA, "ada-tablet");
  await as(ADA);
  check((await one(`select public.push_unregister('${tok("ada-phone")}') as k`)).k === true, "push_unregister takes this phone off");
  check(JSON.stringify(await phones(ADA)) === JSON.stringify([tok("ada-tablet")]), "and only this phone");
  await as(LENA);
  check((await one(`select public.push_unregister('${tok("ada-tablet")}') as k`)).k === false && (await phones(ADA)).length === 1,
        "nobody takes off a phone of someone else by its token");
}

/* An ended session registers no phone (D1-01). The test copy of Supabase (supabase-shim.sql)
   has no auth.sessions; this test lays a two-column one, as much of it as push_register
   reads. A session id rides in the token's claims (session_id), as Supabase signs it. */
console.log("\n— an ended session —");
{
  const S = (n) => `5e55${String(n).padStart(4, "0")}-1361-1361-1361-136113611361`;
  const asIn = (u, sid) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${u}","session_id":"${sid}"}';`);
  await asService();
  await db.exec(`delete from public.push_tokens where user_id = '${ADA}'`);
  await as(ADA);
  check((await one(`select public.push_register('${tok("ada-nosessions")}', 'ios', 'en') as k`)).k === true,
        "without an auth.sessions table nothing new is asked");
  await asService();
  await db.exec(`delete from public.push_tokens where user_id = '${ADA}'`);
  await db.exec(`create table if not exists auth.sessions (id uuid primary key, user_id uuid not null)`);
  await db.exec(`insert into auth.sessions (id, user_id) values ('${S(1)}', '${ADA}'), ('${S(2)}', '${ADA}'), ('${S(9)}', '${LENA}')`);
  await asIn(ADA, S(2));
  check((await one(`select public.push_register('${tok("ada-lost")}', 'ios', 'en') as k`)).k === true, "a live session registers its phone");
  await asIn(ADA, S(1));
  await db.exec(`select public.push_register('${tok("ada-phone")}', 'ios', 'en')`);
  check((await phones(ADA)).length === 2, "ada has two phones, each on its own session");
  /* sign out everywhere: the call, then Supabase ends every session of ada */
  await asIn(ADA, S(1));
  await db.exec(`select public.push_unregister_all()`);
  await asService();
  await db.exec(`delete from auth.sessions where user_id = '${ADA}'`);
  /* the lost phone opens the app within the hour: its token still says ada, session 2 */
  await asIn(ADA, S(2));
  const back = await fails(`select public.push_register('${tok("ada-lost")}', 'ios', 'en')`);
  check(back === null, "the ended session gets no error (an app of any age goes on)", back);
  await asIn(ADA, S(2));
  check((await one(`select public.push_register('${tok("ada-lost")}', 'ios', 'en') as k`)).k === false, "it is told false");
  check((await phones(ADA)).length === 0, "and the lost phone does not come back on the list");
  await asIn(ADA, S(9));
  check((await one(`select public.push_register('${tok("ada-lost")}', 'ios', 'en') as k`)).k === false && (await phones(ADA)).length === 0,
        "a session id of someone else counts as no session");
  await asService();
  await db.exec(`insert into auth.sessions (id, user_id) values ('${S(3)}', '${ADA}')`);
  await asIn(ADA, S(3));
  check((await one(`select public.push_register('${tok("ada-phone")}', 'ios', 'en') as k`)).k === true && (await phones(ADA)).length === 1,
        "signed in again, the phone registers as before");
  await asIn(GUS, S(3));
  await db.exec(`set request.jwt.claims = '{"sub":"${GUS}","is_anonymous":true,"session_id":"${S(3)}"}'`);
  check(/sign up first/.test(await fails(`select public.push_register('${tok("gus")}', 'ios', 'en')`) ?? ""), "a guest is still refused in the words of 130");
  await asAnon();
  check(/not signed in|permission denied/.test(await fails(`select public.push_register('${tok("anon")}', 'ios', 'en')`) ?? ""), "signed out, still refused");
  await asService();
  check((await one(`select has_function_privilege('anon', 'public.push_register(text, text, text, text)', 'execute') as a,
                           has_function_privilege('authenticated', 'public.push_register(text, text, text, text)', 'execute') as m`))
          .a === false, "push_register keeps its grants: no anon");
  check(JSON.stringify(await phones(LENA)) === JSON.stringify([tok("lena-phone")]), "lena's phone is still there");
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
