// Shared helpers for the deployment engine: path safety, manifests, hashing, reports.
// Node built-ins only. Nothing here talks to the network.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** Exit codes shared by the CLI, scripts and the workflow. */
export const EXIT = Object.freeze({
  OK: 0,
  CONFIG: 10, // missing/invalid configuration
  MANIFEST: 20, // invalid new manifest, unsafe path, staged files differ from manifest
  DRIFT: 30, // unexpected change on production, nothing was modified
  BACKUP: 40, // backup could not be created or verified, nothing was modified
  ROLLED_BACK: 50, // deployment failed, production restored and verified
  VERIFY_FAILED: 60, // verification failed, production restored and verified
  CRITICAL: 70, // rollback failed: production may be inconsistent, further changes blocked
  LOCKED: 80, // another deployment or rollback is running
});

export class DeployError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.code = code;
    Object.assign(this, extra);
  }
}

// --- Paths ----------------------------------------------------------------------------------

/** Files the pipeline may ever write or delete. Everything else on the server is never touched. */
export const ALLOWED_PATH =
  /^(?:[a-z0-9-]+\.html|(?:ar|en)\/[a-z0-9-]+\.html|(?:css|js)\/[a-z0-9.-]+\.(?:css|js)|assets\/[A-Za-z0-9._/-]+|favicon\.ico|robots\.txt|sitemap\.xml|site\.webmanifest|\.htaccess|build\.json)$/;

/** Never deleted by cleanup, even when a (forged or stale) manifest says they are obsolete. */
export const PROTECTED_FROM_DELETE = new Set([
  ".htaccess",
  "build.json",
  "index.html",
  "404.html",
  "en/index.html",
  "robots.txt",
  "sitemap.xml",
  "site.webmanifest",
  "favicon.ico",
]);
/** A manifest must contain these, otherwise it is not a website release. */
export const REQUIRED_FILES = ["index.html", "404.html", ".htaccess", "build.json"];

/** Returns the safe, normalized relative path or throws. Rejects traversal and look-alikes. */
export function safeRelPath(p) {
  if (typeof p !== "string" || p.length === 0 || p.length > 200) throw new Error("bad path length");
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(p)) throw new Error("control or backslash character");
  if (p !== p.normalize("NFC")) throw new Error("non-normalized unicode");
  if (p.startsWith("/") || p.startsWith("~") || /^[A-Za-z]:/.test(p))
    throw new Error("absolute path");
  if (/%[0-9a-f]{2}/i.test(p)) throw new Error("percent-encoded path");
  const parts = p.split("/");
  if (parts.some((s) => s === "" || s === "." || s === ".." || s !== s.trim()))
    throw new Error("empty, dot or padded segment");
  if (!ALLOWED_PATH.test(p)) throw new Error("not an allowlisted website file");
  return p;
}

/** Remote root / state dir: absolute or relative, but never traversal. Trailing slashes removed. */
export function cleanRemoteDir(p, what) {
  if (typeof p !== "string" || !p.trim()) throw new DeployError(EXIT.CONFIG, `${what} is not set`);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\"'`$;&|<>*?\s]/.test(p))
    throw new DeployError(EXIT.CONFIG, `${what} contains unsupported characters`);
  const trimmed = p.length > 1 ? p.replace(/\/+$/, "") : p;
  if (trimmed.split("/").some((s) => s === ".."))
    throw new DeployError(EXIT.CONFIG, `${what} must not contain ".."`);
  return trimmed;
}

const dirname = (p) =>
  p.lastIndexOf("/") <= 0 ? (p.startsWith("/") ? "/" : ".") : p.slice(0, p.lastIndexOf("/"));
export const joinRemote = (root, rel) =>
  root === "." ? rel : root === "/" ? "/" + rel : `${root}/${rel}`;

/**
 * Private state directory (backups, previous manifest, journal, lock). It must live OUTSIDE the
 * web root so nothing in it can ever be served.
 */
export function resolveStateDir(remoteRoot, explicit) {
  const root = cleanRemoteDir(remoteRoot, "SFTP_REMOTE_PATH");
  if (root === "/" || root === ".")
    throw new DeployError(EXIT.CONFIG, "SFTP_REMOTE_PATH must be the site directory");
  const state = explicit?.trim()
    ? cleanRemoteDir(explicit, "SFTP_STATE_PATH")
    : joinRemote(dirname(root), ".solidcrown-deploy");
  const inside = (a, b) => a === b || a.startsWith(b + "/");
  if (inside(state, root) || inside(root, state))
    throw new DeployError(EXIT.CONFIG, "the private state directory must be outside the web root");
  return { root, state };
}

// --- Hashing / manifests ----------------------------------------------------------------------

export const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
export const sha256File = (file) => sha256(readFileSync(file));

/** Parses and validates a release manifest. Throws a descriptive Error when anything is wrong. */
export function parseManifest(text, { label = "manifest" } = {}) {
  let m;
  try {
    m = JSON.parse(text);
  } catch {
    throw new Error(`${label}: not valid JSON`);
  }
  if (!m || typeof m !== "object" || Array.isArray(m)) throw new Error(`${label}: not an object`);
  if (typeof m.release !== "string" || !/^[A-Za-z0-9._-]{3,120}$/.test(m.release))
    throw new Error(`${label}: invalid release name`);
  if (!m.files || typeof m.files !== "object" || Array.isArray(m.files))
    throw new Error(`${label}: "files" missing`);
  const seen = new Set();
  const files = {};
  for (const [path, hash] of Object.entries(m.files)) {
    try {
      safeRelPath(path);
    } catch (e) {
      throw new Error(`${label}: unsafe path ${JSON.stringify(path).slice(0, 80)} (${e.message})`, {
        cause: e,
      });
    }
    if (typeof hash !== "string" || !/^[0-9a-f]{64}$/.test(hash))
      throw new Error(`${label}: invalid SHA-256 for ${path}`);
    const lower = path.toLowerCase();
    if (seen.has(lower)) throw new Error(`${label}: duplicate path (case-insensitive) ${path}`);
    seen.add(lower);
    files[path] = hash;
  }
  const n = Object.keys(files).length;
  if (n < 50 || n > 5000) throw new Error(`${label}: implausible file count (${n})`);
  for (const f of REQUIRED_FILES)
    if (!(f in files)) throw new Error(`${label}: required file missing (${f})`);
  return { release: m.release, files };
}

/** Walks a staged release directory; rejects symlinks and special files. Returns sorted relative paths. */
export function walkStage(dir) {
  const out = [];
  const walk = (rel) => {
    for (const name of readdirSync(join(dir, rel)).sort()) {
      const r = rel ? `${rel}/${name}` : name;
      const st = lstatSync(join(dir, r));
      if (st.isSymbolicLink()) throw new Error(`symbolic link in release: ${r}`);
      if (st.isDirectory()) walk(r);
      else if (st.isFile()) out.push(r);
      else throw new Error(`unsupported file type in release: ${r}`);
    }
  };
  walk("");
  return out;
}

/** Staged release must equal the manifest exactly (paths + hashes). Returns the manifest files map. */
export function verifyStage(stageDir, manifest) {
  const staged = walkStage(stageDir);
  const problems = [];
  for (const f of staged) if (!(f in manifest.files)) problems.push(`not in manifest: ${f}`);
  for (const [f, h] of Object.entries(manifest.files)) {
    if (!staged.includes(f)) problems.push(`missing from release: ${f}`);
    else if (sha256File(join(stageDir, f)) !== h) problems.push(`hash mismatch: ${f}`);
  }
  if (problems.length)
    throw new Error(
      `release files do not match the manifest:\n  ${problems.slice(0, 20).join("\n  ")}`,
    );
}

/** Upload order: assets first, build.json last (it advertises the release). */
export function uploadOrder(paths) {
  const rank = (f) =>
    /^assets\//.test(f)
      ? 0
      : /^css\//.test(f)
        ? 1
        : /^js\//.test(f)
          ? 2
          : /^(favicon\.ico|robots\.txt|sitemap\.xml|site\.webmanifest|\.htaccess)$/.test(f)
            ? 3
            : /^(?:ar|en)\//.test(f)
              ? 4
              : f === "build.json"
                ? 6
                : 5;
  return [...paths].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
}

export const short = (h) => (h ? h.slice(0, 10) : "absent");
export const now = () => new Date().toISOString();
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The exact set of website files a release contains (shared by tools/release.mjs and the planner). */
export function collectSiteFiles(root) {
  const TOP = [
    "favicon.ico",
    "robots.txt",
    "sitemap.xml",
    "site.webmanifest",
    ".htaccess",
    "build.json",
  ];
  const walk = (dir) =>
    readdirSync(join(root, dir)).flatMap((f) => {
      const rel = `${dir}/${f}`;
      if (f === ".DS_Store") return [];
      return statSync(join(root, rel)).isDirectory() ? walk(rel) : [rel];
    });
  return [
    ...readdirSync(root).filter((f) => f.endsWith(".html")),
    ...["ar", "en", "css", "js", "assets"].filter((d) => existsSync(join(root, d))).flatMap(walk),
    ...TOP.filter((f) => existsSync(join(root, f))),
  ].sort();
}
