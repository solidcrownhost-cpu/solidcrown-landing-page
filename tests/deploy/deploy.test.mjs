// Safety tests for the deployment engine, against a simulated SFTP server (no network, no production).
//   node --test tests/deploy/
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { backupAll, breakStaleLock, computePlan, recover } from "../../tools/deploy/engine.mjs";
import {
  EXIT,
  REQUIRED_FILES,
  cleanRemoteDir,
  collectSiteFiles,
  parseManifest,
  resolveStateDir,
  safeRelPath,
  sha256,
  uploadOrder,
  verifyStage,
} from "../../tools/deploy/lib.mjs";
import { ROOT, STATE, makeRelease, makeServer, makeVerifier, outcome, run } from "./helpers.mjs";

const A = () => makeRelease("rel-a", (f) => (f["js/old.js"] = "obsolete()"));
const B = () =>
  makeRelease("rel-b", (f) => {
    f["js/old.js"] = null; // removed in B → obsolete on the server
    f["js/main.js"] = "console.warn('B')";
    f["about.html"] = "<html>about v2</html>";
    f["js/new.js"] = "new()";
    f[".htaccess"] = "Options -Indexes\n# B\n";
  });

async function withA() {
  const srv = makeServer();
  const a = A();
  await run(srv, a);
  return { srv, a, b: B(), before: srv.site() };
}
const restoredToA = (srv, before) =>
  assert.deepEqual(
    srv.site(),
    before,
    "production must be exactly as before the failed deployment",
  );

// ---------------------------------------------------------------------------------------------
test("successful deployment: uploads changed files only, cleans obsolete files, keeps unknown files", async () => {
  const { srv, a, b } = await withA();
  // files the pipeline does not manage
  mkdirSync(srv.path("cgi-bin"), { recursive: true });
  writeFileSync(srv.path("cgi-bin/script"), "hosting");
  writeFileSync(srv.path("wp-notes.txt"), "unknown");
  srv.clearLog();
  const report = await run(srv, b);
  assert.equal(report.status, "success");
  assert.equal(report.exitCode, 0);
  const site = srv.site();
  for (const [p, h] of Object.entries(b.hashes)) assert.equal(site[p], h, p);
  assert.equal(site["js/old.js"], undefined, "obsolete managed file removed");
  assert.ok(site["cgi-bin/script"] && site["wp-notes.txt"], "unknown files untouched");
  assert.deepEqual(report.plan.deleted, ["js/old.js"]);
  assert.deepEqual([...report.plan.created].sort(), ["js/new.js"]);
  assert.equal(
    report.plan.uploaded.length,
    5,
    "main.js, about.html, new.js, .htaccess, build.json only",
  );
  assert.equal(report.backup.status, "verified");
  assert.equal(report.verification.http, "passed");
  // server state: manifest of B recorded, journal complete, lock released, backup private
  assert.equal(
    JSON.parse(readFileSync(srv.statePath("current.manifest.json"), "utf8")).release,
    "rel-b",
  );
  assert.equal(JSON.parse(readFileSync(srv.statePath("journal.json"), "utf8")).status, "complete");
  assert.ok(!existsSync(srv.statePath("lock")), "lock released");
  assert.ok(
    existsSync(srv.statePath("backups/rel-b/files/.htaccess")),
    "previous .htaccess backed up",
  );
  assert.ok(existsSync(srv.statePath("backups/rel-b/files/js/old.js")), "deleted file backed up");
  // order: assets/css/js first, build.json last
  const puts = srv
    .putLog()
    .filter((l) => l.startsWith("put /home/u/site/"))
    .map((l) => l.split(" ")[1].replace(ROOT + "/", ""));
  assert.equal(puts.at(-1), "build.json");
  assert.ok(puts.indexOf("js/main.js") < puts.indexOf("about.html"));
  void a;
});

test("a repeated deployment uploads nothing", async () => {
  const { srv, a } = await withA();
  srv.clearLog();
  const report = await run(srv, a);
  assert.equal(report.status, "success");
  assert.equal(report.plan.uploaded.length, 0);
  assert.equal(srv.putLog().filter((l) => l.startsWith("put /home/u/site/")).length, 0);
});

test("dry run changes nothing on the server", async () => {
  const { srv, b, before } = await withA();
  const state = srv.stateTree();
  const report = await run(srv, b, { dryRun: true });
  assert.equal(report.status, "dry-run");
  assert.deepEqual(report.plan.deleted, ["js/old.js"]);
  restoredToA(srv, before);
  assert.deepEqual(srv.stateTree(), state);
});

// ---------------------------------------------------------------------------------------------
test("failed backup stops the deployment before anything is modified", async () => {
  const { srv, b, before } = await withA();
  srv.faults([{ op: "put", match: "\\.solidcrown-deploy/backups/", mode: "fail" }]);
  const err = await outcome(run(srv, b));
  assert.equal(err?.code, EXIT.BACKUP);
  restoredToA(srv, before);
  assert.ok(!existsSync(srv.statePath("lock")), "lock released after a refused deployment");
  assert.notEqual(
    JSON.parse(readFileSync(srv.statePath("journal.json"), "utf8")).status,
    "in-progress",
  );
  assert.equal(
    JSON.parse(readFileSync(srv.statePath("current.manifest.json"), "utf8")).release,
    "rel-a",
  );
});

test("a backup that cannot be read back is rejected", async () => {
  const { srv, b, before } = await withA();
  srv.faults([{ op: "put", match: "backups/rel-b/files/js/main\\.js", mode: "corrupt" }]);
  const err = await outcome(run(srv, b));
  assert.equal(err?.code, EXIT.BACKUP);
  restoredToA(srv, before);
});

test("interrupted upload: automatic rollback restores the exact previous state", async () => {
  const { srv, b, before } = await withA();
  srv.faults([{ op: "put", match: "^/home/u/site/", skip: 2, times: 3, mode: "fail" }]);
  const err = await outcome(run(srv, b));
  assert.equal(err?.code, EXIT.ROLLED_BACK);
  assert.equal(err.report.rollback.status, "verified");
  assert.equal(err.report.status, "rolled-back");
  restoredToA(srv, before);
  assert.equal(
    JSON.parse(readFileSync(srv.statePath("current.manifest.json"), "utf8")).release,
    "rel-a",
  );
  assert.equal(
    JSON.parse(readFileSync(srv.statePath("journal.json"), "utf8")).status,
    "rolled-back",
  );
  assert.ok(
    !existsSync(srv.path("js/new.js")),
    "file created by the failed deployment is removed again",
  );
});

test("partial deployment (half-written file): rollback restores it", async () => {
  const { srv, b, before } = await withA();
  srv.faults([
    { op: "put", match: "^/home/u/site/(js/main\\.js|about\\.html)$", times: 3, mode: "partial" },
  ]);
  const err = await outcome(run(srv, b));
  assert.equal(err?.code, EXIT.ROLLED_BACK);
  restoredToA(srv, before);
});

test("upload that arrives corrupted fails the checksum check and is rolled back", async () => {
  const { srv, b, before } = await withA();
  srv.faults([{ op: "put", match: "^/home/u/site/js/main\\.js$", times: 1, mode: "corrupt" }]);
  const err = await outcome(run(srv, b));
  assert.equal(err?.code, EXIT.VERIFY_FAILED);
  assert.equal(err.report.verification.remote, "failed");
  restoredToA(srv, before);
});

test("live verification failure: rolled back and re-verified against the previous release", async () => {
  const { srv, b, before } = await withA();
  const v = makeVerifier(srv, {
    fail: ({ manifest, mode }) => manifest?.release === "rel-b" && mode === "full",
  });
  const err = await outcome(run(srv, b, { verifyHttp: v }));
  assert.equal(err?.code, EXIT.VERIFY_FAILED);
  restoredToA(srv, before);
  const last = v.calls.at(-1);
  assert.deepEqual(
    last,
    { release: "rel-a", mode: "full", rollback: true },
    "production verified against the previous manifest after rollback",
  );
  assert.equal(err.report.rollback.verified, true);
});

test("critical route failure after cleanup: deleted files come back, created files disappear", async () => {
  const { srv, b, before } = await withA();
  const v = makeVerifier(srv, {
    fail: ({ manifest, mode, rollback }) =>
      manifest?.release === "rel-b" && mode === "routes" && !rollback,
  });
  const err = await outcome(run(srv, b, { verifyHttp: v }));
  assert.equal(err?.code, EXIT.VERIFY_FAILED);
  restoredToA(srv, before);
  assert.ok(existsSync(srv.path("js/old.js")), "obsolete file restored by the rollback");
});

// ---------------------------------------------------------------------------------------------
test("failed rollback: critical failure, deployments blocked, then recovered by the recover command", async () => {
  const { srv, b, before } = await withA();
  srv.faults([{ op: "put", match: "^/home/u/site/", skip: 2, times: null, mode: "fail" }]);
  const err = await outcome(run(srv, b));
  assert.equal(err?.code, EXIT.CRITICAL);
  assert.equal(err.report.status, "critical");
  assert.equal(
    JSON.parse(readFileSync(srv.statePath("journal.json"), "utf8")).status,
    "rollback-failed",
  );
  assert.ok(!existsSync(srv.statePath("lock")), "lock released so recovery can run");

  // The server comes back; further deployments stay blocked until recovery succeeded.
  srv.faults([]);
  const modified = srv.site();
  const blocked = await outcome(run(srv, b));
  assert.equal(blocked?.code, EXIT.CRITICAL);
  assert.deepEqual(srv.site(), modified, "a blocked deployment modifies nothing");

  const work = mkdtempSync(join(tmpdir(), "sc-w-"));
  const res = await recover({
    t: srv.transport(),
    root: ROOT,
    state: STATE,
    work,
    log: () => {},
    verifyHttp: makeVerifier(srv),
  });
  assert.equal(res.recovered, true);
  restoredToA(srv, before);
  const ok = await run(srv, b);
  assert.equal(ok.status, "success");
});

test("process killed mid-deployment: lock + journal remain; operator recovery restores production", async () => {
  const { srv, b, before } = await withA();
  const here = dirname(fileURLToPath(import.meta.url));
  const child = spawnSync(
    process.execPath,
    [join(here, "crash-run.mjs"), b.stageDir, join(b.stageDir, "..", `${b.name}.manifest`)],
    {
      env: { ...process.env, MANIFEST_TEXT: b.manifestText },
      encoding: "utf8",
    },
  );
  assert.equal(child.status, 137, child.stderr);
  assert.notDeepEqual(srv.site(), before, "production is half-deployed");
  assert.ok(existsSync(srv.statePath("lock")), "lock still held");
  assert.equal(
    JSON.parse(readFileSync(srv.statePath("journal.json"), "utf8")).status,
    "in-progress",
  );

  const locked = await outcome(run(srv, b));
  assert.equal(locked?.code, EXIT.LOCKED, "a fresh lock is respected");

  const work = mkdtempSync(join(tmpdir(), "sc-w-"));
  const t = srv.transport();
  await breakStaleLock({ t, state: STATE, work, log: () => {}, force: true });
  const res = await recover({
    t,
    root: ROOT,
    state: STATE,
    work,
    log: () => {},
    verifyHttp: makeVerifier(srv),
  });
  assert.equal(res.recovered, true);
  restoredToA(srv, before);
});

test("a stale lock (older than any possible job) is removed and the unfinished deployment is rolled back first", async () => {
  const { srv, b, before } = await withA();
  const here = dirname(fileURLToPath(import.meta.url));
  spawnSync(process.execPath, [join(here, "crash-run.mjs"), b.stageDir, "x"], {
    env: { ...process.env, MANIFEST_TEXT: b.manifestText },
  });
  writeFileSync(
    srv.statePath("lock/info.json"),
    JSON.stringify({ run: "dead", since: new Date(Date.now() - 3 * 3600e3).toISOString() }),
  );
  const report = await run(srv, b);
  assert.equal(report.status, "success");
  assert.ok(report.warnings.some((w) => /rolled back before this one/.test(w)));
  for (const [p, h] of Object.entries(b.hashes)) assert.equal(srv.site()[p], h, p);
  void before;
});

// ---------------------------------------------------------------------------------------------
test("concurrent deployments: exactly one runs, the other is refused by the production lock", async () => {
  const { srv, b, before } = await withA();
  const results = await Promise.allSettled([
    run(srv, b, { runId: "one" }),
    run(srv, b, { runId: "two" }),
  ]);
  const ok = results.filter((r) => r.status === "fulfilled");
  const refused = results.filter((r) => r.status === "rejected" && r.reason.code === EXIT.LOCKED);
  assert.equal(ok.length, 1);
  assert.equal(refused.length, 1);
  for (const [p, h] of Object.entries(b.hashes)) assert.equal(srv.site()[p], h, p);
  assert.ok(!existsSync(srv.statePath("lock")));
  void before;
});

test("a held lock refuses the deployment without touching production", async () => {
  const { srv, b, before } = await withA();
  mkdirSync(srv.statePath("lock"));
  writeFileSync(
    srv.statePath("lock/info.json"),
    JSON.stringify({ run: "other", action: "rollback", since: new Date().toISOString() }),
  );
  const err = await outcome(run(srv, b));
  assert.equal(err?.code, EXIT.LOCKED);
  assert.match(err.message, /locked by run other/);
  restoredToA(srv, before);
  assert.ok(existsSync(srv.statePath("lock")), "someone else's lock is never released by us");
});

// ---------------------------------------------------------------------------------------------
test("drift: an unexpected .htaccess change stops the deployment before any change", async () => {
  const { srv, b, before } = await withA();
  writeFileSync(srv.path(".htaccess"), "Options -Indexes\n# added by hosting panel\n");
  const edited = srv.site();
  const err = await outcome(run(srv, b));
  assert.equal(err?.code, EXIT.DRIFT);
  assert.deepEqual(srv.site(), edited);
  assert.equal(err.report.status, "blocked-drift");
  assert.deepEqual(
    err.report.drift.map((d) => d.path),
    [".htaccess"],
  );
  assert.ok(
    !JSON.stringify(err.report).includes("hosting panel"),
    "file contents are never reported",
  );
  void before;
  // Accepting the drift explicitly backs the file up first, then deploys.
  const report = await run(srv, b, { force: { drift: true } });
  assert.equal(report.status, "success");
  assert.equal(
    readFileSync(srv.statePath("backups/rel-b/files/.htaccess"), "utf8"),
    "Options -Indexes\n# added by hosting panel\n",
  );
});

test("drift: any other managed file changed on the server also blocks", async () => {
  const { srv, b } = await withA();
  writeFileSync(srv.path("css/base.css"), "/* edited on server */");
  const err = await outcome(run(srv, b));
  assert.equal(err?.code, EXIT.DRIFT);
  assert.deepEqual(
    err.report.drift.map((d) => d.path),
    ["css/base.css"],
  );
});

test("a new file that would overwrite an unknown existing file blocks", async () => {
  const { srv, b } = await withA();
  writeFileSync(srv.path("js/new.js"), "someone else's file");
  const err = await outcome(run(srv, b));
  assert.equal(err?.code, EXIT.DRIFT);
  assert.equal(err.report.drift[0].kind, "unmanaged-file-in-the-way");
});

test("first deployment on a server without a record: .htaccess must already match, others are backed up", async () => {
  const srv = makeServer();
  writeFileSync(srv.path("index.html"), "old live page");
  mkdirSync(dirname(srv.path("x")), { recursive: true });
  const a = A();
  const report = await run(srv, a);
  assert.equal(report.status, "success");
  assert.equal(report.plan.cleanup, "disabled");
  assert.equal(
    readFileSync(srv.statePath("backups/rel-a/files/index.html"), "utf8"),
    "old live page",
  );
  const srv2 = makeServer();
  writeFileSync(srv2.path(".htaccess"), "different");
  const err = await outcome(run(srv2, A()));
  assert.equal(err?.code, EXIT.DRIFT);
});

test("fallback manifest (last release) is used when the server has no record yet, enabling cleanup", async () => {
  const srv = makeServer();
  const a = A();
  await run(srv, a);
  // simulate an older pipeline: remove the server-side record
  const { unlinkSync } = await import("node:fs");
  unlinkSync(srv.statePath("current.manifest.json"));
  const report = await run(srv, B(), { fallbackManifestText: a.manifestText });
  assert.equal(report.status, "success");
  assert.match(report.previousManifest, /last release \(rel-a\)/);
  assert.deepEqual(report.plan.deleted, ["js/old.js"]);
});

// ---------------------------------------------------------------------------------------------
test("cleanup disabled when the previous manifest is invalid (nothing is deleted)", async () => {
  const { srv } = await withA();
  const bad = JSON.stringify({
    release: "evil",
    files: { "../../etc/passwd": "0".repeat(64), "js/old.js": sha256(Buffer.from("obsolete()")) },
  });
  writeFileSync(srv.statePath("current.manifest.json"), bad);
  // B changes .htaccess, which cannot be verified without a trusted record: blocked.
  const blocked = await outcome(run(srv, B()));
  assert.equal(blocked?.code, EXIT.DRIFT);
  assert.ok(existsSync(srv.path("js/old.js")));
  // A release that leaves .htaccess unchanged deploys, but never deletes anything.
  const b2 = makeRelease("rel-b2", (f) => {
    f["js/old.js"] = null;
    f["js/main.js"] = "console.warn('B2')";
  });
  const report = await run(srv, b2);
  assert.equal(report.status, "success");
  assert.equal(report.previousManifest, "invalid");
  assert.equal(report.plan.cleanup, "disabled");
  assert.ok(
    existsSync(srv.path("js/old.js")),
    "obsolete file is kept when cleanup cannot be trusted",
  );
});

test("cleanup is capped: a manifest that would delete too much is refused", async () => {
  const srv = makeServer();
  const big = makeRelease("rel-big", (f) => {
    for (let i = 0; i < 40; i++) f[`js/extra-${i}.js`] = `x${i}`;
  });
  await run(srv, big);
  const small = makeRelease("rel-small");
  const err = await outcome(run(srv, small));
  assert.equal(err?.code, EXIT.MANIFEST);
  assert.match(err.message, /refusing/);
  assert.ok(existsSync(srv.path("js/extra-0.js")));
  const report = await run(srv, small, { force: { massDelete: true } });
  assert.equal(report.plan.deleted.length, 40);
});

test("protected and unmanaged files are never deleted by cleanup (plan level)", () => {
  const hash = "a".repeat(64);
  const mk = (files) => ({ release: "x", files });
  const prevFiles = {
    ".htaccess": hash,
    "robots.txt": hash,
    "index.html": hash,
    "js/gone.js": hash,
    "js/edited.js": hash,
    "js/missing.js": hash,
  };
  const plan = computePlan({
    prev: mk(prevFiles),
    next: mk({ "build.json": hash }),
    remote: {
      ".htaccess": hash,
      "robots.txt": hash,
      "index.html": hash,
      "js/gone.js": hash,
      "js/edited.js": "b".repeat(64),
      "wp-config.php": "c".repeat(64),
    },
  });
  assert.deepEqual(plan.deletes, ["js/gone.js"]);
  assert.deepEqual(plan.keptProtected.sort(), [".htaccess", "index.html", "robots.txt"]);
  assert.deepEqual(plan.keptChanged, ["js/edited.js"]);
});

// ---------------------------------------------------------------------------------------------
test("invalid new manifests and path traversal are rejected before the server is contacted", async () => {
  const srv = makeServer();
  const good = A();
  const files = { ...good.hashes };
  const variants = {
    "../outside.html": (m) => (m.files["../outside.html"] = "a".repeat(64)),
    "a/../../b.css": (m) => (m.files["css/../../b.css"] = "a".repeat(64)),
    "/absolute.html": (m) => (m.files["/absolute.html"] = "a".repeat(64)),
    "back\\slash.html": (m) => (m.files["css\\x.css"] = "a".repeat(64)),
    "encoded %2e%2e": (m) => (m.files["css/%2e%2e/x.css"] = "a".repeat(64)),
    "non-allowlisted wp-config.php": (m) => (m.files["wp-config.php"] = "a".repeat(64)),
    "hidden file": (m) => (m.files[".env"] = "a".repeat(64)),
    "case duplicate": (m) => (m.files["About.html"] = "a".repeat(64)),
    "bad hash": (m) => (m.files["about.html"] = "xyz"),
    "missing required .htaccess": (m) => delete m.files[".htaccess"],
    "too few files": (m) => (m.files = { "index.html": files["index.html"] }),
    empty: (m) => (m.files = {}),
    "bad release name": (m) => (m.release = "../../x"),
  };
  for (const [label, edit] of Object.entries(variants)) {
    const m = { release: "rel-x", files: { ...files } };
    edit(m);
    const err = await outcome(run(srv, { ...good, manifestText: JSON.stringify(m) }));
    assert.equal(err?.code, EXIT.MANIFEST, label);
  }
  assert.equal(
    (await outcome(run(srv, { ...good, manifestText: "not json" })))?.code,
    EXIT.MANIFEST,
  );
  assert.deepEqual(srv.site(), {}, "nothing reached the server");
  assert.equal(existsSync(srv.statePath("lock")), false);
});

test("staged files must equal the manifest (tampered, missing or extra files)", async () => {
  const srv = makeServer();
  const a = A();
  writeFileSync(join(a.stageDir, "js/main.js"), "tampered");
  assert.equal((await outcome(run(srv, a)))?.code, EXIT.MANIFEST);
  const b = A();
  writeFileSync(join(b.stageDir, "extra.html"), "<html/>");
  assert.equal((await outcome(run(srv, b)))?.code, EXIT.MANIFEST);
  const c = A();
  symlinkSync("/etc/passwd", join(c.stageDir, "link.html"));
  assert.throws(() => verifyStage(c.stageDir, parseManifest(c.manifestText)), /symbolic link/);
});

test("unit: path and directory validation", () => {
  for (const ok of [
    "index.html",
    "ar/about.html",
    "en/about.html",
    "en/index.html",
    "assets/images/a/b-1.webp",
    ".htaccess",
    "css/base.css",
  ])
    assert.equal(safeRelPath(ok), ok);
  for (const bad of [
    "",
    "../x.html",
    "a//b.html",
    "./a.html",
    "a/./b.css",
    "/etc/passwd",
    "C:/x.html",
    "x.php",
    "sub/index.html",
    "css/a b.css",
    "a\u0000.html",
    "css/ß.css".replace("ß", "%41"),
  ])
    assert.throws(() => safeRelPath(bad), undefined, JSON.stringify(bad));
  assert.throws(() => cleanRemoteDir("/home/u/../root", "x"));
  assert.throws(() => cleanRemoteDir("/home/u/site; rm -rf /", "x"));
  assert.equal(cleanRemoteDir("/home/u/site/", "x"), "/home/u/site");
  // the private state directory must live outside the web root
  assert.deepEqual(resolveStateDir("/home/u/site/", undefined), {
    root: "/home/u/site",
    state: "/home/u/.solidcrown-deploy",
  });
  assert.throws(
    () => resolveStateDir("/home/u/site", "/home/u/site/state"),
    /outside the web root/,
  );
  assert.throws(() => resolveStateDir("/home/u/site", "/home/u"), /outside the web root/);
  assert.throws(() => resolveStateDir("/", undefined));
  assert.deepEqual(
    uploadOrder([
      "build.json",
      "about.html",
      "assets/a.webp",
      ".htaccess",
      "js/a.js",
      "css/a.css",
      "en/index.html",
    ]),
    [
      "assets/a.webp",
      "css/a.css",
      "js/a.js",
      ".htaccess",
      "en/index.html",
      "about.html",
      "build.json",
    ],
  );
});

test("a deployment interrupted by a signal before production changes stops cleanly", async () => {
  const { srv, b, before } = await withA();
  const err = await outcome(run(srv, b, { guard: { critical: false, interrupted: true } }));
  assert.equal(err?.code, 130);
  restoredToA(srv, before);
  assert.ok(!existsSync(srv.statePath("lock")));
});

test("manual backup stores every managed file privately and verifies it", async () => {
  const { srv, b } = await withA();
  await run(srv, b);
  const work = mkdtempSync(join(tmpdir(), "sc-w-"));
  const r = await backupAll({ t: srv.transport(), root: ROOT, state: STATE, work, log: () => {} });
  assert.match(r.id, /^manual-/);
  assert.equal(r.files, Object.keys(b.hashes).length);
  assert.ok(existsSync(srv.statePath(`backups/${r.id}/files/.htaccess`)));
});

test("no backup or state file is ever inside the web root", async () => {
  const { srv, b } = await withA();
  await run(srv, b);
  assert.ok(Object.keys(srv.site()).every((p) => !/backup|journal|lock|\.solidcrown/.test(p)));
  assert.ok(Object.keys(srv.stateTree()).length > 0);
});

test("unit: Arabic-at-root layout — en/ is allowed, ar/ is not required, missing dirs are tolerated", () => {
  assert.ok(!REQUIRED_FILES.includes("ar/index.html"));
  const dir = mkdtempSync(join(tmpdir(), "sc-collect-"));
  for (const p of [
    "index.html",
    "about.html",
    "en/index.html",
    "en/about.html",
    "css/a.css",
    ".htaccess",
    "build.json",
  ]) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), "x");
  }
  // no ar/, no js/, no assets/ → must not throw
  assert.deepEqual(collectSiteFiles(dir), [
    ".htaccess",
    "about.html",
    "build.json",
    "css/a.css",
    "en/about.html",
    "en/index.html",
    "index.html",
  ]);
});
