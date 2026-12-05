/* afterhours — the person card, as KULA keeps it (122) */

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
  if (e && e.where) console.log("  " + e.where);
  process.exit(1);
});

const db = new PGlite();
for (const d of ["../test/supabase-shim.sql", "../sql/setup-1-structure.sql"]) await db.exec(await read(d));

/* every RPC this file redefines, as the phones call it today */
const OWNED = [
  "profile_card(text)", "profile_extra(text)", "profile_me()", "profile_setup(text,text,text,text)",
  "people_search(text,integer)", "people_suggested(integer)", "people_mutual(uuid)", "people_relation(uuid)",
  "person_people(text)", "person_kept(text)", "person_cards(text)", "person_photo(text)",
];
const shapes = async () => {
  const out = {};
  for (const f of OWNED) {
    out[f] = (await db.query(`select pg_get_function_result('public.${f}'::regprocedure) as r,
                                     pg_get_function_arguments('public.${f}'::regprocedure) as a`)).rows[0];
  }
  return out;
};
const before = await shapes();

/* a second run must not trip over the first */
await db.exec(await read("../sql/122_person_card.sql"));
await db.exec(await read("../sql/122_person_card.sql"));
/* 131 joins the packages and lays over what the runs above took back */
await db.exec(await read("../sql/131_alignment_joins.sql"));
for (const f of ["132_alignment_fixes_people", "133_alignment_fixes_safety", "134_alignment_close", "135_alignment_owner_calls"]) await db.exec(await read(`../sql/${f}.sql`));

const id = (c) => `${c.repeat(8)}-2222-4222-8222-222222222222`;
const A = id("a"), F = id("f"), L = id("1"), H = id("4"), B = id("b"), K = id("c"), C = id("d"), X = id("e"), G = id("0"),
      T = id("9"), D = id("2"), Z = id("3");

const asUser = (u) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${u}"}';`);
const asGuest = (u) => db.exec(`set role authenticated; set request.jwt.claims = '{"sub":"${u}","is_anonymous":true}';`);
const asAnon = () => db.exec(`set role anon; set request.jwt.claims = '';`);
const asService = () => db.exec(`reset role; set request.jwt.claims = '';`);
/* the server acting for somebody: a definer function run by them */
const asServerFor = (u) => db.exec(`reset role; set request.jwt.claims = '{"sub":"${u}"}';`);
const fails = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const rows = async (sql) => (await db.query(sql)).rows;
const one = async (sql) => (await rows(sql))[0];
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";

console.log("\n— the shapes the phones call —");
{
  const after = await shapes();
  for (const f of OWNED) {
    check(JSON.stringify(after[f]) === JSON.stringify(before[f]), `${f} keeps its arguments and its columns`,
      JSON.stringify({ before: before[f], after: after[f] }));
  }
}

await asService();
const people = [
  [A, "ada", "Ada"], [F, "fen", "Fen"], [L, "lena", "Lena"], [H, "hal", "Hal"], [B, "bea", "Bea"],
  [K, "kai", "Kai"], [C, "cem", "Cem"], [X, "xan", "Xan"], [T, "tobi", "Tobi"], [D, "dora", "Dora"], [Z, "zed", "Zed"],
];
for (const [u, h, n] of people) {
  await db.exec(`insert into auth.users (id, email) values ('${u}', '${h}@x.com')`);
  await db.exec(`update public.profiles set handle = '${h}', display_name = '${n}', bio = '${n} here',
                   about = 'about ${n}', last_seen_at = now() - interval '3 hours 17 minutes' where id = '${u}'`);
}
await db.exec(`insert into auth.users (id, email, is_anonymous) values ('${G}', null, true)`);
await db.exec(`
  update public.profiles set is_admin = true where id = '${T}';
  insert into public.profile_settings (user_id, discoverable) values ('${H}', false), ('${X}', false), ('${K}', false)
    on conflict (user_id) do update set discoverable = false;
  insert into public.profile_photos (user_id, path) values
    ('${F}', '${F}/1.jpg'), ('${L}', '${L}/2.jpg'), ('${H}', '${H}/3.jpg'), ('${B}', '${B}/4.jpg'),
    ('${K}', '${K}/5.jpg'), ('${C}', '${C}/6.jpg'), ('${X}', '${X}/7.jpg');
  insert into public.profile_links (user_id, kind, value) values ('${F}', 'instagram', 'fen_ig'), ('${L}', 'instagram', 'lena_ig');
  insert into public.friendships (requester_id, addressee_id, status) values
    ('${A}', '${F}', 'accepted'), ('${A}', '${B}', 'accepted'), ('${A}', '${K}', 'accepted'), ('${A}', '${C}', 'accepted'),
    ('${F}', '${D}', 'accepted'), ('${F}', '${H}', 'accepted'), ('${F}', '${B}', 'accepted'), ('${F}', '${K}', 'accepted'),
    ('${F}', '${C}', 'accepted'),
    ('${X}', '${A}', 'pending');
`);
/* a night fen, kai and cem kept */
const ev = (await one(`select id from public.events_public order by starts_at nulls last limit 1`)).id;
await db.exec(`insert into public.swipes (user_id, event_id, direction) values
  ('${F}', '${ev}', 'right'), ('${K}', '${ev}', 'right'), ('${C}', '${ev}', 'right')`);
/* bea blocks ada; ada blocks kai. Under K4 (P3) the friendship rows stay; the door must still say no. */
await db.exec(`insert into public.blocks (blocker_id, blocked_id) values ('${B}', '${A}'), ('${A}', '${K}')`);
/* the friendships may have been taken by the block of 50 in this build; put them back, as K4 keeps them */
await db.exec(`alter table public.friendships disable trigger friendships_not_blocked;
  insert into public.friendships (requester_id, addressee_id, status) values
  ('${A}', '${B}', 'accepted'), ('${A}', '${K}', 'accepted') on conflict do nothing;
  alter table public.friendships enable trigger friendships_not_blocked;`);
/* cem is closed */
await db.exec(`select set_config('afterhours.ban', 'on', false);
  update public.profiles set banned_at = now(), banned_reason = 'spam', banned_by = '${T}' where id = '${C}';
  select set_config('afterhours.ban', '', false);`);

const PRIVATE = ["account_type", "onboarded_at", "last_seen_at", "terms_version", "terms_at", "adult",
                 "banned_at", "banned_reason", "banned_by"];

console.log("\n— a friend reads no private column —");
await asUser(A);
for (const col of PRIVATE) {
  const err = await fails(`select ${col} from public.profiles where id = '${F}'`);
  check(Boolean(err) && /permission denied/.test(err), `a friend cannot read ${col}`, err ?? "it was read");
}
check(/permission denied/.test(await fails(`select * from public.profiles where id = '${F}'`) ?? ""),
  "nor select * of a friend's row");
check(/permission denied/.test(await fails(`select banned_reason from public.profiles where id = '${C}'`) ?? ""),
  "nor the reason a closed friend was closed");
for (const col of PRIVATE) {
  const err = await fails(`select ${col} from public.profiles where id = '${A}'`);
  check(Boolean(err), `nor ${col} of your own row through the table (profile_me gives it)`, err ?? "it was read");
}
{
  const me = await one(`select * from public.profile_me()`);
  check(me && me.handle === "ada" && me.last_seen_at && me.is_admin === false && me.onboarded !== undefined,
    "profile_me still gives you your own private fields", JSON.stringify(me));
  check(me.friend_count === 1, "and counts only the friends that count (fen; not bea, kai, cem)", String(me && me.friend_count));
}

console.log("\n— the calls the site and the app make keep working —");
{
  /* 134: the menu asks profile_me (above) since 122; is_admin is no longer read through the table */
  const menu = await rows(`select handle, display_name from public.profiles where id = '${A}'`);
  check(menu.length === 1 && menu[0].handle === "ada" && Boolean(await fails(`select is_admin from public.profiles where id = '${A}'`)),
    "the own-row read keeps handle and display_name; is_admin only through profile_me (134)", JSON.stringify(menu));
  const card = await rows(`select id, handle, display_name, bio, about, city_id, created_at from public.profiles where id = '${F}'`);
  /* 131 (P2 §1, A-040): the row is for its owner and the admin; friends_kept is a definer now and names fen itself */
  check(card.length === 0, "a friend's row is not read through the table any more (131); friends_kept names them below", JSON.stringify(card));
  const fk = await rows(`select friend, slug from public.friends_kept(60)`);
  check(fk.some((r) => r.friend === "fen"), "friends_kept still names fen on what fen kept", JSON.stringify(fk));
  check(!fk.some((r) => r.friend === "kai" || r.friend === "cem"),
    "and not kai (blocked) or cem (closed)", JSON.stringify(fk));
}
check((await rows(`select 1 from public.profiles where id in ('${B}', '${K}', '${C}', '${L}', '${H}')`)).length === 0,
  "the row of a friend across a block (either way), a closed friend, a stranger: no row");
await asUser(B);
check((await rows(`select 1 from public.profiles where id = '${A}'`)).length === 0, "bea, who blocked ada, reads no row of hers");
await asUser(C);
check((await rows(`select 1 from public.profiles where id = '${A}'`)).length === 0, "cem, closed, reads no row of a friend");
await asUser(L);
check((await rows(`select 1 from public.profiles where id <> '${L}'`)).length === 0, "a stranger lists nobody");
await asAnon();
check((await rows(`select id from public.profiles`)).length === 0, "signed out: no rows, and no error");
await asUser(T);
check((await rows(`select handle from public.profiles where id = '${C}'`)).length === 1, "the admin still reads the row");
check(/permission denied/.test(await fails(`select banned_reason from public.profiles where id = '${C}'`) ?? ""),
  "but its private columns only through the staff functions");

console.log("\n— the card: one answer for every reason —");
const card = async (h) => JSON.stringify(await rows(`select * from public.profile_card(${q(h)})`));
const extra = async (h) => JSON.stringify(await rows(`select * from public.profile_extra(${q(h)})`));
const face = async (h) => (await one(`select public.person_photo(${q(h)}) as p`)).p;
await asUser(A);
{
  const fen = (await rows(`select * from public.profile_card('fen')`))[0];
  check(fen && fen.is_friend === true && fen.display_name === "Fen" && fen.kept_count === 1,
    "a friend's card: name, friend, kept count", JSON.stringify(fen));
  check(fen && fen.last_seen_day instanceof Date && fen.last_seen_day.getUTCHours() === 0 && fen.last_seen_day.getUTCMinutes() === 0,
    "last seen reaches a friend as a day, never an hour", String(fen && fen.last_seen_day));
  const lena = (await rows(`select * from public.profile_card('lena')`))[0];
  check(lena && lena.is_friend === false && lena.last_seen_day === null && lena.kept_count === null && lena.bio === "Lena here",
    "an open stranger's card: no last seen, no count", JSON.stringify(lena));
  const ex = (await rows(`select * from public.profile_extra('fen')`))[0];
  check(ex && ex.about === "about Fen" && ex.links.instagram === "fen_ig", "profile_extra: about and links to a friend");
  const exl = (await rows(`select * from public.profile_extra('lena')`))[0];
  check(exl && exl.about === "about Lena" && JSON.stringify(exl.links) === "{}", "profile_extra: about but no links to a stranger");
  check((await face("lena")) === `${L}/2.jpg`, "an open card shows its face (115)");
  check((await face("xan")) === `${X}/7.jpg`, "someone hidden who asked you shows you their face (115)");
  check((await card("xan")) === "[]", "but not their card");
}
const EMPTY = [];
for (const [who, h, why] of [
  [A, "hal", "a hidden stranger"], [A, "bea", "someone who blocked you"], [A, "kai", "someone you blocked"],
  [A, "cem", "a closed account"], [A, "nobody", "a handle nobody has"],
  [K, "ada", "someone who blocked you (the other way)"], [B, "ada", "someone you blocked (the other way)"],
]) {
  await asUser(who);
  const got = [await card(h), await extra(h), String(await face(h))];
  EMPTY.push(got.join("|"));
  check(got[0] === "[]" && got[1] === "[]" && got[2] === "null", `nothing for ${why}`, got.join(" | "));
}
await asGuest(G);
{
  const got = [await card("lena"), await extra("lena"), String(await face("lena"))];
  EMPTY.push(got.join("|"));
  check(got[0] === "[]" && got[1] === "[]" && got[2] === "null", "nothing for a guest, not even an open card", got.join(" | "));
}
await asUser(C);
{
  const got = [await card("fen"), await extra("fen")];
  check(got[0] === "[]" && got[1] === "[]", "nothing for anyone, when YOU are closed", got.join(" | "));
  check(/closed/.test(await fails(`select public.person_photo('fen')`) ?? ""), "and person_photo refuses a closed caller, as in 115");
}
await asService();
await db.exec(`delete from auth.users where id = '${Z}'`);
await asUser(A);
{
  const got = [await card("zed"), await extra("zed"), String(await face("zed"))];
  EMPTY.push(got.join("|"));
  check(got[0] === "[]", "nothing for a deleted account");
}
check(new Set(EMPTY).size === 1, "and the answers cannot be told apart", JSON.stringify([...new Set(EMPTY)]));
await asUser(C);
check((await rows(`select * from public.profile_card('cem')`)).length === 1, "a closed account still sees its own card");
await asAnon();
check((await card("lena")) === "[]", "signed out: profile_card answers, with nothing");

console.log("\n— profile_cards: up to 30 at once —");
await asUser(A);
{
  const got = await rows(`select handle, is_friend, photo, kept_count from public.profile_cards(array['lena','hal','bea','fen','@FEN','nobody','cem'])`);
  check(got.map((r) => r.handle).join() === "lena,fen", "only the cards you may see, in the order asked, once each",
    JSON.stringify(got));
  check(got[1] && got[1].photo === `${F}/1.jpg` && got[1].kept_count === 1, "with the face and what profile_card gives");
  const many = Array.from({ length: 40 }, (_, i) => `x${i}`).concat(["fen"]);
  const capped = await rows(`select handle from public.profile_cards(array[${many.map(q).join(",")}])`);
  check(capped.length === 0, "past 30 handles the rest are not looked at", JSON.stringify(capped));
}
await asGuest(G);
check((await rows(`select * from public.profile_cards(array['lena'])`)).length === 0, "a guest gets none");
await asAnon();
check(Boolean(await fails(`select * from public.profile_cards(array['lena'])`)), "signed out: closed");

console.log("\n— finding people —");
await asUser(A);
{
  const found = await rows(`select handle from public.people_search('le')`);
  check(found.some((r) => r.handle === "lena"), "ada finds lena", JSON.stringify(found));
  for (const h of ["hal", "bea", "kai", "cem"]) {
    check((await rows(`select 1 from public.people_search(${q(h)})`)).length === 0, `ada does not find ${h}`);
  }
  check((await rows(`select 1 from public.people_search(${q("l" + "e".repeat(80))})`)).length === 0, "a term past 80 finds nothing");
  const shape = await rows(`select * from public.people_search('lena')`);
  check(shape.length === 1 && Object.keys(shape[0]).join() === "id,handle,display_name,city_name,mutual,relation"
    && shape[0].relation === "none" && shape[0].id === L, "the search row keeps its columns", JSON.stringify(shape));
  const sug = await rows(`select * from public.people_suggested(12)`);
  check(sug.length > 0 && Object.keys(sug[0]).join() === "id,handle,display_name,city_name,mutual,reason",
    "suggestions keep their columns", JSON.stringify(sug[0]));
  check(sug.some((r) => r.handle === "dora" && r.mutual === 1 && r.reason === "mutual"), "dora, through fen, is suggested", JSON.stringify(sug));
  check(!sug.some((r) => ["hal", "bea", "kai", "cem", "xan", "fen"].includes(r.handle)), "nobody hidden, blocked, closed or linked is",
    JSON.stringify(sug.map((r) => r.handle)));
  check((await one(`select public.people_relation('${K}') as r`)).r === "none", "a friend across a block reads 'none'");
}
await asGuest(G);
check((await rows(`select 1 from public.people_search('lena')`)).length === 0, "a guest finds nobody");
check((await rows(`select 1 from public.people_suggested(5)`)).length === 0, "a guest is suggested nobody");

console.log("\n— the friends of a friend (B-036) —");
await asUser(A);
{
  const list = (await rows(`select handle from public.person_people('fen')`)).map((r) => r.handle).join();
  check(list === "ada,dora", "ada sees on fen's list only herself and dora", list);
  check((await rows(`select 1 from public.person_people('lena')`)).length === 0, "a stranger's list is empty");
  const shape = await rows(`select * from public.person_people('fen')`);
  check(Object.keys(shape[0]).join() === "handle,display_name", "the list keeps its two columns");
}
await asUser(F);
{
  const list = (await rows(`select handle from public.person_people('fen')`)).map((r) => r.handle).join();
  check(list === "ada,bea,dora,hal,kai", "fen sees her own list, all but the closed cem", list);
}

console.log("\n— kept nights and cards behind the same door —");
await asUser(A);
check((await rows(`select 1 from public.person_kept('fen')`)).length === 1, "a friend's kept night shows");
check((await rows(`select 1 from public.person_kept('kai')`)).length === 0, "a friend you blocked shows none");
check((await rows(`select 1 from public.person_kept('cem')`)).length === 0, "a closed friend shows none");
check((await rows(`select 1 from public.person_cards('kai')`)).length === 0 && (await rows(`select 1 from public.person_cards('cem')`)).length === 0,
  "nor their check-in cards");

console.log("\n— the name —");
await asUser(A);
const status = async (s) => (await one(`select public.name_status(${q(s)}) as s`)).s;
for (const [s, want, why] of [
  ["Ada Lovelace", "ok", "a plain name"],
  ["Şükrü Öztürk", "ok", "Turkish letters"],
  ["Anne-Marie O’Brien (she/her)", "ok", "the signs a name uses"],
  ["漢字", "ok", "another script"],
  ["Mira 🎉", "ok", "an emoji"],
  ["x".repeat(80), "ok", "80 characters"],
  ["x".repeat(81), "long", "81 characters"],
  ["😀".repeat(40), "ok", "40 emoji are 80 units"],
  ["😀".repeat(41), "long", "41 emoji are 82 units, counted as KULA counts"],
  ["Ada<b>", "character", "a sign outside the set"],
  ["Ada @ home", "character", "an @"],
  ["Ada‑Lovelace", "character", "a sign that only looks like a hyphen"],
  ["   ", "empty", "only spaces"],
  ["", "empty", "nothing"],
  ["Ada​Lovelace", "ok", "a zero-width space is tidied away"],
  ["Ada‮Lovelace", "ok", "a direction mark is tidied away"],
  ["Ada\nLovelace", "ok", "a line break becomes a space"],
  ["Admin", "reserved", "Admin"],
  ["admin ada", "reserved", "admin, any capitals"],
  ["KULA Team", "reserved", "KULA first"],
  ["Kula-Team", "reserved", "a hyphen ends the word"],
  ["(Admin)", "reserved", "a bracket before is looked past"],
  ["Admin2", "reserved", "a digit ends the word"],
  ["Guardıan", "reserved", "a dotless i folds to i"],
  ["KULּA", "reserved", "a mark inside the word is read past"],
  ["AFTERHOURS", "reserved", "afterhours"],
  ["Staff Lena", "reserved", "staff"],
  ["System", "reserved", "system"],
  ["Moderator", "reserved", "moderator"],
  ["Support", "reserved", "support"],
  ["Maria Kula", "ok", "a reserved word after the first passes (Kula is a surname)"],
  ["Administrator", "ok", "a longer word is not the word"],
  ["Kulaç", "ok", "a letter after the word makes another word"],
]) {
  const got = await status(s);
  check(got === want, `name_status: ${why} → ${want}`, got);
}
await asAnon();
check((await status("Admin")) === "reserved", "name_status answers signed out too (the register form)");

await asUser(A);
await db.exec(`update public.profiles set display_name = '  Ada   Lovelace  ' where id = '${A}'`);
check((await one(`select display_name from public.profiles where id = '${A}'`)).display_name === "Ada Lovelace",
  "a write is tidied: spaces collapse, the ends are trimmed");
for (const [v, why] of [["Admin Ada", "reserved"], ["x".repeat(81), "long"], ["Ada <3", "character"], [" ", "empty"]]) {
  const err = await fails(`update public.profiles set display_name = ${q(v)} where id = '${A}'`);
  check(Boolean(err) && err.includes("name: " + why), `a direct write is refused: ${why}`, err ?? "written");
}
check((await one(`select display_name from public.profiles where id = '${A}'`)).display_name === "Ada Lovelace", "and nothing changed");
check((await one(`select public.profile_setup('ada', 'Admin') as r`)).r === "name:reserved", "profile_setup answers name:reserved");
check((await one(`select public.profile_setup('ada', ${q("y".repeat(81))}) as r`)).r === "name:long", "profile_setup answers name:long");
check((await one(`select public.profile_setup('ada', 'Ada <3') as r`)).r === "name:character", "profile_setup answers name:character");
check((await one(`select public.profile_setup('ada', '  Ada   Byron ') as r`)).r === "ok", "profile_setup takes a good name");
check((await one(`select display_name from public.profiles where id = '${A}'`)).display_name === "Ada Byron", "tidied");
check((await one(`select public.profile_setup('ada', ${q("z".repeat(70))}) as r`)).r === "ok", "a name of 70 passes (it was 40)");
/* a name stored before the rule stays, and its owner can still save the rest */
await asService();
await db.exec(`alter table public.profiles disable trigger guard_display_name;
  update public.profiles set display_name = 'fen <3' where id = '${F}';
  alter table public.profiles enable trigger guard_display_name;`);
await asUser(F);
check((await one(`select public.profile_setup('fen', 'fen <3', null, 'a new line') as r`)).r === "ok",
  "a stored name from before the rule, sent back unchanged, does not block the save");
{
  const r = await one(`select display_name, bio from public.profiles where id = '${F}'`);
  check(r.display_name === "fen <3" && r.bio === "a new line", "the name stays, the bio is saved", JSON.stringify(r));
}
await asService();
{
  const at = "2001-02-03T04:05:06.000Z";
  const err = await fails(`update public.profiles set last_seen_at = '${at}' where id = '${F}'`);
  const r = await one(`select last_seen_at, display_name from public.profiles where id = '${F}'`);
  check(!err && new Date(r.last_seen_at).toISOString() === at && r.display_name === "fen <3",
    "an unrelated update of a row with an old name goes through, and the name stays", err ?? JSON.stringify(r));
}
/* at birth a name that breaks the rule is dropped, never refused */
const born = async (uid, email, name) => {
  await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('${uid}', ${q(email)}, ${q(JSON.stringify({ name }))}::jsonb)`);
  return (await one(`select display_name from public.profiles where id = '${uid}'`)).display_name;
};
check((await born(id("5"), "b1@x.com", "Admin Bob")) === null, "sign-up with a reserved name: the account opens, without a name");
check((await born(id("6"), "b2@x.com", "w".repeat(100))) === "w".repeat(80), "a name past 80 at birth is cut to 80");
check((await born(id("7"), "b3@x.com", "Bob\u0007  Smith")) === "Bob Smith", "a control character at birth is tidied away");
await asService();
check(!(await fails(`update public.profiles set display_name = 'Support' where id = '${id("7")}'`)),
  "the server itself (no session) may name a row with a reserved word, as with handles");
check(Boolean(await fails(`update public.profiles set display_name = 'Bob <3' where id = '${id("7")}'`)),
  "but not break the character rule");

console.log("\n— the staff only clear —");
await asUser(T);
await db.exec(`update public.profiles set display_name = 'Spam' where id = '${D}'`);
check((await one(`select display_name from public.profiles where id = '${D}'`)).display_name === "Dora",
  "an admin's direct write to someone else's row changes nothing (profiles_update_own is your own row)");
await asServerFor(T);
for (const [set, why] of [["display_name = 'Spam'", "a name"], ["bio = 'buy now'", "a bio"], ["about = 'buy now'", "an about"], ["handle = 'dora2'", "a handle"]]) {
  const err = await fails(`update public.profiles set ${set} where id = '${D}'`);
  check(Boolean(err) && /only its owner/.test(err), `a staff function cannot write ${why} for someone`, err ?? "written");
}
check(!(await fails(`update public.profiles set display_name = null, bio = null, about = null where id = '${D}'`)),
  "but it can clear name, bio and about");
check(!(await fails(`update public.profiles set is_verified = true where id = '${D}'`)), "and the staff verify");
await asServerFor(D);
check(/only the staff verify/.test(await fails(`update public.profiles set is_verified = false where id = '${D}'`) ?? ""),
  "nobody verifies themselves");
await asUser(D);
check(Boolean(await fails(`update public.profiles set is_verified = false where id = '${D}'`)), "nor through the table");
check(!(await fails(`update public.profiles set display_name = 'Dora Again', bio = 'back' where id = '${D}'`)),
  "the owner writes her own name and bio as before");

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
