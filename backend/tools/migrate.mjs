/* afterhours — apply the numbered SQL files the live database has not run yet.

   Until 12.10.2026 every file was pasted into the Supabase SQL editor by hand, and
   a project could sit a file behind while everything looked fine (the panel said
   "39, 40 not confirmed" for days). This asks public.migrations which files are in,
   and applies the missing ones from tools/expected-sql.mjs in order, each in its own
   transaction: a file that fails is rolled back and stops the run, the ones before
   it stay in.

     SUPABASE_DB_URL=postgres://… node tools/migrate.mjs           what would run (dry)
     SUPABASE_DB_URL=postgres://… node tools/migrate.mjs --write   run it

   The address: Supabase → Settings → Database → Connection string, "session" mode
   (the direct one, not the transaction pooler: a migration needs a plain session).
   Writing is never automatic: no CI job calls --write; it is a word from a terminal.

   Three questions before a write (06.12.2026, as KULA asks before its deploys):
     1. is the working tree clean (what runs is what was committed)?
     2. does this tree have a passing gate proof (tools/gate.mjs --verify-proof)?
     3. could public.migrations be read? "I could not read it" is not "nothing is in":
        an unread list used to count every file as missing and run them all again.
   1 and 2 are asked before the address is read or the driver loaded, so a refused
   write never reaches the database. The dry run asks only 3. */

import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { EXPECTED_SQL } from "./expected-sql.mjs";
import { proofProblems } from "./gate.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/* questions 1 and 2: null when a write may go ahead, else the one sentence that says no */
export function writeRefusal(root = ROOT) {
  let dirty, tree;
  try {
    const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    dirty = git("status", "--porcelain") !== "";
    tree = git("rev-parse", "HEAD^{tree}");
  } catch {
    return "REFUSED: git could not say what this tree is, so nothing is written.";
  }
  if (dirty) return "REFUSED: the working tree has uncommitted changes; commit them, run npm run gate, then --write again.";
  const why = proofProblems(root, tree);
  if (why.length) return `REFUSED: no passing gate proof for this tree (${why[0]}); run npm run gate, then --write again.`;
  return null;
}

/* question 3: the files the database says are in, or the sentence that stops the run */
export async function appliedFiles(query) {
  try {
    const r = await query("select name from public.migrations");
    return { done: new Set(r.rows.map((x) => x.name)) };
  } catch (e) {
    return { refusal: `REFUSED: public.migrations could not be read (${(e && e.code) || "no code"}), so nothing runs; an unread list is not an empty one.` };
  }
}

async function main() {
  const write = process.argv.includes("--write");
  if (write) {
    const no = writeRefusal();
    if (no) { console.error(no); return 1; }
  }

  // The address may also sit in backend/.env.local (one line, SUPABASE_DB_URL=…), a file
  // git ignores, so the owner never pastes it into a terminal or a chat (26.10.2026).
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
    return 2;
  }

  const { default: pg } = await import("pg");
  const db = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await db.connect();
  const got = await appliedFiles((text) => db.query(text));
  if (got.refusal) { console.error(got.refusal); await db.end(); return 1; }
  const done = got.done;
  const missing = EXPECTED_SQL.filter((f) => !done.has(f));
  console.log(`${done.size} in, ${missing.length} missing${missing.length ? ": " + missing.join(", ") : "."}`);
  if (!missing.length) { await db.end(); return 0; }
  if (!write) {
    console.log("dry run. add --write to apply them in this order.");
    await db.end();
    return 0;
  }
  for (const f of missing) {
    const sql = await readFile(new URL("../sql/" + f, import.meta.url), "utf8");
    process.stdout.write(`applying ${f} … `);
    await db.query("begin");
    try {
      await db.query(sql);
      await db.query("commit");
      console.log("ok");
    } catch (e) {
      await db.query("rollback");
      console.log("FAILED");
      console.error(e.message);
      console.error("stopped; the files before it are in, this one and the rest are not.");
      await db.end();
      return 1;
    }
  }
  await db.end();
  return 0;
}

const invoked = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (invoked) process.exitCode = await main();
