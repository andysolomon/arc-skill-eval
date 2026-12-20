import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * The one rule for whether a case passed. The CLI's counts and exit code, the
 * live run, and a run reopened in the TUI or the web all use it, so they agree.
 */
export interface CaseGradeSummary {
  passed?: number;
  failed?: number;
  total?: number;
}

export type CaseVerdict = "pass" | "partial" | "fail";

/** Written into a case's folder when its run throws, so a reopened run still shows the case as failed. */
export const CASE_ERROR_FILE = "error.json";

export interface CaseErrorJson {
  case_id: string;
  message: string;
}

function hardFailures(summary: CaseGradeSummary): number {
  return summary.failed ?? (summary.total ?? 0) - (summary.passed ?? 0);
}

/** A case passes when it checked at least one assertion and no hard assertion missed. A soft miss does not fail it. */
export function casePassed(summary: CaseGradeSummary | null | undefined): boolean {
  if (!summary) return false;
  return (summary.total ?? 0) > 0 && hardFailures(summary) === 0;
}

export function caseVerdict(summary: CaseGradeSummary | null | undefined): CaseVerdict {
  if (casePassed(summary)) return "pass";
  return summary && (summary.passed ?? 0) > 0 && hardFailures(summary) > 0 ? "partial" : "fail";
}

export function caseDirName(caseId: string | number): string {
  return `eval-${String(caseId).replace(/[^A-Za-z0-9_.-]/g, "-")}`;
}

export async function writeCaseError(outputDir: string, caseId: string, message: string): Promise<void> {
  const dir = path.join(outputDir, caseDirName(caseId));
  await mkdir(dir, { recursive: true });
  const record: CaseErrorJson = { case_id: caseId, message };
  await writeFile(path.join(dir, CASE_ERROR_FILE), `${JSON.stringify(record, null, 2)}\n`);
}
