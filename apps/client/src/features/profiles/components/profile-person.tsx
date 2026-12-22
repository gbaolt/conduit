'use client';

import type { WorkspaceMember } from '@conduit/contract';
import { ORPCError } from '@orpc/client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { profileQuery } from '@/services/profiles/queries';

import { useProfileAddableChannels } from '../hooks/use-profile-addable-channels';
import { ProfileActions } from './profile-actions';
import { ProfileAddChannelDialog } from './profile-add-channel-dialog';
import { ProfileEmail } from './profile-email';
import { ProfileIdentity } from './profile-identity';
import { ProfileLists } from './profile-lists';
import {
  ProfileError,
  ProfileNothingShared,
  ProfileSkeleton,
  ProfileUnavailable,
} from './profile-states';

/** The header shows from the member list at once, and the lists follow from the profile. */
export function ProfilePerson({
  person,
  isSelf,
}: {
  person: WorkspaceMember;
  isSelf: boolean;
}) {
  const { data, error, isError, refetch } = useQuery(
    profileQuery(person.userId)
  );
  const active = person.status === 'active';
  const canOffer = active && !isSelf;
  const addable = useProfileAddableChannels(canOffer ? data : undefined);
  const [adding, setAdding] = useState(false);

  if (error instanceof ORPCError && error.code === 'NOT_FOUND') {
    return <ProfileUnavailable />;
  }
  const nothingShared =
    data &&
    data.channels.length === 0 &&
    data.issues.total === 0 &&
    data.files.total === 0;
  const pending = !data && !isError;
  const add = addable.length > 0 ? () => setAdding(true) : undefined;

  return (
    <>
      <ProfileIdentity person={person} isSelf={isSelf}>
        {active && (
          <ProfileActions
            userId={person.userId}
            isSelf={isSelf}
            onAdd={nothingShared ? undefined : add}
            addPending={canOffer && pending}
          />
        )}
      </ProfileIdentity>
      <ProfileEmail email={person.email} />
      {pending && <ProfileSkeleton />}
      {!data && isError && <ProfileError onRetry={() => void refetch()} />}
      {nothingShared && (
        <ProfileNothingShared person={person} isSelf={isSelf} onAdd={add} />
      )}
      {data && !nothingShared && (
        <ProfileLists
          profile={data}
          userId={person.userId}
          isSelf={isSelf}
          deactivated={!active}
        />
      )}
      {adding && (
        <ProfileAddChannelDialog
          person={person}
          channels={addable}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  );
}
