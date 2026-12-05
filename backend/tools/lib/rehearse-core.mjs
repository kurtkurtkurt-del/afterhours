/* afterhours — the core of tools/rehearse.mjs: run the missing SQL files on the real data,
   inside ONE transaction, and always roll it back.

   No connection here: everything goes through query(text, params). With no params the text
   may hold several statements (pg's simple protocol, PGlite's exec), the way migrate.mjs
   sends a whole file. So the same code runs on the live database (tools/rehearse.mjs) and
   on PGlite (test/release-tools.test.mjs).

   This module never ends a transaction by keeping it. The only ways out are a rollback it
   sends itself, or the connection dropping (Postgres then throws the work away). The words
   it refuses in a file are listed in strings below; none of them is ever sent as a query. */

// ------------------------------------------------------------ reading SQL text

const IDENT = /[A-Za-z0-9_$\u0080-￿]/;

/* Walk SQL text the way the server lexes it: -- and nested block comments, '…' and E'…'
   strings, "…" identifiers, $tag$…$tag$ bodies. Returns the statements split on the
   top-level semicolons, each with: its text, the line it starts on, its code with every
   comment and string blanked out (same length, newlines kept), and its dollar bodies. */
export function splitStatements(text) {
  const out = [];
  let i = 0, start = 0, firstSig = -1;
  let code = "";
  let bodies = [];
  let atomic = 0;            // inside a sql-standard "begin atomic … end" body, ';' does not split
  let word = "", words = [];  // words seen at top level, for the atomic tracking
  const n = text.length;
  const blank = (s) => s.replace(/[^\n]/g, " ");
  const flushWord = () => {
    if (!word) return;
    const w = word.toLowerCase();
    words.push(w);
    if (w === "atomic" && words[words.length - 2] === "begin") atomic++;
    else if (atomic > 0 && w === "case") atomic++;
    else if (atomic > 0 && w === "end") atomic--;
    word = "";
  };
  const lineOf = (off) => {
    let l = 1;
    for (let k = 0; k < off && k < n; k++) if (text.charCodeAt(k) === 10) l++;
    return l;
  };
  const push = (end) => {
    flushWord();
    const body = text.slice(start, end);
    if (firstSig >= 0) {
      out.push({ text: body, offset: start, line: lineOf(firstSig), code, bodies });
    }
    start = end + 1; firstSig = -1; code = ""; bodies = []; words = [];
  };
  while (i < n) {
    const c = text[i], d = text[i + 1];
    if (c === "-" && d === "-") {
      flushWord();
      let j = text.indexOf("\n", i);
      if (j < 0) j = n;
      code += blank(text.slice(i, j)); i = j; continue;
    }
    if (c === "/" && d === "*") {
      flushWord();
      let depth = 1, j = i + 2;
      while (j < n && depth > 0) {
        if (text[j] === "/" && text[j + 1] === "*") { depth++; j += 2; }
        else if (text[j] === "*" && text[j + 1] === "/") { depth--; j += 2; }
        else j++;
      }
      code += blank(text.slice(i, j)); i = j; continue;
    }
    if (c === "'") {
      // E'…' takes backslash escapes; the E is the word just before the quote
      const escapes = /^[eE]$/.test(word);
      flushWord();
      if (firstSig < 0) firstSig = i;
      let j = i + 1;
      while (j < n) {
        if (escapes && text[j] === "\\") { j += 2; continue; }
        if (text[j] === "'") { if (text[j + 1] === "'") { j += 2; continue; } break; }
        j++;
      }
      j = Math.min(j + 1, n);
      code += "'" + blank(text.slice(i + 1, j - 1)) + (j - 1 > i ? "'" : ""); i = j; continue;
    }
    if (c === '"') {
      flushWord();
      if (firstSig < 0) firstSig = i;
      let j = i + 1;
      while (j < n) { if (text[j] === '"') { if (text[j + 1] === '"') { j += 2; continue; } break; } j++; }
      j = Math.min(j + 1, n);
      code += '"' + blank(text.slice(i + 1, j - 1)) + (j - 1 > i ? '"' : ""); i = j; continue;
    }
    if (c === "$" && !(i > 0 && IDENT.test(text[i - 1]) && word)) {
      const m = /^\$([A-Za-z_\u0080-￿][A-Za-z0-9_\u0080-￿]*)?\$/.exec(text.slice(i, i + 80));
      if (m) {
        flushWord();
        if (firstSig < 0) firstSig = i;
        const tag = m[0];
        const close = text.indexOf(tag, i + tag.length);
        const end = close < 0 ? n : close + tag.length;
        const inner = text.slice(i + tag.length, close < 0 ? n : close);
        bodies.push({ text: inner, offset: i + tag.length });
        code += tag + blank(inner) + (close < 0 ? "" : tag); i = end; continue;
      }
    }
    if (c === ";") flushWord();
    if (c === ";" && atomic === 0) { code += c; push(i); i++; continue; }
    if (IDENT.test(c)) { word += c; if (firstSig < 0) firstSig = i; }
    else { flushWord(); if (firstSig < 0 && !/\s/.test(c)) firstSig = i; }
    code += c; i++;
  }
  if (start < n) push(n);
  return out;
}

const wordsOf = (code) => code.toLowerCase().replace(/'[^']*'|"[^"]*"|\$[^$\s]*\$[^$]*\$[^$\s]*\$/g, " ").match(/[a-z_][a-z0-9_$]*/g) || [];

/* What cannot run inside one transaction, or would end it. */
const REFUSE_FIRST = {
  begin: "transaction control (begin)",
  start: "transaction control (start transaction)",
  commit: "transaction control (ends the transaction)",
  end: "transaction control (end = commit)",
  rollback: "transaction control (rollback)",
  abort: "transaction control (abort)",
  prepare: "prepare transaction",
  vacuum: "vacuum cannot run inside a transaction",
  discard: "discard cannot run inside a transaction",
};
const TIMEOUTS = /^(lock_timeout|statement_timeout|idle_in_transaction_session_timeout|transaction_timeout)$/;

export function scanSql(text) {
  const problems = [], warnings = [];
  const statements = splitStatements(text);
  for (const s of statements) {
    const w = wordsOf(s.code);
    if (!w.length) continue;
    const [a, b, c] = w;
    const say = (list, reason) => list.push({ line: s.line, reason, snippet: s.text.trim().split("\n")[0].slice(0, 80) });
    if (REFUSE_FIRST[a] && !(a === "prepare" && b !== "transaction") && !(a === "start" && b !== "transaction")) {
      say(problems, REFUSE_FIRST[a]);
      continue;
    }
    if (a === "savepoint" || a === "release") { say(problems, "savepoint control in a file (the rehearsal uses its own)"); continue; }
    if ((a === "create" || a === "drop" || a === "reindex" || a === "alter") && w.includes("concurrently")) {
      say(problems, `${a} … concurrently cannot run inside a transaction`); continue;
    }
    if (a === "reindex" && (b === "system" || b === "database")) { say(problems, "reindex system/database cannot run inside a transaction"); continue; }
    if ((a === "create" || a === "drop") && (b === "database" || b === "tablespace" || b === "subscription")) {
      say(problems, `${a} ${b} cannot run inside a transaction`); continue;
    }
    if (a === "alter" && (b === "system" || b === "subscription")) { say(problems, `alter ${b} cannot run inside a transaction`); continue; }
    if (a === "cluster" && (!b || b === "verbose" && !c)) { say(problems, "cluster without a table cannot run inside a transaction"); continue; }
    if ((a === "set" || a === "reset") && b !== "local" && TIMEOUTS.test(a === "set" && b === "session" ? c : b)) {
      say(problems, "changes the rehearsal's own timeouts for the rest of the transaction"); continue;
    }
    if (a === "set" && b === "local" && TIMEOUTS.test(c)) { say(problems, "changes the rehearsal's own timeouts"); continue; }
    // a DO block or a procedure that commits from inside its body
    if (a === "do" || (a === "create" && w.slice(1, 4).includes("procedure"))) {
      for (const body of s.bodies) {
        const inner = splitStatements(body.text).map((x) => x.code).join(";");
        if (/(^|;|\bbegin\b|\bthen\b|\belse\b|\bloop\b)\s*(commit|rollback)\s*(and\s+(no\s+)?chain\s*)?(;|$)/i.test(inner)) {
          say(problems, "commit/rollback inside a do block or procedure body");
        }
      }
    }
    if (a === "alter" && b === "type" && /\badd\s+value\b/.test(w.join(" "))) {
      say(warnings, "alter type … add value: the new value cannot be used later in the same transaction; a later file that uses it fails here though migrate (one file per transaction) might not");
    }
  }
  return { statements, problems, warnings };
}

/* --probe files: only questions. */
const PROBE_FORBIDDEN = /\b(insert|update|delete|merge|truncate|into|drop|alter|create|grant|revoke|copy|call|lock|vacuum|nextval|setval|pg_terminate_backend|pg_cancel_backend|pg_reload_conf|pg_sleep|dblink\w*|lo_import|lo_export|pg_file_write|set_config|migration_done)\b/;
export function checkProbe(text) {
  const problems = [];
  const statements = splitStatements(text).filter((s) => wordsOf(s.code).length);
  for (const s of statements) {
    const w = wordsOf(s.code);
    if (!["select", "with", "explain"].includes(w[0])) {
      problems.push({ line: s.line, reason: `only select / with / explain may be probed, not "${w[0]}"` });
      continue;
    }
    const bad = PROBE_FORBIDDEN.exec(w.join(" "));
    if (bad) problems.push({ line: s.line, reason: `"${bad[1]}" is not allowed in a probe` });
  }
  if (!statements.length) problems.push({ line: 1, reason: "the probe file holds no statement" });
  return { ok: problems.length === 0, statements, problems };
}

// ------------------------------------------------------------ hiding row content in errors

/* Postgres puts row values in DETAIL ("Key (email)=(…)", "Failing row contains (…)").
   Those are people's data: keep the column names, hide the values. */
export function redactDetail(detail) {
  if (!detail) return detail;
  return String(detail)
    .replace(/Failing row contains \(.*\)\.?/s, "Failing row contains (values hidden).")
    .replace(/\)=\(.*\)(?= already exists| is not present| is still referenced| conflicts|\.?$)/s, ")=(values hidden)");
}

// ------------------------------------------------------------ the database side

const q1 = async (query, text, params) => (await query(text, params)).rows || [];
const ident = (s) => '"' + String(s).replace(/"/g, '""') + '"';

export async function migrationNames(query) {
  const r = await q1(query, "select to_regclass('public.migrations') is not null as there");
  if (!r[0] || !r[0].there) return null;
  return (await q1(query, "select name from public.migrations order by name")).map((x) => x.name);
}

/* the same answer migrate.mjs gives: what EXPECTED_SQL wants that public.migrations lacks */
export async function missingFiles(query, expected) {
  const names = await migrationNames(query);
  const done = new Set(names || []);
  return expected.filter((f) => !done.has(f));
}

async function tableState(query) {
  const tables = (await q1(query, `select table_name from information_schema.tables
      where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`)).map((r) => r.table_name);
  // one round trip for all the counts: after the files this runs while their locks are held
  const rows = {};
  if (tables.length) {
    const sql = tables.map((t) => `select ${"'" + t.replace(/'/g, "''") + "'"}::text as t, count(*)::text as n from public.${ident(t)}`).join("\nunion all ");
    for (const r of await q1(query, sql)) rows[r.t] = Number(r.n);
  }
  const columns = {};
  for (const r of await q1(query, `select table_name, column_name, data_type from information_schema.columns
      where table_schema = 'public' and table_name in (select table_name from information_schema.tables
        where table_schema = 'public' and table_type = 'BASE TABLE') order by table_name, ordinal_position`)) {
    (columns[r.table_name] ||= []).push(`${r.column_name} ${r.data_type}`);
  }
  return { tables, rows, columns };
}

export function compareStates(before, after) {
  const warnings = [], info = [];
  for (const t of before.tables) {
    if (!(t in after.rows)) { warnings.push(`table public.${t} is gone (had ${before.rows[t]} rows)`); continue; }
    if (after.rows[t] < before.rows[t]) warnings.push(`public.${t}: ${before.rows[t]} → ${after.rows[t]} rows (${before.rows[t] - after.rows[t]} fewer)`);
    const b = new Set((before.columns[t] || []).map((c) => c.split(" ")[0]));
    const a = new Set((after.columns[t] || []).map((c) => c.split(" ")[0]));
    for (const c of b) if (!a.has(c)) warnings.push(`public.${t}.${c}: column dropped`);
    const added = [...a].filter((c) => !b.has(c));
    if (added.length) info.push(`public.${t}: new columns ${added.join(", ")}`);
  }
  for (const t of after.tables) if (!before.tables.includes(t)) info.push(`new table public.${t} (${after.rows[t]} rows)`);
  return { warnings, info };
}

async function healthSummary(query, namesBefore) {
  const lines = [];
  const names = await migrationNames(query);
  const added = (names || []).filter((x) => !(namesBefore || []).includes(x));
  lines.push(`public.migrations would gain ${added.length}: ${added.join(", ") || "-"}`);
  const has = async (t) => (await q1(query, `select to_regclass($1) is not null as there`, [t]))[0].there;
  const hasCol = async (t, c) => (await q1(query, `select count(*)::int as n from information_schema.columns
      where table_schema = 'public' and table_name = $1 and column_name = $2`, [t, c]))[0].n > 0;
  if (await has("public.profiles") && await hasCol("profiles", "status")) {
    const r = await q1(query, `select coalesce(status, '(null)') as status, count(*)::text as n from public.profiles group by 1 order by 1`);
    lines.push(`profiles by status: ${r.map((x) => `${x.status} ${x.n}`).join(", ") || "none"}`);
  }
  for (const t of ["friendships", "blocks", "reports"]) {
    if (!(await has("public." + t))) { lines.push(`${t}: no table`); continue; }
    const n = (await q1(query, `select count(*)::text as n from public.${t}`))[0].n;
    let extra = "";
    if (t === "friendships" && await hasCol(t, "status")) {
      const r = await q1(query, `select status, count(*)::text as n from public.friendships group by 1 order by 1`);
      extra = ` (${r.map((x) => `${x.status} ${x.n}`).join(", ")})`;
    }
    lines.push(`${t}: ${n} rows${extra}`);
  }
  return lines;
}

const lineAt = (text, pos) => {
  const p = Number(pos);
  if (!p || p < 1) return null;
  return text.slice(0, p - 1).split("\n").length;
};

const errorOf = (e) => ({
  code: e && e.code, message: e && e.message, detail: redactDetail(e && e.detail),
  hint: e && e.hint, where: e && e.where, position: e && e.position,
});

/* Where in the file did it break, when the server gave no position (a constraint that
   failed while running, not while parsing): run the statements one by one in a scratch
   savepoint until one fails. Only used after a failure; the savepoint is thrown away. */
async function locate(query, file) {
  const parts = splitStatements(file.sql).filter((s) => wordsOf(s.code).length);
  await query("savepoint rehearse_locate");
  try {
    for (const s of parts) {
      try { await query(s.text); }
      catch (e) { return { line: s.line, code: e.code }; }
    }
    return null;
  } finally {
    try { await query("rollback to savepoint rehearse_locate"); } catch {}
  }
}

export const EXIT = { OK: 0, BROKE: 1, REFUSED: 2, NOT_UNDONE: 3, PROBE_FAILED: 4 };

/* files: [{ name, sql }] in order. probe: { name, sql } or null.
   Returns { code, … } — the caller turns code into the exit status. */
export async function rehearse({ query, files, probe = null, lockTimeout = "4s", statementTimeout = "120s",
                                 idleTimeout = "180s", log = console.log }) {
  const result = { code: EXIT.OK, applied: [], failed: null, warnings: [], info: [], health: [], probe: [] };

  // 1. read every file before touching anything
  let refused = false;
  for (const f of files) {
    const { problems, warnings } = scanSql(f.sql);
    for (const p of problems) { log(`REFUSED ${f.name}:${p.line}  ${p.reason}  [${p.snippet}]`); refused = true; }
    for (const w of warnings) { log(`note ${f.name}:${w.line}  ${w.reason}`); result.warnings.push(`${f.name}:${w.line} ${w.reason}`); }
  }
  if (probe) {
    const pc = checkProbe(probe.sql);
    for (const p of pc.problems) { log(`REFUSED probe ${probe.name}:${p.line}  ${p.reason}`); refused = true; }
  }
  if (refused) { log("nothing was run."); result.code = EXIT.REFUSED; return result; }
  if (!files.length) { log("no missing files: nothing to rehearse."); return result; }

  // 2. what must look the same afterwards
  const namesAtStart = await migrationNames(query);
  const countAtStart = namesAtStart ? namesAtStart.length : null;

  try {
    await query("begin");
    await query(`set local lock_timeout = '${String(lockTimeout).replace(/'/g, "")}'`);
    await query(`set local statement_timeout = '${String(statementTimeout).replace(/'/g, "")}'`);
    await query(`set local idle_in_transaction_session_timeout = '${String(idleTimeout).replace(/'/g, "")}'`);
    const t0 = Date.now();
    const before = await tableState(query);
    log(`counted ${before.tables.length} public tables before (${Date.now() - t0} ms)`);

    // 3. the files, in order, each behind a savepoint
    for (let k = 0; k < files.length; k++) {
      const f = files[k];
      const sp = `rehearse_${k}`;
      await query(`savepoint ${sp}`);
      const s0 = Date.now();
      try {
        await query(f.sql);
        await query(`release savepoint ${sp}`);
        const ms = Date.now() - s0;
        result.applied.push({ name: f.name, ms });
        log(`ok      ${f.name}  ${ms} ms`);
      } catch (e) {
        const ms = Date.now() - s0;
        const err = errorOf(e);
        try { await query(`rollback to savepoint ${sp}`); } catch {}
        let line = lineAt(f.sql, err.position), how = "from the error position";
        if (!line) {
          const found = await locate(query, f).catch(() => null);
          if (found) { line = found.line; how = found.code === err.code ? "statement that fails on its own" : `statement that fails on its own (code ${found.code})`; }
        }
        result.failed = { name: f.name, ms, line, how, ...err };
        log(`FAILED  ${f.name}  ${ms} ms`);
        log(`  code    ${err.code || "-"}`);
        log(`  message ${err.message}`);
        if (err.detail) log(`  detail  ${err.detail}`);
        if (err.hint) log(`  hint    ${err.hint}`);
        if (err.where) log(`  where   ${String(err.where).replace(/\n/g, " / ")}`);
        log(`  line    ${line ? `${f.name}:${line} (${how})` : "unknown"}`);
        const rest = files.slice(k + 1).map((x) => x.name);
        if (rest.length) log(`  not tried (they build on it): ${rest.join(", ")}`);
        result.code = EXIT.BROKE;
        break;
      }
    }

    // 4. what changed, still inside the transaction
    if (!result.failed) {
      const after = await tableState(query);
      const { warnings, info } = compareStates(before, after);
      for (const w of warnings) { log(`WARNING ${w}`); result.warnings.push(w); }
      for (const i of info) { log(`info    ${i}`); result.info.push(i); }
      result.health = await healthSummary(query, namesAtStart);
      for (const h of result.health) log(`health  ${h}`);
      if (probe) {
        const { statements } = checkProbe(probe.sql);
        for (const s of statements) {
          await query("savepoint rehearse_probe");
          try {
            const rows = (await query(s.text)).rows || [];
            result.probe.push({ line: s.line, rows });
            log(`probe   ${probe.name}:${s.line}  ${rows.length} row(s)`);
            for (const r of rows.slice(0, 50)) log("        " + JSON.stringify(r));
            if (rows.length > 50) log(`        … ${rows.length - 50} more not shown`);
            await query("release savepoint rehearse_probe");
          } catch (e) {
            try { await query("rollback to savepoint rehearse_probe"); } catch {}
            const err = errorOf(e);
            result.probe.push({ line: s.line, error: err });
            log(`PROBE FAILED ${probe.name}:${s.line}  ${err.code || ""} ${err.message}`);
            result.code = EXIT.PROBE_FAILED;
          }
        }
      }
      log(`all ${files.length} files went through in ${Date.now() - t0} ms (inside the transaction).`);
    }
  } catch (e) {
    const err = errorOf(e);
    log(`STOPPED outside a file: ${err.code || ""} ${err.message}`);
    if (result.code === EXIT.OK) result.code = EXIT.BROKE;
  } finally {
    try { await query("rollback"); } catch (e) { log(`rollback answered: ${errorOf(e).message} (a dropped connection is rolled back by the server)`); }
  }

  // 5. proof that nothing stayed: a fresh question after the rollback
  try {
    const now = await migrationNames(query);
    const countNow = now ? now.length : null;
    if (countNow === countAtStart && JSON.stringify(now) === JSON.stringify(namesAtStart)) {
      log(`rolled back: public.migrations has ${countNow ?? "no table, as before"}${countNow === null ? "" : " rows, as before"}. nothing was kept.`);
    } else {
      log(`ROLLBACK NOT CONFIRMED: public.migrations had ${countAtStart}, now ${countNow}.`);
      result.code = EXIT.NOT_UNDONE;
    }
  } catch (e) {
    log(`ROLLBACK NOT CONFIRMED: could not ask again (${errorOf(e).message}).`);
    result.code = EXIT.NOT_UNDONE;
  }
  return result;
}
