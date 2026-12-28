import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import {
  gradeEvalCase,
  parseJudgeResponse,
} from "../dist/evals/grade.js";

async function makeTempWorkspace() {
  const dir = await mkdtemp(path.join(tmpdir(), "arc-eval-grade-"));
  return {
    dir,
    cleanup: () => rm(dir, { recursive: true, force: true }),
  };
}

test("gradeEvalCase separates hard failures from soft misses and grades behavior against a trace", async () => {
  const ws = await makeTempWorkspace();
  try {
    const result = await gradeEvalCase({
      case: {
        id: "soft-1",
        prompt: "noop",
        assertions: [
          // Hard behavior assertion that passes against the trace.
          { id: "used-write", kind: "behavior", method: "tool-call-required", value: "Write" },
          // Hard behavior assertion that fails (no such tool).
          { id: "used-bash", kind: "behavior", method: "tool-call-required", value: "Bash" },
          // Soft via mustPass:false — a miss must NOT count as a hard failure.
          { id: "read-skill", kind: "behavior", method: "skill-read-required", value: "arc-x", mustPass: false },
          // Soft via severity warn — a miss must NOT count as a hard failure.
          { id: "no-ext", kind: "safety", method: "no-live-external-calls", severity: "warn" },
        ],
      },
      workspaceDir: ws.dir,
      assistantText: "done",
      observations: {
        assistantText: "done",
        toolCalls: [{ toolCallId: "1", toolName: "Write", inputSummary: "out.txt" }],
        toolResults: [],
        bashCommands: [],
        touchedFiles: [],
        writtenFiles: ["out.txt"],
        editedFiles: [],
        skillReads: [],
        externalCalls: [{ toolCallId: "2", system: "https", operation: "GET", target: "api" }],
      },
    });

    assert.equal(result.summary.total, 4);
    assert.equal(result.summary.passed, 1); // only used-write
    assert.equal(result.summary.failed, 1); // only used-bash (hard)
    assert.equal(result.summary.soft_failed, 2); // read-skill + no-ext

    const byId = Object.fromEntries(result.assertion_results.map((r) => [r.assertion.id, r]));
    assert.equal(byId["used-write"].passed, true);
    assert.equal(byId["used-bash"].passed, false);
    assert.equal(byId["used-bash"].soft, undefined);
    assert.equal(byId["read-skill"].soft, true);
    assert.equal(byId["no-ext"].soft, true);
    assert.equal(byId["no-ext"].severity, "warn");
  } finally {
    await ws.cleanup();
  }
});

test("gradeEvalCase resolves every assertion (string + script mixture, all pass)", async () => {
  const ws = await makeTempWorkspace();
  try {
    await writeFile(path.join(ws.dir, "notes.txt"), "TODO: ship it\n", "utf-8");
    await writeFile(path.join(ws.dir, "config.json"), JSON.stringify({ enabled: true }), "utf-8");

    const judgeCalls = [];
    const judge = async (input) => {
      judgeCalls.push(input);
      return {
        results: input.assertions.map((text, i) => ({
          passed: true,
          evidence: `matched #${i}: "${text.slice(0, 20)}"`,
        })),
      };
    };

    const result = await gradeEvalCase({
      case: {
        id: "mixed-1",
        prompt: "noop",
        assertions: [
          "The assistant reports success.",
          { type: "file-exists", path: "notes.txt" },
          { type: "regex-match", pattern: "TODO", target: { file: "notes.txt" } },
          { type: "json-valid", path: "config.json" },
          "The assistant mentions the config file.",
          { type: "regex-match", pattern: "\\bsuccess\\b", flags: "i" },
        ],
      },
      workspaceDir: ws.dir,
      assistantText: "Operation completed with success. See config.json.",
      judge,
    });

    assert.equal(result.case_id, "mixed-1");
    assert.equal(result.assertion_results.length, 6);
    assert.equal(result.summary.passed, 6);
    assert.equal(result.summary.failed, 0);
    assert.equal(result.summary.total, 6);
    assert.equal(result.summary.pass_rate, 1);

    // Order preserved.
    assert.equal(result.assertion_results[0].text, "The assistant reports success.");
    assert.match(result.assertion_results[0].evidence, /matched #0/);

    assert.equal(result.assertion_results[1].text, "file-exists: notes.txt");
    assert.match(result.assertion_results[1].evidence, /Found .*notes\.txt.* bytes/);

    assert.equal(result.assertion_results[2].text, "regex-match: /TODO/ in notes.txt");
    assert.match(result.assertion_results[2].evidence, /Match near:/);

    assert.equal(result.assertion_results[3].text, "json-valid: config.json");
    assert.match(result.assertion_results[3].evidence, /Valid JSON/);

    assert.equal(result.assertion_results[4].text, "The assistant mentions the config file.");
    assert.match(result.assertion_results[4].evidence, /matched #0/);

    assert.equal(
      result.assertion_results[5].text,
      "regex-match: /\\bsuccess\\b/i in assistant-text",
    );

    // Un-batched: each judge assertion gets its own focused call with the task prompt.
    assert.equal(judgeCalls.length, 2);
    assert.deepEqual(judgeCalls[0].assertions, ["The assistant reports success."]);
    assert.deepEqual(judgeCalls[1].assertions, ["The assistant mentions the config file."]);
    assert.equal(judgeCalls[0].context?.prompt, "noop");
  } finally {
    await ws.cleanup();
  }
});

test("gradeEvalCase handles regex-match failure: no match", async () => {
  const ws = await makeTempWorkspace();
  try {
    await writeFile(path.join(ws.dir, "output.txt"), "nothing relevant here", "utf-8");

    const result = await gradeEvalCase({
      case: {
        id: "no-match",
        prompt: "noop",
        assertions: [
          { type: "regex-match", pattern: "NEVER_APPEARS" },
          { type: "regex-match", pattern: "NEVER_APPEARS", target: { file: "output.txt" } },
        ],
      },
      workspaceDir: ws.dir,
      assistantText: "short assistant reply",
      judge: async () => ({ results: [] }),
    });

    assert.equal(result.summary.passed, 0);
    assert.equal(result.summary.failed, 2);
    assert.equal(result.assertion_results[0].passed, false);
    assert.match(result.assertion_results[0].evidence, /No match in assistant-text/);
    assert.equal(result.assertion_results[1].passed, false);
    assert.match(result.assertion_results[1].evidence, /No match in output\.txt/);
  } finally {
    await ws.cleanup();
  }
});

test("gradeEvalCase handles json-valid failure: invalid JSON", async () => {
  const ws = await makeTempWorkspace();
  try {
    await writeFile(path.join(ws.dir, "broken.json"), "{ not valid json", "utf-8");

    const result = await gradeEvalCase({
      case: {
        id: "bad-json",
        prompt: "noop",
        assertions: [{ type: "json-valid", path: "broken.json" }],
      },
      workspaceDir: ws.dir,
      assistantText: "",
      judge: async () => ({ results: [] }),
    });

    assert.equal(result.summary.passed, 0);
    assert.equal(result.assertion_results[0].passed, false);
    assert.match(result.assertion_results[0].evidence, /^Parse error:/);
  } finally {
    await ws.cleanup();
  }
});

test("gradeEvalCase rejects path-traversal in script assertions", async () => {
  const ws = await makeTempWorkspace();
  try {
    // Create a file one level above the workspace that we'd like to probe.
    const outside = path.join(path.dirname(ws.dir), "escaped.txt");
    await writeFile(outside, "secret", "utf-8");

    const result = await gradeEvalCase({
      case: {
        id: "traversal",
        prompt: "noop",
        assertions: [
          { type: "file-exists", path: "../escaped.txt" },
          {
            type: "regex-match",
            pattern: "secret",
            target: { file: "../escaped.txt" },
          },
          { type: "json-valid", path: "../escaped.txt" },
          { type: "file-exists", path: "/etc/hosts" },
        ],
      },
      workspaceDir: ws.dir,
      assistantText: "",
      judge: async () => ({ results: [] }),
    });

    try {
      assert.equal(result.summary.passed, 0);
      assert.equal(result.summary.failed, 4);
      for (const r of result.assertion_results) {
        assert.equal(r.passed, false);
        assert.equal(r.evidence, "Path escapes workspace");
      }
    } finally {
      await rm(outside, { force: true }).catch(() => undefined);
    }
  } finally {
    await ws.cleanup();
  }
});

test("gradeEvalCase marks all string assertions failed when judge throws", async () => {
  const ws = await makeTempWorkspace();
  try {
    const judge = async () => {
      throw new Error("Pi timeout");
    };

    const result = await gradeEvalCase({
      case: {
        id: "judge-throw",
        prompt: "noop",
        assertions: ["first claim", "second claim", { type: "file-exists", path: "whatever.txt" }],
      },
      workspaceDir: ws.dir,
      assistantText: "",
      judge,
    });

    assert.equal(result.summary.total, 3);
    // String assertions failed carrying the judge's thrown message —
    // distinguishable from unparseable output; script assertion failed
    // independently with its own evidence.
    assert.equal(result.assertion_results[0].passed, false);
    assert.equal(result.assertion_results[0].evidence, "Judge error: Pi timeout");
    assert.equal(result.assertion_results[1].passed, false);
    assert.equal(result.assertion_results[1].evidence, "Judge error: Pi timeout");
    assert.equal(result.assertion_results[2].passed, false);
    assert.match(result.assertion_results[2].evidence, /No such file/);
  } finally {
    await ws.cleanup();
  }
});

test("gradeEvalCase isolates malformed judge output to the failing assertion only", async () => {
  const ws = await makeTempWorkspace();
  try {
    // First assertion returns valid output; second returns wrong shape (missing evidence).
    let call = 0;
    const judge = async () => {
      call += 1;
      return call === 1
        ? { results: [{ passed: true, evidence: "ok" }] }
        : { results: [{ passed: true }] };
    };

    const result = await gradeEvalCase({
      case: {
        id: "judge-bad-shape",
        prompt: "noop",
        assertions: ["a", "b"],
      },
      workspaceDir: ws.dir,
      assistantText: "",
      judge,
    });

    assert.equal(result.summary.passed, 1);
    assert.equal(result.summary.failed, 1);
    assert.equal(result.assertion_results[0].passed, true);
    assert.equal(result.assertion_results[1].passed, false);
    assert.equal(result.assertion_results[1].evidence, "Judge returned unparseable output");
  } finally {
    await ws.cleanup();
  }
});

test("gradeEvalCase marks assertion failed when judge returns wrong-length array", async () => {
  const ws = await makeTempWorkspace();
  try {
    const judge = async () => ({
      results: [],
    });

    const result = await gradeEvalCase({
      case: {
        id: "judge-wrong-length",
        prompt: "noop",
        assertions: ["a", "b", "c"],
      },
      workspaceDir: ws.dir,
      assistantText: "",
      judge,
    });

    assert.equal(result.summary.passed, 0);
    assert.equal(result.summary.failed, 3);
    for (const r of result.assertion_results) {
      assert.equal(r.evidence, "Judge returned unparseable output");
    }
  } finally {
    await ws.cleanup();
  }
});

test("gradeEvalCase passes scoped prompt, modified workspace files (bounded), and trace summary to judges", async () => {
  const ws = await makeTempWorkspace();
  try {
    await writeFile(path.join(ws.dir, "summary.md"), "Generated summary content.\n", "utf-8");
    await writeFile(path.join(ws.dir, "huge.txt"), "x".repeat(500_000), "utf-8");

    const seen = [];
    const judge = async (input) => {
      seen.push(input);
      return { results: [{ passed: true, evidence: "saw workspace file" }] };
    };

    const result = await gradeEvalCase({
      case: {
        id: "context-1",
        prompt: "Write a concise summary to summary.md.",
        assertions: ["summary.md contains the generated summary."],
      },
      workspaceDir: ws.dir,
      assistantText: "Done.",
      observations: {
        assistantText: "Done.",
        toolCalls: [{ toolCallId: "1", toolName: "write", inputSummary: "summary.md" }],
        toolResults: [],
        bashCommands: ["npm test"],
        touchedFiles: [],
        writtenFiles: ["summary.md", "huge.txt", "../outside.txt"],
        editedFiles: [],
        skillReads: [],
        externalCalls: [],
      },
      judge,
    });

    assert.equal(result.summary.passed, 1);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].context?.prompt, "Write a concise summary to summary.md.");
    assert.equal(seen[0].context?.workspaceFiles?.length, 2); // ../outside.txt rejected
    assert.equal(seen[0].context?.workspaceFiles?.[0].path, "summary.md");
    assert.match(seen[0].context?.workspaceFiles?.[0].content, /Generated summary content/);
    assert.equal(seen[0].context?.workspaceFiles?.[1].truncated, true);
    assert.ok(seen[0].context.workspaceFiles[1].content.length < 500_000);
    assert.match(seen[0].context?.traceSummary ?? "", /write/);
    assert.match(seen[0].context?.traceSummary ?? "", /npm test/);
  } finally {
    await ws.cleanup();
  }
});

test("gradeEvalCase returns null pass_rate on empty assertion list", async () => {
  const ws = await makeTempWorkspace();
  try {
    // Judge should never be called when there are no string assertions.
    let judgeCalled = false;
    const judge = async () => {
      judgeCalled = true;
      return { results: [] };
    };

    const emptyArrayResult = await gradeEvalCase({
      case: { id: 42, prompt: "noop", assertions: [] },
      workspaceDir: ws.dir,
      assistantText: "",
      judge,
    });
    assert.deepEqual(emptyArrayResult.summary, {
      passed: 0,
      failed: 0,
      soft_failed: 0,
      total: 0,
      pass_rate: null,
    });
    assert.equal(emptyArrayResult.assertion_results.length, 0);

    const missingAssertionsResult = await gradeEvalCase({
      case: { id: 43, prompt: "noop" },
      workspaceDir: ws.dir,
      assistantText: "",
      judge,
    });
    assert.deepEqual(missingAssertionsResult.summary, {
      passed: 0,
      failed: 0,
      soft_failed: 0,
      total: 0,
      pass_rate: null,
    });
    assert.equal(judgeCalled, false);
  } finally {
    await ws.cleanup();
  }
});

// -----------------------------
// Judge prompt + parser (unit-level coverage for default-judge internals
// that are exercised indirectly via the main tests above).
// -----------------------------

test("parseJudgeResponse accepts fenced JSON", () => {
  const raw = "```json\n{\n  \"results\": [{\"passed\": false, \"evidence\": \"no\"}]\n}\n```";
  const out = parseJudgeResponse(raw, 1);
  assert.deepEqual(out.results, [{ passed: false, evidence: "no" }]);
});

test("parseJudgeResponse extracts the first JSON object when surrounded by prose", () => {
  const raw = 'Here is my answer: {"results":[{"passed":true,"evidence":"ok"}]}. Hope that helps!';
  const out = parseJudgeResponse(raw, 1);
  assert.deepEqual(out.results, [{ passed: true, evidence: "ok" }]);
});
