import { InvitationsTable } from '@/features/workspace/components/workspace-settings/invitations-table/invitations-table';
import { InvitationsTableHeader } from '@/features/workspace/components/workspace-settings/invitations-table/invitations-table-header';
import { InvitePeopleButton } from '@/features/workspace/components/workspace-settings/invite-people-button';

export default function InvitationsPage() {
  return (
    <>
      <InvitationsTableHeader>
        <InvitePeopleButton />
      </InvitationsTableHeader>
      <InvitationsTable />
    </>
  );
}
