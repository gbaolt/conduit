'use client';

import type { Issue } from '@conduit/contract';
import { Card } from '@conduit/ui/components/card';
import { Skeleton } from '@conduit/ui/components/skeleton';
import { IconExternalLink, IconLock } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import { IssueEmbedRenderer } from '@/components/editor/blocks/nodes/issue-embed-node';
import { UserAvatar } from '@/components/user-avatar';
import {
  CanvasIssueEmbedsLiveContext,
  type CanvasIssueEmbedSnapshot,
  useCanvasIssueEmbedLive,
  useCanvasIssueEmbedsLive,
  useCanvasIssueHitsSubscription,
} from '@/features/canvases/hooks/use-canvas-issue-embeds-live';
import { IssueLink } from '@/features/issues/components/issue-link';
import { IssueStatusIcon } from '@/features/issues/components/issue-status-icon';
import { issueStatusLabels } from '@/features/issues/lib/issue-fields';
import { useAuthors } from '@/features/messages/hooks/use-authors';
import { sessionQuery } from '@/services/auth/queries';
import { canvasIssueQuery } from '@/services/canvases/queries';
import type { LiveStatus } from '@/services/messages/live';

function CanvasIssueEmbedLoading({ minHeight }: { minHeight?: number }) {
  return (
    <Card
      size="sm"
      className="min-h-28 gap-2 py-3"
      style={minHeight ? { minHeight } : undefined}
    >
      <div
        role="status"
        aria-label="Loading issue"
        className="flex flex-col gap-2 px-3"
      >
        <Skeleton className="h-6 w-16" />
        <Skeleton className="h-6 w-3/5" />
        <Skeleton className="h-5 w-24" />
      </div>
    </Card>
  );
}

/** Missing, deleted, unreadable and failed issues all read the same, so the embed reveals nothing about them. */
function CanvasIssueEmbedUnavailable() {
  return (
    <Card size="sm" className="py-3">
      <p className="text-muted-foreground flex items-center gap-2 px-3 text-sm">
        <IconLock className="size-4 shrink-0" aria-hidden />
        Issue unavailable
      </p>
    </Card>
  );
}

function CanvasIssueEmbedCard({ issue }: { issue: Issue }) {
  const { authorOf } = useAuthors();
  const assignee = issue.assigneeId ? authorOf(issue.assigneeId) : null;
  const status = issueStatusLabels[issue.status];

  return (
    <Card
      size="sm"
      role="group"
      className="gap-2 py-3"
      aria-label={`Issue ${issue.key}: ${issue.title}`}
    >
      <div className="flex items-center gap-2 px-3">
        <span className="text-muted-foreground text-xs font-medium tabular-nums">
          {issue.key}
        </span>
        <IssueLink
          issue={issue}
          variant="ghost"
          size="icon-xs"
          aria-label={`Open ${issue.key}`}
          className="text-muted-foreground ml-auto"
        >
          <IconExternalLink />
        </IssueLink>
      </div>
      <p className="px-3 text-base font-medium wrap-break-word">
        {issue.title}
      </p>
      <div className="flex min-w-0 items-center gap-2 px-3 text-sm">
        <IssueStatusIcon status={issue.status} />
        <span>{status}</span>
        <span className="ml-auto flex min-w-0 items-center gap-2">
          {issue.assigneeId ? (
            <>
              <UserAvatar
                name={assignee?.name ?? '?'}
                image={assignee?.image}
                className="size-5 text-[10px]"
              />
              <span className="truncate">{assignee?.name ?? 'Assigned'}</span>
            </>
          ) : (
            <span className="text-muted-foreground">Unassigned</span>
          )}
        </span>
      </div>
    </Card>
  );
}

function useElementVisible() {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState(() => ({
    visible: typeof IntersectionObserver === 'undefined',
    minHeight: undefined as number | undefined,
  }));

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      const entry = entries.at(-1);
      if (!entry) return;
      const height = !entry.isIntersecting ? element.offsetHeight : 0;
      setState((prev) => {
        const nextMinHeight = height > 0 ? height : prev.minHeight;
        if (
          prev.visible === entry.isIntersecting &&
          prev.minHeight === nextMinHeight
        ) {
          return prev;
        }
        return { visible: entry.isIntersecting, minHeight: nextMinHeight };
      });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return { ref, ...state };
}

function CanvasIssueEmbedContent({
  issueId,
  minHeight,
}: {
  issueId: string;
  minHeight?: number;
}) {
  const { isRevoked, isLiveTracked } = useCanvasIssueEmbedLive(issueId);
  const issue = useQuery(
    canvasIssueQuery(issueId, {
      enabled: !isRevoked,
      poll: !isLiveTracked,
    })
  );

  if (isRevoked) return <CanvasIssueEmbedUnavailable />;
  if (issue.isError) return <CanvasIssueEmbedUnavailable />;
  if (!issue.isFetchedAfterMount) {
    return <CanvasIssueEmbedLoading minHeight={minHeight} />;
  }
  if (!issue.data) return <CanvasIssueEmbedUnavailable />;
  return <CanvasIssueEmbedCard issue={issue.data} />;
}

function CanvasIssueEmbedHitsStream({
  issueIds,
  onSnapshot,
  onStatus,
}: {
  issueIds: readonly string[];
  onSnapshot: (snapshot: CanvasIssueEmbedSnapshot) => void;
  onStatus: (status: LiveStatus) => void;
}) {
  useCanvasIssueHitsSubscription(issueIds, onSnapshot, onStatus);
  return null;
}

/**
 * An issue embedded in a canvas, loaded for the viewer with their own access. It shows only data fetched since
 * it mounted, so a copy cached for an earlier viewer or before access changed never flashes on screen.
 */
export function CanvasIssueEmbed({ issueId }: { issueId: string }) {
  const { ref, visible, minHeight } = useElementVisible();

  return (
    <div ref={ref}>
      {visible ? (
        <CanvasIssueEmbedContent issueId={issueId} minHeight={minHeight} />
      ) : (
        <CanvasIssueEmbedLoading minHeight={minHeight} />
      )}
    </div>
  );
}

/** Renders every issue embed in the editor below it as a `CanvasIssueEmbed`, mounted again for each viewer. */
export function CanvasIssueEmbedRenderer({
  children,
}: {
  children: ReactNode;
}) {
  const { data: session } = useQuery(sessionQuery);
  const viewerId = session?.user.id;
  const live = useCanvasIssueEmbedsLive(viewerId);
  const renderEmbed = useCallback(
    (issueId: string) =>
      viewerId ? (
        <CanvasIssueEmbed key={viewerId} issueId={issueId} />
      ) : (
        <CanvasIssueEmbedLoading />
      ),
    [viewerId]
  );
  return (
    <CanvasIssueEmbedsLiveContext value={live.context}>
      {viewerId && (
        <CanvasIssueEmbedHitsStream
          key={viewerId}
          issueIds={live.subscribedIds}
          onSnapshot={live.onSnapshot}
          onStatus={live.onStatus}
        />
      )}
      <IssueEmbedRenderer value={renderEmbed}>{children}</IssueEmbedRenderer>
    </CanvasIssueEmbedsLiveContext>
  );
}
