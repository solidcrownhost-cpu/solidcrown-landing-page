// Helper for the crash test: runs a deployment and kills the process (like a lost runner) right
// after the first upload chunk, leaving the server lock and journal behind.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deploy } from "../../tools/deploy/engine.mjs";
import { ROOT, STATE, makeVerifier } from "./helpers.mjs";
import { Sftp } from "../../tools/deploy/sftp.mjs";
import { FAKE_BIN } from "./helpers.mjs";

const [stageDir] = process.argv.slice(2);
const srv = { path: (p) => join(process.env.FAKE_ROOT, ROOT, p) };
await deploy({
  t: new Sftp({
    host: "h",
    port: 1,
    user: "u",
    keyFile: "k",
    knownHostsFile: "kh",
    bin: FAKE_BIN,
    retryDelayMs: 0,
  }),
  root: ROOT,
  state: STATE,
  work: mkdtempSync(join(tmpdir(), "sc-crash-")),
  stageDir,
  manifestText: process.env.MANIFEST_TEXT ?? readFileSync(process.argv[3], "utf8"),
  verifyHttp: makeVerifier(srv),
  log: () => {},
  hooks: { afterPutChunk: () => process.exit(137) },
});
