'use client';

import dynamic from 'next/dynamic';
import { parseAsString, useQueryState } from 'nuqs';
import { useState } from 'react';

const ProfilePanel = dynamic(
  () => import('./profile-panel').then((mod) => mod.ProfilePanel),
  { ssr: false }
);

/** Where the panel mounts: inside the side card's layout, loaded the first time `?profile=` is set. */
export function ProfilePanelSlot() {
  const [userId] = useQueryState('profile', parseAsString);
  // Kept while closed, so the sheet can play its closing animation.
  const [shownId, setShownId] = useState(userId);
  if (userId && userId !== shownId) setShownId(userId);

  return shownId && <ProfilePanel userId={shownId} open={Boolean(userId)} />;
}
