'use client';

import type { WorkspaceInvitation } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@conduit/ui/components/empty';
import { toast } from '@conduit/ui/components/toast';
import { IconFilterOff } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useMemo } from 'react';

import { DataTable } from '@/components/data-table/data-table';
import { DataTableAdvancedToolbar } from '@/components/data-table/data-table-advanced-toolbar';
import { DataTableCommandFilterMenu } from '@/components/data-table/data-table-command-filter-menu';
import { useDataTable } from '@/hooks/use-data-table';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useRevokeInvitation } from '@/services/workspaces/hooks';
import { workspaceInvitationsQuery } from '@/services/workspaces/queries';

import { SettingsFailed } from '../settings-failed';
import { SettingsInvitationsSkeleton } from '../settings-skeletons';
import { SettingsPanel } from '../settings-view';
import { InvitationsActionBar } from './invitations-action-bar';
import {
  createInvitationsTableColumns,
  invitationsTableConfig,
} from './invitations-table-columns';
import { InvitationsTableRevokeContext } from './invitations-table-revoke';

interface InvitationsTableContentProps {
  invitations: WorkspaceInvitation[];
  revokingId?: string | null;
  onRevoke: (invitationId: string) => void;
}
export function InvitationsTableContent({
  invitations,
  revokingId = null,
  onRevoke,
}: InvitationsTableContentProps) {
  const isDesktop = useMediaQuery('(min-width: 640px)');
  const columns = useMemo(
    () => createInvitationsTableColumns({ invitations }),
    [invitations]
  );
  const { table } = useDataTable({
    mode: 'client',
    pagination: false,
    data: invitations,
    columns,
    config: invitationsTableConfig,
    getRowId: (row) => row.id,
    enableRowSelection: true,
  });
  const applyBreakpoint = useEffectEvent((desktop: boolean) => {
    table.setColumnVisibility((prev) => {
      if (prev.inviterName === desktop && prev.expiresAt === desktop) {
        return prev;
      }
      return { ...prev, inviterName: desktop, expiresAt: desktop };
    });
  });
  useEffect(() => applyBreakpoint(isDesktop), [isDesktop]);
  const revoke = useMemo(
    () => ({ revokingId, onRevoke }),
    [revokingId, onRevoke]
  );
  const hasRows = table.getRowModel().rows.length > 0;
  function clearFilters() {
    table.resetColumnFilters(true);
    table.resetJoinOperator(true);
    table.setGlobalFilter('');
  }
  return (
    <InvitationsTableRevokeContext value={revoke}>
      <div data-stable-gutter="" className="flex w-full flex-col gap-2.5">
        <DataTableAdvancedToolbar
          table={table}
          globalFilterPlaceholder="Search emails..."
        >
          <DataTableCommandFilterMenu table={table} align="start" />
        </DataTableAdvancedToolbar>
        {hasRows ? (
          <DataTable table={table} aria-label="Pending invitations" />
        ) : (
          <Empty className="rounded-md border py-10">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <IconFilterOff />
              </EmptyMedia>
              <EmptyTitle>No matching invitations</EmptyTitle>
              <EmptyDescription>
                Try adjusting or clearing your search and filters.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            </EmptyContent>
          </Empty>
        )}
        <InvitationsActionBar table={table} />
      </div>
    </InvitationsTableRevokeContext>
  );
}
export function InvitationsTable() {
  const query = useQuery(workspaceInvitationsQuery);
  const { isPending, mutate, variables } = useRevokeInvitation();
  const invitations = query.data;
  const handleRevoke = (invitationId: string) =>
    mutate(
      { invitationId },
      { onError: (error) => toast.error(error.message) }
    );
  if (!invitations) {
    return (query.error ?? query.failureReason) ? (
      <SettingsFailed
        title="Couldn’t load invitations"
        retrying={query.isFetching}
        onRetry={() => void query.refetch()}
      />
    ) : (
      <SettingsInvitationsSkeleton />
    );
  }
  if (invitations.length === 0) {
    return (
      <SettingsPanel>
        <p className="text-muted-foreground px-4 py-10 text-center text-sm">
          Invitations you send appear here until they are accepted or expire.
        </p>
      </SettingsPanel>
    );
  }
  return (
    <InvitationsTableContent
      invitations={invitations}
      revokingId={isPending ? variables.invitationId : null}
      onRevoke={handleRevoke}
    />
  );
}
