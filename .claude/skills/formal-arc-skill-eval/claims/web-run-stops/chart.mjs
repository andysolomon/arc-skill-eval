// The claim's states and steps in the words of someone using the Run page. Words only: what breaks comes from TLC.
const shown = (v) => ['Streaming', 'Done', 'Failed'].includes(v.tag);
const statusOf = (v, r) => v.status[r - 1];

const frameStep = (frame) =>
  ({
    'snapshot:completed': 'it had already completed',
    'snapshot:running': 'the run so far arrives',
    'snapshot:cancelled': 'the run so far arrives',
    'snapshot:failed': 'the run so far arrives',
    progress: 'a case starts',
    completed: 'it completes',
    cancelled: 'it was cancelled',
    failed: 'it fails',
  })[frame] ?? frame;

const pageState = (v) => {
  if (shown(v) && (v.runId !== v.runAttempt || v.rows.set.some((r) => r !== v.runAttempt))) return 'Showing an older run';
  if (v.tag === 'Done' && statusOf(v, v.runId) !== 'completed') return 'Says done, but it is not';
  if (v.tag === 'Failed' && statusOf(v, v.runId) !== 'failed') return 'Says failed, but it did not';
  return {
    Idle: 'Ready to run',
    Starting: 'Starting',
    Streaming: v.sockState === 'open' ? 'Streaming results' : 'Connecting',
    Done: 'Done, with results',
    Failed: 'Failed, with the error',
  }[v.tag];
};

const pageStep = (action, from, to) =>
  ({
    ClickRun: 'you press Run',
    ClickStopStarting: 'you press Stop',
    ClickStopStreaming: 'you press Stop',
    ClickClear: 'you press Run again',
    StartSucceeded: to.tag === 'Streaming' ? 'the daemon accepts it' : 'a reply comes after Stop',
    StartFailed: 'the daemon refuses it',
    Receive: frameStep(from.wire[0]),
    Connect: 'the socket connects',
    DropSocket: 'the socket drops',
  })[action] ?? action;

const mine = 1; // one run's life in the daemon. The other run's steps happen inside these names.
const wanted = (v) => (v.tag === 'Starting' && v.attempt === mine) || (v.tag === 'Streaming' && v.runId === mine);

const runState = (v) => {
  const s = statusOf(v, mine);
  if (s === 'none') return v.runAttempt >= mine ? 'Requested, or refused' : 'Not started';
  if (s !== 'running') return { completed: 'Completed', cancelled: 'Cancelled', failed: 'Failed' }[s];
  if (wanted(v)) return 'Running, on screen';
  if (v.aborted[mine - 1]) return 'Running, told to stop';
  if (v.deletes.set.includes(mine) || v.okReplies.set.includes(mine)) return 'Running, a stop on its way';
  return 'Running, and nobody will stop it';
};

const runStep = (action, from, to) =>
  ({
    ClickRun: 'you press Run',
    DaemonStarts: wanted(from) ? 'the daemon starts it' : 'the daemon starts it after you pressed Stop',
    DaemonRejects: 'the daemon refuses it',
    ClickStopStarting: 'you press Stop',
    ClickStopStreaming: 'you press Stop',
    ClickClear: 'you press Run again',
    StartSucceeded: to.tag === 'Streaming' && to.runId === mine ? 'the page shows it' : 'its reply comes after Stop',
    DeleteArrives: 'the DELETE arrives',
    Finish: { completed: 'its cases finish', cancelled: 'it notices the abort', failed: 'a case errors' }[statusOf(to, mine)] ?? 'it ends',
    Receive: frameStep(from.wire[0]),
  })[action] ?? action;

const runGroup = (v) => {
  const s = runState(v);
  if (s === 'Running, and nobody will stop it') return null;
  return s.startsWith('Running, on') ? 'watched' : s.startsWith('Running') ? 'stopping' : ['Completed', 'Cancelled', 'Failed'].includes(s) ? 'ended' : 'before';
};

export const charts = [
  {
    title: 'The Run page',
    state: pageState,
    step: pageStep,
    group: (v) => ({ Idle: 'idle', Starting: 'busy', Streaming: 'busy', Done: 'result', Failed: 'result' })[v.tag],
    colors: { idle: 'tan', busy: 'yellow', result: 'teal' },
  },
  {
    title: 'One run in the daemon',
    state: runState,
    step: runStep,
    group: runGroup,
    colors: { before: 'tan', watched: 'blue', stopping: 'orange', ended: 'teal' },
  },
];
