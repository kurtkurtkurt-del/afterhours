/* afterhours — the browser roles hold no table right row security cannot judge (140)
   Builds the database as the setup has it, as loose as live (shim, then 00…135), shows the
   hole first (anon empties a table and hangs a trigger on it, past every policy), then
   loads 140 and reads the catalog: no table or view in public leaves anon or authenticated
   truncate, references, trigger (or maintain), and a table a later file makes does not
   hand them out either. What 140 took is exactly the planned list, nothing else moved
   (select, service_role, the private schema, the functions). Then as the roles: the
   truncate and the trigger are refused, every write the app and the site make still goes
   in, and the writes nobody makes are refused by the grant, not only by a policy.

     node test/table-grants.test.mjs
     GRANTS_WITHOUT_140=1 node test/table-grants.test.mjs   140 is not loaded: the red proof */

import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";

const read = (y) => readFile(new URL(y, import.meta.url), "utf8");
let passed = 0, failed = 0;
const check = (k, name, extra = "") => {
  if (k) { passed++; console.log("  ✓ " + name); }
  else { failed++; console.log("  ✗ " + name + (extra ? "  → " + extra : "")); }
};
process.on("unhandledRejection", (e) => { console.log("\nERROR: " + ((e && e.message) || e)); process.exit(1); });

const WITHOUT = !!process.env.GRANTS_WITHOUT_140;
const db = new PGlite();
await db.exec(await read("../test/supabase-shim.sql"));
/* the setup up to 140; once the setup carries 140, its part is held back and run where 140
   is loaded below (so the hole can be shown first); files after 140 are not loaded, the
   test reads what 140 itself does */
const setup = await read("../sql/setup-1-structure.sql");
const at = setup.search(/^--  .*\(140_table_grants\.sql\)\s*$/m);
const next = at < 0 ? -1 : setup.slice(at + 1).search(/^--  .*\(\d+_[a-z0-9_]+\.sql\)\s*$/m);
const end = next < 0 ? setup.length : at + 1 + next;
const rest = at < 0 ? await read("../sql/140_table_grants.sql") : setup.slice(at, end);
await db.exec(at < 0 ? setup : setup.slice(0, at));

const [ADA, LENA, TOBI] = [
  "aaaaaaaa-1111-1111-1111-111111111111", // ada, a member
  "bbbbbbbb-2222-2222-2222-222222222222", // lena, an admin
  "cccccccc-3333-3333-3333-333333333333", // tobi, ada's friend
];
const as = (id) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${id}"}';`);
const asAnon = () => db.exec(`set role anon; set request.jwt.claims = '';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const one = async (sql) => (await db.query(sql)).rows[0];
const rows = async (sql) => (await db.query(sql)).rows;
/* run as someone inside a transaction that is always rolled back: the answer, never a trace */
const tryAs = async (who, sql) => {
  await db.exec("begin");
  try { await who(); return await fails(sql); } finally { await db.exec("rollback"); await asService(); }
};
const denied = (m) => /permission denied/.test(m ?? "");

await asService();
await db.exec(`insert into auth.users (id, email) values ('${ADA}','ada@x'),('${LENA}','lena@x'),('${TOBI}','tobi@x');
  update public.profiles set handle = 'ada' where id = '${ADA}';
  update public.profiles set handle = 'lena', is_admin = true where id = '${LENA}';
  update public.profiles set handle = 'tobi' where id = '${TOBI}';
  insert into public.friendships (requester_id, addressee_id, status) values ('${ADA}', '${TOBI}', 'accepted');
  insert into public.feedback (kind, body) values ('other', 'a note that is there already');`);
const ev = await one(`select id, slug from public.events where is_published order by starts_at nulls last, id limit 1`);
const dj = (await one(`select id from public.djs order by id limit 1`)).id;

/* every right the three roles hold on a relation, a column or a function, one string each */
const MAINTAIN = Number((await one(`select current_setting('server_version_num') v`)).v) >= 170000;
const RIGHTS = ["select", "insert", "update", "delete", "truncate", "references", "trigger", ...(MAINTAIN ? ["maintain"] : [])];
const ROLES = ["anon", "authenticated", "service_role"];
const list = (a) => `array[${a.map((x) => `'${x}'`).join(", ")}]`;
async function rights() {
  const rel = await rows(`select format('%s %I.%I %s', r.role, n.nspname, c.relname, p.priv) as k
    from pg_class c join pg_namespace n on n.oid = c.relnamespace, unnest(${list(ROLES)}) r(role), unnest(${list(RIGHTS)}) p(priv)
    where n.nspname in ('public', 'private') and c.relkind in ('r', 'p', 'v', 'm', 'f') and has_table_privilege(r.role, c.oid, p.priv)`);
  const col = await rows(`select format('%s %I.%I.%I %s', r.role, n.nspname, c.relname, a.attname, p.priv) as k
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped,
      unnest(${list(ROLES)}) r(role), unnest(array['select', 'insert', 'update', 'references']) p(priv)
    where n.nspname in ('public', 'private') and c.relkind in ('r', 'p', 'v', 'm', 'f')
      and has_column_privilege(r.role, c.oid, a.attnum, p.priv) and not has_table_privilege(r.role, c.oid, p.priv)`);
  const fn = await rows(`select format('%s %s execute', r.role, p.oid::regprocedure) as k
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace, unnest(${list(ROLES)}) r(role)
    where n.nspname in ('public', 'private') and has_function_privilege(r.role, p.oid, 'execute')`);
  return new Set([...rel, ...col, ...fn].map((r) => r.k));
}

// ------------------------------------------------------------ the hole, before 140

console.log("\n— the hole: before 140, row security does not stand in the way —");
const before = await rights();
{
  const t = await tryAs(asAnon, `truncate public.feedback; do $$ begin if exists (select 1 from public.feedback) then raise exception 'still there'; end if; end $$;`);
  check(t === null, "anon may empty feedback, every row, though no policy lets it read one", t ?? "");
  const g = await tryAs(asAnon, `create trigger zz_hook before insert on public.profiles for each row execute function public.comments_check_depth()`);
  check(g === null, "and may hang its own trigger on profiles", g ?? "");
}

if (!WITHOUT) await db.exec(rest);
else console.log("\n— GRANTS_WITHOUT_140: 140 is not loaded, this run has to go red —");
const after = await rights();

// ------------------------------------------------------------ the catalog

console.log("\n— no table or view in public leaves the browser roles a right past row security —");
const WHOLE = ["truncate", "references", "trigger", ...(MAINTAIN ? ["maintain"] : [])];
{
  const left = await rows(`select format('%s %I %s', r.role, c.relname, p.priv) as k
    from pg_class c join pg_namespace n on n.oid = c.relnamespace, unnest(array['anon', 'authenticated']) r(role), unnest(${list(WHOLE)}) p(priv)
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f') and has_table_privilege(r.role, c.oid, p.priv)`);
  const n = (await one(`select count(*)::int n from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')`)).n;
  check(left.length === 0, `${n} tables and views in public, none leaves anon or authenticated ${WHOLE.join(", ")}`,
    left.slice(0, 6).map((r) => r.k).join(" ; ") + (left.length > 6 ? ` … and ${left.length - 6} more` : ""));
  const cols = [...after].filter((k) => /^(anon|authenticated) public\.\S+\.\S+ references$/.test(k));
  check(cols.length === 0, "nor references on any single column", cols.slice(0, 4).join(" ; "));
}
{
  /* a table a later file makes (the default privileges of the role that runs the files) */
  await db.exec("begin");
  await db.exec("create table public.zz_later (id int primary key)");
  const r = await one(`select ${["anon", "authenticated"].flatMap((role) => WHOLE.map((p) => `has_table_privilege('${role}', 'public.zz_later', '${p}')`)).join(" or ")} as any,
    has_table_privilege('anon', 'public.zz_later', 'select') and has_table_privilege('authenticated', 'public.zz_later', 'insert') as rest,
    has_table_privilege('service_role', 'public.zz_later', 'truncate') as service`);
  await db.exec("rollback");
  check(!r.any, "a table a later file makes hands the browser roles none of them", JSON.stringify(r));
  check(r.rest && r.service, "it still hands them the rest, as before (catalog-locks sees it as a door), and the server key all");
}

console.log("\n— what 140 took is the planned list, nothing else moved —");
/* the writes 140 takes: signed out, every one but the feedback columns; signed in, those
   nobody makes and no policy allows (as 140 says why, table by table) */
const PLANNED = {
  anon: "all but feedback inserts",
  authenticated: {
    insert: ["events_public", "comments_public", "comments_read", "migrations", "venue_managers", "checkins", "profiles"],
    update: ["events_public", "comments_public", "comments_read", "migrations", "venue_managers", "room_posts"],
    delete: ["events_public", "comments_public", "comments_read", "migrations", "venue_managers", "feedback", "checkins", "profiles", "profile_settings"],
  },
};
{
  const taken = [...before].filter((k) => !after.has(k));
  const added = [...after].filter((k) => !before.has(k));
  const planned = (role, rel, priv) => !/^(insert|update|delete)$/.test(priv) ? false
    : role === "anon" ? !(rel === "feedback" && priv === "insert")
    : (PLANNED[role][priv] ?? []).includes(rel);
  const want = new Set();
  for (const k of before) {
    const m = k.match(/^(anon|authenticated) public\.(\S+) (\S+)$/);
    if (!m) continue;
    const [, role, rel, priv] = m;
    if (rel.includes(".")) {                       // a column: references, or a write a table-wide revoke takes too
      const [t] = rel.split(".");
      if (priv === "references" || planned(role, t, priv)) want.add(k);
      continue;
    }
    if (WHOLE.includes(priv) || planned(role, rel, priv)) want.add(k);
  }
  const extra = taken.filter((k) => !want.has(k));
  const missing = [...want].filter((k) => !taken.includes(k));
  check(added.length === 0, "140 gives nothing", added.slice(0, 4).join(" ; "));
  check(missing.length === 0, `it takes ${want.size} rights: every planned one`, missing.slice(0, 6).join(" ; ") + (missing.length > 6 ? ` … and ${missing.length - 6} more` : ""));
  check(extra.length === 0, "and nothing that was not planned", extra.slice(0, 6).join(" ; "));
  const nothing = (re) => taken.filter((k) => re.test(k));
  check(nothing(/^service_role /).length === 0, "the server key keeps everything");
  check(nothing(/ private\./).length === 0, "the private schema is untouched");
  check(nothing(/ execute$/).length === 0 && nothing(/ select$/).length === 0, "no function and no read changes");
  const writes = (role) => taken.filter((k) => k.startsWith(role + " ") && / (insert|update|delete)$/.test(k) && !/\.\S+\./.test(k.split(" ")[1])).length;
  console.log(`  (${taken.length} rights taken: ${taken.length - writes("anon") - writes("authenticated")} past row security, writes ${writes("anon")} from anon and ${writes("authenticated")} from authenticated)`);
}

console.log("\n— signed out writes nothing but a feedback note; nobody writes a profile row whole —");
{
  const anonWrites = [...after].filter((k) => /^anon public\.\S+ (insert|update|delete)$/.test(k));
  check(anonWrites.length > 0 && anonWrites.every((k) => /^anon public\.feedback\.\S+ insert$/.test(k)),
    `anon holds no write in public but the feedback columns it sends (${anonWrites.filter((k) => /^anon public\.feedback\./.test(k)).length})`, anonWrites.filter((k) => !/^anon public\.feedback\./.test(k)).slice(0, 6).join(" ; "));
  const prof = [...after].filter((k) => /^(anon|authenticated) public\.profiles(\.\S+)? (insert|update|delete)$/.test(k)).sort();
  const cols = ["bio", "city_id", "display_name", "handle"].map((c) => `authenticated public.profiles.${c} update`);
  check(JSON.stringify(prof) === JSON.stringify(cols), "on profiles the only write left is a member updating bio, city_id, display_name, handle", prof.join(" ; "));
  const door = await one(`select ${["anon", "authenticated"].flatMap((r) => ["host_status", "host_id"].flatMap((c) => ["insert", "update"].map((p) =>
    `has_column_privilege('${r}', 'public.profiles', '${c}', '${p}')`))).join(" or ")} as any`);
  check(!door.any, "host_status and host_id: no browser role may insert or update either (138's door)");
}

// ------------------------------------------------------------ as the roles

console.log("\n— as the roles: the truncate and the trigger are refused —");
{
  const a = await tryAs(asAnon, `truncate public.feedback`);
  check(denied(a), "anon cannot empty feedback", a ?? "it emptied it");
  const b = await tryAs(() => as(ADA), `truncate public.swipes`);
  check(denied(b), "a member cannot empty swipes", b ?? "it emptied them");
  const c = await tryAs(() => as(LENA), `truncate public.dj_sets`);
  check(denied(c), "nor can an admin empty the DJ sets (staff write rows, through their policy)", c ?? "it emptied them");
  const d = await tryAs(asAnon, `create trigger zz_hook before insert on public.profiles for each row execute function public.comments_check_depth()`);
  check(denied(d), "anon cannot hang a trigger on profiles", d ?? "it hung one");
  const e = await tryAs(() => as(ADA), `create trigger zz_hook after insert on public.comments for each row execute function public.comments_check_depth()`);
  check(denied(e), "nor can a member, on comments", e ?? "it hung one");
  check((await one(`select count(*)::int n from public.feedback`)).n === 1, "the note is still there");
}

console.log("\n— every write the app and the site make still goes in —");
{
  const ok = async (who, sql, name) => { const m = await tryAs(who, sql); check(m === null, name, m ?? ""); };
  const asAda = () => as(ADA), asLena = () => as(LENA);
  await ok(asAda, `insert into public.comments (event_id, body, client_id) values ('${ev.id}', 'see you there', gen_random_uuid())
    on conflict (author_id, client_id) do nothing`, "a member writes a comment, the app's way (upsert, ignore duplicates)");
  await ok(asAda, `insert into public.comments (event_id, body) values ('${ev.id}', 'see you there')`, "and the site's way (plain insert)");
  await ok(asAnon, `insert into public.feedback (kind, body, contact) values ('other', 'a note from the site, signed out', 'x@y')`, "signed out, feedback goes in");
  await ok(asAda, `insert into public.feedback (kind, body, screen, build, platform) values ('other', 'a note from the app', 'deck', '1.0', 'ios')`, "signed in, from the app too");
  await ok(asLena, `do $$ begin update public.feedback set handled = true where kind = 'other'; if not found then raise exception 'not marked'; end if; end $$;`, "an admin marks a note handled");
  await ok(asAda, `insert into public.dj_follows (dj_id) values ('${dj}'); delete from public.dj_follows where dj_id = '${dj}';`, "a member follows a DJ and lets go");
  await ok(asAda, `select public.swipe_set('${ev.slug}', 'right'); select public.swipe_set('${ev.slug}', 'left');
    delete from public.swipes where event_id = '${ev.id}'; select public.swipe_set('${ev.slug}', 'right'); select public.swipes_reset();`,
    "a member swipes, swipes again, takes it back, resets (swipe_set and swipes_reset run as the caller)");
  await ok(asAda, `do $$ begin update public.profile_settings set locale = 'de' where user_id = '${ADA}'; if not found then raise exception 'not saved'; end if; end $$;`, "a member saves a setting");
  await ok(asAda, `select public.friend_remove('${TOBI}')`, "a member ends a friendship (friend_remove runs as the caller)");
  await ok(asAda, `do $$ begin update public.profiles set display_name = 'Ada', bio = 'hi' where id = '${ADA}'; if not found then raise exception 'not saved'; end if; end $$;`, "a member edits their profile (the column rights)");
  await ok(asLena, `do $$ begin update public.events set title = title where id = '${ev.id}'; if not found then raise exception 'not written'; end if; end $$;`, "an admin still writes a night (staff rights stay)");
  await asService();
  await db.exec(`insert into public.checkins (user_id, event_id) values ('${ADA}', '${ev.id}')`);
  await ok(asAda, `do $$ begin update public.checkins set show_friends = false where user_id = '${ADA}'; if not found then raise exception 'not saved'; end if; end $$;`, "a member hides a check-in from friends (the column right)");
  await asService();
  await db.exec(`delete from public.checkins where user_id = '${ADA}'`);
}

console.log("\n— the writes nobody makes are refused by the grant, not only by a policy —");
{
  const no = async (who, sql, name) => { const m = await tryAs(who, sql); check(denied(m), name, m ?? "it went in"); };
  await no(asAnon, `insert into public.cities (slug, name) values ('zz', 'zz')`, "signed out, no city");
  await no(asAnon, `update public.dj_follows set dj_id = dj_id`, "signed out, no follow is changed");
  await no(asAnon, `delete from public.feedback`, "signed out, no note is deleted");
  await no(asAnon, `insert into public.friendships (requester_id, addressee_id) values ('${ADA}', '${TOBI}')`, "signed out, no friendship is asked");
  await no(() => as(ADA), `insert into public.checkins (user_id, event_id) values ('${ADA}', '${ev.id}')`, "a member does not check in by insert (check_in does)");
  await no(() => as(ADA), `delete from public.profiles where id = '${ADA}'`, "a member does not delete a profile by delete (delete_account does)");
  await no(() => as("dddddddd-4444-4444-4444-444444444444"), `insert into public.profiles (id, handle, host_status, host_id)
    values ('dddddddd-4444-4444-4444-444444444444', 'dora', 'APPROVED', '${ADA}')`, "nor makes a profile row by insert (the sign-up trigger does)");
  await no(() => as(ADA), `update public.profiles set host_status = 'APPROVED' where id = '${ADA}'`, "nor lets themself in by update");
  await no(asAnon, `update public.profiles set bio = 'x'`, "signed out, no profile is updated");
  await no(asAnon, `update public.events set title = 'x'`, "signed out, no night is updated");
  await no(asAnon, `delete from public.swipes`, "signed out, no swipe is deleted");
  await no(asAnon, `insert into public.comments (event_id, body) values ('${ev.id}', 'from nobody')`, "signed out, no comment goes in");
  await no(() => as(ADA), `update public.room_posts set body = 'x'`, "a member does not rewrite a room post");
  await no(() => as(ADA), `delete from public.feedback`, "nor delete a note");
  await no(() => as(LENA), `insert into public.migrations (name) values ('zz.sql')`, "an admin does not write the applied-files ledger");
  await no(() => as(LENA), `insert into public.venue_managers (venue_id, user_id) select id, '${LENA}' from public.venues limit 1`, "nor the venue staff list (staff RPCs do)");
  /* a view that cannot be updated says so before it asks for the right: read the grant */
  const views = await rows(`select format('%s %s %s', r, v, p) as k from unnest(array['anon', 'authenticated']) r,
    unnest(array['public.events_public', 'public.comments_public', 'public.comments_read']) v, unnest(array['insert', 'update', 'delete']) p
    where has_table_privilege(r, v, p)`);
  check(views.length === 0, "nor through a view: no browser role holds a write on the three views", views.map((r) => r.k).slice(0, 4).join(" ; "));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
