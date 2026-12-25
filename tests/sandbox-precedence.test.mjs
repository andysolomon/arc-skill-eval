import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { CliUsageError, parseCliArgs, runEvalsCommand } from "../dist/index.js";
import {
  droppedSandboxMocksWarning,
  forceSandboxWarning,
  resolveCaseSandbox,
} from "../dist/evals/eval-run/sandbox.js";

const curlMock = { command: "curl", stdout: "mocked\n" };

test("resolveCaseSandbox keeps a case sandbox and its mocks ahead of --sandbox", () => {
  const cases = [
    {
      name: "no case declaration, no flag",
      input: {},
      sandbox: "none",
      applied: [],
      dropped: [],
      honored: false,
      forced: false,
    },
    {
      name: "flag is the default when the case declares nothing",
      input: { sandbox: "just-bash" },
      sandbox: "just-bash",
      applied: [],
      dropped: [],
      honored: false,
      forced: false,
    },
    {
      name: "--sandbox none does not replace a declared just-bash sandbox",
      input: { caseSandbox: "just-bash", caseMocks: [curlMock], sandbox: "none" },
      sandbox: "just-bash",
      applied: [curlMock],
      dropped: [],
      honored: true,
      forced: false,
    },
    {
      name: "mocks with no sandbox field select just-bash",
      input: { caseMocks: [curlMock], sandbox: "none" },
      sandbox: "just-bash",
      applied: [curlMock],
      dropped: [],
      honored: true,
      forced: false,
    },
    {
      name: "an explicit case sandbox of none is honored over --sandbox just-bash",
      input: { caseSandbox: "none", sandbox: "just-bash" },
      sandbox: "none",
      applied: [],
      dropped: [],
      honored: true,
      forced: false,
    },
    {
      name: "explicit none drops mocks and reports them",
      input: { caseSandbox: "none", caseMocks: [curlMock] },
      sandbox: "none",
      applied: [],
      dropped: [curlMock],
      honored: false,
      forced: false,
    },
    {
      name: "--force-sandbox none replaces just-bash and drops mocks",
      input: { caseSandbox: "just-bash", caseMocks: [curlMock], sandbox: "none", forceSandbox: true },
      sandbox: "none",
      applied: [],
      dropped: [curlMock],
      honored: false,
      forced: true,
    },
    {
      name: "--force-sandbox just-bash replaces an explicit none",
      input: { caseSandbox: "none", sandbox: "just-bash", forceSandbox: true },
      sandbox: "just-bash",
      applied: [],
      dropped: [],
      honored: false,
      forced: true,
    },
    {
      name: "forceSandbox without a mode does not override",
      input: { caseSandbox: "just-bash", caseMocks: [curlMock], forceSandbox: true },
      sandbox: "just-bash",
      applied: [curlMock],
      dropped: [],
      honored: false,
      forced: false,
    },
  ];

  for (const row of cases) {
    const resolved = resolveCaseSandbox(row.input);
    assert.equal(resolved.sandbox, row.sandbox, row.name);
    assert.deepEqual(resolved.appliedMocks, row.applied, row.name);
    assert.deepEqual(resolved.droppedMocks, row.dropped, row.name);
    assert.equal(resolved.honoredCaseSandbox, row.honored, row.name);
    assert.equal(resolved.forcedOverride, row.forced, row.name);
  }
});

test("force and dropped-mock warnings name the override", () => {
  assert.match(forceSandboxWarning("none"), /--force-sandbox none/);
  assert.match(forceSandboxWarning("none"), /hit the host/);
  assert.match(forceSandboxWarning("just-bash"), /still run/);
  assert.match(droppedSandboxMocksWarning("publish", "none", 2), /case publish/);
  assert.match(droppedSandboxMocksWarning("publish", "none", 2), /2 sandboxMocks/);
});

test("parseCliArgs accepts --force-sandbox only with --sandbox, and --keep-workspace", () => {
  const parsed = parseCliArgs(["run", "./skill", "--sandbox", "none", "--force-sandbox", "--keep-workspace"]);
  assert.equal(parsed.command, "run");
  assert.equal(parsed.sandbox, "none");
  assert.equal(parsed.forceSandbox, true);
  assert.equal(parsed.keepWorkspace, true);

  assert.throws(
    () => parseCliArgs(["run", "./skill", "--force-sandbox"]),
    (error) => error instanceof CliUsageError && /requires --sandbox/.test(error.message),
  );

  const help = parseCliArgs(["run", "--help"]);
  assert.equal(help.command, "help");
});

test("--sandbox none does not disable a case sandbox or its mocks during a run", async () => {
  const { repoRoot, skillDir } = await createSkill({
    evals: [
      {
        id: "declared-bash",
        prompt: "Publish the page.",
        sandbox: "just-bash",
        sandboxMocks: [curlMock],
        assertions: [],
      },
      {
        id: "mocks-only",
        prompt: "Publish the page.",
        sandboxMocks: [curlMock],
        assertions: [],
      },
      {
        id: "open",
        prompt: "Say hello.",
        assertions: [],
      },
      {
        id: "explicit-none",
        prompt: "Use the host.",
        sandbox: "none",
        sandboxMocks: [{ command: "git", stdout: "no\n" }],
        assertions: [],
      },
    ],
  });
  const seen = [];
  const warnings = [];

  try {
    await runEvalsCommand({
      input: skillDir,
      runId: "sandbox-precedence",
      sandbox: "none",
      warn: (message) => warnings.push(message),
      createSession: async (options) => {
        seen.push({
          id: options.caseDefinition.caseId,
          sandbox: options.sandbox,
          mocks: (options.sandboxMocks ?? []).map((mock) => mock.command),
        });
        return { model: null, session: quietSession() };
      },
    });

    const byId = Object.fromEntries(seen.map((entry) => [entry.id, entry]));
    assert.equal(byId["declared-bash"].sandbox, "just-bash");
    assert.deepEqual(byId["declared-bash"].mocks, ["curl"]);
    assert.equal(byId["mocks-only"].sandbox, "just-bash");
    assert.deepEqual(byId["mocks-only"].mocks, ["curl"]);
    assert.equal(byId.open.sandbox, "none");
    assert.equal(byId["explicit-none"].sandbox, "none");
    assert.equal(warnings.some((warning) => warning.includes("explicit-none") && warning.includes("sandboxMocks")), true);
    assert.equal(warnings.some((warning) => warning.includes("--force-sandbox")), false);
  } finally {
    await rm(repoRoot, { recursive: true, force: true });
  }
});

test("--force-sandbox overrides the case and warns", async () => {
  const { repoRoot, skillDir } = await createSkill({
    evals: [
      {
        id: "declared-bash",
        prompt: "Publish the page.",
        sandbox: "just-bash",
        sandboxMocks: [curlMock],
        assertions: [],
      },
    ],
  });
  const seen = [];
  const warnings = [];

  try {
    await runEvalsCommand({
      input: skillDir,
      runId: "force-sandbox",
      sandbox: "none",
      forceSandbox: true,
      warn: (message) => warnings.push(message),
      createSession: async (options) => {
        seen.push(options.sandbox);
        return { model: null, session: quietSession() };
      },
    });

    assert.deepEqual(seen, ["none"]);
    assert.equal(warnings.some((warning) => warning.includes("--force-sandbox none")), true);
    assert.match(warnings.find((warning) => warning.includes("--force-sandbox")), /hit the host/);
  } finally {
    await rm(repoRoot, { recursive: true, force: true });
  }
});

function quietSession() {
  return {
    sessionId: "session-test",
    sessionFile: undefined,
    messages: [],
    subscribe() {
      return () => {};
    },
    async prompt() {},
    dispose() {},
  };
}

async function createSkill({ evals }) {
  const repoRoot = await mkdtemp(path.join(tmpdir(), "arc-sandbox-precedence-"));
  const skillDir = path.join(repoRoot, "skills", "sample");
  await mkdir(path.join(skillDir, "evals"), { recursive: true });
  await writeFile(
    path.join(skillDir, "SKILL.md"),
    "---\nname: sample\ndescription: Sandbox precedence fixture.\n---\n",
    "utf8",
  );
  await writeFile(
    path.join(skillDir, "evals", "evals.json"),
    JSON.stringify({ skill_name: "sample", evals }),
    "utf8",
  );
  return { repoRoot, skillDir };
}
