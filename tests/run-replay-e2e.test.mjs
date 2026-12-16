// End-to-end `arc-skill-eval run --runtime replay --replay-fixture <path>`
// with zero API keys or Pi credentials configured.
//
// Failure modes guarded (written before the implementation, per AGENTS.md):
//  1. `--runtime replay` without `--replay-fixture` silently runs or crashes
//     instead of failing fast with a usage error.
//  2. `--replay-fixture` passed with a non-replay runtime is silently ignored
//     instead of failing fast with a usage error.
//  3. Missing, malformed, or path-escaping replay fixture creates partial run
//     artifacts instead of failing up front with a command error.
//  4. Single-entry fixture fails to run offline (asks for Pi credentials) or
//     omits standard artifacts (`trace.json`, `grading.json`, `outputs/`).
//  5. Known-bad replay fixture still passes (exit 0) instead of failing
//     deterministic assertions with exit 1.
//  6. Multi-case fixture (`{ cases, default }`) ignores per-case entries or
//     crashes obscurely when a case id is unmapped with no default.
//  7. Replay on a suite with judge assertions tries to resolve `replay/scripted`
//     as a Pi judge model instead of failing fast asking for `--judge-model`.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { runCli } from "../dist/index.js";

const PROVIDER_ENV_KEYS = [
  "PI_CODING_AGENT_DIR",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "MISTRAL_API_KEY",
  "XAI_API_KEY",
  "GROQ_API_KEY",
  "OPENROUTER_API_KEY",
  "GITHUB_TOKEN",
  "GH_TOKEN",
];

async function withOfflineEnv(emptyAgentDir, fn) {
  const saved = Object.fromEntries(PROVIDER_ENV_KEYS.map((key) => [key, process.env[key]]));
  for (const key of PROVIDER_ENV_KEYS) delete process.env[key];
  process.env.PI_CODING_AGENT_DIR = emptyAgentDir;
  try {
    return await fn();
  } finally {
    for (const key of PROVIDER_ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

async function makeSkill(root, evals) {
  const skillDir = path.join(root, "skills", "demo-replay");
  await mkdir(path.join(skillDir, "evals"), { recursive: true });
  await writeFile(
    path.join(skillDir, "SKILL.md"),
    "---\nname: demo-replay\ndescription: Demo skill for replay runtime tests.\n---\n\n# Demo\n",
    "utf8",
  );
  await writeFile(
    path.join(skillDir, "evals", "evals.json"),
    JSON.stringify({ skill_name: "demo-replay", evals }, null, 2),
    "utf8",
  );
  return skillDir;
}

async function listRunDirs(skillDir) {
  try {
    return await readdir(path.join(skillDir, "evals-runs"));
  } catch {
    return [];
  }
}

test("replay CLI rejects missing --replay-fixture and rejects --replay-fixture on non-replay runtimes", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-replay-argv-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const skillDir = await makeSkill(root, [
    { id: "c1", prompt: "say hi", assertions: [{ type: "regex-match", pattern: "hi" }] },
  ]);

  const missingFixture = await runCli(["run", skillDir, "--runtime", "replay", "--json"]);
  assert.equal(missingFixture.exitCode, 1);
  const missingBody = JSON.parse(missingFixture.stdout);
  assert.equal(missingBody.error.kind, "usage");
  assert.match(missingBody.error.message, /--replay-fixture/);

  const wrongRuntime = await runCli(["run", skillDir, "--replay-fixture", path.join(root, "f.json"), "--json"]);
  assert.equal(wrongRuntime.exitCode, 1);
  const wrongBody = JSON.parse(wrongRuntime.stdout);
  assert.equal(wrongBody.error.kind, "usage");
  assert.match(wrongBody.error.message, /--runtime replay/);
});

test("replay fails fast before creating artifacts on missing, invalid, or path-escaping fixture files", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-replay-invalid-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const skillDir = await makeSkill(root, [
    { id: "c1", prompt: "say hi", assertions: [{ type: "regex-match", pattern: "hi" }] },
  ]);

  const missing = await runCli([
    "run", skillDir, "--runtime", "replay", "--replay-fixture", path.join(root, "nope.json"), "--json",
  ]);
  assert.equal(missing.exitCode, 1);
  assert.equal(JSON.parse(missing.stdout).error.kind, "command");
  assert.deepEqual(await listRunDirs(skillDir), []);

  const escapePath = path.join(root, "escape.json");
  await writeFile(escapePath, JSON.stringify({ assistantText: "hi", files: { "../escape.txt": "bad" } }), "utf8");
  const escaped = await runCli([
    "run", skillDir, "--runtime", "replay", "--replay-fixture", escapePath, "--json",
  ]);
  assert.equal(escaped.exitCode, 1);
  assert.equal(JSON.parse(escaped.stdout).error.kind, "command");
  assert.match(JSON.parse(escaped.stdout).error.message, /workspace-relative/);
  assert.deepEqual(await listRunDirs(skillDir), []);
});

test("replay runs deterministic suites offline for known-good and known-bad fixtures and writes full artifacts", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-replay-e2e-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const emptyAgentDir = path.join(root, "empty-agent");
  await mkdir(emptyAgentDir, { recursive: true });

  const skillDir = await makeSkill(root, [
    {
      id: "write-report",
      prompt: "Write report.json and reply OK.",
      assertions: [
        { type: "regex-match", pattern: "\\bOK\\b" },
        { type: "file-exists", path: "report.json" },
        { type: "json-valid", path: "report.json" },
      ],
    },
  ]);

  const goodFixture = path.join(root, "good.json");
  await writeFile(
    goodFixture,
    JSON.stringify({
      assistantText: "All done — OK.",
      files: { "report.json": JSON.stringify({ status: "ok" }) },
      usage: { inputTokens: 10, outputTokens: 5 },
    }),
    "utf8",
  );

  const badFixture = path.join(root, "bad.json");
  await writeFile(
    badFixture,
    JSON.stringify({
      assistantText: "Sorry, could not finish.",
      files: { "report.json": "{not valid json" },
    }),
    "utf8",
  );

  await withOfflineEnv(emptyAgentDir, async () => {
    const good = await runCli([
      "run", skillDir, "--runtime", "replay", "--replay-fixture", goodFixture, "--json",
    ]);
    assert.equal(good.exitCode, 0, good.stderr || good.stdout);
    const goodBody = JSON.parse(good.stdout);
    assert.equal(goodBody.summary.passedCases, 1);
    assert.equal(goodBody.summary.passedAssertions, 3);

    const caseDir = path.join(goodBody.skills[0].outputDir, "eval-write-report");
    const trace = JSON.parse(await readFile(path.join(caseDir, "trace.json"), "utf8"));
    assert.equal(trace.identity.runtime, "replay");
    const grading = JSON.parse(await readFile(path.join(caseDir, "grading.json"), "utf8"));
    assert.equal(grading.summary.passed, 3);
    assert.equal(JSON.parse(await readFile(path.join(caseDir, "outputs", "report.json"), "utf8")).status, "ok");

    const bad = await runCli([
      "run", skillDir, "--runtime", "replay", "--replay-fixture", badFixture, "--json",
    ]);
    assert.equal(bad.exitCode, 1);
    const badBody = JSON.parse(bad.stdout);
    assert.equal(badBody.error, undefined);
    assert.equal(badBody.summary.failedCases, 1);
    assert.equal(badBody.summary.passedAssertions, 1); // file-exists passes; regex + json-valid fail
    assert.equal(badBody.summary.failedAssertions, 2);
  });
});

test("replay supports per-case fixtures and reports missing case entries cleanly", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-replay-cases-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const emptyAgentDir = path.join(root, "empty-agent");
  await mkdir(emptyAgentDir, { recursive: true });

  const skillDir = await makeSkill(root, [
    { id: "alpha", prompt: "alpha", assertions: [{ type: "regex-match", pattern: "ALPHA_OK" }] },
    { id: "beta", prompt: "beta", assertions: [{ type: "regex-match", pattern: "BETA_OK" }] },
  ]);

  const multiFixture = path.join(root, "multi.json");
  await writeFile(
    multiFixture,
    JSON.stringify({
      cases: {
        alpha: { assistantText: "ALPHA_OK" },
        beta: { assistantText: "BETA_OK" },
      },
    }),
    "utf8",
  );

  const partialFixture = path.join(root, "partial.json");
  await writeFile(
    partialFixture,
    JSON.stringify({
      cases: {
        alpha: { assistantText: "ALPHA_OK" },
      },
    }),
    "utf8",
  );

  await withOfflineEnv(emptyAgentDir, async () => {
    const ok = await runCli([
      "run", skillDir, "--runtime", "replay", "--replay-fixture", multiFixture, "--json",
    ]);
    assert.equal(ok.exitCode, 0, ok.stderr || ok.stdout);
    assert.equal(JSON.parse(ok.stdout).summary.passedCases, 2);

    const partial = await runCli([
      "run", skillDir, "--runtime", "replay", "--replay-fixture", partialFixture, "--json",
    ]);
    assert.equal(partial.exitCode, 1);
    const partialBody = JSON.parse(partial.stdout);
    assert.equal(partialBody.skills[0].cases.length, 1);
    assert.equal(partialBody.skills[0].errors.length, 1);
    assert.match(partialBody.skills[0].errors[0].message, /beta/);
  });
});

test("replay on a suite with judge assertions fails fast instead of passing replay/scripted to Pi", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-replay-judge-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const emptyAgentDir = path.join(root, "empty-agent");
  await mkdir(emptyAgentDir, { recursive: true });

  const skillDir = await makeSkill(root, [
    { id: "judged", prompt: "greet", assertions: ["The reply greets the user warmly."] },
  ]);
  const fixturePath = path.join(root, "good.json");
  await writeFile(fixturePath, JSON.stringify({ assistantText: "Warm hello!" }), "utf8");

  await withOfflineEnv(emptyAgentDir, async () => {
    const result = await runCli([
      "run", skillDir, "--runtime", "replay", "--replay-fixture", fixturePath, "--json",
    ]);
    assert.equal(result.exitCode, 1);
    const body = JSON.parse(result.stdout);
    assert.equal(body.error.kind, "command");
    assert.match(body.error.message, /--judge-model/);
    assert.doesNotMatch(body.error.message, /replay\/scripted/);
    assert.deepEqual(await listRunDirs(skillDir), []);
  });
});
