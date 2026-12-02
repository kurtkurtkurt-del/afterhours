/* afterhours — the cities the service offers (118) */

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
  process.exit(1);
});

const db = new PGlite();
for (const d of ["../test/supabase-shim.sql", "../sql/setup-1-structure.sql"]) {
  await db.exec(await read(d));
}
/* a second run must not trip over the first */
await db.exec(await read("../sql/118_cities_offered.sql"));

const A = "aaaaaaaa-1111-1111-1111-111111111111";
const asUser = (id) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${id}"}';`);
const asAnon = () => db.exec(`set role anon; set request.jwt.claims = '';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const rows = async (sql) => (await db.query(sql)).rows;
const THREE = `array['berlin', 'istanbul', 'munchen']`;

await asService();
const id = async (slug) => (await rows(`select id from public.cities where slug = '${slug}'`))[0]?.id;
const type = (await rows(`select id from public.event_types limit 1`))[0].id;
const [munchen, berlin, istanbul, paris, wien] = await Promise.all(["munchen", "berlin", "istanbul", "paris", "wien"].map(id));
check(munchen && berlin && istanbul && paris && wien, "the cities this test stands on are in the setup");

const before = (await rows(`select count(*)::int as n from public.cities where status = 'live'`))[0].n;
const publishedBefore = (await rows(`select count(*)::int as n from public.events where is_published`))[0].n;

console.log("\n— the file changes nothing by itself —");
{
  check(before > 3, "every city of the coverage is still live after the file ran", String(before));
  const after = (await rows(`select count(*)::int as n from public.events where is_published`))[0].n;
  check(after === publishedBefore, "and no night was retired by running it");
  check((await rows(`select count(*)::int as n from public.cities_offered`))[0].n === 0, "the list of offered cities starts empty");
  await db.exec(`update public.cities set status = 'soon' where slug = 'wien'; update public.cities set status = 'live' where slug = 'wien';`);
  check((await rows(`select status from public.cities where slug = 'wien'`))[0].status === "live", "and while it is empty a city can be set live as before");
}

await db.exec(`
  insert into auth.users (id, email) values ('${A}', 'a@x.com');
  update public.profiles set handle = 'ada' where id = '${A}';
  insert into public.events (slug, city_id, type_id, title, meta, starts_at, image_url, source, external_id) values
    ('m-next',   '${munchen}',  '${type}', 'Munich, next week',   'x', now() + interval '7 days', 'https://img/m.jpg', 'ticketmaster', 'tm-m'),
    ('b-next',   '${berlin}',   '${type}', 'Berlin, next week',   'x', now() + interval '7 days', 'https://img/b.jpg', 'ticketmaster', 'tm-b'),
    ('i-next',   '${istanbul}', '${type}', 'Istanbul, next week', 'x', now() + interval '7 days', 'https://img/i.jpg', 'ticketmaster', 'tm-i'),
    ('p-next',   '${paris}',    '${type}', 'Paris, next week',    'x', now() + interval '7 days', 'https://img/p.jpg', 'ticketmaster', 'tm-p'),
    ('p-kept',   '${paris}',    '${type}', 'Paris, kept',         'x', now() + interval '9 days', 'https://img/k.jpg', 'ticketmaster', 'tm-k'),
    ('w-ours',   '${wien}',     '${type}', 'Vienna, by hand',     'x', now() + interval '7 days', 'https://img/w.jpg', 'seed', null);
  insert into public.swipes (user_id, event_id, direction) select '${A}', id, 'right' from public.events where slug = 'p-kept';
`);
const published = async (...slugs) => {
  const r = await rows(`select slug from public.events where is_published and slug in (${slugs.map((s) => `'${s}'`).join(",")}) order by slug`);
  return r.map((x) => x.slug).join(" ");
};

console.log("\n— who may call it —");
{
  await asAnon();
  check(/permission denied/.test((await fails(`select * from public.cities_offer(${THREE})`)) ?? ""), "a visitor cannot");
  await asUser(A);
  check(/permission denied/.test((await fails(`select * from public.cities_offer(${THREE})`)) ?? ""), "a member cannot");
  await asService();
  check((await published("m-next", "p-next")) === "m-next p-next", "and nothing moved when they tried");
}

console.log("\n— it refuses what makes no sense —");
{
  check(/at least one city/.test((await fails(`select * from public.cities_offer(null)`)) ?? ""), "no list is refused");
  check(/at least one city/.test((await fails(`select * from public.cities_offer(array[]::text[])`)) ?? ""), "an empty list is refused");
  check(/empty name/.test((await fails(`select * from public.cities_offer(array['berlin', 'istanbul', 'munchen', null])`)) ?? ""), "a list with an empty name in it is refused, not silently ignored");
  check(/no such city: atlantis/.test((await fails(`select * from public.cities_offer(array['munchen', 'atlantis'])`)) ?? ""), "a city that is not there is named and refused");
  const still = (await rows(`select count(*)::int as n from public.cities where status = 'live'`))[0].n;
  check(still === before, "and a refused call changed no city", String(still));
  check((await rows(`select count(*)::int as n from public.cities_offered`))[0].n === 0, "nor the list");
}

console.log("\n— three cities —");
{
  const elsewhereBefore = (await rows(`select count(*)::int as n from public.events e join public.cities c on c.id = e.city_id where e.is_published and c.slug not in ('berlin', 'istanbul', 'munchen')`))[0].n;
  const r = (await rows(`select * from public.cities_offer(${THREE})`))[0];
  check(r.live === 3, "three cities are live", String(r.live));
  check((await rows(`select string_agg(slug, ' ' order by slug) as l from public.cities_offered`))[0].l === "berlin istanbul munchen", "the list holds exactly the three");
  const live = (await rows(`select slug from public.cities where status = 'live' order by slug`)).map((x) => x.slug).join(" ");
  check(live === "berlin istanbul munchen", "and they are the three that were named", live);
  check((await rows(`select status from public.cities where slug = 'paris'`))[0].status === "soon", "a city left out waits as soon");
  check(r.waiting === (await rows(`select count(*)::int as n from public.cities where status <> 'live'`))[0].n, "the count of waiting cities is the real one");
  check((await published("m-next", "b-next", "i-next")) === "b-next i-next m-next", "their nights stay published");
  check((await published("p-next", "p-kept", "w-ours")) === "", "the nights of the other cities are retired, synced or entered by hand");
  check(r.retired === elsewhereBefore && r.retired >= 3, "and the call says exactly how many it retired", `${r.retired} of ${elsewhereBefore}`);
  const elsewhere = (await rows(`select count(*)::int as n from public.events e join public.cities c on c.id = e.city_id where e.is_published and c.status <> 'live'`))[0].n;
  check(elsewhere === 0, "no published night is left in a city that waits");
}

console.log("\n— retired is not deleted —");
{
  check((await rows(`select count(*)::int as n from public.events where slug in ('p-next', 'p-kept', 'w-ours')`))[0].n === 3, "the rows are still there");
  check((await rows(`select count(*)::int as n from public.swipes s join public.events e on e.id = s.event_id where e.slug = 'p-kept' and s.user_id = '${A}'`))[0].n === 1, "what a member kept in a waiting city is still kept");
  await asAnon();
  const open = (await rows(`select slug from public.events_public where is_published`)).map((x) => x.slug);
  check(open.includes("m-next") && !open.includes("p-next") && !open.includes("w-ours"), "the public view shows the three cities only");
  const counts = (await rows(`select slug, n from public.city_counts()`)).filter((c) => Number(c.n) > 0).map((c) => c.slug);
  check(counts.includes("munchen") && !counts.includes("paris") && !counts.includes("wien"), "the city list counts nights in the three only", counts.join(" "));
  await asService();
}

console.log("\n— nothing reopens a city behind the list —");
{
  await db.exec(`update public.cities set status = 'live' where slug = 'paris'`);
  check((await rows(`select status from public.cities where slug = 'paris'`))[0].status === "soon", "a hand that writes live on a city off the list lands on soon");
  /* the setup pasted again: 16_coverage upserts every city as live */
  check((await fails(await read("../sql/16_coverage.sql"))) === null, "the coverage file runs again without an error");
  const live = (await rows(`select string_agg(slug, ' ' order by slug) as l from public.cities where status = 'live'`))[0].l;
  check(live === "berlin istanbul munchen", "and after it the same three are live, not ninety", live);
  await db.exec(`insert into public.cities (slug, name, status, sort_order) values ('zz-new', 'new town', 'live', 999)`);
  check((await rows(`select status from public.cities where slug = 'zz-new'`))[0].status === "soon", "a city added later starts as soon");
  await db.exec(`delete from public.cities where slug = 'zz-new'`);
  await asUser(A);
  check((await rows(`select count(*)::int as n from public.cities_offered`).catch(() => [{ n: -1 }]))[0].n <= 0, "a member cannot read the list");
  check((await fails(`insert into public.cities_offered (slug) values ('paris')`)) !== null, "nor add a city to it");
  await asService();
}

console.log("\n— the same call twice —");
{
  const r = (await rows(`select * from public.cities_offer(${THREE})`))[0];
  check(r.live === 3 && r.retired === 0, "a second call finds nothing left to do", JSON.stringify(r));
}

console.log("\n— opening a city again —");
{
  const r = (await rows(`select * from public.cities_offer(array['berlin', 'istanbul', 'munchen', 'paris'])`))[0];
  check(r.live === 4 && r.retired === 0, "four are live and nothing more is retired", JSON.stringify(r));
  check((await rows(`select status from public.cities where slug = 'paris'`))[0].status === "live", "the city is live again");
  check((await published("p-next")) === "", "its nights wait for the next sync to publish them: the call itself publishes nothing");
  check((await published("m-next", "b-next", "i-next")) === "b-next i-next m-next", "the others are untouched");
  /* what the sync does for a live city: the upsert writes is_published again */
  await db.exec(`update public.events set is_published = true where slug = 'p-next'`);
  const back = (await rows(`select * from public.cities_offer(${THREE})`))[0];
  check(back.live === 3 && back.retired === 1 && (await published("p-next")) === "", "and closing it again retires what the sync brought back", JSON.stringify(back));
}

console.log("\n— a city that was only planned is left alone —");
{
  await db.exec(`update public.cities set status = 'planned' where slug = 'wien'`);
  await db.exec(`select * from public.cities_offer(${THREE})`);
  check((await rows(`select status from public.cities where slug = 'wien'`))[0].status === "planned", "planned stays planned");
}

console.log("\n— lifting it: name every city —");
{
  await db.exec(`update public.cities set status = 'soon' where slug = 'wien'`);
  const every = (await rows(`select array_agg(slug) as a from public.cities`))[0].a;
  const r = (await rows(`select * from public.cities_offer($$\{${every.join(",")}\}$$::text[])`))[0];
  check(r.waiting === 0 && r.retired === 0, "every city is live again and nothing is retired", JSON.stringify(r));
  check((await published("p-next", "p-kept", "w-ours")) === "", "what was retired waits for the sync or a hand, as the header says");
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
