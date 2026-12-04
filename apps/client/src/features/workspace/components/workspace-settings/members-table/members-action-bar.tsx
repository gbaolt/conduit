'use client';

import type { BulkResult, WorkspaceMember } from '@conduit/contract';
import {
  ActionBar,
  ActionBarClose,
  ActionBarGroup,
  ActionBarItem,
  ActionBarSelection,
  ActionBarSeparator,
} from '@conduit/ui/components/action-bar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@conduit/ui/components/dropdown-menu';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@conduit/ui/components/tooltip';
import {
  IconChevronDown,
  IconUserCheck,
  IconUserOff,
  IconX,
} from '@tabler/icons-react';
import { type ReactTable, Subscribe } from '@tanstack/react-table';
import { type ReactElement, useEffect, useId, useMemo, useState } from 'react';
import { toast } from 'sonner';

import type { DataTableFeatures } from '@/lib/data-table-features';
import {
  useDeactivateMembers,
  useReactivateMembers,
  useUpdateMemberRoles,
} from '@/services/workspaces/hooks';

import { bulkResultMessage } from '../../../lib/bulk-result';

const BATCH_LIMIT = 100;
const LIMIT_REASON = `Bulk actions run on up to ${BATCH_LIMIT} members. Select fewer to continue.`;

const ROLE_CHOICES = [
  { role: 'admin', label: 'Admin' },
  { role: 'member', label: 'Member' },
] as const;

function LimitTooltip({
  reason,
  children,
}: {
  reason: string | null;
  children: ReactElement;
}) {
  if (!reason) return children;
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>{reason}</TooltipContent>
    </Tooltip>
  );
}

function MembersActionBarContent({
  ids,
  onClear,
}: {
  ids: string[];
  onClear: () => void;
}) {
  const updateRoles = useUpdateMemberRoles();
  const deactivate = useDeactivateMembers();
  const reactivate = useReactivateMembers();
  const [roleMenuOpen, setRoleMenuOpen] = useState(false);
  const reasonId = useId();

  const isPending =
    updateRoles.isPending || deactivate.isPending || reactivate.isPending;
  const limitReason = ids.length > BATCH_LIMIT ? LIMIT_REASON : null;
  const blocked = isPending || limitReason !== null;
  if (roleMenuOpen && ids.length === 0) setRoleMenuOpen(false);

  async function run(mutate: () => Promise<BulkResult>, verb: string) {
    try {
      const result = await mutate();
      const message = bulkResultMessage(result, verb);
      if (result.skipped.length === 0) {
        toast.success(message, { position: 'top-center' });
      } else {
        toast.warning(message, { position: 'top-center' });
      }
      onClear();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Could not update members.',
        { position: 'top-center' }
      );
    }
  }

  function keepOpenItemProps(run: () => void) {
    return {
      'aria-disabled': blocked || undefined,
      'aria-describedby': limitReason ? reasonId : undefined,
      className: 'aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
      onSelect: (event: Event) => {
        event.preventDefault();
        if (!blocked) run();
      },
    };
  }

  return (
    <ActionBar
      open={ids.length > 0}
      onOpenChange={(open) => !open && onClear()}
      aria-label="Member actions"
      className="max-w-[calc(100vw-2rem)]"
    >
      {limitReason && (
        <span id={reasonId} className="sr-only">
          {limitReason}
        </span>
      )}
      <ActionBarSelection className="shrink-0 whitespace-nowrap">
        {ids.length} selected
        <ActionBarSeparator />
        <ActionBarClose aria-label="Clear selection" className="shrink-0">
          <IconX />
        </ActionBarClose>
      </ActionBarSelection>
      <ActionBarSeparator />
      <ActionBarGroup>
        <DropdownMenu
          open={roleMenuOpen}
          onOpenChange={(open) => setRoleMenuOpen(open && !blocked)}
        >
          <LimitTooltip reason={limitReason}>
            <DropdownMenuTrigger
              render={<ActionBarItem {...keepOpenItemProps(() => {})} />}
            >
              Role
              <IconChevronDown data-icon="inline-end" />
            </DropdownMenuTrigger>
          </LimitTooltip>
          <DropdownMenuContent side="top" className="w-32">
            {ROLE_CHOICES.map(({ role, label }) => (
              <DropdownMenuItem
                key={role}
                onClick={() =>
                  void run(
                    () => updateRoles.mutateAsync({ ids, role }),
                    'Changed'
                  )
                }
              >
                {label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <LimitTooltip reason={limitReason}>
          <ActionBarItem
            {...keepOpenItemProps(
              () =>
                void run(() => deactivate.mutateAsync({ ids }), 'Deactivated')
            )}
          >
            <IconUserOff />
            <span className="max-sm:sr-only">Deactivate</span>
          </ActionBarItem>
        </LimitTooltip>
        <LimitTooltip reason={limitReason}>
          <ActionBarItem
            {...keepOpenItemProps(
              () =>
                void run(() => reactivate.mutateAsync({ ids }), 'Reactivated')
            )}
          >
            <IconUserCheck />
            <span className="max-sm:sr-only">Reactivate</span>
          </ActionBarItem>
        </LimitTooltip>
      </ActionBarGroup>
    </ActionBar>
  );
}

export function MembersActionBar({
  table,
}: {
  table: ReactTable<DataTableFeatures, WorkspaceMember, unknown>;
}) {
  const data = table.options.data;
  const rowIds = useMemo(
    () => new Set(data.map(({ memberId }) => memberId)),
    [data]
  );
  useEffect(() => {
    table.setRowSelection((prev) => {
      const entries = Object.entries(prev).filter(([id]) => rowIds.has(id));
      return entries.length === Object.keys(prev).length
        ? prev
        : Object.fromEntries(entries);
    });
  }, [table, rowIds]);
  return (
    <Subscribe
      source={table.atoms.rowSelection}
      selector={(selection) =>
        Object.keys(selection).filter((id) => selection[id] && rowIds.has(id))
      }
    >
      {(ids) => (
        <MembersActionBarContent
          ids={ids}
          onClear={() => table.setRowSelection({})}
        />
      )}
    </Subscribe>
  );
}
