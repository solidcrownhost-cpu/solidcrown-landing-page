// Deployment engine: plan → drift check → private backup → journaled upload → verify → cleanup →
// automatic rollback on any failure. Transport and HTTP verification are injected, so the same code
// runs against production (OpenSSH sftp) and against the simulated servers used by the test suite.
//
// Remote private state (outside the web root, mode 700, never served, never in Git or artifacts):
//   <state>/lock/            exclusive lock (atomic mkdir)
//   <state>/journal.json     in-progress | complete | rolled-back | rollback-failed
//   <state>/current.manifest.json   manifest of the last successful deployment
//   <state>/backups/<id>/    files/<path> (pre-deployment contents), backup.json, previous.manifest.json
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import {
  DeployError,
  EXIT,
  PROTECTED_FROM_DELETE,
  joinRemote,
  now,
  parseManifest,
  safeRelPath,
  sha256,
  sha256File,
  short,
  uploadOrder,
  verifyStage,
} from "./lib.mjs";

export const MAX_DELETES = 25;
// GitHub kills a job after 30 minutes, so a lock older than this cannot belong to a live run.
export const STALE_LOCK_MS = 45 * 60 * 1000;

export const layout = (state) => ({
  state,
  lock: joinRemote(state, "lock"),
  lockInfo: joinRemote(state, "lock/info.json"),
  journal: joinRemote(state, "journal.json"),
  current: joinRemote(state, "current.manifest.json"),
  backups: joinRemote(state, "backups"),
  backup: (id) => joinRemote(state, `backups/${id}`),
});

// --- Pure planning --------------------------------------------------------------------------------

/**
 * @param next   validated new manifest {release, files}
 * @param prev   validated manifest of the last successful deployment, or null (cleanup is then disabled)
 * @param remote map path → sha256 of what is on the server now (absent paths are missing / null)
 */
export function computePlan({ next, prev, remote }) {
  const drift = [];
  const warnings = [];
  if (prev) {
    for (const [f, expected] of Object.entries(prev.files)) {
      const actual = remote[f] ?? null;
      if (actual === expected || actual === (next.files[f] ?? null)) continue;
      if (actual === null) {
        if (f === ".htaccess") drift.push({ path: f, kind: "missing", expected });
        else warnings.push(`managed file is missing on the server and will be restored: ${f}`);
      } else drift.push({ path: f, kind: "modified", expected, actual });
    }
  }
  for (const [f, hash] of Object.entries(next.files)) {
    if (prev && f in prev.files) continue;
    const actual = remote[f] ?? null;
    if (actual === null || actual === hash) continue;
    if (prev) drift.push({ path: f, kind: "unmanaged-file-in-the-way", actual });
    else if (f === ".htaccess") drift.push({ path: f, kind: "unverified", actual });
    else warnings.push(`existing file will be replaced (backed up first): ${f}`);
  }

  const puts = uploadOrder(
    Object.keys(next.files).filter((f) => (remote[f] ?? null) !== next.files[f]),
  );
  const created = puts.filter((f) => (remote[f] ?? null) === null);
  const updated = puts.filter((f) => (remote[f] ?? null) !== null);

  const deletes = [];
  const keptProtected = [];
  const keptChanged = [];
  if (prev) {
    for (const [f, hash] of Object.entries(prev.files)) {
      if (f in next.files) continue;
      const actual = remote[f] ?? null;
      if (actual === null) continue;
      if (PROTECTED_FROM_DELETE.has(f)) keptProtected.push(f);
      else if (actual !== hash) keptChanged.push(f);
      else deletes.push(f);
    }
  }
  const prevCount = prev ? Object.keys(prev.files).length : 0;
  const massDelete =
    deletes.length > MAX_DELETES || (prevCount > 0 && deletes.length > prevCount * 0.25);
  return {
    drift,
    warnings,
    puts,
    created,
    updated,
    deletes: deletes.sort(),
    keptProtected,
    keptChanged,
    unchanged: Object.keys(next.files).length - puts.length,
    massDelete,
    cleanup: Boolean(prev),
  };
}

// --- Remote helpers ---------------------------------------------------------------------------------

const writeLocal = (file, data, mode = 0o600) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data, { mode });
  chmodSync(file, mode);
};

async function readRemoteText(t, remote, work, tag) {
  const local = join(work, "tmp", tag);
  rmSync(local, { force: true });
  const { absent } = await t.getMany([[remote, local]], `read ${tag}`);
  return absent.length ? null : readFileSync(local, "utf8");
}

/** Download `paths` (relative to the web root) into `dir`; returns {hashes, absent}. */
async function snapshot(t, root, paths, dir, label) {
  rmSync(dir, { recursive: true, force: true });
  const { absent } = await t.getMany(
    paths.map((p) => [joinRemote(root, p), join(dir, p)]),
    label,
  );
  const gone = new Set(absent.map((a) => a));
  const hashes = {};
  for (const p of paths) {
    const local = join(dir, p);
    hashes[p] = gone.has(joinRemote(root, p)) || !existsSync(local) ? null : sha256File(local);
  }
  return hashes;
}

async function putText(t, local, remote) {
  await t.putMany([[local, remote]], "state");
}

// --- Lock -------------------------------------------------------------------------------------------

async function acquireLock(ctx) {
  const { t, L, work } = ctx;
  await t.mkdirs([L.state, L.backups], "700");
  if (!(await t.mkdirExclusive(L.lock))) {
    let holder = "another deployment or rollback";
    let age = 0;
    try {
      const info = JSON.parse((await readRemoteText(t, L.lockInfo, work, "lock-info")) ?? "{}");
      age = Date.now() - Date.parse(info.since);
      holder = `run ${String(info.run ?? "?").slice(0, 20)} (${info.action ?? "deploy"}, ${Math.round(age / 60000)} min ago)`;
    } catch {
      /* unreadable lock info: treat as held */
    }
    if (!(age > STALE_LOCK_MS))
      throw new DeployError(EXIT.LOCKED, `production is locked by ${holder}`);
    ctx.log("warn", `removing a stale lock held by ${holder}`);
    await t.rmTolerant([L.lockInfo], "unlock");
    await t.rmdir(L.lock);
    if (!(await t.mkdirExclusive(L.lock)))
      throw new DeployError(EXIT.LOCKED, "production was locked again by another run");
  }
  const info = { run: ctx.runId, action: ctx.action, release: ctx.release, since: now() };
  const file = join(work, "tmp", "lock-info.json");
  writeLocal(file, JSON.stringify(info));
  try {
    await t.putMany([[file, L.lockInfo]], "lock");
  } catch (e) {
    await t.rmdir(L.lock).catch(() => {});
    throw e;
  }
  ctx.locked = true;
}

async function releaseLock(ctx) {
  if (!ctx.locked) return;
  try {
    await ctx.t.rmTolerant([ctx.L.lockInfo], "unlock");
    await ctx.t.rmdir(ctx.L.lock);
    ctx.locked = false;
  } catch (e) {
    ctx.log("warn", `could not release the lock: ${e.message}`);
  }
}

/** Removes a lock older than STALE_LOCK_MS (operator action). */
export async function breakStaleLock({ t, state, work, log, force = false }) {
  const L = layout(state);
  const text = await readRemoteText(t, L.lockInfo, work, "lock-info");
  if (text === null) {
    log("info", "no lock found");
    return false;
  }
  const age = Date.now() - Date.parse(JSON.parse(text).since);
  if (!force && !(age > STALE_LOCK_MS))
    throw new DeployError(
      EXIT.LOCKED,
      `the lock is only ${Math.round(age / 60000)} min old: not stale`,
    );
  await t.rmTolerant([L.lockInfo], "unlock");
  await t.rmdir(L.lock);
  log("warn", "stale lock removed");
  return true;
}

// --- Journal / backup / restore ---------------------------------------------------------------------

async function writeJournal(ctx, data) {
  const file = join(ctx.work, "tmp", "journal.json");
  writeLocal(file, JSON.stringify({ updated: now(), run: ctx.runId, ...data }, null, 1));
  await putText(ctx.t, file, ctx.L.journal);
}

async function readJournal(ctx) {
  const text = await readRemoteText(ctx.t, ctx.L.journal, ctx.work, "journal");
  if (text === null) return null;
  try {
    const j = JSON.parse(text);
    if (typeof j.status !== "string") throw new Error("no status");
    return j;
  } catch {
    throw new DeployError(
      EXIT.CRITICAL,
      "the deployment journal on the server is unreadable: production state is unknown; stopping",
    );
  }
}

/**
 * Backs up the current server contents of every affected file into the private state directory.
 * `entries`: path → sha256 before deployment, or null when the file does not exist yet (it will be
 * created by the deployment, so a rollback removes it again).
 */
async function createBackup(ctx, id, entries, snapDir, previousManifestText) {
  const { t, L, work, log } = ctx;
  const local = join(work, "backups", id);
  rmSync(local, { recursive: true, force: true });
  const meta = {
    id,
    release: ctx.release,
    created: now(),
    previousRelease: ctx.prevRelease ?? null,
    previousStateManifest: previousManifestText != null,
    files: entries,
  };
  for (const [p, h] of Object.entries(entries)) {
    if (h === null) continue;
    const src = join(snapDir, p);
    const dst = join(local, "files", p);
    mkdirSync(dirname(dst), { recursive: true });
    copyFileSync(src, dst);
    chmodSync(dst, 0o600);
    if (sha256File(dst) !== h)
      throw new Error(`backup copy of ${p} does not match the downloaded original`);
  }
  if (previousManifestText != null)
    writeLocal(join(local, "previous.manifest.json"), previousManifestText);
  writeLocal(join(local, "backup.json"), JSON.stringify(meta, null, 1));

  // Upload to the private state directory; backup.json goes last, so an incomplete backup is never "valid".
  const dirs = [
    L.backup(id),
    ...new Set(Object.keys(entries).map((p) => dirname(joinRemote(L.backup(id), `files/${p}`)))),
  ];
  await t.mkdirs(dirs, "700");
  const pairs = Object.entries(entries)
    .filter(([, h]) => h !== null)
    .map(([p]) => [join(local, "files", p), joinRemote(L.backup(id), `files/${p}`)]);
  if (previousManifestText != null)
    pairs.push([
      join(local, "previous.manifest.json"),
      joinRemote(L.backup(id), "previous.manifest.json"),
    ]);
  await t.putMany(pairs, "backup upload");
  await t.putMany(
    [[join(local, "backup.json"), joinRemote(L.backup(id), "backup.json")]],
    "backup upload",
  );

  // Integrity: read every stored file back from the server and compare.
  const back = join(work, "backup-check", id);
  rmSync(back, { recursive: true, force: true });
  const { absent } = await t.getMany(
    [...pairs.map(([, r]) => r), joinRemote(L.backup(id), "backup.json")].map((r) => [
      r,
      join(back, r.slice(L.backup(id).length + 1)),
    ]),
    "backup verify",
  );
  if (absent.length) throw new Error("backup verification: files are missing on the server");
  for (const [p, h] of Object.entries(entries)) {
    if (h !== null && sha256File(join(back, "files", p)) !== h)
      throw new Error(`backup verification: ${p} was stored incorrectly`);
  }
  if (sha256File(join(back, "backup.json")) !== sha256File(join(local, "backup.json")))
    throw new Error("backup verification: backup.json mismatch");
  const bytes = Object.entries(entries).reduce(
    (n, [p, h]) => n + (h === null ? 0 : readFileSync(join(local, "files", p)).length),
    0,
  );
  log(
    "ok",
    `backup ${id}: ${Object.values(entries).filter((h) => h !== null).length} file(s), ${bytes} bytes, stored and verified in the private state directory`,
  );
  return { meta, local, bytes };
}

/** Restores production to the state captured in a backup, then proves it. Throws CRITICAL on failure. */
async function restoreBackup(ctx, meta, localDir) {
  const { t, L, root, work, log } = ctx;
  const dir = localDir ?? join(work, "restore", meta.id);
  const remoteBackup = L.backup(meta.id);
  const want = Object.entries(meta.files);
  for (const [p] of want) safeRelPath(p);

  // 1. Local copies of the originals (from the server's private backup when this process did not make them).
  const need = want.filter(
    ([p, h]) =>
      h !== null && !(existsSync(join(dir, "files", p)) && sha256File(join(dir, "files", p)) === h),
  );
  if (need.length) {
    const { absent } = await t.getMany(
      need.map(([p]) => [joinRemote(remoteBackup, `files/${p}`), join(dir, "files", p)]),
      "backup read",
    );
    if (absent.length) throw new Error("backup files are missing on the server");
  }
  for (const [p, h] of want)
    if (h !== null && sha256File(join(dir, "files", p)) !== h)
      throw new Error(`stored backup of ${p} is corrupt`);

  // 2. Put the original contents back, remove what the failed deployment created.
  const restore = uploadOrder(want.filter(([, h]) => h !== null).map(([p]) => p));
  const dirs = [...new Set(restore.map((p) => dirname(joinRemote(root, p))))];
  if (dirs.length) await t.mkdirs(dirs);
  await t.putMany(
    restore.map((p) => [join(dir, "files", p), joinRemote(root, p)]),
    "restore",
  );
  await t.rmTolerant(
    want.filter(([, h]) => h === null).map(([p]) => joinRemote(root, p)),
    "remove created",
  );

  // 3. State manifest: back to what it was before the deployment.
  if (meta.previousStateManifest) {
    const prev = join(dir, "previous.manifest.json");
    if (!existsSync(prev))
      await t.getMany([[joinRemote(remoteBackup, "previous.manifest.json"), prev]], "backup read");
    await t.putMany([[prev, L.current]], "restore state");
  } else await t.rmTolerant([L.current], "restore state");

  // 4. Proof: every affected file is exactly as before.
  const after = await snapshot(
    t,
    root,
    want.map(([p]) => p),
    join(work, "restore-check", meta.id),
    "restore verify",
  );
  const bad = want.filter(([p, h]) => after[p] !== h).map(([p]) => p);
  if (bad.length) throw new Error(`restore verification failed for ${bad.slice(0, 5).join(", ")}`);
  log("ok", `production restored to its previous state (${want.length} file(s) checked)`);
}

// --- Deploy -----------------------------------------------------------------------------------------

/**
 * @param o.t            transport (Sftp or compatible)
 * @param o.stageDir     unpacked release
 * @param o.manifestText contents of the release manifest
 * @param o.fallbackManifestText  manifest of the last successful release (used only if the server has no state yet)
 * @param o.verifyHttp   async ({manifest, mode:'full'|'routes'}) → {ok, problems[]}
 * @param o.hooks        test hooks: {afterPutChunk(n), afterPhase(name)} (may throw)
 */
export async function deploy(o) {
  const started = Date.now();
  const log = o.log ?? (() => {});
  const guard = o.guard ?? { critical: false, interrupted: false };
  const report = {
    status: "failed",
    exitCode: EXIT.CONFIG,
    action: o.action ?? "deploy",
    commit: o.commit ?? null,
    release: null,
    url: o.url ?? null,
    startedAt: now(),
    durationSec: 0,
    backup: { status: "not-needed", id: null, files: 0, bytes: 0 },
    plan: {
      uploaded: [],
      updated: [],
      created: [],
      deleted: [],
      unchanged: 0,
      keptProtected: [],
      keptChanged: [],
      cleanup: "disabled",
    },
    drift: [],
    warnings: [],
    verification: { remote: "not-run", http: "not-run", routes: "not-run" },
    rollback: { status: "not-needed", verified: null, reason: null },
    previousManifest: "none",
    error: null,
  };
  const ctx = {
    t: o.t,
    root: o.root,
    L: layout(o.state),
    work: o.work,
    log,
    runId: o.runId ?? "local",
    action: report.action,
    locked: false,
  };
  const checkInterrupt = () => {
    if (guard.interrupted && !guard.critical)
      throw new DeployError(130, "interrupted before production was modified");
  };

  try {
    // 0. Inputs.
    let next;
    try {
      next = parseManifest(o.manifestText, { label: "release manifest" });
      verifyStage(o.stageDir, next);
    } catch (e) {
      throw new DeployError(EXIT.MANIFEST, e.message);
    }
    report.release = ctx.release = next.release;
    for (const f of Object.keys(next.files)) chmodSync(join(o.stageDir, f), 0o644);

    // 1. Lock, then settle any unfinished earlier deployment.
    if (!o.dryRun) await acquireLock(ctx);
    checkInterrupt();
    if (!o.dryRun) {
      const j = await readJournal(ctx);
      if (j && (j.status === "in-progress" || j.status === "rollback-failed")) {
        if (j.status === "rollback-failed" && !o.allowRecover)
          throw new DeployError(
            EXIT.CRITICAL,
            "an earlier rollback failed. Production may be inconsistent: all deployments are blocked until it is recovered (run the 'recover' operation).",
          );
        log("warn", `an earlier ${j.release} deployment did not finish: restoring it first`);
        await recoverFromJournal(ctx, j);
        report.warnings.push(
          `earlier unfinished deployment ${j.release} was rolled back before this one`,
        );
      }
    }

    // 2. Previous manifest: the server's record first, the last release as fallback. Otherwise cleanup stays off.
    let prev = null;
    let prevText = null;
    try {
      prevText = await readRemoteText(ctx.t, ctx.L.current, ctx.work, "current-manifest");
      if (prevText !== null) {
        prev = parseManifest(prevText, { label: "server manifest" });
        report.previousManifest = `server (${prev.release})`;
      }
    } catch (e) {
      log("warn", `server manifest unusable: ${e.message}`);
      report.warnings.push(`server manifest unusable (${e.message}); cleanup disabled`);
      prev = null;
      prevText = null;
      report.previousManifest = "invalid";
    }
    if (!prev && report.previousManifest !== "invalid" && o.fallbackManifestText) {
      try {
        prev = parseManifest(o.fallbackManifestText, { label: "fallback manifest" });
        report.previousManifest = `last release (${prev.release})`;
      } catch (e) {
        report.warnings.push(`fallback manifest unusable (${e.message}); cleanup disabled`);
      }
    }
    ctx.prevRelease = prev?.release ?? null;
    if (!prev)
      report.warnings.push(
        "no valid previous manifest: obsolete-file cleanup is disabled for this deployment",
      );

    // 3. What is on the server right now.
    const paths = [
      ...new Set([...Object.keys(next.files), ...(prev ? Object.keys(prev.files) : [])]),
    ].sort();
    const snapDir = join(ctx.work, "snapshot");
    const remote = await snapshot(ctx.t, ctx.root, paths, snapDir, "read production");
    checkInterrupt();

    // 4. Plan, drift detection.
    const plan = computePlan({ next, prev, remote });
    report.warnings.push(...plan.warnings);
    report.drift = plan.drift.map((d) => ({
      path: d.path,
      kind: d.kind,
      expected: short(d.expected),
      actual: short(d.actual),
    }));
    Object.assign(report.plan, {
      uploaded: plan.puts,
      updated: plan.updated,
      created: plan.created,
      deleted: plan.deletes,
      unchanged: plan.unchanged,
      keptProtected: plan.keptProtected,
      keptChanged: plan.keptChanged,
      cleanup: plan.cleanup ? "enabled" : "disabled",
    });
    if (plan.drift.length && !o.force?.drift) {
      const list = plan.drift.map(
        (d) =>
          `${d.path} (${d.kind}${d.expected ? `, expected ${short(d.expected)}` : ""}${d.actual ? `, found ${short(d.actual)}` : ""})`,
      );
      throw new DeployError(
        EXIT.DRIFT,
        `production changed outside this pipeline; nothing was modified:\n  ${list.join("\n  ")}`,
      );
    }
    if (plan.drift.length)
      report.warnings.push(
        `drift accepted by operator for ${plan.drift.length} file(s); they are backed up first`,
      );
    if (plan.massDelete && !o.force?.massDelete)
      throw new DeployError(
        EXIT.MANIFEST,
        `cleanup would delete ${plan.deletes.length} files (limit ${MAX_DELETES} / 25%): refusing`,
      );
    log(
      "info",
      `plan: ${plan.created.length} new, ${plan.updated.length} changed, ${plan.deletes.length} obsolete, ${plan.unchanged} unchanged`,
    );

    if (o.dryRun) {
      report.status = "dry-run";
      report.exitCode = EXIT.OK;
      return finish();
    }

    // 5. Backup of everything that is about to change.
    const entries = {};
    for (const f of plan.puts) entries[f] = remote[f] ?? null;
    for (const f of plan.deletes) entries[f] = remote[f];
    const backupId = `${next.release}`;
    let backup = null;
    if (Object.keys(entries).length) {
      try {
        backup = await createBackup(ctx, backupId, entries, snapDir, prevText);
        report.backup = {
          status: "verified",
          id: backupId,
          files: Object.values(entries).filter((h) => h !== null).length,
          bytes: backup.bytes,
        };
      } catch (e) {
        report.backup.status = "failed";
        throw new DeployError(
          EXIT.BACKUP,
          `backup failed, deployment stopped before any change: ${e.message}`,
        );
      }
    }
    checkInterrupt();

    // 6. Journal: from here on an interrupted run can be recovered from the server's private backup.
    if (backup) {
      try {
        await writeJournal(ctx, {
          status: "in-progress",
          release: next.release,
          backupId,
          puts: plan.puts,
          deletes: plan.deletes,
        });
      } catch (e) {
        throw new DeployError(
          EXIT.BACKUP,
          `could not write the deployment journal; stopped before any change: ${e.message}`,
        );
      }
    }

    // 7. Modify production. Signals are deferred until production is consistent again.
    guard.critical = true;
    let phase = "upload";
    try {
      const dirs = [...new Set(plan.puts.map((p) => dirname(joinRemote(ctx.root, p))))];
      if (dirs.length) await ctx.t.mkdirs(dirs);
      let n = 0;
      for (let i = 0; i < plan.puts.length; i += 40) {
        await ctx.t.putMany(
          plan.puts.slice(i, i + 40).map((p) => [join(o.stageDir, p), joinRemote(ctx.root, p)]),
          "upload",
          { chunk: 40 },
        );
        await o.hooks?.afterPutChunk?.(++n);
      }
      log("ok", `${plan.puts.length} file(s) uploaded`);

      phase = "verify-remote";
      const after = await snapshot(
        ctx.t,
        ctx.root,
        plan.puts,
        join(ctx.work, "after"),
        "verify upload",
      );
      const bad = plan.puts.filter((p) => after[p] !== next.files[p]);
      if (bad.length)
        throw new DeployError(
          EXIT.VERIFY_FAILED,
          `uploaded files differ from the release: ${bad.slice(0, 5).join(", ")}`,
        );
      report.verification.remote = "passed";

      phase = "verify-http";
      await o.hooks?.afterPhase?.(phase);
      const http = await o.verifyHttp({ manifest: next, mode: "full" });
      if (!http.ok) {
        report.verification.detail = http.kind ?? "integrity";
        throw new DeployError(
          EXIT.VERIFY_FAILED,
          `live verification failed (${http.kind ?? "integrity"}): ${http.problems.slice(0, 5).join("; ")}`,
        );
      }
      report.verification.http = "passed";

      phase = "cleanup";
      await ctx.t.rm(
        plan.deletes.map((p) => joinRemote(ctx.root, p)),
        "cleanup",
      );
      if (plan.deletes.length) log("ok", `${plan.deletes.length} obsolete file(s) removed`);

      phase = "state";
      const mfile = join(ctx.work, "tmp", "current.manifest.json");
      writeLocal(mfile, o.manifestText);
      await putText(ctx.t, mfile, ctx.L.current);
      await writeJournal(ctx, {
        status: "complete",
        release: next.release,
        backupId: backup ? backupId : null,
      });

      phase = "verify-routes";
      const routes = await o.verifyHttp({ manifest: next, mode: "routes" });
      if (!routes.ok)
        throw new DeployError(
          EXIT.VERIFY_FAILED,
          `critical routes failed: ${routes.problems.slice(0, 5).join("; ")}`,
        );
      report.verification.routes = "passed";
    } catch (e) {
      const code = e instanceof DeployError ? e.code : EXIT.ROLLED_BACK;
      report.rollback = { status: "started", verified: null, reason: `${phase}: ${e.message}` };
      if (phase === "verify-http" || phase === "verify-remote" || phase === "verify-routes")
        report.verification[
          phase === "verify-remote" ? "remote" : phase === "verify-http" ? "http" : "routes"
        ] = "failed";
      log("error", `${phase} failed: ${e.message}. Rolling back.`);
      await rollbackNow(ctx, report, backup, prev, o);
      throw new DeployError(
        code === EXIT.VERIFY_FAILED ? EXIT.VERIFY_FAILED : EXIT.ROLLED_BACK,
        `deployment failed during ${phase} and production was rolled back: ${e.message}`,
      );
    } finally {
      guard.critical = false;
    }
    report.status = "success";
    report.exitCode = EXIT.OK;
    return finish();
  } catch (e) {
    report.error = String(e.message).split("\n")[0].slice(0, 300);
    report.exitCode = e instanceof DeployError ? e.code : EXIT.CONFIG;
    if (e.code === EXIT.CRITICAL) report.status = "critical";
    else if (report.rollback.status === "verified") report.status = "rolled-back";
    else report.status = report.exitCode === EXIT.DRIFT ? "blocked-drift" : "failed";
    e.report = finish(false);
    throw e;
  } finally {
    await releaseLock(ctx);
  }

  function finish(ret = true) {
    report.durationSec = Math.round((Date.now() - started) / 100) / 10;
    return ret ? report : report;
  }
}

/** Rollback of the deployment that just failed in this process. */
async function rollbackNow(ctx, report, backup, prev, o) {
  try {
    if (backup) await restoreBackup(ctx, backup.meta, backup.local);
    else await ctx.t.rmTolerant([], "noop");
    const target = prev;
    // Proof against the public site as well: critical routes, and every file when the previous manifest is known.
    const http = await o.verifyHttp({
      manifest: target,
      mode: target ? "full" : "routes",
      rollback: true,
    });
    if (!http.ok)
      throw new Error(
        `site verification after rollback failed: ${http.problems.slice(0, 3).join("; ")}`,
      );
    report.rollback = { ...report.rollback, status: "verified", verified: true };
    await writeJournal(ctx, {
      status: "rolled-back",
      release: ctx.release,
      backupId: backup?.meta.id ?? null,
    }).catch(() => {});
  } catch (e) {
    report.rollback = { ...report.rollback, status: "failed", verified: false };
    await writeJournal(ctx, {
      status: "rollback-failed",
      release: ctx.release,
      backupId: backup?.meta.id ?? null,
      error: String(e.message).slice(0, 200),
    }).catch(() => {});
    throw new DeployError(
      EXIT.CRITICAL,
      `CRITICAL: rollback failed (${e.message}). Production may be inconsistent; further deployments are blocked until it is recovered.`,
    );
  }
}

/** Restores production from the server-side journal + backup after a crashed or failed run. */
async function recoverFromJournal(ctx, journal) {
  try {
    if (!journal.backupId) throw new Error("the journal names no backup");
    if (!/^[A-Za-z0-9._-]{3,160}$/.test(journal.backupId))
      throw new Error("invalid backup id in journal");
    const text = await readRemoteText(
      ctx.t,
      joinRemote(ctx.L.backup(journal.backupId), "backup.json"),
      ctx.work,
      "backup-meta",
    );
    if (text === null) throw new Error("backup.json is missing on the server");
    const meta = JSON.parse(text);
    if (meta.id !== journal.backupId) throw new Error("backup does not match the journal");
    await restoreBackup(ctx, meta, null);
    await writeJournal(ctx, {
      status: "rolled-back",
      release: journal.release,
      backupId: journal.backupId,
    });
  } catch (e) {
    await writeJournal(ctx, {
      status: "rollback-failed",
      release: journal.release,
      backupId: journal.backupId ?? null,
      error: String(e.message).slice(0, 200),
    }).catch(() => {});
    throw new DeployError(
      EXIT.CRITICAL,
      `CRITICAL: recovery failed (${e.message}). Production may be inconsistent; stopping.`,
    );
  }
}

/** Operator command: finish or undo an interrupted deployment. */
export async function recover(o) {
  const log = o.log ?? (() => {});
  const ctx = {
    t: o.t,
    root: o.root,
    L: layout(o.state),
    work: o.work,
    log,
    runId: o.runId ?? "local",
    action: "recover",
    release: "recover",
    locked: false,
  };
  try {
    await acquireLock(ctx);
    const j = await readJournal(ctx);
    if (!j || !["in-progress", "rollback-failed"].includes(j.status)) {
      log("ok", `nothing to recover (journal: ${j?.status ?? "empty"})`);
      return { recovered: false, status: j?.status ?? "empty" };
    }
    await recoverFromJournal(ctx, j);
    const http = await o.verifyHttp({ manifest: null, mode: "routes", rollback: true });
    if (!http.ok)
      throw new DeployError(
        EXIT.CRITICAL,
        `restored, but critical routes fail: ${http.problems.slice(0, 3).join("; ")}`,
      );
    return { recovered: true, status: "rolled-back" };
  } finally {
    await releaseLock(ctx);
  }
}

/** Operator command: private backup of every managed file currently on production. */
export async function backupAll(o) {
  const log = o.log ?? (() => {});
  const ctx = {
    t: o.t,
    root: o.root,
    L: layout(o.state),
    work: o.work,
    log,
    runId: o.runId ?? "local",
    action: "backup",
    release: "manual",
    locked: false,
  };
  try {
    await acquireLock(ctx);
    const text = await readRemoteText(ctx.t, ctx.L.current, ctx.work, "current-manifest");
    if (text === null)
      throw new DeployError(
        EXIT.CONFIG,
        "the server has no deployment record yet; nothing to back up by manifest",
      );
    const m = parseManifest(text, { label: "server manifest" });
    const snapDir = join(ctx.work, "snapshot");
    const remote = await snapshot(
      ctx.t,
      ctx.root,
      Object.keys(m.files).sort(),
      snapDir,
      "read production",
    );
    const entries = Object.fromEntries(Object.entries(remote).filter(([, h]) => h !== null));
    const id = `manual-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;
    ctx.release = id;
    const b = await createBackup(ctx, id, entries, snapDir, text);
    return { id, files: Object.keys(entries).length, bytes: b.bytes, release: m.release };
  } finally {
    await releaseLock(ctx);
  }
}

export { sha256 };
