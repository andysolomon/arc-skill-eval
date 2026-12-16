import type { AuditSeverity } from "../audit-command.js";
import { CliUsageError } from "../types.js";
import { readFlagValue } from "./shared.js";

const AUDIT_SEVERITIES = new Set<string>(["high", "warn", "info"]);

export function parseAuditCommandArgs(args: string[]) {
  let input: string | undefined;
  let json = false;
  let output: string | undefined;
  let failOn: AuditSeverity | undefined;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;

    if (arg === "--json") {
      json = true;
      continue;
    }

    if (arg === "--output" || arg.startsWith("--output=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      output = parsed.value;
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg === "--fail-on" || arg.startsWith("--fail-on=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      if (!AUDIT_SEVERITIES.has(parsed.value)) {
        throw new CliUsageError(`Invalid --fail-on: ${parsed.value}. Expected high, warn, or info.`);
      }
      failOn = parsed.value as AuditSeverity;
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

  if (!input) throw new CliUsageError("Missing required <skill-dir-or-repo> argument.");
  return { input, json, output, failOn };
}
