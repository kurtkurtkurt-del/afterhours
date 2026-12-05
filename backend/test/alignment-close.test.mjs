/* afterhours — the alignment closed (134)
   Loads the whole chain as the setup has it (00…134: 132, 133 and 134 included) and asks:
     134 pastes again on a populated database
     a handle a ban keeps: the sign-up and the handle guard ask the salted mark themselves
     room_info counts and names only whom room_list shows (both sides of a block, a closed account)
     the old token of a deleted account: "sign in first" at intro_hints, report and the read
       ceiling, inside the deletion window and after it (no raw foreign key error)
     is_admin: not through the table, own row included; profile_me gives it; the panel works
   and then, with everything loaded together, one check for each of the seven critical
   findings of the four reviewers: R1-01, R1-02, R1-03, R2-01, R2-02, R3-01, R3-02. */

import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";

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

const id = (c, n) => `${c.repeat(8)}-${n}${n}${n}${n}-${n}${n}${n}${n}-${n}${n}${n}${n}-${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}`;
const as = (u) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${u}"}';`);
const asAnon = () => db.exec(`set role anon; set request.jwt.claims = '';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
const fresh = `select set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr}', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, false);`;
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const one = async (sql) => (await db.query(sql)).rows[0];
const rows = async (sql) => (await db.query(sql)).rows;
const val = async (sql) => { try { return Object.values((await db.query(sql)).rows[0] ?? {})[0] ?? null; } catch (e) { return "ERR " + e.message; } };

/* ada asks. lena blocked ada, ada blocked tobi, kai was closed by the staff, hid is a stranger
   who is not discoverable, mia is ada's friend, opn an open stranger, del deletes the account,
   gus and zed carry a block from before 124, desk is the admin. */
const P = { ada: id("a", "6"), lena: id("b", "6"), tobi: id("c", "6"), kai: id("d", "6"), hid: id("e", "6"),
            mia: id("f", "6"), opn: id("1", "6"), del: id("2", "6"), gus: id("3", "6"), zed: id("4", "6"), desk: id("5", "6") };
const NAME = (h) => `${h[0].toUpperCase()}${h.slice(1)} Name`;
await asService();
for (const [h, u] of Object.entries(P)) {
  await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('${u}', '${h}.mail@private.x', '{"name":"${NAME(h)}"}');
                 update public.profiles set handle = '${h}', display_name = '${NAME(h)}', bio = 'bio of ${h}' where id = '${u}'`);
}
await db.exec(`update public.profiles set is_admin = true, account_type = 'admin' where id = '${P.desk}'`);
await db.exec(`update public.profile_settings set discoverable = false where user_id = '${P.hid}'`);
await db.exec(`insert into public.friendships (requester_id, addressee_id, status) values
  ('${P.ada}', '${P.mia}', 'accepted'), ('${P.ada}', '${P.lena}', 'accepted'), ('${P.ada}', '${P.tobi}', 'accepted'), ('${P.ada}', '${P.kai}', 'accepted')`);
const ev = await one(`select id, slug from public.events where is_published and starts_at > now() order by starts_at limit 1`);
await db.exec(`update public.events set starts_at = now() - interval '1 hour' where id = '${ev.id}'`);
/* everybody kept the night and checked in; the three ada may not see wrote first, so a
   quote that skipped no one would be theirs */
const ORDER = ["lena", "tobi", "kai", "mia", "opn", "hid", "ada"];
for (const h of ORDER) {
  await db.exec(`insert into public.swipes (user_id, event_id, direction) values ('${P[h]}', '${ev.id}', 'right') on conflict do nothing`);
  await db.exec(`insert into public.checkins (user_id, event_id, show_friends, live, lat, lng) values ('${P[h]}', '${ev.id}', true, true, 48.13, 11.57) on conflict do nothing`);
  await db.exec(`insert into public.room_posts (event_id, user_id, body, created_at) values ('${ev.id}', '${P[h]}', 'room line of ${h}', now() - interval '50 minutes' + interval '1 minute' * ${ORDER.indexOf(h)})`);
}
await as(P.lena); await db.exec(`select public.block_user('${P.ada}')`);
await as(P.ada); await db.exec(`select public.block_user('${P.tobi}')`);
await as(P.desk); await db.exec(`select public.staff_ban('${P.kai}', 'spam')`);
await asService();

console.log("\n— the three files run again, in order, on a populated database (R2-02) —");
{
  /* a block from before 124: no kept name. Live before 132 had no stamp of 132. */
  await db.exec(`insert into public.blocks (blocker_id, blocked_id, created_at) values ('${P.gus}', '${P.zed}', now() - interval '30 days')`);
  await db.exec(`delete from public.migrations where name = '132_alignment_fixes_people.sql'`);
  for (const f of ["132_alignment_fixes_people", "133_alignment_fixes_safety", "134_alignment_close", "135_alignment_owner_calls"]) {
    check(!(await fails(await read(`../sql/${f}.sql`))), `${f} pastes`);
  }
  check((await one(`select kept_name from public.blocks where blocker_id = '${P.gus}' and blocked_id = '${P.zed}'`)).kept_name === NAME("zed"),
    "R2-02: a block from before 124 gets the name the blocker could see (everything loaded)");
  check(!(await fails(await read("../sql/134_alignment_close.sql"))), "134 pastes a second time");
  check((await rows(`select 1 from public.migrations where name = '134_alignment_close.sql'`)).length === 1, "and is stamped once");
}

console.log("\n— a handle a ban keeps, asked salted (133's requests 2 and 3) —");
{
  await asService();
  await db.exec(`insert into public.banned_marks (mark, handle) values (md5('gone_one.mail@private.x'), 'gone_one')`);
  const m = await one(`select handle from public.banned_marks where mark = public.banned_mark_of('mail', md5('gone_one.mail@private.x'))`);
  check(m && /^[0-9a-f]{64}$/.test(m.handle), "the mark is salted (133)", JSON.stringify(m));
  /* the sign-up alone, without 133's guard on the row: the wish is dropped by handle_new_user itself */
  await db.exec("begin");
  await db.exec(`alter table public.profiles disable trigger banned_handle_guard`);
  const NEWU = id("6", "6");
  await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('${NEWU}', 'new.one@private.x', '{"handle":"gone_one"}')`);
  const born = await one(`select handle, onboarded_at from public.profiles where id = '${NEWU}'`);
  check(born && born.handle === null && born.onboarded_at === null, "handle_new_user drops a wished handle the marks keep", JSON.stringify(born));
  /* the handle guard alone: an edit to it is refused */
  const e = await fails(`update public.profiles set handle = 'gone_one' where id = '${P.opn}'`);
  check(/handle: taken/.test(e ?? ""), "guard_handle refuses it on an edit", e);
  await db.exec("rollback");
  /* and with everything in place: the same */
  const NEW2 = id("7", "6");
  await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('${NEW2}', 'new.two@private.x', '{"handle":"gone_one"}')`);
  check((await one(`select handle from public.profiles where id = '${NEW2}'`)).handle === null, "with every guard on: born without it");
  const NEW3 = id("8", "6");
  await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('${NEW3}', 'new.three@private.x', '{"handle":"free_one"}')`);
  check((await one(`select handle from public.profiles where id = '${NEW3}'`)).handle === "free_one", "a handle nobody keeps is still given at sign-up");
  await as(P.opn);
  check((await val(`select public.handle_status('gone_one')`)) === "taken", "handle_status: taken (132)");
  await asService();
}

console.log("\n— room_info counts whom the room shows (132's request 4) —");
{
  const seen = async () => {
    const r = await one(`select who_count, initials from public.room_info('${ev.slug}')`);
    return { n: r.who_count, i: r.initials };
  };
  await asService();
  const all = (await one(`select count(*)::int as n from public.checkins where event_id = '${ev.id}'`)).n;
  await as(P.ada);
  const a = await seen();
  const list = await rows(`select who from public.room_list('${ev.slug}')`);
  check(a.n === all - 3, "ada: the count leaves out lena (blocked her), tobi (she blocked), kai (closed)", `${a.n} of ${all}`);
  check(a.i.length === a.n && !a.i.includes("l") && !a.i.includes("t") && !a.i.includes("k"), "and so do the initials", JSON.stringify(a.i));
  check(JSON.stringify([...a.i].sort()) === JSON.stringify(list.map((r) => r.who).sort()), "the same people as room_list", JSON.stringify(list));
  await as(P.lena);
  const l = await seen();
  check(l.n === all - 2 && !l.i.includes("a") && !l.i.includes("k"), "lena: not ada (her block), not kai", JSON.stringify(l));
  await asAnon();
  const n = await seen();
  check(n.n === all - 1 && n.i.length === 0, "signed out: everybody but the closed account, and no initials", JSON.stringify(n));
  await asService();
}

console.log("\n— the old token of a deleted account (132's request 5) —");
{
  await as(P.del); await db.exec(fresh); await db.exec(`select public.delete_account()`);
  await as(P.del);
  for (const [label, sql] of [["intro_hints", `select public.intro_hints('x000000000000')`],
                              ["report", `select public.report('profile', 'ada', 'Other')`],
                              ["profile_card", `select * from public.profile_card('ada')`]]) {
    const r = await val(sql);
    check(/sign in first/.test(r ?? ""), `${label}, inside the deletion window: 'sign in first'`, String(r));
  }
  /* after the window: the mark is pruned, the token still names the id */
  await asService();
  await db.exec(`delete from public.account_deletions`);
  await as(P.del);
  for (const [label, sql] of [["intro_hints", `select public.intro_hints('x000000000000')`],
                              ["report", `select public.report('profile', 'ada', 'Other')`],
                              ["people_search", `select * from public.people_search('ad')`],
                              ["profile_card", `select * from public.profile_card('ada')`]]) {
    const r = await val(sql);
    check(/sign in first/.test(r ?? "") && !/foreign key/.test(r ?? ""), `${label}, after it: 'sign in first', no foreign key error`, String(r));
  }
  await as(P.mia);
  check(!/sign in first/.test((await val(`select count(*) from public.people_search('ad')`)) ?? ""), "a living member still searches");
  await asService();
}

console.log("\n— is_admin, not through the table —");
{
  await as(P.ada);
  const own = await fails(`select is_admin from public.profiles where id = '${P.ada}'`);
  check(/permission denied/.test(own ?? ""), "a member cannot select is_admin on her own row", own);
  check((await rows(`select handle, display_name from public.profiles where id = '${P.ada}'`)).length === 1, "the rest of her own row as before");
  check((await one(`select * from public.profile_me()`)).is_admin === false, "profile_me gives it (false)");
  await asAnon();
  check(Boolean(await fails(`select is_admin from public.profiles`)), "signed out: refused too");
  await as(P.desk);
  check(Boolean(await fails(`select is_admin from public.profiles where id = '${P.desk}'`)), "the admin does not read it through the table either");
  check((await one(`select * from public.profile_me()`)).is_admin === true, "profile_me: true for the admin (the menu shows the panel link)");
  check((await val(`select public.my_role()`)) === "admin", "my_role: admin (the panel opens)");
  const people = await rows(`select handle, role from public.admin_people_by('', 'admin')`);
  check(people.some((r) => r.handle === "desk"), "admin_people_by lists the admins", JSON.stringify(people));
  check((await val(`select public.admin_set_admin('${P.opn}', true)`)) === "ok", "admin_set_admin still makes an admin");
  check((await val(`select public.admin_set_admin('${P.opn}', false)`)) === "ok", "and takes it back");
  check(typeof (await one(`select public.admin_overview() as o`)).o === "object", "admin_overview answers");
  await as(P.ada);
  const up = await fails(`update public.profiles set is_admin = true where id = '${P.ada}'`);
  await asService();
  check(Boolean(up) && (await one(`select is_admin from public.profiles where id = '${P.ada}'`)).is_admin === false, "a member still cannot make herself admin", up);
  const priv = await one(`select has_column_privilege('authenticated', 'public.profiles', 'is_admin', 'select') as u,
                                 has_column_privilege('anon', 'public.profiles', 'is_admin', 'select') as a,
                                 has_column_privilege('authenticated', 'public.profiles', 'handle', 'select') as h`);
  check(priv.u === false && priv.a === false && priv.h === true, "the column grant: is_admin closed to both browser roles, handle open", JSON.stringify(priv));
}

console.log("\n— the seven critical findings, everything loaded —");
{
  /* R1-01 */
  await as(P.ada);
  await db.exec(`insert into public.friendships (requester_id, addressee_id, status) values ('${P.ada}', '${P.mia}', 'accepted') on conflict do nothing`).catch(() => {});
  const mine = (await rows(`select * from public.my_cards() where slug = '${ev.slug}'`))[0];
  const theirs = (await rows(`select * from public.person_cards('mia') where slug = '${ev.slug}'`))[0];
  const quoted = [mine?.q1_body, mine?.q2_body, theirs?.q1_body, theirs?.q2_body].join("|");
  check(mine && theirs && mine.q1_body && !/room line of (lena|tobi|kai)\b/.test(quoted),
    "R1-01: my_cards and person_cards quote no line across a block (either way) or of a closed account", quoted);

  /* R1-02 */
  await asService();
  for (const h of ["lena", "kai", "mia", "tobi"]) {
    await db.exec(`insert into public.notifications (user_id, actor_id, kind, dest_kind, dest_id) values ('${P.ada}', '${P[h]}', 'friend_accepted', 'person', '${P[h]}')`);
  }
  const others = await rows(`select u.id, u.email from auth.users u where u.id <> '${P.ada}'`);
  others.push({ id: P.del, email: "del.mail@private.x" });
  await as(P.ada);
  const ex = (await one(`select public.export_me() as x`)).x;
  const leaves = [];
  const walk = (v, path) => {
    if (v && typeof v === "object") { for (const [k, x] of Object.entries(v)) { if (!Array.isArray(v)) leaves.push([path + ".#key", k]); walk(x, `${path}.${Array.isArray(v) ? "*" : k}`); } }
    else if (v !== null && v !== undefined) leaves.push([path, String(v)]);
  };
  walk(ex, "$");
  const hits = [];
  for (const o of others) for (const [path, s] of leaves) {
    if (s.includes(o.id)) hits.push(`${path}: id`);
    if (o.email && s.includes(o.email)) hits.push(`${path}: email`);
  }
  check(hits.length === 0 && leaves.length > 20, "R1-02: the export holds no id or email of anybody else, at any depth (keys included)", hits.slice(0, 6).join("; "));

  /* R1-03 */
  await as(P.ada);
  const b = await one(`select public.is_banned('${P.kai}') as kai, public.is_banned('${P.mia}') as mia`);
  check(b.kai === false && b.mia === false, "R1-03: is_banned about anybody else is false for a member, closed or not", JSON.stringify(b));
  await as(P.kai);
  check((await val(`select public.is_banned('${P.kai}')`)) === true, "(the closed account learns its own state)");

  /* R2-01 */
  await as(P.ada);
  const k = await one(`select public.is_blocked('${P.lena}') as b, public.hidden_by_block('${P.lena}') as h`);
  check(k.b === false && k.h === false, "R2-01: the blocked one hears nothing of the block put on her (is_blocked, hidden_by_block)", JSON.stringify(k));
  await as(P.lena);
  const k2 = await one(`select public.is_blocked('${P.ada}') as b, public.hidden_by_block('${P.ada}') as h`);
  check(k2.b === true && k2.h === true, "(the one who blocked: true)", JSON.stringify(k2));

  /* R2-02 is above (the three files run again) */

  /* R3-01 */
  await asService(); await db.exec(`delete from public.read_counts`);
  await as(P.opn);
  const hid = await val(`select public.report('profile', 'hid', 'Other')`);
  const none = await val(`select public.report('profile', 'nosuch_one', 'Other')`);
  check(hid === null && none === null, "R3-01: a hidden stranger's profile answers exactly as one that is not there (null, no error)", `${hid} | ${none}`);
  await asService();
  check((await rows(`select 1 from public.reports where target = '${P.hid}'`)).length === 0, "(and nothing was written about her)");

  /* R3-02 */
  await asService(); await db.exec(`delete from public.read_counts`);
  await as(P.opn);
  for (let i = 0; i < 10; i++) await val(`select public.report('profile', 'probe_${i}', 'Other')`);
  await asService();
  const counted = (await one(`select coalesce(sum(n), 0)::int as n from public.read_counts where user_id = '${P.opn}' and kind = 'report'`)).n;
  await as(P.opn);
  const a1 = await val(`select public.report('profile', 'mia', 'Other')`);
  const a2 = await val(`select public.report('profile', 'hid', 'Other')`);
  const a3 = await val(`select public.report('profile', 'zzz_none', 'Other')`);
  check(counted === 10 && a1 === a2 && a2 === a3 && /slow down/.test(a1 ?? ""),
    "R3-02: ten invisible probes count ten; once full, one answer whatever the target", `${counted} | ${a1} | ${a2} | ${a3}`);
  await asService();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
