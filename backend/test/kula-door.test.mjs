/* afterhours — the door to KULA, built and shut (121)
   The door is shut: a link asked from a browser is refused, for everyone. The tables
   are closed. Only the service role writes a link, and it opens a move in four parts,
   in order. Every refusal at the door says the same sentence. A deleted account leaves
   no link, no job, no part. */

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
for (const f of ["../sql/120_person_status.sql", "../sql/121_kula_door.sql", "../sql/121_kula_door.sql"]) {
  await db.exec(await read(f));
}

const [ADA, LENA, TOBI, GUEST, DAN, AD, GONE] = [
  "aaaaaaaa-1111-1111-1111-111111111111", "bbbbbbbb-2222-2222-2222-222222222222",
  "cccccccc-3333-3333-3333-333333333333", "99999999-9999-9999-9999-999999999999",
  "dddddddd-4444-4444-4444-444444444444", "eeeeeeee-5555-5555-5555-555555555555",
  "ffffffff-6666-6666-6666-666666666666"];
const as = (id) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${id}"}';`);
const asGuest = (id) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${id}","is_anonymous":true}';`);
const asAnon = () => db.exec(`set role anon; set request.jwt.claims = '';`);
const asServiceRole = () => db.exec(`set role service_role; set request.jwt.claims = '{"role":"service_role"}';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const fresh = `select set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr}', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, false);`;
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const one = async (sql) => (await db.query(sql)).rows[0];
const rows = async (sql) => (await db.query(sql)).rows;
const REFUSED = "this kula account cannot be linked here";
const apply = (user, ext, by = "firebase_id_token") =>
  `select public.kula_link_apply(${user === null ? "null" : `'${user}'`}, ${ext === null ? "null" : `'${ext}'`}, '${by}') as job`;

await asService();
await db.exec(`insert into auth.users (id, email) values ('${ADA}','ada@x'),('${LENA}','lena@x'),('${TOBI}','tobi@x'),('${DAN}','dan@x'),('${AD}','admin@x'),('${GONE}','gone@x');
  insert into auth.users (id, email, is_anonymous) values ('${GUEST}', null, true);
  update public.profiles set handle = 'ada' where id = '${ADA}';
  update public.profiles set handle = 'lena' where id = '${LENA}';
  update public.profiles set handle = 'tobi' where id = '${TOBI}';
  update public.profiles set handle = 'dan' where id = '${DAN}';
  update public.profiles set is_admin = true, account_type = 'admin' where id = '${AD}';`);
await as(AD);
await db.exec(`select public.staff_ban('${DAN}', 'spam')`);
/* gone deletes the account; the old token lives on for an hour */
await as(GONE);
await db.exec(`${fresh} select public.delete_account()`);
await asService();

console.log("\n— the door is shut —");
{
  await as(ADA);
  const d = await one(`select * from public.kula_door()`);
  check(d.open === false && d.linked === false && d.job_status === null, "a member sees the door shut, no link, no move", JSON.stringify(d));
  check(/not open yet/.test((await fails(`select public.kula_link('any proof')`)) ?? ""), "the door is shut: a link asked from a browser is refused");
  await asService();
  check((await one(`select count(*)::int as n from public.identity_links`)).n === 0, "and nothing was written");
  await asAnon();
  const a = await one(`select * from public.kula_door()`);
  check(a.open === false && a.linked === false && a.job_status === null, "the sign-in screen, with no session, learns only that the door is shut");
  await asGuest(GUEST);
  const g = await one(`select * from public.kula_door()`);
  check(g.open === false && g.linked === false, "so does a guest");
}

console.log("\n— who is refused at the door —");
{
  await asAnon();
  check(Boolean(await fails(`select public.kula_link('p')`)), "a visitor without a session cannot ask for a link");
  check(Boolean(await fails(`select public.kula_unlink()`)), "nor unlink");
  check(Boolean(await fails(`select * from public.transfer_status()`)), "nor read a move");
  await asGuest(GUEST);
  check(/make an account first/.test((await fails(`select public.kula_link('p')`)) ?? ""), "a guest cannot link");
  check(/make an account first/.test((await fails(`select public.kula_unlink()`)) ?? ""), "nor unlink");
  check(/make an account first/.test((await fails(`select * from public.transfer_status()`)) ?? ""), "nor read a move");
  await as(DAN);
  check(/closed/.test((await fails(`select public.kula_link('p')`)) ?? ""), "a closed account cannot link");
  check(/closed/.test((await fails(`select * from public.kula_door()`)) ?? ""), "nor read the door");
  check(/closed/.test((await fails(`select public.kula_unlink()`)) ?? ""), "nor unlink");
  check(/closed/.test((await fails(`select * from public.transfer_status()`)) ?? ""), "nor read a move");
  await as(GONE);
  check(/sign in first/.test((await fails(`select public.kula_link('p')`)) ?? ""), "the old token of a deleted account cannot link");
  check(/sign in first/.test((await fails(`select * from public.kula_door()`)) ?? ""), "nor read the door");
}

console.log("\n— the tables are closed —");
{
  for (const t of ["identity_links", "transfer_jobs", "transfer_parts"]) {
    await as(ADA);
    check(Boolean(await fails(`select * from public.${t}`)), `a member cannot read ${t}`);
    await asAnon();
    check(Boolean(await fails(`select * from public.${t}`)), `nor can a visitor read ${t}`);
  }
  await as(ADA);
  check(Boolean(await fails(`insert into public.identity_links (provider, external_id, user_id, verified_by) values ('kula', 'kulaAda', '${ADA}', 'firebase_id_token')`)),
    "a member cannot write a link by hand");
  check(Boolean(await fails(`insert into public.transfer_jobs (user_id, provider) values ('${ADA}', 'kula')`)), "nor a move");
  check(Boolean(await fails(`delete from public.identity_links`)), "nor delete links");
  await asService();
  const rls = await rows(`select relname, relrowsecurity from pg_class where relname in ('identity_links', 'transfer_jobs', 'transfer_parts') and relnamespace = 'public'::regnamespace`);
  check(rls.length === 3 && rls.every((r) => r.relrowsecurity), "all three keep row security on");
  const pol = (await one(`select count(*)::int as n from pg_policies where tablename in ('identity_links', 'transfer_jobs', 'transfer_parts')`)).n;
  check(pol === 0, "and no policy opens them", String(pol));
}

console.log("\n— only the service role links —");
{
  await as(ADA);
  check(Boolean(await fails(apply(ADA, "kulaAda"))), "kula_link_apply cannot be called by a member");
  await asGuest(GUEST);
  check(Boolean(await fails(apply(GUEST, "kulaGuest"))), "nor by a guest");
  await asAnon();
  check(Boolean(await fails(apply(ADA, "kulaAda"))), "nor without a session");
  await asService();
  const grants = await rows(`select grantee from information_schema.routine_privileges
                              where routine_schema = 'public' and routine_name = 'kula_link_apply' and privilege_type = 'EXECUTE'`);
  const who = grants.map((g) => g.grantee).sort();
  check(!who.includes("authenticated") && !who.includes("anon") && !who.includes("PUBLIC") && who.includes("service_role"),
    "its execute right is the service role's alone (and the owner's)", who.join());

  await asServiceRole();
  const job = (await one(apply(ADA, "kulaAda"))).job;
  check(typeof job === "string" && job.length === 36, "the service role links ada and gets a move back");
  await asService();
  const link = await one(`select * from public.identity_links where user_id = '${ADA}'`);
  check(link && link.provider === "kula" && link.external_id === "kulaAda" && link.verified_by === "firebase_id_token", "the link is written");
  const j = await one(`select * from public.transfer_jobs where id = '${job}'`);
  check(j.user_id === ADA && j.provider === "kula" && j.status === "waiting" && j.started_at === null, "the move waits");
  const parts = await rows(`select part, step, status, moved, kept, skipped, note from public.transfer_parts where job_id = '${job}' order by step`);
  check(parts.map((p) => p.part).join() === "person,blocks,network,messages", "four parts, in order: person, blocks, network, messages", parts.map((p) => p.part).join());
  check(parts.map((p) => p.step).join() === "1,2,3,4", "numbered one to four");
  check(parts.every((p) => p.status === "waiting" && p.moved === 0 && p.kept === 0 && p.skipped === 0 && p.note === null), "every part waits, nothing moved yet");

  await as(ADA);
  const d = await one(`select * from public.kula_door()`);
  check(d.open === false && d.linked === true && d.job_status === "waiting", "ada's door says: linked, the move waits (and still shut)", JSON.stringify(d));
  const st = await rows(`select * from public.transfer_status()`);
  check(st.length === 4 && st.map((s) => s.part).join() === "person,blocks,network,messages" && st[0].job_status === "waiting",
    "ada reads her four parts, in order", JSON.stringify(st.map((s) => s.part)));
  await as(LENA);
  check((await rows(`select * from public.transfer_status()`)).length === 0, "lena reads none of them");
  check((await one(`select * from public.kula_door()`)).linked === false, "and is not linked");
}

console.log("\n— the same link again —");
{
  await asService();
  const open = (await one(`select id from public.transfer_jobs where user_id = '${ADA}'`)).id;
  await asServiceRole();
  check((await one(apply(ADA, "kulaAda"))).job === open, "returns the move that is still open");
  await asService();
  check((await one(`select count(*)::int as n from public.identity_links where user_id = '${ADA}'`)).n === 1, "writes no second link");
  check((await one(`select count(*)::int as n from public.transfer_jobs where user_id = '${ADA}'`)).n === 1, "and no second move");
  await db.exec(`update public.transfer_jobs set status = 'done', finished_at = now() where id = '${open}'`);
  await asServiceRole();
  const again = (await one(apply(ADA, "kulaAda"))).job;
  check(again !== open, "after a finished move, the same link opens a new one");
  await asService();
  check((await one(`select count(*)::int as n from public.transfer_jobs where user_id = '${ADA}' and status in ('waiting', 'running')`)).n === 1, "never two open at once");
}

console.log("\n— refusals, all in the same words —");
{
  await asServiceRole();
  const said = {};
  said.taken = await fails(apply(LENA, "kulaAda"));                 // the KULA account is ada's
  said.other = await fails(apply(ADA, "kulaSomeoneElse"));          // ada has another KULA account
  said.guest = await fails(apply(GUEST, "kulaGuest"));
  said.closed = await fails(apply(DAN, "kulaDan"));
  said.deleted = await fails(apply(GONE, "kulaGone"));
  said.nobody = await fails(apply("12345678-1234-1234-1234-123456789012", "kulaNobody"));
  said.badId = await fails(apply(LENA, "has space"));
  said.empty = await fails(apply(LENA, ""));
  said.long = await fails(apply(LENA, "x".repeat(129)));
  said.noUser = await fails(apply(null, "kulaLena"));
  said.badProof = await fails(apply(LENA, "kulaLena", "a hunch"));
  for (const [why, msg] of Object.entries(said)) {
    check(msg === REFUSED, `refused (${why}) with the one sentence`, String(msg));
  }
  await asService();
  check((await one(`select count(*)::int as n from public.identity_links`)).n === 1, "none of them wrote a link");
  check((await one(`select count(*)::int as n from public.transfer_jobs where user_id <> '${ADA}'`)).n === 0, "nor a move");

  /* a member's token inside the service role is still a member */
  await db.exec(`set role service_role; set request.jwt.claims = '{"sub":"${LENA}"}';`);
  check((await fails(apply(LENA, "kulaLena"))) === REFUSED, "a call that carries a member's id is refused, even with the right");
  await asServiceRole();
  check(!(await fails(apply(LENA, "kulaLena"))), "lena links her own KULA account");
}

console.log("\n— unlinking —");
{
  await as(TOBI);
  check((await one(`select public.kula_unlink() as u`)).u === false, "a member with no link unlinks nothing");
  await as(LENA);
  check((await one(`select public.kula_unlink() as u`)).u === true, "lena drops her link");
  check((await one(`select * from public.kula_door()`)).linked === false, "and is no longer linked");
  check((await rows(`select * from public.transfer_status()`)).length === 0, "and her move went with it");
  await asService();
  check((await one(`select count(*)::int as n from public.transfer_jobs where user_id = '${LENA}'`)).n === 0, "no job of hers is left");
  check((await one(`select count(*)::int as n from public.identity_links where user_id = '${ADA}'`)).n === 1, "ada's link is untouched");
  await asServiceRole();
  check(!(await fails(apply(TOBI, "kulaLena"))), "the freed KULA account can be linked again");
}

console.log("\n— a deleted account leaves no trace here —");
{
  await asService();
  const before = (await one(`select count(*)::int as n from public.transfer_parts p join public.transfer_jobs j on j.id = p.job_id where j.user_id = '${ADA}'`)).n;
  check(before === 8, "ada has a link, two moves and their eight parts", String(before));
  await as(ADA);
  await db.exec(`${fresh} select public.delete_account()`);
  await asService();
  check((await one(`select count(*)::int as n from public.identity_links where user_id = '${ADA}' or external_id = 'kulaAda'`)).n === 0, "no link");
  check((await one(`select count(*)::int as n from public.transfer_jobs where user_id = '${ADA}'`)).n === 0, "no move");
  check((await one(`select count(*)::int as n from public.transfer_parts`)).n === 4, "no part of hers (tobi's four stay)");
  const keys = await rows(`
    select c.conrelid::regclass::text as tbl, a.attname as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
     where c.contype = 'f' and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)`);
  check(["identity_links", "transfer_jobs"].every((t) => keys.some((k) => k.tbl === t)), "the sweep of delete-account.test.mjs sees the new tables");
  const left = [];
  for (const k of keys) {
    const n = (await one(`select count(*)::int as n from ${k.tbl} where ${k.col} = '${ADA}'`)).n;
    if (n) left.push(`${k.tbl}.${k.col}: ${n}`);
  }
  check(left.length === 0, "no row of any table still points at the person", left.join(", "));
  await asServiceRole();
  check((await fails(apply(ADA, "kulaAda"))) === REFUSED, "and her old id cannot be linked again");
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
