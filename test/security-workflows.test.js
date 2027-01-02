import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(
  new URL("../.github/workflows/security.yml", import.meta.url),
  "utf8",
);

test("CodeQL scans the JavaScript on push, pull request and a weekly schedule", () => {
  assert.match(workflow, /push:\s*\n\s*branches: \[main\]/);
  assert.match(workflow, /pull_request:\s*\n\s*branches: \[main\]/);
  assert.match(workflow, /schedule:\s*\n(?:.*\n)*?\s*- cron: /);
  assert.match(workflow, /uses: github\/codeql-action\/init@v4/);
  assert.match(workflow, /languages: javascript-typescript/);
  assert.match(workflow, /build-mode: none/);
  assert.match(workflow, /uses: github\/codeql-action\/analyze@v4/);
});

test("zizmor audits the workflow definitions themselves", () => {
  assert.match(workflow, /uses: zizmorcore\/zizmor-action@v0\.9\.0/);
});

test("the security workflow keeps least-privilege permissions", () => {
  // Top level is read-only; only the two scanning jobs may write SARIF.
  assert.match(workflow, /^permissions:\n {2}contents: read$/m);
  assert.equal(workflow.match(/security-events: write/g).length, 2);
  assert.doesNotMatch(workflow, /contents: write|pull-requests: write|issues: write/);
  // Checkouts never keep credentials around for later steps.
  assert.equal(
    workflow.match(/persist-credentials: false/g).length,
    workflow.match(/actions\/checkout@/g).length,
  );
});
