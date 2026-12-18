'use client';

import { useQuery } from '@tanstack/react-query';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

import { ListDesktopRedirect } from '@/components/list-view';
import { RoomPageSkeleton } from '@/features/rooms/components/room-skeletons';
import { isLanding, readLandingVisit, restorePath } from '@/lib/last-visit';
import { sessionQuery } from '@/services/auth/queries';
import { channelsQuery } from '@/services/channels/queries';
import { dmsQuery } from '@/services/dms/queries';

/**
 * The page `/` restores when the browser loads it. It is read in the first render, before the default
 * channel's redirect can run, and kept. The server renders none: either way the page draws only the skeleton.
 */
function useRestorePath() {
  const { data: session } = useQuery(sessionQuery);
  const { data: channels } = useQuery(channelsQuery);
  const { data: dms } = useQuery(dmsQuery);
  const [path] = useState(() =>
    session
      ? restorePath(
          readLandingVisit(session.user.id),
          session.session.activeOrganizationId,
          { channels, dms }
        )
      : null
  );

  return path;
}

/**
 * Next keeps this page mounted but hidden after it leaves `/`, and runs its effects again when `/` shows it once
 * more. That later visit opens the workspace home, so the restore runs only while the page is still on its landing.
 */
function RestoreRedirect({
  href,
  onDone,
}: {
  href: string;
  onDone: () => void;
}) {
  const router = useRouter();

  useEffect(() => {
    if (isLanding()) router.replace(href as Route);
    else onDone();
  }, [href, router, onDone]);

  return null;
}

/**
 * Opens the page the user last had open when the browser loads `/`, on any width. Otherwise it opens the
 * default channel, and a phone stays on `/`, where the channel list fills the screen. Until a page opens, the
 * page keeps the room skeleton the layout showed, so it never goes blank.
 */
export function DefaultChannelRedirect() {
  const { data: channels } = useQuery(channelsQuery);
  const restore = useRestorePath();
  const [restoring, setRestoring] = useState(true);
  const stopRestoring = useCallback(() => setRestoring(false), []);
  const defaultChannelId = channels?.find((channel) => channel.isDefault)?.id;

  return (
    <>
      {restore && restoring ? (
        <RestoreRedirect href={restore} onDone={stopRestoring} />
      ) : (
        defaultChannelId && (
          <ListDesktopRedirect
            href={`/channels/${defaultChannelId}` as Route}
          />
        )
      )}
      <RoomPageSkeleton />
    </>
  );
}
