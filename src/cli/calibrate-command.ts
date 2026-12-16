import { readFile } from "node:fs/promises";
import path from "node:path";

import { CliCommandError } from "./types.js";

export interface CalibrateCommandOptions {
  feedbackPath: string;
  /** Number of bootstrap resamples for the 95% CI (default 1000). */
  bootstrapSamples?: number;
  /** Deterministic PRNG seed for bootstrap resampling (default 42). */
  seed?: number;
}

export interface CalibrateDisagreement {
  caseId: string;
  variant: string;
  index: number;
  text: string;
  judgePassed: boolean;
  humanPassed: boolean;
  notes?: string;
}

export interface ConfidenceInterval {
  lower: number;
  upper: number;
  level: number;
  samples: number;
}

export interface CalibrateCommandResult {
  feedbackPath: string;
  totalAssertions: number;
  labeledCount: number;
  unlabeledCount: number;
  confusion: {
    tp: number;
    fp: number;
    tn: number;
    fn: number;
  };
  /** True Positive Rate: of human-passing outputs, fraction the judge passed. */
  tpr: number | null;
  /** True Negative Rate: of human-failing outputs, fraction the judge failed. */
  tnr: number | null;
  /** Raw agreement: (tp + tn) / labeledCount. */
  agreement: number | null;
  /** Chance-corrected inter-rater agreement (Cohen's kappa). */
  kappa: number | null;
  /** Raw judge pass rate across all assertions with a judge verdict. */
  observedPassRate: number | null;
  /** Rogan-Gladen error-corrected pass rate, clamped to [0, 1]. */
  correctedPassRate: number | null;
  /** Bootstrap 95% CI around the Rogan-Gladen corrected pass rate. */
  correctedPassRateCi: ConfidenceInterval | null;
  disagreements: CalibrateDisagreement[];
  warnings: string[];
}

interface RawFeedbackFile {
  cases?: unknown;
}

interface ParsedAssertionLabel {
  caseId: string;
  variant: string;
  index: number;
  text: string;
  judgePassed: boolean;
  humanPassed: boolean | null;
  notes?: string;
}

const DEFAULT_BOOTSTRAP_SAMPLES = 1000;
const DEFAULT_SEED = 42;

export async function calibrateCommand(options: CalibrateCommandOptions): Promise<CalibrateCommandResult> {
  const feedbackPath = path.resolve(options.feedbackPath);
  const bootstrapSamples = options.bootstrapSamples ?? DEFAULT_BOOTSTRAP_SAMPLES;
  const seed = options.seed ?? DEFAULT_SEED;

  const entries = await readFeedbackAssertions(feedbackPath);
  const labeled = entries.filter((entry): entry is ParsedAssertionLabel & { humanPassed: boolean } => entry.humanPassed !== null);
  const unlabeledCount = entries.length - labeled.length;

  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  const disagreements: CalibrateDisagreement[] = [];

  for (const row of labeled) {
    if (row.judgePassed && row.humanPassed) tp += 1;
    else if (row.judgePassed && !row.humanPassed) fp += 1;
    else if (!row.judgePassed && !row.humanPassed) tn += 1;
    else fn += 1;

    if (row.judgePassed !== row.humanPassed) {
      disagreements.push({
        caseId: row.caseId,
        variant: row.variant,
        index: row.index,
        text: row.text,
        judgePassed: row.judgePassed,
        humanPassed: row.humanPassed,
        ...(row.notes ? { notes: row.notes } : {}),
      });
    }
  }

  const warnings: string[] = [];
  const totalAssertions = entries.length;
  const labeledCount = labeled.length;
  const observedPassRate = totalAssertions === 0
    ? null
    : entries.filter((entry) => entry.judgePassed).length / totalAssertions;

  if (labeledCount === 0) {
    warnings.push(
      "No assertions have a boolean `human_passed` label yet. Fill in `human_passed: true|false` in feedback.json and re-run `calibrate`.",
    );
    return {
      feedbackPath,
      totalAssertions,
      labeledCount,
      unlabeledCount,
      confusion: { tp, fp, tn, fn },
      tpr: null,
      tnr: null,
      agreement: null,
      kappa: null,
      observedPassRate,
      correctedPassRate: null,
      correctedPassRateCi: null,
      disagreements,
      warnings,
    };
  }

  const tpr = tp + fn > 0 ? tp / (tp + fn) : null;
  const tnr = tn + fp > 0 ? tn / (tn + fp) : null;
  const agreement = (tp + tn) / labeledCount;
  const kappa = computeCohenKappa({ tp, fp, tn, fn });

  if (tpr === null) {
    warnings.push("No human-passing labels (`human_passed: true`) were found, so TPR and Rogan-Gladen correction cannot be computed.");
  }
  if (tnr === null) {
    warnings.push("No human-failing labels (`human_passed: false`) were found, so TNR and Rogan-Gladen correction cannot be computed.");
  }

  let correctedPassRate: number | null = null;
  let correctedPassRateCi: ConfidenceInterval | null = null;

  if (tpr !== null && tnr !== null && observedPassRate !== null) {
    const denom = tpr + tnr - 1;
    if (denom <= 0) {
      warnings.push(
        `Judge alignment is not above chance (TPR + TNR = ${(tpr + tnr).toFixed(3)} <= 1), so Rogan-Gladen correction is undefined. Refine the judge prompt before trusting pass rates.`,
      );
    } else {
      correctedPassRate = clamp01((observedPassRate + tnr - 1) / denom);
      correctedPassRateCi = bootstrapCorrectedPassRateCi({
        labeled,
        allJudgeVerdicts: entries.map((e) => e.judgePassed),
        samples: bootstrapSamples,
        seed,
      });
    }
  }

  return {
    feedbackPath,
    totalAssertions,
    labeledCount,
    unlabeledCount,
    confusion: { tp, fp, tn, fn },
    tpr,
    tnr,
    agreement,
    kappa,
    observedPassRate,
    correctedPassRate,
    correctedPassRateCi,
    disagreements,
    warnings,
  };
}

export function renderCalibrateReport(result: CalibrateCommandResult): string {
  const pct = (value: number | null): string => (value === null ? "n/a" : `${(value * 100).toFixed(1)}%`);
  const num = (value: number | null): string => (value === null ? "n/a" : value.toFixed(3));
  const ci = result.correctedPassRateCi
    ? ` (95% CI: ${pct(result.correctedPassRateCi.lower)} – ${pct(result.correctedPassRateCi.upper)}, n=${result.correctedPassRateCi.samples})`
    : "";

  const lines: string[] = [
    "# Judge Calibration",
    "",
    `Feedback: ${result.feedbackPath}`,
    `Labeled assertions: ${result.labeledCount} / ${result.totalAssertions} (${result.unlabeledCount} unlabeled)`,
    "",
    "## Metrics",
    `- Confusion matrix: TP=${result.confusion.tp}, FP=${result.confusion.fp}, TN=${result.confusion.tn}, FN=${result.confusion.fn}`,
    `- True Positive Rate (TPR): ${pct(result.tpr)}`,
    `- True Negative Rate (TNR): ${pct(result.tnr)}`,
    `- Raw agreement: ${pct(result.agreement)}`,
    `- Cohen's kappa: ${num(result.kappa)}`,
    `- Observed judge pass rate: ${pct(result.observedPassRate)}`,
    `- Rogan-Gladen corrected pass rate: ${pct(result.correctedPassRate)}${ci}`,
  ];

  if (result.warnings.length > 0) {
    lines.push("", "## Warnings");
    for (const warning of result.warnings) {
      lines.push(`- ${warning}`);
    }
  }

  if (result.disagreements.length > 0) {
    lines.push("", `## Disagreements (${result.disagreements.length})`);
    for (const item of result.disagreements.slice(0, 25)) {
      const kind = item.judgePassed ? "false-pass" : "false-fail";
      const note = item.notes ? ` — ${item.notes}` : "";
      lines.push(`- [${kind}] ${item.caseId} (${item.variant}) #${item.index + 1}: ${item.text}${note}`);
    }
    if (result.disagreements.length > 25) {
      lines.push(`- … (${result.disagreements.length - 25} more)`);
    }
  }

  lines.push("");
  return lines.join("\n");
}

function computeCohenKappa(c: { tp: number; fp: number; tn: number; fn: number }): number {
  const n = c.tp + c.fp + c.tn + c.fn;
  if (n === 0) return 0;
  const po = (c.tp + c.tn) / n;
  const pe = ((c.tp + c.fp) * (c.tp + c.fn) + (c.tn + c.fn) * (c.tn + c.fp)) / (n * n);
  if (pe >= 1) return po === 1 ? 1 : 0;
  return (po - pe) / (1 - pe);
}

function bootstrapCorrectedPassRateCi(options: {
  labeled: Array<{ judgePassed: boolean; humanPassed: boolean }>;
  allJudgeVerdicts: boolean[];
  samples: number;
  seed: number;
}): ConfidenceInterval | null {
  const rand = mulberry32(options.seed);
  const estimates: number[] = [];
  const labeledCount = options.labeled.length;
  const totalCount = options.allJudgeVerdicts.length;

  for (let s = 0; s < options.samples; s += 1) {
    let tp = 0;
    let fp = 0;
    let tn = 0;
    let fn = 0;
    for (let i = 0; i < labeledCount; i += 1) {
      const sample = options.labeled[Math.floor(rand() * labeledCount)]!;
      if (sample.judgePassed && sample.humanPassed) tp += 1;
      else if (sample.judgePassed && !sample.humanPassed) fp += 1;
      else if (!sample.judgePassed && !sample.humanPassed) tn += 1;
      else fn += 1;
    }
    if (tp + fn === 0 || tn + fp === 0) continue;
    const tpr = tp / (tp + fn);
    const tnr = tn / (tn + fp);
    const denom = tpr + tnr - 1;
    if (denom <= 0) continue;

    let passed = 0;
    for (let i = 0; i < totalCount; i += 1) {
      if (options.allJudgeVerdicts[Math.floor(rand() * totalCount)]) passed += 1;
    }
    const pObs = passed / totalCount;
    estimates.push(clamp01((pObs + tnr - 1) / denom));
  }

  if (estimates.length === 0) return null;
  estimates.sort((a, b) => a - b);
  const lowerIndex = Math.floor(0.025 * (estimates.length - 1));
  const upperIndex = Math.ceil(0.975 * (estimates.length - 1));
  return {
    lower: estimates[lowerIndex]!,
    upper: estimates[upperIndex]!,
    level: 0.95,
    samples: estimates.length,
  };
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(value: number): number {
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

async function readFeedbackAssertions(feedbackPath: string): Promise<ParsedAssertionLabel[]> {
  let raw: string;
  try {
    raw = await readFile(feedbackPath, "utf8");
  } catch (error) {
    throw new CliCommandError(`Could not read feedback file at ${feedbackPath}: ${error instanceof Error ? error.message : String(error)}`);
  }

  let parsed: RawFeedbackFile;
  try {
    parsed = JSON.parse(raw) as RawFeedbackFile;
  } catch (error) {
    throw new CliCommandError(`Invalid JSON in feedback file ${feedbackPath}: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (!isRecord(parsed) || !Array.isArray(parsed.cases)) {
    throw new CliCommandError(`Feedback file ${feedbackPath} must be a JSON object with a \`cases\` array.`);
  }

  const rows: ParsedAssertionLabel[] = [];
  for (let i = 0; i < parsed.cases.length; i += 1) {
    const item = parsed.cases[i];
    if (!isRecord(item) || typeof item.case_id !== "string" || item.case_id.length === 0) {
      throw new CliCommandError(`Feedback file cases[${i}] must include a non-empty \`case_id\`.`);
    }
    const variants = Array.isArray(item.variants) ? item.variants : [];
    for (const variant of variants) {
      if (!isRecord(variant)) continue;
      const variantName = typeof variant.name === "string" && variant.name.length > 0 ? variant.name : "run";
      const assertions = Array.isArray(variant.assertions) ? variant.assertions : [];
      for (let j = 0; j < assertions.length; j += 1) {
        const entry = assertions[j];
        if (!isRecord(entry) || typeof entry.judge_passed !== "boolean") continue;
        const humanPassed = typeof entry.human_passed === "boolean" ? entry.human_passed : null;
        rows.push({
          caseId: item.case_id,
          variant: variantName,
          index: typeof entry.index === "number" ? entry.index : j,
          text: typeof entry.text === "string" ? entry.text : `assertion ${j + 1}`,
          judgePassed: entry.judge_passed,
          humanPassed,
          ...(typeof entry.notes === "string" && entry.notes.trim().length > 0 ? { notes: entry.notes.trim() } : {}),
        });
      }
    }
  }

  return rows;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
