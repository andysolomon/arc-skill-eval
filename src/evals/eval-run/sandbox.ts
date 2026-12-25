import type { SandboxCommandMock, SandboxMode } from "../../contracts/types.js";

/** Inputs for resolving one case's sandbox against the run-level CLI default. */
export interface ResolveCaseSandboxInput {
  /** Sandbox declared on the eval case. Absent when the case omits the field. */
  caseSandbox?: SandboxMode;
  /** Command mocks declared on the eval case. */
  caseMocks?: readonly SandboxCommandMock[];
  /**
   * Run-level sandbox (`--sandbox`). A default for cases that declare neither
   * a sandbox nor command mocks. It does not replace a case declaration.
   */
  sandbox?: SandboxMode;
  /**
   * When true together with {@link sandbox}, replace the case declaration.
   * Callers print {@link forceSandboxWarning} so the override is not silent.
   */
  forceSandbox?: boolean;
}

export interface ResolvedCaseSandbox {
  sandbox: SandboxMode;
  /**
   * True when the case declared a sandbox or command mocks and that
   * declaration won over a different run-level sandbox.
   */
  honoredCaseSandbox: boolean;
  /** True when `forceSandbox` replaced a different case declaration. */
  forcedOverride: boolean;
  /** Mocks that will be installed. Empty unless the resolved sandbox is `just-bash`. */
  appliedMocks: SandboxCommandMock[];
  /** Mocks the case declared that will not be installed. */
  droppedMocks: SandboxCommandMock[];
}

/**
 * A case's sandbox and mocks win over `--sandbox`. The flag is only the
 * default for a case that declares neither. Mocks with no sandbox field
 * select `just-bash`, because that is the only mode they run in. Passing
 * `--force-sandbox` with `--sandbox` is the explicit override.
 */
export function resolveCaseSandbox(input: ResolveCaseSandboxInput): ResolvedCaseSandbox {
  const mocks = [...(input.caseMocks ?? [])];
  const declared = input.caseSandbox ?? (mocks.length > 0 ? "just-bash" : undefined);

  let sandbox: SandboxMode;
  let forcedOverride = false;
  let honoredCaseSandbox = false;

  if (input.forceSandbox && input.sandbox !== undefined) {
    sandbox = input.sandbox;
    forcedOverride = declared !== undefined && declared !== input.sandbox;
  } else if (declared !== undefined) {
    sandbox = declared;
    honoredCaseSandbox = input.sandbox !== undefined && input.sandbox !== declared;
  } else {
    sandbox = input.sandbox ?? "none";
  }

  const applyMocks = sandbox === "just-bash";
  return {
    sandbox,
    honoredCaseSandbox,
    forcedOverride,
    appliedMocks: applyMocks ? mocks : [],
    droppedMocks: applyMocks ? [] : mocks,
  };
}

/** Printed when `--force-sandbox` replaces case sandboxes for a run. */
export function forceSandboxWarning(mode: SandboxMode): string {
  const mockNote =
    mode === "just-bash"
      ? "Command mocks declared by a case still run."
      : "Command mocks declared by a case will not run, so those commands hit the host.";
  return `Warning: --force-sandbox ${mode} overrides every case sandbox and sandboxMocks. ${mockNote}`;
}

/** Printed when a case's mocks will not run and the run did not opt into `--force-sandbox`. */
export function droppedSandboxMocksWarning(caseId: string, sandbox: SandboxMode, count: number): string {
  return `Warning: case ${caseId} declares ${count} sandboxMocks but sandbox is "${sandbox}", so those mocks will not run.`;
}
