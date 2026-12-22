'use client';

import type { WorkspaceMember } from '@conduit/contract';
import { cn } from '@conduit/ui/lib/utils';
import type { ReactNode } from 'react';

import { PresenceLine } from '@/components/presence-dot';
import { UserBubble } from '@/components/user-bubble';

import { joinedLabel } from '../lib/profile-labels';

/** A name past this would take three lines at full size beside the photo. */
const LONG_NAME = 18;

/** The photo, name and membership, with the actions as children: beside the photo, or under it on phones. */
export function ProfileIdentity({
  person,
  isSelf,
  children,
}: {
  person: WorkspaceMember;
  isSelf: boolean;
  children?: ReactNode;
}) {
  const active = person.status === 'active';

  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] content-start items-center gap-x-5 px-4 pt-5 max-sm:gap-x-4">
      <div aria-hidden className="row-span-2 self-start">
        <UserBubble
          person={person}
          side={isSelf ? 'yours' : 'theirs'}
          size="lg"
          className={cn('ring-0', !active && 'opacity-50 grayscale')}
        />
      </div>
      <div className="min-w-0 self-end">
        <h3
          className={cn(
            'line-clamp-2 font-semibold tracking-[-0.025em] wrap-anywhere',
            person.name.length > LONG_NAME
              ? 'text-xl leading-7'
              : 'text-[32px] leading-10'
          )}
        >
          {person.name}
        </h3>
        {active ? (
          <PresenceLine userId={person.userId} />
        ) : (
          <p className="mt-1 text-sm">Deactivated</p>
        )}
        <p className="text-muted-foreground text-sm">
          {joinedLabel(person.role, person.joinedAt)}
        </p>
      </div>
      <div className="min-w-0 self-start max-sm:col-span-2">{children}</div>
    </div>
  );
}
