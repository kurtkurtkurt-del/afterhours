/* afterhours — the release guards, each run in a throwaway git repository under the
   system's temp folder: nothing here pushes, nothing reaches a database, and the real
   repository's hook, proof and .env.local are never touched.

   1. the pre-push hook (.githooks/pre-push) is fed push lines the way git feeds them.
      The five ways it was talked round (measured 06.12.2026) are refused: code moved
      into prototypes/, a local ref with spaces read from the left, deleting main, a
      hand-written three-field proof, a rewind of main to an older commit. The doors
      that should stay open stay open: a docs-only push, a push with a real proof, a
      push to another branch. (`--no-verify` skips the hook; that is the owner's call.)
   2. `migrate.mjs --write` asks three questions: a dirty tree and a tree without a
      passing proof are refused before the address is read (no address is given at
      all, so a write that got past them would stop at "not set"); a table that could
      not be read stops the run instead of counting every file as missing.
   3. the gate's list: a test file in backend/test/ that the npm test chain does not
      name turns the list layer, and with it the whole gate, red; the CI workflow runs
      the gate's layers and nothing else. */

import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { LAYERS, OUTSIDE_THE_CHAIN, listProblems, workflowProblems } from "../tools/gate.mjs";
import { appliedFiles } from "../tools/migrate.mjs";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const real = (p) => join(REPO, p);

let passed = 0, failed = 0;
const check = (k, name, extra = "") => {
  if (k) { passed++; console.log("  ✓ " + name); }
  else { failed++; console.log("  ✗ " + name + (extra ? "  → " + extra : "")); }
};
process.on("unhandledRejection", (e) => { console.log("\nERROR: " + ((e && e.message) || e)); process.exit(1); });

const TMP = mkdtempSync(join(tmpdir(), "afterhours-guards-"));
const HOME = join(TMP, "home");
mkdirSync(HOME);
/* a bare environment: no global git config, no signing, no SUPABASE_DB_URL, no GIT_DIR
   from a calling hook; the commits are ada's */
const ENV = {
  PATH: process.env.PATH, HOME, LANG: "C", GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "ada", GIT_AUTHOR_EMAIL: "ada@example.invalid",
  GIT_COMMITTER_NAME: "ada", GIT_COMMITTER_EMAIL: "ada@example.invalid",
};
const git = (dir, ...a) => execFileSync("git", a, { cwd: dir, env: ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const put = (dir, path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };
const take = (dir, path) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); copyFileSync(real(path), join(dir, path)); };
const repo = (name) => {
  const dir = join(TMP, name);
  mkdirSync(dir);
  git(dir, "init", "-q", "-b", "main");
  put(dir, ".gitignore", ".qa/\n");
  return dir;
};
const commit = (dir, msg) => { git(dir, "add", "-A"); git(dir, "commit", "-q", "-m", msg); return git(dir, "rev-parse", "HEAD"); };
const treeOf = (dir, c) => git(dir, "rev-parse", `${c}^{tree}`);
const sha = (s) => createHash("sha256").update(s).digest("hex");
const Z = "0".repeat(40);

/* the proof the gate writes, field for field (gate.mjs writeProof); `over` breaks it */
const proof = (dir, tree, head, over = {}) => {
  const ids = LAYERS.map((l) => l.id);
  const log = ids.map((id) => `\n━━ ${id}\n  ✓ ok\n`).join("") + `\nGATE PASS ${tree}\n`;
  mkdirSync(join(dir, ".qa"), { recursive: true });
  writeFileSync(join(dir, ".qa/gate-log.txt"), log);
  const p = {
    ok: true, tree, head, dirty: false, at: new Date().toISOString(),
    ms: Object.fromEntries(ids.map((id) => [id, 1])), layers: ids,
    log: ".qa/gate-log.txt", log_sha256: sha(log), ...over,
  };
  writeFileSync(join(dir, ".qa/gate-proof.json"), JSON.stringify(p, null, 2) + "\n");
};
const handProof = (dir, json) => { mkdirSync(join(dir, ".qa"), { recursive: true }); writeFileSync(join(dir, ".qa/gate-proof.json"), JSON.stringify(json)); };
const noProof = (dir) => rmSync(join(dir, ".qa"), { recursive: true, force: true });

try {
  // ---------------------------------------------------------------- 1. the push hook
  console.log("\n— the push hook");
  const H = repo("hook");
  take(H, ".githooks/pre-push");
  take(H, "backend/tools/gate.mjs");
  put(H, "app/a.js", "export const a = 1;\n");
  put(H, "README.md", "# start\n");
  const c0 = commit(H, "start");
  mkdirSync(join(H, "prototypes"));
  git(H, "mv", "app/a.js", "prototypes/a.js");
  const c1 = commit(H, "move the code into prototypes/");
  put(H, "README.md", "# start\n\nmore words\n");
  const c2 = commit(H, "docs only");
  put(H, "app/b.js", "export const b = 2;\n");
  const c3 = commit(H, "code");
  const side = git(H, "commit-tree", treeOf(H, c3), "-p", c0, "-m", "a main that skips c1 and c2");

  const push = (lines, env = ENV) => {
    const r = spawnSync("sh", [join(H, ".githooks/pre-push"), "origin", "file:///nowhere"], {
      cwd: H, env, input: lines.join("\n") + "\n", encoding: "utf8",
    });
    return { code: r.status, err: (r.stderr || "") + (r.error ? String(r.error) : "") };
  };
  const refused = (r, words, name) => check(r.code !== 0 && r.err.includes("REFUSED") && r.err.includes(words), name, `exit ${r.code}: ${r.err.trim()}`);
  const allowed = (r, name) => check(r.code === 0, name, `exit ${r.code}: ${r.err.trim()}`);

  // the doors that stay open
  noProof(H);
  allowed(push([`refs/heads/main ${c2} refs/heads/main ${c1}`]), "a docs-only push to main goes through without a proof");
  allowed(push([`refs/heads/feature ${c3} refs/heads/feature ${Z}`]), "a push to another branch is not the hook's business");
  proof(H, treeOf(H, c3), c3);
  allowed(push([`refs/heads/main ${c3} refs/heads/main ${c2}`]), "code with the gate's own proof for its tree goes through");

  // hole 1: a move is a delete plus an add
  noProof(H);
  refused(push([`refs/heads/main ${c1} refs/heads/main ${c0}`]), "no passing gate proof", "hole 1 · code moved into prototypes/ needs a proof (refused)");

  // hole 2: the line is read from the right
  refused(push([`HEAD@{0 seconds ago} ${c3} refs/heads/main ${c2}`]), "no passing gate proof", "hole 2 · a local ref with spaces is still a push to main (refused without a proof)");
  proof(H, treeOf(H, c3), c3);
  allowed(push([`HEAD@{0 seconds ago} ${c3} refs/heads/main ${c2}`]), "hole 2 · … and the same line with a real proof goes through (read, not blanket-refused)");

  // hole 3: main is never deleted, proof or not
  refused(push([`(delete) ${Z} refs/heads/main ${c3}`]), "never deleted", "hole 3 · deleting main is refused, even with a passing proof on the machine");

  // hole 4: the hand-written proof
  handProof(H, { ok: true, dirty: false, tree: treeOf(H, c3) });
  refused(push([`refs/heads/main ${c3} refs/heads/main ${c2}`]), "layers this gate runs", "hole 4 · a hand-written three-field proof is refused");
  proof(H, treeOf(H, c3), c3);
  writeFileSync(join(H, ".qa/gate-log.txt"), "GATE PASS " + treeOf(H, c3) + "\n");
  refused(push([`refs/heads/main ${c3} refs/heads/main ${c2}`]), "log does not match", "hole 4 · a proof whose log was swapped is refused");
  proof(H, treeOf(H, c3), c2);
  refused(push([`refs/heads/main ${c3} refs/heads/main ${c2}`]), "does not hold this tree", "hole 4 · a proof naming a commit with another tree is refused");
  proof(H, treeOf(H, c3), c3, { dirty: true });
  refused(push([`refs/heads/main ${c3} refs/heads/main ${c2}`]), "uncommitted changes", "a proof over a dirty tree is refused");
  proof(H, treeOf(H, c3), c3, { ok: false });
  refused(push([`refs/heads/main ${c3} refs/heads/main ${c2}`]), "gate run failed", "a failed gate's proof is refused");
  proof(H, treeOf(H, c2), c2);
  refused(push([`refs/heads/main ${c3} refs/heads/main ${c2}`]), "another tree", "a proof for another tree is refused");

  // hole 5: main only moves forward
  proof(H, treeOf(H, c1), c1);
  refused(push([`refs/heads/main ${c1} refs/heads/main ${c3}`]), "only moves forward", "hole 5 · rewinding main to an older commit with its old proof is refused");
  proof(H, treeOf(H, side), side);
  refused(push([`refs/heads/main ${side} refs/heads/main ${c3}`]), "only moves forward", "hole 5 · a main that does not build on the remote's is refused");

  // what cannot be read is a refusal
  proof(H, treeOf(H, c3), c3);
  refused(push([`refs/heads/main ${c3} refs/heads/main ${"1234abcd".repeat(5)}`]), "does not have", "a remote tip this clone does not have is refused (fetch first)");
  noProof(H);
  refused(push([`refs/heads/main ${c2} refs/heads/main ${Z}`]), "no passing gate proof", "a new main counts as code, docs-only tip or not");
  refused(push([`refs/heads/main ${c3}`]), "cannot read", "a push line with fewer than four fields is refused");
  refused(push([`refs/heads/main ${c3} refs/heads/main not-a-sha`]), "cannot read", "a push line whose remote sha is not a sha is refused");
  const bare = { ...ENV, PATH: "/usr/bin:/bin" };
  if (spawnSync("sh", ["-c", "command -v node"], { env: bare }).status === 0) {
    console.log("  · (node sits in /usr/bin here: the no-node case is not run)");
  } else {
    proof(H, treeOf(H, c3), c3);
    refused(push([`refs/heads/main ${c3} refs/heads/main ${c2}`], bare), "no passing gate proof", "no node to ask: refused, not passed");
  }

  // ---------------------------------------------------------------- 2. migrate --write
  console.log("\n— migrate --write: three questions");
  const M = repo("migrate");
  for (const f of ["backend/tools/migrate.mjs", "backend/tools/gate.mjs", "backend/tools/expected-sql.mjs"]) take(M, f);
  const m0 = commit(M, "the tools");
  const migrate = (...args) => {
    const r = spawnSync(process.execPath, [join(M, "backend/tools/migrate.mjs"), ...args], { cwd: join(M, "backend"), env: ENV, encoding: "utf8" });
    return { code: r.status, err: (r.stderr || "").trim(), out: (r.stdout || "").trim() };
  };
  const NOT_SET = "SUPABASE_DB_URL is not set";
  const stopped = (r, start, name) => check(
    r.code === 1 && r.err.split("\n").length === 1 && r.err.startsWith(start) && !r.err.includes(NOT_SET) && !r.out,
    name, `exit ${r.code}: ${r.err} ${r.out}`);

  proof(M, treeOf(M, m0), m0);
  let r = migrate("--write");
  check(r.code === 2 && r.err.startsWith(NOT_SET), "a clean tree with a passing proof gets past the questions (and stops at the address: none given)", `exit ${r.code}: ${r.err}`);

  put(M, "backend/sql/999_not_committed.sql", "select 1;\n");
  stopped(migrate("--write"), "REFUSED: the working tree has uncommitted changes", "an untracked file: --write is refused in one sentence, before the address");
  r = migrate();
  check(r.code === 2 && r.err.startsWith(NOT_SET), "the dry run on the same dirty tree is not refused", `exit ${r.code}: ${r.err}`);
  rmSync(join(M, "backend/sql"), { recursive: true });
  put(M, "backend/tools/expected-sql.mjs", readFileSync(real("backend/tools/expected-sql.mjs"), "utf8") + "\n// edited\n");
  stopped(migrate("--write"), "REFUSED: the working tree has uncommitted changes", "an edited tracked file: --write is refused");
  take(M, "backend/tools/expected-sql.mjs");

  noProof(M);
  stopped(migrate("--write"), "REFUSED: no passing gate proof for this tree (there is no readable gate proof", "no proof: --write is refused");
  handProof(M, { ok: true, dirty: false, tree: treeOf(M, m0) });
  stopped(migrate("--write"), "REFUSED: no passing gate proof for this tree (the gate proof does not name the layers", "a hand-written proof: --write is refused");
  put(M, "README.md", "# the tools\n");
  const m1 = commit(M, "a newer commit");
  proof(M, treeOf(M, m0), m0);
  stopped(migrate("--write"), "REFUSED: no passing gate proof for this tree (the gate proof is for another tree", "a proof for the commit before: --write is refused");
  proof(M, treeOf(M, m1), m1, { dirty: true });
  stopped(migrate("--write"), "REFUSED: no passing gate proof for this tree (the gate ran over uncommitted changes", "a proof over a dirty tree: --write is refused");
  proof(M, treeOf(M, m1), m1);
  r = migrate("--write");
  check(r.code === 2 && r.err.startsWith(NOT_SET), "a fresh proof for the new tree gets past them again", `exit ${r.code}: ${r.err}`);

  const sent = [];
  const fails = (code) => async (text) => { sent.push(text); throw Object.assign(new Error("nope"), { code }); };
  let a = await appliedFiles(fails("42501"));
  check(!a.done && /^REFUSED: public\.migrations could not be read \(42501\)/.test(a.refusal || ""), "a table that cannot be read stops the run (not \"everything is missing\")", JSON.stringify(a));
  a = await appliedFiles(fails("42P01"));
  check(!a.done && (a.refusal || "").includes("(42P01)"), "a table that is not there stops it too", JSON.stringify(a));
  a = await appliedFiles(async () => { throw new Error("connection reset"); });
  check(!a.done && (a.refusal || "").includes("(no code)"), "a dropped connection stops it too", JSON.stringify(a));
  check(sent.length === 2 && sent.every((t) => t === "select name from public.migrations"), "it asks one read and nothing else");
  a = await appliedFiles(async () => ({ rows: [{ name: "00_migrations.sql" }, { name: "01_schema.sql" }] }));
  check(a.done instanceof Set && a.done.size === 2 && !a.refusal, "a table that answers gives the names");

  // ---------------------------------------------------------------- 3. the gate's list
  console.log("\n— the gate's list");
  check(JSON.stringify(workflowProblems(REPO)) === "[]", "the CI workflow runs the gate's layers and nothing else", workflowProblems(REPO).join(" | "));
  check(Object.entries(OUTSIDE_THE_CHAIN).every(([f, why]) => f.endsWith(".test.mjs") && String(why).trim().length > 10), "every file left out of the chain says why");

  const L = repo("list");
  take(L, ".github/workflows/test.yml");
  take(L, "backend/tools/gate.mjs");
  put(L, "backend/package.json", JSON.stringify({ scripts: { test: "node test/a.test.mjs && node test/more/b.test.mjs" } }, null, 2));
  put(L, "backend/test/a.test.mjs", "");
  put(L, "backend/test/more/b.test.mjs", "");
  check(JSON.stringify(listProblems(L)) === "[]", "every test file in the chain, the workflow as the gate: no problem", listProblems(L).join(" | "));

  put(L, "backend/test/forgotten.test.mjs", "");
  let p = listProblems(L);
  check(p.length === 1 && p[0].includes("backend/test/forgotten.test.mjs is not in the npm test chain"), "a test file the chain does not name is a problem", p.join(" | "));
  commit(L, "a test nobody runs");
  r = spawnSync(process.execPath, [join(L, "backend/tools/gate.mjs"), "--layer", "list"], { cwd: L, env: ENV, encoding: "utf8" });
  check(r.status === 1 && r.stdout.includes("forgotten.test.mjs is not in the npm test chain"), "… and `gate.mjs --layer list` goes red on it", `exit ${r.status}: ${r.stdout}${r.stderr}`);
  r = spawnSync(process.execPath, [join(L, "backend/tools/gate.mjs")], { cwd: L, env: ENV, encoding: "utf8" });
  const after = JSON.parse(readFileSync(join(L, ".qa/gate-proof.json"), "utf8"));
  check(r.status === 1 && r.stdout.includes("✗ list failed") && r.stdout.includes("GATE FAIL") && !r.stdout.includes("━━ stamps") && after.ok === false,
    "… and the whole gate stops red at its first layer, with a failing proof", `exit ${r.status}: ${r.stdout.slice(-300)}`);
  rmSync(join(L, "backend/test/forgotten.test.mjs"));

  rmSync(join(L, "backend/test/a.test.mjs"));
  p = listProblems(L);
  check(p.some((x) => x.includes("names test/a.test.mjs, which is not there")), "a chain step whose file is gone is a problem", p.join(" | "));
  put(L, "backend/test/a.test.mjs", "");
  put(L, "backend/package.json", JSON.stringify({ scripts: { test: "node test/a.test.mjs && node test/more/b.test.mjs && node test/a.test.mjs" } }));
  check(listProblems(L).some((x) => x.includes("runs test/a.test.mjs twice")), "a test run twice is a problem");
  put(L, "backend/package.json", JSON.stringify({ scripts: { test: "node test/a.test.mjs && node test/more/b.test.mjs" } }));

  const yml = readFileSync(real(".github/workflows/test.yml"), "utf8");
  put(L, ".github/workflows/test.yml", yml.replace(/^.*--layer lang\s*$/m, ""));
  p = listProblems(L);
  check(p.length === 1 && p[0].includes(`layer "lang" does not run in the CI`), "a layer the CI leaves out is a problem", p.join(" | "));
  put(L, ".github/workflows/test.yml", yml + "\n      - name: one more\n        run: npm test\n");
  p = listProblems(L);
  check(p.length === 1 && p[0].includes("runs something that is not a gate layer: npm test"), "a CI step that is not a gate layer is a problem", p.join(" | "));
  put(L, ".github/workflows/test.yml", yml + "\n      - name: one more\n        run: |\n          echo hi\n");
  check(listProblems(L).some((x) => x.includes("not a gate layer: |")), "a multi-line CI script is a problem");
  put(L, ".github/workflows/test.yml", yml + "\n      - run: node backend/tools/gate.mjs --layer ghosts\n");
  check(listProblems(L).some((x) => x.includes("a layer the gate does not have: ghosts")), "a CI step naming a layer the gate lacks is a problem");
} finally {
  rmSync(TMP, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
