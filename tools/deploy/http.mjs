// Production verification over HTTP(S), read-only: every file against a manifest (via the existing
// tools/verify-live.mjs) plus the routes that must always work.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sleep } from "./lib.mjs";

const VERIFY_LIVE = fileURLToPath(new URL("../verify-live.mjs", import.meta.url));

const get = async (url, opts = {}) => {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(25000),
      headers: { "cache-control": "no-cache" },
      redirect: "manual",
      ...opts,
    });
    return {
      status: res.status,
      location: res.headers.get("location") ?? "",
      text: opts.method === "HEAD" ? "" : await res.text(),
    };
  } catch (e) {
    return { status: 0, error: e.message, text: "", location: "" };
  }
};

/** Route for a manifest HTML file: index.html → /, en/index.html → /en/, about.html → /about.html */
export const routeOf = (file) => "/" + file.replace(/(^|\/)index\.html$/, "$1");

/** Critical routes derived from the release itself, plus negative checks and the release marker. */
const stamp0 = () => `?route-probe=${Date.now()}`;

export async function checkRoutes(base, { manifest, release } = {}) {
  const problems = [];
  const root = base.endsWith("/") ? base : base + "/";
  const probe = await get(root + stamp0());
  if (probe.status === 0) return { ok: false, problems: [`site unreachable: ${probe.error}`] };
  const pages = manifest
    ? Object.keys(manifest.files).filter((f) => f.endsWith(".html") && f !== "404.html")
    : ["index.html"];
  const stamp = `?route-check=${Date.now()}`;
  let next = 0;
  const worker = async () => {
    while (next < pages.length) {
      const f = pages[next++];
      const r = await get(root + routeOf(f).slice(1) + stamp);
      if (r.status !== 200) problems.push(`${routeOf(f)} → ${r.status || r.error}`);
      await sleep(100);
    }
  };
  await Promise.all(Array.from({ length: 3 }, worker));

  const missing = await get(`${root}__route-check-${Date.now()}-missing`);
  if (missing.status !== 404)
    problems.push(`unknown URL should be 404, got ${missing.status || missing.error}`);
  for (const secret of [".htaccess", "package.json", "tests/qa.mjs", "tools/release.mjs"]) {
    const r = await get(`${root}${secret}${stamp}`);
    if (r.status === 200) problems.push(`${secret} is publicly readable`);
  }
  if (release) {
    const r = await get(`${root}build.json${stamp}`);
    try {
      if (JSON.parse(r.text).release !== release)
        problems.push(`build.json shows another release than ${release}`);
    } catch {
      problems.push("build.json unreadable");
    }
  }
  if (root.startsWith("https://")) {
    const r = await get(root.replace("https://", "http://"));
    if (![301, 302, 307, 308].includes(r.status) || !r.location.startsWith("https://"))
      problems.push(`http:// does not redirect to https (${r.status || r.error})`);
  }
  return { ok: problems.length === 0, problems };
}

const runVerifyLive = (manifestFile, base, budgetSeconds) =>
  new Promise((resolve) => {
    const p = spawn(
      process.execPath,
      [VERIFY_LIVE, manifestFile, base, "--budget-seconds", String(budgetSeconds)],
      {
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => resolve({ code, out }));
  });

/**
 * Seconds one verification may take. Forward verification must always leave `reserve` seconds of the
 * deployment's time for a rollback (and its verification); after a rollback the fixed budget applies.
 */
export const verificationBudgetSeconds = ({
  deadline,
  rollback,
  reserve = 300,
  now = Date.now(),
}) => (rollback || !deadline ? 300 : Math.min(600, (deadline - now) / 1000 - reserve));

/** verify-live exit code → what kind of problem it is. */
const KIND = { 1: "integrity", 3: "connectivity", 4: "budget" };

/**
 * Returns the verifier used by the engine:
 *   ({manifest, mode: "full"|"routes"}) → {ok, problems[]}
 * "full" = every file byte-for-byte (verify-live) + routes; "routes" = routes only. Retried because
 * shared hosting needs a moment to serve fresh files.
 */
export function makeVerifier({
  base,
  attempts = 3,
  delayMs = 15000,
  deadline = null,
  rollbackReserveSec = 300,
}) {
  return async ({ manifest, mode, rollback }) => {
    let problems = [];
    let kind = null;
    for (let i = 1; i <= attempts; i++) {
      problems = [];
      kind = null;
      // Time left for this check. Forward verification always leaves `rollbackReserveSec` for a rollback;
      // verification after a rollback has its own fixed budget.
      const budget = verificationBudgetSeconds({ deadline, rollback, reserve: rollbackReserveSec });
      if (budget < 30) {
        return {
          ok: false,
          kind: "budget",
          problems: [
            "verification time budget exhausted (the remaining time is reserved for a rollback)",
          ],
        };
      }
      // Cheap, fast check first: if the site does not answer at all, the slow per-file check is pointless.
      const routes = await checkRoutes(base, { manifest, release: manifest?.release });
      problems.push(...routes.problems);
      if (routes.problems.some((p) => /unreachable/.test(p))) kind = "connectivity";
      else if (routes.problems.length) kind = "integrity";
      if (!problems.length && mode === "full" && manifest) {
        const dir = mkdtempSync(join(tmpdir(), "sc-verify-"));
        try {
          const f = join(dir, "manifest.json");
          writeFileSync(f, JSON.stringify(manifest));
          const r = await runVerifyLive(f, base, Math.floor(budget));
          if (r.code !== 0) {
            kind = KIND[r.code] ?? "integrity";
            problems.push(
              ...r.out
                .split("\n")
                .filter((l) =>
                  /stale|missing|unavailable|connectivity|budget|exposure|✖|\(\d+\)/i.test(l),
                )
                .map((l) => l.trim())
                .slice(0, 8),
              `verify-live exit ${r.code} (${kind})`,
            );
          }
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      }
      if (!problems.length) return { ok: true, kind: null, problems: [] };
      // Persistent connectivity problems and an exhausted budget stop quickly (one short re-check for a
      // momentary blip); integrity problems may be propagation delays and are retried with growing waits.
      if (kind === "budget") break;
      const maxAttempts = kind === "connectivity" ? Math.min(attempts, 2) : attempts;
      const wait = kind === "connectivity" ? Math.min(delayMs, 5000) : delayMs * i;
      if (
        i >= maxAttempts ||
        (deadline && !rollback && Date.now() + wait + 60000 + rollbackReserveSec * 1000 > deadline)
      )
        break;
      await sleep(wait);
    }
    return { ok: false, kind, problems };
  };
}
