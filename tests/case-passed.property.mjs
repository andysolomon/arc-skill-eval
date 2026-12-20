// Property: every view of a run counts the same cases as passed.
//
// A generated suite is run for real, offline, with the replay runtime: once by
// the CLI (`arc-skill-eval run --json`) and once by the web daemon's runner.
// The CLI's run is then reopened the way the TUI and the web open a saved run.
// Every view must agree on which cases passed, which did not, how many, out of
// how many, and whether the run failed.
//
// Not part of `npm test`: it runs the CLI and the daemon on every suite, so it
// takes about a minute. The formal-arc-skill-eval skill runs it, in CI too
// (claims/case-passed-everywhere).
//
//   npm run build && node tests/case-passed.property.mjs
//   FC_SEED=11 FC_RUNS=80 node tests/case-passed.property.mjs
//
// Prints `compared <n>` (suites run) or `differ <n>` and the smallest suite
// that breaks a property. For each property in $FINDINGS it prints
// `finding <property>` and its smallest suite, or `holds <property>`.

import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import fc from "fast-check";

import { runCli } from "../dist/index.js";
import { reloadSkill } from "../dist/tui/load-artifacts.js";

const SEED = Number(process.env.FC_SEED ?? 7);
const RUNS = Number(process.env.FC_RUNS ?? 40);
const FINDINGS = new Set((process.env.FINDINGS ?? "").split(/\s+/).filter(Boolean));

const root = await mkdtemp(path.join(tmpdir(), "arc-case-passed-"));
const agentDir = path.join(root, "agent");
await mkdir(agentDir);

// Offline: no provider keys, an empty Pi agent dir, and the daemon's replay switch.
for (const key of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "OPENROUTER_API_KEY", "GITHUB_TOKEN", "GH_TOKEN"]) delete process.env[key];
process.env.PI_CODING_AGENT_DIR = agentDir;
const fixturePath = path.join(root, "fixture.json");
process.env.ARC_SKILL_EVAL_DAEMON_REPLAY = fixturePath;
delete process.env.ARC_SKILL_EVAL_DAEMON_REPLAY_DELAY_MS;

const { startRun, readSuiteCases } = await import("../web/daemon/src/runner.mjs");
const { createRun, getRun } = await import("../web/daemon/src/state.mjs");
const { handleRuns } = await import("../web/daemon/src/routes/runs.mjs");
const { registerWorkspace } = await import("../web/daemon/src/workspaces.mjs");
await registerWorkspace(root);

// ---------------------------------------------------------------- generators

const ANSWER = "The answer is alpha.";
const HIT = "alpha";
const MISS = "omega";

/** A hard assertion, written each way a suite can write one. */
const hard = (passes) =>
  fc.constantFrom(
    { type: "regex-match", pattern: passes ? HIT : MISS },
    { kind: "output", method: "regex", pattern: passes ? HIT : MISS },
    { kind: "output", method: "regex", pattern: passes ? HIT : MISS, mustPass: true },
    { kind: "output", method: "regex", pattern: passes ? HIT : MISS, severity: "error" },
  );

/** A soft assertion: a miss is recorded but does not fail the run. */
const soft = (passes) =>
  fc.constantFrom(
    { kind: "output", method: "regex", pattern: passes ? HIT : MISS, mustPass: false },
    { kind: "output", method: "regex", pattern: passes ? HIT : MISS, severity: "warn" },
    { kind: "output", method: "regex", pattern: passes ? HIT : MISS, severity: "info" },
  );

/** A case with at least one assertion, every miss hard. */
const checkedCase = fc
  .array(fc.boolean(), { minLength: 1, maxLength: 3 })
  .chain((outcomes) => fc.tuple(...outcomes.map(hard)))
  .map((assertions) => ({ kind: "checked", assertions }));

/** A case with at least one soft miss, and any other assertions. */
const softMissCase = fc
  .tuple(soft(false), fc.array(fc.tuple(fc.boolean(), fc.boolean()), { maxLength: 2 }))
  .chain(([miss, rest]) => fc.tuple(fc.constant(miss), ...rest.map(([isSoft, passes]) => (isSoft ? soft(passes) : hard(passes)))))
  .map((assertions) => ({ kind: "soft-miss", assertions }));

/** A case that checks nothing: no assertions key, or an empty list. */
const emptyCase = fc.constantFrom({ kind: "empty", assertions: undefined }, { kind: "empty", assertions: [] });

/** A case whose run throws: the replay fixture has no entry for it. */
const erroredCase = checkedCase.map((c) => ({ ...c, kind: "errored" }));

/** Checked cases plus at least one case of the given kind, in any order. */
const suiteWith = (special) =>
  fc
    .tuple(fc.array(checkedCase, { maxLength: 2 }), fc.array(special, { minLength: 1, maxLength: 2 }))
    .chain(([plain, extra]) => fc.shuffledSubarray([...plain, ...extra], { minLength: plain.length + extra.length }));

// Each property is a kind of suite and every view is compared: the CLI, the
// web's live run, and the run reopened in the TUI and the web. Its examples are
// the smallest suites that broke it before the views shared one rule
// (src/evals/case-status.ts); they run first, every time.
const PROPERTIES = {
  checked_cases_agree: { suites: fc.array(checkedCase, { minLength: 1, maxLength: 4 }) },
  errored_cases_agree: {
    suites: suiteWith(erroredCase),
    // Wrote no results, so a reopened run left it out, or was not listed at all.
    examples: [[{ kind: "errored", assertions: [{ type: "regex-match", pattern: HIT }] }]],
  },
  empty_cases_agree: {
    suites: suiteWith(emptyCase),
    // Neither passed nor failed in the CLI, failed live, passed reopened.
    examples: [[{ kind: "empty", assertions: undefined }], [{ kind: "empty", assertions: [] }]],
  },
  soft_misses_agree: {
    suites: suiteWith(softMissCase),
    // Passed in the CLI and live, partial reopened, while the TUI's run still said passed.
    examples: [[{ kind: "soft-miss", assertions: [{ kind: "output", method: "regex", pattern: MISS, mustPass: false }] }]],
  },
};

// ---------------------------------------------------------------- the views

let suiteNo = 0;

async function writeSuite(dir, suite) {
  const skillDir = path.join(dir, "demo");
  await mkdir(path.join(skillDir, "evals"), { recursive: true });
  await writeFile(path.join(skillDir, "SKILL.md"), "---\nname: demo\ndescription: Demo skill for the case-passed property.\n---\n\n# Demo\n");
  const evals = suite.map((c, i) => ({
    id: `c${i + 1}`,
    prompt: "Answer the question.",
    ...(c.assertions === undefined ? {} : { assertions: c.assertions.map((a, k) => ("kind" in a ? { id: `a${k + 1}`, ...a } : a)) }),
  }));
  await writeFile(path.join(skillDir, "evals", "evals.json"), JSON.stringify({ skill_name: "demo", evals }, null, 2));
  const cases = {};
  suite.forEach((c, i) => {
    if (c.kind !== "errored") cases[`c${i + 1}`] = { assistantText: ANSWER };
  });
  await writeFile(fixturePath, JSON.stringify({ cases }));
  return skillDir;
}

async function daemonGet(url) {
  let body;
  await handleRuns({ method: "GET", headers: {} }, {}, {
    url: new URL(url, "http://localhost"),
    port: 0,
    sendJson: (_response, _status, payload) => { body = payload; },
  });
  return body;
}

async function daemonLiveRun(skillDir) {
  const request = {
    skillDir,
    cases: await readSuiteCases(skillDir),
    caseIds: [],
    compare: false,
    extraSkillPaths: [],
    contextMode: "isolated",
    sandbox: "none",
  };
  const runId = createRun({ workspaceRoot: skillDir, options: {} });
  startRun(runId, request);
  for (let i = 0; i < 6000; i += 1) {
    const run = getRun(runId);
    if (run.status !== "running") return run;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("the daemon's run did not end in 30 seconds");
}

const idsWith = (rows, ...statuses) => rows.filter((r) => statuses.includes(r.status)).map((r) => r.id).sort();
// The web names a saved case by its folder, eval-<case id>.
const caseIdOfDir = (id) => id.replace(/^eval-/, "");

const seen = new Map();

/** Runs the suite through each view and returns what each one shows. */
async function observe(suite) {
  const key = JSON.stringify(suite);
  if (!seen.has(key)) seen.set(key, await observeOnce(suite));
  return seen.get(key);
}

async function observeOnce(suite) {
  const dir = path.join(root, `s${(suiteNo += 1)}`);
  try {
    const skillDir = await writeSuite(dir, suite);
    const liveDir = path.join(dir, "live");
    await cp(skillDir, path.join(liveDir, "demo"), { recursive: true });

    const cli = await runCli(["run", skillDir, "--runtime", "replay", "--replay-fixture", fixturePath, "--json"]);
    const cliBody = JSON.parse(cli.stdout);
    if (!cliBody.summary) throw new Error(`the CLI run failed: ${cli.stdout}${cli.stderr}`);

    const tui = await reloadSkill(skillDir);
    const web = await daemonGet(`/runs?root=${encodeURIComponent(dir)}`);
    const webRun = web.runs[0];
    const live = await daemonLiveRun(path.join(liveDir, "demo"));
    if (live.status !== "completed") throw new Error(`the daemon's run ${live.status}: ${live.error ?? ""}`);

    // A run with no case artifacts (every case threw) is not listed by either.
    const tuiRun = tui.runs[0];
    const [tuiRunPassed, tuiRunTotal] = tuiRun ? tuiRun.pass.split("/").map(Number) : [0, 0];
    return {
      cases: suite.length,
      "CLI: passed": cliBody.summary.passedCases,
      "CLI: failed": cliBody.summary.failedCases,
      "CLI: total": cliBody.summary.totalCases,
      "CLI: run passed": cli.exitCode === 0,
      "web live: rows passed": live.progress.filter((r) => r.phase === "pass").map((r) => r.caseId).sort(),
      "web live: rows failed": live.progress.filter((r) => r.phase === "fail").map((r) => r.caseId).sort(),
      "web live: passed": live.summary.passed,
      "web live: total": live.summary.total,
      "web live: run passed": live.summary.exitCode === 0,
      "TUI reopened: rows passed": tuiRun ? idsWith(tui.skill.cases, "pass") : [],
      "TUI reopened: rows failed": tuiRun ? idsWith(tui.skill.cases, "fail", "partial") : [],
      "TUI reopened: passed": tuiRun ? tui.skill.passed : 0,
      "TUI reopened: run count passed": tuiRunPassed,
      "TUI reopened: run count total": tuiRunTotal,
      "TUI reopened: run passed": tuiRun ? tuiRun.exit === 0 : "no run shown",
      "web reopened: rows passed": webRun ? idsWith(webRun.cases, "pass").map(caseIdOfDir) : [],
      "web reopened: rows failed": webRun ? idsWith(webRun.cases, "fail", "partial").map(caseIdOfDir).sort() : [],
      "web reopened: rows": webRun ? webRun.cases.length : 0,
      "web reopened: run passed": webRun ? webRun.status === "pass" : "no run shown",
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The ways the views can disagree. Empty when they all agree. */
function disagreements(v) {
  const out = [];
  const same = (what, entries) => {
    const values = entries.map(([, value]) => JSON.stringify(value));
    if (new Set(values).size > 1) out.push(`${what}: ${entries.map(([name, value]) => `${name} ${JSON.stringify(value)}`).join(", ")}`);
  };
  const rows = v["web live: rows passed"];
  same("which cases passed", [
    ["web live", rows],
    ["TUI reopened", v["TUI reopened: rows passed"]],
    ["web reopened", v["web reopened: rows passed"]],
  ]);
  same("which cases did not pass", [
    ["web live", v["web live: rows failed"]],
    ["TUI reopened", v["TUI reopened: rows failed"]],
    ["web reopened", v["web reopened: rows failed"]],
  ]);
  same("how many did not pass", [
    ["CLI", v["CLI: failed"]],
    ["web live rows", v["web live: rows failed"].length],
  ]);
  same("how many passed", [
    ["CLI", v["CLI: passed"]],
    ["web live", v["web live: passed"]],
    ["web live rows", rows.length],
    ["TUI reopened", v["TUI reopened: passed"]],
    ["TUI reopened run", v["TUI reopened: run count passed"]],
  ]);
  same("how many cases", [
    ["suite", v.cases],
    ["CLI", v["CLI: total"]],
    ["web live", v["web live: total"]],
    ["TUI reopened run", v["TUI reopened: run count total"]],
    ["web reopened", v["web reopened: rows"]],
  ]);
  same("every case passed or failed", [
    ["CLI total", v["CLI: total"]],
    ["CLI passed + failed", v["CLI: passed"] + v["CLI: failed"]],
  ]);
  same("the run passed", [
    ["CLI", v["CLI: run passed"]],
    ["web live", v["web live: run passed"]],
    ["TUI reopened", v["TUI reopened: run passed"]],
    ["web reopened", v["web reopened: run passed"]],
  ]);
  return out;
}

// ---------------------------------------------------------------- run

const describe = (suite) =>
  suite
    .map((c, i) => {
      const asserts = c.assertions === undefined ? "no assertions key" : c.assertions.length === 0 ? "assertions: []" : c.assertions.map((a) => `${a.pattern === HIT ? "pass" : "miss"}${a.mustPass === false || a.severity === "warn" || a.severity === "info" ? " (soft)" : ""}`).join(", ");
      return `    c${i + 1}: ${c.kind === "errored" ? "the run throws; " : ""}${asserts}`;
    })
    .join("\n");

async function check(name) {
  const result = await fc.check(
    fc.asyncProperty(PROPERTIES[name].suites, async (suite) => disagreements(await observe(suite)).length === 0),
    { seed: SEED, numRuns: RUNS, endOnFailure: false, examples: (PROPERTIES[name].examples ?? []).map((suite) => [suite]) },
  );
  if (!result.failed) return { name, runs: result.numRuns, failure: null };
  const suite = result.counterexample[0];
  const shown = disagreements(await observe(suite));
  return { name, runs: result.numRuns, failure: `  suite (seed ${SEED}, after ${result.numRuns} suites, ${result.numShrinks} shrinks):\n${describe(suite)}\n  ${shown.join("\n  ")}` };
}

let compared = 0;
const differ = [];
try {
  for (const name of Object.keys(PROPERTIES)) {
    const r = await check(name);
    if (FINDINGS.has(name)) {
      console.log(r.failure ? `finding ${name}\n${r.failure}` : `holds ${name}`);
      continue;
    }
    compared += r.runs;
    if (r.failure) differ.push(`${name}\n${r.failure}`);
  }
} finally {
  await rm(root, { recursive: true, force: true });
}

if (differ.length > 0) {
  console.log(`differ ${differ.length}`);
  console.log(differ.join("\n"));
  process.exit(1);
}
console.log(`compared ${compared}`);
process.exit(0);
