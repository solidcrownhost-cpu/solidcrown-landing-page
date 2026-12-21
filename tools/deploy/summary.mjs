// Markdown job summary (GitHub Actions) and one-line status from a deployment report.
const list = (items, max = 40) =>
  items.length
    ? items
        .slice(0, max)
        .map((f) => `\`${f}\``)
        .join(", ") + (items.length > max ? ` … +${items.length - max} more` : "")
    : "–";
const mark = (s) =>
  ({
    passed: "✅ passed",
    failed: "❌ failed",
    "not-run": "– not run",
    verified: "✅ verified",
    "not-needed": "– not needed",
    started: "⚠️ started",
  })[s] ?? s;

export function renderSummary(r, extra = {}) {
  const icon =
    r.status === "success"
      ? "✅"
      : r.status === "dry-run"
        ? "🔍"
        : r.status === "rolled-back"
          ? "↩️"
          : r.status === "critical"
            ? "🚨"
            : "❌";
  const rows = [
    ["Status", `${icon} **${r.status}**${r.error ? ` — ${r.error}` : ""}`],
    ["Production", r.url ? `[${r.url}](${r.url})` : "–"],
    ["Commit", r.commit ? `\`${String(r.commit).slice(0, 7)}\`` : "–"],
    ["Release", r.release ? `\`${r.release}\`` : "–"],
    ["Tests (CI)", extra.tests ?? "–"],
    ["Duration", `${r.durationSec} s`],
    ["Previous state record", r.previousManifest],
    [
      "Backup",
      `${mark(r.backup.status)}${r.backup.id ? ` — \`${r.backup.id}\`, ${r.backup.files} file(s), ${r.backup.bytes} bytes (private, on the server)` : ""}`,
    ],
    ["Remote checksums", mark(r.verification.remote)],
    [
      "Live verification",
      `${mark(r.verification.http)}${r.verification.detail ? ` (${r.verification.detail})` : ""}`,
    ],
    ["Critical routes", mark(r.verification.routes)],
    ["Rollback", `${mark(r.rollback.status)}${r.rollback.reason ? ` — ${r.rollback.reason}` : ""}`],
  ];
  const out = [
    `### Solid Crown deployment`,
    "",
    "| | |",
    "|---|---|",
    ...rows.map(([k, v]) => `| ${k} | ${v} |`),
    "",
  ];
  out.push(
    `| Uploaded | New | Updated | Deleted | Unchanged |`,
    `|---|---|---|---|---|`,
    `| ${r.plan.uploaded.length} | ${r.plan.created.length} | ${r.plan.updated.length} | ${r.plan.deleted.length} | ${r.plan.unchanged} |`,
    "",
  );
  if (r.plan.created.length) out.push(`**New:** ${list(r.plan.created)}`, "");
  if (r.plan.updated.length) out.push(`**Updated:** ${list(r.plan.updated)}`, "");
  if (r.plan.deleted.length)
    out.push(`**Deleted (obsolete, managed by this pipeline):** ${list(r.plan.deleted)}`, "");
  if (r.plan.keptProtected.length || r.plan.keptChanged.length)
    out.push(
      `**Kept:** ${list([...r.plan.keptProtected, ...r.plan.keptChanged])} (protected or changed outside the pipeline)`,
      "",
    );
  out.push(`Cleanup: ${r.plan.cleanup}.`, "");
  if (r.drift.length)
    out.push(
      `**Drift (production changed outside the pipeline):**`,
      ...r.drift.map(
        (d) => `- \`${d.path}\` ${d.kind} (expected ${d.expected}, found ${d.actual})`,
      ),
      "",
    );
  if (r.warnings.length)
    out.push(`**Notes:**`, ...r.warnings.slice(0, 15).map((w) => `- ${w}`), "");
  return out.join("\n");
}

export const oneLine = (r) =>
  `${r.status}: release ${r.release ?? "?"}, ${r.plan.uploaded.length} uploaded, ${r.plan.deleted.length} deleted, backup ${r.backup.status}, rollback ${r.rollback.status}, ${r.durationSec}s`;
