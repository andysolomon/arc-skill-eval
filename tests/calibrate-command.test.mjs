// End-to-end tests for `review` human-label slots and `calibrate`.
//
// Failure modes guarded (written before the implementation, per AGENTS.md):
//  1. Missing or malformed feedback.json crashes instead of returning a command error.
//  2. Zero human-labeled assertions causes NaN/Infinity division-by-zero errors.
//  3. Single-class human labels (all pass or all fail) produce NaN for TNR/TPR or
//     invalid Rogan-Gladen correction instead of null + actionable warning.
//  4. Random or inverted judge (TPR + TNR <= 1) divides by <= 0 instead of returning
//     correctedPassRate: null with a warning.
//  5. Rogan-Gladen correction miscalculates true pass rate on known confusion matrix,
//     or bootstrap CI is non-deterministic with the same --seed.
//  6. Invalid --bootstrap / --seed flags are accepted instead of throwing usage error.
//  7. `review` omits per-assertion `human_passed: null` slots or breaks `improve`.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { runCli } from "../dist/index.js";

function makeFeedbackFile(entries) {
  return {
    schema_version: "1",
    run_dir: "/tmp/fake-run",
    compare: false,
    cases: entries.map((entry, idx) => ({
      case_id: entry.caseId ?? `case-${idx + 1}`,
      status: "reviewed",
      notes: "",
      variants: [
        {
          name: "run",
          grading_summary: null,
          feedback: "",
          assertions: entry.assertions.map((a, i) => ({
            index: i,
            text: a.text ?? `assertion-${i}`,
            judge_passed: a.judge,
            human_passed: a.human,
            notes: a.notes ?? "",
          })),
        },
      ],
    })),
  };
}

test("review generates per-assertion human_passed: null slots and calibrate round-trips end-to-end", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-calibrate-e2e-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  const runDir = path.join(root, "run-1");
  const caseDir = path.join(runDir, "eval-alpha");
  await mkdir(caseDir, { recursive: true });
  await writeFile(path.join(caseDir, "assistant.md"), "Hello!\n", "utf8");
  await writeFile(
    path.join(caseDir, "grading.json"),
    JSON.stringify({
      case_id: "alpha",
      assertion_results: [
        { text: "Greets user", passed: true, evidence: "Hello!" },
        { text: "Includes summary", passed: false, evidence: "Missing" },
      ],
      summary: { passed: 1, failed: 1, total: 2, pass_rate: 0.5 },
    }),
    "utf8",
  );

  const reviewed = await runCli(["review", runDir, "--json"]);
  assert.equal(reviewed.exitCode, 0, reviewed.stderr || reviewed.stdout);
  const { feedbackPath } = JSON.parse(reviewed.stdout);
  const feedback = JSON.parse(await readFile(feedbackPath, "utf8"));

  // Check assertion slots exist and default to null.
  const assertions = feedback.cases[0].variants[0].assertions;
  assert.equal(assertions.length, 2);
  assert.equal(assertions[0].judge_passed, true);
  assert.equal(assertions[0].human_passed, null);
  assert.equal(assertions[1].judge_passed, false);
  assert.equal(assertions[1].human_passed, null);

  // Calibrate before any human labels: safe nulls + warning, no NaN.
  const unlabeled = await runCli(["calibrate", feedbackPath, "--json"]);
  assert.equal(unlabeled.exitCode, 0, unlabeled.stderr || unlabeled.stdout);
  const unlabeledBody = JSON.parse(unlabeled.stdout);
  assert.equal(unlabeledBody.labeledCount, 0);
  assert.equal(unlabeledBody.unlabeledCount, 2);
  assert.equal(unlabeledBody.tpr, null);
  assert.equal(unlabeledBody.tnr, null);
  assert.equal(unlabeledBody.kappa, null);
  assert.equal(unlabeledBody.correctedPassRate, null);
  assert.ok(unlabeledBody.warnings.length > 0);
});

test("calibrate recovers exact Rogan-Gladen corrected pass rate, kappa, disagreements, and deterministic bootstrap CI", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-calibrate-math-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  // Construct 100 labeled assertions with known ground truth:
  //   Human PASS = 60: 54 TP (judge=true), 6 FN (judge=false) -> TPR = 54/60 = 0.90
  //   Human FAIL = 40: 32 TN (judge=false), 8 FP (judge=true) -> TNR = 32/40 = 0.80
  //   Observed judge pass rate = (54 + 8) / 100 = 0.62
  //   Rogan-Gladen = (0.62 + 0.80 - 1) / (0.90 + 0.80 - 1) = 0.42 / 0.70 = 0.60 exact!
  const assertions = [
    ...Array.from({ length: 54 }, () => ({ judge: true, human: true })),
    ...Array.from({ length: 6 }, () => ({ judge: false, human: true, notes: "false fail" })),
    ...Array.from({ length: 32 }, () => ({ judge: false, human: false })),
    ...Array.from({ length: 8 }, () => ({ judge: true, human: false, notes: "false pass" })),
  ];
  const feedbackPath = path.join(root, "feedback.json");
  await writeFile(feedbackPath, JSON.stringify(makeFeedbackFile([{ caseId: "batch", assertions }]), null, 2), "utf8");

  const run1 = await runCli(["calibrate", feedbackPath, "--bootstrap", "500", "--seed", "123", "--json"]);
  assert.equal(run1.exitCode, 0, run1.stderr || run1.stdout);
  const body1 = JSON.parse(run1.stdout);

  assert.equal(body1.labeledCount, 100);
  assert.equal(body1.confusion.tp, 54);
  assert.equal(body1.confusion.fn, 6);
  assert.equal(body1.confusion.tn, 32);
  assert.equal(body1.confusion.fp, 8);
  assert.ok(Math.abs(body1.tpr - 0.9) < 1e-9);
  assert.ok(Math.abs(body1.tnr - 0.8) < 1e-9);
  assert.ok(Math.abs(body1.agreement - 0.86) < 1e-9);
  assert.ok(body1.kappa > 0.7 && body1.kappa < 0.75);
  assert.ok(Math.abs(body1.observedPassRate - 0.62) < 1e-9);
  assert.ok(Math.abs(body1.correctedPassRate - 0.60) < 1e-9);
  assert.equal(body1.disagreements.length, 14);
  assert.ok(body1.correctedPassRateCi);
  assert.ok(body1.correctedPassRateCi.lower <= 0.60 && body1.correctedPassRateCi.upper >= 0.60);

  // Determinism with identical seed.
  const run2 = await runCli(["calibrate", feedbackPath, "--bootstrap", "500", "--seed", "123", "--json"]);
  assert.deepEqual(JSON.parse(run2.stdout).correctedPassRateCi, body1.correctedPassRateCi);

  // Human-readable output renders cleanly too.
  const text = await runCli(["calibrate", feedbackPath, "--bootstrap", "200", "--seed", "123"]);
  assert.equal(text.exitCode, 0);
  assert.match(text.stdout, /Judge Calibration/);
  assert.match(text.stdout, /Rogan-Gladen/i);
  assert.match(text.stdout, /Cohen's kappa/i);
});

test("calibrate handles degenerate cases (single class, inverted judge) and rejects invalid flags/files", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-calibrate-edge-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  // Single-class human labels (all true) -> TNR is null, correctedPassRate is null, warning present.
  const singlePath = path.join(root, "single.json");
  await writeFile(
    singlePath,
    JSON.stringify(makeFeedbackFile([{ assertions: [{ judge: true, human: true }, { judge: false, human: true }] }])),
    "utf8",
  );
  const single = await runCli(["calibrate", singlePath, "--json"]);
  assert.equal(single.exitCode, 0);
  const singleBody = JSON.parse(single.stdout);
  assert.equal(singleBody.tnr, null);
  assert.equal(singleBody.correctedPassRate, null);
  assert.ok(singleBody.warnings.length > 0);

  // Inverted judge (TPR=0, TNR=0, TPR+TNR <= 1) -> correctedPassRate is null with warning.
  const invertedPath = path.join(root, "inverted.json");
  await writeFile(
    invertedPath,
    JSON.stringify(makeFeedbackFile([{ assertions: [{ judge: false, human: true }, { judge: true, human: false }] }])),
    "utf8",
  );
  const inverted = await runCli(["calibrate", invertedPath, "--json"]);
  assert.equal(inverted.exitCode, 0);
  const invertedBody = JSON.parse(inverted.stdout);
  assert.equal(invertedBody.tpr, 0);
  assert.equal(invertedBody.tnr, 0);
  assert.equal(invertedBody.correctedPassRate, null);
  assert.ok(invertedBody.warnings.some((w) => /TPR \+ TNR/i.test(w)));

  // Missing file -> command error.
  const missing = await runCli(["calibrate", path.join(root, "missing.json"), "--json"]);
  assert.equal(missing.exitCode, 1);
  assert.equal(JSON.parse(missing.stdout).error.kind, "command");

  // Bad --bootstrap flag -> usage error.
  const badBoot = await runCli(["calibrate", singlePath, "--bootstrap", "0", "--json"]);
  assert.equal(badBoot.exitCode, 1);
  assert.equal(JSON.parse(badBoot.stdout).error.kind, "usage");
});
