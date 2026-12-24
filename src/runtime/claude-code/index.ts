import type { ModelSelection, ThinkingLevel } from "../../contracts/types.js";
import {
  processInvoker,
  runCliHarnessCase,
  type CliHarnessSpec,
  type CliInvocationOptions,
  type CliInvocationResult,
  type CliInvoker,
} from "../cli-harness-case.js";
import type { AgentRuntime } from "../types.js";
import { parseClaudeStreamJson } from "./parse-stream-json.js";
import { cleanupStagedClaudeSkills, stageClaudeSkills } from "./staging.js";

export type ClaudeInvocationOptions = CliInvocationOptions;
export type ClaudeInvocationResult = CliInvocationResult;
export type ClaudeInvoker = CliInvoker;

export interface CreateClaudeCodeRuntimeOptions {
  invoker?: ClaudeInvoker;
}

const CLAUDE_EFFORT_LEVELS: readonly string[] = ["low", "medium", "high", "xhigh", "max"];

function claudeEffort(thinking: ThinkingLevel | undefined): string | null {
  if (thinking === undefined) return null;
  if (!CLAUDE_EFFORT_LEVELS.includes(thinking)) {
    throw new Error(
      `Claude Code has no "${thinking}" effort level. Use one of: ${CLAUDE_EFFORT_LEVELS.join(", ")}.`,
    );
  }
  return thinking;
}

export function buildClaudePrintArgv(prompt: string, model?: ModelSelection | null): string[] {
  const argv = [
    "-p",
    prompt,
    "--output-format",
    "stream-json",
    "--permission-mode",
    "bypassPermissions",
    "--dangerously-skip-permissions",
    "--no-session-persistence",
    "--verbose",
  ];

  if (model?.id) {
    argv.push("--model", model.id);
  }
  const effort = claudeEffort(model?.thinking);
  if (effort) {
    argv.push("--effort", effort);
  }

  return argv;
}

const claudeCodeHarness: CliHarnessSpec = {
  id: "claude-code",
  label: "Claude Code",
  sessionPrefix: "claude",
  buildArgv: (_workspaceDir, prompt, model) => buildClaudePrintArgv(prompt, model),
  parse: parseClaudeStreamJson,
  stageSkills: stageClaudeSkills,
  cleanupStagedSkills: cleanupStagedClaudeSkills,
  failOnUnparseableOutput: true,
};

export function createClaudeCodeRuntime(options: CreateClaudeCodeRuntimeOptions = {}): AgentRuntime {
  const invoker = options.invoker ?? processInvoker("claude");
  return {
    id: "claude-code",
    runCase: (runOptions) => runCliHarnessCase(claudeCodeHarness, runOptions, invoker),
  };
}

export const claudeCodeRuntime = createClaudeCodeRuntime();
