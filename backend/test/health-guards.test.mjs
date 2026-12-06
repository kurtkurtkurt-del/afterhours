/* afterhours — the morning check goes red when a door opens, a backup stops or a sweep dies.
   tools/health.mjs runs against a fake: a small server that answers like PostgREST
   (the database) and like the GitHub API (backup.yml's artifacts). Each case breaks
   one thing and the check must exit non-zero and say which; with all in place it is
   green. Nothing here reaches the live project. The two workflow files are read too:
   a backup run without its secrets ends red, an upload with no file ends red. */

import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { EXPECTED_SQL } from "../tools/expected-sql.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (k, name, extra = "") => {
  if (k) { passed++; console.log("  ✓ " + name); }
  else { failed++; console.log("  ✗ " + name + (extra ? "  → " + extra : "")); }
};
process.on("unhandledRejection", (e) => {
  console.log("\nERROR: " + ((e && e.message) || e));
  process.exit(1);
});

const KEY = "anon-test-key";
const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const JOBS = ["afterhours-push-flush", "afterhours-push-hourly", "afterhours-group-hourly",
  "afterhours-drop-past", "client-errors-prune", "afterhours-retention",
  "afterhours-guests-prune", "afterhours-feedback-prune", "afterhours-deletions-prune"];
const REFUSED = (t) => [401, { code: "42501", message: `permission denied for ${t}` }];

/* The world as it should be. Each case copies it and breaks one thing. */
const healthy = () => ({
  doors: {
    "/rest/v1/rpc/handle_to_id": [406, { code: "PGRST106", message: "The schema must be one of the following: public, graphql_public" }],
    "/rest/v1/rpc/profile_me": REFUSED("function profile_me"),
    "/rest/v1/rpc/staff_reports": REFUSED("function staff_reports"),
    "/rest/v1/profiles?is_admin": REFUSED("table profiles"),
    "/rest/v1/profiles": [200, []],
    "/rest/v1/swipes": [200, []],
    "/rest/v1/banned_marks": REFUSED("table banned_marks"),
    "/rest/v1/identity_links": REFUSED("table identity_links"),
    "/rest/v1/notifications": REFUSED("table notifications"),
    "/rest/v1/reports": REFUSED("table reports"),
    "/rest/v1/push_tokens": REFUSED("table push_tokens"),
    "/rest/v1/dm_messages": REFUSED("table dm_messages"),
    "/rest/v1/events": [200, [{ id: "e1" }]],
  },
  cron_jobs: [200, JOBS.map((jobname) => ({ jobname, active: true, last_ok: ago(jobname === "afterhours-push-flush" ? 0.05 : 1.5) }))],
  retention_overdue: [200, ["push_outbox", "reports", "appeals", "notices", "notifications", "banned_marks",
    "account_deletions", "feedback", "client_errors"].map((what) => ({ what, overdue: 0 }))],
  artifacts: [200, { total_count: 2, artifacts: [
    { name: "afterhours-data-901", created_at: ago(3.1), expired: false },
    { name: "afterhours-900", created_at: ago(3.2), expired: false },
    { name: "afterhours-data-801", created_at: ago(27), expired: false },
  ] }],
});

let world = healthy();
const seen = [];
const send = (res, [status, body], extra = {}) => {
  res.writeHead(status, { "Content-Type": "application/json", ...extra });
  res.end(JSON.stringify(body));
};
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  seen.push({ method: req.method, path: url.pathname, query: url.search, auth: req.headers.authorization, profile: req.headers["accept-profile"] });
  const p = url.pathname;
  if (p.startsWith("/repos/")) return send(res, world.artifacts);
  if (req.method === "POST" && p.startsWith("/rest/v1/rpc/")) {
    const fn = p.slice("/rest/v1/rpc/".length);
    if (fn === "health") return send(res, [200, [{ events: 120, published: 100, comments: 0, people: 3, newest_synced: ago(5), outbox_stuck: 0 }]]);
    if (fn === "cron_health") return send(res, [200, [{ jobs: JOBS.length, last_ok: ago(0.05), failed_24h: 0 }]]);
    if (fn === "staff_backlog") return send(res, [200, [{ reports_waiting: 0, appeals_waiting: 0, nights_waiting: 0 }]]);
    if (fn === "migrations_applied") return send(res, [200, EXPECTED_SQL.map((name) => ({ name, hash: null }))]);
    if (fn === "cron_jobs" || fn === "retention_overdue") return send(res, world[fn]);
    return send(res, [404, { code: "PGRST202", message: "Could not find the function public." + fn }]);
  }
  if (req.method === "GET") {
    if (p === "/rest/v1/events" && url.searchParams.has("starts_at")) return send(res, [200, []], { "Content-Range": "*/0" });
    const k = p === "/rest/v1/profiles" && url.searchParams.get("select") === "is_admin" ? "/rest/v1/profiles?is_admin" : p;
    if (world.doors[k]) return send(res, world.doors[k]);
  }
  return send(res, [404, { code: "PGRST205", message: "not in this fake: " + req.method + " " + p }]);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const ADDRESS = `http://127.0.0.1:${server.address().port}`;

/* The check, as health.yml runs it, but against the fake. */
const run = (env = {}) => new Promise((ok) => {
  seen.length = 0;
  const base = { ...process.env, GITHUB_API_URL: ADDRESS, GITHUB_REPOSITORY: "owner/afterhours", GH_TOKEN: "gh-test" };
  delete base.BACKUP_REPO; delete base.BACKUP_TOKEN;
  for (const [k, v] of Object.entries(env)) { if (v === undefined) delete base[k]; else base[k] = v; }
  const child = spawn(process.execPath, ["tools/health.mjs", ADDRESS, KEY], { cwd: ROOT, env: base });
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (out += d));
  child.on("close", (code) => ok({ code, out }));
});
const red = (out) => (out.split("\nRED:")[1] || "").split("\nwants attention:")[0];
const tryCase = async (title, breakIt, env) => {
  world = healthy();
  breakIt(world);
  const r = await run(env);
  return { ...r, red: red(r.out), title };
};

console.log("\n— everything in place: green —");
{
  world = healthy();
  const r = await run();
  check(r.code === 0, "exit 0", r.out);
  check(/closed doors\s+12\/12 · open as meant 1\/1/.test(r.out), "says closed doors 12/12, events open 1/1", r.out.match(/closed doors.*/)?.[0]);
  check(/last backup\s+personal 3\.1 h ago · content 3\.2 h ago/.test(r.out), "says how old the last backup of each kind is", r.out.match(/last backup.*/)?.[0]);
  check(/sweeps\s+9\/9 ran in time/.test(r.out), "says every sweep ran in time");
  check(/past their period\s+none/.test(r.out), "says nothing is past its period");
  check(!r.out.includes("RED:"), "no RED section");
  const doors = seen.filter((s) => s.path.startsWith("/rest/v1/") && !s.query.includes("starts_at") &&
                                   (!s.path.startsWith("/rest/v1/rpc/") || /handle_to_id|profile_me|staff_reports/.test(s.path)));
  check(doors.length === 13 && doors.every((s) => s.method === "GET"), "the thirteen doors are knocked on with GET only (read-only)", doors.map((s) => s.method + " " + s.path).join(", "));
  check(seen.filter((s) => s.path.startsWith("/rest/")).every((s) => s.auth === "Bearer " + KEY), "every database call carries the public key, nothing else");
  check(seen.some((s) => s.path === "/rest/v1/rpc/handle_to_id" && s.profile === "private"), "the private schema is asked for by its profile");
  const writes = seen.filter((s) => s.method !== "GET" && !/^\/rest\/v1\/rpc\/(health|cron_health|staff_backlog|migrations_applied|cron_jobs|retention_overdue)$/.test(s.path));
  check(writes.length === 0, "no other POST, PATCH or DELETE", writes.map((s) => s.method + " " + s.path).join(", "));
  check(seen.some((s) => s.path === "/repos/owner/afterhours/actions/artifacts" && s.auth === "Bearer gh-test"), "the artifacts are read with the job's own token");
}

console.log("\n— a door left open: red —");
{
  let r = await tryCase("open", (w) => { w.doors["/rest/v1/banned_marks"] = [200, [{ mark: "x" }]]; });
  check(r.code === 1, "exit 1 when banned_marks answers rows", r.out);
  check(/closed doors\s+11\/12/.test(r.out) && /door banned_marks: answered 1 row\(s\) instead of refusing/.test(r.red), "RED names banned_marks, 11/12", r.red);

  r = await tryCase("half", (w) => { w.doors["/rest/v1/notifications"] = [200, []]; });
  check(r.code === 1 && /door notifications: answered 0 row\(s\) instead of refusing/.test(r.red), "an empty 200 where the grant should refuse is red (a rule half gone)", r.red);

  r = await tryCase("column", (w) => { w.doors["/rest/v1/profiles?is_admin"] = [200, []]; });
  check(r.code === 1 && /door profiles\.is_admin/.test(r.red), "profiles.is_admin readable again is red", r.red);

  r = await tryCase("rows", (w) => { w.doors["/rest/v1/swipes"] = [200, [{ id: "s1" }]]; });
  check(r.code === 1 && /door swipes: 1 row\(s\) came back signed out/.test(r.red), "a swipe row read signed out is red", r.red);

  r = await tryCase("schema", (w) => { w.doors["/rest/v1/rpc/handle_to_id"] = [200, null]; });
  check(r.code === 1 && /door the private schema: is on the API/.test(r.red), "the private schema on the API is red", r.red);

  r = await tryCase("fn", (w) => { w.doors["/rest/v1/rpc/staff_reports"] = [200, []]; });
  check(r.code === 1 && /door staff_reports\(\)/.test(r.red), "staff_reports() answering signed out is red", r.red);

  r = await tryCase("gone", (w) => { delete w.doors["/rest/v1/dm_messages"]; });
  check(r.code === 1 && /door dm_messages: answered 404 PGRST205/.test(r.red), "a door the check cannot tell about is red, not passed", r.red);

  r = await tryCase("events", (w) => { w.doors["/rest/v1/events"] = [200, []]; });
  check(r.code === 1 && /door events: meant to be open/.test(r.red) && /open as meant 0\/1/.test(r.out), "events no longer readable signed out is red too", r.red);
}

console.log("\n— the backups —");
{
  let r = await tryCase("old", (w) => { w.artifacts[1].artifacts = w.artifacts[1].artifacts.filter((a) => !a.name.startsWith("afterhours-data-9")); w.artifacts[1].artifacts[1].created_at = ago(72); });
  check(r.code === 1 && /the last personal backup is 72\.0 hours old/.test(r.red), "a personal backup three days old is red", r.red);

  r = await tryCase("none", (w) => { w.artifacts[1].artifacts = w.artifacts[1].artifacts.filter((a) => !a.name.startsWith("afterhours-data-")); });
  check(r.code === 1 && /no personal backup kept at all/.test(r.red) && /personal none/.test(r.out), "no personal backup at all (the job ran without its secrets) is red", r.red);

  r = await tryCase("expired", (w) => { w.artifacts[1].artifacts.forEach((a) => { if (a.name.startsWith("afterhours-data-")) a.expired = true; }); });
  check(r.code === 1 && /no personal backup kept at all/.test(r.red), "an expired artifact does not count as a backup", r.red);

  r = await tryCase("content", (w) => { w.artifacts[1].artifacts[1].created_at = ago(50); });
  check(r.code === 1 && /the last content backup is 50\.0 hours old/.test(r.red), "a content backup past two days is red", r.red);

  r = await tryCase("api", (w) => { w.artifacts = [403, { message: "Resource not accessible by integration" }]; });
  check(r.code === 1 && /could not see the backups: 403/.test(r.red), "the artifacts unreadable (no actions: read) is red, not skipped", r.red);

  r = await tryCase("by hand", () => {}, { GITHUB_REPOSITORY: undefined });
  check(r.code === 0 && /backup age not checked: no GITHUB_REPOSITORY/.test(r.out) && !seen.some((s) => s.path.startsWith("/repos/")),
        "run by hand outside Actions: says the age is not checked, stays green, asks GitHub nothing", r.out);

  r = await tryCase("private repo", () => {}, { BACKUP_REPO: "owner/afterhours-backups", BACKUP_TOKEN: "other" });
  check(r.code === 0 && seen.some((s) => s.path === "/repos/owner/afterhours-backups/actions/artifacts" && s.auth === "Bearer other"),
        "BACKUP_REPO and BACKUP_TOKEN point the look elsewhere (the private repository, S15)");
}

console.log("\n— each sweep, not just the clock —");
{
  let r = await tryCase("dead", (w) => { w.cron_jobs[1].find((j) => j.jobname === "afterhours-retention").last_ok = ago(72); });
  check(r.code === 1 && /sweep afterhours-retention last ran well 72\.0 hours ago/.test(r.red) && /sweeps\s+8\/9/.test(r.out),
        "retention dead for three days while push-flush ran five minutes ago is red", r.red);

  r = await tryCase("missed", (w) => { w.cron_jobs[1].find((j) => j.jobname === "afterhours-deletions-prune").last_ok = ago(25.4); });
  check(r.code === 1 && /sweep afterhours-deletions-prune/.test(r.red), "one missed night (25.4 h) is already red the next morning", r.red);

  r = await tryCase("unscheduled", (w) => { w.cron_jobs[1] = w.cron_jobs[1].filter((j) => j.jobname !== "client-errors-prune"); });
  check(r.code === 1 && /sweep client-errors-prune is not scheduled/.test(r.red), "an unscheduled sweep is red", r.red);

  r = await tryCase("inactive", (w) => { w.cron_jobs[1].find((j) => j.jobname === "afterhours-guests-prune").active = false; });
  check(r.code === 1 && /sweep afterhours-guests-prune is not scheduled/.test(r.red), "an inactive sweep is red", r.red);

  r = await tryCase("never", (w) => { w.cron_jobs[1].find((j) => j.jobname === "afterhours-feedback-prune").last_ok = null; });
  check(r.code === 1 && /sweep afterhours-feedback-prune has never run well/.test(r.red), "a sweep that never ran well is red", r.red);

  r = await tryCase("stranger", (w) => { w.cron_jobs[1].push({ jobname: "someone-elses-job", active: true, last_ok: ago(1) }); });
  check(r.code === 0 && /cron jobs this check does not know: someone-elses-job/.test(r.out), "a job the list does not know is a warning, not red");

  r = await tryCase("overdue", (w) => { w.retention_overdue[1].find((o) => o.what === "notifications").overdue = 4; });
  check(r.code === 1 && /4 row\(s\) in notifications are past their period/.test(r.red) && /past their period\s+notifications 4/.test(r.out),
        "a row left past its period is red, by table", r.red);
}

console.log("\n— before the two SQL functions are applied —");
{
  const missing = [404, { code: "PGRST202", message: "Could not find the function public.x without parameters in the schema cache" }];
  let r = await tryCase("not yet", (w) => { w.cron_jobs = missing; w.retention_overdue = missing; });
  check(r.code === 0 && /public\.cron_jobs\(\) is not applied/.test(r.out) && /public\.retention_overdue\(\) is not applied/.test(r.out),
        "missing cron_jobs() / retention_overdue() ask for themselves, the morning stays green", r.out);
  r = await tryCase("broken", (w) => { w.cron_jobs = [500, { code: "XX000", message: "boom" }]; });
  check(r.code === 1 && /could not read the sweeps: 500/.test(r.red), "a sweep function that errors is red, not skipped", r.red);
}

server.close();

console.log("\n— the workflows —");
{
  const backup = await readFile(new URL("../../.github/workflows/backup.yml", import.meta.url), "utf8");
  const health = await readFile(new URL("../../.github/workflows/health.yml", import.meta.url), "utf8");
  const secrets = backup.split("Are the secrets there?")[1]?.split("- name:")[0] || "";
  check(/exit 1/.test(secrets) && !/ready=no/.test(backup), "backup.yml: no secrets, the personal job ends red (no green way out)", secrets);
  check(!/steps\.secrets\.outputs\.ready/.test(backup), "backup.yml: no step is skipped quietly on a missing secret");
  check((backup.match(/if-no-files-found: error/g) || []).length === 2, "backup.yml: both uploads are red when no file was made");
  check(/actions: read/.test(health) && /GH_TOKEN: \$\{\{ github\.token \}\}/.test(health), "health.yml: may read the artifacts with its own token");
  check(!/secrets\./.test(health), "health.yml: still no secret");
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
