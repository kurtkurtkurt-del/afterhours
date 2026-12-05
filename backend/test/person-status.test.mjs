/* afterhours — a person has one status, and a deletion leaves a mark that names nobody (120)
   profiles.status follows banned_at both ways; a new person is born ACTIVE and APPROVED,
   with a name only when the sign-in gave one; delete_account marks the person DELETED
   before anything of theirs goes, writes a tombstone that holds no id, and still leaves
   no row pointing at the person. */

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

const [A, B, C, AD, BANNED, LENA, TOBI, LONG, MARKED] = [
  "aaaaaaaa-1111-1111-1111-111111111111", "bbbbbbbb-2222-2222-2222-222222222222",
  "cccccccc-3333-3333-3333-333333333333", "eeeeeeee-5555-5555-5555-555555555555",
  "ffffffff-6666-6666-6666-666666666666", "11111111-7777-7777-7777-777777777777",
  "22222222-8888-8888-8888-888888888888", "33333333-9999-9999-9999-999999999999",
  "44444444-aaaa-aaaa-aaaa-aaaaaaaaaaaa"];
const as = (id) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${id}"}';`);
const asAnon = () => db.exec(`set role anon; set request.jwt.claims = '';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
/* deleting wants a sign-in from the last ten minutes (111): the token says so */
const fresh = `select set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr}', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, false);`;
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const one = async (sql) => (await db.query(sql)).rows[0];
const rows = async (sql) => (await db.query(sql)).rows;
const statusOf = async (id) => one(`select status, banned_at, banned_reason, banned_by, host_status, host_id from public.profiles where id = '${id}'`);

/* a database with one account already closed. It is built from the setup, which already
   holds 120, so what follows sees the trigger, not 120's backfill: the backfill is checked on
   its own at the end, on a database built file by file only up to 119. */
await asService();
await db.exec(`insert into auth.users (id, email) values ('${A}','ada@x'),('${B}','berk@x'),('${C}','cem@x'),('${AD}','admin@x'),('${BANNED}','dan@x');
  update public.profiles set handle = 'ada' where id = '${A}';
  update public.profiles set handle = 'berk' where id = '${B}';
  update public.profiles set handle = 'cem' where id = '${C}';
  update public.profiles set handle = 'dan' where id = '${BANNED}';
  update public.profiles set is_admin = true, account_type = 'admin' where id = '${AD}';`);
await as(AD);
await db.exec(`select public.staff_ban('${BANNED}', 'spam')`);
await asService();

console.log("\n— the file runs, and runs again —");
{
  check(!(await fails(await read("../sql/120_person_status.sql"))), "120 runs on a live-like database");
  check(!(await fails(await read("../sql/120_person_status.sql"))), "and a second time changes nothing it should not");
  const cols = (await rows(`select column_name, is_nullable, column_default from information_schema.columns
                             where table_schema = 'public' and table_name = 'profiles' and column_name in ('status', 'host_status', 'host_id')
                             order by column_name`)).map((r) => r.column_name).join();
  check(cols === "host_id,host_status,status", "profiles has status, host_status and host_id", cols);
}

console.log("\n— the accounts that were there —");
{
  check((await statusOf(A)).status === "ACTIVE", "an open account is ACTIVE");
  check((await statusOf(BANNED)).status === "SUSPENDED", "an account closed before 120 is pasted again is SUSPENDED");
  check((await statusOf(A)).host_status === "APPROVED" && (await statusOf(A)).host_id === null, "everyone is APPROVED, with no host");
}

console.log("\n— a new account —");
{
  await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values
    ('${LENA}', 'lena.private@x', '{"name": "Lena"}'),
    ('${TOBI}', 'tobi.private@x', '{}'),
    ('${LONG}', 'long@x', '{"name": "${"x".repeat(81)}", "handle": "longname"}')`);
  const l = await statusOf(LENA);
  check(l.status === "ACTIVE" && l.host_status === "APPROVED" && l.host_id === null && l.banned_at === null, "is born ACTIVE and APPROVED, with no host", JSON.stringify(l));
  check((await one(`select display_name from public.profiles where id = '${LENA}'`)).display_name === "Lena", "keeps the name the sign-in gave");
  const t = await one(`select display_name from public.profiles where id = '${TOBI}'`);
  check(t.display_name === null, "and takes no name from the front of the email", JSON.stringify(t));
  const lg = await one(`select display_name, handle from public.profiles where id = '${LONG}'`);
  check(lg && lg.handle === "longname" && (lg.display_name === null || lg.display_name.length <= 80),
    "a name the profile rules refuse never stops the sign-up: the account is made, the name dropped or cut", JSON.stringify(lg));

  /* the email of a banned account that deleted itself comes back closed (74): SUSPENDED too */
  await db.exec(`insert into public.banned_marks (mark, handle) values (md5('marked@x'), 'oldname')`);
  await db.exec(`insert into auth.users (id, email) values ('${MARKED}', 'marked@x')`);
  const m = await statusOf(MARKED);
  check(m.banned_at !== null && m.status === "SUSPENDED", "an address banned before is born closed, and SUSPENDED", JSON.stringify(m));
}

console.log("\n— status follows banned_at —");
{
  await as(AD);
  await db.exec(`select public.staff_ban('${B}', 'spam')`);
  await asService();
  check((await statusOf(B)).status === "SUSPENDED", "staff_ban makes the account SUSPENDED");
  await as(AD);
  await db.exec(`select public.staff_unban('${B}')`);
  await asService();
  const b = await statusOf(B);
  check(b.status === "ACTIVE" && b.banned_at === null, "staff_unban makes it ACTIVE again");
}

console.log("\n— banned_at follows status —");
{
  await asService();
  await db.exec(`update public.profiles set status = 'SUSPENDED' where id = '${C}'`);
  let c = await statusOf(C);
  check(c.status === "SUSPENDED" && c.banned_at !== null, "the server writes SUSPENDED: the account is closed");
  await as(C);
  check(/closed/.test((await fails(`select public.assert_member()`)) ?? ""), "and every door says so");
  await asService();
  await db.exec(`update public.profiles set status = 'ACTIVE' where id = '${C}'`);
  c = await statusOf(C);
  check(c.status === "ACTIVE" && c.banned_at === null && c.banned_reason === null && c.banned_by === null, "the server writes ACTIVE: the account opens");
  await as(C);
  check(!(await fails(`select public.assert_member()`)), "and the door lets it in");
}

console.log("\n— nobody moves their own status —");
{
  await as(B);
  check(Boolean(await fails(`update public.profiles set status = 'SUSPENDED' where id = '${B}'`)), "a member cannot write their status");
  check(Boolean(await fails(`update public.profiles set host_status = 'NONE' where id = '${B}'`)), "nor their host status");
  check(Boolean(await fails(`update public.profiles set host_id = '${A}' where id = '${B}'`)), "nor their host");
  await as(BANNED);
  check(Boolean(await fails(`update public.profiles set status = 'ACTIVE' where id = '${BANNED}'`)), "a closed account cannot open itself by the status");
  /* a definer path with a session (as a function of another table would be) is held by the trigger */
  await asService();
  await db.exec(`create or replace function public.test_set_status(p uuid, s text) returns void language sql security definer set search_path = public as $$ update public.profiles set status = s where id = p $$;
                 grant execute on function public.test_set_status(uuid, text) to authenticated;`);
  await as(BANNED);
  check(/only the staff/.test((await fails(`select public.test_set_status('${BANNED}', 'ACTIVE')`)) ?? ""), "not even through a definer function");
  check(/only delete_account/.test((await fails(`select public.test_set_status('${BANNED}', 'DELETED')`)) ?? ""), "DELETED is written only by delete_account");
  await asService();
  check((await statusOf(BANNED)).status === "SUSPENDED" && (await statusOf(BANNED)).banned_at !== null, "and the account is still closed");
  check(Boolean(await fails(`update public.profiles set status = 'GONE' where id = '${A}'`)), "a status that is not in the list is refused");
  check(Boolean(await fails(`update public.profiles set host_status = 'MAYBE' where id = '${A}'`)), "a host status that is not in the list is refused");
  await db.exec(`drop function public.test_set_status(uuid, text)`);
}

console.log("\n— the tombstone is closed —");
{
  await as(A);
  check(Boolean(await fails(`select * from public.account_deletions`)), "a member cannot read the tombstones");
  check(Boolean(await fails(`insert into public.account_deletions (mark) values ('${"0".repeat(64)}')`)), "nor write one");
  check(Boolean(await fails(`select public.account_gone('${A}')`)), "nor ask whether an id is gone");
  await asAnon();
  check(Boolean(await fails(`select public.account_gone('${A}')`)), "nor can a visitor");
  check(Boolean(await fails(`select * from public.account_deletions`)), "who reads nothing either");
}

/* every column that points at profiles (or the auth user), as delete-account.test.mjs walks them */
const keys = await rows(`
  select c.conrelid::regclass::text as tbl, a.attname as col, c.confdeltype as del
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
   where c.contype = 'f' and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)`);
const pointing = async (id) => {
  const left = [];
  for (const k of keys) {
    const n = (await one(`select count(*)::int as n from ${k.tbl} where ${k.col} = '${id}'`)).n;
    if (n) left.push(`${k.tbl}.${k.col}: ${n}`);
  }
  return left;
};

console.log("\n— every key to a person lets go (H-047) —");
{
  const stuck = keys.filter((k) => k.del !== "c" && k.del !== "n").map((k) => `${k.tbl}.${k.col}`);
  check(stuck.length === 0, "every foreign key to a person cascades or sets null", stuck.join(", "));
  check(keys.some((k) => k.tbl === "read_counts" && k.del === "c"), "the read counters (107) go with the person");
  check(keys.some((k) => k.tbl === "profiles" && k.col === "host_id" && k.del === "n"), "a host who leaves leaves an empty host_id");
}

console.log("\n— the deletion —");
{
  await asService();
  /* what another packet's trigger would see while the person leaves */
  await db.exec(`create table public.test_leaving (status text, swipes int);
    create or replace function public.test_leaving() returns trigger language plpgsql as $$
    begin
      insert into public.test_leaving values (old.status, (select count(*)::int from public.swipes where user_id = old.id));
      return old;
    end $$;
    create trigger test_leaving before delete on public.profiles for each row execute function public.test_leaving();`);
  const ev = (await one(`select id from public.events where is_published order by starts_at nulls last limit 1`)).id;
  await db.exec(`insert into public.swipes (user_id, event_id, direction) values ('${A}', '${ev}', 'right');
    insert into public.comments (event_id, author_id, body) values ('${ev}', '${A}', 'ada was here');
    update public.profiles set host_id = '${A}' where id = '${LENA}';`);
  check((await pointing(A)).length >= 3, "the person is in several tables before");

  await as(A);
  check(/sign in again/.test((await fails(`select public.delete_account()`)) ?? ""), "a deletion still wants a fresh sign-in (111)");
  await db.exec(`${fresh} select public.delete_account()`);
  await asService();
  check((await one(`select count(*)::int as n from auth.users where id = '${A}'`)).n === 0, "the account is gone");
  const seen = await rows(`select * from public.test_leaving`);
  check(seen.length === 1 && seen[0].status === "DELETED" && seen[0].swipes === 1,
    "a trigger of another table saw the person DELETED, with their rows still there", JSON.stringify(seen));
  const left = await pointing(A);
  check(left.length === 0, "no row of any table still points at the person", left.join(", "));
  check((await statusOf(LENA)).host_id === null, "the person they let in keeps the account, without a host");
  await db.exec(`drop trigger test_leaving on public.profiles; drop function public.test_leaving(); drop table public.test_leaving;`);
}

console.log("\n— the tombstone names nobody —");
{
  await asService();
  const t = await rows(`select * from public.account_deletions`);
  check(t.length === 1, "one tombstone for one deletion");
  const text = JSON.stringify(t);
  check(!text.includes(A) && !text.includes(A.replace(/-/g, "")) && !/ada/.test(text), "it holds no id, no handle, no email", text);
  check(Object.keys(t[0]).sort().join() === "deleted_at,mark,purge_after", "only a hash and two days", Object.keys(t[0]).join());
  const days = (await one(`select extract(day from purge_after - deleted_at)::int as d from public.account_deletions`)).d;
  check(days === 30, "kept for 30 days", String(days));
  check((await one(`select public.account_gone('${A}') as g`)).g === true, "the server knows the old id is gone");
  check((await one(`select public.account_gone('${B}') as g`)).g === false, "and that a living one is not");
  check((await one(`select public.account_gone(null) as g`)).g === false, "no id, nothing gone");
}

console.log("\n— the old token of a deleted account —");
{
  await as(A);
  check(/sign in first/.test((await fails(`${fresh} select public.delete_account()`)) ?? ""), "cannot delete twice");
  await asService();
  check((await one(`select count(*)::int as n from public.account_deletions`)).n === 1, "and leaves no second tombstone");
}

console.log("\n— a banned person who deletes —");
{
  await as(BANNED);
  await db.exec(`${fresh} select public.delete_account()`);
  await asService();
  /* 133 (R1-07): the md5 of the email is salted once more with the server secret */
  check((await one(`select count(*)::int as n from public.banned_marks where mark = public.banned_mark_of('mail', md5('dan@x'))`)).n === 1, "is still remembered by the hash of the email (74)");
  check((await one(`select count(*)::int as n from public.account_deletions`)).n === 2, "and has a tombstone too");
  check((await pointing(BANNED)).length === 0, "and no row points at them");
}

console.log("\n— the tombstones are swept after 30 days —");
{
  await asService();
  await db.exec(`update public.account_deletions set purge_after = now() - interval '1 minute' where mark = public.account_mark('${A}')`);
  check((await one(`select public.account_gone('${A}') as g`)).g === false, "a tombstone past its day says nothing");
  check((await one(`select public.account_deletions_prune() as n`)).n === 1, "the sweep takes it");
  check((await one(`select count(*)::int as n from public.account_deletions`)).n === 1, "and leaves the younger one");
  await as(A);
  check(Boolean(await fails(`select public.account_deletions_prune()`)), "the sweep is not a button");
}

console.log("\n— 120's backfill, on a database that has only 00…119 (R1-11) —");
{
  /* the setup holds 120 already; here the files run one by one, in the order the setup joins
     them, up to 119; then an account closed the old way (banned_at only), then 120 */
  const src = await readFile(new URL("../tools/build-setup.mjs", import.meta.url), "utf8");
  const files = [...src.matchAll(/"(\d+_[a-z0-9_]+\.sql)"/g)].map((m) => m[1]);
  const upTo = files.indexOf("120_person_status.sql");
  const old = new PGlite();
  await old.exec(await read("../test/supabase-shim.sql"));
  for (const f of files.slice(0, upTo)) await old.exec(await read("../sql/" + f));
  const hasStatus = (await old.query(`select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'status'`)).rows.length;
  const [OPEN, SHUT] = ["55555555-1111-1111-1111-111111111111", "66666666-2222-2222-2222-222222222222"];
  await old.exec(`insert into auth.users (id, email) values ('${OPEN}', 'open@old.x'), ('${SHUT}', 'shut@old.x');
    alter table public.profiles disable trigger user;
    update public.profiles set banned_at = now() - interval '9 days', banned_reason = 'old ban' where id = '${SHUT}';
    alter table public.profiles enable trigger user;`);
  check(upTo > 100 && hasStatus === 0, "the old database has no status column yet", `${upTo} files, status column: ${hasStatus}`);
  const ran = await old.exec(await read("../sql/120_person_status.sql")).then(() => null, (e) => e.message);
  check(!ran, "120 runs on it", ran);
  const st = (await old.query(`select id, status from public.profiles where id in ('${OPEN}', '${SHUT}') order by id`)).rows;
  check(st.length === 2 && st[0].status === "ACTIVE" && st[1].status === "SUSPENDED",
    "the account closed before 120 comes out SUSPENDED, the open one ACTIVE (120's backfill)", JSON.stringify(st));
  await old.close();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
