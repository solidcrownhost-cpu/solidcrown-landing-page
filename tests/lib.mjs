// Shared helpers for the local QA scripts (dev tooling only; not deployed).
// Playwright/axe-core are reused from an existing local install instead of
// being added as project dependencies. Override with SC_TOOLS=/path/to/node_modules.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const TOOLS =
  process.env.SC_TOOLS || `${process.env.HOME}/.cache/royal-final-audit/tools/node_modules`;
const require = createRequire(import.meta.url);
export const { chromium } = require(`${TOOLS}/playwright`);
export const axeSource = readFileSync(`${TOOLS}/axe-core/axe.min.js`, "utf8");
export const BASE = process.env.SC_BASE || "http://127.0.0.1:8765/";

// Page files that exist in both languages: Arabic (primary) at the root, English under en/.
export const EN = [
  "index.html",
  "about.html",
  "divisions.html",
  "services.html",
  "technology-digital-solutions.html",
  "construction-contracting.html",
  "travel-tourism.html",
  "business-setup.html",
  "food-solutions.html",
  "business-management.html",
  "projects.html",
  "partners.html",
  "team.html",
  "contact.html",
];
export const PAGES = [...EN, "404.html", ...EN.map((f) => "en/" + f)];
export const WIDTHS = [320, 375, 768, 1024, 1440, 1870, 1920];

let fails = 0;
export const ok = (cond, msg) => {
  console.log((cond ? "  PASS " : "  FAIL ") + msg);
  if (!cond) fails++;
};
export const failures = () => fails;

/** Load a page, force lazy images, wait for decode; returns collected errors. */
export async function load(page, path, { scroll = false } = {}) {
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => m.type() === "error" && errors.push("console: " + m.text()));
  page.on("response", (r) => r.status() >= 400 && errors.push(`HTTP ${r.status()} ${r.url()}`));
  await page.goto(BASE + path, { waitUntil: "networkidle" });
  if (scroll) {
    await page.evaluate(async () => {
      document.querySelectorAll('img[loading="lazy"]').forEach((i) => (i.loading = "eager"));
      document.querySelectorAll("[data-reveal]").forEach((e) => e.classList.add("is-visible"));
      for (let y = 0; y < document.documentElement.scrollHeight; y += 700) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 40));
      }
      window.scrollTo(0, 0);
      await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
    });
  }
  return errors;
}
