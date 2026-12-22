/* ==========================================================================
   Solid Crown — Interactions
   - Header state on scroll
   - Accessible mobile navigation (focus trap, Esc, outside click, resize)
   - Reveal-on-scroll (respects prefers-reduced-motion)
   - Division sub-navigation scroll-spy
   ========================================================================== */
(function () {
  "use strict";

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const desktopNav = window.matchMedia("(min-width: 1100px)");
  const hoverPointer = window.matchMedia("(hover: hover) and (pointer: fine)");

  /* ---------------- Header scrolled state ---------------- */
  const header = document.getElementById("site-header");
  const onScroll = () => {
    if (header) header.classList.toggle("is-scrolled", window.scrollY > 24);
  };
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  /* ---------------- Mobile navigation ---------------- */
  const toggle = document.querySelector(".nav-toggle");
  const nav = document.getElementById("site-nav");

  if (toggle && nav && header) {
    let lastFocus = null;

    const focusables = () =>
      [...nav.querySelectorAll("a[href], button:not([disabled])"), toggle].filter(
        (el) => el.offsetParent !== null,
      );

    const setOpen = (open, { restoreFocus = true } = {}) => {
      toggle.setAttribute("aria-expanded", String(open));
      const t =
        (window.SolidCrown && window.SolidCrown.t) ||
        ((k) => (k === "closeMenu" ? "Close menu" : "Open menu"));
      toggle.setAttribute("aria-label", t(open ? "closeMenu" : "openMenu"));
      nav.classList.toggle("is-open", open);
      header.classList.toggle("is-open", open);
      document.body.classList.toggle("is-locked", open);
      if (open) {
        lastFocus = document.activeElement;
        const first = nav.querySelector("a[href]");
        if (first) first.focus({ preventScroll: true });
      } else if (restoreFocus && lastFocus) {
        lastFocus.focus({ preventScroll: true });
      }
    };

    const isOpen = () => toggle.getAttribute("aria-expanded") === "true";

    toggle.addEventListener("click", () => setOpen(!isOpen()));

    nav.addEventListener("click", (e) => {
      if (e.target.closest("a") && isOpen()) setOpen(false, { restoreFocus: false });
    });

    document.addEventListener("keydown", (e) => {
      if (!isOpen()) return;
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        toggle.focus();
        return;
      }
      if (e.key === "Tab") {
        const items = focusables();
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });

    desktopNav.addEventListener("change", (e) => {
      if (e.matches && isOpen()) setOpen(false, { restoreFocus: false });
    });
  }

  /* ---------------- Dropdown menus ---------------- */
  const menuItems = [...document.querySelectorAll(".site-nav__item.has-menu")];
  const setMenu = (li, open) => {
    li.classList.toggle("is-open", open);
    li.querySelector(".site-nav__toggle").setAttribute("aria-expanded", String(open));
  };
  const closeMenus = (except) => menuItems.forEach((li) => li !== except && setMenu(li, false));
  const hoverMenus = () => desktopNav.matches && hoverPointer.matches;
  menuItems.forEach((li) => {
    li.querySelector(".site-nav__toggle").addEventListener("click", () => {
      const open = !li.classList.contains("is-open");
      closeMenus(li);
      setMenu(li, open);
    });
    li.addEventListener("mouseenter", () => {
      if (!hoverMenus()) return;
      closeMenus(li);
      setMenu(li, true);
    });
    li.addEventListener("mouseleave", () => hoverMenus() && setMenu(li, false));
    li.addEventListener("focusout", (e) => {
      if (desktopNav.matches && !li.contains(e.relatedTarget)) setMenu(li, false);
    });
  });
  document.addEventListener("click", (e) => {
    if (desktopNav.matches && !e.target.closest(".site-nav__item.has-menu")) closeMenus();
  });
  document.addEventListener("keydown", (e) => {
    if (
      e.key !== "Escape" ||
      e.defaultPrevented ||
      (toggle && toggle.getAttribute("aria-expanded") === "true")
    )
      return;
    const open = menuItems.find((li) => li.classList.contains("is-open"));
    if (!open) return;
    setMenu(open, false);
    open.querySelector(".site-nav__toggle").focus();
  });
  // In the phone/tablet drawer the group of the current page starts open.
  if (toggle) {
    toggle.addEventListener("click", () => {
      if (toggle.getAttribute("aria-expanded") !== "true") return;
      menuItems.forEach((li) => li.classList.contains("is-current") && setMenu(li, true));
    });
  }

  /* ---------------- Reveal on scroll ---------------- */
  const revealEls = document.querySelectorAll("[data-reveal]");
  if (revealEls.length) {
    if (reduceMotion.matches || !("IntersectionObserver" in window)) {
      revealEls.forEach((el) => el.classList.add("is-visible"));
    } else {
      const io = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add("is-visible");
              io.unobserve(entry.target);
            }
          });
        },
        { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
      );
      revealEls.forEach((el) => {
        const group = el.parentElement && el.parentElement.closest("[data-reveal-group]");
        if (group) {
          const index = Array.prototype.indexOf.call(group.querySelectorAll("[data-reveal]"), el);
          el.style.setProperty("--reveal-delay", `${Math.min(index, 6) * 90}ms`);
        }
        io.observe(el);
      });
    }
  }

  /* ---------------- Our Clients entrance (once) ---------------- */
  const clients = document.getElementById("clients");
  if (clients) {
    if (reduceMotion.matches || !("IntersectionObserver" in window)) {
      clients.classList.add("is-inview");
    } else {
      const clientsIo = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            clients.classList.add("is-inview");
            clientsIo.disconnect();
          }
        },
        { rootMargin: "0px 0px -12% 0px", threshold: 0.12 },
      );
      clientsIo.observe(clients);
    }
  }

  /* ---------------- Division sub-nav scroll-spy ---------------- */
  const subnav = document.querySelector("[data-scrollspy]");
  if (subnav && "IntersectionObserver" in window) {
    const links = new Map();
    subnav.querySelectorAll('a[href^="#"]').forEach((a) => {
      const target = document.getElementById(a.getAttribute("href").slice(1));
      if (target) links.set(target, a);
    });
    const spy = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const link = links.get(entry.target);
          if (!link) return;
          if (entry.isIntersecting) {
            links.forEach((l) => {
              l.classList.remove("is-active");
              l.removeAttribute("aria-current");
            });
            link.classList.add("is-active");
            link.setAttribute("aria-current", "true");
            const list = link.closest("ul");
            if (list && list.scrollWidth > list.clientWidth) {
              // Direction-agnostic: scroll by the link's offset from the list's
              // start edge (left in LTR, right in RTL).
              const rtl = getComputedStyle(list).direction === "rtl";
              const lr = list.getBoundingClientRect();
              const kr = link.getBoundingClientRect();
              const delta = rtl ? kr.right - lr.right + 16 : kr.left - lr.left - 16;
              list.scrollBy({ left: delta, behavior: reduceMotion.matches ? "auto" : "smooth" });
            }
          }
        });
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    links.forEach((_, section) => spy.observe(section));
  }
})();
