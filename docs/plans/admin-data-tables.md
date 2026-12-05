# Admin data tables plan

Workspace admins get filterable, sortable tables with bulk actions on Settings > Members and Settings > Invitations. Both tables move to the tablecn data-table kit from diceui (Base UI variant, TanStack Table v9). The canvas list gets a row action menu on the same kit.

The rule this program enforces is that every bulk action runs as one server request that checks `canWorkspace` per item and reports each skipped item with its reason. Filter, sort, and page state live in the URL through nuqs.

Seven PRs land as one linear stack against `staging`, in this order. DT-1 adds the kit. DT-2 adds the batch procedures. DT-3 moves the members table. DT-4 moves the invitations table. DT-5 adds bulk member actions. DT-6 adds bulk revoke. DT-7 adds the canvas row action menu.

## How to read this

One box is one unit of work. Every box names the evidence that checks it. A nested box is a sub-step of the box above it. Check a box only when its evidence exists, a file, a log line, a screenshot, a test run, or a SHA. The body is a how-to. The appendices explain and record.

The program runs `pstack/skills/poteto-mode/playbooks/autopilot-stack.md`, because the operator wants to review before landing and the PRs build on each other. The root appends each verified PR to the stack. The operator lands the stack bottom-up onto `staging`. No owner merges. PRs target `staging`, never `main`, per `AGENTS.md`.

The pstack files that this plan cites as `pstack/...` live in the installed plugin at `C:/Users/Admin/.claude/plugins/cache/cursor-plugins/pstack/0.15.34/`. Read them there. The `git show origin/main:pstack/...` lines below keep the template's form. In this repo, trunk is `origin/staging`, so every regression lane and every perf baseline runs at `origin/staging`.

Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

## Program checklist

### Arm the program

- [ ] State the protocol and this plan to the operator, then stop. Start execution only on the operator's explicit go.
- [ ] Read these from trunk at program start. Re-read them at every tick.
  - [ ] `git show origin/main:pstack/skills/poteto-mode/playbooks/autopilot-stack.md`, read from the plugin copy.
  - [ ] `git show origin/main:pstack/skills/poteto-mode/playbooks/autopilot-full.md`, read from the plugin copy.
  - [ ] `git show origin/main:pstack/skills/swarm/SKILL.md`, read from the plugin copy.
  - [ ] `git show origin/staging:.agents/skills/verify-conduit/SKILL.md`, the control skill.
  - [ ] `git show origin/main:pstack/skills/poteto-mode/playbooks/opening-a-pr.md`, read from the plugin copy.
  - [ ] `git show origin/main:pstack/skills/how/SKILL.md` and `pstack/skills/interrogate/SKILL.md`, read from the plugin copy.
  - [ ] `git show origin/staging:AGENTS.md` and `git show origin/staging:DESIGN.md`.
- [ ] Confirm these operator gates before the PR that needs them starts.
  - [ ] Package install approval for DT-1. It adds `@tanstack/react-table@^9` to `apps/client`, `@base-ui/utils` to `packages/ui`, and the `@diceui` registry to `apps/client/components.json`.
  - [ ] Seeding approval for the DT-3 and DT-5 perf probes. They create 200 `delivered+dt-perf-<n>@resend.dev` users in one test workspace in the shared dev database.
- [ ] Assign models per `C:/Users/Admin/.claude/rules/pstack-models.md`. DT-1 and DT-3 through DT-7 edit frontend code and run on `opus @medium` through `Agent`. DT-2 edits backend code and runs on `codex/gpt-6.1-sol` with `reasoningEffort: high` and `serviceTier: priority` through T3 `delegate_task`. Live lanes run on `antigravity/gemini-4-neon` with `thought_level: medium` through T3 `delegate_task`. If a provider is unavailable, say so. Never fall back to the session model.
- [ ] On the operator's go, arm the audit tick as `/loop 1h` with the tick prompt below. Never leave the cadence to memory.
- [ ] Use this tick prompt, verbatim. "Re-read the execution playbook from trunk. Audit the operation against it and fix drift in this tick. Probe every active lane and judge progress by side effects only. Stand down a stuck lane and dispatch its replacement now. Then post a short status message to the operator in chat only when the audit found a tracked change that no earlier status message reported, such as a PR opened, a code-ready head, a round launched or closed, a verdict, a merge, a stuck agent and the action taken, a blocker added or cleared, or a decision only the operator can make. Name every such change and nothing else. Do not repeat a table, the merged list, or an unchanged blocker. If the audit found none, end the turn with no reply text. Either way, log this tick's row in your decision trail. The row names the items reported, or none."
- [ ] On the operator's hold or stand-down, send every owner a zero-writes order at once.

### Spawn owners

- [ ] Spawn one owner per PR with the full lifecycle `autopilot-stack.md` names. Owners report STACK-READY and never rebase, retarget, or merge.
- [ ] Follow this dependency graph. Base each dependent branch on its parent branch in the stack.
  - [ ] DT-1 and DT-2 are logically independent. Both start from `staging`. DT-2 still sits second in the chain, so the root rebases it onto DT-1's tip before append.
  - [ ] DT-3 after DT-1.
  - [ ] DT-4 after DT-1. It sits on DT-3 in the chain.
  - [ ] DT-5 after DT-2 and DT-3. It sits on DT-4 in the chain.
  - [ ] DT-6 after DT-2 and DT-4. It sits on DT-5 in the chain.
  - [ ] DT-7 after DT-1. It sits on DT-6 in the chain.
  - [ ] The chain the operator lands bottom-up is DT-1, DT-2, DT-3, DT-4, DT-5, DT-6, DT-7.
- [ ] Hold the file boundaries.
  - [ ] DT-1 touches only `apps/client/src/components/data-table/**`, `apps/client/src/hooks/use-data-table.ts`, `apps/client/src/lib/{data-table-*,format,id}.ts`, `packages/ui/src/components/{faceted,direction,action-bar}.tsx`, `apps/client/components.json`, `apps/client/package.json`, `packages/ui/package.json`, and `pnpm-lock.yaml`.
  - [ ] DT-2 touches only `packages/contract/src/{contracts,schemas,lib}/**` and `apps/server/src/{organizations,workspaces}/**`.
  - [ ] DT-3, DT-4, DT-5, and DT-6 touch only `apps/client/src/features/workspace/components/workspace-settings/**`, `apps/client/src/services/workspaces/**`, and `apps/client/src/app/(dashboard)/settings/(admin)/{members,invitations}/**`.
  - [ ] DT-7 touches only `apps/client/src/features/canvases/**` and `apps/client/src/app/(dashboard)/(workspace)/(home)/canvases/**`.
- [ ] Hold the review gate. DT-3, DT-4, DT-5, DT-6, and DT-7 change an interaction. They wait for the operator's review in chat with screenshots and a video before the operator lands them. DT-1 and DT-2 change no interaction.
- [ ] Run `pstack/skills/how/SKILL.md` before code for DT-2 and DT-3. Run `pstack/skills/interrogate/SKILL.md` on the DT-2 batch API shape before DT-2's code-ready report.

### PR mechanics, for every PR

- [ ] Resolve the forge once. Default to `gh`; if `command -v origin` succeeds and Origin can resolve the repository, use `origin pr` for every PR operation. Record any fallback to `gh`. Never require `gt`.
- [ ] Open the PR ready, never draft, per **Opening a PR**. Claude Code has no built-in PR tool, so use `gh pr create --base <base-branch>`. DT-1 targets `staging`. Each later PR targets its parent branch in the chain.
- [ ] Load the skills the `AGENTS.md` table names before editing. Every PR loads `conduit-structure` and `mattpocock-skills:codebase-design`. Client PRs also load `conduit-components`, `vercel-react-best-practices`, `vercel-composition-patterns`, `next-dev-loop`, and `DESIGN.md`. DT-2 loads `orpc-contract`, `nestjs-best-practices`, and `organization-best-practices`. DT-3 through DT-6 also load `organization-best-practices`.
- [ ] Write conventional commits. Keep every body line under 100 characters, because commitlint rejects longer lines.
- [ ] Run `pnpm lint`, `pnpm typecheck`, `pnpm --filter @conduit/contract test`, `pnpm --filter server test`, and `pnpm --filter client test` once before the PR-facing push. Push with hooks on.
- [ ] Run `node .agents/skills/conduit-components/scripts/component-sizes.mjs apps/client/src packages/ui/src --over 150` on client PRs. Vendored kit files are exempt in DT-1 and listed in its PR body. Every file a later PR writes stays under the limits.
- [ ] Run `/deslop` before each commit and `/no-comments` before review.
- [ ] Triage reviewer bot comments per `../references/bugbot-triage.md`. Bugbot is not set up on this repo, so this box applies only if a reviewer bot comments.
- [ ] End each PR body with the test accounts and workspaces the lanes created, per `AGENTS.md`.
- [ ] Rebase onto current trunk before the code-ready report and babysit. In this stack, only the root rebases, onto `origin/staging` for DT-1 and onto the parent tip for the rest. Keep that merge base in fix rounds.

### Verdict and merge, for every PR

- [ ] A full swarm runs once, at the code-ready head. Another full swarm runs only for new behavior, a redesign, or a large new diff. A rebase, a merge-conflict resolution, or a minor fix gets a single verifier at the new head. Run each full swarm per `pstack/skills/swarm/SKILL.md`. One gates lane. The ten live lanes from the PR's **Verify, live** block. The perf lane from its **Verify, perf** block. Two or more audit lanes, each with its own focus, that read the diff and the receipts and distrust the PR body. The root audits the receipts in the STACK-READY report before the verdict.
- [ ] Clean only when every lane is `PASS`. Findings go back to the owner, including a defect that a lane filed as a note. A new head gets a fresh verdict, except for results that stay valid under the patch-id rule in `playbooks/shipping.md`.
- [ ] Append each verified PR to the chain in the order above with `gh pr edit <pr> --base <parent-branch>`. Carry a verdict forward across a rebase only when the patch-id is unchanged, per `playbooks/shipping.md`. The operator lands the chain bottom-up onto `staging`. After landing starts, only the post-merge retarget `playbooks/shipping.md` sanctions writes to the chain.

### Boot recipe, for every live lane

Each live lane runs locally against the PR head, driven through `.agents/skills/verify-conduit/SKILL.md` and its Playwright driver `drive.py`. Claude Code has no Cursor cloud VMs, and `cursor-team-kit`'s `control-ui` is not installed, so `verify-conduit` is the control skill. Both apps use fixed ports (`:3000` and `:3333`), so only one instance runs at a time. Lanes share that instance and run their journeys one after another.

- [ ] `git fetch origin <head-branch> && git checkout <head SHA>` in a worktree for the lane set, then `pnpm install --frozen-lockfile`.
- [ ] Run `python .agents/skills/verify-conduit/scripts/drive.py doctor`, then `drive.py launch`. Wait for `GET :3333/auth/ok` to return `{"ok":true}`. If the ports belong to the operator's own dev server, drive it as it is, and mark any lane that needs a different revision `BLOCKED` instead of stopping that server.
- [ ] Drive each lane with `drive.py run --script <journey>.py`, from journeys in `D:/dev/conduit/.verify/journeys/admin-data-tables/`. Sign up test accounts as `delivered+dt<pr><lane>-<ts>@resend.dev`, marked verified through `mark-verified.mts`. Use the members fixture journey that DT-2 writes when a lane needs several members. Read state through the UI and reloads only. Diagnostics are `drive.py doctor`, `.verify/server.log`, `.verify/client.log`, and the console section of `report.md`.
- [ ] For the trunk side of a regression lane, run `drive.py stop`, check out `origin/staging` in a second worktree, install, launch, run the same journey, stop, and relaunch at the head.
- [ ] Save every screenshot to `D:/dev/conduit/.verify/swarm-<pr-id>/worker-<n>/<slug>.png` and return the paths with the `report.md` path.

## Add the diceui data-table kit (DT-1)

**Depends on.** None.

**Files.**

- [ ] Edit `apps/client/components.json` to add the `@diceui` registry entry.
- [ ] Edit `apps/client/package.json` to add `@tanstack/react-table@^9` and keep `react-day-picker` at `catalog:`.
- [ ] Edit `packages/ui/package.json` to add `@base-ui/utils`. Keep `@base-ui/react` there.
- [ ] Edit `pnpm-lock.yaml`.
- [ ] Create `apps/client/src/components/data-table/` with `data-table.tsx`, `data-table-column-header.tsx`, `data-table-pagination.tsx`, `data-table-toolbar.tsx`, `data-table-advanced-toolbar.tsx`, `data-table-view-options.tsx`, `data-table-faceted-filter.tsx`, `data-table-slider-filter.tsx`, `data-table-date-filter.tsx`, `data-table-range-filter.tsx`, `data-table-skeleton.tsx`, `data-table-command-filter-menu.tsx`, `data-table-select-column.tsx`, and `data-table-actions-column.tsx`.
- [ ] Create `apps/client/src/hooks/use-data-table.ts`.
- [ ] Create `apps/client/src/lib/data-table-features.ts`, `data-table-types.ts`, `data-table-utils.ts`, `data-table-config.ts`, `data-table-parsers.ts`, `data-table-filters.ts`, `format.ts`, and `id.ts`.
- [ ] Create `packages/ui/src/components/faceted.tsx`, `direction.tsx`, and `action-bar.tsx`.

**Build.**

- [ ] Run `yes n | pnpm dlx shadcn@latest add @diceui/data-table @diceui/data-table-command-filter-menu @diceui/data-table-select-column @diceui/data-table-actions-column @diceui/action-bar` in `apps/client`. Answer No to every overwrite prompt, so `packages/ui` keeps its own `button`, `table`, `select`, `dropdown-menu`, `calendar`, `command`, and `input-group`.
  - [ ] Confirm with `git diff --stat packages/ui/src/components` that no existing primitive changed.
- [ ] Move `faceted.tsx`, `direction.tsx`, and `action-bar.tsx` from `apps/client/src/components/ui/` to `packages/ui/src/components/`, because the kit imports them from `@conduit/ui/components/*`. Delete the empty `apps/client/src/components/ui/`.
- [ ] Rewrite every `import { cn } from "cn"` in the kit to `@conduit/ui/lib/utils`, and drop the `cn` package from `apps/client/package.json`.
- [ ] Restore `react-day-picker` to `catalog:` where the CLI pinned it.
- [ ] Move `@base-ui/react` and `@base-ui/utils` to `packages/ui/package.json` if the CLI added them to `apps/client`.
- [ ] Run prettier, then `pnpm --filter client exec eslint --fix`, then fix the rest by hand. Expect `no-nested-ternary` in `data-table-column-header.tsx`, `data-table-faceted-filter.tsx`, and `data-table-parsers.ts`, and the `cond ? x : null` rule in `data-table-skeleton.tsx`, `data-table-slider-filter.tsx`, `data-table-toolbar.tsx`, and `data-table.tsx`. Fix any new ones from the command filter, select column, and action bar files the same way.
- [ ] Add an opt-in `pagination?: boolean` prop to `DataTable` in `data-table.tsx`, default `true`.
- [ ] Add `className` to `DataTableColumnMeta` in `data-table-types.ts`. Apply it in `data-table.tsx` to header cells and body cells, including the row-header `<th>`, so a column can be `hidden sm:table-cell`.
- [ ] Add an opt-in `contentClassName` to `getDataTableActionsColumn` in `data-table-actions-column.tsx` for the menu's minimum width.
- [ ] Check the kit's menus against the `DESIGN.md` radius rule. Menus use `rounded-md`, and their items use `rounded-sm`. Fix any kit class that breaks it, and list each fix in the PR body.

**You see.**

- [ ] `pnpm typecheck` and `pnpm lint` exit 0 with the kit in the tree.
- [ ] `/settings/members`, `/settings/invitations`, and `/canvases` look the same at trunk and head, because no screen imports the kit yet.

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Create `apps/client/src/lib/__tests__/data-table-filters.test.ts`. It covers `dataTableFilterFn` for the select operators (`inArray`, `notInArray`), the date operators (`isBetween`, `isBefore`, `isAfter`), and the text operator `iLike` on a fixed row set. Run `pnpm --filter client test`.
- [ ] Create `apps/client/src/lib/__tests__/data-table-config.test.ts`. It checks that `createDataTableConfig` rejects a column id of `page`, `perPage`, `sort`, `joinOperator`, or `search`. Run `pnpm --filter client test`.

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes on `antigravity/gemini-4-neon` at the PR head, per the boot recipe.

- [ ] Lane 1. Regression lane against trunk. As a workspace owner, open `/settings/members` at trunk and at head at 1440 px. Save `dt1-members-parity.png`. Pass when the two screenshots differ by no pixel outside avatars and timestamps, compared with a pixel diff script.
- [ ] Lane 2. Open `/settings/invitations` with two pending invitations at trunk and at head. Save `dt1-invitations-parity.png`. Pass when the pixel diff outside dates is empty.
- [ ] Lane 3. Open `/canvases` with three canvases at trunk and at head. Save `dt1-canvases-parity.png`. Pass when the pixel diff outside dates is empty.
- [ ] Lane 4. Open `/settings/members` at 390 px at trunk and at head. Save `dt1-members-390.png`. Pass when the pixel diff is empty and `document.documentElement.scrollWidth` equals the viewport width.
- [ ] Lane 5. Revoke one invitation from `/settings/invitations` at head, then reload. Save `dt1-revoke-still-works.png`. Pass when the row is gone after reload.
- [ ] Lane 6. Change a member's role through `MemberActions` at head, then reload. Save `dt1-role-still-works.png`. Pass when the new role shows after reload.
- [ ] Lane 7. Open a canvas from `/canvases` at head. Save `dt1-canvas-open.png`. Pass when the canvas editor loads and the console section of `report.md` lists no new error.
- [ ] Lane 8. Load `/settings/members` in dark theme at trunk and at head. Save `dt1-members-dark.png`. Pass when the pixel diff outside avatars is empty.
- [ ] Lane 9. Run `pnpm --filter client build` at head. Save `dt1-build.png` as a screenshot of the build summary. Pass when the build exits 0 and prints no warning that names a kit file.
- [ ] Lane 10. Run `git diff origin/staging --stat -- packages/ui/src/components` at head. Save `dt1-ui-diff.png` as a screenshot of the output. Pass when only `faceted.tsx`, `direction.tsx`, and `action-bar.tsx` appear, each as a new file.

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Metric. First-load JS bytes (gzip transfer size) of `/settings/members`, `/settings/invitations`, and `/canvases` on a production build.
- [ ] Probe. Run `pnpm --filter client build && pnpm --filter client start` with the dev API on `:3333`. A Playwright script loads each route with a cold cache and sums `transferSize` over `performance.getEntriesByType('resource')` entries whose `initiatorType` is `script`. Next 16 no longer prints per-route sizes in `next build`, so the script is the probe. Run trunk, head, trunk, head.
- [ ] Baseline. Record the trunk bytes for each route first.
- [ ] Rule. Fail if any route at head is more than 1 kB above trunk, because no route imports the kit yet.

**Review gate.** None. DT-1 is not review-gated.

**Merge.**

- [ ] Root's clean verdict at the exact head SHA.
- [ ] Bugbot triage done.
- [ ] Rebased onto current trunk after the verdict, patch-id unchanged.
- [ ] The root appends DT-1 as the base of the chain, targeting `staging`. The operator lands it.

## Add batch member and invitation procedures (DT-2)

**Depends on.** None. It sits on DT-1 in the chain.

**Files.**

- [ ] Edit `packages/contract/src/schemas/organizations.ts`.
- [ ] Edit `packages/contract/src/contracts/organizations.ts`.
- [ ] Edit `packages/contract/src/contract.ts`.
- [ ] Edit `packages/contract/src/lib/workspace-policy.ts` and `workspace-policy.test.ts`.
- [ ] Edit `apps/server/src/organizations/application/organizations.service.ts` and `apps/server/src/organizations/presentation/organizations.controller.ts`.
- [ ] Edit `apps/server/src/workspaces/application/workspace-members.service.ts` and `apps/server/src/workspaces/presentation/workspace-members.controller.ts`.
- [ ] Edit `apps/server/src/organizations/application/organization-members.test.ts`, `organization-invitations.test.ts`, and `apps/server/src/workspaces/application/workspace-members.service.test.ts`.
- [ ] Create `D:/dev/conduit/.verify/journeys/admin-data-tables/members_fixture.py` (git-ignored).

**Build.**

- [ ] Add `BulkIdsInputSchema = z.object({ ids: z.array(z.string()).min(1).max(100) })` and `BulkResultSchema = z.object({ done: z.array(z.string()), skipped: z.array(z.object({ id: z.string(), reason: BulkSkipReasonSchema })) })` in `schemas/organizations.ts`. `BulkSkipReasonSchema` is `z.enum(['not_found', 'owner', 'self', 'last_owner', 'forbidden'])`.
- [ ] Add `UpdateMemberRolesInputSchema`, which is `BulkIdsInputSchema` plus `role: InviteRoleSchema`, so a batch can set only `member` or `admin`.
- [ ] Add `skipReason(action, actorRole, target)` to `workspace-policy.ts`. It returns `null` when `canWorkspace` allows the action, `'owner'` when the target touches an owner, `'self'` when the rule forbids self, and `'forbidden'` otherwise. The server and the client both use it.
- [ ] Add four contracts in `contracts/organizations.ts` and register them in `contract.ts`. `members.updateRoles` is `PATCH /members/role`. `members.deactivateMany` is `POST /members/deactivate`. `members.reactivateMany` is `POST /members/reactivate`. `invitations.revokeMany` is `POST /workspace-invitations/revoke`. Each takes its input schema, returns `BulkResultSchema`, and declares `FORBIDDEN` for a viewer who is not an admin.
- [ ] Implement `updateMemberRoles` and `revokeInvitations` in `OrganizationsService`, and `deactivateMany` and `reactivateMany` in `WorkspaceMembersService`. Each throws `FORBIDDEN` once when the viewer is not an admin. Then each loops over the ids in one request, deduplicates them, finds each target in the viewer's workspace, asks `skipReason`, and calls the existing single-item port. A `LAST_OWNER` domain error from Better Auth becomes `skipped` with `last_owner`. A missing target becomes `not_found`.
- [ ] Treat a target already in the requested state as `done`, so a retried batch ends in the same state.
- [ ] Add one controller method per procedure, chained `authorized`, `arcjet.write`, `workspaceMember`, like the single-item methods beside them.
- [ ] Write `members_fixture.py`. It signs up an owner and creates a workspace, invites four `delivered+dt-<tag>-<n>@resend.dev` addresses, and accepts each invitation in a fresh browser context after `mark-verified.mts`. It promotes one invitee to admin through `MemberActions` and saves the account list to `.verify/dt-fixture.json`.

**You see.**

- [ ] As an admin, `POST /members/deactivate` with the ids of two members and of the admin itself returns `{"done":["<a>","<b>"],"skipped":[{"id":"<self>","reason":"self"}]}`.
- [ ] As an admin, `PATCH /members/role` with an owner's id returns that id under `skipped` with reason `owner`.

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] `packages/contract/src/lib/workspace-policy.test.ts` gains `skipReason` cases for an admin on an owner (`owner`), an admin deactivating self (`self`), a member acting at all (`forbidden`), and an allowed case (`null`). Run `pnpm --filter @conduit/contract test`.
- [ ] `apps/server/src/organizations/application/organization-members.test.ts` gains `updateMemberRoles` cases for mixed allowed and owner targets, an unknown id, a duplicate id, the last-owner demotion, and a 101-id input rejected by the schema. Run `pnpm --filter server test`.
- [ ] `apps/server/src/workspaces/application/workspace-members.service.test.ts` gains `deactivateMany` and `reactivateMany` cases for self, owner, an already deactivated target counted as done, and a member viewer who gets `FORBIDDEN`. Run `pnpm --filter server test`.
- [ ] `apps/server/src/organizations/application/organization-invitations.test.ts` gains `revokeInvitations` cases for an invitation of another workspace (`not_found`) and an already revoked one (`not_found`). Run `pnpm --filter server test`.

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes on `antigravity/gemini-4-neon` at the PR head, per the boot recipe. Each lane signs in through the UI, then calls the API with the session cookie from `page.request`, and proves the end state by reloading `/settings/members` or `/settings/invitations`.

- [ ] Lane 1. Regression lane against trunk. Deactivate one member through `MemberActions` at trunk and at head, then reload. Trunk has no batch procedure, so record that and also call `members.deactivateMany` on two members at head. Save `dt2-regression.png`. Pass when the single action works the same on both sides and both batch targets show `Deactivated` after reload at head.
- [ ] Lane 2. As the fixture admin, call `members.deactivateMany` with two members and self. Save `dt2-deactivate-self.png`. Pass when the response has two ids under `done`, one `self` skip, and the admin stays active after reload.
- [ ] Lane 3. As the fixture admin, call `members.updateRoles` with role `admin` on the owner and one member. Save `dt2-role-owner.png`. Pass when the owner is skipped with `owner` and the member shows `Admin` after reload.
- [ ] Lane 4. As the owner, the only owner, call `members.updateRoles` with role `member` on self. Save `dt2-last-owner.png`. Pass when the response skips self with `last_owner` and the owner keeps the role.
- [ ] Lane 5. Call `members.reactivateMany` on one deactivated and one active member. Save `dt2-reactivate.png`. Pass when both ids are under `done` and both show active after reload.
- [ ] Lane 6. Call `invitations.revokeMany` on two pending invitations and one random id. Save `dt2-revoke-many.png`. Pass when two ids are under `done`, the random id is skipped with `not_found`, and the invitations page lists neither after reload.
- [ ] Lane 7. As a plain member, call each of the four procedures. Save `dt2-member-forbidden.png`. Pass when every call returns `FORBIDDEN` and nothing changed after reload as the admin.
- [ ] Lane 8. Call `members.deactivateMany` with 101 ids. Save `dt2-limit.png`. Pass when the response is a validation error and no member changed.
- [ ] Lane 9. As admin of workspace A, call `members.deactivateMany` with a member id from workspace B. Save `dt2-cross-workspace.png`. Pass when the id is skipped with `not_found` and the workspace B member stays active.
- [ ] Lane 10. Send the same `members.deactivateMany` call twice. Save `dt2-idempotent.png`. Pass when both responses list the same ids under `done` and the second adds no error to the console section of `report.md`.

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Metric. Wall time to change the role of 50 members. Trunk has only `members.updateRole`, so trunk runs 50 single calls. Head runs one `members.updateRoles` call. Both reach the same end state, 50 members with role `admin`.
- [ ] Probe. A Node script on the seeded 200-member workspace times 50 sequential single calls at trunk and one batch call at head, each preceded by a reset of the 50 roles to `member`. Run trunk, head, trunk, head, five rounds each, and report the median.
- [ ] Baseline. Record the trunk median for 50 single calls first.
- [ ] Rule. Fail if the head median exceeds the trunk median. Also fail if the head batch takes more than 10 s, because the request must finish well inside the client's request timeout.

**Review gate.** None. DT-2 is not review-gated.

**Merge.**

- [ ] Root's clean verdict at the exact head SHA.
- [ ] Bugbot triage done.
- [ ] Rebased onto current trunk after the verdict, patch-id unchanged.
- [ ] The root appends DT-2 on DT-1. The operator lands it.

## Move the members table onto the data table (DT-3)

**Depends on.** DT-1.

**Files.**

- [ ] Delete `apps/client/src/features/workspace/components/workspace-settings/members-table.tsx`.
- [ ] Create `apps/client/src/features/workspace/components/workspace-settings/members-table/members-table.tsx` with `MembersView` and `MembersTable`.
- [ ] Create `apps/client/src/features/workspace/components/workspace-settings/members-table/members-table-columns.tsx`.
- [ ] Edit `apps/client/src/app/(dashboard)/settings/(admin)/members/page.tsx` to import from the new folder.
- [ ] Edit `apps/client/src/features/workspace/components/workspace-settings/settings-skeletons.tsx`.

**Build.**

- [ ] Define the columns in `members-table-columns.tsx`. `member` is name and email, with header sort and `meta.label` `Member`. `role` is a select filter with options `owner`, `admin`, and `member`. `status` is a select filter with options `active` and `deactivated`. `joinedAt` is a date filter with header sort, `meta.className` `hidden sm:table-cell`. `actions` renders `MemberActions` for the row.
- [ ] Call `useDataTable` with `mode: "client"`, the rows from `membersQuery`, `getRowId: (row) => row.memberId`, and `createDataTableConfig` with `defaultSorting` on `member` ascending and `enableGlobalFilter: true`. The global filter matches name and email.
- [ ] Render `DataTableAdvancedToolbar` with the search field and `DataTableCommandFilterMenu`. Sort by headers only, through `DataTableColumnHeader`. Leave out `DataTableSortMenu` and `DataTableFilterMenu`.
- [ ] Keep `SettingsHeader`, `SettingsPanel`, and the members summary as they are.
- [ ] Render an `Empty` with a clear-filters action when filters leave no rows.
- [ ] Update the members skeleton in `settings-skeletons.tsx` to the loaded layout. Measure the toolbar and row heights with Playwright, per `DESIGN.md`.
- [ ] Check every URL key the table writes (`page`, `perPage`, `sort`, `search`, `joinOperator`, `role`, `status`, `joinedAt`) against the params `/settings/members` already reads, and record the result in the PR body.

**You see.**

- [ ] Filtering Role is admin on `/settings/members` leaves only admin rows and adds `role=admin` to the URL.
- [ ] The skeleton and the loaded table line up, so nothing moves when the data arrives.

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Create `apps/client/src/features/workspace/components/workspace-settings/members-table/__tests__/members-table.test.tsx`. It renders `MembersTable` with five fixed members under `NuqsTestingAdapter`. It checks that `?role=admin` shows only admins, that `?search=lin` matches by name and by email, and that `?sort=` on `joinedAt` orders rows by date. Run `pnpm --filter client test`.

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes on `antigravity/gemini-4-neon` at the PR head, per the boot recipe. Each lane uses the members fixture from DT-2.

- [ ] Lane 1. Regression lane against trunk. Open `/settings/members` and change one member's role through `MemberActions` at trunk and at head, then reload. Trunk has no filters, so record that and also gate the head table end state. Save `dt3-regression.png`. Pass when the role change persists on both sides and the head table lists every fixture member.
- [ ] Lane 2. Open the command filter, type `role`, pick Role is admin. Save `dt3-filter-role.png`. Pass when only admin rows remain and the URL contains `role=`.
- [ ] Lane 3. Apply Role is admin, then reload the page. Save `dt3-filter-reload.png`. Pass when the filter chip and the filtered rows survive the reload.
- [ ] Lane 4. Click the Joined header twice. Save `dt3-sort-joined.png`. Pass when the first click orders oldest first and writes `sort=` with `joinedAt`, and the second click reverses the order.
- [ ] Lane 5. Type a fixture member's email domain part into the search field. Save `dt3-search.png`. Pass when only matching rows remain and the URL contains `search=`.
- [ ] Lane 6. Filter Status is deactivated with no deactivated members. Save `dt3-empty-filtered.png`. Pass when a centred `Empty` with a clear-filters action shows and clearing restores every row.
- [ ] Lane 7. Open `/settings/members` at 390 px. Save `dt3-390.png`. Pass when `scrollWidth` equals the viewport width and the Joined column is hidden.
- [ ] Lane 8. Using the keyboard only, tab to the filter control, open the command filter, and add Status is active. Save `dt3-keyboard.png`. Pass when the filter applies with no mouse event and Escape returns focus to the trigger.
- [ ] Lane 9. Sign in as a plain member and open `/settings/members`. Save `dt3-member-blocked.png`. Pass when the settings admin gate shows instead of the table.
- [ ] Lane 10. Throttle the network to Slow 3G and load `/settings/members`. Save `dt3-skeleton.png` and `dt3-loaded.png`. Pass when the table header's top edge moves less than 1 px between the two screenshots, measured with `boundingBox()`.

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Metric. First-load JS bytes of `/settings/members` at trunk and head. At head, also the time from a filter change to the rendered rows, on the seeded 200-member workspace.
- [ ] Probe. Use the DT-1 route-bytes script on a production build, trunk, head, trunk, head. For latency, a Playwright loop at head sets Role is admin and clears it 50 times. It records `performance.mark` before the change and a mark in a `requestAnimationFrame` after the rows update.
- [ ] Baseline. Record the trunk route bytes first.
- [ ] Rule. Trunk has no table kit, so the bytes rule is an absolute budget. Fail if head adds more than 45 kB gzip to the route. The budget is an estimate of about 15 kB for TanStack Table v9 plus about 30 kB for the toolbar, command filter menu, faceted, and date filter code. Fail if filter-apply p95 exceeds 50 ms.

**Review gate.** The operator reviews before merge.

- [ ] Copy lane 2, 4, 6, and 7 screenshots into `D:/dev/conduit/.verify/review/dt3-review-<slug>.png`.
- [ ] Record a 30 to 60 second video of filtering, sorting, and the empty state with Playwright `record_video_dir` in a lane journey. Save it as `D:/dev/conduit/.verify/review/dt3-review.webm`.
- [ ] Post the screenshots and the video in chat. Stop at STACK-READY. Wait for the operator.

**Merge.**

- [ ] Root's clean verdict at the exact head SHA.
- [ ] Bugbot triage done.
- [ ] Rebased onto current trunk after the verdict, patch-id unchanged.
- [ ] The root appends DT-3 on DT-2. The operator lands it.

## Move the invitations table onto the data table (DT-4)

**Depends on.** DT-1.

**Files.**

- [ ] Delete `apps/client/src/features/workspace/components/workspace-settings/invitations-table.tsx`.
- [ ] Create `apps/client/src/features/workspace/components/workspace-settings/invitations-table/invitations-table.tsx` with `InvitationsTable`.
- [ ] Create `apps/client/src/features/workspace/components/workspace-settings/invitations-table/invitations-table-columns.tsx`.
- [ ] Edit `apps/client/src/app/(dashboard)/settings/(admin)/invitations/page.tsx` to import from the new folder.
- [ ] Edit `apps/client/src/features/workspace/components/workspace-settings/settings-skeletons.tsx` to update `SettingsInvitationsSkeleton`.

**Build.**

- [ ] Define the columns. `email` has header sort. `role` is a select filter with `member` and `admin`. `inviterName` is a select filter whose options come from the unique inviter names in the data, with counts. `expiresAt` is a date filter with header sort. `revoke` renders the existing Revoke button.
- [ ] Keep Revoke as an inline button, not an actions-column menu. One action does not earn a menu, and a menu adds a click to the most common task on this page.
- [ ] Call `useDataTable` with `mode: "client"`, the rows from `workspaceInvitationsQuery`, `getRowId: (row) => row.id`, default sort on `expiresAt` ascending, and the global filter on email.
- [ ] Render `DataTableAdvancedToolbar` with the search field and `DataTableCommandFilterMenu`.
- [ ] Keep the existing empty state for no invitations and the existing failure state. Add a filtered `Empty` with a clear-filters action.

**You see.**

- [ ] Filtering Invited by on one name leaves only that inviter's rows and writes `inviterName=` to the URL.
- [ ] A workspace with no invitations shows the same empty state as trunk.

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Create `apps/client/src/features/workspace/components/workspace-settings/invitations-table/__tests__/invitations-table.test.tsx`. It checks that the Invited by options list each inviter once with a count, that `?role=admin` filters rows, and that an `expiresAt` range filter keeps only rows inside it. Run `pnpm --filter client test`.

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes on `antigravity/gemini-4-neon` at the PR head, per the boot recipe.

- [ ] Lane 1. Regression lane against trunk. Invite two people and revoke one at trunk and at head, then reload. Trunk has no filters, so record that and gate the head table end state. Save `dt4-regression.png`. Pass when the revoked invitation is gone after reload on both sides.
- [ ] Lane 2. Filter Role is admin with one admin and two member invitations. Save `dt4-filter-role.png`. Pass when one row remains and the URL contains `role=`.
- [ ] Lane 3. As two different admins, each invite one address, then filter Invited by on the second admin. Save `dt4-filter-inviter.png`. Pass when only that admin's invitation remains.
- [ ] Lane 4. Click the Expires header twice. Save `dt4-sort-expires.png`. Pass when the order flips and the URL `sort=` changes with it.
- [ ] Lane 5. Search for part of one invited email. Save `dt4-search.png`. Pass when only matching rows remain and a reload keeps them.
- [ ] Lane 6. Open the page in a workspace with no invitations. Save `dt4-empty.png`. Pass when the trunk empty state shows unchanged.
- [ ] Lane 7. Filter to no matches. Save `dt4-empty-filtered.png`. Pass when the filtered `Empty` shows and clear-filters restores every row.
- [ ] Lane 8. Open the page at 390 px. Save `dt4-390.png`. Pass when `scrollWidth` equals the viewport width and Revoke stays reachable.
- [ ] Lane 9. Using the keyboard only, add an Expires filter through the command filter. Save `dt4-keyboard.png`. Pass when the filter applies with no mouse event.
- [ ] Lane 10. Sign in as a plain member and open `/settings/invitations`. Save `dt4-member-blocked.png`. Pass when the settings admin gate shows.

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Metric. First-load JS bytes of `/settings/invitations` at trunk and head.
- [ ] Probe. Use the DT-1 route-bytes script on a production build, trunk, head, trunk, head.
- [ ] Baseline. Record the trunk route bytes first.
- [ ] Rule. Trunk has no table kit on this route, so the rule is an absolute budget. Fail if head adds more than 45 kB gzip, the same budget as DT-3, because the route loads the same kit code.

**Review gate.** The operator reviews before merge.

- [ ] Copy lane 2, 3, 7, and 8 screenshots into `D:/dev/conduit/.verify/review/dt4-review-<slug>.png`.
- [ ] Record a 30 to 60 second video of filtering, sorting, and revoking with Playwright `record_video_dir`. Save it as `D:/dev/conduit/.verify/review/dt4-review.webm`.
- [ ] Post the screenshots and the video in chat. Stop at STACK-READY. Wait for the operator.

**Merge.**

- [ ] Root's clean verdict at the exact head SHA.
- [ ] Bugbot triage done.
- [ ] Rebased onto current trunk after the verdict, patch-id unchanged.
- [ ] The root appends DT-4 on DT-3. The operator lands it.

## Add bulk member actions (DT-5)

**Depends on.** DT-2 and DT-3.

**Files.**

- [ ] Edit `apps/client/src/services/workspaces/hooks.ts`.
- [ ] Edit `apps/client/src/features/workspace/components/workspace-settings/members-table/members-table.tsx`.
- [ ] Edit `apps/client/src/features/workspace/components/workspace-settings/members-table/members-table-columns.tsx`.
- [ ] Create `apps/client/src/features/workspace/components/workspace-settings/members-table/members-action-bar.tsx`.
- [ ] Create `apps/client/src/features/workspace/lib/bulk-result.ts` and `apps/client/src/features/workspace/lib/__tests__/bulk-result.test.ts`.

**Build.**

- [ ] Add `useUpdateMemberRoles`, `useDeactivateMembers`, and `useReactivateMembers` to `hooks.ts`. Each calls its batch procedure and invalidates `membersQuery` once.
- [ ] Add `getDataTableSelectColumn` as the first column. Set `enableRowSelection: (row) => skipReason('changeRole', viewerRole, { role: row.original.role, isSelf }) === null`, so an admin viewer sees no checkbox on owner rows.
- [ ] Build `MembersActionBar` on `ActionBar` from `@conduit/ui/components/action-bar`. It shows the selected count, a role menu with Admin and Member, Deactivate, and Reactivate. It has no remove action.
- [ ] Disable every action above 100 selected rows and say why in a tooltip, because the batch limit is 100.
- [ ] Write `bulkResultMessage(result, verb)` in `bulk-result.ts`. It returns "Changed 4" or "Changed 4, skipped 1 (owner)". Show it in a toast.
- [ ] Clear the selection after a successful call. Keep the kit's Escape behavior, which clears the selection.

**You see.**

- [ ] Selecting three members, one of them the admin viewer, and clicking Deactivate shows "Deactivated 2, skipped 1 (self)" and clears the selection.

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] `apps/client/src/features/workspace/lib/__tests__/bulk-result.test.ts` covers all done, mixed reasons grouped by reason, and all skipped. Run `pnpm --filter client test`.
- [ ] `members-table/__tests__/members-table.test.tsx` gains cases for an admin viewer with no checkbox on the owner row and for an owner viewer with a checkbox on every row. Run `pnpm --filter client test`.

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes on `antigravity/gemini-4-neon` at the PR head, per the boot recipe.

- [ ] Lane 1. Regression lane against trunk. Change one member's role through `MemberActions` at trunk and at head. Trunk has no bulk actions, so record that and gate a bulk role change of two members at head, proven by reload. Save `dt5-regression.png`. Pass when the single change works on both sides and both bulk targets show the new role after reload.
- [ ] Lane 2. As the fixture admin, look at the owner row. Save `dt5-owner-no-checkbox.png`. Pass when the owner row has no checkbox and the select-all header skips it.
- [ ] Lane 3. Select two members and self, then click Deactivate. Save `dt5-deactivate-before.png` and `dt5-deactivate-after.png`. Pass when the toast says 2 done and 1 skipped for self, and after reload the two show `Deactivated` while the admin stays active.
- [ ] Lane 4. Select two deactivated members and click Reactivate. Save `dt5-reactivate.png`. Pass when both show active after reload.
- [ ] Lane 5. Select two members and set the role to Admin. Save `dt5-role.png`. Pass when both show `Admin` after reload and the selection is empty.
- [ ] Lane 6. Select two rows and press Escape. Save `dt5-escape.png`. Pass when the action bar closes and no row stays selected.
- [ ] Lane 7. Filter Role is member, select all, then clear the filter. Save `dt5-select-filter.png`. Pass when the selected count matches the rows that were visible under the filter.
- [ ] Lane 8. Open the action bar at 390 px with two rows selected. Save `dt5-390.png`. Pass when every action is reachable and `scrollWidth` equals the viewport width.
- [ ] Lane 9. Using the keyboard only, select two rows with Space and run Deactivate. Save `dt5-keyboard.png`. Pass when the action completes with no mouse event.
- [ ] Lane 10. As the only owner, select self and set the role to Member. Save `dt5-last-owner.png`. Pass when the toast reports a `last_owner` skip and the owner keeps the role after reload.

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Metric. First-load JS bytes of `/settings/members` at trunk and head. At head, also the time from the Deactivate click to the refreshed table for 50 selected rows on the seeded workspace.
- [ ] Probe. Use the DT-1 route-bytes script on a production build, trunk, head, trunk, head. For the end state, a Playwright loop at head selects 50 rows, deactivates, waits for the toast and the refreshed rows, reactivates, and repeats five times.
- [ ] Baseline. Record the trunk route bytes first.
- [ ] Rule. Fail if head adds more than 55 kB gzip over trunk, which is the DT-3 budget plus 10 kB for the select column and the action bar. Fail if the median click-to-refreshed time exceeds 3 s.

**Review gate.** The operator reviews before merge.

- [ ] Copy lane 2, 3, 6, and 10 screenshots into `D:/dev/conduit/.verify/review/dt5-review-<slug>.png`.
- [ ] Record a 30 to 60 second video of selection, a bulk deactivate with a skip, and Escape with Playwright `record_video_dir`. Save it as `D:/dev/conduit/.verify/review/dt5-review.webm`.
- [ ] Post the screenshots and the video in chat. Stop at STACK-READY. Wait for the operator.

**Merge.**

- [ ] Root's clean verdict at the exact head SHA.
- [ ] Bugbot triage done.
- [ ] Rebased onto current trunk after the verdict, patch-id unchanged.
- [ ] The root appends DT-5 on DT-4. The operator lands it.

## Add bulk revoke to the invitations table (DT-6)

**Depends on.** DT-2 and DT-4.

**Files.**

- [ ] Edit `apps/client/src/services/workspaces/hooks.ts`.
- [ ] Edit `apps/client/src/features/workspace/components/workspace-settings/invitations-table/invitations-table.tsx` and `invitations-table-columns.tsx`.
- [ ] Create `apps/client/src/features/workspace/components/workspace-settings/invitations-table/invitations-action-bar.tsx`.

**Build.**

- [ ] Add `useRevokeInvitations` to `hooks.ts`. It calls `invitations.revokeMany` and invalidates `workspaceInvitationsQuery` once.
- [ ] Add `getDataTableSelectColumn` as the first column. Every row is selectable, because every admin may revoke any invitation.
- [ ] Build `InvitationsActionBar` on `ActionBar` with the selected count and Revoke selected. Revoke selected opens an `AlertDialog` that names the count. Confirm calls the hook, shows `bulkResultMessage`, and clears the selection.

**You see.**

- [ ] Selecting three invitations and confirming Revoke selected shows "Revoked 3" and removes the rows.

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] `invitations-table/__tests__/invitations-table.test.tsx` gains a case where cancelling the confirm dialog sends no request and keeps the selection. Run `pnpm --filter client test`.

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes on `antigravity/gemini-4-neon` at the PR head, per the boot recipe.

- [ ] Lane 1. Regression lane against trunk. Revoke one invitation with the row button at trunk and at head. Trunk has no bulk revoke, so record that and gate a bulk revoke of two at head, proven by reload. Save `dt6-regression.png`. Pass when the single revoke works on both sides and both bulk targets are gone after reload.
- [ ] Lane 2. Select three invitations and open Revoke selected. Save `dt6-confirm.png`. Pass when the dialog names 3 invitations.
- [ ] Lane 3. Confirm the dialog. Save `dt6-revoked.png`. Pass when the toast says 3 revoked and a reload lists none of them.
- [ ] Lane 4. Open the dialog and cancel. Save `dt6-cancel.png`. Pass when every invitation remains after reload and the selection stays.
- [ ] Lane 5. Select two rows and press Escape. Save `dt6-escape.png`. Pass when the action bar closes and no row stays selected.
- [ ] Lane 6. Revoke one invitation in a second tab, then bulk revoke it with another in the first tab. Save `dt6-stale.png`. Pass when the toast reports 1 revoked and 1 skipped as not found.
- [ ] Lane 7. Filter Role is admin, select all, and revoke. Save `dt6-filtered.png`. Pass when only admin invitations are gone after reload.
- [ ] Lane 8. Open the action bar at 390 px. Save `dt6-390.png`. Pass when Revoke selected is reachable and `scrollWidth` equals the viewport width.
- [ ] Lane 9. Using the keyboard only, select two rows and confirm the revoke. Save `dt6-keyboard.png`. Pass when the revoke completes with no mouse event.
- [ ] Lane 10. Revoke every invitation in bulk. Save `dt6-empty.png`. Pass when the page shows the no-invitations empty state.

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Metric. First-load JS bytes of `/settings/invitations` at trunk and head. At head, also the time from Confirm to the refreshed table for 20 selected invitations.
- [ ] Probe. Use the DT-1 route-bytes script on a production build, trunk, head, trunk, head. For the end state, a Playwright loop at head creates 20 invitations, selects them, confirms, waits for the refreshed rows, and repeats five times.
- [ ] Baseline. Record the trunk route bytes first.
- [ ] Rule. Fail if head adds more than 55 kB gzip over trunk, the DT-4 budget plus 10 kB for the select column and the action bar. Fail if the median Confirm-to-refreshed time exceeds 3 s.

**Review gate.** The operator reviews before merge.

- [ ] Copy lane 2, 3, 6, and 10 screenshots into `D:/dev/conduit/.verify/review/dt6-review-<slug>.png`.
- [ ] Record a 30 to 60 second video of a bulk revoke with the confirm dialog with Playwright `record_video_dir`. Save it as `D:/dev/conduit/.verify/review/dt6-review.webm`.
- [ ] Post the screenshots and the video in chat. Stop at STACK-READY. Wait for the operator.

**Merge.**

- [ ] Root's clean verdict at the exact head SHA.
- [ ] Bugbot triage done.
- [ ] Rebased onto current trunk after the verdict, patch-id unchanged.
- [ ] The root appends DT-6 on DT-5. The operator lands it.

## Add the row action menu to the canvas table (DT-7)

**Depends on.** DT-1.

**Files.**

- [ ] Delete `apps/client/src/features/canvases/components/canvas-list.tsx`.
- [ ] Create `apps/client/src/features/canvases/components/canvas-list/canvas-list.tsx`, `canvas-list-table.tsx`, `canvas-list-toolbar.tsx`, `canvas-list-skeleton.tsx`, and `canvas-list-params.ts`.
- [ ] Edit `apps/client/src/features/canvases/components/canvas-action-menu.tsx` and `canvas-share-dialog.tsx`.
- [ ] Edit `apps/client/src/app/(dashboard)/(workspace)/(home)/canvases/page.tsx`.

**Build.**

- [ ] Apply only the canvas files from the saved attempt with `git apply --include='apps/client/src/features/canvases/**' --include='apps/client/src/app/**' <patch>`. The patch is `C:/Users/Admin/AppData/Local/Temp/claude/a79efc26aa594ef9/f261f74d-f3f2-4e6b-b062-67c15a24e10b/scratchpad/canvas-action-menu-attempt.patch`, also in `stash@{0}`. Drop the attempt's own kit install, because DT-1 owns it.
- [ ] Keep `useTable` with `dataTableFeatures` and `manualPagination: true`, `pageCount: 1`, `enableSorting: false`, `enableRowSelection: false`, `enableHiding: false`, and `enableFilters: false` in `canvas-list-table.tsx`.
- [ ] Keep the actions column with Copy link, Share for a standalone canvas when `access.manageSharing` allows it, and Delete canvas when `access.delete` allows it. Pass `contentClassName` so "Delete canvas" does not wrap.
- [ ] Keep one dialog state, `CanvasListDialog = { kind: 'share' | 'delete'; canvas } | null`, in `canvas-list.tsx`.
- [ ] Diff the applied files against the DT-1 kit API and fix any import that changed.

**You see.**

- [ ] Each canvas row on `/canvases` has a menu with Copy link, and with Share and Delete canvas only when the viewer may use them.

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Create `apps/client/src/features/canvases/components/__tests__/canvas-list-table.test.tsx`. It checks that a channel canvas row has no Share item, that a viewer without `access.delete` sees no Delete canvas item, and that choosing Delete canvas opens the delete dialog for that canvas. Run `pnpm --filter client test`.

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes on `antigravity/gemini-4-neon` at the PR head, per the boot recipe.

- [ ] Lane 1. Regression lane against trunk. Open `/canvases`, search for one canvas, and open it at trunk and at head. Trunk has no row menu, so record that and gate the head menu. Save `dt7-regression.png`. Pass when search and open behave the same on both sides and the head row menu opens.
- [ ] Lane 2. Choose Copy link on a row. Save `dt7-copy-link.png`. Pass when the clipboard holds the canvas URL and opening it loads that canvas.
- [ ] Lane 3. Choose Share on a standalone canvas and share it with a second account as viewer. Save `dt7-share.png`. Pass when the second account sees the canvas in its `/canvases` after reload.
- [ ] Lane 4. Open the menu on a channel canvas. Save `dt7-channel-menu.png`. Pass when the menu has no Share item.
- [ ] Lane 5. Choose Delete canvas and confirm. Save `dt7-delete.png`. Pass when the row is gone after reload.
- [ ] Lane 6. As a viewer of a shared canvas, open its menu. Save `dt7-viewer-menu.png`. Pass when the menu has no Delete canvas item.
- [ ] Lane 7. Open the menu at 390 px. Save `dt7-390.png`. Pass when "Delete canvas" sits on one line and `scrollWidth` equals the viewport width.
- [ ] Lane 8. Throttle to Slow 3G and load `/canvases`. Save `dt7-skeleton.png` and `dt7-loaded.png`. Pass when the table header's top edge moves less than 1 px between them, at 1440 and at 390 px.
- [ ] Lane 9. Using the keyboard only, open a row menu and choose Share. Save `dt7-keyboard.png`. Pass when the share dialog opens with no mouse event and Escape returns focus to the menu trigger.
- [ ] Lane 10. Open `/canvases` in dark theme with the menu open. Save `dt7-dark.png`. Pass when the menu uses `rounded-md` and its items `rounded-sm`, read from computed styles.

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Metric. First-load JS bytes of `/canvases` at trunk and head, and the time from navigation to the first canvas row on screen at both.
- [ ] Probe. Use the DT-1 route-bytes script on a production build, trunk, head, trunk, head. Time navigation to the first visible row with a Playwright `performance.mark` loop of 20 cold loads on each side.
- [ ] Baseline. Record the trunk bytes and the trunk median time first.
- [ ] Rule. Fail if head adds more than 25 kB gzip to the route, because DT-7 uses TanStack Table and the actions column but none of the filter code. Fail if the head median time to first row exceeds trunk by more than 50 ms.

**Review gate.** The operator reviews before merge.

- [ ] Copy lane 2, 3, 5, and 7 screenshots into `D:/dev/conduit/.verify/review/dt7-review-<slug>.png`.
- [ ] Record a 30 to 60 second video of the row menu, Share, and Delete canvas with Playwright `record_video_dir`. Save it as `D:/dev/conduit/.verify/review/dt7-review.webm`.
- [ ] Post the screenshots and the video in chat. Stop at STACK-READY. Wait for the operator.

**Merge.**

- [ ] Root's clean verdict at the exact head SHA.
- [ ] Bugbot triage done.
- [ ] Rebased onto current trunk after the verdict, patch-id unchanged.
- [ ] The root appends DT-7 on DT-6 as the chain tip. The operator lands the chain bottom-up.

## Close the program

- [ ] Every box above is checked with its evidence.
- [ ] Reply to the operator with the report `autopilot-stack.md` names. Link the chain root and tip, give a one-line verdict per PR, and list anything parked with its reason. List every test account and workspace the lanes created.

## Appendix A. Prototype evidence

The earlier canvas attempt is the prototype. It lives in `stash@{0}` ("canvas action menu attempt (pre-plan)") on `staging` and as the patch `C:/Users/Admin/AppData/Local/Temp/claude/a79efc26aa594ef9/f261f74d-f3f2-4e6b-b062-67c15a24e10b/scratchpad/canvas-action-menu-attempt.patch`, which touches 32 files with 6263 insertions. Its verify-conduit runs are `D:/dev/conduit/.verify/runs/20261203-165620/report.md` and `D:/dev/conduit/.verify/runs/20261203-165728/report.md`.

It proved these points:

- The kit installs with the DT-1 fixups. Typecheck and lint pass after them.
- `useTable` with `dataTableFeatures` and every feature turned off renders the canvas list.
- The actions column works with Copy link, Share, and Delete canvas.
- The skeleton matches the loaded table at 1440 and 390 px.
- The CLI writes `@tabler/icons-react` imports, matching `iconLibrary` in `components.json`, so no icon rewrite is needed.

These stay unproven until their PR runs:

- The command filter menu in Conduit's styling. The attempt did not install it. DT-1 and DT-3 prove it.
- Client-mode URL state on the settings routes. DT-3 proves it.
- The batch procedures and their per-item skips. DT-2 proves them.
- The bundle budgets of 45 kB and 55 kB. They are estimates from the kit's size, not measurements. DT-3's perf lane measures the first real number. If it fails, the owner reports a breakdown per `next-bundle-optimizer` instead of raising the budget.

## Appendix B. Alternatives rejected

- `DataTableFilterMenu` lost to `DataTableCommandFilterMenu`. The operator chose the command menu. The filter menu also pulls in @dnd-kit and OR logic that these tables do not need.
- `DataTableSortMenu` lost to header sort. It pulls in @dnd-kit, and one sort column is enough for lists of this size.
- Server-mode tables lost to client mode. `membersQuery` and `workspaceInvitationsQuery` load the whole list in the browser already, so server paging would add endpoints for no gain.
- Looping single mutations on the client lost to batch procedures. A loop sends N requests and N invalidations, leaves the rules to the client, and cannot report why an item was skipped. A batch call is one request and one invalidation, and the server enforces `canWorkspace` per item.
- Copying part of the kit by hand lost to the CLI install. A hand copy drifts from upstream and makes the next update a manual merge.
- An actions-column menu for Revoke lost to the inline button. One action does not earn a menu.
- A client-side loop that splits a selection over 100 lost to disabling the actions above 100. Admin lists here are small, and a split hides partial failure across requests.
- Reading route size from `next build` output lost to the Playwright resource probe. Next 16.4.6, the version in `pnpm-workspace.yaml`, no longer prints per-route sizes.

## Appendix C. Risks

- The kit adds about 5000 vendored lines. Upstream fixes need a manual re-sync. DT-1 lists every local edit in its PR body, so a re-sync knows what to keep.
- TanStack Table v9 is recent. An API change would hit every table at once. DT-1 pins `^9` and the owner reads the v9 changelog for breaking notes.
- The tablecn bordered look may clash with `SettingsPanel` and with the `DESIGN.md` radius rule. DT-1 checks the radii. DT-3's review gate shows the result to the operator.
- URL keys can collide with params a route already reads. No collision exists on `/settings/members`, `/settings/invitations`, or `/canvases` today, per the DT-3 check. Each table PR re-checks its route.
- Directories > Invitations (`features/directories/components/directory-invitations.tsx`) lists the same invitations with its own `FilterSelect` and `FilterSearch`. It stays out of scope. The two pages now filter differently, which a follow-up should resolve.
- Lanes run locally, not on cloud VMs, because Claude Code has no Cursor cloud agents. Both apps use fixed ports, so ten lanes share one instance and run one after another. A lane that needs trunk must stop and relaunch the instance. If the operator's own dev server holds the ports, those lanes are `BLOCKED` until the operator frees them.
- `control-ui` from `cursor-team-kit` is not installed. `verify-conduit` drives every lane. It has no built-in video, so the review videos depend on Playwright `record_video_dir` working inside a `--script` journey. That is untested, and DT-3's owner checks it first.
- The Better Auth organization plugin has no batch operations. The DT-2 services loop per item inside one request. A batch of 100 makes up to 100 Better Auth calls, which DT-2's perf rule bounds at 10 s for 50.
- The members fixture and the 200-member seed write to the shared Neon dev database. Every account uses a `delivered+dt...@resend.dev` address, and each PR lists them. Never seed production.

## Appendix D. Links and reading list

- tablecn, https://github.com/sadmann7/tablecn.
- diceui data table docs, https://diceui.com/docs/components/base/data-table.
- `AGENTS.md`, `DESIGN.md`, `.agents/skills/verify-conduit/SKILL.md`, `.agents/skills/conduit-structure/SKILL.md`, and `.agents/skills/conduit-components/SKILL.md` in this repo.
- Skills per PR, from the `AGENTS.md` table. DT-1 loads `conduit-structure`, `conduit-components`, and `mattpocock-skills:codebase-design`. DT-2 loads `orpc-contract`, `nestjs-best-practices`, and `organization-best-practices`. DT-3 through DT-7 load `conduit-components`, `vercel-react-best-practices`, `vercel-composition-patterns`, and `next-dev-loop`. DT-3 through DT-6 also load `organization-best-practices`.
- DT-2 and DT-3 run `pstack/skills/how/SKILL.md` before code. DT-2's batch API shape goes through `pstack/skills/interrogate/SKILL.md`, with the interrogate reviewers from the model rule file.
- The root keeps a decision trail per `pstack/skills/show-me-your-work/SKILL.md`, local and uncommitted, because this program is review-gated and the PR bodies carry the record.
