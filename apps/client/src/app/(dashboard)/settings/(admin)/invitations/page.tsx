import { InvitationsTable } from '@/features/workspace/components/workspace-settings/invitations-table/invitations-table';
import { InvitationsTableHeader } from '@/features/workspace/components/workspace-settings/invitations-table/invitations-table-header';
import { InvitationsTableLoading } from '@/features/workspace/components/workspace-settings/invitations-table/invitations-table-loading';
import { InvitePeopleButton } from '@/features/workspace/components/workspace-settings/invite-people-button';
import { SettingsAdminGate } from '@/features/workspace/components/workspace-settings/settings-admin-gate';

export default function InvitationsPage() {
  return (
    <SettingsAdminGate skeleton={<InvitationsTableLoading />}>
      <InvitationsTableHeader>
        <InvitePeopleButton />
      </InvitationsTableHeader>
      <InvitationsTable />
    </SettingsAdminGate>
  );
}
