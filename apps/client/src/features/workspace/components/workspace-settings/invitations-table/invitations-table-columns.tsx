import type { WorkspaceInvitation } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import type { ColumnDef } from '@tanstack/react-table';

import { DataTableColumnHeader } from '@/components/data-table/data-table-column-header';
import { createDataTableConfig } from '@/lib/data-table-config';
import type { DataTableFeatures } from '@/lib/data-table-features';
import type { ColumnSelectOption } from '@/lib/data-table-types';

const expiresFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
});

const ROLE_OPTIONS: ColumnSelectOption[] = [
  { label: 'Member', value: 'member' },
  { label: 'Admin', value: 'admin' },
];

export const invitationsTableConfig = createDataTableConfig({
  columns: {
    email: { enableSorting: true },
    role: { enableSorting: false, variant: 'select' },
    inviterName: { enableSorting: false, variant: 'select' },
    expiresAt: { enableSorting: true, variant: 'date' },
  },
  defaultSorting: [{ id: 'expiresAt', desc: false }],
  enableGlobalFilter: true,
});

export function getInviterOptions(
  invitations: readonly WorkspaceInvitation[]
): ColumnSelectOption[] {
  const counts = new Map<string, number>();

  for (const invitation of invitations) {
    if (!invitation.inviterName) continue;
    counts.set(
      invitation.inviterName,
      (counts.get(invitation.inviterName) ?? 0) + 1
    );
  }

  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, count]) => ({ label: name, value: name, count }));
}

interface InvitationsTableColumnsOptions {
  invitations: readonly WorkspaceInvitation[];
  revokingId: string | null;
  onRevoke: (invitationId: string) => void;
}

export function createInvitationsTableColumns({
  invitations,
  revokingId,
  onRevoke,
}: InvitationsTableColumnsOptions): ColumnDef<
  DataTableFeatures,
  WorkspaceInvitation
>[] {
  const inviterOptions = getInviterOptions(invitations);

  return [
    {
      id: 'email',
      accessorKey: 'email',
      size: 140,
      enableSorting: true,
      enableColumnFilter: false,
      enableGlobalFilter: true,
      enableHiding: false,
      meta: { label: 'Email', className: 'ps-4' },
      header: ({ column }) => (
        <DataTableColumnHeader column={column} label="Email" />
      ),
      cell: ({ row }) => (
        <span className="block truncate font-medium">{row.original.email}</span>
      ),
    },
    {
      id: 'role',
      accessorKey: 'role',
      size: 64,
      enableSorting: false,
      enableGlobalFilter: false,
      meta: { label: 'Role', variant: 'select', options: ROLE_OPTIONS },
      header: ({ column }) => (
        <DataTableColumnHeader column={column} label="Role" />
      ),
      cell: ({ row }) => (
        <span className="capitalize">{row.original.role}</span>
      ),
    },
    {
      id: 'inviterName',
      accessorKey: 'inviterName',
      size: 112,
      enableSorting: false,
      enableGlobalFilter: false,
      meta: {
        label: 'Invited by',
        variant: 'select',
        options: inviterOptions,
      },
      header: ({ column }) => (
        <DataTableColumnHeader column={column} label="Invited by" />
      ),
      cell: ({ row }) => (
        <span className="text-muted-foreground block truncate">
          {row.original.inviterName}
        </span>
      ),
    },
    {
      id: 'expiresAt',
      accessorKey: 'expiresAt',
      size: 100,
      enableSorting: true,
      sortFn: 'datetime',
      enableGlobalFilter: false,
      meta: { label: 'Expires', variant: 'date', className: 'text-right' },
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          label="Expires"
          className="ms-auto -me-1.5"
        />
      ),
      cell: ({ row }) => (
        <span className="text-muted-foreground block text-right tabular-nums">
          {expiresFormat.format(row.original.expiresAt)}
        </span>
      ),
    },
    {
      id: 'revoke',
      size: 76,
      enableSorting: false,
      enableColumnFilter: false,
      enableGlobalFilter: false,
      enableHiding: false,
      meta: { className: 'pe-4 text-right' },
      header: () => <span className="sr-only">Actions</span>,
      cell: ({ row }) => (
        <Button
          variant="ghost"
          size="sm"
          disabled={revokingId === row.original.id}
          aria-label={`Revoke invitation for ${row.original.email}`}
          onClick={() => onRevoke(row.original.id)}
        >
          Revoke
        </Button>
      ),
    },
  ];
}
