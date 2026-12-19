# Workspace members and invitations

An owner or admin sees the workspace's members in Settings and invites people by email. Each invitation shows as pending until the invitee joins or it expires after 7 days.

## Sub-features

- `members-table` is a data table (`Workspace members`) with search (`Search members...`), filters (`Role`, `Status`, `Joined`) from the `Filter` button (`Open filter command menu`) with `Reset all filters`, sorting, per-row `Actions for <name>` menus (`Assign as <role>`, `Deactivate` or `Reactivate`, `Remove from workspace`), and row selection driving the `Member actions` bulk bar (`Role`, `Deactivate`, `Reactivate`). The viewer's own row reads `(you)`.
- `invite` sends invitations to up to 20 comma-, semicolon-, whitespace-, or Enter-separated emails, as `Member` or `Admin` from `Invite as`.
- `pending` is a data table (`Pending invitations`) with search (`Search emails...`), filters (`Role`, `Invited by`, `Expires`), sorting, per-row `Revoke invitation for <email>` buttons, and row selection driving the `Invitation actions` bulk bar (`Revoke selected` → `Revoke N invitation(s)?` → `Revoke invitations`). When 0 invitations are pending, an empty panel renders instead of the table.
- `join-link` copies `/join/<token>` with `Copy join link` and shows the toast `Join link copied.` Only roles allowed to manage the join link see the button. Resetting the link is on Settings > Access.

## How to get to it (user POV)

- Go to `/settings`. On desktop (`>= 48rem`), it redirects to `/settings/members` (where `SettingsAdminGate` sends plain members to `/`). Mobile (`< 48rem`) stays on `/settings`.
- On `/settings/members` or `/settings/invitations`, choose `Invite people`.

## Driving it with drive.py

Preconditions:

- A signed-in account that owns its workspace, from the `account` journey.

- **Members.** Run `drive.py run --reuse invite`. It opens `/settings`, which lands on `/settings/members`, and asserts the `Workspace members` table is visible (the table renders the account's row with `owner` and `(you)`).
- **Invite.** It chooses `Invite people`, which opens the dialog `Invite people to <workspace>`. It fills the textbox `Email addresses` with `delivered+invitee<ts>@resend.dev` and chooses `Send invitations`. The dialog's `status` reads `Sent 1 invitation to <email>.`
- **Pending.** It chooses `Done` to close the dialog. On `/settings/invitations`, it asserts the `Pending invitations` table has a row containing the invitee's email (each row also has a `Revoke invitation for <email>` button).
- **Proof.** The screenshots are `members page`, `invite dialog filled`, `invitation sent`, and `pending invitation listed`.

## Gotchas

- `Send invitations` stays disabled until the textbox holds at least one valid email with no error. `Copy join link` is enabled as soon as the join link loads, even when `Email addresses` is empty.
- Inviting sends a real email through Resend. Keep to `@resend.dev` addresses.
- The admin settings pages send plain members home, so an account that is not an owner or admin never reaches them.
- The settings layout has two `main` elements. Use `get_by_role("main").last` for the page content.
