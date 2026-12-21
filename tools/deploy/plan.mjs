#!/usr/bin/env node
// Read-only deployment plan from your computer: no credentials, no SFTP, no changes anywhere.
//   node tools/deploy/plan.mjs [--previous deploy/<release>.manifest.json] [--live]
// Compares the website files in this working tree with the manifest of the last release
// (what the pipeline last deployed) and, with --live, with what production serves over HTTP.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PROTECTED_FROM_DELETE, collectSiteFiles, parseManifest } from "./lib.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const argv = process.argv.slice(2);
const opt = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
const sha = (f) =>
  createHash("sha256")
    .update(readFileSync(join(ROOT, f)))
    .digest("hex");

const local = Object.fromEntries(
  collectSiteFiles(ROOT)
    .filter((f) => f !== "build.json")
    .map((f) => [f, sha(f)]),
);
let prev = null;
if (opt("--previous"))
  prev = parseManifest(readFileSync(opt("--previous"), "utf8"), { label: "previous manifest" });

const added = Object.keys(local).filter((f) => !prev || !(f in prev.files));
const changed = prev
  ? Object.keys(local).filter((f) => f in prev.files && prev.files[f] !== local[f])
  : [];
const unchanged = prev
  ? Object.keys(local).filter((f) => f in prev.files && prev.files[f] === local[f])
  : [];
const obsolete = prev
  ? Object.keys(prev.files).filter((f) => !(f in local) && f !== "build.json")
  : [];
const show = (title, list) => {
  console.log(`\n${title} (${list.length})`);
  for (const f of list.slice(0, 60)) console.log(`  ${f}`);
  if (list.length > 60) console.log(`  … +${list.length - 60} more`);
};

console.log(`Deployment plan (working tree vs ${prev ? prev.release : "no previous manifest"})`);
console.log(
  "build.json is always uploaded last. Anything on the server that is not listed in a manifest is never touched.",
);
if (prev) {
  show("New files", added);
  show("Changed files", changed);
  show(
    "Obsolete: would be DELETED from production (only files this pipeline deployed before)",
    obsolete.filter((f) => !PROTECTED_FROM_DELETE.has(f)),
  );
  const prot = obsolete.filter((f) => PROTECTED_FROM_DELETE.has(f));
  if (prot.length) show("Obsolete but protected (kept)", prot);
  console.log(`\nUnchanged: ${unchanged.length}`);
  if (changed.includes(".htaccess"))
    console.log(
      "\n! .htaccess changes in this release: the server copy will be compared and backed up first.",
    );
} else
  console.log(`\n${added.length} files; without a previous manifest nothing would be deleted.`);

if (argv.includes("--live")) {
  const base = process.env.SITE_URL || "https://solidcrown.online/";
  const stale = [];
  let i = 0;
  const worker = async () => {
    const files = Object.keys(prev ? prev.files : local).filter(
      (f) => f !== ".htaccess" && f !== "build.json",
    );
    while (i < files.length) {
      const f = files[i++];
      try {
        const r = await fetch(`${base}${f}?plan=${Date.now()}`, {
          signal: AbortSignal.timeout(25000),
          headers: { "cache-control": "no-cache" },
        });
        const h =
          r.status === 200
            ? createHash("sha256")
                .update(Buffer.from(await r.arrayBuffer()))
                .digest("hex")
            : `HTTP ${r.status}`;
        const expected = prev ? prev.files[f] : local[f];
        if (h !== expected) stale.push(`${f} (${r.status === 200 ? "differs" : h})`);
      } catch (e) {
        stale.push(`${f} (${e.message})`);
      }
      await new Promise((r) => setTimeout(r, 120));
    }
  };
  await Promise.all(Array.from({ length: 3 }, worker));
  console.log(
    stale.length
      ? `\n! Production differs from the previous release in ${stale.length} file(s):\n  ${stale.slice(0, 20).join("\n  ")}`
      : "\n✔ Production matches the previous release (drift check passes for HTTP-readable files)",
  );
}
