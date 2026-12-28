----------------------------- MODULE CanvasSync -----------------------------
(***************************************************************************)
(* How edits to one canvas travel between open tabs and the database.      *)
(*                                                                         *)
(* An edit is a number, in the order edits are typed. A batch is a set of  *)
(* edits, and a batch id in the code is the batch itself here, because no  *)
(* two batches of a tab hold the same edits. The function that each action *)
(* models is named above it. The skill maps functions to files.            *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets, Sequences, TLC

CONSTANTS
  Tabs,        \* open canvas tabs, each with its own Yjs doc and outbox
  Compactors,  \* server requests that run compactCanvasYjs
  MaxEdits,    \* edits typed in one run
  MaxTime,     \* clock ticks in one run
  MaxDrops,    \* lost realtime connections in one run
  Retention,   \* YJS_RETENTION_MS, in ticks
  Stale,       \* CHECKPOINT_STALE_MS, in ticks
  Faults,      \* which of "page hides", "sends fail", "tabs leave", "large edits" can happen
  Nobody,      \* holds the lock when no fold does
  Broken       \* the guard this run removes, or "nothing"

VARIABLES
  now, drops,
  base,        \* base[e]: what the doc held when e was typed. Yjs needs all of it to apply e
  \* The database
  nextId,
  saving,      \* appends that have an id and have not committed
  log,         \* rows of CanvasYjsUpdate
  folded,      \* Canvas.yjsState
  watermark, pruneThrough,
  pruneAfter,  \* 0 is NULL, 1 is YJS_PRUNE_UNARMED, and t + 2 is the time t
  foldLock,    \* the compactor that holds the canvas-yjs advisory lock
  saved,       \* every edit that ever committed. No code holds this
  comp,        \* one record per compactor: its place in the function and its local values
  \* The network
  requests,    \* appendYjs requests that can still reach the database
  \* The tabs
  outbox,      \* pending, queue, and the batch in flight
  tab          \* one record per tab: createNeonYjsProvider and its session

serverVars == <<nextId, saving, log, folded, watermark, pruneThrough, pruneAfter, foldLock, saved>>
vars == <<now, drops, base, serverVars, comp, requests, outbox, tab>>

NoBatch == {}
Edits(rows) == UNION {r.edits : r \in rows}
RowsAfter(id) == {r \in log : r.id > id}
Typed == DOMAIN base
Due(at) == at + 2
IsDue == pruneAfter >= 1 /\ pruneAfter <= Due(now)
PrefixesOf(rows) == {rs \in SUBSET rows : rs # {} /\ \A r \in rs, s \in rows : s.id < r.id => s \in rs}

IdleComp == [at |-> "idle", through |-> 0, wasNull |-> FALSE,
             from |-> 0, last |-> 0, state |-> {}, rows |-> {}, arm |-> FALSE, since |-> 0]
ClosedTab == [at |-> "closed", readAt |-> 0, state |-> {}, after |-> 0, live |-> FALSE, stream |-> <<>>,
              doc |-> {}, held |-> {}, synced |-> FALSE, catching |-> "no", again |-> FALSE]

Init ==
  /\ now = 0 /\ drops = 0 /\ base = <<>>
  /\ nextId = 1 /\ saving = {} /\ log = {} /\ folded = {} /\ watermark = 0
  /\ pruneThrough = 0 /\ pruneAfter = 0 /\ foldLock = Nobody /\ saved = {}
  /\ comp = [c \in Compactors |-> IdleComp]
  /\ requests = {}
  /\ outbox = [t \in Tabs |-> [pending |-> {}, queue |-> <<>>, sending |-> NoBatch]]
  /\ tab = [t \in Tabs |-> ClosedTab]

Tick == now < MaxTime /\ now' = now + 1 /\ UNCHANGED <<drops, base, serverVars, comp, requests, outbox, tab>>

-----------------------------------------------------------------------------
(* The database: append_canvas_yjs *)

\* The shared lock is taken before the id, so an id is never given out while a fold reads.
AppendTakesId == \E request \in requests :
  /\ foldLock = Nobody \/ Broken = "append skips the lock"
  /\ requests' = requests \ {request}
  \* ON CONFLICT ("canvasId", "batchId") DO NOTHING
  /\ IF \E r \in log \cup saving : r.tab = request.tab /\ r.edits = request.edits
     THEN UNCHANGED <<nextId, saving>>
     ELSE /\ saving' = saving \cup {[id |-> nextId, tab |-> request.tab, edits |-> request.edits]}
          /\ nextId' = nextId + 1
  /\ UNCHANGED <<now, drops, base, log, folded, watermark, pruneThrough, pruneAfter, foldLock, saved, comp, outbox, tab>>

\* The commit reaches every open stream whose query matches the row.
AppendCommits == \E row \in saving :
  /\ saving' = saving \ {row}
  /\ log' = log \cup {row}
  /\ saved' = saved \cup row.edits
  /\ tab' = [t \in Tabs |->
       IF tab[t].live /\ row.id > tab[t].after
       THEN [tab[t] EXCEPT !.stream = Append(@, [kind |-> "changes", edits |-> row.edits])]
       ELSE tab[t]]
  /\ UNCHANGED <<now, drops, base, nextId, folded, watermark, pruneThrough, pruneAfter, foldLock, comp, requests, outbox>>

-----------------------------------------------------------------------------
(* The database: compactCanvasYjs and pruneCanvasYjs *)

CompactStarts(c) ==
  /\ comp[c].at = "idle"
  /\ \/ IsDue
     \/ RowsAfter(watermark) # {}
  /\ comp' = [comp EXCEPT ![c] = [IdleComp EXCEPT
       !.at = IF IsDue /\ pruneAfter # 1 THEN "delete" ELSE "fold",
       !.through = pruneThrough,
       !.arm = IsDue]]
  /\ UNCHANGED <<now, drops, base, serverVars, requests, outbox, tab>>

\* A batch is limited, so a delete can leave rows behind. It then keeps the due time.
PruneDeletes(c) ==
  /\ comp[c].at = "delete"
  /\ LET old == {r \in log : r.id <= comp[c].through} IN
     \E gone \in (PrefixesOf(old) \cup {{}}) :
       /\ gone = {} => old = {}
       /\ log' = log \ gone
       /\ comp' = [comp EXCEPT ![c].at = IF gone = old THEN "unarm" ELSE "fold", ![c].through = 0]
  /\ UNCHANGED <<now, drops, base, nextId, saving, folded, watermark, pruneThrough, pruneAfter, foldLock, saved, requests, outbox, tab>>

PruneUnarms(c) ==
  /\ comp[c].at = "unarm"
  /\ pruneAfter' = IF watermark > pruneThrough THEN 1 ELSE 0
  /\ comp' = [comp EXCEPT ![c].at = "fold"]
  /\ UNCHANGED <<now, drops, base, nextId, saving, log, folded, watermark, pruneThrough, foldLock, saved, requests, outbox, tab>>

\* pg_try_advisory_xact_lock fails while an append or another fold holds the lock.
FoldLocks(c) ==
  /\ comp[c].at = "fold"
  /\ foldLock = Nobody
  /\ saving = {} \/ Broken = "append skips the lock"
  /\ RowsAfter(watermark) # {}
  /\ foldLock' = c
  /\ comp' = [comp EXCEPT ![c].at = "read rows", ![c].from = watermark,
                          ![c].wasNull = (pruneAfter = 0),
       ![c].since = IF Broken = "the prune clock starts before the fold commits" THEN now ELSE 0]
  /\ UNCHANGED <<now, drops, base, nextId, saving, log, folded, watermark, pruneThrough, pruneAfter, saved, requests, outbox, tab>>

FoldReadsRows(c) ==
  /\ comp[c].at = "read rows"
  /\ \E rows \in PrefixesOf(RowsAfter(comp[c].from)) :
       comp' = [comp EXCEPT ![c].at = "read state", ![c].rows = Edits(rows),
                  ![c].last = CHOOSE id \in {r.id : r \in rows} : \A r \in rows : r.id <= id]
  /\ UNCHANGED <<now, drops, base, serverVars, requests, outbox, tab>>

FoldReadsState(c) ==
  /\ comp[c].at = "read state"
  /\ comp' = [comp EXCEPT ![c].at = "write", ![c].state = folded]
  /\ foldLock' = Nobody
  /\ UNCHANGED <<now, drops, base, nextId, saving, log, folded, watermark, pruneThrough, pruneAfter, saved, requests, outbox, tab>>

\* The write holds no lock. It lands only if no other fold moved the watermark.
FoldWrites(c) ==
  /\ comp[c].at = "write"
  /\ IF watermark = comp[c].from \/ Broken = "fold writes over another fold"
     THEN /\ folded' = comp[c].state \cup comp[c].rows
          /\ watermark' = comp[c].last
          /\ pruneAfter' = IF pruneAfter = 0 THEN 1 ELSE pruneAfter
          /\ comp' = [comp EXCEPT ![c] = [IdleComp EXCEPT !.at = "arm", !.since = comp[c].since,
                                             !.arm = comp[c].arm \/ comp[c].wasNull]]
     ELSE /\ comp' = [comp EXCEPT ![c] = [IdleComp EXCEPT !.at = "arm", !.since = comp[c].since, !.arm = comp[c].arm]]
          /\ UNCHANGED <<folded, watermark, pruneAfter>>
  /\ UNCHANGED <<now, drops, base, nextId, saving, log, pruneThrough, foldLock, saved, requests, outbox, tab>>

FoldSkips(c) ==
  /\ comp[c].at = "fold"
  /\ comp' = [comp EXCEPT ![c].at = "arm"]
  /\ UNCHANGED <<now, drops, base, serverVars, requests, outbox, tab>>

ArmsPrune(c) ==
  /\ comp[c].at = "arm"
  /\ IF comp[c].arm /\ pruneAfter = 1
     THEN /\ pruneThrough' = watermark
          /\ pruneAfter' = Due(Retention + (IF Broken = "the prune clock starts before the fold commits"
                                             THEN comp[c].since ELSE now))
     ELSE UNCHANGED <<pruneThrough, pruneAfter>>
  /\ comp' = [comp EXCEPT ![c] = IdleComp]
  /\ UNCHANGED <<now, drops, base, nextId, saving, log, folded, watermark, foldLock, saved, requests, outbox, tab>>

-----------------------------------------------------------------------------
(* A tab opens and follows the canvas: createNeonYjsProvider *)

\* canvasYjsOpeningQuery takes readAt before the request.
OpenAsks(t) ==
  /\ tab[t].at = "closed" /\ outbox[t].queue = <<>>
  /\ tab' = [tab EXCEPT ![t] = [ClosedTab EXCEPT !.at = "asked", !.readAt = now]]
  /\ UNCHANGED <<now, drops, base, serverVars, comp, requests, outbox>>

OpenReads(t) ==
  /\ tab[t].at = "asked"
  /\ tab' = [tab EXCEPT ![t].at = "read", ![t].state = folded, ![t].after = watermark]
  /\ UNCHANGED <<now, drops, base, serverVars, comp, requests, outbox>>

\* startSession holds the checkpoint, then opens the stream. Its first message is every row after the watermark.
Subscribes(t) ==
  /\ tab[t].at = "read"
  /\ tab' = [tab EXCEPT ![t].at = "open", ![t].live = TRUE, ![t].held = tab[t].state, ![t].state = {},
       ![t].readAt = IF Broken = "the opening is dated when it arrives" THEN now ELSE @,
       ![t].stream = <<[kind |-> "rows", edits |-> Edits(RowsAfter(tab[t].after))]>>]
  /\ UNCHANGED <<now, drops, base, serverVars, comp, requests, outbox>>

ConnectionDrops(t) ==
  /\ tab[t].live /\ drops < MaxDrops
  /\ drops' = drops + 1
  /\ tab' = [tab EXCEPT ![t].live = FALSE, ![t].stream = <<>>]
  /\ UNCHANGED <<now, base, serverVars, comp, requests, outbox>>

Resubscribes(t) ==
  /\ tab[t].at = "open" /\ ~tab[t].live
  /\ tab' = [tab EXCEPT ![t].live = TRUE,
       ![t].stream = <<[kind |-> "rows", edits |-> Edits(RowsAfter(tab[t].after))]>>]
  /\ UNCHANGED <<now, drops, base, serverVars, comp, requests, outbox>>

\* onYjsUpdate, with catchUpWithCheckpoint inside it.
StreamDelivers(t) ==
  /\ tab[t].at = "open" /\ tab[t].stream # <<>>
  /\ LET s == tab[t]
         m == Head(s.stream)
         isRows == m.kind = "rows"
         mustCatchUp == isRows /\ IF s.synced THEN Broken # "a reconnect reads no checkpoint"
                                  ELSE now - s.readAt >= Stale
         catching == IF mustCatchUp /\ s.catching = "no" THEN "asked" ELSE s.catching
         again == s.again \/ (mustCatchUp /\ s.catching # "no"
                              /\ Broken # "a second reconnect keeps the first answer")
         held == s.held \cup m.edits
         wait == catching # "no" /\ Broken # "updates show while the checkpoint is read"
         synced == s.synced \/ (isRows /\ ~wait)
     IN tab' = [tab EXCEPT ![t] = [s EXCEPT
          !.stream = Tail(s.stream),
          !.catching = catching,
          !.again = again,
          !.held = IF wait THEN held ELSE {},
          !.doc = IF wait THEN s.doc ELSE s.doc \cup held,
          !.synced = synced,
          \* Nothing reads readAt after the first sync, so forgetting it only merges equal states.
          !.readAt = IF synced THEN 0 ELSE s.readAt]]
  /\ UNCHANGED <<now, drops, base, serverVars, comp, requests, outbox>>

CatchUpReads(t) ==
  /\ tab[t].catching = "asked"
  /\ tab' = [tab EXCEPT ![t].catching = "read", ![t].state = folded]
  /\ UNCHANGED <<now, drops, base, serverVars, comp, requests, outbox>>

CatchUpArrives(t) ==
  /\ tab[t].catching = "read"
  /\ LET s == tab[t] IN
     tab' = [tab EXCEPT ![t] = IF s.again
       THEN [s EXCEPT !.again = FALSE, !.catching = "asked", !.state = {}]
       ELSE [s EXCEPT !.catching = "no", !.state = {}, !.held = {}, !.synced = TRUE, !.readAt = 0,
                      !.doc = s.doc \cup s.held \cup s.state]]
  /\ UNCHANGED <<now, drops, base, serverVars, comp, requests, outbox>>

-----------------------------------------------------------------------------
(* A tab types and saves: createYjsOutbox *)

Types(t) ==
  /\ tab[t].synced /\ Cardinality(Typed) < MaxEdits
  /\ LET e == Cardinality(Typed) + 1 IN
     /\ base' = Append(base, [tab |-> t, on |-> tab[t].doc])
     /\ tab' = [tab EXCEPT ![t].doc = @ \cup {e}]
     /\ outbox' = [outbox EXCEPT ![t].pending = @ \cup {e}]
  /\ UNCHANGED <<now, drops, serverVars, comp, requests>>

\* formBatches. A size limit can cut the pending edits in two, in the order they were typed.
Batches(pending) ==
  IF pending = {} THEN {<<>>}
  ELSE {<<pending>>} \cup IF "large edits" \notin Faults THEN {} ELSE
       {<<{e \in pending : e < cut}, {e \in pending : e >= cut}>> :
          cut \in {e \in pending : \E f \in pending : f < e}}

Flushes(t) ==
  /\ outbox[t].pending # {} /\ outbox[t].sending = NoBatch /\ outbox[t].queue = <<>>
  /\ \E batches \in Batches(outbox[t].pending) :
       outbox' = [outbox EXCEPT ![t].pending = {}, ![t].queue = batches]
  /\ UNCHANGED <<now, drops, base, serverVars, comp, requests, tab>>

\* sendHead. One request is in flight at a time, and it is always for the oldest batch.
Sends(t) ==
  /\ outbox[t].queue # <<>>
  /\ outbox[t].sending = NoBatch
  /\ LET n == IF Broken = "batches go out together" THEN Len(outbox[t].queue) ELSE 1 IN
     requests' = requests \cup {[tab |-> t, edits |-> outbox[t].queue[i]] : i \in 1..n}
  /\ outbox' = [outbox EXCEPT ![t].sending = Head(outbox[t].queue)]
  /\ UNCHANGED <<now, drops, base, serverVars, comp, tab>>

\* A page hide can have merged this batch into the one that now heads the queue.
SendSucceeds(t) ==
  /\ outbox[t].sending # NoBatch /\ outbox[t].sending \subseteq saved
  /\ [tab |-> t, edits |-> outbox[t].sending] \notin requests
  /\ outbox' = [outbox EXCEPT ![t].sending = NoBatch,
       ![t].queue = IF @ # <<>> /\ (Head(@) = outbox[t].sending \/ Broken = "any answer clears the queue head")
                    THEN Tail(@) ELSE @]
  /\ UNCHANGED <<now, drops, base, serverVars, comp, requests, tab>>

\* The request can still reach the database after the browser gave up on it.
SendFails(t) ==
  /\ "sends fail" \in Faults
  /\ outbox[t].sending # NoBatch
  /\ outbox' = [outbox EXCEPT ![t].sending = NoBatch]
  /\ UNCHANGED <<now, drops, base, serverVars, comp, requests, tab>>

\* flushOnPageHide. The keepalive limit can leave the newest batches in the queue.
PageHides(t) ==
  /\ "page hides" \in Faults
  /\ tab[t].at = "open"
  /\ outbox[t].pending # {} \/ outbox[t].queue # <<>>
  /\ \E more \in Batches(outbox[t].pending) :
     LET queue == outbox[t].queue \o more IN
     \E n \in 1..Len(queue) :
       LET merged == UNION {queue[i] : i \in 1..n}
           sent == IF Broken = "a page hide sends only the newest edits" THEN queue[Len(queue)] ELSE merged
       IN /\ requests' = requests \cup {[tab |-> t, edits |-> sent]}
          /\ outbox' = [outbox EXCEPT ![t].pending = {},
                          ![t].queue = <<merged>> \o SubSeq(queue, n + 1, Len(queue))]
  /\ UNCHANGED <<now, drops, base, serverVars, comp, tab>>

\* The tab closes or opens a fresh doc. close() sends on what is left.
Leaves(t) ==
  /\ "tabs leave" \in Faults
  /\ tab[t].at = "open"
  /\ tab' = [tab EXCEPT ![t] = ClosedTab]
  /\ \E more \in Batches(outbox[t].pending) :
       outbox' = [outbox EXCEPT ![t].pending = {}, ![t].queue = @ \o more]
  /\ UNCHANGED <<now, drops, base, serverVars, comp, requests>>

-----------------------------------------------------------------------------
Next ==
  \/ Tick
  \/ AppendTakesId
  \/ AppendCommits
  \/ \E c \in Compactors : CompactStarts(c)
  \/ \E c \in Compactors : PruneDeletes(c)
  \/ \E c \in Compactors : PruneUnarms(c)
  \/ \E c \in Compactors : FoldLocks(c)
  \/ \E c \in Compactors : FoldReadsRows(c)
  \/ \E c \in Compactors : FoldReadsState(c)
  \/ \E c \in Compactors : FoldWrites(c)
  \/ \E c \in Compactors : FoldSkips(c)
  \/ \E c \in Compactors : ArmsPrune(c)
  \/ \E t \in Tabs : OpenAsks(t)
  \/ \E t \in Tabs : OpenReads(t)
  \/ \E t \in Tabs : Subscribes(t)
  \/ \E t \in Tabs : ConnectionDrops(t)
  \/ \E t \in Tabs : Resubscribes(t)
  \/ \E t \in Tabs : StreamDelivers(t)
  \/ \E t \in Tabs : CatchUpReads(t)
  \/ \E t \in Tabs : CatchUpArrives(t)
  \/ \E t \in Tabs : Types(t)
  \/ \E t \in Tabs : Flushes(t)
  \/ \E t \in Tabs : Sends(t)
  \/ \E t \in Tabs : SendSucceeds(t)
  \/ \E t \in Tabs : SendFails(t)
  \/ \E t \in Tabs : PageHides(t)
  \/ \E t \in Tabs : Leaves(t)

\* Tabs are interchangeable, and so are compactors.
Symmetry == Permutations(Tabs) \cup Permutations(Compactors)

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
(* The promises *)

InStream(t) == UNION {tab[t].stream[i].edits : i \in 1..Len(tab[t].stream)}
InQueue(t) == UNION {outbox[t].queue[i] : i \in 1..Len(outbox[t].queue)}

\* A reconnected stream starts with a "rows" message, and the tab catches up when that arrives.
CaughtUp(t) ==
  /\ tab[t].live /\ tab[t].synced /\ tab[t].catching = "no"
  /\ \A i \in 1..Len(tab[t].stream) : tab[t].stream[i].kind = "changes"

\* A connected tab that is caught up has every saved edit, or has it on the way.
NoSavedEditIsMissing ==
  \A t \in Tabs : CaughtUp(t) => saved \subseteq tab[t].doc \cup InStream(t)

\* No screen shows an edit before the edits it was typed on. Yjs would apply only its deletions.
NoEditShowsBeforeItsBase ==
  \A t \in Tabs : \A e \in tab[t].doc : base[e].on \subseteq tab[t].doc

\* The database never holds an edit without the edits it was typed on.
NoEditSavesBeforeItsBase ==
  \A e \in saved : base[e].on \subseteq saved

\* While its tab is open, a typed edit is saved or still in the outbox.
NoTypedEditIsDropped ==
  \A e \in Typed :
    LET t == base[e].tab IN
    tab[t].at = "open" /\ e \in tab[t].doc => e \in saved \cup outbox[t].pending \cup InQueue(t)

\* Someone who opens the canvas now gets every saved edit.
ANewOpeningGetsEverything == saved \subseteq folded \cup Edits(RowsAfter(watermark))
=============================================================================
