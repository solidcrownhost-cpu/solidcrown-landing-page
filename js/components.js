/* ==========================================================================
   Solid Crown — Shared components (single source of truth)
   --------------------------------------------------------------------------
   Renders the site header, footer and floating WhatsApp button into
   placeholders on every page:
     <div data-component="site-header"></div>
     <div data-component="site-footer"></div>
   Edit navigation or contact details HERE only.
   Bilingual: Arabic (primary) pages live at the site root, English pages in /en/.
   The language comes from <html lang>; <body data-root> is the relative
   path from the page to the site root ("" or "../").
   Loaded with `defer` before js/main.js.
   ========================================================================== */
(function () {
  "use strict";

  /** Client-confirmed company details. */
  const SITE = {
    name: "Solid Crown",
    url: "https://solidcrown.online",
    tagline:
      "Integrated business solutions across technology, construction, travel, company formation, food and operational management.",
    phoneDisplay: "+966 54 738 7986",
    phoneHref: "tel:+966547387986",
    whatsapp: "https://wa.me/966547387986",
    email: "sales@solidcrown.online",
    emailHref: "mailto:sales@solidcrown.online",
    instagram: "https://www.instagram.com/solidcrown0",
    instagramHandle: "@solidcrown0",
    city: "Riyadh, Kingdom of Saudi Arabia",
  };

  /**
   * Social profiles shown in the footer, in Figma order (LinkedIn, Facebook,
   * Instagram). Only entries with a client-confirmed URL are rendered; add a
   * URL to `null` entries once the company confirms the account.
   */
  const SOCIAL = [
    {
      name: "Facebook",
      icon: "facebook",
      url: "https://www.facebook.com/share/1FMoND4cck/?mibextid=wwXIfr",
    },
    { name: "Instagram", icon: "instagram", url: "https://www.instagram.com/solidcrown0" },
    {
      name: "TikTok",
      icon: "tiktok",
      url: "https://www.tiktok.com/@solidcrown0?_r=1&_t=ZS-9BLQWYzh2KS",
    },
    {
      name: "LinkedIn",
      icon: "linkedin",
      url: "https://www.linkedin.com/in/solid-crown-471b56447?utm_source=share_via&utm_content=profile&utm_medium=member_ios",
    },
  ];

  /** Footer "Quick Links" column — the four links shown in Figma. */
  const FOOTER_LINKS = ["home", "about", "divisions", "services", "setup"];

  const NAV = [
    { id: "home", href: "index.html" },
    { id: "about", href: "about.html" },
    { id: "divisions", href: "divisions.html" },
    { id: "services", href: "services.html" },
    { id: "projects", href: "projects.html" },
    { id: "setup", href: "business-setup.html" },
    { id: "partners", href: "partners.html" },
    { id: "team", href: "team.html" },
    { id: "contact", href: "contact.html" },
  ];

  /** Interface strings for the shared header/footer (page content is static HTML). */
  const STRINGS = {
    en: {
      nav: {
        home: "Home",
        about: "About Us",
        divisions: "Divisions",
        services: "Services",
        projects: "Projects",
        setup: "Business Setup",
        partners: "Clients & Partners",
        team: "Our Team",
        contact: "Contact Us",
      },
      mainNav: "Main",
      moreNav: "More pages",
      getInTouch: "Get In Touch",
      quickLinks: "Quick Links",
      followUs: "Follow Us",
      tagline: SITE.tagline,
      city: SITE.city,
      whatsapp: "WhatsApp",
      newTab: " (opens in a new tab)",
      brandHome: "Solid Crown — home",
      rights: (y) => `© ${y} Solid Crown. All rights reserved.`,
      social: (name) => `Visit Solid Crown on ${name}`,
      platforms: {
        Facebook: "Facebook",
        Instagram: "Instagram",
        TikTok: "TikTok",
        LinkedIn: "LinkedIn",
      },
      waFloat: "Chat with Solid Crown on WhatsApp",
      openMenu: "Open menu",
      closeMenu: "Close menu",
      language: "Language",
    },
    ar: {
      nav: {
        home: "الرئيسية",
        about: "من نحن",
        divisions: "قطاعات الأعمال",
        services: "الخدمات",
        projects: "المشروعات",
        setup: "تأسيس الشركات",
        partners: "العملاء والشركاء",
        team: "فريق العمل",
        contact: "تواصل معنا",
      },
      mainNav: "القائمة الرئيسية",
      moreNav: "صفحات أخرى",
      getInTouch: "تواصل معنا",
      quickLinks: "روابط سريعة",
      followUs: "تابعنا",
      tagline:
        "حلول أعمال متكاملة في التكنولوجيا والمقاولات والسياحة وتأسيس الشركات والحلول الغذائية والإدارة التشغيلية.",
      city: "الرياض، المملكة العربية السعودية",
      whatsapp: "واتساب",
      newTab: " (يفتح في علامة تبويب جديدة)",
      brandHome: "Solid Crown — الصفحة الرئيسية", // includes the visible Latin wordmark (WCAG 2.5.3)
      rights: (y) => `© ${y} سوليد كرون. جميع الحقوق محفوظة.`,
      social: (name) => `زيارة حساب سوليد كرون على ${name}`,
      platforms: {
        Facebook: "فيسبوك",
        Instagram: "إنستغرام",
        TikTok: "تيك توك",
        LinkedIn: "لينكدإن",
      },
      waFloat: "تحدث مع سوليد كرون عبر واتساب",
      openMenu: "فتح القائمة",
      closeMenu: "إغلاق القائمة",
      language: "اللغة",
    },
  };

  const LANG = document.documentElement.lang === "ar" ? "ar" : "en";
  const T = STRINGS[LANG];
  const ROOT = document.body.dataset.root || "";
  // Arabic (primary) is served from the site root, English from /en/.
  const langBase = (lang) => ROOT + (lang === "en" ? "en/" : "");
  // The home page is linked as its directory URL ("./" or "../en/"), which is also its canonical URL.
  const page = (href) => langBase(LANG) + (href === "index.html" ? "" : href) || "./";
  const pageIn = (lang, href) => langBase(lang) + (href === "index.html" ? "" : href) || "./";
  const asset = (path) => ROOT + path;
  document.documentElement.dir = LANG === "ar" ? "rtl" : "ltr";

  // Counterpart of the current page in the other language (404 → home).
  const fileName = location.pathname.split("/").pop() || "index.html";
  // Every page exists in both languages under the same file name (404 → home).
  const switchFile =
    /^[\w-]+\.html$/.test(fileName) && document.body.dataset.page !== "404"
      ? fileName
      : "index.html";
  const LANGS = [
    { code: "ar", label: "AR", name: "العربية" },
    { code: "en", label: "EN", name: "English" },
  ];
  const langSwitch = `
    <div class="lang-switch" role="group" aria-label="${T.language}">
      <span class="icon icon--globe lang-switch__icon" aria-hidden="true"></span>
      ${LANGS.map(
        (l, i) =>
          `${i ? '<span class="lang-switch__sep" aria-hidden="true">/</span>' : ""}<a class="lang-switch__link" href="${pageIn(l.code, switchFile)}" hreflang="${l.code}" lang="${l.code}" data-lang="${l.code}"${l.code === LANG ? ' aria-current="true"' : ""}>${l.label}<span class="visually-hidden"> – ${l.name}</span></a>`,
      ).join("")}
    </div>`;

  const current = document.body.dataset.page || "";
  const ext = 'target="_blank" rel="noopener noreferrer"';
  const icon = (name, extra = "") =>
    `<span class="icon icon--${name} ${extra}" aria-hidden="true"></span>`;
  const aria = (id) => (id === current ? ' aria-current="page"' : "");

  // Logo: width descriptors so the browser picks 128px or 256px by rendered size
  // (header 71px desktop / 56px tablet & mobile; footer 104px).
  const brand = ({ lazy = false, sizes = "(max-width: 1439px) 56px, 71px" } = {}) => `
    <a class="brand" href="${page("index.html")}" aria-label="${T.brandHome}">
      <img class="brand__mark" src="${asset("assets/images/brand/logo-mark-128.webp")}" srcset="${asset("assets/images/brand/logo-mark-128.webp")} 128w, ${asset("assets/images/brand/logo-mark-256.webp")} 256w" sizes="${sizes}" width="128" height="114" alt="" decoding="async"${lazy ? ' loading="lazy"' : ""}>
      <span class="brand__name"><span>Solid </span>Crown</span>
    </a>`;

  const header = `
    <header class="site-header" id="site-header">
      <div class="site-header__inner">
        ${brand()}
        <nav class="site-nav" id="site-nav" aria-label="${T.mainNav}">
          <ul class="site-nav__list" role="list">
            ${NAV.map((n) => `<li><a class="site-nav__link" href="${page(n.href)}"${aria(n.id)}>${T.nav[n.id]}</a></li>`).join("")}
          </ul>
          <div class="site-nav__drawer-foot">
            <a class="btn btn--primary btn--block" href="${page("contact.html")}">
              ${T.getInTouch} <span class="btn__badge">${icon("arrow")}</span>
            </a>
            <div class="site-nav__contact">
              <a href="${SITE.phoneHref}">${icon("phone")} <span dir="ltr">${SITE.phoneDisplay}</span></a>
              <a href="${SITE.emailHref}">${icon("mail")} ${SITE.email}</a>
              <a href="${SITE.whatsapp}" ${ext}>${icon("whatsapp")} ${T.whatsapp}<span class="visually-hidden">${T.newTab}</span></a>
            </div>
          </div>
        </nav>
        <div class="site-header__actions">
          ${langSwitch}
          <a class="btn btn--outline site-header__cta" href="${page("contact.html")}">
            ${T.getInTouch} ${icon("arrow-round")}
          </a>
          <button class="nav-toggle" type="button" aria-controls="site-nav" aria-expanded="false" aria-label="${T.openMenu}">
            ${icon("menu")}${icon("close")}
          </button>
        </div>
      </div>
    </header>`;

  const year = new Date().getFullYear();

  const navItem = (id) => NAV.find((n) => n.id === id);
  const social = SOCIAL.filter((x) => x.url);
  const attr = (v) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

  const footer = `
    <footer class="site-footer">
      <div class="site-footer__wave" aria-hidden="true">
        <div class="site-footer__wave-rot">
          <img src="${asset("assets/images/decor/gold-wave-1440.webp")}"
               srcset="${asset("assets/images/decor/gold-wave-800.webp")} 800w, ${asset("assets/images/decor/gold-wave-1440.webp")} 1440w"
               sizes="1837px" width="1440" height="720" alt="" loading="lazy" decoding="async">
        </div>
      </div>
      <div class="site-footer__inner">
        <div class="site-footer__brand">
          ${brand({ lazy: true, sizes: "104px" })}
          <p class="site-footer__blurb">${T.tagline}</p>
        </div>
        <div class="site-footer__cols">
          <nav class="footer-col" aria-labelledby="footer-links-title">
            <h2 class="footer-col__title" id="footer-links-title">${T.quickLinks}</h2>
            <ul class="footer-links" role="list">
              ${FOOTER_LINKS.map(navItem)
                .map((n) => `<li><a href="${page(n.href)}"${aria(n.id)}>${T.nav[n.id]}</a></li>`)
                .join("")}
            </ul>
          </nav>
          <div class="footer-col">
            <h2 class="footer-col__title">${T.getInTouch}</h2>
            <ul class="footer-contact" role="list">
              <li>${icon("location")}<span>${T.city}</span></li>
              <li>${icon("mail")}<a href="${SITE.emailHref}">${SITE.email}</a></li>
              <li>${icon("phone")}<a href="${SITE.phoneHref}" dir="ltr">${SITE.phoneDisplay}</a></li>
            </ul>
          </div>
          <div class="footer-col footer-col--social">
            <h2 class="footer-col__title">${T.followUs}</h2>
            <ul class="social" role="list">
              ${social.map((x) => `<li><a href="${attr(x.url)}" ${ext} aria-label="${T.social(T.platforms[x.name])}${T.newTab}">${icon(x.icon, "icon--md")}</a></li>`).join("")}
            </ul>
          </div>
        </div>
      </div>
      <div class="site-footer__bottom">
        <p>${T.rights(year)}</p>
        <nav aria-label="${T.moreNav}">
          <ul class="site-footer__more" role="list">
            ${NAV.filter((n) => !FOOTER_LINKS.includes(n.id))
              .map((n) => `<li><a href="${page(n.href)}"${aria(n.id)}>${T.nav[n.id]}</a></li>`)
              .join("")}
          </ul>
        </nav>
      </div>
    </footer>
    <a class="wa-float" href="${SITE.whatsapp}" ${ext} aria-label="${T.waFloat}${T.newTab}">
      ${icon("whatsapp", "icon--md")}
    </a>`;

  const mount = (name, html) => {
    const slot = document.querySelector(`[data-component="${name}"]`);
    if (slot) slot.outerHTML = html;
  };

  mount("site-header", header);
  mount("site-footer", footer);

  // Fill data-bound contact links inside page content (keeps details consistent).
  document.querySelectorAll("[data-site]").forEach((el) => {
    const key = el.dataset.site;
    if (!(key in SITE)) return;
    if (el.dataset.siteAttr) el.setAttribute(el.dataset.siteAttr, SITE[key]);
    else el.textContent = SITE[key];
  });

  // Remember an explicit language choice (read by the inline script in <head>).
  document.querySelectorAll(".lang-switch__link").forEach((a) => {
    a.addEventListener("click", () => {
      try {
        localStorage.setItem("sc-lang", a.dataset.lang);
      } catch {
        /* storage unavailable (private mode): the link still navigates */
      }
    });
  });

  window.SolidCrown = Object.freeze({ SITE, NAV, SOCIAL, LANG, t: (key) => T[key] });
})();
