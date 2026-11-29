# Canvas realtime on Neon plan

Canvas multiplayer moves from Liveblocks to Neon Realtime, so chat and canvases share one realtime stack and one secret.
Editors keep the same Lexical and Yjs editing, cursors, presence avatars, and comment and history refresh.
Every acknowledged edit lands in Postgres as a Yjs update, so a vendor room no longer holds the only live copy.
The rule is that no PR after N1 merges unless N1's latency gate passed, keystroke to remote render under 200 ms at p95.
PRs in order are N1 (append log, streams, and latency gate), N2 (comment and version live queries), N3 (Neon Yjs provider, awareness, and room import), and N4 (delete Liveblocks).

## How to read this

One box is one unit of work. Every box names the evidence that checks it. A nested box is a sub-step of the box above it. Check a box only when its evidence exists, a file, a log line, a screenshot, a test run, or a SHA. The body is a how-to. The appendices explain and record.

The program runs `C:\Users\Admin\.claude\plugins\cache\cursor-plugins\pstack\0.15.34\skills\poteto-mode\playbooks/autopilot-stack.md`, because the four PRs are sequenced and the operator reviews before landing. The root builds one base-chained stack on `staging`. The operator lands every PR. N2 and N3 are review-gated and stop at stack-ready until the operator approves in chat. N3's production room import and N4's production check are operator items, because N3's import deletes Liveblocks rooms.

Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

## Program checklist

### Arm the program

- [ ] State the protocol and this plan to the operator, then stop. Start execution only on the operator's explicit go.
- [ ] Ask the operator before spawning any Opus subagent at high or xhigh effort, per `C:\Users\Admin\.claude\rules\pstack-models.md`. Record the answer in the decision trail.
- [ ] Read these at program start. Re-read them at every tick.
  - [ ] `git show origin/main:docs/plans/m4-canvas.md`, the canvas plan of record this program amends.
  - [ ] `git show origin/main:AGENTS.md`
  - [ ] The local pstack copies under `C:\Users\Admin\.claude\plugins\cache\cursor-plugins\pstack\0.15.34\skills\`, namely `poteto-mode/playbooks/autopilot-stack.md`, `poteto-mode/playbooks/autopilot-full.md`, `swarm/SKILL.md`, `poteto-mode/playbooks/opening-a-pr.md`, `poteto-mode/playbooks/shipping.md`, and `show-me-your-work/SKILL.md`.
  - [ ] The control skill `.agents/skills/verify-conduit/SKILL.md` from the `staging` head.
  - [ ] The repo skills `conduit-database`, `conduit-structure`, `orpc-contract`, and `nestjs-best-practices`.
- [ ] On the operator's go, arm the audit tick as `/loop 1h` with the tick prompt below. Never leave the cadence to memory.
- [ ] Use this tick prompt, verbatim. "Re-read the execution playbook from trunk. Audit the operation against it and fix drift in this tick. Probe every active lane and judge progress by side effects only. Stand down a stuck lane and dispatch its replacement now. Then post a short status message to the operator in chat only when the audit found a tracked change that no earlier status message reported, such as a PR opened, a code-ready head, a round launched or closed, a verdict, a merge, a stuck agent and the action taken, a blocker added or cleared, or a decision only the operator can make. Name every such change and nothing else. Do not repeat a table, the merged list, or an unchanged blocker. If the audit found none, end the turn with no reply text. Either way, log this tick's row in your decision trail. The row names the items reported, or none."
- [ ] On the operator's hold or stand-down, send every owner a zero-writes order at once.

### Spawn owners

- [ ] Spawn one owner per PR with the full lifecycle the execution playbook names. Owners use `subagent_type` `pstack:poteto-agent` on `sonnet` at high effort, per the `feature, refactoring` line in the models rule.
- [ ] Follow this dependency graph. Start dependent work only after its parent is stack-ready, and branch it from the parent branch.
  - [ ] N1 is first. It branches from `staging`.
  - [ ] Stop the program if N1's perf rule fails. Report the measured p95 to the operator and close the program with Liveblocks in place.
  - [ ] N2 after N1. N2 branches from N1's branch.
  - [ ] N3 after N2. N3 branches from N2's branch.
  - [ ] N4 after N3 is landed, deployed, and imported in production. N4 branches from N3's branch, or from `staging` if N3 has landed by then.
- [ ] Hold the file boundaries.
  - [ ] N1 touches only `apps/server/database/**`, `apps/server/src/canvases/**`, `apps/server/src/realtime/**`, `apps/server/src/infrastructure/security/**`, `apps/server/scripts/measure-canvas-sync.ts`, `apps/server/package.json`, `pnpm-lock.yaml`, and `packages/contract/src/**`.
  - [ ] N2 touches only `apps/server/database/**`, the comment, version, and canvas repositories in `apps/server/src/canvases/`, `apps/server/src/realtime/**`, `packages/contract/src/schemas/realtime.ts`, and the comment and history files in `apps/client/src/features/canvases/`.
  - [ ] N3 touches only `apps/client/src/features/canvases/**`, `apps/client/src/services/canvases/**`, `apps/client/src/services/messages/live.ts`, `apps/client/package.json`, `apps/client/scripts/measure-canvas-keystroke.py`, `apps/server/src/canvases/**`, `apps/server/scripts/import-liveblocks-rooms.ts`, `apps/server/database/**`, `pnpm-lock.yaml`, and `packages/contract/src/**`.
  - [ ] N4 touches only the files in its Files block.
- [ ] Hold the review gate. N2 and N3 change an interaction. They wait for the operator's review in chat with screenshots and a video before landing.

### PR mechanics, for every PR

- [ ] Resolve the forge once. Default to `gh`; if `command -v origin` succeeds and Origin can resolve the repository, use `origin pr` for every PR operation. Record any fallback to `gh`. Never require `gt`.
- [ ] Open the PR ready, never draft, per **Opening a PR**. Use `gh pr create --base staging` for N1. A stack child targets its parent branch.
- [ ] Run `pnpm lint` and `pnpm typecheck` once before the PR-facing push. Push with hooks on.
- [ ] Run `/deslop` before each commit and `/no-comments` before review.
- [ ] Triage every Bugbot and security-reviewer comment per `C:\Users\Admin\.claude\plugins\cache\cursor-plugins\pstack\0.15.34\skills\poteto-mode\references\bugbot-triage.md`.
- [ ] Write commit messages as conventional commits with every body line under 100 characters.
- [ ] Apply every migration to the dev Neon branch only, per `conduit-database`. Never seed or migrate production from a lane.
- [ ] Rebase onto current trunk before the code-ready report and babysit. Keep that merge base in fix rounds. Rebase again only at merge prep, on a `git merge-tree` conflict with trunk, or on a CI failure that comes from a change on trunk.

### Verdict and merge, for every PR

- [ ] A full swarm runs once, at the code-ready head. Another full swarm runs only for new behavior, a redesign, or a large new diff. A rebase, a merge-conflict resolution, or a minor fix gets a single verifier at the new head. Run each full swarm per the local `swarm/SKILL.md`. One gates lane. The ten live lanes from the PR's **Verify, live** block. The perf lane from its **Verify, perf** block. Two or more audit lanes, each with its own focus, that read the diff and the receipts and distrust the PR body. The root audits the receipts in the stack-ready report before the verdict.
- [ ] Clean only when every lane is `PASS`. Findings go back to the owner, including a defect that a lane filed as a note. A new head gets a fresh verdict, except for results that stay valid under the patch-id rule in `playbooks/shipping.md`.
- [ ] Append each clean PR to the stack with its base set to its parent branch, per step 2 of `playbooks/autopilot-stack.md`. The operator lands the stack bottom-up. A link whose patch-id is unchanged after a rebase keeps its verdict, per `playbooks/shipping.md`.

### Boot recipe, for every live lane

Each live lane runs in its own git worktree at the PR head. Lanes share one booted stack per head and run one at a time, because the client binds port 3000 and the API binds port 3333. Drive the browser through `.agents/skills/verify-conduit/scripts/drive.py`. Drive CLI lanes by running the named script.

- [ ] `git fetch origin <head-branch> && git checkout <head SHA>`.
- [ ] Run `pnpm install`, then `pnpm db:migrate` against the dev Neon branch.
- [ ] Start the client on 3000 and the API on 3333 per `verify-conduit`. Wait until `GET http://localhost:3333/health` returns 200 and the canvas list page renders.
- [ ] Sign up two test accounts, `delivered+n<pr>a@resend.dev` and `delivered+n<pr>b@resend.dev`, mark both verified in the dev database, and add both to one test workspace and one test canvas. List the test data in the lane report.
- [ ] Deliver input only through `drive.py` commands or the named script. Read-only diagnostics are the API log, the browser console, and `SELECT` queries on the dev branch.
- [ ] Save every screenshot to `$TEMP/swarm-<pr-id>/worker-<n>/<slug>.png` and return the paths with the report.

## Add the update log, the canvas streams, and the latency gate (N1)

**Depends on.** None.

**Files.**

- [ ] Edit `apps/server/database/schema.prisma`.
- [ ] Create `apps/server/database/migrations/28_canvas_yjs_log/migration.sql`.
- [ ] Edit `packages/contract/src/schemas/canvases.ts`, `packages/contract/src/contracts/canvases.ts`, and `packages/contract/src/contract.ts`.
- [ ] Edit `packages/contract/src/schemas/realtime.ts`.
- [ ] Edit `apps/server/src/canvases/application/canvases.service.ts`.
- [ ] Edit `apps/server/src/canvases/domain/canvases.repository.ts`.
- [ ] Edit `apps/server/src/canvases/infrastructure/prisma-canvases.repository.ts`.
- [ ] Edit `apps/server/src/canvases/presentation/canvases.controller.ts`.
- [ ] Edit `apps/server/src/canvases/canvases.module.ts` to export `CanvasesService`.
- [ ] Edit `apps/server/src/realtime/realtime.module.ts` to import `CanvasesModule`.
- [ ] Edit `apps/server/src/realtime/application/live-streams.ts` and `apps/server/src/realtime/application/realtime.service.ts`.
- [ ] Edit `apps/server/src/realtime/domain/live-queries.port.ts` if a parameter type changes.
- [ ] Edit `apps/server/src/infrastructure/security/procedure.middleware.ts`.
- [ ] Edit `apps/server/package.json` and `pnpm-lock.yaml` to add `yjs` and to pin `@neon/realtime` to `0.2.0`.
- [ ] Create `apps/server/scripts/measure-canvas-sync.ts`.

**Build.**

- [ ] Add the model `CanvasYjsUpdate` with `id BigInt @id @default(autoincrement())`, `canvasId`, `clientId BigInt`, `batchId String`, `update Bytes`, and `createdAt`. Add `@@unique([canvasId, batchId])` and `@@index([canvasId, id])`.
- [ ] Add `yjsState Bytes?` and `yjsWatermark BigInt @default(0)` to `Canvas`.
- [ ] Add the model `CanvasAwareness` with `canvasId`, `clientId BigInt`, `userId`, `canWrite Boolean`, `update Bytes`, and `seenAt`. Add `@@id([canvasId, clientId])`. Yjs client ids are unsigned 32-bit numbers, which overflow a Postgres `integer`.
- [ ] Send every `BigInt` across oRPC and live query parameters as a decimal string, and cast it with `::bigint` in SQL.
- [ ] Add `canvases.openYjs` to the contract. It reads `yjsState` and `yjsWatermark` from the one `Canvas` row, so both come from one snapshot. It requires read access through `authorizedCanvas`.
- [ ] Add `canvases.appendYjs` to the contract. It takes `canvasId`, `clientId`, `batchId`, and `update` as base64. It requires edit access through `authorizedCanvas`. It takes `pg_advisory_xact_lock_shared(hashtext(canvasId))`, then inserts with `ON CONFLICT ("canvasId", "batchId") DO NOTHING`.
- [ ] Add `canvases.setAwareness` and `canvases.clearAwareness` to the contract. Read access is enough, matching today's `room:presence:write`. The server sets `userId` and `canWrite` from the session and the canvas access, never from the payload. `setAwareness` upserts one row and deletes rows on the canvas whose `seenAt` is older than 60 seconds. `clearAwareness` deletes only the viewer's own row.
- [ ] Add `compactCanvasYjs` in `prisma-canvases.repository.ts`. `appendYjs` calls it after commit when the canvas has more than 500 rows after the watermark. It takes `pg_try_advisory_xact_lock(hashtext(canvasId))`, which fails while any append holds the shared lock, so no uncommitted lower id exists while it runs. It picks `X` as the highest id whose row is older than 5 minutes, merges `yjsState` with every row whose id is at most `X` through `Y.mergeUpdates`, sets `yjsWatermark` to `X`, and deletes those rows, in one transaction. A caller that fails the lock returns without compacting.
- [ ] Add the stream kinds `canvasYjs { canvasId, after }` and `canvasAwareness { canvasId }` to `LiveStreamSchema`.
- [ ] Add their SQL to `queryFor` in `live-streams.ts`. `canvasYjs` selects `id`, `"clientId"`, and `update` where `"canvasId" = $1 AND id > $2::bigint`. The subscriber passes `after` as the `yjsWatermark` it read, not the highest id it saw, because ids can commit out of order. `$2` stays fixed per subscription, so renewals keep one `queryFingerprint`. `canvasAwareness` selects every row for the canvas.
- [ ] Make `realtime.service.ts` `seal` check canvas read access for both kinds through `CanvasesService`, the same rule `liveblocksAuth` applies today.
- [ ] Add `arcjet.collaboration`, a separate per-user limit, and chain it on `appendYjs`, `setAwareness`, and `clearAwareness`. Set its value from the probe's measured request rate with two times headroom.
- [ ] Write `measure-canvas-sync.ts` on the model of `scripts/measure-delivery.ts`. It opens a scratch canvas, runs three writers that each send a real Yjs text update through `appendYjs` every 50 ms, and times each batch from just before the request to its arrival on a raw `canvasYjs` subscription. It forces one capability renewal mid-run. It prints p50, p95, p99, and the count of batches that never arrived, then exits 1 when p95 is 150 ms or more.

**You see.**

- [ ] `measure-canvas-sync.ts` prints a line like `p50=<ms> p95=<ms> p99=<ms> missing=0` and exits 0 against the dev API.
- [ ] `SELECT count(*) FROM "CanvasYjsUpdate"` on the dev branch grows during the run and drops after compaction, while `yjsWatermark` rises.

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] `canvases.service.test.ts` gains cases for `appendYjs` refusing a viewer, accepting an editor, and inserting one row for a repeated `batchId`. Run `pnpm --filter server test`.
- [ ] `canvases.service.test.ts` gains a case where compaction folds rows and a doc rebuilt from `openYjs` plus the rows after the watermark equals the doc that applied every update. Run `pnpm --filter server test`.
- [ ] A Postgres-backed test commits id 11 before id 10 and runs compaction between them. Assert that a subscriber from the watermark receives both and that compaction waits for the open append. Run `pnpm --filter server test`.
- [ ] `realtime.service.test.ts` gains cases for sealing `canvasYjs` and `canvasAwareness` with and without canvas access, and for one fingerprint across two renewals. Run `pnpm --filter server test`.

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes on `opus` at the PR head, per the boot recipe.

- [ ] Lane 1. Regression lane against trunk. Open a canvas as two users at trunk and at head and type in both. Trunk lacks the Neon path, so record that and gate that Liveblocks editing still syncs at head, since N1 leaves the client untouched. Save `n1-regression.png`. Pass when both browsers at head show the other's text within a second.
- [ ] Lane 2. Run `measure-canvas-sync.ts` with three writers for 2 minutes. Save `n1-probe.png` of the output. Pass when it exits 0 with `missing=0`.
- [ ] Lane 3. Call `appendYjs` as a canvas viewer. Save `n1-viewer-refused.png`. Pass when the API answers 403 and no row lands.
- [ ] Lane 4. Send one batch twice with the same `batchId`. Save `n1-idempotent.png`. Pass when one row exists.
- [ ] Lane 5. Seal `canvasYjs` for a canvas the user cannot read. Save `n1-seal-refused.png`. Pass when `seal` refuses and no capability returns.
- [ ] Lane 6. Append 600 updates, wait 5 minutes, and append one more. Save `n1-compaction.png` of the row count and watermark. Pass when folded rows are gone and `openYjs` plus the remaining rows rebuild the same text.
- [ ] Lane 7. Run two compactions at once through two parallel appends past the threshold. Save `n1-compaction-lock.png`. Pass when one compaction runs, the other returns, and the rebuilt text is unchanged.
- [ ] Lane 8. Keep one subscription open across two renewals. Save `n1-renewal.png`. Pass when the fingerprint stays the same and no batch is missed.
- [ ] Lane 9. Call `setAwareness` from a viewer with a forged user name in the payload, then stop for 70 seconds and call it from another client. Save `n1-awareness.png`. Pass when the row's `userId` is the viewer's real id and the stale row is gone after the second call.
- [ ] Lane 10. Send `appendYjs` past the `collaboration` limit. Save `n1-rate-limit.png`. Pass when the API answers 429 and chat `messages.send` still succeeds for the same user.

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Metric. Server leg latency from just before `appendYjs` to arrival on a `canvasYjs` subscription, p95, with three writers and one renewal. Trunk lacks this path, so the comparison point is chat delivery through `measure-delivery.ts` on the same API.
- [ ] Probe. Run `measure-delivery.ts`, then `measure-canvas-sync.ts`, then each again, interleaved, against the dev API from one machine. Then run both at once to measure contention.
- [ ] Baseline. Record the chat delivery p95 from `measure-delivery.ts` first. No Neon latency number exists in this repo yet.
- [ ] Rule. Fail when the canvas server leg p95 is 150 ms or more, alone or under concurrent chat load, or when any batch is missing. The 150 ms budget leaves 50 ms for the outbox wait and the render inside the 200 ms keystroke rule in `docs/plans/m4-canvas.md`. A failure stops the program.

**Review gate.** None. N1 is not review-gated.

**Merge.**

- [ ] Root's clean verdict at the exact head SHA.
- [ ] Bugbot triage done.
- [ ] Rebased onto current trunk after the verdict, patch-id unchanged.
- [ ] The root appends N1 to the stack on `staging` and the operator lands it bottom-up.

## Refresh comments and versions from live queries (N2)

**Depends on.** N1.

**Files.**

- [ ] Edit `apps/server/database/schema.prisma`.
- [ ] Create `apps/server/database/migrations/29_canvas_activity_revision/migration.sql`.
- [ ] Edit `apps/server/src/canvases/infrastructure/prisma-canvas-comments.repository.ts`.
- [ ] Edit `apps/server/src/canvases/infrastructure/prisma-canvas-versions.repository.ts`.
- [ ] Edit `apps/server/src/canvases/infrastructure/prisma-canvases.repository.ts`.
- [ ] Edit `packages/contract/src/schemas/realtime.ts`.
- [ ] Edit `apps/server/src/realtime/application/live-streams.ts` and `apps/server/src/realtime/application/realtime.service.ts`.
- [ ] Edit `apps/client/src/features/canvases/components/canvas-comments-plugin.tsx`.
- [ ] Edit `apps/client/src/features/canvases/components/canvas-history-panel-sync.tsx`.
- [ ] Edit `apps/client/src/features/canvases/components/canvas-collab-provider.tsx`.

**Build.**

- [ ] Add `commentsRevision Int @default(0)` and `versionsRevision Int @default(0)` to `Canvas`.
- [ ] Increment `commentsRevision` in the same transaction as every comment write, which covers starting a thread, replying, editing, deleting, resolving, and reopening.
- [ ] Increment `versionsRevision` in the same transaction as every version write, which covers MANUAL, AUTO from `saveSnapshot`, RESTORE, and AI_DRAFT.
- [ ] Add the stream kind `canvasActivity { canvasId }`. Its SQL selects `"commentsRevision"` and `"versionsRevision"` from the one `Canvas` row, with no aggregate and no join. Sealing checks canvas read access.
- [ ] Replace the `COMMENTS_CHANGED` listener in `CanvasCommentsPluginLive` with a `canvasActivity` subscription through `useLiveRows`. It invalidates the comment queries on the first baseline and whenever `commentsRevision` changes.
- [ ] Replace the `VERSIONS_CHANGED` listener in `canvas-history-panel-sync.tsx` the same way for the version queries and `versionsRevision`.
- [ ] Delete both broadcast calls and the `RoomEvent` types. Liveblocks keeps serving the editor until N3.

**You see.**

- [ ] A comment, a reply, a resolve, a manual version, and an AUTO version made by user A appear for user B without a reload, while editing still runs on Liveblocks.

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] The comment and version service tests assert that each write raises its revision by one. Run `pnpm --filter server test`.
- [ ] `realtime.service.test.ts` gains cases for sealing `canvasActivity` with and without access. Run `pnpm --filter server test`.
- [ ] The comment plugin tests assert that the first baseline and a changed revision invalidate the comment queries and that an unchanged revision does not. Run `pnpm --filter client test`.

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes on `opus` at the PR head, per the boot recipe.

- [ ] Lane 1. Regression lane against trunk. User A adds a comment while user B has the comments panel open, at trunk and at head. Save `n2-regression.png`. Pass when B sees the comment without a reload at both.
- [ ] Lane 2. User A replies to a thread. Save `n2-reply.png`. Pass when B sees the reply within 1 second.
- [ ] Lane 3. User A resolves a thread. Save `n2-resolve.png`. Pass when the thread leaves B's open list within 1 second.
- [ ] Lane 4. User A saves a manual version. Save `n2-manual-version.png`. Pass when B's history panel lists it within 1 second.
- [ ] Lane 5. Wait for an AUTO version while user A types, with B's history panel open. Save `n2-auto-version.png`. Pass when B's panel lists the AUTO version without a reload. Trunk misses this case.
- [ ] Lane 6. Set B offline, have A add two comments, then bring B online. Save `n2-reconnect.png`. Pass when B shows both comments within 2 seconds of reconnecting. Trunk misses this case.
- [ ] Lane 7. User A adds two comments within 10 ms of each other through two parallel requests. Save `n2-burst.png`. Pass when B shows both.
- [ ] Lane 8. Restore an older version as A. Save `n2-restore.png`. Pass when B's history panel lists the RESTORE entry.
- [ ] Lane 9. Seal `canvasActivity` for a canvas the user cannot read. Save `n2-seal-refused.png`. Pass when `seal` refuses.
- [ ] Lane 10. Two users type in one paragraph after N2. Save `n2-editing.png`. Pass when editing, cursors, and avatars still work on Liveblocks.

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Metric. Time from user A's comment request completing to the comment rendering for user B, p95, at trunk and head.
- [ ] Probe. Add 20 comments as A while B watches, at trunk, then head, then trunk, then head, timed by `drive.py` from the request response to B's DOM.
- [ ] Baseline. Record the trunk p95 on the Liveblocks broadcast first.
- [ ] Rule. Fail when head p95 exceeds trunk p95 by more than 300 ms or exceeds 1 second.

**Review gate.** The operator reviews before merge.

- [ ] Copy lane 5 and 6 screenshots into `.verify/canvas-neon/n2-review-<slug>.png`.
- [ ] Record a 30 to 60 second video of comments and an AUTO version appearing in a second browser. Save it as `.verify/canvas-neon/n2-review.mp4`.
- [ ] Post the screenshots and the video in chat. Stop at stack-ready. Wait for the operator's approval.

**Merge.**

- [ ] Root's clean verdict at the exact head SHA.
- [ ] Bugbot triage done.
- [ ] Rebased onto current trunk after the verdict, patch-id unchanged.
- [ ] The root appends N2 to the stack on N1's branch and the operator lands it bottom-up.

## Sync the editor and cursors through Neon and import live rooms (N3)

**Depends on.** N2.

**Files.**

- [ ] Edit `apps/client/src/services/messages/live.ts` to export a raw-mode stream helper.
- [ ] Create `apps/client/src/features/canvases/lib/neon-yjs-provider.ts`.
- [ ] Create `apps/client/src/features/canvases/lib/__tests__/neon-yjs-provider.test.ts`.
- [ ] Create `apps/client/src/features/canvases/lib/yjs-outbox.ts`.
- [ ] Edit `apps/client/src/features/canvases/components/canvas-editor.tsx`.
- [ ] Edit `apps/client/src/features/canvases/components/canvas-collab-provider.tsx`.
- [ ] Edit `apps/client/src/features/canvases/components/canvas-presence-avatars.tsx`.
- [ ] Edit `apps/client/src/features/canvases/components/canvas-view.tsx`.
- [ ] Edit `apps/client/src/services/canvases/hooks.ts` and `apps/client/src/services/canvases/queries.ts`.
- [ ] Edit `apps/client/package.json` and `pnpm-lock.yaml` to add `y-protocols`.
- [ ] Edit `apps/server/database/schema.prisma`.
- [ ] Create `apps/server/database/migrations/30_canvas_yjs_import/migration.sql`.
- [ ] Create `apps/server/src/canvases/application/import-liveblocks-room.ts`.
- [ ] Create `apps/server/scripts/import-liveblocks-rooms.ts`.
- [ ] Edit `apps/server/src/canvases/application/canvases.service.ts`.
- [ ] Edit `apps/server/src/canvases/infrastructure/prisma-canvases.repository.ts`.
- [ ] Edit `apps/server/src/canvases/domain/liveblocks.port.ts`, `apps/server/src/canvases/infrastructure/liveblocks.gateway.ts`, and `apps/server/src/canvases/testing/fake-liveblocks.gateway.ts`.
- [ ] Move `cursorColorOf` from `apps/server/src/canvases/domain/liveblocks.port.ts` to `packages/contract/src/schemas/canvases.ts`, so the client colors cursors with the same function.
- [ ] Create `apps/client/scripts/measure-canvas-keystroke.py`.

**Build.**

- [ ] Before writing code, confirm from the installed `@liveblocks/node` types and docs which call ends write access for a tab that is already connected. Record the answer in the PR body. The default is `deleteRoom` right after the export, because a read-only token does not revoke a token already issued.
- [ ] Confirm whether Vercel Skew Protection is on for the API project. If it is, an old client bundle can still reach an old API deployment that issues write tokens, so `liveblocksAuth` must also be fenced by a database flag that every deployment reads.
- [ ] Add `yjsImportedAt DateTime?` and `yjsImportStartedAt DateTime?` to `Canvas`.
- [ ] Write `importLiveblocksRoom` in `import-liveblocks-room.ts`. Each step reads the current state and is safe to rerun.
  - [ ] Claim the canvas with `UPDATE "Canvas" SET "yjsImportStartedAt" = now() WHERE id = $1 AND "yjsImportedAt" IS NULL AND ("yjsImportStartedAt" IS NULL OR "yjsImportStartedAt" < now() - interval '30 seconds')`. A caller that loses the claim returns `importing`.
  - [ ] Outside any transaction, read the room with `getYjsDocumentAsBinaryUpdate`.
  - [ ] When the room exists, store it as `yjsState` and set `yjsImportedAt` in one database-only transaction, then fence the room with the call confirmed above.
  - [ ] When the room does not exist and `seededAt` is null, set `yjsImportedAt` with an empty state. `claimBootstrap` seeds it later.
  - [ ] When the room does not exist and `seededAt` is set, clear `seededAt` so the next open reseeds from `snapshotJson`, set `yjsImportedAt`, and log the canvas id. The script counts these as `reseeded`.
  - [ ] When the read fails for any other reason, leave `yjsImportedAt` null and raise, so the canvas stays on retry.
- [ ] Make `openYjs` call `importLiveblocksRoom` when `yjsImportedAt` is null. It returns `importing` while another caller holds the claim, and the client retries after 1 second.
- [ ] Make `liveblocksAuth` return `{ enabled: false }` for an imported canvas. Trunk tabs then show "Live editing is turned off." and stop editing on their next token request, per `canvas-collab-provider.tsx`.
- [ ] Change bootstrap so the seed is durable before the canvas counts as seeded. `claimBootstrap` stops writing `seededAt` and only returns the seed when `seededAt` is null. `appendYjs` gains `seed: true`, which sets `seededAt` with `WHERE "seededAt" IS NULL` and inserts the update in the same transaction, or rejects with `already_seeded`. A client that gets `already_seeded` drops its local doc and reopens.
- [ ] Write `openRawLiveStream` in `live.ts`, sharing seal, renewal, and retry with `openLiveStream`, with `materialize: false`.
- [ ] Write `createNeonYjsProvider` in `neon-yjs-provider.ts` as the `Provider` that `@lexical/yjs` takes, with the event names `createLiveblocksYjsAdapter` emits. `connect` calls `openYjs`, applies `yjsState` with the provider as origin, and opens a `canvasYjs` stream with `after` set to the `yjsWatermark` it read.
- [ ] Apply every row of the first `rows` update as a Yjs update with the provider as origin, then emit `sync`. Apply each later `upsert` the same way. Ignore `remove`, because compaction deletes only rows whose content is already in `yjsState`. Own echoes are harmless, because Yjs skips updates it already holds.
- [ ] On every `rows` update after the first, call `openYjs` again and apply its state, so a reconnect after compaction fills any gap.
- [ ] Write `createYjsOutbox` in `yjs-outbox.ts`. It listens to doc `update` events whose origin is not the provider, merges pending updates with `Y.mergeUpdates`, and keeps one batch in flight. It flushes every 50 ms while updates are pending. It retries a failed batch with the same `batchId`. It flushes with `keepalive` on `pagehide`. It reports `status` as `disconnected` while a batch keeps failing, which pauses the editor as it does today on Liveblocks.
- [ ] Give the provider a `y-protocols` `Awareness`. Send `encodeAwarenessUpdate` for the local client through `setAwareness`, at most every 100 ms while it changes and every 10 seconds otherwise. Apply rows from a `canvasAwareness` stream with `applyAwarenessUpdate`. Drop a remote state 30 seconds after its last row arrived, timed by the local clock. Call `clearAwareness` on `pagehide`.
- [ ] Rebuild `CanvasPresenceAvatars` from the awareness rows, deduplicated by the server-set `userId`. Take `name` and `image` from `useWorkspaceMembers`, `color` from `cursorColorOf`, and `canWrite` from the row.
- [ ] Replace `getYjsProviderForRoom` and `createLiveblocksYjsAdapter` in `CanvasEditorLive` with `createNeonYjsProvider`. Pass the cursor name and color to `CollaborationPlugin` as today.
- [ ] Remove `LiveblocksProvider` and `RoomProvider` from `canvas-collab-provider.tsx`. N2 already removed the last broadcast hooks.
- [ ] Write `import-liveblocks-rooms.ts`. It runs `importLiveblocksRoom` for every canvas where `yjsImportedAt` is null and `deletedAt` is null, prints `imported=<n> empty=<n> reseeded=<n> failed=<n>`, and is safe to rerun.
- [ ] Write `measure-canvas-keystroke.py` with Python Playwright, the tool `verify-conduit` already uses. It signs in two users, opens one canvas in two browsers, types 200 characters in browser A at 8 characters a second while browser B types elsewhere, and times each character from `keydown` in A to its appearance in B's DOM. It prints p50, p95, and p99 and exits 1 when p95 is 200 ms or more.
- [ ] After the operator lands and deploys N3, run `import-liveblocks-rooms.ts` against production with the operator's go. It deletes Liveblocks rooms, so it needs that go. Keep its output for N4.

**You see.**

- [ ] Two browsers on one canvas show each other's text, cursors, and avatars, and the browser network log shows `appendYjs` requests and a Neon Realtime socket with no `liveblocks.io` traffic.
- [ ] `SELECT "yjsImportedAt" FROM "Canvas"` on the dev branch is set for every canvas opened at head.

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] `neon-yjs-provider.test.ts` covers applying a baseline, applying an upsert, ignoring a remove, refetching on a later `rows` update, and emitting `sync` once. Run `pnpm --filter client test`.
- [ ] `neon-yjs-provider.test.ts` covers the outbox retrying a failed batch with the same `batchId` and two docs converging after out-of-order and duplicated delivery. Run `pnpm --filter client test`.
- [ ] `canvases.service.test.ts` gains cases for `importLiveblocksRoom` running once under two concurrent `openYjs` calls, for each of its four outcomes, and for `enabled: false` after import. Run `pnpm --filter server test`.
- [ ] `canvases.service.test.ts` gains cases for a seed append accepted once and rejected with `already_seeded` for a second client. Run `pnpm --filter server test`.

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes on `opus` at the PR head, per the boot recipe.

- [ ] Lane 1. Regression lane against trunk. Two users type in the same paragraph at trunk on Liveblocks and at head on Neon. Save `n3-regression-trunk.png` and `n3-regression-head.png`. Pass when both sides at head end with identical text containing every character from both users.
- [ ] Lane 2. Run `measure-canvas-keystroke.py` at head. Save `n3-keystroke.png` of the output. Pass when it exits 0.
- [ ] Lane 3. Show remote cursors and selections. User B selects a word while user A watches. Save `n3-cursor.png`. Pass when A sees B's colored caret and selection on the same word within 300 ms of B's action.
- [ ] Lane 4. Check presence avatars with two tabs for user A and one for user B. Save `n3-avatars.png`. Pass when the header shows exactly two avatars with the right names and images, and B's avatar leaves within 35 seconds of B closing the tab.
- [ ] Lane 5. Drop browser A's network for 5 seconds while it types, then restore it. Save `n3-outage.png`. Pass when A shows the offline state during the drop, and B shows every character A typed before the drop within 2 seconds of A reconnecting.
- [ ] Lane 6. Import a live room. Create and edit a canvas at trunk on Liveblocks, then open it at head. Save `n3-import.png`. Pass when head shows the trunk text and `yjsImportedAt` is set.
- [ ] Lane 7. Fence a stale tab. Keep a trunk tab connected and typing on a canvas while head imports it. Save `n3-stale-tab.png`. Pass when the trunk tab shows "Live editing is turned off." within 10 seconds of the import, and every character it typed before the import shows at head.
- [ ] Lane 8. Recover after compaction. Push a canvas past 500 rows, keep B disconnected for 6 minutes while A types, then reconnect B. Save `n3-compaction-gap.png`. Pass when B's text equals A's.
- [ ] Lane 9. Seed an AI draft. Create a canvas with `initialMarkdown` and open it in two browsers at once. Close the first browser 50 ms after it opens. Save `n3-seed.png`. Pass when the draft text appears exactly once in a third browser opened afterwards.
- [ ] Lane 10. Block a viewer from editing. Open the canvas as a viewer. Save `n3-viewer.png`. Pass when the viewer sees live edits and cursors and cannot type into the document.

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Metric. Keystroke propagation p95 from `keydown` in browser A to the character in browser B's DOM, with both users typing, at trunk on Liveblocks and at head on Neon.
- [ ] Probe. Run `measure-canvas-keystroke.py` at trunk, then head, then trunk, then head, from one machine against the dev API.
- [ ] Baseline. Record the trunk p95 on Liveblocks first.
- [ ] Rule. Fail when head p95 is 200 ms or more, per `docs/plans/m4-canvas.md`, or when head p95 exceeds trunk p95 by more than 100 ms.

**Review gate.** The operator reviews before merge.

- [ ] Copy lane 1, 3, 4, and 7 screenshots into `.verify/canvas-neon/n3-review-<slug>.png`.
- [ ] Record a 30 to 60 second video of two browsers typing in one paragraph with cursors visible, on a lane worktree. Save it as `.verify/canvas-neon/n3-review.mp4`.
- [ ] Post the screenshots and the video in chat. Stop at stack-ready. Wait for the operator's approval.

**Merge.**

- [ ] Root's clean verdict at the exact head SHA.
- [ ] Bugbot triage done.
- [ ] Rebased onto current trunk after the verdict, patch-id unchanged.
- [ ] The root appends N3 to the stack on N2's branch and the operator lands it bottom-up.

## Delete Liveblocks (N4)

**Depends on.** N3, landed and deployed to production, with `import-liveblocks-rooms.ts` run against production.

**Files.**

- [ ] Delete `apps/server/src/canvases/domain/liveblocks.port.ts`.
- [ ] Delete `apps/server/src/canvases/infrastructure/liveblocks.gateway.ts`.
- [ ] Delete `apps/server/src/canvases/testing/fake-liveblocks.gateway.ts`.
- [ ] Delete `apps/server/src/canvases/application/import-liveblocks-room.ts`.
- [ ] Delete `apps/server/scripts/import-liveblocks-rooms.ts`.
- [ ] Delete `apps/client/src/features/canvases/lib/liveblocks-yjs-adapter.ts`.
- [ ] Delete `apps/client/src/features/canvases/lib/__tests__/liveblocks-yjs-adapter.test.ts`.
- [ ] Edit or delete `apps/client/src/features/canvases/components/canvas-collab-provider.tsx` and its test.
- [ ] Edit `apps/server/src/canvases/canvases.module.ts`.
- [ ] Edit `apps/server/src/canvases/application/canvases.service.ts`.
- [ ] Edit `apps/server/src/canvases/presentation/canvases.controller.ts`.
- [ ] Edit `packages/contract/src/contracts/canvases.ts`, `packages/contract/src/schemas/canvases.ts`, and `packages/contract/src/contract.ts`.
- [ ] Edit `apps/client/src/services/canvases/hooks.ts`, `apps/client/src/services/canvases/queries.ts`, `apps/client/src/features/canvases/components/canvas-view.tsx`, and `apps/client/src/features/rooms/lib/room-tab.ts`.
- [ ] Edit the canvas service tests that construct `FakeLiveblocksGateway`.
- [ ] Edit `apps/client/package.json`, `apps/server/package.json`, and `pnpm-lock.yaml`.
- [ ] Edit `turbo.json` and `apps/server/.env.example`.
- [ ] Edit `docs/plans/m4-canvas.md` lines 5, 507, and 513 to name Neon Realtime.

**Build.**

- [ ] Before deleting anything, run `SELECT count(*) FROM "Canvas" WHERE "yjsImportedAt" IS NULL AND "deletedAt" IS NULL` against production as the operator's item. Stop if it is not 0.
- [ ] Delete `LiveblocksPort`, `LiveblocksGateway`, `FakeLiveblocksGateway`, `importLiveblocksRoom`, the import script, `liveblocksAuth`, `CanvasLiveblocksAuthSchema`, `canvasLiveblocksAuthQuery`, `useCanvasLiveblocksToken`, the `deleteRoom` call in canvas deletion, and the adapter, in one wave.
- [ ] Make `openYjs` stop checking `yjsImportedAt`. Leave the column for one release, then drop it in a later migration.
- [ ] Make canvas deletion remove the canvas's `CanvasAwareness` rows. Log rows stay with the soft-deleted canvas, as `snapshotJson` does.
- [ ] Remove `@liveblocks/client`, `@liveblocks/react`, `@liveblocks/yjs`, and `@liveblocks/node`. Remove `LIVEBLOCKS_SECRET_KEY` from `turbo.json` and `apps/server/.env.example`, and from the Vercel project envs after the operator lands N4.

**You see.**

- [ ] `grep -rniI liveblocks apps packages turbo.json --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=.next` prints nothing.
- [ ] The production count query printed 0 before the deletion.

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] The canvas service tests pass without `FakeLiveblocksGateway`, and the canvas deletion test asserts the awareness rows go with the canvas. Run `pnpm --filter server test`.
- [ ] The client canvas tests pass. Run `pnpm --filter client test`.

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes on `opus` at the PR head, per the boot recipe.

- [ ] Lane 1. Regression lane against trunk. Two users type in one paragraph at trunk, where N3 has landed, and at head. Save `n4-regression.png`. Pass when both sides converge to the same text at head with no `liveblocks.io` request.
- [ ] Lane 2. Open a canvas that N3's import script imported and nobody opened since. Save `n4-imported-open.png`. Pass when its text matches its last snapshot or newer.
- [ ] Lane 3. Create a canvas from an AI draft with `initialMarkdown`. Save `n4-seed.png`. Pass when the draft text appears once for both users.
- [ ] Lane 4. Delete a canvas while a second user has it open. Save `n4-delete.png`. Pass when the second user sees the canvas close, its `CanvasAwareness` rows are gone, and the API logs no error.
- [ ] Lane 5. Boot the API with `LIVEBLOCKS_SECRET_KEY` unset. Save `n4-no-key.png`. Pass when the API starts and canvases sync.
- [ ] Lane 6. Open the canvas preview from a room tab and switch tabs. Save `n4-room-tab.png`. Pass when the tab switch keeps the editor mounted and live.
- [ ] Lane 7. Add a comment and save a version. Save `n4-activity.png`. Pass when both reach the second browser without a reload.
- [ ] Lane 8. Open the canvas as a viewer. Save `n4-viewer.png`. Pass when the viewer sees live edits and cannot type.
- [ ] Lane 9. Show cursors and avatars. Save `n4-presence.png`. Pass when both users see each other's caret in the right color and the right avatars.
- [ ] Lane 10. Build the client and search the bundle. Save `n4-bundle.png`. Pass when `grep -r liveblocks apps/client/.next/static` prints nothing.

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Metric. Keystroke propagation p95 from `measure-canvas-keystroke.py`, and the canvas route's first-load JavaScript size from `next build`, at trunk and head.
- [ ] Probe. Run the keystroke script and `next build` at trunk, then head, then trunk, then head.
- [ ] Baseline. Record the trunk p95 and first-load size first.
- [ ] Rule. Fail when head p95 exceeds trunk p95 by more than 20 ms, or when the canvas route's first-load JavaScript grows.

**Review gate.** None. N4 is not review-gated.

**Merge.**

- [ ] Root's clean verdict at the exact head SHA.
- [ ] Bugbot triage done.
- [ ] Rebased onto current trunk after the verdict, patch-id unchanged.
- [ ] The root appends N4 to the stack and the operator lands it bottom-up.

## Close the program

- [ ] Every box above is checked with its evidence.
- [ ] Reply to the operator with the report `playbooks/autopilot-stack.md` names, with links to the stack root and tip and a one-line verdict per link.

## Appendix A. Prototype evidence

No prototype ran before this plan. Every latency number in this program is unmeasured.

- The deciding question is whether Neon Realtime carries a keystroke to a remote browser in under 200 ms at p95. N1's perf block is the prototype for it. It runs before any client code changes, and its failure stops the program.
- `measure-delivery.ts` already exists for chat, but nobody has recorded its output in this repo. The boxes in `docs/plans/m4-canvas.md` that call for it are unchecked.
- TheOrcDev/orcanva at commit `c1f607c` ships multiplayer on Neon Realtime on Vercel, with Postgres rows for cursors at about 10 writes a second. It documents no latency numbers. It proves the approach works, not that it is fast enough.
- Two reviews of the first draft, by Gemini 4 Neon at medium effort and GPT-6.2 Sol at high effort, both returned "rework". This version folds in every finding except the two Appendix B names.

## Appendix B. Alternatives rejected

- **Last writer wins per element, as orcanva does.** Two people typing in one Lexical paragraph would overwrite each other. Yjs stays, and Neon carries its updates.
- **A self-hosted Yjs relay such as Hocuspocus inside Nest.** The Nest API runs as Vercel functions with no room affinity between instances, so a relay needs cross-instance fan-out or a separate host. It adds infrastructure instead of removing a vendor.
- **Subscribing from the highest id the client has seen.** Postgres can commit id 11 before id 10, so a subscriber from 11 never sees 10. The subscriber starts from the compaction watermark instead and receives duplicates, which Yjs ignores.
- **An aggregate live query over the comment and version tables.** `CanvasComment` has no `canvasId`, and the Neon Realtime README documents no aggregate support. Two revision counters on `Canvas` give a one-row query with no join.
- **Persisting the outbox across reloads in IndexedDB.** Today the editor pauses while Liveblocks is disconnected, so edits do not pile up offline. N3 keeps that behavior, so an in-memory outbox with a `keepalive` flush matches it. Sol proposed persistence. It adds scope without fixing a behavior users have today.
- **Keeping deduplication receipts after compaction.** A batch retried after compaction inserts a second row with the same Yjs update. Yjs ignores an update it already holds, so the duplicate changes nothing a user sees.
- **Leaving Liveblocks rooms in place after import as a rollback copy.** A connected trunk tab could keep writing to the room, and those edits would never reach Neon. The import fences the room instead. That makes N3 a one-way change per canvas, which is why the production import is an operator item.
- **A long-lived compatibility switch between transports.** Per Outcome-Oriented Execution, the only transitional state is `liveblocksAuth` answering `enabled: false` for imported canvases, and N4 deletes it.

## Appendix C. Risks

- **Edits typed in a trunk tab between the export and the fence are lost.** The window is one Liveblocks API round trip per canvas, and only for a canvas someone is editing on an old bundle at that moment. N3 lane 7 measures it.
- **Arcjet runs on every append and awareness write.** At a 50 ms outbox, one typing user sends up to 20 appends a second. Each Arcjet decision adds latency and spends quota (inferred). N1's probe measures the latency with Arcjet in the path, and the owner reports the Arcjet request rate.
- **Each append is a Vercel function invocation.** Costs grow with typing time (guess). The N3 owner reports the invocation count from a 10-minute two-user session.
- **Neon Realtime 0.2.0 is experimental.** Its README says the APIs and the wire protocol may change before a stable release. Chat already depends on it. N1 pins `@neon/realtime` to `0.2.0`.
- **Neon may shed load.** The README documents `backend_overloaded` with `retry_after_ms`. The outbox keeps pending edits and the editor pauses, and N3 lane 5 covers the outage path.
- **`RealtimeModule` importing `CanvasesModule` could form a module cycle.** The N1 owner checks the import graph before wiring it.
- **Lanes cannot run in parallel on one machine.** The client and API bind fixed ports, so lanes run one at a time per head. Cursor's `control-ui` is not available in Claude Code, so `verify-conduit` drives the browser lanes.
- **Contention with chat.** Canvas writes and chat share one Neon compute. N1's perf probe runs both at once.

## Appendix D. Links and reading list

- `docs/plans/m4-canvas.md`, the canvas plan this program amends.
- `node_modules/.pnpm/@neon+realtime@0.2.0_ws@8.21.1/node_modules/@neon/realtime/README.md`, the raw mode, renewal, and parser sections.
- `apps/client/src/services/messages/live.ts`, for `openLiveStream` and `useLiveRows`.
- `apps/server/src/realtime/application/live-streams.ts` and `realtime.service.ts`, for sealing.
- `apps/client/src/features/canvases/lib/liveblocks-yjs-adapter.ts`, the `Provider` contract N3 reimplements.
- `apps/client/src/features/canvases/components/canvas-collab-provider.tsx`, for how `enabled: false` pauses editing.
- N1 and N3 get `pstack/skills/interrogate/SKILL.md` before code-ready, because the compaction, the import, and the outbox are concurrent designs.
- The decision trail follows `pstack/skills/show-me-your-work/SKILL.md` and stays local.
