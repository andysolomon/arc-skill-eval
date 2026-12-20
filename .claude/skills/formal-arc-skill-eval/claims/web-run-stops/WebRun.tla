------------------------------- MODULE WebRun -------------------------------
\* The web app's Run page, the daemon that runs the evals, and the loopback
\* network between them. One page, one browser tab.
\*
\*   web/src/page/run/update.ts        the Run button, the POST reply, frames
\*   web/src/page/run/lifecycle.ts     applyEvent: what each frame does
\*   web/src/page/run/subscription.ts  the socket follows model.run.socketUrl
\*   web/daemon/src/runner.mjs         startRun, abortRun, how a run ends
\*   web/daemon/src/state.mjs          run status and the frames it emits
\*   web/daemon/src/ws.mjs             subscribe: snapshot, then the end frame
\*   web/daemon/src/routes/runs.mjs    POST /runs and DELETE /runs/<id>
\*
\* A run's id is the attempt number of the click that started it: the daemon
\* makes at most one run per POST, and the page sends one POST per attempt.
\* Every step of the page is one update. Foldkit publishes the new model and
\* restarts the socket subscription in microtasks, before the browser hands
\* it the next network event, so the socket follows the page in the same step.
EXTENDS Naturals, Sequences, FiniteSets
CONSTANTS MaxAttempts, MaxDrops, MaxProgress

Runs == 1..MaxAttempts
None == 0
Ended == {"completed", "cancelled", "failed"}

VARIABLES
  tag,         \* model.run._tag
  attempt,     \* Starting.attempt, else None
  runId,       \* Streaming, Done or Failed: runId, else None
  sock,        \* the run in Streaming.socketUrl, else None
  rows,        \* the runs whose frames made the progress rows on screen
  runAttempt,  \* model.runAttempt
  posts,       \* attempts whose POST /runs the daemon has not read yet
  okReplies,   \* attempts whose 201 is on its way back
  failReplies, \* attempts whose POST failed: a 400, or the daemon is down
  deletes,     \* runs whose DELETE /runs/<id> is on its way
  status,      \* the daemon's run.status, "none" before createRun
  aborted,     \* the run's AbortController was aborted
  progressLeft,\* case.progress frames the run may still emit
  sockState,   \* "off": no subscription; "connecting"; "open"
  drops,       \* how many times the socket has dropped
  wire         \* frames the daemon sent on the open socket, not yet handled

vars == <<tag, attempt, runId, sock, rows, runAttempt, posts, okReplies, failReplies,
          deletes, status, aborted, progressLeft, sockState, drops, wire>>
page == <<tag, attempt, runId, sock, rows, runAttempt>>
net == <<posts, okReplies, failReplies, deletes>>
daemon == <<status, aborted, progressLeft>>
socket == <<sockState, drops, wire>>

Frames == {"snapshot:running", "snapshot:completed", "snapshot:cancelled", "snapshot:failed",
           "progress", "completed", "cancelled", "failed"}

TypeOK ==
  /\ tag \in {"Idle", "Starting", "Streaming", "Done", "Failed"}
  /\ attempt \in Runs \cup {None} /\ runId \in Runs \cup {None} /\ sock \in Runs \cup {None}
  /\ rows \subseteq Runs /\ runAttempt \in 0..MaxAttempts
  /\ posts \subseteq Runs /\ okReplies \subseteq Runs /\ failReplies \subseteq Runs /\ deletes \subseteq Runs
  /\ status \in [Runs -> {"none", "running"} \cup Ended] /\ aborted \in [Runs -> BOOLEAN]
  /\ progressLeft \in [Runs -> 0..MaxProgress]
  /\ sockState \in {"off", "connecting", "open"} /\ drops \in 0..MaxDrops
  /\ wire \in Seq(Frames)

Init ==
  /\ tag = "Idle" /\ attempt = None /\ runId = None /\ sock = None /\ rows = {} /\ runAttempt = 0
  /\ posts = {} /\ okReplies = {} /\ failReplies = {} /\ deletes = {}
  /\ status = [r \in Runs |-> "none"] /\ aborted = [r \in Runs |-> FALSE]
  /\ progressLeft = [r \in Runs |-> MaxProgress]
  /\ sockState = "off" /\ drops = 0 /\ wire = <<>>

\* The page leaves Streaming: the subscription closes the socket.
Unsubscribe == sockState' = "off" /\ wire' = <<>> /\ sock' = None
ToIdle == tag' = "Idle" /\ attempt' = None /\ runId' = None /\ rows' = {}

\* The page ---------------------------------------------------------------------
\* Run, from Idle: StartRun posts the composer.
ClickRun ==
  /\ tag = "Idle" /\ runAttempt < MaxAttempts
  /\ tag' = "Starting" /\ attempt' = runAttempt + 1 /\ runAttempt' = runAttempt + 1
  /\ posts' = posts \cup {runAttempt + 1}
  /\ UNCHANGED <<runId, sock, rows, okReplies, failReplies, deletes, daemon, socket>>

\* Stop, while the POST is out: the page forgets the attempt.
ClickStopStarting ==
  /\ tag = "Starting"
  /\ ToIdle
  /\ UNCHANGED <<sock, runAttempt, net, daemon, socket>>

\* Stop, while streaming: DeleteRun for the run on screen.
ClickStopStreaming ==
  /\ tag = "Streaming"
  /\ deletes' = deletes \cup {runId}
  /\ ToIdle /\ Unsubscribe
  /\ UNCHANGED <<runAttempt, posts, okReplies, failReplies, daemon, drops>>

\* Run again, from a finished result: back to Idle.
ClickClear ==
  /\ tag \in {"Done", "Failed"}
  /\ ToIdle
  /\ UNCHANGED <<sock, runAttempt, net, daemon, socket>>

\* SucceededStartRun: accepted only for the attempt the page is waiting for.
StartSucceeded(a) ==
  /\ a \in okReplies
  /\ okReplies' = okReplies \ {a}
  /\ IF tag = "Starting" /\ attempt = a
       THEN /\ tag' = "Streaming" /\ attempt' = None /\ runId' = a /\ sock' = a
            /\ sockState' = "connecting" /\ deletes' = deletes
            /\ UNCHANGED <<rows, wire>>
       ELSE /\ deletes' = deletes \cup {a}
            /\ UNCHANGED <<tag, attempt, runId, sock, rows, sockState, wire>>
  /\ UNCHANGED <<runAttempt, posts, failReplies, daemon, drops>>

\* FailedStartRun: an alert, for the attempt the page is waiting for.
StartFailed(a) ==
  /\ a \in failReplies
  /\ failReplies' = failReplies \ {a}
  /\ IF tag = "Starting" /\ attempt = a THEN ToIdle ELSE UNCHANGED <<tag, attempt, runId, rows>>
  /\ UNCHANGED <<sock, runAttempt, posts, okReplies, deletes, daemon, socket>>

\* ReceivedRunEvent: applyEvent on the first frame from the socket.
Receive ==
  /\ sockState = "open" /\ wire # <<>> /\ tag = "Streaming"
  /\ LET f == Head(wire) IN
     CASE f = "snapshot:completed" ->
            tag' = "Done" /\ runId' = sock /\ rows' = rows \cup {sock} /\ Unsubscribe
       [] f \in {"snapshot:running", "snapshot:cancelled", "snapshot:failed"} ->
            runId' = sock /\ rows' = rows \cup {sock} /\ wire' = Tail(wire)
            /\ UNCHANGED <<tag, sock, sockState>>
       [] f = "progress" ->
            rows' = rows \cup {sock} /\ wire' = Tail(wire) /\ UNCHANGED <<tag, runId, sock, sockState>>
       [] f = "completed" ->
            tag' = "Done" /\ runId' = sock /\ rows' = rows /\ Unsubscribe
       [] f = "cancelled" ->
            ToIdle /\ Unsubscribe
       [] f = "failed" ->
            tag' = "Failed" /\ runId' = runId /\ rows' = rows /\ Unsubscribe
  /\ UNCHANGED <<attempt, runAttempt, net, daemon, drops>>

\* The socket ---------------------------------------------------------------------
\* subscribe: one run.snapshot, then the end frame if the run has ended.
Connect ==
  /\ sockState = "connecting"
  /\ sockState' = "open"
  /\ wire' = <<"snapshot:" \o status[sock]>> \o (IF status[sock] \in Ended THEN <<status[sock]>> ELSE <<>>)
  /\ UNCHANGED <<page, net, daemon, drops>>

\* The socket closes; the stream waits a second and connects again.
DropSocket ==
  /\ sockState = "open" /\ drops < MaxDrops
  /\ sockState' = "connecting" /\ wire' = <<>> /\ drops' = drops + 1
  /\ UNCHANGED <<page, net, daemon>>

\* The daemon ---------------------------------------------------------------------
\* A frame reaches the page only over an open socket for its run.
Emit(r, f) == wire' = IF sockState = "open" /\ sock = r THEN Append(wire, f) ELSE wire

\* POST /runs: createRun, startRun, then the 201.
DaemonStarts(a) ==
  /\ a \in posts
  /\ posts' = posts \ {a} /\ okReplies' = okReplies \cup {a}
  /\ status' = [status EXCEPT ![a] = "running"]
  /\ UNCHANGED <<page, failReplies, deletes, aborted, progressLeft, socket>>

\* POST /runs answers 400, or never reaches a daemon: no run.
DaemonRejects(a) ==
  /\ a \in posts
  /\ posts' = posts \ {a} /\ failReplies' = failReplies \cup {a}
  /\ UNCHANGED <<page, okReplies, deletes, daemon, socket>>

\* onProgress: updateCase sends case.progress while the run is running.
Progress(r) ==
  /\ status[r] = "running" /\ progressLeft[r] > 0
  /\ progressLeft' = [progressLeft EXCEPT ![r] = @ - 1]
  /\ Emit(r, "progress")
  /\ UNCHANGED <<page, net, status, aborted, sockState, drops>>

\* runEvalsCommand settles. Once aborted it ends cancelled, or completed when the
\* abort came after the last case; a run nobody aborted completes or fails.
Finish(r, outcome) ==
  /\ status[r] = "running"
  /\ outcome \in (IF aborted[r] THEN {"cancelled", "completed"} ELSE {"completed", "failed"})
  /\ status' = [status EXCEPT ![r] = outcome]
  /\ Emit(r, outcome)
  /\ UNCHANGED <<page, net, aborted, progressLeft, sockState, drops>>

\* DELETE /runs/<id>: abortRun aborts the controller while the run is running.
DeleteArrives(r) ==
  /\ r \in deletes
  /\ deletes' = deletes \ {r}
  /\ aborted' = [aborted EXCEPT ![r] = IF status[r] = "running" THEN TRUE ELSE @]
  /\ UNCHANGED <<page, posts, okReplies, failReplies, status, progressLeft, socket>>

Next ==
  \/ ClickRun
  \/ ClickStopStarting
  \/ ClickStopStreaming
  \/ ClickClear
  \/ \E a \in Runs : StartSucceeded(a)
  \/ \E a \in Runs : StartFailed(a)
  \/ Receive
  \/ Connect
  \/ DropSocket
  \/ \E a \in Runs : DaemonStarts(a)
  \/ \E a \in Runs : DaemonRejects(a)
  \/ \E r \in Runs : Progress(r)
  \/ \E r \in Runs : \E o \in Ended : Finish(r, o)
  \/ \E r \in Runs : DeleteArrives(r)

\* Every request is answered and every reply handled, the socket connects and its
\* frames are handled, a DELETE arrives, and every run ends in the end.
Fairness ==
  /\ WF_vars(Connect) /\ WF_vars(Receive)
  /\ \A a \in Runs : WF_vars(DaemonStarts(a) \/ DaemonRejects(a))
                     /\ WF_vars(StartSucceeded(a)) /\ WF_vars(StartFailed(a))
  /\ \A r \in Runs : WF_vars(DeleteArrives(r)) /\ WF_vars(\E o \in Ended : Finish(r, o))

Spec == Init /\ [][Next]_vars /\ Fairness

\* Promises ------------------------------------------------------------------------
Wanted(r) == (tag = "Starting" /\ attempt = r) \/ (tag = "Streaming" /\ runId = r)

\* A run the page no longer shows is stopped: it has been aborted, or a DELETE or a reply that will send one is on its way.
StopReachesDaemon ==
  \A r \in Runs : (status[r] = "running" /\ ~Wanted(r)) => (aborted[r] \/ r \in deletes \/ r \in okReplies)

\* What the page shows belongs to the run you started last: no rows or result from an older run.
ShowsItsOwnRun ==
  tag \in {"Streaming", "Done", "Failed"} => runId = runAttempt /\ rows \subseteq {runAttempt}

\* A result says what the daemon did: Done only for a completed run, Failed only for a failed one.
ResultIsTrue ==
  /\ tag = "Done" => status[runId] = "completed"
  /\ tag = "Failed" => status[runId] = "failed"

\* The page does not spin for ever: a run you start ends in a result, an alert or Idle.
Settles == tag \in {"Starting", "Streaming"} ~> tag \notin {"Starting", "Streaming"}
=============================================================================
