// Usage: node tests/shot.mjs <page> <width> <out.png> [full=1]
import { chromium, load } from "./lib.mjs";
const [page = "index.html", width = "1440", out = "shot.png", full = "1"] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: +width, height: 900 }, reducedMotion: "reduce" });
const errors = await load(p, page, { scroll: true });
const info = await p.evaluate(() => ({
  h: document.documentElement.scrollHeight,
  ovf: document.documentElement.scrollWidth - document.documentElement.clientWidth,
}));
await p.screenshot({ path: out, fullPage: full === "1" });
console.log(JSON.stringify({ page, width: +width, ...info, errors }));
await b.close();
