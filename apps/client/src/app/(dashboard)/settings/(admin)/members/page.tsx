import { Suspense } from 'react';

import { MembersView } from '@/features/workspace/components/workspace-settings/members-table/members-table';
import { SettingsMembersSkeleton } from '@/features/workspace/components/workspace-settings/settings-skeletons';

export default function MembersPage() {
  return (
    <Suspense fallback={<SettingsMembersSkeleton />}>
      <MembersView />
    </Suspense>
  );
}
