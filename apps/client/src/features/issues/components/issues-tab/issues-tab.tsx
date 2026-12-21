'use client';

import type { IssueStatus } from '@conduit/contract';
import { useQuery } from '@tanstack/react-query';
import { useQueryState } from 'nuqs';
import { useRef, useState } from 'react';

import { roomTabsQuery } from '@/services/room-tabs/queries';

import { useIssueAccess } from '../../hooks/use-issue-access';
import { useIssueFilters } from '../../hooks/use-issue-filters';
import { issueParams } from '../../lib/issue-params';
import { IssueComposerDialog } from '../dialogs/issue-composer-dialog';
import { issueSelector } from './issue-command-scope';
import { IssuesTabContent } from './issues-tab-content';
import { IssuesTabDetail } from './issues-tab-detail';
import {
  IssuesTabFilterChips,
  IssuesTabFilterMenu,
} from './issues-tab-filters';
import { IssuesTabOff } from './issues-tab-states';
import {
  IssuesTabArchivedBanner,
  IssuesTabToolbar,
} from './issues-tab-toolbar';

/** A channel's Issues tab: the filtered list or board with the open issue beside it. */
export function IssuesTab({ roomId }: { roomId: string }) {
  const { room, archived, canEdit } = useIssueAccess(roomId);
  const tabs = useQuery(roomTabsQuery(roomId));
  const [issueKey, setIssueKey] = useQueryState('issue', issueParams.issue);
  // The open composer and the status its issue starts in, or null while it is closed.
  const [composing, setComposing] = useState<{ status?: IssueStatus } | null>(
    null
  );
  const filters = useIssueFilters();
  const issuesArea = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const off = tabs.data !== undefined && !tabs.data.issuePrefix;
  const onNew = canEdit
    ? (status?: IssueStatus) => setComposing({ status })
    : undefined;

  const open = (key: string) => {
    if (document.activeElement instanceof HTMLElement)
      opener.current = document.activeElement;
    void setIssueKey(key);
  };
  // The row or card that opened the issue may have been replaced by a view switch, so fall back to the one with its key.
  const close = () => {
    const key = issueKey;
    void setIssueKey(null);
    requestAnimationFrame(() => {
      const target = opener.current?.isConnected
        ? opener.current
        : (key &&
            issuesArea.current?.querySelector<HTMLElement>(
              issueSelector(key)
            )) ||
          null;
      target?.focus();
      opener.current = null;
    });
  };

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <IssuesTabToolbar
          filter={
            !off && <IssuesTabFilterMenu roomId={roomId} filters={filters} />
          }
          view={filters.view}
          onViewChange={filters.setView}
          canCreate={canEdit && !off}
          onNew={() => setComposing({})}
        />
        {archived && <IssuesTabArchivedBanner />}
        {!off && <IssuesTabFilterChips roomId={roomId} filters={filters} />}
        <div
          ref={issuesArea}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto"
        >
          {off ? (
            <IssuesTabOff />
          ) : (
            <IssuesTabContent
              roomId={roomId}
              roomName={room?.name ?? ''}
              view={filters.view}
              filters={filters.listFilters}
              onClearFilters={filters.clear}
              selectedKey={issueKey}
              onOpen={open}
              onNew={onNew}
              canEdit={canEdit}
            />
          )}
        </div>
      </div>
      {issueKey && !off && (
        <IssuesTabDetail roomId={roomId} issueKey={issueKey} onClose={close} />
      )}
      {canEdit && (
        <IssueComposerDialog
          roomId={roomId}
          status={composing?.status}
          open={composing !== null}
          onOpenChange={(open) => !open && setComposing(null)}
          onCreated={(issue) => void setIssueKey(issue.key)}
        />
      )}
    </div>
  );
}
