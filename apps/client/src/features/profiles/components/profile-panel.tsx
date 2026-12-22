'use client';

import { Sheet, SheetContent } from '@conduit/ui/components/sheet';
import { use } from 'react';

import { OpenProfileRequest } from '@/components/open-profile';
import { SidePanel } from '@/components/side-panel';
import { useMediaQuery } from '@/hooks/use-media-query';

import { ProfileView } from './profile-view';

/** A member's profile: in the side card from xl, and in a right sheet below it. */
export function ProfilePanel({
  userId,
  open,
}: {
  userId: string;
  open: boolean;
}) {
  const docked = useMediaQuery('(min-width: 80rem)');
  const { count, close } = use(OpenProfileRequest);

  if (docked) {
    return (
      open && (
        <SidePanel key={`${userId} ${count}`} name="profile">
          <ProfileView userId={userId} onClose={close} />
        </SidePanel>
      )
    );
  }
  return (
    <Sheet open={open} onOpenChange={(next) => !next && close()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        aria-label="Profile"
        className="bg-background gap-0 p-0 data-[side=right]:w-full data-[side=right]:max-sm:border-l-0 data-[side=right]:sm:max-w-md"
      >
        <ProfileView key={userId} userId={userId} onClose={close} />
      </SheetContent>
    </Sheet>
  );
}
