'use client';

import type { WorkspaceMember } from '@conduit/contract';
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from '@conduit/ui/components/avatar';
import { Badge } from '@conduit/ui/components/badge';
import { cn } from '@conduit/ui/lib/utils';
import { type ColumnDef, flexRender } from '@tanstack/react-table';

import { DataTableColumnHeader } from '@/components/data-table/data-table-column-header';
import { getDataTableSelectColumn } from '@/components/data-table/data-table-select-column';
import { createDataTableConfig } from '@/lib/data-table-config';
import type { DataTableFeatures } from '@/lib/data-table-features';

import { MemberActions } from '../member-actions';

export const membersTableConfig = createDataTableConfig({
  columns: {
    member: { enableSorting: true },
    role: { enableSorting: false, variant: 'select' },
    status: { enableSorting: false, variant: 'select' },
    joinedAt: { enableSorting: true, variant: 'date' },
  },
  defaultSorting: [{ id: 'member', desc: false }],
  enableGlobalFilter: true,
});

const joinedFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
});

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || '?';

const compareText = (a: string, b: string) =>
  a.localeCompare(b, undefined, { sensitivity: 'base' });

const isDeactivated = (member: WorkspaceMember) =>
  member.status === 'deactivated';

function MemberCell({
  member,
  isSelf,
}: {
  member: WorkspaceMember;
  isSelf: boolean;
}) {
  return (
    <div
      className={cn(
        'flex min-w-0 items-center gap-2 sm:gap-3',
        isDeactivated(member) && 'opacity-60'
      )}
    >
      <Avatar className="size-8 sm:size-9">
        {member.image && <AvatarImage src={member.image} alt="" />}
        <AvatarFallback>{initials(member.name)}</AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-col">
        <span className="truncate font-medium">
          {member.name}
          {isSelf && (
            <span className="text-muted-foreground font-normal"> (you)</span>
          )}
        </span>
        <span className="text-muted-foreground truncate">{member.email}</span>
      </div>
    </div>
  );
}

function StatusCell({ member }: { member: WorkspaceMember }) {
  if (isDeactivated(member)) {
    return (
      <Badge variant="outline" className="opacity-60">
        Deactivated
      </Badge>
    );
  }
  return <span className="text-muted-foreground">Active</span>;
}

const kitSelectColumn = getDataTableSelectColumn<WorkspaceMember>({
  meta: { className: 'w-10!' },
});

const selectableRowSelectColumn: ColumnDef<DataTableFeatures, WorkspaceMember> =
  {
    ...kitSelectColumn,
    cell: (context) =>
      context.row.getCanSelect()
        ? flexRender(kitSelectColumn.cell, context)
        : null,
  };

export function getMembersTableColumns({
  viewerId,
}: {
  viewerId?: string;
}): ColumnDef<DataTableFeatures, WorkspaceMember>[] {
  return [
    selectableRowSelectColumn,
    {
      id: 'member',
      accessorFn: (row) => `${row.name} ${row.email}`,
      sortFn: (rowA, rowB) =>
        compareText(rowA.original.name, rowB.original.name) ||
        compareText(rowA.original.email, rowB.original.email),
      enableHiding: false,
      size: 114,
      meta: {
        label: 'Member',
        className: 'w-[calc(100%-154px)]! sm:w-[calc(100%-432px)]!',
      },
      header: ({ column }) => (
        <DataTableColumnHeader column={column} label="Member" />
      ),
      cell: ({ row }) => (
        <MemberCell
          member={row.original}
          isSelf={row.original.userId === viewerId}
        />
      ),
    },
    {
      id: 'role',
      accessorKey: 'role',
      enableGlobalFilter: false,
      enableHiding: false,
      size: 66,
      meta: {
        label: 'Role',
        className: 'w-16.5! sm:w-24!',
        options: [
          { label: 'Owner', value: 'owner' },
          { label: 'Admin', value: 'admin' },
          { label: 'Member', value: 'member' },
        ],
      },
      header: ({ column }) => (
        <DataTableColumnHeader column={column} label="Role" />
      ),
      cell: ({ row }) => (
        <span
          className={cn(
            'capitalize',
            isDeactivated(row.original) && 'opacity-60'
          )}
        >
          {row.original.role}
        </span>
      ),
    },
    {
      id: 'status',
      accessorKey: 'status',
      enableGlobalFilter: false,
      enableHiding: false,
      size: 62,
      meta: {
        label: 'Status',
        className: 'w-30!',
        options: [
          { label: 'Active', value: 'active' },
          { label: 'Deactivated', value: 'deactivated' },
        ],
      },
      header: ({ column }) => (
        <DataTableColumnHeader column={column} label="Status" />
      ),
      cell: ({ row }) => <StatusCell member={row.original} />,
    },
    {
      id: 'joinedAt',
      accessorKey: 'joinedAt',
      enableGlobalFilter: false,
      size: 64,
      meta: { label: 'Joined', className: 'w-32! text-right' },
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          label="Joined"
          className="ms-auto"
        />
      ),
      cell: ({ row }) => (
        <span
          className={cn(
            'text-muted-foreground tabular-nums',
            isDeactivated(row.original) && 'opacity-60'
          )}
        >
          {joinedFormat.format(row.original.joinedAt)}
        </span>
      ),
    },
    {
      id: 'actions',
      enableHiding: false,
      size: 40,
      meta: { className: 'w-12! text-right' },
      header: () => <span className="sr-only">Actions</span>,
      cell: ({ row }) => <MemberActions member={row.original} />,
    },
  ];
}
