'use client';

import {
  skipReason,
  type WorkspaceMember,
  type WorkspaceRole,
} from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@conduit/ui/components/empty';
import { IconUsers } from '@tabler/icons-react';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';

import { DataTable } from '@/components/data-table/data-table';
import { DataTableAdvancedToolbar } from '@/components/data-table/data-table-advanced-toolbar';
import { DataTableCommandFilterMenu } from '@/components/data-table/data-table-command-filter-menu';
import { useDataTable } from '@/hooks/use-data-table';
import { useMediaQuery } from '@/hooks/use-media-query';
import { sessionQuery } from '@/services/auth/queries';
import { membersQuery } from '@/services/workspaces/queries';

import { InvitePeopleButton } from '../invite-people-button';
import { SettingsHeader } from '../settings-view';
import { MembersActionBar } from './members-action-bar';
import {
  getMembersTableColumns,
  membersTableConfig,
} from './members-table-columns';

function summary(members: WorkspaceMember[]) {
  const deactivated = members.filter(
    (member) => member.status === 'deactivated'
  ).length;
  const people = `${members.length} ${members.length === 1 ? 'person' : 'people'} in this workspace`;
  return deactivated > 0
    ? `${people}, ${deactivated} deactivated.`
    : `${people}.`;
}

export function MembersTable({
  members,
  viewerId,
  viewerRole,
}: {
  members: WorkspaceMember[];
  viewerId?: string;
  viewerRole: WorkspaceRole;
}) {
  const columns = useMemo(
    () => getMembersTableColumns({ viewerId }),
    [viewerId]
  );
  const { table } = useDataTable({
    mode: 'client',
    pagination: false,
    enableMultiSort: false,
    data: members,
    columns,
    config: membersTableConfig,
    getRowId: (row) => row.memberId,
    enableRowSelection: (row) =>
      skipReason('changeRole', viewerRole, {
        role: row.original.role,
        isSelf: row.original.userId === viewerId,
      }) === null,
  });

  const showDetails = useMediaQuery('(min-width: 40rem)');
  useEffect(() => {
    table.setColumnVisibility((prev) =>
      prev.joinedAt === showDetails && prev.status === showDetails
        ? prev
        : { ...prev, joinedAt: showDetails, status: showDetails }
    );
  }, [table, showDetails]);

  const hasFilters =
    table.state.columnFilters.length > 0 || Boolean(table.state.globalFilter);
  const isFilteredEmpty = table.getRowModel().rows.length === 0 && hasFilters;

  function clearFilters() {
    table.resetColumnFilters(true);
    table.resetJoinOperator();
    table.setGlobalFilter('');
  }

  return (
    <div data-stable-gutter="" className="flex w-full flex-col gap-2.5">
      <DataTableAdvancedToolbar
        table={table}
        globalFilterPlaceholder="Search members..."
      >
        <DataTableCommandFilterMenu table={table} />
      </DataTableAdvancedToolbar>
      {isFilteredEmpty ? (
        <Empty className="rounded-md border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <IconUsers />
            </EmptyMedia>
            <EmptyTitle>No matching members</EmptyTitle>
            <EmptyDescription>
              Try adjusting or clearing your filters to see workspace members.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <DataTable table={table} aria-label="Workspace members" />
      )}
      <MembersActionBar table={table} />
    </div>
  );
}

export function MembersView() {
  const { data: members } = useSuspenseQuery(membersQuery);
  const { data: session } = useQuery(sessionQuery);
  const viewerRole =
    members.find((member) => member.userId === session?.user.id)?.role ??
    'member';

  return (
    <>
      <SettingsHeader
        title="Members"
        description={summary(members)}
        action={<InvitePeopleButton />}
      />
      <MembersTable
        members={members}
        viewerId={session?.user.id}
        viewerRole={viewerRole}
      />
    </>
  );
}
