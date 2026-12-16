import { readFile } from "node:fs/promises";
import path from "node:path";

import type { ModelSelection } from "../contracts/types.js";
import { piJudgeSessionRunner } from "../pi/session-adapter.js";
import {
  gradeDeterministicAssertion,
  isJudgeAssertion,
  judgePromptForAssertion,
  summarizeAssertion,
  type DeterministicAssertion,
} from "./assertion-engine.js";

import type { EvalTraceObservations } from "../traces/types.js";
import type {
  AssertionResult,
  EvalAssertion,
  EvalCase,
  EvalCaseId,
  GradingJson,
} from "./types.js";

/** A scored-judge rubric for the assertion at `index` in {@link LlmJudgeInput.assertions}. */
export interface JudgeRubric {
  /** Position within the batched `assertions` array this rubric applies to. */
  index: number;
  /** Rubric ceiling — the judge rates the claim on a `1..scaleMax` scale. */
  scaleMax: number;
}

/** Scoped, condition-blinded run context passed to an LLM judge. */
export interface LlmJudgeContext {
  /** Original task prompt given to the agent. */
  prompt?: string;
  /** Bounded excerpts of workspace files written or edited during the run. */
  workspaceFiles?: Array<{ path: string; content: string; truncated?: boolean }>;
  /** Compact summary of tools and commands executed during the run. */
  traceSummary?: string;
}

export interface LlmJudgeInput {
  /**
   * Assistant text the judge grades. The final reply, unless {@link textKind}
   * is `"transcript"`.
   */
  assistantText: string;
  /** `"transcript"` grades every assistant message, including commentary between tool calls. */
  textKind?: "reply" | "transcript";
  /** Assertion prompt(s) the judge must grade, in source order (one per call by default). */
  assertions: string[];
  /**
   * Sparse rubrics for scored assertions. Present only when the call contains
   * scored judges; absent for binary calls (so existing judges that ignore it
   * are unaffected).
   */
  rubrics?: JudgeRubric[];
  /** Scoped task prompt, modified workspace files, and trace summary. */
  context?: LlmJudgeContext;
}

export interface LlmJudgeOutput {
  /**
   * Per-assertion result in the same order as `input.assertions`. `score` is
   * present only for scored assertions (an integer on the rubric's scale); the
   * grader turns it into `passed` via the assertion's `threshold`.
   */
  results: Array<{ passed: boolean; evidence: string; score?: number }>;
}

export type LlmJudgeFn = (input: LlmJudgeInput) => Promise<LlmJudgeOutput>;

export interface GradeEvalCaseOptions {
  /** The case (with assertions) to grade. */
  case: EvalCase;
  /** Workspace where the run produced files — used by script assertions. */
  workspaceDir: string;
  /** Final assistant message. Default target for output and `regex-match` assertions. */
  assistantText: string;
  /**
   * Every assistant text block, including commentary between tool calls.
   * Assertions with `target: "transcript"` grade this. Defaults to
   * {@link assistantText} when the runtime did not record a separate transcript.
   */
  transcript?: string;
  /**
   * Captured run trace (tool calls, skill reads, commands, touched files,
   * external calls). Required for behavior/safety assertions; when omitted,
   * those assertions fail with a "no trace" evidence.
   */
  observations?: EvalTraceObservations;
  /**
   * Model to use for the LLM-judge. The run command falls back to the
   * resolved runner model when this is absent; {@link DEFAULT_JUDGE_MODEL}
   * is the last resort.
   */
  judgeModel?: ModelSelection;
  /** Eval-owned Pi agent directory for judge model registry/settings/auth. */
  agentDir?: string;
  /** Test-injection point for the judge call. Omit to use the default Pi-backed judge. */
  judge?: LlmJudgeFn;
}

/**
 * Last-resort judge model, chosen for low cost. Only used when neither
 * `--judge-model` nor a resolved runner model is available — it requires
 * mistral credentials, which many environments do not have, so the run
 * command prefers the runner's own (already-working) model.
 */
export const DEFAULT_JUDGE_MODEL: ModelSelection = {
  provider: "mistral",
  id: "ministral-8b-latest",
};

const JUDGE_MALFORMED_EVIDENCE = "Judge returned unparseable output";

function gradedAssistantText(assertion: EvalAssertion, reply: string, transcript: string): string {
  return assertionGradesTranscript(assertion) ? transcript : reply;
}

function assertionGradesTranscript(assertion: EvalAssertion): boolean {
  if (typeof assertion === "string") return false;
  if ("kind" in assertion) {
    switch (assertion.kind) {
      case "output":
        return assertion.target === "transcript";
      case "workspace":
      case "behavior":
      case "safety":
        return false;
      default: {
        const unreachable: never = assertion;
        return unreachable;
      }
    }
  }
  switch (assertion.type) {
    case "regex-match":
      return assertion.target === "transcript";
    case "file-exists":
    case "file-absent":
    case "json-valid":
      return false;
    default: {
      const unreachable: never = assertion;
      return unreachable;
    }
  }
}

/**
 * Grade a single eval case's assertions. Returns a `GradingJson` suitable
 * for writing to disk. Never throws — assertion-level failures become
 * failed `AssertionResult`s.
 */
export async function gradeEvalCase(options: GradeEvalCaseOptions): Promise<GradingJson> {
  const assertions = options.case.assertions ?? [];
  const caseId = toCaseId(options.case.id);
  const transcript = options.transcript ?? options.assistantText;

  const results: (AssertionResult | undefined)[] = new Array(assertions.length);
  const judgeAssertionSlots: Array<{
    index: number;
    text: string;
    assertion: EvalAssertion;
    scored?: { threshold: number; scaleMax: number };
  }> = [];

  for (let i = 0; i < assertions.length; i++) {
    const assertion = assertions[i]!;
    if (isJudgeAssertion(assertion)) {
      judgeAssertionSlots.push({
        index: i,
        text: judgePromptForAssertion(assertion),
        assertion,
        ...(scoredRubricFor(assertion) ? { scored: scoredRubricFor(assertion)! } : {}),
      });
    } else {
      results[i] = await gradeDeterministicAssertion(
        assertion as DeterministicAssertion,
        options.workspaceDir,
        gradedAssistantText(assertion, options.assistantText, transcript),
        options.observations,
      );
    }
  }

  const resolvedJudgeModel = options.judgeModel ?? DEFAULT_JUDGE_MODEL;

  if (judgeAssertionSlots.length > 0) {
    const judge = options.judge ?? createDefaultLlmJudge({ model: resolvedJudgeModel, agentDir: options.agentDir });
    const context = await buildJudgeContext({
      prompt: options.case.prompt,
      workspaceDir: options.workspaceDir,
      observations: options.observations,
    });

    for (const slot of judgeAssertionSlots) {
      const rubrics: JudgeRubric[] | undefined = slot.scored
        ? [{ index: 0, scaleMax: slot.scored.scaleMax }]
        : undefined;
      const textKind = assertionGradesTranscript(slot.assertion) ? "transcript" : "reply";
      const judgeResults = await runJudgeSafely(judge, {
        assistantText: textKind === "transcript" ? transcript : options.assistantText,
        ...(textKind === "transcript" ? { textKind } : {}),
        assertions: [slot.text],
        ...(rubrics ? { rubrics } : {}),
        ...(context ? { context } : {}),
      });
      const judged = judgeResults[0] ?? { passed: false, evidence: JUDGE_MALFORMED_EVIDENCE };
      results[slot.index] = slot.scored
        ? scoredResult(slot.text, slot.assertion, slot.scored, judged)
        : { text: slot.text, passed: judged.passed, evidence: judged.evidence, assertion: slot.assertion };
    }
  }

  const assertionResults: AssertionResult[] = results.map((result, index) => {
    const assertion = assertions[index]!;
    const base = result ?? {
      text: summarizeAssertion(assertion),
      passed: false,
      evidence: "Grader did not produce a result",
      assertion,
    };
    const classification = classifyAssertion(assertion);
    return {
      ...base,
      ...(classification.severity ? { severity: classification.severity } : {}),
      ...(classification.soft ? { soft: true } : {}),
    };
  });

  const passed = assertionResults.filter((r) => r.passed).length;
  const misses = assertionResults.filter((r) => !r.passed);
  const softFailed = misses.filter((r) => r.soft).length;
  const failed = misses.length - softFailed;
  const total = assertionResults.length;

  return {
    case_id: caseId,
    assertion_results: assertionResults,
    ...(judgeAssertionSlots.length > 0
      ? { judge_model: { provider: resolvedJudgeModel.provider, id: resolvedJudgeModel.id } }
      : {}),
    summary: {
      passed,
      failed,
      soft_failed: softFailed,
      total,
      pass_rate: total === 0 ? null : passed / total,
    },
  };
}

const DEFAULT_JUDGE_SCALE_MAX = 5;

function scoredRubricFor(assertion: EvalAssertion): { threshold: number; scaleMax: number } | null {
  if (typeof assertion !== "object" || assertion === null || !("kind" in assertion)) return null;
  if (assertion.kind !== "output" || assertion.method !== "judge") return null;
  if (typeof assertion.threshold !== "number") return null;
  const scaleMax = typeof assertion.scaleMax === "number" ? assertion.scaleMax : DEFAULT_JUDGE_SCALE_MAX;
  return { threshold: assertion.threshold, scaleMax };
}

// A judge that returns no numeric score falls back to its boolean verdict, so a weak model never hard-fails on shape alone.
function scoredResult(
  text: string,
  assertion: EvalAssertion,
  scored: { threshold: number; scaleMax: number },
  judged: { passed: boolean; evidence: string; score?: number },
): AssertionResult {
  const hasScore = typeof judged.score === "number" && Number.isFinite(judged.score);
  const score = hasScore ? clampScore(judged.score as number, scored.scaleMax) : undefined;
  const passed = score !== undefined ? score >= scored.threshold : judged.passed;
  const prefix =
    score !== undefined
      ? `score ${score}/${scored.scaleMax} (need >= ${scored.threshold}) — `
      : "no score returned — ";
  return {
    text,
    passed,
    evidence: `${prefix}${judged.evidence}`,
    assertion,
    ...(score !== undefined ? { score, scoreScale: scored.scaleMax } : {}),
  };
}

/** Clamp a judge's score into `[1, scaleMax]`; scores arrive from an LLM and may drift. */
function clampScore(score: number, scaleMax: number): number {
  if (score < 1) return 1;
  if (score > scaleMax) return scaleMax;
  return score;
}

function classifyAssertion(assertion: EvalAssertion): { severity?: "info" | "warn" | "error"; soft: boolean } {
  if (typeof assertion !== "object" || !("kind" in assertion)) {
    return { soft: false };
  }
  const severity = assertion.severity;
  const soft = assertion.mustPass === false || severity === "info" || severity === "warn";
  return { ...(severity ? { severity } : {}), soft };
}

async function runJudgeSafely(
  judge: LlmJudgeFn,
  input: LlmJudgeInput,
): Promise<Array<{ passed: boolean; evidence: string; score?: number }>> {
  const fallback = (evidence: string = JUDGE_MALFORMED_EVIDENCE) =>
    input.assertions.map(() => ({ passed: false, evidence }));

  let output: LlmJudgeOutput;
  try {
    output = await judge(input);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return fallback(`Judge error: ${message}`);
  }

  if (!output || !Array.isArray(output.results) || output.results.length !== input.assertions.length) {
    return fallback();
  }

  const normalized: Array<{ passed: boolean; evidence: string; score?: number }> = [];
  for (const entry of output.results) {
    if (
      typeof entry !== "object" ||
      entry === null ||
      typeof entry.passed !== "boolean" ||
      typeof entry.evidence !== "string"
    ) {
      return fallback();
    }
    normalized.push({
      passed: entry.passed,
      evidence: entry.evidence,
      ...(typeof entry.score === "number" && Number.isFinite(entry.score) ? { score: entry.score } : {}),
    });
  }

  return normalized;
}

function toCaseId(id: string | number): EvalCaseId {
  return String(id);
}

/**
 * Build the default Pi-backed LLM-judge. Constructed lazily so tests
 * that always pass a custom `judge` never touch Pi. The judge sends a
 * single prompt per grading call and parses the model's JSON response.
 */
export function createDefaultLlmJudge(options: { model: ModelSelection; agentDir?: string }): LlmJudgeFn {
  return async (input) => {
    const prompt = buildJudgePrompt(input);
    const rawResponse = await piJudgeSessionRunner.run({
      model: options.model,
      credentialsAgentDir: options.agentDir,
      prompt,
    });
    return parseJudgeResponse(rawResponse, input.assertions.length);
  };
}

/**
 * Build the judge prompt. Instructions mirror Anthropic's guidance:
 * require concrete evidence for PASS (quote or file reference), never
 * an opinion. Output must be a JSON array in assertion order.
 */
export function buildJudgePrompt(input: LlmJudgeInput): string {
  const gradingTranscript = input.textKind === "transcript";
  const textLabel = gradingTranscript
    ? "full assistant transcript, including commentary between tool calls"
    : "final assistant text";
  const textHeading = gradingTranscript ? "ASSISTANT TRANSCRIPT" : "ASSISTANT TEXT";
  const scaleByIndex = new Map((input.rubrics ?? []).map((r) => [r.index, r.scaleMax]));
  const assertionList = input.assertions
    .map((assertion, i) => {
      const scaleMax = scaleByIndex.get(i);
      return scaleMax !== undefined
        ? `${i + 1}. [SCORED 1-${scaleMax}] ${assertion}`
        : `${i + 1}. ${assertion}`;
    })
    .join("\n");

  const scoredNote =
    scaleByIndex.size > 0
      ? [
          "",
          "Some assertions are marked [SCORED 1-N]. For those, do NOT decide pass/fail — instead",
          '  rate how fully the assistant text satisfies the claim as an integer `score` from 1',
          "  (not at all) to N (completely). Still include `passed` (your best binary read) and",
          "  `evidence`. For all other (unmarked) assertions, omit `score` and just decide `passed`.",
        ]
      : [];

  const contextBlocks: string[] = [];
  if (input.context?.prompt) {
    contextBlocks.push("=== TASK PROMPT ===", input.context.prompt, "=== END TASK PROMPT ===", "");
  }
  const workspaceBlocks: string[] = [];
  if (input.context?.workspaceFiles && input.context.workspaceFiles.length > 0) {
    workspaceBlocks.push("", "=== WORKSPACE FILES MODIFIED ===");
    for (const file of input.context.workspaceFiles) {
      workspaceBlocks.push(`--- ${file.path}${file.truncated ? " (truncated)" : ""} ---`, file.content);
    }
    workspaceBlocks.push("=== END WORKSPACE FILES MODIFIED ===");
  }
  if (input.context?.traceSummary) {
    workspaceBlocks.push("", "=== TRACE SUMMARY ===", input.context.traceSummary, "=== END TRACE SUMMARY ===");
  }

  return [
    "You are an assertion grader for an agent-skill evaluation harness.",
    "",
    `You will be given the task prompt (when available), the ${textLabel}, any modified`,
    "workspace files, and the assertion(s) to check. Decide whether the run satisfies each assertion.",
    "",
    "Rules:",
    "- Require CONCRETE evidence for PASS. Quote directly from the assistant text or modified",
    "  workspace files, or cite a specific observed action. Never pass on vibes, inference, or",
    "  benefit of the doubt.",
    "- If evidence is missing, weak, or ambiguous, mark the assertion as FAILED.",
    "- Evidence must be a short, literal string: either a quoted excerpt (<= 120 chars) or a brief",
    '  factual note like "No mention of .releaserc.json in the output."',
    "- Never include opinions, suggestions, or meta-commentary.",
    ...scoredNote,
    "",
    "Output format:",
    "Return ONLY a JSON object of the form:",
    `{ "results": [ { "passed": boolean, "evidence": string, "score"?: number }, ... ] }`,
    `The results array must have exactly ${input.assertions.length} entries, in the same order`,
    "as the numbered assertions below.",
    "",
    ...contextBlocks,
    `=== ${textHeading} ===`,
    input.assistantText,
    `=== END ${textHeading} ===`,
    ...workspaceBlocks,
    "",
    "=== ASSERTIONS ===",
    assertionList,
    "=== END ASSERTIONS ===",
  ].join("\n");
}

/**
 * Parse a judge model's response text into a per-assertion array.
 * Accepts either a bare JSON object `{ results: [...] }` or a fenced
 * JSON block. Returns malformed-fallback results on any parse issue.
 */
export function parseJudgeResponse(
  rawResponse: string,
  expectedCount: number,
): LlmJudgeOutput {
  const fallback: LlmJudgeOutput = {
    results: new Array(expectedCount).fill(null).map(() => ({
      passed: false,
      evidence: JUDGE_MALFORMED_EVIDENCE,
    })),
  };

  const jsonBlob = extractJsonBlob(rawResponse);
  if (jsonBlob === null) return fallback;

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonBlob);
  } catch {
    return fallback;
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !Array.isArray((parsed as { results?: unknown }).results)
  ) {
    return fallback;
  }

  const rawResults = (parsed as { results: unknown[] }).results;
  if (rawResults.length !== expectedCount) return fallback;

  const results: LlmJudgeOutput["results"] = [];
  for (const entry of rawResults) {
    if (
      typeof entry !== "object" ||
      entry === null ||
      typeof (entry as { passed?: unknown }).passed !== "boolean" ||
      typeof (entry as { evidence?: unknown }).evidence !== "string"
    ) {
      return fallback;
    }
    const rawScore = (entry as { score?: unknown }).score;
    results.push({
      passed: (entry as { passed: boolean }).passed,
      evidence: (entry as { evidence: string }).evidence,
      ...(typeof rawScore === "number" && Number.isFinite(rawScore) ? { score: rawScore } : {}),
    });
  }

  return { results };
}

function extractJsonBlob(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;

  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  if (fenceMatch && fenceMatch[1]) {
    return fenceMatch[1].trim();
  }

  const start = trimmed.indexOf("{");
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escape = false;

  for (let i = start; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === "\\" && inString) {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return trimmed.slice(start, i + 1);
      }
    }
  }

  return null;
}

const MAX_JUDGE_FILES = 6;
const MAX_JUDGE_FILE_CHARS = 4_000;
const MAX_JUDGE_TOTAL_FILE_CHARS = 12_000;

async function buildJudgeContext(options: {
  prompt?: string;
  workspaceDir: string;
  observations?: EvalTraceObservations;
}): Promise<LlmJudgeContext | undefined> {
  const context: LlmJudgeContext = {};

  if (typeof options.prompt === "string" && options.prompt.trim().length > 0) {
    context.prompt = options.prompt;
  }

  const workspaceFiles = await collectModifiedWorkspaceFiles(options.workspaceDir, options.observations);
  if (workspaceFiles.length > 0) {
    context.workspaceFiles = workspaceFiles;
  }

  const traceSummary = summarizeTraceForJudge(options.observations);
  if (traceSummary) {
    context.traceSummary = traceSummary;
  }

  return Object.keys(context).length > 0 ? context : undefined;
}

async function collectModifiedWorkspaceFiles(
  workspaceDir: string,
  observations?: EvalTraceObservations,
): Promise<Array<{ path: string; content: string; truncated?: boolean }>> {
  if (!observations) return [];
  const candidates = Array.from(new Set([...observations.writtenFiles, ...observations.editedFiles]));
  if (candidates.length === 0) return [];

  const root = path.resolve(workspaceDir);
  const collected: Array<{ path: string; content: string; truncated?: boolean }> = [];
  let budget = MAX_JUDGE_TOTAL_FILE_CHARS;

  for (const relPath of candidates) {
    if (collected.length >= MAX_JUDGE_FILES || budget <= 0) break;
    if (!relPath || path.isAbsolute(relPath)) continue;
    const resolved = path.resolve(root, relPath);
    const relative = path.relative(root, resolved);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) continue;

    let raw: string;
    try {
      raw = await readFile(resolved, "utf8");
    } catch {
      continue;
    }

    const limit = Math.min(MAX_JUDGE_FILE_CHARS, budget);
    const truncated = raw.length > limit;
    const content = truncated ? raw.slice(0, limit) : raw;
    budget -= content.length;
    collected.push({
      path: relative.split(path.sep).join("/"),
      content,
      ...(truncated ? { truncated: true } : {}),
    });
  }

  return collected;
}

function summarizeTraceForJudge(observations?: EvalTraceObservations): string | undefined {
  if (!observations) return undefined;
  const parts: string[] = [];
  if (observations.toolCalls.length > 0) {
    const names = observations.toolCalls.slice(0, 20).map((call) => call.toolName);
    parts.push(`Tools called (${observations.toolCalls.length}): ${names.join(", ")}`);
  }
  if (observations.bashCommands.length > 0) {
    const commands = observations.bashCommands.slice(0, 10).map((cmd) => cmd.slice(0, 120));
    parts.push(`Commands run (${observations.bashCommands.length}): ${commands.join(" | ")}`);
  }
  return parts.length > 0 ? parts.join("\n") : undefined;
}
