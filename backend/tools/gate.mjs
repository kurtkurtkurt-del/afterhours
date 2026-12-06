/* afterhours — the gate: every check, then a proof bound to the tree it checked.

   "I ran the tests" used to be a sentence. Now it is a file: .qa/gate-proof.json at
   the repo root, with the tree hash of HEAD (the exact file contents of the commit),
   whether the working tree was clean, when, how long each layer took, the layers it
   ran, and the log of the run next to it (.qa/gate-log.txt) with that log's sha256.
   The pre-push hook (.githooks/pre-push) and `migrate.mjs --write` ask this file
   (`--verify-proof`) whether the proof is a passing one for their tree; a proof over a
   dirty tree says so and counts for nothing there. Order: commit → npm run gate → push.

     node tools/gate.mjs                       every layer, then the proof
     node tools/gate.mjs --layer <id>          one layer, no proof (what the CI runs)
     node tools/gate.mjs --verify-proof <tree> exit 0 only for a passing proof of <tree>

   One list (06.12.2026): LAYERS below is the gate, and .github/workflows/test.yml runs
   exactly these layers, one `--layer` step each and nothing else; the first layer
   ("list") refuses a workflow that runs more or less, and a test file in backend/test/
   that the npm test chain does not name. Small app and site pushes go without the hook
   (the owner's call), so the CI is their only door: it has to be the same door.

   The proof stops a skipped step, not a determined lie: a script can still write one
   by hand with every field right (KULA's guard says the same of its own). What it
   refuses is the short one, the stale one, the one for another tree.

   No shell pipes anywhere: a pipe's exit code is the last command's, not the gate's
   (a trap KULA's log recorded). */

import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const PROOF = ".qa/gate-proof.json";
export const LOG = ".qa/gate-log.txt";
export const WORKFLOW = ".github/workflows/test.yml";

/* test files in backend/test/ left out of the npm test chain on purpose, each with its
   reason. empty: every file runs. a name here that is also in the chain, or gone from
   the disk, is itself a problem, so the list cannot rot. */
export const OUTSIDE_THE_CHAIN = {};

/* the generated SQL: rebuilt from its sources, it must come out the same. the setup
   files carry a "--  VERSION: <minute>" line that changes on every build; only that
   line is ignored (as the CI's `git diff -I` did). */
const GENERATED = [
  "backend/sql/03_seed_catalog.sql",
  "backend/sql/04_seed_events.sql",
  "backend/sql/05_seed_comments.sql",
  "backend/sql/11_world.sql",
  "backend/sql/setup-1-structure.sql",
  "backend/sql/setup-2-comments.sql",
];
const BUILDERS = ["tools/build-seed.mjs", "tools/world-sql.mjs", "tools/build-setup.mjs"];

export const LAYERS = [
  { id: "list", what: "every test file runs, and the CI runs this list", check: (root) => listProblems(root) },
  { id: "stamps", what: "sql stamps", cmd: "node", args: ["tools/stamp-sql.mjs", "--check"], dir: "backend" },
  { id: "backend", what: "the backend's checks on PGlite", cmd: "npm", args: ["test"], dir: "backend" },
  { id: "generated", what: "the generated SQL matches its sources", check: (root) => generatedProblems(root) },
  { id: "app-types", what: "app types", cmd: "npx", args: ["tsc", "--noEmit"], dir: "app" },
  { id: "app-lint", what: "app lint", cmd: "npx", args: ["expo", "lint"], dir: "app" },
  { id: "app-tests", what: "app unit tests", cmd: "npm", args: ["test", "--", "--ci"], dir: "app" },
  { id: "versions", what: "one ?v= across every page", check: (root) => versionProblems(root) },
  { id: "site", what: "every reference on the site leads somewhere", cmd: "python3", args: ["tools-site-check.py"], dir: "." },
  { id: "lang", what: "every word in three languages", cmd: "python3", args: ["tools-lang.py", "--check"], dir: "." },
];

const git = (root, ...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

// ------------------------------------------------------------ the list

/* every backend/test/**.test.mjs is in the npm test chain (or in OUTSIDE_THE_CHAIN with
   a reason), every chain step is a test file that exists, and the CI workflow runs the
   gate's layers and nothing else. returns the problems, one sentence each. */
export function listProblems(root = ROOT) {
  const problems = [];
  let pkg;
  try {
    pkg = JSON.parse(readFileSync(join(root, "backend/package.json"), "utf8"));
  } catch {
    return ["backend/package.json is not readable, so the test chain is unknown."];
  }
  const listed = [];
  for (const step of String(pkg.scripts?.test ?? "").split("&&").map((s) => s.trim()).filter(Boolean)) {
    const m = /^node test\/([\w./-]+\.test\.mjs)$/.exec(step);
    if (!m) problems.push(`the npm test chain has a step that is not "node test/<name>.test.mjs": ${step}`);
    else if (listed.includes(m[1])) problems.push(`the npm test chain runs test/${m[1]} twice.`);
    else listed.push(m[1]);
  }
  let onDisk = [];
  try {
    onDisk = readdirSync(join(root, "backend/test"), { recursive: true })
      .map((f) => String(f).split("\\").join("/"))
      .filter((f) => f.endsWith(".test.mjs"));
  } catch {
    problems.push("backend/test is not readable, so no test file can be checked.");
  }
  for (const f of onDisk) {
    if (!listed.includes(f) && !(f in OUTSIDE_THE_CHAIN)) {
      problems.push(`backend/test/${f} is not in the npm test chain (backend/package.json), so it never runs.`);
    }
  }
  for (const f of listed) {
    if (!onDisk.includes(f)) problems.push(`the npm test chain names test/${f}, which is not there.`);
  }
  for (const f of Object.keys(OUTSIDE_THE_CHAIN)) {
    if (listed.includes(f)) problems.push(`${f} is in the npm test chain and in OUTSIDE_THE_CHAIN; it belongs in one.`);
    else if (!onDisk.includes(f)) problems.push(`OUTSIDE_THE_CHAIN names ${f}, which is not there.`);
  }
  return problems.concat(workflowProblems(root));
}

/* the CI workflow runs `npm ci` and `node backend/tools/gate.mjs --layer <id>` steps only,
   and every layer of the gate once at least. */
export function workflowProblems(root = ROOT) {
  let yml;
  try {
    yml = readFileSync(join(root, WORKFLOW), "utf8");
  } catch {
    return [`${WORKFLOW} is not readable, so the CI's list is unknown.`];
  }
  const problems = [];
  const ran = new Set();
  for (const m of yml.matchAll(/^[ \t]*(?:-[ \t]+)?run:[ \t]*(.*)$/gm)) {
    const step = m[1].trim();
    if (step === "npm ci") continue;
    const layer = /^node backend\/tools\/gate\.mjs --layer ([a-z0-9-]+)$/.exec(step);
    if (!layer) problems.push(`${WORKFLOW} runs something that is not a gate layer: ${step || "(empty)"}`);
    else if (!LAYERS.some((l) => l.id === layer[1])) problems.push(`${WORKFLOW} asks for a layer the gate does not have: ${layer[1]}`);
    else ran.add(layer[1]);
  }
  for (const l of LAYERS) {
    if (!ran.has(l.id)) problems.push(`the gate's layer "${l.id}" does not run in the CI (${WORKFLOW}).`);
  }
  return problems;
}

// ------------------------------------------------------------ the generated SQL

function generatedProblems(root) {
  const backend = join(root, "backend");
  const before = new Map();
  const problems = [];
  for (const f of GENERATED) {
    try { before.set(f, readFileSync(join(root, f))); } catch { problems.push(`${f} is not there.`); }
  }
  if (problems.length) return problems;
  const strip = (buf) => buf.toString("utf8").replace(/^--  VERSION:.*$/gm, "");
  try {
    for (const b of BUILDERS) {
      const r = spawnSync(process.execPath, [b], { cwd: backend, stdio: "inherit" });
      if (r.status !== 0) return [`backend/${b} failed (${r.status ?? r.signal}).`];
    }
    for (const [f, old] of before) {
      let now;
      try { now = readFileSync(join(root, f)); } catch { problems.push(`${f} was not rebuilt.`); continue; }
      if (strip(now) !== strip(old)) {
        problems.push(`${f} is out of date with its sources: in backend/, npm run seed and npm run setup, then commit.`);
      }
    }
  } finally {
    // the check leaves the files as it found them (the setup's VERSION line included)
    for (const [f, old] of before) writeFileSync(join(root, f), old);
  }
  return problems;
}

// ------------------------------------------------------------ one ?v= across the pages

function versionProblems(root) {
  let pages;
  try {
    pages = git(root, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "*.html").split("\0").filter(Boolean);
  } catch {
    return ["git could not list the pages."];
  }
  const found = new Set();
  for (const p of pages) {
    let text;
    try { text = readFileSync(join(root, p), "utf8"); } catch { continue; }
    for (const m of text.matchAll(/\?v=[0-9]*/g)) found.add(m[0]);
  }
  return found.size > 1 ? [`more than one ?v= in the pages (${[...found].sort().join(" ")}); bump them all together.`] : [];
}

// ------------------------------------------------------------ the proof

/* is .qa/gate-proof.json a passing proof, written by this gate, for `tree`? returns the
   reasons it is not (empty: it is). anything unreadable is a reason: "I could not read
   it" is never "it is fine". */
export function proofProblems(root = ROOT, tree = "") {
  let p;
  try {
    p = JSON.parse(readFileSync(join(root, PROOF), "utf8"));
  } catch {
    return [`there is no readable gate proof (${PROOF})`];
  }
  if (!p || typeof p !== "object") return ["the gate proof is not an object"];
  if (p.ok !== true) return ["the last gate run failed"];
  if (p.dirty !== false) return ["the gate ran over uncommitted changes"];
  if (!/^[0-9a-f]{40,64}$/.test(tree) || p.tree !== tree) return ["the gate proof is for another tree"];
  const ids = LAYERS.map((l) => l.id);
  if (!Array.isArray(p.layers) || p.layers.join(" ") !== ids.join(" ")) return ["the gate proof does not name the layers this gate runs"];
  if (!p.ms || typeof p.ms !== "object" || !ids.every((id) => Number.isFinite(p.ms[id]) && p.ms[id] >= 0)) {
    return ["the gate proof has no time for every layer"];
  }
  const at = typeof p.at === "string" ? Date.parse(p.at) : NaN;
  if (!Number.isFinite(at) || at > Date.now() + 5 * 60_000) return ["the gate proof has no believable time"];
  if (typeof p.head !== "string" || !/^[0-9a-f]{40,64}$/.test(p.head)) return ["the gate proof names no commit"];
  try {
    if (git(root, "rev-parse", "--verify", "--quiet", `${p.head}^{tree}`) !== tree) return ["the gate proof's commit does not hold this tree"];
  } catch {
    return ["the gate proof's commit is not in this clone"];
  }
  let log;
  try {
    log = readFileSync(join(root, LOG), "utf8");
  } catch {
    return [`the gate log (${LOG}) is not there`];
  }
  if (p.log !== LOG || p.log_sha256 !== sha256(log)) return ["the gate log does not match the proof"];
  if (!log.split("\n").includes(`GATE PASS ${tree}`)) return ["the gate log does not end in a pass for this tree"];
  return [];
}

function writeProof(root, { ok, tree, head, dirty, ms, log }) {
  mkdirSync(join(root, ".qa"), { recursive: true });
  writeFileSync(join(root, LOG), log);
  const proof = {
    ok, tree, head, dirty, at: new Date().toISOString(), ms,
    layers: LAYERS.map((l) => l.id), log: LOG, log_sha256: sha256(log),
  };
  writeFileSync(join(root, PROOF), JSON.stringify(proof, null, 2) + "\n");
}

// ------------------------------------------------------------ running

/* one layer; `say` gets everything it prints (the full gate keeps it as the log) */
function runLayer(root, layer, say) {
  if (layer.check) {
    const problems = layer.check(root);
    for (const p of problems) say(`  ✗ ${p}\n`);
    if (!problems.length) say(`  ✓ ${layer.what}\n`);
    return Promise.resolve(problems.length === 0);
  }
  return new Promise((done) => {
    const child = spawn(layer.cmd, layer.args, { cwd: resolve(root, layer.dir), stdio: ["inherit", "pipe", "pipe"], env: { ...process.env, CI: "1" } });
    child.stdout.on("data", (d) => say(d.toString()));
    child.stderr.on("data", (d) => say(d.toString(), true));
    child.on("error", (e) => { say(`  ✗ ${layer.cmd}: ${e.message}\n`, true); done(false); });
    child.on("close", (code) => done(code === 0));
  });
}

async function gate(root) {
  const tree = git(root, "rev-parse", "HEAD^{tree}");
  const head = git(root, "rev-parse", "HEAD");
  const dirty = git(root, "status", "--porcelain") !== "";
  let log = "";
  const say = (text, err = false) => { (err ? process.stderr : process.stdout).write(text); log += text; };
  const ms = {};
  let ok = true;
  for (const layer of LAYERS) {
    say(`\n━━ ${layer.id}\n`);
    const t0 = Date.now();
    const pass = await runLayer(root, layer, say);
    ms[layer.id] = Date.now() - t0;
    if (!pass) {
      ok = false;
      say(`\n✗ ${layer.id} failed\n`);
      break;
    }
  }
  say(ok ? `\nGATE PASS ${tree}\n${dirty ? "(DIRTY: the proof is not valid for a push)\n" : ""}` : "\nGATE FAIL\n");
  writeProof(root, { ok, tree, head, dirty, ms, log });
  return ok;
}

async function main(argv) {
  const at = (flag) => { const i = argv.indexOf(flag); return i < 0 ? null : argv[i + 1] ?? ""; };
  const tree = at("--verify-proof");
  if (tree !== null) {
    const why = proofProblems(ROOT, tree);
    if (why.length) { console.error(why[0]); return 1; }
    return 0;
  }
  const id = at("--layer");
  if (id !== null) {
    const layer = LAYERS.find((l) => l.id === id);
    if (!layer) { console.error(`no layer "${id}"; the layers: ${LAYERS.map((l) => l.id).join(", ")}`); return 2; }
    const ok = await runLayer(ROOT, layer, (text, err) => (err ? process.stderr : process.stdout).write(text));
    if (!ok) console.error(`✗ ${layer.id} failed`);
    return ok ? 0 : 1;
  }
  return (await gate(ROOT)) ? 0 : 1;
}

const invoked = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (invoked) process.exitCode = await main(process.argv.slice(2));
