'use client';

import { useQuery } from '@tanstack/react-query';
import { useQueryState } from 'nuqs';
import { useState } from 'react';

import { roomTabsQuery } from '@/services/room-tabs/queries';

import { issueParams } from '../../lib/issue-params';
import { IssueComposerDialog } from '../dialogs/issue-composer-dialog';
import { IssuesTabContent } from './issues-tab-content';
import { IssuesTabDetail } from './issues-tab-detail';
import { IssuesTabOff } from './issues-tab-states';
import {
  IssuesTabArchivedBanner,
  IssuesTabToolbar,
} from './issues-tab-toolbar';
import { useIssueAccess } from './use-issue-access';

/** A channel's Issues tab: the grouped list with the open issue beside it. */
export function IssuesTab({ roomId }: { roomId: string }) {
  const { room, archived, canEdit } = useIssueAccess(roomId);
  const tabs = useQuery(roomTabsQuery(roomId));
  const [issueKey, setIssueKey] = useQueryState('issue', issueParams.issue);
  const [composing, setComposing] = useState(false);
  const off = tabs.data !== undefined && !tabs.data.issuePrefix;
  const onNew = canEdit ? () => setComposing(true) : undefined;

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <IssuesTabToolbar
          canCreate={canEdit && !off}
          onNew={() => setComposing(true)}
        />
        {archived && <IssuesTabArchivedBanner />}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {off ? (
            <IssuesTabOff />
          ) : (
            <IssuesTabContent
              roomId={roomId}
              roomName={room?.name ?? ''}
              selectedKey={issueKey}
              onOpen={(key) => void setIssueKey(key)}
              onNew={onNew}
            />
          )}
        </div>
      </div>
      {issueKey && !off && (
        <IssuesTabDetail
          roomId={roomId}
          issueKey={issueKey}
          onClose={() => void setIssueKey(null)}
        />
      )}
      {canEdit && (
        <IssueComposerDialog
          roomId={roomId}
          open={composing}
          onOpenChange={setComposing}
          onCreated={(issue) => void setIssueKey(issue.key)}
        />
      )}
    </div>
  );
}
