#!/usr/bin/env node
// Checks whether cheap runner models measure a skill the way a stronger
// reference runner does. Every runner runs the same suite with --compare and
// --trials against one fixed judge; the report compares each runner's
// with-minus-without effect, per assertion, with the reference's.
//
//   node scripts/calibrate-runners.mjs <skill-dir> \
//     --reference opencode-go/kimi-k3.1-pro=2 \
//     --runner opencode-go/kimi-k2.7-code --runner opencode-go/glm-5.3-flash \
//     --judge opencode-go/deepseek-v4.1-flash --trials 3 --out <dir>
//
// `model=N` overrides --trials for that runner. --report-only rebuilds the
// report from runs already in --out. Writes <out>/calibration.json and
// <out>/calibration.html.

import { spawn } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(repoRoot, "dist/bin/arc-skill-eval.js");

// A cheap runner stands in for the reference when its median delta is within
// this distance of the reference's and it agrees on this share of assertions.
const DELTA_TOLERANCE = 0.1;
const AGREEMENT_THRESHOLD = 0.8;

function parseArgs(argv) {
  const opts = { runners: [], trials: 3, concurrency: undefined, reportOnly: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === "--reference") opts.reference = parseRunner(next());
    else if (a === "--runner") opts.runners.push(parseRunner(next()));
    else if (a === "--judge") opts.judge = next();
    else if (a === "--trials") opts.trials = Number(next());
    else if (a === "--concurrency") opts.concurrency = next();
    else if (a === "--out") opts.out = path.resolve(next());
    else if (a === "--case") (opts.cases ??= []).push(next());
    else if (a === "--report-only") opts.reportOnly = true;
    else rest.push(a);
  }
  opts.skillDir = rest[0] && path.resolve(rest[0]);
  if (!opts.skillDir || !opts.reference || !opts.judge || !opts.out || opts.runners.length === 0) {
    console.error("usage: calibrate-runners.mjs <skill-dir> --reference <model[=trials]> --runner <model[=trials]>... --judge <model> --out <dir> [--trials n] [--case id]... [--concurrency n] [--report-only]");
    process.exit(2);
  }
  return opts;
}

function parseRunner(spec) {
  const [model, trials] = spec.split("=");
  return { model, trials: trials ? Number(trials) : undefined };
}

const slug = (model) => model.replace(/[^a-z0-9.-]+/gi, "_");

function opencodeKey() {
  if (process.env.OPENCODE_API_KEY) return process.env.OPENCODE_API_KEY;
  const authPath = path.join(os.homedir(), ".local/share/opencode/auth.json");
  if (!existsSync(authPath)) return undefined;
  return JSON.parse(readFileSync(authPath, "utf8"))["opencode-go"]?.key;
}

function runOne(opts, runner, env) {
  const trials = runner.trials ?? opts.trials;
  const args = [cli, "run", opts.skillDir, "--compare", "--trials", String(trials),
    "--model", runner.model, "--judge-model", opts.judge,
    "--output-dir", path.join(opts.out, slug(runner.model)), "--json"];
  for (const c of opts.cases ?? []) args.push("--case", c);
  if (opts.concurrency) args.push("--concurrency", opts.concurrency);
  const logPath = path.join(opts.out, `${slug(runner.model)}.log`);
  console.log(`▶ ${runner.model} (${trials} trials) → ${logPath}`);
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let log = "";
    child.stdout.on("data", (d) => (log += d));
    child.stderr.on("data", (d) => (log += d));
    child.on("close", (code) => {
      writeFileSync(logPath, log);
      // Exit 1 only means an assertion failed, which calibration expects.
      console.log(`${code === 0 || code === 1 ? "✓" : "✗"} ${runner.model} exited ${code}`);
      resolve(code);
    });
  });
}

function latestRunDir(root) {
  const runs = [];
  const walk = (dir, depth) => {
    if (!existsSync(dir) || depth > 2) return;
    for (const name of readdirSync(dir)) {
      const p = path.join(dir, name);
      if (!statSync(p).isDirectory()) continue;
      if (existsSync(path.join(p, "benchmark.json"))) runs.push(p);
      else walk(p, depth + 1);
    }
  };
  walk(root, 0);
  return runs.sort().at(-1);
}

const readJson = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : undefined);

// Reads every trial's grading.json and timing.json for one runner.
function collect(runDir) {
  const trialDirs = [runDir, ...readdirSync(runDir).filter((n) => /^trial-\d+$/.test(n))
    .sort((a, b) => Number(a.slice(6)) - Number(b.slice(6))).map((n) => path.join(runDir, n))];
  const assertions = new Map(); // key case#index → { text, with: [], without: [] }
  let cost = 0, durationMs = 0, tokens = 0, sessions = 0, errored = 0, toolErrors = 0;
  const trialRates = [];
  for (const dir of trialDirs) {
    const rate = { with: [0, 0], without: [0, 0] };
    for (const caseDir of readdirSync(dir).filter((n) => n.startsWith("eval-"))) {
      for (const variant of ["with_skill", "without_skill"]) {
        const vDir = path.join(dir, caseDir, variant);
        const timing = readJson(path.join(vDir, "timing.json"));
        const grading = readJson(path.join(vDir, "grading.json"));
        const tools = readJson(path.join(vDir, "tool-summary.json"));
        sessions++;
        if (timing) { cost += timing.estimated_cost_usd ?? 0; durationMs += timing.duration_ms ?? 0; tokens += timing.total_tokens ?? 0; }
        toolErrors += tools?.tool_error_count ?? 0;
        if (!grading) { errored++; continue; }
        const side = variant === "with_skill" ? "with" : "without";
        grading.assertion_results.forEach((r, index) => {
          const key = `${grading.case_id}#${index}`;
          if (!assertions.has(key)) assertions.set(key, { case_id: grading.case_id, index, text: r.text, with: [], without: [] });
          assertions.get(key)[side].push(r.passed ? 1 : 0);
          rate[side][0] += r.passed ? 1 : 0;
          rate[side][1] += 1;
        });
      }
    }
    trialRates.push({
      with: rate.with[1] ? rate.with[0] / rate.with[1] : null,
      without: rate.without[1] ? rate.without[0] / rate.without[1] : null,
    });
  }
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const rows = [...assertions.values()].map((a) => ({
    ...a, effect: a.with.length && a.without.length ? mean(a.with) - mean(a.without) : null,
  }));
  const deltas = trialRates.map((t) => (t.with != null && t.without != null ? t.with - t.without : null)).filter((d) => d != null);
  const sorted = [...deltas].sort((a, b) => a - b);
  const median = sorted.length ? (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2) : null;
  return {
    run_dir: runDir, trials: trialDirs.length, sessions, errored_sessions: errored, tool_errors: toolErrors,
    runner_cost_usd: cost, runner_duration_ms: durationMs, runner_tokens: tokens,
    with_skill_pass_rate: mean(trialRates.map((t) => t.with).filter((x) => x != null)),
    without_skill_pass_rate: mean(trialRates.map((t) => t.without).filter((x) => x != null)),
    delta: { per_trial: deltas, median, min: sorted[0] ?? null, max: sorted.at(-1) ?? null,
      spread: sorted.length ? sorted.at(-1) - sorted[0] : null },
    assertions: rows,
  };
}

// Buckets an assertion's effect by direction: the skill helps, hurts, or makes
// no difference. A magnitude cut-off would depend on the trial count, since 2
// trials give effects in steps of 0.5 and 3 trials in steps of 0.33.
const bucket = (e) => (e == null ? null : e > 0 ? "helps" : e < 0 ? "hurts" : "same");

function compareToReference(ref, run) {
  const refByKey = new Map(ref.assertions.map((a) => [`${a.case_id}#${a.index}`, a]));
  let compared = 0, agreed = 0, absDiff = 0;
  const disagreements = [];
  for (const a of run.assertions) {
    const r = refByKey.get(`${a.case_id}#${a.index}`);
    if (!r || a.effect == null || r.effect == null) continue;
    compared++;
    absDiff += Math.abs(a.effect - r.effect);
    if (bucket(a.effect) === bucket(r.effect)) agreed++;
    else disagreements.push({ case_id: a.case_id, index: a.index, text: a.text, reference_effect: r.effect, runner_effect: a.effect });
  }
  const agreement = compared ? agreed / compared : null;
  const deltaGap = run.delta.median != null && ref.delta.median != null ? Math.abs(run.delta.median - ref.delta.median) : null;
  return {
    assertions_compared: compared, agreement, mean_abs_effect_diff: compared ? absDiff / compared : null,
    median_delta_gap: deltaGap,
    stand_in: agreement != null && deltaGap != null && agreement >= AGREEMENT_THRESHOLD && deltaGap <= DELTA_TOLERANCE && run.errored_sessions === 0,
    disagreements,
  };
}

const pct = (x) => (x == null ? "—" : `${Math.round(x * 100)}%`);
const signed = (x) => (x == null ? "—" : `${x >= 0 ? "+" : ""}${Math.round(x * 100)} pts`);
const usd = (x) => `$${x.toFixed(x < 1 ? 3 : 2)}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function renderHtml(report) {
  const rows = report.runners.map((r) => `
    <tr class="${r.role}">
      <td><code>${esc(r.model)}</code>${r.role === "reference" ? ' <span class="tag">reference</span>' : ""}</td>
      <td>${r.trials}</td>
      <td>${pct(r.with_skill_pass_rate)}</td>
      <td>${pct(r.without_skill_pass_rate)}</td>
      <td><strong>${signed(r.delta.median)}</strong><br><span class="dim">spread ${signed(r.delta.spread).replace("+", "")}</span></td>
      <td>${r.comparison ? pct(r.comparison.agreement) : "—"}</td>
      <td>${usd(r.runner_cost_usd)}</td>
      <td>${(r.runner_duration_ms / 60000).toFixed(1)} min</td>
      <td>${r.errored_sessions ? `<span class="bad">${r.errored_sessions}</span>` : "0"}</td>
      <td>${r.comparison ? (r.comparison.stand_in ? '<span class="good">yes</span>' : '<span class="bad">no</span>') : "—"}</td>
    </tr>`).join("");
  const disagreements = report.runners.filter((r) => r.comparison?.disagreements.length).map((r) => `
    <h3><code>${esc(r.model)}</code> disagrees on ${r.comparison.disagreements.length}</h3>
    <ul>${r.comparison.disagreements.map((d) => `<li><code>${esc(d.case_id)}</code> — ${esc(d.text)}<br><span class="dim">reference ${signed(d.reference_effect)}, this runner ${signed(d.runner_effect)}</span></li>`).join("")}</ul>`).join("");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Runner Calibration</title>
<style>
:root{--bg:#fbfaf7;--fg:#1d1c1a;--dim:#6b6860;--line:#e3e0d8;--accent:#2b4fd8;--good:#1f7a43;--bad:#b3261e;--row:#f2f0ea}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#16161a;--fg:#ecebe6;--dim:#9d9a92;--line:#2c2c33;--accent:#8ea6ff;--good:#6fd39a;--bad:#ff8a80;--row:#1e1e24}}
:root[data-theme="dark"]{--bg:#16161a;--fg:#ecebe6;--dim:#9d9a92;--line:#2c2c33;--accent:#8ea6ff;--good:#6fd39a;--bad:#ff8a80;--row:#1e1e24}
body{background:var(--bg);color:var(--fg);font:15px/1.5 ui-sans-serif,system-ui,sans-serif;margin:0;padding:32px 16px}
main{max-width:1040px;margin:0 auto}h1{font-size:24px;margin:0 0 4px}h2{font-size:17px;margin:32px 0 8px}h3{font-size:15px;margin:20px 0 6px}
.dim{color:var(--dim);font-size:13px}.good{color:var(--good);font-weight:600}.bad{color:var(--bad);font-weight:600}
.tag{font-size:11px;border:1px solid var(--accent);color:var(--accent);border-radius:4px;padding:0 4px}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;min-width:760px}th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--dim);font-weight:600}tr.reference{background:var(--row)}code{font:13px ui-monospace,monospace}
li{margin-bottom:6px}
</style></head><body><main>
<h1>Runner calibration: ${esc(report.skill_name)}</h1>
<p class="dim">${esc(report.generated_at)} · judge <code>${esc(report.judge)}</code> · ${report.case_count} cases · reference <code>${esc(report.reference)}</code></p>
<p>A runner can <strong>stand in</strong> for the reference when its median delta is within ${Math.round(DELTA_TOLERANCE * 100)} points of the reference's, it agrees on at least ${Math.round(AGREEMENT_THRESHOLD * 100)}% of assertions about whether the skill helps, hurts, or makes no difference, and no session errored.</p>
<div class="scroll"><table>
<thead><tr><th>Runner</th><th>Trials</th><th>With skill</th><th>Without</th><th>Median delta</th><th>Agreement</th><th>Runner cost</th><th>Runner time</th><th>Errored</th><th>Stand-in</th></tr></thead>
<tbody>${rows}</tbody></table></div>
<p class="dim">Cost and time cover the runner sessions only, as Pi estimates them from list prices; judge calls are extra. OpenCode Go charges these against each model's own allowance.</p>
<h2>Where runners disagree with the reference</h2>
${disagreements || "<p>No disagreements.</p>"}
</main></body></html>`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  mkdirSync(opts.out, { recursive: true });
  const all = [{ ...opts.reference, role: "reference" }, ...opts.runners.map((r) => ({ ...r, role: "runner" }))];

  if (!opts.reportOnly) {
    if (!existsSync(cli)) { console.error(`Build first: ${cli} is missing (npm run build).`); process.exit(2); }
    const env = { ...process.env };
    const key = opencodeKey();
    if (key) env.OPENCODE_API_KEY = key;
    // Different models draw on separate Go allowances, so they run side by side.
    await Promise.all(all.map((r) => runOne(opts, r, env)));
  }

  const results = all.map((r) => {
    const runDir = latestRunDir(path.join(opts.out, slug(r.model)));
    if (!runDir) { console.error(`No run found for ${r.model}`); return undefined; }
    return { model: r.model, role: r.role, ...collect(runDir) };
  }).filter(Boolean);
  const ref = results.find((r) => r.role === "reference");
  if (!ref) { console.error("The reference run is missing; nothing to compare against."); process.exit(1); }
  for (const r of results) if (r !== ref) r.comparison = compareToReference(ref, r);

  const evals = readJson(path.join(opts.skillDir, "evals/evals.json"));
  const report = {
    calibration_version: "1", generated_at: new Date().toISOString(), skill_dir: opts.skillDir,
    skill_name: evals?.skill_name ?? path.basename(opts.skillDir), case_count: opts.cases?.length ?? evals?.evals.length,
    judge: opts.judge, reference: ref.model,
    thresholds: { delta_tolerance: DELTA_TOLERANCE, agreement: AGREEMENT_THRESHOLD },
    runners: results,
  };
  writeFileSync(path.join(opts.out, "calibration.json"), JSON.stringify(report, null, 2));
  writeFileSync(path.join(opts.out, "calibration.html"), renderHtml(report));
  console.log("");
  for (const r of results) {
    console.log(`${r.model.padEnd(36)} delta ${signed(r.delta.median).padStart(8)}  agreement ${(r.comparison ? pct(r.comparison.agreement) : "ref").padStart(4)}  cost ${usd(r.runner_cost_usd)}  errored ${r.errored_sessions}${r.comparison ? (r.comparison.stand_in ? "  ✓ stand-in" : "  ✗") : ""}`);
  }
  console.log(`\n${path.join(opts.out, "calibration.html")}`);
}

main();
