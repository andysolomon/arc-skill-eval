// Stands in for the library build (dist/) that the daemon imports, so the bridge decides when
// each run makes progress and how it ends. Everything the daemon itself does with these is real.
export class EvalRunCancelledError extends Error {
  constructor() {
    super('cancelled');
    this.name = 'EvalRunCancelledError';
  }
}

const fake = (globalThis.__webRunFake ??= { runs: [], nextCaseId: 'c1' });

// runner.readSuiteCases reads one case, whose id the bridge picks for each POST.
export const readEvalsJson = async () => ({ evals: [{ id: fake.nextCaseId, assertions: [{}] }] });

// The run's cases: settled by the bridge through the record it keeps.
export const runEvalsCommand = (options) =>
  new Promise((resolve, reject) => {
    fake.runs.push({ options, resolve, reject });
  });

export const parseModelSelection = () => ({ ok: true, selection: undefined });
export const createReplayRuntimeFromFile = async () => {
  throw new Error('the bridge runs no replay fixture');
};

// The rule for whether a case passed, which the runs routes use for saved runs: the real one.
export { CASE_ERROR_FILE, caseVerdict } from '../../../../../src/evals/case-status.ts';
