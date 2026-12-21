// tools/verify-live.mjs against controlled HTTP servers: it must fail fast, tell connectivity problems
// from integrity problems, respect its time budget and never report success for unchecked files.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";
import { makeRelease } from "./helpers.mjs";

const VERIFY = fileURLToPath(new URL("../../tools/verify-live.mjs", import.meta.url));
const rel = makeRelease("vl-a");
const dir = mkdtempSync(join(tmpdir(), "sc-vl-"));
const manifestFile = join(dir, "m.json");
writeFileSync(manifestFile, rel.manifestText);
const servers = [];
after(() => servers.forEach((s) => s.close()));

/** behaviour(path, hitCount, req, res) may handle the request and return true. Records hits per path. */
async function serve(behaviour = () => false) {
  const hits = {};
  let total = 0;
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname).slice(1);
    hits[path] = (hits[path] ?? 0) + 1;
    total++;
    if (behaviour(path, hits[path], req, res, total)) return;
    const file = path === "" ? "index.html" : path;
    if (file === ".htaccess" || !(file in rel.hashes)) return void res.writeHead(404).end("no");
    res.writeHead(200).end(readFileSync(join(rel.stageDir, file)));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  return { base: `http://127.0.0.1:${server.address().port}/`, hits, total: () => total };
}
const run = (base, ...flags) =>
  new Promise((resolve) => {
    const t0 = Date.now();
    const p = spawn(process.execPath, [VERIFY, manifestFile, base, ...flags]);
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => resolve({ code, out, ms: Date.now() - t0 }));
  });
const FILES = Object.keys(rel.hashes).filter((f) => f !== ".htaccess");
const fast = ["--delay-ms", "0", "--request-timeout-ms", "2000"];

test("healthy site: every manifest file is requested and compared, exit 0", async () => {
  const s = await serve();
  const r = await run(s.base, ...fast);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, new RegExp(`identical: ${FILES.length}/${FILES.length}`));
  for (const f of FILES) assert.ok(s.hits[f] >= 1, `${f} was checked`);
  assert.ok(s.hits[".htaccess"] >= 1, "exposure check ran");
});

test("checksum mismatch is an integrity failure (exit 1), not a connectivity failure", async () => {
  const s = await serve(
    (p, n, req, res) => p === "js/main.js" && (res.writeHead(200).end("tampered"), true),
  );
  const r = await run(s.base, ...fast);
  assert.equal(r.code, 1);
  assert.match(r.out, /stale \(1\)[\s\S]*js\/main\.js/);
  assert.doesNotMatch(r.out, /✔/);
  assert.doesNotMatch(r.out, /unavailable/);
});

test("HTTP 404 on a file is reported as missing (exit 1)", async () => {
  const s = await serve(
    (p, n, req, res) => p === "about.html" && (res.writeHead(404).end("x"), true),
  );
  const r = await run(s.base, ...fast);
  assert.equal(r.code, 1);
  assert.match(r.out, /missing \(1\)[\s\S]*about\.html/);
});

test("a file that is publicly readable but should not be (.htaccess) fails", async () => {
  const s = await serve(
    (p, n, req, res) => p === ".htaccess" && (res.writeHead(200).end("Options"), true),
  );
  const r = await run(s.base, ...fast);
  assert.equal(r.code, 1);
  assert.match(r.out, /\.htaccess is publicly readable/);
});

test("persistent HTTP 500 on one file: limited retries, reported as unavailable (exit 3), never as success", async () => {
  const s = await serve(
    (p, n, req, res) => p === "contact.html" && (res.writeHead(500).end("boom"), true),
  );
  const r = await run(s.base, ...fast, "--retries", "2");
  assert.equal(r.code, 3, r.out);
  assert.equal(s.hits["contact.html"], 3, "1 attempt + 2 retries, no more");
  assert.match(r.out, /unavailable \(1\)[\s\S]*contact\.html \(HTTP 500\)/);
  assert.doesNotMatch(r.out, /✔/);
});

test("a transient 503 is retried and then passes", async () => {
  const s = await serve(
    (p, n, req, res) => p === "css/base.css" && n === 1 && (res.writeHead(503).end("busy"), true),
  );
  const r = await run(s.base, ...fast);
  assert.equal(r.code, 0, r.out);
  assert.equal(s.hits["css/base.css"], 2);
});

test("unreachable server: preflight fails immediately, no file is checked (exit 3)", async () => {
  const r = await run("http://127.0.0.1:9/", ...fast);
  assert.equal(r.code, 3);
  assert.match(r.out, /connectivity: .* cannot be reached/);
  assert.match(r.out, /No file was checked/);
  assert.ok(r.ms < 8000, `took ${r.ms} ms`);
});

test("slow responses beyond the request timeout fail the preflight as a timeout (exit 3)", async () => {
  const s = await serve(
    (p, n, req, res) => setTimeout(() => res.writeHead(200).end("late"), 3000) && true,
  );
  const r = await run(s.base, "--request-timeout-ms", "400", "--delay-ms", "0");
  assert.equal(r.code, 3);
  assert.match(r.out, /timeout/);
  assert.ok(r.ms < 6000, `took ${r.ms} ms`);
});

test("connection that dies half-way: stops after the consecutive-failure limit (exit 3)", async () => {
  const s = await serve((p, n, req, res, total) => total > 12 && (req.socket.destroy(), true));
  const r = await run(
    s.base,
    ...fast,
    "--max-consecutive-failures",
    "4",
    "--retries",
    "0",
    "--concurrency",
    "1",
  );
  assert.equal(r.code, 3, r.out);
  assert.match(r.out, /stopped after 4 unavailable requests in a row/);
  assert.match(r.out, /not checked/);
  assert.ok(s.total() <= 12 + 4 + 2, `requests stayed bounded (${s.total()})`);
  assert.doesNotMatch(r.out, /✔/);
});

test("time budget: unchecked files are counted and the result is a failure (exit 4)", async () => {
  const s = await serve(
    (p, n, req, res) =>
      setTimeout(
        () =>
          res
            .writeHead(200)
            .end(
              readFileSync(
                join(rel.stageDir, p === "" ? "index.html" : p in rel.hashes ? p : "index.html"),
              ),
            ),
        250,
      ) && true,
  );
  const r = await run(s.base, "--budget-seconds", "2", "--concurrency", "2", "--delay-ms", "0");
  assert.equal(r.code, 4, r.out);
  assert.match(r.out, /time budget of 2 s exceeded; \d+ file\(s\) were not checked/);
  assert.doesNotMatch(r.out, /✔/);
  assert.ok(r.ms < 6000, `stopped on time (${r.ms} ms)`);
});

test("integrity problems win over connectivity problems in the exit code, and both are listed", async () => {
  const s = await serve((p, n, req, res) => {
    if (p === "js/main.js") return res.writeHead(200).end("tampered") && true;
    if (p === "contact.html") return res.writeHead(502).end("bad") && true;
    return false;
  });
  const r = await run(s.base, ...fast, "--retries", "0");
  assert.equal(r.code, 1);
  assert.match(r.out, /stale \(1\)/);
  assert.match(r.out, /unavailable \(1\)/);
});

test("an invalid manifest is a usage error (exit 2)", async () => {
  const bad = join(dir, "bad.json");
  writeFileSync(bad, "{nope");
  const code = await new Promise((res) =>
    spawn(process.execPath, [VERIFY, bad, "http://127.0.0.1:9/"]).on("close", res),
  );
  assert.equal(code, 2);
});
