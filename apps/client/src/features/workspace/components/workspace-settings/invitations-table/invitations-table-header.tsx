import type { ReactNode } from 'react';

import { SettingsHeader } from '../settings-view';

export function InvitationsTableHeader({ children }: { children: ReactNode }) {
  return (
    <SettingsHeader
      title="Invitations"
      description="People you invited who have not joined yet. Each invitation link works for 7 days."
      action={children}
    />
  );
}
