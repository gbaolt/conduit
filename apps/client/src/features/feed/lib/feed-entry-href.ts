import type { FeedEntry } from '@conduit/contract';
import type { Route } from 'next';

import { issueHref } from '@/features/issues/lib/issue-href';

/**
 * Where an entry opens: the message in its conversation, or in its thread panel for a reply, with the
 * same `?thread=` link the Saved page uses. `?message=` scrolls to the message. A channel add opens the channel,
 * and an issue assignment opens the issue.
 */
export function feedEntryHref(entry: FeedEntry): Route {
  if (entry.issue)
    return issueHref({ roomId: entry.room.id, key: entry.issue.key });
  const base = `${entry.room.kind === 'dm' ? '/dms' : '/channels'}/${entry.room.id}`;
  const { message } = entry;
  if (!message) return base as Route;

  const params = new URLSearchParams();
  if (message.parentId) params.set('thread', message.parentId);
  params.set('message', message.id);
  return `${base}?${params}` as Route;
}
