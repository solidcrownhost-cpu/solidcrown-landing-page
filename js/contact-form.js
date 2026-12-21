/* ==========================================================================
   Solid Crown — Contact form (mailto, no backend)
   Validates the form, then opens the visitor's email app with a prefilled
   message to sales@solidcrown.online. Nothing is sent by the website itself,
   so no "sent" confirmation is ever shown — only instructions to press Send.
   Messages come from <template id="cf-i18n"> (translated per language).
   ========================================================================== */
(function () {
  "use strict";

  const form = document.getElementById("contact-form");
  if (!form) return;

  const SUBJECT_BASE = "New Contact Inquiry - Solid Crown";
  const recipient = form.dataset.recipient || "sales@solidcrown.online";
  const tpl = document.getElementById("cf-i18n");
  const t = (key) => tpl?.content.querySelector(`[data-key="${key}"]`)?.textContent.trim() || key;

  const fields = {
    name: form.querySelector("#cf-name"),
    company: form.querySelector("#cf-company"),
    email: form.querySelector("#cf-email"),
    dial: form.querySelector("#cf-dial"),
    phone: form.querySelector("#cf-phone"),
    country: form.querySelector("#cf-country"),
    sector: form.querySelector("#cf-sector"),
    service: form.querySelector("#cf-service"),
    message: form.querySelector("#cf-message"),
  };
  const phoneGroup = form.querySelector(".phone-group");
  const status = form.querySelector("#cf-status");
  const copyBtn = form.querySelector("#cf-copy");
  const copied = form.querySelector("#cf-copied");
  const copyText = form.querySelector("#cf-copy-text");
  const copyTextWrap = form.querySelector("#cf-copy-text-wrap");
  const copiedOk = copied ? copied.textContent.trim() : "";
  let lastBody = "";
  let subject = SUBJECT_BASE;

  // No spaces, one "@", a domain made of non-empty labels, and a 2+ letter ending.
  const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[^\s@.]{2,}$/;

  // Arabic-Indic (٠-٩) and Persian (۰-۹) digits → ASCII, as typed on Arabic keyboards.
  const toAsciiDigits = (str) =>
    str.replace(/[٠-٩۰-۹]/g, (d) => String((d.charCodeAt(0) & 0xf) % 10));

  /**
   * Normalises the phone field. Returns "" when empty, null when invalid,
   * otherwise the number in international form, e.g. "+966 547387986".
   * - "+971 50…" or "00971 50…" is taken as a full international number.
   * - Otherwise the selected country code is used and a national leading 0 is dropped.
   */
  const normalisePhone = (raw, countryCode) => {
    const value = toAsciiDigits(raw).trim();
    if (!value) return "";
    if (/[^\d\s\-().+]/.test(value) || value.lastIndexOf("+") > 0) return null;
    const digits = value.replace(/\D/g, "");
    if (value.startsWith("+") || digits.startsWith("00")) {
      const intl = digits.replace(/^00/, "");
      return /^[1-9]\d{7,14}$/.test(intl) ? `+${intl}` : null;
    }
    const national = digits.replace(/^0+/, "");
    return /^\d{6,15}$/.test(national) ? `${countryCode} ${national}` : null;
  };

  const selectedText = (select) => select.selectedOptions[0]?.textContent.trim() || "";

  // The requested service list shows only the services of the chosen division.
  const syncServices = () => {
    const sector = fields.sector.value;
    fields.service.querySelectorAll("optgroup").forEach((group) => {
      const show = !sector || sector === "other" || group.dataset.sector === sector;
      group.hidden = !show;
      group.disabled = !show;
    });
    if (fields.service.selectedOptions[0]?.parentElement.disabled) fields.service.value = "";
  };
  fields.sector.addEventListener("change", syncServices);

  // ?sector=travel (links from the division pages) preselects the division.
  const requested = new URLSearchParams(location.search).get("sector");
  if (requested && [...fields.sector.options].some((o) => o.value === requested)) {
    fields.sector.value = requested;
  }
  syncServices();

  const setError = (input, message) => {
    const err = form.querySelector(`#${input.id}-error`);
    if (err) err.textContent = message || "";
    input.setAttribute("aria-invalid", message ? "true" : "false");
    if (input === fields.phone) phoneGroup?.classList.toggle("is-invalid", Boolean(message));
  };

  const validate = () => {
    const errors = [];
    const name = fields.name.value.trim();
    const email = fields.email.value.trim();
    const message = fields.message.value.trim();
    const phone = normalisePhone(fields.phone.value, fields.dial.value);
    const sector = fields.sector.value;

    setError(fields.name, name ? "" : t("nameRequired"));
    if (!name) errors.push(fields.name);

    if (!email) setError(fields.email, t("emailRequired"));
    else if (!EMAIL_RE.test(email)) setError(fields.email, t("emailInvalid"));
    else setError(fields.email, "");
    if (!email || !EMAIL_RE.test(email)) errors.push(fields.email);

    setError(fields.phone, phone === null ? t("phoneInvalid") : "");
    if (phone === null) errors.push(fields.phone);

    setError(fields.sector, sector ? "" : t("sectorRequired"));
    if (!sector) errors.push(fields.sector);

    setError(fields.message, message ? "" : t("messageRequired"));
    if (!message) errors.push(fields.message);

    return {
      errors,
      name,
      email,
      phone,
      message,
      company: fields.company.value.trim(),
      country: fields.country.value.trim(),
      sector: selectedText(fields.sector),
      sectorCode: sector,
      service: fields.service.value ? selectedText(fields.service) : "",
    };
  };

  // CRLF line breaks, as RFC 6068 specifies for mailto bodies.
  const buildBody = ({ name, company, email, phone, country, sector, service, message }) =>
    [
      `${t("labelName")}: ${name}`,
      `${t("labelCompany")}: ${company || t("notProvided")}`,
      `${t("labelEmail")}: ${email}`,
      `${t("labelPhone")}: ${phone || t("notProvided")}`,
      `${t("labelCountry")}: ${country || t("notProvided")}`,
      `${t("labelSector")}: ${sector}`,
      `${t("labelService")}: ${service || t("notProvided")}`,
      "",
      `${t("labelMessage")}:`,
      message.replace(/\r?\n/g, "\r\n"),
      "",
      "—",
      t("footer"),
    ].join("\r\n");

  // Clear a field's error as soon as it becomes valid while typing.
  Object.values(fields).forEach((input) => {
    input.addEventListener("input", () => {
      if (input.getAttribute("aria-invalid") === "true") validate();
    });
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const result = validate();
    if (result.errors.length) {
      status.hidden = true;
      result.errors[0].focus();
      return;
    }
    lastBody = buildBody(result);
    subject = `${SUBJECT_BASE} - ${result.sectorCode}`;
    const url = `mailto:${recipient}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lastBody)}`;

    // Instructions (not a success message), then hand off to the email app.
    copied.hidden = true;
    if (copyTextWrap) copyTextWrap.hidden = true;
    status.hidden = false;
    status.focus({ preventScroll: false });
    form.dispatchEvent(new CustomEvent("sc:mailto", { detail: { url } }));
    window.location.href = url;
  });

  const fullText = () =>
    `${t("labelTo")}: ${recipient}\n${t("labelSubject")}: ${subject}\n\n${lastBody.replace(/\r\n/g, "\n")}`;

  // Older browsers / non-secure contexts: copy through a temporary selection.
  const legacyCopy = (text) => {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.cssText = "position:fixed;inset-block-start:-9999px;opacity:0";
    document.body.append(area);
    area.select();
    let done;
    try {
      done = document.execCommand("copy");
    } catch {
      done = false;
    }
    area.remove();
    return done;
  };

  copyBtn?.addEventListener("click", async () => {
    const text = fullText();
    let done;
    try {
      await navigator.clipboard.writeText(text);
      done = true;
    } catch {
      done = legacyCopy(text);
    }
    copied.textContent = done ? copiedOk : t("copyFailed");
    copied.hidden = false;
    if (!done && copyText && copyTextWrap) {
      // Last resort: show the message so it can be selected and copied by hand.
      copyText.value = text;
      copyTextWrap.hidden = false;
      copyText.focus();
      copyText.select();
    }
  });
})();
