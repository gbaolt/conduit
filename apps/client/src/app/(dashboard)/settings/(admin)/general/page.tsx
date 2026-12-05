import { GeneralSettingsForm } from '@/features/workspace/components/workspace-settings/general-settings-form';
import { SettingsAdminGate } from '@/features/workspace/components/workspace-settings/settings-admin-gate';
import { SettingsHeader } from '@/features/workspace/components/workspace-settings/settings-view';

export default function GeneralSettingsPage() {
  return (
    <SettingsAdminGate>
      <SettingsHeader
        title="General"
        description="The workspace's name, icon, and web address."
      />
      <GeneralSettingsForm />
    </SettingsAdminGate>
  );
}
