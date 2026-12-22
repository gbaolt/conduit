# Channels

A member creates a channel from the sidebar and is taken into it. The channel stays listed in the sidebar's Channels section. A member can also browse the workspace's channels.

## Sub-features

- `create-public` creates a public channel and opens `/channels/<id>`.
- `create-private` creates a channel with `Make private` checked.
- `name-rules` keeps the typed text in the `Name` textbox and shows the normalized name below it as `# <normalized>` with a count of characters left (max 80). Normalizing turns uppercase, spaces, and Latin accents into lowercase letters, numbers, hyphens, and underscores, and the normalized name is what gets created. Non-Latin letters show "Use Latin letters. Accents are fine.", an empty normalized name shows "Enter a channel name.", and a taken name shows `"That channel name is already taken."` inline.
- `browse` opens `/directories/channels` through `Browse channels` to list and join workspace channels.
- `channel-actions` puts `Rename`, `Archive channel` / `Unarchive channel`, `View details`, `Add people`, and `Change to private` / `Change to public` inside the `Channel details` submenu under `Actions for #<name>`. The top level also has a `Copy` submenu (`Copy name`, `Copy link`), `Star channel` / `Unstar channel`, a `Move to` submenu (Channels, your sections, `New section`), `Leave channel`, and `Delete channel`.
- `sidebar-groups` shows Favorites, your own sections, Channels, and Direct messages, in that order. Each is a `group` with a collapse button named after it and a `More actions for <name>` menu. Channels' menu adds `New section`, and a section's menu has Rename, Move up, Move down, and Delete section. A collapsed group stays collapsed after a reload, and still shows the open room. Deleting a section moves its channels back to Channels.
- `sidebar-moves` drags a row onto Favorites to star it, or a channel onto a section to file it there. Sections reorder by mouse, touch long-press, or keyboard in the list `Sidebar section order`. Agents reach the same moves through the bridge (see `agent-bridge.md`).

## How to get to it (user POV)

- In the sidebar, choose the button `Add channels`, then the menuitem `Create a new channel` or `Browse channels`.
- In the sidebar, choose the button `Actions for #<name>` next to a channel, or the same button in the channel header.

## Driving it with drive.py

Preconditions:

- A signed-in account with a workspace. As the owner, it can create public channels.

- **Create.** Run `drive.py run --reuse channel`. Inside `navigation "Channels and direct messages"` → `group "Channels"`, it chooses `Add channels`, then `Create a new channel`, which opens the dialog `Create a channel`. It fills the textbox `Name` with `verify-<ts>` and chooses `Create channel`. The URL becomes `/channels/<id>`, and the level-1 heading matches the channel name (its full accessible name is `Star channel <name>` or `Unstar channel <name>`).
- **Persist.** After a reload, `get_by_role("navigation", name="Channels and direct messages")` has a link matching the channel name.
- **Proof.** The screenshots are `create channel dialog`, `new channel open`, and `channel in sidebar after reload`.

## Gotchas

- `Create channel` stays disabled until the name passes validation, which runs on change.
- A member without the permission to create public channels sees "this channel will be private" in place of the `Make private` checkbox. The journey's account is the owner, so it never sees this.
- Channels the journey creates stay in the test workspace in the shared dev database.
- A channel's sidebar link name includes `, unread`, `, draft`, or `, muted` suffixes when those states apply, so an exact-name match fails once someone else posts or a draft exists.
- Each custom sidebar section also renders an `Add channels` button, which creates a channel in that section or files one of your channels into it, and each group has its own `More actions for <name>` menu. Scope both to `group "Channels"`.
- Right after sign-in, the sidebar renders a `Workspace` placeholder with an empty channel list for a moment, even after the network goes idle. Wait for the workspace's name before looking for channel links.
