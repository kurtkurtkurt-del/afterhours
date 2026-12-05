/* afterhours — rehearse the missing migrations on the live data, then throw it all away.

   migrate.mjs's dry run only names the missing files; it cannot tell whether a new unique
   index, check or trigger clashes with rows that are already there. And --write applies
   each file in its own transaction, so a file that breaks halfway down the list leaves
   the ones before it in. This runs ALL the missing files, in order, inside ONE
   transaction, reports what happened, and ALWAYS rolls back.

   It has no --write and no --commit, and never sends a commit: the transaction ends in
   a rollback (try/finally) or, if the connection drops, the server throws it away.

     SUPABASE_DB_URL=postgres://… node tools/rehearse.mjs
       [--lock-timeout 4s] [--statement-timeout 120s] [--probe questions.sql]

   Before anything runs, every file is read: transaction control (begin, commit, rollback,
   end …), create index concurrently, vacuum, create database, alter system and other
   things that cannot run inside one transaction are refused with file:line. Then:
   begin; set local lock_timeout / statement_timeout / idle_in_transaction_session_timeout;
   row counts and columns of every public table; each file behind a savepoint, timed; the
   same counts again (fewer rows = WARNING); a short health summary in numbers only;
   the --probe file (select / with / explain only); rollback; and a fresh count of
   public.migrations to prove nothing stayed.

   The screen never shows the address, the server name, or a row: error details that
   carry values ("Key (…)=(…)", "Failing row contains …") are cut to the column names.
   Exit: 0 all went through, 1 a file broke, 2 refused before starting (or no address /
   no connection), 3 the rollback could not be confirmed, 4 a probe query failed. */

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { EXPECTED_SQL } from "./expected-sql.mjs";
import { rehearse, missingFiles, checkProbe, EXIT } from "./lib/rehearse-core.mjs";
import { scrubSecrets } from "./lib/snapshot-core.mjs";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  if (i < 0) return fallback;
  const v = args[i + 1];
  if (!v || v.startsWith("--")) { console.error(`${name} needs a value`); process.exit(EXIT.REFUSED); }
  return v;
};
const known = new Set(["--lock-timeout", "--statement-timeout", "--probe"]);
for (let i = 0; i < args.length; i += 2) {
  if (!known.has(args[i])) {
    console.error(`unknown option ${args[i]}. usage: node tools/rehearse.mjs [--lock-timeout 4s] [--statement-timeout 120s] [--probe file.sql]`);
    process.exit(EXIT.REFUSED);
  }
}
const lockTimeout = opt("--lock-timeout", "4s");
const statementTimeout = opt("--statement-timeout", "120s");
for (const v of [lockTimeout, statementTimeout]) {
  if (!/^\d+\s*(ms|s|min)?$/.test(v)) { console.error(`not a duration: ${v} (e.g. 4s, 500ms, 2min)`); process.exit(EXIT.REFUSED); }
}
let probe = null;
const probePath = opt("--probe", null);
if (probePath) {
  probe = { name: probePath.split("/").pop(), sql: await readFile(resolve(probePath), "utf8") };
  const pc = checkProbe(probe.sql);
  if (!pc.ok) {
    for (const p of pc.problems) console.error(`REFUSED probe ${probe.name}:${p.line}  ${p.reason}`);
    console.error("nothing was run.");
    process.exit(EXIT.REFUSED);
  }
}

if (!process.env.SUPABASE_DB_URL) {
  try {
    const env = await readFile(new URL("../.env.local", import.meta.url), "utf8");
    const m = /^\s*SUPABASE_DB_URL\s*=\s*"?([^"\n]+)"?\s*$/m.exec(env);
    if (m) process.env.SUPABASE_DB_URL = m[1].trim();
  } catch {}
}
const url = process.env.SUPABASE_DB_URL;
if (!url) {
  console.error("SUPABASE_DB_URL is not set: put it in backend/.env.local (Supabase → Settings → Database → Connection string, session mode).");
  process.exit(EXIT.REFUSED);
}

const pg = (await import("pg")).default;
const say = (e) => scrubSecrets(e && e.message ? e.message : e, url);
const log = (line) => console.log(scrubSecrets(line, url));
const db = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false }, application_name: "afterhours-rehearse" });
db.on("error", (e) => { console.error("connection: " + say(e)); });
try {
  await db.connect();
} catch (e) {
  console.error("could not connect: " + say(e));
  process.exit(EXIT.REFUSED);
}
const query = async (text, params) => {
  const r = await db.query(text, params);
  return Array.isArray(r) ? r[r.length - 1] : r;
};

// rehearse() keeps every failure after its begin to itself; what reaches the catch below
// happened before any transaction was opened
let code = EXIT.REFUSED;
try {
  const missing = await missingFiles(query, EXPECTED_SQL);
  log(`${EXPECTED_SQL.length - missing.length} in, ${missing.length} missing${missing.length ? ": " + missing.join(", ") : "."}`);
  const files = [];
  for (const f of missing) files.push({ name: f, sql: await readFile(new URL("../sql/" + f, import.meta.url), "utf8") });
  const r = await rehearse({ query, files, probe, lockTimeout, statementTimeout, log });
  code = r.code;
} catch (e) {
  console.error("rehearsal stopped before it began, nothing was run: " + say(e));
} finally {
  await db.end().catch(() => {});
}
process.exit(code);
