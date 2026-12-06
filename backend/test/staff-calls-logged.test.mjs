/* afterhours — the staff calls that left no line now leave one (137)
   Loads the chain as the setup has it (00…135), then 137, and asks for each of five calls
   (the oldest app, a watched word added and dropped, the crash lines cleared, a feedback
   note marked, a comment under a post deleted by the staff):
     before 137 the call left no line (the gap)
     the call leaves exactly one line in staff_log: who, what, which, a short note
     a member who is not staff is refused and leaves no line and no change
     a refusal of the call itself (a bad version, an unknown state, no such note) leaves no line
     the answers are those of before; the admin reads the lines in admin_log; anon holds no grant
     the act and its line stand or fall together (a line that cannot be written takes the act back)
     the author and the owner of the post delete a comment without a line, as before; 137 pastes twice */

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
/* the setup up to 137 (once it carries 137, the rest is held back, so the gap shows first) */
const setup = await read("../sql/setup-1-structure.sql");
const at = setup.search(/^--  .*\(137_staff_calls_logged\.sql\)\s*$/m);
await db.exec(at < 0 ? setup : setup.slice(0, at));

const id = (c) => `${c.repeat(8)}-1371-1371-1371-137113711371`;
const P = { desk: id("a"), cm: id("b"), ada: id("c"), lena: id("d"), tobi: id("e") };
const as = (u) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${u}"}';`);
const asAnon = () => db.exec(`set role anon; set request.jwt.claims = '';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const one = async (sql) => (await db.query(sql)).rows[0];
const rows = async (sql) => (await db.query(sql)).rows;
const lines = async () => { await asService(); return rows(`select l.actor_id, l.action, l.target, l.target_id, l.note from public.staff_log l order by l.id`); };
const count = async () => (await lines()).length;

await asService();
for (const [h, u] of Object.entries(P)) {
  const handle = h === "cm" ? "kai" : h;
  await db.exec(`insert into auth.users (id, email) values ('${u}', '${handle}@x'); update public.profiles set handle = '${handle}' where id = '${u}'`);
}
await db.exec(`update public.profiles set is_admin = true, account_type = 'admin' where id = '${P.desk}'`);
await db.exec(`update public.profiles set account_type = 'community_manager' where id = '${P.cm}'`);

/* the fixtures: crash lines, feedback notes, a post of lena with comments of tobi */
const errors = async (n) => { await asService(); for (let i = 0; i < n; i++) await db.exec(`insert into public.client_errors (user_id, message) values ('${P.ada}', 'boom ${i}')`); };
const note = async () => { await asService(); return (await one(`insert into public.feedback (kind, body) values ('idea', 'more nights in the north') returning id`)).id; };
await asService();
const post = (await one(`insert into public.posts (author_id, body) values ('${P.lena}', 'the night') returning id`)).id;
const comment = async (who, body) => { await asService(); return (await one(`insert into public.post_comments (post_id, author_id, body) values ('${post}', '${who}', '${body}') returning id`)).id; };

/* each call, as the admin would make it */
const calls = {
  set_min_app_version: () => `select public.set_min_app_version('1.2.0', 'deck changed shape')`,
  watch_add: () => `select public.watch_add('  Zebrafish ')`,
  watch_drop: () => `select public.watch_drop('zebrafish')`,
  admin_errors_clear: () => `select public.admin_errors_clear()`,
};

console.log("\n— before 137 —");
{
  await errors(2);
  const fb = await note();
  const c = await comment(P.tobi, "before the file");
  const was = await count();
  await as(P.desk);
  for (const sql of Object.values(calls)) await db.exec(sql());
  await db.exec(`select public.feedback_mark('${fb}', 'SEEN')`);
  await db.exec(`select public.post_comment_delete('${c}')`);
  check((await count()) === was, "the five calls of the staff leave no line (the gap)", String((await count()) - was));
  await as(P.desk);
  await db.exec(`select public.set_min_app_version('0.1.0')`);
}

await asService();
await db.exec(await read("../sql/137_staff_calls_logged.sql"));
/* a second run must not trip over the first */
await db.exec(await read("../sql/137_staff_calls_logged.sql"));

console.log("\n— the oldest app —");
{
  await as(P.ada);
  let was = await count();
  check(/admin only/.test(await fails(calls.set_min_app_version()) ?? ""), "a member is refused");
  await as(P.cm);
  check(/admin only/.test(await fails(calls.set_min_app_version()) ?? ""), "a community manager is refused");
  await as(P.desk);
  check(/1\.2\.3/.test(await fails(`select public.set_min_app_version('two')`) ?? ""), "a version that is not 1.2.3 is refused");
  check((await count()) === was, "no line for any refusal");
  await asAnon();
  check((await one(`select public.min_app_version() as v`)).v === "0.1.0", "and the floor did not move");
  await as(P.desk);
  check((await one(`${calls.set_min_app_version()} as v`)).v === "1.2.0", "the admin raises it; the answer is the new floor, as before");
  const l = (await lines()).slice(was);
  check(l.length === 1 && l[0].actor_id === P.desk && l[0].action === "set" && l[0].target === "min version" && l[0].target_id === "1.2.0",
        "one line: the admin set the min version to 1.2.0", JSON.stringify(l));
  check(l[0]?.note === "0.1.0 → 1.2.0 · deck changed shape", "the line says from what to what, and why", l[0]?.note);
  await asAnon();
  check((await one(`select public.min_app_version() as v`)).v === "1.2.0", "everyone reads the new floor");
}

console.log("\n— the watched words —");
{
  let was = await count();
  for (const who of [P.ada, P.cm]) {
    await as(who);
    check(/admin only/.test(await fails(calls.watch_add()) ?? "") && /admin only/.test(await fails(calls.watch_drop()) ?? ""),
          `${who === P.ada ? "a member" : "a community manager"} adds and drops no word`);
  }
  check((await count()) === was, "no line for a refusal");
  await as(P.desk);
  await db.exec(calls.watch_add());
  let l = (await lines()).slice(was);
  check(l.length === 1 && l[0].actor_id === P.desk && l[0].action === "add" && l[0].target === "watch word" && l[0].target_id === "zebrafish" && l[0].note === null,
        "adding a word leaves one line with the word as it is kept", JSON.stringify(l));
  await as(P.desk);
  check((await rows(`select * from public.watch_list() as w where w = 'zebrafish'`)).length === 1, "and the word is on the list");
  was = await count();
  await as(P.desk);
  await db.exec(calls.watch_add());
  l = (await lines()).slice(was);
  check(l.length === 1 && l[0].note === "already on the list", "adding it again leaves a line that says so", JSON.stringify(l));
  was = await count();
  await as(P.desk);
  await db.exec(calls.watch_drop());
  l = (await lines()).slice(was);
  check(l.length === 1 && l[0].action === "drop" && l[0].target === "watch word" && l[0].target_id === "zebrafish" && l[0].note === null,
        "dropping it leaves one line", JSON.stringify(l));
  await as(P.desk);
  check((await rows(`select * from public.watch_list() as w where w = 'zebrafish'`)).length === 0, "and the word is gone");
  was = await count();
  await as(P.desk);
  await db.exec(calls.watch_drop());
  l = (await lines()).slice(was);
  check(l.length === 1 && l[0].note === "not on the list", "dropping a word that is not there leaves a line that says so", JSON.stringify(l));
}

console.log("\n— the crash lines —");
{
  await errors(3);
  const before = (await one(`select count(*)::int as n from public.client_errors`)).n;
  const was = await count();
  for (const who of [P.ada, P.cm]) {
    await as(who);
    check(/admin only/.test(await fails(calls.admin_errors_clear()) ?? ""), `${who === P.ada ? "a member" : "a community manager"} clears nothing`);
  }
  await asService();
  check((await count()) === was && (await one(`select count(*)::int as n from public.client_errors`)).n === before, "no line, no line gone");
  await as(P.desk);
  await db.exec(calls.admin_errors_clear());
  const l = (await lines()).slice(was);
  check(l.length === 1 && l[0].actor_id === P.desk && l[0].action === "clear" && l[0].target === "errors" && l[0].note === `${before} lines`,
        `clearing leaves one line that counts what went (${before})`, JSON.stringify(l));
  await asService();
  check((await one(`select count(*)::int as n from public.client_errors`)).n === 0, "and the crash lines are gone");
}

console.log("\n— a feedback note —");
{
  const fb = await note();
  const was = await count();
  for (const who of [P.ada, P.cm]) {
    await as(who);
    check(/admin only/.test(await fails(`select public.feedback_mark('${fb}', 'SEEN')`) ?? ""), `${who === P.ada ? "a member" : "a community manager"} marks nothing`);
  }
  await as(P.desk);
  check(/which state/.test(await fails(`select public.feedback_mark('${fb}', 'LOST')`) ?? ""), "an unknown state is refused");
  check(/no such note/.test(await fails(`select public.feedback_mark('${id("f")}', 'SEEN')`) ?? ""), "an unknown note is refused");
  await asService();
  check((await count()) === was && (await one(`select status from public.feedback where id = '${fb}'`)).status === "NEW", "no line, no change");
  await as(P.desk);
  await db.exec(`select public.feedback_mark('${fb}', 'SEEN')`);
  await db.exec(`select public.feedback_mark('${fb}', 'DONE')`);
  const l = (await lines()).slice(was);
  check(l.length === 2 && l.every((x) => x.actor_id === P.desk && x.action === "mark" && x.target === "feedback" && x.target_id === fb),
        "each mark leaves one line on the note", JSON.stringify(l));
  check(l[0]?.note === "NEW → SEEN" && l[1]?.note === "SEEN → DONE", "the line says from what state to what state", JSON.stringify(l.map((x) => x.note)));
  await asService();
  check((await one(`select status from public.feedback where id = '${fb}'`)).status === "DONE", "and the note is done");
}

console.log("\n— a comment under a post —");
{
  const c1 = await comment(P.tobi, "rude words here");
  const c2 = await comment(P.tobi, "my own words");
  const c3 = await comment(P.tobi, "under the post of lena");
  const c4 = await comment(P.tobi, "a manager takes this");
  let was = await count();
  await as(P.ada);
  check(/not yours/.test(await fails(`select public.post_comment_delete('${c1}')`) ?? ""), "a member who is neither author nor owner is refused");
  await asService();
  check((await count()) === was && (await rows(`select 1 from public.post_comments where id = '${c1}'`)).length === 1, "no line, the comment stays");
  await as(P.tobi);
  await db.exec(`select public.post_comment_delete('${c2}')`);
  await as(P.lena);
  await db.exec(`select public.post_comment_delete('${c3}')`);
  await asService();
  check((await count()) === was && (await rows(`select 1 from public.post_comments where id in ('${c2}', '${c3}')`)).length === 0,
        "the author and the owner of the post delete without a line, as before");
  await as(P.desk);
  await db.exec(`select public.post_comment_delete('${c1}')`);
  let l = (await lines()).slice(was);
  check(l.length === 1 && l[0].actor_id === P.desk && l[0].action === "delete" && l[0].target === "post comment" && l[0].target_id === c1 && l[0].note === "rude words here",
        "the staff take a comment away: one line, with its first words", JSON.stringify(l));
  was = await count();
  await as(P.cm);
  await db.exec(`select public.post_comment_delete('${c4}')`);
  l = (await lines()).slice(was);
  check(l.length === 1 && l[0].actor_id === P.cm && l[0].target === "post comment", "a community manager too", JSON.stringify(l));
  was = await count();
  await as(P.desk);
  await db.exec(`select public.post_comment_delete('${c1}')`);
  check((await count()) === was, "a comment already gone: no answer, no line");
}

console.log("\n— the act and its line together —");
{
  await asService();
  await db.exec(`alter table public.staff_log add constraint test_no_set check (action <> 'set') not valid`);
  await as(P.desk);
  check(Boolean(await fails(`select public.set_min_app_version('9.9.9')`)), "a line that cannot be written fails the call");
  await asAnon();
  check((await one(`select public.min_app_version() as v`)).v === "1.2.0", "and the floor stays where it was");
  await asService();
  await db.exec(`alter table public.staff_log drop constraint test_no_set`);
}

console.log("\n— who reads, who calls —");
{
  await as(P.desk);
  const seen = await rows(`select action, target from public.admin_log(500)`);
  for (const [a, t] of [["set", "min version"], ["add", "watch word"], ["drop", "watch word"], ["clear", "errors"], ["mark", "feedback"], ["delete", "post comment"]]) {
    check(seen.some((x) => x.action === a && x.target === t), `the admin reads "${a} ${t}" in the log`);
  }
  await as(P.ada);
  check(Boolean(await fails(`select * from public.staff_log`)), "a member does not read the table");
  await asService();
  const sigs = ["public.set_min_app_version(text, text)", "public.watch_add(text)", "public.watch_drop(text)",
                "public.admin_errors_clear()", "public.feedback_mark(uuid, text)", "public.post_comment_delete(uuid)"];
  for (const s of sigs) {
    const g = await one(`select has_function_privilege('anon', '${s}', 'execute') as a, has_function_privilege('authenticated', '${s}', 'execute') as m,
                                p.prosecdef and 'search_path=public' = any (p.proconfig) as d
                           from pg_proc p where p.oid = '${s}'::regprocedure`);
    check(g.a === false && g.m === true && g.d === true, `${s}: no anon grant, a signed-in grant, definer with its search path`, JSON.stringify(g));
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
