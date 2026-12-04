'use client';

import type { WorkspaceInvitation } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import { createContext, use } from 'react';

export const InvitationsTableRevokeContext = createContext<{
  revokingId: string | null;
  onRevoke: (invitationId: string) => void;
} | null>(null);

export function InvitationsTableRevoke({
  invitation,
}: {
  invitation: Pick<WorkspaceInvitation, 'id' | 'email'>;
}) {
  const revoke = use(InvitationsTableRevokeContext);
  if (!revoke) {
    throw new Error('InvitationsTableRevoke requires its context');
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={revoke.revokingId === invitation.id}
      aria-label={`Revoke invitation for ${invitation.email}`}
      onClick={() => revoke.onRevoke(invitation.id)}
    >
      Revoke
    </Button>
  );
}
