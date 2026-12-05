/* afterhours — a full, read-only copy of the database before a risky change.

   backup.mjs copies the content (nights, venues, comments) with the public key and never
   sees the people's tables. This one connects with the database address and copies every
   base table in public plus auth.users and auth.identities (so accounts can be put back),
   row by row, inside one "repeatable read read only" transaction that ends in a rollback.
   The session is read-only before the transaction starts; nothing here can write.

     SUPABASE_DB_URL=postgres://… node tools/snapshot.mjs          take a snapshot
     node tools/snapshot.mjs --verify backup/snapshot-…           recheck a snapshot (no network)

   Output: backend/backup/snapshot-YYYYMMDD-HHMMSS/ (UTC; git ignores backend/backup/),
   one <schema>.<table>.ndjson per table and a manifest.json (time, server version, the
   applied migrations, rows, sha256 and columns per table). The folder is 0700 and the
   files 0600: they hold people's data and password hashes. If any table fails the folder
   is renamed …-INCOMPLETE and the exit status is 1.

   The screen shows table names and row counts only: never a row, never the address.
   Exit: 0 done, 1 a table failed (or --verify found a mismatch), 2 no address / bad use.
   The address is read like migrate.mjs reads it: SUPABASE_DB_URL, else backend/.env.local. */

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { takeSnapshot, verifySnapshot, scrubSecrets } from "./lib/snapshot-core.mjs";

const args = process.argv.slice(2);

if (args[0] === "--verify") {
  if (!args[1]) { console.error("usage: node tools/snapshot.mjs --verify <snapshot folder>"); process.exit(2); }
  const { ok, problems } = await verifySnapshot(resolve(args[1]));
  console.log(ok ? "verified: every file matches the manifest." : `NOT verified: ${problems.length} problem(s)\n  ${problems.join("\n  ")}`);
  process.exit(ok ? 0 : 1);
}
if (args.length) { console.error("usage: node tools/snapshot.mjs  |  node tools/snapshot.mjs --verify <folder>"); process.exit(2); }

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
  process.exit(2);
}

const pg = (await import("pg")).default;
// keep big numbers and times as the server wrote them (the core casts in SQL anyway)
for (const oid of [20, 1700, 1082, 1114, 1184]) pg.types.setTypeParser(oid, (v) => v);

const say = (e) => scrubSecrets(e && e.message ? e.message : e, url);
const db = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false }, application_name: "afterhours-snapshot" });
db.on("error", (e) => { console.error("connection: " + say(e)); });
try {
  await db.connect();
} catch (e) {
  console.error("could not connect: " + say(e));
  process.exit(1);
}

const query = async (text, params) => {
  const r = await db.query(text, params);
  return Array.isArray(r) ? r[r.length - 1] : r;
};
const root = fileURLToPath(new URL("../backup/", import.meta.url));
let code = 1;
try {
  const r = await takeSnapshot({ query, root });
  const total = r.manifest.tables.reduce((s, t) => s + t.rows, 0);
  console.log(`${r.manifest.tables.length} tables, ${total} rows → backup/${r.dir.split("/").pop()}`);
  if (r.code !== 0) console.log(`INCOMPLETE: ${r.manifest.errors.length} table(s) failed (see manifest.json, errors).`);
  code = r.code;
} catch (e) {
  console.error("snapshot stopped: " + say(e));
} finally {
  await db.end().catch(() => {});
}
process.exit(code);
