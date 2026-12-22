'use client';

import { useQuery } from '@tanstack/react-query';

import { OPEN_OVERLAY_SELECTOR } from '@/lib/overlay';
import { sessionQuery } from '@/services/auth/queries';
import { membersQuery } from '@/services/workspaces/queries';

import { ProfileHeader } from './profile-header';
import { ProfilePerson } from './profile-person';
import {
  ProfileError,
  ProfileSkeleton,
  ProfileUnavailable,
} from './profile-states';

/** Opening the panel moves focus into it, so Escape closes it right away. */
const focusOnMount = (node: HTMLElement | null) =>
  node?.focus({ preventScroll: true });

export function ProfileView({
  userId,
  onClose,
}: {
  userId: string;
  onClose: () => void;
}) {
  const members = useQuery(membersQuery);
  const { data: session } = useQuery(sessionQuery);
  const person = members.data?.find((member) => member.userId === userId);
  const isSelf = session?.user.id === userId;

  return (
    <section
      ref={focusOnMount}
      tabIndex={-1}
      aria-label="Profile"
      className="flex h-full min-h-0 flex-col outline-none"
      onKeyDown={(event) => {
        if (
          event.key === 'Escape' &&
          !event.defaultPrevented &&
          !document.querySelector(OPEN_OVERLAY_SELECTOR)
        ) {
          onClose();
        }
      }}
    >
      <ProfileHeader isSelf={isSelf} onClose={onClose} />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {person && <ProfilePerson person={person} isSelf={isSelf} />}
        {!person && members.data && <ProfileUnavailable />}
        {!members.data && members.isError && (
          <ProfileError onRetry={() => void members.refetch()} />
        )}
        {!members.data && !members.isError && <ProfileSkeleton />}
      </div>
    </section>
  );
}
