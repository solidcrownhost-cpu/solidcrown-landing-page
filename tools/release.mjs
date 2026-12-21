// Reproducible release: verify the tested source, then package exactly the public files.
//   node tools/release.mjs <version>        e.g. v3  →  deploy/solidcrown-online-deploy-<date>-v3.zip
//   CI uses unique versions: ci-<run number>-<short commit>, e.g. ci-42-1a2b3c4
// Writes alongside the ZIP: <zip>.manifest.json (SHA-256 per file) and <zip>.sha256.
// Refuses to build when asset stamps, translations, lint or formatting are not clean.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const version = process.argv[2];
if (!/^(v\d+|ci-\d+-[0-9a-f]{7,40})$/.test(version || "")) {
  console.error("usage: node tools/release.mjs v<N> | ci-<run>-<commit>");
  process.exit(1);
}
const run = (cmd, args) => execFileSync(cmd, args, { cwd: ROOT, stdio: "inherit" });

// 1. Source must be clean and stamped.
run("node", ["tools/stamp-assets.mjs", "--check"]);
run("npm", ["run", "--silent", "check"]);

// 2. Public files only (allowlist).
const TOP = [
  "favicon.ico",
  "robots.txt",
  "sitemap.xml",
  "site.webmanifest",
  ".htaccess",
  "build.json",
];
const DIRS = ["ar", "css", "js", "assets"];
const walk = (dir) =>
  readdirSync(join(ROOT, dir)).flatMap((f) => {
    const rel = join(dir, f);
    if (f === ".DS_Store") return [];
    return statSync(join(ROOT, rel)).isDirectory() ? walk(rel) : [rel];
  });

const date = new Date().toISOString().slice(0, 10);
const name = `solidcrown-online-deploy-${date}-${version}`;
const zip = join(ROOT, "deploy", name + ".zip");
// Releases are immutable: never overwrite an existing package.
for (const ext of [".zip", ".manifest.json", ".sha256"]) {
  if (existsSync(zip.replace(/\.zip$/, ext))) {
    console.error(
      `✖ ${name}${ext} already exists. Choose the next version (releases are immutable).`,
    );
    process.exit(1);
  }
}
const sha = (rel) =>
  createHash("sha256")
    .update(readFileSync(join(ROOT, rel)))
    .digest("hex");

// build.json lets anyone check which release is live: https://solidcrown.online/build.json
const files0 = [
  ...readdirSync(ROOT).filter((f) => f.endsWith(".html")),
  ...DIRS.flatMap(walk),
].sort();
writeFileSync(
  join(ROOT, "build.json"),
  JSON.stringify(
    {
      release: name,
      built: new Date().toISOString(),
      ...(process.env.GITHUB_SHA ? { commit: process.env.GITHUB_SHA } : {}),
      css: Object.fromEntries(
        files0.filter((f) => /^(css|js)\//.test(f)).map((f) => [f, sha(f).slice(0, 10)]),
      ),
    },
    null,
    2,
  ) + "\n",
);
const files = [...files0, ...TOP.filter((f) => existsSync(join(ROOT, f)))].sort();

// 3. Zip + manifest.

execFileSync("zip", ["-q", "-X", relative(ROOT, zip), ...files], { cwd: ROOT });
const manifest = { release: name, files: Object.fromEntries(files.map((f) => [f, sha(f)])) };
writeFileSync(zip.replace(/\.zip$/, ".manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
const zipSha = createHash("sha256").update(readFileSync(zip)).digest("hex");
writeFileSync(zip.replace(/\.zip$/, ".sha256"), `${zipSha}  ${name}.zip\n`);
console.log(`✔ ${relative(ROOT, zip)}: ${files.length} files\n  SHA-256 ${zipSha}`);
