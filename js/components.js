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

  /** Every page of the site, by id. */
  const PAGES = {
    home: "index.html",
    about: "about.html",
    team: "team.html",
    partners: "partners.html",
    divisions: "divisions.html",
    technology: "technology-digital-solutions.html",
    construction: "construction-contracting.html",
    travel: "travel-tourism.html",
    setup: "business-setup.html",
    food: "food-solutions.html",
    operations: "business-management.html",
    services: "services.html",
    projects: "projects.html",
    contact: "contact.html",
  };

  /**
   * Main navigation: five entries plus the Contact button. Related pages sit in
   * dropdowns. "Clients & Partners" is not linked until approved client information is
   * published; its URL keeps working.
   */
  const MENU = [
    { id: "home" },
    { id: "about", children: ["about", "team"] },
    {
      id: "divisions",
      all: "divisions",
      children: ["technology", "construction", "travel", "setup", "food", "operations"],
    },
    { id: "services" },
    { id: "projects" },
  ];
  const FOOTER_COMPANY = ["home", "about", "services", "projects", "team", "contact"];
  const FOOTER_DIVISIONS = ["technology", "construction", "travel", "setup", "food", "operations"];

  /** Interface strings for the shared header/footer (page content is static HTML). */
  const STRINGS = {
    en: {
      nav: {
        home: "Home",
        about: "About",
        divisions: "Divisions",
        services: "Services",
        projects: "Projects",
        contact: "Contact Us",
      },
      page: {
        home: "Home",
        about: "About Us",
        team: "Our Team",
        partners: "Clients & Partners",
        divisions: "All business divisions",
        technology: "Technology & Digital Transformation",
        construction: "Construction & Real Estate",
        travel: "Travel, Tourism & Event Management",
        setup: "Business Setup & Corporate Services",
        food: "Food Solutions",
        operations: "Business & Operational Management",
        services: "Services",
        projects: "Projects & Experience",
        contact: "Contact Us",
      },
      mainNav: "Main",
      submenu: (n) => `${n} submenu`,
      company: "Company",
      divisionsTitle: "Business Divisions",
      contactTitle: "Contact",
      followUs: "Follow Us",
      tagline: SITE.tagline,
      slogan: "Built on Trust. Driven by Innovation.",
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
        contact: "تواصل معنا",
      },
      page: {
        home: "الرئيسية",
        about: "من نحن",
        team: "فريق العمل",
        partners: "العملاء والشركاء",
        divisions: "جميع قطاعات الأعمال",
        technology: "التكنولوجيا والتحول الرقمي",
        construction: "المقاولات والعقارات",
        travel: "السياحة والسفر وإدارة الفعاليات",
        setup: "تأسيس الشركات والخدمات المؤسسية",
        food: "الحلول الغذائية",
        operations: "حلول الأعمال والإدارة التشغيلية",
        services: "الخدمات",
        projects: "المشروعات وسابقة الأعمال",
        contact: "تواصل معنا",
      },
      mainNav: "القائمة الرئيسية",
      submenu: (n) => `القائمة الفرعية: ${n}`,
      company: "الشركة",
      divisionsTitle: "قطاعات الأعمال",
      contactTitle: "تواصل معنا",
      followUs: "تابعنا",
      tagline:
        "حلول أعمال متكاملة في التكنولوجيا والمقاولات والسياحة وتأسيس الشركات والحلول الغذائية والإدارة التشغيلية.",
      slogan: "بُنيت على الثقة، ونقود أعمالنا بالابتكار",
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
      ${LANGS.map(
        (l) =>
          `<a class="lang-switch__link" href="${pageIn(l.code, switchFile)}" hreflang="${l.code}" lang="${l.code}" data-lang="${l.code}"${l.code === LANG ? ' aria-current="true"' : ""}>${l.label}<span class="visually-hidden"> – ${l.name}</span></a>`,
      ).join("")}
    </div>`;

  const ext = 'target="_blank" rel="noopener noreferrer"';
  const icon = (name, extra = "") =>
    `<span class="icon icon--${name} ${extra}" aria-hidden="true"></span>`;
  // Current page by file name (the Arabic home page is "/").
  const currentId =
    Object.keys(PAGES).find((id) => PAGES[id] === (fileName === "" ? "index.html" : fileName)) ||
    "";
  const aria = (id) => (id === currentId ? ' aria-current="page"' : "");

  // Logo: width descriptors so the browser picks 128px or 256px by rendered size.
  const brand = ({ lazy = false, sizes = "44px" } = {}) => `
    <a class="brand" href="${page("index.html")}" aria-label="${T.brandHome}">
      <img class="brand__mark" src="${asset("assets/images/brand/logo-mark-128.webp")}" srcset="${asset("assets/images/brand/logo-mark-128.webp")} 128w, ${asset("assets/images/brand/logo-mark-256.webp")} 256w" sizes="${sizes}" width="128" height="114" alt="" decoding="async"${lazy ? ' loading="lazy"' : ""}>
      <span class="brand__name"><span>Solid </span>Crown</span>
    </a>`;

  const navItem = (item) => {
    const label = T.nav[item.id];
    if (!item.children) {
      return `<li class="site-nav__item"><a class="site-nav__link" href="${page(PAGES[item.id])}"${aria(item.id)}>${label}</a></li>`;
    }
    const active = item.children.includes(currentId) || item.all === currentId;
    const menuId = `menu-${item.id}`;
    const links = item.children
      .map(
        (c, i) =>
          `<li><a class="site-menu__link" href="${page(PAGES[c])}"${aria(c)}>${item.all ? `<span class="site-menu__num" aria-hidden="true">0${i + 1}</span>` : ""}<span>${T.page[c]}</span></a></li>`,
      )
      .join("");
    const all = item.all
      ? `<a class="site-menu__all" href="${page(PAGES[item.all])}"${aria(item.all)}>${T.page[item.all]} ${icon("arrow-round")}</a>`
      : "";
    return `<li class="site-nav__item has-menu${active ? " is-current" : ""}">
      <a class="site-nav__link" href="${page(PAGES[item.id])}"${active ? ' aria-current="true"' : ""}>${label}</a>
      <button class="site-nav__toggle" type="button" aria-expanded="false" aria-controls="${menuId}" aria-label="${T.submenu(label)}">${icon("chevron-down")}</button>
      <div class="site-menu${item.all ? " site-menu--wide" : ""}" id="${menuId}"><ul class="site-menu__list" role="list">${links}</ul>${all}</div>
    </li>`;
  };

  const header = `
    <header class="site-header" id="site-header">
      <div class="site-header__inner">
        ${brand()}
        <nav class="site-nav" id="site-nav" aria-label="${T.mainNav}">
          <ul class="site-nav__list" role="list">
            ${MENU.map(navItem).join("")}
          </ul>
          <div class="site-nav__drawer-foot">
            <div class="site-nav__contact">
              <a href="${SITE.phoneHref}">${icon("phone")} <span dir="ltr">${SITE.phoneDisplay}</span></a>
              <a href="${SITE.emailHref}">${icon("mail")} ${SITE.email}</a>
              <a href="${SITE.whatsapp}" ${ext}>${icon("whatsapp")} ${T.whatsapp}<span class="visually-hidden">${T.newTab}</span></a>
            </div>
          </div>
        </nav>
        <div class="site-header__actions">
          ${langSwitch}
          <a class="btn btn--primary site-header__cta" href="${page("contact.html")}"${aria("contact")}>${T.nav.contact}</a>
          <button class="nav-toggle" type="button" aria-controls="site-nav" aria-expanded="false" aria-label="${T.openMenu}">
            ${icon("menu")}${icon("close")}
          </button>
        </div>
      </div>
    </header>`;

  const year = new Date().getFullYear();
  const social = SOCIAL.filter((x) => x.url);
  const attr = (v) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const flink = (id) => `<li><a href="${page(PAGES[id])}"${aria(id)}>${T.page[id]}</a></li>`;

  const footer = `
    <footer class="site-footer">
      <div class="container site-footer__grid">
        <div class="site-footer__brand">
          ${brand({ lazy: true, sizes: "44px" })}
          <p class="site-footer__blurb">${T.tagline}</p>
          <ul class="social" role="list">
            ${social.map((x) => `<li><a href="${attr(x.url)}" ${ext} aria-label="${T.social(T.platforms[x.name])}${T.newTab}">${icon(x.icon)}</a></li>`).join("")}
          </ul>
        </div>
        <nav class="footer-col" aria-labelledby="footer-div-title">
          <h2 class="footer-col__title" id="footer-div-title">${T.divisionsTitle}</h2>
          <ul class="footer-links" role="list">${FOOTER_DIVISIONS.map(flink).join("")}</ul>
        </nav>
        <nav class="footer-col" aria-labelledby="footer-co-title">
          <h2 class="footer-col__title" id="footer-co-title">${T.company}</h2>
          <ul class="footer-links" role="list">${FOOTER_COMPANY.map(flink).join("")}</ul>
        </nav>
        <div class="footer-col">
          <h2 class="footer-col__title">${T.contactTitle}</h2>
          <ul class="footer-contact" role="list">
            <li>${icon("location")}<span>${T.city}</span></li>
            <li>${icon("mail")}<a href="${SITE.emailHref}">${SITE.email}</a></li>
            <li>${icon("phone")}<a href="${SITE.phoneHref}" dir="ltr">${SITE.phoneDisplay}</a></li>
            <li>${icon("whatsapp")}<a href="${SITE.whatsapp}" ${ext}>${T.whatsapp}<span class="visually-hidden">${T.newTab}</span></a></li>
          </ul>
        </div>
      </div>
      <div class="container site-footer__bottom">
        <p>${T.rights(year)}</p>
        <p class="site-footer__slogan">${T.slogan}</p>
      </div>
      <a class="wa-float" href="${SITE.whatsapp}" ${ext} aria-label="${T.waFloat}${T.newTab}">
        ${icon("whatsapp", "icon--md")}
      </a>
    </footer>`;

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

  // The language switch is a plain link to the equivalent page; nothing is stored or redirected.

  window.SolidCrown = Object.freeze({ SITE, MENU, PAGES, SOCIAL, LANG, t: (key) => T[key] });
})();
