# Conduit product requirements

Conduit is team chat with the work built in. Workspaces, channels, threads, and DMs hold the conversation. Canvas and Issues hold the work that comes out of it. An AI layer connects the two. It catches you up, drafts canvases from threads, and answers questions from what your team already wrote.

Last updated 2026-12-20.

## How to use this document

This file is the project tracker. Every sub-feature has an ID, a status, and the PR that shipped it.

- A status is one of `Not started`, `In progress`, or `Shipped`.
- The PR that changes a sub-feature's status updates this file in the same diff. A PR that ships a sub-feature without updating this file fails review.
- This file says what each feature does and why. A feature that needs design work gets its own `docs/plans/<feature>.md` for how.
- To add, cut, or move a sub-feature, open a PR against this file. Review it like code.
- Domain words follow [`GLOSSARY.md`](GLOSSARY.md). A new term goes there first.

## Who Conduit is for

Conduit is for product teams and startups of 5 to 50 people who use it as their main chat. It is built to launch to real teams, so admin controls are in scope. Billing is not.

## What Slack doesn't do

Slack keeps conversation and work in separate places, and its AI sits beside both. In Conduit, the AI reads the conversation and acts on the work:

- **Catch me up** summarizes everything unread since your last visit, with a link to every source message.
- **Summaries** cover a thread or a channel over a time range, on demand.
- **Smart Activity** ranks mentions and replies by urgency and folds the noise together.
- **Thread to canvas** drafts a spec or meeting notes from a discussion.
- **Ask Conduit** answers questions from the messages, canvases, and files you can access, and cites each source.

## Not now

These are out of scope. Don't start them without a PR that moves them into a milestone.

- Huddles, voice calls, and video calls.
- An app marketplace, and integrations with other tools such as Linear or Jira.
- Workflows, including building one from a plain-English description. Cut on 2026-12-19.
- Built-in AI teammates, and a bot API. Agents connected through MCP moved to [M6](#m6-agents) on 2026-12-20.
- An admin analytics page. Cut on 2026-12-19.
- Shared channels between workspaces.
- Enterprise features: SAML SSO, retention policies, and eDiscovery.
- Native mobile apps. The web app works on a phone screen instead.
- Billing and plans. Every workspace is free, with a cap on storage.
- A monthly AI usage cap per workspace, and a usage meter. Conduit is not serving real teams yet.
- UI languages other than English.

## Quality targets for every feature

Each milestone's exit check tests against these targets.

- A sent message appears on other open clients in under 200 ms at p95 on a normal connection.
- Every screen meets WCAG 2.2 AA, and every action works from the keyboard.
- Every screen supports the light and dark themes.
- Every screen works on a 360 px wide phone screen.
- The UI is in English.

## AI rules

These rules apply to every AI feature, including the ones listed under AI later.

- The AI reads only what the member who asked can read. That includes the private channels and DMs they belong to.
- AI output is visible only to the member who asked, until they click **Share to thread**.
- Every summary and answer links to the messages it used.
- A workspace admin can turn AI off for the whole workspace.
- Conduit never uses workspace data to train a model.
- Conduit pays for the built-in AI features on its own model account.

These rules apply to agents:

- An agent reads and writes only what the member who connected it can read and write, and only inside the grant.
- An agent never reads a conversation. Issues and canvases can still hold text that someone copied from a conversation. The consent screen and the **Allow agents** setting say so.
- An agent's write is public as soon as it happens, because the member granted the write scope. Every agent write shows the member and the agent, such as "Alex via Claude".
- Conduit does not control what an agent's vendor keeps or trains on.
- Agent calls never run Conduit's built-in AI features, so Conduit pays nothing for them.

## Success metrics

Targets get set once M2 ships and there is a baseline to measure against.

| Metric                                            | What it shows                   |
| ------------------------------------------------- | ------------------------------- |
| Weekly active members per workspace               | Teams keep using Conduit        |
| Share of messages that get a reply within 4 hours | Conversations move              |
| Days per week an active member opens Conduit      | Conduit is the team's main chat |
| Catch-ups opened per active member per week       | Catch me up saves people time   |

## Current stack

- A pnpm and Turborepo monorepo. `apps/client` is the Next.js app and `apps/server` is the NestJS API.
- The API contract lives in `packages/contract` as oRPC procedures. `apps/server` implements it.
- Better Auth handles sign-in and tenancy. A workspace is a Better Auth organization.
- Prisma 7 talks to Postgres on Neon. The schema is `apps/server/database/schema.prisma`.
- Arcjet protects the Nest API and the Better Auth routes.
- `packages/ui` holds the shared components, including `Message` and `MessageScroller`. A Lexical editor kit lives in `apps/client/src/components/editor/`: `core/` is what the composer and canvases share, and `blocks/` is canvas only.
- Message files live in S3-compatible storage (Cloudflare R2). The browser uploads straight to it, and the API signs every link.
- Upstash Vector is the search index: a Hybrid index with BM25 and an embedding model Upstash runs, one namespace per workspace. Postgres stays the source of truth and decides access.

AI calls already power summaries, Smart Activity, and Catch me up. Messages are stored in Postgres and delivered live through Neon Realtime.

## Milestones

Each milestone ships its core features first, then the AI feature that depends on them.

| Milestone                            | Core features                            | AI feature                  | Status      |
| ------------------------------------ | ---------------------------------------- | --------------------------- | ----------- |
| [Foundations](#foundations)          | Sign-in, workspaces, channels, sections  | None                        | Shipped     |
| [M0](#m0-workspace-admin)            | Invitations, member management, settings | None                        | Shipped     |
| [M1](#m1-messaging)                  | Messages, threads, DMs, realtime         | Summaries                   | Shipped     |
| [M2](#m2-activity-and-notifications) | Activity feed, notifications             | Smart Activity, Catch me up | Shipped     |
| [M3](#m3-files-and-search)           | Files, search, command menu              | Ask Conduit                 | Shipped     |
| [M4](#m4-canvas)                     | Canvas                                   | Thread to canvas            | Shipped     |
| [M5](#m5-issues)                     | Issues                                   | None                        | Shipped     |
| [M6](#m6-agents)                     | Agents through MCP                       | None                        | Not started |

## Foundations

These features shipped before this document existed. Rows without a PR landed as direct commits.

| ID   | Sub-feature                                                             | Status  | PR                                                 |
| ---- | ----------------------------------------------------------------------- | ------- | -------------------------------------------------- |
| F.1  | Sign up and sign in with email and password, or with OAuth              | Shipped | No PR                                              |
| F.2  | Email verification with a one-time code, and password reset             | Shipped | No PR                                              |
| F.3  | Create, list, and switch workspaces, with onboarding                    | Shipped | No PR                                              |
| F.4  | Accept an invitation to a workspace                                     | Shipped | No PR                                              |
| F.5  | Arcjet protection on the Nest API and the Better Auth routes            | Shipped | No PR                                              |
| F.6  | The channel model and the default channel                               | Shipped | [#28](https://github.com/chef0111/conduit/pull/28) |
| F.7  | The core channel API                                                    | Shipped | [#29](https://github.com/chef0111/conduit/pull/29) |
| F.8  | The resizable channel sidebar and the channel page                      | Shipped | [#30](https://github.com/chef0111/conduit/pull/30) |
| F.9  | Create, browse, rename, copy, leave, and delete channels                | Shipped | [#31](https://github.com/chef0111/conduit/pull/31) |
| F.10 | Archive a channel and switch it between public and private              | Shipped | [#32](https://github.com/chef0111/conduit/pull/32) |
| F.11 | Channel details, with topic, description, members, and channel managers | Shipped | [#33](https://github.com/chef0111/conduit/pull/33) |
| F.12 | Star channels and group them into sidebar sections                      | Shipped | [#34](https://github.com/chef0111/conduit/pull/34) |

## M0 Workspace admin

A team can't try messaging until more than one person can get in. Today a member can accept an invitation, but nothing in the app sends one.

| ID   | Sub-feature                                                            | Status  | PR                                               |
| ---- | ---------------------------------------------------------------------- | ------- | ------------------------------------------------ |
| M0.1 | Invite people by email                                                 | Shipped | [#55](https://github.com/gbaolt/conduit/pull/55) |
| M0.2 | Invite people with a shareable link that an admin can reset            | Shipped | [#56](https://github.com/gbaolt/conduit/pull/56) |
| M0.3 | Revoke a pending invitation                                            | Shipped | [#55](https://github.com/gbaolt/conduit/pull/55) |
| M0.4 | Remove a member from the workspace                                     | Shipped | [#54](https://github.com/gbaolt/conduit/pull/54) |
| M0.5 | Deactivate and reactivate a member                                     | Shipped | [#54](https://github.com/gbaolt/conduit/pull/54) |
| M0.6 | Change a member's role to owner, admin, or member                      | Shipped | [#54](https://github.com/gbaolt/conduit/pull/54) |
| M0.7 | Edit the workspace name, icon, and URL slug                            | Shipped | [#57](https://github.com/gbaolt/conduit/pull/57) |
| M0.8 | Choose who can create channels and who can create public channels      | Shipped | [#57](https://github.com/gbaolt/conduit/pull/57) |
| M0.9 | Let people with an email on a listed domain join without an invitation | Shipped | [#56](https://github.com/gbaolt/conduit/pull/56) |

**Exit check.** An admin invites a new person by email. That person joins from the email, and the admin changes their role and then removes them, all from the UI.

## M1 Messaging

Every other feature reads or writes messages, so messaging comes first.

| ID    | Sub-feature                                                                             | Status  | PR                                               |
| ----- | --------------------------------------------------------------------------------------- | ------- | ------------------------------------------------ |
| M1.1  | Deliver messages in realtime to every open client                                       | Shipped | [#59](https://github.com/gbaolt/conduit/pull/59) |
| M1.2  | Send, edit, and delete messages                                                         | Shipped | [#59](https://github.com/gbaolt/conduit/pull/59) |
| M1.3  | Rich text with Markdown shortcuts, built on the Lexical kit                             | Shipped | [#59](https://github.com/gbaolt/conduit/pull/59) |
| M1.4  | Mention a person, `@channel`, or `@here`                                                | Shipped | [#61](https://github.com/gbaolt/conduit/pull/61) |
| M1.5  | Emoji reactions                                                                         | Shipped | [#61](https://github.com/gbaolt/conduit/pull/61) |
| M1.6  | Threads, with **Also send to channel**                                                  | Shipped | [#62](https://github.com/gbaolt/conduit/pull/62) |
| M1.7  | Unread markers, and remembering where each member stopped reading                       | Shipped | [#60](https://github.com/gbaolt/conduit/pull/60) |
| M1.8  | Typing indicators                                                                       | Shipped | [#60](https://github.com/gbaolt/conduit/pull/60) |
| M1.9  | Online and away status                                                                  | Shipped | [#60](https://github.com/gbaolt/conduit/pull/60) |
| M1.10 | Keep a saved draft for each conversation                                                | Shipped | [#60](https://github.com/gbaolt/conduit/pull/60) |
| M1.11 | Pin messages to a conversation                                                          | Shipped | [#61](https://github.com/gbaolt/conduit/pull/61) |
| M1.12 | **Save for later** on any message                                                       | Shipped | [#61](https://github.com/gbaolt/conduit/pull/61) |
| M1.13 | Link previews                                                                           | Shipped | [#61](https://github.com/gbaolt/conduit/pull/61) |
| M1.14 | One-on-one DMs                                                                          | Shipped | [#62](https://github.com/gbaolt/conduit/pull/62) |
| M1.15 | Group DMs of up to 10 people, including you                                             | Shipped | [#62](https://github.com/gbaolt/conduit/pull/62) |
| M1.16 | **Turn into a private channel**, offered when someone adds an 11th person to a group DM | Shipped | [#62](https://github.com/gbaolt/conduit/pull/62) |
| M1.17 | A DM with yourself, for notes                                                           | Shipped | [#62](https://github.com/gbaolt/conduit/pull/62) |
| M1.18 | AI: summarize a thread, or a channel over a time range                                  | Shipped | [#63](https://github.com/gbaolt/conduit/pull/63) |
| M1.19 | AI admin control: turn AI on or off for the workspace                                   | Shipped | [#63](https://github.com/gbaolt/conduit/pull/63) |

File attachments ship in M3, together with file storage. An edited message shows no "(edited)" mark.

**Exit check.** Two members in different browsers exchange channel messages, thread replies, reactions, and DMs. Delivery meets the 200 ms p95 target. A summary of a 50-message thread links to the messages it used.

## M2 Activity and notifications

Members need to know what needs them without reading every channel.

| ID   | Sub-feature                                                                                  | Status  | PR                                               |
| ---- | -------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------ |
| M2.1 | An Activity feed with mentions, thread replies, reactions to your messages, and channel adds | Shipped | [#76](https://github.com/gbaolt/conduit/pull/76) |
| M2.2 | **All** and **Unread** filters, and **Mark all read**                                        | Shipped | [#83](https://github.com/gbaolt/conduit/pull/83) |
| M2.3 | Set notifications per channel to all messages, mentions only, or nothing                     | Shipped | [#77](https://github.com/gbaolt/conduit/pull/77) |
| M2.4 | Mute a channel                                                                               | Shipped | [#77](https://github.com/gbaolt/conduit/pull/77) |
| M2.5 | Do Not Disturb, on a schedule or as a snooze                                                 | Shipped | [#77](https://github.com/gbaolt/conduit/pull/77) |
| M2.6 | Browser push notifications                                                                   | Shipped | [#81](https://github.com/gbaolt/conduit/pull/81) |
| M2.7 | An email digest of unread mentions after a member has been away for 1 hour                   | Shipped | [#78](https://github.com/gbaolt/conduit/pull/78) |
| M2.8 | AI: Smart Activity ranks the feed by urgency and folds the noise together                    | Shipped | [#80](https://github.com/gbaolt/conduit/pull/80) |
| M2.9 | AI: Catch me up summarizes everything unread since your last visit                           | Shipped | [#79](https://github.com/gbaolt/conduit/pull/79) |

**Exit check.** A member who was away opens Conduit. Catch me up shows what they missed with a link to each source, and the Activity feed puts a direct question to them above reactions to their messages.

## M3 Files and search

Teams share files in chat and need to find old answers. Ask Conduit answers from the same index that search uses.

| ID    | Sub-feature                                                                            | Status  | PR                                               |
| ----- | -------------------------------------------------------------------------------------- | ------- | ------------------------------------------------ |
| M3.1  | Upload by dragging, pasting, or picking a file. The browser uploads straight to S3.    | Shipped | [#96](https://github.com/gbaolt/conduit/pull/96) |
| M3.2  | Attach files to messages                                                               | Shipped | [#96](https://github.com/gbaolt/conduit/pull/96) |
| M3.3  | Preview images, video, and PDFs inside the message                                     | Shipped | [#96](https://github.com/gbaolt/conduit/pull/96) |
| M3.4  | A **Files** page with every file you can access, filtered by channel, person, and type | Shipped | [#96](https://github.com/gbaolt/conduit/pull/96) |
| M3.5  | Cap each file at 50 MB                                                                 | Shipped | [#96](https://github.com/gbaolt/conduit/pull/96) |
| M3.6  | Cap each workspace at 10 GB, and stop uploads at the cap with a message that says why  | Shipped | [#96](https://github.com/gbaolt/conduit/pull/96) |
| M3.7  | Search messages, files, channels, and people                                           | Shipped | [#97](https://github.com/gbaolt/conduit/pull/97) |
| M3.8  | Search filters: `in:`, `from:`, `has:file`, `before:`, and `after:`                    | Shipped | [#97](https://github.com/gbaolt/conduit/pull/97) |
| M3.9  | A `Ctrl+K` command menu to jump to any channel or DM                                   | Shipped | [#96](https://github.com/gbaolt/conduit/pull/96) |
| M3.10 | Show only results the member can access                                                | Shipped | [#97](https://github.com/gbaolt/conduit/pull/97) |
| M3.11 | AI: Ask Conduit answers questions and cites each source                                | Shipped | [#98](https://github.com/gbaolt/conduit/pull/98) |

M3 shipped to `main` in [#103](https://github.com/gbaolt/conduit/pull/103).

**Exit check.** A member uploads a PDF to a private channel. A member outside that channel can't find it in search or on the **Files** page, and Ask Conduit doesn't use it in their answers.

## M4 Canvas

Some talk needs to become a document that people keep editing. A canvas is attached to a channel by default.

| ID   | Sub-feature                                                                   | Status  | PR                                                 |
| ---- | ----------------------------------------------------------------------------- | ------- | -------------------------------------------------- |
| M4.1 | Create a canvas as a channel tab, or on its own and shared with chosen people | Shipped | [#104](https://github.com/gbaolt/conduit/pull/104) |
| M4.2 | Several people edit at once, and each person's cursor shows                   | Shipped | [#105](https://github.com/gbaolt/conduit/pull/105) |
| M4.3 | Comment on selected text                                                      | Shipped | [#106](https://github.com/gbaolt/conduit/pull/106) |
| M4.4 | Mentions and checklists                                                       | Shipped | [#104](https://github.com/gbaolt/conduit/pull/104) |
| M4.5 | Embed a message in a canvas                                                   | Shipped | [#106](https://github.com/gbaolt/conduit/pull/106) |
| M4.6 | Version history                                                               | Shipped | [#107](https://github.com/gbaolt/conduit/pull/107) |
| M4.7 | AI: turn a thread into a canvas draft                                         | Shipped | [#108](https://github.com/gbaolt/conduit/pull/108) |

M4 shipped to `main` in [#124](https://github.com/gbaolt/conduit/pull/124).

Canvas templates and Markdown export shipped in [#111](https://github.com/gbaolt/conduit/pull/111) and [#119](https://github.com/gbaolt/conduit/pull/119), respectively. PDF export remains planned.

**Exit check.** Two members edit the same canvas at once without losing each other's changes. A thread turned into a canvas keeps a link to every message it drew from.

## M5 Issues

Work that comes out of chat needs somewhere to live, next to the conversation that made it. Issues takes Linear's issue model and keyboard shortcuts and fits them to channels and threads. Each channel holds its own issues, the way a team does in Linear, so Conduit has no separate team object. The schema and API design go in `docs/plans/issues.md`. The app and M6's agent tools call the same issue service, so the service holds every issue rule.

Use the [M5 Issues designs in Doop](https://doop.design/c/qNC3MJ1AfX) for layout and visual hierarchy. The [interactive prototype](https://doop.design/c/qNC3MJ1AfX/proto) starts on the channel's **Issues** tab. Follow the [design workflow](DESIGN.md#workflow) for frame approval. Reuse Conduit's workspace sidebar, content inset, and shadcn components from `@conduit/ui/components/*`.

These rules hold for every sub-feature below:

- Only a channel holds issues. A DM never does.
- An issue follows its channel, the same way a channel's canvas does. Whoever can read the channel reads its issues, whoever can post edits them, and archiving the channel makes them read-only. Assigning an issue to someone never lets them read the channel.
- An issue's discussion is a thread. Its root is the issue's card, a message that Conduit posts in the channel once, when the issue is created.
- The card always shows the issue's current title, status, and assignee. A change updates the card in place and posts nothing new to the channel. The issue keeps its own history of changes.
- A member can't delete an issue's card without deleting the issue. Deleting the issue deletes its card and its thread.

| ID    | Sub-feature                                                                                                                                                   | Status  | PR                                                                                                     |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------ |
| M5.1  | Turn on Issues for a channel, which adds an **Issues** tab and sets the channel's issue prefix, such as `ENG`                                                 | Shipped | [#176](https://github.com/gbaolt/conduit/pull/176), [#178](https://github.com/gbaolt/conduit/pull/178) |
| M5.2  | Each issue gets an ID from its channel's prefix and a number, such as `ENG-42`. The prefix is unique in the workspace and never changes                       | Shipped | [#176](https://github.com/gbaolt/conduit/pull/176)                                                     |
| M5.3  | An issue has a title, a description, a status, a priority, one assignee, labels, and a due date                                                               | Shipped | [#176](https://github.com/gbaolt/conduit/pull/176), [#178](https://github.com/gbaolt/conduit/pull/178) |
| M5.4  | Every issue's status is one of Backlog, Todo, In progress, Done, or Canceled                                                                                  | Shipped | [#176](https://github.com/gbaolt/conduit/pull/176)                                                     |
| M5.5  | Create an issue in a channel's **Issues** tab, and see its card and thread in the channel                                                                     | Shipped | [#176](https://github.com/gbaolt/conduit/pull/176), [#178](https://github.com/gbaolt/conduit/pull/178) |
| M5.6  | **Create issue** on a message or a reply creates an issue that links back to that message                                                                     | Shipped | [#181](https://github.com/gbaolt/conduit/pull/181)                                                     |
| M5.7  | **Create issue** from a DM asks which channel to file it in. Filing in another channel shows exactly what will be posted there first                          | Shipped | [#181](https://github.com/gbaolt/conduit/pull/181)                                                     |
| M5.8  | Activity shows each issue someone assigns to you. Replies in an issue's thread reach Activity like other thread replies                                       | Shipped | [#177](https://github.com/gbaolt/conduit/pull/177)                                                     |
| M5.9  | A channel's issues show as a list or as a board with one column per status                                                                                    | Shipped | [#178](https://github.com/gbaolt/conduit/pull/178), [#180](https://github.com/gbaolt/conduit/pull/180) |
| M5.10 | Moving an issue on the board changes its status. When two people change the same issue at once, the second sees the conflict instead of overwriting the first | Shipped | [#176](https://github.com/gbaolt/conduit/pull/176), [#180](https://github.com/gbaolt/conduit/pull/180) |
| M5.11 | Filter issues by status, assignee, label, priority, and due date                                                                                              | Shipped | [#180](https://github.com/gbaolt/conduit/pull/180)                                                     |
| M5.12 | An **Issues** page lists **My issues**, **Created by me**, and **Unassigned** from every channel the member can read                                          | Shipped | [#181](https://github.com/gbaolt/conduit/pull/181)                                                     |
| M5.13 | Keyboard shortcuts move through issues and change status, priority, assignee, and labels                                                                      | Shipped | [#180](https://github.com/gbaolt/conduit/pull/180), [#182](https://github.com/gbaolt/conduit/pull/182) |
| M5.14 | Search finds issues by ID and by words, and shows only issues the member can read                                                                             | Shipped | [#177](https://github.com/gbaolt/conduit/pull/177)                                                     |
| M5.15 | Embed an issue in a canvas, showing its current status                                                                                                        | Shipped | [#179](https://github.com/gbaolt/conduit/pull/179)                                                     |

Later: custom statuses, projects, cycles, estimates, sub-issues, dependencies, and recurring issues.

**Exit check.** A member uses **Create issue** on a channel message, assigns a teammate, sets a due date, and verifies the backlink to the source message. The teammate opens **My issues** on the **Issues** page and marks the issue Done from the keyboard. The same issue card in the channel updates to Done without posting a new message to the channel.

## M6 Agents

Members already work with AI assistants outside Conduit. M6 lets a member connect one to a workspace through an MCP server, so it can file and update issues and write canvases. It never reads conversations. M6 uses Better Auth's `@better-auth/mcp` plugin. The design goes in `docs/plans/agents.md`.

These rules hold for every sub-feature below:

- An agent acts as the member who connected it. It has no membership, role, or channel access of its own.
- An agent grant covers one workspace. Connecting a second workspace takes a second consent.
- Every agent call passes five checks: the workspace allows agents, the grant has the scope, the target is inside the grant's picks, the member can do the action right now, and the target is in the grant's workspace.
- The server checks the grant, the membership, and the workspace setting on every call. A revoke, a removal, or a deactivation stops the agent at its next call.
- An agent never deletes an issue or a canvas, changes canvas sharing, restores a canvas version, or replaces a canvas's whole content.

| ID    | Sub-feature                                                                                                                                    | Status      | PR  |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | --- |
| M6.1  | An admin turns **Allow agents** on or off for the workspace. It starts off                                                                     | Not started |     |
| M6.2  | An admin chooses which of the scopes `issues:read`, `issues:write`, `canvases:read`, and `canvases:write` agents may ask for                   | Not started |     |
| M6.3  | A member connects an agent: sign in, pick the workspace, pick channels and standalone canvases, and approve scopes on one consent screen       | Not started |     |
| M6.4  | A private channel's managers turn on **Allow agents** for that channel before a member can pick it. It starts off                              | Not started |     |
| M6.5  | A member sees their agent grants on an **Agents** page and revokes any of them                                                                 | Not started |     |
| M6.6  | An admin sees every agent grant in the workspace and revokes any of them                                                                       | Not started |     |
| M6.7  | Issue tools: list and filter issues, find an issue by ID, read an issue's fields and history, create an issue, update its fields               | Not started |     |
| M6.8  | An agent comments in an issue's thread. It never reads the thread                                                                              | Not started |     |
| M6.9  | Canvas tools: list canvases, read a canvas as Markdown with each message embed replaced by `[Message omitted]`, create a canvas, append to one | Not started |     |
| M6.10 | Conduit saves a canvas version before each agent write, so one click undoes it                                                                 | Not started |     |
| M6.11 | Every agent write shows "via" and the agent's name, on the issue, its card, its comments, and the canvas                                       | Not started |     |
| M6.12 | An audit log records each agent call's member, agent, tool, targets, and result, never content. Admins can read it                             | Not started |     |
| M6.13 | Rate limits for each grant. Creates and appends take an idempotency key, and issue updates reject a stale revision                             | Not started |     |

Later: full-text search for agents, which needs its own index of the cleaned-up content. Also later: editing canvas text in place, and a per-agent block list for admins.

**Exit check.** An admin turns on **Allow agents**. A member connects Claude, picks one channel, and grants `issues:write`. Claude creates an issue there and comments on it, and both show "via Claude". Claude can't read the channel's messages, and it can't see an issue in a channel the member didn't pick. The member revokes the grant on the **Agents** page, and Claude's next call fails.

## AI later

These ideas wait until the must-have AI features ship:

- **Already answered.** Before you post a question, the message box shows an answer that already exists.
- **Who knows about X.** Finds people by what they have written. Needs a privacy review first.
- **Unanswered questions.** Brings up questions nobody has replied to after a set number of hours.
- **Writing help.** Rewrite, shorten, change tone, or fix grammar in the message box.
- **Translation for each reader.** Each member reads messages in their own language.
- **Focus mode.** Holds back notifications unless the AI judges them urgent.
- **Auto standup.** Drafts your daily update from the issues you moved and the messages you sent.

## Open questions

- The 4-hour reply window in the success metrics is a placeholder.
- The 1-hour wait before the email digest is a placeholder.
