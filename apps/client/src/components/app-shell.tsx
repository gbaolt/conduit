import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarProvider,
} from '@conduit/ui/components/sidebar';
import {
  IconBell,
  IconCircleDot,
  IconFolder,
  IconHome,
  IconLayoutBoard,
  IconMessage,
} from '@tabler/icons-react';
import type { Route } from 'next';
import { type ReactNode, Suspense } from 'react';

import { AgentBridge } from '@/components/agent-bridge';
import { NavUser, type NavUserInfo } from '@/components/nav-user';
import { OpenProfileProvider } from '@/components/open-profile';
import { RailLink } from '@/components/rail-link';
import { SidePanelLayout } from '@/components/side-panel';
import { ThemeToggle } from '@/components/theme-toggle';
import { AskButton } from '@/features/ask/components/ask-button';
import { AskPanelSlot, AskProvider } from '@/features/ask/context/ask-provider';
import { DmUnreadBadge } from '@/features/dms/components/dm-unread-badge';
import { FeedUnreadBadge } from '@/features/feed/components/feed-unread-badge';
import { ProfilePanelSlot } from '@/features/profiles/components/profile-panel-slot';
import { CommandMenu } from '@/features/search/components/command-menu';
import { CommandMenuProvider } from '@/features/search/context/command-menu-provider';
import { WorkspaceActivity } from '@/features/workspace/components/workspace-activity';
import { WorkspaceSplashGate } from '@/features/workspace/components/workspace-splash-gate';
import { WorkspaceSwitcher } from '@/features/workspace/components/workspace-switcher';
import { WorkspaceProvider } from '@/features/workspace/context/workspace-provider';

const railItems: {
  href: Route;
  label: string;
  icon: typeof IconHome;
  badge?: ReactNode;
}[] = [
  { href: '/', label: 'Home', icon: IconHome },
  {
    href: '/dms',
    label: 'DMs',
    icon: IconMessage,
    badge: <DmUnreadBadge />,
  },
  {
    href: '/activity',
    label: 'Activity',
    icon: IconBell,
    badge: <FeedUnreadBadge />,
  },
  { href: '/issues', label: 'Issues', icon: IconCircleDot },
  { href: '/files', label: 'Files', icon: IconFolder },
  { href: '/canvases', label: 'Canvases', icon: IconLayoutBoard },
];

export function AppShell({
  user,
  children,
}: {
  user: NavUserInfo;
  children: ReactNode;
}) {
  return (
    <WorkspaceProvider>
      <WorkspaceSplashGate>
        <AskProvider>
          <CommandMenuProvider>
            <WorkspaceActivity />
            <AgentBridge />
            <OpenProfileProvider>
              <SidebarProvider
                className="bg-sidebar h-svh"
                style={
                  {
                    '--sidebar-width': 'calc(var(--spacing) * 16)',
                  } as React.CSSProperties
                }
              >
                <Sidebar variant="inset" collapsible="none" className="h-svh">
                  <SidebarHeader className="items-center pt-14 pb-2">
                    <WorkspaceSwitcher />
                  </SidebarHeader>
                  <SidebarContent className="items-center gap-2">
                    {railItems.map(({ icon: Icon, ...item }) => (
                      <RailLink
                        key={item.label}
                        {...item}
                        icon={<Icon className="size-4" />}
                      />
                    ))}
                  </SidebarContent>
                  <SidebarFooter className="mt-auto items-center gap-3 pt-2 pb-4">
                    <ThemeToggle />
                    <NavUser user={user} />
                  </SidebarFooter>
                </Sidebar>
                <div className="flex min-w-0 flex-1 flex-col">
                  <header className="grid h-12 shrink-0 grid-cols-[1fr_minmax(0,36rem)_1fr] items-center max-sm:pe-4">
                    <div
                      data-slot="command-menu-anchor"
                      className="col-start-2 flex items-center gap-1.5"
                    >
                      <CommandMenu />
                      <AskButton />
                    </div>
                  </header>
                  <SidePanelLayout>
                    {children}
                    <AskPanelSlot />
                    <Suspense>
                      <ProfilePanelSlot />
                    </Suspense>
                  </SidePanelLayout>
                </div>
              </SidebarProvider>
            </OpenProfileProvider>
          </CommandMenuProvider>
        </AskProvider>
      </WorkspaceSplashGate>
    </WorkspaceProvider>
  );
}
