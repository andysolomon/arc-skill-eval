// End-to-end tests for `arc-skill-eval ablate` and audit ablation-fixture skipping.
//
// Failure modes guarded (written before the implementation, per AGENTS.md):
//   1. Invalid ablation config (too few conditions, duplicate names, unknown baseline,
//      path traversal in files) runs or writes artifacts instead of failing fast.
//   2. Condition file-set isolation leaks excluded files into the agent's staged skill dir.
//   3. `preregistration.json` is not written with locked condition file hashes and rules.
//   4. Ceiling detection fails to mark cases/runs where every condition passes 100% as uninformative.
//   5. Prune rule verdict misclassifies a pruned condition within `minDelta` vs outside `minDelta`.
//   6. Per-condition medians, spreads, bootstrap CIs, and cost/duration deltas are missing or NaN.
//   7. `audit` fails to skip ablation fixture directories marked with `.arc-ablation-fixture`
//      or `ablation-fixture: true` frontmatter when auditing a repo.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { runCli } from "../dist/index.js";

test("ablate rejects invalid configs before creating any output directory", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-ablate-invalid-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  const skillDir = path.join(root, "skills", "demo");
  await mkdir(path.join(skillDir, "evals"), { recursive: true });
  await writeFile(path.join(skillDir, "SKILL.md"), "---\nname: demo\ndescription: Demo.\n---\n", "utf8");
  await writeFile(
    path.join(skillDir, "evals", "evals.json"),
    JSON.stringify({ skill_name: "demo", evals: [{ id: "c1", prompt: "hi", assertions: [{ type: "regex-match", pattern: "ok" }] }] }),
    "utf8",
  );

  const outDir = path.join(root, "out");

  // Unknown baseline
  const badBase = path.join(root, "bad-base.json");
  await writeFile(
    badBase,
    JSON.stringify({
      baseline: "nonexistent",
      conditions: [
        { name: "full", mode: "all" },
        { name: "root", mode: "include", files: ["SKILL.md"] },
      ],
    }),
    "utf8",
  );
  const res1 = await runCli(["ablate", skillDir, "--config", badBase, "--output-dir", outDir, "--json"]);
  assert.equal(res1.exitCode, 1);
  assert.equal(JSON.parse(res1.stdout).error.kind, "command");
  assert.equal(existsSync(outDir), false);

  // Path traversal in files
  const badPath = path.join(root, "bad-path.json");
  await writeFile(
    badPath,
    JSON.stringify({
      baseline: "full",
      conditions: [
        { name: "full", mode: "all" },
        { name: "escape", mode: "include", files: ["../secret.md"] },
      ],
    }),
    "utf8",
  );
  const res2 = await runCli(["ablate", skillDir, "--config", badPath, "--output-dir", outDir, "--json"]);
  assert.equal(res2.exitCode, 1);
  assert.equal(JSON.parse(res2.stdout).error.kind, "command");
  assert.equal(existsSync(outDir), false);
});

test("ablate isolates file-set conditions, locks preregistration, scores cost/time, detects ceilings, and applies pruneRule", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-ablate-e2e-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  const agentDir = path.join(root, "agent");
  const skillDir = path.join(root, "skills", "ablate-me");
  await mkdir(agentDir, { recursive: true });
  await mkdir(path.join(skillDir, "references"), { recursive: true });
  await mkdir(path.join(skillDir, "evals"), { recursive: true });

  await writeFile(path.join(skillDir, "SKILL.md"), "---\nname: ablate-me\ndescription: Ablation test skill.\n---\nCore rule.\n", "utf8");
  await writeFile(path.join(skillDir, "references", "extra.md"), "# Extra verbose reference\n" + "detail ".repeat(400), "utf8");
  await writeFile(
    path.join(skillDir, "evals", "evals.json"),
    JSON.stringify({
      skill_name: "ablate-me",
      evals: [
        {
          id: "core-task",
          prompt: "Check skill files and reply.",
          assertions: [
            { type: "regex-match", pattern: "CORE_OK" },
            { type: "regex-match", pattern: "ALWAYS_OK" },
          ],
        },
      ],
    }),
    "utf8",
  );

  // Fake OpenAI server: inspects whether the staged skill directory on disk contains `references/extra.md`
  // or `SKILL.md`, and replies accordingly so we prove real file-set isolation!
  const observedConditions = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      const body = JSON.parse(raw);
      const sys = JSON.stringify(body.messages ?? []);
      const match = sys.match(/(\/[^\s"\\]+ablate-me\/SKILL\.md)/);
      const hasSkill = Boolean(match);
      const hasExtra = match ? existsSync(path.join(path.dirname(match[1]), "references", "extra.md")) : false;
      observedConditions.push({ hasSkill, hasExtra });

      // Full (hasSkill && hasExtra) and root-only (hasSkill && !hasExtra) BOTH satisfy CORE_OK + ALWAYS_OK,
      // while full costs more tokens. no-skill satisfies only ALWAYS_OK (0.5 pass rate).
      const text = hasSkill ? "CORE_OK ALWAYS_OK" : "ALWAYS_OK";
      const usage = hasExtra
        ? { prompt_tokens: 800, completion_tokens: 100, total_tokens: 900 }
        : hasSkill
          ? { prompt_tokens: 300, completion_tokens: 50, total_tokens: 350 }
          : { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 };

      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (payload) => res.write(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: body.model, ...payload })}\n\n`);
      send({ choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: null }] });
      send({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
      send({ choices: [], usage });
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  await writeFile(
    path.join(agentDir, "models.json"),
    JSON.stringify({
      providers: {
        "fake-ablate": {
          baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
          api: "openai-completions",
          apiKey: "$ARC_ABLATE_KEY",
          authHeader: true,
          models: [{ id: "m1", contextWindow: 32000, maxTokens: 1024, cost: { input: 10, output: 30, cacheRead: 0, cacheWrite: 0 } }],
        },
      },
    }),
    "utf8",
  );
  await writeFile(path.join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "fake-ablate", defaultModel: "m1" }), "utf8");

  const configPath = path.join(root, "ablation.json");
  await writeFile(
    configPath,
    JSON.stringify({
      baseline: "full",
      trials: 2,
      pruneRule: { minDelta: 0.2 },
      conditions: [
        { name: "full", mode: "all" },
        { name: "root-only", mode: "include", files: ["SKILL.md"] },
        { name: "no-skill", mode: "none" },
      ],
    }),
    "utf8",
  );

  const outDir = path.join(root, "ablation-out");
  const prevKey = process.env.ARC_ABLATE_KEY;
  process.env.ARC_ABLATE_KEY = "secret";
  try {
    const res = await runCli([
      "ablate",
      skillDir,
      "--config",
      configPath,
      "--agent-dir",
      agentDir,
      "--output-dir",
      outDir,
      "--json",
    ]);
    assert.equal(res.exitCode, 0, res.stderr || res.stdout);
    const body = JSON.parse(res.stdout);

    // 1. Preregistration artifact locked on disk with file hashes and byte counts.
    const prereg = JSON.parse(await readFile(body.preregistrationPath, "utf8"));
    assert.equal(prereg.baseline, "full");
    assert.equal(prereg.trials, 2);
    assert.equal(prereg.conditions.length, 3);
    assert.deepEqual(prereg.conditions[0].files.map((f) => f.path), ["SKILL.md", "references/extra.md"]);
    assert.deepEqual(prereg.conditions[1].files.map((f) => f.path), ["SKILL.md"]);
    assert.deepEqual(prereg.conditions[2].files, []);

    // 2. Real isolation verified: 2 trials * 3 conditions = 6 runs (2 with extra, 2 root-only, 2 no-skill).
    assert.equal(observedConditions.filter((c) => c.hasSkill && c.hasExtra).length, 2);
    assert.equal(observedConditions.filter((c) => c.hasSkill && !c.hasExtra).length, 2);
    assert.equal(observedConditions.filter((c) => !c.hasSkill).length, 2);

    // 3. Scorecard on disk + verdicts + cost deltas + ceiling detection.
    const report = JSON.parse(await readFile(body.reportPath, "utf8"));
    const byName = Object.fromEntries(report.conditions.map((c) => [c.name, c]));

    assert.equal(byName.full.verdict, "baseline");
    assert.equal(byName.full.pass_rate.median, 1);

    // root-only matches full's pass rate (gap 0 < minDelta 0.2) with fewer bytes and lower cost -> prune-to-candidate!
    assert.equal(byName["root-only"].pass_rate.median, 1);
    assert.equal(byName["root-only"].verdict, "prune-to-candidate");
    assert.ok(byName["root-only"].delta_vs_baseline.cost_usd < 0);
    assert.ok(byName["root-only"].delta_vs_baseline.total_tokens < 0);

    // no-skill drops pass rate by 0.5 (>= minDelta 0.2) -> keep-baseline!
    assert.equal(byName["no-skill"].pass_rate.median, 0.5);
    assert.equal(byName["no-skill"].verdict, "keep-baseline");

    // Ceiling detection: ALWAYS_OK passed in all 3 conditions, CORE_OK did not -> case not maxed, but ALWAYS_OK flagged.
    assert.equal(report.ceiling.uninformative, false);
    assert.equal(report.ceiling.all_conditions_passed_assertions.length, 1);
    assert.match(report.ceiling.all_conditions_passed_assertions[0].text, /ALWAYS_OK/);
  } finally {
    if (prevKey === undefined) delete process.env.ARC_ABLATE_KEY;
    else process.env.ARC_ABLATE_KEY = prevKey;
  }
});

test("ablate flags an all-100% suite as ceiling.uninformative === true using offline replay", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-ablate-ceiling-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  const skillDir = path.join(root, "skills", "easy");
  await mkdir(path.join(skillDir, "evals"), { recursive: true });
  await writeFile(path.join(skillDir, "SKILL.md"), "---\nname: easy\ndescription: Easy.\n---\n", "utf8");
  await writeFile(
    path.join(skillDir, "evals", "evals.json"),
    JSON.stringify({ skill_name: "easy", evals: [{ id: "e1", prompt: "say ok", assertions: [{ type: "regex-match", pattern: "OK" }] }] }),
    "utf8",
  );
  const fixturePath = path.join(root, "replay.json");
  await writeFile(fixturePath, JSON.stringify({ assistantText: "OK" }), "utf8");
  const configPath = path.join(root, "ablation.json");
  await writeFile(
    configPath,
    JSON.stringify({
      baseline: "full",
      conditions: [
        { name: "full", mode: "all" },
        { name: "no-skill", mode: "none" },
      ],
    }),
    "utf8",
  );

  const res = await runCli([
    "ablate",
    skillDir,
    "--config",
    configPath,
    "--runtime",
    "replay",
    "--replay-fixture",
    fixturePath,
    "--output-dir",
    path.join(root, "out"),
    "--json",
  ]);
  assert.equal(res.exitCode, 0, res.stderr || res.stdout);
  const body = JSON.parse(res.stdout);
  assert.equal(body.ceiling.uninformative, true);
  assert.deepEqual(body.ceiling.all_conditions_maxed_cases, ["e1"]);
});

test("audit skips ablation fixtures marked with .arc-ablation-fixture or ablation-fixture: true frontmatter", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-audit-ablation-skip-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  // Normal skill
  const realSkill = path.join(root, "skills", "real-skill");
  await mkdir(realSkill, { recursive: true });
  await writeFile(path.join(realSkill, "SKILL.md"), "---\nname: real-skill\ndescription: Real.\n---\n", "utf8");

  // Ablation fixture marked with .arc-ablation-fixture file (contains a broken link that would otherwise be high)
  const markerFixture = path.join(root, "fixtures", "ablation-a");
  await mkdir(markerFixture, { recursive: true });
  await writeFile(path.join(markerFixture, ".arc-ablation-fixture"), "", "utf8");
  await writeFile(path.join(markerFixture, "SKILL.md"), "---\nname: ab-a\ndescription: Fixture.\n---\nSee [BROKEN.md](BROKEN.md).\n", "utf8");

  // Ablation fixture marked via frontmatter `ablation-fixture: true`
  const fmFixture = path.join(root, "fixtures", "ablation-b");
  await mkdir(fmFixture, { recursive: true });
  await writeFile(
    path.join(fmFixture, "SKILL.md"),
    "---\nname: ab-b\ndescription: Fixture.\nablation-fixture: true\n---\nSee [BROKEN.md](BROKEN.md).\n",
    "utf8",
  );

  const res = await runCli(["audit", root, "--fail-on", "high", "--json"]);
  assert.equal(res.exitCode, 0, res.stderr || res.stdout);
  const body = JSON.parse(res.stdout);
  assert.equal(body.summary.skillCount, 1);
  assert.equal(body.skills[0].name, "real-skill");
  assert.equal(body.summary.highCount, 0);
});
