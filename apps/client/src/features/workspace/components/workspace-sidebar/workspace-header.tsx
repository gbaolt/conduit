'use client';

import { canWorkspace } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@conduit/ui/components/dropdown-menu';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@conduit/ui/components/tooltip';
import {
  // IconArrowsSplit2,
  IconChevronDown,
  IconDashboard,
  IconEdit,
  IconLogout,
  IconSettings,
  IconSettings2,
  IconUsersPlus,
} from '@tabler/icons-react';
import Link from 'next/link';
import { useState } from 'react';

import { useChannelDialogs } from '@/features/channels/context/channel-dialogs-provider';
import { InviteDialog } from '@/features/workspace/components/workspace-settings/invite-dialog';
import { useWorkspace } from '@/features/workspace/context/workspace-provider';
import { useCompose } from '@/hooks/use-compose';
import { useWorkspaceRole } from '@/services/workspaces/hooks';

const FILTERS = [
  {
    value: 'active',
    label: 'Active only',
    hint: 'New activity within the last 30 days',
  },
  { value: 'unreads', label: 'Unreads' },
  { value: 'mentions', label: 'Mentions' },
  { value: 'all', label: 'All' },
  { value: 'sections', label: 'Custom by section' },
];

const SORTS = [
  { value: 'az', label: 'A–Z' },
  { value: 'recency', label: 'Recency' },
  { value: 'priority', label: 'Priority' },
];

function WorkspaceMenu() {
  const { activeWorkspace } = useWorkspace();
  const role = useWorkspaceRole();
  const name = activeWorkspace?.name ?? 'Workspace';

  const canInvite = canWorkspace('invite', role);
  const [inviting, setInviting] = useState(false);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              size="sm"
              variant="ghost"
              className="min-w-0 shrink text-lg font-bold"
            />
          }
        >
          <span className="truncate">{name}</span>
          <IconChevronDown data-icon="inline-end" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          {canInvite && (
            <>
              <DropdownMenuItem onClick={() => setInviting(true)}>
                <IconUsersPlus data-slot="icon" aria-hidden />
                Invite people to {name}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}

          {canWorkspace('viewSettings', role) && (
            <DropdownMenuItem render={<Link href="/settings/members" />}>
              <IconSettings data-slot="icon" aria-hidden />
              Workspace settings
            </DropdownMenuItem>
          )}

          <DropdownMenuItem>
            <IconSettings2 data-slot="icon" aria-hidden />
            Preferences
          </DropdownMenuItem>
          {/* <DropdownMenuItem>
            <IconArrowsSplit2 data-slot="icon" aria-hidden />
            Workflow builder
          </DropdownMenuItem> */}
          <DropdownMenuItem>
            <IconDashboard data-slot="icon" aria-hidden />
            Admin tools
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem render={<Link href="/onboarding" />}>
            <IconLogout data-slot="icon" aria-hidden />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {canInvite && (
        <InviteDialog
          workspaceName={name}
          open={inviting}
          onOpenChange={setInviting}
        />
      )}
    </>
  );
}

function SidebarSettingsMenu() {
  const { open } = useChannelDialogs();
  // shortcut: the choices are kept locally and do not filter or sort yet; wire them up with the list behaviour.
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('az');
  const filterLabel = FILTERS.find((f) => f.value === filter)?.label;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Sidebar settings"
          />
        }
      >
        <IconSettings />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            Filter and sort
            <span className="text-muted-foreground mr-5 ml-auto max-w-18 truncate text-xs">
              {filterLabel}
            </span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-64">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Filter conversations by</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={filter} onValueChange={setFilter}>
                {FILTERS.map((option) => (
                  <DropdownMenuRadioItem
                    key={option.value}
                    value={option.value}
                  >
                    <span className="flex flex-col">
                      {option.label}
                      {option.hint && (
                        <span className="text-muted-foreground text-xs">
                          {option.hint}
                        </span>
                      )}
                    </span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Sort conversations by</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={sort} onValueChange={setSort}>
                {SORTS.map((option) => (
                  <DropdownMenuRadioItem
                    key={option.value}
                    value={option.value}
                  >
                    {option.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => open({ kind: 'section-name' })}>
          Create a section
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function WorkspaceHeader() {
  const [, setCompose] = useCompose();
  return (
    <div className="flex h-12 shrink-0 items-center gap-1 px-2">
      <WorkspaceMenu />
      <div className="ml-auto flex shrink-0 items-center">
        <SidebarSettingsMenu />
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="New message"
                onClick={() => void setCompose(true)}
              />
            }
          >
            <IconEdit />
          </TooltipTrigger>
          <TooltipContent>New message</TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}
