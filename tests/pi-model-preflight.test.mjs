import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";

import { runCli } from "../dist/index.js";
import { preflightPiModels } from "../dist/pi/model-preflight.js";

// Ways the default-model preflight can fail:
// - No --model and no Pi login/key used to fan out into one "No API key" error per case,
//   without naming the runtime, the model, or the env var. It must fail once, before any case.
// - --model openrouter/<id> without OPENROUTER_API_KEY must name pi-sdk, that model, and OPENROUTER_API_KEY.
// - OPENROUTER_API_KEY set must count as credentials for that provider, so preflight does not reject it.
// - An explicit model whose models.json apiKey env var is unset must still fail once and name that variable.

describe("pi default-model preflight", { concurrency: false }, () => {
test("run fails once when the implicit default model has no credentials", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-skill-eval-preflight-"));
  const agentDir = path.join(root, "agent");
  const skillDir = path.join(root, "skill");
  await mkdir(agentDir, { recursive: true });
  await mkdir(path.join(skillDir, "evals"), { recursive: true });
  await writeFile(path.join(skillDir, "SKILL.md"), "---\nname: echo-ready\ndescription: Reply ready.\n---\n\nReply ready.\n");
  await writeFile(path.join(skillDir, "evals", "evals.json"), JSON.stringify({
    skill_name: "echo-ready",
    evals: ["first", "second", "third"].map((id) => ({
      id,
      prompt: "Are you ready?",
      assertions: [{ type: "regex-match", pattern: "ready", target: "assistant-text" }],
    })),
  }));

  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  const restoreKeys = hideProviderCredentials();
  try {
    const result = await runCli(["run", skillDir, "--json"]);
    assert.equal(result.exitCode, 1);
    const body = JSON.parse(result.stdout);
    assert.equal(body.error.kind, "command");
    assert.equal(body.summary, undefined);
    assert.match(body.error.message, /Runtime pi-sdk/);
    assert.match(body.error.message, /no credentials/i);
    assert.match(body.error.message, /OPENROUTER_API_KEY/);
    assert.match(body.error.message, /openrouter\/moonshotai\/kimi-k2\.7-code/);
    assert.equal(body.error.message.match(/Runtime pi-sdk/g).length, 1);
    assert.doesNotMatch(body.error.message, /Pi SDK run failed for case/);
    assert.deepEqual(await listRunDirs(skillDir), []);
  } finally {
    restoreKeys();
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  }
});

test("preflight names OPENROUTER_API_KEY for an OpenRouter model and accepts the key", async () => {
  const agentDir = await mkdtemp(path.join(tmpdir(), "arc-skill-eval-openrouter-"));
  const previous = process.env.OPENROUTER_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  try {
    const missing = await preflightPiModels({
      agentDir,
      model: { provider: "openrouter", id: "moonshotai/kimi-k2.7-code" },
    });
    assert.equal(missing.length, 1);
    assert.match(missing[0], /Runtime pi-sdk/);
    assert.match(missing[0], /runner model openrouter\/moonshotai\/kimi-k2\.7-code/);
    assert.match(missing[0], /OPENROUTER_API_KEY/);
    assert.match(missing[0], /no credentials/i);

    process.env.OPENROUTER_API_KEY = "sk-or-test";
    const ready = await preflightPiModels({
      agentDir,
      model: { provider: "openrouter", id: "moonshotai/kimi-k2.7-code" },
    });
    assert.deepEqual(ready, []);

    const implicit = await preflightPiModels({ agentDir });
    assert.deepEqual(implicit, []);
  } finally {
    if (previous === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = previous;
  }
});

test("preflight names the models.json apiKey variable for a saved default", async () => {
  const agentDir = await mkdtemp(path.join(tmpdir(), "arc-skill-eval-preflight-saved-"));
  const keyName = "ARC_SKILL_EVAL_FAKE_LLM_KEY";
  await writeFile(path.join(agentDir, "models.json"), JSON.stringify({
    providers: {
      "fake-llm": {
        baseUrl: "http://127.0.0.1:9/v1",
        api: "openai-completions",
        apiKey: `$${keyName}`,
        authHeader: true,
        models: [{ id: "fake-1", contextWindow: 32000, maxTokens: 1024, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }],
      },
    },
  }));
  await writeFile(path.join(agentDir, "settings.json"), JSON.stringify({
    defaultProvider: "fake-llm",
    defaultModel: "fake-1",
  }));

  const restoreKeys = hideProviderCredentials();
  try {
    const issues = await preflightPiModels({ agentDir });
    assert.equal(issues.length, 1);
    assert.match(issues[0], /Runtime pi-sdk/);
    assert.match(issues[0], /runner model fake-llm\/fake-1/);
    assert.match(issues[0], /no credentials/i);
    assert.match(issues[0], new RegExp(keyName));
  } finally {
    restoreKeys();
  }
});
});

function hideProviderCredentials() {
  const saved = new Map();
  for (const key of Object.keys(process.env)) {
    if (key.endsWith("_API_KEY") || key.endsWith("_TOKEN") || key === "ANTHROPIC_AUTH_TOKEN") {
      saved.set(key, process.env[key]);
      delete process.env[key];
    }
  }
  return () => {
    for (const [key, value] of saved) process.env[key] = value;
  };
}

async function listRunDirs(skillDir) {
  try {
    return await readdir(path.join(skillDir, "evals-runs"));
  } catch {
    return [];
  }
}
