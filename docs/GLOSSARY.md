# Conduit

All-in-one communication for teams. Tenancy is a workspace in the product and an organization in auth.

## Language

### Workspaces and people

**Workspace**:
The tenant a person works in. This is the word in the product UI.
_Avoid_: Team (as the tenant), company, account, org (in UI copy)

**Organization**:
The same tenant in the auth schema and Better Auth API (`organization`, `member`, `invitation`).
_Avoid_: Using this word in UI copy

**Member**:
A user who belongs to a workspace, with one of owner, admin, or member.
_Avoid_: User (when you mean workspace membership), teammate

**Deactivated member**:
A member whose access to one workspace is switched off by an admin. They keep their account, their other workspaces, and their channel memberships here, but cannot open or change anything in this workspace until an admin reactivates them. Removing a member is different: it deletes the membership.
_Avoid_: Suspended, banned, disabled user

**Invitation**:
A pending offer for an email address to join a workspace.
_Avoid_: Invite link (the invitation is the record; the link is how it is delivered)

**Join link**:
A shareable URL that lets anyone who opens it join one workspace as a member, without an invitation. An admin can reset it, which stops every old URL working. It is not an Invitation record.
_Avoid_: Invite link, invitation link

**Allowed domain**:
An email domain an admin lists so that people with a verified address on exactly that domain can join the workspace without an invitation. A subdomain such as `eng.acme.dev` does not match `acme.dev`.
_Avoid_: Whitelisted domain, company domain

### Conversations

**Conversation**:
A channel or a DM. Any place where messages are posted is a conversation.
_Avoid_: Chat, room

**Channel**:
A named conversation space inside a workspace, public or private, shown as `#name`. Names are plain ASCII.
_Avoid_: Team, room

**Channel manager**:
A channel member who can rename, archive, and manage that channel's people. A per-channel role, separate from the workspace role.
_Avoid_: Channel admin, channel owner (owner and admin are workspace roles)

**Default channel**:
The one channel every workspace has, `#all-<workspace-name>`. Every member is in it, and nobody can leave, archive, delete, or make it private.
_Avoid_: General, main channel

**Section**:
A person's own named group of channels in the sidebar. Sections are per user, and no one else sees them.
_Avoid_: Folder, category

**DM**:
A conversation between specific Members with no name: one-on-one, a group DM of up to 10 people, or a Member alone. Opening a DM with the same people always finds the same DM. A DM has no managers, and only its people can see it. **Turn into a private channel** gives it a name and keeps every message and person.
_Avoid_: Direct chat, private message

**Message**:
One post in a conversation, written in Markdown text. Its author can edit it, and its author, a channel manager, or a workspace admin can delete it.
_Avoid_: Post, chat

**Mention**:
A message that names a Member, `@channel`, or `@here`. It stores the Member's id, so a rename does not break it. A mention of someone outside the conversation stays plain text.
_Avoid_: Tag, ping

**Reaction**:
An emoji a Member puts on a message. A message holds at most 50 different emoji, and each Member reacts with an emoji once.
_Avoid_: Emoji response, like

**Pin**:
A message kept in a conversation's pinned list. Any Member who can post in the conversation can pin and unpin.
_Avoid_: Star, bookmark (for a message)

**Saved message**:
A message a Member kept for themselves with **Save for later**. Only that Member sees it, on the Saved page.
_Avoid_: Bookmark, favorite

**Reply**:
A message sent under a root message, in its thread. A reply to a reply is not allowed. The root counts its replies, and deleting a reply takes one off the count.
_Avoid_: Comment (for a message), response

**Thread**:
The replies to one root, where the root is a message or an issue's card. A reply stays in the thread unless its author also sends it to the channel.
_Avoid_: Reply chain, comments (for a thread on an issue)

**Draft**:
The half-written message a Member has left in a conversation or a thread. It is saved to their account, so it is there after a reload and on another device, and sending the message deletes it.
_Avoid_: Unsent message, autosave

**Online**:
A Member is online while a Conduit tab in front of them has checked in within the last 2 minutes.
_Avoid_: Active, available, present

**Away**:
A Member who is not online: their tabs are hidden or closed, or they have not checked in for 2 minutes. Conduit does not tell offline from away, and a Member cannot set a status by hand.
_Avoid_: Offline, idle

**Unread marker**:
The line labelled "New" above the first message a Member has not read, shown when they open a conversation and kept until they leave it. A conversation with messages the Member has not read is also bold in the sidebar.
_Avoid_: Unread badge (a badge is a count, and plain unread has none), read receipt (nobody else sees where a Member stopped)

**File**:
Anything a Member attaches to a message: an image, a video, a PDF, or any other upload up to 50 MB. It belongs to the message, so deleting the message deletes its files, and the Files page lists every file in a room the Member can read.
_Avoid_: Attachment (in UI copy), upload (as a noun), document

**Storage cap**:
The 10 GB a workspace's files may take up in total, counting uploads still in progress. An upload that would pass it is refused before it starts.
_Avoid_: Quota, storage limit, plan limit

**Command menu**:
The dialog that `Ctrl+K` (`⌘K` on a Mac), or the Search Conduit bar at the top of the app, opens from anywhere. Typing part of a name jumps to a channel or a DM, and its last row hands the words to Search.
_Avoid_: Quick switcher, command palette, jump bar

**Search**:
The page that finds messages, files, channels, and people by words and by filters such as `in:#design`, `from:@linh`, `has:file`, `before:`, and `after:`. It shows only what the Member can already read.
_Avoid_: Find, lookup, query (in UI copy)

### Work

**Canvas**:
A document several people edit together, in a channel's tab or shared with chosen people. A channel's canvas follows the channel: whoever can read the channel reads it, whoever can post edits it, and archiving the channel makes it read-only. A canvas outside a channel opens only for the people it is shared with, each as **Can edit** or **Can view**, and it always keeps at least one person who can edit.
_Avoid_: Doc, note, page

**Issues**:
The feature that tracks work in channels. A channel's **Issues** tab holds its issues, and the **Issues** page gathers a Member's issues from every channel they can read.
_Avoid_: Kanban, tracker, tickets

**Issue**:
One piece of work, filed in exactly one channel. It follows its channel. Whoever can read the channel reads it, whoever can post edits it, and archiving the channel makes it read-only. A DM never holds an issue.
_Avoid_: Task, ticket, card, todo

**Issue ID**:
An issue's channel prefix and number, such as `ENG-42`. The prefix is set when a channel turns on Issues, is unique in the workspace, and never changes, even when the channel is renamed.
_Avoid_: Key, ticket number

**Issue card**:
The message Conduit posts in the channel when an issue is created. It is the root of the issue's thread and always shows the issue's current title, status, and assignee.
_Avoid_: Issue message, notification

**Status**:
Where an issue stands: Backlog, Todo, In progress, Done, or Canceled.
_Avoid_: State, stage, column

**Board**:
A view of a channel's issues with one column per status. Moving an issue to another column changes its status.
_Avoid_: Kanban (as a noun for the view), project

### Attention

**Activity**:
A Member's feed of what needs their attention: mentions, thread replies, reactions to their messages, and channel adds.
Code calls the feed `feed`, because the `activity` module already keeps read state, drafts, typing, and presence.
_Avoid_: Inbox, notifications (for the feed)

**Activity item**:
One thing in a Member's Activity: a mention, a thread reply, a reaction to their message, or a channel add. It is stored in the same transaction as the change that caused it, so the feed never shows what failed to send or misses what sent.

**Notification**:
A push or email that tells a Member about something in their Activity.
_Avoid_: Alert, ping

**Notification level**:
What a Member is notified about in one Channel or DM: all new messages, mentions only, or nothing. A conversation with no chosen level uses mentions only in a Channel and all new messages in a DM.
_Avoid_: Subscription

**Mute**:
A Member's choice to quiet one Channel or DM. A muted conversation is dimmed in their sidebar and never turns bold, but a mention in it still reaches them.
_Avoid_: Hide, silence

**Do Not Disturb**:
A time when a Member's Notifications wait, set as a snooze from the avatar menu or as a weekly schedule in their time zone. It changes what leaves the app, not what appears in Activity.
_Avoid_: Quiet hours, away

**Email digest**:
One email that lists a Member's unread mentions, sent once after they have been away for an hour and not again until they return and leave. A Member can turn it off in notification settings, and Do Not Disturb holds it.
_Avoid_: Newsletter, summary email

**Urgency**:
How soon an unread mention or thread reply needs a Member, as the AI judges it: urgent, normal, or low. It only orders Smart Activity. Reactions and channel adds are always low, and the rule that folds them runs with AI off.

### AI

**Summary**:
A short AI account of a thread, a channel over a time range, or everything a Member hasn't read (a **catch-up**). Only the Member who asked sees it until they share it.

**Suggested issue**:
An issue the AI drafts from a promise in a message. It is not an issue until a Member accepts it.

**Ask Conduit**:
The AI a Member asks questions of. It answers only from the messages and files that Member can read now, and cites each one.

**Ask chat**:
One Member's run of questions and answers with Ask Conduit. A follow-up reads the earlier turns. Only that Member sees it, and they can delete it.
_Avoid_: Conversation, thread (those are places Members post)

**Decision**:
A message the AI marks as a decision. Decisions appear in their channel's decision log.

### Agents

**Agent**:
An AI assistant outside Conduit, such as Claude, that a member connects to one workspace through Conduit's MCP server. An agent acts as that member and can never do more than the member can.
_Avoid_: Bot, AI teammate, integration, connected app

**Agent grant**:
The record of one member allowing one agent into one workspace. It lists the scopes the member granted and the channels and standalone canvases they picked. Revoking the grant cuts off the agent at its next call.
_Avoid_: Token, connection, authorization (as a noun)
