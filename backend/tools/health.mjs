/* afterhours — the status check.
   Is the database up, is the content in place, which of the SQL files have
   actually been run, and what wants attention. Since 06.12.2026 also: are the
   doors that must be shut still shut (signed out, reads only), how old is the
   last backup, and has each sweep run, not just any job.
   A non-zero exit code means something is wrong; a scheduled job can hook onto it.

     node tools/health.mjs [address] [key]  */

import { readFile } from "node:fs/promises";
import { EXPECTED_SQL } from "./expected-sql.mjs";

const text = await readFile(new URL("../../config.js", import.meta.url), "utf8");
const box = {};
new Function("window", text)(box);
const config = box.AH_CONFIG || {};

const address = (process.argv[2] || config.url || "").replace(/\/$/, "");
const key = process.argv[3] || config.anonKey || "local";
if (!address) { console.error("No address."); process.exit(1); }

const headers = {
  apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json",
};
const call = async (fn) => {
  const c = await fetch(`${address}/rest/v1/rpc/${fn}`, {
    method: "POST", headers, body: "{}",
  });
  if (!c.ok) throw new Error(c.status + " " + (await c.text()).slice(0, 120));
  return c.json();
};

const started = Date.now();
let reply;
try {
  reply = (await call("health"))[0];
} catch (e) {
  console.error("UNREACHABLE: " + e.message);
  process.exit(1);
}

const took = Date.now() - started;
const count = (a) => Number(a || 0);

console.log(`\nafterhours · ${address}`);
console.log(`response time       ${took} ms\n`);
console.log(`events              ${count(reply.events)} (${count(reply.published)} published)`);
console.log(`comments            ${count(reply.comments)} (${count(reply.hidden_comments)} hidden)`);
console.log(`people              ${count(reply.people)}`);
console.log(`swipes              ${count(reply.swipes)}`);
console.log(`friendships         ${count(reply.friendships)}`);

/* Since 71: when the sync last brought a night, and whether pushes are leaving.
   These go RED, not amber: a quiet failure here is exactly what went unseen for a week. */
const synced = reply.newest_synced ? new Date(reply.newest_synced) : null;
const syncedDays = synced ? (Date.now() - synced.getTime()) / 86400000 : null;
console.log(`newest synced night ${synced ? synced.toISOString().slice(0, 16).replace("T", " ") + ` (${syncedDays.toFixed(1)} days ago)` : "none / before 71"}`);
if (reply.outbox_stuck !== undefined) console.log(`pushes stuck        ${count(reply.outbox_stuck)}`);

/* Since 87: pg_cron itself. Six jobs hang off it; a last good run older than two
   hours means every one of them is dead. Before 87 the call fails and is skipped. */
let clock = null;
try { clock = (await call("cron_health"))[0]; } catch { clock = null; }
const lastOk = clock?.last_ok ? new Date(clock.last_ok) : null;
const okHours = lastOk ? (Date.now() - lastOk.getTime()) / 3600000 : null;
if (clock) console.log(`cron                ${count(clock.jobs)} jobs · last good run ${lastOk ? okHours.toFixed(1) + " h ago" : "never"} · ${count(clock.failed_24h)} failed today`);

const warnings = [];
const failures = [];
if (count(reply.events) === 0) failures.push("no events at all — the data may be gone");
/* hide_past_events runs once a day at 05:30 UTC and leaves a night up for 12 hours after it
   starts, so a night can rightly be up to ~36 hours past. GitHub runs this check hours late,
   so health()'s "started before now" count is red every afternoon. Only nights past 36 h
   mean the job has stopped. */
let stale = null;
try {
  const before = new Date(Date.now() - 36 * 3600e3).toISOString();
  const r = await fetch(`${address}/rest/v1/events?select=id&is_published=eq.true&starts_at_estimated=eq.false&starts_at=lt.${before}`, {
    headers: { ...headers, Prefer: "count=exact", Range: "0-0" },
  });
  stale = Number((r.headers.get("content-range") || "").split("/")[1]);
  if (!Number.isFinite(stale)) stale = null;
} catch { stale = null; }
if (stale === null) warnings.push(`could not count nights past 36 h; ${count(reply.past_still_up)} past events are published`);
else if (stale > 50) failures.push(`${stale} nights more than 36 hours past are still published — the sync or hide_past_events is not running`);
else if (stale) warnings.push(`${stale} nights more than 36 hours past are still published`);
if (syncedDays !== null && syncedDays > 3) failures.push(`the newest synced night is ${syncedDays.toFixed(1)} days old — sync-events.yml is not running or writes nothing`);
if (clock && count(clock.jobs) === 0) failures.push("pg_cron has no active afterhours job — the schedules in 09/26/48/51/54 did not run or the extension is off");
else if (clock && (okHours === null || okHours > 2)) failures.push(`pg_cron's last good run was ${okHours === null ? "never" : okHours.toFixed(1) + " hours ago"} — pushes, hiding, pruning are all stopped`);
/* Since 93: the promise of a look within 24 hours. Red, so the morning workflow mails. */
let backlog = null;
try { backlog = (await call("staff_backlog"))[0]; } catch { backlog = null; }
if (backlog) console.log(`staff backlog       ${count(backlog.reports_waiting)} reports past 20 h · ${count(backlog.appeals_waiting)} objections past 3 days · ${count(backlog.nights_waiting)} nights past 3 days`);
if (backlog && count(backlog.reports_waiting)) failures.push(`${count(backlog.reports_waiting)} reported thing(s) have waited over 20 hours — open the panel`);
if (backlog && (count(backlog.appeals_waiting) || count(backlog.nights_waiting))) warnings.push(`waiting over three days: ${count(backlog.appeals_waiting)} objection(s), ${count(backlog.nights_waiting)} night(s) sent in`);
if (clock && count(clock.failed_24h)) warnings.push(`${count(clock.failed_24h)} cron runs failed in the last day`);
if (count(reply.outbox_stuck)) warnings.push(`${count(reply.outbox_stuck)} pushes older than six hours are still unsent — pg_net / pg_cron?`);
if (count(reply.missing_venue)) warnings.push(`${count(reply.missing_venue)} events have no venue`);
if (count(reply.unverified_date)) warnings.push(`${count(reply.unverified_date)} dates are unconfirmed`);

/* A function a later SQL file brings: before it is applied, ask for it, do not go red. */
const notThereYet = (e) => /PGRST202|does not exist|Could not find the function|Searched for the function/i.test(e.message);

/* --- closed doors --------------------------------------------------------
   The rules that keep a member's data in are SQL, applied by hand: a file half
   applied, or one grant put back in the dashboard, opens a door and nothing looks
   broken. So every morning the check knocks, signed out, with the public key, on
   doors that must stay shut, and on one that must stay open (so a dead API does
   not pass for a locked one). Only reads: tables and stable functions, all by GET,
   which PostgREST runs in a read-only transaction. To add a door, add a line.
     refused    the database says no (42501); an empty 200 is a rule half gone
     no rows    refused, or an empty answer (row rules on a table that always has rows)
     no schema  the schema is not on the API at all (PGRST106)
     rows       answers with at least one row */
const DOORS = [
  { door: "the private schema", path: "/rpc/handle_to_id?p_handle=nobody", profile: "private", expect: "no schema" },
  { door: "profile_me()",       path: "/rpc/profile_me",                   expect: "refused" },
  { door: "staff_reports()",    path: "/rpc/staff_reports",                expect: "refused" },
  { door: "profiles.is_admin",  path: "/profiles?select=is_admin&limit=1", expect: "refused" },
  { door: "profiles",           path: "/profiles?select=id&limit=1",       expect: "no rows" },
  { door: "swipes",             path: "/swipes?select=id&limit=1",         expect: "no rows" },
  { door: "banned_marks",       path: "/banned_marks?select=*&limit=1",    expect: "refused" },
  { door: "identity_links",     path: "/identity_links?select=*&limit=1",  expect: "refused" },
  { door: "notifications",      path: "/notifications?select=*&limit=1",   expect: "refused" },
  { door: "reports",            path: "/reports?select=*&limit=1",         expect: "refused" },
  { door: "push_tokens",        path: "/push_tokens?select=*&limit=1",     expect: "refused" },
  { door: "dm_messages",        path: "/dm_messages?select=*&limit=1",     expect: "refused" },
  { door: "events",             path: "/events?select=id&limit=1",         expect: "rows" },
];
const knock = async (d) => {
  let r, body = null;
  try {
    r = await fetch(`${address}/rest/v1${d.path}`, {
      headers: { apikey: key, Authorization: "Bearer " + key, ...(d.profile ? { "Accept-Profile": d.profile } : {}) },
      signal: AbortSignal.timeout(15000),
    });
    const text = await r.text();
    try { body = JSON.parse(text); } catch { body = null; }
  } catch (e) { return `could not ask (${e.message})`; }
  const code = body && !Array.isArray(body) && body.code ? String(body.code) : "";
  const rows = r.ok && Array.isArray(body) ? body.length : null;
  const said = `answered ${r.status}${code ? " " + code : ""}`;
  if (d.expect === "refused") return code === "42501" ? null : rows !== null ? `answered ${rows} row(s) instead of refusing` : said;
  if (d.expect === "no rows") return code === "42501" || rows === 0 ? null : rows ? `${rows} row(s) came back signed out` : said;
  if (d.expect === "no schema") return code === "PGRST106" ? null : `is on the API (${said})`;
  return rows ? null : `meant to be open, no row came back (${said})`;
};
const knocked = await Promise.all(DOORS.map(async (d) => ({ ...d, wrong: await knock(d) })));
const shut = knocked.filter((d) => d.expect !== "rows");
const open = knocked.filter((d) => d.expect === "rows");
console.log(`closed doors        ${shut.filter((d) => !d.wrong).length}/${shut.length}` +
            (open.length ? ` · open as meant ${open.filter((d) => !d.wrong).length}/${open.length}` : ""));
for (const d of knocked) if (d.wrong) failures.push(`door ${d.door}: ${d.wrong}`);

/* --- the backups ---------------------------------------------------------
   backup.yml leaves its copies as workflow artifacts. A run could end green
   without one (no secrets: nothing kept), so the check reads the artifacts
   themselves, the newest of each kind, and goes red past two days. Needs
   GITHUB_REPOSITORY and a token that may read actions (health.yml passes its
   own); run by hand without them, it only says so. BACKUP_REPO and BACKUP_TOKEN
   point elsewhere once the personal copy lives in a private repository. */
const BACKUPS = [
  { kind: "personal", name: /^afterhours-data-\d+$/, hours: 48 },
  { kind: "content",  name: /^afterhours-\d+$/,      hours: 48 },
];
const repo = process.env.BACKUP_REPO || process.env.GITHUB_REPOSITORY;
if (!repo) warnings.push("backup age not checked: no GITHUB_REPOSITORY (GitHub Actions sets it)");
else {
  try {
    const api = (process.env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, "");
    const token = process.env.BACKUP_TOKEN || process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
    const seen = [];
    for (let page = 1; page <= 10; page++) {
      const r = await fetch(`${api}/repos/${repo}/actions/artifacts?per_page=100&page=${page}`, {
        headers: { Accept: "application/vnd.github+json", ...(token ? { Authorization: "Bearer " + token } : {}) },
        signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) throw new Error(r.status + " " + (await r.text()).slice(0, 120));
      const list = (await r.json()).artifacts || [];
      seen.push(...list);
      if (list.length < 100) break;
    }
    const ages = BACKUPS.map((b) => {
      const newest = Math.max(...seen.filter((a) => b.name.test(a.name) && !a.expired).map((a) => Date.parse(a.created_at)));
      return { ...b, h: Number.isFinite(newest) ? (Date.now() - newest) / 3600e3 : null };
    });
    console.log(`last backup         ` + ages.map((a) => `${a.kind} ${a.h === null ? "none" : a.h.toFixed(1) + " h ago"}`).join(" · "));
    for (const a of ages) {
      if (a.h === null) failures.push(`no ${a.kind} backup kept at all — backup.yml is not running, or runs without its secrets`);
      else if (a.h > a.hours) failures.push(`the last ${a.kind} backup is ${a.h.toFixed(1)} hours old — backup.yml has stopped`);
    }
  } catch (e) {
    failures.push("could not see the backups: " + e.message);
  }
}

/* --- each sweep, not just the clock --------------------------------------
   cron_health says when ANY job last ran well, and push-flush runs every five
   minutes: a nightly prune could be dead for weeks under it. Here each job has
   its own last good run and its own limit in hours (daily ones run 04:40–05:30
   UTC; missing one night puts it past 24.5 h by the morning check). Needs
   public.cron_jobs(): one row per job, jobname / active / last_ok. */
const JOBS = {
  "afterhours-push-flush": 1, "afterhours-push-hourly": 2.5, "afterhours-group-hourly": 2.5,
  "afterhours-drop-past": 24.5, "client-errors-prune": 24.5, "afterhours-retention": 24.5,
  "afterhours-guests-prune": 24.5, "afterhours-feedback-prune": 24.5, "afterhours-deletions-prune": 24.5,
};
let jobs = null;
try { jobs = await call("cron_jobs"); } catch (e) {
  if (notThereYet(e)) warnings.push("each sweep's last run is not checked yet: public.cron_jobs() is not applied");
  else failures.push("could not read the sweeps: " + e.message);
}
/* What should be gone is gone: the privacy notice names periods, the sweeps keep
   them. public.retention_overdue() counts, table by table, rows a day past their
   period (rows of what / overdue); any count above zero is red. */
let overdue = null;
try { overdue = await call("retention_overdue"); } catch (e) {
  if (notThereYet(e)) warnings.push("rows past their period are not counted yet: public.retention_overdue() is not applied");
  else failures.push("could not count rows past their period: " + e.message);
}
if (jobs) {
  const byName = new Map(jobs.map((j) => [j.jobname, j]));
  let inTime = 0;
  for (const [name, limit] of Object.entries(JOBS)) {
    const j = byName.get(name);
    const h = j?.last_ok ? (Date.now() - Date.parse(j.last_ok)) / 3600e3 : null;
    if (!j || j.active === false) failures.push(`sweep ${name} is not scheduled`);
    else if (h === null) failures.push(`sweep ${name} has never run well`);
    else if (h > limit) failures.push(`sweep ${name} last ran well ${h.toFixed(1)} hours ago (limit ${limit})`);
    else inTime++;
  }
  const strangers = jobs.filter((j) => !(j.jobname in JOBS)).map((j) => j.jobname);
  if (strangers.length) warnings.push("cron jobs this check does not know: " + strangers.join(", "));
  console.log(`sweeps              ${inTime}/${Object.keys(JOBS).length} ran in time`);
}
if (overdue) {
  const late = overdue.filter((o) => count(o.overdue) > 0);
  console.log(`past their period   ${late.length ? late.map((o) => `${o.what} ${count(o.overdue)}`).join(" · ") : "none"}`);
  for (const o of late) failures.push(`${count(o.overdue)} row(s) in ${o.what} are past their period — its sweep is not deleting`);
}

/* --- which SQL files have been run -------------------------------------
   The setup is pasted in by hand, so a project can sit a file behind
   without anything looking broken: a page just answers PGRST202 because
   the function it wanted was never created. This is the one place that
   says so out loud. The list itself lives in tools/expected-sql.mjs. */


let missing = [], behind = false;
try {
  const rows = await call("migrations_applied");
  const applied = new Set(rows.map((r) => r.name));
  missing = EXPECTED_SQL.filter((f) => !applied.has(f));
  /* Since 91: a file edited after it was pasted, or an old copy pasted over a newer one. */
  try {
    const hashes = JSON.parse(await readFile(new URL("./sql-hashes.json", import.meta.url), "utf8"));
    const edited = rows.filter((r) => r.hash && hashes[r.name] && hashes[r.name] !== r.hash).map((r) => r.name);
    if (edited.length) warnings.push("applied but no longer the same text — paste again: " + edited.join(", "));
  } catch {}
  console.log(`\nSQL applied         ${applied.size} of ${EXPECTED_SQL.length}`);
  if (missing.length) {
    console.log("\nnot run yet:");
    missing.forEach((f) => console.log("  · " + f));
    console.log("  → paste backend/sql/setup-1-structure.sql in the SQL editor");
  }
} catch (e) {
  /* The log itself is one of the files. Before it is run there is nothing
     to ask, and that is the loudest answer of all. */
  if (/PGRST202|does not exist|Searched for the function/i.test(e.message)) {
    behind = true;
    warnings.push("the migration log is missing — this project predates it; " +
                  "run backend/sql/setup-1-structure.sql to find out what else is behind");
  } else {
    warnings.push("could not read the migration log: " + e.message);
  }
}

if (failures.length) {
  console.log("\nRED:");
  failures.forEach((u) => console.log("  · " + u));
}
if (warnings.length) {
  console.log("\nwants attention:");
  warnings.forEach((u) => console.log("  · " + u));
}

/* No events at all is a real fault, and so is a file that never ran — both
   mean the site is not serving what it should. The rest is maintenance. */
process.exit(failures.length || missing.length || behind ? 1 : 0);
