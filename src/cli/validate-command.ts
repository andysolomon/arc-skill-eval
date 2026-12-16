import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { EvalsJsonValidationError, readEvalsJson } from "../evals/loader.js";
import { CliCommandError } from "./types.js";

const SKIP_DIRECTORIES = new Set(["node_modules", ".git", "evals-runs"]);

export interface ValidateIssue {
  message: string;
  evalId?: string;
  assertionId?: string;
}

export interface ValidateSuiteReport {
  file: string;
  status: "ok" | "invalid";
  skillName?: string;
  caseCount?: number;
  issues?: ValidateIssue[];
}

export interface ValidateCommandResult {
  input: string;
  summary: {
    suiteCount: number;
    okCount: number;
    invalidCount: number;
  };
  suites: ValidateSuiteReport[];
}

/**
 * Load every `evals.json` under `input` with the suite loader `run` uses.
 * Does not start a model.
 */
export async function validateCommand(options: { input: string }): Promise<ValidateCommandResult> {
  const input = path.resolve(options.input);
  const stats = await lstat(input).catch(() => null);
  if (!stats) {
    throw new CliCommandError(`No such file or directory: ${input}`);
  }

  const files = stats.isDirectory() ? await findEvalsJsonFiles(input) : [input];
  files.sort();
  const suites = await Promise.all(files.map((file) => inspectSuite(file)));
  const invalidCount = suites.filter((suite) => suite.status === "invalid").length;

  return {
    input,
    summary: {
      suiteCount: suites.length,
      okCount: suites.length - invalidCount,
      invalidCount,
    },
    suites,
  };
}

export function renderValidateText(result: ValidateCommandResult): string {
  if (result.summary.suiteCount === 0) {
    return `No evals.json files found under ${result.input}.\n`;
  }

  const lines: string[] = [];
  for (const suite of result.suites) {
    if (suite.status === "ok") {
      const name = suite.skillName ? `  ${suite.skillName}` : "";
      lines.push(`ok  ${suite.file}${name}  ${suite.caseCount ?? 0} cases`);
      continue;
    }

    lines.push(`invalid  ${suite.file}${suite.skillName ? `  ${suite.skillName}` : ""}`);
    for (const issue of suite.issues ?? []) {
      const where = [
        issue.evalId !== undefined ? `eval ${issue.evalId}` : undefined,
        issue.assertionId !== undefined ? `assertion ${issue.assertionId}` : undefined,
      ].filter((part) => part !== undefined);
      lines.push(`  ${where.length > 0 ? `${where.join(", ")}: ` : ""}${issue.message}`);
    }
  }

  lines.push("");
  lines.push(`${result.summary.okCount} ok, ${result.summary.invalidCount} invalid.`);
  return `${lines.join("\n")}\n`;
}

async function inspectSuite(file: string): Promise<ValidateSuiteReport> {
  try {
    const loaded = await readEvalsJson(file);
    return {
      file,
      status: "ok",
      skillName: loaded.skill_name,
      caseCount: loaded.evals.length,
    };
  } catch (error) {
    if (!(error instanceof EvalsJsonValidationError)) throw error;
    const raw = await readJsonValue(file);
    return {
      file,
      status: "invalid",
      skillName: skillNameFrom(raw),
      issues: error.issues.map((issue) => describeIssue(raw, issue)),
    };
  }
}

async function findEvalsJsonFiles(root: string): Promise<string[]> {
  const found: string[] = [];
  await walk(root, found);
  return found;
}

async function walk(dir: string, found: string[]): Promise<void> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRECTORIES.has(entry.name)) continue;
      await walk(fullPath, found);
      continue;
    }
    if (entry.isFile() && entry.name === "evals.json") {
      found.push(fullPath);
    }
  }
}

async function readJsonValue(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as unknown;
  } catch {
    return undefined;
  }
}

function skillNameFrom(raw: unknown): string | undefined {
  if (!isRecord(raw) || typeof raw.skill_name !== "string") return undefined;
  return raw.skill_name;
}

const EVAL_INDEX = /evals\[(\d+)\]/;
const ASSERTION_INDEX = /assertions\[(\d+)\]/;

function describeIssue(raw: unknown, issue: string): ValidateIssue {
  const evals = isRecord(raw) && Array.isArray(raw.evals) ? raw.evals : undefined;
  const evalIndex = EVAL_INDEX.exec(issue);
  const evalCase = evalIndex && evals ? evals[Number(evalIndex[1])] : undefined;
  const evalId = caseId(evalCase);
  const assertions = isRecord(evalCase) && Array.isArray(evalCase.assertions) ? evalCase.assertions : undefined;
  const assertionIndex = ASSERTION_INDEX.exec(issue);
  const assertion = assertionIndex && assertions ? assertions[Number(assertionIndex[1])] : undefined;
  const assertionId = isRecord(assertion) && typeof assertion.id === "string" && assertion.id.length > 0
    ? assertion.id
    : undefined;
  const observed = observedAssertion(assertion);
  return {
    message: observed ? `${issue} (${observed})` : issue,
    ...(evalId !== undefined ? { evalId } : {}),
    ...(assertionId !== undefined ? { assertionId } : {}),
  };
}

function caseId(evalCase: unknown): string | undefined {
  if (!isRecord(evalCase)) return undefined;
  if (typeof evalCase.id === "string" && evalCase.id.length > 0) return evalCase.id;
  if (typeof evalCase.id === "number") return String(evalCase.id);
  return undefined;
}

function observedAssertion(assertion: unknown): string | undefined {
  if (!isRecord(assertion)) return undefined;
  const parts: string[] = [];
  if (typeof assertion.kind === "string") parts.push(`kind ${JSON.stringify(assertion.kind)}`);
  if (typeof assertion.method === "string") parts.push(`method ${JSON.stringify(assertion.method)}`);
  if (typeof assertion.type === "string") parts.push(`type ${JSON.stringify(assertion.type)}`);
  return parts.length > 0 ? parts.join(", ") : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
