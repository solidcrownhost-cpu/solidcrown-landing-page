// Test fixtures: fake releases, a simulated SFTP server and a verifier that reads that server.
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deploy } from "../../tools/deploy/engine.mjs";
import { sha256 } from "../../tools/deploy/lib.mjs";
import { Sftp } from "../../tools/deploy/sftp.mjs";

export const FAKE_BIN = fileURLToPath(new URL("./fake-sftp.mjs", import.meta.url));
export const ROOT = "/home/u/site";
export const STATE = "/home/u/.solidcrown-deploy";
const tmp = mkdtempSync(join(tmpdir(), "sc-deploy-tests-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
let n = 0;

/** Base website: 70 allowlisted files. `mutate(files)` edits the map before it is written. */
export function makeRelease(name, mutate = () => {}) {
  const files = {};
  for (const p of [
    "index.html",
    "about.html",
    "divisions.html",
    "contact.html",
    "404.html",
    "ar/index.html",
    "ar/about.html",
    "ar/contact.html",
  ])
    files[p] = `<html>${p} v1</html>`;
  files["css/base.css"] = "body{}";
  files["css/sections.css"] = ".a{}";
  files["js/main.js"] = "console.warn(1)";
  files["js/components.js"] = "console.warn(2)";
  files[".htaccess"] = "Options -Indexes\n";
  files["robots.txt"] = "User-agent: *\n";
  files["sitemap.xml"] = "<urlset/>";
  files["site.webmanifest"] = "{}";
  files["favicon.ico"] = "ico";
  for (let i = 0; i < 50; i++)
    files[`assets/images/img-${String(i).padStart(2, "0")}.webp`] = `image-${i}`;
  mutate(files);
  files["build.json"] = JSON.stringify({ release: name });
  const stageDir = join(tmp, `stage-${name}-${++n}`);
  for (const [p, c] of Object.entries(files)) {
    if (c === null) continue;
    mkdirSync(dirname(join(stageDir, p)), { recursive: true });
    writeFileSync(join(stageDir, p), c);
  }
  const hashes = Object.fromEntries(
    Object.entries(files)
      .filter(([, c]) => c !== null)
      .map(([p, c]) => [p, sha256(Buffer.from(c))]),
  );
  return {
    name,
    stageDir,
    hashes,
    files,
    manifestText: JSON.stringify({ release: name, files: hashes }),
  };
}

/** Fresh simulated server (own directory + counters). */
export function makeServer() {
  const dir = mkdtempSync(join(tmp, "srv-"));
  const state = mkdtempSync(join(tmp, "fakestate-"));
  mkdirSync(join(dir, ROOT), { recursive: true });
  const srv = {
    dir,
    state,
    faults(list) {
      process.env.FAKE_FAULTS = JSON.stringify(list);
    },
    site: () => treeHashes(join(dir, ROOT)),
    stateTree: () => (existsSync(join(dir, STATE)) ? treeHashes(join(dir, STATE)) : {}),
    path: (p) => join(dir, ROOT, p),
    statePath: (p) => join(dir, STATE, p),
    putLog: () =>
      existsSync(join(state, "ops.log"))
        ? readFileSync(join(state, "ops.log"), "utf8").split("\n").filter(Boolean)
        : [],
    clearLog: () => rmSync(join(state, "ops.log"), { force: true }),
    activate() {
      process.env.FAKE_ROOT = dir;
      process.env.FAKE_STATE = state;
      process.env.FAKE_FAULTS = "[]";
      rmSync(join(state, "counters.json"), { force: true });
    },
    transport: () =>
      new Sftp({
        host: "h",
        port: 1,
        user: "u",
        keyFile: "k",
        knownHostsFile: "kh",
        bin: FAKE_BIN,
        retryDelayMs: 0,
      }),
  };
  srv.activate();
  return srv;
}

export function treeHashes(dir, base = dir) {
  const out = {};
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) Object.assign(out, treeHashes(full, base));
    else out[full.slice(base.length + 1)] = sha256(readFileSync(full));
  }
  return out;
}

/** Stand-in for HTTP verification: reads the simulated server like a browser would. */
export function makeVerifier(srv, { fail = () => false } = {}) {
  const calls = [];
  const fn = async (args) => {
    const { manifest, mode } = args;
    calls.push({ release: manifest?.release ?? null, mode, rollback: Boolean(args.rollback) });
    if (fail(args)) return { ok: false, problems: ["injected failure"] };
    const problems = [];
    if (!existsSync(srv.path("index.html"))) problems.push("/ → 404");
    if (manifest && mode === "full") {
      for (const [f, h] of Object.entries(manifest.files)) {
        if (f === ".htaccess") continue;
        if (!existsSync(srv.path(f)) || sha256(readFileSync(srv.path(f))) !== h)
          problems.push(`${f} differs`);
      }
    }
    return { ok: problems.length === 0, problems };
  };
  fn.calls = calls;
  return fn;
}

export async function run(srv, rel, extra = {}) {
  srv.activate_if_needed?.();
  const work = mkdtempSync(join(tmp, "work-"));
  return deploy({
    t: srv.transport(),
    root: ROOT,
    state: STATE,
    work,
    stageDir: rel.stageDir,
    manifestText: rel.manifestText,
    verifyHttp: extra.verifyHttp ?? makeVerifier(srv),
    log: () => {},
    runId: extra.runId ?? "test-run",
    ...extra,
  });
}

/** Runs a deploy and returns the thrown error (or null). */
export const outcome = async (p) =>
  p.then(
    () => null,
    (e) => e,
  );
export const makeReadonly = (file) => chmodSync(file, 0o444);
