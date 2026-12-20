---
name: formal-arc-skill-eval
description: Checks arc-skill-eval's formal claims against the real code. With TLA+, that stopping a run on the web Run page reaches the daemon and that the page only shows the run you started last, whatever order clicks, replies, socket frames and run endings come in. With property tests, that the CLI, the web's live run, and a run reopened in the TUI or the web count the same cases as passed. Use after a change to web/src/page/run, the daemon's runs routes, runner, state or WebSocket code, grading, the run summary, the CLI's exit code or the TUI's artifact loader, when a claim is stale, or before promising that a stopped run stops or that a pass count is right.
---

# Formal claims of arc-skill-eval

Run from the repository root.

```bash
npm ci
F=.claude/skills/formal-arc-skill-eval/scripts/formal.mjs
node $F setup tla        # TLC and Java, pinned, in ~/.cache/arc-formal. Once per machine, about 200 MB
node $F verify           # everything
```

| Claim | Promise | Checked with |
|---|---|---|
| `web-run-stops` | When you stop a run on the web Run page, the daemon is told to stop it, and the page only ever shows the run you started last, with a result that says what the daemon did. | TLA+: every order of events for two runs from one tab, one dropped socket and one progress frame per run, compared on every walk with the real `update`, `StartRun`, `DeleteRun`, `parseRunEvent`, the socket subscription, `POST` and `DELETE /runs`, `runner.mjs`, `state.mjs` and `ws.subscribe` |
| `case-passed-everywhere` | Every place that shows a run counts the same cases as passed, and the same cases as not passed: the CLI's summary and exit code, the web's live run, and the same run reopened in the TUI or the web. | Property tests with fast-check (`tests/case-passed.property.mjs`): generated suites run for real with the replay runtime, by the CLI and by the daemon's runner, then reopened by the TUI loader and the daemon's `GET /runs`. The views share one rule, `src/evals/case-status.ts` |

`node $F show` prints what each assumes and leaves out, and each finding. Read that before you repeat a promise to anyone.

`node $F chart web-run-stops` draws the Run page and one run's life in the daemon. `case-passed-everywhere` has no states to draw.

`web-run-stops` needs nothing outside the repo: no daemon, no browser and no build. Its bridge stands in for `fetch`, the WebSocket and the library's `runEvalsCommand` (`claims/web-run-stops/fake-dist.mjs`). Everything else it loads from the repo, including the TypeScript of the web app, which Node runs with its types stripped. That needs Node 22.18 or later; CI runs it on Node 24, in the `formal-claims` job.

`case-passed-everywhere` compiles the code file by file into a scratch folder outside the repo (`claims/case-passed-everywhere/run.sh` and `build.mjs`), so it needs `npm ci`. A run takes under a minute, and each of its breaks about as long. To try more suites, or another seed, run the test by itself:

```bash
npm run build && FC_RUNS=200 FC_SEED=11 node tests/case-passed.property.mjs
```

The test is not part of `npm test`, because it runs the CLI and the daemon on every suite. Its first suites are the ones that broke it before the views shared one rule.

## After a change

```bash
node $F check                        # needs no tools: which claims the change made stale
node $F verify <claim>
```

- A bridge that fails: the code no longer does what was checked. The output names the walk, as steps of the model, and the state the code reached beside the state the model says.
- A property test that fails: the output gives the smallest suite that breaks it, and what each view showed.
- A finding that now says `holds`: the code was fixed. Remove the finding from `claim.json`, add a break that brings the bug back, and keep the shrunk suite as an example in `tests/`.
- `STALE`: read the diff it names. Update the claim if it no longer describes the code, run `verify`, then `node $F sync <claim>`. Sync only what you confirmed.
- A property that fails in the model: a counterexample, as steps with the code they stand for. Replay it on the code. Don't weaken the property.

A break's `find` text must be in the code once. When the code around it changes, write the break again so that it makes the same mistake.

## Limits

`web-run-stops`: one tab, a page that is not reloaded, and loopback between the page and the daemon. A run stopped by reloading or closing the tab is not stopped by anything. The bridge settles each run at once, so how long a real case takes to notice its abort is not checked.

`case-passed-everywhere`: regex assertions on a replayed answer, not judge assertions, and none of `--strict`, `--trials`, `--case` or `--compare`. The TUI's live console is not driven; it reads the same event and summary as the web's live run. The properties say that the views agree, not which rule is right.

The repo's other model, `formal/RunConsole.tla` (the TUI's run console), runs with `npm run verify:formal`, not here.
