#!/usr/bin/env node
// Drives the real Run page and the real daemon along every walk of WebRun.tla, and compares
// after each step. Real: update, the StartRun and DeleteRun commands, parseRunEvent, the
// subscription's dependencies, POST and DELETE /runs, runner, state and ws.subscribe.
// Played by the bridge: fetch (a promise the walk settles), the WebSocket, and runEvalsCommand
// (fake-dist.mjs), so that each walk decides the order of replies, frames and run endings.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = process.env.CODE_ROOT;
const claimDir = process.env.CLAIM_DIR;
const webSrc = join(root, 'web', 'src');
const fakeUrl = pathToFileURL(join(claimDir, 'fake-dist.mjs')).href;
const distPrefix = `${pathToFileURL(join(root, 'dist')).href}/`;
const bridgeParent = pathToFileURL(join(root, 'web', 'package.json')).href;

registerHooks({
  resolve(specifier, context, next) {
    let s = specifier;
    if (s === '@/shell/daemon') return { url: 'data:text/javascript,export const DAEMON_URL = "http://localhost:7357"', shortCircuit: true };
    if (s.startsWith('@/')) s = pathToFileURL(join(webSrc, s.slice(2))).href;
    const parent = context.parentURL === import.meta.url ? bridgeParent : context.parentURL;
    if ((s.startsWith('.') || s.startsWith('file:')) && parent?.startsWith('file:')) {
      const url = new URL(s, parent);
      if (url.href.startsWith(distPrefix)) return { url: fakeUrl, shortCircuit: true };
      const file = fileURLToPath(url);
      if (parent.endsWith('.ts') && !existsSync(file) && existsSync(`${file}.ts`)) return next(`${url.href}.ts`, { ...context, parentURL: parent });
    }
    return next(s, { ...context, parentURL: parent });
  },
});

const load = (path) => import(pathToFileURL(join(root, path)).href);
const { Effect, Option } = await import('effect');
const { init, update } = await load('web/src/page/run/update.ts');
const { Message } = await load('web/src/page/run/message.ts');
const { progressRows } = await load('web/src/page/run/lifecycle.ts');
const { parseRunEvent } = await load('web/src/page/run/runEvent.ts');
const { subscriptions } = await load('web/src/page/run/subscription.ts');
const { handleRuns } = await load('web/daemon/src/routes/runs.mjs');
const { getRun, updateCase, completeRun, cancelRun, failRun } = await load('web/daemon/src/state.mjs');
const { subscribe } = await load('web/daemon/src/ws.mjs');
const { registerWorkspace } = await load('web/daemon/src/workspaces.mjs');
const { EvalRunCancelledError } = await import(fakeUrl);
const fake = globalThis.__webRunFake;

// A skill folder in a registered workspace, as POST /runs requires.
const workspace = mkdtempSync(join(tmpdir(), 'web-run-stops-'));
process.on('exit', () => rmSync(workspace, { recursive: true, force: true }));
const skillDir = join(workspace, 'skill');
mkdirSync(join(skillDir, 'evals'), { recursive: true });
writeFileSync(join(skillDir, 'SKILL.md'), '# skill\n');
writeFileSync(join(skillDir, 'evals', 'evals.json'), '{}\n');
await registerWorkspace(workspace);

const edges = readFileSync(process.env.EDGES, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
const walks = readFileSync(process.env.WALKS, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
const runs = edges[0].from.status.map((_, i) => i + 1);
const maxProgress = edges[0].from.progressLeft[0];

let compared = 0;
const failures = [];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const check = (what, code, model) => {
  compared++;
  if (!same(code, model)) failures.push(`${what}\n  code:  ${JSON.stringify(code)}\n  model: ${JSON.stringify(model)}`);
};
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setImmediate(resolve));
};

// fetch: each request waits until the walk answers it.
const requests = [];
globalThis.fetch = (url, init = {}) =>
  new Promise((resolve, reject) => requests.push({ url: String(url), method: init.method ?? 'GET', body: init.body, resolve, reject }));

const appContext = { env: 'local', theme: 'tokyonight', section: 'run', workspace: { skills: [] } };
const sorted = (xs) => [...xs].sort((a, b) => String(a).localeCompare(String(b)));
const minus = (a, b) => a.set.filter((x) => !b.set.includes(x));

// One walk's world ----------------------------------------------------------------------
let w;
const freshWorld = () => {
  w = {
    model: null,
    idOf: new Map(), // model run -> daemon runId
    runOf: new Map(), // daemon runId -> model run
    caseRun: new Map(), // case id -> model run
    posts: new Map(), // attempt -> { request, done }
    okReplies: new Map(), // attempt -> { request, done, status, payload }
    failReplies: new Map(),
    deletes: [], // { run, request, done }
    fakeOf: new Map(), // model run -> the fake runEvalsCommand call
    progress: new Map(),
    sock: { state: 'off', url: null, socket: null },
    drops: 0,
    wire: [],
  };
};

const runOfUrl = (url) => {
  const match = /\/runs\/([^/]+)$/.exec(new URL(url).pathname);
  return match ? decodeURIComponent(match[1]) : null;
};
const mapId = (id) => w.runOf.get(id) ?? `unknown ${id}`;

const daemonRequest = async (method, path, body) => {
  let reply = null;
  const context = {
    url: new URL(path, 'http://localhost'),
    port: 7357,
    readJson: async () => body,
    sendJson: (_response, status, payload) => {
      reply = { status, payload };
    },
  };
  const handled = await handleRuns({ method, headers: {} }, {}, context);
  if (!handled || !reply) throw new Error(`${method} ${path} was not answered`);
  return reply;
};

const makeSocket = () => {
  const handlers = {};
  const socket = {
    OPEN: 1,
    readyState: 1,
    send: (data) => {
      if (socket === w.sock.socket) w.wire.push(data);
    },
    on: (event, handler) => (handlers[event] ??= []).push(handler),
    close: () => {
      socket.readyState = 3;
    },
    drop: () => {
      socket.readyState = 3;
      for (const handler of handlers.close ?? []) handler();
    },
  };
  return socket;
};

// The page: update, the commands it starts, and the socket subscription following the model.
const dispatch = async (message) => {
  const result = update(w.model, message, appContext);
  w.model = result.model;
  for (const command of result.commands ?? []) {
    if (command.name !== 'StartRun' && command.name !== 'DeleteRun') continue;
    const before = requests.length;
    const done = Effect.runPromise(command.effect);
    await settle();
    if (requests.length !== before + 1) throw new Error(`${command.name} sent ${requests.length - before} requests`);
    const request = requests[requests.length - 1];
    if (command.name === 'StartRun') w.posts.set(command.args.attempt, { request, done });
    else w.deletes.push({ run: mapId(command.args.runId), request, done });
  }
  const url = Option.getOrNull(subscriptions.runSocket.modelToDependencies(w.model).maybeSocketUrl);
  if (url !== w.sock.url) {
    w.sock.socket?.drop();
    w.sock = { state: url === null ? 'off' : 'connecting', url, socket: null };
    w.wire = [];
  }
};

const frameName = (data) => {
  const frame = JSON.parse(data);
  const id = frame.type === 'run.snapshot' ? frame.run?.runId : frame.runId;
  const from = mapId(id) === mapId(runOfUrl(w.sock.url)) ? '' : `(from run ${mapId(id)}) `;
  const name = {
    'run.snapshot': `snapshot:${frame.run?.status}`,
    'case.progress': 'progress',
    'run.completed': 'completed',
    'run.cancelled': 'cancelled',
    'run.failed': 'failed',
  }[frame.type] ?? frame.type;
  return from + name;
};

const pageOf = (model) => {
  const run = model.run;
  const tag = run._tag;
  const rowRuns = new Set();
  for (const row of progressRows(run)) {
    if (row.caseId !== 'all cases') rowRuns.add(w.caseRun.get(row.caseId) ?? `unknown case ${row.caseId}`);
  }
  return {
    tag,
    attempt: tag === 'Starting' ? run.attempt : 0,
    runId: ['Streaming', 'Done', 'Failed'].includes(tag) ? mapId(run.runId) : 0,
    sock: tag === 'Streaming' ? mapId(runOfUrl(run.socketUrl)) : 0,
    rows: sorted(rowRuns),
    runAttempt: model.runAttempt,
  };
};

const codeState = () => ({
  ...pageOf(w.model),
  posts: sorted(w.posts.keys()),
  okReplies: sorted([...w.okReplies].filter(([, e]) => e.status === 201).map(([a]) => a)),
  failReplies: sorted([...w.failReplies.keys(), ...[...w.okReplies].filter(([, e]) => e.status !== 201).map(([a]) => a)]),
  deletes: sorted(w.deletes.map((d) => d.run)),
  status: runs.map((r) => (w.idOf.has(r) ? getRun(w.idOf.get(r))?.status ?? 'missing' : 'none')),
  aborted: runs.map((r) => w.fakeOf.get(r)?.options.signal.aborted ?? false),
  progressLeft: runs.map((r) => maxProgress - (w.progress.get(r) ?? 0)),
  sockState: w.sock.state,
  drops: w.drops,
  wire: w.wire.map(frameName),
});

const modelState = (s) => ({
  tag: s.tag,
  attempt: s.attempt,
  runId: s.runId,
  sock: s.sock,
  rows: sorted(s.rows.set),
  runAttempt: s.runAttempt,
  posts: sorted(s.posts.set),
  okReplies: sorted(s.okReplies.set),
  failReplies: sorted(s.failReplies.set),
  deletes: sorted(s.deletes.set),
  status: s.status,
  aborted: s.aborted,
  progressLeft: s.progressLeft,
  sockState: s.sockState,
  drops: s.drops,
  wire: s.wire,
});

// What each step of the model sends the code ----------------------------------------------
const completedResult = {
  summary: { totalCases: 1, passedCases: 1, failedCases: 0, failedAssertions: 0 },
  skills: [{ cases: [], outputDir: 'evals-runs/x' }],
};

const steps = {
  ClickRun: () => dispatch(Message.ClickedRunButton()),
  ClickStopStarting: () => dispatch(Message.ClickedRunButton()),
  ClickStopStreaming: () => dispatch(Message.ClickedRunButton()),
  ClickClear: () => dispatch(Message.ClickedRunButton()),
  StartSucceeded: async (from, to) => {
    const [a] = minus(from.okReplies, to.okReplies);
    const entry = w.okReplies.get(a);
    w.okReplies.delete(a);
    entry.request.resolve(new Response(JSON.stringify(entry.payload), { status: entry.status }));
    await dispatch(await entry.done);
  },
  StartFailed: async (from, to) => {
    const [a] = minus(from.failReplies, to.failReplies);
    const entry = w.failReplies.get(a);
    w.failReplies.delete(a);
    entry.request.reject(new TypeError('Failed to fetch'));
    await dispatch(await entry.done);
  },
  Receive: async () => {
    const data = w.wire.shift();
    const event = parseRunEvent(data);
    if (Option.isSome(event)) await dispatch(Message.ReceivedRunEvent({ event: event.value, receivedAtMs: Date.now() }));
  },
  Connect: async () => {
    const socket = makeSocket();
    w.sock = { ...w.sock, state: 'open', socket };
    subscribe(socket, runOfUrl(w.sock.url));
  },
  DropSocket: async () => {
    w.sock.socket.drop();
    w.sock = { ...w.sock, state: 'connecting', socket: null };
    w.wire = [];
    w.drops++;
  },
  DaemonStarts: async (from, to) => {
    const [a] = minus(from.posts, to.posts);
    const entry = w.posts.get(a);
    w.posts.delete(a);
    fake.nextCaseId = `case-${a}`;
    const before = fake.runs.length;
    const reply = await daemonRequest(entry.request.method, new URL(entry.request.url).pathname, JSON.parse(entry.request.body));
    await settle();
    if (reply.status === 201) {
      const id = reply.payload.runId;
      w.idOf.set(a, id);
      w.runOf.set(id, a);
      w.caseRun.set(`case-${a}`, a);
      if (fake.runs.length === before + 1) w.fakeOf.set(a, fake.runs[fake.runs.length - 1]);
    }
    w.okReplies.set(a, { ...entry, ...reply });
  },
  DaemonRejects: async (from, to) => {
    const [a] = minus(from.posts, to.posts);
    w.failReplies.set(a, w.posts.get(a));
    w.posts.delete(a);
  },
  Progress: async (from, to) => {
    const r = runs.find((x) => from.progressLeft[x - 1] !== to.progressLeft[x - 1]);
    w.progress.set(r, (w.progress.get(r) ?? 0) + 1);
    w.fakeOf.get(r).options.onProgress({ phase: 'case-start', caseId: `case-${r}` });
    await settle();
  },
  Finish: async (from, to) => {
    const r = runs.find((x) => from.status[x - 1] !== to.status[x - 1]);
    const call = w.fakeOf.get(r);
    const outcome = to.status[r - 1];
    if (outcome === 'completed') call.resolve(completedResult);
    else if (outcome === 'failed') call.reject(new Error('the model provider failed'));
    else call.reject(new EvalRunCancelledError());
    await settle();
  },
  DeleteArrives: async (from, to) => {
    const [r] = minus(from.deletes, to.deletes);
    const index = w.deletes.findIndex((d) => d.run === r);
    const [entry] = w.deletes.splice(index, 1);
    const reply = await daemonRequest(entry.request.method, new URL(entry.request.url).pathname);
    entry.request.resolve(new Response(JSON.stringify(reply.payload), { status: reply.status }));
    await dispatch(await entry.done);
  },
};

// Where the model has no step, the code must do nothing --------------------------------------
const lateFrames = (id) => [
  { type: 'run.snapshot', run: { runId: id, status: 'completed', progress: [{ caseId: 'case-late', phase: 'pass' }] }, passed: 1, total: 1 },
  { type: 'case.progress', runId: id, caseId: 'case-late', phase: 'running' },
  { type: 'run.completed', runId: id, passed: 1, total: 1 },
  { type: 'run.cancelled', runId: id, message: 'x' },
  { type: 'run.failed', runId: id, message: 'x' },
];
const probed = new Set();
const probe = async (here, label) => {
  if (probed.has(here)) return;
  probed.add(here);
  const before = codeState();
  // A frame from a socket the page has let go of: update must ignore it.
  if (w.model.run._tag !== 'Streaming') {
    for (const frame of lateFrames(w.idOf.get(1) ?? 'none')) {
      const event = parseRunEvent(JSON.stringify(frame));
      if (Option.isNone(event)) continue; // the page drops a frame it cannot read
      const result = update(w.model, Message.ReceivedRunEvent({ event: event.value, receivedAtMs: Date.now() }), appContext);
      check(`${frame.type} must do nothing from ${label}`, { page: pageOf(result.model), commands: (result.commands ?? []).map((c) => c.name) }, { page: pageOf(w.model), commands: [] });
    }
  }
  // An ended run: late progress, a second ending, or a DELETE change nothing and send nothing.
  for (const r of runs) {
    const id = w.idOf.get(r);
    if (!id || getRun(id)?.status === 'running') continue;
    updateCase(id, { caseId: `case-${r}`, phase: 'running', assertionsPassed: 0, assertionsFailed: 0, totalAssertions: 1 });
    completeRun(id, { passed: 1, total: 1 });
    cancelRun(id);
    failRun(id, 'late');
    const reply = await daemonRequest('DELETE', `/runs/${encodeURIComponent(id)}`);
    await settle();
    check(`late events for ended run ${r} must do nothing from ${label}`, { state: codeState(), cancelling: reply.payload.cancelling }, { state: before, cancelling: false });
  }
};

// Every walk, from an empty world -----------------------------------------------------------
for (const walk of walks) {
  freshWorld();
  w.model = init(appContext).model;
  await dispatch(Message.SelectedSkill({ workspaceRoot: skillDir }));
  const first = edges[walk[0]].from;
  check('the first state', codeState(), modelState(first));
  let trail = 'start';
  try {
    for (const index of walk) {
      const { action, from, to } = edges[index];
      trail += ` > ${action}`;
      await steps[action](from, to);
      const label = `${trail}`;
      check(label, codeState(), modelState(to));
      if (failures.length > 0) break;
      await probe(JSON.stringify(to), label);
      if (failures.length > 0) break;
    }
  } catch (error) {
    compared++;
    failures.push(`${trail}: the code threw ${error?.stack ?? error}`);
  }
  if (failures.length > 0) break;
}

if (failures.length > 0) {
  console.log(`differ ${failures.length} of ${compared}. The first:\n${failures.slice(0, 2).join('\n')}`);
  process.exit(1);
}
console.log(`compared ${compared} states of the Run page and the daemon`);
process.exit(0);
