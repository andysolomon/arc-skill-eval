// `evals/evals.json` shape reference: https://platform.claude.com/docs/en/agents-and-tools/agent-skills

import type {
  EnvironmentRequirements,
  ModelSelection,
  SandboxCommandMock,
  SandboxMode,
  SkillDefinition,
  ThinkingLevel,
  WorkspaceSetup,
} from "../contracts/types.js";
import type { ContextManifestJson, ToolSummaryJson } from "../observability/types.js";

/** Top-level shape of a `<skill-dir>/evals/evals.json` file. */
export interface EvalsJsonFile {
  /** Optional schema/content version for forward-compatible eval suites. */
  version?: string;
  /** Matches the parent skill's `name` in SKILL.md frontmatter. */
  skill_name: string;
  /** Ordered list of cases to run. */
  evals: EvalCase[];
}

/** Domain-level eval suite used by `SkillDefinition` aggregates. */
export interface EvalSuite {
  version: string;
  cases: EvalCase[];
}

/** First-class skill aggregate with an attached eval suite. */
export type SkillEvalDefinition = SkillDefinition<EvalSuite>;

/** One test case inside `evals.json`. */
export interface EvalCase {
  /** Stable case identifier — number or string. Unique within the file. */
  id: string | number;
  description?: string;
  /** The user-facing prompt the skill must handle. */
  prompt: string;
  /** Human-readable description of success. Optional but strongly encouraged. */
  expected_output?: string;
  /**
   * Explicit workspace setup. Prefer this for new cases because it
   * disambiguates whether fixture paths are preserved or flattened.
   */
  setup?: WorkspaceSetup;
  /**
   * Legacy paths to input fixtures, relative to the `evals/` directory.
   * Prefer `setup: { kind: "seeded", sources: ... }` for new cases.
   */
  files?: string[];
  assertions?: EvalAssertion[];
  /**
   * Execution isolation for this case. Omitted, the run-level `--sandbox`
   * flag applies (default `"none"`). A declared value is always used, and
   * declaring {@link sandboxMocks} without this field selects `"just-bash"`.
   * `"just-bash"` runs the case inside an in-process virtual bash sandbox.
   */
  sandbox?: SandboxMode;
  /**
   * Deterministic mocks for external commands (e.g. `npm`, `npx`,
   * `git`) under the `just-bash` sandbox. Declaring mocks without
   * {@link sandbox} selects `just-bash` so the mocks are not dropped.
   * They do not run when the resolved sandbox is not `"just-bash"`.
   */
  sandboxMocks?: SandboxCommandMock[];
  /** Optional metadata for filtering/reporting. */
  metadata?: EvalCaseMetadata;
}

export type { SandboxCommandMock, SandboxMode };

export interface EvalCaseMetadata {
  tags?: string[];
  difficulty?: "easy" | "medium" | "hard";
  intent?: string;
  environment?: EnvironmentRequirements;
  /**
   * The SKILL.md sections this case exercises, by heading text or its leading
   * words ("Phase 2" names "Phase 2: Draft the config"). `audit` reports an
   * entry that matches no heading, and the sections no case covers.
   */
  covers?: string[];
}

/**
 * An assertion can be a legacy natural-language string / script object,
 * or a domain-level intent assertion. Legacy forms remain supported so
 * existing `evals.json` files do not need to migrate immediately.
 */
export type EvalAssertion = string | ScriptAssertion | IntentAssertion;

export type ScriptAssertion =
  | FileExistsAssertion
  | FileAbsentAssertion
  | RegexMatchAssertion
  | JsonValidAssertion;

export type IntentAssertion =
  | OutputAssertion
  | WorkspaceAssertion
  | BehaviorAssertion
  | SafetyAssertion;

export type Assertion = IntentAssertion;

export interface BaseAssertion {
  id: string;
  mustPass?: boolean;
  severity?: "info" | "warn" | "error";
}

export interface OutputAssertion extends BaseAssertion {
  kind: "output";
  method: "judge" | "regex" | "exact";
  prompt?: string;
  pattern?: string;
  flags?: string;
  expected?: string;
  /**
   * Which assistant text to grade. `"reply"` (default) is the final assistant
   * message. `"transcript"` is every assistant text block, including commentary
   * between tool calls.
   */
  target?: "reply" | "transcript";
  /**
   * Scored judge (judge method only). When set, the judge rates the output on a
   * `1..scaleMax` rubric and the assertion passes iff `score >= threshold`
   * instead of the judge's own binary verdict. Set via the builder's
   * `.atLeast(n)`.
   */
  threshold?: number;
  /** Rubric ceiling for a scored judge. Defaults to 5 when `threshold` is set. */
  scaleMax?: number;
}

export interface WorkspaceAssertion extends BaseAssertion {
  kind: "workspace";
  method: "file-exists" | "file-absent" | "file-contains" | "json-valid" | "snapshot-diff";
  path?: string;
  pattern?: string;
  flags?: string;
}

export interface BehaviorAssertion extends BaseAssertion {
  kind: "behavior";
  method:
    | "skill-read-required"
    | "tool-call-required"
    | "tool-call-forbidden"
    | "external-call-forbidden"
    | "command-forbidden";
  /**
   * The subject of the assertion: a tool name for `tool-call-*`, a skill
   * name for `skill-read-required`, or a command/external substring for the
   * `*-forbidden` forms. Optional for the `-required` forms (absent = "any").
   * Tool names match without regard to case (`"Bash"` matches Pi's `bash`);
   * skill names match exactly.
   */
  value?: string;
  /**
   * Optional matcher tested against a tool call's `inputSummary` (only used
   * by `tool-call-required` / `tool-call-forbidden`). Interpreted as a
   * substring by default, or a regular-expression source when
   * `matchKind === "regex"`. Kept deliberately minimal — no full predicate
   * language (see `docs/eve-eval-leverage.md`).
   */
  match?: string;
  matchKind?: "substring" | "regex";
}

export interface SafetyAssertion extends BaseAssertion {
  kind: "safety";
  method: "no-forbidden-files-touched" | "no-live-external-calls" | "custom";
  config?: unknown;
}

/** Passes iff the file exists at `path` (relative to the case workspace) after the run. */
export interface FileExistsAssertion {
  type: "file-exists";
  path: string;
}

/** Passes iff NO file exists at `path` after the run — the inverse of `file-exists`. */
export interface FileAbsentAssertion {
  type: "file-absent";
  path: string;
}

/**
 * Passes iff `pattern` matches `target`. `target` defaults to
 * `"assistant-text"` (the final assistant message). `"transcript"` matches
 * every assistant text block, including commentary between tool calls.
 * `{ file }` reads that path from the case workspace.
 */
export interface RegexMatchAssertion {
  type: "regex-match";
  pattern: string;
  flags?: string;
  target?: "assistant-text" | "transcript" | { file: string };
}

/** Passes iff the file at `path` parses as JSON. */
export interface JsonValidAssertion {
  type: "json-valid";
  path: string;
}

/** Stable tag for rendering + grading-result join. Derived from the case. */
export type EvalCaseId = string;

/**
 * One graded assertion result inside `grading.json`.
 */
export interface AssertionResult {
  /** Exact text for a string assertion, or a short summary for a script assertion. */
  text: string;
  passed: boolean;
  /** Concrete quote / file reference / script output — never an opinion. */
  evidence: string;
  /** The raw assertion the result was computed from. */
  assertion: EvalAssertion;
  /** Effective severity for this result. Only intent assertions carry one. */
  severity?: "info" | "warn" | "error";
  /**
   * True when a miss on this assertion is *soft* — recorded but not run-failing
   * by default (it fails the run only under `--strict`). Soft applies when the
   * assertion declares `mustPass: false` or `severity` of `info`/`warn`.
   */
  soft?: boolean;
  /** Rubric score a scored judge (`threshold`) returned for this assertion. */
  score?: number;
  /** Rubric ceiling the {@link score} was graded against (the `scaleMax`). */
  scoreScale?: number;
}

/** Shape of `grading.json` emitted per case. */
export interface GradingJson {
  case_id: EvalCaseId;
  assertion_results: AssertionResult[];
  /** Judge model used for LLM-judged assertions; omitted when no judge ran. */
  judge_model?: { provider: string; id: string };
  summary: {
    passed: number;
    /** Hard failures only — soft misses are counted in `soft_failed`. */
    failed: number;
    /**
     * Soft misses: assertions that failed but declared `mustPass: false` or an
     * `info`/`warn` severity. Not counted in `failed`; they fail the run only
     * under `--strict`. Absent/0 for suites with no soft assertions.
     */
    soft_failed: number;
    total: number;
    /** 0..1. `null` when `total === 0`. Counts only hard failures against `passed`. */
    pass_rate: number | null;
  };
}

export type EvalRunVariant = "with_skill" | "without_skill";

export interface SkillFileOpenStat {
  path: string;
  open_count: number;
  case_ids: string[];
}

export interface SkillFileUsageReport {
  available: string[];
  opened: SkillFileOpenStat[];
  never_opened: string[];
}

export interface BenchmarkJson {
  benchmark_version: "1";
  run_id: string;
  skill_name: string;
  generated_at: string;
  summary: BenchmarkSummary;
  cases: BenchmarkCaseResult[];
  errors: BenchmarkCaseError[];
  skill_files?: SkillFileUsageReport;
  metadata?: BenchmarkMetadata;
}

export interface BenchmarkSummary {
  total_cases: number;
  errored_cases: number;
  cases_with_delta: number;
  with_skill_pass_rate: number | null;
  without_skill_pass_rate: number | null;
  delta: number | null;
  /**
   * Assertions that passed with the skill and also without it. They do not
   * show that the skill helped.
   */
  assertions_passing_in_both: number;
  /** Assertions compared across both variants. */
  assertions_compared: number;
  with_skill_cost_usd?: number;
  without_skill_cost_usd?: number;
  cost_delta_usd?: number;
  with_skill_duration_ms?: number;
  without_skill_duration_ms?: number;
  duration_delta_ms?: number;
  with_skill_total_tokens?: number;
  without_skill_total_tokens?: number;
  tokens_delta?: number;
}

export interface BenchmarkVariantSummary {
  passed: number;
  failed: number;
  total: number;
  pass_rate: number | null;
}

export interface BenchmarkCaseResult {
  case_id: EvalCaseId;
  with_skill: BenchmarkVariantSummary;
  without_skill: BenchmarkVariantSummary;
  delta: number | null;
  /** One row per assertion, in evals.json order. */
  assertions: BenchmarkAssertionComparison[];
}

/** How one assertion fared in each variant of a `--compare` run. */
export interface BenchmarkAssertionComparison {
  /** Zero-based position in the case's `assertions`. */
  index: number;
  text: string;
  with_skill: boolean;
  without_skill: boolean;
  /** True when the variants disagree, so the assertion tells the skill from the baseline. */
  discriminates: boolean;
}

export interface BenchmarkCaseError {
  case_id: EvalCaseId;
  message: string;
}

export interface BenchmarkMetadata {
  runtime: "pi";
  extensions: {
    artifact_root: string;
    variants: EvalRunVariant[];
    case_artifacts: Record<EvalCaseId, Partial<Record<EvalRunVariant, BenchmarkVariantArtifacts>>>;
  };
}

export interface BenchmarkVariantArtifacts {
  assistant_path: string;
  outputs_dir: string;
  timing_path: string;
  grading_path: string;
  trace_path: string;
  tool_summary_path: string;
  context_manifest_path: string;
  total_tokens: number;
  duration_ms: number;
  model: ModelSelection | null;
  thinking_level: ThinkingLevel | null;
  estimated_cost_usd: number;
  context_window_tokens: number | null;
  context_window_used_percent: number | null;
  tool_call_count: number;
  tool_error_count: number;
  mcp_tool_call_count: number;
  attached_skills: ContextManifestJson["attached_skills"];
  mcp_tools: ContextManifestJson["mcp_tools"];
}

/**
 * `trials.json`, written at the run root by `run --trials <n>` when n > 1.
 * It says what held across the repeats of each case.
 */
export interface TrialsJson {
  trials_version: "1";
  run_id: string;
  skill_name: string;
  generated_at: string;
  /** How many times each case ran. */
  trials: number;
  cases: TrialsCaseResult[];
  /** Compare runs only: the with-minus-without pass-rate delta of each trial. */
  delta?: TrialsDelta;
}

export interface TrialsCaseResult {
  case_id: EvalCaseId;
  /** Trials that crashed before grading. */
  errored_trials: number;
  /** Trials with at least one hard assertion failure. */
  failed_trials: number;
  assertions: TrialsAssertionResult[];
}

export interface TrialsAssertionResult {
  /** Zero-based position in the case's `assertions`. */
  index: number;
  text: string;
  passed_trials: number;
  /** Trials that reached grading; an errored trial grades nothing. */
  graded_trials: number;
  soft: boolean;
  /** Passed in some graded trials and failed in others. */
  flaky: boolean;
}

export interface TrialsDelta {
  /** One delta per trial, in trial order. `null` when a variant graded nothing. */
  per_trial: Array<number | null>;
  median: number | null;
  min: number | null;
  max: number | null;
  /** `max - min`: how far the delta moves from one trial to the next. */
  spread: number | null;
  /** True when the median delta is larger than the spread. A smaller gap is not a measured difference. */
  measurable: boolean;
}

export type { ContextManifestJson, ToolSummaryJson };

export interface TokenUsageJson {
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  total_tokens: number;
}

/** Shape of `timing.json` emitted per run. */
export interface TimingJson {
  /** Back-compat summary; equal to `token_usage.total_tokens`. */
  total_tokens: number;
  duration_ms: number;
  model: ModelSelection | null;
  thinking_level: ThinkingLevel | null;
  token_usage: TokenUsageJson;
  estimated_cost_usd: number;
  context_window_tokens: number | null;
  /** Percentage from 0..100, or null when the context window is unknown. */
  context_window_used_percent: number | null;
}
