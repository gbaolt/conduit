- Plan scope: multi-pr
- Plan detail: macro
- Repo guardrails: prose-only

# Channel tabs: Files & links, folders, links, tab order

Slack-style tabs for channels and DMs. The tab strip under the header gains a permanent **Files & links** tab, **folder** tabs, and **link** tabs. Anyone allowed by the channel's new tab permission can drag tabs into a new order, hide them, and delete them, both in the strip and in a new **Tabs** page of the channel details dialog. The workspace sidebar moves to the same diceui Sortable component, so its sections reorder by drag.

## Product decisions (settled with the user)

- **Files & links is always shown.** It does not wait for the first file or link. It can be hidden from Manage tabs but not deleted. Messages can be neither hidden nor deleted.
- **Folders hold links, canvases and files.** A file item points at a file already shared in the room, or at a new upload that is posted to the room first, as Slack does.
- **Tab permission is a channel setting.** The Settings page gets a "Choose who can add, remove, and reorder tabs" card with **Everyone** (default) and **Channel managers**. A DM is always Everyone. Even when it is set to managers, anyone who can post may add, remove, and rename items inside a folder (Slack's rule).
- **Reorder uses `Sortable` from `@conduit/ui`**, built on ui-sdk's `createReorder`. It works horizontally for the strip and vertically for Manage tabs and the sidebar, and it supports keyboard dragging (Enter or Space to pick up, arrows to move, Esc to cancel) with screen-reader announcements. Sidebar rows move between groups through ui-sdk's `createTransfer`.

Non-goals: a Pins tab (the header's pinned button stays), Lists, Workflows, live push of tab changes to other viewers (they refetch on focus and on navigation), a mobile layout beyond the existing responsive strip.

## Reference UI

- **Strip:** `Messages · <canvas tabs> · Files & links · <folder tabs> · <link tabs> · +`, in the channel's saved order. A link tab opens the URL in a new tab. A folder tab opens a popover listing its items (icon, title, domain or "Shared by {name} on {date}"), each with a `⋯` menu, plus an Add row.
- **`+` menu:** Link, Folder, Canvas, then a separator, then Customize tabs (opens the details dialog on Tabs).
- **Add link dialog:** URL (required), display name, emoji, and folder (none, an existing one, or a new one).
- **Files & links tab:** a search box; chips All / Files / Media / Links on the left and a sort select (Newest, Oldest) on the right; one list of rows (icon or favicon, bold title, grey domain or "Shared by {name} on {date}").
- **Details dialog, Tabs page:** "Manage tabs. Reorder, add, remove, and hide the tabs that everyone sees in this channel." A sortable list with a muted "Hidden" label on hidden rows, an eye toggle and a delete button on hover, and a "+ New tab" button.
- **Details dialog, Settings page:** a card "Choose who can add, remove, and reorder tabs" with a select: Everyone, Channel managers.

## Shared contract (locked by PR 1; later PRs may not change it without broadcasting)

```ts
// packages/contract
type RoomTabKey =
  | 'messages' | 'files'
  | `canvas:${string}` | `folder:${string}` | `link:${string}`;

type RoomTabLayout = { order: RoomTabKey[]; hidden: RoomTabKey[] };

type RoomBookmark = {
  id: string; roomId: string; folderId: string | null;
  kind: 'link' | 'canvas' | 'file';
  title: string; emoji: string | null;
  url: string | null;      // kind 'link'
  canvasId: string | null; // kind 'canvas'
  fileId: string | null;   // kind 'file'
  position: number;
  createdBy: { id: string; name: string }; createdAt: Date;
};
type RoomFolder = { id: string; roomId: string; name: string; createdAt: Date };

// ChannelPermissions gains one key:
//   tabs: ChannelAudience   // who may add, remove, hide, and reorder tabs
// channel-policy gains actions:
//   'editTabs'     -> permissions.tabs audience; DM: any member; archived: nobody
//   'editFolders'  -> same rule as 'post'

/** Pure: the strip's visible tabs in order. Drops keys whose target is gone, appends new
 *  canvases, folders and top-level links at the end, keeps 'messages' first and never hidden. */
function resolveRoomTabs(input: {
  layout: RoomTabLayout; canvasIds: string[]; folderIds: string[];
  topLevelLinkIds: string[];
}): { key: RoomTabKey; hidden: boolean }[];

const MAX_ROOM_TABS = 15;       // visible + hidden, Messages included
const MAX_ROOM_BOOKMARKS = 100; // folders + items per room

// oRPC
roomTabs.get({ roomId }) -> { layout: RoomTabLayout; folders: RoomFolder[]; bookmarks: RoomBookmark[] }
roomTabs.setLayout({ roomId, order, hidden })                 // editTabs
roomTabs.createFolder({ roomId, name }) -> RoomFolder         // editTabs
roomTabs.renameFolder({ folderId, name })                     // editFolders
roomTabs.deleteFolder({ folderId })                           // editFolders; deletes its items
roomTabs.addBookmark({ roomId, folderId, kind, url?, canvasId?, fileId?, title?, emoji? }) -> RoomBookmark
                                                              // editTabs when folderId is null, else editFolders
roomTabs.updateBookmark({ bookmarkId, title?, emoji?, url? })
roomTabs.moveBookmark({ bookmarkId, folderId, position })
roomTabs.removeBookmark({ bookmarkId })

roomLibrary.list({ roomId, filter: 'all' | 'files' | 'media' | 'links',
                   query?: string, sort: 'newest' | 'oldest', cursor?: string })
  -> { items: LibraryItem[]; nextCursor: string | null }
type LibraryItem =
  | { kind: 'file'; file: ListedFile }                          // media = image/* and video/*
  | { kind: 'canvas'; canvas: CanvasSummary; sharedBy; sharedAt } // counted as Files
  | { kind: 'link'; url: string; title: string | null; domain: string;
      messageId: string; sharedBy: { id; name }; sharedAt: Date };
```

**Database (PR 1, one migration):**

- `Room.tabLayout Json @default("{\"order\":[],\"hidden\":[]}")`, `Room.tabAudience ChannelAudience @default(EVERYONE)`.
- `RoomFolder(id, organizationId, roomId, name, createdById, createdAt)`, unique `(roomId, name)`.
- `RoomBookmark(id, organizationId, roomId, folderId?, kind, title, emoji?, url?, canvasId?, fileId?, position, createdById, createdAt)`, cascades from Room, RoomFolder, Canvas, and File, index `(roomId, folderId, position)`.
- `MessageLink(messageId, roomId, url, domain, position, createdAt)`, PK `(messageId, position)`, index `(roomId, createdAt)`. Written when a message is sent or edited, and cleared when it is deleted. It is the source for the Links filter, because `Message.linkPreview` holds only the first link.

## Repo rules every thread follows

1. Open PRs against `staging`; branch from `origin/staging`. Conventional commits; no body line of 100+ characters.
2. Run CodeGraph first: `codegraph sync <worktree>`, then `codegraph_explore` before Grep or Read.
3. Load the skills that match the task before coding (AGENTS.md table): `conduit-structure`, `conduit-components`, `orpc-contract` for `packages/contract`, `nestjs-best-practices` for `apps/server/src` (the oRPC contract and Better Auth win over its DTO, auth, and error rules), `conduit-database` for Prisma, `vercel-react-best-practices` and `vercel-composition-patterns` for components, `next-dev-loop` before reporting client work done, `verify-conduit` for screenshots.
4. Read `DESIGN.md` before UI work. It is at the repo root on `origin/staging`; the uncommitted move to `docs/DESIGN.md` is not on that branch.
5. Policy lives in `packages/contract/src/lib/channel-policy.ts` (`canChannel` / `checkChannel`); the server calls `checkChannel` and the client hides controls with `canChannel`. Never duplicate a rule.
6. Components are shadcn-style families of parts (`room-sidebar.tsx`, `room-details-*` are the models). UI primitives come from `@conduit/ui`; a new primitive is added there with the shadcn CLI, not hand-copied.
7. Tests sit in `__tests__/` beside the code and assert observable behavior. Contract pure functions get unit tests; server services get service tests with the repository faked; client logic in `lib/` gets unit tests.
8. Verify signed-in flows with a `delivered+<tag>@resend.dev` test account marked verified in the dev DB, and list the test data left behind.

## Waves

| Wave | PR  | Thread title                                | Disjoint write scope                                                                                                                                                                                                                                  | Depends on | Review                                               | Detail | Class    |
| ---- | --- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ---------------------------------------------------- | ------ | -------- |
| 1    | 1   | Channel tabs: contract and schema           | `packages/contract/src/{schemas,lib}/` (tabs, library, policy, permissions), `apps/server/database/schema.prisma` + one migration, `toChannel` mapping of `tabs`                                                                                      | none       | dual-lens (council optional: public API + migration) | macro  | frontier |
| 1    | 2   | Sortable primitive and sidebar drag reorder | `packages/ui` (diceui sortable + `components.json` registry), `apps/client/src/features/rooms/components/room-dnd.tsx`, `room-sidebar.tsx`, `features/channels/components/sidebar/`, `features/workspace/components/workspace-sidebar/`               | none       | dual-lens + ui-review                                | macro  | frontier |
| 2    | 3   | Files & links tab                           | `apps/server/src/room-library/` (new module), the message send, edit, and delete paths that write `MessageLink`, the backfill script, `apps/client/src/features/room-library/` (new), and the mount of the tab in `room-tabs.tsx` + `lib/room-tab.ts` | 1          | dual-lens + ui-review                                | macro  | frontier |
| 2    | 4   | Tabs, folders and links API                 | `apps/server/src/room-tabs/` (new module), `channels.setPermissions` accepting `tabs`, `apps/client/src/services/room-tabs/` (queries and mutation hooks)                                                                                             | 1          | dual-lens                                            | macro  | frontier |
| 3    | 5   | Tab strip: order, folders, links, + menu    | `apps/client/src/features/rooms/components/room-tabs.tsx`, `features/rooms/lib/room-tab.ts`, `features/room-tabs/` (new: folder popover, add-link dialog, folder dialog, tab item menus)                                                              | 2, 3, 4    | dual-lens + ui-review                                | macro  | frontier |
| 3    | 6   | Manage tabs page and tab permission         | `apps/client/src/features/channels/components/dialogs/channel-details-dialog.tsx` (Tabs page, Settings card), `channel-dialogs-provider.tsx` (`tab: 'tabs'`), DM details dialog Tabs page                                                             | 2, 4       | dual-lens + ui-review                                | macro  | frontier |

PR 5 and PR 6 both reuse the Sortable from PR 2 and the hooks from PR 4. PR 5 owns the strip, and PR 6 owns the dialog. The only link between them is that the `+` menu's Customize tabs item opens `{ kind: 'details', tab: 'tabs' }`, a dialog shape PR 6 adds. PR 5 calls it through `useChannelDialogs` and waits for PR 6's type, or stacks on PR 6 if PR 6 merges first.

## PR blocks

### PR 1. Channel tabs: contract and schema (Wave 1)

- **Goal:** lock every type, policy action, limit, and table above, so Wave 2 builds on stable ground.
- **Reference:** `packages/contract/src/schemas/rooms.ts:20` (`ChannelPermissionsSchema`), `packages/contract/src/lib/channel-policy.ts:111-137`, `apps/server/src/rooms/infrastructure/prisma-rooms.repository.ts:78` (`toChannel`), the `ChannelSection` model and its `position` reorder pattern.
- **Acceptance:** `resolveRoomTabs` unit tests cover: Messages always first and never hidden; unknown keys dropped; new canvases, folders, and links appended; a canvas filed in a folder leaves the strip; Files & links present when missing from the saved order. Policy tests cover `editTabs` and `editFolders` for everyone, managers, DM, and archived. The migration applies on a copy of dev data, and existing channels read `permissions.tabs = 'everyone'`.
- **Checks:** contract tests, `prisma migrate dev`, server typecheck, client typecheck.

### PR 2. Sortable primitive and sidebar drag reorder (Wave 1)

- **Goal:** add diceui Sortable to `@conduit/ui`, then rebuild sidebar dragging on it. Users drag their own sections to reorder them, replacing Move up and Move down as the main path (keep the menu items as the non-pointer fallback). Dragging a row onto Favorites, a section, Channels, or DMs keeps today's star, unstar, and file behavior.
- **Reference:** `room-dnd.tsx:48` (current `DndContext` + `useDraggable`), `workspace-rooms.tsx:122`, `sidebar-groups.ts:121` (`sidebarDrop`, unchanged), `channel-group.tsx:76` (`moveBy`), `useReorderChannelSections` in `services/channels/hooks.ts:191`.
- **Risk to settle first:** Sortable creates its own `DndContext`. Decide with a spike whether the row-to-group drop runs inside the same context (preferred, one sensor setup) or nested, and keep the 6 px mouse activation distance so a click still opens the room, and touch long-press still opens the row menu.
- **Acceptance:** dragging a section persists the new order after a reload; the keyboard reorder announces moves; Favorites, Channels, and DMs cannot be dragged; every existing `sidebar-groups` test passes; no hydration id mismatch (`id` stays fixed).
- **Checks:** client lint, typecheck, and unit tests; `next-dev-loop`; `verify-conduit` screenshots of a drag in progress and the result.

### PR 3. Files & links tab (Wave 2)

- **Goal:** a permanent Files & links tab that lists the room's files, canvases, and links, with search, filter chips, sort, and infinite scroll.
- **Server:** write `MessageLink` rows from the URLs in a message body on send and edit (reuse the URL detection the link-preview path already uses), delete them on message delete, backfill existing messages with an idempotent script, and add `roomLibrary.list` with cursor paging on `(createdAt, id)`. Readers must be able to read the room (`rooms.find` scope). Search matches file name, canvas title, link title, and URL.
- **Client:** `features/room-library/` with parts (search, filter chips, sort select, list, row, empty state, skeleton); mount it as the `files` tab in `room-tabs.tsx`, keep-mounted like Messages.
- **Reference:** `prisma-search.repository.ts:53` (`fileWhere`, `toFile`), `link-preview.fetcher.ts` (URL handling), `LinkPreviewSchema` in `schemas/messages.ts:12`, `room-tabs.tsx:352` (keep-mounted tab content).
- **Acceptance:** a link posted in a message shows under Links within one refetch; a deleted message's file and links disappear; Media shows only images and video; Oldest reverses the order; a 200-item room pages without an N+1 query.
- **Checks:** service tests, backfill dry run, client tests, `verify-conduit` screenshots of each filter.

### PR 4. Tabs, folders and links API (Wave 2)

- **Goal:** the `roomTabs.*` procedures, the `tabs` permission in `channels.setPermissions`, and client query and mutation hooks with optimistic layout updates.
- **Rules:** enforce `MAX_ROOM_TABS` and `MAX_ROOM_BOOKMARKS` with typed domain errors; reject a bookmark whose canvas or file belongs to another room; accept only `http` and `https` URLs; derive a default title from the URL host when none is given; `setLayout` validates keys against existing targets and stores the normalized layout.
- **Reference:** `channel-sections.service.ts` + repository (reorder via a position transaction), `channels.service.ts:179` (`authorize`), `channel-sections.controller.ts` (controller shape), `services/channels/hooks.ts` (hook style, `useOptimisticMembership`).
- **Acceptance:** service tests for each policy branch, the limits, the cross-room rejection, and folder delete cascading its items.
- **Checks:** server lint, typecheck, and tests; client typecheck.

### PR 5. Tab strip: order, folders, links, + menu (Wave 3)

- **Goal:** the strip renders `resolveRoomTabs` output; drag-to-reorder in the strip (horizontal Sortable, gated by `canChannel('editTabs')`); folder tabs open a popover of items with add, rename, remove, and move actions; link tabs open their URL; the `+` menu gains Link, Folder, and Customize tabs; an add-link dialog and a folder-name dialog.
- **Reference:** `room-tabs.tsx:72` (`RoomTabsAddMenu`), `room-tabs.tsx:141` (strip, overflow fade, keep-mounted canvases), `features/rooms/lib/room-tab.ts`, `section-name-form.tsx` (name dialog pattern).
- **Acceptance:** reorder persists for every member; hidden tabs do not render; viewers without `editTabs` cannot drag and do not see Folder or Customize tabs; the active `?tab=` survives a reorder; the overflow arrows still work with 15 tabs.
- **Checks:** client tests for strip logic, `next-dev-loop`, `verify-conduit` screenshots of the strip, a folder popover, and the add-link dialog.

### PR 6. Manage tabs page and tab permission (Wave 3)

- **Goal:** a Tabs page in the channel and DM details dialogs (vertical Sortable list, hide toggle, delete, "+ New tab" that opens the `+` choices), and the Settings card that sets `permissions.tabs`.
- **Reference:** `channel-details-dialog.tsx:183` (`PostingPermissionsCard`), `:449` (dialog tabs), `RoomDetailsCard` and `RoomDetailsRow`, the two reference screenshots.
- **Acceptance:** Messages has no hide or delete control; Files & links can be hidden but not deleted; changing the setting to Channel managers removes the drag and edit controls for a plain member in another browser after a refetch.
- **Checks:** client tests, `verify-conduit` screenshots of the Tabs page and the Settings card as a manager and as a member.
