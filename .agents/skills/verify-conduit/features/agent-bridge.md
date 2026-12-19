# Agent bridge

Conduit creates one ui-sdk agent bridge in the signed-in app shell and registers its `snapshot`, `query`, and `act` tools through WebMCP (`document.modelContext`). A browser's built-in agent can then read the page's components and call their actions. A step on a control marked `data-agent-confirm` asks the person first in a "Let the assistant do this?" dialog.

## Sub-features

- `snapshot` lists the page's components with a `ref`, `component`, `label`, state (`value`, `open`, `checked`), and `actions`. The composer is a `markdown-editor` named `Message #<channel>` with `setValue`, `clear`, and `append`. `Send message` carries `confirm: "Sends the message to #<channel>"`.
- `act` runs `{"steps": [{"ref", "action", "args"}]}` in order. A `ref` is a snapshot ref such as `c34`, a label, row text, or `"Place > Name"`. A step with any other key fails before any step runs. The result is `{ok, error?: {step, message}, steps, values}`.
- `query` takes `{text?, within?, kind?, closed?, from?}` and returns matching components.
- `confirm` gates the composer's `Send message` and `Save` buttons. The dialog has `Don’t allow` (curly apostrophe) and `Allow`. A refusal returns `ok: false` with `The person said no to "<confirm text>".`, and the dialog is `data-agent-hidden`, so the agent cannot answer it.
- Agent actions the app adds on top of ui-sdk's components: `move(key, index)` on the `reorder-list`s `Sidebar section order`, `Room tab order`, and `Manage tab order`; `move(roomId, groupId)` on the `transfer-lists` `Sidebar rooms`; `setOpen` on each sidebar group's `collapsible` (Favorites, sections, Channels, Direct messages).

## How to get to it (user POV)

- Sign in and open any page of a workspace. The bridge is mounted in `AppShell` (`apps/client/src/components/app-shell.tsx`), so sign-in, sign-up, onboarding, and reset-password have no tools.
- A browser with WebMCP lists the three tools for the page. Chromium in Playwright has no `document.modelContext`, so `registerTools` does nothing there unless the driver adds the stand-in below.

## Driving it with drive.py

Preconditions:

- A signed-in account with a workspace, from the `account` journey or `--reuse`.

- **Run it.** `drive.py run --reuse bridge`.
- **Read.** The journey calls `run.bridge_on()` before its first `visit`, which installs a stand-in `document.modelContext` that collects the tools on `window.__agentTools`. `run.bridge("snapshot")` returns the component list. The journey asserts the composer, `Send message` with its confirm text, and the open `Channels` collapsible.
- **Act.** `run.bridge("act", {"steps": [{"ref": <composer ref>, "action": "setValue", "args": [text]}]})` fills the composer, and the textbox shows the text.
- **Confirm.** `run.bridge("act", {...press Send message...}, wait=False)` starts the step without waiting, so the journey can answer the dialog. Choosing `Don’t allow` makes `run.bridge_result()` return `ok: false` and posts nothing. Choosing `Allow` sends the message, which stays after a reload.
- **Persisted agent action.** `setOpen` `[false]` on the `Channels` collapsible sets the sidebar button `Channels` to `aria-expanded="false"`, which survives a reload. The journey opens it again at the end.
- **Proof.** The screenshots are `composer filled by the agent`, `send asks the person first`, `agent message after reload`, and `channels group still collapsed after reload`.

## Gotchas

- Proof for a user-facing change still goes through clicks and typing. `act` calls component APIs directly, so it skips pointer and keyboard handling. Use the bridge to check agent-facing behavior, or to read state in one call, not to stand in for the user's path.
- On the signed-in home page, `snapshot` returned about 7,300 characters against about 5,000 for `aria_snapshot()`, so it is not a cheaper way to read the whole page. Use `query` with `within` or `text` to read one region.
- Labels repeat. `"Channels"` names the `Channels` collapsible, the `More actions for Channels` menu, and `Add channels`, so an `act` step or a `query` `within` by that label fails with a list of refs. Take the ref from a fresh snapshot, and read a new snapshot after a reload, since refs can change.
- An `act` step that hits a confirm waits until the dialog is answered. Call it with `wait=False`, or the journey hangs until the navigation timeout.
- Six buttons near the top of the home page's snapshot have no label, so a step can reach them only by ref.
