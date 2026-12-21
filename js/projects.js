/* ==========================================================================
   Solid Crown — Projects page: category filters + "View More" dialog
   Strings come from <template id="projects-i18n"> (translated per language).
   ========================================================================== */
(function () {
  "use strict";

  const grid = document.querySelector(".project-grid");
  if (!grid) return;

  const cards = [...grid.querySelectorAll(".project-card")];
  const buttons = [...document.querySelectorAll(".filter-btn[data-filter]")];
  const status = document.getElementById("projects-status");
  const tpl = document.getElementById("projects-i18n");
  const t = (key) => tpl?.content.querySelector(`[data-key="${key}"]`)?.textContent.trim() || key;

  /* ---------------- Filters ---------------- */
  const applyFilter = (filter) => {
    let shown = 0;
    cards.forEach((card) => {
      const match = filter === "all" || card.dataset.category === filter;
      card.hidden = !match;
      if (match) shown++;
    });
    buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.filter === filter)));
    if (status)
      status.textContent = `${t("showing")} ${shown} ${shown === 1 ? t("project") : t("projects")}`;
  };

  buttons.forEach((btn) => btn.addEventListener("click", () => applyFilter(btn.dataset.filter)));

  /* ---------------- Details dialog ---------------- */
  const dialog = document.getElementById("project-dialog");
  if (!dialog || typeof dialog.showModal !== "function") {
    // No <dialog> support: hide the buttons rather than offer a dead control.
    document.querySelectorAll("[data-project-open]").forEach((b) => (b.hidden = true));
    return;
  }

  const dImg = dialog.querySelector(".project-dialog__img");
  const dTitle = dialog.querySelector("#project-dialog-title");
  const dDesc = dialog.querySelector("[data-dialog-desc]");
  const dCat = dialog.querySelector("[data-dialog-cat]");
  const dIcon = dialog.querySelector("[data-dialog-icon]");
  let opener = null;

  grid.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-project-open]");
    if (!btn) return;
    const card = btn.closest(".project-card");
    const img = card.querySelector(".project-card__img");
    const catIcon = card.querySelector(".project-card__cat .icon");
    dImg.src = img.currentSrc || img.src;
    dImg.alt = img.alt;
    dTitle.textContent = card.querySelector("h2").textContent.trim();
    dDesc.textContent = card.querySelector(".project-card__body p").textContent.trim();
    dCat.textContent = card.querySelector(".project-card__cat span:last-child").textContent.trim();
    dIcon.className = catIcon ? catIcon.className : "icon";
    opener = btn;
    dialog.showModal();
  });

  dialog.querySelector("[data-dialog-close]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close(); // click on backdrop
  });
  dialog.addEventListener("close", () => {
    if (opener) opener.focus();
  });
})();
