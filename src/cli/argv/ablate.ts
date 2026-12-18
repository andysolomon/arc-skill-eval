import { SANDBOX_MODE_VALUES, type ModelSelection, type SandboxMode } from "../../contracts/types.js";
import { CLI_RUNTIME_IDS, isCliRuntimeId } from "../../runtime/registry.js";
import { CliUsageError } from "../types.js";
import { isSandboxMode, parseModelSelectionFlag, readFlagValue } from "./shared.js";

export function parseAblateCommandArgs(args: string[]) {
  const caseIds: string[] = [];
  let skillDir: string | undefined;
  let configPath: string | undefined;
  let outputDir: string | undefined;
  let agentDir: string | undefined;
  let model: ModelSelection | undefined;
  let judgeModel: ModelSelection | undefined;
  let runtime: string | undefined;
  let replayFixture: string | undefined;
  let sandbox: SandboxMode | undefined;
  let forceSandbox = false;
  let keepWorkspace = false;
  let trials: number | undefined;
  let concurrency: number | undefined;
  let caseTimeoutMs: number | undefined;
  let json = false;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;

    if (arg === "--json") {
      json = true;
      continue;
    }

    if (arg === "--config" || arg.startsWith("--config=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      configPath = parsed.value;
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg === "--output-dir" || arg.startsWith("--output-dir=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      outputDir = parsed.value;
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg === "--agent-dir" || arg.startsWith("--agent-dir=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      agentDir = parsed.value;
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg === "--case" || arg.startsWith("--case=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      caseIds.push(parsed.value);
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg === "--model" || arg.startsWith("--model=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      model = parseModelSelectionFlag("--model", parsed.value);
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg === "--judge-model" || arg.startsWith("--judge-model=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      judgeModel = parseModelSelectionFlag("--judge-model", parsed.value);
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg === "--runtime" || arg.startsWith("--runtime=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      if (!isCliRuntimeId(parsed.value)) {
        throw new CliUsageError(`Invalid --runtime: ${parsed.value}. Expected one of: ${CLI_RUNTIME_IDS.join(", ")}.`);
      }
      runtime = parsed.value;
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg === "--replay-fixture" || arg.startsWith("--replay-fixture=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      replayFixture = parsed.value;
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg === "--sandbox" || arg.startsWith("--sandbox=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      if (!isSandboxMode(parsed.value)) {
        throw new CliUsageError(`Invalid --sandbox: ${parsed.value}. Expected ${SANDBOX_MODE_VALUES.join(" or ")}.`);
      }
      sandbox = parsed.value;
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg === "--force-sandbox") {
      forceSandbox = true;
      continue;
    }

    if (arg === "--keep-workspace") {
      keepWorkspace = true;
      continue;
    }

    if (arg === "--trials" || arg.startsWith("--trials=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      const value = Number(parsed.value);
      if (!Number.isInteger(value) || value < 1) {
        throw new CliUsageError(`Invalid --trials: ${parsed.value}. Expected a positive whole number of runs per condition.`);
      }
      trials = value;
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg === "--concurrency" || arg.startsWith("--concurrency=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      const value = Number(parsed.value);
      if (!Number.isInteger(value) || value < 1) {
        throw new CliUsageError(`Invalid --concurrency: ${parsed.value}. Expected a positive whole number.`);
      }
      concurrency = value;
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg === "--case-timeout" || arg.startsWith("--case-timeout=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      const seconds = Number(parsed.value);
      if (!Number.isFinite(seconds) || seconds <= 0) {
        throw new CliUsageError(`Invalid --case-timeout: ${parsed.value}. Expected a positive number of seconds.`);
      }
      caseTimeoutMs = Math.round(seconds * 1000);
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg.startsWith("-")) {
      throw new CliUsageError(`Unknown flag: ${arg}.`);
    }

    if (skillDir !== undefined) {
      throw new CliUsageError("Only one <skill-dir> positional argument is allowed.");
    }

    skillDir = arg;
  }

  if (!skillDir) throw new CliUsageError("Missing required <skill-dir> argument.");
  if (!configPath) throw new CliUsageError("Missing required --config <ablation.json> flag.");
  if (runtime === "replay" && !replayFixture) {
    throw new CliUsageError("--runtime replay requires --replay-fixture <path>.");
  }
  if (replayFixture && runtime !== "replay") {
    throw new CliUsageError("--replay-fixture can only be used with --runtime replay.");
  }
  if (forceSandbox && sandbox === undefined) {
    throw new CliUsageError("--force-sandbox requires --sandbox <none|just-bash>.");
  }

  return {
    skillDir,
    configPath,
    outputDir,
    agentDir,
    caseIds,
    model,
    judgeModel,
    runtime,
    replayFixture,
    sandbox,
    forceSandbox,
    keepWorkspace,
    trials,
    concurrency,
    caseTimeoutMs,
    json,
  };
}
