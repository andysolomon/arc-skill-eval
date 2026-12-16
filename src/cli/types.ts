import type { ModelSelection, SandboxMode } from "../contracts/types.js";

export interface CommandSelectionOptions {
  skillNames?: string[];
}

export interface RunEvalsCliOptions extends CommandSelectionOptions {
  input: string;
  caseIds?: string[];
  outputDir?: string;
  iteration?: string;
  agentDir?: string;
  compare?: boolean;
  /** Fail the run (exit 1) on soft assertion misses that otherwise only warn. */
  strict?: boolean;
  /** `--stamp`: write evals/sync.json when the whole suite passes. */
  stamp?: boolean;
  laminar?: boolean;
  extraSkillPaths?: string[];
  contextMode?: "isolated" | "ambient";
  sandbox?: SandboxMode;
  /** `--force-sandbox`: replace each case sandbox with {@link sandbox}. Requires `--sandbox`. */
  forceSandbox?: boolean;
  /** `--keep-workspace`: leave case temp directories on disk after the run. */
  keepWorkspace?: boolean;
  model?: ModelSelection;
  judgeModel?: ModelSelection;
  /** Harness runtime id (default pi-sdk). */
  runtime?: string;
  /** `--replay-fixture <path>`: scripted replay fixture JSON used with `--runtime replay`. */
  replayFixture?: string;
  /** `--case-timeout <seconds>`, converted to milliseconds. */
  caseTimeoutMs?: number;
  /** `--concurrency <n>`: how many cases run at once (default 1). */
  concurrency?: number;
  /** `--trials <n>`: how many times each case runs (default 1). */
  trials?: number;
}

export interface InitRuntimeCliOptions {
  /** Print a machine-readable JSON result on stdout (see docs/cli-json-contract.md). */
  json?: boolean;
  targetDir: string;
  provider: string;
  model: string;
  force?: boolean;
}

export interface AblateCliOptions {
  /** Print a machine-readable JSON result on stdout (see docs/cli-json-contract.md). */
  json?: boolean;
  skillDir: string;
  configPath: string;
  outputDir?: string;
  agentDir?: string;
  caseIds?: string[];
  model?: ModelSelection;
  judgeModel?: ModelSelection;
  runtime?: string;
  replayFixture?: string;
  sandbox?: SandboxMode;
  /** `--force-sandbox`: replace each case sandbox with {@link sandbox}. Requires `--sandbox`. */
  forceSandbox?: boolean;
  /** `--keep-workspace`: leave case temp directories on disk after the run. */
  keepWorkspace?: boolean;
  trials?: number;
  concurrency?: number;
  caseTimeoutMs?: number;
}

export interface CalibrateCliOptions {
  /** Print a machine-readable JSON result on stdout (see docs/cli-json-contract.md). */
  json?: boolean;
  feedbackPath: string;
  bootstrapSamples?: number;
  seed?: number;
}

export interface ReviewCliOptions {
  /** Print a machine-readable JSON result on stdout (see docs/cli-json-contract.md). */
  json?: boolean;
  runDir: string;
  output?: string;
  force?: boolean;
}

export interface ImproveCliOptions {
  /** Print a machine-readable JSON result on stdout (see docs/cli-json-contract.md). */
  json?: boolean;
  feedbackPath: string;
  dryRun?: boolean;
  summary?: boolean;
  apply?: boolean;
}

export interface CreateCliOptions {
  /** Print a machine-readable JSON result on stdout (see docs/cli-json-contract.md). */
  json?: boolean;
  skillDir: string;
  force?: boolean;
  dryRun?: boolean;
  summary?: boolean;
  guided?: boolean;
  interactive?: boolean;
  model?: ModelSelection;
  agentDir?: string;
  authoringSkillPath?: string;
}

export interface BrowseCliOptions {
  input?: string;
  noBaseline?: boolean;
}

export interface OptimizeDescriptionCliOptions {
  /** Print a machine-readable JSON result on stdout (see docs/cli-json-contract.md). */
  json?: boolean;
  skillDir: string;
  generateOnly?: boolean;
  evalSetPath?: string;
  output?: string;
  force?: boolean;
  model?: ModelSelection;
  agentDir?: string;
  maxIterations?: number;
  apply?: boolean;
  distractorDirs?: string[];
}

export interface AuditCliOptions {
  input: string;
  json?: boolean;
  output?: string;
  failOn?: import("./audit-command.js").AuditSeverity;
}

export interface PackageCliOptions {
  /** Print a machine-readable JSON result on stdout (see docs/cli-json-contract.md). */
  json?: boolean;
  skillDir: string;
  output?: string;
  force?: boolean;
}

export interface BundledCliOptions {
  skillName?: string;
  json?: boolean;
}

export interface EmitCliOptions {
  /** Print a machine-readable JSON result on stdout (see docs/cli-json-contract.md). */
  json?: boolean;
  from?: string;
  out?: string;
  skillDir?: string;
  check?: boolean;
}

export interface InstallSkillsCliOptions {
  target?: string;
  harnesses: import("./install-skills-command.js").InstallHarnessId[];
  skills: string[];
  force?: boolean;
  json?: boolean;
}

export interface CliRenderOptions {
  json?: boolean;
}

export interface CliInvocationResult {
  /** 130 = cancelled with Ctrl-C (128 + SIGINT). */
  exitCode: 0 | 1 | 130;
  stdout: string;
  stderr: string;
}

export interface HelpCommandResult {
  text: string;
}

export type ParsedCliCommand =
  | { command: "help" }
  | ({ command: "run"; json?: boolean } & RunEvalsCliOptions)
  | ({ command: "init-runtime" } & InitRuntimeCliOptions)
  | ({ command: "review" } & ReviewCliOptions)
  | ({ command: "calibrate" } & CalibrateCliOptions)
  | ({ command: "ablate" } & AblateCliOptions)
  | ({ command: "improve" } & ImproveCliOptions)
  | ({ command: "create" } & CreateCliOptions)
  | ({ command: "browse" } & BrowseCliOptions)
  | ({ command: "audit" } & AuditCliOptions)
  | ({ command: "optimize-description" } & OptimizeDescriptionCliOptions)
  | ({ command: "package" } & PackageCliOptions)
  | ({ command: "bundled" } & BundledCliOptions)
  | ({ command: "emit" } & EmitCliOptions)
  | ({ command: "install-skills" } & InstallSkillsCliOptions);

export class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliUsageError";
  }
}

export class CliCommandError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliCommandError";
  }
}
