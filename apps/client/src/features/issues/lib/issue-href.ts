import type { Issue } from '@conduit/contract';
import type { Route } from 'next';

/** The channel's Issues tab with the issue open. Search and Activity link here, so keep `tab` and `issue` stable. */
export const issueHref = ({ roomId, key }: Pick<Issue, 'roomId' | 'key'>) =>
  `/channels/${roomId}?tab=issues&issue=${encodeURIComponent(key)}` as Route;
