import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { lintWorkflow } from "../../tools/deploy/lint-workflows.mjs";

const SHA = "3d3c42e5aac5ba805825da76410c181273ba90b1";
const good = `name: x
on: push
permissions:
  contents: read
jobs:
  deploy:
    if: github.ref == 'refs/heads/main'
    environment:
      name: prod
    concurrency:
      group: g
      cancel-in-progress: false
    steps:
      - uses: actions/checkout@${SHA} # v7
        with:
          persist-credentials: false
      - run: echo "$X"
        env:
          X: \${{ secrets.SFTP_HOST }}
`;

test("a compliant workflow passes", () => assert.deepEqual(lintWorkflow(good), []));
test("unpinned actions, missing permissions and write-all are rejected", () => {
  assert.match(lintWorkflow(good.replace(SHA, "v7")).join(), /not pinned/);
  assert.match(
    lintWorkflow(good.replace("permissions:\n  contents: read\n", "")).join(),
    /no top-level permissions/,
  );
  assert.match(
    lintWorkflow(
      good
        .replace("contents: read", "write-all")
        .replace("permissions:\n  write-all", "permissions: write-all"),
    ).join(),
    /write-all/,
  );
});
test("secrets need an environment, the main branch and a non-cancellable group", () => {
  assert.match(
    lintWorkflow(good.replace(/ {4}environment:\n {6}name: prod\n/, "")).join(),
    /without a protected environment/,
  );
  assert.match(
    lintWorkflow(good.replace("refs/heads/main", "refs/heads/dev")).join(),
    /not restricted to the main branch/,
  );
  assert.match(
    lintWorkflow(good.replace("cancel-in-progress: false", "cancel-in-progress: true")).join(),
    /(cancel-in-progress|must not be cancellable)/,
  );
});
test("pull_request_target, credential persistence and script injection are rejected", () => {
  assert.match(
    lintWorkflow(good.replace("on: push", "on:\n  pull_request_target:")).join(),
    /pull_request_target/,
  );
  assert.match(
    lintWorkflow(good.replace("persist-credentials: false", "fetch-depth: 1")).join(),
    /persist-credentials/,
  );
  assert.match(
    lintWorkflow(good.replace('echo "$X"', 'echo "${{ github.event.pull_request.title }}"')).join(),
    /untrusted event data/,
  );
});
test("the repository workflows pass the lint", () => {
  const dir = new URL("../../.github/workflows/", import.meta.url);
  for (const f of readdirSync(dir))
    assert.deepEqual(lintWorkflow(readFileSync(new URL(f, dir), "utf8"), f), [], f);
});
