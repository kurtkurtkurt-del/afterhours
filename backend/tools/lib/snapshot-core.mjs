/* afterhours — the core of tools/snapshot.mjs: a full, read-only copy of the database,
   people's tables included, written row by row to ndjson files.

   No connection here: everything goes through query(text, params), so the same code runs
   on the live database (tools/snapshot.mjs) and on PGlite (test/release-tools.test.mjs).
   Every statement it sends is a set, a select, a cursor or a savepoint inside one
   "repeatable read read only" transaction that ends in a rollback.

   Values are turned into JSON by Postgres itself, column by column, and written as text
   without being parsed in JavaScript, so nothing is rounded:
     bytea                 → {"$base64": "…"}
     bigint, numeric, money → "123…" (a string), their arrays → arrays of strings
     timestamptz, date …   → ISO text, microseconds kept (the session runs in UTC)
     json, jsonb           → the JSON itself (json goes through jsonb: no raw newlines)
     arrays                → JSON arrays; everything else → to_json (text for odd types)
   An SQL null and a jsonb null both come out as null. */

import { createHash } from "node:crypto";
import { mkdir, open, readFile, readdir, rename, chmod } from "node:fs/promises";
import { join } from "node:path";

const ident = (s) => '"' + String(s).replace(/"/g, '""') + '"';
const rowsOf = async (query, text, params) => (await query(text, params)).rows || [];

/* Remove what would say where the database lives: the address, its parts, Supabase hosts,
   IP addresses. Used on every error message the tools print. */
export function scrubSecrets(message, url) {
  let s = String(message ?? "").replace(/postgres(?:ql)?:\/\/\S+/gi, "<hidden>");
  const parts = [];
  if (url) {
    parts.push(url);
    try {
      const u = new URL(url);
      const db = u.pathname.replace(/^\//, "");
      for (const p of [u.password, u.username, u.hostname, decodeURIComponent(u.password || ""),
                       decodeURIComponent(u.username || ""), db === "postgres" ? "" : db]) {
        if (p && p.length >= 3) parts.push(p);
      }
    } catch {}
  }
  for (const p of parts.sort((a, b) => b.length - a.length)) s = s.split(p).join("<hidden>");
  return s
    .replace(/[A-Za-z0-9.-]+\.supabase\.(?:com|net|co)\b/gi, "<hidden>")
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, "<hidden>")
    .replace(/\[?[0-9a-f]{1,4}(?::[0-9a-f]{0,4}){2,7}\]?/gi, (m) => (m.includes("::") || m.split(":").length > 3 ? "<hidden>" : m));
}

/* the JSON text of one column, made by the server */
function columnJson(col) {
  const c = ident(col.name);
  const base = col.base;          // type name, domains resolved to their base
  const elem = col.elem;          // element type name for arrays
  if (base === "bytea") return `case when ${c} is null then 'null' else json_build_object('$base64', replace(encode(${c}, 'base64'), E'\\n', ''))::text end`;
  if (["int8", "numeric", "money"].includes(base)) return `coalesce(to_json(${c}::text)::text, 'null')`;
  if (col.isArray && ["int8", "numeric", "money"].includes(elem)) return `coalesce(to_json(${c}::text[])::text, 'null')`;
  if (col.isArray && elem === "bytea") return `coalesce(to_json(array(select replace(encode(x, 'base64'), E'\\n', '') from unnest(${c}) x))::text, 'null')`;
  if (base === "json" || base === "jsonb") return `coalesce(${c}::jsonb::text, 'null')`;
  return `coalesce(to_json(${c})::text, 'null')`;
}

async function columnsOf(query, schema, table) {
  return (await rowsOf(query, `
    select a.attname as name, format_type(a.atttypid, a.atttypmod) as type,
           bt.typname as base, bt.typcategory = 'A' as "isArray", et.typname as elem
      from pg_attribute a
      join pg_type t on t.oid = a.atttypid
      join pg_type bt on bt.oid = case when t.typtype = 'd' then t.typbasetype else t.oid end
      left join pg_type et on et.oid = bt.typelem and bt.typcategory = 'A'
     where a.attrelid = to_regclass($1) and a.attnum > 0 and not a.attisdropped
     order by a.attnum`, [`${ident(schema)}.${ident(table)}`]));
}

async function primaryKeyOf(query, schema, table) {
  return (await rowsOf(query, `
    select a.attname as name
      from pg_index i
      join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey::int2[])
     where i.indrelid = to_regclass($1) and i.indisprimary
     order by array_position(i.indkey::int2[], a.attnum)`, [`${ident(schema)}.${ident(table)}`])).map((r) => r.name);
}

const stamp = (d) => d.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);

/* query: (text, params) → { rows }. root: the folder the snapshot folder goes in.
   Returns { code, dir, manifest }. code 0 = complete, 1 = something missing. */
export async function takeSnapshot({ query, root, now = new Date(), batch = 1000, lockTimeout = "4s", log = console.log }) {
  const name = `snapshot-${stamp(now)}`;
  let dir = join(root, name);
  await mkdir(root, { recursive: true });
  await mkdir(dir, { mode: 0o700 });
  await chmod(dir, 0o700);

  const manifest = {
    kind: "afterhours snapshot", taken_at: now.toISOString(), isolation: "repeatable read, read only",
    server_version: null, migrations: [], tables: [], skipped: [], sequences: [], errors: [],
  };
  let ok = true;

  // the session is read-only before the transaction even starts; RLS may not hide rows
  // silently (row_security off makes a policy that would filter raise an error instead)
  await query("set default_transaction_read_only = on");
  await query("set row_security = off");
  await query("set timezone = 'UTC'");
  await query("set extra_float_digits = 3");
  await query(`set lock_timeout = '${String(lockTimeout).replace(/'/g, "")}'`);
  await query("set idle_in_transaction_session_timeout = '300s'");
  await query("begin transaction isolation level repeatable read read only");
  try {
    manifest.server_version = (await rowsOf(query, "show server_version"))[0].server_version;
    if ((await rowsOf(query, "select to_regclass('public.migrations') is not null as there"))[0].there) {
      manifest.migrations = (await rowsOf(query, "select name from public.migrations order by name")).map((r) => r.name);
    }
    const tables = (await rowsOf(query, `select table_schema as schema, table_name as table from information_schema.tables
        where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`));
    for (const t of ["users", "identities"]) {
      const there = (await rowsOf(query, `select to_regclass($1) is not null as there`, [`auth.${t}`]))[0].there;
      if (there) tables.push({ schema: "auth", table: t });
      else manifest.skipped.push({ table: `auth.${t}`, reason: "not in this database" });
    }
    manifest.sequences = (await rowsOf(query, `select schemaname || '.' || sequencename as name, last_value::text as last_value
        from pg_sequences where schemaname = 'public' order by 1`));

    for (const { schema, table } of tables) {
      const full = `${schema}.${table}`;
      const file = `${full.replace(/[^A-Za-z0-9_.-]/g, "_")}.ndjson`;
      await query("savepoint snapshot_table");
      let fh = null;
      try {
        const cols = await columnsOf(query, schema, table);
        const pk = await primaryKeyOf(query, schema, table);
        const select = cols.length ? cols.map((c, i) => `${columnJson(c)} as c${i}`).join(", ") : "1 as c";
        const order = pk.length ? ` order by ${pk.map(ident).join(", ")}` : "";
        const keys = cols.map((c) => JSON.stringify(c.name));
        fh = await open(join(dir, file), "wx", 0o600);
        const hash = createHash("sha256");
        let n = 0;
        await query(`declare snapshot_cursor no scroll cursor for select ${select} from ${ident(schema)}.${ident(table)}${order}`);
        for (;;) {
          const rows = await rowsOf(query, `fetch ${Number(batch)} from snapshot_cursor`);
          if (!rows.length) break;
          let chunk = "";
          for (const r of rows) chunk += "{" + keys.map((k, i) => k + ":" + r["c" + i]).join(",") + "}\n";
          hash.update(chunk);
          await fh.write(chunk);
          n += rows.length;
          if (rows.length < batch) break;
        }
        await query("close snapshot_cursor");
        await fh.close(); fh = null;
        await query("release savepoint snapshot_table");
        manifest.tables.push({ table: full, file, rows: n, sha256: hash.digest("hex"),
                               order_by: pk, columns: cols.map((c) => ({ name: c.name, type: c.type })) });
        log(`${full.padEnd(40)} ${n}`);
      } catch (e) {
        if (fh) await fh.close().catch(() => {});
        try { await query("rollback to savepoint snapshot_table"); } catch {}
        ok = false;
        manifest.errors.push({ table: full, code: e && e.code, message: String(e && e.message).slice(0, 200) });
        log(`${full.padEnd(40)} FAILED (${e && e.code ? e.code : "error"})`);
      }
    }
  } catch (e) {
    ok = false;
    manifest.errors.push({ table: null, code: e && e.code, message: String(e && e.message).slice(0, 200) });
    log(`STOPPED: ${e && e.code ? e.code : "error"}`);
  } finally {
    try { await query("rollback"); } catch {}
  }

  const mf = await open(join(dir, "manifest.json"), "w", 0o600);
  await mf.write(JSON.stringify(manifest, null, 2) + "\n");
  await mf.close();
  if (!ok) {
    const bad = dir + "-INCOMPLETE";
    await rename(dir, bad);
    dir = bad;
  }
  return { code: ok ? 0 : 1, dir, manifest };
}

/* --verify: recount and rehash every file named in the manifest. No database. */
export async function verifySnapshot(dir, log = console.log) {
  const problems = [];
  let manifest;
  try { manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")); }
  catch { log("no readable manifest.json"); return { ok: false, problems: ["manifest"] }; }
  for (const t of manifest.tables) {
    let buf;
    try { buf = await readFile(join(dir, t.file)); }
    catch { problems.push(`${t.table}: file missing`); log(`${t.table.padEnd(40)} MISSING`); continue; }
    const sha = createHash("sha256").update(buf).digest("hex");
    let lines = 0;
    for (const b of buf) if (b === 10) lines++;
    const good = sha === t.sha256 && lines === t.rows;
    if (!good) problems.push(`${t.table}: ${sha !== t.sha256 ? "sha256 differs" : ""}${lines !== t.rows ? ` rows ${lines} ≠ ${t.rows}` : ""}`.trim());
    log(`${t.table.padEnd(40)} ${lines}${good ? "" : "  MISMATCH"}`);
  }
  const named = new Set(["manifest.json", ...manifest.tables.map((t) => t.file)]);
  for (const f of await readdir(dir)) if (!named.has(f)) { problems.push(`${f}: not in the manifest`); log(`${f.padEnd(40)} not in the manifest`); }
  if (manifest.errors && manifest.errors.length) problems.push(`the manifest lists ${manifest.errors.length} failed table(s)`);
  return { ok: problems.length === 0, problems, manifest };
}
