// The HTTP verifier against a local static server (a stand-in for production).
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { checkRoutes, makeVerifier, verificationBudgetSeconds } from "../../tools/deploy/http.mjs";
import { parseManifest } from "../../tools/deploy/lib.mjs";
import { makeRelease } from "./helpers.mjs";

const rel = makeRelease("http-a");
const manifest = parseManifest(rel.manifestText);
let server;
let base;
let tamper = null;
let hidePage = null;

before(async () => {
  server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname).slice(1) || "index.html";
    const file = path.endsWith("/") ? path + "index.html" : path;
    if (hidePage === file || file === ".htaccess" || !(file in rel.hashes)) {
      res.writeHead(file === ".htaccess" ? 403 : 404).end("no");
    } else
      res.writeHead(200).end(tamper === file ? "tampered" : readFileSync(join(rel.stageDir, file)));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}/`;
});
after(() => server.close());

test("a correct site passes the full verification", async () => {
  const v = await makeVerifier({ base, attempts: 1 })({ manifest, mode: "full" });
  assert.deepEqual(v, { ok: true, kind: null, problems: [] });
});

test("a changed file is detected byte for byte", async () => {
  tamper = "js/main.js";
  const v = await makeVerifier({ base, attempts: 1, delayMs: 1 })({ manifest, mode: "full" });
  tamper = null;
  assert.equal(v.ok, false);
  assert.match(v.problems.join("\n"), /js\/main\.js|stale/);
});

test("a critical route that fails is reported (and /.htaccess must not be readable)", async () => {
  hidePage = "about.html";
  const r = await checkRoutes(base, { manifest, release: "http-a" });
  hidePage = null;
  assert.equal(r.ok, false);
  assert.match(r.problems.join("\n"), /\/about\.html → 404/);
});

test("the release marker in build.json must match", async () => {
  const r = await checkRoutes(base, { manifest, release: "another-release" });
  assert.match(r.problems.join("\n"), /another release/);
});

test("an unreachable site fails fast instead of checking every file", async () => {
  const t0 = Date.now();
  const v = await makeVerifier({ base: "http://127.0.0.1:9/", attempts: 1 })({
    manifest,
    mode: "full",
  });
  assert.equal(v.ok, false);
  assert.match(v.problems[0], /unreachable/);
  assert.equal(v.kind, "connectivity");
  assert.ok(Date.now() - t0 < 10000);
});

test("the verification deadline leaves time for a rollback", async () => {
  const t0 = Date.now();
  const v = await makeVerifier({
    base: "http://127.0.0.1:9/",
    attempts: 3,
    delayMs: 30000,
    deadline: Date.now() + 1000,
  })({ manifest, mode: "routes" });
  assert.equal(v.ok, false);
  assert.ok(Date.now() - t0 < 8000, "no long waits once the deadline is near");
});

test("forward verification always leaves time for a rollback; rollback verification has its own budget", () => {
  const now = 1_000_000;
  const at = (sec) => now + sec * 1000;
  assert.equal(verificationBudgetSeconds({ deadline: at(1080), now }), 600, "capped");
  assert.equal(
    verificationBudgetSeconds({ deadline: at(400), now }),
    100,
    "400 s left → 100 s for verification, 300 s reserved",
  );
  assert.ok(
    verificationBudgetSeconds({ deadline: at(310), now }) < 30,
    "almost nothing left → verification is refused",
  );
  assert.equal(
    verificationBudgetSeconds({ deadline: at(10), now, rollback: true }),
    300,
    "rollback verification is never starved",
  );
  assert.equal(verificationBudgetSeconds({ now }), 300, "no deadline → default budget");
});

test("an exhausted budget is reported as such, without contacting the site", async () => {
  const v = await makeVerifier({
    base: "http://127.0.0.1:9/",
    attempts: 1,
    deadline: Date.now() + 1000,
  })({ manifest, mode: "full" });
  assert.equal(v.ok, false);
  assert.equal(v.kind, "budget");
});
