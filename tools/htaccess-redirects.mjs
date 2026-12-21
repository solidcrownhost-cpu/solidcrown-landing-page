// Reads the unconditional 301 rules from .htaccess so that the local server and the tests
// apply exactly the redirects production applies (one source of truth).
// Only simple `RewriteRule <regex> <absolute https URL> [..R=301..]` lines without a RewriteCond
// are used; host/HTTPS rules (conditional) are production-only.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const HTACCESS = resolve(import.meta.dirname, "..", ".htaccess");
const ORIGIN = "https://solidcrown.online";

export function parseRedirects(text = readFileSync(HTACCESS, "utf8")) {
  const rules = [];
  let conditional = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("RewriteCond")) {
      conditional = true;
      continue;
    }
    const m = line.match(/^RewriteRule\s+(\S+)\s+(\S+)\s+\[([^\]]*)\]/);
    if (!m) {
      if (line && !line.startsWith("#")) conditional = false;
      continue;
    }
    const [, pattern, target, flags] = m;
    const skip = conditional || !/R=301/.test(flags) || !target.startsWith(ORIGIN);
    conditional = false;
    if (!skip) rules.push({ re: new RegExp(pattern), target: target.slice(ORIGIN.length) });
  }
  return rules;
}

/** Returns the redirect target path (e.g. "/about.html") for a request path, or null. */
export function redirectFor(pathname, rules = parseRedirects()) {
  const rel = pathname.replace(/^\/+/, "");
  for (const { re, target } of rules) {
    const m = rel.match(re);
    if (m) return target.replace(/\$(\d)/g, (_, n) => m[Number(n)] ?? "");
  }
  return null;
}
