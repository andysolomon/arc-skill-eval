import { CliUsageError } from "../types.js";

export function parseValidateCommandArgs(args: string[]) {
  let input: string | undefined;
  let json = false;

  for (const arg of args) {
    if (arg === "--json") {
      json = true;
      continue;
    }

    if (arg.startsWith("-")) {
      throw new CliUsageError(`Unknown flag: ${arg}.`);
    }

    if (input !== undefined) {
      throw new CliUsageError("Only one <path> positional argument is allowed.");
    }

    input = arg;
  }

  return { input: input ?? process.cwd(), json };
}
