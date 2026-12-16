import { SANDBOX_MODE_VALUES, type ModelSelection, type SandboxMode } from "../../contracts/types.js";
import { CLI_RUNTIME_IDS, isCliRuntimeId } from "../../runtime/registry.js";
import { CliUsageError } from "../types.js";
import { isSandboxMode, parseModelSelectionFlag, readFlagValue } from "./shared.js";

export function parseRunCommandArgs(args: string[]) {
  const skillNames: string[] = [];
  const caseIds: string[] = [];
  let input: string | undefined;
  let json = false;
  let compare = false;
  let strict = false;
  let stamp = false;
  let laminar = false;
  let outputDir: string | undefined;
  let iteration: string | undefined;
  let agentDir: string | undefined;
  const extraSkillPaths: string[] = [];
  let contextMode: "isolated" | "ambient" | undefined;
  let sandbox: SandboxMode | undefined;
  let forceSandbox = false;
  let keepWorkspace = false;
  let model: ModelSelection | undefined;
  let judgeModel: ModelSelection | undefined;
  let runtime: string | undefined;
  let replayFixture: string | undefined;
  let caseTimeoutMs: number | undefined;
  let concurrency: number | undefined;
  let trials: number | undefined;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;

    if (arg === "--json") {
      json = true;
      continue;
    }

    if (arg === "--compare") {
      compare = true;
      continue;
    }

    if (arg === "--strict") {
      strict = true;
      continue;
    }

    if (arg === "--stamp") {
      stamp = true;
      continue;
    }

    if (arg === "--laminar") {
      laminar = true;
      continue;
    }

    if (arg === "--skill" || arg.startsWith("--skill=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      skillNames.push(parsed.value);
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg === "--case" || arg.startsWith("--case=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      caseIds.push(parsed.value);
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

    if (arg === "--extra-skill" || arg.startsWith("--extra-skill=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      extraSkillPaths.push(parsed.value);
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg === "--context-mode" || arg.startsWith("--context-mode=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      if (parsed.value !== "isolated" && parsed.value !== "ambient") {
        throw new CliUsageError(`Invalid --context-mode: ${parsed.value}. Expected isolated or ambient.`);
      }
      contextMode = parsed.value;
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg === "--sandbox" || arg.startsWith("--sandbox=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      if (!isSandboxMode(parsed.value)) {
        throw new CliUsageError(
          `Invalid --sandbox: ${parsed.value}. Expected ${SANDBOX_MODE_VALUES.join(" or ")}.`,
        );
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

    if (arg === "--iteration" || arg.startsWith("--iteration=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      iteration = parsed.value;
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg === "--runtime" || arg.startsWith("--runtime=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      if (!isCliRuntimeId(parsed.value)) {
        throw new CliUsageError(
          `Invalid --runtime: ${parsed.value}. Expected one of: ${CLI_RUNTIME_IDS.join(", ")}.`,
        );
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

    if (arg === "--concurrency" || arg.startsWith("--concurrency=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      const value = Number(parsed.value);
      if (!Number.isInteger(value) || value < 1) {
        throw new CliUsageError(`Invalid --concurrency: ${parsed.value}. Expected a positive whole number of cases.`);
      }
      concurrency = value;
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg === "--trials" || arg.startsWith("--trials=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      const value = Number(parsed.value);
      if (!Number.isInteger(value) || value < 1) {
        throw new CliUsageError(`Invalid --trials: ${parsed.value}. Expected a positive whole number of runs per case.`);
      }
      trials = value;
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg.startsWith("-")) {
      throw new CliUsageError(`Unknown flag: ${arg}.`);
    }

    if (input !== undefined) {
      throw new CliUsageError("Only one <skill-dir-or-repo> positional argument is allowed.");
    }

    input = arg;
  }

  if (!input) {
    throw new CliUsageError("Missing required <skill-dir-or-repo> argument.");
  }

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
    input,
    skillNames,
    caseIds,
    outputDir,
    iteration,
    agentDir,
    extraSkillPaths,
    contextMode,
    sandbox,
    forceSandbox,
    keepWorkspace,
    model,
    judgeModel,
    runtime,
    replayFixture,
    caseTimeoutMs,
    concurrency,
    trials,
    compare,
    strict,
    stamp,
    laminar,
    json,
  };
}
