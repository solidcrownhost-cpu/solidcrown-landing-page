#!/usr/bin/env node
// Simulated `sftp` client for the deployment tests. It speaks the batch subset the pipeline uses
// (put, get, rm, mkdir, rmdir, chmod, ls -1, "-" prefix = ignore errors) against a local directory
// (FAKE_ROOT), with injectable faults (FAKE_FAULTS, a JSON array; counters live in FAKE_STATE):
//   {op:"put"|"get"|"rm"|"mkdir", match:"regex on the remote path", skip:N, times:N|null, mode:"fail"|"partial"|"corrupt"}
// Special: FAKE_DOWN=1 behaves like an unreachable server (exit 255).
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  rmdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

const ROOT = process.env.FAKE_ROOT;
const STATE = process.env.FAKE_STATE;
if (process.env.FAKE_DOWN === "1") {
  console.error("ssh: connect to host: Connection refused");
  process.exit(255);
}
const faults = JSON.parse(process.env.FAKE_FAULTS || "[]");
const counterFile = join(STATE, "counters.json");
const counters = existsSync(counterFile) ? JSON.parse(readFileSync(counterFile, "utf8")) : {};
const fault = (op, path) => {
  for (const [i, f] of faults.entries()) {
    if (f.op !== op || !new RegExp(f.match).test(path)) continue;
    const n = (counters[i] = (counters[i] ?? 0) + 1) - 1;
    writeFileSync(counterFile, JSON.stringify(counters));
    if (n >= (f.skip ?? 0) && (f.times == null || n < (f.skip ?? 0) + f.times))
      return f.mode ?? "fail";
  }
  return null;
};
const abs = (p) => join(ROOT, p.startsWith("/") ? p : "/" + p);
const log = (s) => appendFileSync(join(STATE, "ops.log"), s + "\n");
const fail = (msg) => {
  throw new Error(msg);
};

const lines = readFileSync(0, "utf8")
  .split("\n")
  .map((l) => l.trim())
  .filter(Boolean);
const tok = (l) => [...l.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
let status = 0;
for (let line of lines) {
  let ignore = false;
  if (line.startsWith("-")) {
    ignore = true;
    line = line.slice(1);
  }
  const [c, ...a] = tok(line);
  try {
    if (c === "put") {
      const [local, remote] = a;
      if (!existsSync(local)) fail(`${local}: No such file or directory`);
      if (!existsSync(dirname(abs(remote))))
        fail(`Couldn't open remote file "${remote}": No such file or directory`);
      const f = fault("put", remote);
      log(`put ${remote}${f ? " FAULT:" + f : ""}`);
      if (f === "fail") fail(`Couldn't write to remote file "${remote}": Failure`);
      const data = readFileSync(local);
      if (f === "partial") {
        writeFileSync(abs(remote), data.subarray(0, Math.floor(data.length / 2)));
        fail(`Couldn't write to remote file "${remote}": connection lost`);
      }
      writeFileSync(
        abs(remote),
        f === "corrupt" ? Buffer.concat([data, Buffer.from("\n/* tampered */")]) : data,
        { mode: statSync(local).mode & 0o777 },
      );
    } else if (c === "get") {
      const [remote, local] = a;
      const f = fault("get", remote);
      if (f) fail(`Couldn't read remote file "${remote}": Failure`);
      if (!existsSync(abs(remote)) || statSync(abs(remote)).isDirectory())
        fail(`File "${remote}" not found.`);
      mkdirSync(dirname(local), { recursive: true });
      copyFileSync(abs(remote), local);
    } else if (c === "rm") {
      const [remote] = a;
      const f = fault("rm", remote);
      log(`rm ${remote}${f ? " FAULT:" + f : ""}`);
      if (f) fail(`Couldn't delete file: Failure`);
      if (!existsSync(abs(remote))) fail(`Couldn't delete file: No such file or directory`);
      rmSync(abs(remote));
    } else if (c === "mkdir") {
      const [remote] = a;
      const f = fault("mkdir", remote);
      if (f) fail(`Couldn't create directory: Failure`);
      if (existsSync(abs(remote))) fail(`Couldn't create directory: Failure`);
      if (!existsSync(dirname(abs(remote))))
        fail(`Couldn't create directory: No such file or directory`);
      mkdirSync(abs(remote));
      log(`mkdir ${remote}`);
    } else if (c === "rmdir") {
      rmdirSync(abs(a[0]));
      log(`rmdir ${a[0]}`);
    } else if (c === "chmod") {
      chmodSync(abs(a[1]), parseInt(a[0], 8));
    } else if (c === "ls") {
      const dir = a.filter((x) => !x.startsWith("-"))[0];
      if (!existsSync(abs(dir))) fail(`Can't ls: "${dir}" not found`);
      console.log(`sftp> ls -1 "${dir}"`);
      for (const n of readdirSync(abs(dir)).sort()) console.log(n);
    } else fail(`unsupported command ${c}`);
  } catch (e) {
    if (!ignore) {
      console.error(e.message);
      status = 1;
      break;
    }
  }
}
process.exit(status);
