import { type ReactNode, Suspense } from 'react';

import { AppShell } from '@/components/app-shell';
import { WorkspaceSplashOverlay } from '@/features/workspace/components/workspace-splash-overlay';
import { WorkspaceSplashScript } from '@/features/workspace/components/workspace-splash-script';
import { getQueryClient, HydrateClient } from '@/lib/query/hydration';
import { requireSession } from '@/services/auth/server';
import { requireWorkspaces } from '@/services/workspaces/server';

async function DashboardShell({ children }: { children: ReactNode }) {
  const session = await requireSession();

  await requireWorkspaces();

  return (
    <HydrateClient client={getQueryClient()}>
      <AppShell
        user={{
          id: session.user.id,
          name: session.user.name,
          email: session.user.email,
          image: session.user.image,
        }}
      >
        {children}
      </AppShell>
    </HydrateClient>
  );
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <WorkspaceSplashScript />
      <WorkspaceSplashOverlay />
      <Suspense>
        <DashboardShell>{children}</DashboardShell>
      </Suspense>
    </>
  );
}
