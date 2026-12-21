#!/usr/bin/env python3
"""Generate the six English division detail pages from one data source.

Content follows the client-approved "Solid Crown Profile AR/EN v2" PDF (pages 5-10).
Arabic pages are produced afterwards by `npm run i18n` (tools/build-i18n.mjs), and the
CSS/JS cache-busting versions by `npm run stamp`.

    python3 tools/build-division-pages.py && npx prettier --write "*.html" && npm run stamp && npm run i18n
"""
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://solidcrown.online/"
DETAIL = "assets/images/divisions/detail/"

# ---------------------------------------------------------------------------
# Data (English source text; Arabic lives in i18n/ar.json)
# ---------------------------------------------------------------------------
DIVISIONS = [
    {
        "slug": "travel-tourism",
        "name": "Travel & Tourism",
        "description": "Solid Crown Travel & Tourism: flights, hotels, holiday packages, visa "
        "assistance, transfers, travel insurance, custom itineraries and corporate travel.",
        "hero": dict(img="travel-hero", widths=(900, 1600), w=1600, h=800, overlay="0.51"),
        "title": ["Travel Solutions", "For every journey."],
        "lead": "Comprehensive travel and tourism services for individuals, groups, and "
        "businesses with a seamless and trusted experience.",
        "about": dict(img="travel-about", w=1200, h=675,
                      alt="Passenger aircraft flying above the clouds at sunset"),
        "art": dict(src="lineart-globe.webp", w=520, h=514),
        "what": [
            "We operate a major Egypt-based travel and tourism platform through our company "
            "in the Kingdom of Saudi Arabia, offering complete travel services from planning "
            "to return, for individuals, families and companies."
        ],
        "simple": "We organize your whole trip for you, so you travel with less effort and "
        "more comfort.",
        "services_title": "Complete Travel Services",
        "services": [
            ("plane-alt", "Flight ticket booking"),
            ("hotel", "Hotel and accommodation reservations"),
            ("globe", "Tourism and holiday packages"),
            ("clipboard", "Visa application assistance"),
            ("car", "Airport transfers and transportation"),
            ("shield-check", "Travel insurance arrangements"),
            ("map", "Custom trip planning and itineraries"),
            ("people-group", "Corporate and group travel"),
        ],
        "features": [
            "One place for all your travel needs",
            "Clear, organized booking process",
            "Options for different budgets and tastes",
            "Support before and during the trip",
        ],
    },
    {
        "slug": "technology-digital-solutions",
        "name": "Technology",
        "description": "Solid Crown Technology: website design and development, digital "
        "platform operations and technology-enabled solutions for businesses.",
        "hero": dict(img="technology-hero", widths=(900, 1600), w=1600, h=640, overlay="0.6"),
        "title": ["Innovative Digital Solutions"],
        "lead": "Technology solutions that drive efficiency, connect people, and create new "
        "growth opportunities for your business.",
        "about": dict(img="technology-about", w=1200, h=583,
                      alt="Laptop with floating cloud, code and analytics icons"),
        "art": dict(src="lineart-buildings.webp", w=640, h=442),
        "what": [
            "Website design and development, digital platform operations and "
            "technology-enabled solutions."
        ],
        "simple": "We build your website, run your digital platform and use technology to "
        "make your work easier.",
        "services_title": "Technology Services",
        "services": [
            ("code-slash", "Website design & development"),
            ("platform", "Digital platform operations"),
            ("software", "Technology-enabled solutions"),
        ],
    },
    {
        "slug": "construction-contracting",
        "name": "General Contracting",
        "description": "Solid Crown General Contracting: contracting activities and support "
        "for business and project requirements in Saudi Arabia.",
        "hero": dict(img="construction-hero", widths=(900, 1600), w=1600, h=533, overlay="0.46"),
        "title": ["Contracting & Execution", "For Your Projects"],
        "lead": "General contracting activities supporting business and project requirements.",
        "about": dict(img="construction-about", w=1200, h=600,
                      alt="Site engineer in a Solid Crown safety vest reviewing plans in front "
                      "of a building under construction"),
        "art": dict(src="lineart-crane.webp", w=520, h=357),
        "what": ["General contracting activities supporting business and project requirements."],
        "simple": "We carry out the contracting and execution work that your business or "
        "project needs.",
        "services_title": "Contracting Services",
        "services": [
            ("helmet-safety", "Contracting activities"),
            ("clipboard", "Support for project requirements"),
        ],
    },
    {
        "slug": "business-management",
        "name": "Business Management",
        "description": "Solid Crown Business Management: company establishment, business "
        "management and commercial operations support in Saudi Arabia.",
        "hero": dict(img="business-management-hero", widths=(900, 1040), w=1040, h=520,
                     overlay="0.6"),
        "title": ["From Company Setup", "To Daily Operations"],
        "lead": "Company establishment, business management and commercial operations support.",
        "about": dict(img="business-management-about", w=1200, h=675,
                      alt="Two business partners shaking hands in front of a city skyline"),
        "art": dict(src="lineart-briefcase-chart.webp", w=640, h=442),
        "what": ["Company establishment, business management and commercial operations support."],
        "simple": "We help you start your company, then support running it day to day.",
        "services_title": "Business Management Services",
        "services": [
            ("building-office", "Company establishment"),
            ("briefcase", "Business management"),
            ("trend-up", "Commercial operations support"),
        ],
    },
    {
        "slug": "hospitality",
        "name": "Hospitality",
        "description": "Solid Crown Hospitality: restaurant management and operations, and "
        "commercial activity management in Saudi Arabia.",
        "hero": dict(img="hospitality-hero", widths=(760, 1080, 1536), w=1536, h=768, overlay="0.55"),
        "title": ["Restaurants &", "Commercial Activity"],
        "lead": "Restaurant management and operations, and commercial activity management.",
        "about": dict(img="hospitality-about", w=1200, h=675,
                      alt="Resort swimming pool with sun loungers and palm trees by the sea"),
        "art": dict(src="lineart-cloche.webp", w=640, h=442),
        "what": ["Restaurant management and operations, and commercial activity management."],
        "simple": "We manage and run restaurants and commercial activities so they work in an "
        "organized way.",
        "services_title": "Hospitality Services",
        "services": [
            ("utensils", "Restaurant management & operations"),
            ("store", "Commercial activity management"),
        ],
    },
    {
        "slug": "general-services",
        "name": "General Services",
        "description": "Solid Crown General Services: business support and operational "
        "support services for a wide range of business requirements.",
        "hero": dict(img="general-services-hero", widths=(900, 1600), w=1600, h=819,
                     overlay="0.68"),
        "title": ["Integrated", "Support Services"],
        "lead": "Reliable and flexible general services that keep your business running "
        "smoothly and efficiently.",
        "about": dict(img="general-services-about", w=1200, h=675,
                      alt="Safety helmet, radio and plans on a desk in a modern office"),
        "art": dict(src="lineart-buildings.webp", w=640, h=442),
        "what": ["General services supporting a wide range of business and operational "
                 "requirements."],
        "simple": "Practical support for the everyday needs of your business operations.",
        "services_title": "Support Services",
        "services": [
            ("handshake", "Business support services"),
            ("setting", "Operational support services"),
        ],
    },
]

# ---------------------------------------------------------------------------
# Template
# ---------------------------------------------------------------------------
BOOT = """    <script>
      /* Runs before CSS: flags JS, and honours a saved language choice (sc-lang)
         by switching to the same page in that language. Crawlers have no
         localStorage, so every URL stays indexable. */
      (function () {
        var d = document.documentElement;
        d.classList.add("js");
        try {
          var pref = localStorage.getItem("sc-lang");
          if ((pref === "ar" || pref === "en") && pref !== d.lang) {
            var file = location.pathname.split("/").pop() || "index.html";
            location.replace(
              (d.lang === "en" ? "ar/" : "../") + file + location.search + location.hash,
            );
          }
        } catch (e) {
          /* storage unavailable: stay on this page */
        }
      })();
    </script>"""


def e(text):
    return escape(text, quote=True)


def srcset(base, widths):
    return ", ".join(f"{DETAIL}{base}-{w}.webp {w}w" for w in widths)


def page(d):
    url = f"{SITE}{d['slug']}.html"
    hero, about, art = d["hero"], d["about"], d["art"]
    big = hero["widths"][-1]
    title_spans = "".join(f"<span>{e(t)}</span>" for t in d["title"])
    what = "\n".join(f"            <p>{e(p)}</p>" for p in d["what"])
    services = "\n".join(
        f"""            <li class="service-compact" data-reveal>
              <span class="icon-tile"
                ><span class="icon icon--{icon} icon--lg" aria-hidden="true"></span
              ></span>
              <h3>{e(name)}</h3>
            </li>"""
        for icon, name in d["services"]
    )
    features = ""
    if d.get("features"):
        items = "\n".join(
            f"""            <li class="service-compact" data-reveal>
              <span class="icon-tile"
                ><span class="icon icon--check-gold icon--lg" aria-hidden="true"></span
              ></span>
              <h3>{e(f)}</h3>
            </li>"""
            for f in d["features"]
        )
        features = f"""
      <section class="services" aria-labelledby="features-title">
        <div class="container">
          <div data-reveal>
            <div class="section-head">
              <p class="eyebrow">{e(d['name'])}</p>
              <h2 class="h2" id="features-title">Key Features</h2>
            </div>
          </div>
          <ul class="service-compact-grid list-reset" role="list" data-reveal-group>
{items}
          </ul>
        </div>
      </section>"""

    return f"""<!doctype html>
<html lang="en" dir="ltr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
{BOOT}
    <title>{e(d['name'])} | Solid Crown</title>
    <meta name="description" content="{e(d['description'])}" />
    <link rel="canonical" href="{url}" />
    <link rel="alternate" hreflang="en" href="{url}" />
    <link rel="alternate" hreflang="ar" href="{SITE}ar/{d['slug']}.html" />
    <link rel="alternate" hreflang="x-default" href="{url}" />
    <meta name="theme-color" content="#080B10" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Solid Crown" />
    <meta property="og:locale" content="en_US" />
    <meta property="og:locale:alternate" content="ar_SA" />
    <meta property="og:title" content="{e(d['name'])} | Solid Crown" />
    <meta property="og:description" content="{e(d['lead'])}" />
    <meta property="og:url" content="{url}" />
    <meta property="og:image" content="{SITE}assets/images/brand/og-image-1200x630.jpg" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="Modern glass office building at dusk" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="icon" href="favicon.ico" sizes="any" />
    <link rel="icon" type="image/png" sizes="32x32" href="assets/images/brand/favicon-32.png" />
    <link rel="apple-touch-icon" href="assets/images/brand/apple-touch-icon.png" />
    <link rel="manifest" href="site.webmanifest" />
    <link rel="preload" href="assets/fonts/poppins-600-latin.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="preload" href="assets/fonts/poppins-500-latin.woff2" as="font" type="font/woff2" crossorigin />
    <link
      rel="preload"
      as="image"
      href="{DETAIL}{hero['img']}-{big}.webp"
      imagesrcset="{srcset(hero['img'], hero['widths'])}"
      imagesizes="100vw"
      fetchpriority="high"
    />
    <link rel="stylesheet" href="css/fonts.css" />
    <link rel="stylesheet" href="css/tokens.css" />
    <link rel="stylesheet" href="css/base.css" />
    <link rel="stylesheet" href="css/components.css" />
    <link rel="stylesheet" href="css/sections.css" />
    <script src="js/components.js" defer></script>
    <script src="js/main.js" defer></script>
  </head>
  <body data-page="divisions" class="theme-deep">
    <a class="skip-link" href="#main">Skip to main content</a>
    <div data-component="site-header"></div>

    <main id="main" tabindex="-1">
      <section class="f-hero" style="--f-hero-overlay: {hero['overlay']}" aria-labelledby="page-title">
        <div class="f-hero__media">
          <img
            src="{DETAIL}{hero['img']}-{big}.webp"
            srcset="{srcset(hero['img'], hero['widths'])}"
            sizes="100vw"
            width="{hero['w']}"
            height="{hero['h']}"
            alt=""
            fetchpriority="high"
          />
        </div>
        <div class="container f-hero__content">
          <nav class="breadcrumb" aria-label="Breadcrumb">
            <ol class="list-reset" role="list">
              <li><a href="index.html">Home</a></li>
              <li><a href="divisions.html">Our Divisions</a></li>
              <li><span aria-current="page">{e(d['name'])}</span></li>
            </ol>
          </nav>
          <p class="eyebrow">{e(d['name'])}</p>
          <h1 class="f-hero__title" id="page-title">{title_spans}</h1>
          <p class="f-hero__lead">{e(d['lead'])}</p>
        </div>
      </section>
      <section class="d-about" aria-labelledby="about-division-title">
        <div class="container d-about__grid">
          <figure class="curved-media" data-reveal>
            <img
              src="{DETAIL}{about['img']}-1200.webp"
              srcset="{srcset(about['img'], (700, 1200))}"
              sizes="(max-width: 1023px) 100vw, 668px"
              width="{about['w']}"
              height="{about['h']}"
              alt="{e(about['alt'])}"
              loading="lazy"
              decoding="async"
            />
          </figure>
          <div class="d-about__body" data-reveal>
            <h2 class="h2" id="about-division-title">About the division</h2>
{what}
            <div class="callout">
              <span class="icon icon--trend icon--lg" aria-hidden="true"></span>
              <p><strong>In simple terms:</strong> {e(d['simple'])}</p>
            </div>
          </div>
        </div>
        <img
          class="d-about__art"
          src="{DETAIL}{art['src']}"
          width="{art['w']}"
          height="{art['h']}"
          alt=""
          loading="lazy"
          decoding="async"
        />
      </section>
      <section class="services" aria-labelledby="services-title">
        <div class="container">
          <div data-reveal>
            <div class="section-head">
              <p class="eyebrow">Our Services</p>
              <h2 class="h2" id="services-title">{e(d['services_title'])}</h2>
            </div>
          </div>
          <ul class="service-compact-grid list-reset" role="list" data-reveal-group>
{services}
          </ul>
        </div>
      </section>{features}
      <section class="cta-build-wrap" aria-labelledby="cta-build-title">
        <div class="container">
          <div class="cta-build" data-reveal>
            <img
              class="cta-build__media"
              src="assets/images/cta/build-together.webp"
              width="540"
              height="227"
              alt=""
              loading="lazy"
              decoding="async"
            />
            <div class="cta-build__body">
              <h2 class="h2" id="cta-build-title">Let’s Build Together</h2>
              <p>
                Partner with Solid Crown and benefit from our integrated services and industry
                expertise.
              </p>
              <a class="btn btn--outline" href="contact.html"
                >Get In Touch <span class="icon icon--arrow-round" aria-hidden="true"></span
              ></a>
            </div>
          </div>
        </div>
      </section>
    </main>

    <div data-component="site-footer"></div>
  </body>
</html>
"""


if __name__ == "__main__":
    for d in DIVISIONS:
        (ROOT / f"{d['slug']}.html").write_text(page(d), encoding="utf-8")
        print("wrote", f"{d['slug']}.html")
