'use client';

import type { Issue } from '@conduit/contract';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';

import { issueQuery } from '@/services/issues/queries';
import { threadRootQuery } from '@/services/messages/queries';

import { useIssueAccess } from '../../hooks/use-issue-access';
import { IssueDeleteDialog } from './issue-delete-dialog';
import { IssueDetailFields } from './issue-detail-fields';
import { IssueDetailHeader } from './issue-detail-header';
import { IssueDetailState } from './issue-detail-state';
import { IssueDetailDescription, IssueDetailTitle } from './issue-detail-text';
import { IssueDetailThread } from './issue-detail-thread';
import { IssueDetailValues } from './issue-detail-values';
import { IssueHistory } from './issue-history';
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
  const [history, setHistory] = useState(false);
  const { data: root } = useQuery(threadRootQuery(issue.rootId));

  return (
    <>
      <IssueDetailHeader
        issueKey={issue.key}
        history={{ open: history, onOpenChange: setHistory }}
        onClose={onClose}
        onDelete={canEdit ? () => setDeleting(true) : undefined}
      />
      {history ? (
        <IssueHistory issue={issue} />
      ) : (
        <IssueDetailThread issue={issue}>
          <div className="flex flex-col gap-1 border-b px-3 pt-3 pb-2">
            <IssueDetailTitle issue={issue} canEdit={canEdit} />
            {canEdit ? (
              <IssueDetailFields issue={issue} />
            ) : (
              <IssueDetailValues issue={issue} />
            )}
            <IssueDetailDescription issue={issue} canEdit={canEdit} />
            {issue.sourceMessageId && (
              <div className="px-2.5">
                <IssueSource
                  roomId={issue.roomId}
                  messageId={issue.sourceMessageId}
                />
              </div>
            )}
          </div>
        </IssueDetailThread>
      )}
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
        // Inside a sheet, popovers can mount within the panel instead of portaling outside it.
        const target = event.target as Element;
        if (
          event.key === 'Escape' &&
          !event.defaultPrevented &&
          event.currentTarget.contains(target) &&
          !target.closest('[data-slot="popover-content"]') &&
          target.getAttribute('aria-expanded') !== 'true'
        )
          onClose();
      }}
    >
      {content}
    </section>
  );
}
