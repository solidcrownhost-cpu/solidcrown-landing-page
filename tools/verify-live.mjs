// Read-only production check against a release manifest (HTTP GET only, gentle concurrency).
//   node tools/verify-live.mjs deploy/<release>.manifest.json [https://solidcrown.online/]
// Reports files that are missing, stale (hash differs) or unreachable, and checks that
// .htaccess and private folders are not publicly readable.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const [manifestPath, base = "https://solidcrown.online/"] = process.argv.slice(2);
if (!manifestPath) {
  console.error("usage: node tools/verify-live.mjs deploy/<release>.manifest.json [base-url]");
  process.exit(1);
}
const { release, files } = JSON.parse(readFileSync(manifestPath, "utf8"));
const bust = Date.now();
const get = async (path, tries = 3) => {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(base + path + (path.includes("?") ? "&" : "?") + "verify=" + bust, {
        signal: AbortSignal.timeout(25000),
        headers: { "cache-control": "no-cache" },
      });
      return { status: res.status, body: Buffer.from(await res.arrayBuffer()) };
    } catch (e) {
      if (i >= tries) return { status: 0, error: e.message };
      await new Promise((r) => setTimeout(r, 1500 * i));
    }
  }
};

const entries = Object.entries(files).filter(([f]) => f !== ".htaccess");
const result = { ok: [], stale: [], missing: [], error: [] };
let next = 0;
const worker = async () => {
  while (next < entries.length) {
    const [file, want] = entries[next++];
    const r = await get(file);
    if (r.status === 200) {
      const got = createHash("sha256").update(r.body).digest("hex");
      (got === want ? result.ok : result.stale).push(file);
    } else if (r.status === 404) result.missing.push(file);
    else result.error.push(`${file} (${r.status || r.error})`);
    await new Promise((res) => setTimeout(res, 150)); // be polite to shared hosting
  }
};
await Promise.all(Array.from({ length: 3 }, worker));

const guard = [];
for (const p of [
  ".htaccess",
  "tests/qa.mjs",
  "i18n/ar.json",
  "tools/release.mjs",
  "package.json",
]) {
  const r = await get(p);
  if (r.status === 200) guard.push(`${p} is publicly readable (${r.status})`);
}

console.log(`Release ${release} vs ${base}`);
console.log(`  identical: ${result.ok.length}/${entries.length}`);
for (const k of ["stale", "missing", "error"])
  if (result[k].length)
    console.log(`  ${k} (${result[k].length}):\n    ` + result[k].join("\n    "));
if (guard.length) console.log("  exposure:\n    " + guard.join("\n    "));
const bad = result.stale.length + result.missing.length + result.error.length + guard.length;
console.log(bad ? `✖ ${bad} problem(s)` : "✔ Production matches the release");
process.exit(bad ? 1 : 0);
