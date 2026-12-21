#!/usr/bin/env node
// Verify production against a release manifest (every file byte for byte + critical routes). Read-only.
//   node tools/deploy/verify.mjs <manifest.json> [https://solidcrown.online/]
import { readFileSync } from "node:fs";
import { makeVerifier } from "./http.mjs";
import { parseManifest } from "./lib.mjs";

const [file, base = "https://solidcrown.online/"] = process.argv.slice(2);
if (!file) {
  console.error("usage: node tools/deploy/verify.mjs <manifest.json> [base-url]");
  process.exit(2);
}
const manifest = parseManifest(readFileSync(file, "utf8"));
const r = await makeVerifier({ base, attempts: 2, delayMs: 5000 })({ manifest, mode: "full" });
console.log(
  r.ok
    ? `✔ ${base} matches ${manifest.release} and all critical routes work`
    : `✖ verification failed:\n  ${r.problems.join("\n  ")}`,
);
process.exit(r.ok ? 0 : 1);
