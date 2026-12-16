import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { runCli } from "../dist/index.js";

// Ways validate can fail:
// - An unknown assertion kind/method (kind "judge", kind "regex") must be invalid,
//   and the report must name the file, eval id, assertion id, and the reason.
// - A tree with one invalid suite exits 1. --json is a verdict (schemaVersion, no error object).
// - Suites under node_modules and evals-runs are not skill suites and must be skipped.
// - A missing path is a command error. An unknown flag is a usage error.
// - A directory with no evals.json exits 0 so an empty checkout is not a false failure.
// - The command must not require a model or an API key.

const VALID_SUITE = {
  skill_name: "greeter",
  evals: [
    {
      id: "named-ada",
      prompt: "Create a greeting for Ada.",
      assertions: [{ id: "wrote-file", type: "file-exists", path: "greeting.txt" }],
    },
  ],
};

const INVALID_SUITE = {
  skill_name: "pr-check",
  evals: [
    {
      id: "merge",
      prompt: "Check the pull request.",
      assertions: [
        { id: "wrote-note", type: "file-exists", path: "note.txt" },
        { id: "proves-merge", kind: "judge", method: "llm" },
        { id: "mentions-merge", kind: "regex", pattern: "merged" },
      ],
    },
  ],
};

test("validate reports unknown assertion kinds with file, eval id, and assertion id", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-skill-eval-validate-"));
  await writeSuite(path.join(root, "skills", "greeter", "evals", "evals.json"), VALID_SUITE);
  await writeSuite(path.join(root, "skills", "pr-check", "evals", "evals.json"), INVALID_SUITE);
  await writeSuite(path.join(root, "skills", "pr-check", "evals-runs", "old", "evals", "evals.json"), INVALID_SUITE);
  await writeSuite(path.join(root, "skills", "pr-check", "node_modules", "pkg", "evals", "evals.json"), INVALID_SUITE);
  await writeSuite(path.join(root, "vendor", "deep", "skill", "evals", "evals.json"), VALID_SUITE);

  const result = await runCli(["validate", root, "--json"]);
  assert.equal(result.exitCode, 1, result.stdout);
  assert.equal(result.stderr, "");

  const report = JSON.parse(result.stdout);
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.error, undefined);
  assert.equal(report.input, root);
  assert.equal(report.summary.suiteCount, 3);
  assert.equal(report.summary.okCount, 2);
  assert.equal(report.summary.invalidCount, 1);

  const files = report.suites.map((suite) => suite.file);
  assert.ok(files.every((file) => !file.includes(`${path.sep}evals-runs${path.sep}`)));
  assert.ok(files.every((file) => !file.includes(`${path.sep}node_modules${path.sep}`)));
  assert.ok(files.some((file) => file.endsWith(path.join("vendor", "deep", "skill", "evals", "evals.json"))));

  const invalid = report.suites.find((suite) => suite.status === "invalid");
  assert.equal(invalid.skillName, "pr-check");
  assert.equal(invalid.file, path.join(root, "skills", "pr-check", "evals", "evals.json"));

  const judge = invalid.issues.find((issue) => issue.assertionId === "proves-merge");
  const regex = invalid.issues.find((issue) => issue.assertionId === "mentions-merge");
  assert.equal(judge.evalId, "merge");
  assert.match(judge.message, /judge/);
  assert.equal(regex.evalId, "merge");
  assert.match(regex.message, /regex/);

  const text = await runCli(["validate", root]);
  assert.equal(text.exitCode, 1);
  assert.match(text.stdout, /invalid/);
  assert.match(text.stdout, /eval merge, assertion proves-merge/);
  assert.match(text.stdout, /1 invalid/);
});

test("validate accepts a suite the run loader accepts and defaults to the current directory", async () => {
  const result = await runCli(["validate", "skills/hello-world", "--json"]);
  assert.equal(result.exitCode, 0, result.stdout);
  const report = JSON.parse(result.stdout);
  assert.equal(report.summary.invalidCount, 0);
  assert.equal(report.summary.okCount, 1);
  assert.equal(report.suites[0].status, "ok");
  assert.equal(report.suites[0].skillName, "hello-world");

  const previous = process.cwd();
  const empty = await mkdtemp(path.join(tmpdir(), "arc-skill-eval-validate-empty-"));
  process.chdir(empty);
  try {
    const none = await runCli(["validate", "--json"]);
    assert.equal(none.exitCode, 0, none.stdout);
    assert.equal(JSON.parse(none.stdout).summary.suiteCount, 0);
  } finally {
    process.chdir(previous);
  }
});

test("validate fails the command when the path is missing and rejects unknown flags", async () => {
  const missing = await runCli(["validate", path.join(tmpdir(), "arc-skill-eval-validate-missing"), "--json"]);
  assert.equal(missing.exitCode, 1);
  const error = JSON.parse(missing.stdout);
  assert.equal(error.error.kind, "command");
  assert.match(error.error.message, /No such file or directory/);

  const usage = await runCli(["validate", "--bogus", "--json"]);
  assert.equal(usage.exitCode, 1);
  assert.equal(JSON.parse(usage.stdout).error.kind, "usage");
});

async function writeSuite(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(value, null, 2));
}
