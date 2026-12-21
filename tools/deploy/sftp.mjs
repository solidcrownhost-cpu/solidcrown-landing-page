// SFTP transport: the OpenSSH `sftp` client in batch mode. No shell access is needed on the server.
// Strict host key checking is always on. The binary can be replaced (SFTP_BIN) by the test suite.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { sleep } from "./lib.mjs";

const SAFE = /^[A-Za-z0-9._\-/@+~=,: ]+$/;
const q = (p) => {
  if (!SAFE.test(p) || p.includes('"') || p.includes("\n"))
    throw new Error(`unsafe path for sftp: ${JSON.stringify(p).slice(0, 80)}`);
  return `"${p}"`;
};
const isMissing = (s) => /no such file|not found|does not exist/i.test(s);

export class Sftp {
  /** cfg: { host, port, user, keyFile, knownHostsFile, bin? , timeoutMs? , retryDelayMs? } */
  constructor(cfg, log = () => {}) {
    this.cfg = cfg;
    this.log = log;
    this.bin = cfg.bin || process.env.SFTP_BIN || "sftp";
  }

  args() {
    const c = this.cfg;
    return [
      "-q",
      "-P",
      String(c.port),
      "-i",
      c.keyFile,
      "-o",
      "BatchMode=yes",
      "-o",
      "IdentitiesOnly=yes",
      "-o",
      "StrictHostKeyChecking=yes",
      "-o",
      `UserKnownHostsFile=${c.knownHostsFile}`,
      "-o",
      "GlobalKnownHostsFile=/dev/null",
      "-o",
      "ConnectTimeout=30",
      "-o",
      "ServerAliveInterval=15",
      "-o",
      "ServerAliveCountMax=4",
      "-b",
      "-",
      `${c.user}@${c.host}`,
    ];
  }

  /** Runs one sftp session with the given batch lines. Never throws; returns {code, stdout, stderr}. */
  run(lines, label = "sftp") {
    return new Promise((resolve) => {
      const p = spawn(this.bin, this.args(), { stdio: ["pipe", "pipe", "pipe"] });
      let stdout = "";
      let stderr = "";
      const timer = setTimeout(() => p.kill("SIGKILL"), this.cfg.timeoutMs ?? 10 * 60 * 1000);
      p.stdout.on("data", (d) => (stdout += d));
      p.stderr.on("data", (d) => (stderr += d));
      p.on("error", (e) => {
        clearTimeout(timer);
        resolve({ code: -1, stdout, stderr: String(e) });
      });
      p.on("close", (code) => {
        clearTimeout(timer);
        resolve({ code, stdout, stderr });
      });
      p.stdin.on("error", () => {});
      p.stdin.end(lines.join("\n") + "\n");
      this.log("debug", `${label}: ${lines.length} command(s)`);
    });
  }

  /** Runs a batch that must fully succeed; retried (all commands here are idempotent). */
  async exec(lines, label, { retries = 2 } = {}) {
    let last;
    for (let i = 0; i <= retries; i++) {
      const r = await this.run(lines, label);
      if (r.code === 0) return r;
      last = r;
      this.log("warn", `${label}: attempt ${i + 1}/${retries + 1} failed (exit ${r.code})`);
      if (i < retries) await sleep((this.cfg.retryDelayMs ?? 4000) * 2 ** i);
    }
    const msg = (last.stderr || last.stdout).trim().split("\n").slice(-2).join(" | ");
    const err = new Error(`${label}: ${msg || `exit ${last.code}`}`);
    err.missing = isMissing(msg);
    throw err;
  }

  /** Downloads files; a file that does not exist remotely is reported in `absent`, any other problem throws. */
  async getMany(pairs, label = "download") {
    if (!pairs.length) return { absent: [] };
    for (const [, l] of pairs) mkdirSync(dirname(l), { recursive: true });
    let pending = pairs;
    let absent = [];
    for (let round = 0; round < 3; round++) {
      await this.exec(
        pending.map(([r, l]) => `-get ${q(r)} ${q(l)}`),
        label,
        { retries: 1 },
      );
      const missing = pending.filter(([, l]) => !existsSync(l));
      if (!missing.length) return { absent };
      // A missing local file is either absent on the server or a transfer failure: ask the server.
      const dirs = [...new Set(missing.map(([r]) => dirname(r)))];
      const exists = new Set();
      for (const d of dirs) {
        const r = await this.run([`ls -1 ${q(d)}`], "ls");
        if (r.code === 0) {
          for (const n of r.stdout.split("\n")) {
            if (n && !n.startsWith("sftp>")) exists.add(`${d}/${n.trim().split("/").pop()}`);
          }
        } else if (!isMissing(r.stderr)) {
          throw new Error(`ls ${d}: ${r.stderr.trim().split("\n").pop() || `exit ${r.code}`}`);
        }
      }
      absent = absent.concat(missing.filter(([r]) => !exists.has(r)).map(([r]) => r));
      pending = missing.filter(([r]) => exists.has(r));
      if (!pending.length) return { absent };
    }
    throw new Error(
      `${label}: files could not be downloaded: ${pending
        .map(([r]) => r)
        .slice(0, 3)
        .join(", ")}`,
    );
  }

  async putMany(pairs, label = "upload", { chunk = 40 } = {}) {
    for (let i = 0; i < pairs.length; i += chunk)
      await this.exec(
        pairs.slice(i, i + chunk).map(([l, r]) => `put ${q(l)} ${q(r)}`),
        label,
      );
  }

  /** mkdir -p (each level; "already exists" is ignored). */
  async mkdirs(dirs, mode) {
    const all = new Set();
    for (const d of dirs) {
      const parts = d.split("/");
      for (let i = d.startsWith("/") ? 2 : 1; i <= parts.length; i++)
        all.add(parts.slice(0, i).join("/"));
    }
    const list = [...all]
      .filter((d) => d && d !== "." && d !== "/")
      .sort((a, b) => a.split("/").length - b.split("/").length || (a < b ? -1 : 1));
    const lines = list.map((d) => `-mkdir ${q(d)}`);
    if (mode) for (const d of dirs) lines.push(`chmod ${mode} ${q(d)}`);
    if (lines.length) await this.exec(lines, "mkdir");
  }

  /** Atomic exclusive mkdir (fails when it exists). Used for the production lock. */
  async mkdirExclusive(dir) {
    const r = await this.run([`mkdir ${q(dir)}`], "lock");
    if (r.code === 0) return true;
    const probe = await this.run([`ls -1 ${q(dir)}`], "lock-probe");
    if (probe.code === 0) return false; // it exists: someone else holds the lock
    throw new Error(`lock: ${r.stderr.trim().split("\n").pop() || `exit ${r.code}`}`);
  }

  async rm(paths, label = "delete") {
    if (paths.length)
      await this.exec(
        paths.map((p) => `rm ${q(p)}`),
        label,
      );
  }
  async rmTolerant(paths, label = "delete") {
    if (paths.length)
      await this.exec(
        paths.map((p) => `-rm ${q(p)}`),
        label,
      );
  }
  async rmdir(dir) {
    await this.exec([`-rmdir ${q(dir)}`], "rmdir");
  }
}
