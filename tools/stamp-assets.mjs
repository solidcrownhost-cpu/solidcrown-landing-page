// Cache-busting: append ?v=<content hash> to every local CSS/JS URL in the English
// HTML sources (generated pages inherit the stamps when tools/build-i18n.mjs runs next).
// CSS/JS are cached for 7 days by .htaccess, so each release must change these URLs.
//   node tools/stamp-assets.mjs           rewrite stamps
//   node tools/stamp-assets.mjs --check   fail if any stamp is missing or stale (also checks the generated pages)
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const check = process.argv.includes("--check");
const hashes = new Map();
const hashOf = (rel) => {
  if (!hashes.has(rel))
    hashes.set(
      rel,
      createHash("sha256")
        .update(readFileSync(join(ROOT, rel)))
        .digest("hex")
        .slice(0, 10),
    );
  return hashes.get(rel);
};
const REF = /\b(href|src)="((?:\.\.\/)?)((?:css|js)\/[\w.-]+\.(?:css|js))(?:\?v=([\w-]+))?"/g;

// Sources are stamped; generated pages (root = Arabic, en/ = English) are only checked
// (they inherit the stamps when tools/build-i18n.mjs runs next). 404.html is hand-written.
const listHtml = (dir) =>
  readdirSync(join(ROOT, dir))
    .filter((f) => f.endsWith(".html"))
    .map((f) => (dir ? dir + "/" + f : f));
const pages = [
  ...listHtml("src/pages"),
  "404.html",
  ...(check ? [...listHtml(""), ...listHtml("en")].filter((f) => f !== "404.html") : []),
];
const problems = [];
let changed = 0;
for (const page of pages) {
  const src = readFileSync(join(ROOT, page), "utf8");
  const out = src.replace(REF, (m, attr, up, rel, v) => {
    const want = hashOf(rel);
    if (v !== want)
      problems.push(`${page}: ${rel} has ${v ? "v=" + v : "no version"}, expected v=${want}`);
    return `${attr}="${up}${rel}?v=${want}"`;
  });
  if (!check && out !== src) {
    writeFileSync(join(ROOT, page), out);
    changed++;
  }
}
if (check) {
  if (problems.length) {
    console.error(
      "✖ Stale asset versions (run: npm run stamp && npm run i18n):\n  " + problems.join("\n  "),
    );
    process.exit(1);
  }
  console.log(`✔ Asset versions current on ${pages.length} pages (${hashes.size} CSS/JS files)`);
} else console.log(`✔ Stamped ${hashes.size} CSS/JS files; ${changed} page(s) updated`);
