/* afterhours — a report keeps a copy (84) */

import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";

/* deleting wants a sign-in from the last ten minutes (111): the token says so */
const fresh = `select set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr}', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, false);`;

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
for (const d of ["../test/supabase-shim.sql", "../sql/setup-1-structure.sql"]) {
  await db.exec(await read(d));
}
/* a second run must not trip over the first */
await db.exec(await read("../sql/84_report_snapshot.sql"));
/* the setup holds 126 and 127, which lay their report door and staff pile over 84's; the run above took them back */
for (const f of ["126_reports", "127_moderation", "131_alignment_joins"]) await db.exec(await read(`../sql/${f}.sql`));

const [A, B, CM] = ["aaaaaaaa-1111-1111-1111-111111111111", "bbbbbbbb-2222-2222-2222-222222222222", "dddddddd-4444-4444-4444-444444444444"];
const as = (id) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${id}"}';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const rows = async (sql) => (await db.query(sql)).rows;
const open = async () => { await as(CM); return rows(`select kind, target, preview, author, reports from public.staff_reports()`); };

await asService();
await db.exec(`insert into auth.users (id, email) values ('${A}','a@x'),('${B}','b@x'),('${CM}','cm@x')`);
await db.exec(`update public.profiles set handle = 'ada' where id = '${A}'`);
await db.exec(`update public.profiles set handle = 'berk' where id = '${B}'`);
await db.exec(`update public.profiles set account_type = 'community_manager' where id = '${CM}'`);
const night = (await rows(`select id from public.events where is_published limit 1`))[0];
const c = (await rows(`insert into public.comments (event_id, author_id, author_name, body) values ('${night.id}', '${B}', 'berk', 'you are nothing') returning id`))[0].id;

console.log("\n— the copy —");
{
  await as(A);
  await db.exec(`select public.report('comment', '${c}', 'insults')`);
  await asService();
  const snap = (await rows(`select snapshot from public.reports where target = '${c}'`))[0].snapshot;
  check(snap?.text === "you are nothing" && snap?.author === "berk" && snap?.author_id === B && !!snap?.at, "the report took the text, the author and the time", JSON.stringify(snap));
}

console.log("\n— the content goes —");
{
  await asService();
  await db.exec(`delete from public.comments where id = '${c}'`);
  const o = await open();
  check(o.length === 1 && o[0].preview === "you are nothing" && o[0].author === "berk", "the panel still shows what was said and by whom", JSON.stringify(o));
}

console.log("\n— the reporter goes —");
{
  await as(A);
  await db.exec(`${fresh} select public.delete_account()`);
  await asService();
  /* 126 is in the setup since the merge: a report goes with the one who made it (export and deletion, K7) */
  const r = (await rows(`select reporter_id, handled from public.reports where target = '${c}'`))[0];
  check(r === undefined, "the report goes with its reporter (126)");
  await as(CM);
  const settle = await db.exec(`select public.staff_report_settle('comment', '${c}', false)`).then(() => null, (e) => e.message);
  await asService();
  check((await rows(`select 1 from public.reports where target = '${c}'`)).length === 0, "settling it after finds nothing to bring back", String(settle));
}

console.log("\n— the author goes —");
{
  await asService();
  const c2 = (await rows(`insert into public.comments (event_id, author_id, author_name, body) values ('${night.id}', '${B}', 'berk', 'again') returning id`))[0].id;
  await as(CM);
  await db.exec(`select public.report('comment', '${c2}', 'again')`);
  await as(B);
  await db.exec(`${fresh} select public.delete_account()`);
  const o = (await open()).find((r) => r.target === c2);
  /* 126/127 are in the setup since the merge: the words stay on file, the gone author is not named (K7) */
  check(o && o.preview === "again" && o.author === null, "a deleted author's words are still on file, the handle is not", JSON.stringify(o));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
