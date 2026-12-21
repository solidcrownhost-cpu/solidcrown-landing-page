// Full local QA suite (run with a local server on SC_BASE, default :8765).
//   node tests/qa.mjs
import { execFileSync } from "node:child_process";
import { chromium, axeSource, BASE, EN, PAGES, WIDTHS, ok, failures, load } from "./lib.mjs";

const SITE = "https://solidcrown.online/";
const CONTACT = {
  tel: "tel:+966547387986",
  wa: "https://wa.me/966547387986",
  mail: "mailto:Sales@solidcrown.online",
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
  const isAr = pg.startsWith("ar/");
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
      current: [...document.querySelectorAll(".site-nav [aria-current=page]")].map((a) =>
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
  const slug = pg.replace(/^ar\//, "").replace("index.html", "");
  ok(
    m.lang === (isAr ? "ar" : "en") && m.dir === (isAr ? "rtl" : "ltr"),
    `lang/dir ${m.lang}/${m.dir}`,
  );
  ok(m.title.includes(isAr ? "سوليد كرون" : "Solid Crown"), "title: " + m.title);
  ok(m.desc.length >= 50 && m.desc.length <= 170, `meta description ${m.desc.length} chars`);
  if (!is404) {
    const self = SITE + (isAr ? "ar/" : "") + slug;
    ok(m.canonical === self && m.ogUrl === self, "canonical + og:url = " + self);
    ok(
      m.alt.en === SITE + slug &&
        m.alt.ar === SITE + "ar/" + slug &&
        m.alt["x-default"] === SITE + slug,
      "hreflang en/ar/x-default reciprocal",
    );
    ok(m.ogImage?.startsWith(SITE), "og:image absolute");
    ok(m.current.length === 1, "nav aria-current: " + m.current);
    ok(m.sw === (isAr ? "en,ar*" : "en*,ar"), "language switcher EN/AR, current marked: " + m.sw);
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
    /^(Solid|Crown|EN|AR|QR|Google|iOS|Android|Sales@solidcrown\.online\.?|@solidcrown0|wa\.me(\/966547387986)?|966547387986|name@example\.com\.?|solidcrown\.online|[+\d][\d+%]*|©)$/;
  for (const f of EN) {
    await p.goto(BASE + "ar/" + f, { waitUntil: "networkidle" });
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
    ok(left.length === 0, `ar/${f}: ${left.length ? left.join(" ") : "fully Arabic"}`);
  }
  await p.close();
}

/* -------------------------------------------------------------- language switching */
section("language switching & persistence");
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(BASE + "travel-tourism.html", { waitUntil: "networkidle" });
  await p.click('.lang-switch a[data-lang="ar"]');
  await p.waitForURL("**/ar/travel-tourism.html");
  ok(
    await p.evaluate(
      () =>
        document.documentElement.lang === "ar" &&
        document.dir === "rtl" &&
        localStorage.getItem("sc-lang") === "ar",
    ),
    "AR switch on a new page keeps the page, sets rtl + sc-lang",
  );
  await p.goto(BASE + "projects.html");
  await p.waitForURL("**/ar/projects.html");
  ok(true, "saved Arabic preference redirects English URL");
  await p.click('.lang-switch a[data-lang="en"]');
  await p.waitForURL((u) => new URL(u).pathname === "/projects.html");
  ok(
    await p.evaluate(
      () => document.documentElement.lang === "en" && localStorage.getItem("sc-lang") === "en",
    ),
    "EN switch back",
  );
  await ctx.close();
  const m = await browser.newPage({ viewport: { width: 375, height: 812 } });
  await m.goto(BASE + "contact.html", { waitUntil: "networkidle" });
  await m.focus('.lang-switch a[data-lang="ar"]');
  await m.keyboard.press("Enter");
  await m.waitForURL("**/ar/contact.html");
  ok(true, "mobile: keyboard switch to Arabic");
  await m.close();
}

/* -------------------------------------------------------------- mobile nav */
section("mobile navigation (375)");
{
  const m = await browser.newPage({ viewport: { width: 375, height: 812 } });
  await m.goto(BASE + "general-services.html", { waitUntil: "networkidle" });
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
section("projects: filters + dialog");
for (const pre of ["", "ar/"]) {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await p.goto(BASE + pre + "projects.html", { waitUntil: "networkidle" });
  const count = () =>
    p.evaluate(
      () => [...document.querySelectorAll(".project-card")].filter((c) => !c.hidden).length,
    );
  ok((await count()) === 6, `${pre || "en/"}: 6 projects initially`);
  const expect = { construction: 2, travel: 2, "general-services": 1, technology: 1, all: 6 };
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
      `${pre || "en/"}filter ${f} → ${n} (${st.status})`,
    );
  }
  const descs = await p.evaluate(() =>
    [...document.querySelectorAll(".project-card__body p")].map((x) => x.textContent.trim()),
  );
  ok(
    descs.length === 6 && new Set(descs).size === 6,
    `${pre || "en/"}6 unique project descriptions`,
  );
  const dialogMatches = [];
  for (let i = 1; i <= 6; i++) {
    await p.click(`.project-card:nth-child(${i}) [data-project-open]`);
    dialogMatches.push(
      await p.evaluate((n) => {
        const dl = document.getElementById("project-dialog");
        const card = document.querySelector(`.project-card:nth-child(${n})`);
        return (
          dl.querySelector("[data-dialog-desc]").textContent ===
            card.querySelector(".project-card__body p").textContent.trim() &&
          dl.querySelector(".project-dialog__img").alt ===
            card.querySelector(".project-card__img").alt
        );
      }, i),
    );
    await p.keyboard.press("Escape");
  }
  ok(
    dialogMatches.every(Boolean),
    `${pre || "en/"}View More shows each card's own description and image`,
  );
  await p.click(".project-card:nth-child(2) [data-project-open]");
  const d = await p.evaluate(() => {
    const dl = document.getElementById("project-dialog");
    return {
      open: dl.open,
      title: dl.querySelector("h2").textContent,
      card: document.querySelector(".project-card:nth-child(2) h2").textContent,
      focusIn: dl.contains(document.activeElement),
    };
  });
  ok(
    d.open && d.title === d.card && d.focusIn,
    `${pre || "en/"}View More opens dialog for "${d.title}"`,
  );
  await p.keyboard.press("Escape");
  ok(
    await p.evaluate(
      () =>
        !document.getElementById("project-dialog").open &&
        document.activeElement.matches(".project-card:nth-child(2) [data-project-open]"),
    ),
    `${pre || "en/"}Esc closes dialog, focus returns`,
  );
  await p.close();
}

/* -------------------------------------------------------------- contact form */
section("contact form (mailto)");
const FORM_URL_RE = /^mailto:Sales@solidcrown\.online\?subject=([^&]*)&body=([^&]*)$/;
const setupMailCapture = async (p) => {
  await p.evaluate(() => {
    window.__mailto = [];
    document.getElementById("contact-form").addEventListener("sc:mailto", (e) => {
      window.__mailto.push(e.detail.url);
    });
  });
};
const lastMail = (p) => p.evaluate(() => window.__mailto.at(-1) || "");
const decodeBody = (url) => {
  const m = url.match(FORM_URL_RE);
  return m ? { subject: decodeURIComponent(m[1]), body: decodeURIComponent(m[2]) } : null;
};
const fillValid = async (p) => {
  await p.fill("#cf-name", "Test User");
  await p.fill("#cf-email", "test@example.com");
  await p.fill("#cf-phone", "");
  await p.fill("#cf-message", "Hello");
};
const invalidIds = (p) =>
  p.evaluate(() => [...document.querySelectorAll('[aria-invalid="true"]')].map((e) => e.id).join());

for (const pre of ["", "ar/"]) {
  const L = pre || "en/";
  const isAr = !!pre;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: BASE.replace(/\/$/, ""),
  });
  const p = await ctx.newPage();
  await p.goto(BASE + pre + "contact.html", { waitUntil: "networkidle" });
  await setupMailCapture(p);

  // Structure + accessibility wiring
  const a11y = await p.evaluate(() => {
    const ids = ["cf-name", "cf-email", "cf-phone", "cf-message"];
    return {
      described: ids.every((id) => {
        const el = document.getElementById(id);
        return document
          .getElementById(el.getAttribute("aria-describedby"))
          ?.classList.contains("form-error");
      }),
      labelled: ids.every((id) => document.querySelector(`label[for="${id}"]`)),
      selectName: document.getElementById("cf-country").getAttribute("aria-label"),
      country: document.getElementById("cf-country").value,
      required: ["cf-name", "cf-email", "cf-message"].every(
        (id) => document.getElementById(id).required,
      ),
      recipient: document.getElementById("contact-form").dataset.recipient,
      noAction: !document.getElementById("contact-form").getAttribute("action"),
    };
  });
  ok(a11y.country === "+966", `${L}default country code +966`);
  ok(
    a11y.described && a11y.labelled && !!a11y.selectName && a11y.required,
    `${L}labels, aria-describedby errors, named country select (${a11y.selectName})`,
  );
  ok(
    a11y.recipient === "Sales@solidcrown.online" && a11y.noAction,
    `${L}recipient Sales@solidcrown.online, no server action`,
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
    (await invalidIds(p)) === "cf-name,cf-email,cf-message" &&
      e1.msgs.length === 3 &&
      e1.focus === "cf-name" &&
      e1.status &&
      e1.mail === 0,
    `${L}empty submit: 3 errors, focus first invalid, no mailto`,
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

  // Phone normalisation into the email body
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
    await p.selectOption("#cf-country", cc);
    await p.fill("#cf-phone", input);
    const before = await p.evaluate(() => window.__mailto.length);
    await p.click(".form-submit");
    const url = await lastMail(p);
    const d = decodeBody(url);
    const phoneLine = d?.body.split("\r\n")[2] || "";
    ok(
      (await p.evaluate(() => window.__mailto.length)) === before + 1 &&
        phoneLine.endsWith(": " + want),
      `${L}phone ${cc} "${input}" → "${want}" (${phoneLine})`,
    );
  }

  // Full message: special characters, Arabic, line breaks, encoding
  const NAME = 'O\'Brien & Sons <Test> "Q"';
  const MSG = "Line one\nسطر عربي & more ?=#%+ 100%\n\nEnd ✓";
  await p.selectOption("#cf-country", "+966");
  await p.fill("#cf-name", NAME);
  await p.fill("#cf-email", "test.user+tag@example.co.uk");
  await p.fill("#cf-phone", "054 738 7986");
  await p.fill("#cf-message", MSG);
  await p.click(".form-submit");
  const url = await lastMail(p);
  const d = decodeBody(url);
  const lines = d ? d.body.split("\r\n") : [];
  const labels = isAr
    ? ["الاسم الكامل", "البريد الإلكتروني", "رقم الهاتف", "الرسالة"]
    : ["Full Name", "Email Address", "Phone Number", "Message"];
  ok(!!d, `${L}mailto URL has exactly recipient + subject + body: ${url.slice(0, 80)}…`);
  ok(
    d?.subject === "New Contact Inquiry - Solid Crown" &&
      url.includes("subject=New%20Contact%20Inquiry%20-%20Solid%20Crown&"),
    `${L}subject exact and percent-encoded`,
  );
  ok(
    lines[0] === `${labels[0]}: ${NAME}` &&
      lines[1] === `${labels[1]}: test.user+tag@example.co.uk` &&
      lines[2] === `${labels[2]}: +966 547387986` &&
      lines[4] === `${labels[3]}:`,
    `${L}body labels + name/email/phone in page language`,
  );
  ok(
    d?.body.includes(MSG.replace(/\n/g, "\r\n")),
    `${L}message kept verbatim with CRLF line breaks (Arabic, & ? = # % + ✓)`,
  );
  ok(
    !/[\s<>"#]/.test(url) &&
      url.includes("%0D%0A") &&
      !/%0A(?<!%0D%0A)/.test(url.replace(/%0D%0A/g, "")),
    `${L}URL fully encoded, CRLF as %0D%0A`,
  );
  ok(!d?.body.includes("\n\n\n") && !/\r(?!\n)/.test(d?.body || ""), `${L}no stray line breaks`);

  // Status: instructions, not success; fallback address
  const st = await p.evaluate(() => {
    const s = document.getElementById("cf-status");
    const link = s.querySelector('a[href^="mailto:"]');
    return {
      shown: !s.hidden,
      focus: document.activeElement.id,
      role: s.getAttribute("role"),
      text: s.innerText,
      link: link?.getAttribute("href"),
      linkText: link?.textContent.trim(),
      linkVisible: !!link?.getClientRects().length,
    };
  });
  ok(
    st.shown && st.focus === "cf-status" && st.role === "status",
    `${L}status shown, focused, role=status`,
  );
  ok(
    /press Send in your email app|has not been sent yet|«إرسال»|لم تُرسَل رسالتك بعد/.test(st.text) &&
      !/sent successfully|successfully sent|thank you for your message|تم الإرسال|أُرسلت رسالتك/i.test(
        st.text,
      ),
    `${L}tells user to press Send; no false success claim`,
  );
  ok(
    st.link === "mailto:Sales@solidcrown.online" &&
      st.linkText === "Sales@solidcrown.online" &&
      st.linkVisible,
    `${L}fallback shows recipient address as a mailto link`,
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
    clip.includes("Sales@solidcrown.online") &&
      clip.includes("New Contact Inquiry - Solid Crown") &&
      clip.includes(NAME) &&
      clip.includes("سطر عربي") &&
      !clip.includes("\r"),
    `${L}copy button puts recipient, subject and message on the clipboard`,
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
      fb.value.includes("Sales@solidcrown.online") &&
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
  for (let i = 0; i < 5; i++) {
    await k.keyboard.press("Tab");
    order.push(
      await k.evaluate(() => document.activeElement.id || document.activeElement.className),
    );
    const id = order.at(-1);
    if (id === "cf-email") await k.keyboard.type("kb@example.com");
    if (id === "cf-message") await k.keyboard.type("Typed with the keyboard");
  }
  ok(
    order.join(">") === "cf-name>cf-email>cf-country>cf-phone>cf-message>form-submit",
    `${L}tab order: ${order.join(" > ")}`,
  );
  const ring = await k.evaluate(
    () =>
      getComputedStyle(document.activeElement).outlineStyle !== "none" ||
      getComputedStyle(document.activeElement).boxShadow !== "none",
  );
  ok(ring, `${L}visible focus indicator on submit button`);
  await k.keyboard.press("Enter");
  ok(!!decodeBody(await lastMail(k)), `${L}Enter on "Send Message" builds the mailto`);
  await k.close();

  // Mobile layout of the form
  for (const w of [320, 375, 768]) {
    const m = await browser.newPage({ viewport: { width: w, height: 800 } });
    await m.goto(BASE + pre + "contact.html", { waitUntil: "networkidle" });
    const lay = await m.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const els = [
        "#cf-name",
        "#cf-email",
        "#cf-country",
        "#cf-phone",
        "#cf-message",
        ".form-submit",
      ].map((s) => document.querySelector(s).getBoundingClientRect());
      return {
        ovf: document.documentElement.scrollWidth - vw,
        inside: els.every((r) => r.left >= 0 && r.right <= vw),
        tall: els.every((r) => r.height >= 44),
        sel:
          document.querySelector("#cf-country").scrollWidth <=
          document.querySelector("#cf-country").clientWidth + 40,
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
        ".matrix",
        ".project-grid",
        ".service-grid",
        ".service-compact-grid",
        ".vm-grid",
        ".sector-tiles",
        ".contact-v2__panel",
        ".d-about__grid",
        ".story__grid",
        ".filter-bar",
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
const EXPECT_1440 = {
  "divisions.html": { ".divisions__grid": 3, ".matrix": 3 },
  "projects.html": { ".project-grid": 3 },
  "construction-contracting.html": { ".service-compact-grid": "flex", ".d-about__grid": 2 },
  "travel-tourism.html": { ".service-compact-grid": "flex", ".d-about__grid": 2 },
  "general-services.html": { ".service-compact-grid": "flex", ".d-about__grid": 2 },
  "technology-digital-solutions.html": { ".service-compact-grid": "flex", ".d-about__grid": 2 },
  "business-management.html": { ".service-compact-grid": "flex", ".d-about__grid": 2 },
  "hospitality.html": { ".service-compact-grid": "flex", ".d-about__grid": 2 },
  "about.html": { ".vm-grid": 2, ".sector-tiles": 6, ".story__grid": 2 },
  "contact.html": { ".contact-v2__panel": 3 },
  "index.html": { ".divisions__grid": 3 },
  "partners.html": { ".divisions__grid": 3 },
};
for (const w of [1440, 375]) {
  const p = await browser.newPage({ viewport: { width: w, height: 900 } });
  for (const pg of PAGES) {
    await p.goto(BASE + pg, { waitUntil: "networkidle" });
    const s = await p.evaluate(styleProbe);
    const base = pg.replace(/^ar\//, "");
    const probs = [];
    if (s.sheets.length !== 5 || s.sheets.some((x) => x.rules < 3))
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
  await p.route("**/css/sections.css*", (r) =>
    r.fulfill({ status: 200, contentType: "text/css", body: "/* stale */ .hero{min-height:1px}" }),
  );
  await p.goto(BASE + "divisions.html", { waitUntil: "networkidle" });
  const s = await p.evaluate(styleProbe);
  ok(
    s.orphans.length > 10 && s.cols[".divisions__grid"] !== 4,
    `self-test: stale sections.css is detected (${s.orphans.length} unstyled classes)`,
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
  for (const pre of ["", "ar/"]) {
    await p.goto(BASE + pre + "index.html", { waitUntil: "networkidle" });
    const nav = await p.evaluate(() =>
      [...document.querySelectorAll("#site-nav a.site-nav__link")].map((a) =>
        a.getAttribute("href").replace(/^.*\//, ""),
      ),
    );
    ok(
      nav.join() ===
        "index.html,about.html,divisions.html,projects.html,partners.html,contact.html",
      `${pre || "en/"}navigation: ${nav.join(", ")}`,
    );
    const r = await p.goto(BASE + pre + "careers.html");
    ok(r.status() === 404, `${pre || "en/"}careers.html is not in the site (local ${r.status()})`);
  }
  const sitemap = await (await p.goto(BASE + "sitemap.xml")).text();
  ok(
    !/career/i.test(sitemap) && (sitemap.match(/<url>/g) || []).length === 24,
    "sitemap: 24 URLs, no Careers",
  );
  await p.close();
}
// About + Divisions heroes: text group at the start edge of the content column
// (left in English, right in Arabic), same edge as the photo heroes.
for (const pre of ["", "ar/"]) {
  for (const w of [1920, 1870, 1440, 1024, 768, 375, 320]) {
    const p = await browser.newPage({ viewport: { width: w, height: 900 } });
    for (const pg of ["about.html", "divisions.html"]) {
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
      const expectCol = Math.max(16, Math.round((w - 1327) / 2));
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
for (const pre of ["", "ar/"]) {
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
        const overlapSign = !(
          text.right < sign.left ||
          text.left > sign.right ||
          text.bottom < sign.top ||
          text.top > sign.bottom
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
      if (h.visW < 85 || h.visH < 75)
        probs.push(`only ${h.visW}% × ${h.visH}% of the photo visible`);
      if (Math.abs(h.side - h.column) > 2 || h.column > Math.max(80, (w - 1327) / 2 + 2))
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
    ...readdirSync(join(ROOT, "ar"))
      .filter((f) => f.endsWith(".html"))
      .map((f) => "ar/" + f),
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
section("six divisions: listings, links and detail pages (Profile AR/EN v2)");
{
  const SLUGS = [
    "travel-tourism",
    "technology-digital-solutions",
    "construction-contracting",
    "business-management",
    "hospitality",
    "general-services",
  ];
  const NAMES = {
    en: [
      "Travel & Tourism",
      "Technology",
      "General Contracting",
      "Business Management",
      "Hospitality",
      "General Services",
    ],
    ar: [
      "السياحة والسفر",
      "التقنية والحلول الرقمية",
      "المقاولات العامة",
      "إدارة الأعمال",
      "الضيافة",
      "الخدمات العامة",
    ],
  };
  const SERVICES = {
    "travel-tourism": 8,
    "technology-digital-solutions": 3,
    "construction-contracting": 2,
    "business-management": 3,
    hospitality: 2,
    "general-services": 2,
  };
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  for (const pre of ["", "ar/"]) {
    const L = pre ? "ar" : "en";
    for (const pg of ["index.html", "divisions.html", "partners.html"]) {
      await p.goto(BASE + pre + pg, { waitUntil: "networkidle" });
      const c = await p.evaluate(() =>
        [...document.querySelectorAll(".division-card")].map((a) => ({
          href: a.getAttribute("href").replace(/\.html$/, ""),
          name: a.querySelector(".division-card__title").textContent.trim(),
        })),
      );
      ok(
        c.map((x) => x.href).join() === SLUGS.join() &&
          c.map((x) => x.name).join("|") === NAMES[L].join("|"),
        `${L}/${pg}: 6 division cards in PDF order (${c.map((x) => x.name).join(", ")})`,
      );
    }
    await p.goto(BASE + pre + "divisions.html", { waitUntil: "networkidle" });
    const m = await p.evaluate(() =>
      [...document.querySelectorAll(".matrix__col")].map((col) => ({
        href: col
          .querySelector(".matrix__head a")
          .getAttribute("href")
          .replace(/\.html$/, ""),
        items: col.querySelectorAll(".matrix__list li").length,
      })),
    );
    ok(
      m.map((x) => x.href).join() === SLUGS.join() && m.every((x) => x.items === SERVICES[x.href]),
      `${L}/divisions.html: services matrix lists the PDF services for all 6 sectors`,
    );
    await p.goto(BASE + pre + "about.html", { waitUntil: "networkidle" });
    const tiles = await p.evaluate(() =>
      [...document.querySelectorAll("a.sector-tile")].map((a) =>
        a.getAttribute("href").replace(/\.html$/, ""),
      ),
    );
    const why = await p.evaluate(() => document.querySelectorAll(".why .feature-card").length);
    ok(
      tiles.join() === SLUGS.join() && why === 4,
      `${L}/about.html: 6 sector tiles link to their pages; Why Solid Crown has 4 points`,
    );
    for (const [i, slug] of SLUGS.entries()) {
      await p.goto(BASE + pre + slug + ".html", { waitUntil: "networkidle" });
      const d = await p.evaluate(() => ({
        crumbs: [...document.querySelectorAll(".breadcrumb li")].length,
        current: document.querySelector(".breadcrumb [aria-current=page]")?.textContent.trim(),
        eyebrow: document.querySelector(".f-hero .eyebrow")?.textContent.trim(),
        h1: document.querySelectorAll("h1").length,
        services: document.querySelectorAll(
          'section[aria-labelledby="services-title"] .service-compact',
        ).length,
        features: document.querySelectorAll(
          'section[aria-labelledby="features-title"] .service-compact',
        ).length,
        callout: !!document.querySelector(".d-about .callout strong"),
        navActive: document.querySelector(".site-nav [aria-current=page]")?.getAttribute("href"),
        cta: !!document.querySelector(".cta-build a[href$='contact.html']"),
      }));
      ok(
        d.crumbs === 3 &&
          d.current === NAMES[L][i] &&
          d.eyebrow === NAMES[L][i] &&
          d.h1 === 1 &&
          d.services === SERVICES[slug] &&
          d.features === (slug === "travel-tourism" ? 4 : 0) &&
          d.callout &&
          /divisions\.html$/.test(d.navActive || "") &&
          d.cta,
        `${L}/${slug}: breadcrumb, title, ${d.services} PDF services${d.features ? ", 4 key features" : ""}, "In simple terms", CTA`,
      );
    }
  }
  // No outdated "four" language anywhere (visible text or metadata).
  let stale = [];
  for (const pg of PAGES) {
    await p.goto(BASE + pg, { waitUntil: "networkidle" });
    const hit = await p.evaluate(() => {
      const meta = [...document.querySelectorAll("meta[content], title")]
        .map((m) => m.content || m.textContent)
        .join(" ");
      return (document.body.innerText + " " + meta).match(
        /\bfour (divisions|sectors|business)|\b4 (divisions|sectors)|أربعة (قطاعات|أقسام)|أقسامها الأربعة|الأربعة|سوليد كراون/gi,
      );
    });
    if (hit) stale.push(`${pg}: ${[...new Set(hit)].join(", ")}`);
  }
  ok(
    stale.length === 0,
    `no outdated four-division wording or old Arabic brand spelling (${stale.join(" | ") || "none"})`,
  );
  await p.close();
}

/* -------------------------------------------------------------- Arabic links stay Arabic */
section("Arabic pages: internal page links stay in Arabic");
{
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  for (const f of EN) {
    await p.goto(BASE + "ar/" + f, { waitUntil: "networkidle" });
    const leaks = await p.evaluate(
      (base) =>
        [...document.querySelectorAll("a[href]")]
          .filter(
            (a) =>
              !a.closest(".lang-switch") &&
              a.href.startsWith(base) &&
              /\.html|\/$/.test(new URL(a.href).pathname),
          )
          .map((a) => new URL(a.href).pathname)
          .filter((path) => !path.startsWith("/ar/")),
      BASE,
    );
    ok(
      leaks.length === 0,
      `ar/${f}: ${leaks.length ? "links to English pages: " + [...new Set(leaks)].join(", ") : "all page links stay in /ar/"}`,
    );
  }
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
      return { ovf, rtl, brandOk: rtl ? brand.right > vw * 0.6 : brand.left < vw * 0.4 };
    });
    if (r.ovf > 0 || !r.brandOk)
      ok(false, `${pg} @${w}: overflow ${r.ovf}px, brand side ok ${r.brandOk}`);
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

/* -------------------------------------------------------------- 404 */
section("404 language");
{
  const p = await browser.newPage();
  const r = await p.goto(BASE + "ar/nope.html");
  ok(r.status() === 404, "missing URL → 404");
  await p.goto(BASE + "404.html");
  ok(
    await p.evaluate(
      () =>
        document.querySelector('[data-l="en"] h1').getClientRects().length === 1 &&
        !document.querySelector('[data-l="ar"] h1').getClientRects().length,
    ),
    "404 default English only",
  );
  await p.evaluate(() => localStorage.setItem("sc-lang", "ar"));
  await p.goto(BASE + "404.html");
  ok(
    await p.evaluate(
      () =>
        document.documentElement.lang === "ar" &&
        document.querySelector('[data-l="ar"] h1').getClientRects().length === 1,
    ),
    "404 Arabic with sc-lang=ar",
  );
  await p.close();
}

await browser.close();
console.log("\nTOTAL FAILURES: " + failures());
process.exit(failures() ? 1 : 0);
