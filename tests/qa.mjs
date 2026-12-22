// Full local QA suite (run with a local server on SC_BASE, default :8765).
//   node tests/qa.mjs
import { execFileSync } from "node:child_process";
import { chromium, axeSource, BASE, EN, PAGES, WIDTHS, ok, failures, load } from "./lib.mjs";

const SITE = "https://solidcrown.online/";
const CONTACT = {
  tel: "tel:+966547387986",
  wa: "https://wa.me/966547387986",
  mail: "mailto:sales@solidcrown.online",
};
const SOCIAL = {
  Facebook: "https://www.facebook.com/share/1FMoND4cck/?mibextid=wwXIfr",
  Instagram: "https://www.instagram.com/solidcrown0",
  TikTok: "https://www.tiktok.com/@solidcrown0?_r=1&_t=ZS-9BLQWYzh2KS",
  LinkedIn:
    "https://www.linkedin.com/in/solid-crown-471b56447?utm_source=share_via&utm_content=profile&utm_medium=member_ios",
};
const SOCIAL_LABEL = {
  Facebook: ["Facebook", "فيسبوك"],
  Instagram: ["Instagram", "إنستغرام"],
  TikTok: ["TikTok", "تيك توك"],
  LinkedIn: ["LinkedIn", "لينكدإن"],
};
const MAPS = "https://www.google.com/maps/search/";
const section = (t) => console.log("\n== " + t);

const browser = await chromium.launch();
const internal = new Set();

/* -------------------------------------------------------------- per page */
for (const pg of PAGES) {
  section(pg);
  const isAr = !pg.startsWith("en/");
  const is404 = pg === "404.html";
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  const errs = await load(p, pg);
  ok(errs.length === 0, "no JS/console/HTTP errors " + (errs.length ? JSON.stringify(errs) : ""));

  const m = await p.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const vis = (el) => el.getClientRects().length > 0;
    const hs = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")]
      .filter(vis)
      .map((h) => +h.tagName[1]);
    let skip = null;
    for (let i = 1; i < hs.length; i++)
      if (hs[i] > hs[i - 1] + 1) {
        skip = hs[i - 1] + "->" + hs[i];
        break;
      }
    const ids = [...document.querySelectorAll("[id]")].map((e) => e.id);
    return {
      lang: document.documentElement.lang,
      dir: document.documentElement.dir,
      title: document.title,
      desc: q("meta[name=description]")?.content || "",
      canonical: q("link[rel=canonical]")?.href,
      ogUrl: q('meta[property="og:url"]')?.content,
      ogImage: q('meta[property="og:image"]')?.content,
      alt: Object.fromEntries(
        [...document.querySelectorAll("link[rel=alternate][hreflang]")].map((l) => [
          l.hreflang,
          l.href,
        ]),
      ),
      h1: [...document.querySelectorAll("h1")].filter(vis).length,
      firstH: hs[0],
      skip,
      dup: ids.filter((v, i) => ids.indexOf(v) !== i),
      noAlt: [...document.images].filter((i) => !i.hasAttribute("alt")).length,
      badDims: [...document.images]
        .filter((i) => !i.getAttribute("width") || !i.getAttribute("height"))
        .map((i) => i.src),
      eagerBelowFold: [...document.images]
        .filter((i) => i.getBoundingClientRect().top > 1200 && i.loading !== "lazy")
        .map((i) => i.src),
      hrefs: [...document.querySelectorAll("a[href]")].map((a) => ({
        href: a.getAttribute("href"),
        abs: a.href,
        target: a.target,
        rel: a.rel,
      })),
      current: [...document.querySelectorAll(".site-header [aria-current=page]")].map((a) =>
        a.getAttribute("href"),
      ),
      sw: [...document.querySelectorAll(".site-header .lang-switch a")]
        .map((a) => a.dataset.lang + (a.getAttribute("aria-current") ? "*" : ""))
        .join(),
      social: [...document.querySelectorAll(".site-footer .social a")].map((a) => ({
        href: a.getAttribute("href"),
        name: a.getAttribute("aria-label"),
        target: a.target,
        rel: a.rel,
      })),
      typos: document.body.innerText.match(
        /Prjects|Contractiong|Contraction\b|technnology|Divisons|Exellence|Adabtability|Riydah|Tommorrow|Four Divisions|Four Sectors|Supported Services|Watch Our Story|lorem|coming soon|placeholder/gi,
      ),
      video: document.querySelectorAll("video, iframe").length,
    };
  });
  const slug = pg.replace(/^en\//, "").replace("index.html", "");
  ok(
    m.lang === (isAr ? "ar" : "en") && m.dir === (isAr ? "rtl" : "ltr"),
    `lang/dir ${m.lang}/${m.dir}`,
  );
  ok(m.title.includes(isAr ? "سوليد كرون" : "Solid Crown"), "title: " + m.title);
  ok(m.desc.length >= 50 && m.desc.length <= 170, `meta description ${m.desc.length} chars`);
  if (!is404) {
    const self = SITE + (isAr ? "" : "en/") + slug;
    ok(m.canonical === self && m.ogUrl === self, "canonical + og:url = " + self);
    ok(
      m.alt.ar === SITE + slug &&
        m.alt.en === SITE + "en/" + slug &&
        m.alt["x-default"] === SITE + slug,
      "hreflang en/ar/x-default reciprocal",
    );
    ok(m.ogImage?.startsWith(SITE), "og:image absolute");
    // The Clients & Partners page is hidden from the navigation, so no item is current there.
    ok(m.current.length === (slug === "partners.html" ? 0 : 1), "nav aria-current: " + m.current);
    ok(m.sw === (isAr ? "ar*,en" : "ar,en*"), "language switcher EN/AR, current marked: " + m.sw);
  }
  ok(m.h1 === 1 && m.firstH === 1, "one visible h1, first heading is h1");
  ok(!m.skip, "no skipped heading levels " + (m.skip || ""));
  ok(m.dup.length === 0, "no duplicate ids " + m.dup.join(","));
  ok(
    m.noAlt === 0 && m.badDims.length === 0,
    "images have alt + width/height " + m.badDims.join(","),
  );
  ok(m.eagerBelowFold.length === 0, "below-fold images lazy " + m.eagerBelowFold.join(","));
  ok(!m.typos && m.video === 0, "no typos/placeholders/video " + (m.typos || ""));

  // links
  for (const h of m.hrefs) {
    if (h.href.startsWith("tel:")) ok(h.href === CONTACT.tel, "tel " + h.href);
    else if (h.href.startsWith("mailto:"))
      ok(h.href.split("?")[0] === CONTACT.mail, "mailto " + h.href);
    else if (h.href.includes("wa.me"))
      ok(
        h.href === CONTACT.wa && h.target === "_blank" && h.rel.includes("noopener"),
        "WhatsApp link",
      );
    else if (Object.values(SOCIAL).includes(h.href))
      ok(h.target === "_blank" && h.rel.includes("noopener"), "social link new tab");
    else if (h.abs.startsWith(MAPS)) ok(h.target === "_blank", "maps link new tab");
    else if (h.abs.startsWith(BASE) || h.href.startsWith("#")) internal.add(h.abs);
    else if (!h.abs.startsWith(SITE)) ok(false, "unexpected external link " + h.href);
  }
  ok(
    m.social.length === 4 &&
      m.social.map((x) => Object.keys(SOCIAL).find((k) => SOCIAL[k] === x.href)).join() ===
        "Facebook,Instagram,TikTok,LinkedIn",
    "footer: 4 social links in order",
  );
  ok(
    m.social.every((x) => {
      const k = Object.keys(SOCIAL).find((s) => SOCIAL[s] === x.href);
      return (
        k &&
        x.name.includes(SOCIAL_LABEL[k][isAr ? 1 : 0]) &&
        x.target === "_blank" &&
        x.rel === "noopener noreferrer"
      );
    }),
    "footer social labels/targets",
  );

  // axe
  await p.addScriptTag({ content: axeSource });
  const axe = await p.evaluate(async () => {
    const r = await window.axe.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"],
      },
    });
    return r.violations.map((v) => ({
      id: v.id,
      n: v.nodes.length,
      t: v.nodes.slice(0, 2).map((n) => n.target.join(" ")),
    }));
  });
  ok(axe.length === 0, "axe: " + (axe.length ? JSON.stringify(axe) : "0 violations"));
  await ctx.close();
}

/* -------------------------------------------------------------- links */
section(`internal links & anchors (${internal.size})`);
{
  const p = await browser.newPage();
  for (const url of internal) {
    const [path, hash] = url.split("#");
    const r = await p.goto(path, { waitUntil: "domcontentloaded" });
    let good = r && r.status() === 200;
    if (good && hash) good = await p.evaluate((h) => !!document.getElementById(h), hash);
    ok(good, url.replace(BASE, "/"));
  }
  await p.close();
}

/* -------------------------------------------------------------- translations */
section("translation coverage");
try {
  const out = execFileSync("node", ["tools/build-i18n.mjs", "--check"], { encoding: "utf8" });
  ok(/0 missing/.test(out), out.trim());
} catch (e) {
  ok(false, "build-i18n --check: " + (e.stderr || e.message));
}
{
  const p = await browser.newPage();
  const ALLOWED =
    /^(Solid|Crown|SOLID|CROWN|EN|AR|QR|Google|iOS|Android|sales@solidcrown\.online\.?|www\.solidcrown\.online|@solidcrown0|wa\.me(\/966547387986)?|966547387986|name@example\.com\.?|solidcrown\.online|[+\d][\d+%]*|©|ERP|CRM|HR|API|B2B|B2C|Cycle|Meetings|Standalone|Blue|Bay)$/;
  for (const f of EN) {
    await p.goto(BASE + f, { waitUntil: "networkidle" });
    const left = await p.evaluate((src) => {
      const re = new RegExp(src);
      const out = new Set();
      // Ignore Arabic letters glued to a Latin brand name (e.g. "وAndroid").
      const clean = (tok) => tok.replace(/[\u0600-\u06FF]+/g, "");
      const walk = (root) => {
        const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        while (w.nextNode()) {
          const el = w.currentNode.parentElement;
          if (!el || el.closest('script,style,[lang="en"],option')) continue;
          for (const tok of w.currentNode.textContent.split(/[\s،,:;!؟?()–—·/|"“”]+/))
            if (/[A-Za-z]/.test(tok) && !re.test(clean(tok))) out.add(tok);
        }
      };
      walk(document.body);
      document.querySelectorAll("template").forEach((t) => walk(t.content));
      for (const el of document.querySelectorAll("[aria-label],[alt],[placeholder]"))
        for (const a of ["aria-label", "alt", "placeholder"])
          for (const tok of (el.getAttribute(a) || "").split(/[\s،,:;!؟?()–—·/|]+/))
            if (/[A-Za-z]/.test(tok) && !re.test(clean(tok)) && !el.closest('[lang="en"]'))
              out.add("@" + tok);
      return [...out];
    }, ALLOWED.source);
    ok(left.length === 0, `${f}: ${left.length ? left.join(" ") : "fully Arabic"}`);
  }
  await p.close();
}

/* -------------------------------------------------------------- language switching */
section("language switching & persistence");
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(BASE + "travel-tourism.html", { waitUntil: "networkidle" });
  ok(
    await p.evaluate(() => document.documentElement.lang === "ar" && document.dir === "rtl"),
    "no saved preference: Arabic is the default language",
  );
  await p.click('.lang-switch a[data-lang="en"]');
  await p.waitForURL("**/en/travel-tourism.html");
  ok(
    await p.evaluate(
      () =>
        document.documentElement.lang === "en" &&
        document.dir === "ltr" &&
        localStorage.getItem("sc-lang") === null,
    ),
    "EN switch opens the equivalent page under /en/, sets ltr, stores nothing",
  );
  // After choosing English once, the Arabic URL is still Arabic: the URL alone decides.
  await p.goto(BASE + "projects.html");
  await p.waitForTimeout(500);
  ok(
    new URL(p.url()).pathname === "/projects.html" &&
      (await p.evaluate(() => document.documentElement.lang === "ar" && document.dir === "rtl")),
    "after using the English switch, the Arabic URL still opens in Arabic (no redirect)",
  );
  await p.click('.lang-switch a[data-lang="ar"]');
  await p.waitForURL((u) => new URL(u).pathname === "/projects.html");
  ok(
    await p.evaluate(
      () => document.documentElement.lang === "ar" && localStorage.getItem("sc-lang") === null,
    ),
    "AR switch back to the root Arabic page",
  );
  // Home pages: "/" <-> "/en/"
  await p.goto(BASE);
  await p.click('.lang-switch a[data-lang="en"]');
  await p.waitForURL((u) => new URL(u).pathname === "/en/");
  await p.click('.lang-switch a[data-lang="ar"]');
  await p.waitForURL((u) => new URL(u).pathname === "/");
  ok(true, "home pages switch between / and /en/");
  // Navigation keeps the selected language
  await p.goto(BASE + "en/");
  await p.click('.site-nav a[href$="divisions.html"]');
  await p.waitForURL("**/en/divisions.html");
  ok(true, "navigating inside English stays under /en/");
  await ctx.close();
  const m = await browser.newPage({ viewport: { width: 375, height: 812 } });
  await m.goto(BASE + "contact.html", { waitUntil: "networkidle" });
  await m.focus('.lang-switch a[data-lang="en"]');
  await m.keyboard.press("Enter");
  await m.waitForURL("**/en/contact.html");
  ok(true, "mobile: keyboard switch to English");
  await m.close();
}

/* -------------------------------------------------------------- mobile nav */
section("mobile navigation (375)");
{
  const m = await browser.newPage({ viewport: { width: 375, height: 812 } });
  await m.goto(BASE + "business-management.html", { waitUntil: "networkidle" });
  await m.keyboard.press("Tab");
  ok(
    await m.evaluate(() => document.activeElement.classList.contains("skip-link")),
    "first Tab = skip link",
  );
  await m.click(".nav-toggle");
  await m.waitForTimeout(350);
  const box = await m.evaluate(() => {
    const r = document.getElementById("site-nav").getBoundingClientRect();
    const e = document.elementFromPoint(187, 600);
    return { h: r.height, hit: !!e?.closest("#site-nav") };
  });
  ok(box.h > 600 && box.hit, "drawer covers viewport");
  for (let i = 0; i < 20; i++) await m.keyboard.press("Tab");
  ok(
    await m.evaluate(
      () =>
        !!(
          document.activeElement.closest("#site-nav") ||
          document.activeElement.classList.contains("nav-toggle")
        ),
    ),
    "focus trapped",
  );
  await m.keyboard.press("Escape");
  ok(
    await m.evaluate(
      () =>
        document.querySelector(".nav-toggle").getAttribute("aria-expanded") === "false" &&
        document.activeElement.classList.contains("nav-toggle"),
    ),
    "Esc closes, focus returns",
  );
  await m.close();
}

/* -------------------------------------------------------------- projects */
section("projects & experience: filters");
for (const pre of ["", "en/"]) {
  const L = pre || "ar/";
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await p.goto(BASE + pre + "projects.html", { waitUntil: "networkidle" });
  const count = () =>
    p.evaluate(() => [...document.querySelectorAll(".exp-card")].filter((c) => !c.hidden).length);
  ok((await count()) === 12, `${L}12 experience cards initially`);
  const expect = { technology: 3, construction: 3, travel: 5, setup: 1, all: 12 };
  for (const [f, n] of Object.entries(expect)) {
    await p.click(`.filter-btn[data-filter="${f}"]`);
    const st = await p.evaluate(
      (f) => ({
        pressed: document
          .querySelector(`.filter-btn[data-filter="${f}"]`)
          .getAttribute("aria-pressed"),
        others: [...document.querySelectorAll('.filter-btn[aria-pressed="true"]')].length,
        status: document.getElementById("projects-status").textContent,
      }),
      f,
    );
    ok(
      (await count()) === n &&
        st.pressed === "true" &&
        st.others === 1 &&
        st.status.includes(String(n)),
      `${L}filter ${f} → ${n} (${st.status})`,
    );
  }
  const descs = await p.evaluate(() =>
    [...document.querySelectorAll(".exp-card")].map((c) =>
      c.querySelector("p:not(.exp-card__cat)").textContent.trim(),
    ),
  );
  ok(new Set(descs).size === descs.length, `${L}every experience card has its own description`);
  const banned = await p.evaluate(() =>
    document.body.innerText.match(
      /Royal Vacation|Royal Software|RateHawk|Hotelbeds|\bTBO\b|SPIMACO|AmrOx|القصيبي|Qusaibi|Riyadh Business Center|Luxury Travel Platform|Premium Hotel/i,
    ),
  );
  ok(!banned, `${L}no unapproved client or partner names on the page ${banned || ""}`);
  await p.close();
}

/* -------------------------------------------------------------- contact form */
section("contact form (WhatsApp)");
const FORM_URL_RE = /^https:\/\/wa\.me\/966547387986\?text=([^&]*)$/;
// Captures the WhatsApp URL and replaces window.open, so the tests never leave the page.
const setupMailCapture = async (p) => {
  await p.evaluate(() => {
    window.__mailto = [];
    window.__opened = [];
    window.open = (...args) => {
      window.__opened.push(args);
      return {};
    };
    document.getElementById("contact-form").addEventListener("sc:whatsapp", (e) => {
      window.__mailto.push(e.detail.url);
    });
  });
};
const lastMail = (p) => p.evaluate(() => window.__mailto.at(-1) || "");
const decodeBody = (url) => {
  const m = url.match(FORM_URL_RE);
  return m ? { body: decodeURIComponent(m[1]) } : null;
};
const fillValid = async (p) => {
  await p.fill("#cf-name", "Test User");
  await p.fill("#cf-email", "test@example.com");
  await p.fill("#cf-phone", "");
  await p.selectOption("#cf-sector", "technology");
  await p.fill("#cf-message", "Hello");
};
const invalidIds = (p) =>
  p.evaluate(() => [...document.querySelectorAll('[aria-invalid="true"]')].map((e) => e.id).join());

for (const pre of ["", "en/"]) {
  const L = pre || "ar/";
  const isAr = !pre;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: BASE.replace(/\/$/, ""),
  });
  const p = await ctx.newPage();
  await p.goto(BASE + pre + "contact.html", { waitUntil: "networkidle" });
  await setupMailCapture(p);

  // Structure + accessibility wiring
  const a11y = await p.evaluate(() => {
    const ids = ["cf-name", "cf-email", "cf-phone", "cf-sector", "cf-message"];
    return {
      described: ids.every((id) => {
        const el = document.getElementById(id);
        return document
          .getElementById(el.getAttribute("aria-describedby"))
          ?.classList.contains("form-error");
      }),
      labelled: [...ids, "cf-company", "cf-country", "cf-service"].every((id) =>
        document.querySelector(`label[for="${id}"]`),
      ),
      selectName: document.getElementById("cf-dial").getAttribute("aria-label"),
      country: document.getElementById("cf-dial").value,
      required: ["cf-name", "cf-email", "cf-sector", "cf-message"].every(
        (id) => document.getElementById(id).required,
      ),
      whatsapp: document.getElementById("contact-form").dataset.whatsapp,
      noAction: !document.getElementById("contact-form").getAttribute("action"),
    };
  });
  ok(a11y.country === "+966", `${L}default country code +966`);
  ok(
    a11y.described && a11y.labelled && !!a11y.selectName && a11y.required,
    `${L}labels, aria-describedby errors, named country select (${a11y.selectName})`,
  );
  ok(
    a11y.whatsapp === "966547387986" && a11y.noAction,
    `${L}WhatsApp number 966547387986, no server action`,
  );

  // Empty submit
  await p.click(".form-submit");
  const e1 = await p.evaluate(() => ({
    msgs: [...document.querySelectorAll(".form-error")].map((e) => e.textContent).filter(Boolean),
    focus: document.activeElement.id,
    status: document.getElementById("cf-status").hidden,
    mail: window.__mailto.length,
  }));
  ok(
    (await invalidIds(p)) === "cf-name,cf-email,cf-sector,cf-message" &&
      e1.msgs.length === 4 &&
      e1.focus === "cf-name" &&
      e1.status &&
      e1.mail === 0,
    `${L}empty submit: 4 errors (name, email, division, message), focus first invalid, no WhatsApp link`,
  );
  ok(
    e1.msgs.every((m) => (isAr ? /[؀-ۿ]/.test(m) : /^[\x20-\x7E]+$/.test(m))),
    `${L}error messages in page language`,
  );

  // Invalid emails
  for (const bad of ["not-an-email", "a@b", "a@b..com", "a b@c.com", "a@b.c", "@example.com"]) {
    await fillValid(p);
    await p.fill("#cf-email", bad);
    await p.click(".form-submit");
    ok(
      (await invalidIds(p)) === "cf-email" &&
        (await p.evaluate(() => window.__mailto.length)) === 0,
      `${L}rejects email "${bad}"`,
    );
  }
  // Error clears while typing
  await p.fill("#cf-email", "test@example.com");
  ok((await invalidIds(p)) === "", `${L}email error clears as soon as the value is valid`);

  // Invalid phones
  for (const bad of ["12ab", "123", "+0123456789", "1+23456789", "05x7"]) {
    await fillValid(p);
    await p.fill("#cf-phone", bad);
    await p.click(".form-submit");
    ok(
      (await invalidIds(p)) === "cf-phone" &&
        (await p.evaluate(() =>
          document.querySelector(".phone-group").classList.contains("is-invalid"),
        )),
      `${L}rejects phone "${bad}"`,
    );
  }

  // Phone normalisation into the WhatsApp message
  const notProvided = isAr ? "غير مُدخل" : "Not provided";
  const phoneCases = [
    ["+966", "0547387986", "+966 547387986"],
    ["+966", "٠٥٤٧٣٨٧٩٨٦", "+966 547387986"],
    ["+966", "۰۵۴۷۳۸۷۹۸۶", "+966 547387986"],
    ["+971", "50-123-4567", "+971 501234567"],
    ["+966", "+971 50 123 4567", "+971501234567"],
    ["+966", "00971 50 123 4567", "+971501234567"],
    ["+44", "(020) 7946 0958", "+44 2079460958"],
    ["+966", "", notProvided],
  ];
  for (const [cc, input, want] of phoneCases) {
    await fillValid(p);
    await p.selectOption("#cf-dial", cc);
    await p.fill("#cf-phone", input);
    const before = await p.evaluate(() => window.__mailto.length);
    await p.click(".form-submit");
    const url = await lastMail(p);
    const d = decodeBody(url);
    const phoneLine = d?.body.split("\n")[5] || "";
    ok(
      (await p.evaluate(() => window.__mailto.length)) === before + 1 &&
        phoneLine.endsWith(":* " + want),
      `${L}phone ${cc} "${input}" → "${want}" (${phoneLine})`,
    );
  }

  // Division → requested service filtering, and ?sector= preselection
  await p.selectOption("#cf-sector", "travel");
  const vis = await p.evaluate(() =>
    [...document.querySelectorAll("#cf-service optgroup")]
      .filter((g) => !g.disabled)
      .map((g) => g.dataset.sector),
  );
  ok(
    vis.length === 1 && vis[0] === "travel",
    `${L}service list shows only the chosen division (${vis})`,
  );
  await p.selectOption("#cf-sector", "setup");
  ok(
    (await p.evaluate(
      () => document.querySelectorAll("#cf-service optgroup:not([disabled]) option").length,
    )) === 8,
    `${L}business setup lists its 8 service categories`,
  );
  await p.selectOption("#cf-sector", "");
  const pre2 = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await pre2.goto(BASE + pre + "contact.html?sector=food", { waitUntil: "networkidle" });
  ok(
    (await pre2.evaluate(() => document.getElementById("cf-sector").value)) === "food",
    `${L}?sector=food preselects Food Solutions`,
  );
  await pre2.close();

  // Full message: special characters, Arabic, line breaks, encoding
  const NAME = 'O\'Brien & Sons <Test> "Q"';
  const MSG = "Line one\nسطر عربي & more ?=#%+ 100%\n\nEnd ✓";
  await p.selectOption("#cf-dial", "+966");
  await p.fill("#cf-name", NAME);
  await p.fill("#cf-company", "Acme & Co");
  await p.fill("#cf-country", "Egypt");
  await p.selectOption("#cf-sector", "travel");
  await p.selectOption(
    "#cf-service",
    await p.evaluate(
      () => document.querySelector("#cf-service optgroup:not([disabled]) option").value,
    ),
  );
  await p.fill("#cf-email", "test.user+tag@example.co.uk");
  await p.fill("#cf-phone", "054 738 7986");
  await p.fill("#cf-message", MSG);
  await p.click(".form-submit");
  const url = await lastMail(p);
  const d = decodeBody(url);
  const lines = d ? d.body.split("\n") : [];
  const labels = isAr
    ? [
        "الاسم الكامل",
        "البريد الإلكتروني",
        "رقم الهاتف",
        "الرسالة",
        "الشركة",
        "الدولة",
        "القطاع المطلوب",
        "الخدمة المطلوبة",
      ]
    : [
        "Full Name",
        "Email Address",
        "Phone Number",
        "Message",
        "Company",
        "Country",
        "Required business division",
        "Requested service",
      ];
  ok(!!d, `${L}WhatsApp URL is https://wa.me/966547387986?text=…: ${url.slice(0, 60)}…`);
  ok(
    lines[0] ===
      `*${isAr ? "استفسار جديد من موقع سوليد كرون" : "New enquiry from the Solid Crown website"}*` &&
      lines[1] === "" &&
      lines[2] === `*${labels[0]}:* ${NAME}` &&
      lines[3] === `*${labels[4]}:* Acme & Co` &&
      lines[4] === `*${labels[1]}:* test.user+tag@example.co.uk` &&
      lines[5] === `*${labels[2]}:* +966 547387986` &&
      lines[6] === `*${labels[5]}:* Egypt` &&
      lines[7].startsWith(`*${labels[6]}:* `) &&
      lines[8].startsWith(`*${labels[7]}:* `) &&
      !lines[8].endsWith(":* ") &&
      lines[10] === `*${labels[3]}:*`,
    `${L}message: bold title + labelled fields in the page language`,
  );
  ok(d?.body.includes(MSG), `${L}message kept verbatim with line breaks (Arabic, & ? = # % + ✓)`);
  ok(
    !/[\s<>"#]/.test(url) &&
      url.includes("%0A") &&
      !url.includes("%0D") &&
      !/[&?=#]/.test(url.split("?text=")[1]),
    `${L}URL fully encoded (spaces, line breaks, & ? = # %)`,
  );
  ok(!d?.body.includes("\n\n\n\n") && !/\r/.test(d?.body || ""), `${L}no stray line breaks`);
  ok(
    (await p.evaluate(() => window.__opened.map((a) => a[0] + "|" + a[1]))).at(-1) ===
      url + "|_blank",
    `${L}opens WhatsApp in a new tab with that URL`,
  );
  ok(
    (await p.inputValue("#cf-name")) === NAME &&
      (await p.inputValue("#cf-message")) === MSG &&
      (await p.inputValue("#cf-email")) === "test.user+tag@example.co.uk",
    `${L}form is not cleared after submitting`,
  );

  // Status: instructions, not success
  const st = await p.evaluate(() => {
    const s = document.getElementById("cf-status");
    const link = s.querySelector("#cf-wa-link");
    return {
      shown: !s.hidden,
      focus: document.activeElement.id,
      role: s.getAttribute("role"),
      text: s.innerText,
      link: link?.getAttribute("href"),
      linkVisible: !!link?.getClientRects().length,
    };
  });
  ok(
    st.shown && st.focus === "cf-status" && st.role === "status",
    `${L}status shown, focused, role=status`,
  );
  ok(
    /press Send in WhatsApp|has not been sent yet|الضغط على «إرسال»|لم يتم إرسال رسالتك بعد/.test(
      st.text,
    ) &&
      !/sent successfully|successfully sent|thank you for your message|تم الإرسال|أُرسلت رسالتك/i.test(
        st.text,
      ),
    `${L}tells user to press Send in WhatsApp; no false success claim`,
  );
  ok(
    st.link === url && st.linkVisible,
    `${L}fallback "Open WhatsApp" link carries the same wa.me URL`,
  );
  ok(
    await p.evaluate(() => {
      const b = document.querySelector(".form-submit");
      return (
        /Send via WhatsApp|إرسال عبر واتساب/.test(b.textContent) &&
        !!b.querySelector(".icon--whatsapp")
      );
    }),
    `${L}submit button reads "${isAr ? "إرسال عبر واتساب" : "Send via WhatsApp"}" with the WhatsApp icon`,
  );

  // Copy button (Clipboard API)
  await p.click("#cf-copy");
  await p.waitForTimeout(150);
  const clip = await p.evaluate(() => navigator.clipboard.readText());
  const cp = await p
    .evaluate(() => ({
      note: document.getElementById("cf-copied"),
      wrap: document.getElementById("cf-copy-text-wrap").hidden,
    }))
    .catch(() => ({}));
  const note = await p.evaluate(() => ({
    shown: !document.getElementById("cf-copied").hidden,
    text: document.getElementById("cf-copied").textContent.trim(),
  }));
  ok(
    clip === d.body && clip.includes(NAME) && clip.includes("سطر عربي"),
    `${L}copy button puts the formatted WhatsApp message on the clipboard`,
  );
  ok(
    note.shown &&
      (isAr ? /نُسخت|تم النسخ|نسخ/.test(note.text) : /copied/i.test(note.text)) &&
      cp.wrap === true,
    `${L}copy confirmation shown ("${note.text}"), manual box stays hidden`,
  );

  // axe on the visible status state
  await p.addScriptTag({ content: axeSource });
  const axeStatus = await p.evaluate(async () =>
    (
      await window.axe.run("#contact-form", {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "best-practice"] },
      })
    ).violations.map((v) => v.id),
  );
  ok(
    axeStatus.length === 0,
    `${L}axe on form with status visible: ${axeStatus.join(",") || "0 violations"}`,
  );
  await ctx.close();

  // Copy fallback: no Clipboard API and execCommand unavailable → message shown for manual copy
  const p2 = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await p2.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => Promise.reject(new Error("blocked")) },
    });
    document.execCommand = () => false;
  });
  await p2.goto(BASE + pre + "contact.html", { waitUntil: "networkidle" });
  await setupMailCapture(p2);
  await fillValid(p2);
  await p2.click(".form-submit");
  await p2.click("#cf-copy");
  const fb = await p2.evaluate(() => ({
    wrap: !document.getElementById("cf-copy-text-wrap").hidden,
    value: document.getElementById("cf-copy-text").value,
    focus: document.activeElement.id,
    selected: document.activeElement.selectionEnd - document.activeElement.selectionStart,
    note: document.getElementById("cf-copied").textContent,
  }));
  ok(
    fb.wrap &&
      fb.value.includes("Test User") &&
      fb.value.includes("Hello") &&
      fb.focus === "cf-copy-text" &&
      fb.selected === fb.value.length &&
      (isAr ? /النسخ غير متاح/.test(fb.note) : /not available/.test(fb.note)),
    `${L}copy fallback: message shown, focused and selected for manual copy`,
  );
  await p2.addScriptTag({ content: axeSource });
  const axeFb = await p2.evaluate(async () =>
    (
      await window.axe.run("#contact-form", {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "best-practice"] },
      })
    ).violations.map((v) => v.id),
  );
  ok(
    axeFb.length === 0,
    `${L}axe with copy fallback visible: ${axeFb.join(",") || "0 violations"}`,
  );
  await p2.close();

  // Keyboard-only: tab order and Enter submits
  const k = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await k.goto(BASE + pre + "contact.html", { waitUntil: "networkidle" });
  await setupMailCapture(k);
  await k.focus("#cf-name");
  await k.keyboard.type("Keyboard User");
  const order = ["cf-name"];
  for (let i = 0; i < 9; i++) {
    await k.keyboard.press("Tab");
    order.push(
      await k.evaluate(() => document.activeElement.id || document.activeElement.className),
    );
    const id = order.at(-1);
    if (id === "cf-email") await k.keyboard.type("kb@example.com");
    if (id === "cf-sector") await k.selectOption("#cf-sector", "technology");
    if (id === "cf-message") await k.keyboard.type("Typed with the keyboard");
  }
  ok(
    order.join(">") ===
      "cf-name>cf-company>cf-email>cf-dial>cf-phone>cf-country>cf-sector>cf-service>cf-message>form-submit btn btn--primary",
    `${L}tab order: ${order.join(" > ")}`,
  );
  const ring = await k.evaluate(
    () =>
      getComputedStyle(document.activeElement).outlineStyle !== "none" ||
      getComputedStyle(document.activeElement).boxShadow !== "none",
  );
  ok(ring, `${L}visible focus indicator on submit button`);
  await k.keyboard.press("Enter");
  ok(!!decodeBody(await lastMail(k)), `${L}Enter on the WhatsApp button builds the wa.me link`);
  await k.close();

  // Mobile layout of the form
  for (const w of [320, 375, 768]) {
    const m = await browser.newPage({ viewport: { width: w, height: 800 } });
    await m.goto(BASE + pre + "contact.html", { waitUntil: "networkidle" });
    const lay = await m.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const els = [
        "#cf-name",
        "#cf-company",
        "#cf-email",
        "#cf-dial",
        "#cf-phone",
        "#cf-country",
        "#cf-sector",
        "#cf-service",
        "#cf-message",
        ".form-submit",
      ].map((s) => document.querySelector(s).getBoundingClientRect());
      return {
        ovf: document.documentElement.scrollWidth - vw,
        inside: els.every((r) => r.left >= 0 && r.right <= vw),
        tall: els.every((r) => r.height >= 44),
        sel:
          document.querySelector("#cf-dial").scrollWidth <=
          document.querySelector("#cf-dial").clientWidth + 40,
      };
    });
    ok(
      lay.ovf === 0 && lay.inside && lay.tall,
      `${L}@${w}: form fits viewport, controls ≥44px tall`,
    );
    await m.close();
  }
}

/* -------------------------------------------------------------- styles (computed) */
// Detects stale/missing CSS: every class must match a loaded rule, stylesheets must be
// versioned and non-empty, and key V2 layouts must compute to their intended grids/sizes.
section("computed styles: CSS present, versioned, layouts intact");
const styleProbe = () => {
  const sel = [];
  const walk = (rules) => {
    for (const r of rules) {
      if (r.selectorText) sel.push(r.selectorText);
      if (r.cssRules) walk(r.cssRules);
    }
  };
  const sheets = [...document.styleSheets].filter((s) => s.href);
  for (const s of sheets) walk(s.cssRules);
  const text = sel.join(" ");
  const cls = new Set([...document.querySelectorAll("body *")].flatMap((e) => [...e.classList]));
  const orphans = [...cls].filter(
    (c) => !new RegExp("\\." + c.replace(/-/g, "\\-") + "(?![\\w-])").test(text),
  );
  const cols = (s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const cs = getComputedStyle(el);
    return cs.display.includes("grid")
      ? cs.gridTemplateColumns.split(" ").filter(Boolean).length
      : cs.display.includes("flex")
        ? "flex"
        : 0;
  };
  const px = (s, prop) => {
    const el = document.querySelector(s);
    return el ? parseFloat(getComputedStyle(el)[prop]) : null;
  };
  return {
    sheets: sheets.map((s) => ({
      href: s.getAttribute?.("href") || s.href,
      rules: s.cssRules.length,
    })),
    orphans,
    bullets: [...document.querySelectorAll("main ul.list-reset, main ol.list-reset")].filter(
      (l) => getComputedStyle(l).listStyleType !== "none",
    ).length,
    cols: Object.fromEntries(
      [
        ".divisions__grid",
        ".division-row",
        ".matrix",
        ".project-grid",
        ".vm-grid",
        ".sector-tiles",
        ".contact-v2__panel",
        ".contact-form",
        ".d-about__grid",
        ".story__grid",
        ".filter-bar",
        ".exp-stats",
        ".stats-band__list",
        ".site-footer__grid",
        ".closing-cta__panel",
      ].map((s) => [s, cols(s)]),
    ),
    input: {
      h: px("#cf-name", "height"),
      r: px("#cf-name", "borderTopLeftRadius"),
      submitH: px(".form-submit", "height"),
    },
    heroH: px(".hero, .f-hero, .photo-hero__frame", "height"),
    bodyBg: getComputedStyle(document.body).backgroundColor,
  };
};
const DIVISION_PAGE = { ".matrix": 1, ".d-about__grid": 2 };
const EXPECT_1440 = {
  "divisions.html": { ".division-row": 2 },
  "services.html": { ".matrix": 3, ".closing-cta__panel": 2 },
  "projects.html": { ".project-grid": (n) => n >= 3, ".closing-cta__panel": 2 },
  "construction-contracting.html": DIVISION_PAGE,
  "travel-tourism.html": DIVISION_PAGE,
  "technology-digital-solutions.html": DIVISION_PAGE,
  "business-management.html": DIVISION_PAGE,
  "food-solutions.html": DIVISION_PAGE,
  "business-setup.html": { ".d-about__grid": 2, ".matrix": 1 },
  "about.html": { ".vm-grid": 2, ".sector-tiles": 6, ".story__grid": 2, ".stats-band__list": 4 },
  "contact.html": { ".contact-v2__panel": 2, ".contact-form": 2 },
  "index.html": { ".divisions__grid": 3, ".stats-band__list": 4, ".site-footer__grid": 4 },
  "team.html": { ".exp-stats": 3 },
};
for (const w of [1440, 375]) {
  const p = await browser.newPage({ viewport: { width: w, height: 900 } });
  for (const pg of PAGES) {
    await p.goto(BASE + pg, { waitUntil: "networkidle" });
    const s = await p.evaluate(styleProbe);
    const base = pg.replace(/^en\//, "");
    const probs = [];
    if (s.sheets.length !== 6 || s.sheets.some((x) => x.rules < 3))
      probs.push("stylesheets " + JSON.stringify(s.sheets));
    if (s.sheets.some((x) => !/\?v=[0-9a-f]{10}$/.test(x.href)))
      probs.push("unversioned stylesheet URL");
    if (s.orphans.length) probs.push("classes with no CSS rule: " + s.orphans.join(","));
    if (s.bullets) probs.push(`${s.bullets} list-reset lists show bullets`);
    if (s.bodyBg === "rgba(0, 0, 0, 0)") probs.push("body background unstyled");
    if (s.heroH !== null && s.heroH < 300) probs.push("hero height " + s.heroH);
    if (s.input.h !== null && (s.input.h < 44 || s.input.r < 8 || s.input.submitH < 44))
      probs.push("form controls unstyled " + JSON.stringify(s.input));
    for (const [sel, want] of Object.entries(w === 1440 ? EXPECT_1440[base] || {} : {})) {
      const got = s.cols[sel];
      if (!(typeof want === "function" ? typeof got === "number" && want(got) : got === want))
        probs.push(`${sel} columns ${got}, expected ${want}`);
    }
    if (w === 375)
      for (const [sel, got] of Object.entries(s.cols))
        if (
          typeof got === "number" &&
          got > 2 &&
          sel !== ".contact-v2__panel" &&
          sel !== ".sector-tiles" &&
          sel !== ".site-footer__grid" &&
          sel !== ".filter-bar"
        )
          probs.push(`${sel} has ${got} columns on a phone`);
    ok(
      probs.length === 0,
      `${pg} @${w}: ${probs.length ? probs.join(" | ") : "styled as designed"}`,
    );
  }
  await p.close();
}
// Self-test: the detector must flag a page whose V2 stylesheet is stale/missing.
{
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await p.route("**/css/premium.css*", (r) =>
    r.fulfill({ status: 200, contentType: "text/css", body: "/* stale */ .hero{min-height:1px}" }),
  );
  await p.goto(BASE + "index.html", { waitUntil: "networkidle" });
  const s = await p.evaluate(styleProbe);
  ok(
    s.orphans.length > 10 && s.cols[".stats-band__list"] !== 4,
    `self-test: stale premium.css is detected (${s.orphans.length} unstyled classes)`,
  );
  await p.close();
}

/* -------------------------------------------------------------- client changes 2026-11-16 */
section("client feedback: Careers removed, About hero right, Projects hero framing");
{
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  let careerLinks = 0;
  for (const pg of PAGES) {
    await p.goto(BASE + pg, { waitUntil: "networkidle" });
    careerLinks += await p.evaluate(
      () =>
        [...document.querySelectorAll("a[href]")].filter(
          (a) =>
            /career/i.test(a.getAttribute("href")) ||
            /^(careers|الوظائف)$/i.test(a.textContent.trim()),
        ).length,
    );
  }
  ok(
    careerLinks === 0,
    `no Careers links or labels on any of ${PAGES.length} pages (${careerLinks})`,
  );
  for (const pre of ["", "en/"]) {
    await p.goto(BASE + pre + "index.html", { waitUntil: "networkidle" });
    const nav = await p.evaluate(() =>
      [...document.querySelectorAll("#site-nav a.site-nav__link")].map((a) =>
        a.getAttribute("href").replace(/^.*\//, ""),
      ),
    );
    ok(
      nav.join() === ",about.html,divisions.html,services.html,projects.html",
      `${pre || "en/"}navigation top level: ${nav.join(", ")}`,
    );
    const menus = await p.evaluate(() =>
      [...document.querySelectorAll("#site-nav .site-menu")].map((m) =>
        [...m.querySelectorAll("a")].map((a) => a.getAttribute("href").replace(/^.*\//, "")),
      ),
    );
    ok(
      menus.length === 2 &&
        menus[0].join() === "about.html,team.html" &&
        menus[1].join() ===
          "technology-digital-solutions.html,construction-contracting.html,travel-tourism.html,business-setup.html,food-solutions.html,business-management.html,divisions.html",
      `${pre || "en/"}navigation dropdowns: About (2 links) and Divisions (6 divisions + overview)`,
    );
    const cta = await p.evaluate(() => {
      const a = document.querySelector(".site-header__cta");
      return a && a.getAttribute("href").replace(/^.*\//, "");
    });
    ok(cta === "contact.html", `${pre || "en/"}header CTA links to the contact page`);
    const hidden = await p.evaluate(
      () =>
        document.querySelectorAll(
          'header a[href$="partners.html"], footer a[href$="partners.html"]',
        ).length,
    );
    ok(hidden === 0, `${pre || "en/"}Clients & Partners is not linked from header or footer`);
    const r = await p.request.get(BASE + pre + "careers.html", { maxRedirects: 0 });
    ok(
      r.status() === 301 && new URL(r.headers().location, BASE).pathname === "/" + pre,
      `${pre || "ar/"}careers.html is not in the site: 301 to the home page (${r.status()})`,
    );
  }
  const sitemap = await (await p.goto(BASE + "sitemap.xml")).text();
  ok(
    !/career/i.test(sitemap) && (sitemap.match(/<url>/g) || []).length === 28,
    "sitemap: 28 URLs (14 pages × 2 languages), no Careers",
  );
  await p.close();
}
// About + Divisions heroes: text group at the start edge of the content column
// (left in English, right in Arabic), same edge as the photo heroes.
for (const pre of ["", "en/"]) {
  for (const w of [1920, 1870, 1440, 1024, 768, 375, 320]) {
    const p = await browser.newPage({ viewport: { width: w, height: 900 } });
    for (const pg of ["about.html", "divisions.html", "services.html", "team.html"]) {
      await p.goto(BASE + pre + pg, { waitUntil: "networkidle" });
      const a = await p.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const rtl = document.dir === "rtl";
        const c = document.querySelector(".f-hero__content");
        const box = c.getBoundingClientRect();
        const kids = [...c.children].map((k) => k.getBoundingClientRect());
        const startGap = (r) => Math.round(rtl ? vw - r.right : r.left);
        return {
          align: getComputedStyle(c).textAlign,
          column: startGap(box),
          flush: kids.every((k) => Math.abs(startGap(k) - startGap(box)) < 2),
          // text must stay on its own half (not centred)
          wrongHalf: kids.filter((k) => (rtl ? k.right < vw / 2 : k.left > vw / 2)).length,
          titleLines: (() => {
            const t = document.querySelector(".f-hero__title");
            return Math.round(
              t.getBoundingClientRect().height / parseFloat(getComputedStyle(t).lineHeight),
            );
          })(),
        };
      });
      const expectCol = Math.max(16, Math.round((w - 1240) / 2));
      ok(
        a.align === "start" &&
          a.flush &&
          a.wrongHalf === 0 &&
          Math.abs(a.column - expectCol) <= 60 &&
          a.titleLines <= (w < 480 ? 4 : 2),
        `${pre || "en/"}${pg.replace(".html", "")} hero @${w}: text at the ${pre ? "right" : "left"} edge of the content column (${a.column}px, ${a.titleLines} title lines)`,
      );
    }
    await p.close();
  }
}

// Full-width photo heroes (Projects, Partners, Contact), client direction 2026-11-16.
section("photo heroes: full-width image, text side per language, subject visible");
for (const pre of ["", "en/"]) {
  for (const w of [1920, 1870, 1440, 1024, 768, 375, 320]) {
    const p = await browser.newPage({ viewport: { width: w, height: 900 } });
    for (const pg of ["projects.html", "partners.html", "contact.html"]) {
      await p.goto(BASE + pre + pg, { waitUntil: "networkidle" });
      const h = await p.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const frame = document.querySelector(".photo-hero__frame").getBoundingClientRect();
        const img = document.querySelector(".photo-hero__media");
        const box = img.getBoundingClientRect();
        const cs = getComputedStyle(img);
        // Rendered photo size under object-fit: cover, and how much of it is visible.
        const nat = img.naturalWidth / img.naturalHeight;
        const scale = Math.max(box.width / img.naturalWidth, box.height / img.naturalHeight);
        const rw = img.naturalWidth * scale;
        const rh = img.naturalHeight * scale;
        const [px, py] = cs.objectPosition.split(" ").map((v) => parseFloat(v) / 100);
        const ox = box.left + (box.width - rw) * px;
        const oy = box.top + (box.height - rh) * py;
        const visTop = Math.max(box.top, frame.top);
        const content = document.querySelector(".photo-hero__content");
        const kids = [...content.children].map((k) => k.getBoundingClientRect());
        const text = {
          left: Math.min(...kids.map((k) => k.left)),
          right: Math.max(...kids.map((k) => k.right)),
          top: Math.min(...kids.map((k) => k.top)),
          bottom: Math.max(...kids.map((k) => k.bottom)),
        };
        // SOLID CROWN sign on the Contact photo: ~64–90% x, ~26–58% y of the image.
        const sign = {
          left: ox + rw * 0.64,
          right: ox + rw * 0.9,
          top: oy + rh * 0.26,
          bottom: oy + rh * 0.58,
        };
        // Tight rectangles of the rendered text lines (blocks may be wider than their text).
        const lines = [...content.children].flatMap((k) => {
          const r = document.createRange();
          r.selectNodeContents(k);
          return [...r.getClientRects()];
        });
        const overlapSign = lines.some(
          (t) =>
            !(
              t.right < sign.left ||
              t.left > sign.right ||
              t.bottom < sign.top ||
              t.top > sign.bottom
            ),
        );
        return {
          fit: cs.objectFit,
          visW: Math.round((Math.min(box.width, rw) / rw) * 100),
          visH: Math.round((Math.min(box.bottom - visTop, rh) / rh) * 100),
          natOk: Math.abs(nat - +img.getAttribute("width") / +img.getAttribute("height")) < 0.01,
          fullWidth: Math.round(frame.width) === vw,
          align: getComputedStyle(content).justifyItems,
          side: document.dir === "rtl" ? vw - text.right : text.left,
          // The copy aligns to the site's content column (same edge as the header logo).
          column: (() => {
            const c = content.getBoundingClientRect();
            return document.dir === "rtl" ? vw - c.right : c.left;
          })(),
          onImage: text.bottom > box.top,
          overlapSign,
        };
      });
      const name = `${pre || "en/"}${pg.replace(".html", "")} @${w}`;
      const probs = [];
      if (!h.natOk || !(h.fit === "cover" || h.visW === 100)) probs.push("image distorted");
      if (!h.fullWidth) probs.push("not full width");
      if (h.visW < 85 || h.visH < 40)
        probs.push(`only ${h.visW}% × ${h.visH}% of the photo visible`);
      if (Math.abs(h.side - h.column) > 2 || h.column > Math.max(80, (w - 1240) / 2 + 2))
        probs.push(`text ${h.side}px from its start edge (column ${h.column}px)`);
      if (!h.onImage) probs.push("text not over the image");
      if (pg === "contact.html" && h.overlapSign) probs.push("text covers the SOLID CROWN sign");
      ok(
        probs.length === 0,
        `${name}: ${probs.length ? probs.join(" | ") : `photo ${h.visW}% × ${h.visH}% visible, text at start edge (${h.side}px)`}`,
      );
    }
    await p.close();
  }
}

/* -------------------------------------------------------------- static references */
// Every local reference in deployable HTML/CSS/JS (src, srcset, href, url(), asset strings,
// sitemap URLs) must resolve to a real file; catches missing images, fonts, CSS or pages.
section("static references: images, fonts, CSS, JS and pages exist");
{
  const { readFileSync, readdirSync, existsSync } = await import("node:fs");
  const { join, dirname, normalize } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const ROOT = fileURLToPath(new URL("..", import.meta.url));
  const html = [
    ...readdirSync(ROOT).filter((f) => f.endsWith(".html")),
    ...readdirSync(join(ROOT, "en"))
      .filter((f) => f.endsWith(".html"))
      .map((f) => "en/" + f),
  ];
  const listDir = (d) =>
    readdirSync(join(ROOT, d))
      .filter((f) => /\.(css|js)$/.test(f))
      .map((f) => d + "/" + f);
  const missing = new Set();
  let checked = 0;
  const check = (from, ref) => {
    ref = ref.trim().split(/[?#]/)[0];
    if (!ref || /^(https?:|mailto:|tel:|data:|\/\/|#|javascript:)/.test(ref) || ref.includes("${"))
      return;
    const target = ref.startsWith("/") ? join(ROOT, ref) : join(ROOT, dirname(from), ref);
    checked++;
    const path =
      target.endsWith("/") || !/\.[a-z0-9]+$/i.test(target) ? join(target, "index.html") : target;
    if (!existsSync(normalize(path))) missing.add(`${from} → ${ref}`);
  };
  for (const f of html) {
    const s = readFileSync(join(ROOT, f), "utf8");
    for (const m of s.matchAll(/\b(src|href|content)="([^"]+)"/g)) {
      const [, attr, val] = m;
      if (attr === "content" && !val.startsWith("https://solidcrown.online/")) continue; // only og:image / og:url
      if (/^[a-z]+:/.test(val) && !val.startsWith("https://solidcrown.online/")) continue;
      check(f, val.replace("https://solidcrown.online/", "/"));
    }
    for (const m of s.matchAll(/\b(?:srcset|imagesrcset)="([^"]+)"/g))
      for (const part of m[1].split(",")) check(f, part.trim().split(/\s+/)[0]);
  }
  for (const f of listDir("css"))
    for (const m of readFileSync(join(ROOT, f), "utf8").matchAll(
      /url\(\s*["']?([^"')]+)["']?\s*\)/g,
    ))
      check(f, m[1]);
  for (const f of listDir("js"))
    for (const m of readFileSync(join(ROOT, f), "utf8").matchAll(
      /["'`]((?:\.\.\/)?assets\/[^"'`$]+)["'`]/g,
    ))
      check("index.html", m[1]);
  for (const m of readFileSync(join(ROOT, "sitemap.xml"), "utf8").matchAll(
    /https:\/\/solidcrown\.online\/([^"<\s]*)/g,
  ))
    check("index.html", "/" + m[1]);
  ok(
    missing.size === 0,
    `${checked} references checked; missing: ${missing.size ? [...missing].join(" | ") : "none"}`,
  );
}

/* -------------------------------------------------------------- six divisions (PDF v2) */
// The official profile lists six sectors in this order; every listing must match it.
section("six divisions: listings, links and detail pages (company brief)");
{
  const SLUGS = [
    "technology-digital-solutions",
    "construction-contracting",
    "travel-tourism",
    "business-setup",
    "food-solutions",
    "business-management",
  ];
  const CARD = {
    en: [
      "Technology & Digital Transformation",
      "Construction & Real Estate",
      "Travel, Tourism & Events",
      "Business Setup & Corporate Services",
      "Food Solutions",
      "Business & Operational Management",
    ],
    ar: [
      "التكنولوجيا والتحول الرقمي",
      "المقاولات والعقارات",
      "السياحة والسفر والفعاليات",
      "تأسيس الشركات والخدمات المؤسسية",
      "الحلول الغذائية",
      "حلول الأعمال والإدارة التشغيلية",
    ],
  };
  const FULL = {
    en: [...CARD.en.slice(0, 2), "Travel, Tourism & Event Management", ...CARD.en.slice(3)],
    ar: [...CARD.ar.slice(0, 2), "السياحة والسفر وإدارة الفعاليات", ...CARD.ar.slice(3)],
  };
  // Supplied service bullets per division (business setup: 8 categories).
  const SERVICES = [5, 4, 6, 8, 4, 5];
  const EXPERIENCE = [3, 3, 5, 0, 1, 1];
  const SECTOR = ["technology", "construction", "travel", "setup", "food", "operations"];
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  for (const pre of ["", "en/"]) {
    const L = pre ? "en" : "ar";
    for (const pg of ["index.html", "divisions.html"]) {
      await p.goto(BASE + pre + pg, { waitUntil: "networkidle" });
      const c = await p.evaluate(() =>
        [...document.querySelectorAll(".division-card, .division-row")].map((a) => {
          const link = a.matches("a") ? a : a.querySelector(".division-row__title a");
          const title = a.querySelector(".division-card__title, .division-row__title");
          return {
            href: link.getAttribute("href").replace(/\.html$/, ""),
            name: title.textContent.trim().replace(/\s+/g, " "),
          };
        }),
      );
      ok(
        c.map((x) => x.href).join() === SLUGS.join() &&
          c.map((x) => x.name).join("|") === CARD[L].join("|"),
        `${L}/${pg}: 6 division cards in brief order (${c.map((x) => x.name).join(", ")})`,
      );
    }
    await p.goto(BASE + pre + "divisions.html", { waitUntil: "networkidle" });
    const m = await p.evaluate(() =>
      [...document.querySelectorAll(".division-row")].map((row) =>
        row
          .querySelector(".division-row__title a")
          .getAttribute("href")
          .replace(/\.html$/, ""),
      ),
    );
    ok(m.join() === SLUGS.join(), `${L}/divisions.html: overview lists all 6 divisions with links`);
    await p.goto(BASE + pre + "services.html", { waitUntil: "networkidle" });
    const sv = await p.evaluate(() =>
      [...document.querySelectorAll(".matrix__col")].map((col) => ({
        href: col
          .querySelector(".matrix__head a")
          .getAttribute("href")
          .replace(/\.html$/, ""),
        items: col.querySelectorAll(".matrix__list li").length,
      })),
    );
    ok(
      sv.map((x) => x.href).join() === SLUGS.join() && sv.every((x, i) => x.items === SERVICES[i]),
      `${L}/services.html: every supplied service listed (${sv.map((x) => x.items).join("/")})`,
    );
    await p.goto(BASE + pre + "about.html", { waitUntil: "networkidle" });
    const tiles = await p.evaluate(() =>
      [...document.querySelectorAll("a.sector-tile")].map((a) =>
        a.getAttribute("href").replace(/\.html$/, ""),
      ),
    );
    ok(tiles.join() === SLUGS.join(), `${L}/about.html: 6 sector tiles link to their pages`);
    for (const [i, slug] of SLUGS.entries()) {
      await p.goto(BASE + pre + slug + ".html", { waitUntil: "networkidle" });
      const d = await p.evaluate(() => ({
        crumbs: document.querySelectorAll(".breadcrumb li").length,
        current: document.querySelector(".breadcrumb [aria-current=page]")?.textContent.trim(),
        h1: document.querySelectorAll("h1").length,
        navActive: document.querySelector(".site-header [aria-current=page]")?.getAttribute("href"),
        cta: document
          .querySelector(".closing-cta a[href*='contact.html?sector=']")
          ?.getAttribute("href"),
        services: document.querySelectorAll('[aria-labelledby="services-title"] .matrix__list li')
          .length,
        chips: document.querySelectorAll(".chip-list li").length,
        exp: document.querySelectorAll(".exp-card").length,
        note: !!document.querySelector(".note"),
        setupCards: document.querySelectorAll(".setup-card").length,
        setupBullets: document.querySelectorAll(".setup-card .matrix__list li").length,
        why: document.querySelectorAll('[aria-labelledby="setup-why-title"] .matrix__list li')
          .length,
        hundred: /100\+/.test(document.querySelector(".exp-highlight")?.textContent || ""),
      }));
      const common =
        d.crumbs === 3 &&
        d.current === FULL[L][i] &&
        d.h1 === 1 &&
        (d.navActive || "").endsWith(`${slug}.html`) &&
        d.cta === `contact.html?sector=${SECTOR[i]}`;
      const specific =
        slug === "business-setup"
          ? d.setupCards === 8 && d.setupBullets === 40 && d.why === 5 && d.hundred && d.note
          : d.services === SERVICES[i] && d.chips >= 5 && d.exp === EXPERIENCE[i] && !d.note;
      ok(
        common && specific,
        `${L}/${slug}: breadcrumb, 1 h1, CTA to the contact form, ${slug === "business-setup" ? "8 categories / 40 bullets / 5 reasons / 100+ clients / disclaimer" : `${d.services} services, ${d.chips} expertise areas, ${d.exp} experience cards`}`,
      );
    }
  }
  // No fabricated statistics, unapproved names or outdated wording anywhere.
  let bad = [];
  for (const pg of PAGES) {
    await p.goto(BASE + pg, { waitUntil: "networkidle" });
    const hit = await p.evaluate(() => {
      const meta = [...document.querySelectorAll("meta[content], title")]
        .map((m) => m.content || m.textContent)
        .join(" ");
      const tpl = [...document.querySelectorAll("template")]
        .map((t) => t.content.textContent)
        .join(" ");
      return (document.body.innerText + " " + meta + " " + tpl).match(
        /\b15\+|100%|Completed Projects|Client Satisfaction|Royal Vacation|Royal Software|RateHawk|Hotelbeds|\bTBO\b|SPIMACO|AmrOx|القصيبي|Riyadh Business Center|Luxury Travel Platform|Premium Hotel|Hospitality|General Services|الضيافة|الخدمات العامة|سوليد كراون|مشروعات منفذة بالكامل|Names and logos|Once approvals|will be added to this page|owners’ approval|without their approval|الأسماء والشعارات|بعد اعتماد|بموافقتهم/gi,
      );
    });
    if (hit) bad.push(`${pg}: ${[...new Set(hit)].join(", ")}`);
  }
  ok(
    bad.length === 0,
    `no invented statistics, unapproved client names or retired wording (${bad.join(" | ") || "none"})`,
  );
  await p.close();
}

/* -------------------------------------------------------------- redesign */
const isAlt = (alt, ar) => (ar ? /[؀-ۿ]/.test(alt || "") : /^Illustrative image/.test(alt || ""));
section(
  "redesign: Food image, closing CTA, statistics, footer, Clients & Partners, WhatsApp cards",
);
{
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  for (const pre of ["", "en/"]) {
    const L = pre ? "en" : "ar";
    // Food Solutions cover image: same size / ratio / radius as the other division cards.
    for (const pg of ["index.html", "divisions.html"]) {
      await p.goto(BASE + pre + pg, { waitUntil: "networkidle" });
      const imgs = await p.evaluate(() => {
        const list = [...document.querySelectorAll(".division-card__img, .division-row__img")];
        list.forEach((i) => i.scrollIntoView({ block: "center" }));
        return list.map((i) => {
          const cs = getComputedStyle(i);
          const r = i.getBoundingClientRect();
          const box = (
            i.closest(".division-card__media, .division-row__media") || i
          ).getBoundingClientRect();
          return {
            src: i.currentSrc.replace(/^.*\//, ""),
            w: i.getAttribute("width"),
            h: i.getAttribute("height"),
            fit: cs.objectFit,
            ok: i.complete && i.naturalWidth > 0,
            alt: i.getAttribute("alt"),
            ratio: +(box.width / box.height).toFixed(2),
            radius: getComputedStyle(i.closest(".division-card__media, .division-row__media") || i)
              .borderTopLeftRadius,
            r: [r.width, r.height],
          };
        });
      });
      const food = imgs[4];
      const rest = imgs.filter((_, i) => i !== 4);
      ok(
        imgs.length === 6 &&
          imgs.every((i) => i.ok && i.fit === "cover") &&
          /^food-solutions-/.test(food.src) &&
          food.w === rest[0].w &&
          food.h === rest[0].h &&
          rest.every((i) => i.ratio === food.ratio && i.radius === food.radius),
        `${L}/${pg}: Food Solutions card uses the new image (${food?.src}) with the same size, ratio and radius as the other five`,
      );
      ok(
        isAlt(food.alt, L === "ar") && rest.every((i) => !/food-solutions/.test(i.src)),
        `${L}/${pg}: Food image alt is localized (${food.alt})`,
      );
    }
    await p.goto(BASE + pre + "food-solutions.html", { waitUntil: "networkidle" });
    const fd = await p.evaluate(() => {
      const imgs = [...document.querySelectorAll("main img")].filter((i) =>
        /food-/.test(i.currentSrc),
      );
      return {
        n: imgs.length,
        ok: imgs.every((i) => i.complete && i.naturalWidth > 0),
        webp: imgs.every((i) => /\.webp$/.test(i.currentSrc)),
        alts: imgs.map((i) => i.getAttribute("alt")),
        placeholder: !!document.querySelector(".curved-media--art, .d-about__art"),
      };
    });
    ok(
      fd.n >= 1 && fd.ok && fd.webp && !fd.placeholder,
      `${L}/food-solutions: real food image(s) (${fd.n}) in WebP, no placeholder artwork`,
    );

    // Closing CTA is separate from the four approved statistics, never overlapping.
    for (const pg of ["index.html", "about.html", "services.html", "travel-tourism.html"]) {
      await p.goto(BASE + pre + pg, { waitUntil: "networkidle" });
      const g = await p.evaluate(() => {
        const stats = document.querySelector(".stats-band");
        const cta = document.querySelector(".closing-cta");
        const r = (e) => e && e.getBoundingClientRect();
        const a = r(stats);
        const b = r(cta);
        return {
          stats: stats
            ? stats.querySelectorAll(".stats-band__item, .stats-band__list > *").length
            : 0,
          cta: cta ? 1 : 0,
          ctaCount: document.querySelectorAll(".closing-cta").length,
          overlap: a && b ? !(a.bottom <= b.top || b.bottom <= a.top) : false,
          inside: stats && cta ? stats.contains(cta) || cta.contains(stats) : false,
        };
      });
      const wantStats = pg === "index.html" || pg === "about.html" ? 4 : 0;
      const wantCta = pg === "index.html" || pg === "about.html" ? 0 : 1;
      ok(
        g.stats === wantStats && g.ctaCount === wantCta && !g.overlap && !g.inside,
        `${L}/${pg}: ${g.stats} statistics, ${g.ctaCount} closing CTA, no overlap`,
      );
    }
    // CTA is not repeated on Contact, Divisions, Team, Partners or the home page.
    for (const pg of [
      "contact.html",
      "divisions.html",
      "team.html",
      "partners.html",
      "index.html",
    ]) {
      await p.goto(BASE + pre + pg, { waitUntil: "networkidle" });
      ok((await p.locator(".closing-cta").count()) === 0, `${L}/${pg}: no repeated closing CTA`);
    }
    // Statistics: only the four approved figures.
    await p.goto(BASE + pre + "index.html", { waitUntil: "networkidle" });
    const nums = await p.evaluate(() =>
      [...document.querySelectorAll(".stats-band__list > *")].map((e) =>
        e.textContent.replace(/\s+/g, " ").trim(),
      ),
    );
    ok(
      nums.length === 4 &&
        /6/.test(nums[0]) &&
        /10\+|١٠\+/.test(nums[1]) &&
        /100\+|١٠٠\+/.test(nums[2]) &&
        /2|٢/.test(nums[3]),
      `${L}/index: four approved statistics (${nums.map((n) => n.slice(0, 8)).join(" | ")})`,
    );
    // Footer: compact, no vertical dividers or wave.
    const ft = await p.evaluate(() => {
      const f = document.querySelector(".site-footer");
      const r = f.getBoundingClientRect();
      const borders = [...f.querySelectorAll("*")]
        .filter((e) => {
          const cs = getComputedStyle(e);
          return (
            parseFloat(cs.borderInlineStartWidth) > 0 || parseFloat(cs.borderInlineEndWidth) > 0
          );
        })
        .filter((e) => !e.matches(".social a, .social a *, .btn, .btn *")).length;
      return { h: Math.round(r.height), borders, wave: !!f.querySelector(".wave, [class*=wave]") };
    });
    ok(
      ft.h <= 520 && ft.borders === 0 && !ft.wave,
      `${L}: footer compact (${ft.h}px), no vertical separators, no wave`,
    );
    // Clients & Partners: route kept, no internal/approval notes.
    await p.goto(BASE + pre + "partners.html", { waitUntil: "networkidle" });
    const pt = await p.evaluate(() => ({
      status: document.title,
      sections: document.querySelectorAll("main section").length,
      text: document.querySelector("main").innerText,
    }));
    ok(
      pt.sections >= 2 && !/approval|approved|logos|الشعارات|اعتماد/i.test(pt.text),
      `${L}/partners: page kept, no internal approval notes (${pt.sections} sections)`,
    );
    // WhatsApp and phone cards on Contact + Home are links.
    for (const pg of ["contact.html", "index.html"]) {
      await p.goto(BASE + pre + pg, { waitUntil: "networkidle" });
      const c = await p.evaluate(() => ({
        wa: [...document.querySelectorAll("main a[href^='https://wa.me/966547387986']")].map(
          (a) => ({
            t: a.target,
            rel: a.rel,
            text: a.textContent.replace(/\s+/g, " ").trim(),
          }),
        ),
        tel: [...document.querySelectorAll("main a[href='tel:+966547387986']")].length,
      }));
      ok(
        c.wa.length >= 1 && c.wa[0].t === "_blank" && /noopener/.test(c.wa[0].rel) && c.tel >= 1,
        `${L}/${pg}: clickable WhatsApp card (wa.me, new tab, noopener) and tel: card`,
      );
    }
  }
  await p.close();
}

/* -------------------------------------------------------------- our clients */
section("our clients: home page section, seven logos, layout at every width");
{
  const LOGOS = [
    "spimaco",
    "amarox",
    "tabuk-pharmaceuticals",
    "arac-healthcare",
    "madxia-pharmaceuticals",
    "gulf-cooperation-council",
    "blu-blu-north-coast",
  ];
  const TEXT = {
    ar: ["عملاؤنا", "ثقة المؤسسات الرائدة", "نبني علاقات مستدامة مع عملائنا عبر مختلف القطاعات."],
    en: [
      "Our Clients",
      "Trusted by Leading Organizations",
      "Building lasting relationships across diverse industries.",
    ],
  };
  for (const pre of ["", "en/"]) {
    const L = pre ? "en" : "ar";
    for (const w of [320, 375, 390, 480, 768, 1024, 1440, 1920]) {
      const p = await browser.newPage({
        viewport: { width: w, height: 900 },
        reducedMotion: "reduce",
      });
      await p.goto(BASE + pre, { waitUntil: "networkidle" });
      await p.locator("#clients").scrollIntoViewIfNeeded();
      await p.waitForTimeout(250);
      const m = await p.evaluate(() => {
        const sec = document.getElementById("clients");
        const vw = document.documentElement.clientWidth;
        const cards = [...sec.querySelectorAll(".client-card")];
        const rows = {};
        cards.forEach((c) => {
          const r = c.getBoundingClientRect();
          (rows[Math.round(r.top)] ||= []).push(r);
        });
        const grid = sec.querySelector(".clients__grid").getBoundingClientRect();
        const rowList = Object.values(rows);
        const last = rowList.at(-1);
        const lastCenter =
          (Math.min(...last.map((r) => r.left)) + Math.max(...last.map((r) => r.right))) / 2;
        const gridCenter = (grid.left + grid.right) / 2;
        const imgs = cards.map((c) => {
          const i = c.querySelector("img");
          const a = i.getBoundingClientRect();
          const b = c.getBoundingClientRect();
          return {
            src: i.getAttribute("src").replace(/^.*\//, "").replace(".webp", ""),
            loaded: i.complete && i.naturalWidth > 0,
            inside:
              a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom,
            distort: Math.abs(a.width / a.height - i.naturalWidth / i.naturalHeight) > 0.06,
            fit: getComputedStyle(i).objectFit,
            alt: i.getAttribute("alt"),
            h: a.height,
          };
        });
        const overlap = cards.some((c, i) =>
          cards.some((d, j) => {
            if (j <= i) return false;
            const a = c.getBoundingClientRect();
            const b = d.getBoundingClientRect();
            return !(
              a.right <= b.left + 0.5 ||
              b.right <= a.left + 0.5 ||
              a.bottom <= b.top + 0.5 ||
              b.bottom <= a.top + 0.5
            );
          }),
        );
        const heads = [...sec.querySelectorAll(".clients__label, h2, .clients__lead")].map((e) =>
          e.textContent.trim(),
        );
        return {
          ovf: document.documentElement.scrollWidth - vw,
          rows: rowList.map((r) => r.length),
          heights: [...new Set(cards.map((c) => Math.round(c.getBoundingClientRect().height)))],
          centered: Math.abs(lastCenter - gridCenter) < 2,
          imgs,
          overlap,
          heads,
          prev: sec.previousElementSibling?.id,
          next: sec.nextElementSibling?.id,
        };
      });
      const want = w >= 768 ? [4, 3] : [2, 2, 2, 1];
      const order = m.imgs.map((i) => i.src);
      const probs = [];
      if (order.join() !== LOGOS.join()) probs.push("logo order " + order.join());
      if (m.heads.join("|") !== TEXT[L].join("|")) probs.push("text " + m.heads.join("|"));
      if (m.rows.join() !== want.join()) probs.push(`rows ${m.rows} expected ${want}`);
      if (!m.centered) probs.push("last row not centred");
      if (m.heights.length !== 1) probs.push("card heights differ " + m.heights);
      if (m.ovf > 0) probs.push("horizontal overflow " + m.ovf);
      if (m.overlap) probs.push("cards overlap");
      if (m.imgs.some((i) => !i.loaded)) probs.push("logo failed to load");
      if (m.imgs.some((i) => !i.inside)) probs.push("logo clipped");
      if (m.imgs.some((i) => i.distort || i.fit !== "contain")) probs.push("logo distorted");
      if (m.imgs.some((i) => i.h < 30))
        probs.push("logo too small " + Math.min(...m.imgs.map((i) => i.h)));
      if (m.prev !== "divisions" || m.next !== "why") probs.push(`position ${m.prev} → ${m.next}`);
      ok(
        probs.length === 0,
        `${L}/ @${w}: clients section after divisions, rows ${m.rows.join("+")}, 7 logos fine${probs.length ? " | " + probs.join(" | ") : ""}`,
      );
      await p.close();
    }
    // Localized alt text for every logo, and the section exists only on the home page.
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await p.goto(BASE + pre, { waitUntil: "networkidle" });
    const alts = await p.evaluate(() =>
      [...document.querySelectorAll(".client-card img")].map((i) => i.alt),
    );
    ok(
      alts.length === 7 &&
        alts.every((a) => (L === "ar" ? /^شعار [؀-ۿ ]+$/.test(a) : /^[\x20-\x7E]+ logo$/.test(a))),
      `${L}/ localized alt text for all 7 logos (${alts.join(" | ")})`,
    );
    let leaks = 0;
    for (const pg of PAGES.filter((x) => x !== "404.html" && !/index\.html$/.test(x))) {
      if (pre ? !pg.startsWith("en/") : pg.startsWith("en/")) continue;
      await p.goto(BASE + pg, { waitUntil: "domcontentloaded" });
      leaks += await p.locator("#clients").count();
    }
    ok(leaks === 0, `${L}/ the clients section appears only on the home page`);
    await p.close();
  }
  // Motion: entrance sequence, hover effects, reduced motion, no-JS fallback.
  for (const pre of ["", "en/"]) {
    const L = pre ? "en" : "ar";
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const p = await ctx.newPage();
    const errs = [];
    p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
    p.on("pageerror", (e) => errs.push(String(e)));
    await p.goto(BASE + pre, { waitUntil: "networkidle" });
    const pos = (sel, pseudo) =>
      p.evaluate(
        ([sel, pseudo]) => {
          const e = document.querySelector(sel);
          const cs = getComputedStyle(e, pseudo || null);
          return {
            o: +cs.opacity,
            t: cs.transform,
            d: cs.transitionDelay,
            dur: cs.transitionDuration,
          };
        },
        [sel, pseudo],
      );
    // Before the section enters the viewport everything starts hidden / collapsed.
    const before = {
      label: await pos(".clients__label > span"),
      line: await pos(".clients__label", "::before"),
      h2: await pos(".clients__head .h2"),
      lead: await pos(".clients__lead"),
      card: await pos(".clients__item:nth-child(1)"),
      inview: await p.evaluate(() =>
        document.getElementById("clients").classList.contains("is-inview"),
      ),
    };
    ok(
      !before.inview &&
        before.label.o === 0 &&
        before.h2.o === 0 &&
        before.lead.o === 0 &&
        before.card.o === 0 &&
        /matrix\(0,/.test(before.line.t),
      `${L}/ entrance: label, lines, heading, description and cards start hidden`,
    );
    await p.locator("#clients").scrollIntoViewIfNeeded();
    await p.waitForFunction(() =>
      document.getElementById("clients").classList.contains("is-inview"),
    );
    const d = await p.evaluate(() => {
      const ms = (s) => (parseFloat(s) || 0) * (s.endsWith("ms") ? 1 : 1000);
      const t = (el, pseudo) => {
        const cs = getComputedStyle(el, pseudo || null);
        return {
          delay: ms(cs.transitionDelay.split(",")[0]),
          dur: ms(cs.transitionDuration.split(",")[0]),
        };
      };
      const items = [...document.querySelectorAll(".clients__item")].map((e) => t(e));
      return {
        line: t(document.querySelector(".clients__label"), "::before"),
        label: t(document.querySelector(".clients__label > span")),
        h2: t(document.querySelector(".clients__head .h2")),
        lead: t(document.querySelector(".clients__lead")),
        items,
      };
    });
    const gaps = d.items.slice(1).map((x, i) => x.delay - d.items[i].delay);
    ok(
      d.line.dur >= 700 &&
        d.line.dur <= 900 &&
        d.h2.dur >= 500 &&
        d.h2.dur <= 650 &&
        d.items.every((x) => x.dur >= 500 && x.dur <= 650) &&
        gaps.every((g) => g >= 80 && g <= 100) &&
        d.label.delay === 0 &&
        d.h2.delay > d.label.delay &&
        d.lead.delay > d.h2.delay &&
        d.items[0].delay > d.lead.delay,
      `${L}/ entrance order: label+lines → heading → description → seven cards (stagger ${gaps[0]}ms)`,
    );
    await p.waitForTimeout(2600);
    const after = await p.evaluate(() => ({
      items: [...document.querySelectorAll(".clients__item")].map((e) => {
        const cs = getComputedStyle(e);
        return +cs.opacity === 1 && cs.transform === "none";
      }),
      line: getComputedStyle(document.querySelector(".clients__label"), "::before").transform,
      h2: getComputedStyle(document.querySelector(".clients__head .h2")).opacity,
    }));
    ok(
      after.items.length === 7 &&
        after.items.every(Boolean) &&
        after.line === "none" &&
        after.h2 === "1",
      `${L}/ after the entrance all seven cards, heading and gold lines are settled and static`,
    );
    // Hover: lift 4px, logo 1.05, gold corners extend, shine runs once, glow, no layout shift.
    const card = p.locator(".client-card").nth(0);
    const rest = async () =>
      p.evaluate(() =>
        [...document.querySelectorAll(".client-card")].map((c) => {
          const r = c.getBoundingClientRect();
          return [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 10) / 10).join();
        }),
      );
    const r0 = await rest();
    const h0 = await card.evaluate((c) => ({
      reach: getComputedStyle(c).getPropertyValue("--gold-reach").trim(),
      glow: getComputedStyle(c).boxShadow,
      radius: getComputedStyle(c).borderRadius,
    }));
    await card.hover();
    await p.waitForTimeout(900);
    const h1 = await card.evaluate((c) => {
      const cs = getComputedStyle(c);
      return {
        t: cs.transform,
        reach: cs.getPropertyValue("--gold-reach").trim(),
        glow: cs.boxShadow,
        img: getComputedStyle(c.querySelector("img")).transform,
        shine: getComputedStyle(c, "::after").animationName,
        shineDur: getComputedStyle(c, "::after").animationDuration,
        iter: getComputedStyle(c, "::after").animationIterationCount,
        ph: getComputedStyle(c, "::before").opacity,
      };
    });
    const r1 = await rest();
    const neighboursStill = r0.every((v, i) => i === 0 || v === r1[i]);
    ok(
      h1.t === "matrix(1, 0, 0, 1, 0, -4)" &&
        /^matrix\(1\.05, 0, 0, 1\.05/.test(h1.img) &&
        h0.reach === "26%" &&
        h1.reach === "50%" &&
        h1.glow !== "none" &&
        h1.glow !== h0.glow &&
        h1.shine === "client-shine" &&
        h1.shineDur === "0.65s" &&
        h1.iter === "1" &&
        +h1.ph === 1 &&
        neighboursStill,
      `${L}/ hover: lift -4px, logo ×1.05, gold corners ${h0.reach}→${h1.reach}, shine once (0.65s), glow, no neighbour moves`,
    );
    ok(
      /^34px 16px( 34px 16px)?$/.test(h0.radius),
      `${L}/ asymmetric card radius kept (${h0.radius}), gold on top-left and bottom-right`,
    );
    await p.mouse.move(5, 5);
    await p.waitForTimeout(700);
    const back = await card.evaluate((c) => ({
      t: getComputedStyle(c).transform,
      reach: getComputedStyle(c).getPropertyValue("--gold-reach").trim(),
      img: getComputedStyle(c.querySelector("img")).transform,
    }));
    ok(
      back.t === "none" && back.reach === "26%" && back.img === "none",
      `${L}/ hover ends: card, gold corners and logo return smoothly to rest`,
    );
    ok(
      errs.length === 0,
      `${L}/ no console errors on the home page (${errs.join(" | ") || "none"})`,
    );
    await ctx.close();

    // Reduced motion: visible at once, nothing moves, no hover transform.
    const rctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    const rm = await rctx.newPage();
    await rm.goto(BASE + pre, { waitUntil: "networkidle" });
    const rmState = await rm.evaluate(() => {
      const items = [
        ...document.querySelectorAll(".clients__item, .clients__head .h2, .clients__lead"),
      ];
      const c = document.querySelector(".client-card");
      return {
        visible: items.every(
          (e) => +getComputedStyle(e).opacity === 1 && getComputedStyle(e).transform === "none",
        ),
        tr: getComputedStyle(c).transitionDuration,
        lines: getComputedStyle(document.querySelector(".clients__label"), "::before").transform,
      };
    });
    await rm.locator(".client-card").nth(0).scrollIntoViewIfNeeded();
    await rm.locator(".client-card").nth(0).hover();
    await rm.waitForTimeout(300);
    const rmHover = await rm
      .locator(".client-card")
      .nth(0)
      .evaluate((c) => ({
        t: getComputedStyle(c).transform,
        img: getComputedStyle(c.querySelector("img")).transform,
        shine: getComputedStyle(c, "::after").animationName,
      }));
    ok(
      rmState.visible &&
        rmState.lines === "none" &&
        rmState.tr.split(", ").every((v) => parseFloat(v) < 0.001) &&
        rmHover.t === "none" &&
        rmHover.img === "none" &&
        rmHover.shine === "none",
      `${L}/ reduced motion: content visible at once, no movement, no hover animation`,
    );
    await rctx.close();
    // Without JavaScript (no "js" class on <html>) the whole section stays visible.
    const nj = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await nj.goto(BASE + pre, { waitUntil: "networkidle" });
    const noJs = await nj.evaluate(() => {
      document.documentElement.classList.remove("js");
      document.getElementById("clients").classList.remove("is-inview");
      return [
        ...document.querySelectorAll(
          ".clients__item, .clients__head .h2, .clients__lead, .clients__label > span",
        ),
      ].every(
        (e) => +getComputedStyle(e).opacity === 1 && getComputedStyle(e).transform === "none",
      );
    });
    ok(noJs, `${L}/ without JavaScript the section content stays visible`);
    await nj.close();
  }
}

/* -------------------------------------------------------------- language folders */
section("language folders: page links stay in the current language");
{
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  for (const pg of PAGES.filter((x) => x !== "404.html")) {
    const en = pg.startsWith("en/");
    await p.goto(BASE + pg, { waitUntil: "networkidle" });
    const leaks = await p.evaluate(
      ([base, en]) =>
        [...document.querySelectorAll("a[href]")]
          .filter(
            (a) =>
              !a.closest(".lang-switch") &&
              a.href.startsWith(base) &&
              /\.html|\/$/.test(new URL(a.href).pathname),
          )
          .map((a) => new URL(a.href).pathname)
          .filter((path) => (en ? !path.startsWith("/en/") : path.startsWith("/en/"))),
      [BASE, en],
    );
    ok(
      leaks.length === 0,
      `${pg}: ${leaks.length ? "links to the other language: " + [...new Set(leaks)].join(", ") : en ? "all page links stay in /en/" : "all page links stay in Arabic (root)"}`,
    );
  }
  await p.close();
}

/* -------------------------------------------------------------- redirects */
// The local server applies the same 301 rules as production (.htaccess), so this checks the
// rule set itself: legacy /ar/ URLs map to the root in ONE hop, to a page that exists, no loops.
section("redirects: legacy /ar/ URLs, retired pages, no chains or loops");
{
  const ctx = await browser.newContext();
  const get = (path) => ctx.request.get(BASE + path.replace(/^\//, ""), { maxRedirects: 0 });
  const target = async (path) => {
    const r = await get(path);
    return r.status() === 301 ? new URL(r.headers().location, BASE).pathname : null;
  };
  const cases = [
    ["ar/", "/"],
    ["ar", "/"],
    ["ar/index.html", "/"],
    ["en", "/en/"],
    ["hospitality.html", "/divisions.html"],
    ["general-services.html", "/divisions.html"],
    ["ar/hospitality.html", "/divisions.html"],
    ["ar/general-services.html", "/divisions.html"],
    ["en/hospitality.html", "/en/divisions.html"],
    ["en/general-services.html", "/en/divisions.html"],
    ["ar/careers.html", "/"],
    ["careers.html", "/"],
    ["en/careers.html", "/en/"],
    ...EN.filter((f) => f !== "index.html").map((f) => ["ar/" + f, "/" + f]),
  ];
  for (const [from, to] of cases) {
    const got = await target(from);
    const final = got ? (await get(got)).status() : null;
    ok(got === to && final === 200, `/${from} → 301 ${to}, then 200 (no chain)`);
  }
  for (const live of ["", "about.html", "en/", "en/about.html", "404.html"]) {
    const r = await get(live);
    ok(r.status() !== 301 && r.status() !== 302, `/${live} does not redirect (no loop)`);
  }
  const unknown = await get("ar/nope.html");
  ok(
    unknown.status() === 301 && (await get("nope.html")).status() === 404,
    "/ar/nope.html → /nope.html → 404 page (single redirect)",
  );
  await ctx.close();
}

/* -------------------------------------------------------------- SEO */
section("SEO: canonical, hreflang, sitemap, robots, structured data");
{
  const { readFileSync } = await import("node:fs");
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const sm = await (await p.goto(BASE + "sitemap.xml")).text();
  const locs = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  ok(
    new Set(locs).size === locs.length && locs.length === 28,
    `sitemap: ${locs.length} unique URLs`,
  );
  let bad = [];
  for (const loc of locs) {
    const path = loc.replace(SITE, "");
    const r = await p.request.get(BASE + path, { maxRedirects: 0 });
    if (r.status() !== 200) bad.push(`${path} → ${r.status()}`);
  }
  ok(bad.length === 0, `every sitemap URL answers 200 (${bad.join(", ") || "all"})`);
  const robots = await (await p.goto(BASE + "robots.txt")).text();
  ok(
    /Allow: \//.test(robots) &&
      robots.includes(SITE + "sitemap.xml") &&
      !/Disallow: \/\s*$/m.test(robots),
    "robots.txt allows crawling and lists the sitemap",
  );
  const titles = { ar: new Map(), en: new Map() };
  const canon = new Set();
  const problems = [];
  for (const pg of PAGES.filter((x) => x !== "404.html")) {
    await p.goto(BASE + pg, { waitUntil: "domcontentloaded" });
    const d = await p.evaluate(() => ({
      lang: document.documentElement.lang,
      title: document.title,
      canonical: document.querySelector("link[rel=canonical]").href,
      robots: document.querySelector("meta[name=robots]")?.content || "",
      ld: [...document.querySelectorAll('script[type="application/ld+json"]')].map(
        (s) => s.textContent,
      ),
      ogLocale: document.querySelector('meta[property="og:locale"]').content,
      ogAlt: document.querySelector('meta[property="og:locale:alternate"]').content,
    }));
    if (titles[d.lang].has(d.title)) problems.push(`${pg}: duplicate title`);
    titles[d.lang].set(d.title, pg);
    if (canon.has(d.canonical)) problems.push(`${pg}: duplicate canonical`);
    canon.add(d.canonical);
    if (/noindex/.test(d.robots)) problems.push(`${pg}: noindex`);
    if (
      d.ogLocale !== (d.lang === "ar" ? "ar_SA" : "en_US") ||
      d.ogAlt !== (d.lang === "ar" ? "en_US" : "ar_SA")
    )
      problems.push(`${pg}: og:locale`);
    for (const raw of d.ld) {
      try {
        const j = JSON.parse(raw);
        if (JSON.stringify(j).includes("{{"))
          problems.push(`${pg}: unresolved JSON-LD placeholder`);
        if (
          j["@type"] === "BreadcrumbList" &&
          !j.itemListElement.every(
            (i) => i.item.startsWith(SITE + (d.lang === "en" ? "en/" : "")) || i.item === SITE,
          )
        )
          problems.push(`${pg}: breadcrumb URLs not in ${d.lang}`);
        if (j["@type"] === "Organization" && (d.lang === "ar") !== /[؀-ۿ]/.test(j.description))
          problems.push(`${pg}: JSON-LD description language`);
        if (
          j["@type"] === "Organization" &&
          (j.email !== "sales@solidcrown.online" || j.telephone !== "+966547387986")
        )
          problems.push(`${pg}: JSON-LD contact details`);
      } catch (e) {
        problems.push(`${pg}: invalid JSON-LD (${e.message})`);
      }
    }
  }
  ok(
    problems.length === 0,
    `28 pages: unique titles + canonicals, indexable, og:locale, valid JSON-LD (${problems.join(" | ") || "ok"})`,
  );
  await p.goto(BASE + "404.html");
  ok(
    await p.evaluate(() =>
      /noindex/.test(document.querySelector("meta[name=robots]")?.content || ""),
    ),
    "404 is noindex",
  );
  ok(
    readFileSync(new URL("../.htaccess", import.meta.url), "utf8").includes(
      "ErrorDocument 404 /404.html",
    ),
    ".htaccess keeps the 404 page",
  );
  await p.close();
}

/* -------------------------------------------------------------- RTL + overflow */
section("RTL layout + overflow at all widths");
for (const w of WIDTHS) {
  const p = await browser.newPage({ viewport: { width: w, height: 900 } });
  for (const pg of PAGES) {
    await p.goto(BASE + pg, { waitUntil: "networkidle" });
    const r = await p.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const ovf = document.documentElement.scrollWidth - vw;
      const rtl = document.dir === "rtl";
      const brand = document.querySelector(".site-header .brand").getBoundingClientRect();
      const nav = document.querySelector("#site-nav");
      const links = [...nav.querySelectorAll(".site-nav__link")].map((a) =>
        a.getBoundingClientRect(),
      );
      const bar = document.querySelector(".site-header__inner").getBoundingClientRect();
      const inline = getComputedStyle(nav).position !== "fixed";
      const wraps = inline && links.some((l) => l.height > 48);
      const outside = inline && links.some((l) => l.right > bar.right + 1 || l.left < bar.left - 1);
      return {
        ovf,
        rtl,
        brandOk: rtl ? brand.right > vw * 0.6 : brand.left < vw * 0.4,
        wraps,
        outside,
      };
    });
    if (r.ovf > 0 || !r.brandOk || r.wraps || r.outside)
      ok(
        false,
        `${pg} @${w}: overflow ${r.ovf}px, brand side ok ${r.brandOk}, nav wraps ${r.wraps}, nav outside bar ${r.outside}`,
      );
  }
  ok(true, `width ${w}: all ${PAGES.length} pages checked (failures listed above)`);
  await p.close();
}

/* -------------------------------------------------------------- reduced motion */
section("reduced motion");
{
  const p = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  await p.goto(BASE + "about.html", { waitUntil: "networkidle" });
  ok(
    await p.evaluate(() =>
      [...document.querySelectorAll("[data-reveal]")].every(
        (e) => getComputedStyle(e).opacity === "1",
      ),
    ),
    "reveal content visible",
  );
  await p.close();
}

/* -------------------------------------------------------------- default language regression */
// Arabic must open at "/" whatever the browser, device, cookies or storage say.
section("default language: no redirect from browser language, cookies or localStorage");
{
  const configs = [
    [
      "fresh session, English browser",
      { locale: "en-US", extraHTTPHeaders: { "Accept-Language": "en-US,en;q=0.9" } },
    ],
    ["fresh session, Arabic browser", { locale: "ar-EG" }],
    ["fresh session, German browser", { locale: "de-DE" }],
  ];
  const state = (p) =>
    p.evaluate(() => ({
      lang: document.documentElement.lang,
      dir: document.dir,
      path: location.pathname,
      h1: document.querySelector("h1")?.textContent.trim().length > 0,
    }));
  for (const [name, opts] of configs) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...opts });
    const p = await ctx.newPage();
    await p.goto(BASE, { waitUntil: "networkidle" });
    await p.waitForTimeout(600);
    const a = await state(p);
    ok(a.path === "/" && a.lang === "ar" && a.dir === "rtl", `${name}: / stays Arabic + RTL`);
    await p.goto(BASE + "en/", { waitUntil: "networkidle" });
    await p.waitForTimeout(600);
    const b = await state(p);
    ok(
      b.path === "/en/" && b.lang === "en" && b.dir === "ltr",
      `${name}: /en/ opens English + LTR`,
    );
    await ctx.close();
  }
  // Existing sessions that still carry an old preference (English root site / old switcher).
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US" });
  await ctx.addCookies([
    { name: "sc-lang", value: "en", url: BASE },
    { name: "lang", value: "en", url: BASE },
  ]);
  await ctx.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("__seeded")) {
        sessionStorage.setItem("__seeded", "1");
        localStorage.setItem("sc-lang", "en");
        localStorage.setItem("lang", "en");
        localStorage.setItem("language", "en");
      }
    } catch {
      /* storage unavailable */
    }
  });
  const p = await ctx.newPage();
  for (const path of ["", "about.html", "contact.html"]) {
    await p.goto(BASE + path, { waitUntil: "networkidle" });
    await p.waitForTimeout(600);
    const s = await state(p);
    ok(
      s.path === "/" + path && s.lang === "ar" && s.dir === "rtl",
      `old English preference (localStorage + cookies): /${path} stays Arabic`,
    );
  }
  ok(
    await p.evaluate(() => localStorage.getItem("sc-lang") === null),
    "the old sc-lang preference is cleared",
  );
  await p.goto(BASE + "en/about.html", { waitUntil: "networkidle" });
  ok((await state(p)).lang === "en", "English stays reachable through its direct URL");
  await ctx.close();
  // The code itself must not contain a language redirect.
  const { readFileSync } = await import("node:fs");
  for (const f of ["index.html", "en/index.html", "404.html", "js/components.js", "js/main.js"]) {
    const src = readFileSync(new URL("../" + f, import.meta.url), "utf8");
    ok(
      !/navigator\.(languages?|userLanguage)|getItem\(["']sc-lang|location\.(replace|assign)\(/.test(
        src,
      ),
      `${f}: no language detection or language redirect`,
    );
  }
}

/* -------------------------------------------------------------- 404 */
section("404 language");
{
  const p = await browser.newPage();
  const shows = (lang) =>
    p.evaluate(
      (l) =>
        document.documentElement.lang === l &&
        document.querySelector(`[data-l="${l}"] h1`).getClientRects().length === 1 &&
        !document.querySelector(`[data-l="${l === "ar" ? "en" : "ar"}"] h1`).getClientRects()
          .length,
      lang,
    );
  const r = await p.goto(BASE + "nope.html");
  ok(r.status() === 404 && (await shows("ar")), "missing URL → 404, Arabic by default");
  const r2 = await p.goto(BASE + "en/nope.html");
  ok(r2.status() === 404 && (await shows("en")), "missing URL under /en/ → 404 in English");
  await p.evaluate(() => localStorage.setItem("sc-lang", "en"));
  await p.goto(BASE + "nope.html");
  ok(await shows("ar"), "404 stays Arabic even with a stale sc-lang=en");
  await p.close();
}

await browser.close();
console.log("\nTOTAL FAILURES: " + failures());
process.exit(failures() ? 1 : 0);
