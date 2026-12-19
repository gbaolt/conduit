# Account and onboarding

A new user creates an email-and-password account, verifies their email with a 6-digit code, signs in, and creates a workspace. The workspace opens on its default channel, `#all-<normalized-name>` (falling back to the slug if the normalized name is empty).

## Sub-features

- `signup` creates an account and moves to `/verify-email?email=...&type=email-verification`.
- `verify` accepts the emailed code. The driver substitutes a dev-database write for it, because no inbox is reachable.
- `signin` sends a verified user with no workspace to `/onboarding`, showing "Signed in as <email>". A user with one workspace goes straight into it. A user with several opens the one last used in this browser, or `/onboarding` when this browser has none stored.
- `signin-unverified` opens the "Verify your email first" dialog for an unverified account.
- `create-workspace` creates a workspace and should open its default channel.
- `pick-workspace` opens an existing workspace from "Choose a workspace" (first sign-in with no workspaces or invitations shows "Set up your workspace" instead).

## How to get to it (user POV)

- Go to `/sign-up`, fill in the form, and choose "Create account".
- Go to `/sign-in` and choose "Sign in". "Forgot password?" leads to `/forgot-password`.
- On `/onboarding`, choose "Create a workspace", a listed workspace under "Your workspaces", an invitation under "Invitations", or a domain-joinable workspace under "Join your team".
- "Continue with Google" and "Continue with GitHub" need real OAuth accounts, so they are out of scope.

## Driving it with drive.py

Preconditions:

- `drive.py doctor` passes.

- **Sign up.** Run `drive.py run account`. It fills the textboxes `Name`, `Email`, `Password` (exact), and `Confirm your password`, then checks the checkbox named `I agree to all Terms...` and chooses the button `Create account`. The URL becomes `/verify-email?...`.
- **Verify.** The journey runs `scripts/mark-verified.mts <email>`, which prints `verified <email>`.
- **Sign in.** It fills `Email` and `Password` and chooses `Sign in`. The URL becomes `/onboarding`, and the text `Signed in as <email>` is visible.
- **Create workspace.** It chooses the button `Create a workspace`, fills `Name` (the URL slug fills itself), and chooses `Create workspace`. Expected result: the level-1 heading matching `all-<normalized-name>` (its full accessible name starts with `Star channel`). The `Message #all-<normalized-name>` textbox is asserted in `journey_message`.
- **Pick workspace.** On "Choose a workspace", it chooses the button whose name starts with the workspace name. The default channel opens.
- **Proof.** The screenshots are `sign-up form filled`, `verify-email page after sign-up`, `onboarding after sign-in`, `create workspace form`, and `after create workspace`. `.verify/account.json` records the email and workspace.

## Gotchas

- Known failing as of commit `5fe800a` (first seen at `33f62cf`, still failing after the sign-in routing changes in `0e04194` and `2db68c0`): after sign-in, `Create workspace` lands on "Choose a workspace" instead of opening the new workspace. A full page load of `/` then opens it, so the client router probably reuses the `/` → `/onboarding` redirect it cached at sign-in (a guess, not confirmed). The journey records this as FAIL, recovers through the picker, and goes on. Delete this note once the app is fixed and the check passes.
- Seen as of commit `5fe800a`: signing into an account that already has a workspace (`seed`, `catchup`) logs `400 GET /auth/organization/get-active-member-role` before the active workspace is set. The `catchup` journey's second sign-in also logs 403s on `/channels`, `/ai-settings`, and `/notification-settings`. Every sign-in, including `account`, logs three `404 GET http://localhost:3000/`. The report's "Browser console errors" section lists them; they do not fail a journey.
- The terms control is a ui-sdk checkbox: a `button` with `role=checkbox` next to a hidden `<input>`, so `get_by_label` matches two elements. Use `get_by_role("checkbox", ...)`.
- Sign-up sends a real verification email through Resend, so keep to `@resend.dev` addresses.
- The workspace slug is derived from the name, so a reused name fails with `SLUG_TAKEN`. The journey adds a timestamp.
