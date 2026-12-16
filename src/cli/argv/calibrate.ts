import { CliUsageError } from "../types.js";
import { readFlagValue } from "./shared.js";

export function parseCalibrateCommandArgs(args: string[]) {
  let feedbackPath: string | undefined;
  let json = false;
  let bootstrapSamples: number | undefined;
  let seed: number | undefined;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;

    if (arg === "--json") {
      json = true;
      continue;
    }

    if (arg === "--bootstrap" || arg.startsWith("--bootstrap=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      const value = Number(parsed.value);
      if (!Number.isInteger(value) || value < 1) {
        throw new CliUsageError(`Invalid --bootstrap: ${parsed.value}. Expected a positive whole number of samples.`);
      }
      bootstrapSamples = value;
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg === "--seed" || arg.startsWith("--seed=")) {
      const parsed = readFlagValue(arg, args[index + 1]);
      const value = Number(parsed.value);
      if (!Number.isInteger(value)) {
        throw new CliUsageError(`Invalid --seed: ${parsed.value}. Expected an integer seed.`);
      }
      seed = value;
      index += parsed.consumedNext ? 1 : 0;
      continue;
    }

    if (arg.startsWith("-")) {
      throw new CliUsageError(`Unknown flag: ${arg}.`);
    }

    if (feedbackPath !== undefined) {
      throw new CliUsageError("Only one <feedback.json> positional argument is allowed.");
    }

    feedbackPath = arg;
  }

  if (!feedbackPath) throw new CliUsageError("Missing required <feedback.json> argument.");
  return { feedbackPath, bootstrapSamples, seed, json };
}
