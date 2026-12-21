#!/usr/bin/env node
// Command line for the deployment engine. Credentials come from the environment only.
//
//   node tools/deploy/cli.mjs deploy  --stage DIR --manifest FILE [--fallback-manifest FILE]
//                                     [--action deploy|rollback] [--commit SHA] [--url URL] [--dry-run] [--force-drift]
//                                     [--allow-mass-delete] [--report FILE]
//   node tools/deploy/cli.mjs recover        finish/undo an interrupted deployment from the server journal
//   node tools/deploy/cli.mjs backup         private backup of every managed production file
//   node tools/deploy/cli.mjs unlock         remove a STALE lock (older than 45 minutes)
//
// Environment: SFTP_HOST SFTP_PORT SFTP_USERNAME SFTP_REMOTE_PATH SFTP_KEY_FILE SFTP_KNOWN_HOSTS_FILE
//              [SFTP_STATE_PATH] [SFTP_BIN] [SITE_URL] [GITHUB_RUN_ID] [GITHUB_STEP_SUMMARY]
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backupAll, breakStaleLock, deploy, recover } from "./engine.mjs";
import { makeVerifier } from "./http.mjs";
import { DeployError, EXIT, resolveStateDir } from "./lib.mjs";
import { Sftp } from "./sftp.mjs";
import { oneLine, renderSummary } from "./summary.mjs";

const argv = process.argv.slice(2);
const cmd = argv.shift();
const flag = (n) => argv.includes(n);
const opt = (n) => {
  const i = argv.indexOf(n);
  return i >= 0 ? argv[i + 1] : undefined;
};
const need = (n) => {
  const v = process.env[n];
  if (!v) throw new DeployError(EXIT.CONFIG, `${n} is not set`);
  return v;
};
const log = (level, msg) => {
  const tag = { info: "•", ok: "✔", warn: "!", error: "✖", debug: "" }[level] ?? "-";
  if (level !== "debug") console.log(`${tag} ${msg}`);
};

const guard = { critical: false, interrupted: false };
for (const sig of ["SIGINT", "SIGTERM"])
  process.on(sig, () => {
    guard.interrupted = true;
    log(
      "warn",
      guard.critical
        ? `${sig} received: finishing the production change safely before stopping`
        : `${sig} received: stopping before production is modified`,
    );
  });

const work = mkdtempSync(join(tmpdir(), "sc-deploy-"));
process.on("exit", () => rmSync(work, { recursive: true, force: true }));

async function main() {
  if (!["deploy", "recover", "backup", "unlock"].includes(cmd))
    throw new DeployError(EXIT.CONFIG, "usage: cli.mjs deploy|recover|backup|unlock …");
  const { root, state } = resolveStateDir(need("SFTP_REMOTE_PATH"), process.env.SFTP_STATE_PATH);
  const site = process.env.SITE_URL || "https://solidcrown.online/";
  const t = new Sftp(
    {
      host: need("SFTP_HOST"),
      port: need("SFTP_PORT"),
      user: need("SFTP_USERNAME"),
      keyFile: need("SFTP_KEY_FILE"),
      knownHostsFile: need("SFTP_KNOWN_HOSTS_FILE"),
    },
    log,
  );
  const base = {
    t,
    root,
    state,
    work,
    log,
    runId: process.env.GITHUB_RUN_ID ?? "local",
    verifyHttp: makeVerifier({ base: site, deadline: Date.now() + 18 * 60 * 1000 }),
  };

  if (cmd === "unlock") return void (await breakStaleLock({ ...base, force: flag("--force") }));
  if (cmd === "recover") {
    const r = await recover(base);
    console.log(JSON.stringify(r));
    return;
  }
  if (cmd === "backup") {
    const r = await backupAll(base);
    console.log(`✔ backup ${r.id}: ${r.files} file(s), ${r.bytes} bytes (release ${r.release})`);
    return;
  }
  const report = await deploy({
    ...base,
    guard,
    stageDir:
      opt("--stage") ??
      (() => {
        throw new DeployError(EXIT.CONFIG, "--stage is required");
      })(),
    manifestText: readFileSync(
      opt("--manifest") ??
        (() => {
          throw new DeployError(EXIT.CONFIG, "--manifest is required");
        })(),
      "utf8",
    ),
    fallbackManifestText: opt("--fallback-manifest")
      ? readFileSync(opt("--fallback-manifest"), "utf8")
      : null,
    action: opt("--action") ?? "deploy",
    commit: opt("--commit") ?? process.env.GITHUB_SHA,
    url: site,
    dryRun: flag("--dry-run"),
    force: { drift: flag("--force-drift"), massDelete: flag("--allow-mass-delete") },
  });
  emit(report);
}

function emit(report) {
  if (opt("--report")) writeFileSync(opt("--report"), JSON.stringify(report, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      renderSummary(report, { tests: process.env.TEST_SUMMARY }) + "\n",
    );
  console.log(`\n${oneLine(report)}`);
}

try {
  await main();
  process.exitCode = guard.interrupted ? 143 : EXIT.OK;
} catch (e) {
  console.error(`\n✖ ${e.message}`);
  if (e.report) emit(e.report);
  process.exitCode = e instanceof DeployError ? e.code : EXIT.CONFIG;
}
