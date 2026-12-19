# Messages

A member types Markdown into a channel's composer and sends it. The message appears in the channel log right away and stays after a reload. Each message has actions on hover.

## Sub-features

- `send-enter` sends with Enter. Shift+Enter starts a new line.
- `send-button` sends with the `Send message` button, which is disabled while the composer is empty.
- `persist` keeps a sent message after a reload.
- `format` renders Markdown, so `**bold**` becomes `<strong>`. The `Formatting` toolbar offers Bold, Italic, Strikethrough, Link, Bulleted list, Numbered list, Inline code, Code block, and Table. Only one of its buttons is in the Tab order, and the arrow keys move between them.
- `actions` shows 3 quick-reaction toggle buttons (`React with <emoji>` with `aria-pressed="false"`, or `Remove <emoji>` with `aria-pressed="true"`), `Add reaction`, `Reply in thread`, `Save for later` (or `Remove from saved`), and `More actions` on each message. `More actions` holds Copy text, Copy link, Pin or Unpin, Edit, and Delete.
- `reactions` shows each existing reaction under the message as a toggle named `React <emoji>, <count>`, followed by a second `Add reaction`. The reaction picker has a toggle group `Quick reactions` whose items, `Change quick reaction N, <emoji>`, set the 3 quick slots.

## How to get to it (user POV)

- Open a channel from the sidebar (`navigation "Channels and direct messages"`). `/` redirects to the workspace's default channel.
- Type in the textbox `Message #<channel>` and press Enter, or choose `Send message`.

## Driving it with drive.py

Preconditions:

- A signed-in account with a workspace, from the `account` journey or `--reuse`.

- **Send.** Run `drive.py run --reuse message`. It types into `get_by_role("textbox", name=re.compile(r"^Message #"))` and presses Enter. An `article` holding the text appears in `get_by_role("log")`.
- **Stored.** The article's accessible name changes from `<author>, sending` to `<author>, <time>` (or `<author>, not sent` on failure), so wait with `expect(article).not_to_have_accessible_name(re.compile("sending"))` and confirm persistence after reload.
- **Persist.** After `page.reload()`, the same article is in the log.
- **Format.** The SKILL.md `--script` example sends `**bold** check` and finds `article >> strong` with the text `bold`.
- **Proof.** The screenshots are `composer with typed message`, `message stored`, and `message still there after reload`, and the log is in `NN-message-log.aria.txt`.

## Gotchas

- Reloading before the article loses `, sending` can drop the message, which tests the wrong thing.
- The composer is a Lexical `contenteditable`, so `fill()` does not work. Click it, then `type()`.
- The action buttons on a message appear on hover, but `get_by_role` finds them in the tree without hovering.
- `Formatting` names two controls: the `toolbar` and a toggle `button` that shows it on a phone. Select the toolbar with `get_by_role("toolbar", name="Formatting")`.
- On a reacted message `get_by_role("button", name="Add reaction")` matches two buttons, one in the action bar and one after the reaction chips. Scope it to the action bar or use `.first`.
- `Send message` and the edit form's `Save` carry `data-agent-confirm`. A click by a person sends at once; only an agent's `act` step opens the confirm dialog (see `agent-bridge.md`).
- With `NEON_REALTIME_URL` or `NEON_REALTIME_SECRET` unset, other tabs do not update live, but sending and history still work.
