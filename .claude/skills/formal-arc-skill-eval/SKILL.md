---
name: formal-arc-skill-eval
description: Checks arc-skill-eval's formal claims against the real code. With TLA+, that stopping a run on the web Run page reaches the daemon and that the page only shows the run you started last, whatever order clicks, replies, socket frames and run endings come in. Use after a change to web/src/page/run, the daemon's runs routes, runner, state or WebSocket code, when a claim is stale, or before promising that a stopped run stops.
---

# Formal claims of arc-skill-eval

Run from the repository root.

```bash
npm ci
F=.claude/skills/formal-arc-skill-eval/scripts/formal.mjs
node $F setup tla        # TLC and Java, pinned, in ~/.cache/arc-formal. Once per machine, about 200 MB
node $F verify           # everything, about six minutes
```

| Claim | Promise | Checked with |
|---|---|---|
| `web-run-stops` | When you stop a run on the web Run page, the daemon is told to stop it, and the page only ever shows the run you started last, with a result that says what the daemon did. | TLA+: every order of events for two runs from one tab, one dropped socket and one progress frame per run, compared on every walk with the real `update`, `StartRun`, `DeleteRun`, `parseRunEvent`, the socket subscription, `POST` and `DELETE /runs`, `runner.mjs`, `state.mjs` and `ws.subscribe` |

`node $F show` prints what each assumes and leaves out. Read that before you repeat a promise to anyone.

`node $F chart web-run-stops` draws the Run page and one run's life in the daemon.

The bridge needs nothing outside the repo: no daemon, no browser and no build. It stands in for `fetch`, the WebSocket and the library's `runEvalsCommand` (`claims/web-run-stops/fake-dist.mjs`). Everything else it loads from the repo, including the TypeScript of the web app, which Node runs with its types stripped. That needs Node 22.18 or later; CI runs it on Node 24, in the `formal-claims` job.

## After a change

```bash
node $F check                        # needs no tools: which claims the change made stale
node $F verify web-run-stops
```

- A bridge that fails: the code no longer does what was checked. The output names the walk, as steps of the model, and the state the code reached beside the state the model says.
- `STALE`: read the diff it names. Update the claim if it no longer describes the code, run `verify`, then `node $F sync <claim>`. Sync only what you confirmed.
- A property that fails in the model: a counterexample, as steps with the code they stand for. Replay it on the code. Don't weaken the property.

A break's `find` text must be in the code once. When the code around it changes, write the break again so that it makes the same mistake.

## Limits

One tab, a page that is not reloaded, and loopback between the page and the daemon. A run stopped by reloading or closing the tab is not stopped by anything. The bridge settles each run at once, so how long a real case takes to notice its abort is not checked. The repo's other model, `formal/RunConsole.tla` (the TUI's run console), runs with `npm run verify:formal`, not here.
