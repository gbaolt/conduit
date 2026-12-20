'use client';

import type { Issue } from '@conduit/contract';
import { Separator } from '@conduit/ui/components/separator';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';

import { issueQuery } from '@/services/issues/queries';
import { threadRootQuery } from '@/services/messages/queries';

import { useIssueAccess } from '../issues-tab/use-issue-access';
import { IssueDeleteDialog } from './issue-delete-dialog';
import { IssueDetailFields } from './issue-detail-fields';
import { IssueDetailHeader } from './issue-detail-header';
import { IssueDetailState } from './issue-detail-state';
import { IssueDetailDescription, IssueDetailTitle } from './issue-detail-text';
import { IssueDetailThread } from './issue-detail-thread';
import { IssueSource } from './issue-source';

function IssueDetailBody({
  issue,
  onClose,
}: {
  issue: Issue;
  onClose: () => void;
}) {
  const { room, canEdit } = useIssueAccess(issue.roomId);
  const [deleting, setDeleting] = useState(false);
  const { data: root } = useQuery(threadRootQuery(issue.rootId));

  return (
    <>
      <IssueDetailHeader
        issueKey={issue.key}
        onClose={onClose}
        onDelete={canEdit ? () => setDeleting(true) : undefined}
      />
      <div className="flex max-h-[55%] shrink-0 flex-col gap-3 overflow-y-auto p-4">
        <IssueDetailTitle issue={issue} canEdit={canEdit} />
        <IssueDetailDescription issue={issue} canEdit={canEdit} />
        {issue.sourceMessageId && (
          <IssueSource
            roomId={issue.roomId}
            messageId={issue.sourceMessageId}
          />
        )}
        <Separator />
        <IssueDetailFields issue={issue} canEdit={canEdit} />
      </div>
      <IssueDetailThread issue={issue} replyCount={root?.replyCount} />
      <IssueDeleteDialog
        issue={issue}
        roomName={room?.name ?? ''}
        replyCount={root?.replyCount}
        open={deleting}
        onOpenChange={setDeleting}
        onDeleted={onClose}
      />
    </>
  );
}

function focusPanel(panel: HTMLElement | null) {
  if (!panel) return;
  const previous = document.activeElement;
  panel.focus({ preventScroll: true });
  return () => {
    if (
      previous instanceof HTMLElement &&
      panel.contains(document.activeElement)
    )
      previous.focus({ preventScroll: true });
  };
}

/** One issue's fields and thread. Escape closes it, unless a field or menu used the key first. */
export function IssueDetail({
  roomId,
  issueKey,
  onClose,
}: {
  roomId: string;
  issueKey: string;
  onClose: () => void;
}) {
  const query = useQuery(issueQuery(issueKey));
  // A key from the address can name an issue of another channel.
  const issue =
    !query.isError && query.data?.roomId === roomId ? query.data : undefined;
  let content: ReactNode;
  if (issue)
    content = (
      <IssueDetailBody key={issue.id} issue={issue} onClose={onClose} />
    );
  else
    content = (
      <IssueDetailState query={query} issueKey={issueKey} onClose={onClose} />
    );

  return (
    <section
      ref={focusPanel}
      tabIndex={-1}
      aria-label={`Issue ${issueKey}`}
      className="flex h-full min-h-0 flex-col"
      onKeyDown={(event) => {
        // An open select keeps focus on its trigger, and a popup's portal bubbles here through React only.
        const target = event.target as Element;
        if (
          event.key === 'Escape' &&
          !event.defaultPrevented &&
          event.currentTarget.contains(target) &&
          target.getAttribute('aria-expanded') !== 'true'
        )
          onClose();
      }}
    >
      {content}
    </section>
  );
}
