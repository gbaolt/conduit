'use client';

import { Card } from '@conduit/ui/components/card';
import { IconExternalLink } from '@tabler/icons-react';

import { UserAvatar } from '@/components/user-avatar';

import { useIssueCardAssignee } from '../hooks/use-issue-member';
import type { IssueCard as IssueCardData } from '../lib/issue-card';
import { issueStatusLabels } from '../lib/issue-fields';
import { IssueLink } from './issue-link';
import { IssueStatusIcon } from './issue-status-icon';

/**
 * The card an issue posts in its channel once: its key, current title, status and assignee. The server rewrites
 * the card's message on every change, so the card updates in place and the channel gets nothing new.
 */
export function IssueCard({
  roomId,
  card,
  assigneeId,
}: {
  roomId: string;
  card: IssueCardData;
  assigneeId?: string | null;
}) {
  const status = issueStatusLabels[card.status];
  const assignee = useIssueCardAssignee(assigneeId, card.assignee);

  return (
    <Card
      size="sm"
      role="group"
      className="mt-1 mb-2 max-w-md gap-2 py-3"
      aria-label={`Issue ${card.key}: ${card.title}`}
    >
      <div className="flex items-center gap-2 px-3">
        <span className="text-muted-foreground text-xs font-medium tabular-nums">
          {card.key}
        </span>
        <IssueLink
          issue={{ roomId, key: card.key }}
          variant="ghost"
          size="icon-xs"
          aria-label={`Open ${card.key}`}
          className="text-muted-foreground ml-auto"
        >
          <IconExternalLink />
        </IssueLink>
      </div>
      <p className="px-3 text-base font-medium wrap-break-word">{card.title}</p>
      <div className="flex min-w-0 items-center gap-2 px-3 text-sm">
        <IssueStatusIcon status={card.status} />
        <span>{status}</span>
        <span className="ml-auto flex min-w-0 items-center gap-2">
          {card.assignee ? (
            <>
              <UserAvatar
                name={card.assignee}
                image={assignee?.image}
                className="size-5 shrink-0 text-[10px]"
              />
              <span className="truncate">{card.assignee}</span>
            </>
          ) : (
            <span className="text-muted-foreground">Unassigned</span>
          )}
        </span>
      </div>
    </Card>
  );
}
