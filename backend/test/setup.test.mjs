/* afterhours — is the setup repeatable.
   The two files in sql/setup-*.sql are what a person pastes into the
   Supabase editor. Pasting one twice is an ordinary mistake — a lost
   connection, a page reload, a second look at the same tab. If that
   doubles the content, the mistake is expensive and silent.

   So this runs the whole setup twice on a clean database and insists that
   nothing changed the second time.  */

import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { EXPECTED_SQL } from "../tools/expected-sql.mjs";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

let passed = 0, failed = 0;
const check = (condition, name, extra = "") => {
  if (condition) { passed++; console.log("  ✓ " + name); }
  else { failed++; console.log("  ✗ " + name + (extra ? "  → " + extra : "")); }
};
process.on("unhandledRejection", (e) => {
  console.error("\nERROR: " + (e && e.message ? e.message : e));
  process.exit(1);
});

const db = new PGlite();

const FILES = [
  "../test/supabase-shim.sql",
  "../sql/setup-1-structure.sql",
  "../sql/setup-2-comments.sql",
];

async function runSetup(pass) {
  for (const f of FILES) {
    try { await db.exec(await read(f)); }
    catch (e) {
      check(false, `pass ${pass}: ${f.split("/").pop()} runs`, String(e.message).slice(0, 120));
      return false;
    }
  }
  check(true, `pass ${pass}: both setup files run through`);
  return true;
}

const tally = async () => {
  const one = async (t) =>
    (await db.query(`select count(*)::int as n from public.${t}`)).rows[0].n;
  return {
    cities: await one("cities"), events: await one("events"),
    venues: await one("venues"), types: await one("event_types"),
    comments: await one("comments"), profiles: await one("profiles"),
  };
};

console.log("\n— first run —");
await runSetup(1);
const first = await tally();
check(first.events === 142, "142 events", String(first.events));
check(first.comments === 311, "311 comments", String(first.comments));

console.log("\n— the same files again —");
await runSetup(2);
const second = await tally();

for (const key of Object.keys(first)) {
  check(first[key] === second[key],
    `${key} unchanged (${first[key]})`, `${first[key]} → ${second[key]}`);
}

/* A real comment must survive the repeat. The sample rows are cleared by
   their time_text; a comment written through the site has none, and one
   whose author deleted their account keeps none either. */
console.log("\n— a real comment is not swept away —");
{
  await db.exec(`
    insert into auth.users (id, email)
    values ('99999999-9999-9999-9999-999999999999', 'someone@example.com')
    on conflict do nothing;`);
  await db.exec(`
    insert into public.comments (event_id, author_id, body)
    select id, '99999999-9999-9999-9999-999999999999', 'i was actually there'
    from public.events where slug = 'blitz';`);

  await db.exec(await read("../sql/setup-2-comments.sql"));

  const kept = await db.query(
    `select count(*)::int as n from public.comments where body = 'i was actually there'`);
  check(kept.rows[0].n === 1, "a comment written through the site is still there");

  const samples = await db.query(
    `select count(*)::int as n from public.comments where time_text is not null`);
  check(samples.rows[0].n === 311, "the sample set was replaced, not added to",
    String(samples.rows[0].n));
}

/* The migration log is the answer to "which of these files did I actually
   run". A project that is a file behind looks fine until a page asks for a
   function nobody created, so this has to be right. */
console.log("\n— the migration log —");
{
  const rows = await db.query(`select name from public.migrations_applied()`);
  const applied = rows.rows.map((r) => r.name);
  check(applied.length === EXPECTED_SQL.length,
    `all ${EXPECTED_SQL.length} files stamped themselves`, applied.join(", "));
  const missing = EXPECTED_SQL.filter((f) => !applied.includes(f));
  check(missing.length === 0, "none of the expected files is missing", missing.join(", "));

  /* Stamping twice must move the date, not add a row. */
  await db.exec(`select public.migration_done('01_schema.sql')`);
  const again = await db.query(`select count(*)::int as n from public.migrations`);
  check(again.rows[0].n === EXPECTED_SQL.length, "stamping again does not add a row",
    String(again.rows[0].n));

  /* The stamps come from the SQL editor alone. Through the API the log is
     read-only: a visitor who could stamp a file as applied would be
     telling the health check exactly the lie it exists to catch. */
  await db.exec(`set role anon; set request.jwt.claims = '';`);
  let forged = null;
  try { await db.exec(`select public.migration_done('99_never_ran.sql')`); }
  catch (e) { forged = e.message; }
  check(/permission denied/i.test(forged || ""), "the log cannot be stamped through the API");
  await db.exec(`reset role; set request.jwt.claims = '';`);

  /* Every numbered file still has to run on its own, without the log. */
  const bare = new PGlite();
  let standalone = true;
  try {
    await bare.exec(await read("../test/supabase-shim.sql"));
    await bare.exec(await read("../sql/01_schema.sql"));
    await bare.exec(await read("../sql/02_rls.sql"));
  } catch (e) { standalone = false; console.log("     " + e.message.slice(0, 90)); }
  check(standalone, "01 and 02 still run without 00_migrations.sql");
}

{
  const appCopy = [...(await readFile(new URL("../../app/src/data/expectedSql.ts", import.meta.url), "utf8")).matchAll(/'(\d{2,3}_[a-z0-9_]+\.sql)'/g)].map((m) => m[1]);
  check(appCopy.join() === EXPECTED_SQL.join(), "the app's copy of the file list matches", appCopy.length + " vs " + EXPECTED_SQL.length);
  const siteCopy = [...(await readFile(new URL("../../admin/admin.js", import.meta.url), "utf8")).matchAll(/"(\d{2,3}_[a-z0-9_]+\.sql)"/g)].map((m) => m[1]);
  check(siteCopy.join() === EXPECTED_SQL.join(), "the site panel's copy of the file list matches", siteCopy.length + " vs " + EXPECTED_SQL.length);
}

/* The promises. Every row is read, not only its last column: a citation inside the
   sentence (`file.test.mjs` · "the check's own words", and more words after a comma
   for the same file) is held to the same rule as the one in "Proved by", every file in
   "Enforced in" has to be on disk, and how many promises there are comes from the
   numbers themselves (1, 2, 3 … with no gap and no repeat), not from a figure typed here. */
console.log("\n— the promises —");
{
  /* a citation that is broken today and waits for the owner's fix; it is named here,
     shown as known, and turns red again the day it holds (so the list only shrinks).
     form: "<promise>|<file>|<words>" */
  const KNOWN_BROKEN = new Set([]);

  /* PROMISES_MD points at a changed copy, to see this turn red without touching the book */
  const text = await readFile(process.env.PROMISES_MD || new URL("../promises.md", import.meta.url), "utf8");
  const lines = text.split("\n");
  const numbered = lines.filter((l) => /^\| \d+ \|/.test(l));
  const rows = numbered.map((l) => l.match(/^\| (\d+) \| (.+) \| ([^|]+) \| ([^|]+) \|$/));
  check(rows.every(Boolean), "every promise row has four columns",
    numbered.filter((l, i) => !rows[i]).map((l) => l.slice(0, 40)).join(" / "));
  const parsed = rows.filter(Boolean);
  const numbers = parsed.map((r) => Number(r[1]));
  const count = numbers.length;
  check(count > 0 && numbers.every((n, i) => n === i + 1),
    `the promises are numbered 1 to ${count}, no gap, no repeat`, numbers.join(","));

  const cite = /`([a-z0-9-]+\.test\.mjs)` · ((?:"[^"]+"(?:, )?)+)/g;
  const proved = parsed.filter((r) => /^`[a-z0-9-]+\.test\.mjs` · "[^"]+"$/.test(r[4].trim()));
  check(proved.length === count, `${count} promises, each with a test in its last column`,
    parsed.filter((r) => !proved.includes(r)).map((r) => "promise " + r[1]).join(", "));

  /* every citation of the file, each sentence on its own; where it stands tells whose it is */
  const cites = [];
  for (const line of lines) {
    const row = line.match(/^\| (\d+) \|/);
    const where = row ? "promise " + row[1] : "outside the table";
    for (const m of line.matchAll(cite)) {
      for (const w of m[2].matchAll(/"([^"]+)"/g)) cites.push({ where, file: m[1], words: w[1] });
    }
  }
  const bodies = new Map();
  const body = async (file) => {
    if (!bodies.has(file)) {
      let b = null;
      try { b = await readFile(new URL("./" + file, import.meta.url), "utf8"); } catch {}
      bodies.set(file, b);
    }
    return bodies.get(file);
  };
  let held = 0, known = 0;
  for (const c of cites) {
    const b = await body(c.file);
    const ok = b !== null && b.includes(c.words);
    const key = `${c.where.replace("promise ", "")}|${c.file}|${c.words}`;
    if (KNOWN_BROKEN.has(key)) {
      known++;
      check(!ok, `${c.where}: ${c.file} · "${c.words}" — known broken`,
        "it holds now: take it off the known-broken list");
      continue;
    }
    if (ok) held++;
    check(ok, `${c.where}: ${c.file} says "${c.words}"`,
      b === null ? "no such test file" : "the words are not in the file");
  }
  const stale = [...KNOWN_BROKEN].filter((k) => !cites.some((c) =>
    `${c.where.replace("promise ", "")}|${c.file}|${c.words}` === k));
  check(stale.length === 0, "every known-broken citation is still cited", stale.join(" / "));
  check(cites.length >= count, `${cites.length} citations read (${held} hold, ${known} known broken)`);

  /* every file a promise says enforces it is a file of sql/ */
  let sqlRefs = 0;
  const missingSql = [];
  for (const r of parsed) {
    const files = [...r[3].matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    if (!files.length || files.some((f) => !/^\d{2,3}_[a-z0-9_]+\.sql$/.test(f))) {
      missingSql.push(`promise ${r[1]}: "${r[3].trim()}" is not a list of sql files`);
    }
    for (const f of files) {
      sqlRefs++;
      try { await readFile(new URL("../sql/" + f, import.meta.url), "utf8"); }
      catch { missingSql.push(`promise ${r[1]}: ${f}`); }
    }
  }
  check(missingSql.length === 0, `every file in "Enforced in" is in sql/ (${sqlRefs} named)`, missingSql.join(", "));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
