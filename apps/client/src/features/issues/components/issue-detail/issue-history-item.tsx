import type { IssueEvent } from '@conduit/contract';

import { UserAvatar } from '@/components/user-avatar';

import { useIssueMember } from '../../hooks/use-issue-member';
import { IssueHistoryChange } from './issue-history-change';

const timeFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/** A deleted issue is gone, so its event is never listed. */
export const isShownEvent = (event: IssueEvent) =>
  !('deleted' in event.changes);

export function IssueHistoryItem({
  roomId,
  event,
  sourceMessageId,
}: {
  roomId: string;
  event: IssueEvent;
  /** Set on the issue, so the first revision can say it came from a message. */
  sourceMessageId: string | null;
}) {
  const actor = useIssueMember(roomId, event.actorId);
  const created = event.revision === 1;

  return (
    <li className="flex gap-3 px-4 py-3 text-sm">
      <UserAvatar
        name={actor?.name ?? '?'}
        image={actor?.image}
        className="size-6"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p>
          <span className="font-medium">{actor?.name ?? 'Former member'}</span>{' '}
          <span className="text-muted-foreground text-xs">
            {timeFormat.format(event.createdAt)}
          </span>
        </p>
        {created ? (
          <p>Created the issue{sourceMessageId && ' from a message'}</p>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {event.changes.rank && !event.changes.status && (
              <li>Reordered the issue</li>
            )}
            {Object.entries(event.changes).map(([field, change]) => (
              <IssueHistoryChange
                key={field}
                roomId={roomId}
                field={field}
                before={change.before}
                after={change.after}
              />
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}
