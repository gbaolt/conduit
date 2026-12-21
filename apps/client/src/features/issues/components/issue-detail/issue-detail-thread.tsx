import type { Issue } from '@conduit/contract';
import { type ReactNode, Suspense } from 'react';

import { Conversation } from '@/features/messages/components/conversation/conversation';
import { ConversationLoading } from '@/features/messages/components/conversation/conversation-loading';

/** The issue's thread, with `children` above its root in the same scroll area and the reply box pinned below. */
export function IssueDetailThread({
  issue,
  children,
}: {
  issue: Issue;
  children: ReactNode;
}) {
  return (
    // The room is not loaded by the page, and suspending past this boundary loops the layout's.
    <Suspense
      fallback={
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {children}
          <ConversationLoading />
        </div>
      }
    >
      <Conversation
        roomId={issue.roomId}
        parentId={issue.rootId}
        start={null}
        // Opening an issue leaves focus where the person put it, not in the reply box.
        autoFocus={false}
        issue={{ id: issue.id, leading: children }}
      />
    </Suspense>
  );
}
