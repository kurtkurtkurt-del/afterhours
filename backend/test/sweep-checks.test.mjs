/* afterhours — each sweep, and what it should have taken (139)
   Loads the chain as the setup has it (00…135), then 139 twice, and asks:
     the two reads are security definer, stable, with a fixed search_path; the public
       key and a member may call them, a role without a grant may not
     cron_jobs(): without the cron schema no row; with it one row per job, each with its
       own last good and last failed run (not the clock's), never its command or messages
     retention_overdue(): one row per kept table; a row a day past its period counts, a
       row inside its period or inside the day of grace does not, nor a row its sweep
       keeps (an open report, an unsettled appeal, feedback not done, a guest seen lately,
       an account that is not a guest); after the sweeps run, every count is zero
     nothing of a person comes back: no id, no address, no text planted in the rows
     tools/health.mjs reads them as they are: run against a fake PostgREST that answers
       these two from this database, it is green when all is well, red for a job a night
       late and for a row past its period */

import { PGlite } from "@electric-sql/pglite";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { EXPECTED_SQL } from "../tools/expected-sql.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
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
const mine = await read("../sql/139_sweep_checks.sql");
await db.exec(mine);
/* a second paste must not trip over the first */
await db.exec(mine);

const asAnon = () => db.exec(`set role anon; set request.jwt.claims = '';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const q = async (sql) => db.query(sql);
const rows = async (sql) => (await db.query(sql)).rows;
const one = async (sql) => (await db.query(sql)).rows[0];
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const overdue = async () => {
  await asAnon();
  const r = await rows(`select * from public.retention_overdue()`);
  await asService();
  return Object.fromEntries(r.map((x) => [x.what, x.overdue]));
};
const KEPT = ["push_outbox", "reports", "appeals", "notices", "notifications", "banned_marks",
  "account_deletions", "feedback", "client_errors", "guests"];

console.log("\n— the two reads, as made —");
for (const fn of ["cron_jobs", "retention_overdue"]) {
  const p = await one(`select prosecdef, provolatile, proconfig from pg_proc where oid = 'public.${fn}()'::regprocedure`);
  check(p.prosecdef && p.provolatile === "s" && JSON.stringify(p.proconfig) === '["search_path=public"]',
    `${fn}(): security definer, stable, search_path fixed`, JSON.stringify(p));
  const g = await one(`select has_function_privilege('anon', 'public.${fn}()', 'execute') a,
                              has_function_privilege('authenticated', 'public.${fn}()', 'execute') m`);
  check(g.a && g.m, `${fn}(): the public key and a member may call it`);
}
await db.exec(`create role nobody_granted nologin`);
for (const fn of ["cron_jobs", "retention_overdue"]) {
  const p = await one(`select has_function_privilege('nobody_granted', 'public.${fn}()', 'execute') x`);
  check(p.x === false, `${fn}(): revoked from public (a role with no grant may not call it)`);
}

console.log("\n— the columns health.mjs reads —");
const health = await readFile(new URL("../tools/health.mjs", import.meta.url), "utf8");
await asAnon();
const jobCols = (await q(`select * from public.cron_jobs()`)).fields.map((f) => f.name);
const dueCols = (await q(`select * from public.retention_overdue()`)).fields.map((f) => f.name);
await asService();
check(JSON.stringify(jobCols) === '["jobname","active","last_ok","last_failed"]', "cron_jobs(): jobname, active, last_ok, last_failed", jobCols.join(","));
check(JSON.stringify(dueCols) === '["what","overdue"]', "retention_overdue(): what, overdue", dueCols.join(","));
check(/call\("cron_jobs"\)/.test(health) && /call\("retention_overdue"\)/.test(health), "health.mjs calls both by these names");
const jobRead = [...new Set([...health.matchAll(/\bj\??\.(\w+)/g)].map((m) => m[1]))];
const dueRead = [...new Set([...health.matchAll(/\bo\.(\w+)/g)].map((m) => m[1]))];
check(jobRead.length && jobRead.every((c) => jobCols.includes(c)), "every column health.mjs reads of a job is there", jobRead.join(","));
check(dueRead.length && dueRead.every((c) => dueCols.includes(c)), "every column health.mjs reads of a count is there", dueRead.join(","));

console.log("\n— without the cron schema —");
await asAnon();
check((await rows(`select * from public.cron_jobs()`)).length === 0, "cron_jobs(): no row, no error");
await asService();

console.log("\n— an empty world: nothing past its period —");
{
  const o = await overdue();
  check(JSON.stringify(Object.keys(o)) === JSON.stringify(KEPT), "one row per kept table, in the sweeps' order", Object.keys(o).join(","));
  check(Object.values(o).every((n) => n === 0), "every count is zero", JSON.stringify(o));
}

/* ------------------------------------------------------------ the rows
   For each table: one row a day and more past its period (counts), one past its period
   but inside the day of grace (does not), one well inside (does not), and the rows its
   sweep keeps whatever their age (do not). Everything a person could be known by is
   planted in them, to look for it in the answers. */
const id = (c, n) => `${c.repeat(8)}-${n}${n}${n}${n}-${n}${n}${n}${n}-${n}${n}${n}${n}-${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}`;
const P = { ada: id("a", "9"), lena: id("b", "9"), tobi: id("c", "9") };
const G = { old: id("d", "9"), seen: id("e", "9"), grace: id("f", "9") };
const MAIL = (h) => `${h}.mail@private.x`;
const SECRET = "a-sentence-only-ada-would-write";
for (const [h, u] of Object.entries(P)) {
  await db.exec(`insert into auth.users (id, email, created_at) values ('${u}', '${MAIL(h)}', now() - interval '400 days');
                 update public.profiles set handle = '${h}', display_name = '${h} name' where id = '${u}'`);
}
await db.exec(`insert into auth.users (id, email, is_anonymous, created_at) values
  ('${G.old}', null, true, now() - interval '40 days'),
  ('${G.seen}', null, true, now() - interval '40 days'),
  ('${G.grace}', null, true, now() - interval '30 days 12 hours');
  update public.profiles set last_seen_at = now() - interval '40 days' where id = '${G.old}';
  update public.profiles set last_seen_at = now() - interval '5 days' where id = '${G.seen}';
  update public.profiles set last_seen_at = now() - interval '30 days 12 hours' where id = '${G.grace}';`);

const A = P.ada, L = P.lena;
await db.exec(`
  insert into public.push_outbox (user_id, kind, key, data, created_at, sent_at) values
    ('${A}', 'digest', 'po-sent-late',  '{"to":"${MAIL("ada")}"}', now() - interval '40 days', now() - interval '31 days 1 hour'),
    ('${A}', 'digest', 'po-sent-grace', '{}', now() - interval '40 days', now() - interval '30 days 12 hours'),
    ('${A}', 'digest', 'po-sent-young', '{}', now() - interval '10 days', now() - interval '10 days'),
    ('${A}', 'digest', 'po-unsent-late','{}', now() - interval '8 days 1 hour', null),
    ('${A}', 'digest', 'po-unsent-grace','{}', now() - interval '7 days 12 hours', null);
  insert into public.reports (reporter_id, kind, target, reason, handled, created_at) values
    ('${A}', 'profile', '${L}', '${SECRET}', true,  now() - interval '1 year 2 days'),
    ('${A}', 'comment', 'c-grace', 'spam spam', true,  now() - interval '1 year 12 hours'),
    ('${A}', 'comment', 'c-open',  'spam spam', false, now() - interval '3 years'),
    ('${L}', 'profile', '${A}', 'rude words', true,  now() - interval '30 days');
  insert into public.appeals (user_id, body, created_at, settled_at, outcome) values
    ('${A}', '${SECRET} — please look again', now() - interval '2 years', now() - interval '1 year 2 days', 'keep'),
    ('${A}', 'a second long objection here', now() - interval '2 years', now() - interval '1 year 12 hours', 'keep'),
    ('${L}', 'an objection never answered.', now() - interval '3 years', null, null);
  insert into public.notices (user_id, kind, data, created_at) values
    ('${A}', 'removed', '{"why":"${SECRET}"}', now() - interval '91 days 1 hour'),
    ('${A}', 'removed', '{}', now() - interval '90 days 12 hours'),
    ('${A}', 'removed', '{}', now() - interval '10 days');
  insert into public.notifications (user_id, actor_id, kind, key, created_at) values
    ('${A}', '${L}', 'match', 'n-late',  now() - interval '91 days 1 hour'),
    ('${A}', '${L}', 'match', 'n-grace', now() - interval '90 days 12 hours'),
    ('${A}', '${L}', 'match', 'n-young', now() - interval '1 day');
  insert into public.banned_marks (mark, handle, at) values
    ('${"1".repeat(64)}', 'tobi', now() - interval '12 months 2 days'),
    ('${"2".repeat(64)}', 'lena', now() - interval '12 months 12 hours'),
    ('${"3".repeat(64)}', 'ada',  now() - interval '3 months');
  insert into public.account_deletions (mark, deleted_at, purge_after) values
    ('${"a".repeat(64)}', now() - interval '32 days', now() - interval '2 days'),
    ('${"b".repeat(64)}', now() - interval '30 days 12 hours', now() - interval '12 hours'),
    ('${"c".repeat(64)}', now(), now() + interval '30 days');
  -- the status follows handled on insert (feedback_state, 126): handled = DONE
  insert into public.feedback (author_id, contact, kind, body, handled, created_at) values
    ('${A}', '${MAIL("ada")}', 'idea', '${SECRET} in feedback', true, now() - interval '1 year 2 days'),
    ('${A}', null, 'idea', 'a feedback in its grace day', true, now() - interval '1 year 12 hours'),
    ('${A}', null, 'idea', 'a feedback nobody has done', false, now() - interval '3 years'),
    ('${A}', null, 'idea', 'a feedback seen, not done.', false, now() - interval '3 years');
  update public.feedback set status = 'SEEN' where body = 'a feedback seen, not done.';
  insert into public.client_errors (user_id, message, at) values
    ('${A}', '${SECRET} at ${MAIL("ada")}', now() - interval '31 days 1 hour'),
    ('${A}', 'boom', now() - interval '30 days 12 hours'),
    ('${A}', 'boom', now() - interval '2 days');`);

console.log("\n— one row a day past its period, in each table —");
const before = await overdue();
/* push_outbox has two periods (sent 30 days, unsent 7): one late row under each */
for (const t of KEPT) {
  const want = t === "push_outbox" ? 2 : 1;
  check(before[t] === want, `${t}: ${want} (not the one in its day of grace, not the young one, not the kept one)`, String(before[t]));
}

console.log("\n— the guest read as guests_prune reads it —");
await db.exec(`alter table auth.users add column if not exists last_sign_in_at timestamptz;
               update auth.users set last_sign_in_at = now() - interval '2 days' where id = '${G.old}'`);
check((await overdue()).guests === 0, "a guest who signed in lately is not past its period");
await db.exec(`update auth.users set last_sign_in_at = null where id = '${G.old}'`);
check((await overdue()).guests === 1, "without a sign-in, the guest seen 40 days ago counts again");

console.log("\n— nothing of a person comes back —");
{
  await asAnon();
  const answer = JSON.stringify(await rows(`select * from public.retention_overdue()`));
  await asService();
  const planted = [...Object.values(P), ...Object.values(G), ...Object.keys(P).map(MAIL), SECRET, "tobi", "lena"];
  check(planted.every((s) => !answer.includes(s)), "no id, address, handle or text of the planted rows", answer);
  check(!/@|[0-9a-f]{8}-[0-9a-f]{4}-/.test(answer), "no address and no id of any shape");
  const shapes = JSON.parse(answer);
  check(shapes.every((r) => KEPT.includes(r.what) && Number.isInteger(r.overdue) && Object.keys(r).length === 2),
    "each row is a fixed table name and a whole number, nothing more");
}

console.log("\n— the sweeps run: every count is zero —");
await asService();
await db.exec(`select public.retention_prune(); select public.feedback_prune(); select public.account_deletions_prune();
               select public.guests_prune(30); delete from public.client_errors where at < now() - interval '30 days';`);
{
  const after = await overdue();
  check(Object.values(after).every((n) => n === 0), "after retention_prune, notice_prune, feedback_prune, account_deletions_prune, guests_prune and the error prune: all zero", JSON.stringify(after));
  const kept = await one(`select (select count(*) from public.reports where not handled)::int r,
                                 (select count(*) from public.appeals where settled_at is null)::int a,
                                 (select count(*) from public.feedback where status <> 'DONE')::int f,
                                 (select count(*) from auth.users where id = '${G.seen}')::int g`);
  check(kept.r === 1 && kept.a === 1 && kept.f === 2 && kept.g === 1, "what the sweeps keep, they kept (open report, open appeal, feedback not done, a guest seen lately)", JSON.stringify(kept));
}

/* ------------------------------------------------------------ pg_cron
   A bare stand-in for the two tables Supabase has, with the columns that matter and
   the two that must not leak: the job's command and a run's message. */
const JOBS = ["afterhours-push-flush", "afterhours-push-hourly", "afterhours-group-hourly",
  "afterhours-drop-past", "client-errors-prune", "afterhours-retention",
  "afterhours-guests-prune", "afterhours-feedback-prune", "afterhours-deletions-prune"];
await db.exec(`create schema cron;
  create table cron.job (jobid bigserial primary key, schedule text, command text, username text default 'postgres',
                         active boolean default true, jobname text);
  create table cron.job_run_details (runid bigserial primary key, jobid bigint, status text, return_message text,
                                     command text, start_time timestamptz, end_time timestamptz);
  insert into cron.job (jobname, schedule, command) select n, '0 * * * *', 'select ''${MAIL("ada")}''' from unnest(array[${JOBS.map((j) => `'${j}'`).join(",")}]) n;
  insert into cron.job (jobname, schedule, command, active) values ('old-one', '0 0 * * *', 'select 1', false);
  insert into cron.job_run_details (jobid, status, end_time, return_message, command)
    select jobid, 'succeeded', now() - interval '1 hour', '1 row ${SECRET}', command from cron.job where jobname like 'afterhours-%' or jobname = 'client-errors-prune';
  update cron.job_run_details set end_time = now() - interval '3 minutes' where jobid = (select jobid from cron.job where jobname = 'afterhours-push-flush');
  update cron.job_run_details set end_time = now() - interval '72 hours' where jobid = (select jobid from cron.job where jobname = 'afterhours-retention');
  insert into cron.job_run_details (jobid, status, end_time, return_message)
    select jobid, 'failed', now() - interval '2 hours', 'ERROR: ${MAIL("ada")}' from cron.job where jobname = 'afterhours-retention';`);

console.log("\n— with pg_cron: each job its own —");
{
  await asAnon();
  const r = await rows(`select * from public.cron_jobs()`);
  await asService();
  const by = Object.fromEntries(r.map((j) => [j.jobname, j]));
  const h = (t) => (t ? (Date.now() - new Date(t).getTime()) / 3600e3 : null);
  check(r.length === 10, "one row per job, the inactive one too", String(r.length));
  check(JOBS.every((j) => by[j]?.active === true) && by["old-one"]?.active === false, "active as scheduled");
  check(Math.abs(h(by["afterhours-retention"].last_ok) - 72) < 0.1, "the nightly prune's own last good run (72 h), not push-flush's 3 minutes", String(h(by["afterhours-retention"].last_ok)));
  check(Math.abs(h(by["afterhours-retention"].last_failed) - 2) < 0.1, "its last failed run", String(by["afterhours-retention"].last_failed));
  check(h(by["afterhours-push-flush"].last_ok) < 0.1 && by["afterhours-push-flush"].last_failed === null, "push-flush: three minutes ago, never failed");
  check(by["old-one"].last_ok === null, "a job that never ran: no last good run");
  const answer = JSON.stringify(r);
  check(!answer.includes("@") && !answer.includes(SECRET) && !/select/i.test(answer), "no command and no run message comes back", answer.slice(0, 200));
  await asAnon();
  const c = await one(`select * from public.cron_health()`);
  await asService();
  check(Math.abs(h(c.last_ok) * 60 - 3) < 1, "cron_health is as it was: the clock's last good run is push-flush's");
}

/* ------------------------------------------------------------ health.mjs, end to end
   A fake PostgREST: cron_jobs and retention_overdue are answered by this database as
   the public key, the rest as all is well. */
const KEY = "anon-test-key";
const ok = (t) => [401, { code: "42501", message: `permission denied for ${t}` }];
const DOORS = {
  "/rest/v1/rpc/handle_to_id": [406, { code: "PGRST106", message: "The schema must be one of the following: public" }],
  "/rest/v1/rpc/profile_me": ok("function"), "/rest/v1/rpc/staff_reports": ok("function"),
  "/rest/v1/profiles?is_admin": ok("table"), "/rest/v1/profiles": [200, []], "/rest/v1/swipes": [200, []],
  "/rest/v1/banned_marks": ok("table"), "/rest/v1/identity_links": ok("table"), "/rest/v1/notifications": ok("table"),
  "/rest/v1/reports": ok("table"), "/rest/v1/push_tokens": ok("table"), "/rest/v1/dm_messages": ok("table"),
  "/rest/v1/events": [200, [{ id: "e1" }]],
};
const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const send = (res, [status, body], extra = {}) => { res.writeHead(status, { "Content-Type": "application/json", ...extra }); res.end(JSON.stringify(body)); };
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const p = url.pathname;
  if (req.method === "POST" && p.startsWith("/rest/v1/rpc/")) {
    const fn = p.slice("/rest/v1/rpc/".length);
    if (fn === "cron_jobs" || fn === "retention_overdue") {
      await asAnon();
      const r = await rows(`select * from public.${fn}()`);
      await asService();
      return send(res, [200, r]);
    }
    if (fn === "health") return send(res, [200, [{ events: 120, published: 100, comments: 0, people: 3, newest_synced: ago(5), outbox_stuck: 0 }]]);
    if (fn === "cron_health") return send(res, [200, [{ jobs: JOBS.length, last_ok: ago(0.05), failed_24h: 0 }]]);
    if (fn === "staff_backlog") return send(res, [200, [{ reports_waiting: 0, appeals_waiting: 0, nights_waiting: 0 }]]);
    if (fn === "migrations_applied") return send(res, [200, EXPECTED_SQL.map((name) => ({ name, hash: null }))]);
    return send(res, [404, { code: "PGRST202", message: "Could not find the function public." + fn }]);
  }
  if (req.method === "GET") {
    if (p === "/rest/v1/events" && url.searchParams.has("starts_at")) return send(res, [200, []], { "Content-Range": "*/0" });
    const k = p === "/rest/v1/profiles" && url.searchParams.get("select") === "is_admin" ? "/rest/v1/profiles?is_admin" : p;
    if (DOORS[k]) return send(res, DOORS[k]);
  }
  return send(res, [404, { code: "PGRST205", message: "not in this fake" }]);
});
await new Promise((go) => server.listen(0, "127.0.0.1", go));
const ADDRESS = `http://127.0.0.1:${server.address().port}`;
const run = () => new Promise((go) => {
  const env = { ...process.env };
  delete env.GITHUB_REPOSITORY; delete env.BACKUP_REPO;
  const child = spawn(process.execPath, ["tools/health.mjs", ADDRESS, KEY], { cwd: ROOT, env });
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (out += d));
  child.on("close", (code) => go({ code, out, red: (out.split("\nRED:")[1] || "").split("\nwants attention:")[0] }));
});

console.log("\n— health.mjs against these two —");
{
  let r = await run();
  check(r.code === 1 && /sweeps\s+8\/9 ran in time/.test(r.out) && /sweep afterhours-retention last ran well 72\.0 hours ago/.test(r.red),
    "a nightly prune 72 hours late: red, by its name", r.out);
  check(!/not applied/.test(r.out), "health.mjs finds both functions (no 'not applied')");

  await db.exec(`insert into cron.job_run_details (jobid, status, end_time) select jobid, 'succeeded', now() - interval '1 hour' from cron.job where jobname = 'afterhours-retention'`);
  r = await run();
  check(r.code === 0 && /sweeps\s+9\/9 ran in time/.test(r.out) && /past their period\s+none/.test(r.out), "all ran in time, nothing past its period: green", r.out);
  check(/cron jobs this check does not know: old-one/.test(r.out), "a job it does not know only wants attention");

  await db.exec(`insert into public.notifications (user_id, kind, key, created_at) values ('${A}', 'match', 'n-late-2', now() - interval '92 days')`);
  r = await run();
  check(r.code === 1 && /past their period\s+notifications 1/.test(r.out) && /1 row\(s\) in notifications are past their period/.test(r.red),
    "a notification past its period: red, by its table", r.out);
}
server.close();

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
