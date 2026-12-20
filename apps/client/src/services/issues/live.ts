import type { Message } from '@conduit/contract';
import type { QueryClient } from '@tanstack/react-query';

import { invalidateIssues } from './queries';

/** Each room's issue cards by issue id, with the version of the card row last seen. */
const seenCards = new Map<string, Map<string, string>>();

const cardVersion = (message: Message) =>
  `${message.updatedAt.getTime()}:${message.deletedAt?.getTime() ?? ''}`;

/**
 * The server rewrites an issue's card on every committed change, including label-only edits and deletion, so a
 * card row the room's stream has not seen in this version means the issue changed. Issue queries then refetch,
 * which also drops data the viewer can no longer read. Returns whether anything changed.
 */
export function trackIssueCards(
  queryClient: QueryClient,
  roomId: string,
  messages: readonly Message[]
) {
  let seen = seenCards.get(roomId);
  if (!seen) {
    seen = new Map();
    seenCards.set(roomId, seen);
  }
  let changed = false;
  for (const message of messages) {
    if (!message.issueId) continue;
    const version = cardVersion(message);
    if (seen.get(message.issueId) === version) continue;
    seen.set(message.issueId, version);
    changed = true;
  }
  if (changed) void invalidateIssues(queryClient);
  return changed;
}
