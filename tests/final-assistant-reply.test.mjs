import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import {
  EvalsJsonValidationError,
  gradeEvalCase,
  observePiSdkSession,
  runEvalsCommand,
  validateEvalsJsonValue,
} from "../dist/index.js";

const COMMENTARY = "COMMENTARY_TOKEN checking the remote";
const REPLY = "FINAL_TOKEN published";

test("observePiSdkSession keeps the final assistant message and the full transcript", () => {
  const observed = observePiSdkSession(sessionEmitting([
    { type: "message_start", message: { role: "assistant", content: [] } },
    { type: "message_update", assistantMessageEvent: { type: "text_delta", delta: COMMENTARY } },
    {
      type: "message_end",
      message: {
        role: "assistant",
        content: [{ type: "text", text: COMMENTARY }, { type: "toolCall", name: "bash" }],
      },
    },
    { type: "message_start", message: { role: "assistant", content: [] } },
    { type: "message_update", assistantMessageEvent: { type: "text_delta", delta: REPLY } },
    { type: "message_end", message: { role: "assistant", content: [{ type: "text", text: REPLY }] } },
  ]));

  assert.equal(observed.getAssistantText(), REPLY);
  assert.equal(observed.getTranscript(), `${COMMENTARY}${REPLY}`);
  assert.equal(observed.getTranscript().includes(COMMENTARY), true);
});

test("a single assistant message with no boundary is the final reply", () => {
  const observed = observePiSdkSession(sessionEmitting([
    { type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "hel" } },
    { type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "lo" } },
  ]));
  assert.equal(observed.getAssistantText(), "hello");
  assert.equal(observed.getTranscript(), "hello");
});

test("a run that ends on a tool call does not grade the earlier commentary as the reply", () => {
  const observed = observePiSdkSession(sessionEmitting([
    { type: "message_start", message: { role: "assistant", content: [] } },
    { type: "message_update", assistantMessageEvent: { type: "text_delta", delta: COMMENTARY } },
    { type: "message_end", message: { role: "assistant", content: [{ type: "text", text: COMMENTARY }] } },
    { type: "message_start", message: { role: "assistant", content: [] } },
    {
      type: "message_end",
      message: { role: "assistant", content: [{ type: "toolCall", name: "bash" }] },
    },
  ]));
  assert.equal(observed.getAssistantText(), "");
  assert.equal(observed.getTranscript(), COMMENTARY);
});

test("output assertions grade the final reply unless target is transcript", async () => {
  const calls = [];
  const result = await gradeEvalCase({
    case: {
      id: "reply",
      prompt: "Publish it.",
      assertions: [
        { type: "regex-match", pattern: "FINAL_TOKEN" },
        { type: "regex-match", pattern: "COMMENTARY_TOKEN" },
        { type: "regex-match", pattern: "COMMENTARY_TOKEN", target: "transcript" },
        { id: "out-reply", kind: "output", method: "regex", pattern: "FINAL_TOKEN" },
        { id: "out-commentary", kind: "output", method: "regex", pattern: "COMMENTARY_TOKEN" },
        { id: "out-transcript", kind: "output", method: "regex", pattern: "COMMENTARY_TOKEN", target: "transcript" },
        { id: "judge-reply", kind: "output", method: "judge", prompt: "The reply says published." },
        {
          id: "judge-transcript",
          kind: "output",
          method: "judge",
          prompt: "The transcript mentions the remote.",
          target: "transcript",
        },
      ],
    },
    workspaceDir: tmpdir(),
    assistantText: REPLY,
    transcript: `${COMMENTARY}${REPLY}`,
    judge: async (input) => {
      calls.push({ assistantText: input.assistantText, textKind: input.textKind, prompt: input.assertions[0] });
      return { results: [{ passed: true, evidence: "ok" }] };
    },
  });

  assert.equal(result.assertion_results[0].passed, true);
  assert.equal(result.assertion_results[1].passed, false);
  assert.match(result.assertion_results[1].evidence, /No match in assistant-text/);
  assert.equal(result.assertion_results[2].passed, true);
  assert.equal(result.assertion_results[3].passed, true);
  assert.equal(result.assertion_results[4].passed, false);
  assert.equal(result.assertion_results[5].passed, true);

  assert.deepEqual(calls.map((call) => call.assistantText), [REPLY, `${COMMENTARY}${REPLY}`]);
  assert.equal(calls[0].textKind, undefined);
  assert.equal(calls[1].textKind, "transcript");
  assert.equal(calls[0].assistantText.includes(COMMENTARY), false);
});

test("the schema accepts target transcript and rejects an unknown target", () => {
  const accepted = validateEvalsJsonValue({
    skill_name: "sample",
    evals: [{
      id: "one",
      prompt: "Do it.",
      assertions: [
        { type: "regex-match", pattern: "done", target: "transcript" },
        { id: "judge", kind: "output", method: "judge", prompt: "It finished.", target: "transcript" },
        { id: "regex", kind: "output", method: "regex", pattern: "done", target: "reply" },
      ],
    }],
  });
  assert.equal(accepted.evals[0].assertions[0].target, "transcript");
  assert.equal(accepted.evals[0].assertions[1].target, "transcript");
  assert.equal(accepted.evals[0].assertions[2].target, "reply");

  assert.throws(
    () => validateEvalsJsonValue({
      skill_name: "sample",
      evals: [{
        id: "one",
        prompt: "Do it.",
        assertions: [{ id: "judge", kind: "output", method: "judge", prompt: "It finished.", target: "all" }],
      }],
    }),
    (error) => error instanceof EvalsJsonValidationError && /reply/.test(error.issues.join("\n")),
  );
});

test("a pi-sdk run grades the final reply, not commentary between tool calls", async () => {
  const { repoRoot, skillDir } = await createSkill();
  const calls = [];

  try {
    const result = await runEvalsCommand({
      input: skillDir,
      runId: "final-reply",
      createSession: async () => ({ model: null, session: multiTurnSession() }),
      judge: async (input) => {
        calls.push(input.assistantText);
        return { results: [{ passed: input.assistantText === REPLY, evidence: input.assistantText }] };
      },
    });

    assert.deepEqual(calls, [REPLY]);
    const grading = result.skills[0].cases[0].grading;
    assert.equal(grading.assertion_results[0].passed, true);
    assert.equal(grading.assertion_results[1].passed, false);
    assert.equal(grading.assertion_results[2].passed, true);
    assert.equal(grading.summary.failed, 1);
    const assistant = await readAssistant(result.skills[0].cases[0].assistantPath);
    assert.equal(assistant, `${REPLY}\n`);
    assert.equal(assistant.includes(COMMENTARY), false);
  } finally {
    await rm(repoRoot, { recursive: true, force: true });
  }
});

function sessionEmitting(events) {
  return {
    subscribe(listener) {
      for (const event of events) listener(event);
      return () => {};
    },
  };
}

function multiTurnSession() {
  const state = { listener: () => {} };
  return {
    sessionId: "session-test",
    sessionFile: undefined,
    messages: [],
    subscribe(listener) {
      state.listener = listener;
      return () => {
        state.listener = () => {};
      };
    },
    async prompt() {
      const emit = (event) => state.listener(event);
      emit({ type: "message_start", message: { role: "assistant", content: [] } });
      emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: COMMENTARY } });
      emit({
        type: "message_end",
        message: {
          role: "assistant",
          content: [{ type: "text", text: COMMENTARY }, { type: "toolCall", name: "bash" }],
        },
      });
      emit({ type: "message_start", message: { role: "assistant", content: [] } });
      emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: REPLY } });
      emit({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: REPLY }] } });
    },
    dispose() {},
  };
}

function readAssistant(assistantPath) {
  return readFile(assistantPath, "utf8");
}

async function createSkill() {
  const repoRoot = await mkdtemp(path.join(tmpdir(), "arc-final-reply-"));
  const skillDir = path.join(repoRoot, "skills", "sample");
  await mkdir(path.join(skillDir, "evals"), { recursive: true });
  await writeFile(
    path.join(skillDir, "SKILL.md"),
    "---\nname: sample\ndescription: Final reply fixture.\n---\n",
    "utf8",
  );
  await writeFile(
    path.join(skillDir, "evals", "evals.json"),
    JSON.stringify({
      skill_name: "sample",
      evals: [{
        id: "publish",
        prompt: "Publish the page.",
        assertions: [
          { type: "regex-match", pattern: "FINAL_TOKEN" },
          { type: "regex-match", pattern: "COMMENTARY_TOKEN" },
          { type: "regex-match", pattern: "COMMENTARY_TOKEN", target: "transcript" },
          { id: "judge-reply", kind: "output", method: "judge", prompt: "The reply says published." },
        ],
      }],
    }),
    "utf8",
  );
  return { repoRoot, skillDir };
}
