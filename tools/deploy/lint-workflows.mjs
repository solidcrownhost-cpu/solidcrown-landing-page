#!/usr/bin/env node
// Security lint for .github/workflows/*.yml (no dependencies). Fails CI when a workflow:
//   • uses an action that is not pinned to a full commit SHA
//   • has no top-level `permissions:` or uses write-all
//   • triggers on pull_request_target / workflow_run
//   • uses secrets (other than GITHUB_TOKEN) in a job that is not bound to an environment and to main
//   • has a checkout step without `persist-credentials: false` (except where explicitly allowed)
//   • puts untrusted event data (head_ref, PR/issue titles, comment bodies, commit messages) in a shell script
//   • lets a production job be cancelled (cancel-in-progress must be false for the production group)
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const UNTRUSTED =
  /\$\{\{\s*(github\.head_ref|github\.event\.(pull_request\.(title|body|head\.(ref|label))|issue\.(title|body)|comment\.body|head_commit\.(message|author)|commits|inputs\.[A-Za-z_]+))/;

export function lintWorkflow(text, name = "workflow") {
  const problems = [];
  const lines = text.split("\n");
  const err = (n, msg) => problems.push(`${name}:${n}: ${msg}`);

  if (!/^permissions:/m.test(text)) err(1, "no top-level permissions block (least privilege)");
  if (/permissions:\s*write-all/.test(text)) err(1, "permissions: write-all is not allowed");
  if (
    /^\s{2,}pull_request_target\s*:/m.test(text) ||
    /\bpull_request_target\b/.test(text.split("jobs:")[0])
  )
    err(1, "pull_request_target is not allowed");
  if (/^\s{2,}workflow_run\s*:/m.test(text)) err(1, "workflow_run is not allowed");

  lines.forEach((l, i) => {
    const m = l.match(/^\s*-?\s*uses:\s*([^\s#]+)/);
    if (m && !m[1].startsWith("./") && !/@[0-9a-f]{40}$/.test(m[1]))
      err(i + 1, `action not pinned to a commit SHA: ${m[1]}`);
  });

  // Job blocks (2-space indented keys under jobs:)
  const start = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  const jobs = [];
  for (let i = start + 1; i < lines.length; i++) {
    const m = lines[i].match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (m) jobs.push({ id: m[1], from: i, to: lines.length });
    else if (/^\S/.test(lines[i]) && lines[i].trim()) break;
  }
  jobs.forEach((j, k) => (j.to = jobs[k + 1]?.from ?? lines.length));
  for (const j of jobs) {
    const block = lines.slice(j.from, j.to).join("\n");
    const usesSecrets = /\$\{\{\s*secrets\.(?!GITHUB_TOKEN)/.test(block);
    if (usesSecrets) {
      if (!/^ {4}environment:/m.test(block))
        err(j.from + 1, `job "${j.id}" uses secrets without a protected environment`);
      if (!/refs\/heads\/main/.test(block))
        err(j.from + 1, `job "${j.id}" uses secrets but is not restricted to the main branch`);
      if (!/cancel-in-progress:\s*false/.test(block))
        err(
          j.from + 1,
          `job "${j.id}" uses secrets: concurrency must set cancel-in-progress: false`,
        );
    }
    if (/^ {4}environment:/m.test(block) && /cancel-in-progress:\s*true/.test(block))
      err(j.from + 1, `job "${j.id}": a production job must not be cancellable`);
  }

  // checkout must not persist credentials
  lines.forEach((l, i) => {
    if (/uses:\s*actions\/checkout@/.test(l)) {
      const next = lines.slice(i + 1, i + 6).join("\n");
      if (!/persist-credentials:\s*false/.test(next))
        err(i + 1, "actions/checkout without persist-credentials: false");
    }
  });

  // script injection: untrusted expressions inside run: blocks
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*)(?:- )?run:\s*(.*)$/);
    if (!m) continue;
    const indent = m[1].length;
    const body = [m[2]];
    let k = i + 1;
    while (k < lines.length && (lines[k].trim() === "" || lines[k].search(/\S/) > indent))
      body.push(lines[k++]);
    body.forEach(
      (b, o) =>
        UNTRUSTED.test(b) &&
        err(i + 1 + o, "untrusted event data inside a shell script (pass it through env: instead)"),
    );
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = fileURLToPath(new URL("../../.github/workflows/", import.meta.url));
  const all = readdirSync(dir)
    .filter((f) => /\.ya?ml$/.test(f))
    .flatMap((f) => lintWorkflow(readFileSync(join(dir, f), "utf8"), f));
  if (all.length) {
    console.error("✖ Workflow security lint:\n  " + all.join("\n  "));
    process.exit(1);
  }
  console.log(`✔ Workflow security lint passed (${readdirSync(dir).length} file(s))`);
}
