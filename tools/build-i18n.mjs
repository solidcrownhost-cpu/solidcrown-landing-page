// Builds the public pages from the English sources in src/pages/ and i18n/ar.json:
//
//   src/pages/*.html  (English source, written as if served from the site root)
//     → *.html        Arabic, the primary language (site root, https://solidcrown.online/…)
//     → en/*.html     English (https://solidcrown.online/en/…)
//
// Node built-ins only. The English HTML is the single source of structure; this script swaps
// text for Arabic, sets language/direction, regenerates canonical, hreflang and Open Graph URLs
// for each language and re-bases relative URLs for pages under /en/.
//
//   node tools/build-i18n.mjs            write the generated pages
//   node tools/build-i18n.mjs --check    fail if a translation is missing or a generated page is stale
//   node tools/build-i18n.mjs --missing  print untranslated strings as JSON (for translators)
//   node tools/build-i18n.mjs --prune    remove translations no page uses any more
import { readFile, writeFile, mkdir, readdir, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = resolve(import.meta.dirname, "..");
const SITE = "https://solidcrown.online/";
const SRC = "src/pages";
const MODE = process.argv[2] || "--write";

/** Every source page (generated into both languages). */
export const PAGES = (await readdir(join(ROOT, SRC))).filter((f) => f.endsWith(".html")).sort();

/** Public URL of a page in a language: Arabic at the root, English under /en/. */
export const pageUrl = (file, lang) =>
  SITE + (lang === "en" ? "en/" : "") + (file === "index.html" ? "" : file);

/** Text that is identical in both languages (numbers, emails, phone, handles). */
const isLanguageNeutral = (text) =>
  !/[A-Za-z]/.test(text) ||
  /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(text) || // email
  /^@[\w.]+$/.test(text) || // social handle
  /^https?:\/\//.test(text);

const TRANSLATED_ATTRS = ["alt", "aria-label", "title", "placeholder", "label"];
const TRANSLATED_META =
  /\b(?:name|property)="(?:description|og:title|og:description|og:image:alt)"/;
const URL_ATTRS = ["href", "src", "srcset", "imagesrcset"];
const isRelative = (url) => url && !/^(?:[a-z][a-z0-9+.-]*:|#|\/)/i.test(url);
// English pages live in en/. Links to other pages stay inside en/ (same directory);
// assets, CSS, JS, the manifest and 404 resolve to the shared copy one level up.
const isPageLink = (url) => PAGES.includes(url.split(/[?#]/)[0]) || /^\.\/(?:[?#]|$)/.test(url);
const up = (url) => (isRelative(url) ? "../" + url : url);
const upHref = (url) => (isRelative(url) && !isPageLink(url) ? "../" + url : url);
const upSrcset = (value) =>
  value.replace(/(^|,)(\s*)([^\s,]+)/g, (m, sep, ws, url) => sep + ws + up(url));

function translator(dict, missing, used) {
  return (raw) => {
    const core = raw.replace(/\s+/g, " ").trim();
    if (!core || isLanguageNeutral(core)) return raw;
    if (!(core in dict)) {
      missing.add(core);
      return raw;
    }
    used.add(core);
    const lead = raw.match(/^\s*/)[0];
    const trail = raw.match(/\s*$/)[0];
    return lead + dict[core] + trail;
  };
}

/**
 * JSON-LD: "{{url:page.html}}" becomes the page's URL in this language; for Arabic the
 * "description" and "name" strings are translated (the brand name stays Latin).
 */
function structuredData(block, file, lang, t) {
  const withUrls = block.replace(/\{\{url:([\w.-]+)\}\}/g, (m, f) => pageUrl(f, lang));
  if (lang !== "ar") return withUrls;
  return withUrls.replace(/("(?:description|name)":\s*")([^"]+)(")/g, (m, a, v, e) =>
    v === "Solid Crown" ? m : a + t(v.replace(/&/g, "&amp;")).replace(/&amp;/g, "&") + e,
  );
}

const hreflangTags = (file) =>
  [
    ["ar", pageUrl(file, "ar")],
    ["en", pageUrl(file, "en")],
    ["x-default", pageUrl(file, "ar")],
  ].map(([l, u]) => `<link rel="alternate" hreflang="${l}" href="${u}" />`);

// Links to the home page use the directory URL ("./"), which is also the canonical URL.
const homeLink = (tag) =>
  tag.replace(/(\shref=")index\.html((?:[?#][^"]*)?")/, (m, a, rest) => a + "./" + rest);

function convert(html, file, lang, t) {
  const ar = lang === "ar";
  const tokens = html.split(
    /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<!--[\s\S]*?-->|<[^>]+>)/,
  );
  const out = tokens.map((tok) => {
    if (!tok) return tok;
    if (!tok.startsWith("<")) return ar ? t(tok) : tok; // text node
    if (/^<!--/.test(tok)) return tok;
    if (/^<script\b[^>]*application\/ld\+json/i.test(tok))
      return structuredData(tok, file, lang, t);
    if (/^<(?:script|style)/i.test(tok)) {
      // Contents untouched (inline scripts are language-neutral).
      if (ar) return tok;
      return tok.replace(/^<script\b[^>]*>/i, (open) =>
        open.replace(/(\ssrc=")([^"]*)(")/, (m, a, v, e) => a + up(v) + e),
      );
    }
    let tag = /^<a\b/i.test(tok) ? homeLink(tok) : tok;

    if (/^<html\b/i.test(tag))
      return ar ? tag.replace('lang="en"', 'lang="ar"').replace('dir="ltr"', 'dir="rtl"') : tag;
    if (!ar && /^<body\b/i.test(tag)) return tag.replace(/<body\b/, '<body data-root="../"');

    // Canonical + og:url are computed for this language; hreflang alternates are regenerated.
    if (/rel="alternate"[^>]*hreflang|hreflang[^>]*rel="alternate"/.test(tag)) return "";
    if (/rel="canonical"/.test(tag))
      return `<link rel="canonical" href="${pageUrl(file, lang)}" />\n    ${hreflangTags(file).join("\n    ")}`;
    if (/property="og:url"/.test(tag))
      return `<meta property="og:url" content="${pageUrl(file, lang)}" />`;
    if (/property="og:locale"/.test(tag))
      return `<meta property="og:locale" content="${ar ? "ar_SA" : "en_US"}" />`;
    if (/property="og:locale:alternate"/.test(tag))
      return `<meta property="og:locale:alternate" content="${ar ? "en_US" : "ar_SA"}" />`;

    if (ar) {
      for (const a of TRANSLATED_ATTRS) {
        tag = tag.replace(new RegExp(`(\\s${a}=")([^"]*)(")`, "g"), (m, s, v, e) => s + t(v) + e);
      }
      if (/^<meta\b/i.test(tag) && TRANSLATED_META.test(tag)) {
        tag = tag.replace(/(\scontent=")([^"]*)(")/, (m, s, v, e) => s + t(v) + e);
      }
      return tag;
    }
    for (const a of URL_ATTRS) {
      tag = tag.replace(
        new RegExp(`(\\s${a}=")([^"]*)(")`, "g"),
        (m, s, v, e) =>
          s + (a.endsWith("srcset") ? upSrcset(v) : a === "href" ? upHref(v) : up(v)) + e,
      );
    }
    return tag;
  });
  let body = out.join("");
  if (ar) {
    // Arabic pages: preload the Arabic font so text does not reflow on swap.
    body = body.replace(
      /(\n\s*)(<link rel="stylesheet" href="css\/fonts\.css(?:\?v=[\w-]+)?" \/>)/,
      '$1<link rel="preload" href="assets/fonts/cairo-arabic-variable.woff2" as="font" type="font/woff2" crossorigin />$1$2',
    );
  }
  return body.replace(
    /^<!doctype html>\n/i,
    `<!doctype html>\n<!-- GENERATED by tools/build-i18n.mjs from ${SRC}/${file}${ar ? " + i18n/ar.json" : ""}. Do not edit; run "npm run i18n". -->\n`,
  );
}

/** sitemap.xml: every page in both languages, each with its hreflang alternates. */
function sitemap() {
  const entry = (file, lang) => {
    const alt = (l, u) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${u}" />`;
    return [
      "  <url>",
      `    <loc>${pageUrl(file, lang)}</loc>`,
      alt("ar", pageUrl(file, "ar")),
      alt("en", pageUrl(file, "en")),
      alt("x-default", pageUrl(file, "ar")),
      "  </url>",
    ].join("\n");
  };
  // Home first, then the rest in a fixed order.
  const order = [...PAGES].sort((a, b) => (a === "index.html" ? -1 : b === "index.html" ? 1 : 0));
  const urls = order.flatMap((f) => [entry(f, "ar"), entry(f, "en")]);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join("\n")}\n</urlset>\n`;
}

async function main() {
  const dict = JSON.parse(await readFile(join(ROOT, "i18n/ar.json"), "utf8")).strings;
  const missing = new Set();
  const used = new Set();
  const t = translator(dict, missing, used);
  const results = [];
  for (const file of PAGES) {
    const html = await readFile(join(ROOT, SRC, file), "utf8");
    results.push([file, convert(html, file, "ar", t), "ar"]);
    results.push(["en/" + file, convert(html, file, "en", t), "en"]);
  }

  if (MODE === "--missing") {
    console.log(JSON.stringify(Object.fromEntries([...missing].map((k) => [k, ""])), null, 2));
    return;
  }
  if (missing.size) {
    console.error(`✖ ${missing.size} untranslated string(s):`);
    for (const m of missing) console.error("  - " + m);
    process.exit(1);
  }
  const unused = Object.keys(dict).filter((k) => !used.has(k));
  if (MODE === "--prune") {
    const file = join(ROOT, "i18n/ar.json");
    const data = JSON.parse(await readFile(file, "utf8"));
    for (const k of unused) delete data.strings[k];
    await writeFile(file, JSON.stringify(data, null, 2) + "\n");
    console.log(`✔ Removed ${unused.length} unused translation key(s).`);
    return;
  }
  if (unused.length)
    console.warn(`⚠ ${unused.length} unused translation key(s): ${unused.join(" | ")}`);

  // Generated files that no longer have a source (a page was removed).
  const expected = new Set(results.map(([f]) => f));
  const stale = [];
  for (const dir of ["en"]) {
    for (const f of await readdir(join(ROOT, dir)).catch(() => []))
      if (f.endsWith(".html") && !expected.has(`${dir}/${f}`)) stale.push(`${dir}/${f}`);
  }

  if (MODE === "--check") {
    const outOfDate = [...stale.map((f) => f + " (orphan)")];
    for (const [file, html] of [...results.map(([f, h]) => [f, h]), ["sitemap.xml", sitemap()]]) {
      const current = await readFile(join(ROOT, file), "utf8").catch(() => "");
      if (current !== html) outOfDate.push(file);
    }
    if (outOfDate.length) {
      console.error(`✖ Out of date (run "npm run i18n"): ${outOfDate.join(", ")}`);
      process.exit(1);
    }
    console.log(
      `✔ ${PAGES.length} pages × 2 languages up to date; ${used.size} strings translated, 0 missing.`,
    );
  } else {
    await mkdir(join(ROOT, "en"), { recursive: true });
    for (const [file, html] of results) await writeFile(join(ROOT, file), html);
    await writeFile(join(ROOT, "sitemap.xml"), sitemap());
    for (const f of stale) await unlink(join(ROOT, f));
    console.log(
      `✔ Wrote ${PAGES.length} Arabic pages (site root) and ${PAGES.length} English pages (en/); ${used.size} strings translated.`,
    );
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
