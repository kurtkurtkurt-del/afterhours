/* afterhours — the door, built and shut (138)
   One switch on the server, off; one answer to "is this person let in". The door off,
   everybody is let in (a new account too) and assert_admitted answers exactly as
   assert_member does, person by person. The door on, an account born at the door is not
   let in, a member who was there still is, the staff is; a guest, a stranger and a
   deleted id never are, and a closed account is refused by the gate. Nobody writes their
   own host_status or host_id, not even through a definer; no browser role reads or flips
   the switch. Each lock is then broken on purpose and the probe that watches it turns
   red (the red proof), and the lock is put back.

     node test/admission-door.test.mjs   */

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
/* as loose as live (G2-03): whatever 138 makes is handed to the browser roles first, so a
   "cannot" below holds because 138 takes it back, not because nothing was ever granted */
await db.exec(`
  alter default privileges in schema public grant all on tables    to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;`);

const [ADA, LENA, DAN, GUEST, GONE, TOBI, NEW1, NEW2, NEW3, NEWG, HOST, HOSTED, BORN] = [
  "aaaaaaaa-1111-1111-1111-111111111111", "bbbbbbbb-2222-2222-2222-222222222222",
  "cccccccc-3333-3333-3333-333333333333", "dddddddd-4444-4444-4444-444444444444",
  "eeeeeeee-5555-5555-5555-555555555555", "ffffffff-6666-6666-6666-666666666666",
  "11111111-7777-7777-7777-777777777777", "22222222-8888-8888-8888-888888888888",
  "33333333-9999-9999-9999-999999999999", "44444444-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  "55555555-bbbb-bbbb-bbbb-bbbbbbbbbbbb", "66666666-cccc-cccc-cccc-cccccccccccc",
  "77777777-dddd-dddd-dddd-dddddddddddd"];
const NOBODY = "99999999-0000-0000-0000-000000000000";
const as = (id) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${id}"}';`);
const asGuest = (id) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${id}","is_anonymous":true}';`);
const asAnon = () => db.exec(`set role anon; set request.jwt.claims = '';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const fresh = `select set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr}', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, false);`;
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const one = async (sql) => (await db.query(sql)).rows[0];
const rows = async (sql) => (await db.query(sql)).rows;
const hostOf = async (id) => { await asService(); return one(`select host_status, host_id from public.profiles where id = '${id}'`); };
const admitted = async (id) => { await asService(); return (await one(`select public.is_admitted(${id ? `'${id}'` : "null"}) as a`)).a; };
const door = async (on) => { await asService(); await db.exec(`update public.door_settings set door_on = ${on}, set_at = now() where one`); };

/* the members there are before 138: one waits PENDING (the update of S4 lets them in),
   one guest, one closed, one admin, one who will delete their account */
await asService();
await db.exec(`insert into auth.users (id, email) values ('${ADA}','ada@x'),('${LENA}','lena@x'),('${DAN}','dan@x'),('${GONE}','gone@x'),('${TOBI}','tobi@x'),('${HOST}','host@x');
  insert into auth.users (id, is_anonymous) values ('${GUEST}', true);
  update public.profiles set handle = 'ada' where id = '${ADA}';
  update public.profiles set handle = 'lena', is_admin = true, account_type = 'admin' where id = '${LENA}';
  update public.profiles set handle = 'dan' where id = '${DAN}';
  update public.profiles set handle = 'tobi', host_status = 'PENDING' where id = '${TOBI}';
  update public.profiles set handle = 'host' where id = '${HOST}';`);
await as(LENA);
await db.exec(`select public.staff_ban('${DAN}', 'spam')`);
await as(GONE);
await db.exec(`${fresh} select public.delete_account()`);
await asService();

/* a definer path with a session, as a function of another packet would be; and the gate
   as 1.4 will call it, from inside a definer */
await db.exec(`
  create or replace function public.test_set_host(p uuid, s text, h uuid) returns void language sql security definer set search_path = public as $$
    update public.profiles set host_status = s, host_id = h where id = p $$;
  create or replace function public.test_admit(p uuid, h uuid, named uuid default null) returns void language plpgsql security definer set search_path = public as $$
  begin
    perform set_config('afterhours.admit', coalesce(named, p)::text, true);
    update public.profiles set host_status = 'APPROVED', host_id = h where id = p;
  end $$;
  create or replace function public.test_gate(which text) returns uuid language plpgsql security definer set search_path = public as $$
  begin
    if which = 'member' then return public.assert_member(); end if;
    return public.assert_admitted();
  end $$;
  grant execute on function public.test_set_host(uuid, text, uuid) to anon, authenticated;
  grant execute on function public.test_admit(uuid, uuid, uuid) to anon, authenticated;
  grant execute on function public.test_gate(text) to anon, authenticated;`);
const gate = async (which) => { try { return "ok " + (await one(`select public.test_gate('${which}') as u`)).u; } catch (e) { return "refused: " + e.message; } };

console.log("\n— the file runs, and runs again —");
{
  const sql = await read("../sql/138_admission_door.sql");
  /* the first meeting of 138 with a database is when the switch does not exist yet; once
     the setup carries 138, take the switch away so the S4 update is still tried here */
  await db.exec(`drop table if exists public.door_settings`);
  check(!(await fails(sql)), "138 runs on a live-like database (00…135)");
  check((await hostOf(TOBI)).host_status === "APPROVED" && (await hostOf(TOBI)).host_id === null,
    "a member there before (S4) is let in, with no host", JSON.stringify(await hostOf(TOBI)));
  check((await hostOf(GUEST)).host_status === "APPROVED", "a guest row is not written (the session itself is refused when the door is on)");
  const d = await rows(`select one, door_on from public.door_settings`);
  check(d.length === 1 && d[0].door_on === false, "one switch row, and the door is off", JSON.stringify(d));
  await db.exec(`update public.profiles set host_status = 'NONE' where id = '${TOBI}'`);
  check(!(await fails(sql)), "and a second time");
  check((await hostOf(TOBI)).host_status === "NONE", "which lets nobody in: the update of S4 runs only the first time");
  check((await rows(`select 1 from public.door_settings`)).length === 1 && (await one(`select door_on from public.door_settings`)).door_on === false,
    "and keeps one row, off");
  await db.exec(`update public.profiles set host_status = 'APPROVED' where id = '${TOBI}'`);
  const col = await one(`select column_default from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'host_status'`);
  check(/APPROVED/.test(col.column_default), "the column default stays APPROVED", col.column_default);
}

const PEOPLE = { ada: ADA, lena: LENA, dan: DAN, guest: GUEST, gone: GONE, tobi: TOBI };
const become = async (who) => (who === "anon" ? asAnon() : who === "guest" ? asGuest(GUEST) : as(PEOPLE[who]));

console.log("\n— the door off: everybody is let in, and the gate is assert_member —");
{
  await db.exec(`insert into auth.users (id, email) values ('${NEW1}', 'new1@x')`);
  check((await hostOf(NEW1)).host_status === "APPROVED", "a new account is born APPROVED, as today");
  for (const id of [ADA, LENA, DAN, GUEST, TOBI, NEW1]) check(await admitted(id) === true, `is_admitted: ${Object.entries(PEOPLE).find(([, v]) => v === id)?.[0] ?? "the new account"} yes`);
  await asService();
  await db.exec(`update public.profiles set host_status = 'NONE' where id = '${TOBI}'`);
  check(await admitted(TOBI) === true, "a NONE account too (the question is not asked)");
  check(await admitted(GONE) === false, "a deleted id is nobody");
  check(await admitted(null) === false, "no id is nobody");
  for (const who of ["ada", "lena", "dan", "guest", "gone", "tobi", "anon"]) {
    await become(who);
    const m = await gate("member"), a = await gate("admitted");
    check(m === a, `assert_admitted answers ${who} as assert_member does`, `${m} | ${a}`);
  }
  await asService();
  await db.exec(`update public.profiles set host_status = 'APPROVED' where id = '${TOBI}'`);
}

console.log("\n— the switch is the server’s —");
{
  for (const who of ["ada", "lena", "guest", "anon"]) {
    await become(who);
    check(Boolean(await fails(`update public.door_settings set door_on = true`)), `${who} cannot flip it`);
    check(Boolean(await fails(`insert into public.door_settings (one, door_on) values (true, true) on conflict (one) do update set door_on = true`)), `${who} cannot write it another way`);
    check(Boolean(await fails(`delete from public.door_settings`)), `${who} cannot delete it`);
    check(Boolean(await fails(`select * from public.door_settings`)), `${who} cannot read it`);
    check(Boolean(await fails(`select public.door_on()`)), `${who} cannot ask it`);
    check(Boolean(await fails(`select public.is_admitted('${ADA}')`)), `${who} cannot ask whether someone is let in`);
    check(Boolean(await fails(`select public.assert_admitted()`)), `${who} cannot call the gate itself (definers do)`);
  }
  await asService();
  check((await one(`select door_on from public.door_settings`)).door_on === false, "and the door is still off");
  const fns = ["door_on()", "is_admitted(uuid)", "assert_admitted()", "admission_at_birth()", "guard_admission()"];
  const open = [];
  for (const f of fns) for (const r of ["anon", "authenticated", "public"]) {
    if ((await one(`select has_function_privilege('${r}', 'public.${f}', 'execute') as x`)).x) open.push(`${r}: ${f}`);
  }
  check(open.length === 0, "no browser role may run any function of 138", open.join(", "));
  const t = await one(`select relrowsecurity as rls, has_table_privilege('authenticated', 'public.door_settings', 'select, insert, update, delete') as auth,
                              has_table_privilege('anon', 'public.door_settings', 'select, insert, update, delete') as anon
                         from pg_class where oid = 'public.door_settings'::regclass`);
  check(t.rls && !t.auth && !t.anon, "the table has row security on and no browser grant", JSON.stringify(t));
}

console.log("\n— nobody lets themself in —");
{
  for (const [who, me] of [["ada", ADA], ["lena", LENA], ["tobi", TOBI]]) {
    await as(me);
    check(Boolean(await fails(`update public.profiles set host_status = 'NONE' where id = '${me}'`)), `${who} cannot write their host_status`);
    check(Boolean(await fails(`update public.profiles set host_id = '${HOST}' where id = '${me}'`)), `${who} cannot write their host`);
    check(Boolean(await fails(`select host_status, host_id from public.profiles where id = '${me}'`)), `${who} cannot read the two columns straight`);
  }
  await as(LENA);
  check(Boolean(await fails(`update public.profiles set host_status = 'NONE' where id = '${ADA}'`)), "the staff cannot write another person’s either");
  await asGuest(GUEST);
  check(Boolean(await fails(`update public.profiles set host_status = 'APPROVED' where id = '${GUEST}'`)), "nor a guest their own");
  await as(TOBI);
  check(/only the server/.test((await fails(`select public.test_set_host('${TOBI}', 'APPROVED', '${HOST}')`)) ?? ""), "not even through a definer function (the host)");
  check(/only the server/.test((await fails(`select public.test_set_host('${TOBI}', 'NONE', null)`)) ?? ""), "nor the status");
  await as(ADA);
  check(/only the server/.test((await fails(`select public.test_admit('${TOBI}', '${ADA}', '${ADA}')`)) ?? ""),
    "a definer that names one person (afterhours.admit) cannot move another");
  await asService();
  const t = await hostOf(TOBI);
  check(t.host_status === "APPROVED" && t.host_id === null, "and nothing moved", JSON.stringify(t));
}

/* a request with the anon key carries no person, as the server does not either (D1-05) */
const asAnonKey = () => db.exec(`set role anon; set request.jwt.claims = '{"role":"anon"}';`);
const asServiceKey = () => db.exec(`reset role; set request.jwt.claims = '{"role":"service_role"}';`);
const anonMoves = async () => { await asService(); await db.exec(`update public.profiles set host_status = 'NONE' where id = '${NEW1}'`);
  await asAnonKey(); const e = await fails(`select public.test_set_host('${NEW1}', 'APPROVED', '${ADA}')`);
  const h = await hostOf(NEW1); await db.exec(`update public.profiles set host_status = 'APPROVED', host_id = null where id = '${NEW1}'`);
  return !e && h.host_status === "APPROVED" && h.host_id === ADA; };

console.log("\n— the anon key is not the server —");
{
  await asService();
  await db.exec(`update public.profiles set host_status = 'NONE' where id = '${NEW1}'`);   /* born in the section above */
  await asAnonKey();
  check(/only the server/.test((await fails(`select public.test_set_host('${NEW1}', 'APPROVED', '${ADA}')`)) ?? ""),
    "the anon key, through a definer open to it, cannot let anyone in");
  check(/only the server/.test((await fails(`select public.test_set_host('${NEW1}', 'NONE', '${ADA}')`)) ?? ""), "nor name a host");
  await asAnon();
  check(/only the server/.test((await fails(`select public.test_set_host('${NEW1}', 'APPROVED', null)`)) ?? ""),
    "nor the anon role with no token at all");
  await fails(`update public.profiles set host_status = 'APPROVED' where id = '${NEW1}'`);   /* refused, or no row it may see */
  check((await hostOf(NEW1)).host_status === "NONE", "nor straight on the table: the account is still where it was");
  await asServiceKey();
  check(!(await fails(`update public.profiles set host_status = 'APPROVED' where id = '${NEW1}'`)), "the service key is the server");
  check((await hostOf(NEW1)).host_status === "APPROVED", "and it moved");
  await asServiceKey();
  check((await one(`select public.server_session() as s`)).s === true, "server_session: the service key yes");
  await asService();
  check((await one(`select public.server_session() as s`)).s === true, "server_session: a direct connection (migrations, the SQL editor) yes");
  await db.exec(`set request.jwt.claims = '{"role":"authenticated"}'`);
  check((await one(`select public.server_session() as s`)).s === false, "server_session: a token of the browser no, whatever the connection");
  await asService();
  check(!(await anonMoves()), "probe: the anon key cannot move the host columns");
}

/* the browser roles hold table-wide INSERT on profiles on a live-like database; today only
   row security (no insert policy) holds it. Should a policy ever let a browser insert its
   own row, the host columns are still not its own (D1-04) */
const BIRTH = ["c0000000-0000-0000-0000-000000000001", "c0000000-0000-0000-0000-000000000002",
               "c0000000-0000-0000-0000-000000000003", "c0000000-0000-0000-0000-000000000004",
               "c0000000-0000-0000-0000-000000000005"];
let birthN = 0;
const openInsert = async () => { await asService(); await db.exec(`create policy test_insert on public.profiles for insert with check (true); grant insert on public.profiles to anon, authenticated;`); };
const shutInsert = async (had) => { await asService(); await db.exec(`drop policy test_insert on public.profiles;`);
  if (!had.auth) await db.exec(`revoke insert on public.profiles from authenticated`);
  if (!had.anon) await db.exec(`revoke insert on public.profiles from anon`); };
const browserBorn = async (on, asWho = "self") => {
  const id = BIRTH[birthN++];
  await asService();
  await db.exec(`insert into auth.users (id, email) values ('${id}', 'birth${birthN}@x'); delete from public.profiles where id = '${id}';`);
  await door(on);
  if (asWho === "anon") await asAnonKey(); else await as(id);
  const e = await fails(`insert into public.profiles (id, host_status, host_id) values ('${id}', 'APPROVED', '${ADA}')`);
  const h = await hostOf(id); await door(false);
  return { e, h };
};

console.log("\n— a browser that may insert its own row is still not born let in —");
{
  await asService();
  const had = await one(`select has_table_privilege('authenticated', 'public.profiles', 'insert') as auth, has_table_privilege('anon', 'public.profiles', 'insert') as anon`);
  await openInsert();
  let r = await browserBorn(true);
  check(!r.e && r.h.host_status === "NONE" && r.h.host_id === null,
    "the door on: a browser row sent APPROVED with a host is born NONE, with no host", JSON.stringify(r));
  r = await browserBorn(true, "anon");
  check(!r.e && r.h.host_status === "NONE" && r.h.host_id === null, "and so is one sent with the anon key", JSON.stringify(r));
  r = await browserBorn(false);
  check(!r.e && r.h.host_status === "APPROVED" && r.h.host_id === null,
    "the door off: born APPROVED as everybody is, but never with a host of its choosing", JSON.stringify(r));

  /* the red proof of it */
  await asService();
  await db.exec(`alter table public.profiles disable trigger admission_at_birth`);
  r = await browserBorn(true);
  check(r.h.host_status === "APPROVED" && r.h.host_id === ADA,
    "broken: without admission_at_birth that browser row is born let in with a made-up host, and the probe sees it", JSON.stringify(r));
  await asService();
  await db.exec(`alter table public.profiles enable trigger admission_at_birth`);
  r = await browserBorn(true);
  check(r.h.host_status === "NONE" && r.h.host_id === null, "put back: born outside again", JSON.stringify(r));
  await shutInsert(had);
  const now = await one(`select has_table_privilege('authenticated', 'public.profiles', 'insert') as auth, has_table_privilege('anon', 'public.profiles', 'insert') as anon`);
  check(now.auth === had.auth && now.anon === had.anon, "the grants are as they were");
  await asService();
  await db.exec(`delete from auth.users where id in (${BIRTH.map((b) => `'${b}'`).join(",")})`);
}

console.log("\n— the door on —");
{
  await door(true);
  check((await one(`select public.door_on() as d`)).d === true, "the server turns it on in one row");
  await db.exec(`insert into auth.users (id, email) values ('${NEW2}', 'new2@x'), ('${NEW3}', 'new3@x');
                 insert into auth.users (id, is_anonymous) values ('${NEWG}', true);`);
  const n = await hostOf(NEW2);
  check(n.host_status === "NONE" && n.host_id === null, "a new account is born at the door: NONE, no host", JSON.stringify(n));
  check(await admitted(NEW2) === false, "and is not let in");
  check(await admitted(NEWG) === false, "a guest born now is not let in");
  check(await admitted(ADA) === true, "a member who was there still is");
  check(await admitted(NEW1) === true, "and one who came while the door was off");
  check(await admitted(TOBI) === true, "and one who waited PENDING before 138 (S4)");
  check(await admitted(LENA) === true, "the staff is");
  await db.exec(`update public.profiles set host_status = 'NONE' where id = '${LENA}'`);
  check(await admitted(LENA) === true, "the staff is, whatever its row says");
  await db.exec(`update public.profiles set host_status = 'APPROVED' where id = '${LENA}'`);
  check(await admitted(GUEST) === false, "a guest from before is not, though its row says APPROVED (S1, S4)");
  check(await admitted(GONE) === false, "a deleted id is not");
  check(await admitted(NOBODY) === false, "a stranger (an id with no account) is not");
  check(await admitted(null) === false, "no id is not");
  check(await admitted(DAN) === true, "a closed account stays let in (the gate refuses it for its standing)");
  await db.exec(`update public.profiles set host_status = 'PENDING' where id = '${NEW3}'`);
  check(await admitted(NEW3) === false, "PENDING is not let in");

  await as(NEW2);
  check(/an invitation is needed/.test(await gate("admitted")), "the gate refuses the account at the door", await gate("admitted"));
  check((await gate("member")).startsWith("ok"), "while assert_member, untouched, still lets it by (1.4 is where they meet)");
  await as(ADA);
  check((await gate("admitted")) === `ok ${ADA}`, "the gate lets a member by", await gate("admitted"));
  await as(LENA);
  check((await gate("admitted")) === `ok ${LENA}`, "and the staff");
  await asGuest(GUEST);
  check(/an invitation is needed/.test(await gate("admitted")), "it refuses a guest");
  await as(DAN);
  check(/this account is closed/.test(await gate("admitted")), "a closed account");
  await as(GONE);
  check(/sign in first/.test(await gate("admitted")), "a deleted account’s old token");
  await asAnon();
  check(/sign in first/.test(await gate("admitted")), "and a stranger who is not signed in");
  await as(NOBODY);
  check(/an invitation is needed/.test(await gate("admitted")), "and a token of an id with no account", await gate("admitted"));

  await as(NEW2);
  check(Boolean(await fails(`update public.profiles set host_status = 'APPROVED' where id = '${NEW2}'`)), "the account at the door cannot let itself in");
  check(/only the server/.test((await fails(`select public.test_set_host('${NEW2}', 'APPROVED', '${ADA}')`)) ?? ""), "not through a definer either");
  check(await admitted(NEW2) === false, "and is still outside");
  await as(NEW2);
  check(Boolean(await fails(`update public.door_settings set door_on = false`)), "nor open the door for itself");

  /* how the invitation (1.2) will let a person in: a definer names that person */
  await as(NEW2);
  check(!(await fails(`select public.test_admit('${NEW2}', '${ADA}')`)), "a definer naming the person lets them in (the way of 1.2)");
  const a = await hostOf(NEW2);
  check(a.host_status === "APPROVED" && a.host_id === ADA, "with the host written", JSON.stringify(a));
  check(await admitted(NEW2) === true, "and they are let in");
  await as(NEW2);
  check(/only the server/.test((await fails(`select public.test_set_host('${NEW2}', 'APPROVED', null)`)) ?? ""), "and cannot clear their host afterwards");

  /* the server lets a person in at birth (a reviewer account, 1.9) */
  await asService();
  await db.exec(`begin; select set_config('afterhours.admit', '${BORN}', true); insert into auth.users (id, email) values ('${BORN}', 'born@x'); commit;`);
  check((await hostOf(BORN)).host_status === "APPROVED", "the server can let a person in at birth, by name");
  await asService();
  await db.exec(`update public.profiles set host_status = 'APPROVED' where id = '${NEW3}'`);
  check(await admitted(NEW3) === true, "and any time after, in SQL");
}

console.log("\n— a host who leaves —");
{
  await asService();
  await db.exec(`insert into auth.users (id, email) values ('${HOSTED}', 'hosted@x');
                 update public.profiles set host_status = 'APPROVED', host_id = '${HOST}' where id = '${HOSTED}';`);
  await as(HOST);
  const e = await fails(`${fresh} select public.delete_account()`);
  check(!e, "the host can still delete their account (the cascade of 120 is let through)", e ?? "");
  const h = await hostOf(HOSTED);
  check(h && h.host_id === null && h.host_status === "APPROVED", "the guest stays in, without a host (S10)", JSON.stringify(h));
  check(await admitted(HOSTED) === true, "and is still let in");
}

console.log("\n— the door off again: the way back is one row —");
{
  await asService();
  await db.exec(`update public.profiles set host_status = 'NONE' where id = '${NEW3}'`);
  await door(false);
  check(await admitted(NEW3) === true, "an account born at the door is let in again");
  check(await admitted(GUEST) === true, "a guest is, as today");
  await db.exec(`insert into auth.users (id, email) values ('99999999-1111-1111-1111-999999999999', 'later@x')`);
  check((await hostOf("99999999-1111-1111-1111-999999999999")).host_status === "APPROVED", "a new account is born APPROVED again");
  await as(NEW3);
  check((await gate("admitted")) === `ok ${NEW3}`, "and the gate lets it by");
  for (const who of ["ada", "lena", "dan", "guest", "gone", "anon"]) {
    await become(who);
    check((await gate("member")) === (await gate("admitted")), `${who}: the same answer as assert_member`);
  }
  await asService();
  await db.exec(`delete from public.door_settings`);
  check((await one(`select public.door_on() as d`)).d === false, "a missing row reads as off");
  await db.exec(`insert into public.door_settings (one) values (true)`);
}

/* ---------------------------------------------------------- the red proof
   each lock above is broken on purpose, the probe that watches it must see the break,
   then the lock is put back and the probe is green again */
console.log("\n— the red proof —");
{
  const browserFlips = async () => { await as(ADA); const e = await fails(`update public.door_settings set door_on = true where one`); await asService();
    const on = (await one(`select door_on from public.door_settings`)).door_on; await db.exec(`update public.door_settings set door_on = false where one`); return !e && on; };
  const selfAdmits = async () => { await asService(); await db.exec(`update public.profiles set host_status = 'NONE' where id = '${NEW3}'`);
    await as(NEW3); const e = await fails(`select public.test_set_host('${NEW3}', 'APPROVED', null)`); await asService();
    const s = (await hostOf(NEW3)).host_status; await db.exec(`update public.profiles set host_status = 'APPROVED' where id = '${NEW3}'`); return !e && s === "APPROVED"; };
  const bornIn = async (id) => { await door(true); await db.exec(`insert into auth.users (id, email) values ('${id}', '${id.slice(-4)}@x')`);
    const s = (await hostOf(id)).host_status; await door(false); return s === "APPROVED"; };
  const guestIn = async () => { await door(true); const a = await admitted(GUEST); await door(false); return a; };

  check(!(await browserFlips()), "probe: the browser cannot flip the switch");
  check(!(await selfAdmits()), "probe: a member cannot let themself in through a definer");
  check(!(await bornIn("a0000000-0000-0000-0000-000000000001")), "probe: the door on, a new account is born outside");
  check(!(await guestIn()), "probe: the door on, a guest is outside");

  await asService();
  await db.exec(`grant all on public.door_settings to authenticated; create policy test_open on public.door_settings for all using (true) with check (true);`);
  check(await browserFlips(), "broken: with a grant and a policy the browser flips it, and the probe sees it");
  await db.exec(`drop policy test_open on public.door_settings; revoke all on public.door_settings from authenticated;`);
  check(!(await browserFlips()), "put back: the browser cannot again");

  await asService();
  await db.exec(`alter table public.profiles disable trigger guard_admission`);
  check(await selfAdmits(), "broken: without guard_admission a definer lets a member in, and the probe sees it");
  await db.exec(`alter table public.profiles enable trigger guard_admission`);
  check(!(await selfAdmits()), "put back: it cannot again");

  await db.exec(`alter table public.profiles disable trigger admission_at_birth`);
  check(await bornIn("a0000000-0000-0000-0000-000000000002"), "broken: without admission_at_birth a new account is born let in, and the probe sees it");
  await asService();
  await db.exec(`alter table public.profiles enable trigger admission_at_birth`);
  check(!(await bornIn("a0000000-0000-0000-0000-000000000003")), "put back: born outside again");

  const real = (await one(`select pg_get_functiondef('public.is_admitted(uuid)'::regprocedure) as d`)).d;
  await db.exec(real.replace("and u.is_anonymous", "and u.is_anonymous and false"));
  check(await guestIn(), "broken: without the guest line a guest is let in, and the probe sees it");
  await db.exec(real);
  check(!(await guestIn()), "put back: a guest is outside again");

  /* the server known by "no person in the token" alone, as before D1-05 */
  await asService();
  const srv = (await one(`select pg_get_functiondef('public.server_session()'::regprocedure) as d`)).d;
  await db.exec(`create or replace function public.server_session() returns boolean language sql stable security definer set search_path = public as $$ select auth.uid() is null $$;`);
  check(await anonMoves(), "broken: with the server known by no person alone, the anon key moves the host columns, and the probe sees it");
  await asService();
  await db.exec(srv);
  check(!(await anonMoves()), "put back: it cannot again");
}

await asService();
await db.exec(`drop function public.test_set_host(uuid, text, uuid); drop function public.test_admit(uuid, uuid, uuid); drop function public.test_gate(text);`);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
