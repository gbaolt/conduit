---
name: verify-canvas-sync
description: Formal check that live canvas edits are never lost and never shown before the edits they build on. Use before and after a change to how canvas edits are saved, streamed, folded, pruned, or caught up, in neon-yjs-provider.ts, yjs-outbox.ts, yjs-update-parts.ts, canvas-remote-edits.ts, canvasYjsOpeningQuery, services/messages/live.ts, append_canvas_yjs, compactCanvasYjs, or the canvasYjs live stream. Also use when a canvas loses text, shows different text to two people, or misses edits after a reconnect.
---

# Verify canvas sync

Each open canvas tab holds its own Yjs doc. Edits go through an outbox to Postgres and come back over Neon Realtime. The server folds old rows into `Canvas.yjsState` and deletes them five minutes later. An edit that is lost or arrives out of order erases text on someone's screen, often long after the cause.

This skill checks that these promises hold for every order of steps, up to the bounds below.

| Rule                        | Promise                                                             | What a person sees when it breaks                                                |
| --------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `NoSavedEditIsMissing`      | A connected tab that is caught up has every saved edit.             | Two people see different text, and nothing says so.                              |
| `NoEditShowsBeforeItsBase`  | No screen shows an edit before the edits it was typed on.           | Text disappears, because Yjs applies what the edit deletes and not what it adds. |
| `NoEditSavesBeforeItsBase`  | The database never holds an edit without the edits it was typed on. | The same, for everyone, until the missing edit is saved.                         |
| `NoTypedEditIsDropped`      | While its tab is open, a typed edit is saved or waiting to be sent. | Typed text is gone after a reload.                                               |
| `ANewOpeningGetsEverything` | Someone who opens the canvas now gets every saved edit.             | Old text is gone for good.                                                       |

## Run

```bash
node .agents/skills/verify-canvas-sync/scripts/check.mjs
```

It takes a little over a minute and needs only `pnpm install`. The checker is [tla-ts](https://www.tla-ts.com/), the `tla` package in the root `package.json`. The command does four things:

1. **It checks the real outbox.** tla-ts runs `yjs-outbox.ts` itself through every order of typing, timers, requests, failures, page hides and closing. `model/outbox.tla.ts` sets this up. The network, the timers, the window, Yjs and `splitUpdate` are stand-ins. This part has one more promise, `EveryTypedEditIsSaved`: once the network answers again, every typed edit gets saved. It then takes one guard at a time out of a copy of the file, and each of those runs must fail.
2. **It checks the whole protocol as a model**, `model/CanvasSync.tla`, in every order of steps. The model covers the server too. It then removes one guard at a time from the model, and each of those runs must fail.
3. **It runs the real `createNeonYjsProvider` and `createYjsOutbox` together** on known dangerous paths and on random steps, against a database written in the test. This part is `apps/client/src/features/canvases/lib/__tests__/canvas-sync-steps.test.ts`, and the client test suite runs it too.
4. **It compares the covered code with `coverage.json`.** Comments and layout do not count.

| Exit code | Meaning                                                                                                                                     |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 0         | Every promise holds, and the covered code is as last confirmed.                                                                             |
| 1         | A promise broke, a run without a guard still passed, or a guard in the outbox was not found. A crash also exits with 1 and prints an error. |
| 3         | Every promise holds in the model, but covered code changed. The model may not describe it.                                                  |

Only the client code runs here. For server code, a result of 3 is the only warning you get. Do not report it as a pass.

## When covered code changed

The output names each changed function and the actions that model it.

1. Read the change next to those actions in `model/CanvasSync.tla`. The comment above an action names its function.
2. If the change alters what happens in one step, or the order of steps, change the action to match the new code first. Keep one action for each thing the code does at once: one SQL statement or transaction, one response handler, one stream message.
3. If the change adds a guard, add it to the model, and add an entry to `broken` in `scripts/check.mjs` that removes it. If the guard is in the client, add its path to `PATHS` in the step test.
4. If the change alters a client step, make the database in the step test do what the server now does.
5. Run the check. Do not change a rule to make it pass.
6. When the exit code is 3 and you have confirmed that every listed function matches the model, run `node .agents/skills/verify-canvas-sync/scripts/check.mjs --accept`. It moves `syncCommit` to `HEAD` and records the code. Never run it to silence the warning. If it says "plus uncommitted changes", run it again after you commit.

If you changed a guard in `yjs-outbox.ts`, the check can say `NOT FOUND`. Quote the new code in `brokenOutbox` in `scripts/check.mjs`. If the outbox has a new guard, add an entry there.

If a covered function was renamed or moved, update `COVERED` in `scripts/coverage.mjs`. The model reads `CHECKPOINT_STALE_MS` and `YJS_RETENTION_MS` from the code, so a wrong pair fails without a model change.

## When a promise breaks

The output lists the shortest path to the break, one action per line with the values it changed. `--traces` prints the path for each removed guard too. The model and the full output of each run are in its folder under `.verify/canvas-sync/`.

A path in the real outbox is real code, so it is a bug unless a stand-in in `model/outbox.tla.ts` does something a browser cannot do. `types(1)` is one small edit, and the number in `requestFails(0,TRUE)` is the place of the request in `requests`.

A path in the protocol can also be read with `/statechart`. Give it the `CanvasSync.tla` and `CanvasSync.cfg` in the run's folder. It does not run on Windows outside WSL.

For a path in the protocol, decide whether it is a bug or a modeling error before you report it:

1. Follow the path in the code, one action at a time. An action the code cannot take in that state means that the model is wrong.
2. For a path in the client, run it on the real code. The step names are in `createWorld` in the step test.

   ```bash
   cd apps/client
   CANVAS_SYNC_STEPS="tab1 opens, tab1 waits while its checkpoint is read, tab1 gets its checkpoint, tab1 subscribes, tab1 gets an update, tab1 types" \
     pnpm exec vitest run src/features/canvases/lib/__tests__/canvas-sync-steps.test.ts
   ```

3. If the real code breaks the promise too, it is a bug. Report the path in the code's words. Add it to `PATHS`.
4. If the path is only in the server, quote the statements that allow it. No test here runs the SQL.

A random run that fails prints its seed and a shortened path. `CANVAS_SYNC_SEED=<seed> CANVAS_SYNC_RUNS=1` repeats it.

## What it does not cover

- **Bounds.** Each run of the real outbox has at most three edits, two failed requests, one page hide and one close. Each run of the protocol has at most two tabs, two compactions, four edits, two lost connections and three clock ticks, where two ticks are the five minutes that rows are kept. No run has all of these at once. `outboxRuns` and `runs` in `scripts/check.mjs` list them.
- **Assumptions.** Neon Realtime sends a full result first on every subscription, then every matching commit in commit order. A browser clock does not jump while a tab opens.
- **The order inside one message.** A full result can list its rows in any order, and Yjs needs them sorted. The model holds them as a set, so it cannot see that. `neon-yjs-provider.test.ts` covers it.
- **The provider in every order.** tla-ts checks only the outbox as real code. `createNeonYjsProvider` gets the known paths and random steps, and the model covers it as a protocol.
- **Left out.** The first seed of an empty canvas and its larger size limit (`neon-yjs-provider.test.ts` covers that), cursors, the size limit of a whole canvas, how an edit too large for one update is cut into parts (`canvas-live-restore.test.ts` and `canvas-live-large.test.ts` cover that), a closed outbox that gives up after ten failures, a killed tab, and a provider that disconnects and connects again with edits already typed.
- **What the editor does with the edits.** Text that moves on Enter, crossing edits and repairs are in `canvas-live-edits-fuzz.test.ts` and the other `canvas-live-*.test.ts` files.
- **That a tab ever finishes opening.** Only the outbox has a rule that something happens in the end.

## Updating tla-ts

The version is a pinned dev build, because 0.0.24 cannot check TypeScript files on Windows. Move to the next release once it is out. Then run the check and compare the state counts, which should not change:

```bash
pnpm add -Dw -E tla@<version>
```
