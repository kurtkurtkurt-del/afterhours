/* afterhours — the two tools used before a release touches the live database
   tools/rehearse.mjs runs the missing files in one transaction on the real rows and always
   rolls back; tools/snapshot.mjs copies every table, people's included, read-only. Both
   cores take a query function, so here they run on PGlite: the rehearsal of 120…131 on a
   database that stopped at 119 passes and leaves no trace; a file that clashes with old
   rows is named with its code and line and leaves no trace either; the pre-scan refuses
   what would end the transaction and lets plpgsql bodies through; a file that deletes rows
   is a warning; a probe may only ask; the snapshot keeps every value exactly, hashes and
   counts right, catches a changed file, and sends nothing that writes; neither tool
   prints an address or a row. */

import { PGlite } from "@electric-sql/pglite";
import { readFile, mkdtemp, readdir, stat, writeFile, rm, appendFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { EXPECTED_SQL } from "../tools/expected-sql.mjs";
import { rehearse, missingFiles, scanSql, checkProbe, redactDetail, EXIT } from "../tools/lib/rehearse-core.mjs";
import { takeSnapshot, verifySnapshot, scrubSecrets } from "../tools/lib/snapshot-core.mjs";

const read = (y) => readFile(new URL(y, import.meta.url), "utf8");
let passed = 0, failed = 0;
const check = (k, name, extra = "") => {
  if (k) { passed++; console.log("  ✓ " + name); }
  else { failed++; console.log("  ✗ " + name + (extra ? "  → " + extra : "")); }
};
process.on("unhandledRejection", (e) => { console.log("\nERROR: " + ((e && e.message) || e)); if (e && e.where) console.log(e.where); process.exit(1); });

/* the query function the cores get: one statement with params, several without (as pg's
   simple protocol); every text sent is kept in `sent` */
const queryOf = (db, sent = []) => async (text, params) => {
  sent.push(text);
  if (params && params.length) return db.query(text, params);
  const r = await db.exec(text);
  return r[r.length - 1] || { rows: [] };
};
const collect = () => { const lines = []; const log = (l) => lines.push(String(l)); log.lines = lines; return log; };

const TOP = EXPECTED_SQL.indexOf("119_spark_kinds_3.sql");
const NEW = EXPECTED_SQL.slice(TOP + 1);
const ROOT = fileURLToPath(new URL("..", import.meta.url));

// ------------------------------------------------------------ a database that stopped at 119

const db = new PGlite();
await db.exec(await read("../test/supabase-shim.sql"));
await db.exec(`do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;`);
for (const f of EXPECTED_SQL.slice(0, TOP + 1)) await db.exec(await read("../sql/" + f));
const one = async (sql, p) => (await db.query(sql, p)).rows[0];
const rows = async (sql, p) => (await db.query(sql, p)).rows;

const [ADA, LENA, TOBI, DAN] = ["a", "b", "c", "d"].map((c) => `${c.repeat(8)}-1111-1111-1111-${c.repeat(12)}`);
const SECRETS = ["ada-secret@example.test", "lena-secret@example.test", "Secret Ada", "SECRET-DM-BODY", "secret reason text", "secret comment"];
await db.exec(`reset role; set request.jwt.claims = '';
  insert into auth.users (id, email) values ('${ADA}', 'ada-secret@example.test'), ('${LENA}', 'lena-secret@example.test'),
    ('${TOBI}', 'tobi-secret@example.test'), ('${DAN}', 'dan-secret@example.test');
  update public.profiles set handle = 'ada', display_name = 'Secret Ada' where id = '${ADA}';
  update public.profiles set handle = 'lena' where id = '${LENA}';
  insert into public.friendships (requester_id, addressee_id, status) values ('${ADA}', '${LENA}', 'accepted'), ('${TOBI}', '${ADA}', 'pending');
  insert into public.blocks (blocker_id, blocked_id) values ('${DAN}', '${TOBI}');
  insert into public.reports (reporter_id, kind, target, reason) values ('${ADA}', 'profile', '${DAN}', 'secret reason text');`);
const thread = (await one(`insert into public.dm_threads (a, b) values ('${ADA}', '${LENA}') returning id`)).id;
await db.exec(`insert into public.dm_messages (thread_id, user_id, body) values ('${thread}', '${ADA}', 'SECRET-DM-BODY')`);
const ev = await one(`select id from public.events order by starts_at limit 1`);
await db.exec(`insert into public.comments (event_id, author_id, author_name, body) values ('${ev.id}', '${ADA}', 'Secret Ada', 'secret comment')`);

/* everything a rehearsal could leave behind */
const fingerprint = async () => {
  const tables = (await rows(`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`)).map((r) => r.table_name);
  const counts = {};
  for (const t of tables) counts[t] = (await one(`select count(*)::int as n from public."${t}"`)).n;
  return JSON.stringify({
    migrations: (await rows(`select name, applied_at from public.migrations order by name`)),
    counts,
    columns: (await rows(`select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' order by 1, 2`)),
    procs: (await one(`select count(*)::int as n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname in ('public', 'auth')`)).n,
    triggers: (await one(`select count(*)::int as n from pg_trigger where not tgisinternal`)).n,
    policies: (await one(`select count(*)::int as n from pg_policy`)).n,
    indexes: (await one(`select count(*)::int as n from pg_indexes where schemaname = 'public'`)).n,
    constraints: (await one(`select count(*)::int as n from pg_constraint c join pg_namespace s on s.oid = c.connamespace where s.nspname = 'public'`)).n,
    users: (await one(`select count(*)::int as n from auth.users`)).n,
  });
};
const files = async (names) => Promise.all(names.map(async (f) => ({ name: f, sql: await read("../sql/" + f) })));
const leaks = (lines) => SECRETS.filter((s) => lines.some((l) => l.includes(s)));
const noCommitSent = (sent) => !sent.some((t) => /^\s*(commit|end|abort)\b/i.test(t));

console.log("\n— the rehearsal of 120…131 on a database that stopped at 119 —");
let firstRunMs = 0;
{
  const sent = [], log = collect();
  const q = queryOf(db, sent);
  const missing = await missingFiles(q, EXPECTED_SQL);
  check(JSON.stringify(missing) === JSON.stringify(NEW), `missing is 120…131 (${missing.length}), the way migrate.mjs counts`, missing.join());
  const before = await fingerprint();
  const probe = { name: "q.sql", sql: "-- after the files\nselect count(*)::int as n from public.profiles where status = 'ACTIVE';" };
  const t0 = Date.now();
  const r = await rehearse({ query: q, files: await files(missing), probe, log });
  firstRunMs = Date.now() - t0;
  check(r.code === EXIT.OK, "all twelve go through: exit 0", `${r.code} ${r.failed && r.failed.name} ${r.failed && r.failed.message}`);
  /* the count follows the file list (120…131 at first, 132…134 since the close) */
  check(r.applied.length === NEW.length, "each one was applied and timed", String(r.applied.length));
  check(r.health.some((h) => h.startsWith(`public.migrations would gain ${NEW.length}`)), "the summary names every stamp (twelve before the close)", r.health[0]);
  check(r.health.some((h) => /^profiles by status: ACTIVE 4$/.test(h)), "profiles by status, as numbers (120's column, seen inside the transaction)", r.health.join(" | "));
  check(r.health.some((h) => /^friendships: 2 rows/.test(h)) && r.health.some((h) => /^blocks: 1 rows/.test(h)) && r.health.some((h) => /^reports: 1 rows/.test(h)),
    "friendships, blocks, reports counted");
  check(r.probe.length === 1 && r.probe[0].rows[0].n === 4, "the probe ran after the files, inside the transaction", JSON.stringify(r.probe));
  check(r.info.some((i) => i.startsWith("public.profiles: new columns") && i.includes("status")), "new columns are listed as information", r.info.join(" | "));
  check(r.warnings.length === 0, "no table lost rows", r.warnings.join(" | "));
  check(await fingerprint() === before, "afterwards: migrations, row counts, columns, functions, triggers, policies, indexes as before");
  check(log.lines.some((l) => l.includes("nothing was kept")), "it says so: nothing was kept");
  check(noCommitSent(sent), "no commit / end / abort was ever sent");
  check(sent.includes("rollback"), "a rollback was sent");
  check(sent.some((t) => /^set local lock_timeout = '4s'$/.test(t)) && sent.some((t) => /^set local statement_timeout = '120s'$/.test(t))
    && sent.some((t) => /^set local idle_in_transaction_session_timeout = '180s'$/.test(t)), "the three timeouts are set local");
  check(leaks(log.lines).length === 0, "the output holds no row content", leaks(log.lines).join());
  console.log(`    (the rehearsal of 120…131 took ${firstRunMs} ms on PGlite)`);
}

console.log("\n— a file that deletes rows is a warning —");
{
  // both directions of one pair: 123 keeps the accepted one and deletes the other
  await db.exec(`insert into public.friendships (requester_id, addressee_id, status) values ('${LENA}', '${ADA}', 'pending')`);
  const before = await fingerprint();
  const log = collect();
  const r = await rehearse({ query: queryOf(db), files: await files(NEW), log });
  check(r.code === EXIT.OK, "it still goes through", String(r.code));
  check(r.warnings.some((w) => w.startsWith("public.friendships: 3 → 2 rows")), "WARNING public.friendships: 3 → 2", r.warnings.join(" | "));
  check(log.lines.some((l) => l.startsWith("WARNING public.friendships")), "and the screen shows it");
  check(await fingerprint() === before, "the deleted row is back after the rollback");
  await db.exec(`delete from public.friendships where requester_id = '${LENA}' and addressee_id = '${ADA}'`);
}

console.log("\n— a file that clashes with old rows: named, coded, located, undone —");
{
  // before 125 a body of spaces was allowed (1…1000 characters); 125's check wants a word
  await db.exec(`insert into public.dm_messages (thread_id, user_id, body) values ('${thread}', '${LENA}', '   ')`);
  const before = await fingerprint();
  const sent = [], log = collect();
  const r = await rehearse({ query: queryOf(db, sent), files: await files(NEW), log });
  const text = await read("../sql/125_dms.sql");
  const want = text.split("\n").findIndex((l) => l.startsWith("alter table public.dm_messages add constraint dm_messages_body_check")) + 1;
  check(r.code === EXIT.BROKE, "exit 1: a file broke", String(r.code));
  check(r.failed && r.failed.name === "125_dms.sql", "the file: 125_dms.sql", r.failed && r.failed.name);
  check(r.failed && r.failed.code === "23514", "the code: 23514 (check violation)", r.failed && r.failed.code);
  check(r.failed && r.failed.line === want, `the line: 125_dms.sql:${want}`, r.failed && String(r.failed.line));
  check(r.applied.map((a) => a.name).join() === NEW.slice(0, 5).join(), "120…124 had gone through before it", r.applied.map((a) => a.name).join());
  check(log.lines.some((l) => l.includes("not tried") && l.includes("126_reports.sql") && l.includes("131_alignment_joins.sql")), "126…131 were not tried");
  check(!sent.includes(await read("../sql/126_reports.sql")) && sent.includes(text), "125 was sent, 126 was not");
  check(await fingerprint() === before, "and everything is as it was: 120…124 undone too");
  check(noCommitSent(sent), "no commit was sent");
  check(log.lines.some((l) => l.includes("nothing was kept")), "nothing was kept");
  check(leaks(log.lines).length === 0, "no row content in the report", leaks(log.lines).join());
  await db.exec(`delete from public.dm_messages where body = '   '`);
}

console.log("\n— a made-up 999_bad.sql: the line, from the position or by running it statement by statement —");
{
  const runtime = { name: "999_bad.sql", sql: "-- breaks on purpose\ncreate table public.rehearse_tmp (id int primary key, email text);\ninsert into public.rehearse_tmp values (1, 'x-secret@example.test');\ninsert into public.rehearse_tmp values (1, 'y');\nselect 1;\n" };
  const before = await fingerprint();
  const log = collect();
  const r = await rehearse({ query: queryOf(db), files: [runtime], log });
  check(r.code === EXIT.BROKE && r.failed.code === "23505" && r.failed.line === 4, "a duplicate key, no position: 999_bad.sql:4, code 23505", JSON.stringify(r.failed));
  check(r.failed.detail === "Key (id)=(values hidden) already exists.", "the detail keeps the column, hides the value", r.failed.detail);
  check(!log.lines.some((l) => l.includes("x-secret")), "no value on the screen");
  const syntax = { name: "998_typo.sql", sql: "select 1;\n\n  selec 2;\n" };
  const r2 = await rehearse({ query: queryOf(db), files: [syntax], log: collect() });
  check(r2.code === EXIT.BROKE && r2.failed.code === "42601" && r2.failed.line === 3, "a typo: 998_typo.sql:3 from the error position", JSON.stringify(r2.failed));
  check(await fingerprint() === before, "no rehearse_tmp left behind");
}

console.log("\n— the pre-scan —");
{
  const refuse = (sql) => scanSql(sql).problems.length > 0;
  check(refuse("create table x (a int);\ncommit;\n"), "a bare commit; is refused");
  check(scanSql("select 1;\n\n COMMIT ;").problems[0].line === 3, "with its line");
  check(refuse("begin;\nselect 1;"), "begin; is refused");
  check(refuse("start transaction;"), "start transaction is refused");
  check(refuse("end;"), "end; is refused (it is a commit)");
  check(refuse("rollback;"), "rollback; is refused");
  check(refuse("create index concurrently i on t (a);") && refuse("create unique index concurrently if not exists i on t (a);") && refuse("drop index concurrently i;"),
    "create / drop index concurrently are refused");
  check(refuse("vacuum analyze t;") && refuse("create database x;") && refuse("alter system set work_mem = '1GB';"), "vacuum, create database, alter system are refused");
  check(refuse("set lock_timeout = 0;") && refuse("set statement_timeout to 0;"), "a file may not lift the rehearsal's timeouts");
  check(refuse("do $$ begin update t set a = 1; commit; end $$;"), "a commit inside a do block is refused");
  check(!refuse(`create or replace function f() returns int language plpgsql as $$
begin
  if true then
    return 1;
  end if;
end;
$$;`), "a plpgsql function with begin … end; is not refused");
  check(!refuse("do $$ begin perform 1; end $$;\ndo $body$\nbegin\n  raise notice 'x';\nend\n$body$;"), "do $$ begin … end $$; blocks are not refused");
  check(!refuse("-- commit\n/* begin; commit; */\nselect 'commit', 'begin;', E'it\\'s; commit';\nselect \"commit\" from t;"), "-- commit, /* commit */, 'commit' and \"commit\" are not refused");
  check(!refuse("create function g() returns int language sql begin atomic select case when true then 1 else 2 end; select 2; end;"),
    "a begin atomic body (its inner ; and end) is not refused");
  const real = [];
  for (const f of NEW) { const p = scanSql(await read("../sql/" + f)).problems; if (p.length) real.push(`${f}:${p[0].line} ${p[0].reason}`); }
  check(real.length === 0, "the real 120…131 all pass the pre-scan", real.join(" | "));
  const all = [];
  for (const f of EXPECTED_SQL) { const p = scanSql(await read("../sql/" + f)).problems; if (p.length) all.push(`${f}:${p[0].line}`); }
  check(all.length === 0, "and so does every file in EXPECTED_SQL", all.join(" | "));
  const sent = [], log = collect();
  const r = await rehearse({ query: queryOf(db, sent), files: [{ name: "x.sql", sql: "select 1;\ncommit;\n" }], log });
  check(r.code === EXIT.REFUSED && sent.length === 0, "a refused file: exit 2, and not one statement was sent", `${r.code} ${sent.length}`);
  check(log.lines.some((l) => l.startsWith("REFUSED x.sql:2")), "it names x.sql:2", log.lines[0]);
}

console.log("\n— the probe asks, it does not change —");
{
  check(!checkProbe("delete from public.profiles;").ok, "delete is refused");
  check(!checkProbe("select 1;\nupdate public.profiles set bio = '';").ok, "an update after a select is refused");
  check(!checkProbe("with x as (delete from public.blocks returning 1) select * from x;").ok, "a delete hidden in a with is refused");
  check(!checkProbe("select * into public.copy from public.profiles;").ok, "select … into is refused");
  check(!checkProbe("select nextval('public.reports_id_seq');").ok, "nextval is refused (a sequence does not roll back)");
  check(checkProbe("-- counts\nselect count(*) from public.profiles;\nwith x as (select 1) select * from x;\nexplain select 1;").ok, "select, with, explain pass");
  const sent = [];
  const r = await rehearse({ query: queryOf(db, sent), files: await files(NEW), probe: { name: "p.sql", sql: "select 1;\ninsert into public.blocks values (null, null);" }, log: collect() });
  check(r.code === EXIT.REFUSED && sent.length === 0, "a rehearsal with such a probe does not start", `${r.code} ${sent.length}`);
}

console.log("\n— the tools themselves: no --write, no --commit, no commit in the code —");
{
  const sources = [await read("../tools/rehearse.mjs"), await read("../tools/lib/rehearse-core.mjs")];
  check(!sources.some((s) => /query\(\s*[`'"][^`'"]*\bcommit\b/i.test(s)), "no query(…) in the rehearsal sends a commit");
  check(!sources.some((s) => /"--(write|commit)"/.test(s)), "neither file knows --write or --commit");
  const fake = "postgres://leakuser:leakpass99@127.0.0.1:1/leakdb";
  const env = { ...process.env, SUPABASE_DB_URL: fake };
  for (const flag of ["--write", "--commit"]) {
    const p = spawnSync(process.execPath, ["tools/rehearse.mjs", flag], { cwd: ROOT, env, encoding: "utf8" });
    check(p.status === EXIT.REFUSED, `rehearse ${flag}: refused, exit 2`, String(p.status));
  }
  await writeFile(join(tmpdir(), "afterhours-bad-probe.sql"), "update public.profiles set bio = '';\n");
  const pb = spawnSync(process.execPath, ["tools/rehearse.mjs", "--probe", join(tmpdir(), "afterhours-bad-probe.sql")], { cwd: ROOT, env, encoding: "utf8" });
  check(pb.status === EXIT.REFUSED && /REFUSED probe/.test(pb.stderr), "rehearse --probe with an update: exit 2 before connecting", pb.stderr);
  await rm(join(tmpdir(), "afterhours-bad-probe.sql"), { force: true });
  // a local address where nothing listens: the error must not carry it
  const leak = (s) => ["leakuser", "leakpass99", "127.0.0.1", "leakdb", fake].filter((x) => s.includes(x));
  const rr = spawnSync(process.execPath, ["tools/rehearse.mjs"], { cwd: ROOT, env, encoding: "utf8" });
  check(rr.status === EXIT.REFUSED && /could not connect/.test(rr.stderr), "rehearse without a server: exit 2", `${rr.status} ${rr.stderr}`);
  check(leak(rr.stdout + rr.stderr).length === 0, "and no address in what it printed", leak(rr.stdout + rr.stderr).join());
  const backupDir = join(ROOT, "backup");
  const had = await readdir(backupDir).catch(() => []);
  const sr = spawnSync(process.execPath, ["tools/snapshot.mjs"], { cwd: ROOT, env, encoding: "utf8" });
  check(sr.status === 1 && /could not connect/.test(sr.stderr), "snapshot without a server: exit 1", `${sr.status} ${sr.stderr}`);
  check(leak(sr.stdout + sr.stderr).length === 0, "and no address in what it printed", leak(sr.stdout + sr.stderr).join());
  check((await readdir(backupDir).catch(() => [])).length === had.length, "and no folder was made");
  const s = scrubSecrets(`connect ECONNREFUSED 10.1.2.3:5432 for postgres://u:pw@db.abcdefgh.supabase.co:5432/postgres via aws-0-eu.pooler.supabase.com, user "postgres.abcdefgh"`,
    "postgres://postgres.abcdefgh:pw@db.abcdefgh.supabase.co:5432/postgres");
  check(!/10\.1\.2\.3|supabase|abcdefgh|pw/.test(s), "scrubSecrets hides address, host, user, IP", s);
}

// ------------------------------------------------------------ the snapshot

console.log("\n— the snapshot: every value exactly, read-only —");
const snap = new PGlite();
await snap.exec(await read("../test/supabase-shim.sql"));
await snap.exec(await read("../sql/00_migrations.sql"));
await snap.exec(`
  create table public.weird (id bigint primary key, b bytea, j jsonb, js json, a bigint[], tx text[], ts timestamptz,
                             d date, n numeric, f float8, nul text, big bytea);
  insert into public.weird values
    (9007199254740993, '\\xdeadbeef00ff', '{"k": [1, 2.50, null, "şğıİöüç"], "n": {"z": true}}', '{"a": 1}',
     array[9007199254740993, -1], array['a"b', null, 'line
two'], '2026-01-02 03:04:05.123456+00', '2028-02-29', 12345678901234567890.123456789, 0.1, null,
     decode(repeat('ab', 100), 'hex')),
    (2, null, null, null, null, null, null, null, null, null, null, null),
    (-5, '', 'null', '[]', '{}', '{}', '-infinity', '0001-01-01', 'NaN', 'Infinity', 'x', null);
  create table public.nopk (x text);
  insert into public.nopk values ('b'), ('a'), (null);
  create table public.empty (id int primary key);
  create table public.many (id int primary key, v text);
  insert into public.many select g, 'v' || g from generate_series(1, 2500) g;
  insert into auth.users (id, email) values ('${ADA}', 'ada-secret@example.test');`);
const root = await mkdtemp(join(tmpdir(), "afterhours-snapshot-"));
let snapDir;
{
  const sent = [], log = collect();
  const r = await takeSnapshot({ query: queryOf(snap, sent), root, log, now: new Date("2026-12-05T10:20:30Z") });
  snapDir = r.dir;
  check(r.code === 0 && r.dir.endsWith("snapshot-20261205-102030"), "exit 0, folder snapshot-20261205-102030", `${r.code} ${r.dir}`);
  const tables = r.manifest.tables.map((t) => t.table);
  check(["public.weird", "public.nopk", "public.empty", "public.many", "public.migrations", "auth.users"].every((t) => tables.includes(t)),
    "every public base table and auth.users", tables.join());
  check(r.manifest.skipped.some((s) => s.table === "auth.identities"), "auth.identities, absent here, is listed as skipped");
  check(JSON.stringify(r.manifest.migrations) === '["00_migrations.sql"]', "the manifest names the applied migrations");
  check(/^\d+\.\d+/.test(r.manifest.server_version), "and the server version", r.manifest.server_version);

  const lines = (await readFile(join(r.dir, "public.weird.ndjson"), "utf8")).trimEnd().split("\n").map((l) => JSON.parse(l));
  const byId = Object.fromEntries(lines.map((x) => [x.id, x]));
  const w = byId["9007199254740993"];
  check(lines.length === 3 && !!w, "bigint keys come back as exact strings", Object.keys(byId).join());
  check(lines.map((x) => x.id).join() === "-5,2,9007199254740993", "rows in primary-key order");
  check(w.b && w.b.$base64 === Buffer.from("deadbeef00ff", "hex").toString("base64"), "bytea → {$base64}", JSON.stringify(w.b));
  check(Buffer.from(w.big.$base64, "base64").equals(Buffer.from("ab".repeat(100), "hex")), "a long bytea, no line breaks in its base64");
  check(JSON.stringify(w.j) === JSON.stringify({ k: [1, 2.5, null, "şğıİöüç"], n: { z: true } }), "jsonb as JSON, Turkish letters kept", JSON.stringify(w.j));
  check(JSON.stringify(w.js) === '{"a":1}', "json as JSON");
  check(JSON.stringify(w.a) === '["9007199254740993","-1"]', "bigint[] → array of exact strings", JSON.stringify(w.a));
  check(JSON.stringify(w.tx) === JSON.stringify(['a"b', null, "line\ntwo"]), "text[] with a quote, a null and a newline", JSON.stringify(w.tx));
  check(w.ts === "2026-01-02T03:04:05.123456+00:00", "timestamptz → ISO, microseconds kept", w.ts);
  check(w.d === "2028-02-29", "date as text", w.d);
  check(w.n === "12345678901234567890.123456789", "numeric → exact string", w.n);
  check(w.f === 0.1 && w.nul === null, "float8 as a number, null as null");
  const z = byId["2"];
  check(Object.keys(z).length === 12 && Object.entries(z).every(([k, v]) => k === "id" || v === null), "an all-null row keeps every column as null");
  const m = byId["-5"];
  check(m.b.$base64 === "" && m.j === null && JSON.stringify(m.js) === "[]" && JSON.stringify(m.a) === "[]" && m.ts === "-infinity" && m.n === "NaN" && m.f === "Infinity",
    "empty bytea, empty arrays, -infinity, NaN, Infinity", JSON.stringify(m));
  const many = (await readFile(join(r.dir, "public.many.ndjson"), "utf8")).trimEnd().split("\n");
  check(many.length === 2500 && JSON.parse(many[2499]).id === 2500, "2500 rows through the cursor, 1000 at a time");
  check(sent.filter((t) => /^fetch 1000 from snapshot_cursor$/.test(t)).length >= 3, "fetched in batches, not at once");
  check((await readFile(join(r.dir, "public.empty.ndjson"), "utf8")) === "", "an empty table is an empty file");

  let counts = true, hashes = true;
  for (const t of r.manifest.tables) {
    const [s, n] = t.table.split(".");
    const real = (await snap.query(`select count(*)::int as n from "${s}"."${n}"`)).rows[0].n;
    if (real !== t.rows) counts = false;
    const sha = createHash("sha256").update(await readFile(join(r.dir, t.file))).digest("hex");
    if (sha !== t.sha256) hashes = false;
  }
  check(counts, "the manifest row counts are the table counts");
  check(hashes, "the manifest sha256 are the file hashes");
  const weird = r.manifest.tables.find((t) => t.table === "public.weird");
  check(weird.columns.find((c) => c.name === "a").type === "bigint[]" && weird.columns.length === 12, "columns and types are in the manifest");

  check(((await stat(r.dir)).mode & 0o777) === 0o700, "the folder is 0700", ((await stat(r.dir)).mode & 0o777).toString(8));
  const modes = await Promise.all((await readdir(r.dir)).map(async (f) => (await stat(join(r.dir, f))).mode & 0o777));
  check(modes.every((x) => x === 0o600), "every file is 0600", modes.map((x) => x.toString(8)).join());

  const allowed = /^(set (default_transaction_read_only = on|row_security = off|timezone = 'UTC'|extra_float_digits = 3|lock_timeout = '[^']*'|idle_in_transaction_session_timeout = '[^']*')|begin transaction isolation level repeatable read read only|show server_version|select |\s*select |declare snapshot_cursor no scroll cursor for select |fetch \d+ from snapshot_cursor|close snapshot_cursor|savepoint snapshot_table|release savepoint snapshot_table|rollback( to savepoint snapshot_table)?$)/;
  const odd = sent.filter((t) => !allowed.test(t));
  check(odd.length === 0, "every statement sent is a set, a select, a cursor, a savepoint or the rollback", odd.slice(0, 2).join(" | "));
  check(!sent.some((t) => /\b(insert|update|delete|truncate|create|alter|drop|grant|revoke|copy|merge)\b/i.test(t.replace(/'[^']*'/g, ""))), "nothing that writes was sent");
  check(sent[0] === "set default_transaction_read_only = on" && sent.indexOf("begin transaction isolation level repeatable read read only") > sent.indexOf("set row_security = off"),
    "the session is read-only before the transaction begins");
  check(sent[sent.length - 1] === "rollback", "it ends in a rollback");
  check(log.lines.every((l) => /^[a-z_]+\.[a-z_]+\s+\d+$/.test(l)), "the screen holds table names and counts, nothing else", log.lines.find((l) => !/^[a-z_]+\.[a-z_]+\s+\d+$/.test(l)));
  check(!log.lines.some((l) => l.includes("ada-secret")), "no e-mail on the screen");
}

console.log("\n— --verify catches a changed file —");
{
  check((await verifySnapshot(snapDir, collect())).ok, "a fresh snapshot verifies");
  const p = spawnSync(process.execPath, ["tools/snapshot.mjs", "--verify", snapDir], { cwd: ROOT, env: { ...process.env, SUPABASE_DB_URL: "" }, encoding: "utf8" });
  check(p.status === 0 && /verified/.test(p.stdout), "node tools/snapshot.mjs --verify: exit 0", p.stdout + p.stderr);
  const f = join(snapDir, "public.nopk.ndjson");
  const original = await readFile(f, "utf8");
  await writeFile(f, original.replace('"a"', '"A"'));
  const v = await verifySnapshot(snapDir, collect());
  check(!v.ok && v.problems.some((x) => x.startsWith("public.nopk: sha256 differs")), "one changed letter: sha256 differs", v.problems.join(" | "));
  await writeFile(f, original.split("\n").slice(1).join("\n"));
  const v2 = await verifySnapshot(snapDir, collect());
  check(!v2.ok && v2.problems.some((x) => /rows 2 ≠ 3/.test(x)), "a missing line: the row count differs", v2.problems.join(" | "));
  const p2 = spawnSync(process.execPath, ["tools/snapshot.mjs", "--verify", snapDir], { cwd: ROOT, env: { ...process.env, SUPABASE_DB_URL: "" }, encoding: "utf8" });
  check(p2.status === 1 && /NOT verified/.test(p2.stdout), "node tools/snapshot.mjs --verify: exit 1", String(p2.status));
  await writeFile(f, original);
  await appendFile(join(snapDir, "stray.ndjson"), "{}\n");
  check(!(await verifySnapshot(snapDir, collect())).ok, "a file the manifest does not name is caught");
}

console.log("\n— a table that fails: the folder says INCOMPLETE —");
{
  const base = queryOf(snap);
  const broken = async (text, params) => {
    if (/^declare snapshot_cursor .* from "public"\."nopk"/s.test(text)) throw Object.assign(new Error("permission denied for table nopk"), { code: "42501" });
    return base(text, params);
  };
  const log = collect();
  const r = await takeSnapshot({ query: broken, root, log, now: new Date("2026-12-05T10:20:31Z") });
  check(r.code === 1 && r.dir.endsWith("snapshot-20261205-102031-INCOMPLETE"), "exit 1 and the folder ends in -INCOMPLETE", `${r.code} ${r.dir}`);
  check(r.manifest.errors.length === 1 && r.manifest.errors[0].table === "public.nopk", "the manifest names the table that failed");
  check(r.manifest.tables.some((t) => t.table === "public.weird"), "the tables after it were still copied (a savepoint per table)");
  check(log.lines.some((l) => /^public\.nopk\s+FAILED \(42501\)$/.test(l)), "the screen: name, FAILED and the code only", log.lines.join(" | "));
}
await rm(root, { recursive: true, force: true });

console.log("\n— redaction —");
check(redactDetail("Failing row contains (1, ada@x, Ada).") === "Failing row contains (values hidden).", "a failing row is hidden");
check(redactDetail('Key (a)=(5) is not present in table "profiles".') === 'Key (a)=(values hidden) is not present in table "profiles".', "a foreign key value is hidden");
check(redactDetail("Key (lower(email))=(ada@x) already exists.") === "Key (lower(email))=(values hidden) already exists.", "an expression key value is hidden");

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
