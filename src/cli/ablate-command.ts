import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { ModelSelection, SandboxMode } from "../contracts/types.js";
import { buildRunId, runEval } from "../evals/eval-run/index.js";
import { readEvalsJson } from "../evals/loader.js";
import type { GradingJson, TimingJson } from "../evals/types.js";
import type { AgentRuntime } from "../runtime/types.js";
import { CliCommandError } from "./types.js";

export type AblationConditionMode = "all" | "include" | "exclude" | "none";

export interface AblationConditionConfig {
  name: string;
  mode: AblationConditionMode;
  files?: string[];
}

export interface AblationPruneRule {
  /** Minimum pass-rate advantage baseline must hold over a smaller candidate to justify keeping extra files. */
  minDelta: number;
}

export interface AblationConfig {
  baseline?: string;
  trials?: number;
  pruneRule?: AblationPruneRule;
  conditions: AblationConditionConfig[];
}

export interface AblateCommandOptions {
  skillDir: string;
  configPath: string;
  outputDir?: string;
  caseIds?: string[];
  model?: ModelSelection;
  judgeModel?: ModelSelection;
  agentDir?: string;
  runtime?: AgentRuntime;
  sandbox?: SandboxMode;
  forceSandbox?: boolean;
  keepWorkspace?: boolean;
  warn?: (message: string) => void;
  trials?: number;
  concurrency?: number;
  caseTimeoutMs?: number;
  signal?: AbortSignal;
}

export interface AblationFileManifestEntry {
  path: string;
  bytes: number;
  sha256: string;
}

export interface AblationPreregistration {
  schema_version: "1";
  run_id: string;
  skill_name: string;
  skill_dir: string;
  locked_at: string;
  baseline: string;
  trials: number;
  prune_rule: AblationPruneRule;
  conditions: Array<{
    name: string;
    mode: AblationConditionMode;
    total_bytes: number;
    files: AblationFileManifestEntry[];
  }>;
}

export interface NumericSummary {
  median: number | null;
  min: number | null;
  max: number | null;
  spread: number | null;
  ci95?: { lower: number; upper: number } | null;
  per_trial: Array<number | null>;
}

export type AblationVerdict =
  | "baseline"
  | "prune-to-candidate"
  | "keep-baseline"
  | "candidate-better"
  | "inconclusive";

export interface AblationConditionResult {
  name: string;
  mode: AblationConditionMode;
  files: string[];
  total_bytes: number;
  output_dir: string;
  errored_cases: number;
  pass_rate: NumericSummary;
  cost_usd: NumericSummary;
  duration_ms: NumericSummary;
  total_tokens: NumericSummary;
  delta_vs_baseline: {
    pass_rate: number | null;
    cost_usd: number | null;
    duration_ms: number | null;
    total_tokens: number | null;
    cost_ratio: number | null;
  };
  verdict: AblationVerdict;
}

export interface AblationCeilingReport {
  all_conditions_maxed_cases: string[];
  all_conditions_passed_assertions: Array<{ case_id: string; index: number; text: string }>;
  uninformative: boolean;
}

export interface AblateCommandResult {
  ablation_version: "1";
  run_id: string;
  skill_name: string;
  skill_dir: string;
  output_dir: string;
  preregistrationPath: string;
  reportPath: string;
  baseline: string;
  trials: number;
  prune_rule: AblationPruneRule;
  conditions: AblationConditionResult[];
  ceiling: AblationCeilingReport;
}

const IGNORED_SKILL_DIRS = new Set(["evals", "evals-runs", "node_modules"]);
const DEFAULT_MIN_DELTA = 0.1;

export async function ablateCommand(options: AblateCommandOptions): Promise<AblateCommandResult> {
  const skillDir = path.resolve(options.skillDir);
  const evalsJsonPath = path.join(skillDir, "evals", "evals.json");
  const evalsFile = await readEvalsJson(evalsJsonPath).catch((error) => {
    throw new CliCommandError(`Could not load skill evals at ${evalsJsonPath}: ${error instanceof Error ? error.message : String(error)}`);
  });

  const config = await readAndValidateAblationConfig(path.resolve(options.configPath));
  const availableFiles = await listSkillFiles(skillDir);
  const availableSet = new Set(availableFiles);

  const baselineName = config.baseline ?? config.conditions[0]!.name;
  const trials = options.trials ?? config.trials ?? 1;
  const pruneRule: AblationPruneRule = {
    minDelta: config.pruneRule?.minDelta ?? DEFAULT_MIN_DELTA,
  };

  // Resolve and hash every condition's file set BEFORE creating output directories or running.
  const resolvedConditions = await Promise.all(
    config.conditions.map(async (condition) => {
      const files = resolveConditionFiles(condition, availableFiles, availableSet);
      const manifest = await hashSkillFiles(skillDir, files);
      const totalBytes = manifest.reduce((sum, entry) => sum + entry.bytes, 0);
      return { condition, files, manifest, totalBytes };
    }),
  );

  const runId = buildRunId();
  const outputDir = options.outputDir
    ? path.resolve(options.outputDir)
    : path.join(skillDir, "evals-runs", `ablation-${runId}`);

  await mkdir(outputDir, { recursive: true });

  const preregistration: AblationPreregistration = {
    schema_version: "1",
    run_id: runId,
    skill_name: evalsFile.skill_name,
    skill_dir: skillDir,
    locked_at: new Date().toISOString(),
    baseline: baselineName,
    trials,
    prune_rule: pruneRule,
    conditions: resolvedConditions.map((entry) => ({
      name: entry.condition.name,
      mode: entry.condition.mode,
      total_bytes: entry.totalBytes,
      files: entry.manifest,
    })),
  };

  const preregistrationPath = path.join(outputDir, "preregistration.json");
  await writeFile(preregistrationPath, `${JSON.stringify(preregistration, null, 2)}\n`, "utf8");

  const perConditionRuns: Array<{
    resolved: (typeof resolvedConditions)[number];
    conditionOutputDir: string;
    erroredCases: number;
    trialSnapshots: TrialSnapshot[];
  }> = [];

  for (const resolved of resolvedConditions) {
    const conditionSlug = sanitizeSlug(resolved.condition.name);
    const conditionOutBase = path.join(outputDir, "conditions", conditionSlug);
    const stageRoot = await mkdtemp(path.join(tmpdir(), "skills-ablate-"));
    try {
      const targetSkillDir = await materializeConditionSkill({
        sourceSkillDir: skillDir,
        stageRoot,
        files: resolved.files,
        mode: resolved.condition.mode,
      });

      const runResult = await runEval({
        input: targetSkillDir,
        caseIds: options.caseIds,
        outputDirOverride: conditionOutBase,
        runId: `cond-${conditionSlug}`,
        model: options.model,
        judgeModel: options.judgeModel,
        agentDir: options.agentDir,
        runtime: options.runtime,
        sandbox: options.sandbox,
        forceSandbox: options.forceSandbox,
        keepWorkspace: options.keepWorkspace,
        warn: options.warn,
        compare: false,
        attachSkill: resolved.condition.mode !== "none",
        trials,
        concurrency: options.concurrency,
        caseTimeoutMs: options.caseTimeoutMs,
        signal: options.signal,
      });

      const skillResult = runResult.skills[0];
      if (!skillResult) {
        throw new CliCommandError(`Ablation condition "${resolved.condition.name}" produced no skill run result.`);
      }

      const selectedCaseIds = (options.caseIds && options.caseIds.length > 0
        ? evalsFile.evals.filter((c) => options.caseIds!.includes(String(c.id)))
        : evalsFile.evals
      ).map((c) => String(c.id));

      const trialSnapshots = await readConditionTrials(skillResult.outputDir, selectedCaseIds, trials);
      perConditionRuns.push({
        resolved,
        conditionOutputDir: skillResult.outputDir,
        erroredCases: skillResult.errors.length,
        trialSnapshots,
      });
    } finally {
      await rm(stageRoot, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  const rawSummaries = perConditionRuns.map((entry) => {
    const passRates = entry.trialSnapshots.map((t) => t.passRate);
    const costs = entry.trialSnapshots.map((t) => t.costUsd);
    const durations = entry.trialSnapshots.map((t) => t.durationMs);
    const tokens = entry.trialSnapshots.map((t) => t.totalTokens);
    return {
      entry,
      passRate: summarizeNumeric(passRates, true),
      costUsd: summarizeNumeric(costs, false),
      durationMs: summarizeNumeric(durations, false),
      totalTokens: summarizeNumeric(tokens, false),
    };
  });

  const baselineSummary = rawSummaries.find((s) => s.entry.resolved.condition.name === baselineName)!;

  const conditions: AblationConditionResult[] = rawSummaries.map((item) => {
    const isBaseline = item.entry.resolved.condition.name === baselineName;
    const passDelta = diffNullable(item.passRate.median, baselineSummary.passRate.median);
    const costDelta = diffNullable(item.costUsd.median, baselineSummary.costUsd.median);
    const durationDelta = diffNullable(item.durationMs.median, baselineSummary.durationMs.median);
    const tokensDelta = diffNullable(item.totalTokens.median, baselineSummary.totalTokens.median);
    const costRatio =
      baselineSummary.costUsd.median !== null &&
      baselineSummary.costUsd.median > 0 &&
      item.costUsd.median !== null
        ? item.costUsd.median / baselineSummary.costUsd.median
        : null;

    const verdict = decideVerdict({
      isBaseline,
      candidateBytes: item.entry.resolved.totalBytes,
      baselineBytes: baselineSummary.entry.resolved.totalBytes,
      candidatePassRate: item.passRate,
      baselinePassRate: baselineSummary.passRate,
      minDelta: pruneRule.minDelta,
    });

    return {
      name: item.entry.resolved.condition.name,
      mode: item.entry.resolved.condition.mode,
      files: item.entry.resolved.files,
      total_bytes: item.entry.resolved.totalBytes,
      output_dir: item.entry.conditionOutputDir,
      errored_cases: item.entry.erroredCases,
      pass_rate: item.passRate,
      cost_usd: item.costUsd,
      duration_ms: item.durationMs,
      total_tokens: item.totalTokens,
      delta_vs_baseline: {
        pass_rate: passDelta,
        cost_usd: costDelta,
        duration_ms: durationDelta,
        total_tokens: tokensDelta,
        cost_ratio: costRatio,
      },
      verdict,
    };
  });

  const ceiling = detectCeiling(perConditionRuns);

  const reportPath = path.join(outputDir, "ablation.json");
  const result: AblateCommandResult = {
    ablation_version: "1",
    run_id: runId,
    skill_name: evalsFile.skill_name,
    skill_dir: skillDir,
    output_dir: outputDir,
    preregistrationPath,
    reportPath,
    baseline: baselineName,
    trials,
    prune_rule: pruneRule,
    conditions,
    ceiling,
  };

  await writeFile(reportPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  return result;
}

export function renderAblateReport(result: AblateCommandResult): string {
  const pct = (v: number | null): string => (v === null ? "n/a" : `${(v * 100).toFixed(1)}%`);
  const signedPct = (v: number | null): string => (v === null ? "n/a" : `${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)}%`);

  const lines: string[] = [
    `# Ablation Report: ${result.skill_name}`,
    "",
    `Baseline: ${result.baseline} | Trials: ${result.trials} | Prune rule minDelta: ${(result.prune_rule.minDelta * 100).toFixed(1)}%`,
    `Preregistration: ${result.preregistrationPath}`,
    `Scorecard: ${result.reportPath}`,
    "",
    "| Condition | Files | Bytes | Pass Rate (median ± spread) | Δ Pass | Δ Cost | Δ Time | Verdict |",
    "| --- | ---: | ---: | --- | ---: | ---: | ---: | --- |",
  ];

  for (const cond of result.conditions) {
    const spread = cond.pass_rate.spread !== null ? ` ± ${(cond.pass_rate.spread * 100).toFixed(1)}%` : "";
    const costDelta =
      cond.delta_vs_baseline.cost_usd === null
        ? "n/a"
        : `${cond.delta_vs_baseline.cost_usd >= 0 ? "+" : "-"}$${Math.abs(cond.delta_vs_baseline.cost_usd).toFixed(4)}`;
    const durDelta =
      cond.delta_vs_baseline.duration_ms === null
        ? "n/a"
        : `${cond.delta_vs_baseline.duration_ms >= 0 ? "+" : ""}${Math.round(cond.delta_vs_baseline.duration_ms)}ms`;
    lines.push(
      `| ${cond.name} | ${cond.files.length} | ${cond.total_bytes} | ${pct(cond.pass_rate.median)}${spread} | ${signedPct(cond.delta_vs_baseline.pass_rate)} | ${costDelta} | ${durDelta} | ${cond.verdict} |`,
    );
  }

  lines.push("");
  if (result.ceiling.uninformative) {
    lines.push("WARNING: Ceiling reached — every case passed 100% across all conditions (uninformative ablation).");
  } else if (result.ceiling.all_conditions_maxed_cases.length > 0 || result.ceiling.all_conditions_passed_assertions.length > 0) {
    lines.push(
      `Ceiling notes: ${result.ceiling.all_conditions_maxed_cases.length} case(s) and ${result.ceiling.all_conditions_passed_assertions.length} assertion(s) passed across all conditions.`,
    );
  }

  lines.push("");
  return lines.join("\n");
}

async function readAndValidateAblationConfig(configPath: string): Promise<AblationConfig> {
  let raw: string;
  try {
    raw = await readFile(configPath, "utf8");
  } catch (error) {
    throw new CliCommandError(`Could not read ablation config at ${configPath}: ${error instanceof Error ? error.message : String(error)}`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new CliCommandError(`Invalid JSON in ablation config ${configPath}: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (!isRecord(parsed)) {
    throw new CliCommandError(`Ablation config ${configPath} must be a JSON object.`);
  }

  if (!Array.isArray(parsed.conditions) || parsed.conditions.length < 2) {
    throw new CliCommandError(`Ablation config ${configPath} must declare at least 2 conditions.`);
  }

  const seenNames = new Set<string>();
  const conditions: AblationConditionConfig[] = [];
  for (let i = 0; i < parsed.conditions.length; i += 1) {
    const item = parsed.conditions[i];
    if (!isRecord(item) || typeof item.name !== "string" || item.name.trim().length === 0) {
      throw new CliCommandError(`Ablation config conditions[${i}] must have a non-empty \`name\`.`);
    }
    const name = item.name.trim();
    if (seenNames.has(name)) {
      throw new CliCommandError(`Duplicate ablation condition name: "${name}".`);
    }
    seenNames.add(name);

    const mode = item.mode;
    if (mode !== "all" && mode !== "include" && mode !== "exclude" && mode !== "none") {
      throw new CliCommandError(`Invalid mode for condition "${name}": expected all, include, exclude, or none.`);
    }

    let files: string[] | undefined;
    if (item.files !== undefined) {
      if (!Array.isArray(item.files) || !item.files.every((f) => typeof f === "string" && f.trim().length > 0)) {
        throw new CliCommandError(`Condition "${name}" \`files\` must be an array of non-empty strings.`);
      }
      files = item.files.map((f) => {
        const normalized = path.posix.normalize(f.replaceAll("\\", "/"));
        if (path.posix.isAbsolute(normalized) || normalized.startsWith("..")) {
          throw new CliCommandError(`Condition "${name}" file path must be skill-relative: "${f}".`);
        }
        return normalized;
      });
    }

    if ((mode === "include" || mode === "exclude") && (!files || files.length === 0)) {
      throw new CliCommandError(`Condition "${name}" with mode "${mode}" requires a non-empty \`files\` array.`);
    }

    conditions.push({ name, mode, ...(files ? { files } : {}) });
  }

  let baseline: string | undefined;
  if (parsed.baseline !== undefined) {
    if (typeof parsed.baseline !== "string" || !seenNames.has(parsed.baseline)) {
      throw new CliCommandError(`Ablation config \`baseline\` "${String(parsed.baseline)}" does not match any declared condition.`);
    }
    baseline = parsed.baseline;
  }

  let trials: number | undefined;
  if (parsed.trials !== undefined) {
    if (typeof parsed.trials !== "number" || !Number.isInteger(parsed.trials) || parsed.trials < 1) {
      throw new CliCommandError("Ablation config `trials` must be a positive integer.");
    }
    trials = parsed.trials;
  }

  let pruneRule: AblationPruneRule | undefined;
  if (parsed.pruneRule !== undefined) {
    if (!isRecord(parsed.pruneRule) || typeof parsed.pruneRule.minDelta !== "number" || parsed.pruneRule.minDelta < 0 || parsed.pruneRule.minDelta > 1) {
      throw new CliCommandError("Ablation config `pruneRule.minDelta` must be a number between 0 and 1.");
    }
    pruneRule = { minDelta: parsed.pruneRule.minDelta };
  }

  return { baseline, trials, pruneRule, conditions };
}

function resolveConditionFiles(
  condition: AblationConditionConfig,
  availableFiles: string[],
  availableSet: Set<string>,
): string[] {
  switch (condition.mode) {
    case "none":
      return [];
    case "all":
      return [...availableFiles];
    case "include": {
      const selected: string[] = [];
      for (const file of condition.files ?? []) {
        if (!availableSet.has(file)) {
          throw new CliCommandError(`Condition "${condition.name}" includes "${file}", which does not exist in the skill directory.`);
        }
        if (!selected.includes(file)) selected.push(file);
      }
      if (!selected.includes("SKILL.md")) {
        throw new CliCommandError(`Condition "${condition.name}" with mode "include" must include "SKILL.md" (use mode "none" to omit the skill).`);
      }
      return selected.sort();
    }
    case "exclude": {
      const excluded = new Set(condition.files ?? []);
      if (excluded.has("SKILL.md")) {
        throw new CliCommandError(`Condition "${condition.name}" cannot exclude "SKILL.md" (use mode "none" to omit the skill).`);
      }
      return availableFiles.filter((file) => !excluded.has(file));
    }
  }
}

async function listSkillFiles(skillRoot: string): Promise<string[]> {
  const found: string[] = [];
  async function walkDir(dir: string, depth: number): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      if (depth === 0 && entry.isDirectory() && IGNORED_SKILL_DIRS.has(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) await walkDir(fullPath, depth + 1);
      else if (entry.isFile()) found.push(path.relative(skillRoot, fullPath).split(path.sep).join("/"));
    }
  }
  await walkDir(skillRoot, 0);
  found.sort();
  return found;
}

async function hashSkillFiles(skillRoot: string, files: string[]): Promise<AblationFileManifestEntry[]> {
  return await Promise.all(
    files.map(async (relPath) => {
      const absPath = path.join(skillRoot, relPath);
      const data = await readFile(absPath);
      return {
        path: relPath,
        bytes: data.byteLength,
        sha256: createHash("sha256").update(data).digest("hex"),
      };
    }),
  );
}

async function materializeConditionSkill(options: {
  sourceSkillDir: string;
  stageRoot: string;
  files: string[];
  mode: AblationConditionMode;
}): Promise<string> {
  const folderName = path.basename(options.sourceSkillDir);
  const destSkillDir = path.join(options.stageRoot, folderName);
  await mkdir(destSkillDir, { recursive: true });

  // Always copy evals/ so runEval can load evals/evals.json and case fixtures.
  // stageSkillsForAgent strips evals/ before any agent sees the skill.
  await cp(path.join(options.sourceSkillDir, "evals"), path.join(destSkillDir, "evals"), { recursive: true });

  // For mode "none", copy SKILL.md only so discovery succeeds; attachSkill: false prevents the agent from seeing it.
  const filesToCopy = options.mode === "none" ? ["SKILL.md"] : options.files;
  for (const relPath of filesToCopy) {
    const src = path.join(options.sourceSkillDir, relPath);
    const dst = path.join(destSkillDir, relPath);
    await mkdir(path.dirname(dst), { recursive: true });
    await cp(src, dst);
  }

  return destSkillDir;
}

interface TrialSnapshot {
  trial: number;
  passRate: number | null;
  costUsd: number;
  durationMs: number;
  totalTokens: number;
  caseGradings: Record<string, GradingJson>;
}

async function readConditionTrials(
  conditionOutputDir: string,
  caseIds: string[],
  trials: number,
): Promise<TrialSnapshot[]> {
  const snapshots: TrialSnapshot[] = [];

  for (let trial = 1; trial <= trials; trial += 1) {
    const trialDir = trial === 1 ? conditionOutputDir : path.join(conditionOutputDir, `trial-${trial}`);
    let passed = 0;
    let total = 0;
    let costUsd = 0;
    let durationMs = 0;
    let totalTokens = 0;
    const caseGradings: Record<string, GradingJson> = {};

    for (const caseId of caseIds) {
      const slug = sanitizeCaseId(caseId);
      const caseDir = path.join(trialDir, `eval-${slug}`);
      const grading = await readJsonQuietly<GradingJson>(path.join(caseDir, "grading.json"));
      const timing = await readJsonQuietly<TimingJson>(path.join(caseDir, "timing.json"));
      if (grading) {
        caseGradings[caseId] = grading;
        passed += grading.summary.passed;
        total += grading.summary.total;
      }
      if (timing) {
        costUsd += timing.estimated_cost_usd ?? 0;
        durationMs += timing.duration_ms ?? 0;
        totalTokens += timing.total_tokens ?? 0;
      }
    }

    snapshots.push({
      trial,
      passRate: total === 0 ? null : passed / total,
      costUsd,
      durationMs,
      totalTokens,
      caseGradings,
    });
  }

  return snapshots;
}

function summarizeNumeric(values: Array<number | null>, withBootstrapCi: boolean): NumericSummary {
  const nums = values.filter((v): v is number => v !== null && Number.isFinite(v)).sort((a, b) => a - b);
  if (nums.length === 0) {
    return {
      median: null,
      min: null,
      max: null,
      spread: null,
      ...(withBootstrapCi ? { ci95: null } : {}),
      per_trial: values,
    };
  }
  const mid = Math.floor(nums.length / 2);
  const median = nums.length % 2 === 1 ? nums[mid]! : (nums[mid - 1]! + nums[mid]!) / 2;
  const min = nums[0]!;
  const max = nums[nums.length - 1]!;
  return {
    median,
    min,
    max,
    spread: max - min,
    ...(withBootstrapCi ? { ci95: bootstrapMedianCi(nums) } : {}),
    per_trial: values,
  };
}

function bootstrapMedianCi(nums: number[]): { lower: number; upper: number } | null {
  if (nums.length < 2) return null;
  let state = 42 >>> 0;
  const rand = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const samples = 500;
  const medians: number[] = [];
  for (let s = 0; s < samples; s += 1) {
    const draw: number[] = [];
    for (let i = 0; i < nums.length; i += 1) {
      draw.push(nums[Math.floor(rand() * nums.length)]!);
    }
    draw.sort((a, b) => a - b);
    const mid = Math.floor(draw.length / 2);
    medians.push(draw.length % 2 === 1 ? draw[mid]! : (draw[mid - 1]! + draw[mid]!) / 2);
  }
  medians.sort((a, b) => a - b);
  return {
    lower: medians[Math.floor(0.025 * (medians.length - 1))]!,
    upper: medians[Math.ceil(0.975 * (medians.length - 1))]!,
  };
}

function decideVerdict(args: {
  isBaseline: boolean;
  candidateBytes: number;
  baselineBytes: number;
  candidatePassRate: NumericSummary;
  baselinePassRate: NumericSummary;
  minDelta: number;
}): AblationVerdict {
  if (args.isBaseline) return "baseline";
  if (args.candidatePassRate.median === null || args.baselinePassRate.median === null) return "inconclusive";

  const baselineAdvantage = args.baselinePassRate.median - args.candidatePassRate.median;
  const maxSpread = Math.max(args.baselinePassRate.spread ?? 0, args.candidatePassRate.spread ?? 0);

  // Candidate outperforms baseline by at least minDelta (and exceeds spread).
  if (-baselineAdvantage >= args.minDelta && -baselineAdvantage >= maxSpread) {
    return "candidate-better";
  }

  // Smaller (pruned) candidate stays within minDelta of baseline -> extra baseline bytes did not earn their keep.
  if (args.candidateBytes < args.baselineBytes && baselineAdvantage < args.minDelta) {
    return "prune-to-candidate";
  }

  // Baseline beats candidate by at least minDelta (and exceeds spread).
  if (baselineAdvantage >= args.minDelta && baselineAdvantage >= maxSpread) {
    return "keep-baseline";
  }

  return "inconclusive";
}

function detectCeiling(
  runs: Array<{ trialSnapshots: TrialSnapshot[] }>,
): AblationCeilingReport {
  const caseIds = new Set<string>();
  for (const run of runs) {
    for (const snap of run.trialSnapshots) {
      for (const caseId of Object.keys(snap.caseGradings)) caseIds.add(caseId);
    }
  }

  const sortedCases = Array.from(caseIds).sort();
  const maxedCases: string[] = [];
  const passedAssertions: Array<{ case_id: string; index: number; text: string }> = [];

  for (const caseId of sortedCases) {
    let allMaxed = runs.length > 0;
    let firstGrading: GradingJson | undefined;

    for (const run of runs) {
      for (const snap of run.trialSnapshots) {
        const g = snap.caseGradings[caseId];
        if (!g || g.summary.total === 0 || g.summary.pass_rate !== 1) {
          allMaxed = false;
        }
        if (!firstGrading && g) firstGrading = g;
      }
    }

    if (allMaxed) maxedCases.push(caseId);

    if (firstGrading) {
      for (let idx = 0; idx < firstGrading.assertion_results.length; idx += 1) {
        let allPassed = runs.length > 0;
        for (const run of runs) {
          for (const snap of run.trialSnapshots) {
            const g = snap.caseGradings[caseId];
            if (!g?.assertion_results[idx]?.passed) {
              allPassed = false;
            }
          }
        }
        if (allPassed) {
          passedAssertions.push({
            case_id: caseId,
            index: idx,
            text: firstGrading.assertion_results[idx]!.text,
          });
        }
      }
    }
  }

  return {
    all_conditions_maxed_cases: maxedCases,
    all_conditions_passed_assertions: passedAssertions,
    uninformative: sortedCases.length > 0 && maxedCases.length === sortedCases.length,
  };
}

function diffNullable(a: number | null, b: number | null): number | null {
  return a === null || b === null ? null : a - b;
}

function sanitizeSlug(value: string): string {
  return value.replace(/[^A-Za-z0-9_.-]+/g, "-").replace(/^-+|-+$/g, "") || "condition";
}

function sanitizeCaseId(id: string): string {
  return id.replace(/[^a-zA-Z0-9._-]+/g, "-");
}

async function readJsonQuietly<T>(filePath: string): Promise<T | null> {
  try {
    await stat(filePath);
    return JSON.parse(await readFile(filePath, "utf8")) as T;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
