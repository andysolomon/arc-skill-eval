import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import type { EvalTrace } from "../traces/types.js";
import type { CaseRunArtifacts } from "./case-pipeline.js";
import type { SkillFileUsageReport } from "./types.js";

const IGNORED_TOP_LEVEL_DIRS = new Set(["evals", "evals-runs", "node_modules"]);
const READ_TOOL_NAMES = new Set(["read", "read_file", "view", "cat", "open_file"]);

/**
 * Compute per-file opened-vs-available usage for a skill across all cases in a run.
 * Excludes `evals/`, `evals-runs/`, `node_modules/`, and dot-prefixed entries from `available`.
 */
export async function computeSkillFileUsage(options: {
  skillDir: string;
  skillName: string;
  cases: CaseRunArtifacts[];
}): Promise<SkillFileUsageReport> {
  const skillRoot = path.resolve(options.skillDir);
  const available = await listAvailableSkillFiles(skillRoot);
  const availableSet = new Set(available);
  const skillFolderName = path.basename(skillRoot);

  const counts = new Map<string, { openCount: number; caseIds: Set<string> }>();

  for (const caseRun of options.cases) {
    const tracePath = caseRun.variants?.with_skill?.tracePath ?? caseRun.tracePath;
    const trace = await readTraceQuietly(tracePath);
    if (!trace) continue;

    const candidatePaths = extractReadPathsFromTrace(trace);
    for (const rawPath of candidatePaths) {
      const matched = matchSkillRelativePath(rawPath, {
        skillRoot,
        skillFolderName,
        skillName: options.skillName,
        available,
        availableSet,
      });
      if (!matched) continue;
      const entry = counts.get(matched) ?? { openCount: 0, caseIds: new Set<string>() };
      entry.openCount += 1;
      entry.caseIds.add(caseRun.caseId);
      counts.set(matched, entry);
    }
  }

  const opened = Array.from(counts.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([filePath, stat]) => ({
      path: filePath,
      open_count: stat.openCount,
      case_ids: Array.from(stat.caseIds).sort(),
    }));

  const openedSet = new Set(opened.map((row) => row.path));
  const never_opened = available.filter((filePath) => !openedSet.has(filePath));

  return { available, opened, never_opened };
}

async function listAvailableSkillFiles(skillRoot: string): Promise<string[]> {
  const found: string[] = [];

  async function walk(currentDir: string, depth: number): Promise<void> {
    let entries;
    try {
      entries = await readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      if (depth === 0 && entry.isDirectory() && IGNORED_TOP_LEVEL_DIRS.has(entry.name)) continue;
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        const rel = path.relative(skillRoot, fullPath).split(path.sep).join("/");
        found.push(rel);
      }
    }
  }

  await walk(skillRoot, 0);
  found.sort();
  return found;
}

async function readTraceQuietly(tracePath: string): Promise<EvalTrace | null> {
  try {
    return JSON.parse(await readFile(tracePath, "utf8")) as EvalTrace;
  } catch {
    return null;
  }
}

function extractReadPathsFromTrace(trace: EvalTrace): string[] {
  const paths: string[] = [];
  const seenToolCallIds = new Set<string>();

  for (const read of trace.observations?.skillReads ?? []) {
    if (read.absolutePath) paths.push(read.absolutePath);
    else if (read.path) paths.push(read.path);
    if (read.toolCallId) seenToolCallIds.add(read.toolCallId);
  }

  for (const call of trace.observations?.toolCalls ?? []) {
    if (call.toolCallId && seenToolCallIds.has(call.toolCallId)) continue;
    if (!READ_TOOL_NAMES.has(call.toolName.toLowerCase())) continue;
    const extracted = extractPathFromInputSummary(call.inputSummary);
    if (extracted) paths.push(extracted);
  }

  return paths;
}

function extractPathFromInputSummary(summary: string | undefined): string | null {
  if (!summary) return null;
  const trimmed = summary.trim();
  if (trimmed.length === 0) return null;

  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      for (const key of ["file_path", "path", "target_file", "filePath"]) {
        if (typeof parsed[key] === "string" && parsed[key].trim().length > 0) {
          return parsed[key].trim();
        }
      }
    } catch {
      // Fall through to raw string parsing.
    }
  }

  return trimmed;
}

function matchSkillRelativePath(
  rawPath: string,
  context: {
    skillRoot: string;
    skillFolderName: string;
    skillName: string;
    available: string[];
    availableSet: Set<string>;
  },
): string | null {
  const normalized = rawPath.replaceAll("\\", "/");
  const skillRootPosix = context.skillRoot.replaceAll("\\", "/").replace(/\/+$/u, "");

  // 1. Direct match under source skillRoot.
  if (normalized.startsWith(`${skillRootPosix}/`)) {
    const rel = normalized.slice(skillRootPosix.length + 1);
    if (context.availableSet.has(rel)) return rel;
  }

  // 2. Match under staged or harness-copied skill folder (`.../<skillFolderName>/<rel>` or `.../<skillName>/<rel>`).
  const folderNames = Array.from(new Set([context.skillFolderName, context.skillName].filter(Boolean)));
  for (const folder of folderNames) {
    const marker = `/${folder}/`;
    const idx = normalized.lastIndexOf(marker);
    if (idx >= 0) {
      const rel = normalized.slice(idx + marker.length);
      if (context.availableSet.has(rel)) return rel;
    }
    if (normalized.startsWith(`${folder}/`)) {
      const rel = normalized.slice(folder.length + 1);
      if (context.availableSet.has(rel)) return rel;
    }
  }

  return null;
}
