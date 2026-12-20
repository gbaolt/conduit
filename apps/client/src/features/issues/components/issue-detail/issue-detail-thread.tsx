import type { Issue } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import { IconHistory } from '@tabler/icons-react';
import { Suspense, useState } from 'react';

import { Conversation } from '@/features/messages/components/conversation/conversation';
import { ConversationLoading } from '@/features/messages/components/conversation/conversation-loading';

import { IssueHistory } from './issue-history';

/** The reply thread, or the issue's history in its place. */
export function IssueDetailThread({
  issue,
  replyCount,
}: {
  issue: Issue;
  replyCount: number | undefined;
}) {
  const [history, setHistory] = useState(false);

  return (
    <section
      aria-label="Thread"
      className="flex min-h-0 flex-1 flex-col border-t"
    >
      <div className="flex h-10 shrink-0 items-center justify-between pr-2 pl-4">
        <h3 className="text-sm font-medium">
          Thread{' '}
          <span className="text-muted-foreground tabular-nums">
            {replyCount ?? 0}
          </span>
        </h3>
        <Button
          variant="ghost"
          size="xs"
          aria-pressed={history}
          onClick={() => setHistory((on) => !on)}
        >
          <IconHistory data-icon="inline-start" />
          History
        </Button>
      </div>
      {history ? (
        <IssueHistory issue={issue} />
      ) : (
        // The room is not loaded by the page, and suspending past this boundary loops the layout's.
        <Suspense fallback={<ConversationLoading />}>
          <Conversation
            roomId={issue.roomId}
            parentId={issue.rootId}
            start={null}
            // Opening an issue leaves focus where the person put it, not in the reply box.
            autoFocus={false}
          />
        </Suspense>
      )}
    </section>
  );
}
