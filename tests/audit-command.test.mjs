import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { auditCommand, renderAuditMarkdown } from "../dist/cli/audit-command.js";
import { runCli } from "../dist/index.js";

// Failure modes for `audit --fail-on` (written before code):
//  1. Default `audit` (without `--fail-on`) starts exiting non-zero on findings,
//     breaking existing non-gating callers.
//  2. Invalid `--fail-on` value is silently ignored instead of a usage error.
//  3. `--fail-on high` fails on warn/info-only findings, or passes when a high
//     finding (such as an invalid evals.json) exists.
//  4. `--fail-on warn` misses high findings (breaking high >= warn >= info).
//  5. `--fail-on ... --json` exits 0 early before checking the threshold, or
//     emits an `{ error }` object instead of the full audit JSON verdict.

test("auditCommand reports deterministic skill findings", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-skill-eval-audit-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const skillDir = path.join(root, "demo-skill");
  await mkdir(skillDir, { recursive: true });
  await writeFile(path.join(skillDir, "SKILL.md"), `---
name: demo-skill
description: Use when asked to demo a skill.
disable-model-invocation: true
---
# Demo

See [MISSING.md](MISSING.md).
`, "utf8");

  const result = await auditCommand({ input: root });

  assert.equal(result.summary.skillCount, 1);
  assert.equal(result.skills[0].name, "demo-skill");
  assert.equal(result.skills[0].hasEvals, false);
  assert.ok(result.skills[0].findings.some((finding) => finding.category === "local-link"));
  assert.ok(result.skills[0].findings.some((finding) => finding.category === "eval-coverage"));
  assert.ok(result.skills[0].findings.some((finding) => finding.category === "invocation"));

  const markdown = renderAuditMarkdown(result);
  assert.match(markdown, /# Skill Audit/);
  assert.match(markdown, /demo-skill/);
});

test("audit --fail-on gates exit code by severity in both markdown and --json modes", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-skill-eval-audit-gate-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  // Skill A: warn findings only (missing evals + trigger-heavy user-invoked description), no high findings.
  const warnSkill = path.join(root, "warn-only");
  await mkdir(warnSkill, { recursive: true });
  await writeFile(
    path.join(warnSkill, "SKILL.md"),
    "---\nname: warn-only\ndescription: Use when testing warn-only audit.\ndisable-model-invocation: true\n---\n\n# Warn only\n",
    "utf8",
  );

  // Default audit (no --fail-on) stays exit 0 even with findings.
  const defaultRun = await runCli(["audit", warnSkill]);
  assert.equal(defaultRun.exitCode, 0);

  // --fail-on high passes when only warn/info findings exist.
  const highPass = await runCli(["audit", warnSkill, "--fail-on", "high", "--json"]);
  assert.equal(highPass.exitCode, 0);
  const highPassBody = JSON.parse(highPass.stdout);
  assert.equal(highPassBody.summary.highCount, 0);
  assert.ok(highPassBody.summary.warnCount > 0);

  // --fail-on warn fails with exit 1 and keeps the structured verdict payload in --json mode.
  const warnFail = await runCli(["audit", warnSkill, "--fail-on=warn", "--json"]);
  assert.equal(warnFail.exitCode, 1);
  const warnFailBody = JSON.parse(warnFail.stdout);
  assert.equal(warnFailBody.schemaVersion, 1);
  assert.equal(warnFailBody.error, undefined);
  assert.ok(warnFailBody.summary.warnCount > 0);

  // Skill B: invalid evals.json produces a `high` finding.
  const highSkill = path.join(root, "bad-suite");
  await mkdir(path.join(highSkill, "evals"), { recursive: true });
  await writeFile(
    path.join(highSkill, "SKILL.md"),
    "---\nname: bad-suite\ndescription: Use when testing invalid evals.\n---\n\n# Bad\n",
    "utf8",
  );
  await writeFile(
    path.join(highSkill, "evals", "evals.json"),
    JSON.stringify({ skill_name: "bad-suite", evals: [{ id: "bad", prompt: "hi", assertions: [{ kind: "judge" }] }] }),
    "utf8",
  );

  // Both --fail-on high and --fail-on warn must fail on a high finding.
  const highFailMd = await runCli(["audit", highSkill, "--fail-on", "high"]);
  assert.equal(highFailMd.exitCode, 1);
  assert.match(highFailMd.stdout, /# Skill Audit/);

  const highFailJson = await runCli(["audit", highSkill, "--fail-on", "high", "--json"]);
  assert.equal(highFailJson.exitCode, 1);
  const highFailBody = JSON.parse(highFailJson.stdout);
  assert.equal(highFailBody.error, undefined);
  assert.ok(highFailBody.summary.highCount > 0);

  const warnCatchesHigh = await runCli(["audit", highSkill, "--fail-on", "warn"]);
  assert.equal(warnCatchesHigh.exitCode, 1);

  // Invalid --fail-on value is a usage error.
  const badFlag = await runCli(["audit", warnSkill, "--fail-on", "bogus", "--json"]);
  assert.equal(badFlag.exitCode, 1);
  const badFlagBody = JSON.parse(badFlag.stdout);
  assert.equal(badFlagBody.error.kind, "usage");
  assert.match(badFlagBody.error.message, /--fail-on/);
});
