// Integration test with the REAL OpenSSH sftp client against a throwaway sshd on localhost
// (random port, temporary keys, current user only). Skipped when sshd is not installed.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { deploy } from "../../tools/deploy/engine.mjs";
import { EXIT } from "../../tools/deploy/lib.mjs";
import { Sftp } from "../../tools/deploy/sftp.mjs";
import { makeRelease, treeHashes } from "./helpers.mjs";

const SFTP_SERVER = [
  "/usr/libexec/openssh/sftp-server",
  "/usr/lib/openssh/sftp-server",
  "/usr/lib/ssh/sftp-server",
].find(existsSync);
const have = (c) => spawnSync("sh", ["-c", `command -v ${c}`]).status === 0;
const SSHD = ["/usr/sbin/sshd", "/usr/bin/sshd"].find(existsSync);
const can = SSHD && have("ssh-keygen") && have("sftp") && SFTP_SERVER;

const dir = mkdtempSync(join(tmpdir(), "sc-real-sftp-"));
let sshd;
let cfg;
const site = join(dir, "home/site");
const state = join(dir, "home/.solidcrown-deploy");

before(async () => {
  if (!can) return;
  const port = await new Promise((res) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => res(p));
    });
  });
  const key = (f) =>
    spawnSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", join(dir, f)], {
      stdio: "ignore",
    });
  key("host");
  key("client");
  writeFileSync(join(dir, "authorized_keys"), readFileSync(join(dir, "client.pub")));
  chmodSync(join(dir, "authorized_keys"), 0o600);
  writeFileSync(
    join(dir, "sshd_config"),
    [
      `Port ${port}`,
      "ListenAddress 127.0.0.1",
      `HostKey ${join(dir, "host")}`,
      `PidFile ${join(dir, "sshd.pid")}`,
      `AuthorizedKeysFile ${join(dir, "authorized_keys")}`,
      "PasswordAuthentication no",
      "KbdInteractiveAuthentication no",
      "UsePAM no",
      "StrictModes no",
      `Subsystem sftp ${SFTP_SERVER}`,
      "LogLevel ERROR",
    ].join("\n"),
  );
  const hostPub = readFileSync(join(dir, "host.pub"), "utf8").trim().split(" ");
  writeFileSync(join(dir, "known_hosts"), `[127.0.0.1]:${port} ${hostPub[0]} ${hostPub[1]}\n`);
  sshd = spawn(SSHD, ["-D", "-e", "-f", join(dir, "sshd_config")], { stdio: "ignore" });
  mkdirSync(site, { recursive: true });
  cfg = {
    host: "127.0.0.1",
    port,
    user: userInfo().username,
    keyFile: join(dir, "client"),
    knownHostsFile: join(dir, "known_hosts"),
    retryDelayMs: 0,
  };
  for (let i = 0; i < 40; i++) {
    if (spawnSync("ssh-keyscan", ["-p", String(port), "127.0.0.1"], { encoding: "utf8" }).stdout)
      return;
    await new Promise((r) => setTimeout(r, 250));
  }
});
after(() => {
  sshd?.kill();
  rmSync(dir, { recursive: true, force: true });
});

const verifier =
  () =>
  async ({ manifest, mode }) => {
    const problems = [];
    if (manifest && mode === "full")
      for (const [f, h] of Object.entries(manifest.files))
        if (f !== ".htaccess" && treeHashes(site)[f] !== h) problems.push(f);
    return { ok: problems.length === 0, problems };
  };
const go = (rel, extra = {}) =>
  deploy({
    t: new Sftp(cfg),
    root: site,
    state,
    work: mkdtempSync(join(tmpdir(), "sc-w-")),
    stageDir: rel.stageDir,
    manifestText: rel.manifestText,
    verifyHttp: verifier(),
    log: () => {},
    ...extra,
  });

test(
  "real sftp: deploy, change, cleanup, backups and lock",
  { skip: !can && "sshd/sftp not available", timeout: 300000 },
  async () => {
    const a = makeRelease("real-a", (f) => (f["js/old.js"] = "old()"));
    const r1 = await go(a);
    assert.equal(r1.status, "success");
    assert.deepEqual(treeHashes(site), a.hashes);
    const b = makeRelease("real-b", (f) => {
      f["js/old.js"] = null;
      f["js/main.js"] = "changed()";
      f["css/new.css"] = ".n{}";
    });
    const r2 = await go(b);
    assert.equal(r2.status, "success");
    assert.deepEqual(treeHashes(site), b.hashes);
    assert.deepEqual(r2.plan.deleted, ["js/old.js"]);
    assert.ok(
      existsSync(join(state, "backups/real-b/files/js/old.js")),
      "private backup of the deleted file",
    );
    assert.ok(!existsSync(join(state, "lock")), "lock released");
    const again = await go(b);
    assert.equal(again.plan.uploaded.length, 0);
  },
);

test(
  "real sftp: failed upload is rolled back to the exact previous state",
  { skip: !can && "sshd/sftp not available", timeout: 300000 },
  async () => {
    const before = treeHashes(site);
    const prev = JSON.parse(readFileSync(join(state, "current.manifest.json"), "utf8"));
    const c = makeRelease("real-c", (f) => {
      f["js/old.js"] = null;
      f["js/main.js"] = "changed-again()";
      f["css/another.css"] = ".x{}";
    });
    chmodSync(join(site, "css"), 0o555); // creating css/another.css will be refused by the server
    try {
      const err = await go(c).then(
        () => null,
        (e) => e,
      );
      assert.equal(err?.code, EXIT.ROLLED_BACK, err?.message);
      assert.equal(err.report.rollback.status, "verified");
    } finally {
      chmodSync(join(site, "css"), 0o755);
    }
    assert.deepEqual(treeHashes(site), before);
    assert.equal(
      JSON.parse(readFileSync(join(state, "current.manifest.json"), "utf8")).release,
      prev.release,
    );
  },
);

test("real sftp: the lock is exclusive", { skip: !can && "sshd/sftp not available" }, async () => {
  const t = new Sftp(cfg);
  const lock = join(state, "lock-test");
  assert.equal(await t.mkdirExclusive(lock), true);
  assert.equal(await t.mkdirExclusive(lock), false);
  await t.rmdir(lock);
});

test(
  "real sftp: a missing file is reported as absent, a connection problem is an error",
  { skip: !can && "sshd/sftp not available" },
  async () => {
    const t = new Sftp(cfg);
    const work = mkdtempSync(join(tmpdir(), "sc-w-"));
    const res = await t.getMany([
      [join(site, "index.html"), join(work, "i")],
      [join(site, "nope/none.html"), join(work, "n")],
      [join(site, "robots.txt"), join(work, "r")],
    ]);
    assert.deepEqual(res.absent, [join(site, "nope/none.html")]);
    assert.ok(existsSync(join(work, "i")) && existsSync(join(work, "r")));
    await assert.rejects(
      new Sftp({ ...cfg, port: 1, retryDelayMs: 0 }).getMany([
        [join(site, "index.html"), join(work, "x")],
      ]),
    );
    // an unknown host key is refused (strict host key checking)
    writeFileSync(join(work, "kh"), "");
    await assert.rejects(
      new Sftp({ ...cfg, knownHostsFile: join(work, "kh"), retryDelayMs: 0 }).getMany([
        [join(site, "index.html"), join(work, "y")],
      ]),
    );
  },
);
