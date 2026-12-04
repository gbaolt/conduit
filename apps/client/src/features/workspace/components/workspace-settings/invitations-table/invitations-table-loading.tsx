import { Button } from '@conduit/ui/components/button';
import { IconUsersPlus } from '@tabler/icons-react';

import { SettingsInvitationsSkeleton } from '../settings-skeletons';
import { InvitationsTableHeader } from './invitations-table-header';

export function InvitationsTableLoading() {
  return (
    <>
      <InvitationsTableHeader>
        <Button size="sm" type="button" disabled>
          <IconUsersPlus data-icon="inline-start" />
          Invite people
        </Button>
      </InvitationsTableHeader>
      <SettingsInvitationsSkeleton />
    </>
  );
}
