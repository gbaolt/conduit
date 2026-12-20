import { type IssueStatus, IssueStatusSchema } from '@conduit/contract';

export type IssueCard = {
  key: string;
  title: string;
  status: IssueStatus;
  assignee: string | null;
};

const KEY_LINE = /^([A-Z][A-Z0-9]{0,15}-[1-9][0-9]*) ([\s\S]*)$/;

/**
 * Reads the card text the server writes for an issue's root message:
 * `ENG-42 Title`, then `Status: IN_PROGRESS`, then `Assignee: Maya Chen` or `Assignee: Unassigned`.
 * The server rewrites it on every change, so it is always the issue's current title, status and assignee.
 * A title may hold line breaks, so the last two lines are the fields. Returns null for any other text.
 */
export function parseIssueCard(body: string): IssueCard | null {
  const lines = body.split('\n');
  if (lines.length < 3) return null;
  const assigneeLine = lines.at(-1)!;
  const statusLine = lines.at(-2)!;
  const head = KEY_LINE.exec(lines.slice(0, -2).join('\n'));
  const status = IssueStatusSchema.safeParse(
    statusLine.replace(/^Status: /, '')
  );
  if (
    !head ||
    !statusLine.startsWith('Status: ') ||
    !assigneeLine.startsWith('Assignee: ') ||
    !status.success
  ) {
    return null;
  }
  const assignee = assigneeLine.slice('Assignee: '.length);
  return {
    key: head[1]!,
    title: head[2]!,
    status: status.data,
    assignee: assignee === 'Unassigned' ? null : assignee,
  };
}
