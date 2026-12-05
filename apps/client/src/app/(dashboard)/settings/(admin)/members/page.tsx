import { MembersView } from '@/features/workspace/components/workspace-settings/members-table/members-table';
import { SettingsAdminGate } from '@/features/workspace/components/workspace-settings/settings-admin-gate';
import { SettingsMembersSkeleton } from '@/features/workspace/components/workspace-settings/settings-skeletons';

export default function MembersPage() {
  return (
    <SettingsAdminGate skeleton={<SettingsMembersSkeleton />}>
      <MembersView />
    </SettingsAdminGate>
  );
}
