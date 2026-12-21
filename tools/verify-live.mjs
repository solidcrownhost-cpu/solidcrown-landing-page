// Read-only production check against a release manifest (HTTP GET only, gentle concurrency).
//   node tools/verify-live.mjs deploy/<release>.manifest.json [https://solidcrown.online/] [options]
//
// Every file in the manifest is fetched and compared byte for byte (SHA-256). The check also confirms
// that .htaccess and private folders are not publicly readable.
//
// It fails fast and never reports success for a file it could not check:
//   • connectivity preflight first: if the site does not answer, nothing else is attempted
//   • explicit request timeout, a few retries for transient errors only (network errors, timeouts, 429, 5xx)
//   • persistent connectivity failure (several requests in a row) stops the run immediately
//   • an overall time budget; files not checked when it runs out are reported, never skipped silently
//
// Options (milliseconds / seconds):
//   --budget-seconds N       overall time budget (default 300)
//   --request-timeout-ms N   per request (default 15000)
//   --retries N              extra attempts for transient errors (default 2)
//   --concurrency N          parallel requests (default 3)
//   --delay-ms N             pause after each request per worker (default 150)
//   --max-consecutive-failures N   stop after this many unavailable requests in a row (default 6)
//
// Exit codes: 0 production matches · 1 integrity problems (stale, missing, exposed) · 2 usage/invalid manifest
//             3 connectivity problems (unreachable, timeouts, server errors) · 4 time budget exceeded
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const argv = process.argv.slice(2);
const positional = [];
const num = {};
for (let i = 0; i < argv.length; i++) {
  if (argv[i].startsWith("--")) num[argv[i].slice(2)] = Number(argv[++i]);
  else positional.push(argv[i]);
}
const [manifestPath, base0 = "https://solidcrown.online/"] = positional;
const base = base0.endsWith("/") ? base0 : base0 + "/";
if (!manifestPath) {
  console.error(
    "usage: node tools/verify-live.mjs deploy/<release>.manifest.json [base-url] [--budget-seconds N] …",
  );
  process.exit(2);
}
const opt = (name, def) => (Number.isFinite(num[name]) && num[name] >= 0 ? num[name] : def);
const BUDGET_MS = opt("budget-seconds", 300) * 1000;
const REQUEST_TIMEOUT = opt("request-timeout-ms", 15000);
const RETRIES = opt("retries", 2);
const CONCURRENCY = Math.max(1, opt("concurrency", 3));
const DELAY = opt("delay-ms", 150);
const MAX_CONSECUTIVE = Math.max(1, opt("max-consecutive-failures", 6));

let release;
let files;
try {
  ({ release, files } = JSON.parse(readFileSync(manifestPath, "utf8")));
  if (!release || !files || typeof files !== "object") throw new Error("not a release manifest");
} catch (e) {
  console.error(`✖ cannot read manifest: ${e.message}`);
  process.exit(2);
}

const started = Date.now();
const deadline = started + BUDGET_MS;
const bust = Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * One URL, with limited retries for transient problems only.
 * Returns {status, body} for any definitive HTTP answer below 500 (404 and 403 are answers, not failures),
 * or {unavailable: "timeout" | "network" | "HTTP 503" | "budget"} when the server could not give an answer.
 */
async function get(path, { retries = RETRIES, timeout = REQUEST_TIMEOUT } = {}) {
  let why = "network";
  for (let attempt = 0; attempt <= retries; attempt++) {
    const left = deadline - Date.now();
    if (left <= 0) return { unavailable: "budget" };
    try {
      const res = await fetch(base + path + (path.includes("?") ? "&" : "?") + "verify=" + bust, {
        signal: AbortSignal.timeout(Math.min(timeout, left)),
        headers: { "cache-control": "no-cache" },
      });
      const body = Buffer.from(await res.arrayBuffer());
      if (res.status >= 500 || res.status === 429) why = `HTTP ${res.status}`;
      else return { status: res.status, body };
    } catch (e) {
      why =
        e?.name === "TimeoutError" || e?.name === "AbortError"
          ? "timeout"
          : `network (${e?.cause?.code ?? e?.message ?? "error"})`;
    }
    if (attempt < retries) await sleep(Math.min(400 * 2 ** attempt, 2000));
  }
  return { unavailable: why };
}

console.log(`Release ${release} vs ${base}`);

// 1. Connectivity preflight: if the site cannot be reached there is nothing to compare.
const pre = await get("", { retries: 1, timeout: Math.min(REQUEST_TIMEOUT, 10000) });
if (pre.unavailable) {
  console.log(
    `✖ connectivity: ${base} cannot be reached (${pre.unavailable}). No file was checked.`,
  );
  process.exit(pre.unavailable === "budget" ? 4 : 3);
}

// 2. Every file, byte for byte.
const entries = Object.entries(files).filter(([f]) => f !== ".htaccess");
const result = { ok: [], stale: [], missing: [], unavailable: [] };
let next = 0;
let consecutive = 0;
let stopped = null; // "connectivity" | "budget"
const worker = async () => {
  while (!stopped && next < entries.length) {
    const [file, want] = entries[next++];
    const r = await get(file);
    if (r.unavailable === "budget") {
      next--; // not checked
      stopped = "budget";
      return;
    }
    if (r.unavailable) {
      result.unavailable.push(`${file} (${r.unavailable})`);
      if (++consecutive >= MAX_CONSECUTIVE) stopped ??= "connectivity";
    } else {
      consecutive = 0;
      if (r.status === 200)
        (createHash("sha256").update(r.body).digest("hex") === want
          ? result.ok
          : result.stale
        ).push(file);
      else if (r.status === 404) result.missing.push(file);
      else result.unavailable.push(`${file} (HTTP ${r.status})`);
    }
    await sleep(DELAY);
  }
};
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
const unchecked =
  entries.length -
  result.ok.length -
  result.stale.length -
  result.missing.length -
  result.unavailable.length;

// 3. Private files must not be readable (only when the site is answering).
const exposed = [];
if (!stopped) {
  for (const p of [
    ".htaccess",
    "tests/qa.mjs",
    "i18n/ar.json",
    "tools/release.mjs",
    "package.json",
  ]) {
    const r = await get(p, { retries: 1 });
    if (r.unavailable) result.unavailable.push(`${p} (${r.unavailable})`);
    else if (r.status === 200) exposed.push(`${p} is publicly readable (${r.status})`);
  }
}

console.log(`  identical: ${result.ok.length}/${entries.length}`);
for (const k of ["stale", "missing"])
  if (result[k].length)
    console.log(`  ${k} (${result[k].length}):\n    ` + result[k].join("\n    "));
if (result.unavailable.length)
  console.log(
    `  unavailable (${result.unavailable.length}) [connectivity, not an integrity result]:\n    ` +
      result.unavailable.slice(0, 15).join("\n    "),
  );
if (exposed.length) console.log("  exposure:\n    " + exposed.join("\n    "));
if (stopped === "connectivity")
  console.log(
    `✖ connectivity: stopped after ${MAX_CONSECUTIVE} unavailable requests in a row; ${unchecked} file(s) were not checked`,
  );
if (stopped === "budget")
  console.log(
    `✖ time budget of ${Math.round(BUDGET_MS / 1000)} s exceeded; ${unchecked} file(s) were not checked`,
  );

const integrity = result.stale.length + result.missing.length + exposed.length;
if (integrity) {
  console.log(`✖ ${integrity} integrity problem(s)`);
  process.exit(1);
}
if (stopped === "budget") process.exit(4);
if (stopped === "connectivity" || result.unavailable.length || unchecked > 0) {
  console.log(
    `✖ verification incomplete: ${result.unavailable.length} unavailable, ${unchecked} unchecked`,
  );
  process.exit(3);
}
console.log(
  `✔ Production matches the release (${Math.round((Date.now() - started) / 100) / 10} s)`,
);
