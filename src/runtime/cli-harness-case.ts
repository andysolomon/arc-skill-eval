import path from "node:path";

import { Data, Effect } from "effect";

import type { ModelSelection } from "../contracts/types.js";
import { releaseQuietly, runScopedHandoff } from "../effect/scope.js";
import { runProcessPromise } from "../effect/process.js";
import { buildRequestedContextManifest } from "../pi/sdk-context-resources.js";
import { runtimeSkillToFiles } from "../pi/sdk-eval-case.js";
import { summarizeExternalCalls, toSkillReadTelemetry } from "../pi/telemetry-helpers.js";
import type {
  PiSdkExecutionCase,
  PiSessionTelemetryExternalCall,
  PiSessionTelemetryFileTouch,
  PiSessionTelemetrySkillRead,
  PiSessionTelemetryToolCall,
} from "../pi/types.js";
import type { EvalTraceRuntime } from "../traces/types.js";
import { assertCliHarnessSandboxSupported, buildCliHarnessFailureMessage, harnessUsageModel } from "./cli-harness.js";
import { buildCliProcessForensics } from "./cli-redact.js";
import type { RuntimeCaseOptions, RuntimeCaseResult } from "./types.js";

export interface CliInvocationOptions {
  cwd: string;
  argv: string[];
  env: NodeJS.ProcessEnv;
  prompt: string;
  signal?: AbortSignal;
}

export interface CliInvocationResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
}

export type CliInvoker = (options: CliInvocationOptions) => Promise<CliInvocationResult>;

/**
 * A tool call as the harness reported it. `inputSummary` is cut short for the
 * trace, so commands and file paths are read from `input`, which is not saved.
 */
export interface HarnessToolCall extends PiSessionTelemetryToolCall {
  input?: unknown;
}

export interface ParsedHarnessOutput {
  assistantText: string;
  messages: unknown[];
  events: unknown[];
  toolCalls: HarnessToolCall[];
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd?: number;
  parseErrors: string[];
  sessionId: string;
}

export interface StageHarnessSkillsOptions {
  workspaceDir: string;
  targetSkill?: { name: string; skillDir: string };
  attachSkill: boolean;
  extraSkillPaths: string[];
}

export interface CliHarnessSpec {
  id: EvalTraceRuntime;
  label: string;
  sessionPrefix: string;
  buildArgv(workspaceDir: string, prompt: string, model: ModelSelection | null): string[];
  parse(stdout: string, fallbackSessionId: string): ParsedHarnessOutput;
  stageSkills(options: StageHarnessSkillsOptions): Promise<string[]>;
  cleanupStagedSkills(stagedPaths: string[]): Promise<void>;
  failOnUnparseableOutput: boolean;
}

/** The harness CLI exited non-zero. */
export class CliHarnessExitError extends Data.TaggedError("CliHarnessExitError")<{
  readonly label: string;
  readonly caseId: string;
  readonly exitCode: number;
  readonly stderr: string;
}> {
  override get message(): string {
    return buildCliHarnessFailureMessage(this.label, this.caseId, this.exitCode, this.stderr);
  }
}

/** The harness CLI exited zero but none of its output could be parsed. */
export class CliHarnessOutputError extends Data.TaggedError("CliHarnessOutputError")<{
  readonly label: string;
  readonly caseId: string;
  readonly unparseableLines: number;
}> {
  override get message(): string {
    return `${this.label} run failed for case ${this.caseId}: unable to parse ${this.unparseableLines} JSONL line(s).`;
  }
}

export function processInvoker(binary: string): CliInvoker {
  return (options) =>
    runProcessPromise(binary, options.argv, { cwd: options.cwd, env: options.env, signal: options.signal });
}

export async function runCliHarnessCase(
  spec: CliHarnessSpec,
  options: RuntimeCaseOptions,
  invoker: CliInvoker,
): Promise<RuntimeCaseResult> {
  assertCliHarnessSandboxSupported(spec.id, options.sandbox);

  const { value, release } = await runScopedHandoff(runCliHarnessCaseScoped(spec, options, invoker), {
    signal: options.signal,
  });

  return {
    ...value,
    cleanup: async () => {
      await release();
      return { fixture: null, environment: { agentDirRemoved: false } };
    },
  };
}

function runCliHarnessCaseScoped(spec: CliHarnessSpec, options: RuntimeCaseOptions, invoker: CliInvoker) {
  return Effect.gen(function* () {
    const startedAt = new Date();
    const workspaceRoot = path.resolve(options.workspaceDir);
    const attachSkill = options.attachSkill ?? true;
    const extraSkillPaths = options.extraSkillPaths ?? [];
    const caseId = options.case.caseId;

    const stagedPaths = yield* Effect.acquireRelease(
      Effect.promise(() =>
        spec.stageSkills({
          workspaceDir: workspaceRoot,
          targetSkill: { name: options.skill.name, skillDir: options.skill.skillDir },
          attachSkill,
          extraSkillPaths,
        }),
      ),
      (paths) => releaseQuietly(() => spec.cleanupStagedSkills(paths)),
    );
    const stagedSkillPaths = stagedPaths
      .map((stagedPath) => path.relative(workspaceRoot, stagedPath).split(path.sep).join("/"))
      .filter((rel) => rel.length > 0 && !rel.startsWith(".."));

    const invocation = yield* Effect.promise((signal) =>
      invoker({
        cwd: workspaceRoot,
        argv: spec.buildArgv(workspaceRoot, options.case.prompt, options.model ?? null),
        env: { ...process.env, ...(options.workspaceEnv ?? {}) },
        prompt: options.case.prompt,
        signal,
      }),
    );

    const finishedAt = new Date();
    const parsed = spec.parse(invocation.stdout, `${spec.sessionPrefix}-${caseId}`);
    const exitCode = invocation.exitCode ?? 1;
    const modelSelection = options.model ?? null;

    if (exitCode !== 0) {
      return yield* new CliHarnessExitError({ label: spec.label, caseId, exitCode, stderr: invocation.stderr });
    }
    if (spec.failOnUnparseableOutput && parsed.parseErrors.length > 0 && !parsed.assistantText.trim()) {
      return yield* new CliHarnessOutputError({ label: spec.label, caseId, unparseableLines: parsed.parseErrors.length });
    }

    const result: Omit<RuntimeCaseResult, "cleanup"> = {
      source: options.source,
      skill: {
        name: options.skill.name,
        relativeSkillDir: options.skill.relativeSkillDir,
        profile: "repo-mutation",
        targetTier: 1,
      },
      caseDefinition: toCompatibilityExecutionCase(options),
      workspaceDir: workspaceRoot,
      agentDir: options.agentDir ?? "",
      sessionDir: "",
      fixture: null,
      model: modelSelection,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: finishedAt.getTime() - startedAt.getTime(),
      session: {
        sessionId: parsed.sessionId,
        sessionFile: "",
        assistantText: parsed.assistantText,
        messages: [{ role: "user", content: options.case.prompt }, ...parsed.messages],
        events: [
          ...parsed.events,
          buildCliProcessForensics(`${spec.id}-process`, exitCode, invocation.stderr, parsed.parseErrors),
        ],
      },
      usage: {
        model: harnessUsageModel(modelSelection),
        thinkingLevel: null,
        inputTokens: parsed.inputTokens,
        outputTokens: parsed.outputTokens,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        totalTokens: parsed.inputTokens + parsed.outputTokens,
        estimatedCostUsd: parsed.estimatedCostUsd ?? 0,
        contextWindowTokens: null,
        contextWindowUsedPercent: null,
      },
      contextManifest: buildRequestedContextManifest({
        skillFiles: runtimeSkillToFiles(options.skill),
        agentDir: options.agentDir ?? "",
        attachSkill,
        extraSkillPaths,
        contextMode: options.contextMode ?? "isolated",
      }),
      telemetry: deriveCliHarnessTelemetry(workspaceRoot, parsed.toolCalls),
      stagedSkillPaths,
    };
    return result;
  });
}

function toCompatibilityExecutionCase(options: RuntimeCaseOptions): PiSdkExecutionCase {
  return {
    kind: "execution",
    lane: "execution-deterministic",
    caseId: options.case.caseId,
    prompt: options.case.prompt,
    skillName: options.case.skillName,
    contractModel: undefined,
    definition: {
      id: options.case.caseId,
      prompt: options.case.prompt,
      fixture: undefined,
    },
  };
}

const SHELL_TOOLS = new Set(["bash", "shell", "command_execution", "run_terminal_cmd", "exec_command"]);
const READ_TOOLS = new Set(["read", "read_file", "view", "cat", "open_file"]);
const WRITE_TOOLS = new Set(["write", "write_file", "create", "create_file"]);
const EDIT_TOOLS = new Set(["edit", "edit_file", "str_replace", "multiedit", "apply_patch"]);

function deriveCliHarnessTelemetry(workspaceRoot: string, toolCalls: HarnessToolCall[]) {
  const bashCommands: string[] = [];
  const skillReads: PiSessionTelemetrySkillRead[] = [];
  const touchedFiles: PiSessionTelemetryFileTouch[] = [];
  const externalCalls: PiSessionTelemetryExternalCall[] = [];

  for (const call of toolCalls) {
    const name = call.toolName.toLowerCase();
    const parsedInput = parseToolInput(call.input);

    if (SHELL_TOOLS.has(name)) {
      const command = extractStringField(parsedInput, ["command", "cmd", "script"]) ??
        (typeof parsedInput === "string" ? parsedInput : undefined);
      if (command) {
        bashCommands.push(command);
        externalCalls.push(...summarizeExternalCalls(call.toolCallId, command));
      }
      continue;
    }

    if (READ_TOOLS.has(name)) {
      const filePath = extractStringField(parsedInput, ["file_path", "path", "target_file", "filePath"]) ??
        (typeof parsedInput === "string" ? parsedInput : undefined);
      if (filePath) {
        const skillRead = toSkillReadTelemetry(workspaceRoot, call.toolCallId, filePath);
        if (skillRead) skillReads.push(skillRead);
      }
      continue;
    }

    if (WRITE_TOOLS.has(name) || EDIT_TOOLS.has(name)) {
      const filePath = extractStringField(parsedInput, ["file_path", "path", "target_file", "filePath"]) ??
        (typeof parsedInput === "string" ? parsedInput : undefined);
      if (filePath) {
        const toolName = WRITE_TOOLS.has(name) ? "write" : "edit";
        touchedFiles.push({
          toolCallId: call.toolCallId,
          toolName,
          path: toWorkspacePath(workspaceRoot, filePath),
          absolutePath: path.resolve(workspaceRoot, filePath),
        });
      }
    }
  }

  return {
    entries: [],
    toolCalls: toolCalls.map(({ toolCallId, toolName, inputSummary }) => ({ toolCallId, toolName, inputSummary })),
    toolResults: [],
    skillReads,
    bashCommands,
    touchedFiles,
    externalCalls,
  };
}

/** Claude Code names files by absolute path; paths inside the workspace are reported relative to it. */
function toWorkspacePath(workspaceRoot: string, filePath: string): string {
  const relative = path.relative(workspaceRoot, path.resolve(workspaceRoot, filePath));
  const outside = relative === "" || relative.startsWith("..") || path.isAbsolute(relative);
  return outside ? filePath : relative.split(path.sep).join("/");
}

function parseToolInput(input: unknown): Record<string, unknown> | string | undefined {
  if (typeof input === "object" && input !== null && !Array.isArray(input)) return input as Record<string, unknown>;
  if (typeof input !== "string") return undefined;
  const trimmed = input.trim();
  if (trimmed.length === 0) return undefined;
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Fall through to raw string.
    }
  }
  return trimmed;
}

function extractStringField(
  input: Record<string, unknown> | string | undefined,
  keys: string[],
): string | undefined {
  if (!input || typeof input === "string") return undefined;
  for (const key of keys) {
    const value = input[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
  }
  return undefined;
}
