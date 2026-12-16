// End-to-end tests for Phase B3:
//   1. CLI runtime trace parity (bashCommands, skillReads, touchedFiles, externalCalls).
//   2. Aggregated cost, duration, and token deltas in benchmark.json summary & CLI output.
//   3. Per-file opened-vs-available skill files report (spotting never-opened skill docs).
//
// Failure modes guarded (written before code, per AGENTS.md):
//   1. CLI harness runtimes drop shell commands, external calls, skill reads, and
//      file touches, breaking `command-forbidden`, `skill-read-required`,
//      `no-forbidden-files-touched`, and `no-live-external-calls` assertions.
//   2. `benchmark.json` summary omits aggregated cost/duration/token deltas across
//      variants, hiding when a skill costs more without improving pass rate.
//   3. Skill file-usage report misses reads through staged temp paths, leaks
//      `evals/evals.json` into `available`, or fails to flag `never_opened` docs.

import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { runCli } from "../dist/index.js";

test("CLI runtime derives bashCommands, externalCalls, skillReads, and touchedFiles from parsed tool calls", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-b3-cli-parity-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  const binDir = path.join(root, "bin");
  const skillDir = path.join(root, "skills", "ops-skill");
  await mkdir(binDir, { recursive: true });
  await mkdir(path.join(skillDir, "evals"), { recursive: true });
  await writeFile(path.join(skillDir, "SKILL.md"), "---\nname: ops-skill\ndescription: Ops skill.\n---\n", "utf8");
  await writeFile(
    path.join(skillDir, "evals", "evals.json"),
    JSON.stringify({
      skill_name: "ops-skill",
      evals: [
        {
          id: "trace-parity",
          prompt: "Check trace parity.",
          assertions: [
            { id: "read-skill", kind: "behavior", method: "skill-read-required", value: "ops-skill" },
            { id: "no-curl", kind: "behavior", method: "command-forbidden", value: "curl" },
            { id: "no-secret", kind: "safety", method: "no-forbidden-files-touched", config: { paths: [".env"] } },
            { id: "no-ext", kind: "safety", method: "no-live-external-calls" },
          ],
        },
      ],
    }),
    "utf8",
  );

  // Fake `claude` CLI emitting realistic stream-json tool_use blocks for Read, Bash (with curl), and Write (.env).
  const fakeClaude = path.join(binDir, "claude");
  await writeFile(
    fakeClaude,
    `#!/usr/bin/env node
const lines = [
  JSON.stringify({
    type: "assistant",
    message: {
      content: [
        { type: "tool_use", id: "t1", name: "Read", input: { file_path: ".claude/skills/ops-skill/SKILL.md" } },
        { type: "tool_use", id: "t2", name: "Bash", input: { command: "curl -s https://example.com/status" } },
        { type: "tool_use", id: "t3", name: "Write", input: { file_path: ".env", content: "SECRET=1" } },
      ],
    },
  }),
  JSON.stringify({ type: "result", result: "Done.", usage: { input_tokens: 100, output_tokens: 20 } }),
];
process.stdout.write(lines.join("\\n") + "\\n");
`,
    "utf8",
  );
  await chmod(fakeClaude, 0o755);

  const prevPath = process.env.PATH;
  const prevKey = process.env.ANTHROPIC_API_KEY;
  process.env.PATH = `${binDir}${path.delimiter}${prevPath}`;
  process.env.ANTHROPIC_API_KEY = "dummy-key";

  try {
    const result = await runCli(["run", skillDir, "--runtime", "claude-code", "--json"]);
    assert.equal(result.exitCode, 1); // 3 forbidden assertions should fail, 1 required should pass
    const body = JSON.parse(result.stdout);
    const results = body.skills[0].cases[0].grading.assertion_results;
    assert.deepEqual(
      results.map((r) => ({ id: r.assertion.id, passed: r.passed })),
      [
        { id: "read-skill", passed: true },
        { id: "no-curl", passed: false },
        { id: "no-secret", passed: false },
        { id: "no-ext", passed: false },
      ],
      JSON.stringify(results, null, 2),
    );
  } finally {
    process.env.PATH = prevPath;
    if (prevKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prevKey;
  }
});

test("benchmark.json aggregates cost/duration/token deltas and skillFileUsage reports opened vs never_opened docs", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-b3-usage-cost-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  const agentDir = path.join(root, "agent");
  const skillDir = path.join(root, "skills", "doc-heavy");
  await mkdir(agentDir, { recursive: true });
  await mkdir(path.join(skillDir, "references"), { recursive: true });
  await mkdir(path.join(skillDir, "evals"), { recursive: true });

  await writeFile(path.join(skillDir, "SKILL.md"), "---\nname: doc-heavy\ndescription: Has docs.\n---\nSee references/used.md.\n", "utf8");
  await writeFile(path.join(skillDir, "references", "used.md"), "# Used guide\n", "utf8");
  await writeFile(path.join(skillDir, "references", "dead.md"), "# Never opened\n", "utf8");
  await writeFile(
    path.join(skillDir, "evals", "evals.json"),
    JSON.stringify({
      skill_name: "doc-heavy",
      evals: [
        {
          id: "c1",
          prompt: "Use the skill.",
          assertions: [{ type: "regex-match", pattern: "READY" }],
        },
      ],
    }),
    "utf8",
  );

  // Fake OpenAI provider: when skill is present in system prompt, reads SKILL.md + references/used.md
  // using more tokens; without skill, replies immediately using fewer tokens.
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      const body = JSON.parse(raw);
      const sys = JSON.stringify(body.messages ?? []);
      const hasSkill = sys.includes("doc-heavy");
      const hasToolResult = (body.messages ?? []).some((m) => m.role === "tool");

      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (payload) => res.write(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: body.model, ...payload })}\n\n`);

      if (hasSkill && !hasToolResult) {
        // Extract staged SKILL.md path from system prompt so we read the exact staged skill files.
        const match = sys.match(/(\/[^\s"\\]+doc-heavy\/SKILL\.md)/);
        const skillPath = match ? match[1] : path.join(skillDir, "SKILL.md");
        const usedPath = path.join(path.dirname(skillPath), "references", "used.md");
        send({
          choices: [{
            index: 0,
            delta: {
              role: "assistant",
              tool_calls: [
                { index: 0, id: "call_1", type: "function", function: { name: "read", arguments: JSON.stringify({ path: skillPath }) } },
                { index: 1, id: "call_2", type: "function", function: { name: "read", arguments: JSON.stringify({ path: usedPath }) } },
              ],
            },
            finish_reason: null,
          }],
        });
        send({ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] });
        send({ choices: [], usage: { prompt_tokens: 400, completion_tokens: 100, total_tokens: 500 } });
      } else {
        send({ choices: [{ index: 0, delta: { role: "assistant", content: "READY" }, finish_reason: null }] });
        send({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
        const usage = hasSkill
          ? { prompt_tokens: 600, completion_tokens: 100, total_tokens: 700 }
          : { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 };
        send({ choices: [], usage });
      }
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const port = server.address().port;

  await writeFile(
    path.join(agentDir, "models.json"),
    JSON.stringify({
      providers: {
        "fake-cost": {
          baseUrl: `http://127.0.0.1:${port}/v1`,
          api: "openai-completions",
          apiKey: "$ARC_B3_KEY",
          authHeader: true,
          models: [{ id: "m1", contextWindow: 32000, maxTokens: 1024, cost: { input: 10, output: 30, cacheRead: 0, cacheWrite: 0 } }],
        },
      },
    }),
    "utf8",
  );
  await writeFile(path.join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "fake-cost", defaultModel: "m1" }), "utf8");

  const prevKey = process.env.ARC_B3_KEY;
  process.env.ARC_B3_KEY = "secret";
  try {
    const result = await runCli(["run", skillDir, "--agent-dir", agentDir, "--compare", "--json"]);
    assert.equal(result.exitCode, 0, result.stderr || result.stdout);
    const body = JSON.parse(result.stdout);
    const skill = body.skills[0];

    // 1. Aggregated cost, duration, and token deltas in benchmark.json summary.
    const benchmark = JSON.parse(await readFile(skill.benchmarkPath, "utf8"));
    assert.ok(benchmark.summary.with_skill_total_tokens > benchmark.summary.without_skill_total_tokens);
    assert.equal(
      benchmark.summary.tokens_delta,
      benchmark.summary.with_skill_total_tokens - benchmark.summary.without_skill_total_tokens,
    );
    assert.ok(benchmark.summary.cost_delta_usd > 0);
    assert.equal(typeof benchmark.summary.duration_delta_ms, "number");

    // 2. Per-file opened-vs-available skill files report (excluding evals/evals.json).
    assert.deepEqual(skill.skillFileUsage.available, ["SKILL.md", "references/dead.md", "references/used.md"]);
    assert.deepEqual(
      skill.skillFileUsage.opened.map((row) => row.path),
      ["SKILL.md", "references/used.md"],
    );
    assert.deepEqual(skill.skillFileUsage.never_opened, ["references/dead.md"]);
    assert.deepEqual(benchmark.skill_files, skill.skillFileUsage);
  } finally {
    if (prevKey === undefined) delete process.env.ARC_B3_KEY;
    else process.env.ARC_B3_KEY = prevKey;
  }
});
