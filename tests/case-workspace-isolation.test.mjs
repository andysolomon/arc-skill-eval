import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { prepareCaseWorkspace, runEvalsCommand } from "../dist/index.js";

test("each case gets a private temp dir, and a sibling bare remote is removed with it", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-workspace-isolation-"));
  const skillDir = path.join(root, "skill");
  const fixtureDir = path.join(skillDir, "fixture");
  await mkdir(fixtureDir, { recursive: true });
  await writeFile(path.join(fixtureDir, "README.md"), "fixture\n", "utf8");
  const skillFiles = {
    skillName: "skill",
    skillDir,
    relativeSkillDir: ".",
    skillDefinitionPath: path.join(skillDir, "SKILL.md"),
    evalDefinitionPath: path.join(skillDir, "evals", "evals.json"),
  };
  const setup = {
    kind: "fixture",
    fixture: {
      kind: "repo",
      source: "./fixture",
      setup: 'git init --bare "$PWD-origin.git" && echo scratch > "$TMPDIR/scratch.txt"',
    },
  };

  const first = await prepareCaseWorkspace({
    evalsDir: path.join(skillDir, "evals"),
    skillFiles,
    setup,
  });
  const second = await prepareCaseWorkspace({
    evalsDir: path.join(skillDir, "evals"),
    skillFiles,
    setup,
  });

  try {
    assert.notEqual(first.workspaceDir, second.workspaceDir);
    assert.notEqual(path.dirname(first.workspaceDir), path.dirname(second.workspaceDir));
    assert.equal(path.basename(first.workspaceDir).startsWith("project-"), true);
    assert.equal(path.dirname(first.workspaceDir), first.env.TMPDIR);

    const firstParent = path.dirname(first.workspaceDir);
    const bareRemote = `${first.workspaceDir}-origin.git`;
    assert.equal(existsSync(bareRemote), true);
    assert.equal(existsSync(path.join(firstParent, "scratch.txt")), true);
    assert.equal(path.dirname(bareRemote), firstParent);

    const systemTempNames = await readdir(tmpdir());
    assert.equal(systemTempNames.includes(path.basename(first.workspaceDir)), false);
    assert.equal(systemTempNames.includes(path.basename(bareRemote)), false);
    assert.equal(existsSync(path.join(second.workspaceDir, "scratch.txt")), false);
    assert.equal(existsSync(`${second.workspaceDir}-origin.git`), true);

    await writeFile(path.join(first.workspaceDir, "marker.txt"), "one\n", "utf8");
    await writeFile(path.join(second.workspaceDir, "marker.txt"), "two\n", "utf8");
    assert.equal(existsSync(path.join(second.workspaceDir, "marker.txt")), true);

    await first.cleanup();
    assert.equal(existsSync(firstParent), false);
    assert.equal(existsSync(first.workspaceDir), false);
    assert.equal(existsSync(bareRemote), false);
    assert.equal(existsSync(second.workspaceDir), true);
    assert.equal(existsSync(path.join(second.workspaceDir, "marker.txt")), true);
    assert.equal((await readdir(tmpdir())).includes(path.basename(firstParent)), false);
  } finally {
    await first.cleanup();
    await second.cleanup();
    await rm(root, { recursive: true, force: true });
  }
});

test("--keep-workspace leaves the private temp dir, including the bare remote", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "arc-workspace-keep-"));
  const skillDir = path.join(root, "skill");
  await mkdir(skillDir, { recursive: true });
  const warnings = [];
  const prepared = await prepareCaseWorkspace({
    evalsDir: skillDir,
    skillFiles: {
      skillName: "skill",
      skillDir,
      relativeSkillDir: ".",
      skillDefinitionPath: path.join(skillDir, "SKILL.md"),
      evalDefinitionPath: path.join(skillDir, "evals", "evals.json"),
    },
    keep: true,
    warn: (message) => warnings.push(message),
  });
  const parent = path.dirname(prepared.workspaceDir);
  const bareRemote = `${prepared.workspaceDir}-origin.git`;

  try {
    await mkdir(bareRemote);
    await prepared.cleanup();
    await prepared.cleanup();
    assert.equal(existsSync(prepared.workspaceDir), true);
    assert.equal(existsSync(bareRemote), true);
    assert.equal(warnings.some((warning) => warning.includes(parent)), true);
  } finally {
    await rm(parent, { recursive: true, force: true });
    await rm(root, { recursive: true, force: true });
  }
});

test("later trials and cases do not see an earlier case's workspace or bare remote", async () => {
  const { repoRoot, skillDir } = await createSkill();
  const seen = [];

  try {
    await runEvalsCommand({
      input: skillDir,
      runId: "isolation",
      trials: 2,
      createSession: async (options) => {
        const previous = seen.at(-1);
        if (previous) {
          assert.equal(existsSync(previous.workspaceDir), false, "previous workspace still on disk");
          assert.equal(existsSync(previous.bareRemote), false, "previous bare remote still on disk");
          assert.equal(existsSync(previous.parent), false, "previous temp dir still on disk");
        }
        const bareRemote = `${options.workspaceDir}-origin.git`;
        await mkdir(bareRemote);
        await writeFile(path.join(options.workspaceDir, "marker.txt"), options.caseDefinition.caseId, "utf8");
        seen.push({
          id: options.caseDefinition.caseId,
          workspaceDir: options.workspaceDir,
          parent: path.dirname(options.workspaceDir),
          bareRemote,
          tmp: options.env.TMPDIR,
        });
        return { model: null, session: quietSession() };
      },
    });

    assert.equal(seen.length, 4);
    const dirs = seen.map((entry) => entry.workspaceDir);
    assert.equal(new Set(dirs).size, dirs.length);
    const parents = new Set(seen.map((entry) => entry.parent));
    assert.equal(parents.size, seen.length);
    for (const entry of seen) {
      assert.equal(entry.tmp, entry.parent);
      assert.equal(existsSync(entry.parent), false);
      assert.equal((await readdir(tmpdir())).includes(path.basename(entry.workspaceDir)), false);
    }
    const byCase = {};
    for (const entry of seen) byCase[entry.id] = (byCase[entry.id] ?? 0) + 1;
    assert.deepEqual(byCase, { first: 2, second: 2 });
  } finally {
    await rm(repoRoot, { recursive: true, force: true });
    for (const entry of seen) {
      await rm(entry.parent, { recursive: true, force: true });
    }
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

async function createSkill() {
  const repoRoot = await mkdtemp(path.join(tmpdir(), "arc-workspace-run-"));
  const skillDir = path.join(repoRoot, "skills", "sample");
  await mkdir(path.join(skillDir, "evals"), { recursive: true });
  await writeFile(
    path.join(skillDir, "SKILL.md"),
    "---\nname: sample\ndescription: Workspace isolation fixture.\n---\n",
    "utf8",
  );
  await writeFile(
    path.join(skillDir, "evals", "evals.json"),
    JSON.stringify({
      skill_name: "sample",
      evals: [
        { id: "first", prompt: "First case.", assertions: [] },
        { id: "second", prompt: "Second case.", assertions: [] },
      ],
    }),
    "utf8",
  );
  return { repoRoot, skillDir };
}
