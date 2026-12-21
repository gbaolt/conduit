import type { GuideArticle } from '../guide';

export const issues: GuideArticle = {
  slug: 'issues',
  title: 'Issues',
  covers: [
    'M5.1',
    'M5.2',
    'M5.3',
    'M5.4',
    'M5.5',
    'M5.6',
    'M5.7',
    'M5.8',
    'M5.9',
    'M5.10',
    'M5.11',
    'M5.12',
    'M5.13',
    'M5.14',
    'M5.15',
  ],
  body: `Issues track work inside a channel, next to the conversation that started it. Only channels hold issues.

- **Turn on Issues.** Open a channel, choose the \`+\` button beside its tabs, and choose **Issues**. Pick an issue prefix such as \`ENG\`. The prefix is unique in the workspace and cannot change later. Each issue gets an ID from that prefix and a number, such as \`ENG-42\`.
- **Access.** Issues follow their channel. Everyone who can read the channel reads its issues, everyone who can post edits them, and archiving the channel makes its issues read-only. Assigning an issue to someone never grants access to its channel.
- **Fields and statuses.** Every issue has a title, a description, a status, a priority, one assignee, labels, and a due date. A status is one of **Backlog**, **Todo**, **In progress**, **Done**, or **Canceled**.
- **Cards and threads.** Creating an issue posts one card in the channel as the root of its thread. Changes update that card in place and post nothing new to the channel, while the issue keeps its own change history. You cannot delete the card on its own; deleting the issue removes its card and thread.
- **Filing from chat.** Open the **More actions** menu on a channel message, a thread reply, or a DM and choose **Create issue**. Filing from a channel message or reply links the issue back to the source message. Filing from a DM asks which channel to use. Filing into a different channel shows a preview of what will post there before you confirm.
- **List, board, and filters.** Switch a channel's **Issues** tab between **List** and **Board**, which shows one column per status. Drag a card to another column, or press **Space** and the arrow keys, to change its status. When two people change the same issue at once, the second person sees a conflict dialog instead of overwriting the first change. Use **Filter** to narrow issues by status, assignee, label, priority, and due date.
- **Keyboard shortcuts.** On a focused issue in a list or board, press \`J\`, \`K\`, or the arrow keys to move, \`Enter\` to open it, and \`S\`, \`P\`, \`A\`, or \`L\` to change status, priority, assignee, or labels.
- **The Issues page.** Choose **Issues** in the rail to browse **My issues**, **Created by me**, and **Unassigned** across every channel you can read.
- **Activity, search, and canvases.** Assigning an issue notifies the assignee in **Activity**, and replies in an issue's thread reach Activity like other thread replies. Search finds issues by ID and by words across channels you can read. In a canvas, type \`/issue\` and enter an issue ID to embed an issue card that shows its current status and reflects the viewer's channel access.`,
};
