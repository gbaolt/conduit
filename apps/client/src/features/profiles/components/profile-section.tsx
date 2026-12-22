'use client';

import { Button } from '@conduit/ui/components/button';
import type { Route } from 'next';
import { Children, type ReactNode, useId, useState } from 'react';

import { ProfileLink } from './profile-link';

/**
 * One list with its count. Past `limit` rows, View all expands it in place; `action` replaces that control for a
 * list that continues on another page.
 */
export function ProfileSection({
  title,
  count,
  limit,
  action,
  footer,
  children,
}: {
  title: string;
  count: number;
  limit?: number;
  action?: ReactNode;
  /** Under the expanded list. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const rows = Children.toArray(children);
  const folds = limit !== undefined && rows.length > limit;

  return (
    <section className="px-4 pt-6 last:pb-4">
      <div className="flex min-h-7 items-center gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        <span className="text-muted-foreground flex-1 text-sm tabular-nums">
          {count}
        </span>
        {folds && (
          <Button
            variant="link"
            size="xs"
            aria-expanded={expanded}
            aria-controls={listId}
            className="px-0 pointer-coarse:h-11"
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Show less' : 'View all'}
          </Button>
        )}
        {action}
      </div>
      <ul id={listId}>{folds && !expanded ? rows.slice(0, limit) : rows}</ul>
      {(expanded || !folds) && footer}
    </section>
  );
}

/** A one-line row: the main text truncates and the meta never does. */
export function ProfileSectionRow({
  href,
  meta,
  children,
}: {
  href: Route;
  meta?: ReactNode;
  children: ReactNode;
}) {
  return (
    <li>
      <ProfileLink
        href={href}
        className="hover:bg-muted focus-visible:ring-ring/50 -mx-2 flex h-9 items-center gap-2.5 rounded-md px-2 text-sm outline-none focus-visible:ring-3 pointer-coarse:h-11"
      >
        <span className="flex min-w-0 flex-1 items-center gap-2.5">
          {children}
        </span>
        {meta && (
          <span className="text-muted-foreground shrink-0 text-xs">{meta}</span>
        )}
      </ProfileLink>
    </li>
  );
}
