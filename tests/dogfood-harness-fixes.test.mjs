// End-to-end tests for the 4 harness bugs caught during the live formal-verification bake-off:
//   1. Agent-created skills under `.claude/skills/` were stripped from `outputs/` along with
//      harness-staged skills.
//   2. Claude Code `result.total_cost_usd` was ignored (`estimated_cost_usd` stayed 0).
//   3. `skillFileUsage` missed Claude `Skill` tool invocations and `Bash` reads of skill refs.
//   4. Pi `settings.json` `packages` ran `npm install` in isolated mode and leaked text onto stdout.
//
// Failure modes guarded (written before the fixes, per AGENTS.md):
//   1. Agent creates `.claude/skills/verify-demo/SKILL.md` -> missing from `outputs/`, OR
//      harness-staged `.claude/skills/author-skill/` leaks into `outputs/`.
//   2. Agent creates no skills under `.claude/skills/` -> empty `.claude/skills/` leaks into `outputs/`.
//   3. Claude `result.total_cost_usd` is dropped -> `timing.json` / `benchmark.json` report $0.
//   4. `Skill` tool and `Bash` `cat` of a reference doc are missed -> `skillFileUsage.never_opened`
//      falsely lists `SKILL.md` and `references/guide.md`.
//   5. Pi `settings.json` with `packages` triggers `npm install` in isolated mode or pollutes stdout.

import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { runCli } from "../dist/index.js";

test("claude-code preserves agent-created skills in outputs/, captures total_cost_usd, and tracks Skill + Bash file usage", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-dogfood-claude-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  const binDir = path.join(root, "bin");
  const skillDir = path.join(root, "skills", "author-skill");
  await mkdir(binDir, { recursive: true });
  await mkdir(path.join(skillDir, "references"), { recursive: true });
  await mkdir(path.join(skillDir, "evals"), { recursive: true });

  await writeFile(path.join(skillDir, "SKILL.md"), "---\nname: author-skill\ndescription: Authors a local verify skill.\n---\n", "utf8");
  await writeFile(path.join(skillDir, "references", "guide.md"), "# Guide\n", "utf8");
  await writeFile(path.join(skillDir, "references", "unused.md"), "# Unused\n", "utf8");
  await writeFile(
    path.join(skillDir, "evals", "evals.json"),
    JSON.stringify({
      skill_name: "author-skill",
      evals: [
        {
          id: "create-local-skill",
          prompt: "Create a project-local verify skill.",
          assertions: [
            { type: "file-exists", path: ".claude/skills/verify-demo/SKILL.md" },
            { type: "regex-match", pattern: "DONE" },
          ],
        },
      ],
    }),
    "utf8",
  );

  // Fake `claude`: when the staged skill exists (`with_skill`), invokes Skill tool, reads guide.md via Bash,
  // writes `.claude/skills/verify-demo/SKILL.md`, and emits `total_cost_usd: 0.4321`.
  // When no staged skill exists (`without_skill`), writes nothing under `.claude/skills/` and emits `total_cost_usd: 0.1000`.
  const fakeClaude = path.join(binDir, "claude");
  await writeFile(
    fakeClaude,
    `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const cwd = process.cwd();
const hasStaged = fs.existsSync(path.join(cwd, ".claude/skills/author-skill/SKILL.md"));
if (hasStaged) {
  fs.mkdirSync(path.join(cwd, ".claude/skills/verify-demo"), { recursive: true });
  fs.writeFileSync(path.join(cwd, ".claude/skills/verify-demo/SKILL.md"), "---\\nname: verify-demo\\n---\\n");
  const lines = [
    JSON.stringify({
      type: "assistant",
      message: {
        content: [
          { type: "tool_use", id: "t1", name: "Skill", input: { skill: "author-skill" } },
          { type: "tool_use", id: "t2", name: "Bash", input: { command: "cat .claude/skills/author-skill/references/guide.md" } },
        ],
      },
    }),
    JSON.stringify({
      type: "result",
      result: "DONE",
      total_cost_usd: 0.4321,
      usage: { input_tokens: 100, output_tokens: 50 },
    }),
  ];
  process.stdout.write(lines.join("\\n") + "\\n");
} else {
  const lines = [
    JSON.stringify({
      type: "result",
      result: "DONE",
      total_cost_usd: 0.1000,
      usage: { input_tokens: 40, output_tokens: 20 },
    }),
  ];
  process.stdout.write(lines.join("\\n") + "\\n");
}
`,
    "utf8",
  );
  await chmod(fakeClaude, 0o755);

  const prevPath = process.env.PATH;
  const prevKey = process.env.ANTHROPIC_API_KEY;
  process.env.PATH = `${binDir}${path.delimiter}${prevPath}`;
  process.env.ANTHROPIC_API_KEY = "dummy-key";

  try {
    const res = await runCli([
      "run",
      skillDir,
      "--runtime",
      "claude-code",
      "--compare",
      "--output-dir",
      path.join(root, "out"),
      "--json",
    ]);
    assert.equal(res.exitCode, 0, res.stderr || res.stdout);
    const body = JSON.parse(res.stdout);
    const skill = body.skills[0];

    // 1. Outputs preservation vs staging exclusion:
    const withOutputs = (await readdir(skill.cases[0].variants.with_skill.outputsDir, { recursive: true }))
      .map((p) => p.split(path.sep).join("/"));
    assert.ok(
      withOutputs.includes(".claude/skills/verify-demo/SKILL.md"),
      `agent-created skill must be preserved in outputs/: ${withOutputs.join(", ")}`,
    );
    assert.ok(
      !withOutputs.some((p) => p.startsWith(".claude/skills/author-skill")),
      `harness-staged skill must NOT leak into outputs/: ${withOutputs.join(", ")}`,
    );

    const withoutOutputs = (await readdir(skill.cases[0].variants.without_skill.outputsDir, { recursive: true }))
      .map((p) => p.split(path.sep).join("/"));
    assert.ok(
      !withoutOutputs.some((p) => p.startsWith(".claude/skills")),
      `without_skill outputs/ should have no .claude/skills entries: ${withoutOutputs.join(", ")}`,
    );

    // 2. Real Claude Code cost flows into timing.json and benchmark.json summary:
    const benchmark = JSON.parse(await readFile(skill.benchmarkPath, "utf8"));
    assert.ok(Math.abs(benchmark.summary.with_skill_cost_usd - 0.4321) < 1e-6);
    assert.ok(Math.abs(benchmark.summary.without_skill_cost_usd - 0.1) < 1e-6);
    assert.ok(Math.abs(benchmark.summary.cost_delta_usd - 0.3321) < 1e-6);

    // 3. skillFileUsage detects Skill tool (SKILL.md) + Bash read (references/guide.md):
    assert.deepEqual(skill.skillFileUsage.available, ["SKILL.md", "references/guide.md", "references/unused.md"]);
    assert.deepEqual(
      skill.skillFileUsage.opened.map((row) => row.path),
      ["SKILL.md", "references/guide.md"],
    );
    assert.deepEqual(skill.skillFileUsage.never_opened, ["references/unused.md"]);
  } finally {
    process.env.PATH = prevPath;
    if (prevKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prevKey;
  }
});

test("isolated Pi run skips user settings.json packages and keeps --json stdout clean", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-dogfood-pi-pkg-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  const agentDir = path.join(root, "agent");
  const skillDir = path.join(root, "skills", "echo");
  await mkdir(agentDir, { recursive: true });
  await mkdir(path.join(skillDir, "evals"), { recursive: true });

  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      const body = JSON.parse(raw);
      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (payload) => res.write(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: body.model, ...payload })}\n\n`);
      send({ choices: [{ index: 0, delta: { role: "assistant", content: "READY" }, finish_reason: null }] });
      send({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
      send({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } });
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  await writeFile(
    path.join(agentDir, "models.json"),
    JSON.stringify({
      providers: {
        "fake-pi": {
          baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
          api: "openai-completions",
          apiKey: "$ARC_PI_PKG_KEY",
          authHeader: true,
          models: [{ id: "m1", contextWindow: 32000, maxTokens: 1024, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }],
        },
      },
    }),
    "utf8",
  );
  // Include a bogus npm package in settings.json; isolated mode must ignore it instead of running npm install.
  await writeFile(
    path.join(agentDir, "settings.json"),
    JSON.stringify({
      defaultProvider: "fake-pi",
      defaultModel: "m1",
      packages: ["npm:@nonexistent-arc-test/should-not-install-in-isolated-mode"],
    }),
    "utf8",
  );
  await writeFile(path.join(skillDir, "SKILL.md"), "---\nname: echo\ndescription: Echo.\n---\n", "utf8");
  await writeFile(
    path.join(skillDir, "evals", "evals.json"),
    JSON.stringify({
      skill_name: "echo",
      evals: [{ id: "e1", prompt: "say READY", assertions: [{ type: "regex-match", pattern: "READY" }] }],
    }),
    "utf8",
  );

  const prevKey = process.env.ARC_PI_PKG_KEY;
  process.env.ARC_PI_PKG_KEY = "secret";
  try {
    const res = await runCli(["run", skillDir, "--agent-dir", agentDir, "--json"]);
    assert.equal(res.exitCode, 0, res.stderr || res.stdout);
    // Must parse cleanly as JSON with zero npm install stdout leakage.
    const body = JSON.parse(res.stdout);
    assert.equal(body.summary.passedCases, 1);
  } finally {
    if (prevKey === undefined) delete process.env.ARC_PI_PKG_KEY;
    else process.env.ARC_PI_PKG_KEY = prevKey;
  }
});
