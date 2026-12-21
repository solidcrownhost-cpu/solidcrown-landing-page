/* ==========================================================================
   Solid Crown — Projects & Experience page: division filters
   Strings come from <template id="projects-i18n"> (translated per language).
   ========================================================================== */
(function () {
  "use strict";

  const grid = document.querySelector(".project-grid");
  if (!grid) return;

  const cards = [...grid.querySelectorAll(".exp-card")];
  const buttons = [...document.querySelectorAll(".filter-btn[data-filter]")];
  const status = document.getElementById("projects-status");
  const tpl = document.getElementById("projects-i18n");
  const t = (key) => tpl?.content.querySelector(`[data-key="${key}"]`)?.textContent.trim() || key;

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
})();
