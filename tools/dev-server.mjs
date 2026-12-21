// Local static server for development and Lighthouse CI.
// Node built-ins only (no dependencies). Mirrors the production .htaccess
// closely enough for realistic audits: gzip for text assets, correct MIME
// types, 404.html for missing paths, and blocked dev-only folders.
//
// Usage: node tools/dev-server.mjs [port]   (default 8000)
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { parseRedirects, redirectFor } from "./htaccess-redirects.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const PORT = Number(process.argv[2] || process.env.PORT || 8000);
const HOST = "127.0.0.1";
const REDIRECTS = parseRedirects();

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};
const COMPRESSIBLE = new Set([
  ".html",
  ".css",
  ".js",
  ".mjs",
  ".json",
  ".webmanifest",
  ".xml",
  ".txt",
  ".svg",
]);
const BLOCKED =
  /^\/(docs|design-source|reports|node_modules|tools|tests|i18n|src|\.lighthouseci|\.vscode)(\/|$)|^\/(package(-lock)?\.json|eslint\.config\.js|lighthouserc\.json)$/;

async function send(res, req, file, status = 200) {
  const ext = extname(file).toLowerCase();
  let body = await readFile(file);
  const headers = {
    "Content-Type": TYPES[ext] || "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
  };
  if (COMPRESSIBLE.has(ext) && /\bgzip\b/.test(req.headers["accept-encoding"] || "")) {
    body = gzipSync(body, { level: 6 });
    headers["Content-Encoding"] = "gzip";
    headers["Vary"] = "Accept-Encoding";
  }
  headers["Content-Length"] = body.length;
  res.writeHead(status, headers);
  res.end(req.method === "HEAD" ? undefined : body);
}

const server = createServer(async (req, res) => {
  try {
    let path = decodeURIComponent(new URL(req.url, `http://${HOST}`).pathname);
    if (BLOCKED.test(path) || path.split("/").some((seg) => seg.startsWith(".") && seg !== "")) {
      res.writeHead(403).end("Forbidden");
      return;
    }
    const moved = redirectFor(path, REDIRECTS);
    if (moved) {
      // Same 301 rules as production (.htaccess), relative to this server.
      res.writeHead(301, { Location: moved + new URL(req.url, `http://${HOST}`).search });
      res.end();
      return;
    }
    if (path === "/en") {
      res.writeHead(301, { Location: "/en/" }).end();
      return;
    }
    if (path.endsWith("/")) path += "index.html";
    const file = normalize(join(ROOT, path));
    if (!file.startsWith(ROOT)) {
      res.writeHead(403).end("Forbidden");
      return;
    }
    const info = await stat(file).catch(() => null);
    if (info && info.isFile()) await send(res, req, file);
    else await send(res, req, join(ROOT, "404.html"), 404);
  } catch (err) {
    res.writeHead(500).end("Server error");
    console.error(err);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Serving HTTP on http://${HOST}:${PORT}/ (gzip enabled)`);
});
