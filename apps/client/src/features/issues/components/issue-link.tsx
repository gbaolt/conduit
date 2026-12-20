'use client';

import type { Issue } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQueryStates } from 'nuqs';
import type { ComponentProps } from 'react';

import { issueHref } from '../lib/issue-href';
import { issueParams } from '../lib/issue-params';

/**
 * Opens an issue in its channel's Issues tab. On that channel's page it changes `?tab=` and `?issue=` through nuqs,
 * so the page reacts; anywhere else it is a link.
 */
export function IssueLink({
  issue,
  ...props
}: { issue: Pick<Issue, 'roomId' | 'key'> } & Omit<
  ComponentProps<typeof Button>,
  'render' | 'onClick'
>) {
  const pathname = usePathname();
  const [, setParams] = useQueryStates(issueParams);
  const href = issueHref(issue);

  if (pathname !== `/channels/${issue.roomId}`) {
    return <Button render={<Link href={href} />} {...props} />;
  }
  return (
    <Button
      {...props}
      onClick={() => void setParams({ tab: 'issues', issue: issue.key })}
    />
  );
}
